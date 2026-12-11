#!/usr/bin/env python3
"""Generate ``src/mismapi/schemas/cairns_search.py`` from CAIRNS's OpenAPI document.

The gateway forwards CAIRNS ``POST /search`` and serves its records as the
``/search-records`` feed, so the shapes are CAIRNS's, not ours. Generating them
from the committed ``spec/cairns-openapi.json`` makes a CAIRNS contract change a
reviewable diff instead of a silent mismatch.

Only the search contract is generated: ``SearchRequest``, ``SearchResponse``,
``SearchResult``, ``SearchRecord`` and the schemas they reference.

    cairns_codegen.py            Regenerate the module from the committed spec.
    cairns_codegen.py --check    Exit 1 if the committed module differs from the spec.
    cairns_codegen.py --fetch    Refresh the spec from $CAIRNS_API_URL/openapi.json first.

``--fetch`` is the only mode that touches the network, and it rewrites the
committed spec: review that diff before regenerating, because it is the upstream
change itself.
"""

from __future__ import annotations

import argparse
import difflib
import json
import os
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
SPEC = ROOT / "spec" / "cairns-openapi.json"
TARGET = ROOT / "src" / "mismapi" / "schemas" / "cairns_search.py"
ROOT_SCHEMAS = ("SearchRequest", "SearchResponse", "SearchResult", "SearchRecord")
REF_PREFIX = "#/components/schemas/"

# `--disable-timestamp` and the `builtin` formatter keep regeneration byte-stable,
# so `--check` only fails on a real change. The formatter takes its line length from
# a pyproject.toml beside the output, so `generate` always writes into a temp dir.
CODEGEN_ARGS = [
    "--input-file-type",
    "openapi",
    "--output-model-type",
    "pydantic_v2.BaseModel",
    "--target-python-version",
    "3.12",
    "--use-standard-collections",
    "--use-union-operator",
    "--field-constraints",
    "--use-schema-description",
    "--strict-nullable",
    "--enum-field-as-literal",
    "all",
    "--collapse-root-models",
    "--output-datetime-class",
    "datetime",
    "--disable-timestamp",
    "--formatters",
    "builtin",
]

HEADER = '''"""Generated from ``spec/cairns-openapi.json`` -- do not edit by hand.

Regenerate with ``python scripts/cairns_codegen.py``.
"""

'''


def _refs(node: Any) -> set[str]:
    if isinstance(node, dict):
        found = set()
        ref = node.get("$ref")
        if isinstance(ref, str) and ref.startswith(REF_PREFIX):
            found.add(ref.removeprefix(REF_PREFIX))
        for value in node.values():
            found |= _refs(value)
        return found
    if isinstance(node, list):
        return set().union(*(_refs(item) for item in node))
    return set()


def search_contract(spec: dict[str, Any]) -> dict[str, Any]:
    """``spec`` cut down to the search schemas and everything they reference."""
    schemas = spec["components"]["schemas"]
    keep: set[str] = set()
    pending = list(ROOT_SCHEMAS)
    while pending:
        name = pending.pop()
        if name in keep:
            continue
        keep.add(name)
        pending.extend(_refs(schemas[name]) - keep)
    return {
        "openapi": spec["openapi"],
        "info": spec["info"],
        "paths": {},
        "components": {"schemas": {name: schemas[name] for name in sorted(keep)}},
    }


def generate(spec_path: Path) -> str:
    contract = search_contract(json.loads(spec_path.read_text()))
    with tempfile.TemporaryDirectory() as tmp:
        pruned = Path(tmp) / "search-contract.json"
        out = Path(tmp) / TARGET.name
        pruned.write_text(json.dumps(contract, indent=2))
        subprocess.run(
            [
                sys.executable,
                "-m",
                "datamodel_code_generator",
                "--input",
                str(pruned),
                "--output",
                str(out),
                *CODEGEN_ARGS,
            ],
            check=True,
            capture_output=True,
        )
        return HEADER + out.read_text()


def fetch(url: str) -> bool:
    """Pull the live spec into ``spec/cairns-openapi.json``. True if it changed."""
    with urllib.request.urlopen(url, timeout=30) as resp:  # noqa: S310 - operator-supplied URL
        body = resp.read().decode()
    try:
        fresh = json.dumps(json.loads(body), indent=2) + "\n"
    except ValueError as exc:
        raise SystemExit(f"{url} did not return JSON -- got {body[:80]!r}") from exc
    previous = SPEC.read_text() if SPEC.exists() else ""
    if fresh == previous:
        return False
    SPEC.parent.mkdir(parents=True, exist_ok=True)
    SPEC.write_text(fresh)
    return True


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="verify the committed module matches the spec; exit 1 if not",
    )
    parser.add_argument(
        "--fetch",
        action="store_true",
        help="refresh spec/cairns-openapi.json from the live CAIRNS first",
    )
    parser.add_argument(
        "--url",
        default=None,
        help="spec URL for --fetch (default: $CAIRNS_API_URL/openapi.json)",
    )
    args = parser.parse_args()

    if args.fetch:
        base = os.environ.get("CAIRNS_API_URL", "").rstrip("/")
        url = args.url or (f"{base}/openapi.json" if base else "")
        if not url:
            parser.error("--fetch needs --url or CAIRNS_API_URL")
        print("spec changed" if fetch(url) else "spec unchanged", f"({url})")

    want = generate(SPEC)
    if not args.check:
        TARGET.write_text(want)
        print(f"wrote {TARGET.relative_to(ROOT)}")
        return 0

    have = TARGET.read_text() if TARGET.exists() else ""
    if want == have:
        print(f"{TARGET.relative_to(ROOT)} is in sync with {SPEC.relative_to(ROOT)}")
        return 0
    sys.stdout.writelines(
        difflib.unified_diff(
            have.splitlines(keepends=True),
            want.splitlines(keepends=True),
            fromfile="committed",
            tofile="regenerated",
        )
    )
    print("\nout of sync -- run: python scripts/cairns_codegen.py", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
