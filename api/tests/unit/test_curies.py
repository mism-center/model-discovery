import pytest

from mismapi.services.curies import curie_from_accession, curie_from_iri


@pytest.mark.parametrize(
    ("iri", "curie"),
    [
        ("http://purl.obolibrary.org/obo/NCBITaxon_9606", "ncbitaxon:9606"),
        ("http://purl.obolibrary.org/obo/GO_0006915", "go:0006915"),
        ("http://identifiers.org/mamo/MAMO_0000024", "mamo:0000024"),
        ("https://identifiers.org/MAMO:MAMO_0000046", "mamo:0000046"),
        ("http://edamontology.org/topic_3307", "edam.topic:3307"),
        ("http://purl.obolibrary.org/obo/CHEBI_15422", "chebi:15422"),
        ("  http://purl.obolibrary.org/obo/NCBITaxon_562  ", "ncbitaxon:562"),
    ],
)
def test_curie_from_iri(iri: str, curie: str) -> None:
    assert curie_from_iri(iri) == curie


@pytest.mark.parametrize("iri", ["https://example.org/terms/not-a-term", "", "   ", None])
def test_curie_from_iri_is_none_for_anything_bioregistry_rejects(iri: str | None) -> None:
    assert curie_from_iri(iri) is None


@pytest.mark.parametrize(
    ("scheme", "value", "curie"),
    [
        ("uniprot", "P01375", "uniprot:P01375"),
        ("UniProt", "P01375", "uniprot:P01375"),
        ("hgnc", "11892", "hgnc:11892"),
        ("ncbigene", "7124", "ncbigene:7124"),
        ("ensembl", "ENSG00000232810", "ensembl:ENSG00000232810"),
    ],
)
def test_curie_from_accession(scheme: str, value: str, curie: str) -> None:
    assert curie_from_accession(scheme, value) == curie


@pytest.mark.parametrize(
    ("scheme", "value"),
    [
        ("hgnc", "TNF"),
        ("uniprot", "not an accession"),
        ("", "P01375"),
        ("uniprot", None),
        (None, None),
    ],
)
def test_curie_from_accession_is_none_unless_valid(scheme: str | None, value: str | None) -> None:
    assert curie_from_accession(scheme, value) is None
