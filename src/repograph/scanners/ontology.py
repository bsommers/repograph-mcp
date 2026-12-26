from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from rdflib import Graph, Namespace, OWL, RDF, RDFS
from rdflib.namespace import SKOS

OCAT = Namespace("https://bsommers.github.io/ontology-catalog/meta#")


def _tilde_path(path: Path) -> str:
    home = Path.home().resolve()
    try:
        return f"~/{path.resolve().relative_to(home)}"
    except ValueError:
        return str(path.resolve())


def _parse_ttl_module(
    ttl_path: Path,
    repo_name: str,
    local_repo_id: str | None,
    publication_status: str,
    tier_hint: str | None = None,
    prefix_hint: str = "",
) -> dict[str, Any] | None:
    g = Graph()
    try:
        g.parse(str(ttl_path), format="turtle")
    except Exception:
        return None
    ont_uri = next(g.subjects(RDF.type, OWL.Ontology), None)
    iri = str(ont_uri) if ont_uri else f"file://{ttl_path}"
    label = str(g.value(ont_uri, RDFS.label) or ttl_path.stem) if ont_uri else ttl_path.stem
    definition = str(g.value(ont_uri, SKOS.definition) or "") if ont_uri else ""
    tier_val = str(g.value(ont_uri, OCAT.tier) or tier_hint or "unknown") if ont_uri else (tier_hint or "unknown")
    imports = [str(x) for x in g.objects(ont_uri, OWL.imports)] if ont_uri else []

    terms: list[dict[str, Any]] = []
    for cls in g.subjects(RDF.type, OWL.Class):
        if not str(cls).startswith("http"):
            continue
        terms.append(
            {
                "iri": str(cls),
                "label": str(g.value(cls, RDFS.label) or str(cls).rsplit("#", 1)[-1].rsplit("/", 1)[-1]),
                "kind": "owl:Class",
                "definition": str(g.value(cls, SKOS.definition) or "")[:400],
            }
        )
    for kind_uri, kind_name in (
        (OWL.ObjectProperty, "owl:ObjectProperty"),
        (OWL.DatatypeProperty, "owl:DatatypeProperty"),
        (OWL.NamedIndividual, "owl:NamedIndividual"),
    ):
        for subj in g.subjects(RDF.type, kind_uri):
            if not str(subj).startswith("http"):
                continue
            terms.append(
                {
                    "iri": str(subj),
                    "label": str(g.value(subj, RDFS.label) or str(subj).rsplit("#", 1)[-1].rsplit("/", 1)[-1]),
                    "kind": kind_name,
                    "definition": str(g.value(subj, SKOS.definition) or "")[:400],
                }
            )
    return {
        "id": iri,
        "iri": iri,
        "prefix": prefix_hint,
        "tier": tier_val,
        "label": label,
        "definition": definition[:500],
        "file_path": _tilde_path(ttl_path),
        "repo_name": repo_name,
        "local_repo_id": local_repo_id,
        "publication_status": publication_status,
        "term_count": len(terms),
        "imports": imports,
        "terms": terms,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }


def scan_ontologies(ontology_root: Path) -> list[dict[str, Any]]:
    """Discover published and unpublished BFO 4-tier ontologies under ~/src/ontology."""
    ontology_root = ontology_root.expanduser().resolve()
    if not ontology_root.is_dir():
        return []
    modules: list[dict[str, Any]] = []
    seen_files: set[Path] = set()

    # 1. Canonical ontology-catalog via catalog.json
    cat_dir = ontology_root / "ontology-catalog"
    cat_file = cat_dir / "catalog.json"
    if cat_file.is_file():
        cat_repo_id = f"urn:repograph:clone:{_tilde_path(cat_dir)}"
        try:
            data = json.loads(cat_file.read_text(encoding="utf-8"))
            for m in data.get("modules") or []:
                f = (cat_dir / m["file"]).resolve()
                if not f.is_file():
                    continue
                seen_files.add(f)
                prefixes = m.get("prefixes") or {}
                prefix = next(iter(prefixes.keys()), "")
                status = "vendored" if m.get("vendored") else "catalog"
                parsed = _parse_ttl_module(
                    f,
                    repo_name="ontology-catalog",
                    local_repo_id=cat_repo_id,
                    publication_status=status,
                    tier_hint=str(m.get("tier", "")),
                    prefix_hint=prefix,
                )
                if parsed:
                    modules.append(parsed)
        except (OSError, json.JSONDecodeError):
            pass

    # 2. Tier-4 examples in ontology-catalog
    t4_dir = cat_dir / "examples" / "tier4"
    if t4_dir.is_dir():
        cat_repo_id = f"urn:repograph:clone:{_tilde_path(cat_dir)}"
        for f in sorted(t4_dir.glob("*.ttl")):
            if f.resolve() in seen_files:
                continue
            seen_files.add(f.resolve())
            parsed = _parse_ttl_module(
                f,
                repo_name="ontology-catalog",
                local_repo_id=cat_repo_id,
                publication_status="example-tier4",
                tier_hint="4",
                prefix_hint="data",
            )
            if parsed:
                modules.append(parsed)

    # 3. Unpublished / sibling ontology repos under ~/src/ontology
    for sub in sorted(ontology_root.iterdir()):
        if not sub.is_dir() or sub.name in ("ontology-catalog", "OntoLogic-backup-pre-public.git"):
            continue
        if sub.name.startswith("OntoLogic-") and sub.name != "OntoLogic-work":
            continue
        repo_id = f"urn:repograph:clone:{_tilde_path(sub)}" if (sub / ".git").exists() else None
        for ttl in sorted(sub.rglob("*.ttl")):
            if any(part in (".venv", "node_modules", ".git", "target", "output") for part in ttl.parts):
                continue
            if ttl.name.endswith(".shacl.ttl"):
                continue
            if ttl.resolve() in seen_files:
                continue
            seen_files.add(ttl.resolve())
            tier_hint = "3"
            low = ttl.name.lower()
            if "tier1" in low or "bfo" in low:
                tier_hint = "1"
            elif "tier2" in low or "cco" in low or "mid" in low:
                tier_hint = "2"
            elif "data" in ttl.parts or "tier4" in low or "ops" in low:
                tier_hint = "4"
            parsed = _parse_ttl_module(
                ttl,
                repo_name=sub.name,
                local_repo_id=repo_id,
                publication_status="unpublished",
                tier_hint=tier_hint,
            )
            if parsed:
                modules.append(parsed)

    return modules
