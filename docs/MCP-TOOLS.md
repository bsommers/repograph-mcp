# MCP Tools Reference

All tools return pretty-printed JSON strings.

- `repograph-mcp` (MCP name `repograph`): `127.0.0.1:8797` — **12 tools**
- `ontology-mcp` (MCP name `ontology-ro`): `127.0.0.1:8798` — **7 read-only tools**

Transports supported by both binaries and `repograph serve <repograph|ontology>`: `stdio`, `streamable-http`, `sse`.

---

## `repograph-mcp` (`src/repograph/mcp_server/server.py`)

### 1. `list_repos`
List discovered `LocalRepository` nodes with optional filters, ordered by `last_commit_iso DESC`.

- **Args:**
  - `owner: str | None = None` — prefix match on `slug` (`<owner>/...`)
  - `language: str | None = None` — case-insensitive match on `primary_language`
  - `changed_since: str | None = None` — ISO-8601 string lower bound on `last_commit_iso`
  - `has_graph: bool | None = None` — `true` for repos with ≥1 `CodeGraph`, `false` for 0
  - `search: str | None = None` — substring match on `name`, `slug`, or `directory_path`
  - `limit: int = 100` — clamped to `[1, 500]`
- **Returns:** Array of `{id, name, slug, path, branch, head_sha, is_dirty, last_commit_iso, primary_language, has_license, remote_url, graphs, total_nodes}`.
- **Example:** `list_repos(language="Python", has_graph=true, limit=20)`

### 2. `get_repo`
Get full details for one repository by URI, slug (`owner/name`), name, or `directory_path`.

- **Args:** `identifier: str`
- **Returns:** `{local, hosted, graphs, packages, ontologies}` or `{"error": "Not found: ..."}`.
- **Example:** `get_repo(identifier="~/src/repograph")`

### 3. `get_db_schema`
Return live Neo4j schema metadata and counts.

- **Args:** none
- **Returns:** `{labels, relationship_types, property_keys, node_counts, relationship_counts, constraints}`.

### 4. `get_dependencies`
Trace inter-repo relationships and evidence level.

- **Args:**
  - `identifier: str` — repo ID, slug, name, or path
  - `direction: str = "both"` — `"in"`, `"out"`, or `"both"`
  - `min_evidence_level: str = "mention"` — `"mention"` (0) < `"reference"` (1) < `"manifest"` (2) < `"declared"` (3)
- **Returns:** `{repo: {id, name, slug}, outgoing: [{relation, target_id, target_name, target_slug, evidence_level, file_path}], incoming: [{relation, source_id, source_name, source_slug, evidence_level, file_path}]}`.
- **Example:** `get_dependencies(identifier="repograph", direction="out", min_evidence_level="reference")`

### 5. `get_repo_graph`
Return stored code-map subgraph (`GraphNode` + `CODE_EDGE`).

- **Args:**
  - `identifier: str` — repo ID, slug, name, or path
  - `tool: str = "all"` — `"all"`, `"graphify"`, `"codegraph"`, or `"gitnexus"`
  - `limit: int = 200` — node limit clamped to `[1, 1000]`; edge limit is `limit * 3`
- **Returns:** `{repo_id, tool, nodes: [{id, label, kind, tool, file_path, community}], edges: [{source, target, kind, tool, weight}]}`.
- **Example:** `get_repo_graph(identifier="repograph", tool="codegraph", limit=100)`

### 6. `find_symbol`
Case-insensitive substring search on `GraphNode.label`.

- **Args:**
  - `query: str`
  - `repo_id: str | None = None` — optional `LocalRepository.id` scope
  - `limit: int = 25` — clamped to `[1, 200]`
- **Returns:** Array of `{repo_id, tool, label, kind, file_path, id}`.
- **Example:** `find_symbol(query="GraphDBClient", limit=10)`

### 7. `shortest_path`
Find shortest undirected path (up to 6 hops) between any two nodes matching `id`, `name`, `slug`, or `label`.

- **Args:** `source: str`, `target: str`
- **Returns:** `{found: true, nodes: [{labels, id, name}], relationships: [rel_type, ...]}` or `{found: false, source, target}`.
- **Example:** `shortest_path(source="repograph", target="ontology-catalog")`

### 8. `query_cypher`
Execute a read-only Cypher query against Neo4j. Mutating/admin tokens are rejected (`FORBIDDEN_READ_TOKENS`).

- **Args:**
  - `cypher: str`
  - `params_json: str = "{}"` — JSON object of query parameters
- **Returns:** Array of row dicts (capped at 500 rows) or `{"error": "..."}`.
- **Example:** `query_cypher(cypher="MATCH (p:PollRun) RETURN p.started_at AS t, p.changed AS c ORDER BY t DESC LIMIT 5")`

### 9. `list_ontologies`
List indexed `OntologyModule` nodes.

- **Args:**
  - `tier: str | None = None` — e.g. `"1"`, `"2"`, `"3"`, `"4"`, `"meta"`, `"bridge"`
  - `status: str | None = None` — `"catalog"`, `"vendored"`, `"example-tier4"`, `"unpublished"`
- **Returns:** Array of `{id, iri, prefix, tier, label, publication_status, term_count, repo_name, file_path}`.

### 10. `get_refresh_status`
Return registry node totals and the 10 most recent `PollRun` records.

- **Args:** none
- **Returns:** `{totals: {repos, graphs, graph_nodes, evidence, ontologies}, recent_runs: [{id, started_at, finished_at, duration_s, mode, discovered, changed, skipped, failed, graphs_updated, ontologies_synced, llm_tokens_used}]}`.

### 11. `refresh_repo`
Incrementally refresh a single repository (runs with `run_graphify=True`, AST-only, 0 LLM tokens). Skips unchanged `change_signature` unless `force=True`.

- **Args:**
  - `identifier_or_path: str` — local path, URI, slug, or repo name
  - `force: bool = False`
- **Returns:** `{status: "updated"|"unchanged", repo, path, head_sha, ... , llm_tokens_used: 0}` or `{"error": "..."}`.

### 12. `export_tier4_ttl`
Serialize Neo4j registry snapshot into BFO/CCO/`reco`/`cmap`/`assess`-aligned Tier-4 Turtle.

- **Args:** `output_path: str = ""` — defaults to `REPOGRAPH_TTL_EXPORT` (`/home/bill/src/repograph/data/tier4-repograph.ttl`)
- **Returns:** `{exported, repos, graphs}`.

---

## `ontology-mcp` (`src/repograph/mcp_server/ontology_server.py`)

Strictly **read-only**. Mutation endpoints are deferred to [ONTOLOGY-UPDATE-ROADMAP.md](ONTOLOGY-UPDATE-ROADMAP.md).

### 1. `list_modules`
List ontology modules filtered by tier and/or publication status.

- **Args:**
  - `tier: str | None = None` — `1|2|3|4|meta|bridge`
  - `status: str | None = None` — `catalog|vendored|example-tier4|unpublished`
- **Returns:** Array of `{id, iri, prefix, tier, label, publication_status, term_count, repo_name, file_path}`.

### 2. `get_module`
Return properties and up to 300 `DEFINES_TERM` terms for one ontology module.

- **Args:** `identifier: str` — matches `o.id`, `o.iri`, `o.prefix`, or case-insensitive `o.label`
- **Returns:** `{module: {...}, terms: [{iri, label, kind, definition}]}` or `{"error": "..."}`.
- **Example:** `get_module(identifier="reco")`

### 3. `search_terms`
Search `owl:Class`, `owl:ObjectProperty`, `owl:DatatypeProperty`, and `owl:NamedIndividual` terms.

- **Args:**
  - `query: str` — case-insensitive substring match on `label`, `iri`, or `definition`
  - `tier: str | None = None`
  - `kind: str | None = None` — e.g. `"owl:Class"`, `"owl:ObjectProperty"`, `"owl:DatatypeProperty"`, `"owl:NamedIndividual"`
  - `limit: int = 40` — clamped to `[1, 200]`
- **Returns:** Array of `{iri, label, kind, tier, definition, prefix, status, file_path}`.
- **Example:** `search_terms(query="RelationEvidence", tier="3", kind="owl:Class")`

### 4. `get_ontology_summary`
Aggregate ontology module and term counts grouped by tier and status.

- **Args:** none
- **Returns:** Array of `{tier, status, modules, terms}`.

### 5. `list_unpublished_technologies`
Shortcut for `list_ontologies(status="unpublished")`.

- **Args:** none
- **Returns:** Array of unpublished `OntologyModule` summaries discovered under `~/src/ontology` outside `ontology-catalog`.

### 6. `read_ontology_file`
Read-only slice of a file inside `REPOGRAPH_ONTOLOGY_ROOT` (`~/src/ontology`). Rejects path traversal and extensions outside `.ttl`, `.json`, `.rq`, `.md`, `.xml`.

- **Args:**
  - `file_path: str` — absolute or `~/` path inside `~/src/ontology`
  - `max_lines: int = 250` — clamped to `[1, 600]`
- **Returns:** `{path, total_lines, truncated, content}` or `{"error": "..."}`.
- **Example:** `read_ontology_file(file_path="~/src/ontology/ontology-catalog/ontologies/tier3/code-map/code-mapping.ttl", max_lines=120)`

### 7. `get_update_roadmap`
Return structured summary of the deferred governed ontology write workflow (`UPDATE_ROADMAP_SUMMARY`).

- **Args:** none
- **Returns:** `{status, doc, planned_phases}`.
