# Repograph Checkpoint (2026-12-25)

## Live Services & Endpoints (all `active`)
- `repograph-db.service`: Neo4j 5 Community (`bolt://127.0.0.1:7688`, HTTP `http://127.0.0.1:7474`)
- `repograph-mcp.service`: Streamable HTTP MCP (`http://127.0.0.1:8797/mcp`, 12 tools)
- `ontology-mcp.service`: Read-only Streamable HTTP MCP (`http://127.0.0.1:8798/mcp`, 7 tools)
- `repograph-web.service`: Starlette API + `febuildkit` / `one-ring`-themed Web UI (`http://127.0.0.1:8799/`)
- Cron: `15 */6 * * * /home/bill/src/repograph/scripts/poll.sh` (`--run-graphify`, AST-only, 0 LLM tokens)

## Repositories & Agent Wiring
- Public repo: `https://github.com/bsommers/repograph-mcp` (`main`)
  - Private `bsommers/repograph` was left untouched.
- Ontology catalog: `https://github.com/bsommers/ontology-catalog` (`feat/tier3-repo-ecosystem` at `5f8ce84`)
  - Added Tier-3 `ontologies/tier3/code-map/code-mapping.ttl` (`cmap:`), `shapes/code-mapping.shacl.ttl`, Tier-4 `examples/tier4/repograph-registry.ttl`, updated `catalog.json`, `catalog-v001.xml`, `tests/test_catalog.py` (97/97 passing).
- Registered `repograph-mcp` & `ontology-mcp` in:
  - `~/.gemini/config/mcp_config.json`, `~/.gemini/settings.json`, `~/.claude.json`, `~/.cursor/mcp.json`, `~/.codex/config.toml`, `~/.grok/config.toml`
- Installed skills in `~/.agents/skills/`: `repograph-query`, `ontology-lookup`

## Current Graph Totals (after full AST-only `graphify` poll)
- **254** repos | **259** code graphs | **219,840** graph nodes | **1,401** `reco:RelationEvidence` | **99** unique ontology modules | **0** LLM tokens used

## Web UI Upgrades (just completed)
- `InteractiveGraph.tsx`: 5 layouts (`force`, `tree-td`, `tree-lr`, `radial`, `smart`), drag-to-pin + dblclick unpin, wheel zoom + `−`/`%`/`+`, pan, Fit/Reset/Unpin, in-viewport `Expand`/`Shrink` + OS `requestFullscreen()`/`exitFullscreen()`.
- `GraphExplorerTab.tsx`: dependencies & code-map modes, filters, node/edge inspector with cross-tab jump actions, clickable shortest path.
- `OntologiesTab.tsx`: Graph View / Table View toggle using `GET /api/ontologies/graph` & `GET /api/ontologies/module/{id:path}`, tier-grouped layout, clickable imports & hosting repo links, searchable terms.
- `urlState.ts`: hash-synced state (`#tab=...&repo=...&tool=...&layout=...&ont=...`).

## Research Decisions / Next Roadmap Items
1. **Do NOT enable `graphify` LLM across all 254 repos** (high token cost, conceptual noise, zero call-graph precision gain). Keep 6h cron strictly 0-LLM; enable LLM extraction selectively only on doc/PDF-heavy repos (`~/src/ontology`, `~/src/research`) with `--exclude`.
2. **Highest-ROI upgrade: SCIP ingestion** (`scip-python`, `scip-typescript`, `rust-analyzer`, `scip-go`) — covers 171/254 repos with compiler-grade cross-repo call graphs and 0 LLM tokens.
3. **Selective complements**: `ast-grep` MCP (syntactic search), Joern CPG (security/taint on `~/src/security`, `~/src/rev`), Dependency Cruiser (TS/JS boundaries/cycles).
4. **3D ontology companion**: `~/src/graphics/ontology-graph-visualizer` already consumes `BFO-4-tier`'s `scene-1.0.0.schema.json`.
5. **Deferred ontology write workflow**: see `docs/ONTOLOGY-UPDATE-ROADMAP.md`.

## Exact Resume Command (fresh session)
```bash
/home/bill/src/repograph/scripts/repograph-quick.sh health && systemctl --user --no-pager is-active repograph-db.service repograph-mcp.service ontology-mcp.service repograph-web.service
```
