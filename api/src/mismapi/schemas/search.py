"""Gateway ``POST /search``: CAIRNS's search contract, with MDSC run data on each result."""

from pydantic import BaseModel, Field

from mismapi.schemas.cairns_search import SearchResponse, SearchResult
from mismapi.schemas.registry import EntryPointDTO, IOSpecDTO


class SearchResultRun(BaseModel):
    """What the caller needs to launch an MDSC model from a search result."""

    can_execute: bool
    execution_type: str | None
    env_build_status: str
    image_review_status: str
    io_spec: IOSpecDTO | None
    entry_points: list[EntryPointDTO]


class SearchResultWithRun(SearchResult):
    run: SearchResultRun | None = Field(
        description=(
            "Null for results outside MDSC or no longer approved in it, and for every "
            "result when the gateway's lookup fails or runs out of time."
        ),
    )


class SearchResponseWithRun(SearchResponse):
    results: list[SearchResultWithRun]  # type: ignore[assignment]
