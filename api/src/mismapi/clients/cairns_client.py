import logging

import httpx
from pydantic import ValidationError

from mismapi.core.errors import APIError
from mismapi.core.http_client import error_from_downstream_response
from mismapi.schemas.cairns import CairnsRecommendRequest, CairnsRecommendResponse
from mismapi.schemas.cairns_search import SearchResponse

logger = logging.getLogger(__name__)


class CairnsClient:
    """HTTP client for the CAIRNS recommendation and search API.

    CAIRNS is (currently) unauthenticated, so a base URL is the only configuration.
    """

    def __init__(
        self,
        *,
        base_url: str,
        timeout_seconds: float = 180.0,
        search_timeout_seconds: float = 10.0,
    ) -> None:
        self._base_url = base_url
        self._search_timeout_seconds = search_timeout_seconds
        self._client = httpx.AsyncClient(base_url=base_url, timeout=timeout_seconds)

    @property
    def configured(self) -> bool:
        return bool(self._base_url)

    def _require_configured(self) -> None:
        if not self.configured:
            raise APIError(
                status_code=503,
                code="cairns_not_configured",
                detail="CAIRNS integration is not configured. Set CAIRNS_API_URL.",
            )

    # ── Recommendation ──────────────────────────────────────────────

    async def recommend(self, request: CairnsRecommendRequest) -> CairnsRecommendResponse:
        self._require_configured()

        try:
            response = await self._client.post(
                "/recommend",
                json=request.model_dump(mode="json"),
                follow_redirects=True,
            )
            response.raise_for_status()
        except httpx.TimeoutException as exc:
            raise APIError(
                status_code=504,
                code="cairns_recommend_timeout",
                detail="CAIRNS timed out while answering the question.",
            ) from exc
        except httpx.HTTPStatusError as exc:
            status, code, detail = error_from_downstream_response(
                exc.response,
                fallback_code="cairns_recommend_failed",
                fallback_detail="CAIRNS failed to answer the question.",
            )
            raise APIError(status_code=status, code=code, detail=detail) from exc
        except httpx.HTTPError as exc:
            raise APIError(
                status_code=502,
                code="cairns_recommend_failed",
                detail="Failed to reach CAIRNS.",
            ) from exc

        try:
            return CairnsRecommendResponse.model_validate(response.json())
        except (ValueError, ValidationError) as exc:
            logger.warning("cairns_invalid_response status=%s error=%s", response.status_code, exc)
            raise APIError(
                status_code=502,
                code="cairns_invalid_response",
                detail="CAIRNS returned a response the gateway could not parse.",
            ) from exc

    # ── Search ──────────────────────────────────────────────────────

    async def search(self, body: bytes) -> SearchResponse:
        """Forward a JSON request ``body`` to CAIRNS ``POST /search`` unchanged."""
        self._require_configured()

        try:
            response = await self._client.post(
                "/search",
                content=body,
                headers={"Content-Type": "application/json"},
                timeout=self._search_timeout_seconds,
                follow_redirects=True,
            )
            response.raise_for_status()
        except httpx.TimeoutException as exc:
            raise APIError(
                status_code=504,
                code="cairns_search_timeout",
                detail="CAIRNS timed out running the search.",
            ) from exc
        except httpx.HTTPStatusError as exc:
            raise _search_error(exc.response) from exc
        except httpx.HTTPError as exc:
            raise APIError(
                status_code=502,
                code="cairns_search_failed",
                detail="Failed to reach CAIRNS.",
            ) from exc

        try:
            return SearchResponse.model_validate(response.json())
        except (ValueError, ValidationError) as exc:
            logger.warning("cairns_invalid_response status=%s error=%s", response.status_code, exc)
            raise APIError(
                status_code=502,
                code="cairns_invalid_response",
                detail="CAIRNS returned a response the gateway could not parse.",
            ) from exc

    # ── Lifecycle ───────────────────────────────────────────────────

    async def close(self) -> None:
        await self._client.aclose()


def _search_error(response: httpx.Response) -> APIError:
    status = response.status_code
    if status == 501:
        return APIError(
            status_code=501,
            code="search_mode_not_implemented",
            detail=_detail(response, "CAIRNS does not support this search mode."),
        )
    if 400 <= status < 500:
        return APIError(
            status_code=400,
            code="invalid_search_request",
            detail=_detail(response, "CAIRNS rejected the search request."),
        )
    logger.warning("cairns_search_failed status=%s", status)
    return APIError(
        status_code=502,
        code="cairns_search_failed",
        detail="CAIRNS failed to run the search.",
    )


def _detail(response: httpx.Response, fallback: str) -> str:
    """CAIRNS's FastAPI error ``detail``: a message, or a list of validation errors."""
    try:
        detail = response.json().get("detail")
    except (ValueError, AttributeError):
        return fallback
    if isinstance(detail, str) and detail:
        return detail
    if isinstance(detail, list):
        messages = [
            str(item.get("msg")) for item in detail if isinstance(item, dict) and item.get("msg")
        ]
        if messages:
            return "; ".join(messages)
    return fallback
