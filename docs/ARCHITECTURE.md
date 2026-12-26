# Architecture

`repograph` stores repositories, evidence-backed inter-repo dependencies, deterministic code maps, and BFO 4-tier ontology metadata in a single Neo4j 5 Community multi-graph database.

```mermaid
flowchart TB
  subgraph Repos["Repository Layer (reco:)"]
    O["Owner"]
    H["Repository : HostedRepository"]
    L["Repository : LocalRepository"]
    P["Package"]
    E["RelationEvidence"]
  end

  subgraph CodeMaps["Code-Map Layer (cmap:)"]
    T["CodeMappingTool"]
    CG["CodeGraph"]
    GN["GraphNode"]
  end

  subgraph Onto["Ontology Layer (ocat: / BFO 4-Tier)"]
    OM["OntologyModule"]
    OT["OntologyTerm"]
  end

  PR["PollRun"]

  L -->|CLONE_OF| H
  H -->|HAS_OWNER| O
  L -->|PROVIDES_PACKAGE| P
  L -->|EMITTED_EVIDENCE| E
  E -->|POINTS_AT| H
  L -.->|"DECLARES_DEPENDENCY_ON / DEPENDS_ON_SOURCE_OF /<br/>DEPENDS_ON_PACKAGE_OF / INCLUDES_SUBMODULE /<br/>USES_ACTION_FROM / REFERENCES_PATH_IN / LINKS_TO"| H
  L -->|HAS_CODE_GRAPH| CG
  CG -->|PRODUCED_BY| T
  CG -->|CONTAINS_NODE| GN
  GN -->|CODE_EDGE| GN
  L -->|HOSTS_ONTOLOGY| OM
  OM -->|DEFINES_TERM| OT
```

## Neo4j Node Labels

| Label | Unique ID Format | Key Properties |
| --- | --- | --- |
| `Repository` | (base label on local & hosted) | `id`, `name`, `slug`, `primary_language`, `placeholder` |
| `LocalRepository` | `urn:repograph:clone:~/src/...` | `directory_path`, `branch`, `head_sha`, `is_dirty`, `last_commit_iso`, `has_license`, `manifest_files`, `manifest_hash`, `change_signature`, `is_worktree`, `updated_at` |
| `HostedRepository` | `https://<host>/<owner>/<name>` | `forge_host`, `remote_url`, `primary_language`, `updated_at` |
| `Owner` | `https://<host>/<owner>` | `name`, `forge_host` |
| `Package` | `urn:repograph:package:<eco>:<name>` | `name`, `ecosystem` (`pypi`\|`npm`\|`cargo`\|`goModules`), `version` |
| `RelationEvidence` | `urn:repograph:evidence:<sha256[:16]>` | `subject_id`, `target_id`, `supports_relation`, `evidence_level`, `level_rank`, `file_path`, `line_number`, `detail_text` |
| `CodeGraph` | `urn:repograph:graph:<tool>:<repo_id>` | `repo_id`, `tool`, `node_count`, `edge_count`, `source_path`, `updated_at`, `llm_tokens_used` (`0`) |
| `GraphNode` | `urn:repograph:node:<tool>:<repo_id>:<raw_id>` | `repo_id`, `tool`, `label`, `kind`, `file_path`, `community` |
| `CodeMappingTool` | `cmap:graphify`, `cmap:codegraph`, `cmap:gitnexus`, `cmap:manifestScanner`, `cmap:ontologyScanner` | `name`, `kind`, `llm_required` (`false`), `description` |
| `OntologyModule` | Ontology IRI (or `file://...`) | `iri`, `prefix`, `tier`, `label`, `definition`, `file_path`, `repo_name`, `publication_status`, `term_count`, `imports`, `updated_at` |
| `OntologyTerm` | Term IRI | `iri`, `label`, `kind` (`owl:Class`\|`owl:ObjectProperty`\|`owl:DatatypeProperty`\|`owl:NamedIndividual`), `definition`, `tier` |
| `PollRun` | `urn:repograph:poll:<hex12>` | `started_at`, `finished_at`, `duration_s`, `mode`, `discovered`, `changed`, `skipped`, `failed`, `graphs_updated`, `ontologies_synced`, `llm_tokens_used` (`0`) |

## Relationship Types

| Relationship | From → To | Source |
| --- | --- | --- |
| `CLONE_OF` | `LocalRepository` → `HostedRepository` | `git remote get-url origin` |
| `HAS_OWNER` | `HostedRepository` → `Owner` | Parsed remote slug |
| `PROVIDES_PACKAGE` | `Repository` → `Package` | `pyproject.toml`, `package.json`, `Cargo.toml`, `go.mod` |
| `EMITTED_EVIDENCE` | `Repository` → `RelationEvidence` | `scanners/manifest.py` |
| `POINTS_AT` | `RelationEvidence` → `Repository` | Target repo URI |
| `DECLARES_DEPENDENCY_ON` | `Repository` → `Repository` | Mapped from `reco:declaresDependencyOn` |
| `DEPENDS_ON_PACKAGE_OF` | `Repository` → `Repository` | Mapped from `reco:dependsOnPackageOf` |
| `DEPENDS_ON_SOURCE_OF` | `Repository` → `Repository` | `pyproject.toml` / `package.json` git URLs (`manifest`) |
| `INCLUDES_SUBMODULE` | `Repository` → `Repository` | `.gitmodules` (`manifest`) |
| `USES_ACTION_FROM` | `Repository` → `Repository` | `.github/workflows/*.y*ml` (`manifest`) |
| `REFERENCES_PATH_IN` | `Repository` → `Repository` | `~/src/...` or `/home/bill/src/...` in docs (`reference`) |
| `LINKS_TO` | `Repository` → `Repository` | GitHub URLs in `README.md`/`AGENTS.md`/`CLAUDE.md` (`mention`) |
| `HAS_CODE_GRAPH` | `Repository` → `CodeGraph` | `scanners/code_maps.py` |
| `PRODUCED_BY` | `CodeGraph` → `CodeMappingTool` | Tool provenance |
| `CONTAINS_NODE` | `CodeGraph` → `GraphNode` | Bounded by `REPOGRAPH_MAX_NODES` (`1500`) |
| `CODE_EDGE` | `GraphNode` → `GraphNode` | `kind`, `tool`, `weight`; bounded by `REPOGRAPH_MAX_EDGES` (`4000`) |
| `HOSTS_ONTOLOGY` | `LocalRepository` → `OntologyModule` | `scanners/ontology.py` |
| `DEFINES_TERM` | `OntologyModule` → `OntologyTerm` | `rdflib` parse |

Evidence level ranking (`EVIDENCE_RANK`): `mention=0`, `reference=1`, `manifest=2`, `declared=3`.

## Constraints & Indexes (`src/repograph/db/schema.py`)

**12 unique constraints** on `.id`: `repo_id`, `local_repo_id`, `hosted_repo_id`, `owner_id`, `package_id`, `evidence_id`, `code_graph_id`, `graph_node_id`, `ontology_id`, `ontology_term_id`, `poll_run_id`, `mapping_tool_id`.

**12 indexes**: `repo_slug`, `repo_name`, `repo_lang`, `local_path`, `pkg_name`, `gnode_label`, `gnode_repo_tool` (`repo_id, tool`), `gnode_kind`, `onto_tier`, `onto_status`, `oterm_iri`, `oterm_label`.

## Incremental Zero-LLM Polling (`src/repograph/poller.py`)

1. `discover_repositories` walks `REPOGRAPH_SCAN_ROOTS` up to `REPOGRAPH_MAX_DEPTH` (`3`), skipping `SKIP_DIRS` and dotfiles, pruning inside `.git` directories (and skipping git worktrees by default).
2. Computes `manifest_hash = sha256(MANIFEST_FILES + .github/workflows/*.y*ml)[:16]` and:
   ```text
   change_signature = sha256(f"{head_sha}:{manifest_hash}")[:24]
   ```
3. Compares against stored `LocalRepository.change_signature`; unchanged repos are skipped unless `--force` is passed.
4. For changed repos:
   - Upserts `LocalRepository`, `HostedRepository`, `Owner`.
   - Replaces `Package`, `RelationEvidence`, and derived inter-repo relationships.
   - Loads deterministic code maps (`graphify-out/graph.json` or optional AST-only `graphify update --no-cluster`, read-only `.codegraph/codegraph.db`, `.gitnexus/` marker).
   - Writes `llm_tokens_used = 0` on every `CodeGraph` and `PollRun`.
5. Runs `scan_ontologies(REPOGRAPH_ONTOLOGY_ROOT)` and upserts `OntologyModule` / `OntologyTerm` nodes.

## BFO 4-Tier `reco:` / `cmap:` Integration

`src/repograph/ontology/exporter.py` maps Neo4j nodes into RDF Turtle (`data/tier4-repograph.ttl`):

| Neo4j Concept | RDF Class / Property |
| --- | --- |
| `Owner` | `cco:ont00001180` (`Organization`/agent) |
| `HostedRepository` | `reco:HostedRepository`, `reco:repositorySlug`, `reco:forgeHost`, `reco:hasOwner`, `reco:isPrivate`, `reco:isArchived`, `reco:isFork` |
| `LocalRepository` | `reco:LocalRepository`, `reco:directoryPath`, `reco:checkedOutBranch`, `reco:cloneOf`, `cmap:changeSignature` |
| `RelationEvidence` | `reco:RelationEvidence`, `assess:hasSubject`, `reco:pointsAt`, `reco:supportsRelation`, `reco:hasEvidenceLevel`, `reco:filePath`, `reco:lineNumber`, `reco:detailText` |
| `CodeGraph` | `cmap:CodeGraph`, `cmap:mapsRepository`, `cmap:nodeCount`, `cmap:edgeCount` |
