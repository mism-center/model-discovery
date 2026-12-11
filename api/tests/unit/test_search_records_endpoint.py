"""GET /api/v1/search-records: the CAIRNS feed of every public resource."""

from datetime import UTC, date, datetime
from typing import Any
from unittest.mock import MagicMock

from fastapi.testclient import TestClient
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
from mism_registry.types import Author, Contact, Container, Publication, Term

from mismapi.core.deps import _get_registry_service, _get_settings
from mismapi.main import create_app
from mismapi.services.authorization_service import AuthorizationService
from mismapi.services.registry_service import RegistryService
from tests.conftest import minimal_oidc_settings, override_anonymous

UI = "https://mdsc.example.org"


def _resource(id: str, **overrides: Any) -> Resource:
    fields: dict[str, Any] = {
        "id": id,
        "name": f"Model {id}",
        "resource_type": ResourceType.MODEL,
        "location_uri": f"{id}/0.0.1",
        "execution_type": ExecutionType.PYTHON,
        "version_status": ResourceVersionStatus.ACTIVE,
        "registration_status": ResourceRegistrationStatus.APPROVED,
        "owner": "alice",
        "created_at": datetime(2025, 1, 1, tzinfo=UTC),
        "updated_at": datetime(2025, 1, 2, tzinfo=UTC),
    }
    fields.update(overrides)
    return Resource(**fields)


def _client(*resources: Resource, public_ui_url: str = UI) -> tuple[TestClient, InMemoryRegistry]:
    registry = InMemoryRegistry()
    for r in resources:
        registry.register_resource(r)
    service = RegistryService(
        registry=registry, session=MagicMock(), authz=AuthorizationService(client=None)
    )
    settings = minimal_oidc_settings(PUBLIC_UI_URL=public_ui_url)
    app = create_app(settings=settings)
    override_anonymous(app)
    app.dependency_overrides[_get_registry_service] = lambda: service
    app.dependency_overrides[_get_settings] = lambda: settings
    return TestClient(app), registry


def _records(client: TestClient) -> dict[str, dict[str, Any]]:
    response = client.get("/api/v1/search-records")
    assert response.status_code == 200
    body = response.json()
    assert isinstance(body, list)
    return {r["id"]: r for r in body}


# ── Mapping ──────────────────────────────────────────────────────────


def test_model_maps_every_field() -> None:
    model = _resource(
        "m-1",
        name="Tumour growth",
        short_description="short",
        description="long",
        version="1.2.0",
        license="MIT",
        authors=[Author(name="Jane Roe", orcid="0000-0001", affiliation="", role="author")],
        publications=[Publication(title="Paper", doi="10.1/x", pmid="", url="")],
        format_tags=["sbml"],
        size_bytes=2048,
        organisms=[Term(label="Homo sapiens", curie="ncbitaxon:9606")],
        domains=[Term(label="Oncology", curie="edam.topic:2640")],
        infectious_agents=[Term(label="SARS-CoV-2", curie="ncbitaxon:2697049")],
        health_conditions=[Term(label="melanoma", curie="doid:1909")],
        biological_processes=[Term(label="apoptotic process", curie="go:0006915")],
        molecular_entities=[Term(label="glucose", curie="chebi:17234")],
        proteins_genes=[Term(label="TNF", curie="uniprot:P01375"), Term(label="X")],
        model_class=[Term(label="agent-based model", curie="mamo:0000024")],
        formalism=[Term(label="ordinary differential equation model")],
        model_scales=["cellular"],
        determinism="deterministic",
        time_dynamics="continuous",
        spatial="3D",
        multiscale=True,
        language_name="python",
        date_published=date(2024, 6, 1),
        # Never part of a record.
        contact_email="jane@example.org",
        contacts=[Contact(name="Jane Roe", email="jane@example.org")],
        organization="RENCI",
    )
    client, _ = _client(model)

    assert _records(client)["mdsc:m-1"] == {
        "id": "mdsc:m-1",
        "catalogs": ["mdsc"],
        "resource_type": "model",
        "url": f"{UI}/models/m-1",
        "alternate_ids": [],
        "name": "Tumour growth",
        "short_description": "short",
        "description": "long",
        "version": "1.2.0",
        "license": "MIT",
        "authors": [
            {"name": "Jane Roe", "orcid": "0000-0001", "affiliation": None, "role": "author"}
        ],
        "publications": [{"title": "Paper", "doi": "10.1/x", "pmid": None, "url": None}],
        "source_repository": None,
        "source_identifier": None,
        "source_url": None,
        "source_revision": None,
        "mdsc": {"runnable": False},
        "languages": ["python"],
        "format_tags": ["sbml"],
        "size_bytes": 2048,
        "organisms": [{"label": "Homo sapiens", "curie": "ncbitaxon:9606"}],
        "topics": [{"label": "Oncology", "curie": "edam.topic:2640"}],
        "infectious_agents": [{"label": "SARS-CoV-2", "curie": "ncbitaxon:2697049"}],
        "health_conditions": [{"label": "melanoma", "curie": "doid:1909"}],
        "biological_processes": [{"label": "apoptotic process", "curie": "go:0006915"}],
        "molecular_entities": [{"label": "glucose", "curie": "chebi:17234"}],
        "proteins_genes": [
            {"label": "TNF", "curie": "uniprot:P01375"},
            {"label": "X", "curie": None},
        ],
        "model_class": [{"label": "agent-based model", "curie": "mamo:0000024"}],
        "formalism": [{"label": "ordinary differential equation model", "curie": None}],
        "model_scales": ["cellular"],
        "determinism": "deterministic",
        "time_dynamics": "continuous",
        "spatial": "3D",
        "multiscale": True,
        "date_published": "2024-06-01",
        "created_at": "2025-01-01T00:00:00Z",
        "updated_at": "2025-01-02T00:00:00Z",
    }


def test_record_carries_no_owner_contact_or_run_data() -> None:
    client, _ = _client(
        _resource("m-1", contact_email="jane@example.org", organization="RENCI", owner="alice")
    )
    record = _records(client)["mdsc:m-1"]
    for key in (
        "owner",
        "contacts",
        "contact_email",
        "organization",
        "registration_status",
        "env_build_status",
        "can_execute",
        "run",
    ):
        assert key not in record
    assert "alice" not in str(record)
    assert "jane@example.org" not in str(record)


def test_unknown_characterization_is_null() -> None:
    client, _ = _client(
        _resource("m-1", determinism="unknown", time_dynamics="unknown", spatial="unknown")
    )
    record = _records(client)["mdsc:m-1"]
    assert record["determinism"] is None
    assert record["time_dynamics"] is None
    assert record["spatial"] is None


def test_no_language_gives_empty_languages() -> None:
    client, _ = _client(_resource("m-1", language_name=""))
    assert _records(client)["mdsc:m-1"]["languages"] == []


def test_dataset_has_no_url() -> None:
    client, _ = _client(
        _resource("d-1", resource_type=ResourceType.DATASET, execution_type=None),
        _resource("t-1", resource_type=ResourceType.TOOL),
    )
    records = _records(client)
    assert records["mdsc:d-1"]["resource_type"] == "dataset"
    assert records["mdsc:d-1"]["url"] is None
    assert records["mdsc:t-1"]["url"] == f"{UI}/models/t-1"


def test_import_adds_its_repository_and_upstream_ids() -> None:
    client, _ = _client(
        _resource(
            "m-1",
            source_repository="biomodels",
            source_identifier="MODEL1006230055",
            source_alternative_identifiers=["BIOMD0000000732"],
            source_url="https://www.biomodels.org/BIOMD0000000732",
            source_revision="6",
        )
    )
    record = _records(client)["mdsc:m-1"]
    assert record["catalogs"] == ["mdsc", "biomodels"]
    assert record["alternate_ids"] == ["biomodels:MODEL1006230055", "biomodels:BIOMD0000000732"]
    assert record["source_repository"] == "biomodels"
    assert record["source_identifier"] == "MODEL1006230055"
    assert record["source_url"] == "https://www.biomodels.org/BIOMD0000000732"
    assert record["source_revision"] == "6"


def test_runnable_follows_the_dal_rule() -> None:
    runnable = _resource("m-1", env_build_status=EnvBuildStatus.RUNNABLE)
    image_pending = _resource(
        "m-2",
        env_build_status=EnvBuildStatus.RUNNABLE,
        containers=[Container(kind="docker", image_name="img@sha256:1")],
        image_review_status=ImageReviewStatus.PENDING_IMAGE_CHECK,
    )
    not_built = _resource("m-3", env_build_status=EnvBuildStatus.READY_FOR_BUILD)
    client, _ = _client(runnable, image_pending, not_built)
    records = _records(client)
    assert records["mdsc:m-1"]["mdsc"] == {"runnable": True}
    assert records["mdsc:m-2"]["mdsc"] == {"runnable": False}
    assert records["mdsc:m-3"]["mdsc"] == {"runnable": False}


# ── Visibility ───────────────────────────────────────────────────────


def test_only_approved_active_resources_appear() -> None:
    client, _ = _client(
        _resource("approved"),
        _resource("approved-dataset", resource_type=ResourceType.DATASET, execution_type=None),
        _resource("draft", registration_status=ResourceRegistrationStatus.DRAFT),
        _resource("pending", registration_status=ResourceRegistrationStatus.PENDING_REVIEW),
        _resource("rejected", registration_status=ResourceRegistrationStatus.REJECTED),
        _resource("superseded", version_status=ResourceVersionStatus.SUPERSEDED),
        _resource("archived", version_status=ResourceVersionStatus.ARCHIVED),
    )
    assert set(_records(client)) == {"mdsc:approved", "mdsc:approved-dataset"}


def test_feed_needs_no_credentials() -> None:
    client, _ = _client(_resource("m-1"))
    assert client.get("/api/v1/search-records").status_code == 200


def test_unconfigured_public_ui_url_is_503() -> None:
    client, _ = _client(_resource("m-1"), public_ui_url="")
    response = client.get("/api/v1/search-records")
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "search_records_not_configured"


# ── ETag / 304 ───────────────────────────────────────────────────────


def test_etag_is_quoted_sha256_of_the_body() -> None:
    import hashlib

    client, _ = _client(_resource("m-1"))
    response = client.get("/api/v1/search-records")
    assert response.headers["etag"] == f'"{hashlib.sha256(response.content).hexdigest()}"'
    assert response.headers["cache-control"] == "no-cache"
    assert response.headers["content-type"] == "application/json"


def test_matching_if_none_match_is_304_without_body() -> None:
    client, _ = _client(_resource("m-1"))
    etag = client.get("/api/v1/search-records").headers["etag"]

    for header in (etag, f"W/{etag}", f'"stale", {etag}', "*"):
        response = client.get("/api/v1/search-records", headers={"If-None-Match": header})
        assert response.status_code == 304, header
        assert response.content == b""
        assert response.headers["etag"] == etag


def test_stale_if_none_match_gets_the_body() -> None:
    client, _ = _client(_resource("m-1"))
    response = client.get("/api/v1/search-records", headers={"If-None-Match": '"stale"'})
    assert response.status_code == 200
    assert [r["id"] for r in response.json()] == ["mdsc:m-1"]


def test_etag_changes_with_the_data() -> None:
    client, registry = _client(_resource("m-1"))
    first = client.get("/api/v1/search-records").headers["etag"]
    assert client.get("/api/v1/search-records").headers["etag"] == first

    registry.register_resource(_resource("m-2"))
    response = client.get("/api/v1/search-records", headers={"If-None-Match": first})
    assert response.status_code == 200
    assert response.headers["etag"] != first
