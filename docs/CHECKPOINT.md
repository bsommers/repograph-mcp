# Repograph Checkpoint

Updated: 2026-12-26

## Repositories & Git State
- `/home/bill/src/repograph` (`https://github.com/bsommers/repograph-mcp`, branch `main`): clean and pushed
  - `95956fe` — Normal / Bigger / Full Browser / Fullscreen graph window modes with `Esc` restore
  - `d5abc35` — Interactive mini-maps (`InteractiveGraph`, `OntologyStackView`, `OverviewTab`), `GET /api/ontologies/scene` (`scene-1.0.0`), 3D Stack View & Tier-4 drill-down
  - `b5be7cf` — `50,000` node / `150,000` edge caps, `raw_node_count`/`raw_edge_count`/`truncated`/`timed_out` metadata, `300s` soft / `600s` hard timeouts, `5` parallel workers, `1.5×` lookback window
  - `bfb4c06` — `23` safe `ruff` autofixes + ignore/untrack `web/tsconfig.tsbuildinfo`
- `/home/bill/src/ontology/ontology-catalog` (`https://github.com/bsommers/ontology-catalog`, branch `main`): clean and synced
  - PR `#1` (`feat/tier3-repo-ecosystem`) verified (`ocat check: no findings`, `97 passed`), merged at `b9c1669` (`4e40412` added `graphify-out/` to `.gitignore`), remote branch deleted.

## Live Services & Data
- All 4 systemd user units active: `repograph-db`, `repograph-mcp` (`127.0.0.1:8797/mcp`), `ontology-mcp` (`127.0.0.1:8798/mcp`), `repograph-web` (`http://127.0.0.1:8799/`)
- Neo4j totals after `50k/150k` parallel re-ingest (`task-338`, `134.1s`, `0` failed, `0` timed out, `0` LLM tokens):
  - `254` repos, `259` code graphs, **`867,158` graph nodes**, `1,401` evidence records, `99` ontologies
  - Only `4 / 259` graphs still truncated at `50,000` nodes (`gortex` `94,203`, `dory-rocm` `67,754`, `zword` `56,301`, `kuzu_repo` `51,978`)
- `GET /api/ontologies/scene`: `schemaVersion: "1.0.0"`, `4` graphs, `105` nodes, `101` edges, `6` Tier-4 drillable `repo:*` nodes

## Resume Check
```bash
/home/bill/src/repograph/scripts/repograph-quick.sh health && systemctl --user --no-pager is-active repograph-db.service repograph-mcp.service ontology-mcp.service repograph-web.service
```

## Remaining Optional Enhancements
1. SCIP code-map scanner (`*.scip` → Neo4j `GraphNode`/`CODE_EDGE` with canonical package URIs for cross-repo call graphs).
2. Optional `?scene=` / `postMessage` auto-loader inside `bsommers/ontology-graph-visualizer` (currently 45 commits ahead locally; left untouched).
3. Future governed ontology write workflow per `docs/ONTOLOGY-UPDATE-ROADMAP.md` (keeping `ontology-mcp` read-only).
4. Optional selective LLM doc extraction only for doc/PDF-heavy repos (`~/src/ontology`, `~/src/research`); keep cron strictly `0`-LLM.
