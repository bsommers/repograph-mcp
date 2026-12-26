# Systemd & Cron Operations

## Systemd User Units (`deploy/systemd/`)

| Unit | Type | Endpoint | Restart Policy |
| --- | --- | --- | --- |
| `repograph-db.service` | `oneshot` (`RemainAfterExit=yes`) | Docker `repograph-neo4j` (`127.0.0.1:7688`, `7474`) | Managed by `restart: unless-stopped` |
| `repograph-mcp.service` | `simple` | `http://127.0.0.1:8797` (`streamable-http`) | `on-failure`, `RestartSec=5` |
| `ontology-mcp.service` | `simple` | `http://127.0.0.1:8798` (`streamable-http`) | `on-failure`, `RestartSec=5` |

Both MCP services set `Environment=REPOGRAPH_NEO4J_URI=bolt://127.0.0.1:7688` and depend on `repograph-db.service`.

### Manage Units

```bash
systemctl --user daemon-reload
systemctl --user enable --now repograph-db.service repograph-mcp.service ontology-mcp.service
systemctl --user status repograph-db.service repograph-mcp.service ontology-mcp.service
systemctl --user restart repograph-mcp.service ontology-mcp.service
```

Enable lingering so user services survive logout/reboot:

```bash
loginctl enable-linger "$USER"
```

## Cron Schedule (`deploy/cron/repograph.cron`)

```cron
# Repograph incremental zero-LLM polling (every 6 hours at :15)
15 */6 * * * /home/bill/src/repograph/scripts/poll.sh
```

`scripts/poll.sh` runs:
1. `uv --directory /home/bill/src/repograph run repograph poll`
2. `uv --directory /home/bill/src/repograph run repograph export-ttl`

Both append stdout/stderr to `/home/bill/.local/state/repograph/poll.log`.

## Log Locations

| Component | Location |
| --- | --- |
| Poller + TTL export | `~/.local/state/repograph/poll.log` |
| `repograph-mcp` | `journalctl --user -u repograph-mcp.service` |
| `ontology-mcp` | `journalctl --user -u ontology-mcp.service` |
| `repograph-db` unit | `journalctl --user -u repograph-db.service` |
| Neo4j container | `docker logs repograph-neo4j` |

## Health Checks

```bash
# Neo4j HTTP & container health
docker inspect --format '{{.State.Health.Status}}' repograph-neo4j
curl -sSf http://127.0.0.1:7474 >/dev/null && echo "neo4j http ok"

# Listening sockets
ss -tlnp | grep -E ':(7474|7688|8797|8798)\b'

# Registry totals & recent PollRuns
uv run repograph status

# Recent poll log
tail -n 30 ~/.local/state/repograph/poll.log
```

## Troubleshooting

- **MCP server crashes with connection refused on `7688`:**
  `repograph-neo4j` is still starting or stopped. Run `systemctl --user restart repograph-db.service`, wait for container healthcheck (`healthy`), then restart `repograph-mcp.service` and `ontology-mcp.service`.
- **Cron runs produce `uv: command not found`:**
  `scripts/poll.sh` explicitly sets `PATH="/home/bill/.local/bin:/usr/local/bin:/usr/bin:/bin"`. Verify `uv` exists at `~/.local/bin/uv`.
- **Stale graph after rebuilding `.codegraph/codegraph.db` or `graphify-out/graph.json` without a commit:**
  `change_signature` only hashes `head_sha` + manifest files. Call `refresh_repo(path, force=True)` or `uv run repograph poll --force` once.
- **Port conflict on `8797`/`8798`/`7688`:**
  Check with `ss -tlnp | grep -E ':(7688|8797|8798)\b'`. Override MCP port via `--port` (or `REPOGRAPH_MCP_PORT` for `repograph-mcp`).
- **Large poll logs:**
  Rotate or truncate `~/.local/state/repograph/poll.log`; it is append-only.
