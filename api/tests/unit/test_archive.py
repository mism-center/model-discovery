"""Tests for shared archive extraction.

The traversal cases matter most: a member name is attacker-controlled, and
``..`` is not normalized lexically, so containment only holds because each
member is resolved before being compared against the destination root.
"""

from __future__ import annotations

import io
import struct
import tarfile
import zipfile
from pathlib import Path

import pytest

from mismapi.core.archive import extract_tarball, extract_zip
from mismapi.core.errors import APIError

_LIMIT = 10 * 1024 * 1024


def _zip(members: dict[str, bytes]) -> io.BytesIO:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, data in members.items():
            zf.writestr(name, data)
    buf.seek(0)
    return buf


# ── extract_zip: happy path ──────────────────────────────────────────


def test_extracts_flat_members(tmp_path: Path) -> None:
    buf = _zip({"Kirschner_1998.xml": b"<sbml/>", "manifest.xml": b"<omex/>"})

    result = extract_zip(buf, tmp_path, max_total_bytes=_LIMIT)

    assert result.file_count == 2
    assert result.total_bytes == len(b"<sbml/>") + len(b"<omex/>")
    assert (tmp_path / "Kirschner_1998.xml").read_bytes() == b"<sbml/>"
    assert (tmp_path / "manifest.xml").read_bytes() == b"<omex/>"


def test_chmod_refused_by_storage_does_not_fail_extraction(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Azure Files SMB fixes file modes; chmod there is EPERM for non-root."""

    def refuse(self: Path, mode: int) -> None:
        raise PermissionError(1, "Operation not permitted", str(self))

    monkeypatch.setattr(Path, "chmod", refuse)
    buf = _zip({"model.sbml": b"<sbml/>", "manifest.xml": b"<omex/>"})

    result = extract_zip(buf, tmp_path, max_total_bytes=_LIMIT)

    assert result.file_count == 2
    assert (tmp_path / "model.sbml").read_bytes() == b"<sbml/>"


def test_preserves_nested_directories(tmp_path: Path) -> None:
    buf = _zip({"model/sub/deep.xml": b"x"})

    result = extract_zip(buf, tmp_path, max_total_bytes=_LIMIT)

    assert result.file_count == 1
    assert (tmp_path / "model" / "sub" / "deep.xml").read_bytes() == b"x"


def test_creates_destination_directory(tmp_path: Path) -> None:
    dest = tmp_path / "does" / "not" / "exist"
    extract_zip(_zip({"a.txt": b"a"}), dest, max_total_bytes=_LIMIT)
    assert (dest / "a.txt").exists()


def test_directory_entries_are_not_counted(tmp_path: Path) -> None:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("subdir/", b"")
        zf.writestr("subdir/a.txt", b"a")
    buf.seek(0)

    result = extract_zip(buf, tmp_path, max_total_bytes=_LIMIT)

    assert result.file_count == 1
    assert result.total_bytes == 1


# ── extract_zip: traversal ───────────────────────────────────────────


@pytest.mark.parametrize(
    "name",
    [
        "../escape.txt",
        "../../etc/passwd",
        "a/../../escape.txt",
        "/etc/passwd",
    ],
)
def test_traversal_members_are_skipped(tmp_path: Path, name: str) -> None:
    dest = tmp_path / "dest"
    outside = tmp_path / "escape.txt"

    result = extract_zip(_zip({name: b"pwned"}), dest, max_total_bytes=_LIMIT)

    assert result.file_count == 0
    assert not outside.exists()
    assert not (tmp_path / "etc" / "passwd").exists()
    assert list(dest.rglob("*")) == []


def test_safe_members_still_extract_alongside_traversal(tmp_path: Path) -> None:
    dest = tmp_path / "dest"

    result = extract_zip(
        _zip({"../evil.txt": b"pwned", "good.xml": b"ok"}), dest, max_total_bytes=_LIMIT
    )

    assert result.file_count == 1
    assert (dest / "good.xml").read_bytes() == b"ok"
    assert not (tmp_path / "evil.txt").exists()


# ── extract_zip: size cap ────────────────────────────────────────────


def test_declared_total_over_cap_is_rejected_before_writing(tmp_path: Path) -> None:
    buf = _zip({"big.bin": b"x" * 5000})

    with pytest.raises(APIError) as exc:
        extract_zip(buf, tmp_path, max_total_bytes=100)

    assert exc.value.status_code == 413
    assert exc.value.code == "archive_too_large"
    # Rejected up front — nothing was written.
    assert list(tmp_path.iterdir()) == []


def test_total_exactly_at_cap_is_allowed(tmp_path: Path) -> None:
    result = extract_zip(_zip({"a.bin": b"x" * 100}), tmp_path, max_total_bytes=100)
    assert result.file_count == 1
    assert result.total_bytes == 100


def _understating_zip(payload: bytes) -> io.BytesIO:
    """A zip whose headers claim one byte per member but store `payload`."""
    buf = _zip({"a.bin": payload})
    raw = bytearray(buf.getvalue())
    # Uncompressed size lives at +24 in the central directory record and at
    # +22 in the local file header.
    struct.pack_into("<I", raw, raw.find(b"PK\x01\x02") + 24, 1)
    struct.pack_into("<I", raw, raw.find(b"PK\x03\x04") + 22, 1)
    return io.BytesIO(bytes(raw))


def test_understated_header_cannot_smuggle_bytes_past_the_cap(tmp_path: Path) -> None:
    """zipfile truncates at the declared size and fails the CRC, so a header
    that understates cannot extract more than it declares."""
    with pytest.raises(APIError) as exc:
        extract_zip(_understating_zip(b"x" * 5000), tmp_path, max_total_bytes=100)

    assert exc.value.status_code == 502
    assert exc.value.code == "invalid_archive"
    assert list(tmp_path.iterdir()) == []


# ── extract_zip: corrupt input ───────────────────────────────────────


def test_non_zip_bytes_raise_invalid_archive(tmp_path: Path) -> None:
    with pytest.raises(APIError) as exc:
        extract_zip(
            io.BytesIO(b"<!doctype html><html>nope</html>"), tmp_path, max_total_bytes=_LIMIT
        )

    assert exc.value.status_code == 502
    assert exc.value.code == "invalid_archive"


def test_truncated_zip_raises_invalid_archive(tmp_path: Path) -> None:
    full = _zip({"a.bin": b"x" * 2000}).getvalue()

    with pytest.raises(APIError) as exc:
        extract_zip(io.BytesIO(full[: len(full) // 2]), tmp_path, max_total_bytes=_LIMIT)

    assert exc.value.status_code == 502
    assert exc.value.code == "invalid_archive"


# ── extract_tarball ──────────────────────────────────────────────────


def _tarball(members: dict[str, bytes]) -> io.BytesIO:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tf:
        for name, data in members.items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tf.addfile(info, io.BytesIO(data))
    buf.seek(0)
    return buf


def test_tarball_extracts_members_as_named(tmp_path: Path) -> None:
    buf = _tarball({"README.md": b"hi", "src/a.py": b"x"})

    result = extract_tarball(buf, tmp_path, max_total_bytes=_LIMIT)

    assert result.file_count == 2
    assert result.total_bytes == 3
    assert (tmp_path / "README.md").read_bytes() == b"hi"
    assert (tmp_path / "src" / "a.py").read_bytes() == b"x"


def test_tarball_skips_traversal_members(tmp_path: Path) -> None:
    dest = tmp_path / "dest"
    buf = _tarball({"pkg/../../escape.txt": b"pwned"})

    result = extract_tarball(buf, dest, max_total_bytes=_LIMIT)

    assert result.file_count == 0
    assert not (tmp_path / "escape.txt").exists()


def test_tarball_declared_total_over_cap_is_rejected(tmp_path: Path) -> None:
    with pytest.raises(APIError) as exc:
        extract_tarball(_tarball({"big.bin": b"x" * 5000}), tmp_path, max_total_bytes=100)

    assert exc.value.status_code == 413
    assert exc.value.code == "archive_too_large"
    assert list(tmp_path.iterdir()) == []


def test_non_tarball_bytes_raise_invalid_archive(tmp_path: Path) -> None:
    with pytest.raises(APIError) as exc:
        extract_tarball(io.BytesIO(b"not a tarball"), tmp_path, max_total_bytes=_LIMIT)

    assert exc.value.status_code == 502
    assert exc.value.code == "invalid_archive"


# ── strip_root_dir ───────────────────────────────────────────────────


def test_strip_root_dir_flattens_a_single_wrapper(tmp_path: Path) -> None:
    """The shape a GitHub tarball arrives in: one "{owner}-{repo}-{sha}/" root."""
    buf = _tarball({"owner-repo-abc123/README.md": b"hi", "owner-repo-abc123/src/a.py": b"x"})

    result = extract_tarball(buf, tmp_path, max_total_bytes=_LIMIT, strip_root_dir=True)

    assert result.file_count == 2
    assert (tmp_path / "README.md").read_bytes() == b"hi"
    assert (tmp_path / "src" / "a.py").read_bytes() == b"x"
    assert not (tmp_path / "owner-repo-abc123").exists()


def test_strip_root_dir_applies_to_zips_too(tmp_path: Path) -> None:
    buf = _zip({"wrapper/a.xml": b"a", "wrapper/nested/b.xml": b"b"})

    extract_zip(buf, tmp_path, max_total_bytes=_LIMIT, strip_root_dir=True)

    assert (tmp_path / "a.xml").read_bytes() == b"a"
    assert (tmp_path / "nested" / "b.xml").read_bytes() == b"b"


def test_strip_root_dir_is_a_noop_for_root_level_members(tmp_path: Path) -> None:
    """An OMEX archive names its members at the archive root."""
    buf = _zip({"Kirschner_1998.xml": b"<sbml/>", "manifest.xml": b"<omex/>"})

    result = extract_zip(buf, tmp_path, max_total_bytes=_LIMIT, strip_root_dir=True)

    assert result.file_count == 2
    assert (tmp_path / "Kirschner_1998.xml").exists()
    assert (tmp_path / "manifest.xml").exists()


def test_strip_root_dir_is_a_noop_with_several_top_level_entries(tmp_path: Path) -> None:
    buf = _zip({"one/a.xml": b"a", "two/b.xml": b"b"})

    extract_zip(buf, tmp_path, max_total_bytes=_LIMIT, strip_root_dir=True)

    assert (tmp_path / "one" / "a.xml").exists()
    assert (tmp_path / "two" / "b.xml").exists()


def test_strip_root_dir_is_a_noop_when_one_member_sits_at_the_root(tmp_path: Path) -> None:
    """A lone root-level file means there is no wrapper, so nothing is stripped
    and no member is dropped."""
    buf = _zip({"loose.txt": b"x", "wrapper/kept.txt": b"y"})

    result = extract_zip(buf, tmp_path, max_total_bytes=_LIMIT, strip_root_dir=True)

    assert result.file_count == 2
    assert (tmp_path / "loose.txt").exists()
    assert (tmp_path / "wrapper" / "kept.txt").exists()


# ══ extract_archive: user uploads (any format) ═══════════════════════

import gzip  # noqa: E402
import lzma  # noqa: E402

from mismapi.core.archive import ExtractLimits, detect_archive_format, extract_archive  # noqa: E402

_LIMITS = ExtractLimits(max_total_bytes=_LIMIT)


def _tar(members: dict[str, bytes], mode: str = "w:gz") -> io.BytesIO:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode=mode) as tf:  # type: ignore[call-overload]
        for name, data in members.items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tf.addfile(info, io.BytesIO(data))
    buf.seek(0)
    return buf


def _tar_infos(infos: list[tuple[tarfile.TarInfo, bytes | None]]) -> io.BytesIO:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tf:
        for info, data in infos:
            if data is None:
                tf.addfile(info)
            else:
                info.size = len(data)
                tf.addfile(info, io.BytesIO(data))
    buf.seek(0)
    return buf


def _files(root: Path) -> list[str]:
    return sorted(str(p.relative_to(root)) for p in root.rglob("*") if p.is_file())


def _upload(buf: io.BytesIO, dest: Path, **kwargs: object):  # type: ignore[no-untyped-def]
    return extract_archive(buf, dest, limits=_LIMITS, strip_root_dir=True, **kwargs)  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("make", "expected"),
    [
        (lambda: _zip({"a": b"1"}), "zip"),
        (lambda: _tar({"a": b"1"}, "w"), "tar"),
        (lambda: _tar({"a": b"1"}, "w:gz"), "tar"),
        (lambda: _tar({"a": b"1"}, "w:bz2"), "tar"),
        (lambda: _tar({"a": b"1"}, "w:xz"), "tar"),
        (lambda: io.BytesIO(gzip.compress(b"a lone gzip, not a tar")), "tar"),
        (lambda: io.BytesIO(b"7z\xbc\xaf\x27\x1c" + b"\0" * 64), None),
        (lambda: io.BytesIO(b"plain text"), None),
    ],
)
def test_format_is_detected_by_content(make, expected) -> None:  # type: ignore[no-untyped-def]
    fh = make()
    assert detect_archive_format(fh) == expected
    assert fh.tell() == 0


@pytest.mark.parametrize("mode", ["w", "w:gz", "w:bz2", "w:xz"])
def test_every_tar_flavour_extracts_flat(tmp_path: Path, mode: str) -> None:
    result = _upload(_tar({"repo-main/src/a.py": b"x", "repo-main/README": b"hi"}, mode), tmp_path)
    assert result.file_count == 2
    assert _files(tmp_path) == ["README", "src/a.py"]


def test_unsupported_and_empty_archives(tmp_path: Path) -> None:
    with pytest.raises(APIError) as unsupported:
        _upload(io.BytesIO(b"not an archive"), tmp_path)
    with pytest.raises(APIError) as empty:
        _upload(_zip({"__MACOSX/._a": b"", ".DS_Store": b""}), tmp_path)
    assert (unsupported.value.status_code, unsupported.value.code) == (415, "unsupported_archive")
    assert (empty.value.status_code, empty.value.code) == (422, "archive_empty")


def test_macos_junk_and_git_are_dropped_and_root_still_stripped(tmp_path: Path) -> None:
    buf = _zip(
        {
            "proj/model.py": b"m",
            "proj/.DS_Store": b"",
            "proj/._model.py": b"",
            "proj/.git/config": b"[core] fsmonitor = evil",
            "__MACOSX/proj/._model.py": b"",
        }
    )
    result = _upload(buf, tmp_path)
    assert _files(tmp_path) == ["model.py"]
    assert result.skipped == 4


def test_windows_backslash_paths_and_folder_entries(tmp_path: Path) -> None:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        info = zipfile.ZipInfo("proj\\")
        info.create_system, info.external_attr = 0, 0x10
        zf.writestr(info, b"")
        zf.writestr("proj\\src\\a.py", b"a")
        zf.writestr("proj\\b.py", b"b")
    buf.seek(0)
    _upload(buf, tmp_path)
    assert _files(tmp_path) == ["b.py", "src/a.py"]


@pytest.mark.parametrize("name", ["../evil.txt", "a/../../evil.txt", "/etc/evil", "C:/evil"])
def test_escaping_names_are_skipped_not_rewritten(tmp_path: Path, name: str) -> None:
    dest = tmp_path / "d"
    extract_archive(_zip({name: b"x", "ok.txt": b"y"}), dest, limits=_LIMITS)
    assert _files(dest) == ["ok.txt"]
    assert not (tmp_path / "evil.txt").exists()


def test_tar_links_outside_and_special_files_are_skipped(tmp_path: Path) -> None:
    out = tarfile.TarInfo("passwd")
    out.type, out.linkname = tarfile.SYMTYPE, "/etc/passwd"
    up = tarfile.TarInfo("up")
    up.type, up.linkname = tarfile.SYMTYPE, "../../secret"
    dev = tarfile.TarInfo("dev")
    dev.type = tarfile.CHRTYPE
    inside = tarfile.TarInfo("docs/link.md")
    inside.type, inside.linkname = tarfile.SYMTYPE, "../README.md"
    buf = _tar_infos(
        [
            (tarfile.TarInfo("README.md"), b"hi"),
            (out, None),
            (up, None),
            (dev, None),
            (inside, None),
        ]
    )

    _upload(buf, tmp_path)

    assert not (tmp_path / "passwd").exists() and not (tmp_path / "passwd").is_symlink()
    assert not (tmp_path / "up").is_symlink()
    assert not (tmp_path / "dev").exists()
    assert _files(tmp_path) == ["README.md"]  # links are never extracted, even in-folder
    assert not any(p.is_symlink() for p in tmp_path.rglob("*"))


def test_zip_symlink_entries_are_skipped(tmp_path: Path) -> None:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        info = zipfile.ZipInfo("link")
        info.create_system, info.external_attr = 3, 0o120777 << 16
        zf.writestr(info, "/etc/passwd")
        zf.writestr("ok.txt", b"ok")
    buf.seek(0)
    _upload(buf, tmp_path)
    assert _files(tmp_path) == ["ok.txt"]


def test_files_are_never_executable(tmp_path: Path) -> None:
    zbuf = io.BytesIO()
    with zipfile.ZipFile(zbuf, "w") as zf:
        info = zipfile.ZipInfo("run.sh")
        info.create_system, info.external_attr = 3, 0o104755 << 16
        zf.writestr(info, "#!/bin/sh\n")
        zf.writestr("x.txt", b"x")
    zbuf.seek(0)
    tool = tarfile.TarInfo("bin/tool")
    tool.mode = 0o4755

    extract_archive(zbuf, tmp_path / "z", limits=_LIMITS)
    extract_archive(_tar_infos([(tool, b"\x7fELF")]), tmp_path / "t", limits=_LIMITS)

    for path in (tmp_path / "z" / "run.sh", tmp_path / "t" / "bin" / "tool"):
        assert path.stat().st_mode & 0o7777 == 0o644


def test_existing_folders_keep_their_mode(tmp_path: Path) -> None:
    """A GitHub re-import must not chmod folders it did not create (they may
    belong to tusd or the annotation job, and chmod would fail)."""
    (tmp_path / "metadata-package").mkdir(mode=0o700)
    (tmp_path / "metadata-package").chmod(0o700)

    extract_tarball(
        _tar({"repo/a.py": b"a"}), tmp_path, max_total_bytes=_LIMIT, strip_root_dir=True
    )

    assert (tmp_path / "metadata-package").stat().st_mode & 0o7777 == 0o700


def test_permission_errors_are_not_reported_as_a_corrupt_archive(tmp_path: Path) -> None:
    dest = tmp_path / "ro"
    dest.mkdir()
    dest.chmod(0o500)
    try:
        with pytest.raises(PermissionError):
            extract_tarball(_tar({"a.txt": b"a"}), dest, max_total_bytes=_LIMIT)
    finally:
        dest.chmod(0o700)


@pytest.mark.parametrize(
    ("flag", "method", "code"),
    [(0x1, None, "archive_encrypted"), (None, 9, "unsupported_compression")],
)
def test_encrypted_and_deflate64_zips_are_422(tmp_path: Path, flag, method, code) -> None:  # type: ignore[no-untyped-def]
    raw = bytearray(_zip({"a.txt": b"data"}).getvalue())
    local, central = raw.find(b"PK\x03\x04"), raw.find(b"PK\x01\x02")
    if flag is not None:
        struct.pack_into("<H", raw, local + 6, flag)
        struct.pack_into("<H", raw, central + 8, flag)
    if method is not None:
        struct.pack_into("<H", raw, local + 8, method)
        struct.pack_into("<H", raw, central + 10, method)
    with pytest.raises(APIError) as exc:
        _upload(io.BytesIO(bytes(raw)), tmp_path)
    assert (exc.value.status_code, exc.value.code) == (422, code)
    assert _files(tmp_path) == []


@pytest.mark.parametrize("mode", ["w:gz", "w:bz2", "w:xz"])
def test_corrupt_compressed_tar_is_422_and_nothing_written(tmp_path: Path, mode: str) -> None:
    payload = bytes(range(256)) * 2000
    raw = bytearray(_tar({"a.bin": payload, "b.bin": payload[::-1]}, mode).getvalue())
    mid = len(raw) // 2
    raw[mid : mid + 64] = bytes(b ^ 0xFF for b in raw[mid : mid + 64])

    with pytest.raises(APIError) as exc:
        extract_archive(io.BytesIO(bytes(raw)), tmp_path, limits=_LIMITS)

    assert (exc.value.status_code, exc.value.code) == (422, "invalid_archive")
    assert _files(tmp_path) == []


def test_corrupt_targz_detected_as_tar_is_422(tmp_path: Path) -> None:
    """A gzip whose damage is past the first header: checksum caught before writing."""
    payload = bytes(range(256)) * 4000
    raw = bytearray(_tar({"a.bin": payload, "b.bin": payload[::-1]}, "w:gz").getvalue())
    raw[-20:-12] = b"\0" * 8  # the gzip trailer's CRC
    with pytest.raises(APIError) as exc:
        extract_archive(io.BytesIO(bytes(raw)), tmp_path, limits=_LIMITS)
    assert (exc.value.status_code, exc.value.code) == (422, "invalid_archive")
    assert _files(tmp_path) == []


def test_tar_header_bomb_is_refused_with_bounded_memory(tmp_path: Path) -> None:
    import tracemalloc

    header = tarfile.TarInfo("././@LongLink")
    header.type, header.size = tarfile.GNUTYPE_LONGNAME, 64 * 1024 * 1024
    comp = lzma.LZMACompressor()
    parts = [comp.compress(header.tobuf(format=tarfile.GNU_FORMAT))]
    parts += [comp.compress(b"\0" * (1024 * 1024)) for _ in range(64)]
    parts += [comp.compress(b"\0" * 1024), comp.flush()]
    bomb = io.BytesIO(b"".join(parts))

    tracemalloc.start()
    try:
        with pytest.raises(APIError) as exc:
            extract_archive(bomb, tmp_path, limits=_LIMITS)
        _, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    assert (exc.value.status_code, exc.value.code) == (422, "invalid_archive")
    # Bounded by the 8MiB header cap and tarfile's copies, not the 64MiB claimed.
    assert peak < 32 * 1024 * 1024


def test_padding_bomb_is_capped(tmp_path: Path) -> None:
    raw = _tar({"a.txt": b"a"}, "w").getvalue() + b"\0" * (80 * 1024 * 1024)
    limits = ExtractLimits(max_total_bytes=1024, max_members=1)
    with pytest.raises(APIError) as exc:
        extract_archive(io.BytesIO(gzip.compress(raw)), tmp_path, limits=limits)
    assert (exc.value.status_code, exc.value.code) == (413, "archive_too_large")


def test_member_count_and_size_limits(tmp_path: Path) -> None:
    few = ExtractLimits(max_total_bytes=_LIMIT, max_members=3)
    small = ExtractLimits(max_total_bytes=100)
    with pytest.raises(APIError) as count:
        extract_archive(_tar({f"f{i}": b"" for i in range(10)}, "w:xz"), tmp_path, limits=few)
    with pytest.raises(APIError) as size:
        extract_archive(_zip({"big": b"x" * 500}), tmp_path, limits=small)
    assert count.value.code == "archive_too_many_files"
    assert size.value.code == "archive_too_large"
    assert _files(tmp_path) == []


def test_names_with_control_characters_are_skipped(tmp_path: Path) -> None:
    """e.g. the macOS "Icon\\r" file often committed to repos must not fail an import."""
    result = _upload(_zip({"Icon\r": b"", "evil\nname.txt": b"x", "ok.txt": b"y"}), tmp_path)
    assert _files(tmp_path) == ["ok.txt"]
    assert result.skipped == 2


def test_reserved_top_level_names_are_dropped(tmp_path: Path) -> None:
    _upload(_zip({".uploads/x.info": b"{}", ".extract-1/a": b"a", "keep.txt": b"k"}), tmp_path)
    assert _files(tmp_path) == ["keep.txt"]


def test_pax_global_header_bomb_is_refused(tmp_path: Path) -> None:
    """Many small global pax records would be copied into every member."""
    buf = io.BytesIO()
    with tarfile.open(
        fileobj=buf,
        mode="w:gz",
        format=tarfile.PAX_FORMAT,
        pax_headers={f"k{i}": "v" for i in range(1000)},
    ) as tf:
        for i in range(3):
            info = tarfile.TarInfo(f"f{i}")
            info.pax_headers = {"comment": "x"}
            tf.addfile(info, io.BytesIO(b""))
    buf.seek(0)

    with pytest.raises(APIError) as exc:
        extract_archive(buf, tmp_path, limits=_LIMITS)

    assert (exc.value.status_code, exc.value.code) == (422, "invalid_archive")


def test_github_style_pax_global_header_is_fine(tmp_path: Path) -> None:
    buf = io.BytesIO()
    with tarfile.open(
        fileobj=buf, mode="w:gz", format=tarfile.PAX_FORMAT, pax_headers={"comment": "abc123"}
    ) as tf:
        info = tarfile.TarInfo("repo-abc123/a.py")
        info.size = 1
        tf.addfile(info, io.BytesIO(b"a"))
    buf.seek(0)
    extract_tarball(buf, tmp_path, max_total_bytes=_LIMIT, strip_root_dir=True)
    assert _files(tmp_path) == ["a.py"]


def test_tar_hardlinks_are_skipped_even_when_the_target_is_missing(tmp_path: Path) -> None:
    missing = tarfile.TarInfo("r/h")
    missing.type, missing.linkname = tarfile.LNKTYPE, "nope"
    ok = tarfile.TarInfo("r/h2")
    ok.type, ok.linkname = tarfile.LNKTYPE, "r/a"

    result = _upload(
        _tar_infos([(tarfile.TarInfo("r/a"), b"a"), (missing, None), (ok, None)]), tmp_path
    )

    assert _files(tmp_path) == ["a"]
    assert (result.file_count, result.skipped) == (1, 2)


def test_zip_entry_count_is_checked_before_reading_the_directory(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def explode(*_a: object, **_k: object) -> None:
        raise AssertionError("ZipFile should not have been opened")

    buf = _zip({f"f{i}": b"" for i in range(10)})
    monkeypatch.setattr("mismapi.core.archive.zipfile.ZipFile", explode)
    with pytest.raises(APIError) as exc:
        extract_archive(buf, tmp_path, limits=ExtractLimits(max_total_bytes=_LIMIT, max_members=3))
    assert exc.value.code == "archive_too_many_files"


def test_upstream_archives_keep_502_for_encrypted_zips(tmp_path: Path) -> None:
    raw = bytearray(_zip({"a.txt": b"data"}).getvalue())
    struct.pack_into("<H", raw, raw.find(b"PK\x03\x04") + 6, 1)
    struct.pack_into("<H", raw, raw.find(b"PK\x01\x02") + 8, 1)
    with pytest.raises(APIError) as exc:
        extract_zip(io.BytesIO(bytes(raw)), tmp_path, max_total_bytes=_LIMIT)
    assert exc.value.status_code == 502


def test_a_lone_gzip_fails_as_corrupt_not_as_a_500(tmp_path: Path) -> None:
    with pytest.raises(APIError) as exc:
        _upload(io.BytesIO(gzip.compress(b"name,value\n1,2\n")), tmp_path)
    assert (exc.value.status_code, exc.value.code) == (422, "invalid_archive")
