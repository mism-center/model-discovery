"""End-to-end tests for POST/GET /models/{id}/upload/extract.

The app runs for real (routing, dependencies, the background task, the file
moves); the registry is a mock that records status changes and Redis is the
in-memory fake from the store tests. TestClient waits for background tasks,
so a job has finished by the time POST returns.
"""

from __future__ import annotations

import io
import tarfile
import zipfile
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from mism_registry.enums import ResourceType, ResourceVersionStatus
from mism_registry.resource import Resource
from redis.asyncio import Redis

from mismapi.core.deps import (
    _get_registry_service,
    _get_upload_session_store_service,
)
from mismapi.core.errors import APIError
from mismapi.schemas.archive_import import ArchiveExtractJob
from mismapi.services.registry_service import RegistryService
from mismapi.services.upload_session_store_service import UploadSessionStoreService
from tests.conftest import build_test_client, make_settings, override_principal
from tests.unit.test_upload_session_store_service import _InMemoryAsyncRedis

MODEL_ID = "model-1"
VERSION = "1.0"
URL = f"/api/v1/models/{MODEL_ID}/upload/extract"


def _zip(members: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, data in members.items():
            zf.writestr(name, data)
    return buf.getvalue()


def _targz(members: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tf:
        for name, data in members.items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tf.addfile(info, io.BytesIO(data))
    return buf.getvalue()


@dataclass
class Harness:
    client: TestClient
    folder: Path
    service: Any
    store: UploadSessionStoreService
    resource: Resource

    def upload(self, name: str, data: bytes) -> None:
        (self.folder / name).write_bytes(data)

    def extract(self, filename: str, **body: object) -> Any:
        return self.client.post(URL, json={"filename": filename, **body})

    def job(self) -> dict[str, Any]:
        return cast(dict[str, Any], self.client.get(URL).json())

    def files(self) -> list[str]:
        return sorted(
            str(p.relative_to(self.folder))
            for p in self.folder.rglob("*")
            if p.is_file() and not str(p.relative_to(self.folder)).startswith(".uploads")
        )

    def run(self, coro: Any) -> Any:
        return self.client.portal.call(lambda: coro)  # type: ignore[union-attr]


@pytest.fixture
def h(tmp_path: Path) -> Iterator[Harness]:
    folder = tmp_path / MODEL_ID / VERSION
    folder.mkdir(parents=True)
    resource = Resource(
        id=MODEL_ID,
        name="Model",
        resource_type=ResourceType.MODEL,
        location_uri="",
        description="",
        version=VERSION,
        version_status=ResourceVersionStatus.ACTIVE,
        owner="user-1",
        created_at=datetime(2026, 1, 1, tzinfo=UTC),
    )
    service: Any = MagicMock(spec=RegistryService)
    service.get_resource_and_assert_ownership.return_value = resource
    store = UploadSessionStoreService(
        redis=cast(Redis, _InMemoryAsyncRedis()),
        upload_token_ttl_seconds=60,
        tus_upload_ttl_seconds=60,
    )

    def configure(app: Any) -> None:
        app.dependency_overrides[_get_registry_service] = lambda: service
        app.dependency_overrides[_get_upload_session_store_service] = lambda: store
        override_principal(app)

    with build_test_client(make_settings(IRODS_MOUNT_PATH=str(tmp_path)), configure=configure) as (
        _app,
        client,
    ):
        yield Harness(client, folder, service, store, resource)


# ── the flow ─────────────────────────────────────────────────────────


def test_zip_extracts_flat_and_finishes_like_a_github_import(h: Harness) -> None:
    h.upload("viva-main.zip", _zip({"viva-main/model.py": b"m", "viva-main/d/x.csv": b"1"}))

    response = h.extract("viva-main.zip")
    job = h.job()

    assert response.status_code == 202
    assert job["state"] == "succeeded", job
    assert job["result"]["files_extracted"] == 2
    assert job["result"]["location_uri"] == f"{MODEL_ID}/{VERSION}"
    assert h.files() == ["d/x.csv", "model.py"]  # archive removed
    assert h.run(h.store.extraction_in_progress(MODEL_ID)) is False


def test_tar_gz_is_accepted(h: Harness) -> None:
    h.upload("repo.tar.gz", _targz({"repo/a.py": b"a"}))
    assert h.extract("repo.tar.gz").status_code == 202
    assert h.job()["state"] == "succeeded"
    assert h.files() == ["a.py"]


def test_overwrites_same_paths_and_keeps_other_files_like_github(h: Harness) -> None:
    (h.folder / "README.md").write_text("uploaded alongside")
    (h.folder / "shared.py").write_text("v1")
    h.upload("code.zip", _zip({"shared.py": b"v2", "pkg/new.py": b"n"}))

    h.extract("code.zip")

    assert h.files() == ["README.md", "pkg/new.py", "shared.py"]
    assert (h.folder / "shared.py").read_text() == "v2"


def test_member_named_like_the_archive_cannot_clobber_it_mid_read(h: Harness) -> None:
    h.upload("bundle.zip", _zip({"bundle.zip": b"inner", "a.txt": b"a"}))
    h.extract("bundle.zip")
    assert h.job()["state"] == "succeeded"
    assert (h.folder / "bundle.zip").read_bytes() == b"inner"  # the member, extracted
    assert not any(p.name.startswith(".extract-") for p in h.folder.iterdir())


def test_corrupt_archive_is_deleted_so_a_fixed_one_can_be_uploaded(h: Harness) -> None:
    (h.folder / "keep.py").write_text("keep")
    h.upload("bad.zip", _zip({"a.bin": bytes(range(256)) * 100})[:-40])

    h.extract("bad.zip")
    job = h.job()

    assert job["state"] == "failed"
    assert (job["error"]["status_code"], job["error"]["code"]) == (422, "invalid_archive")
    # No reader internals (paths, CRC text) reach the user.
    assert job["error"]["detail"] == (
        "Archive is corrupt or unreadable. Upload the archive again to retry."
    )
    assert h.files() == ["keep.py"]  # same name is free for the re-upload


def test_unexpected_crash_fails_the_job_deletes_the_archive_and_frees_the_lock(
    h: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    def crash(*_a: object, **_k: object) -> None:
        raise RuntimeError("boom")

    monkeypatch.setattr("mismapi.services.archive_import.extract_archive", crash)
    h.upload("a.zip", _zip({"a.txt": b"a"}))
    h.extract("a.zip")
    monkeypatch.undo()

    job = h.job()
    assert (job["state"], job["error"]["code"]) == ("failed", "extract_failed")
    assert h.files() == []
    h.upload("a.zip", _zip({"a.txt": b"a"}))
    assert h.extract("a.zip").status_code == 202  # the retry is not blocked


def test_archive_is_found_under_the_name_the_upload_hook_stored(h: Harness) -> None:
    h.upload("my_model.zip", _zip({"a.txt": b"a"}))  # tus stored "my:model.zip" as this
    assert h.extract("my:model.zip").status_code == 202
    assert h.job()["state"] == "succeeded"


# ── request checks and concurrency ───────────────────────────────────


def test_non_archive_is_415(h: Harness) -> None:
    h.upload("notes.zip", b"plain text")
    response = h.extract("notes.zip")
    assert (response.status_code, response.json()["error"]["code"]) == (415, "unsupported_archive")
    assert h.run(h.store.extraction_in_progress(MODEL_ID)) is False


@pytest.mark.parametrize("name", ["nope.zip", "../escape.zip", "/escape.zip", ".uploads"])
def test_missing_or_escaping_names_are_404(h: Harness, name: str) -> None:
    archive = _zip({"x.txt": b"x"})
    (h.folder.parent / "escape.zip").write_bytes(archive)
    (h.folder.parent.parent / "escape.zip").write_bytes(archive)
    assert h.extract(name).status_code == 404
    assert h.files() == []


def test_second_extraction_is_409(h: Harness) -> None:
    h.upload("a.zip", _zip({"a.txt": b"a"}))
    assert h.run(h.store.extraction_lock(MODEL_ID, ttl_seconds=60).acquire(blocking=False))

    response = h.extract("a.zip")

    assert (response.status_code, response.json()["error"]["code"]) == (409, "extract_in_progress")


def test_status_without_a_job_is_404(h: Harness) -> None:
    assert h.client.get(URL).status_code == 404


def test_running_job_without_its_lock_reports_interrupted(h: Harness) -> None:
    job = ArchiveExtractJob(
        job_id="ghost",
        model_id=MODEL_ID,
        filename="a.zip",
        state="running",
        created_at=datetime.now(UTC),
    )
    h.run(h.store.save_extract_job(job, ttl_seconds=60))

    body = h.job()

    assert (body["state"], body["error"]["code"]) == ("failed", "extract_interrupted")


def test_other_users_model_is_403(h: Harness) -> None:
    h.service.get_resource_and_assert_ownership.side_effect = APIError(
        status_code=403, code="not_authorized", detail="no"
    )
    assert h.extract("a.zip").status_code == 403
    assert h.client.get(URL).status_code == 403


def test_lock_is_released_if_the_job_cannot_be_saved(
    h: Harness, monkeypatch: pytest.MonkeyPatch
) -> None:
    h.upload("a.zip", _zip({"a.txt": b"a"}))

    async def broken(*_a: object, **_k: object) -> None:
        raise ConnectionError("redis blip")

    monkeypatch.setattr(UploadSessionStoreService, "save_extract_job", broken)
    with pytest.raises(ConnectionError):
        h.extract("a.zip")
    monkeypatch.undo()

    assert h.run(h.store.extraction_in_progress(MODEL_ID)) is False
    assert h.extract("a.zip").status_code == 202  # not blocked
