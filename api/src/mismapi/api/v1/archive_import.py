"""Extract a tus-uploaded archive into its model's folder.

``POST /models/{model_id}/upload/extract`` returns 202 and extracts in a
background task (a large archive outlasts the 30s ingress timeout); ``GET`` on
the same path reports the job. Once it succeeds the model is in the state a
GitHub import leaves it in, and the UI starts annotation (``POST /runs/{id}``).
"""

from __future__ import annotations

import asyncio
import uuid
from datetime import UTC, datetime
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, status

from mismapi.auth.base import AuthenticatedPrincipalDep
from mismapi.core.archive import ExtractLimits, detect_archive_format
from mismapi.core.deps import (
    RegistryServiceDep,
    SettingsDep,
    UploadSessionStoreServiceDep,
)
from mismapi.core.errors import APIError
from mismapi.schemas.archive_import import (
    ArchiveExtractError,
    ArchiveExtractJob,
    ArchiveExtractRequest,
)
from mismapi.services.archive_import import run_extract_job
from mismapi.utils import sanitize_upload_filename, upload_dir

router = APIRouter()

_PATH = "/models/{model_id}/upload/extract"
# shortcut: the lock is not renewed, so an extraction must finish within an hour
# (and a pod that dies mid-extraction blocks the model until then); renew it if
# extractions get that long.
_LOCK_TTL_SECONDS = 3600
_JOB_TTL_SECONDS = 7 * 24 * 3600


@router.post(_PATH, response_model=ArchiveExtractJob, status_code=status.HTTP_202_ACCEPTED)
async def start_archive_extraction(
    model_id: str,
    body: ArchiveExtractRequest,
    background: BackgroundTasks,
    service: RegistryServiceDep,
    settings: SettingsDep,
    store: UploadSessionStoreServiceDep,
    principal: AuthenticatedPrincipalDep,
) -> ArchiveExtractJob:
    """Start extracting an uploaded .zip / .tar / .tar.gz / .tar.bz2 / .tar.xz.

    Poll ``GET`` on this path until ``state`` is ``succeeded`` or ``failed``.
    """
    resource = service.get_resource_and_assert_ownership(principal, resource_id=model_id)
    filename = sanitize_upload_filename(body.filename)
    if filename is None:
        raise APIError(status_code=422, code="invalid_filename", detail="Invalid filename.")
    folder = Path(settings.irods_mount_path) / upload_dir(resource.id, resource.version)
    dest_dir = await asyncio.to_thread(folder.resolve)  # the mount is slow
    problem = await asyncio.to_thread(_check_archive, dest_dir, filename)
    if problem is not None:
        raise problem

    lock = store.extraction_lock(model_id, ttl_seconds=_LOCK_TTL_SECONDS)
    if not await lock.acquire(blocking=False):
        raise APIError(
            status_code=409,
            code="extract_in_progress",
            detail="An archive is already being extracted for this model.",
        )
    job = ArchiveExtractJob(
        job_id=uuid.uuid4().hex,
        model_id=model_id,
        filename=filename,
        state="running",
        created_at=datetime.now(UTC),
    )
    try:
        await store.save_extract_job(job, ttl_seconds=_JOB_TTL_SECONDS)
    except BaseException:
        await lock.release()  # or the model stays blocked until the lock expires
        raise
    background.add_task(
        run_extract_job,
        job,
        location_uri=upload_dir(resource.id, resource.version),
        dest_dir=dest_dir,
        # Same cap as the GitHub import; ExtractLimits defaults to 50,000 files.
        limits=ExtractLimits(max_total_bytes=settings.upload_max_bytes),
        store=store,
        lock=lock,
        job_ttl_seconds=_JOB_TTL_SECONDS,
    )
    return job


@router.get(_PATH, response_model=ArchiveExtractJob)
async def get_archive_extraction(
    model_id: str,
    service: RegistryServiceDep,
    store: UploadSessionStoreServiceDep,
    principal: AuthenticatedPrincipalDep,
) -> ArchiveExtractJob:
    service.get_resource_and_assert_ownership(principal, resource_id=model_id)
    job = await store.get_extract_job(model_id)
    if job is None:
        raise APIError(status_code=404, code="extract_job_not_found", detail="No extraction yet.")
    if job.state == "running" and not await store.extraction_in_progress(model_id):
        # The lock is held for as long as the job runs; without it the worker died.
        error = ArchiveExtractError(
            code="extract_interrupted",
            detail="Extraction was interrupted. Upload the archive again to retry.",
            status_code=500,
        )
        return job.model_copy(update={"state": "failed", "error": error})
    return job


def _check_archive(dest_dir: Path, filename: str) -> APIError | None:
    """File checks for the POST (run off the event loop: the mount is slow)."""
    archive = dest_dir / filename
    if not archive.is_file() or archive.is_symlink():
        return APIError(
            status_code=404, code="archive_not_found", detail=f"No uploaded file '{filename}'."
        )
    with archive.open("rb") as fh:
        if detect_archive_format(fh) is None:
            return APIError(
                status_code=415,
                code="unsupported_archive",
                detail=f"'{filename}' is not a .zip, .tar, .tar.gz, .tar.bz2 or .tar.xz archive.",
            )
    return None
