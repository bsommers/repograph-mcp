# Ontology Integration

`repograph` bridges the Neo4j repository/code-map graph to the BFO-informed 4-tier ontology stack located under `~/src/ontology` (`REPOGRAPH_ONTOLOGY_ROOT`).

## Canonical `ontology-catalog` Stack

`src/repograph/scanners/ontology.py` reads `~/src/ontology/ontology-catalog/catalog.json` first and labels modules as `catalog` (or `vendored` when flagged in `catalog.json`).

| Tier | Representative Modules (`~/src/ontology/ontology-catalog/`) | Prefixes / Role |
| --- | --- | --- |
| **Meta** | `ontologies/meta.ttl` | `ocat:` — catalog metadata (`ocat:tier`, provenance) |
| **Tier 1** | BFO (vendored in catalog) | Top-level formal ontology |
| **Tier 2** | `ontologies/tier2/assessment.ttl`, `information-asset.ttl`, `software-development.ttl` | `assess:`, `ia:`, `sd:` — mid-level CCO-aligned modules |
| **Tier 3** | `ontologies/tier3/repo/repo-ecosystem.ttl`, `ontologies/tier3/code-map/code-mapping.ttl`, `ontologies/tier3/game/*.ttl` | `reco:`, `cmap:` — repository & code-map domain ontologies |
| **Bridges** | `ontologies/bridges/action-catalog-bridge.ttl`, `game-factory-lines-bridge.ttl` | Cross-domain alignments |
| **Tier 4** | `examples/tier4/*.ttl` (including `repograph-registry.ttl`, `repo-fleet.ttl`) | `example-tier4` instance graphs |

## Code Mapping Ontology & SHACL Shapes

- **Ontology:** `~/src/ontology/ontology-catalog/ontologies/tier3/code-map/code-mapping.ttl` (`cmap:`)
- **SHACL shapes:** `~/src/ontology/ontology-catalog/shapes/code-mapping.shacl.ttl`
  - Skipped during `OntologyModule` scanning (`*.shacl.ttl` excluded) so constraint graphs are not mixed with TBox modules.
- **Repository ontology:** `~/src/ontology/ontology-catalog/ontologies/tier3/repo/repo-ecosystem.ttl` (`reco:`)
  - Defines `reco:HostedRepository`, `reco:LocalRepository`, `reco:RelationEvidence`, evidence levels (`mention`, `reference`, `manifest`, `declared`), and inter-repo relations.

## Unpublished Sibling Modules (`~/src/ontology`)

After indexing `ontology-catalog` and its `examples/tier4/`, `scan_ontologies` scans sibling directories under `~/src/ontology` (skipping `ontology-catalog`, `OntoLogic-backup-pre-public.git`, and `OntoLogic-*` worktrees/mirrors other than `OntoLogic-work`). Observed sibling directories include:

- `BFO-4-tier`
- `OntoLogic` / `OntoLogic-work`
- `clif2OntoLogic`
- `kg2OntoLogic`
- `ontological-firewall`
- `ontology-domain-roadmap`
- `test-class`

Discovered `.ttl` files (excluding `.shacl.ttl` and build/vcs directories) are indexed with `publication_status = "unpublished"`. Tier is inferred from the filename/path (`tier1`/`bfo` → `1`, `tier2`/`cco`/`mid` → `2`, `data`/`tier4`/`ops` → `4`, else `3`). Query them via `ontology-mcp`:

```text
list_unpublished_technologies()
```

## Tier-4 Export (`data/tier4-repograph.ttl`)

`repograph export-ttl` (and the `export_tier4_ttl` MCP tool) serializes the Neo4j snapshot via `src/repograph/ontology/exporter.py` into `data/tier4-repograph.ttl` (default `REPOGRAPH_TTL_EXPORT`).

Emitted namespaces:
- `cco:` — `https://www.commoncoreontologies.org/`
- `assess:` — `https://bsommers.github.io/ontology-catalog/tier2/assessment#`
- `reco:` — `https://bsommers.github.io/ontology-catalog/tier3/repo-ecosystem#`
- `cmap:` — `https://bsommers.github.io/ontology-catalog/tier3/code-mapping#`
- `rdfs:`, `xsd:`

Exported entities: `Owner` (`cco:ont00001180`), `HostedRepository` (`reco:HostedRepository`), `LocalRepository` (`reco:LocalRepository`), `RelationEvidence` (`reco:RelationEvidence` + direct `reco:<rel>` edge), and `CodeGraph` (`cmap:CodeGraph`).

## Read-Only Governance & Future Writes

`ontology-mcp` is intentionally **read-only** to protect BFO grounding, disjointness axioms, and downward tier import rules. The planned governed proposal/validation/approval workflow (`propose_ontology_change`, `ocat check`, `ocat reason`, `pyshacl`) is documented in [ONTOLOGY-UPDATE-ROADMAP.md](ONTOLOGY-UPDATE-ROADMAP.md).
