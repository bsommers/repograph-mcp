import { useEffect, useMemo, useState } from "react";
import { api, type GraphNodeData, type GraphPayload, type ShortestPathResponse } from "../api";

interface PositionedNode extends GraphNodeData {
  x: number;
  y: number;
}

const WIDTH = 960;
const HEIGHT = 520;

function layoutNodes(nodes: GraphNodeData[]): PositionedNode[] {
  const count = nodes.length;
  if (count === 0) return [];
  const cx = WIDTH / 2;
  const cy = HEIGHT / 2;
  if (count === 1) {
    return [{ ...nodes[0]!, x: cx, y: cy }];
  }
  const rx = Math.min(390, 120 + count * 9);
  const ry = Math.min(205, 90 + count * 5);
  return nodes.map((n, i) => {
    const ring = count > 28 && i % 2 === 1 ? 0.62 : 1;
    const angle = (2 * Math.PI * i) / count - Math.PI / 2;
    return {
      ...n,
      x: cx + Math.cos(angle) * rx * ring,
      y: cy + Math.sin(angle) * ry * ring,
    };
  });
}

export function GraphExplorerTab({ initialRepo }: { initialRepo?: string | null }) {
  const [mode, setMode] = useState<"deps" | "code">(initialRepo ? "code" : "deps");
  const [evidenceLevel, setEvidenceLevel] = useState("mention");
  const [repoInput, setRepoInput] = useState(initialRepo ?? "");
  const [tool, setTool] = useState("all");
  const [graph, setGraph] = useState<GraphPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedNode, setSelectedNode] = useState<GraphNodeData | null>(null);

  const [pathSource, setPathSource] = useState("");
  const [pathTarget, setPathTarget] = useState("");
  const [pathResult, setPathResult] = useState<ShortestPathResponse | null>(null);
  const [pathLoading, setPathLoading] = useState(false);

  const loadGraph = () => {
    setLoading(true);
    setError(null);
    setSelectedNode(null);
    const req =
      mode === "deps"
        ? api.overviewGraph(evidenceLevel, 160)
        : repoInput.trim()
          ? api.repoGraph(repoInput.trim(), tool, 90)
          : Promise.reject(new Error("Enter a repository name or slug for code-map mode."));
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
    if (initialRepo) {
      setMode("code");
      setRepoInput(initialRepo);
    }
  }, [initialRepo]);

  useEffect(() => {
    if (mode === "deps" || repoInput.trim()) {
      loadGraph();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, evidenceLevel, tool]);

  const positioned = useMemo(() => layoutNodes(graph?.nodes ?? []), [graph]);
  const posMap = useMemo(() => {
    const m = new Map<string, PositionedNode>();
    for (const n of positioned) m.set(n.id, n);
    return m;
  }, [positioned]);

  const runPath = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pathSource.trim() || !pathTarget.trim()) return;
    setPathLoading(true);
    setPathResult(null);
    api
      .shortestPath(pathSource.trim(), pathTarget.trim())
      .then(setPathResult)
      .catch((err: Error) => setError(err.message))
      .finally(() => setPathLoading(false));
  };

  return (
    <section aria-labelledby="graph-heading">
      <div className="section-header">
        <h1 id="graph-heading" className="section-title" tabIndex={-1}>
          Graph Explorer
        </h1>
        <span className="muted">
          {graph ? `${graph.nodes.length} nodes / ${graph.edges.length} edges` : "Interactive SVG view"}
        </span>
      </div>

      <div className="toolbar">
        <label className="field">
          View Mode
          <select
            className="select"
            value={mode}
            onChange={(e) => setMode(e.target.value as "deps" | "code")}
          >
            <option value="deps">Inter-repo dependencies</option>
            <option value="code">Repo code-map subgraph</option>
          </select>
        </label>

        {mode === "deps" ? (
          <label className="field">
            Min Evidence Level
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
            <label className="field" style={{ minWidth: 220 }}>
              Repository name / slug
              <input
                type="text"
                className="input"
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                placeholder="e.g. repograph"
              />
            </label>
            <label className="field">
              Code-Map Tool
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

        <button type="button" className="btn btn-primary" onClick={loadGraph} disabled={loading}>
          {loading ? "Loading..." : "Load Graph"}
        </button>
      </div>

      {error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : null}

      <div className="split-layout">
        <div>
          <svg
            className="graph-stage"
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            role="img"
            aria-label="Repository graph visualization"
          >
            <defs>
              <marker
                id="rg-arrow"
                viewBox="0 0 10 10"
                refX="18"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--or-border)" />
              </marker>
            </defs>

            {(graph?.edges ?? []).map((e, i) => {
              const a = posMap.get(e.source);
              const b = posMap.get(e.target);
              if (!a || !b) return null;
              const isHighlighted =
                selectedNode && (e.source === selectedNode.id || e.target === selectedNode.id);
              return (
                <line
                  key={`${e.source}-${e.target}-${i}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={isHighlighted ? "var(--or-accent)" : "var(--or-divider)"}
                  strokeWidth={isHighlighted ? 2.2 : 1.1}
                  strokeOpacity={selectedNode && !isHighlighted ? 0.28 : 0.85}
                  markerEnd="url(#rg-arrow)"
                />
              );
            })}

            {positioned.map((n) => {
              const active = selectedNode?.id === n.id;
              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x},${n.y})`}
                  style={{ cursor: "pointer" }}
                  onClick={() => setSelectedNode(n)}
                >
                  <circle
                    r={active ? 11 : 7.5}
                    fill={active ? "var(--or-accent)" : "var(--or-surface-2)"}
                    stroke={active ? "var(--or-focus)" : "var(--or-accent)"}
                    strokeWidth={active ? 2.4 : 1.5}
                  />
                  <text
                    y={-12}
                    textAnchor="middle"
                    fill="var(--or-ink)"
                    fontSize={10.5}
                    style={{ pointerEvents: "none" }}
                  >
                    {n.label.length > 20 ? n.label.slice(0, 19) + "…" : n.label}
                  </text>
                </g>
              );
            })}

            {positioned.length === 0 ? (
              <text
                x={WIDTH / 2}
                y={HEIGHT / 2}
                textAnchor="middle"
                fill="var(--or-muted)"
                fontSize={14}
              >
                {loading ? "Loading graph..." : "No nodes to display."}
              </text>
            ) : null}
          </svg>
        </div>

        <aside style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="panel">
            <h2 style={{ margin: "0 0 8px", fontSize: "1rem" }}>Selected Node</h2>
            {selectedNode ? (
              <dl className="kv-grid">
                <dt>Label</dt>
                <dd>{selectedNode.label}</dd>
                <dt>ID</dt>
                <dd className="mono">{selectedNode.id}</dd>
                <dt>Kind</dt>
                <dd>{selectedNode.kind ?? "—"}</dd>
                {selectedNode.tool ? (
                  <>
                    <dt>Tool</dt>
                    <dd>{selectedNode.tool}</dd>
                  </>
                ) : null}
                {selectedNode.file_path ? (
                  <>
                    <dt>File</dt>
                    <dd className="mono">{selectedNode.file_path}</dd>
                  </>
                ) : null}
              </dl>
            ) : (
              <div className="muted" style={{ fontSize: "0.84rem" }}>
                Click any node in the graph to highlight its edges and view details.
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
                        <strong>{n.name}</strong>{" "}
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
