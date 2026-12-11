import asyncio
import json
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any
from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest
from fastapi.testclient import TestClient
from mism_registry import ResourcePage
from mism_registry.enums import (
    EnvBuildStatus,
    ExecutionType,
    ImageReviewStatus,
    ResourceRegistrationStatus,
    ResourceType,
    ResourceVersionStatus,
)
from mism_registry.in_memory import InMemoryRegistry
from mism_registry.resource import Resource
from mism_registry.types import EntryPoint, IOSlot, IOSpec, Term

from mismapi.clients.cairns_client import CairnsClient
from mismapi.core.deps import _get_cairns_client, _get_registry_service, _get_settings
from mismapi.main import create_app
from mismapi.services.authorization_service import AuthorizationService
from mismapi.services.registry_service import RegistryService
from tests.conftest import (
    default_principal,
    minimal_oidc_settings,
    override_anonymous,
    override_principal,
)

# ── GET /models ──────────────────────────────────────────────────────
#
# Visibility, ordering and paging are the service's and the DAL's (see
# test_registry_service_list_visibility.py); these check what the route forwards
# and how it shapes the page.


def _make_resource(
    *,
    id: str = "r-1",
    name: str = "Example Model",
    description: str = "A test model",
    owner: str = "user-1",
    registration_status: ResourceRegistrationStatus = ResourceRegistrationStatus.APPROVED,
) -> Resource:
    return Resource(
        id=id,
        name=name,
        resource_type=ResourceType.MODEL,
        location_uri="https://example.com/model",
        execution_type=ExecutionType.DOCKER,
        description=description,
        version="1.0",
        version_status=ResourceVersionStatus.ACTIVE,
        owner=owner,
        registration_status=registration_status,
        created_at=datetime(2025, 1, 1, tzinfo=UTC),
    )


def _page(*resources: Resource, total: int | None = None) -> ResourcePage:
    return ResourcePage(total=len(resources) if total is None else total, resources=list(resources))


def _list_kwargs(**overrides: Any) -> dict[str, Any]:
    kwargs: dict[str, Any] = {
        "principal": default_principal(),
        "name_contains": None,
        "owner": None,
        "tags": None,
        "organisms": None,
        "scales": None,
        "registration_status": None,
        "image_review_status": None,
        "version_status": ResourceVersionStatus.ACTIVE,
        "limit": 25,
        "offset": 0,
    }
    kwargs.update(overrides)
    return kwargs


def _make_app_with_service(service: RegistryService) -> TestClient:
    app = create_app()
    override_principal(app)
    app.dependency_overrides[_get_registry_service] = lambda: service
    return TestClient(app)


def _anonymous_client(service: RegistryService) -> TestClient:
    app = create_app()
    override_anonymous(app)
    app.dependency_overrides[_get_registry_service] = lambda: service
    return TestClient(app)


def test_list_models_returns_results() -> None:
    service = MagicMock(spec=RegistryService)
    service.list_models.return_value = _page(
        _make_resource(id="r-1", name="Model A"),
        _make_resource(id="r-2", name="Model B"),
    )

    response = _make_app_with_service(service).get("/api/v1/models")

    assert response.status_code == 200
    payload = response.json()
    assert payload["total"] == 2
    assert [(r["id"], r["name"]) for r in payload["results"]] == [
        ("r-1", "Model A"),
        ("r-2", "Model B"),
    ]
    service.list_models.assert_awaited_once_with(**_list_kwargs())


def test_list_models_empty() -> None:
    service = MagicMock(spec=RegistryService)
    service.list_models.return_value = _page()

    response = _make_app_with_service(service).get("/api/v1/models")

    assert response.status_code == 200
    assert response.json() == {"total": 0, "results": []}


def test_list_models_passes_filters() -> None:
    service = MagicMock(spec=RegistryService)
    service.list_models.return_value = _page(_make_resource())

    response = _make_app_with_service(service).get(
        "/api/v1/models?name=hydro&owner=alice&tags=csv&tags=public"
        "&registration_status=pending_review&image_review_status=pending_image_check"
        "&version_status=superseded"
    )

    assert response.status_code == 200
    service.list_models.assert_awaited_once_with(
        **_list_kwargs(
            name_contains="hydro",
            owner="alice",
            tags=["csv", "public"],
            registration_status=ResourceRegistrationStatus.PENDING_REVIEW,
            image_review_status=ImageReviewStatus.PENDING_IMAGE_CHECK,
            version_status=ResourceVersionStatus.SUPERSEDED,
        )
    )


def test_list_models_rejects_an_unknown_status() -> None:
    service = MagicMock(spec=RegistryService)

    response = _make_app_with_service(service).get("/api/v1/models?registration_status=bogus")

    assert 400 <= response.status_code < 500
    service.list_models.assert_not_called()


def test_list_models_pages_in_the_service_and_reports_its_total() -> None:
    service = MagicMock(spec=RegistryService)
    service.list_models.return_value = _page(
        _make_resource(id="r-1"), _make_resource(id="r-2"), total=5
    )

    response = _make_app_with_service(service).get("/api/v1/models?limit=2&offset=1")

    assert response.status_code == 200
    payload = response.json()
    assert payload["total"] == 5
    assert [r["id"] for r in payload["results"]] == ["r-1", "r-2"]
    service.list_models.assert_awaited_once_with(**_list_kwargs(limit=2, offset=1))


def test_list_models_passes_no_principal_for_anonymous_callers() -> None:
    service = MagicMock(spec=RegistryService)
    service.list_models.return_value = _page(_make_resource(id="approved"))

    response = _anonymous_client(service).get("/api/v1/models")

    assert response.status_code == 200
    service.list_models.assert_awaited_once_with(**_list_kwargs(principal=None))


def test_list_models_response_shape() -> None:
    resource = _make_resource()
    resource.organisms = [Term(label="Homo sapiens", curie="ncbitaxon:9606")]
    resource.domains = [Term(label="Oncology")]
    resource.source_repository = "biomodels"
    resource.source_identifier = "MODEL1006230055"
    resource.source_alternative_identifiers = ["BIOMD0000000732"]
    service = MagicMock(spec=RegistryService)
    service.list_models.return_value = _page(resource)

    item = _make_app_with_service(service).get("/api/v1/models").json()["results"][0]

    assert item["id"] == "r-1"
    assert item["name"] == "Example Model"
    assert item["resource_type"] == ResourceType.MODEL.value
    assert item["location_uri"] == "https://example.com/model"
    assert item["execution_type"] == ExecutionType.DOCKER.value
    assert item["version"] == "1.0"
    assert item["status"] == ResourceVersionStatus.ACTIVE.value
    assert item["owner"] == "user-1"
    assert item["description"] == "A test model"
    assert item["organisms"] == [{"label": "Homo sapiens", "curie": "ncbitaxon:9606"}]
    assert item["domains"] == [{"label": "Oncology", "curie": None}]
    assert item["source_identifier"] == "MODEL1006230055"
    assert item["source_alternative_identifiers"] == ["BIOMD0000000732"]
    for key in (
        "created_at",
        "updated_at",
        "authors",
        "organization",
        "contact_email",
        "publications",
        "funding",
        "model_scales",
        "date_published",
        "digest_sha256",
        "size_bytes",
        "external_ids",
        "license",
        "execution_ref",
        "io_spec",
        "metadata",
    ):
        assert key in item


# ── POST /search ─────────────────────────────────────────────────────
#
# The gateway forwards the CAIRNS search contract and adds `run` to MDSC results.
# CAIRNS is an httpx MockTransport; the registry is in-memory unless a test needs
# to count or break its calls.


def _record(id: str) -> dict[str, Any]:
    return {"id": id, "catalogs": [id.split(":", 1)[0]], "resource_type": "model", "name": id}


def _cairns_payload(*ids: str) -> dict[str, Any]:
    return {
        "total": len(ids),
        "results": [{"record": _record(i), "score": 1.5, "why_matched": ["name"]} for i in ids],
        "aggs": {
            "catalogs": {
                "buckets": [{"key": "mdsc", "label": "mdsc", "count": 1}],
                "truncated": False,
            }
        },
    }


def _cairns(
    handler: Callable[[httpx.Request], httpx.Response], base_url: str = "http://cairns.test"
) -> CairnsClient:
    client = CairnsClient(base_url=base_url, timeout_seconds=5.0, search_timeout_seconds=5.0)
    client._client = httpx.AsyncClient(
        transport=httpx.MockTransport(handler), base_url=base_url or "http://unset"
    )
    return client


def _answering(
    payload: dict[str, Any], captured: list[httpx.Request] | None = None
) -> CairnsClient:
    def handler(request: httpx.Request) -> httpx.Response:
        if captured is not None:
            captured.append(request)
        return httpx.Response(200, json=payload)

    return _cairns(handler)


def _model(id: str, **overrides: Any) -> Resource:
    fields: dict[str, Any] = {
        "id": id,
        "name": f"Model {id}",
        "resource_type": ResourceType.MODEL,
        "location_uri": f"{id}/0.0.1",
        "execution_type": ExecutionType.PYTHON,
        "version_status": ResourceVersionStatus.ACTIVE,
        "registration_status": ResourceRegistrationStatus.APPROVED,
        "env_build_status": EnvBuildStatus.RUNNABLE,
        "owner": "alice",
        "created_at": datetime(2025, 1, 1, tzinfo=UTC),
    }
    fields.update(overrides)
    return Resource(**fields)


def _in_memory_service(*resources: Resource) -> RegistryService:
    registry = InMemoryRegistry()
    for r in resources:
        registry.register_resource(r)
    return RegistryService(
        registry=registry, session=MagicMock(), authz=AuthorizationService(client=None)
    )


def _search_client(
    cairns: CairnsClient,
    service: RegistryService,
    *,
    anonymous: bool = False,
    **settings: Any,
) -> TestClient:
    resolved = minimal_oidc_settings(**settings)
    app = create_app(settings=resolved)
    if anonymous:
        override_anonymous(app)
    else:
        override_principal(app)
    app.dependency_overrides[_get_cairns_client] = lambda: cairns
    app.dependency_overrides[_get_registry_service] = lambda: service
    app.dependency_overrides[_get_settings] = lambda: resolved
    return TestClient(app)


def test_search_forwards_the_request_as_sent() -> None:
    captured: list[httpx.Request] = []
    body = {
        "query": "tumour growth",
        "filters": {
            "catalogs": ["mdsc"],
            "mdsc.runnable": [True],
            "created_at": {"gte": "2024-01-01"},
        },
        "aggs": {"organisms": {"size": 5}},
        "sort": {"field": "name"},
        "limit": 10,
    }
    client = _search_client(_answering(_cairns_payload(), captured), _in_memory_service())

    response = client.post("/api/v1/search", json=body)

    assert response.status_code == 200
    assert [str(r.url) for r in captured] == ["http://cairns.test/search"]
    assert json.loads(captured[0].content) == body


def test_search_forwards_values_the_gateway_model_would_coerce() -> None:
    captured: list[httpx.Request] = []
    body = {
        "filters": {
            "created_at": {"gte": "2023-12-31T00:00:00+05:00", "lte": "2024-01-01T00:00:00Z"}
        }
    }
    client = _search_client(_answering(_cairns_payload(), captured), _in_memory_service())

    assert client.post("/api/v1/search", json=body).status_code == 200
    assert json.loads(captured[0].content) == body


def test_search_returns_cairns_response_with_run_added() -> None:
    model = _model(
        "m-1",
        io_spec=IOSpec(inputs=(IOSlot(name="v", tags=("scalar",)),)),
        entry_points=[EntryPoint(command="python run.py", purpose="run")],
        image_review_status=ImageReviewStatus.NOT_APPLICABLE,
    )
    client = _search_client(
        _answering(_cairns_payload("mdsc:m-1", "biomodels:BIOMD0000000732")),
        _in_memory_service(model),
    )

    response = client.post("/api/v1/search", json={"query": "tumour"})

    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 2
    assert body["aggs"] == _cairns_payload()["aggs"]
    mdsc, other = body["results"]
    assert mdsc["record"]["id"] == "mdsc:m-1"
    assert mdsc["score"] == 1.5
    assert mdsc["why_matched"] == ["name"]
    assert mdsc["run"] == {
        # No OpenFGA client configured: an authenticated caller may execute.
        "can_execute": True,
        "execution_type": "python",
        "env_build_status": "runnable",
        "image_review_status": "not_applicable",
        "io_spec": {
            "inputs": [{"name": "v", "tags": ["scalar"], "required": True, "description": ""}],
            "outputs": [],
            "parameters_schema": None,
        },
        "entry_points": [{"command": "python run.py", "purpose": "run", "arguments": []}],
    }
    assert other["record"]["id"] == "biomodels:BIOMD0000000732"
    assert other["run"] is None


def test_search_run_for_anonymous_caller_cannot_execute() -> None:
    client = _search_client(
        _answering(_cairns_payload("mdsc:m-1")), _in_memory_service(_model("m-1")), anonymous=True
    )
    run = client.post("/api/v1/search", json={}).json()["results"][0]["run"]
    assert run["can_execute"] is False
    assert run["execution_type"] == "python"


def test_search_run_is_null_for_mdsc_ids_the_registry_does_not_serve() -> None:
    client = _search_client(
        _answering(_cairns_payload("mdsc:gone", "mdsc:draft", "mdsc:m-1")),
        _in_memory_service(
            _model("draft", registration_status=ResourceRegistrationStatus.PENDING_REVIEW),
            _model("m-1"),
        ),
    )
    runs = [r["run"] for r in client.post("/api/v1/search", json={}).json()["results"]]
    assert runs[0] is None
    assert runs[1] is None
    assert runs[2] is not None


def test_search_enrichment_is_one_lookup_and_one_batch_check() -> None:
    service = MagicMock(spec=RegistryService)
    service.find_approved_by_ids.return_value = [
        _model("m-1"),
        _model("d-1", resource_type=ResourceType.DATASET, execution_type=None),
    ]
    service.batch_check_can_execute = AsyncMock(return_value={"m-1": True})
    client = _search_client(
        _answering(_cairns_payload("mdsc:m-1", "tooldb:x", "mdsc:d-1")), service
    )

    results = client.post("/api/v1/search", json={}).json()["results"]

    service.find_approved_by_ids.assert_called_once_with(["m-1", "d-1"])
    service.batch_check_can_execute.assert_awaited_once_with(default_principal(), model_ids=["m-1"])
    assert [r["run"] and r["run"]["can_execute"] for r in results] == [True, None, False]


def test_search_without_mdsc_results_skips_the_registry() -> None:
    service = MagicMock(spec=RegistryService)
    client = _search_client(_answering(_cairns_payload("tooldb:x")), service)

    assert client.post("/api/v1/search", json={}).status_code == 200
    service.find_approved_by_ids.assert_not_called()


def test_search_enrichment_timeout_nulls_every_run() -> None:
    # The permission check does answer, just after the budget, so a null run can
    # only come from the timeout.
    async def slow_check(*args: Any, **kwargs: Any) -> dict[str, bool]:
        await asyncio.sleep(0.5)
        return {"m-1": True}

    service = MagicMock(spec=RegistryService)
    service.find_approved_by_ids.return_value = [_model("m-1")]
    service.batch_check_can_execute = AsyncMock(side_effect=slow_check)
    client = _search_client(
        _answering(_cairns_payload("mdsc:m-1", "biomodels:B1")),
        service,
        SEARCH_ENRICHMENT_TIMEOUT_SECONDS=0.05,
    )

    response = client.post("/api/v1/search", json={})

    assert response.status_code == 200
    assert [r["run"] for r in response.json()["results"]] == [None, None]


def test_search_db_failure_nulls_every_run() -> None:
    service = MagicMock(spec=RegistryService)
    service.find_approved_by_ids.side_effect = RuntimeError("db down")
    client = _search_client(_answering(_cairns_payload("mdsc:m-1")), service)

    response = client.post("/api/v1/search", json={})

    assert response.status_code == 200
    assert response.json()["results"][0]["run"] is None


def test_search_openfga_failure_nulls_every_run() -> None:
    service = MagicMock(spec=RegistryService)
    service.find_approved_by_ids.return_value = [_model("m-1"), _model("m-2")]
    service.batch_check_can_execute = AsyncMock(side_effect=RuntimeError("fga down"))
    client = _search_client(_answering(_cairns_payload("mdsc:m-1", "mdsc:m-2")), service)

    response = client.post("/api/v1/search", json={})

    assert response.status_code == 200
    assert [r["run"] for r in response.json()["results"]] == [None, None]


def test_search_rejects_a_body_outside_the_cairns_contract() -> None:
    captured: list[httpx.Request] = []
    client = _search_client(_answering(_cairns_payload(), captured), _in_memory_service())

    response = client.post("/api/v1/search", json={"query": "x", "unknown": 1})

    assert 400 <= response.status_code < 500
    assert captured == []


@pytest.mark.parametrize(
    ("upstream", "status", "code", "detail"),
    [
        (
            httpx.Response(
                422,
                json={
                    "detail": [{"loc": ["body"], "msg": "Value error, unknown filter field 'x'"}]
                },
            ),
            400,
            "invalid_search_request",
            "Value error, unknown filter field 'x'",
        ),
        (
            httpx.Response(400, json={"detail": "bad query"}),
            400,
            "invalid_search_request",
            "bad query",
        ),
        (
            httpx.Response(501, json={"detail": "semantic search is not available yet"}),
            501,
            "search_mode_not_implemented",
            "semantic search is not available yet",
        ),
        (httpx.Response(500, text="boom"), 502, "cairns_search_failed", None),
        (httpx.Response(503, text="starting"), 502, "cairns_search_failed", None),
        (httpx.Response(200, text="<html>"), 502, "cairns_invalid_response", None),
    ],
)
def test_search_maps_cairns_failures(
    upstream: httpx.Response, status: int, code: str, detail: str | None
) -> None:
    service = MagicMock(spec=RegistryService)
    client = _search_client(_cairns(lambda request: upstream), service)

    response = client.post("/api/v1/search", json={"mode": "semantic"})

    assert response.status_code == status
    error = response.json()["error"]
    assert error["code"] == code
    if detail is not None:
        assert error["detail"] == detail
    service.find_approved_by_ids.assert_not_called()


def test_search_cairns_timeout_is_504() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=request)

    response = _search_client(_cairns(handler), _in_memory_service()).post(
        "/api/v1/search", json={}
    )
    assert response.status_code == 504
    assert response.json()["error"]["code"] == "cairns_search_timeout"


def test_search_cairns_unreachable_is_502() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    response = _search_client(_cairns(handler), _in_memory_service()).post(
        "/api/v1/search", json={}
    )
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "cairns_search_failed"


def test_search_without_cairns_configured_is_503() -> None:
    response = _search_client(
        _cairns(lambda r: httpx.Response(200), base_url=""), _in_memory_service()
    ).post("/api/v1/search", json={})
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "cairns_not_configured"
