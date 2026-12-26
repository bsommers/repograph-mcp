from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any


def _node_uid(repo_id: str, tool: str, raw_id: str) -> str:
    return f"urn:repograph:node:{tool}:{repo_id}:{raw_id}"


# Minimal protobuf wire-format decoder for standard SCIP Index files (no extra dependency).
def _read_varint(buf: bytes, pos: int) -> tuple[int, int]:
    result = 0
    shift = 0
    end = len(buf)
    while pos < end:
        b = buf[pos]
        pos += 1
        result |= (b & 0x7F) << shift
        if not (b & 0x80):
            return result, pos
        shift += 7
        if shift > 64:
            raise ValueError("Varint overflow in SCIP payload")
    raise ValueError("Truncated varint in SCIP payload")


def _iter_fields(buf: bytes):
    pos = 0
    end = len(buf)
    while pos < end:
        tag, pos = _read_varint(buf, pos)
        field_no = tag >> 3
        wire_type = tag & 0x07
        if wire_type == 0:  # varint
            val, pos = _read_varint(buf, pos)
            yield field_no, wire_type, val
        elif wire_type == 1:  # 64-bit
            if pos + 8 > end:
                break
            yield field_no, wire_type, buf[pos : pos + 8]
            pos += 8
        elif wire_type == 2:  # length-delimited
            length, pos = _read_varint(buf, pos)
            if pos + length > end:
                break
            yield field_no, wire_type, buf[pos : pos + length]
            pos += length
        elif wire_type == 5:  # 32-bit
            if pos + 4 > end:
                break
            yield field_no, wire_type, buf[pos : pos + 4]
            pos += 4
        else:
            break


def _decode_relationship(buf: bytes) -> dict[str, Any]:
    rel: dict[str, Any] = {"symbol": "", "kind": "references"}
    for fn, wt, val in _iter_fields(buf):
        if fn == 1 and wt == 2:
            rel["symbol"] = val.decode("utf-8", errors="replace")
        elif fn == 2 and wt == 0 and val:
            rel["kind"] = "references"
        elif fn == 3 and wt == 0 and val:
            rel["kind"] = "implements"
        elif fn == 4 and wt == 0 and val:
            rel["kind"] = "type_definition"
        elif fn == 5 and wt == 0 and val:
            rel["kind"] = "defines"
    return rel


def _decode_symbol_info(buf: bytes) -> dict[str, Any]:
    symbol = ""
    display_name = ""
    kind = "symbol"
    relationships: list[dict[str, Any]] = []
    for fn, wt, val in _iter_fields(buf):
        if fn == 1 and wt == 2:
            symbol = val.decode("utf-8", errors="replace")
        elif fn == 4 and wt == 2:
            relationships.append(_decode_relationship(val))
        elif fn == 5 and wt == 0:
            kind = f"scip_kind_{val}"
        elif fn == 6 and wt == 2:
            display_name = val.decode("utf-8", errors="replace")
    return {
        "symbol": symbol,
        "display_name": display_name,
        "kind": kind,
        "relationships": relationships,
    }


def _decode_occurrence(buf: bytes) -> tuple[str, bool]:
    symbol = ""
    roles = 0
    for fn, wt, val in _iter_fields(buf):
        if fn == 2 and wt == 2:
            symbol = val.decode("utf-8", errors="replace")
        elif fn == 3 and wt == 0:
            roles = int(val)
    is_definition = bool(roles & 0x01)
    return symbol, is_definition


def _parse_scip_protobuf(data: bytes) -> list[dict[str, Any]]:
    """Decode scip.Index protobuf bytes into document dicts."""
    docs: list[dict[str, Any]] = []
    for fn, wt, val in _iter_fields(data):
        if fn == 2 and wt == 2:  # Index.documents
            rel_path = ""
            occurrences: list[tuple[str, bool]] = []
            symbols: list[dict[str, Any]] = []
            for dfn, dwt, dval in _iter_fields(val):
                if dfn == 1 and dwt == 2:
                    rel_path = dval.decode("utf-8", errors="replace")
                elif dfn == 2 and dwt == 2:
                    occ = _decode_occurrence(dval)
                    if occ[0]:
                        occurrences.append(occ)
                elif dfn == 3 and dwt == 2:
                    sym = _decode_symbol_info(dval)
                    if sym["symbol"]:
                        symbols.append(sym)
            docs.append(
                {
                    "relative_path": rel_path,
                    "occurrences": occurrences,
                    "symbols": symbols,
                }
            )
    return docs


def _short_label(symbol: str, display_name: str = "") -> str:
    if display_name:
        return display_name[:180]
    parts = symbol.split(" ")
    tail = parts[-1] if parts else symbol
    return tail.rstrip(".#()/")[:180] or symbol[:180]


def _parse_scip_json(path: Path) -> list[dict[str, Any]]:
    raw = json.loads(path.read_text(encoding="utf-8", errors="ignore"))
    docs: list[dict[str, Any]] = []
    for d in raw.get("documents") or []:
        rel_path = str(d.get("relative_path") or d.get("relativePath") or "")
        occs: list[tuple[str, bool]] = []
        for o in d.get("occurrences") or []:
            sym = str(o.get("symbol") or "").strip()
            roles = int(o.get("symbol_roles") or o.get("symbolRoles") or 0)
            if sym:
                occs.append((sym, bool(roles & 0x01)))
        syms: list[dict[str, Any]] = []
        for s in d.get("symbols") or []:
            sym = str(s.get("symbol") or "").strip()
            if not sym:
                continue
            rels = [
                {
                    "symbol": str(r.get("symbol") or ""),
                    "kind": (
                        "implements"
                        if r.get("is_implementation") or r.get("isImplementation")
                        else "references"
                    ),
                }
                for r in (s.get("relationships") or [])
                if r.get("symbol")
            ]
            syms.append(
                {
                    "symbol": sym,
                    "display_name": str(s.get("display_name") or s.get("displayName") or ""),
                    "kind": str(s.get("kind") or "symbol"),
                    "relationships": rels,
                }
            )
        docs.append({"relative_path": rel_path, "occurrences": occs, "symbols": syms})
    return docs


def _find_scip_file(repo_path: Path) -> Path | None:
    candidates = [
        repo_path / "index.scip",
        repo_path / ".scip" / "index.scip",
        repo_path / "index.scip.json",
        repo_path / ".scip" / "index.scip.json",
    ]
    for c in candidates:
        if c.is_file():
            return c
    for pattern in ("*.scip", "*.scip.json"):
        for match in sorted(repo_path.glob(pattern)):
            if match.is_file():
                return match
    return None


def load_scip(
    repo_path: Path,
    repo_id: str,
    max_nodes: int = 50000,
    max_edges: int = 150000,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]] | None:
    """Load SCIP index (`*.scip` protobuf or `*.scip.json`) into GraphNode / CODE_EDGE lists."""
    scip_file = _find_scip_file(repo_path)
    if scip_file is None:
        return None
    try:
        if scip_file.suffix == ".json":
            docs = _parse_scip_json(scip_file)
        else:
            docs = _parse_scip_protobuf(scip_file.read_bytes())
    except (OSError, ValueError, json.JSONDecodeError):
        return None

    raw_nodes: dict[str, dict[str, Any]] = {}
    raw_edges: set[tuple[str, str, str]] = set()

    for doc in docs:
        rel_path = doc["relative_path"] or "unknown"
        file_id = f"file:{rel_path}"
        if file_id not in raw_nodes:
            raw_nodes[file_id] = {
                "id": _node_uid(repo_id, "scip", file_id),
                "label": rel_path[:180],
                "kind": "file",
                "file_path": rel_path,
                "community": "",
            }

        for sym_info in doc["symbols"]:
            sym = sym_info["symbol"]
            if not sym or sym.startswith("local "):
                continue
            if sym not in raw_nodes:
                raw_nodes[sym] = {
                    "id": _node_uid(repo_id, "scip", sym),
                    "label": _short_label(sym, sym_info["display_name"]),
                    "kind": sym_info["kind"],
                    "file_path": rel_path,
                    "community": "",
                }
            raw_edges.add((file_id, sym, "DEFINES"))
            for rel in sym_info["relationships"]:
                target = rel["symbol"]
                if not target or target.startswith("local ") or target == sym:
                    continue
                if target not in raw_nodes:
                    raw_nodes[target] = {
                        "id": _node_uid(repo_id, "scip", target),
                        "label": _short_label(target),
                        "kind": "external_symbol",
                        "file_path": "",
                        "community": "",
                    }
                raw_edges.add((sym, target, rel["kind"].upper()))

        for sym, is_def in doc["occurrences"]:
            if not sym or sym.startswith("local "):
                continue
            if sym not in raw_nodes:
                raw_nodes[sym] = {
                    "id": _node_uid(repo_id, "scip", sym),
                    "label": _short_label(sym),
                    "kind": "symbol",
                    "file_path": rel_path if is_def else "",
                    "community": "",
                }
            raw_edges.add((file_id, sym, "DEFINES" if is_def else "REFERENCES"))

    raw_node_count = len(raw_nodes)
    raw_edge_count = len(raw_edges)
    kept_keys = list(raw_nodes.keys())[:max_nodes]
    kept_set = set(kept_keys)
    nodes = [raw_nodes[k] for k in kept_keys]
    edges: list[dict[str, Any]] = []
    for src, dst, kind in sorted(raw_edges):
        if len(edges) >= max_edges:
            break
        if src in kept_set and dst in kept_set and src != dst:
            edges.append(
                {
                    "source": _node_uid(repo_id, "scip", src),
                    "target": _node_uid(repo_id, "scip", dst),
                    "kind": kind,
                    "weight": 1.0,
                }
            )
    truncated = raw_node_count > max_nodes or raw_edge_count > max_edges
    return (
        nodes,
        edges,
        {
            "source_path": str(scip_file),
            "updated_at": datetime.now(UTC).isoformat(),
            "raw_node_count": raw_node_count,
            "raw_edge_count": raw_edge_count,
            "truncated": truncated,
            "timed_out": False,
        },
    )
