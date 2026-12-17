"""Extract archives (zip and tar, plain or gz/bz2/xz-compressed) into a working tree.

Writing is done by the standard library: ``tarfile.extractall`` with the
``data`` filter (PEP 706: no absolute or ``..`` paths, no links pointing
outside the folder, no device files, no setuid bits) and ``zipfile.extract``
(which sanitizes paths). This module adds what the standard library does not:

* **Bounded work.** Member count and declared size are checked before anything
  is written. Tar streams are read through a guard that refuses a tar header
  claiming megabytes (a GNU long-name or pax "header bomb", which tarfile
  would otherwise buffer whole) and caps total decompressed bytes.
* **Integrity.** The compressed tar stream is read to its end first, so a
  gzip/bzip2/xz checksum failure is caught before anything is written.
* **Junk dropped.** ``__MACOSX/``, AppleDouble ``._*`` files, ``.DS_Store``,
  ``Thumbs.db`` and any ``.git/`` folder are skipped, and a single wrapping
  folder (``repo-main/``) can be stripped, as for a GitHub import.
* **Never executable.** Files are written ``0o644``; folders get the default mode.
* **Clear errors.** Malformed, encrypted or unsupported input is an
  ``APIError`` (422 for user uploads, 502 for archives fetched from an
  upstream) rather than a 500.
"""

from __future__ import annotations

import bz2
import errno
import gzip
import logging
import lzma
import os
import re
import stat
import sys
import tarfile
import zipfile
import zlib
from collections.abc import Callable, Iterator
from contextlib import contextmanager, suppress
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import IO, BinaryIO, Literal, cast

from mismapi.core.errors import APIError

logger = logging.getLogger(__name__)

ArchiveFormat = Literal["zip", "tar"]

_MAX_HEADER_BYTES = 8 * 1024 * 1024
_MAX_PAX_KEYS = 64
_DRIVE = re.compile(r"^[A-Za-z]:/")
_CHUNK = 1024 * 1024
_JUNK_SEGMENTS = frozenset({"__MACOSX", ".git"})
_JUNK_BASENAMES = frozenset({".DS_Store", "Thumbs.db"})
# Top-level names the upload flow uses next to the user's files.
RESERVED_TOP_LEVEL = (".uploads", ".extract-")
_SUPPORTED_ZIP_COMPRESSION = frozenset(
    {zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED, zipfile.ZIP_BZIP2, zipfile.ZIP_LZMA}
    | ({zipfile.ZIP_ZSTANDARD} if hasattr(zipfile, "ZIP_ZSTANDARD") else set())
)
# What reading a malformed archive can raise (bz2 reports corruption as a bare
# OSError, a bad UTF-8 member name as a ValueError).
_READ_ERRORS: tuple[type[BaseException], ...] = (
    OSError,
    EOFError,
    ValueError,
    RuntimeError,
    zlib.error,
    lzma.LZMAError,
    zipfile.BadZipFile,
    tarfile.TarError,
)


class _CorruptArchive(Exception):
    pass


@dataclass(slots=True, frozen=True)
class ExtractLimits:
    max_total_bytes: int
    max_members: int = 50_000


@dataclass(slots=True)
class ExtractedArchive:
    file_count: int
    total_bytes: int
    skipped: int = 0


# ── Public API ───────────────────────────────────────────────────────


def detect_archive_format(fh: BinaryIO) -> ArchiveFormat | None:
    """``"zip"``, ``"tar"`` or None, from the magic bytes (not the file name).

    A gzip/bzip2/xz stream counts as a tar; one that is corrupt, or is not a
    tar inside, fails at extraction with a clear "corrupt" error.
    """
    start = fh.tell()
    try:
        head = fh.read(512)
    finally:
        fh.seek(start)
    if head.startswith((b"PK\x03\x04", b"PK\x05\x06")):
        return "zip"
    if _is_compressed(head) or head[257:262] == b"ustar":
        return "tar"
    return None


def extract_archive(
    fh: BinaryIO,
    dest_dir: Path,
    *,
    limits: ExtractLimits,
    strip_root_dir: bool = False,
    corrupt_status: int = 422,
) -> ExtractedArchive:
    """Detect the format of ``fh`` and extract it into ``dest_dir`` (must not be empty)."""
    fmt = detect_archive_format(fh)
    if fmt is None:
        raise APIError(
            status_code=415,
            code="unsupported_archive",
            detail=(
                "File is not a supported archive. Supported formats: .zip, .tar, "
                ".tar.gz/.tgz, .tar.bz2 and .tar.xz."
            ),
        )
    extract = _extract_zip if fmt == "zip" else _extract_tar
    result = extract(fh, dest_dir, limits, strip_root_dir, corrupt_status)
    if result.file_count == 0:
        raise APIError(
            status_code=422,
            code="archive_empty",
            detail="Archive contains no files that can be extracted.",
        )
    return result


def extract_zip(
    buf: BinaryIO, dest_dir: Path, *, max_total_bytes: int, strip_root_dir: bool = False
) -> ExtractedArchive:
    """Extract a zip fetched from an upstream (BioModels)."""
    limits = ExtractLimits(max_total_bytes=max_total_bytes, max_members=sys.maxsize)
    return _extract_zip(buf, dest_dir, limits, strip_root_dir, 502)


def extract_tarball(
    buf: BinaryIO, dest_dir: Path, *, max_total_bytes: int, strip_root_dir: bool = False
) -> ExtractedArchive:
    """Extract a tar (plain, gzip, bzip2 or xz) fetched from an upstream (GitHub)."""
    limits = ExtractLimits(max_total_bytes=max_total_bytes, max_members=sys.maxsize)
    return _extract_tar(buf, dest_dir, limits, strip_root_dir, 502)


# ── zip ──────────────────────────────────────────────────────────────


def _extract_zip(
    fh: BinaryIO, dest_dir: Path, limits: ExtractLimits, strip_root: bool, corrupt_status: int
) -> ExtractedArchive:
    with _errors_as_api_errors(corrupt_status):
        _check_zip_entry_count(fh, limits)
        zf = zipfile.ZipFile(fh)
        with zf:
            infos = [info for info in zf.infolist() if not _zip_is_dir(info)]
            _check_count(len(infos), limits)
            kept, skipped = _select(infos, lambda info: info.filename, strip_root)
            for info, _ in kept:
                if info.flag_bits & 0x1:
                    raise APIError(
                        status_code=corrupt_status,
                        code="archive_encrypted",
                        detail="Password-protected archives are not supported.",
                    )
                if info.compress_type not in _SUPPORTED_ZIP_COMPRESSION:
                    raise APIError(
                        status_code=corrupt_status,
                        code="unsupported_compression",
                        detail=(
                            f"'{info.filename}' uses an unsupported compression method (e.g. "
                            "Deflate64). Re-create the archive with standard Deflate."
                        ),
                    )
            _check_size(sum(info.file_size for info, _ in kept), limits)

            dest_dir.mkdir(parents=True, exist_ok=True)
            count = total = 0
            for info, rel in kept:
                if _zip_is_link(info):  # stored as a file holding the target path
                    skipped += 1
                    continue
                info.filename = rel  # zipfile writes to info.filename (sanitized)
                try:
                    path = Path(zf.extract(info, dest_dir))
                except BaseException:
                    # A member failing its CRC check must not leave a partial file.
                    (dest_dir / rel).unlink(missing_ok=True)
                    raise
                # Best effort, as tarfile treats a failed chmod: on a share with
                # fixed modes (Azure Files SMB: file_mode=0777, files owned by
                # root) a non-root process gets EPERM, and the bytes are fine.
                with suppress(PermissionError):
                    path.chmod(0o644)
                count += 1
                total += info.file_size
    return ExtractedArchive(file_count=count, total_bytes=total, skipped=skipped)


def _check_zip_entry_count(fh: BinaryIO, limits: ExtractLimits) -> None:
    """Refuse too many entries before ZipFile builds one object per entry."""
    start = fh.tell()
    try:
        record = zipfile._EndRecData(fh)  # type: ignore[attr-defined]
    finally:
        fh.seek(start)
    if record:
        _check_count(record[zipfile._ECD_ENTRIES_TOTAL], limits)  # type: ignore[attr-defined]


def _zip_is_dir(info: zipfile.ZipInfo) -> bool:
    # Older Windows tools write folders as "name\\" with the MS-DOS dir attribute.
    return (
        info.is_dir()
        or info.filename.endswith("\\")
        or (info.create_system == 0 and bool(info.external_attr & 0x10))
    )


def _zip_is_link(info: zipfile.ZipInfo) -> bool:
    return info.create_system == 3 and stat.S_ISLNK(info.external_attr >> 16)


# ── tar ──────────────────────────────────────────────────────────────


def _extract_tar(
    fh: BinaryIO, dest_dir: Path, limits: ExtractLimits, strip_root: bool, corrupt_status: int
) -> ExtractedArchive:
    overhead = min(limits.max_members, 1_000_000) * 4096 + 64 * 1024 * 1024
    with _errors_as_api_errors(corrupt_status):
        stream = _GuardedStream(_decompressed(fh), max_position=limits.max_total_bytes + overhead)
        with stream.parsing_header():
            tf = tarfile.open(fileobj=stream, mode="r:")  # type: ignore[call-overload]
        with tf:
            # Read every header first, checking limits as each arrives.
            _check_pax(tf.pax_headers)
            members: list[tarfile.TarInfo] = []
            declared = 0
            while True:
                with stream.parsing_header():
                    member = tf.next()
                if member is None:
                    break
                _check_pax(member.pax_headers)
                members.append(member)
                _check_count(len(members), limits)
                declared += member.size if member.isreg() else 0
                _check_size(declared, limits)
            stream.drain()  # verifies the gzip/bzip2/xz checksum

            # Regular files only: links, devices and folders are not extracted
            # (folders are created as needed), as for zips.
            files = [m for m in members if m.isreg()]
            kept, skipped = _select(files, lambda m: m.name, strip_root)
            skipped += sum(1 for m in members if not m.isreg() and not m.isdir())
            written = [m.replace(name=rel, mode=0o644, deep=False) for m, rel in kept]
            dest_dir.mkdir(parents=True, exist_ok=True)
            tf.extractall(dest_dir, members=written, filter="data")

    return ExtractedArchive(
        file_count=len(written), total_bytes=sum(m.size for m in written), skipped=skipped
    )


def _is_compressed(head: bytes) -> bool:
    return head.startswith((b"\x1f\x8b", b"BZh", b"\xfd7zXZ\x00"))


def _decompressed(fh: BinaryIO) -> IO[bytes]:
    start = fh.tell()
    head = fh.read(6)
    fh.seek(start)
    if head.startswith(b"\x1f\x8b"):
        return cast(IO[bytes], gzip.GzipFile(fileobj=fh, mode="rb"))
    if head.startswith(b"BZh"):
        return cast(IO[bytes], bz2.BZ2File(fh, mode="rb"))
    if head.startswith(b"\xfd7zXZ\x00"):
        return cast(IO[bytes], lzma.LZMAFile(fh, mode="rb"))
    return fh


class _GuardedStream:
    """Seekable reader over a tar stream that bounds what tarfile can make us do.

    While a header is parsed, more than ``_MAX_HEADER_BYTES`` in total is
    refused (tarfile buffers a GNU long name / pax record whole, so a tiny
    archive could declare one gigabytes long). Reading past ``max_position``
    is refused (decompression bomb). Read errors become ``_CorruptArchive``.
    """

    def __init__(self, inner: IO[bytes], *, max_position: int) -> None:
        self._inner = inner
        self._max_position = max_position
        self._header_bytes: int | None = None

    @contextmanager
    def parsing_header(self) -> Iterator[None]:
        self._header_bytes = 0
        try:
            yield
        finally:
            self._header_bytes = None

    def read(self, size: int = -1) -> bytes:
        if self._header_bytes is not None:
            self._header_bytes += max(size, 0)
            if size < 0 or self._header_bytes > _MAX_HEADER_BYTES:
                raise _CorruptArchive("archive header is larger than any valid header")
        self._check(self.tell() + max(size, 0))
        try:
            return self._inner.read(size)
        except _READ_ERRORS as exc:
            raise _CorruptArchive(exc) from exc

    def seek(self, offset: int, whence: int = os.SEEK_SET) -> int:
        try:
            position = self._inner.seek(offset, whence)
        except _READ_ERRORS as exc:
            raise _CorruptArchive(exc) from exc
        self._check(position)
        return position

    def tell(self) -> int:
        return self._inner.tell()

    def drain(self) -> None:
        while self.read(_CHUNK):
            pass

    def _check(self, position: int) -> None:
        if position > self._max_position:
            raise APIError(
                status_code=413,
                code="archive_too_large",
                detail="Archive is larger than the size limit once extracted.",
            )


# ── shared ───────────────────────────────────────────────────────────


def _select[T](
    members: list[T], name_of: Callable[[T], str], strip_root: bool
) -> tuple[list[tuple[T, str]], int]:
    """Members to extract, with their destination paths; and how many were skipped."""
    kept: list[tuple[T, list[str]]] = []
    skipped = 0
    for member in members:
        name = name_of(member)
        if any(ord(ch) < 32 or ord(ch) == 127 for ch in name):  # e.g. macOS "Icon\r"
            logger.info("archive_member_skipped name=%r reason=control_characters", name)
            skipped += 1
            continue
        unified = name.replace("\\", "/")
        parts = [p for p in unified.split("/") if p not in ("", ".")]
        absolute = unified.startswith("/") or _DRIVE.match(unified) is not None
        if not parts or absolute or ".." in parts or _is_junk(parts):
            skipped += 1
            continue
        kept.append((member, parts))
    if strip_root and kept and all(len(p) > 1 for _, p in kept):
        if len({p[0] for _, p in kept}) == 1:
            kept = [(m, p[1:]) for m, p in kept]
    result: list[tuple[T, str]] = []
    for member, parts in kept:
        if parts[0].startswith(RESERVED_TOP_LEVEL):
            skipped += 1
            continue
        result.append((member, str(PurePosixPath(*parts))))
    return result, skipped


def _is_junk(parts: list[str]) -> bool:
    return (
        any(part in _JUNK_SEGMENTS for part in parts)
        or parts[-1] in _JUNK_BASENAMES
        or parts[-1].startswith("._")
    )


def _check_pax(headers: dict[str, str]) -> None:
    # tarfile copies global pax records into every member: many tiny keys in a
    # small archive would multiply into gigabytes. Real archives use a handful
    # (GitHub's global header holds one: the commit id).
    if len(headers) > _MAX_PAX_KEYS:
        raise _CorruptArchive(f"archive has {len(headers)} pax header records")


def _check_count(count: int, limits: ExtractLimits) -> None:
    if count > limits.max_members:
        raise APIError(
            status_code=413,
            code="archive_too_many_files",
            detail=f"Archive contains more than {limits.max_members} files.",
        )


def _size(n: int) -> str:
    return f"{n / 1024**3:g} GB" if n >= 1024**3 else f"{n / 1024**2:g} MB"


def _check_size(declared: int, limits: ExtractLimits) -> None:
    if declared > limits.max_total_bytes:
        raise APIError(
            status_code=413,
            code="archive_too_large",
            detail=(
                f"Archive is larger than the {_size(limits.max_total_bytes)} limit once extracted."
            ),
        )


@contextmanager
def _errors_as_api_errors(corrupt_status: int) -> Iterator[None]:
    try:
        yield
    except APIError:
        raise
    except _CorruptArchive as exc:
        raise _corrupt(exc.__cause__ or exc, corrupt_status) from exc
    except OSError as exc:
        if exc.errno in (errno.EACCES, errno.EPERM, errno.EROFS):
            raise  # a server problem, not a bad archive: surface it as a logged 500
        if exc.errno == errno.ENOSPC:
            raise APIError(
                status_code=507, code="insufficient_storage", detail="Not enough storage space."
            ) from exc
        raise _corrupt(exc, corrupt_status) from exc
    except _READ_ERRORS as exc:
        raise _corrupt(exc, corrupt_status) from exc


def _corrupt(exc: BaseException, status_code: int) -> APIError:
    # The reader's own text can include server paths: log it, don't show it.
    logger.info("archive_corrupt error=%r", exc)
    return APIError(
        status_code=status_code,
        code="invalid_archive",
        detail="Archive is corrupt or unreadable.",
    )


def _safe_dest(dest_dir: Path, name: str, prefix: str) -> Path | None:
    """Where *name* should be written, or None if it escapes *dest_dir* (BioModels)."""
    stripped = name.removeprefix(prefix)
    if not stripped:
        return None
    dest_root = dest_dir.resolve()
    dest_path = (dest_root / stripped).resolve()
    if not dest_path.is_relative_to(dest_root) or dest_path == dest_root:
        logger.warning("archive_member_skipped name=%r reason=path_traversal", name)
        return None
    return dest_path
