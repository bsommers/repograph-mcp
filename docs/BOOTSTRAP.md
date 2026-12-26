# Bootstrap Guide

End-to-end setup for humans and AI coding agents.

## Prerequisites

- Docker + Docker Compose plugin (for `neo4j:5-community`)
- `uv` (`~/.local/bin/uv`)
- Python `>=3.12` (managed by `uv`)
- Git repositories under `~/src` (configurable via `REPOGRAPH_SCAN_ROOTS`)
- Optional: `~/src/ontology` (for `ontology-mcp` and `ONTOLOGY_MODULE` indexing)
- Optional: `graphify` on `PATH` (only needed for `--run-graphify` or `refresh_repo`, which runs AST-only `graphify update <repo> --no-cluster` with 0 LLM tokens)
- Optional: `systemctl --user` and `crontab`

## 1. Start Neo4j

```bash
cd /home/bill/src/repograph
docker compose up -d
docker compose ps
```

Ports bound to localhost only:
- Bolt: `127.0.0.1:7688` (container `7687`)
- HTTP Browser: `127.0.0.1:7474`
- Default credentials: `neo4j` / `repograph_local`

## 2. Install Dependencies

```bash
uv sync --extra dev
uv run pytest
```

## 3. Initialize Schema & Run Initial Poll

```bash
uv run repograph init-db
uv run repograph poll
uv run repograph export-ttl
uv run repograph status
```

To also generate missing `graphify-out/graph.json` files (AST-only, zero LLM tokens):

```bash
uv run repograph poll --run-graphify
```

To override defaults, export environment variables (see `src/repograph/config.py`):

| Variable | Default |
| --- | --- |
| `REPOGRAPH_NEO4J_URI` | `bolt://127.0.0.1:7688` |
| `REPOGRAPH_NEO4J_USER` | `neo4j` |
| `REPOGRAPH_NEO4J_PASSWORD` | `repograph_local` |
| `REPOGRAPH_SCAN_ROOTS` | `~/src` (`:`-separated) |
| `REPOGRAPH_MAX_DEPTH` | `3` |
| `REPOGRAPH_ONTOLOGY_ROOT` | `~/src/ontology` |
| `REPOGRAPH_STATE_DIR` | `~/.local/state/repograph` |
| `REPOGRAPH_MAX_NODES` | `1500` |
| `REPOGRAPH_MAX_EDGES` | `4000` |
| `REPOGRAPH_MCP_HOST` | `127.0.0.1` |
| `REPOGRAPH_MCP_PORT` | `8797` |
| `REPOGRAPH_TTL_EXPORT` | `/home/bill/src/repograph/data/tier4-repograph.ttl` |

## 4. Install Systemd User Units

```bash
mkdir -p ~/.config/systemd/user
cp deploy/systemd/repograph-db.service \
   deploy/systemd/repograph-mcp.service \
   deploy/systemd/ontology-mcp.service \
   ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now repograph-db.service repograph-mcp.service ontology-mcp.service
systemctl --user status repograph-db.service repograph-mcp.service ontology-mcp.service
```

See [SYSTEMD-CRON.md](SYSTEMD-CRON.md) for lingering, logs, and troubleshooting.

## 5. Install Cron Schedule

```bash
(crontab -l 2>/dev/null; cat /home/bill/src/repograph/deploy/cron/repograph.cron) | crontab -
crontab -l
```

Runs `/home/bill/src/repograph/scripts/poll.sh` every 6 hours at `:15`, logging to `~/.local/state/repograph/poll.log`.

## 6. MCP Client Configuration

Both servers support `streamable-http` (default systemd units) and `stdio` (direct process spawn).

### Claude Code

Streamable HTTP (against running systemd units):

```bash
claude mcp add --transport http repograph http://127.0.0.1:8797/mcp
claude mcp add --transport http ontology http://127.0.0.1:8798/mcp
```

Or `.mcp.json` (stdio fallback):

```json
{
  "mcpServers": {
    "repograph": {
      "command": "/home/bill/.local/bin/uv",
      "args": ["--directory", "/home/bill/src/repograph", "run", "repograph-mcp", "--transport", "stdio"]
    },
    "ontology": {
      "command": "/home/bill/.local/bin/uv",
      "args": ["--directory", "/home/bill/src/repograph", "run", "ontology-mcp", "--transport", "stdio"]
    }
  }
}
```

### Antigravity (`mcp_config.json`)

```json
{
  "mcpServers": {
    "repograph": {
      "url": "http://127.0.0.1:8797/mcp"
    },
    "ontology": {
      "url": "http://127.0.0.1:8798/mcp"
    }
  }
}
```

### Gemini CLI (`~/.gemini/settings.json`)

```json
{
  "mcpServers": {
    "repograph": {
      "httpUrl": "http://127.0.0.1:8797/mcp"
    },
    "ontology": {
      "httpUrl": "http://127.0.0.1:8798/mcp"
    }
  }
}
```

### Codex (`~/.codex/config.toml`)

```toml
[mcp_servers.repograph]
url = "http://127.0.0.1:8797/mcp"

[mcp_servers.ontology]
url = "http://127.0.0.1:8798/mcp"
```

## 7. Verify

```bash
curl -sSf http://127.0.0.1:7474 >/dev/null && echo "neo4j OK"
ss -tlnp | grep -E ':(7474|7688|8797|8798)\b'
uv run repograph status
```
