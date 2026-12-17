"""
Internal endpoints invoked by infrastructure components (not end users).

Currently exposes a single tusd hook endpoint:

* `POST /api/internal/tusd/hooks` — wired to tusd's HTTP hook URL
  (`--hooks-http`). tusd posts every enabled hook event to this one
  endpoint and identifies the event in the `Type` field of the
  `HookRequest` envelope. We dispatch on that field:

  - `pre-create`: the client supplies an `upload_token` value (minted by
    this API, stored in Redis for `UPLOAD_TOKEN_TTL_SECONDS`), `resource_id`,
    and `filename` in tus upload metadata. We consume claims via
    `UploadSessionStoreService.consume_upload_token` (atomically deleting the key so the
    token is single-use). We then build an `AuthenticatedPrincipal` from
    `claims.user_id`, reject the upload if the declared size exceeds
    `claims.max_bytes`, then call `RegistryService.get_resource_and_assert_ownership`
    so the user owns the model registry row for `resource_id`. Before allowing
    the upload through, we atomically claim a Redis lock on
    `(resource_id, filename)` (`try_lock_filename`) and only then check that
    no file already exists at the destination path. This closes the TOCTOU
    window between the existence check and tusd actually writing the file:
    two concurrent uploads of the same `(resource_id, filename)` cannot both
    pass through. On success, the file is stored flat at
    `{resource_id}/{version}/{filename}`. On ownership failure, invalid
    filename, lock contention, or filename collision, we return `HookResponse`
    with `RejectUpload=True` so tusd aborts the upload.
  - `post-finish`: fires server-to-server after the upload completes. We look
    up the tus upload ID captured during `pre-create`, reconstruct the principal
    that authorized the upload, require that the hook's resource_id still matches
    the stored upload record, and re-check ownership before stamping
    `metadata['upload_status'] = 'UPLOAD_COMPLETE'` on the model resource. We
    then release the `(resource_id, filename)` lock via CAS so it doesn't sit
    until TTL after a normal completion. When `upload_token` is still present in
    upload metadata, the token key is removed from Redis (`revoke_upload_token`)
    as a harmless best-effort cleanup. Production deployments must keep this
    endpoint reachable only from tusd inside the cluster so public traffic cannot
    forge the `post-finish` hook, but the attack surface is limited since it
    requires an upload session to be in progress and the client must pass the
    upload_id in the hook request.
  - `pre-terminate`: fires when a client DELETEs an in-flight tus upload. We
    look up the stored upload record, release the `(resource_id, filename)`
    lock so the slot frees up immediately (otherwise it would sit until TTL),
    and delete the upload record. We never set `RejectTermination=True`: the
    user asked tusd to clean up and we let it. Enabling this event in
    `--hooks-enabled-events` on the tusd deployment is recommended so
    abandoned uploads don't block re-uploads of the same filename for the
    full `TUS_UPLOAD_TTL_SECONDS` window.
  - any other event type: 200 no-op. tusd should only POST events that
    are listed in `--hooks-enabled-events`, but we tolerate unknown
    events to stay forward-compatible.

The endpoint accepts the full tusd `HookRequest` envelope as JSON and
returns the `HookResponse` shape (with `RejectUpload` and `HTTPResponse`)
tusd expects: see https://tus.github.io/tusd/advanced-topics/hooks/.

This endpoint is intentionally mounted under `/api/internal` (not
`/api/v1`) because the v1 router enforces a blanket `require_principal`
dependency: it does not fit `post-finish` (no user in the request) and it
does not fit `pre-create`, which authenticates via upload metadata and the
session store instead of `Authorization` / session cookies on the hook
request.
"""

from __future__ import annotations

import json
import logging
import uuid
from pathlib import Path

from fastapi import APIRouter

from mismapi.api.v1.models import _model_response
from mismapi.auth.base import (
    AuthenticatedPrincipal,
)
from mismapi.core.deps import (
    RegistryServiceDep,
    SettingsDep,
    UploadSessionStoreServiceDep,
)
from mismapi.core.errors import APIError
from mismapi.schemas.auth import TusUploadRecord, UploadTokenClaims
from mismapi.schemas.registry import BuildResultCallback, RegisterModelResponse
from mismapi.schemas.tus import (
    FileInfoChanges,
    Storage,
    TusHookRequest,
    TusHookResponse,
    TusHTTPResponse,
)
from mismapi.services.registry_service import RegistryService
from mismapi.services.upload_session_store_service import UploadSessionStoreService
from mismapi.utils import sanitize_upload_filename, upload_dir

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/internal", tags=["Internal"], include_in_schema=False)

RESOURCE_ID_METADATA_KEY = "resource_id"
FILENAME_METADATA_KEY = "filename"
"""
Metadata keys that tus clients (web, CLI) MUST set when creating an upload.
Without `resource_id` we cannot bind the upload to a registry resource for
ownership checks. Without `filename` we cannot preserve the user's original
file basename in tusd storage. `pre-create` also requires metadata key
`upload_token` (see module docstring).
"""

TUSD_HOOK_PRE_CREATE = "pre-create"
TUSD_HOOK_POST_FINISH = "post-finish"
TUSD_HOOK_PRE_TERMINATE = "pre-terminate"


def _reject_upload(*, upload_id: str, status_code: int, code: str, detail: str) -> TusHookResponse:
    logger.info(
        "tus_authorize_rejected upload_id=%s status=%s code=%s detail=%s",
        upload_id,
        status_code,
        code,
        detail,
    )
    return TusHookResponse(
        RejectUpload=True,
        HTTPResponse=TusHTTPResponse(
            StatusCode=status_code,
            Body=json.dumps({"error": {"code": code, "detail": detail}}),
            Header={"Content-Type": "application/json"},
        ),
    )


def _extract_sanitized_filename(payload: TusHookRequest) -> str:
    raw_filename = payload.event.upload.metadata.get(FILENAME_METADATA_KEY, "").strip()
    if not raw_filename:
        raise APIError(
            status_code=400,
            code="missing_filename",
            detail="Upload filename is missing. Please choose a file and try again.",
        )

    filename = sanitize_upload_filename(raw_filename)
    if filename is None:
        raise APIError(
            status_code=400,
            code="invalid_filename",
            detail="Upload filename is not valid. Please rename the file and try again.",
        )
    return filename


def _assert_upload_file_does_not_exist(storage_mount_path: str, upload_file_path: str) -> None:
    mount_root = Path(storage_mount_path).resolve()
    target_path = (mount_root / upload_file_path).resolve()
    if not target_path.is_relative_to(mount_root):
        raise APIError(
            status_code=400,
            code="upload_path_invalid",
            detail="Upload file path resolves outside the storage mount.",
        )

    if target_path.exists() or target_path.is_symlink():
        raise APIError(
            status_code=409,
            code="upload_file_exists",
            detail=(
                f"A file named '{target_path.name}' already exists for this model. "
                "Please choose a different filename or remove the existing file before uploading."
            ),
        )


def _extract_resource_id(payload: TusHookRequest) -> str:
    resource_id = payload.event.upload.metadata.get(RESOURCE_ID_METADATA_KEY, "").strip()
    if not resource_id:
        raise APIError(
            status_code=400,
            code="missing_resource_id",
            detail=(f"tus upload metadata is missing required key '{RESOURCE_ID_METADATA_KEY}'."),
        )
    return resource_id


def _principal_for_user_id(user_id: str) -> AuthenticatedPrincipal:
    return AuthenticatedPrincipal(
        subject=user_id,
        issuer="discovery-api",
        audience="discovery-api",
        scopes=set(),
    )


def _not_authorized_tus_upload_error(upload_id: str) -> APIError:
    logger.warning("tus_upload_not_authorized upload_id=%s", upload_id)
    return APIError(
        status_code=403,
        code="not_authorized",
        detail="Upload does not exist or is not authorized for this resource.",
    )


def _check_allowed_path(
    claims: UploadTokenClaims, expected_allowed_path: str, upload_id: str
) -> bool:
    if claims.allowed_path != expected_allowed_path:
        logger.debug(
            "tus_authorize_failed upload_id=%s allowed_path=%s expected_allowed_path=%s",
            upload_id,
            claims.allowed_path,
            expected_allowed_path,
        )
        return False
    return True


async def _handle_pre_create(
    payload: TusHookRequest,
    upload_session_store: UploadSessionStoreService,
    service: RegistryService,
    storage_mount_path: str,
    tusd_storage_root: str = "",
) -> TusHookResponse:
    """
    Return a successful `HookResponse` when the principal owns the model, the
    file is within the allowed number of bytes, the upload token is valid, and
    the file path is within the allowed file path from the upload token.

    Expected auth/validation failures are represented as tus-native
    `RejectUpload` responses. That keeps the hook HTTP status 2xx so tusd can
    return the intended client-facing status instead of treating the hook call
    itself as a failed internal dependency.
    """
    metadata = payload.event.upload.metadata
    upload_token = metadata.get("upload_token")
    upload_id = payload.event.upload.id or ""
    if not upload_token:
        return _reject_upload(
            upload_id=upload_id,
            status_code=400,
            code="missing_upload_token",
            detail="Upload token is missing.",
        )

    # Extract resource ID and filename from the payload
    try:
        resource_id = _extract_resource_id(payload)
        filename = _extract_sanitized_filename(payload)
    except APIError as exc:
        return _reject_upload(
            upload_id=upload_id,
            status_code=exc.status_code,
            code=exc.code,
            detail=exc.detail,
        )

    # Verify the upload token and extract claims
    try:
        claims: UploadTokenClaims = await upload_session_store.consume_upload_token(upload_token)
    except APIError as exc:
        return _reject_upload(
            upload_id=upload_id,
            status_code=exc.status_code,
            code=exc.code,
            detail=exc.detail,
        )

    principal = _principal_for_user_id(claims.user_id)

    # Verify the file size is within the allowed limit
    if payload.event.upload.size is None or (payload.event.upload.size > claims.max_bytes):
        return _reject_upload(
            upload_id=upload_id,
            status_code=413,
            code="upload_exceeds_permitted_size",
            detail="Upload exceeds permitted size",
        )

    # Fetch first so the destination dir can include the resource's version; the
    # ownership check doubles as authorization.
    try:
        resource = service.get_resource_and_assert_ownership(principal, resource_id=resource_id)
    except APIError as exc:
        return _reject_upload(
            upload_id=upload_id,
            status_code=exc.status_code,
            code=exc.code,
            detail=exc.detail,
        )

    base_file_dir = upload_dir(resource_id, resource.version)

    # Verify the upload path is allowed (token's allowed_path must match the
    # resource's current <resource_id>/<version> destination).
    if not _check_allowed_path(claims, base_file_dir, upload_id):
        return _reject_upload(
            upload_id=upload_id,
            status_code=403,
            code="upload_path_invalid",
            detail="Upload file does not have expected resource ID",
        )

    upload_file_path = f"{base_file_dir}/{filename}"
    tus_upload_id = f"{base_file_dir}/.uploads/{uuid.uuid4().hex}"

    # Atomically reserve (resource_id, filename) before the on-disk existence
    # check so two concurrent pre-create hooks for the same target file can't
    # both pass the check and overwrite each other's bytes. The tus upload ID
    # we just synthesized doubles as the CAS owner for the eventual release.
    lock_acquired = await upload_session_store.try_lock_filename(
        resource_id=resource_id,
        filename=filename,
        owner=tus_upload_id,
    )
    if not lock_acquired:
        return _reject_upload(
            upload_id=upload_id,
            status_code=409,
            code="upload_in_progress",
            detail=(
                f"Another upload for '{filename}' is already in progress for this model. "
                "Please wait for it to finish, cancel it, or choose a different filename."
            ),
        )

    try:
        _assert_upload_file_does_not_exist(storage_mount_path, upload_file_path)
    except APIError as exc:
        await upload_session_store.release_filename_lock(
            resource_id=resource_id,
            filename=filename,
            owner=tus_upload_id,
        )
        return _reject_upload(
            upload_id=upload_id,
            status_code=exc.status_code,
            code=exc.code,
            detail=exc.detail,
        )

    try:
        await upload_session_store.register_upload(
            tus_upload_id,
            user_id=claims.user_id,
            resource_id=resource_id,
            filename=filename,
        )
    except APIError as exc:
        await upload_session_store.release_filename_lock(
            resource_id=resource_id,
            filename=filename,
            owner=tus_upload_id,
        )
        return _reject_upload(
            upload_id=upload_id,
            status_code=exc.status_code,
            code=exc.code,
            detail=exc.detail,
        )

    logger.debug(
        "tus_authorize_ok resource_id=%s subject=%s upload_id=%s tus_upload_id=%s upload_path=%s",
        resource_id,
        principal.subject,
        upload_id,
        tus_upload_id,
        upload_file_path,
    )

    # tusd writes the data to an absolute Storage.Path as given, but joins a
    # relative one onto its --upload-dir (see TUSD_STORAGE_ROOT in settings).
    storage_path = (
        f"{tusd_storage_root.rstrip('/')}/{upload_file_path}"
        if tusd_storage_root
        else upload_file_path
    )
    return TusHookResponse(
        ChangeFileInfo=FileInfoChanges(
            ID=tus_upload_id,
            Storage=Storage(Path=storage_path),
        )
    )


async def _handle_post_finish(
    payload: TusHookRequest,
    service: RegistryService,
    upload_session_store: UploadSessionStoreService,
) -> TusHookResponse:
    """
    Mark the upload complete in the registry and drop the upload token from
    Redis when tusd still forwards it in metadata (so the slot does not linger
    until TTL after a successful upload).
    """
    upload_id = payload.event.upload.id or ""
    if not upload_id:
        raise APIError(
            status_code=400,
            code="missing_upload_id",
            detail="tus post-finish hook is missing the upload ID.",
        )

    resource_id = _extract_resource_id(payload)
    upload_record: TusUploadRecord | None = await upload_session_store.get_upload_session(upload_id)
    if upload_record is None or upload_record.resource_id != resource_id:
        raise _not_authorized_tus_upload_error(upload_id)

    principal = _principal_for_user_id(upload_record.user_id)
    service.mark_upload_complete(principal, resource_id=resource_id)
    await upload_session_store.delete_upload_session(upload_id)

    # Release the (resource_id, filename) lock acquired in pre-create so the
    # filename frees up immediately on normal completion instead of waiting for
    # the lock TTL. CAS-keyed on the upload ID so we never release a different
    # upload's lock.
    await upload_session_store.release_filename_lock(
        resource_id=resource_id,
        filename=upload_record.filename,
        owner=upload_id,
    )

    upload_token = payload.event.upload.metadata.get("upload_token")
    if upload_token:
        await upload_session_store.revoke_upload_token(upload_token)

    logger.debug(
        "tus_complete_ok resource_id=%s subject=%s upload_id=%s size=%s",
        resource_id,
        principal.subject,
        upload_id,
        payload.event.upload.size,
    )
    return TusHookResponse()


async def _handle_pre_terminate(
    payload: TusHookRequest,
    upload_session_store: UploadSessionStoreService,
) -> TusHookResponse:
    """
    Release the `(resource_id, filename)` lock and drop the upload record when
    a client terminates an in-flight tus upload (DELETE on the upload URL).

    We never set `RejectTermination=True`: the client asked tusd to clean up
    the bytes and we let it. If we don't have a record for the upload (e.g. it
    was never created through our pre-create hook, or our record already
    expired), we still allow termination. The lock release is best-effort
    and keyed on the upload ID, so an already-released or already-expired lock
    is a no-op.
    """
    upload_id = payload.event.upload.id or ""
    if not upload_id:
        logger.info("tus_pre_terminate_missing_upload_id")
        return TusHookResponse()

    upload_record: TusUploadRecord | None = await upload_session_store.get_upload_session(upload_id)
    if upload_record is None:
        logger.info("tus_pre_terminate_unknown_upload_id upload_id=%s", upload_id)
        return TusHookResponse()

    await upload_session_store.release_filename_lock(
        resource_id=upload_record.resource_id,
        filename=upload_record.filename,
        owner=upload_id,
    )
    await upload_session_store.delete_upload_session(upload_id)

    logger.debug(
        "tus_terminate_ok resource_id=%s upload_id=%s",
        upload_record.resource_id,
        upload_id,
    )
    return TusHookResponse()


@router.post(
    "/tusd/hooks",
    response_model=TusHookResponse,
    response_model_by_alias=True,
    response_model_exclude_none=True,
)
async def tusd_hooks(
    payload: TusHookRequest,
    upload_session_store: UploadSessionStoreServiceDep,
    service: RegistryServiceDep,
    settings: SettingsDep,
) -> TusHookResponse:
    """
    Unified tusd HTTP hook endpoint.

    tusd is configured with a single `--hooks-http` URL pointing here and
    dispatches every enabled event to it. The event name lives in the
    `Type` field of the envelope; per-event behavior is handled by the
    `_handle_*` helpers above.

    """
    event_type = payload.type

    if event_type == TUSD_HOOK_PRE_CREATE:
        return await _handle_pre_create(
            payload,
            upload_session_store,
            service,
            settings.irods_mount_path,
            settings.tusd_storage_root,
        )

    if event_type == TUSD_HOOK_POST_FINISH:
        return await _handle_post_finish(payload, service, upload_session_store)

    if event_type == TUSD_HOOK_PRE_TERMINATE:
        return await _handle_pre_terminate(payload, upload_session_store)

    logger.info(
        "tusd_hook_ignored type=%s upload_id=%s",
        event_type,
        payload.event.upload.id,
    )
    return TusHookResponse()


@router.post("/builds", response_model=RegisterModelResponse)
async def build_result_callback(
    payload: BuildResultCallback,
    service: RegistryServiceDep,
) -> RegisterModelResponse:
    """Env-build result callback from the execution API.

    No app-level auth, same as the tusd hooks: public ingress blocks
    ``/api/internal`` and a NetworkPolicy admits only the exec pods.
    """
    logger.info(
        "build_result_callback resource_id=%s run_id=%s outcome=%s ladder=%s "
        "failure_class=%s attempts=%d",
        payload.resource_id,
        payload.run_id,
        payload.outcome,
        payload.ladder_reached,
        payload.failure_class,
        len(payload.attempts),
    )
    return _model_response(service.apply_build_result(payload))
