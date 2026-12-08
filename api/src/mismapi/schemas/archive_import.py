"""Request, response and stored-job schemas for archive extraction."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

ArchiveExtractState = Literal["running", "succeeded", "failed"]


class ArchiveExtractRequest(BaseModel):
    """Body of ``POST /models/{model_id}/upload/extract``."""

    filename: str = Field(min_length=1, max_length=255)
    """The name the archive was uploaded under (as sent in tus metadata)."""


class ArchiveExtractError(BaseModel):
    code: str
    detail: str
    status_code: int


class ArchiveExtractResult(BaseModel):
    files_extracted: int
    size_bytes: int
    files_skipped: int
    location_uri: str


class ArchiveExtractJob(BaseModel):
    """One model's most recent extraction, as stored in Redis and returned by the API."""

    job_id: str
    model_id: str
    filename: str
    state: ArchiveExtractState
    created_at: datetime
    finished_at: datetime | None = None
    result: ArchiveExtractResult | None = None
    error: ArchiveExtractError | None = None
