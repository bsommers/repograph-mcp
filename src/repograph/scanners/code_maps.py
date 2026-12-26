from __future__ import annotations

import json
import os
import shutil
import signal
import sqlite3
import subprocess
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from repograph.scanners.scip import load_scip


def _node_uid(repo_id: str, tool: str, raw_id: str) -> str:
    return f"urn:repograph:node:{tool}:{repo_id}:{raw_id}"


def _run_graphify_with_timeouts(
    repo_path: Path,
    soft_timeout_s: int,
    hard_timeout_s: int,
) -> bool:
    """Run deterministic AST-only `graphify update --no-cluster` with soft (SIGTERM) and hard (SIGKILL) caps.

    Returns True if the subprocess timed out.
    """
    hard_s = max(hard_timeout_s, soft_timeout_s)
    grace_s = max(1, hard_s - soft_timeout_s)
    try:
        proc = subprocess.Popen(
            ["graphify", "update", str(repo_path), "--no-cluster"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
    except OSError:
        return False

    try:
        proc.wait(timeout=soft_timeout_s)
        return False
    except subprocess.TimeoutExpired:
        # Soft timeout reached: ask the process group to exit gracefully.
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except OSError:
            pass
        try:
            proc.wait(timeout=grace_s)
            return True
        except subprocess.TimeoutExpired:
            # Hard timeout reached: force-kill the process group.
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except OSError:
                pass
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                pass
            return True


def _load_graphify(
    repo_path: Path,
    repo_id: str,
    run_graphify: bool,
    max_nodes: int,
    max_edges: int,
    soft_timeout_s: int,
    hard_timeout_s: int,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]] | None:
    graph_file = repo_path / "graphify-out" / "graph.json"
    timed_out = False
    if run_graphify and not graph_file.is_file() and shutil.which("graphify"):
        # Deterministic AST-only update: zero LLM tokens.
        timed_out = _run_graphify_with_timeouts(repo_path, soft_timeout_s, hard_timeout_s)
    if not graph_file.is_file():
        return None
    try:
        data = json.loads(graph_file.read_text(encoding="utf-8", errors="ignore"))
    except (OSError, json.JSONDecodeError):
        return None
    raw_nodes = data.get("nodes") or []
    raw_links = data.get("links") or data.get("edges") or []
    raw_node_count = len(raw_nodes)
    raw_edge_count = len(raw_links)
    nodes: list[dict[str, Any]] = []
    valid_ids: set[str] = set()
    for nd in raw_nodes[:max_nodes]:
        raw_id = str(nd.get("id", "")).strip()
        if not raw_id:
            continue
        uid = _node_uid(repo_id, "graphify", raw_id)
        valid_ids.add(raw_id)
        nodes.append(
            {
                "id": uid,
                "label": str(nd.get("label") or nd.get("name") or raw_id)[:180],
                "kind": str(nd.get("file_type") or nd.get("kind") or nd.get("type") or "node"),
                "file_path": str(nd.get("source_file") or nd.get("file") or ""),
                "community": str(nd.get("community", "")),
            }
        )
    edges: list[dict[str, Any]] = []
    for ed in raw_links[:max_edges]:
        src = str(ed.get("source", ""))
        dst = str(ed.get("target", ""))
        if src not in valid_ids or dst not in valid_ids or src == dst:
            continue
        edges.append(
            {
                "source": _node_uid(repo_id, "graphify", src),
                "target": _node_uid(repo_id, "graphify", dst),
                "kind": str(ed.get("relation") or ed.get("type") or "related_to"),
                "weight": float(ed.get("weight", 1.0) or 1.0),
            }
        )
    truncated = raw_node_count > max_nodes or raw_edge_count > max_edges
    return (
        nodes,
        edges,
        {
            "source_path": str(graph_file),
            "updated_at": datetime.now(UTC).isoformat(),
            "raw_node_count": raw_node_count,
            "raw_edge_count": raw_edge_count,
            "truncated": truncated,
            "timed_out": timed_out,
        },
    )


def _load_codegraph(
    repo_path: Path,
    repo_id: str,
    max_nodes: int,
    max_edges: int,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]] | None:
    db_file = repo_path / ".codegraph" / "codegraph.db"
    if not db_file.is_file():
        return None
    try:
        conn = sqlite3.connect(f"file:{db_file}?mode=ro", uri=True, timeout=5)
        conn.row_factory = sqlite3.Row
    except sqlite3.Error:
        return None
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []
    raw_node_count = 0
    raw_edge_count = 0
    try:
        tables = {
            r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
        node_table = "nodes" if "nodes" in tables else ("symbols" if "symbols" in tables else None)
        if node_table:
            raw_node_count = int(conn.execute(f"SELECT COUNT(*) FROM `{node_table}`").fetchone()[0])
            cols = {r[1] for r in conn.execute(f"PRAGMA table_info({node_table})").fetchall()}
            id_col = "id" if "id" in cols else next(iter(cols))
            label_col = next((c for c in ("name", "label", "symbol", "qualified_name") if c in cols), id_col)
            kind_col = next((c for c in ("kind", "type", "node_type") if c in cols), None)
            file_col = next((c for c in ("file_path", "file", "path") if c in cols), None)
            sel = [f"`{id_col}` AS nid", f"`{label_col}` AS label"]
            sel.append(f"`{kind_col}` AS kind" if kind_col else "'symbol' AS kind")
            sel.append(f"`{file_col}` AS fp" if file_col else "'' AS fp")
            valid_ids: set[str] = set()
            for r in conn.execute(f"SELECT {', '.join(sel)} FROM `{node_table}` LIMIT ?", (max_nodes,)):
                raw_id = str(r["nid"])
                valid_ids.add(raw_id)
                nodes.append(
                    {
                        "id": _node_uid(repo_id, "codegraph", raw_id),
                        "label": str(r["label"] or raw_id)[:180],
                        "kind": str(r["kind"] or "symbol"),
                        "file_path": str(r["fp"] or ""),
                        "community": "",
                    }
                )
            edge_table = "edges" if "edges" in tables else ("relations" if "relations" in tables else None)
            if edge_table:
                raw_edge_count = int(conn.execute(f"SELECT COUNT(*) FROM `{edge_table}`").fetchone()[0])
                ecols = {r[1] for r in conn.execute(f"PRAGMA table_info({edge_table})").fetchall()}
                scol = next((c for c in ("source", "source_id", "from_id", "caller_id") if c in ecols), None)
                tcol = next((c for c in ("target", "target_id", "to_id", "callee_id") if c in ecols), None)
                kcol = next((c for c in ("kind", "type", "relation", "edge_type") if c in ecols), None)
                if scol and tcol:
                    esel = [f"`{scol}` AS src", f"`{tcol}` AS dst"]
                    esel.append(f"`{kcol}` AS kind" if kcol else "'calls' AS kind")
                    for r in conn.execute(f"SELECT {', '.join(esel)} FROM `{edge_table}` LIMIT ?", (max_edges,)):
                        src, dst = str(r["src"]), str(r["dst"])
                        if src in valid_ids and dst in valid_ids and src != dst:
                            edges.append(
                                {
                                    "source": _node_uid(repo_id, "codegraph", src),
                                    "target": _node_uid(repo_id, "codegraph", dst),
                                    "kind": str(r["kind"] or "calls"),
                                    "weight": 1.0,
                                }
                            )
    except sqlite3.Error:
        return None
    finally:
        conn.close()
    truncated = raw_node_count > max_nodes or raw_edge_count > max_edges
    return (
        nodes,
        edges,
        {
            "source_path": str(db_file),
            "updated_at": datetime.now(UTC).isoformat(),
            "raw_node_count": raw_node_count,
            "raw_edge_count": raw_edge_count,
            "truncated": truncated,
            "timed_out": False,
        },
    )


def _load_gitnexus_marker(repo_path: Path, repo_id: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]] | None:
    gn_dir = repo_path / ".gitnexus"
    if not gn_dir.is_dir():
        return None
    nodes = [
        {
            "id": _node_uid(repo_id, "gitnexus", "index"),
            "label": f"{repo_path.name} (.gitnexus)",
            "kind": "gitnexus_index",
            "file_path": ".gitnexus",
            "community": "",
        }
    ]
    return (
        nodes,
        [],
        {
            "source_path": str(gn_dir),
            "updated_at": datetime.now(UTC).isoformat(),
            "raw_node_count": 1,
            "raw_edge_count": 0,
            "truncated": False,
            "timed_out": False,
        },
    )


def extract_code_maps(
    repo: dict[str, Any],
    run_graphify: bool = False,
    max_nodes: int = 50000,
    max_edges: int = 150000,
    soft_timeout_s: int = 300,
    hard_timeout_s: int = 600,
) -> dict[str, tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]]:
    """Extract all available deterministic code maps for a single repository."""
    repo_path = Path(repo["abs_path"])
    repo_id = repo["local_id"]
    results: dict[str, tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]] = {}

    gf = _load_graphify(
        repo_path,
        repo_id,
        run_graphify,
        max_nodes,
        max_edges,
        soft_timeout_s,
        hard_timeout_s,
    )
    if gf is not None:
        results["graphify"] = gf

    cg = _load_codegraph(repo_path, repo_id, max_nodes, max_edges)
    if cg is not None:
        results["codegraph"] = cg

    gn = _load_gitnexus_marker(repo_path, repo_id)
    if gn is not None:
        results["gitnexus"] = gn

    sc = load_scip(repo_path, repo_id, max_nodes=max_nodes, max_edges=max_edges)
    if sc is not None:
        results["scip"] = sc

    return results
