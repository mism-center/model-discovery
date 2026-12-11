"""Bioregistry-normalized CURIEs for vocabulary terms, computed the same way CAIRNS does.

``curie_from_iri`` is a copy of ``cairns-api/cairns/search/curies.py``: the two must
agree, or a facet value from MDSC and the same term from another catalog stop matching.
"""

from __future__ import annotations

import re

import bioregistry

# Bioregistry's own IRI parser mis-parses some identifiers.org prefixes
# (e.g. kisao → "idot:kisao/…"), so identifiers.org IRIs are split here and only
# the resulting CURIE is normalized.
_IDENTIFIERS_ORG = re.compile(r"^https?://identifiers\.org/([^/:]+)[/:](.+)$", re.IGNORECASE)


def curie_from_iri(iri: str | None) -> str | None:
    iri = (iri or "").strip()
    if not iri:
        return None
    match = _IDENTIFIERS_ORG.match(iri)
    curie: str | None
    if match:
        curie = bioregistry.normalize_curie(f"{match.group(1)}:{match.group(2)}")
    else:
        curie = bioregistry.curie_from_iri(iri)
        curie = bioregistry.normalize_curie(curie) if curie else None
    return curie if curie and bioregistry.is_valid_curie(curie) else None


def curie_from_accession(scheme: str | None, value: str | None) -> str | None:
    """``scheme:value`` normalized by Bioregistry, or None unless it is a valid CURIE."""
    scheme, value = (scheme or "").strip(), (value or "").strip()
    if not scheme or not value:
        return None
    curie = bioregistry.normalize_curie(f"{scheme}:{value}")
    return curie if curie and bioregistry.is_valid_curie(curie) else None
