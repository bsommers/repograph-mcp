---
name: repograph-query
description: Use when locating repositories, tracing cross-repo dependencies, finding symbols across codebases, querying the local Neo4j multi-graph registry, or running targeted code-map refreshes via repograph-mcp (127.0.0.1:8797).
---

# Querying the Repograph Registry (`repograph-mcp`)

Use `repograph-mcp` (`http://127.0.0.1:8797/mcp`) before broad filesystem scans whenever a task spans multiple repositories, packages, CI workflows, or code maps.

## Tool Selection

| Need | Tool |
| --- | --- |
| Find repos by owner/language/keyword | `list_repos(owner?, language?, changed_since?, has_graph?, search?, limit?)` |
| Full repo card (branch, SHA, manifests, graphs, ontologies) | `get_repo(identifier)` |
| Cross-repo dependencies & citation evidence | `get_dependencies(identifier, direction="both", min_evidence_level="mention")` |
| Code-map subgraph (`graphify`, `codegraph`, `gitnexus`) | `get_repo_graph(identifier, tool="all", limit=200)` |
| Cross-repo symbol search | `find_symbol(query, repo_id?, limit=25)` |
| Path between two repos/symbols/ontologies | `shortest_path(source, target)` |
| Custom read-only graph query | `query_cypher(cypher, params_json="{}")` |
| Inspect labels, rel types, counts, constraints | `get_db_schema()` |
| Check poll freshness & LLM token count (always 0) | `get_refresh_status()` |
| Refresh ONE changed repo (incremental, AST-only) | `refresh_repo(identifier_or_path, force=False)` |
| Export Tier-4 Turtle snapshot | `export_tier4_ttl(output_path="")` |

## Evidence Levels (`reco:EvidenceLevel`)

Filter noise by raising `min_evidence_level`:
- `mention` (0): doc/README URL mention
- `reference` (1): path reference into another repo
- `manifest` (2): `pyproject.toml`, `package.json`, `.gitmodules`, `.github/workflows/*.yml`
- `declared` (3): explicit human-declared dependency

## Token-Saving Rules

1. **Never force-poll the whole fleet** unless explicitly asked; cron refreshes changed repos every 6h with 0 LLM tokens.
2. Start with `get_repo` or `list_repos(search=...)` before calling `get_repo_graph` (cap `limit` to 100–200).
3. Use `query_cypher` strictly read-only (`CREATE`/`MERGE`/`DELETE`/`SET`/`DROP` are blocked).

## Useful Read-Only Cypher Recipes

```cypher
// Repos with the most outgoing manifest dependencies
MATCH (r:LocalRepository)-[rel]->(t:Repository)
WHERE rel.level_rank >= 2
RETURN r.name AS repo, count(rel) AS deps
ORDER BY deps DESC LIMIT 15
```

```cypher
// Repos hosting code graphs grouped by mapping tool
MATCH (r:LocalRepository)-[:HAS_CODE_GRAPH]->(g:CodeGraph)
RETURN g.tool AS tool, count(g) AS graphs, sum(g.node_count) AS nodes
ORDER BY nodes DESC
```
