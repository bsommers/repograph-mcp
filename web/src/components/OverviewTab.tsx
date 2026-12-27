import { useEffect, useState } from "react";
import { Card, MetricCard } from "@bsommers/framekit/react";
import { api, type GraphPayload, type OntologyGraphPayload, type StatusResponse } from "../api";
import type { TabId } from "../urlState";

export type { TabId };

function formatNumber(n: number | undefined): string {
  if (typeof n !== "number" || Number.isNaN(n)) return "—";
  return n.toLocaleString();
}

function formatTime(iso: string | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace("T", " ").slice(0, 19) + "Z";
}

function MiniGraphPreview({
  title,
  nodes,
  edges,
  onClick,
  tierColor = false,
}: {
  title: string;
  nodes: Array<{ id: string; tier?: string | number | null }>;
  edges: Array<{ source: string; target: string }>;
  onClick: () => void;
  tierColor?: boolean;
}) {
  const w = 320;
  const h = 106;
  const coords = new Map<string, { x: number; y: number }>();
  const slice = nodes.slice(0, 90);
  slice.forEach((n, i) => {
    const angle = (2 * Math.PI * i) / Math.max(1, slice.length);
    const ring = tierColor
      ? ({ "1": 18, "2": 30, "3": 42, "4": 48 }[String(n.tier)] ?? 36)
      : 16 + (i % 4) * 10.5;
    coords.set(n.id, {
      x: w / 2 + Math.cos(angle) * ring * 2.6,
      y: h / 2 + Math.sin(angle) * ring * 0.86,
    });
  });
  const dotColor = (tier?: string | number | null) => {
    if (!tierColor) return "var(--or-accent)";
    const t = String(tier);
    if (t === "1") return "var(--or-accent)";
    if (t === "2") return "var(--or-info)";
    if (t === "3") return "var(--or-success)";
    return "var(--or-warning)";
  };
  return (
    <button type="button" className="overview-minimap-card" onClick={onClick}>
      <div className="overview-minimap-head">
        <span>{title}</span>
        <span className="mono muted">
          {nodes.length} nodes / {edges.length} edges →
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="overview-minimap-svg" aria-hidden="true">
        {edges.slice(0, 140).map((e, i) => {
          const a = coords.get(e.source);
          const b = coords.get(e.target);
          if (!a || !b) return null;
          return (
            <line
              key={i}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke="var(--or-border)"
              strokeOpacity={0.45}
              strokeWidth={0.7}
            />
          );
        })}
        {slice.map((n) => {
          const p = coords.get(n.id);
          if (!p) return null;
          return <circle key={n.id} cx={p.x} cy={p.y} r={2.4} fill={dotColor(n.tier)} />;
        })}
      </svg>
    </button>
  );
}

export function OverviewTab({ onNavigate }: { onNavigate: (tab: TabId) => void }) {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [depPreview, setDepPreview] = useState<GraphPayload | null>(null);
  const [ontPreview, setOntPreview] = useState<OntologyGraphPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    setError(null);
    Promise.all([
      api.status(),
      api.overviewGraph("mention", 90).catch(() => null),
      api.ontologyGraph().catch(() => null),
    ])
      .then(([s, dp, op]) => {
        setStatus(s);
        setDepPreview(dp);
        setOntPreview(op);
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const totals = status?.totals ?? {};
  const latestRun = status?.recent_runs?.[0];
  const llmTokens = latestRun?.llm_tokens_used ?? 0;

  return (
    <section aria-labelledby="overview-heading">
      <div className="section-header">
        <h1 id="overview-heading" className="section-title" tabIndex={-1}>
          Overview
        </h1>
        <button type="button" className="btn" onClick={load} disabled={loading}>
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {error ? (
        <div className="error-box" role="alert">
          Unable to load Neo4j status: {error}
        </div>
      ) : null}

      <div className="kpi-grid">
        <button type="button" className="kpi-clickable" onClick={() => onNavigate("repos")}>
          <MetricCard
            label="Repositories"
            value={formatNumber(totals.repos)}
            variant="surface"
            style={{
              background: "var(--or-surface)",
              color: "var(--or-ink)",
              border: "1px solid var(--or-border)",
            }}
          />
        </button>
        <button type="button" className="kpi-clickable" onClick={() => onNavigate("graph")}>
          <MetricCard
            label="Code Graphs"
            value={formatNumber(totals.graphs)}
            variant="surface"
            style={{
              background: "var(--or-surface)",
              color: "var(--or-ink)",
              border: "1px solid var(--or-border)",
            }}
          />
        </button>
        <button type="button" className="kpi-clickable" onClick={() => onNavigate("graph")}>
          <MetricCard
            label="Graph Nodes"
            value={formatNumber(totals.graph_nodes)}
            variant="surface"
            style={{
              background: "var(--or-surface)",
              color: "var(--or-ink)",
              border: "1px solid var(--or-border)",
            }}
          />
        </button>
        <button type="button" className="kpi-clickable" onClick={() => onNavigate("graph")}>
          <MetricCard
            label="Relation Evidence"
            value={formatNumber(totals.evidence)}
            variant="surface"
            style={{
              background: "var(--or-surface)",
              color: "var(--or-ink)",
              border: "1px solid var(--or-border)",
            }}
          />
        </button>
        <button type="button" className="kpi-clickable" onClick={() => onNavigate("ontologies")}>
          <MetricCard
            label="Ontologies"
            value={formatNumber(totals.ontologies)}
            variant="surface"
            style={{
              background: "var(--or-surface)",
              color: "var(--or-ink)",
              border: "1px solid var(--or-border)",
            }}
          />
        </button>
        <button type="button" className="kpi-clickable" onClick={() => onNavigate("schema")}>
          <MetricCard
            label="Last Poll / LLM Tokens"
            value={`${llmTokens} tok`}
            delta={latestRun ? formatTime(latestRun.finished_at ?? latestRun.started_at) : "No runs yet"}
            variant="surface"
            style={{
              background: "var(--or-surface)",
              color: "var(--or-ink)",
              border: "1px solid var(--or-border)",
            }}
          />
        </button>
      </div>

      <div className="grid-2" style={{ marginBottom: 18 }}>
        <Card
          variant="surface"
          style={{
            background: "var(--or-surface)",
            color: "var(--or-ink)",
            border: "1px solid var(--or-border)",
          }}
        >
          <h2 style={{ margin: "0 0 10px", fontSize: "1rem" }}>Quick Links</h2>
          <div className="quick-links">
            <button type="button" className="btn btn-primary" onClick={() => onNavigate("repos")}>
              Browse Repositories
            </button>
            <button type="button" className="btn" onClick={() => onNavigate("graph")}>
              Open Graph Explorer
            </button>
            <button type="button" className="btn" onClick={() => onNavigate("ontologies")}>
              Browse BFO Ontologies
            </button>
            <button type="button" className="btn" onClick={() => onNavigate("schema")}>
              Schema &amp; Cypher
            </button>
          </div>
        </Card>

        <Card
          variant="surface"
          style={{
            background: "var(--or-surface)",
            color: "var(--or-ink)",
            border: "1px solid var(--or-border)",
          }}
        >
          <h2 style={{ margin: "0 0 10px", fontSize: "1rem" }}>Endpoints &amp; Mode</h2>
          <dl className="kv-grid">
            <dt>Web UI</dt>
            <dd className="mono">http://127.0.0.1:8799</dd>
            <dt>Repograph MCP</dt>
            <dd className="mono">http://127.0.0.1:8797</dd>
            <dt>Ontology MCP</dt>
            <dd className="mono">http://127.0.0.1:8798</dd>
            <dt>Mode</dt>
            <dd>
              <span className="chip chip-info">Read-only</span>{" "}
              <span className="chip chip-success">0 LLM tokens</span>
            </dd>
          </dl>
        </Card>
      </div>

      <div className="grid-2" style={{ marginBottom: 18 }}>
        <MiniGraphPreview
          title="Inter-Repo Dependency Mini-Map"
          nodes={depPreview?.nodes ?? []}
          edges={depPreview?.edges ?? []}
          onClick={() => onNavigate("graph")}
        />
        <MiniGraphPreview
          title="BFO 4-Tier Ontology Mini-Map"
          nodes={ontPreview?.nodes ?? []}
          edges={ontPreview?.edges ?? []}
          tierColor
          onClick={() => onNavigate("ontologies")}
        />
      </div>

      <h2 style={{ margin: "0 0 10px", fontSize: "1.1rem" }}>Recent Poll Runs</h2>
      <div className="table-wrap" role="region" aria-label="Recent poll runs" tabIndex={0}>
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Started</th>
              <th scope="col">Mode</th>
              <th scope="col">Duration</th>
              <th scope="col">Discovered</th>
              <th scope="col">Changed</th>
              <th scope="col">Skipped</th>
              <th scope="col">Failed</th>
              <th scope="col">Graphs</th>
              <th scope="col">Ontologies</th>
              <th scope="col">LLM Tokens</th>
            </tr>
          </thead>
          <tbody>
            {loading && !status ? (
              <tr>
                <td colSpan={10} className="muted">
                  Loading poll runs...
                </td>
              </tr>
            ) : !status?.recent_runs?.length ? (
              <tr>
                <td colSpan={10} className="muted">
                  No poll runs recorded yet.
                </td>
              </tr>
            ) : (
              status.recent_runs.map((run) => (
                <tr key={run.id}>
                  <td className="mono">
                    <time dateTime={run.started_at}>{formatTime(run.started_at)}</time>
                  </td>
                  <td>
                    <span className="chip">{run.mode ?? "—"}</span>
                  </td>
                  <td className="mono">
                    {typeof run.duration_s === "number" ? `${run.duration_s.toFixed(1)}s` : "—"}
                  </td>
                  <td className="mono">{run.discovered ?? 0}</td>
                  <td className="mono">{run.changed ?? 0}</td>
                  <td className="mono">{run.skipped ?? 0}</td>
                  <td className="mono">{run.failed ?? 0}</td>
                  <td className="mono">{run.graphs_updated ?? 0}</td>
                  <td className="mono">{run.ontologies_synced ?? 0}</td>
                  <td className="mono">{run.llm_tokens_used ?? 0}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
