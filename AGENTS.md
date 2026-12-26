# AGENTS.md

Operational reference for AI coding agents using `repograph` and `ontology-mcp`.

## Endpoints

| Server | URL (Streamable HTTP) | Binary / MCP Name | Mode |
| --- | --- | --- | --- |
| `repograph-mcp` | `http://127.0.0.1:8797/mcp` | `repograph-mcp` (`repograph`) | Read + scoped refresh / TTL export |
| `ontology-mcp` | `http://127.0.0.1:8798/mcp` | `ontology-mcp` (`ontology-ro`) | Strictly read-only |
| Neo4j 5 Bolt | `bolt://127.0.0.1:7688` | `repograph-neo4j` | Auth `neo4j/repograph_local` |

## Which Server to Call

- **Repos, branches, dirty state, inter-repo deps, code-map graphs, symbols, paths, arbitrary read Cypher, refresh, TTL export** → `repograph-mcp` (`127.0.0.1:8797`).
- **BFO 4-tier modules, OWL classes/properties/individuals, unpublished ontology repos, raw `.ttl`/`.json`/`.rq`/`.md`/`.xml` reads under `~/src/ontology`, mutation roadmap** → `ontology-mcp` (`127.0.0.1:8798`).

## Tool Matrix

### `repograph-mcp` (`127.0.0.1:8797`, 12 tools)

| Tool | Use When |
| --- | --- |
| `list_repos` | Filter local repos by `owner`, `language`, `changed_since`, `has_graph`, `search`, `limit` |
| `get_repo` | Full properties, hosted clone, graphs, packages, ontologies for one repo (URI, `owner/name`, name, or `~/src/...` path) |
| `get_db_schema` | Inspect Neo4j labels, rel types, property keys, node/rel counts, constraints |
| `get_dependencies` | Trace inter-repo edges (`direction`: `in`\|`out`\|`both`; `min_evidence_level`: `mention`\|`reference`\|`manifest`\|`declared`) |
| `get_repo_graph` | Fetch `GraphNode`/`CODE_EDGE` subgraph (`tool`: `all`\|`graphify`\|`codegraph`\|`gitnexus`) |
| `find_symbol` | Substring search on `GraphNode.label` across one (`repo_id`) or all repos |
| `shortest_path` | Shortest undirected path (max 6 hops) between two repos, symbols, or ontologies |
| `query_cypher` | Read-only Cypher (max 500 rows returned); write/admin tokens blocked |
| `list_ontologies` | List `OntologyModule` nodes filtered by `tier` and `status` |
| `get_refresh_status` | Totals + last 10 `PollRun` records (`llm_tokens_used` is always `0`) |
| `refresh_repo` | Incremental single-repo refresh (skips unchanged `change_signature` unless `force=True`) |
| `export_tier4_ttl` | Regenerate `data/tier4-repograph.ttl` (or custom `output_path`) |

### `ontology-mcp` (`127.0.0.1:8798`, 7 tools)

| Tool | Use When |
| --- | --- |
| `list_modules` | Filter by `tier` (`1`\|`2`\|`3`\|`4`\|`meta`\|`bridge`) and/or `status` (`catalog`\|`vendored`\|`example-tier4`\|`unpublished`) |
| `get_module` | Module properties + up to 300 `DEFINES_TERM` terms by `id`, `iri`, `prefix`, or `label` |
| `search_terms` | Search `OntologyTerm` by `label`, `iri`, or `definition` (optional `tier`, `kind`, `limit`) |
| `get_ontology_summary` | Module and term counts grouped by `tier` and `publication_status` |
| `list_unpublished_technologies` | List modules with `publication_status = "unpublished"` outside `ontology-catalog` |
| `read_ontology_file` | Read-only snippet (max 600 lines) of `.ttl`, `.json`, `.rq`, `.md`, or `.xml` inside `~/src/ontology` |
| `get_update_roadmap` | Return summary of deferred governed ontology write workflow |

## Read-Only Cypher Examples (`query_cypher`)

Mutating/admin tokens (`CREATE `, `CREATE(`, `MERGE `, `MERGE(`, `DELETE `, `DETACH `, `SET `, `REMOVE `, `DROP `, `LOAD CSV`, `CALL DBMS`, `CALL APOC.PERIODIC`, `FOREACH `) are rejected.

```cypher
// Top repos by mapped GraphNode count
MATCH (l:LocalRepository)-[:HAS_CODE_GRAPH]->(g:CodeGraph)
RETURN l.directory_path AS path, g.tool AS tool, g.node_count AS nodes, g.edge_count AS edges
ORDER BY g.node_count DESC LIMIT 20
```

```cypher
// Inter-repo manifest-level dependencies with evidence file
MATCH (s:Repository)-[r:DEPENDS_ON_SOURCE_OF|INCLUDES_SUBMODULE|USES_ACTION_FROM]->(t:Repository)
WHERE r.level_rank >= 2
RETURN s.slug AS src, type(r) AS rel, t.slug AS dst, r.file_path AS file
LIMIT 50
```

```cypher
// Ontology modules hosted by local repos
MATCH (l:LocalRepository)-[:HOSTS_ONTOLOGY]->(o:OntologyModule)
RETURN l.name AS repo, o.tier AS tier, o.prefix AS prefix, o.publication_status AS status, o.term_count AS terms
ORDER BY o.tier, repo
```

## Ontology Grounding Rules

- Use canonical IRIs and prefixes from `ontology-mcp`:
  - `cco:` (`https://www.commoncoreontologies.org/`)
  - `assess:` (`https://bsommers.github.io/ontology-catalog/tier2/assessment#`)
  - `reco:` (`https://bsommers.github.io/ontology-catalog/tier3/repo-ecosystem#`)
  - `cmap:` (`https://bsommers.github.io/ontology-catalog/tier3/code-mapping#`)
  - `ocat:` (`https://bsommers.github.io/ontology-catalog/meta#`)
- **Do not mutate** Tier 1–3 ontology files directly through MCP. `ontology-mcp` is read-only; follow [docs/ONTOLOGY-UPDATE-ROADMAP.md](docs/ONTOLOGY-UPDATE-ROADMAP.md) for governed changes.
- Respect downward tier direction (Tier 4 → Tier 3 → Tier 2 → Tier 1).
- Distinguish `catalog` / `vendored` modules from `unpublished` modules in `~/src/ontology`.

## When NOT to Force-Poll

- Do **not** call `refresh_repo(force=True)` or `repograph poll --force` for normal reads. The incremental poller skips unchanged repos via `change_signature = sha256(head_sha + ":" + manifest_hash)[:24]`.
- Do **not** force-poll inside loops or multi-agent fan-outs; rely on the 6-hour cron job (`scripts/poll.sh`) and query the existing Neo4j snapshot.
- Use `refresh_repo(path, force=False)` only immediately after modifying commits, manifests, or code-map indexes in that specific repo.
- Use `force=True` only when scanner logic changed, a local code-map index (`.codegraph/codegraph.db` or `graphify-out/graph.json`) was rebuilt without a HEAD/manifest change, or graph corruption is suspected.

## Agent Skills & Quick CLI

Install reusable skills into `~/.agents/skills/`:

```bash
./scripts/install-skills.sh
```

- `skills/repograph-query/SKILL.md` — repo discovery, dependency tracing, symbol search, Cypher recipes
- `skills/ontology-lookup/SKILL.md` — read-only BFO 4-tier lookup and grounding rules
- `./scripts/repograph-quick.sh {health|stats|repos [q]|deps <repo> [level]|symbol <q>|ont <q>}` — CLI wrapper over `http://127.0.0.1:8799/api/*`
