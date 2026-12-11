import asyncio
import logging

from fastapi import APIRouter, Request
from mism_registry.resource import Resource

from mismapi.auth.base import OptionalPrincipalDep
from mismapi.core.deps import CairnsClientDep, RegistryServiceDep, SettingsDep
from mismapi.schemas.cairns_search import SearchRequest
from mismapi.schemas.registry import entry_point_to_dto, io_spec_to_dto
from mismapi.schemas.search import SearchResponseWithRun, SearchResultRun, SearchResultWithRun

logger = logging.getLogger(__name__)

router = APIRouter()

MDSC_PREFIX = "mdsc:"


@router.post("/search", response_model=SearchResponseWithRun)
async def search_resources(
    body: SearchRequest,
    request: Request,
    client: CairnsClientDep,
    service: RegistryServiceDep,
    settings: SettingsDep,
    principal: OptionalPrincipalDep,
) -> SearchResponseWithRun:
    """Search every catalog CAIRNS indexes, MDSC included.

    Request and response follow CAIRNS ``POST /search``. Each result also carries
    ``run``: the caller's run data for an MDSC model, or null.
    """
    # `body` validates the request and documents it; CAIRNS gets the raw bytes, since
    # re-serializing the parsed model coerces values (a midnight datetime becomes a date).
    response = await client.search(await request.body())
    ids = [
        r.record.id.removeprefix(MDSC_PREFIX)
        for r in response.results
        if r.record.id.startswith(MDSC_PREFIX)
    ]

    runs: dict[str, SearchResultRun] = {}
    if ids:
        try:
            resources = service.find_approved_by_ids(ids)
            can_execute = await asyncio.wait_for(
                service.batch_check_can_execute(
                    principal, model_ids=[r.id for r in resources if r.execution_type]
                ),
                timeout=settings.search_enrichment_timeout_seconds,
            )
            runs = {r.id: _run(r, can_execute=can_execute.get(r.id, False)) for r in resources}
        except TimeoutError:
            logger.warning(
                "search_enrichment_timeout ids=%d timeout_seconds=%s",
                len(ids),
                settings.search_enrichment_timeout_seconds,
            )
        except Exception:
            logger.exception("search_enrichment_failed ids=%d", len(ids))

    results = [
        SearchResultWithRun(
            **dict(r),
            run=runs.get(r.record.id.removeprefix(MDSC_PREFIX))
            if r.record.id.startswith(MDSC_PREFIX)
            else None,
        )
        for r in response.results
    ]
    return SearchResponseWithRun(**{**dict(response), "results": results})


def _run(r: Resource, *, can_execute: bool) -> SearchResultRun:
    return SearchResultRun(
        can_execute=can_execute,
        execution_type=r.execution_type.value if r.execution_type else None,
        env_build_status=r.env_build_status.value,
        image_review_status=r.image_review_status.value,
        io_spec=io_spec_to_dto(r.io_spec) if r.io_spec else None,
        entry_points=[entry_point_to_dto(e) for e in r.entry_points],
    )
