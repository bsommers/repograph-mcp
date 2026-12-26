from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from mcp.server.mcpserver import MCPServer

from repograph.config import get_settings
from repograph.db.client import GraphDBClient
from repograph.ontology.governance import (
    diff_ontology_version as _diff_ontology_version,
    validate_ontology_patch as _validate_ontology_patch,
)

UPDATE_ROADMAP_SUMMARY = {
    "status": "read-only (mutation deferred to roadmap)",
    "doc": "/home/bill/src/repograph/docs/ONTOLOGY-UPDATE-ROADMAP.md",
    "planned_phases": [
        "1. Proposal API (`propose_ontology_change`): emit Turtle patch + rationale as PR/draft artifact (no direct write).",
        "2. Automated Gate: parse, tier-direction check, BFO grounding, English label/definition, SHACL (`ocat check`), and HermiT reasoning (`ocat reason`).",
        "3. Generator Sync: run `ocat generate` for derived modules, `catalog-v001.xml`, and alignment bridges.",
        "4. Scoped Approval & Audit: signed approval token + append-only Provenance event (`assess:Finding` / `ocat:sourceSha256`) before merging to git.",
        "5. Graph Re-sync: incremental `ontologyScanner` refresh into Neo4j after commit.",
    ],
}


def create_ontology_server() -> MCPServer:
    mcp = MCPServer(
        "ontology-ro",
        instructions=(
            "Read-only MCP server for the 4-tier BFO-informed ontology stack (Tier 1 BFO, "
            "Tier 2 CCO/ia/sd/assess, Tier 3 domain ontologies including repo-ecosystem & "
            "code-mapping, Tier 4 instance graphs, bridges, and unpublished modules in ~/src/ontology). "
            "All mutation endpoints are intentionally deferred to docs/ONTOLOGY-UPDATE-ROADMAP.md."
        ),
    )

    def _dumps(obj: Any) -> str:
        return json.dumps(obj, indent=2, default=str)

    @mcp.tool()
    def list_modules(tier: str | None = None, status: str | None = None) -> str:
        """List ontology modules filtered by tier (1|2|3|4|meta|bridge) and/or status (catalog|vendored|example-tier4|unpublished)."""
        with GraphDBClient(get_settings()) as db:
            return _dumps(db.list_ontologies(tier=tier, status=status))

    @mcp.tool()
    def get_module(identifier: str) -> str:
        """Return metadata, imports, hosting repository, and term list for one ontology module (IRI, prefix, or label)."""
        with GraphDBClient(get_settings()) as db:
            rows = db.run_read_cypher(
                """
                MATCH (o:OntologyModule)
                WHERE o.id = $id OR o.iri = $id OR o.prefix = $id OR toLower(o.label) = toLower($id)
                OPTIONAL MATCH (o)-[:DEFINES_TERM]->(t:OntologyTerm)
                RETURN properties(o) AS module,
                       collect({iri: t.iri, label: t.label, kind: t.kind, definition: t.definition})[..300] AS terms
                LIMIT 1
                """,
                {"id": identifier},
            )
            return _dumps(rows[0] if rows else {"error": f"Ontology module not found: {identifier}"})

    @mcp.tool()
    def search_terms(query: str, tier: str | None = None, kind: str | None = None, limit: int = 40) -> str:
        """Search classes, properties, and named individuals across all indexed ontologies."""
        where = ["(toLower(t.label) CONTAINS toLower($q) OR toLower(t.iri) CONTAINS toLower($q) OR toLower(coalesce(t.definition,'')) CONTAINS toLower($q))"]
        params: dict[str, Any] = {"q": query, "limit": min(max(limit, 1), 200)}
        if tier:
            where.append("toString(t.tier) = toString($tier)")
            params["tier"] = tier
        if kind:
            where.append("t.kind = $kind")
            params["kind"] = kind
        cypher = (
            "MATCH (o:OntologyModule)-[:DEFINES_TERM]->(t:OntologyTerm) "
            f"WHERE {' AND '.join(where)} "
            "RETURN t.iri AS iri, t.label AS label, t.kind AS kind, t.tier AS tier, "
            "t.definition AS definition, o.prefix AS prefix, o.publication_status AS status, "
            "o.file_path AS file_path "
            "ORDER BY t.tier, t.label LIMIT $limit"
        )
        with GraphDBClient(get_settings()) as db:
            return _dumps(db.run_read_cypher(cypher, params))

    @mcp.tool()
    def get_ontology_summary() -> str:
        """Return counts of ontology modules and terms grouped by tier and publication status."""
        with GraphDBClient(get_settings()) as db:
            rows = db.run_read_cypher(
                """
                MATCH (o:OntologyModule)
                RETURN o.tier AS tier, o.publication_status AS status,
                       count(o) AS modules, sum(coalesce(o.term_count, 0)) AS terms
                ORDER BY tier, status
                """
            )
            return _dumps(rows)

    @mcp.tool()
    def list_unpublished_technologies() -> str:
        """List unpublished ontology modules discovered outside ontology-catalog."""
        with GraphDBClient(get_settings()) as db:
            return _dumps(db.list_ontologies(status="unpublished"))

    @mcp.tool()
    def read_ontology_file(file_path: str, max_lines: int = 250) -> str:
        """Read-only view of a Turtle (.ttl) or JSON catalog file inside ~/src/ontology."""
        root = get_settings().ontology_root.resolve()
        candidate = Path(file_path.replace("~", str(Path.home()), 1) if file_path.startswith("~") else file_path).resolve()
        try:
            candidate.relative_to(root)
        except ValueError:
            return _dumps({"error": f"Path must reside under {root}"})
        if not candidate.is_file() or candidate.suffix not in (".ttl", ".json", ".rq", ".md", ".xml"):
            return _dumps({"error": f"Unsupported or missing file: {candidate}"})
        lines = candidate.read_text(encoding="utf-8", errors="ignore").splitlines()
        cap = min(max(max_lines, 1), 600)
        return _dumps(
            {
                "path": str(candidate),
                "total_lines": len(lines),
                "truncated": len(lines) > cap,
                "content": "\n".join(lines[:cap]),
            }
        )

    @mcp.tool()
    def get_update_roadmap() -> str:
        """Describe the deferred, governed design for future ontology updates via MCP."""
        return _dumps(UPDATE_ROADMAP_SUMMARY)

    @mcp.tool()
    def validate_ontology_patch(
        patch_turtle: str,
        module_id: str | None = None,
        declared_tier: int | None = None,
    ) -> str:
        """Read-only dry-run validation of a proposed Turtle ontology patch (parse, tier direction, label/def hygiene)."""
        return _dumps(
            _validate_ontology_patch(
                patch_turtle,
                module_id=module_id,
                declared_tier=declared_tier,
            )
        )

    @mcp.tool()
    def diff_ontology_version(
        module_file: str,
        base_ref: str = "HEAD~1",
        head_ref: str = "HEAD",
    ) -> str:
        """Read-only git diff of an ontology module file inside ~/src/ontology."""
        return _dumps(
            _diff_ontology_version(
                get_settings().ontology_root,
                module_file,
                base_ref=base_ref,
                head_ref=head_ref,
            )
        )

    return mcp


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the read-only BFO ontology MCP server.")
    parser.add_argument(
        "--transport",
        choices=("stdio", "streamable-http", "sse"),
        default="stdio",
    )
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8798)
    args = parser.parse_args()
    server = create_ontology_server()
    server.run(transport=args.transport, host=args.host, port=args.port) if args.transport != "stdio" else server.run(transport="stdio")


if __name__ == "__main__":
    main()
