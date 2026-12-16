from pathvalidate import sanitize_filename

from mismapi.utils.dict_utils import get_string_or_empty_from_dict
from mismapi.utils.url_utils import merge_query_params


def upload_dir(resource_id: str, version: str) -> str:
    """Deterministic storage dir for a resource's uploaded files: ``<resource_id>/<version>``.

    The mount already namespaces models and datasets, so the resource id alone is
    enough — no ``models/`` prefix. Single source of truth for the upload
    destination: used at token mint, in the tus pre-create hook, and when
    reconciling ``location_uri`` on completion. A blank version degrades to
    ``<resource_id>`` (no trailing version segment).
    """
    version = (version or "").strip()
    parts = [resource_id] + ([version] if version else [])
    return "/".join(parts)


def sanitize_upload_filename(raw_filename: str) -> str | None:
    """The on-disk name tus stores an upload under, or None if nothing usable remains.

    Shared by the tus pre-create hook (which picks the name) and archive
    extraction (which must find the same file from the name the client sent).
    """
    raw_filename = raw_filename.strip()
    if not raw_filename:
        return None
    filename = str(
        sanitize_filename(
            raw_filename,
            replacement_text="_",
            platform="universal",
            max_len=255,
            validate_after_sanitize=True,
        )
    ).strip()
    if not filename or filename in {".", ".."}:
        return None
    return filename


__all__ = [
    "upload_dir",
    "get_string_or_empty_from_dict",
    "merge_query_params",
    "sanitize_upload_filename",
]
