from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path


def _split_paths(raw: str) -> list[Path]:
    return [Path(p).expanduser().resolve() for p in raw.split(":") if p.strip()]


@dataclass(frozen=True)
class Settings:
    neo4j_uri: str = field(
        default_factory=lambda: os.environ.get("REPOGRAPH_NEO4J_URI", "bolt://127.0.0.1:7688")
    )
    neo4j_user: str = field(default_factory=lambda: os.environ.get("REPOGRAPH_NEO4J_USER", "neo4j"))
    neo4j_password: str = field(
        default_factory=lambda: os.environ.get("REPOGRAPH_NEO4J_PASSWORD", "repograph_local")
    )
    scan_roots: list[Path] = field(
        default_factory=lambda: _split_paths(os.environ.get("REPOGRAPH_SCAN_ROOTS", "~/src"))
    )
    max_depth: int = field(default_factory=lambda: int(os.environ.get("REPOGRAPH_MAX_DEPTH", "3")))
    ontology_root: Path = field(
        default_factory=lambda: Path(
            os.environ.get("REPOGRAPH_ONTOLOGY_ROOT", "~/src/ontology")
        ).expanduser().resolve()
    )
    state_dir: Path = field(
        default_factory=lambda: Path(
            os.environ.get("REPOGRAPH_STATE_DIR", "~/.local/state/repograph")
        ).expanduser().resolve()
    )
    max_graph_nodes_per_tool: int = field(
        default_factory=lambda: int(os.environ.get("REPOGRAPH_MAX_NODES", "50000"))
    )
    max_graph_edges_per_tool: int = field(
        default_factory=lambda: int(os.environ.get("REPOGRAPH_MAX_EDGES", "150000"))
    )
    codemap_soft_timeout_s: int = field(
        default_factory=lambda: int(os.environ.get("REPOGRAPH_CODEMAP_SOFT_TIMEOUT_S", "300"))
    )
    codemap_hard_timeout_s: int = field(
        default_factory=lambda: int(os.environ.get("REPOGRAPH_CODEMAP_HARD_TIMEOUT_S", "600"))
    )
    codemap_workers: int = field(
        default_factory=lambda: max(1, int(os.environ.get("REPOGRAPH_CODEMAP_WORKERS", "5")))
    )
    lookback_multiplier: float = field(
        default_factory=lambda: float(os.environ.get("REPOGRAPH_LOOKBACK_MULTIPLIER", "1.5"))
    )
    mcp_host: str = field(default_factory=lambda: os.environ.get("REPOGRAPH_MCP_HOST", "127.0.0.1"))
    mcp_port: int = field(default_factory=lambda: int(os.environ.get("REPOGRAPH_MCP_PORT", "8797")))
    # Always 0 for deterministic code-map polling.
    default_ttl_export: Path = field(
        default_factory=lambda: Path(
            os.environ.get(
                "REPOGRAPH_TTL_EXPORT",
                "/home/bill/src/repograph/data/tier4-repograph.ttl",
            )
        ).expanduser().resolve()
    )


def get_settings() -> Settings:
    return Settings()
