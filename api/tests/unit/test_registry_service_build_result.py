"""Unit tests for RegistryService.apply_build_result.

The execution API reports an envagent build back to discovery; a verified L3
build makes the model runnable with the built image, anything else marks the
build failed without touching the run recipe.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from unittest.mock import MagicMock

import pytest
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
from mism_registry.types import Argument, EntryPoint, IODetail, Output, Verification

from mismapi.core.errors import APIError
from mismapi.schemas.registry import BuildResultCallback
from mismapi.services.authorization_service import AuthorizationService
from mismapi.services.registry_service import RegistryService

IMAGE = "docker.io/mismplatform/envbuild@sha256:8e05fd"


def _service(
    env_build_status: EnvBuildStatus = EnvBuildStatus.BUILDING,
    **resource_kwargs: Any,
) -> tuple[RegistryService, InMemoryRegistry]:
    """Service over an in-memory registry holding one approved model ``m-1``."""
    registry = InMemoryRegistry()
    registry.register_resource(
        Resource(
            id="m-1",
            name="Example Model",
            resource_type=ResourceType.MODEL,
            location_uri="irods:///m-1/0.1.0",
            execution_type=ExecutionType.PYTHON,
            version="0.1.0",
            version_status=ResourceVersionStatus.ACTIVE,
            owner="dana",
            registration_status=ResourceRegistrationStatus.APPROVED,
            env_build_status=env_build_status,
            created_at=datetime(2025, 1, 1, tzinfo=UTC),
            **resource_kwargs,
        )
    )
    service = RegistryService(
        registry=registry, session=MagicMock(), authz=AuthorizationService(client=None)
    )
    return service, registry


def _result(**overrides: Any) -> BuildResultCallback:
    """A verified L3 result in the execution API's shape (extra keys ignored)."""
    body: dict[str, Any] = {
        "resource_id": "m-1",
        "run_id": "98d9da1c66",
        "job": {"name": "envbuild-98d9da1c66", "status": "succeeded", "exit_code": None},
        "outcome": "verified",
        "ladder_reached": "L3",
        "image": {"ref": IMAGE, "digest": "sha256:8e05fd"},
        "reason": "",
        "failure_class": None,
        "routes_to": "retry",
        "runtime": {
            "entrypoint": [],
            "install_mode": "mounted",
            "mount": {"code_path": "/model", "output_path": "/outputs"},
            "env_vars": {"MPLBACKEND": "Agg"},
        },
        "artifacts": {"annotation_patch": None},
        "attempts": [{"attempt": 1}],
        "verdict": {"entrypoint_used": "python run.py"},
    }
    body.update(overrides)
    return BuildResultCallback.model_validate(body)


def test_verified_l3_makes_model_runnable() -> None:
    service, _ = _service(
        entry_points=[EntryPoint(command="python other.py"), EntryPoint(command="python run.py")],
        io=IODetail(outputs=(Output(name="a"), Output(name="b", destination="/keep"))),
    )
    r = service.apply_build_result(_result())

    assert r.env_build_status == EnvBuildStatus.RUNNABLE
    assert r.containers[0].image_name == IMAGE
    assert r.containers[0].registry == "docker.io"
    assert r.image_review_status == ImageReviewStatus.IMAGE_APPROVED
    # Proven command moved to the front, the other one kept.
    assert [e.command for e in r.entry_points] == ["python run.py", "python other.py"]
    # Only empty destinations take the mount's output_path.
    assert r.io is not None
    assert [o.destination for o in r.io.outputs] == ["/outputs", "/keep"]


def test_unknown_command_is_prepended_and_output_added() -> None:
    service, _ = _service(entry_points=[EntryPoint(command="python other.py")])
    r = service.apply_build_result(
        _result(
            verdict={}, runtime={"entrypoint": ["python", "a b.py"], "mount": {"output_path": "/o"}}
        )
    )
    assert [e.command for e in r.entry_points] == ["python 'a b.py'", "python other.py"]
    assert r.io is not None
    assert [(o.name, o.destination) for o in r.io.outputs] == [("outputs", "/o")]


@pytest.mark.parametrize(
    "overrides",
    [
        {"ladder_reached": "L2"},
        {"outcome": "failed", "failure_class": "ABI_MISMATCH", "reason": "arrow"},
        {"image": None},
    ],
)
def test_non_verified_marks_build_failed_and_leaves_recipe(overrides: dict[str, Any]) -> None:
    service, _ = _service(entry_points=[EntryPoint(command="python other.py")])
    r = service.apply_build_result(_result(**overrides))

    assert r.env_build_status == EnvBuildStatus.BUILD_FAILED
    assert r.env_build_error
    assert r.containers == []
    assert [e.command for e in r.entry_points] == ["python other.py"]


def test_failure_error_text() -> None:
    service, _ = _service()
    r = service.apply_build_result(
        _result(outcome="failed", failure_class="ABI_MISMATCH", reason="arrow")
    )
    assert r.env_build_error == "ABI_MISMATCH: arrow"


def test_replay_of_applied_build_is_noop() -> None:
    service, _ = _service()
    first = service.apply_build_result(_result())
    again = service.apply_build_result(_result())
    assert again.env_build_status == EnvBuildStatus.RUNNABLE
    assert again.entry_points == first.entry_points


RR = (
    'python -c "import roadrunner,sys; print(roadrunner.RoadRunner(sys.argv[1])'
    '.simulate(0, float(sys.argv[2]), 1000))" <MODEL> <END_TIME>'
)
SBML = "BIOMD0000000012_url.xml"
RR_RUN = RR.replace("<MODEL>", SBML).replace("<END_TIME>", "10")


def _rr_service() -> tuple[RegistryService, InMemoryRegistry]:
    """The mism-dev Repressilator: one templated entry, END_TIME without a default."""
    return _service(
        entry_points=[
            EntryPoint(
                command=RR,
                purpose="libroadrunner runner",
                arguments=(
                    Argument(name="MODEL", default=SBML, data_type="path", position=1),
                    Argument(name="END_TIME", default=None, data_type="float", position=2),
                ),
            ),
            EntryPoint(command="CopasiSE model.cps"),
            EntryPoint(
                command="python old.py",
                verification=Verification(status="verified", job_id="older-job"),
            ),
        ]
    )


def _rr_result() -> BuildResultCallback:
    # Fields every entry_point_results row carries; typed so mypy accepts the mixed values.
    item: dict[str, Any] = {
        "bindings": {},
        "failed_rung": None,
        "failure_class": None,
        "l3_claim": None,
    }
    return _result(
        verdict={
            "job_id": "job-rr",
            "entrypoint_used": RR_RUN,
            "entry_point_results": [
                {
                    **item,
                    "template": RR,
                    "command": RR_RUN,
                    "primary": True,
                    "status": "verified",
                    "bindings": {"MODEL": SBML, "END_TIME": "10"},
                },
                {
                    **item,
                    "template": "CopasiSE  model.cps",  # whitespace differs: still the same entry
                    "command": "CopasiSE model.cps",
                    "primary": False,
                    "status": "failed",
                    "failure_class": "RUNTIME_ERROR",
                    "failed_rung": "L3",
                },
            ],
        }
    )


def test_verified_template_is_marked_not_duplicated() -> None:
    """The filled command envagent ran is the template's entry, not a new one."""
    service, _ = _rr_service()
    r = service.apply_build_result(_rr_result())

    assert [e.command for e in r.entry_points] == [RR, "CopasiSE model.cps", "python old.py"]
    rr, copasi, old = r.entry_points
    assert rr.verification == Verification(
        status="verified", note=f"ran with MODEL={SBML}, END_TIME=10", job_id="job-rr"
    )
    assert rr.purpose == "libroadrunner runner"  # status never rewrites the prose
    # The proven value fills the blank that had no default, typed as declared,
    # so the stored entry renders the command that ran instead of dropping it.
    assert [a.default for a in rr.arguments] == [SBML, 10.0]
    assert rr.to_cli().endswith(f"{SBML} 10.0")
    assert copasi.verification == Verification(
        status="failed", note="RUNTIME_ERROR L3", job_id="job-rr"
    )
    assert old.verification is None  # described an older image


def test_replay_of_entry_results_is_noop() -> None:
    service, _ = _rr_service()
    first = service.apply_build_result(_rr_result())
    again = service.apply_build_result(_rr_result())
    assert again.entry_points == first.entry_points


def test_unlisted_primary_is_added_once_as_repo_example() -> None:
    service, _ = _service(entry_points=[EntryPoint(command="python other.py")])
    verdict = {
        "entrypoint_used": "python demo.py",
        "entry_point_results": [
            {"template": None, "command": "python demo.py", "primary": True, "status": "verified"},
            {
                "template": "python other.py",
                "command": None,
                "primary": False,
                "status": "skipped",
                "reason": "file_missing: other.py does not exist in the repo",
            },
        ],
    }
    service.apply_build_result(_result(verdict=verdict))
    r = service.apply_build_result(_result(verdict=verdict))

    assert [e.command for e in r.entry_points] == ["python demo.py", "python other.py"]
    demo, other = r.entry_points
    assert demo.purpose == "repo example run by envbuild"
    assert demo.verification is not None and demo.verification.status == "verified"
    assert other.verification is not None and other.verification.status == "skipped"
    assert other.verification.note.startswith("file_missing")


def test_legacy_verdict_marks_proven_command() -> None:
    """A verdict without entry_point_results: the proven command alone is verified."""
    service, _ = _service(
        entry_points=[EntryPoint(command="python other.py"), EntryPoint(command="python run.py")]
    )
    r = service.apply_build_result(_result())
    run, other = r.entry_points
    assert run.command == "python run.py" and run.purpose == ""
    assert run.verification is not None and run.verification.status == "verified"
    assert other.verification is None


def test_ready_for_build_steps_through_building() -> None:
    service, _ = _service(env_build_status=EnvBuildStatus.READY_FOR_BUILD)
    assert service.apply_build_result(_result()).env_build_status == EnvBuildStatus.RUNNABLE


def test_not_ready_model_is_409() -> None:
    service, _ = _service(env_build_status=EnvBuildStatus.NOT_READY)
    with pytest.raises(APIError) as excinfo:
        service.apply_build_result(_result())
    assert excinfo.value.status_code == 409


def test_unknown_model_is_404() -> None:
    service, _ = _service()
    with pytest.raises(APIError) as excinfo:
        service.apply_build_result(_result(resource_id="nope"))
    assert excinfo.value.status_code == 404
