from __future__ import annotations

import argparse
import json
from typing import Any

from mcp.server.mcpserver import MCPServer

from repograph.config import get_settings
from repograph.db.client import GraphDBClient
from repograph.ontology.exporter import export_tier4_turtle
from repograph.poller import refresh_single_repo


def create_server() -> MCPServer:
    mcp = MCPServer(
        "repograph",
        instructions=(
            "Query the local Neo4j multi-graph repository registry: discover repositories, "
            "inspect DB schema, trace inter-repo dependencies and evidence, search code-map "
            "symbols (graphify/codegraph/gitnexus), list BFO 4-tier ontologies, and trigger "
            "incremental single-repo refreshes."
        ),
    )

    def _dumps(obj: Any) -> str:
        return json.dumps(obj, indent=2, default=str)

    @mcp.tool()
    def list_repos(
        owner: str | None = None,
        language: str | None = None,
        changed_since: str | None = None,
        has_graph: bool | None = None,
        search: str | None = None,
        limit: int = 100,
    ) -> str:
        """List discovered local/hosted repositories with optional filters."""
        with GraphDBClient(get_settings()) as db:
            return _dumps(
                db.list_repos(
                    owner=owner,
                    language=language,
                    changed_since=changed_since,
                    has_graph=has_graph,
                    search=search,
                    limit=min(max(limit, 1), 500),
                )
            )

    @mcp.tool()
    def get_repo(identifier: str) -> str:
        """Get full details for one repository by URI, slug (owner/name), name, or path."""
        with GraphDBClient(get_settings()) as db:
            rec = db.get_repo(identifier)
            return _dumps(rec if rec is not None else {"error": f"Not found: {identifier}"})

    @mcp.tool()
    def get_db_schema() -> str:
        """Return Neo4j labels, relationship types, property keys, counts, and constraints."""
        with GraphDBClient(get_settings()) as db:
            return _dumps(db.get_db_schema())

    @mcp.tool()
    def get_dependencies(
        identifier: str,
        direction: str = "both",
        min_evidence_level: str = "mention",
    ) -> str:
        """Trace inter-repo dependencies and citations (direction: in|out|both)."""
        with GraphDBClient(get_settings()) as db:
            return _dumps(
                db.get_dependencies(
                    identifier=identifier,
                    direction=direction,
                    min_evidence_level=min_evidence_level,
                )
            )

    @mcp.tool()
    def get_repo_graph(identifier: str, tool: str = "all", limit: int = 200) -> str:
        """Return stored code-map subgraph nodes and edges (tool: all|graphify|codegraph|gitnexus)."""
        with GraphDBClient(get_settings()) as db:
            return _dumps(db.get_repo_graph(identifier, tool=tool, limit=min(max(limit, 1), 1000)))

    @mcp.tool()
    def find_symbol(query: str, repo_id: str | None = None, limit: int = 25) -> str:
        """Search mapped code-graph symbols across one or all repositories."""
        with GraphDBClient(get_settings()) as db:
            return _dumps(db.find_symbol(query, repo_id=repo_id, limit=min(max(limit, 1), 200)))

    @mcp.tool()
    def shortest_path(source: str, target: str) -> str:
        """Find shortest graph path (up to 6 hops) between two repos, symbols, or ontologies."""
        with GraphDBClient(get_settings()) as db:
            return _dumps(db.shortest_path(source, target))

    @mcp.tool()
    def query_cypher(cypher: str, params_json: str = "{}") -> str:
        """Execute a read-only Cypher query against the repograph Neo4j database."""
        params = json.loads(params_json) if params_json else {}
        if not isinstance(params, dict):
            return _dumps({"error": "params_json must decode to a JSON object"})
        with GraphDBClient(get_settings()) as db:
            try:
                rows = db.run_read_cypher(cypher, params)
                return _dumps(rows[:500])
            except Exception as exc:
                return _dumps({"error": str(exc)})

    @mcp.tool()
    def list_ontologies(tier: str | None = None, status: str | None = None) -> str:
        """List BFO 4-tier ontology modules (published, vendored, example-tier4, unpublished)."""
        with GraphDBClient(get_settings()) as db:
            return _dumps(db.list_ontologies(tier=tier, status=status))

    @mcp.tool()
    def get_refresh_status() -> str:
        """Return registry totals and recent incremental poll runs (including LLM token usage = 0)."""
        with GraphDBClient(get_settings()) as db:
            return _dumps(db.get_refresh_status())

    @mcp.tool()
    def refresh_repo(identifier_or_path: str, force: bool = False) -> str:
        """Incrementally refresh a single repository (skips unchanged HEAD/manifests unless force=True)."""
        return _dumps(refresh_single_repo(get_settings(), identifier_or_path, force=force, run_graphify=True))

    @mcp.tool()
    def export_tier4_ttl(output_path: str = "") -> str:
        """Export current registry and code-map metadata as BFO/reco/cmap Tier-4 Turtle."""
        settings = get_settings()
        from pathlib import Path

        out = Path(output_path).expanduser().resolve() if output_path else settings.default_ttl_export
        with GraphDBClient(settings) as db:
            snap = db.export_rdf_snapshot()
        saved = export_tier4_turtle(snap, out)
        return _dumps({"exported": str(saved), "repos": len(snap["local_repos"]), "graphs": len(snap["graphs"])})

    return mcp


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the repograph MCP server.")
    parser.add_argument(
        "--transport",
        choices=("stdio", "streamable-http", "sse"),
        default="stdio",
    )
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8797)
    args = parser.parse_args()
    server = create_server()
    server.run(transport=args.transport, host=args.host, port=args.port) if args.transport != "stdio" else server.run(transport="stdio")


if __name__ == "__main__":
    main()
