from __future__ import annotations

SCHEMA_CONSTRAINTS: list[str] = [
    "CREATE CONSTRAINT repo_id IF NOT EXISTS FOR (r:Repository) REQUIRE r.id IS UNIQUE",
    "CREATE CONSTRAINT local_repo_id IF NOT EXISTS FOR (l:LocalRepository) REQUIRE l.id IS UNIQUE",
    "CREATE CONSTRAINT hosted_repo_id IF NOT EXISTS FOR (h:HostedRepository) REQUIRE h.id IS UNIQUE",
    "CREATE CONSTRAINT owner_id IF NOT EXISTS FOR (o:Owner) REQUIRE o.id IS UNIQUE",
    "CREATE CONSTRAINT package_id IF NOT EXISTS FOR (p:Package) REQUIRE p.id IS UNIQUE",
    "CREATE CONSTRAINT evidence_id IF NOT EXISTS FOR (e:RelationEvidence) REQUIRE e.id IS UNIQUE",
    "CREATE CONSTRAINT code_graph_id IF NOT EXISTS FOR (g:CodeGraph) REQUIRE g.id IS UNIQUE",
    "CREATE CONSTRAINT graph_node_id IF NOT EXISTS FOR (n:GraphNode) REQUIRE n.id IS UNIQUE",
    "CREATE CONSTRAINT ontology_id IF NOT EXISTS FOR (o:OntologyModule) REQUIRE o.id IS UNIQUE",
    "CREATE CONSTRAINT ontology_term_id IF NOT EXISTS FOR (t:OntologyTerm) REQUIRE t.id IS UNIQUE",
    "CREATE CONSTRAINT poll_run_id IF NOT EXISTS FOR (p:PollRun) REQUIRE p.id IS UNIQUE",
    "CREATE CONSTRAINT mapping_tool_id IF NOT EXISTS FOR (t:CodeMappingTool) REQUIRE t.id IS UNIQUE",
]

SCHEMA_INDEXES: list[str] = [
    "CREATE INDEX repo_slug IF NOT EXISTS FOR (r:Repository) ON (r.slug)",
    "CREATE INDEX repo_name IF NOT EXISTS FOR (r:Repository) ON (r.name)",
    "CREATE INDEX repo_lang IF NOT EXISTS FOR (r:Repository) ON (r.primary_language)",
    "CREATE INDEX local_path IF NOT EXISTS FOR (l:LocalRepository) ON (l.directory_path)",
    "CREATE INDEX pkg_name IF NOT EXISTS FOR (p:Package) ON (p.name)",
    "CREATE INDEX gnode_label IF NOT EXISTS FOR (n:GraphNode) ON (n.label)",
    "CREATE INDEX gnode_repo_tool IF NOT EXISTS FOR (n:GraphNode) ON (n.repo_id, n.tool)",
    "CREATE INDEX gnode_kind IF NOT EXISTS FOR (n:GraphNode) ON (n.kind)",
    "CREATE INDEX onto_tier IF NOT EXISTS FOR (o:OntologyModule) ON (o.tier)",
    "CREATE INDEX onto_status IF NOT EXISTS FOR (o:OntologyModule) ON (o.publication_status)",
    "CREATE INDEX oterm_iri IF NOT EXISTS FOR (t:OntologyTerm) ON (t.iri)",
    "CREATE INDEX oterm_label IF NOT EXISTS FOR (t:OntologyTerm) ON (t.label)",
]

MAPPING_TOOLS: list[dict[str, str]] = [
    {
        "id": "cmap:graphify",
        "name": "graphify",
        "kind": "ast-graph-extractor",
        "llm_required": "false",
        "description": "Deterministic code-structure graph extraction via `graphify update` (no LLM).",
    },
    {
        "id": "cmap:codegraph",
        "name": "codegraph",
        "kind": "sqlite-symbol-index",
        "llm_required": "false",
        "description": "Reads local `.codegraph/codegraph.db` SQLite symbol and call-graph indexes.",
    },
    {
        "id": "cmap:gitnexus",
        "name": "gitnexus",
        "kind": "repo-index-metadata",
        "llm_required": "false",
        "description": "Detects local `.gitnexus/` code-intelligence indexes.",
    },
    {
        "id": "cmap:scip",
        "name": "scip",
        "kind": "scip-symbol-graph",
        "llm_required": "false",
        "description": "Decodes compiler-grade SCIP protobuf/JSON symbol indexes (`*.scip`, `*.scip.json`).",
    },
    {
        "id": "cmap:manifestScanner",
        "name": "manifest",
        "kind": "dependency-evidence-scanner",
        "llm_required": "false",
        "description": "Extracts reco:RelationEvidence from manifests, submodules, workflows, and docs.",
    },
    {
        "id": "cmap:ontologyScanner",
        "name": "ontology",
        "kind": "bfo-ontology-scanner",
        "llm_required": "false",
        "description": "Scans published and unpublished BFO 4-tier ontologies in ~/src/ontology.",
    },
]

# Read-only Cypher guard: blocks mutating clauses.
FORBIDDEN_READ_TOKENS = (
    "CREATE ",
    "CREATE(",
    "MERGE ",
    "MERGE(",
    "DELETE ",
    "DETACH ",
    "SET ",
    "REMOVE ",
    "DROP ",
    "LOAD CSV",
    "CALL DBMS",
    "CALL APOC.PERIODIC",
    "FOREACH ",
)
