from __future__ import annotations

import argparse
import json
from pathlib import Path

from repograph.config import get_settings
from repograph.db.client import GraphDBClient
from repograph.ontology.exporter import export_tier4_turtle
from repograph.poller import run_poll


def main() -> None:
    parser = argparse.ArgumentParser(
        prog="repograph",
        description="Multi-graph repository registry, poller, ontology linker, and MCP servers.",
    )
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("init-db", help="Create Neo4j constraints, indexes, and mapping-tool nodes.")

    p_poll = sub.add_parser("poll", help="Run incremental zero-LLM repository & code-map polling.")
    p_poll.add_argument("--force", action="store_true", help="Re-map even unchanged repositories.")
    p_poll.add_argument(
        "--run-graphify",
        action="store_true",
        help="Invoke `graphify update --no-cluster` (AST-only, no LLM) for repos lacking graph.json.",
    )
    p_poll.add_argument("--roots", nargs="*", help="Override scan root directories.")
    p_poll.add_argument("--max-repos", type=int, default=None)
    p_poll.add_argument(
        "--workers",
        type=int,
        default=None,
        help="Number of parallel codemappers (default: REPOGRAPH_CODEMAP_WORKERS or 5).",
    )
    p_poll.add_argument(
        "--lookback-hours",
        type=float,
        default=None,
        help="Base lookback window in hours; effective cutoff is 1.5x this window.",
    )
    p_poll.add_argument("--no-ontologies", action="store_true")

    sub.add_parser("status", help="Show registry totals and recent poll runs.")
    sub.add_parser("schema", help="Print Neo4j schema summary.")

    p_exp = sub.add_parser("export-ttl", help="Export Tier-4 Turtle graph aligned with reco/cmap.")
    p_exp.add_argument("--out", default=None)

    p_ont = sub.add_parser("ontology", help="Governed ontology validation and draft proposal helpers.")
    ont_sub = p_ont.add_subparsers(dest="ont_cmd", required=True)
    p_ont_val = ont_sub.add_parser("validate", help="Dry-run validate a Turtle patch file.")
    p_ont_val.add_argument("patch_file")
    p_ont_val.add_argument("--module-id", default=None)
    p_ont_val.add_argument("--tier", type=int, default=None)
    p_ont_prop = ont_sub.add_parser("propose", help="Create a draft ontology proposal artifact (no repo mutation).")
    p_ont_prop.add_argument("patch_file")
    p_ont_prop.add_argument("--module-id", required=True)
    p_ont_prop.add_argument("--rationale", required=True)
    p_ont_prop.add_argument("--tier", type=int, default=3)
    p_ont_prop.add_argument("--out-dir", default="/home/bill/src/repograph/data/proposals")

    p_serve = sub.add_parser("serve", help="Run repograph or ontology MCP server.")
    p_serve.add_argument("surface", choices=("repograph", "ontology"), default="repograph", nargs="?")
    p_serve.add_argument("--transport", choices=("stdio", "streamable-http", "sse"), default="streamable-http")
    p_serve.add_argument("--host", default="127.0.0.1")
    p_serve.add_argument("--port", type=int, default=None)

    args = parser.parse_args()
    settings = get_settings()

    if args.cmd == "init-db":
        with GraphDBClient(settings) as db:
            print(json.dumps(db.init_schema(), indent=2))
    elif args.cmd == "poll":
        roots = [Path(r).expanduser().resolve() for r in args.roots] if args.roots else None
        res = run_poll(
            settings,
            force=args.force,
            run_graphify=args.run_graphify,
            roots=roots,
            max_repos=args.max_repos,
            include_ontologies=not args.no_ontologies,
            workers=args.workers,
            lookback_hours=args.lookback_hours,
        )
        print(json.dumps(res, indent=2))
    elif args.cmd == "status":
        with GraphDBClient(settings) as db:
            print(json.dumps(db.get_refresh_status(), indent=2, default=str))
    elif args.cmd == "schema":
        with GraphDBClient(settings) as db:
            print(json.dumps(db.get_db_schema(), indent=2, default=str))
    elif args.cmd == "export-ttl":
        out = Path(args.out).expanduser().resolve() if args.out else settings.default_ttl_export
        with GraphDBClient(settings) as db:
            snap = db.export_rdf_snapshot()
        saved = export_tier4_turtle(snap, out)
        print(json.dumps({"exported": str(saved), "repos": len(snap["local_repos"]), "graphs": len(snap["graphs"])}, indent=2))
    elif args.cmd == "ontology":
        from repograph.ontology.governance import create_ontology_proposal, validate_ontology_patch

        patch_path = Path(args.patch_file).expanduser().resolve()
        patch_text = patch_path.read_text(encoding="utf-8")
        if args.ont_cmd == "validate":
            res = validate_ontology_patch(patch_text, module_id=args.module_id, declared_tier=args.tier)
            print(json.dumps(res, indent=2))
        elif args.ont_cmd == "propose":
            res = create_ontology_proposal(
                module_id=args.module_id,
                patch_turtle=patch_text,
                rationale=args.rationale,
                out_dir=Path(args.out_dir).expanduser().resolve(),
                tier=args.tier,
                source_file=str(patch_path),
            )
            print(json.dumps(res, indent=2))
    elif args.cmd == "serve":
        if args.surface == "ontology":
            from repograph.mcp_server.ontology_server import create_ontology_server

            port = args.port or 8798
            s = create_ontology_server()
            s.run(transport=args.transport, host=args.host, port=port) if args.transport != "stdio" else s.run(transport="stdio")
        else:
            from repograph.mcp_server.server import create_server

            port = args.port or settings.mcp_port
            s = create_server()
            s.run(transport=args.transport, host=args.host, port=port) if args.transport != "stdio" else s.run(transport="stdio")


if __name__ == "__main__":
    main()
