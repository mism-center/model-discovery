"""The search-record feed: every public MDSC resource as a CAIRNS ``SearchRecord``."""

import hashlib

from fastapi import APIRouter, Header, Response
from mism_registry import is_runnable
from mism_registry.enums import ResourceType
from mism_registry.resource import Resource
from mism_registry.types import Term
from pydantic import TypeAdapter

from mismapi.core.deps import RegistryServiceDep, SettingsDep
from mismapi.core.errors import APIError
from mismapi.schemas.cairns_search import (
    Author,
    MdscFields,
    Publication,
    SearchRecord,
)
from mismapi.schemas.cairns_search import (
    Term as SearchTerm,
)

router = APIRouter()

CATALOG = "mdsc"
_UNKNOWN = "unknown"
_RECORDS = TypeAdapter(list[SearchRecord])


def _text(value: str) -> str | None:
    return value.strip() or None


def _known(value: str) -> str | None:
    text = _text(value)
    return None if text is None or text == _UNKNOWN else text


def _terms(terms: list[Term]) -> list[SearchTerm]:
    return [SearchTerm(label=t.label, curie=t.curie) for t in terms]


def to_search_record(r: Resource, *, public_ui_url: str) -> SearchRecord:
    repository = _text(r.source_repository)
    alternate_ids: list[str] = []
    if repository:
        ids = [r.source_identifier, *r.source_alternative_identifiers]
        alternate_ids = [f"{repository}:{i}" for i in ids if i]
    return SearchRecord(
        id=f"{CATALOG}:{r.id}",
        catalogs=[CATALOG, repository] if repository else [CATALOG],
        resource_type=r.resource_type.value,
        url=None if r.resource_type == ResourceType.DATASET else f"{public_ui_url}/models/{r.id}",
        alternate_ids=alternate_ids,
        name=r.name,
        short_description=_text(r.short_description),
        description=_text(r.description),
        version=_text(r.version),
        license=_text(r.license),
        authors=[
            Author(
                name=a.name,
                orcid=_text(a.orcid),
                affiliation=_text(a.affiliation),
                role=_text(a.role),
            )
            for a in r.authors
        ],
        publications=[
            Publication(
                title=_text(p.title), doi=_text(p.doi), pmid=_text(p.pmid), url=_text(p.url)
            )
            for p in r.publications
        ],
        source_repository=repository,
        source_identifier=_text(r.source_identifier),
        source_url=_text(r.source_url),
        source_revision=_text(r.source_revision),
        mdsc=MdscFields(runnable=is_runnable(r)),
        languages=[r.language_name] if r.language_name.strip() else [],
        format_tags=list(r.format_tags),
        size_bytes=r.size_bytes,
        organisms=_terms(r.organisms),
        topics=_terms(r.domains),
        infectious_agents=_terms(r.infectious_agents),
        health_conditions=_terms(r.health_conditions),
        biological_processes=_terms(r.biological_processes),
        molecular_entities=_terms(r.molecular_entities),
        proteins_genes=_terms(r.proteins_genes),
        model_class=_terms(r.model_class),
        formalism=_terms(r.formalism),
        model_scales=list(r.model_scales),
        determinism=_known(r.determinism),
        time_dynamics=_known(r.time_dynamics),
        spatial=_known(r.spatial),
        multiscale=r.multiscale,
        date_published=r.date_published,
        created_at=r.created_at,
        updated_at=r.updated_at,
    )


def _matches(if_none_match: str | None, etag: str) -> bool:
    """RFC 9110 weak comparison of ``If-None-Match`` against ``etag``."""
    if not if_none_match:
        return False
    candidates = [c.strip().removeprefix("W/") for c in if_none_match.split(",")]
    return "*" in candidates or etag in candidates


@router.get(
    "/search-records",
    response_model=list[SearchRecord],
    responses={304: {"description": "The caller's copy, named by If-None-Match, is current."}},
)
async def search_records(
    service: RegistryServiceDep,
    settings: SettingsDep,
    if_none_match: str | None = Header(default=None),
) -> Response:
    """Every approved resource whose version is active, as CAIRNS search records.

    The whole set in one response, for CAIRNS to poll. Send the last ``ETag`` as
    ``If-None-Match`` to get ``304`` while nothing has changed.
    """
    if not settings.public_ui_url:
        raise APIError(
            status_code=503,
            code="search_records_not_configured",
            detail="The search-record feed is not configured. Set PUBLIC_UI_URL.",
        )

    records = [
        to_search_record(r, public_ui_url=settings.public_ui_url)
        for r in service.find_public_resources()
    ]
    body = _RECORDS.dump_json(records)
    etag = f'"{hashlib.sha256(body).hexdigest()}"'
    headers = {"ETag": etag, "Cache-Control": "no-cache"}
    if _matches(if_none_match, etag):
        return Response(status_code=304, headers=headers)
    return Response(content=body, media_type="application/json", headers=headers)
