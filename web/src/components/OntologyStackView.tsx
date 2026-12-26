import { useMemo, useState } from "react";
import type { OntologySceneDocument, OntologySceneNode } from "../api";

interface OntologyStackViewProps {
  scene: OntologySceneDocument | null;
  loading: boolean;
  selectedNodeId: string | null;
  onSelectNode: (node: OntologySceneNode | null) => void;
  onDrillToGraph: (repoSlug: string) => void;
  onExportScene: () => void;
}

const TIER_COLORS: Record<1 | 2 | 3 | 4, string> = {
  1: "var(--or-accent)",
  2: "var(--or-info)",
  3: "var(--or-success)",
  4: "var(--or-warning)",
};

const TIER_LABELS: Record<1 | 2 | 3 | 4, string> = {
  1: "Tier 1 — Foundation",
  2: "Tier 2 — Middle",
  3: "Tier 3 — Domain & Bridge",
  4: "Tier 4 — Instances & Code Graphs",
};

export function OntologyStackView({
  scene,
  loading,
  selectedNodeId,
  onSelectNode,
  onDrillToGraph,
  onExportScene,
}: OntologyStackViewProps) {
  const [tilt, setTilt] = useState(54);
  const [rotZ, setRotZ] = useState(-14);
  const [spread, setSpread] = useState(96);
  const [zoom, setZoom] = useState(1);
  const [activeTier, setActiveTier] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const grouped = useMemo(() => {
    const map = new Map<1 | 2 | 3 | 4, OntologySceneNode[]>();
    ([1, 2, 3, 4] as const).forEach((t) => map.set(t, []));
    for (const n of scene?.nodes ?? []) {
      map.get(n.tier)?.push(n);
    }
    return map;
  }, [scene]);

  const edgeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of scene?.edges ?? []) {
      counts.set(e.source, (counts.get(e.source) ?? 0) + 1);
      counts.set(e.target, (counts.get(e.target) ?? 0) + 1);
    }
    return counts;
  }, [scene]);

  const handleNodeClick = (n: OntologySceneNode) => {
    onSelectNode(n);
  };

  const handleNodeDoubleClick = (n: OntologySceneNode) => {
    const slug = String(n.properties?.repoSlug || n.properties?.repoName || "");
    if (n.tier === 4 && slug) {
      onDrillToGraph(slug);
    }
  };

  if (loading && !scene) {
    return (
      <div className="panel muted" style={{ minHeight: 420, display: "grid", placeItems: "center" }}>
        Building BFO 4-tier scene (`scene-1.0.0`)...
      </div>
    );
  }

  if (!scene || scene.nodes.length === 0) {
    return (
      <div className="panel muted" style={{ minHeight: 320, display: "grid", placeItems: "center" }}>
        No ontology scene nodes match the current filters.
      </div>
    );
  }

  const visibleTiers = ([1, 2, 3, 4] as const).filter(
    (t) => activeTier === null || activeTier === t,
  );

  return (
    <div className={`ogv-frame${isFullscreen ? " graph-frame-maximized" : ""}`}>
      <div className="graph-toolbar" role="toolbar" aria-label="3D ontology stack controls">
        <div className="graph-pill-group" role="group" aria-label="Focus tier">
          <button
            type="button"
            className={`graph-pill${activeTier === null ? " active" : ""}`}
            onClick={() => setActiveTier(null)}
          >
            All Tiers
          </button>
          {([1, 2, 3, 4] as const).map((t) => (
            <button
              key={t}
              type="button"
              className={`graph-pill${activeTier === t ? " active" : ""}`}
              onClick={() => setActiveTier(t)}
            >
              T{t} ({grouped.get(t)?.length ?? 0})
            </button>
          ))}
        </div>

        <div className="graph-toolbar-group">
          <label className="ogv-slider-label">
            Tilt
            <input
              type="range"
              min={0}
              max={68}
              value={tilt}
              onChange={(e) => setTilt(Number(e.target.value))}
            />
          </label>
          <label className="ogv-slider-label">
            Orbit
            <input
              type="range"
              min={-45}
              max={45}
              value={rotZ}
              onChange={(e) => setRotZ(Number(e.target.value))}
            />
          </label>
          <label className="ogv-slider-label">
            Spread
            <input
              type="range"
              min={44}
              max={150}
              value={spread}
              onChange={(e) => setSpread(Number(e.target.value))}
            />
          </label>
          <div className="graph-pill-group">
            <button type="button" className="graph-pill" onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.12).toFixed(2)))}>
              −
            </button>
            <button type="button" className="graph-pill mono" onClick={() => { setTilt(54); setRotZ(-14); setSpread(96); setZoom(1); }}>
              {Math.round(zoom * 100)}%
            </button>
            <button type="button" className="graph-pill" onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.12).toFixed(2)))}>
              +
            </button>
          </div>
          <button type="button" className="btn btn-sm" onClick={onExportScene} title="Download scene-1.0.0.json for ontology-graph-visualizer">
            Export OGV JSON
          </button>
          <button
            type="button"
            className={`btn btn-sm${isFullscreen ? " btn-primary" : ""}`}
            onClick={() => setIsFullscreen((v) => !v)}
          >
            {isFullscreen ? "Exit ✕" : "□ Expand"}
          </button>
        </div>
      </div>

      <div className="ogv-stage-wrap">
        <div className="ogv-viewport">
          <div
            className="ogv-stack"
            style={{
              transform: `scale(${zoom}) rotateX(${tilt}deg) rotateZ(${rotZ}deg)`,
            }}
          >
            {visibleTiers.map((t, idx) => {
              const items = grouped.get(t) ?? [];
              const zOffset = (visibleTiers.length - 1 - idx) * spread - ((visibleTiers.length - 1) * spread) / 2;
              const color = TIER_COLORS[t];
              return (
                <div
                  key={t}
                  className="ogv-plate"
                  style={{
                    borderColor: color,
                    transform: `translateZ(${zOffset}px)`,
                  }}
                >
                  <div className="ogv-plate-header" style={{ color }}>
                    <span>{TIER_LABELS[t]}</span>
                    <span className="mono">{items.length} nodes</span>
                  </div>
                  <div className="ogv-plate-nodes">
                    {items.slice(0, t === 4 ? 36 : 28).map((n) => {
                      const isSel = selectedNodeId === n.id;
                      const isCode = Boolean(n.properties?.isCodeGraph);
                      const slug = String(n.properties?.repoSlug || n.properties?.repoName || "");
                      const deg = edgeCounts.get(n.id) ?? 0;
                      return (
                        <button
                          key={n.id}
                          type="button"
                          className={`ogv-node${isSel ? " selected" : ""}${isCode ? " code-node" : ""}`}
                          style={{ borderColor: isSel ? "var(--or-focus)" : color }}
                          onClick={() => handleNodeClick(n)}
                          onDoubleClick={() => handleNodeDoubleClick(n)}
                          title={
                            t === 4 && slug
                              ? `${n.label} — click to inspect, double-click to drill into Graph Explorer (${slug})`
                              : `${n.label} (${deg} edges)`
                          }
                        >
                          <span className="ogv-node-label">{n.label}</span>
                          {t === 4 && slug ? (
                            <span className="ogv-node-drill">↗</span>
                          ) : null}
                        </button>
                      );
                    })}
                    {items.length > (t === 4 ? 36 : 28) ? (
                      <span className="muted mono" style={{ fontSize: "0.7rem", alignSelf: "center" }}>
                        +{items.length - (t === 4 ? 36 : 28)} more
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Built-in Stack Mini-Map */}
        <div className="graph-minimap" role="region" aria-label="Ontology stack mini-map">
          <div className="graph-minimap-label">
            <span>STACK MAP</span>
            <span className="mono">{scene.nodes.length}n/{scene.edges.length}e</span>
          </div>
          <div className="ogv-minimap-body">
            {([1, 2, 3, 4] as const).map((t) => {
              const items = grouped.get(t) ?? [];
              const active = activeTier === null || activeTier === t;
              return (
                <button
                  key={`mm-t-${t}`}
                  type="button"
                  className={`ogv-minimap-tier${active ? " active" : ""}`}
                  style={{ borderColor: TIER_COLORS[t] }}
                  onClick={() => setActiveTier((prev) => (prev === t ? null : t))}
                  title={`Focus ${TIER_LABELS[t]}`}
                >
                  <span className="mono" style={{ color: TIER_COLORS[t], fontWeight: 700 }}>
                    T{t}
                  </span>
                  <div className="ogv-minimap-dots">
                    {items.slice(0, 18).map((n) => (
                      <span
                        key={`mm-d-${n.id}`}
                        className="ogv-minimap-dot"
                        style={{
                          background: selectedNodeId === n.id ? "var(--or-focus)" : TIER_COLORS[t],
                        }}
                      />
                    ))}
                  </div>
                  <span className="mono muted">{items.length}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="graph-footer">
        <span className="graph-kbd-hints">
          Compatible with <code>ontology-graph-visualizer</code> <strong>scene-1.0.0</strong> • Double-click any Tier-4 node to drill into Graph Explorer
        </span>
        <span className="mono">
          {scene.graphs.length} plates • {scene.nodes.length} nodes • {scene.edges.length} edges
        </span>
      </div>
    </div>
  );
}
