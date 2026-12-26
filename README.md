# repograph

Multi-graph repository registry, deterministic zero-LLM code-map poller, BFO 4-tier ontology linker, and dual MCP servers backed by Neo4j 5 Community.

## Architecture

```mermaid
flowchart LR
  subgraph Sources["Local Sources (0 LLM tokens)"]
    GIT["~/src Git Repos<br/>(max_depth=3)"]
    MAN["Manifests, .gitmodules,<br/>Workflows, Docs"]
    CM["Code Maps<br/>graphify / codegraph / gitnexus"]
    ONT["~/src/ontology<br/>BFO 4-Tier & Unpublished"]
  end

  POLL["repograph poll<br/>(incremental change_signature)"]
  DB[("Neo4j 5 Community<br/>Bolt 127.0.0.1:7688<br/>HTTP 127.0.0.1:7474")]
  TTL["data/tier4-repograph.ttl<br/>(reco / cmap / assess / cco)"]
  RMCP["repograph-mcp<br/>127.0.0.1:8797<br/>(12 tools)"]
  OMCP["ontology-mcp (ontology-ro)<br/>127.0.0.1:8798<br/>(7 read-only tools)"]
  AGENTS["AI Coding Agents & Humans"]

  GIT --> POLL
  MAN --> POLL
  CM --> POLL
  ONT --> POLL
  POLL --> DB
  DB --> TTL
  DB --> RMCP
  DB --> OMCP
  RMCP --> AGENTS
  OMCP --> AGENTS
```

## Components & Endpoints

| Component | Endpoint / Schedule | Purpose |
| --- | --- | --- |
| Neo4j 5 Community (`repograph-neo4j`) | Bolt `127.0.0.1:7688`, HTTP `127.0.0.1:7474` | Multi-graph store (`docker-compose.yml`, auth `neo4j/repograph_local`) |
| `repograph` CLI | `uv run repograph <cmd>` | `init-db`, `poll`, `status`, `schema`, `export-ttl`, `serve` |
| `repograph-mcp` | `127.0.0.1:8797` (Streamable HTTP / stdio / SSE) | Registry, schema, deps, code-map subgraphs, symbol search, shortest path, read-only Cypher, single-repo refresh, Tier-4 TTL export |
| `ontology-mcp` (`ontology-ro`) | `127.0.0.1:8798` (Streamable HTTP / stdio / SSE) | Read-only BFO 4-tier modules, terms, unpublished tech, file reader, update roadmap |
| Cron poller | `15 */6 * * *` (`scripts/poll.sh`) | Incremental zero-LLM poll + Tier-4 TTL export |

## Quickstart

```bash
docker compose up -d
uv sync --extra dev
uv run repograph init-db
uv run repograph poll
uv run repograph export-ttl
uv run repograph status
```

Optional: pass `--run-graphify` to `repograph poll` to run AST-only `graphify update <repo> --no-cluster` (0 LLM tokens) for repos lacking `graphify-out/graph.json`.

## Systemd User Units & Cron

- `deploy/systemd/repograph-db.service` — Neo4j container lifecycle
- `deploy/systemd/repograph-mcp.service` — `repograph-mcp` on `127.0.0.1:8797`
- `deploy/systemd/ontology-mcp.service` — `ontology-mcp` on `127.0.0.1:8798`
- `deploy/cron/repograph.cron` — incremental poll + TTL export every 6 hours at `:15`

## Documentation

- [AGENTS.md](AGENTS.md) — Concise operational guide for AI coding agents
- [docs/BOOTSTRAP.md](docs/BOOTSTRAP.md) — End-to-end bootstrap & MCP client configs (Claude Code, Antigravity, Gemini CLI, Codex)
- [docs/MCP-TOOLS.md](docs/MCP-TOOLS.md) — Reference for all 12 `repograph-mcp` and 7 `ontology-mcp` tools
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Neo4j schema, constraints/indexes, `change_signature` polling, BFO 4-tier mapping
- [docs/SYSTEMD-CRON.md](docs/SYSTEMD-CRON.md) — Systemd user units, cron, logs, health checks, troubleshooting
- [docs/ONTOLOGY-INTEGRATION.md](docs/ONTOLOGY-INTEGRATION.md) — Links to `ontology-catalog`, `code-mapping.ttl`, SHACL, unpublished modules, `tier4-repograph.ttl`
- [docs/ONTOLOGY-UPDATE-ROADMAP.md](docs/ONTOLOGY-UPDATE-ROADMAP.md) — Deferred governed write workflow for `ontology-mcp`
