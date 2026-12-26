from __future__ import annotations

from pathlib import Path

from repograph.ontology.governance import (
    create_ontology_proposal,
    validate_ontology_patch,
)


def test_validate_ontology_patch_valid() -> None:
    ttl = """
    @prefix owl: <http://www.w3.org/2002/07/owl#> .
    @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
    @prefix skos: <http://www.w3.org/2004/02/skos/core#> .
    @prefix ex: <https://example.org/tier3/demo#> .

    <https://example.org/tier3/demo> a owl:Ontology ;
        owl:imports <https://example.org/tier1/bfo> .

    ex:Widget a owl:Class ;
        rdfs:label "Widget"@en ;
        skos:definition "A test domain class."@en .
    """
    res = validate_ontology_patch(ttl, module_id="demo", declared_tier=3)
    assert res["valid"] is True
    assert res["errors"] == []
    assert res["warnings"] == []
    assert res["declared_terms"] == 1


def test_validate_ontology_patch_blocks_upward_import() -> None:
    ttl = """
    @prefix owl: <http://www.w3.org/2002/07/owl#> .
    <https://example.org/tier1/bad> a owl:Ontology ;
        owl:imports <https://example.org/tier3/domain> .
    """
    res = validate_ontology_patch(ttl, declared_tier=1)
    assert res["valid"] is False
    assert any("Upward tier import" in e for e in res["errors"])


def test_create_ontology_proposal(tmp_path: Path) -> None:
    ttl = """
    @prefix owl: <http://www.w3.org/2002/07/owl#> .
    @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
    @prefix skos: <http://www.w3.org/2004/02/skos/core#> .
    @prefix ex: <https://example.org/tier3/demo#> .

    ex:Thing a owl:Class ;
        rdfs:label "Thing"@en ;
        skos:definition "Example entity."@en .
    """
    prop = create_ontology_proposal(
        module_id="demo",
        patch_turtle=ttl,
        rationale="Add example class.",
        out_dir=tmp_path,
        tier=3,
    )
    assert prop["status"] == "pending_review"
    assert prop["requires_human_approval"] is True
    assert Path(prop["patch_file"]).is_file()
    assert Path(prop["metadata_file"]).is_file()
