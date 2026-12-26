from __future__ import annotations

import json
from pathlib import Path

from repograph.scanners.scip import load_scip


def _encode_varint(value: int) -> bytes:
    out = bytearray()
    while True:
        b = value & 0x7F
        value >>= 7
        if value:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def _ld_field(field_no: int, payload: bytes) -> bytes:
    return _encode_varint((field_no << 3) | 2) + _encode_varint(len(payload)) + payload


def _varint_field(field_no: int, value: int) -> bytes:
    return _encode_varint((field_no << 3) | 0) + _encode_varint(value)


def test_load_scip_protobuf(tmp_path: Path) -> None:
    rel = _ld_field(1, b"scip-python pypi pkg 1.0 mod/Bar#") + _varint_field(3, 1)  # is_implementation
    sym_info = (
        _ld_field(1, b"scip-python pypi pkg 1.0 mod/Foo#")
        + _ld_field(4, rel)
        + _ld_field(6, b"Foo")
    )
    occ = _ld_field(2, b"scip-python pypi pkg 1.0 mod/Foo#") + _varint_field(3, 1)  # Definition
    doc = _ld_field(1, b"src/mod.py") + _ld_field(2, occ) + _ld_field(3, sym_info)
    index_bytes = _ld_field(2, doc)

    (tmp_path / "index.scip").write_bytes(index_bytes)
    res = load_scip(tmp_path, "urn:repograph:local:demo")
    assert res is not None
    nodes, edges, meta = res
    labels = {n["label"] for n in nodes}
    assert "src/mod.py" in labels
    assert "Foo" in labels
    assert "mod/Bar" in labels
    assert any(e["kind"] == "DEFINES" for e in edges)
    assert any(e["kind"] == "IMPLEMENTS" for e in edges)
    assert meta["truncated"] is False
    assert meta["timed_out"] is False


def test_load_scip_json(tmp_path: Path) -> None:
    payload = {
        "documents": [
            {
                "relative_path": "lib/a.ts",
                "occurrences": [
                    {"symbol": "scip-typescript npm app 1.0 lib/fn().", "symbol_roles": 1},
                    {"symbol": "scip-typescript npm app 1.0 lib/ext().", "symbol_roles": 0},
                ],
                "symbols": [
                    {
                        "symbol": "scip-typescript npm app 1.0 lib/fn().",
                        "display_name": "fn",
                        "relationships": [
                            {"symbol": "scip-typescript npm app 1.0 lib/ext().", "is_reference": True}
                        ],
                    }
                ],
            }
        ]
    }
    (tmp_path / "index.scip.json").write_text(json.dumps(payload), encoding="utf-8")
    res = load_scip(tmp_path, "urn:repograph:local:tsapp")
    assert res is not None
    nodes, edges, meta = res
    assert len(nodes) == 3
    assert len(edges) >= 2
    assert meta["raw_node_count"] == 3
