import { useEffect, useMemo, useState } from "react";
import {
  api,
  type GraphEdgeData,
  type GraphNodeData,
  type GraphPayload,
  type RepoListItem,
  type ShortestPathResponse,
} from "../api";
import type { GraphLayoutId, HashState } from "../urlState";
import { InteractiveGraph } from "./InteractiveGraph";

interface GraphExplorerTabProps {
  initialState: HashState;
  onSyncHash: (patch: Partial<Record<keyof HashState, string | null | undefined>>, replace?: boolean) => void;
  onOpenRepo: (repoName: string) => void;
}

export function GraphExplorerTab({ initialState, onSyncHash, onOpenRepo }: GraphExplorerTabProps) {
  const [mode, setMode] = useState<"deps" | "code">(
    initialState.mode ?? (initialState.repo ? "code" : "deps"),
  );
  const [evidenceLevel, setEvidenceLevel] = useState(initialState.ev ?? "mention");
  const [repoInput, setRepoInput] = useState(initialState.repo ?? "");
  const [tool, setTool] = useState(initialState.tool ?? "all");
  const [layout, setLayout] = useState<GraphLayoutId>(
    initialState.layout ?? ((initialState.mode ?? (initialState.repo ? "code" : "deps")) === "code" ? "smart" : "force"),
  );
  const [kindFilter, setKindFilter] = useState(initialState.kind ?? "");
  const [searchFilter, setSearchFilter] = useState(initialState.q ?? "");
  const [limit, setLimit] = useState(Number(initialState.limit) || (mode === "code" ? 120 : 160));

  const [repos, setRepos] = useState<RepoListItem[]>([]);
  const [graph, setGraph] = useState<GraphPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedNode, setSelectedNode] = useState<GraphNodeData | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<{ edge: GraphEdgeData; index: number } | null>(null);
  const [copied, setCopied] = useState(false);

  const [pathSource, setPathSource] = useState(initialState.src ?? "");
  const [pathTarget, setPathTarget] = useState(initialState.dst ?? "");
  const [pathResult, setPathResult] = useState<ShortestPathResponse | null>(null);
  const [pathLoading, setPathLoading] = useState(false);

  // Keep synced when navigating via hash / cross-tab links
  useEffect(() => {
    if (initialState.mode && initialState.mode !== mode) setMode(initialState.mode);
    if (initialState.repo !== undefined && initialState.repo !== repoInput) setRepoInput(initialState.repo);
    if (initialState.tool && initialState.tool !== tool) setTool(initialState.tool);
    if (initialState.ev && initialState.ev !== evidenceLevel) setEvidenceLevel(initialState.ev);
    if (initialState.layout && initialState.layout !== layout) setLayout(initialState.layout);
    if (initialState.src !== undefined && initialState.src !== pathSource) setPathSource(initialState.src);
    if (initialState.dst !== undefined && initialState.dst !== pathTarget) setPathTarget(initialState.dst);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialState.mode, initialState.repo, initialState.tool, initialState.ev, initialState.layout, initialState.src, initialState.dst]);

  // Load repo list for autocomplete selector
  useEffect(() => {
    api
      .repos({ limit: 400 })
      .then((res) => setRepos(res.items))
      .catch(() => {
        // non-fatal
      });
  }, []);

  const loadGraph = (overrideMode?: "deps" | "code", overrideRepo?: string, overrideTool?: string) => {
    const m = overrideMode ?? mode;
    const r = (overrideRepo ?? repoInput).trim();
    const t = overrideTool ?? tool;
    setLoading(true);
    setError(null);
    setSelectedNode(null);
    setSelectedEdge(null);
    const safeLimit = Math.max(20, Math.min(400, Number(limit) || 120));
    const req =
      m === "deps"
        ? api.overviewGraph(evidenceLevel, safeLimit)
        : r
          ? api.repoGraph(r, t, safeLimit)
          : Promise.reject(new Error("Select or enter a repository name/slug for code-map mode."));
    req
      .then((res) => {
        if (res.error) throw new Error(res.error);
        setGraph(res);
      })
      .catch((err: Error) => {
        setGraph(null);
        setError(err.message);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    onSyncHash(
      {
        tab: "graph",
        mode,
        repo: mode === "code" ? repoInput.trim() || null : null,
        tool: mode === "code" && tool !== "all" ? tool : null,
        ev: mode === "deps" && evidenceLevel !== "mention" ? evidenceLevel : null,
        layout,
        kind: kindFilter || null,
        q: searchFilter.trim() || null,
        limit: String(limit),
      },
      true,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, repoInput, tool, evidenceLevel, layout, kindFilter, searchFilter, limit]);

  useEffect(() => {
    if (mode === "deps" || repoInput.trim()) {
      loadGraph();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, evidenceLevel, tool, limit]);

  const availableKinds = useMemo(() => {
    const set = new Set<string>();
    for (const n of graph?.nodes ?? []) {
      if (n.kind) set.add(n.kind);
    }
    return Array.from(set).sort();
  }, [graph]);

  const filteredGraph = useMemo(() => {
    const rawNodes = graph?.nodes ?? [];
    const rawEdges = graph?.edges ?? [];
    const q = searchFilter.trim().toLowerCase();
    const nodes = rawNodes.filter((n) => {
      if (kindFilter && n.kind !== kindFilter) return false;
      if (q) {
        const hay = `${n.label} ${n.id} ${n.file_path ?? ""} ${n.kind ?? ""} ${n.tool ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const ids = new Set(nodes.map((n) => n.id));
    const edges = rawEdges.filter((e) => ids.has(e.source) && ids.has(e.target));
    return { nodes, edges };
  }, [graph, kindFilter, searchFilter]);

  const nodeLabelMap = useMemo(() => {
    const m = new Map<string, GraphNodeData>();
    for (const n of filteredGraph.nodes) m.set(n.id, n);
    return m;
  }, [filteredGraph.nodes]);

  const runPath = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!pathSource.trim() || !pathTarget.trim()) return;
    setPathLoading(true);
    setPathResult(null);
    onSyncHash({ src: pathSource.trim(), dst: pathTarget.trim() }, true);
    api
      .shortestPath(pathSource.trim(), pathTarget.trim())
      .then(setPathResult)
      .catch((err: Error) => setError(err.message))
      .finally(() => setPathLoading(false));
  };

  const switchToCodeMap = (repoName: string, targetTool = "all") => {
    setMode("code");
    setRepoInput(repoName);
    setTool(targetTool);
    setKindFilter("");
    setSearchFilter("");
    setLayout("smart");
    onSyncHash({ tab: "graph", mode: "code", repo: repoName, tool: targetTool, layout: "smart" });
    loadGraph("code", repoName, targetTool);
  };

  const copyLink = () => {
    navigator.clipboard?.writeText(window.location.href).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }).catch(() => {
      // ignore clipboard errors
    });
  };

  const repoGuess = (n: GraphNodeData): string => {
    if (mode === "deps") return n.label || n.id;
    return repoInput.trim() || n.repo_name || n.label;
  };

  return (
    <section aria-labelledby="graph-heading">
      <div className="section-header">
        <h1 id="graph-heading" className="section-title" tabIndex={-1}>
          Graph Explorer
        </h1>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="muted">
            {graph
              ? `${filteredGraph.nodes.length}/${graph.nodes.length} nodes • ${filteredGraph.edges.length} edges`
              : "Interactive graph canvas"}
          </span>
          <button type="button" className="btn btn-sm" onClick={copyLink}>
            {copied ? "Copied link" : "Copy Link"}
          </button>
        </div>
      </div>

      <div className="toolbar">
        <label className="field">
          Mode
          <select
            className="select"
            value={mode}
            onChange={(e) => {
              const next = e.target.value as "deps" | "code";
              setMode(next);
              setKindFilter("");
              if (next === "code" && layout === "force") setLayout("smart");
            }}
          >
            <option value="deps">Inter-repo dependencies</option>
            <option value="code">Repo code-map</option>
          </select>
        </label>

        {mode === "deps" ? (
          <label className="field">
            Evidence Level
            <select
              className="select"
              value={evidenceLevel}
              onChange={(e) => setEvidenceLevel(e.target.value)}
            >
              <option value="mention">mention (all)</option>
              <option value="reference">reference</option>
              <option value="manifest">manifest</option>
              <option value="declared">declared</option>
            </select>
          </label>
        ) : (
          <>
            <label className="field" style={{ minWidth: 200 }}>
              Repository
              <input
                type="text"
                list="rg-repo-list"
                className="input"
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") loadGraph();
                }}
                placeholder="e.g. repograph"
              />
              <datalist id="rg-repo-list">
                {repos.map((r) => (
                  <option key={r.id} value={r.slug || r.name}>
                    {r.name} ({r.total_nodes} nodes)
                  </option>
                ))}
              </datalist>
            </label>
            <label className="field">
              Mapping Tool
              <select
                className="select"
                value={tool}
                onChange={(e) => setTool(e.target.value)}
              >
                <option value="all">all</option>
                <option value="graphify">graphify</option>
                <option value="codegraph">codegraph</option>
                <option value="gitnexus">gitnexus</option>
              </select>
            </label>
          </>
        )}

        <label className="field">
          Node Kind
          <select
            className="select"
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value)}
          >
            <option value="">All kinds</option>
            {availableKinds.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>

        <label className="field" style={{ minWidth: 170, flex: "1 1 170px" }}>
          Filter Nodes
          <input
            type="search"
            className="input"
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            placeholder="Label, path, ID..."
          />
        </label>

        <label className="field">
          Limit
          <select
            className="select"
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
          >
            {[60, 100, 160, 250, 400].map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>

        <button type="button" className="btn btn-primary" onClick={() => loadGraph()} disabled={loading}>
          {loading ? "Loading..." : "Load Graph"}
        </button>
      </div>

      {error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : null}

      <div className="split-layout">
        <InteractiveGraph
          nodes={filteredGraph.nodes}
          edges={filteredGraph.edges}
          layout={layout}
          onLayoutChange={setLayout}
          selectedNodeId={selectedNode?.id ?? null}
          selectedEdgeIndex={selectedEdge?.index ?? null}
          onSelectNode={(n) => {
            setSelectedNode(n);
            if (n) setSelectedEdge(null);
          }}
          onSelectEdge={(edge, index) => {
            if (edge && index !== null) {
              setSelectedEdge({ edge, index });
              setSelectedNode(null);
            } else {
              setSelectedEdge(null);
            }
          }}
          clusterMode={mode === "code" ? "auto" : "kind"}
          loading={loading}
          ariaLabel="Repository graph visualization"
        />

        <aside style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="panel">
            <h2 style={{ margin: "0 0 8px", fontSize: "1rem" }}>
              {selectedEdge ? "Selected Edge" : "Selected Node"}
            </h2>

            {selectedEdge ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <dl className="kv-grid">
                  <dt>Relation</dt>
                  <dd>
                    <span className="chip chip-accent mono">{selectedEdge.edge.kind ?? "RELATES"}</span>
                  </dd>
                  <dt>Source</dt>
                  <dd>
                    <button
                      type="button"
                      className="btn-link mono"
                      onClick={() => {
                        const n = nodeLabelMap.get(selectedEdge.edge.source);
                        if (n) {
                          setSelectedNode(n);
                          setSelectedEdge(null);
                        }
                      }}
                    >
                      {nodeLabelMap.get(selectedEdge.edge.source)?.label ?? selectedEdge.edge.source}
                    </button>
                  </dd>
                  <dt>Target</dt>
                  <dd>
                    <button
                      type="button"
                      className="btn-link mono"
                      onClick={() => {
                        const n = nodeLabelMap.get(selectedEdge.edge.target);
                        if (n) {
                          setSelectedNode(n);
                          setSelectedEdge(null);
                        }
                      }}
                    >
                      {nodeLabelMap.get(selectedEdge.edge.target)?.label ?? selectedEdge.edge.target}
                    </button>
                  </dd>
                  {selectedEdge.edge.evidence_level ? (
                    <>
                      <dt>Evidence</dt>
                      <dd>
                        <span className="chip chip-info">{selectedEdge.edge.evidence_level}</span>
                      </dd>
                    </>
                  ) : null}
                  {selectedEdge.edge.tool ? (
                    <>
                      <dt>Tool</dt>
                      <dd className="mono">{selectedEdge.edge.tool}</dd>
                    </>
                  ) : null}
                  {selectedEdge.edge.weight !== undefined ? (
                    <>
                      <dt>Weight</dt>
                      <dd className="mono">{String(selectedEdge.edge.weight)}</dd>
                    </>
                  ) : null}
                  {selectedEdge.edge.file_path ? (
                    <>
                      <dt>File</dt>
                      <dd className="mono">{selectedEdge.edge.file_path}</dd>
                    </>
                  ) : null}
                </dl>
              </div>
            ) : selectedNode ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <dl className="kv-grid">
                  <dt>Label</dt>
                  <dd style={{ fontWeight: 600 }}>{selectedNode.label}</dd>
                  <dt>ID</dt>
                  <dd className="mono">{selectedNode.id}</dd>
                  <dt>Kind</dt>
                  <dd>
                    <button
                      type="button"
                      className="chip chip-btn"
                      onClick={() => setKindFilter(selectedNode.kind ?? "")}
                      title="Filter graph by this kind"
                    >
                      {selectedNode.kind ?? "—"}
                    </button>
                  </dd>
                  {selectedNode.tool ? (
                    <>
                      <dt>Tool</dt>
                      <dd>
                        <button
                          type="button"
                          className="chip chip-info chip-btn"
                          onClick={() => setTool(selectedNode.tool!)}
                        >
                          {selectedNode.tool}
                        </button>
                      </dd>
                    </>
                  ) : null}
                  {selectedNode.community !== undefined && selectedNode.community !== null && selectedNode.community !== "" ? (
                    <>
                      <dt>Community</dt>
                      <dd className="mono">{String(selectedNode.community)}</dd>
                    </>
                  ) : null}
                  {selectedNode.file_path ? (
                    <>
                      <dt>File</dt>
                      <dd className="mono">{selectedNode.file_path}</dd>
                    </>
                  ) : null}
                </dl>

                <div className="quick-links">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => onOpenRepo(repoGuess(selectedNode))}
                  >
                    Open in Repositories
                  </button>
                  {mode === "deps" ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => switchToCodeMap(selectedNode.label || selectedNode.id)}
                    >
                      Code Map
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setMode("deps");
                        setKindFilter("");
                        setSearchFilter(selectedNode.label);
                      }}
                    >
                      Filter Deps
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setPathSource(selectedNode.label || selectedNode.id)}
                  >
                    Set Path Source
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setPathTarget(selectedNode.label || selectedNode.id)}
                  >
                    Set Path Target
                  </button>
                </div>
              </div>
            ) : (
              <div className="muted" style={{ fontSize: "0.84rem" }}>
                Click any node or edge to inspect details, filter, jump to Repositories, or set shortest path endpoints.
              </div>
            )}
          </div>

          <div className="panel">
            <h2 style={{ margin: "0 0 10px", fontSize: "1rem" }}>Shortest Path Query</h2>
            <form onSubmit={runPath} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label className="field">
                Source (repo or symbol)
                <input
                  type="text"
                  className="input"
                  value={pathSource}
                  onChange={(e) => setPathSource(e.target.value)}
                  placeholder="e.g. repograph"
                />
              </label>
              <label className="field">
                Target (repo or symbol)
                <input
                  type="text"
                  className="input"
                  value={pathTarget}
                  onChange={(e) => setPathTarget(e.target.value)}
                  placeholder="e.g. ontology-catalog"
                />
              </label>
              <button type="submit" className="btn btn-primary" disabled={pathLoading}>
                {pathLoading ? "Searching..." : "Find Shortest Path"}
              </button>
            </form>

            {pathResult ? (
              <div className="panel-muted" style={{ marginTop: 10, fontSize: "0.82rem" }}>
                {!pathResult.found ? (
                  <span className="muted">No path found (max 6 hops).</span>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {(pathResult.nodes ?? []).map((n, i) => (
                      <div key={`${n.id}-${i}`}>
                        <button
                          type="button"
                          className="btn-link"
                          style={{ fontWeight: 600 }}
                          onClick={() => {
                            if (n.labels.some((l) => l.includes("Repository"))) {
                              onOpenRepo(n.name);
                            } else {
                              setSearchFilter(n.name);
                            }
                          }}
                        >
                          {n.name}
                        </button>{" "}
                        <span className="chip">{n.labels.join(":")}</span>
                        {pathResult.relationships?.[i] ? (
                          <div className="mono muted" style={{ paddingLeft: 12 }}>
                            ──[{pathResult.relationships[i]}]──▶
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </aside>
      </div>
    </section>
  );
}
