"""Unit tests for `UploadSessionStoreService`.

These tests exercise the service against an in-memory fake Redis client that
implements just enough of the async API surface (`set`, `get`, `delete`) for
the token lifecycle paths under test. That keeps these tests as fast and
hermetic as the rest of the unit suite while still going through the real
serialization / key-naming code paths in the service.
"""

from __future__ import annotations

from typing import cast

import pytest
from redis.asyncio import Redis

from mismapi.core.errors import APIError
from mismapi.services.upload_session_store_service import (
    UPLOAD_TOKEN_KEY_PREFIX,
    UploadSessionStoreService,
)


class _InMemoryAsyncRedis:
    """Minimal async, in-memory stand-in for `redis.asyncio.Redis`.

    Only the methods exercised by the upload-token lifecycle are implemented.
    Values are stored as bytes to match the production client (which is
    constructed with `decode_responses=False`).
    """

    def __init__(self) -> None:
        self._data: dict[str, bytes] = {}

    async def set(
        self,
        key: str,
        value: str | bytes,
        ex: int | None = None,  # noqa: ARG002 - TTL not enforced in tests
        nx: bool = False,
    ) -> bool:
        if nx and key in self._data:
            return False
        self._data[key] = value.encode() if isinstance(value, str) else value
        return True

    async def get(self, key: str) -> bytes | None:
        return self._data.get(key)

    async def delete(self, *keys: str) -> int:
        removed = 0
        for key in keys:
            if key in self._data:
                del self._data[key]
                removed += 1
        return removed

    async def exists(self, key: str) -> int:
        return int(key in self._data)

    async def scan_iter(self, match: str, count: int = 10):  # type: ignore[no-untyped-def]  # noqa: ARG002
        prefix = match.removesuffix("*")
        for key in list(self._data):
            if key.startswith(prefix):
                yield key.encode()

    def lock(  # noqa: ARG002
        self, name: str, timeout: float | None = None, thread_local: bool = True
    ) -> _FakeLock:
        return _FakeLock(self, name)


class _FakeLock:
    """Stand-in for `redis.asyncio.lock.Lock` (non-blocking acquire, owned release)."""

    def __init__(self, fake: _InMemoryAsyncRedis, name: str) -> None:
        self._fake, self._name, self._token = fake, name, object().__repr__().encode()

    async def acquire(self, blocking: bool = True) -> bool:  # noqa: ARG002
        if self._name in self._fake._data:
            return False
        self._fake._data[self._name] = self._token
        return True

    async def release(self) -> None:
        from redis.exceptions import LockNotOwnedError

        if self._fake._data.get(self._name) != self._token:
            raise LockNotOwnedError("not owned")
        del self._fake._data[self._name]


def _make_service() -> tuple[UploadSessionStoreService, _InMemoryAsyncRedis]:
    fake_redis = _InMemoryAsyncRedis()
    service = UploadSessionStoreService(
        redis=cast(Redis, fake_redis),
        upload_token_ttl_seconds=900,
        tus_upload_ttl_seconds=3600,
    )
    return service, fake_redis


async def test_mint_then_consume_returns_claims_and_deletes_token() -> None:
    """A minted token can be consumed exactly once; the Redis key is removed
    as part of consumption so the token cannot be replayed.
    """
    service, fake_redis = _make_service()

    token = await service.mint_upload_token(
        user_id="user-1",
        max_bytes=1024,
        allowed_path="models/model-123/files",
    )
    assert f"{UPLOAD_TOKEN_KEY_PREFIX}{token}" in fake_redis._data

    claims = await service.consume_upload_token(token)

    assert claims.user_id == "user-1"
    assert claims.max_bytes == 1024
    assert claims.allowed_path == "models/model-123/files"
    # Consumption must atomically remove the key so the token is single-use.
    assert f"{UPLOAD_TOKEN_KEY_PREFIX}{token}" not in fake_redis._data


async def test_mint_consume_consume_rejects_second_consume() -> None:
    """The mint → consume → consume sequence must reject the second consume:
    upload tokens authorize exactly one tus `pre-create`, so a replay of the
    same token (e.g. by a malicious or buggy client) must surface as
    `auth_upload_token_invalid` (HTTP 401), not as a second successful claim.
    """
    service, _ = _make_service()

    token = await service.mint_upload_token(
        user_id="user-1",
        max_bytes=1024,
        allowed_path="models/model-123/files",
    )

    # First consume succeeds.
    await service.consume_upload_token(token)

    # Second consume must be rejected — the token was deleted on first use.
    with pytest.raises(APIError) as exc_info:
        await service.consume_upload_token(token)

    assert exc_info.value.status_code == 401
    assert exc_info.value.code == "auth_upload_token_invalid"


# ── archive extraction ──────────────────────────────────────────────


async def test_extraction_lock_is_exclusive_and_visible_to_pre_create() -> None:
    service, _ = _make_service()
    first = service.extraction_lock("m1", ttl_seconds=60)
    second = service.extraction_lock("m1", ttl_seconds=60)

    assert await first.acquire(blocking=False)
    assert not await second.acquire(blocking=False)
    assert await service.extraction_in_progress("m1")
    assert not await service.extraction_in_progress("m2")

    await first.release()
    assert not await service.extraction_in_progress("m1")


async def test_extract_job_round_trips() -> None:
    from datetime import UTC, datetime

    from mismapi.schemas.archive_import import ArchiveExtractJob

    service, _ = _make_service()
    job = ArchiveExtractJob(
        job_id="j1",
        model_id="m1",
        filename="a.zip",
        state="running",
        created_at=datetime(2026, 12, 7, tzinfo=UTC),
    )
    await service.save_extract_job(job, ttl_seconds=60)
    assert await service.get_extract_job("m1") == job
    assert await service.get_extract_job("m2") is None
