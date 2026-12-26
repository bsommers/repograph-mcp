from __future__ import annotations

import hashlib
import json
import subprocess
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from rdflib import Graph
from rdflib.namespace import OWL, RDF, RDFS, SKOS


def _sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _infer_tier_from_iri(iri: str) -> int | None:
    low = iri.lower()
    if "/tier1/" in low or "bfo" in low:
        return 1
    if "/tier2/" in low or "/cco" in low:
        return 2
    if "/tier3/" in low:
        return 3
    if "/tier4/" in low:
        return 4
    return None


def validate_ontology_patch(
    patch_turtle: str,
    *,
    module_id: str | None = None,
    declared_tier: int | None = None,
) -> dict[str, Any]:
    """Read-only validation gate for proposed Turtle ontology patches.

    Checks:
    1. Valid Turtle syntax via rdflib.
    2. Downward-only tier import direction when tier hints are present.
    3. Presence of rdfs:label and skos:definition on declared classes/properties.
    """
    digest = _sha256_text(patch_turtle)
    errors: list[str] = []
    warnings: list[str] = []

    g = Graph()
    try:
        g.parse(data=patch_turtle, format="turtle")
    except Exception as exc:  # noqa: BLE001
        return {
            "valid": False,
            "sha256": digest,
            "module_id": module_id,
            "triples": 0,
            "errors": [f"Turtle parse error: {exc}"],
            "warnings": [],
        }

    # Check owl:imports direction (higher tier may import lower/equal tier, never vice versa).
    ontologies = list(g.subjects(RDF.type, OWL.Ontology))
    for ont in ontologies:
        ont_tier = declared_tier if declared_tier is not None else _infer_tier_from_iri(str(ont))
        if ont_tier is None:
            continue
        for imp in g.objects(ont, OWL.imports):
            imp_tier = _infer_tier_from_iri(str(imp))
            if imp_tier is not None and imp_tier > ont_tier:
                errors.append(
                    f"Upward tier import forbidden: Tier {ont_tier} ({ont}) imports Tier {imp_tier} ({imp})"
                )

    # Check English label & definition hygiene on declared OWL classes/properties.
    declared_terms: set[Any] = set()
    for kind in (OWL.Class, OWL.ObjectProperty, OWL.DatatypeProperty, OWL.AnnotationProperty):
        for s in g.subjects(RDF.type, kind):
            if str(s).startswith("http"):
                declared_terms.add(s)

    missing_labels = 0
    missing_defs = 0
    for term in sorted(declared_terms, key=str):
        if not list(g.objects(term, RDFS.label)):
            missing_labels += 1
        if not list(g.objects(term, SKOS.definition)):
            missing_defs += 1
    if missing_labels:
        warnings.append(f"{missing_labels} declared term(s) missing rdfs:label")
    if missing_defs:
        warnings.append(f"{missing_defs} declared term(s) missing skos:definition")

    return {
        "valid": len(errors) == 0,
        "sha256": digest,
        "module_id": module_id,
        "triples": len(g),
        "declared_terms": len(declared_terms),
        "ontologies": [str(o) for o in ontologies],
        "errors": errors,
        "warnings": warnings,
    }


def diff_ontology_version(
    ontology_root: Path,
    module_file: str,
    base_ref: str = "HEAD~1",
    head_ref: str = "HEAD",
) -> dict[str, Any]:
    """Return read-only git diff for an ontology file under ontology_root."""
    root = ontology_root.resolve()
    candidate = (
        Path(module_file.replace("~", str(Path.home()), 1))
        if module_file.startswith("~")
        else (root / module_file if not Path(module_file).is_absolute() else Path(module_file))
    ).resolve()
    try:
        rel = candidate.relative_to(root)
    except ValueError:
        return {"error": f"Path must reside under {root}"}

    # Find enclosing git repository inside ontology_root.
    repo_dir = candidate.parent
    while repo_dir != root.parent and not (repo_dir / ".git").exists():
        repo_dir = repo_dir.parent
    if not (repo_dir / ".git").exists():
        return {"error": f"No git repository found containing {candidate}"}

    repo_rel = candidate.relative_to(repo_dir)
    proc = subprocess.run(
        ["git", "-C", str(repo_dir), "diff", "--no-ext-diff", f"{base_ref}..{head_ref}", "--", str(repo_rel)],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if proc.returncode != 0:
        return {"error": proc.stderr.strip() or f"git diff exited with {proc.returncode}"}
    return {
        "repo": str(repo_dir),
        "file": str(rel),
        "base_ref": base_ref,
        "head_ref": head_ref,
        "diff": proc.stdout,
    }


def create_ontology_proposal(
    *,
    module_id: str,
    patch_turtle: str,
    rationale: str,
    out_dir: Path,
    tier: int = 3,
    author: str = "agent",
    source_file: str | None = None,
) -> dict[str, Any]:
    """Validate and emit a draft ontology change proposal artifact (never writes to ontology-catalog)."""
    validation = validate_ontology_patch(patch_turtle, module_id=module_id, declared_tier=tier)
    out_dir.mkdir(parents=True, exist_ok=True)
    proposal_id = f"prop-{uuid.uuid4().hex[:10]}"
    now = datetime.now(UTC).isoformat()

    ttl_path = out_dir / f"{proposal_id}.ttl"
    meta_path = out_dir / f"{proposal_id}.proposal.json"

    ttl_path.write_text(patch_turtle, encoding="utf-8")
    record = {
        "id": proposal_id,
        "status": "pending_review" if validation["valid"] else "validation_failed",
        "requires_human_approval": tier in (1, 2, 3),
        "created_at": now,
        "author": author,
        "module_id": module_id,
        "tier": tier,
        "rationale": rationale,
        "source_file": source_file,
        "patch_file": str(ttl_path),
        "patch_sha256": validation["sha256"],
        "validation": validation,
        "next_steps": [
            "Review patch and rationale.",
            "Apply on a feature branch in ~/src/ontology/ontology-catalog.",
            "Run `uv run ocat check && uv run ocat reason && uv run ocat generate --check`.",
            "Merge via PR and let repograph refresh Neo4j OntologyModule/OntologyTerm nodes.",
        ],
    }
    meta_path.write_text(json.dumps(record, indent=2), encoding="utf-8")
    return {**record, "metadata_file": str(meta_path)}
