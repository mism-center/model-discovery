"""RegistryService.list_models / list_datasets: who sees which rows, and paging.

Runs over the DAL's in-memory registry, so the visibility rule, filters, order
and paging are the DAL's own. Covered:
  * Anonymous callers see approved resources only.
  * Signed-in callers also see their own, never another user's unapproved ones;
    an empty ``owner`` belongs to nobody.
  * ``upload_reviewer`` also sees every ``pending_review`` model;
    ``image_checker`` every ``pending_image_check`` one.
  * ``version_status`` defaults to active; statuses filter on top of visibility.
  * ``total`` counts every visible match, not just the page.
  * ``list_datasets`` keeps approved-or-own.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock, MagicMock

from mism_registry.enums import (
    ExecutionType,
    ImageReviewStatus,
    ResourceRegistrationStatus,
    ResourceType,
    ResourceVersionStatus,
)
from mism_registry.in_memory import InMemoryRegistry
from mism_registry.resource import Resource

from mismapi.auth.principal import AuthenticatedPrincipal
from mismapi.services.authorization_service import AuthorizationService
from mismapi.services.registry_service import RegistryService

_APPROVED = ResourceRegistrationStatus.APPROVED
_PENDING = ResourceRegistrationStatus.PENDING_REVIEW
_DRAFT = ResourceRegistrationStatus.DRAFT
_IMAGE_PENDING = ImageReviewStatus.PENDING_IMAGE_CHECK
_T0 = datetime(2025, 1, 1, tzinfo=UTC)


def _principal(subject: str = "alice") -> AuthenticatedPrincipal:
    return AuthenticatedPrincipal(
        subject=subject,
        issuer="test",
        audience="mism-api",
        scopes=set(),
    )


def _resource(
    resource_id: str,
    *,
    resource_type: ResourceType = ResourceType.MODEL,
    owner: str = "alice",
    registration_status: ResourceRegistrationStatus = _APPROVED,
    age_days: int = 0,
    **overrides: Any,
) -> Resource:
    fields: dict[str, Any] = {
        "id": resource_id,
        "name": f"Resource {resource_id}",
        "resource_type": resource_type,
        "location_uri": f"irods:///{resource_type.value}s/{resource_id}",
        "execution_type": ExecutionType.PYTHON,
        "version": "0.1.0",
        "version_status": ResourceVersionStatus.ACTIVE,
        "registration_status": registration_status,
        "owner": owner,
        "created_at": _T0 - timedelta(days=age_days),
    }
    fields.update(overrides)
    return Resource(**fields)


def _service(*resources: Resource, roles: tuple[str, ...] = ()) -> RegistryService:
    registry = InMemoryRegistry()
    for r in resources:
        registry.register_resource(r)
    authz = MagicMock(spec=AuthorizationService)
    authz.get_platform_capabilities = AsyncMock(
        return_value={
            role: role in roles
            for role in ("uploader", "upload_reviewer", "image_checker", "executor")
        }
    )
    return RegistryService(registry=registry, session=MagicMock(), authz=authz)


async def _model_ids(service: RegistryService, **kwargs: Any) -> list[str]:
    page = await service.list_models(**kwargs)
    return [r.id for r in page.resources]


# ── list_models — anonymous caller ────────────────────────────────────────────


async def test_list_models_anonymous_sees_only_approved() -> None:
    service = _service(
        _resource("m-1"),
        _resource("m-2", registration_status=_PENDING, age_days=1),
        _resource("m-3", registration_status=_DRAFT, age_days=2),
    )

    assert await _model_ids(service, principal=None) == ["m-1"]


async def test_list_models_anonymous_never_asks_for_roles() -> None:
    service = _service(_resource("m-1"))
    await service.list_models(principal=None)
    service._authz.get_platform_capabilities.assert_not_called()  # type: ignore[attr-defined]


# ── list_models — signed-in caller ────────────────────────────────────────────


async def test_list_models_authenticated_sees_approved_and_own_unapproved() -> None:
    service = _service(
        _resource("m-1", owner="alice"),
        _resource("m-2", owner="alice", registration_status=_PENDING, age_days=1),
        _resource("m-3", owner="bob", registration_status=_PENDING, age_days=2),
    )

    assert await _model_ids(service, principal=_principal("alice")) == ["m-1", "m-2"]


async def test_list_models_caller_does_not_see_others_unapproved() -> None:
    service = _service(_resource("m-1", owner="bob", registration_status=_PENDING))

    assert await _model_ids(service, principal=_principal("alice")) == []


async def test_list_models_unresolved_roles_grant_no_reviewer_visibility() -> None:
    service = _service(
        _resource("m-1", owner="bob"),
        _resource("m-2", owner="alice", registration_status=_PENDING, age_days=1),
        _resource("m-3", owner="bob", registration_status=_PENDING, age_days=2),
    )
    service._authz.get_platform_capabilities.side_effect = RuntimeError("openfga down")  # type: ignore[attr-defined]

    assert await _model_ids(service, principal=_principal("alice")) == ["m-1", "m-2"]


async def test_list_models_empty_owner_visible_to_nobody() -> None:
    service = _service(_resource("m-1", owner="", registration_status=_PENDING))

    assert await _model_ids(service, principal=_principal("alice")) == []


# ── list_models — reviewers ───────────────────────────────────────────────────


async def test_upload_reviewer_sees_every_pending_review_model() -> None:
    service = _service(
        _resource("bob-pending", owner="bob", registration_status=_PENDING),
        _resource("bob-draft", owner="bob", registration_status=_DRAFT, age_days=1),
        _resource(
            "bob-image",
            owner="bob",
            image_review_status=_IMAGE_PENDING,
            registration_status=ResourceRegistrationStatus.REJECTED,
            age_days=2,
        ),
        roles=("upload_reviewer",),
    )

    assert await _model_ids(service, principal=_principal("rita")) == ["bob-pending"]


async def test_image_checker_sees_every_pending_image_check_model() -> None:
    service = _service(
        _resource(
            "bob-image",
            owner="bob",
            registration_status=ResourceRegistrationStatus.REJECTED,
            image_review_status=_IMAGE_PENDING,
        ),
        _resource("bob-pending", owner="bob", registration_status=_PENDING, age_days=1),
        roles=("image_checker",),
    )

    assert await _model_ids(service, principal=_principal("ivan")) == ["bob-image"]


async def test_reviewer_queue_filter_composes_with_visibility() -> None:
    service = _service(
        _resource("approved"),
        _resource("bob-pending", owner="bob", registration_status=_PENDING, age_days=1),
        _resource("carol-pending", owner="carol", registration_status=_PENDING, age_days=2),
        roles=("upload_reviewer",),
    )

    assert await _model_ids(
        service, principal=_principal("rita"), registration_status=_PENDING
    ) == ["bob-pending", "carol-pending"]


async def test_owner_queue_without_the_role_shows_only_own_pending() -> None:
    service = _service(
        _resource("approved"),
        _resource("alice-pending", owner="alice", registration_status=_PENDING, age_days=1),
        _resource("bob-pending", owner="bob", registration_status=_PENDING, age_days=2),
    )

    assert await _model_ids(
        service, principal=_principal("alice"), registration_status=_PENDING
    ) == ["alice-pending"]


# ── list_models — version status, order, paging ───────────────────────────────


async def test_list_models_defaults_to_active_versions() -> None:
    service = _service(
        _resource("active"),
        _resource("old", version_status=ResourceVersionStatus.SUPERSEDED, age_days=1),
    )

    assert await _model_ids(service, principal=None) == ["active"]
    assert await _model_ids(
        service, principal=None, version_status=ResourceVersionStatus.SUPERSEDED
    ) == ["old"]


async def test_list_models_pages_newest_first_and_counts_every_match() -> None:
    service = _service(
        *(_resource(f"m-{i}", age_days=i) for i in range(5)),
        _resource("hidden", owner="bob", registration_status=_PENDING),
    )

    page = await service.list_models(principal=_principal("alice"), limit=2, offset=1)

    assert page.total == 5
    assert [r.id for r in page.resources] == ["m-1", "m-2"]


async def test_list_models_excludes_datasets() -> None:
    service = _service(
        _resource("m-1"),
        _resource("d-1", resource_type=ResourceType.DATASET, execution_type=None),
    )

    assert await _model_ids(service, principal=None) == ["m-1"]


# ── list_datasets ─────────────────────────────────────────────────────────────


def _dataset(resource_id: str, **kwargs: Any) -> Resource:
    return _resource(resource_id, resource_type=ResourceType.DATASET, execution_type=None, **kwargs)


def test_list_datasets_anonymous_sees_only_approved() -> None:
    service = _service(_dataset("d-1"), _dataset("d-2", registration_status=_PENDING, age_days=1))

    page = service.list_datasets(principal=None)

    assert [r.id for r in page.resources] == ["d-1"]


def test_list_datasets_authenticated_sees_approved_and_own_unapproved() -> None:
    service = _service(
        _dataset("d-1", owner="alice"),
        _dataset("d-2", owner="alice", registration_status=_PENDING, age_days=1),
        _dataset("d-3", owner="bob", registration_status=_PENDING, age_days=2),
        roles=("upload_reviewer",),
    )

    page = service.list_datasets(principal=_principal("alice"))

    assert [r.id for r in page.resources] == ["d-1", "d-2"]


def test_list_datasets_pages_and_counts_visible_rows() -> None:
    service = _service(
        *(_dataset(f"d-{i}", age_days=i) for i in range(3)),
        _dataset("hidden", owner="bob", registration_status=_PENDING),
    )

    page = service.list_datasets(principal=None, limit=1, offset=1)

    assert page.total == 3
    assert [r.id for r in page.resources] == ["d-1"]
