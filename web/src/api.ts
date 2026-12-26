export interface PollRun {
  id: string;
  started_at?: string;
  finished_at?: string;
  duration_s?: number;
  mode?: string;
  discovered?: number;
  changed?: number;
  skipped?: number;
  failed?: number;
  graphs_updated?: number;
  ontologies_synced?: number;
  llm_tokens_used?: number;
}

export interface StatusResponse {
  totals: {
    repos?: number;
    graphs?: number;
    graph_nodes?: number;
    evidence?: number;
    ontologies?: number;
  };
  recent_runs: PollRun[];
}

export interface SchemaResponse {
  labels: string[];
  relationship_types: string[];
  property_keys: string[];
  node_counts: Record<string, number>;
  relationship_counts: Record<string, number>;
  constraints: Array<{
    name: string;
    type: string;
    labelsOrTypes: string[];
    properties: string[];
  }>;
}

export interface RepoListItem {
  id: string;
  name: string;
  slug: string | null;
  path: string;
  branch: string | null;
  head_sha: string | null;
  is_dirty: boolean | null;
  last_commit_iso: string | null;
  primary_language: string | null;
  has_license: boolean | null;
  remote_url: string | null;
  graphs: string[];
  total_nodes: number;
}

export interface RepoDetail {
  local: Record<string, unknown>;
  hosted: Record<string, unknown> | null;
  graphs: Array<Record<string, unknown>>;
  packages: Array<Record<string, unknown>>;
  ontologies: Array<{
    id: string;
    tier: string | number;
    prefix: string;
    label: string;
    publication_status: string;
  }>;
}

export interface DependencyEdge {
  relation: string;
  target_id?: string;
  target_name?: string;
  target_slug?: string;
  source_id?: string;
  source_name?: string;
  source_slug?: string;
  evidence_level: string;
  file_path: string;
}

export interface DependenciesResponse {
  repo?: { id: string; name: string; slug: string | null };
  outgoing: DependencyEdge[];
  incoming: DependencyEdge[];
  error?: string;
}

export interface GraphNodeData {
  id: string;
  label: string;
  kind?: string;
  tool?: string;
  file_path?: string;
  community?: string | number | null;
  tier?: string | number | null;
  prefix?: string;
  iri?: string;
  publication_status?: string;
  term_count?: number;
  repo_name?: string | null;
  repo_slug?: string | null;
  repo_id?: string | null;
  definition?: string | null;
  imports?: string[];
  group?: string;
}

export interface GraphEdgeData {
  source: string;
  target: string;
  kind?: string;
  tool?: string;
  evidence_level?: string;
  level_rank?: number;
  weight?: number;
  file_path?: string;
  label?: string;
}

export interface OntologyGraphPayload {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  repo_links: Array<{
    ontology_id: string;
    repo_id: string | null;
    repo_name: string | null;
    repo_slug: string | null;
  }>;
}

export interface OntologyModuleRef {
  id: string;
  prefix: string;
  label: string;
  tier: string;
}

export interface OntologyModuleDetail {
  module: {
    id: string;
    iri: string;
    prefix: string;
    tier: string;
    label: string;
    definition: string | null;
    publication_status: string;
    term_count: number;
    repo_name: string | null;
    file_path: string | null;
    imports: string[];
    updated_at: string | null;
  };
  repo: { id: string | null; name: string | null; slug: string | null } | null;
  terms: Array<{
    iri: string;
    label: string;
    kind: string;
    tier: string | number;
    definition: string | null;
  }>;
  imported_modules: OntologyModuleRef[];
  imported_by: OntologyModuleRef[];
}

export interface OntologySceneGraph {
  id: string;
  label: string;
  tier: 1 | 2 | 3 | 4;
  colorToken?: string;
  description?: string;
}

export interface OntologySceneNode {
  id: string;
  label: string;
  tier: 1 | 2 | 3 | 4;
  graphId: string;
  uri?: string | null;
  kind?: "class" | "property" | "shape" | "instance" | "event" | "subgraph";
  description?: string | null;
  sourceRef?: string | null;
  properties?: Record<string, unknown>;
}

export interface OntologySceneEdge {
  id: string;
  source: string;
  target: string;
  predicate: string;
  label?: string;
  directed?: boolean;
}

export interface OntologySceneDocument {
  schemaVersion: "1.0.0";
  id: string;
  title: string;
  graphs: OntologySceneGraph[];
  nodes: OntologySceneNode[];
  edges: OntologySceneEdge[];
}

export interface GraphPayload {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  repo_id?: string;
  tool?: string;
  min_evidence_level?: string;
  error?: string;
}

export interface ShortestPathResponse {
  found: boolean;
  source?: string;
  target?: string;
  nodes?: Array<{ labels: string[]; id: string; name: string }>;
  relationships?: string[];
}

export interface OntologyModule {
  id: string;
  iri: string;
  prefix: string;
  tier: string | number;
  label: string;
  publication_status: string;
  term_count: number;
  repo_name: string | null;
  file_path: string | null;
}

export interface OntologyTerm {
  iri: string;
  label: string;
  kind: string;
  tier: string | number;
  definition: string | null;
  prefix: string;
  status: string;
  file_path: string | null;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") {
      sp.set(k, String(v));
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export const api = {
  status: () => fetchJson<StatusResponse>("/api/status"),
  schema: () => fetchJson<SchemaResponse>("/api/schema"),
  repos: (params: { search?: string; language?: string; has_graph?: string; limit?: number } = {}) =>
    fetchJson<{ items: RepoListItem[] }>(`/api/repos${qs(params)}`),
  repoDetail: (name: string) => fetchJson<RepoDetail>(`/api/repos/${encodeURIComponent(name)}`),
  dependencies: (name: string, direction = "both", minEvidenceLevel = "mention") =>
    fetchJson<DependenciesResponse>(
      `/api/dependencies/${encodeURIComponent(name)}${qs({ direction, min_evidence_level: minEvidenceLevel })}`,
    ),
  repoGraph: (name: string, tool = "all", limit = 120) =>
    fetchJson<GraphPayload>(`/api/graph/${encodeURIComponent(name)}${qs({ tool, limit })}`),
  overviewGraph: (minEvidenceLevel = "mention", limit = 200) =>
    fetchJson<GraphPayload>(`/api/overview-graph${qs({ min_evidence_level: minEvidenceLevel, limit })}`),
  shortestPath: (source: string, target: string) =>
    fetchJson<ShortestPathResponse>(`/api/path${qs({ source, target })}`),
  ontologies: (tier?: string, status?: string) =>
    fetchJson<{ items: OntologyModule[] }>(`/api/ontologies${qs({ tier, status })}`),
  ontologyGraph: (tier?: string, status?: string) =>
    fetchJson<OntologyGraphPayload>(`/api/ontologies/graph${qs({ tier, status })}`),
  ontologyScene: (params: { tier?: string; status?: string; include_repos?: boolean; term_limit?: number } = {}) =>
    fetchJson<OntologySceneDocument>(`/api/ontologies/scene${qs(params)}`),
  ontologyModule: (id: string) =>
    fetchJson<OntologyModuleDetail>(`/api/ontologies/module/${encodeURIComponent(id)}`),
  searchOntologies: (q: string, tier?: string, kind?: string, limit = 80) =>
    fetchJson<{ items: OntologyTerm[] }>(`/api/ontologies/search${qs({ q, tier, kind, limit })}`),
  cypher: (cypher: string, params: Record<string, unknown> = {}) =>
    fetchJson<{ rows: Array<Record<string, unknown>> }>("/api/cypher", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cypher, params }),
    }),
};
