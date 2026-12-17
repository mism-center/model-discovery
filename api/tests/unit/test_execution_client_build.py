"""ExecutionClient.build payload: `model` is sent only when set."""

import json
from typing import Any

import httpx

from mismapi.clients.execution_client import ExecutionClient


def _client_capturing(sent: list[dict[str, Any]]) -> ExecutionClient:
    """ExecutionClient whose HTTP transport records each JSON body it posts."""

    def handler(request: httpx.Request) -> httpx.Response:
        sent.append(json.loads(request.content))
        return httpx.Response(200, json={"resource_id": "m-1", "status": "pending"})

    client = ExecutionClient(base_url="http://exec")
    client._client = httpx.AsyncClient(  # pylint: disable=protected-access
        base_url="http://exec", transport=httpx.MockTransport(handler)
    )
    return client


async def test_build_omits_blank_model() -> None:
    # Exec 422s on a blank model, so a blank must not be sent.
    sent: list[dict[str, Any]] = []
    await _client_capturing(sent).build(resource_id="m-1", prompt="p")
    assert sent == [{"resource_id": "m-1", "annotation_subpath": "metadata-package", "prompt": "p"}]


async def test_build_sends_model() -> None:
    sent: list[dict[str, Any]] = []
    await _client_capturing(sent).build(resource_id="m-1", prompt="p", model="gpt-4o-mini")
    assert sent[0]["model"] == "gpt-4o-mini"
