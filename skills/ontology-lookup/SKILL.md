---
name: ontology-lookup
description: Use when grounding concepts, schemas, classes, properties, or unpublished technologies in the 4-tier BFO/CCO ontology stack via the read-only ontology-mcp server (127.0.0.1:8798).
---

# BFO 4-Tier Ontology Lookup (`ontology-mcp`)

Use `ontology-mcp` (`http://127.0.0.1:8798/mcp`) to inspect the local 4-tier BFO-informed ontology stack. This server is intentionally **read-only**.

## 4-Tier Stack

- **Tier 1 (Upper)**: BFO 2020 (`obo:`)
- **Tier 2 (Middle)**: CCO (`cco:`), `ia:` (information-asset), `sd:` (software-development), `assess:` (assessment)
- **Tier 3 (Domain)**: `reco:` (repo-ecosystem), `cmap:` (code-mapping), `game-*`, plus unpublished sibling modules
- **Tier 4 (Instance)**: `examples/tier4/*.ttl`, exported `data/tier4-repograph.ttl`

## Tools

| Need | Tool |
| --- | --- |
| Counts of modules & terms by tier and status | `get_ontology_summary()` |
| List modules (filter by tier or status) | `list_modules(tier?, status?)` |
| Full module metadata, imports, and terms | `get_module(identifier)` |
| Search classes/properties/individuals | `search_terms(query, tier?, kind?, limit=40)` |
| List unpublished modules outside `ontology-catalog` | `list_unpublished_technologies()` |
| Read a `.ttl`/`.json`/`.rq`/`.md`/`.xml` file safely under `~/src/ontology` | `read_ontology_file(file_path, max_lines=250)` |
| View deferred write/PR governance design | `get_update_roadmap()` |

## Rules

1. Search terms before inventing new class or property names (`search_terms` first).
2. Always respect downward tier references (Tier 3 → Tier 2 → Tier 1; never upward).
3. Do not attempt direct ontology mutations through MCP — follow `docs/ONTOLOGY-UPDATE-ROADMAP.md` (draft patch → `uv run ocat check` + SHACL + HermiT → review).
