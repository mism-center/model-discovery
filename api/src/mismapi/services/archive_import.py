"""Extract a user-uploaded archive into its model's folder, then finish like a GitHub import.

The archive arrives through tus at ``<mount>/<id>/<version>/<filename>``.
``POST /models/{id}/upload/extract`` runs :func:`run_extract_job` as a
background task: it extracts into the model's folder (overwriting same-named
files, as the GitHub import does) and deletes the archive. The model was
already marked complete by tus post-finish; the UI then starts annotation.
"""

from __future__ import annotations

import asyncio
import logging
import os
from datetime import UTC, datetime
from pathlib import Path

from redis.asyncio.lock import Lock
from redis.exceptions import LockError

from mismapi.core.archive import ExtractLimits, extract_archive
from mismapi.core.errors import APIError
from mismapi.schemas.archive_import import (
    ArchiveExtractError,
    ArchiveExtractJob,
    ArchiveExtractResult,
)
from mismapi.services.upload_session_store_service import UploadSessionStoreService

logger = logging.getLogger(__name__)

_RETRY_HINT = "Upload the archive again to retry."


async def run_extract_job(
    job: ArchiveExtractJob,
    *,
    dest_dir: Path,
    location_uri: str,
    limits: ExtractLimits,
    store: UploadSessionStoreService,
    lock: Lock,
    job_ttl_seconds: int,
) -> None:
    """Background task: extract in a thread, record the outcome, release the lock."""
    try:
        result = await asyncio.to_thread(_extract, job, dest_dir, location_uri, limits)
        job = job.model_copy(update={"state": "succeeded", "result": result})
    except APIError as exc:
        error = ArchiveExtractError(code=exc.code, detail=exc.detail, status_code=exc.status_code)
        job = job.model_copy(update={"state": "failed", "error": error})
    except Exception:
        logger.exception("archive_extract_crashed model=%s job=%s", job.model_id, job.job_id)
        error = ArchiveExtractError(
            code="extract_internal_error", detail="Extraction failed unexpectedly.", status_code=500
        )
        job = job.model_copy(update={"state": "failed", "error": error})
    finally:
        job = job.model_copy(update={"finished_at": datetime.now(UTC)})
        try:
            await store.save_extract_job(job, ttl_seconds=job_ttl_seconds)
        finally:
            try:
                await lock.release()
            except LockError:
                logger.warning("archive_extract_lock_expired model=%s", job.model_id)


def _extract(
    job: ArchiveExtractJob, dest_dir: Path, location_uri: str, limits: ExtractLimits
) -> ArchiveExtractResult:
    archive = dest_dir / job.filename
    # Out of the way under a reserved name (never extracted), so no archive
    # member can overwrite the file while it is being read.
    reading = dest_dir / f".extract-{job.job_id}"
    os.replace(archive, reading)
    try:
        with reading.open("rb") as fh:
            extracted = extract_archive(fh, dest_dir, limits=limits, strip_root_dir=True)
    except APIError as exc:
        reading.unlink(missing_ok=True)  # uploading a fixed archive is the retry
        raise APIError(
            status_code=exc.status_code, code=exc.code, detail=f"{exc.detail} {_RETRY_HINT}"
        ) from exc
    except Exception as exc:
        reading.unlink(missing_ok=True)
        logger.exception("archive_extract_crashed model=%s job=%s", job.model_id, job.job_id)
        raise APIError(
            status_code=500,
            code="extract_failed",
            detail=f"Extraction failed unexpectedly. {_RETRY_HINT}",
        ) from exc
    reading.unlink()
    return ArchiveExtractResult(
        files_extracted=extracted.file_count,
        size_bytes=extracted.total_bytes,
        files_skipped=extracted.skipped,
        location_uri=location_uri,
    )
