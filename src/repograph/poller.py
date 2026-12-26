from __future__ import annotations

import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from repograph.config import Settings
from repograph.db.client import GraphDBClient
from repograph.scanners.code_maps import extract_code_maps
from repograph.scanners.discovery import discover_repositories
from repograph.scanners.manifest import scan_manifests_and_evidence
from repograph.scanners.ontology import scan_ontologies


def run_poll(
    settings: Settings,
    *,
    force: bool = False,
    run_graphify: bool = False,
    roots: list[Path] | None = None,
    max_repos: int | None = None,
    include_ontologies: bool = True,
) -> dict[str, Any]:
    """Incremental zero-LLM repository and code-map polling pipeline."""
    started_at = datetime.now(timezone.utc).isoformat()
    t0 = time.monotonic()
    scan_roots = roots if roots is not None else settings.scan_roots

    repos = discover_repositories(scan_roots, max_depth=settings.max_depth)
    if max_repos is not None:
        repos = repos[:max_repos]

    known_paths = {r["directory_path"]: r["local_id"] for r in repos}
    changed = 0
    skipped = 0
    failed = 0
    graphs_updated = 0
    ont_count = 0

    with GraphDBClient(settings) as db:
        db.init_schema()
        existing_sigs = {} if force else db.get_repo_signatures()

        for repo in repos:
            prev_sig = existing_sigs.get(repo["directory_path"])
            if not force and prev_sig == repo["change_signature"]:
                skipped += 1
                continue
            try:
                db.upsert_repository(repo)
                packages, evidences = scan_manifests_and_evidence(repo, known_paths)
                db.replace_packages(repo["local_id"], packages)
                db.replace_evidence(repo["local_id"], evidences)

                maps = extract_code_maps(
                    repo,
                    run_graphify=run_graphify,
                    max_nodes=settings.max_graph_nodes_per_tool,
                    max_edges=settings.max_graph_edges_per_tool,
                )
                for tool, (nodes, edges, meta) in maps.items():
                    db.replace_code_graph(repo["local_id"], tool, nodes, edges, meta)
                    graphs_updated += 1
                changed += 1
            except Exception:
                failed += 1

        if include_ontologies:
            modules = scan_ontologies(settings.ontology_root)
            db.upsert_ontologies(modules)
            ont_count = len(modules)

        duration_s = round(time.monotonic() - t0, 3)
        run_summary = {
            "id": f"urn:repograph:poll:{uuid.uuid4().hex[:12]}",
            "started_at": started_at,
            "finished_at": datetime.now(timezone.utc).isoformat(),
            "duration_s": duration_s,
            "mode": "force" if force else "incremental",
            "discovered": len(repos),
            "changed": changed,
            "skipped": skipped,
            "failed": failed,
            "graphs_updated": graphs_updated,
            "ontologies_synced": ont_count,
            "llm_tokens_used": 0,
        }
        db.record_poll_run(run_summary)
        return run_summary


def refresh_single_repo(
    settings: Settings,
    identifier_or_path: str,
    *,
    force: bool = False,
    run_graphify: bool = True,
) -> dict[str, Any]:
    """Incrementally refresh a single repository by path, slug, name, or URI."""
    target_path = Path(identifier_or_path).expanduser()
    with GraphDBClient(settings) as db:
        db.init_schema()
        if not target_path.exists():
            rec = db.get_repo(identifier_or_path)
            if not rec or not rec.get("local"):
                return {"error": f"Repository not found: {identifier_or_path}"}
            target_path = Path(rec["local"]["directory_path"]).expanduser()
        target_path = target_path.resolve()
        repos = discover_repositories([target_path], max_depth=0, include_worktrees=True)
        if not repos:
            return {"error": f"Not a git repository: {target_path}"}
        repo = repos[0]
        existing_sigs = {} if force else db.get_repo_signatures()
        if not force and existing_sigs.get(repo["directory_path"]) == repo["change_signature"]:
            return {
                "status": "unchanged",
                "repo": repo["name"],
                "path": repo["directory_path"],
                "head_sha": repo["head_sha"],
                "llm_tokens_used": 0,
            }
        db.upsert_repository(repo)
        known_paths = {r["path"]: r["id"] for r in db.list_repos(limit=1000) if r.get("path")}
        known_paths[repo["directory_path"]] = repo["local_id"]
        packages, evidences = scan_manifests_and_evidence(repo, known_paths)
        db.replace_packages(repo["local_id"], packages)
        db.replace_evidence(repo["local_id"], evidences)
        maps = extract_code_maps(
            repo,
            run_graphify=run_graphify,
            max_nodes=settings.max_graph_nodes_per_tool,
            max_edges=settings.max_graph_edges_per_tool,
        )
        for tool, (nodes, edges, meta) in maps.items():
            db.replace_code_graph(repo["local_id"], tool, nodes, edges, meta)
        return {
            "status": "updated",
            "repo": repo["name"],
            "path": repo["directory_path"],
            "head_sha": repo["head_sha"],
            "packages": len(packages),
            "evidences": len(evidences),
            "graphs_updated": list(maps.keys()),
            "llm_tokens_used": 0,
        }
