import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GraphEdgeData, GraphNodeData } from "../api";
import type { GraphLayoutId } from "../urlState";

export type { GraphLayoutId };

interface SimNode {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  fx: number | null;
  fy: number | null;
}

interface ClusterHull {
  key: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

export type GraphSizeMode = "normal" | "large" | "browser" | "fullscreen";

export interface InteractiveGraphProps {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  layout: GraphLayoutId;
  onLayoutChange: (layout: GraphLayoutId) => void;
  selectedNodeId?: string | null;
  selectedEdgeIndex?: number | null;
  onSelectNode?: (node: GraphNodeData | null) => void;
  onSelectEdge?: (edge: GraphEdgeData | null, index: number | null) => void;
  onNodeDoubleClick?: (node: GraphNodeData) => void;
  height?: number;
  ariaLabel?: string;
  clusterMode?: "auto" | "tier" | "community" | "file" | "kind";
  loading?: boolean;
  emptyMessage?: string;
}

const WIDTH = 960;
const HEIGHT = 560;
const MM_W = 196;
const MM_H = 114;
const LAYOUT_OPTIONS: Array<{ id: GraphLayoutId; label: string }> = [
  { id: "force", label: "Force" },
  { id: "tree-td", label: "Tree ↓" },
  { id: "tree-lr", label: "Tree →" },
  { id: "radial", label: "Radial" },
  { id: "smart", label: "Smart Clusters" },
];

const PALETTE_VARS = [
  "var(--or-accent)",
  "var(--or-info)",
  "var(--or-success)",
  "var(--or-warning)",
  "var(--or-danger)",
];

const TIER_ORDER: Record<string, number> = {
  "1": 0,
  "2": 1,
  "3": 2,
  "4": 3,
  bridge: 4,
  meta: 5,
};

function tierRank(val: string | number | null | undefined): number {
  if (val === null || val === undefined || val === "") return 99;
  const s = String(val).toLowerCase();
  return TIER_ORDER[s] ?? (Number.isFinite(Number(s)) ? Number(s) : 50);
}

function hashColor(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) {
    h = (h * 31 + key.charCodeAt(i)) | 0;
  }
  return PALETTE_VARS[Math.abs(h) % PALETTE_VARS.length]!;
}

function nodeGroupKey(n: GraphNodeData, mode: InteractiveGraphProps["clusterMode"]): string {
  if (n.group) return n.group;
  if (mode === "tier" || (mode === "auto" && n.tier !== undefined && n.tier !== null && n.tier !== "")) {
    return n.tier !== undefined && n.tier !== null && n.tier !== "" ? `Tier ${String(n.tier)}` : "Other";
  }
  if (mode === "community" || (mode === "auto" && n.community !== undefined && n.community !== null && n.community !== "")) {
    return n.community !== undefined && n.community !== null && n.community !== "" ? `Community ${String(n.community)}` : "Unclustered";
  }
  if (mode === "file" || (mode === "auto" && n.file_path)) {
    const p = (n.file_path || "").replace(/\\/g, "/");
    const parts = p.split("/").filter(Boolean);
    if (parts.length >= 2) return parts.slice(0, Math.min(2, parts.length - 1)).join("/");
    if (parts.length === 1) return parts[0]!;
  }
  return n.kind || n.tool || "General";
}

function nodeColor(n: GraphNodeData, clusterMode: InteractiveGraphProps["clusterMode"]): string {
  if (n.tier !== undefined && n.tier !== null && n.tier !== "") {
    const t = String(n.tier).toLowerCase();
    if (t === "1") return "var(--or-accent)";
    if (t === "2") return "var(--or-info)";
    if (t === "3") return "var(--or-success)";
    if (t === "4") return "var(--or-warning)";
    if (t === "bridge" || t === "meta") return "var(--or-danger)";
  }
  if (n.publication_status === "unpublished") return "var(--or-warning)";
  return hashColor(nodeGroupKey(n, clusterMode));
}

function computeDegree(nodes: GraphNodeData[], edges: GraphEdgeData[]): Map<string, number> {
  const deg = new Map<string, number>();
  for (const n of nodes) deg.set(n.id, 0);
  for (const e of edges) {
    deg.set(e.source, (deg.get(e.source) ?? 0) + 1);
    deg.set(e.target, (deg.get(e.target) ?? 0) + 1);
  }
  return deg;
}

function computeLayeredPositions(
  nodes: GraphNodeData[],
  edges: GraphEdgeData[],
  orientation: "td" | "lr",
): Map<string, { x: number; y: number }> {
  const pos = new Map<string, { x: number; y: number }>();
  if (nodes.length === 0) return pos;

  const idSet = new Set(nodes.map((n) => n.id));
  const hasTier = nodes.some((n) => n.tier !== undefined && n.tier !== null && n.tier !== "");

  const layerMap = new Map<string, number>();
  if (hasTier) {
    const rawRanks = Array.from(new Set(nodes.map((n) => tierRank(n.tier)))).sort((a, b) => a - b);
    const rankIndex = new Map(rawRanks.map((r, i) => [r, i]));
    for (const n of nodes) {
      layerMap.set(n.id, rankIndex.get(tierRank(n.tier)) ?? 0);
    }
  } else {
    const out = new Map<string, string[]>();
    const inDeg = new Map<string, number>();
    for (const n of nodes) {
      out.set(n.id, []);
      inDeg.set(n.id, 0);
    }
    for (const e of edges) {
      if (!idSet.has(e.source) || !idSet.has(e.target) || e.source === e.target) continue;
      out.get(e.source)!.push(e.target);
      inDeg.set(e.target, (inDeg.get(e.target) ?? 0) + 1);
    }
    const queue: string[] = [];
    for (const n of nodes) {
      if ((inDeg.get(n.id) ?? 0) === 0) {
        layerMap.set(n.id, 0);
        queue.push(n.id);
      }
    }
    let head = 0;
    const visited = new Set<string>(queue);
    while (head < queue.length) {
      const u = queue[head++]!;
      const lu = layerMap.get(u) ?? 0;
      for (const v of out.get(u) ?? []) {
        const nextL = Math.max(layerMap.get(v) ?? 0, lu + 1);
        if (nextL <= 12) layerMap.set(v, nextL);
        if (!visited.has(v)) {
          visited.add(v);
          queue.push(v);
        }
      }
    }
    for (const n of nodes) {
      if (!layerMap.has(n.id)) layerMap.set(n.id, 0);
    }
  }

  const layers = new Map<number, GraphNodeData[]>();
  for (const n of nodes) {
    const l = layerMap.get(n.id) ?? 0;
    if (!layers.has(l)) layers.set(l, []);
    layers.get(l)!.push(n);
  }
  const layerKeys = Array.from(layers.keys()).sort((a, b) => a - b);
  for (const k of layerKeys) {
    layers.get(k)!.sort((a, b) => a.label.localeCompare(b.label));
  }

  // One barycenter sweep to reduce crossings
  const orderIndex = new Map<string, number>();
  for (const k of layerKeys) {
    layers.get(k)!.forEach((n, i) => orderIndex.set(n.id, i));
  }
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n.id, []);
  for (const e of edges) {
    if (idSet.has(e.source) && idSet.has(e.target)) {
      adj.get(e.source)!.push(e.target);
      adj.get(e.target)!.push(e.source);
    }
  }
  for (let i = 1; i < layerKeys.length; i++) {
    const group = layers.get(layerKeys[i]!)!;
    const prevLayer = layerKeys[i - 1]!;
    group.sort((a, b) => {
      const aNbrs = (adj.get(a.id) ?? []).filter((id) => layerMap.get(id) === prevLayer);
      const bNbrs = (adj.get(b.id) ?? []).filter((id) => layerMap.get(id) === prevLayer);
      const aAvg = aNbrs.length ? aNbrs.reduce((s, id) => s + (orderIndex.get(id) ?? 0), 0) / aNbrs.length : orderIndex.get(a.id) ?? 0;
      const bAvg = bNbrs.length ? bNbrs.reduce((s, id) => s + (orderIndex.get(id) ?? 0), 0) / bNbrs.length : orderIndex.get(b.id) ?? 0;
      return aAvg - bAvg || a.label.localeCompare(b.label);
    });
    group.forEach((n, idx) => orderIndex.set(n.id, idx));
  }

  const maxPerLayer = Math.max(1, ...Array.from(layers.values()).map((g) => g.length));
  const primarySpan = orientation === "td" ? Math.max(HEIGHT - 120, layerKeys.length * 105) : Math.max(WIDTH - 140, layerKeys.length * 165);
  const secondarySpan = orientation === "td" ? Math.max(WIDTH - 120, maxPerLayer * 86) : Math.max(HEIGHT - 100, maxPerLayer * 52);

  layerKeys.forEach((lk, li) => {
    const group = layers.get(lk)!;
    const primaryCoord =
      layerKeys.length === 1
        ? (orientation === "td" ? HEIGHT / 2 : WIDTH / 2)
        : 60 + (li * primarySpan) / (layerKeys.length - 1);

    group.forEach((n, ni) => {
      const secCoord =
        group.length === 1
          ? (orientation === "td" ? WIDTH / 2 : HEIGHT / 2)
          : 60 + (ni * secondarySpan) / (group.length - 1);
      pos.set(n.id, orientation === "td" ? { x: secCoord, y: primaryCoord } : { x: primaryCoord, y: secCoord });
    });
  });

  return pos;
}

function computeRadialPositions(nodes: GraphNodeData[], edges: GraphEdgeData[]): Map<string, { x: number; y: number }> {
  const pos = new Map<string, { x: number; y: number }>();
  if (nodes.length === 0) return pos;
  const cx = WIDTH / 2;
  const cy = HEIGHT / 2;
  if (nodes.length === 1) {
    pos.set(nodes[0]!.id, { x: cx, y: cy });
    return pos;
  }

  const hasTier = nodes.some((n) => n.tier !== undefined && n.tier !== null && n.tier !== "");
  const deg = computeDegree(nodes, edges);

  const rings = new Map<number, GraphNodeData[]>();
  if (hasTier) {
    for (const n of nodes) {
      const r = tierRank(n.tier);
      if (!rings.has(r)) rings.set(r, []);
      rings.get(r)!.push(n);
    }
  } else {
    const sorted = [...nodes].sort((a, b) => (deg.get(b.id) ?? 0) - (deg.get(a.id) ?? 0) || a.label.localeCompare(b.label));
    if (sorted.length <= 16) {
      rings.set(0, [sorted[0]!]);
      rings.set(1, sorted.slice(1));
    } else {
      rings.set(0, sorted.slice(0, 1));
      rings.set(1, sorted.slice(1, Math.min(12, Math.ceil(sorted.length * 0.25))));
      rings.set(2, sorted.slice(Math.min(12, Math.ceil(sorted.length * 0.25)), Math.ceil(sorted.length * 0.6)));
      rings.set(3, sorted.slice(Math.ceil(sorted.length * 0.6)));
    }
  }

  const ringKeys = Array.from(rings.keys()).sort((a, b) => a - b);
  ringKeys.forEach((rk, ri) => {
    const group = rings.get(rk)!;
    if (ri === 0 && group.length === 1) {
      pos.set(group[0]!.id, { x: cx, y: cy });
      return;
    }
    const baseR = ringKeys.length === 1 ? 190 : 82 + ri * 92;
    const radius = Math.max(baseR, (group.length * 46) / (2 * Math.PI));
    group.forEach((n, idx) => {
      const angle = (2 * Math.PI * idx) / group.length - Math.PI / 2;
      pos.set(n.id, {
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius * 0.86,
      });
    });
  });

  return pos;
}

function computeSmartClusterPositions(
  nodes: GraphNodeData[],
  clusterMode: InteractiveGraphProps["clusterMode"],
): { pos: Map<string, { x: number; y: number }>; hulls: ClusterHull[] } {
  const pos = new Map<string, { x: number; y: number }>();
  const hulls: ClusterHull[] = [];
  if (nodes.length === 0) return { pos, hulls };

  const groups = new Map<string, GraphNodeData[]>();
  for (const n of nodes) {
    const key = nodeGroupKey(n, clusterMode);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(n);
  }

  const isTierMode = nodes.some((n) => n.tier !== undefined && n.tier !== null && n.tier !== "");
  const keys = Array.from(groups.keys()).sort((a, b) => {
    if (isTierMode) {
      const ra = tierRank(a.replace(/^Tier\s+/i, ""));
      const rb = tierRank(b.replace(/^Tier\s+/i, ""));
      if (ra !== rb) return ra - rb;
    }
    return groups.get(b)!.length - groups.get(a)!.length || a.localeCompare(b);
  });

  const cols = isTierMode && keys.length <= 6 ? keys.length : Math.max(1, Math.ceil(Math.sqrt(keys.length * 1.4)));
  const gapX = 28;
  const gapY = 34;
  const padX = 28;
  const padY = 34;
  const cellW = 78;
  const cellH = 44;

  const boxes = keys.map((key) => {
    const items = groups.get(key)!.sort((a, b) => a.label.localeCompare(b.label));
    const innerCols = isTierMode ? Math.max(1, Math.min(2, items.length)) : Math.max(1, Math.ceil(Math.sqrt(items.length)));
    const innerRows = Math.max(1, Math.ceil(items.length / innerCols));
    return {
      key,
      items,
      innerCols,
      w: innerCols * cellW + padX * 2,
      h: innerRows * cellH + padY * 2 + 12,
    };
  });

  const rows: Array<typeof boxes> = [];
  for (let i = 0; i < boxes.length; i += cols) {
    rows.push(boxes.slice(i, i + cols));
  }

  let curY = 40;
  for (const row of rows) {
    const rowH = Math.max(...row.map((b) => b.h));
    let curX = 40;
    for (const b of row) {
      hulls.push({
        key: b.key,
        label: `${b.key} (${b.items.length})`,
        x: curX,
        y: curY,
        w: b.w,
        h: rowH,
        color: hashColor(b.key),
      });
      b.items.forEach((n, idx) => {
        const c = idx % b.innerCols;
        const r = Math.floor(idx / b.innerCols);
        pos.set(n.id, {
          x: curX + padX + c * cellW + cellW / 2,
          y: curY + padY + 12 + r * cellH + cellH / 2,
        });
      });
      curX += b.w + gapX;
    }
    curY += rowH + gapY;
  }

  return { pos, hulls };
}

function seedForcePositions(nodes: GraphNodeData[]): Map<string, { x: number; y: number }> {
  const pos = new Map<string, { x: number; y: number }>();
  const cx = WIDTH / 2;
  const cy = HEIGHT / 2;
  const count = nodes.length;
  if (count === 0) return pos;
  const rBase = Math.min(240, 80 + Math.sqrt(count) * 28);
  nodes.forEach((n, i) => {
    const angle = (2 * Math.PI * i) / count;
    const r = rBase * (0.45 + 0.55 * ((i % 3) / 2 || 0.7));
    pos.set(n.id, {
      x: cx + Math.cos(angle) * r,
      y: cy + Math.sin(angle) * r,
    });
  });
  return pos;
}

function stepForce(
  simNodes: SimNode[],
  edges: GraphEdgeData[],
  alpha: number,
): number {
  const idxMap = new Map<string, SimNode>();
  for (const s of simNodes) idxMap.set(s.id, s);

  const n = simNodes.length;
  const kRepulse = n > 120 ? 1800 : 2800;
  const springLen = n > 120 ? 68 : 92;
  const kSpring = 0.045;
  const kCenter = 0.012;
  const damping = 0.76;
  const cx = WIDTH / 2;
  const cy = HEIGHT / 2;

  // Pairwise repulsion (skip beyond distance cutoff for performance)
  for (let i = 0; i < n; i++) {
    const a = simNodes[i]!;
    for (let j = i + 1; j < n; j++) {
      const b = simNodes[j]!;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      const distSq = dx * dx + dy * dy + 0.01;
      if (distSq > 260000) continue;
      const dist = Math.sqrt(distSq);
      const force = (kRepulse * alpha) / distSq;
      dx = (dx / dist) * force;
      dy = (dy / dist) * force;
      if (a.fx === null) {
        a.vx -= dx;
        a.vy -= dy;
      }
      if (b.fx === null) {
        b.vx += dx;
        b.vy += dy;
      }
    }
  }

  // Edge springs
  for (const e of edges) {
    const a = idxMap.get(e.source);
    const b = idxMap.get(e.target);
    if (!a || !b || a === b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
    const delta = (dist - springLen) * kSpring * alpha;
    const fx = (dx / dist) * delta;
    const fy = (dy / dist) * delta;
    if (a.fx === null) {
      a.vx += fx;
      a.vy += fy;
    }
    if (b.fx === null) {
      b.vx -= fx;
      b.vy -= fy;
    }
  }

  // Center gravity + integrate
  let totalMotion = 0;
  for (const s of simNodes) {
    if (s.fx !== null && s.fy !== null) {
      s.x = s.fx;
      s.y = s.fy;
      s.vx = 0;
      s.vy = 0;
      continue;
    }
    s.vx += (cx - s.x) * kCenter * alpha;
    s.vy += (cy - s.y) * kCenter * alpha;
    s.vx *= damping;
    s.vy *= damping;
    // Clamp velocity to avoid explosions
    const maxV = 22;
    s.vx = Math.max(-maxV, Math.min(maxV, s.vx));
    s.vy = Math.max(-maxV, Math.min(maxV, s.vy));
    s.x += s.vx;
    s.y += s.vy;
    totalMotion += Math.abs(s.vx) + Math.abs(s.vy);
  }
  return totalMotion / Math.max(1, n);
}

export function InteractiveGraph({
  nodes,
  edges,
  layout,
  onLayoutChange,
  selectedNodeId = null,
  selectedEdgeIndex = null,
  onSelectNode,
  onSelectEdge,
  onNodeDoubleClick,
  height = 540,
  ariaLabel = "Interactive graph visualization",
  clusterMode = "auto",
  loading = false,
  emptyMessage = "No nodes to display.",
}: InteractiveGraphProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const simRef = useRef<Map<string, SimNode>>(new Map());
  const rafRef = useRef<number | null>(null);
  const alphaRef = useRef(0);

  const [positions, setPositions] = useState<Map<string, { x: number; y: number }>>(() => new Map());
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(() => new Set());
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeIdx, setHoveredEdgeIdx] = useState<number | null>(null);
  const [viewport, setViewport] = useState({ x: 0, y: 0, scale: 1 });
  const [resetTick, setResetTick] = useState(0);
  const [sizeMode, setSizeMode] = useState<GraphSizeMode>("normal");
  const [showMinimap, setShowMinimap] = useState(true);
  const minimapRef = useRef<SVGSVGElement | null>(null);
  const minimapDragRef = useRef(false);

  const isLarge = sizeMode === "large";
  const isMaximized = sizeMode === "browser";
  const isOsFullscreen = sizeMode === "fullscreen";

  // Sync OS fullscreen state + Escape to return to normal from any enlarged mode
  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement && document.fullscreenElement === frameRef.current);
      setSizeMode((prev) => {
        if (active) return "fullscreen";
        return prev === "fullscreen" ? "normal" : prev;
      });
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.fullscreenElement) {
        // Browser exits native fullscreen automatically on Esc; mirror state safely
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (sizeMode === "large" && (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT")) {
        return;
      }
      if (sizeMode !== "normal") {
        setSizeMode("normal");
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [sizeMode]);

  // Prevent background scroll when maximized in browser viewport
  useEffect(() => {
    if (!isMaximized) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isMaximized]);

  const applySizeMode = (next: GraphSizeMode) => {
    const el = frameRef.current;
    if (next === "fullscreen") {
      if (!el) return;
      if (document.fullscreenElement === el) {
        document.exitFullscreen?.().catch(() => {});
        setSizeMode("normal");
      } else {
        el.requestFullscreen?.()
          .then(() => setSizeMode("fullscreen"))
          .catch(() => {
            // Fallback to full-browser overlay if Fullscreen API is blocked
            setSizeMode("browser");
          });
      }
      return;
    }
    if (document.fullscreenElement === el) {
      document.exitFullscreen?.().catch(() => {});
    }
    // Clicking active enlarged mode returns to normal
    setSizeMode((prev) => (prev === next && next !== "normal" ? "normal" : next));
  };

  const dragRef = useRef<
    | { kind: "pan"; startX: number; startY: number; origX: number; origY: number; moved: boolean }
    | { kind: "node"; id: string; startX: number; startY: number; origX: number; origY: number; moved: boolean }
    | null
  >(null);

  const degrees = useMemo(() => computeDegree(nodes, edges), [nodes, edges]);

  const smartData = useMemo(
    () => (layout === "smart" ? computeSmartClusterPositions(nodes, clusterMode) : null),
    [layout, nodes, clusterMode],
  );

  const fitToBounds = useCallback((posMap: Map<string, { x: number; y: number }>, hulls?: ClusterHull[]) => {
    if (posMap.size === 0) {
      setViewport({ x: 0, y: 0, scale: 1 });
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of posMap.values()) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    if (hulls) {
      for (const h of hulls) {
        if (h.x < minX) minX = h.x;
        if (h.x + h.w > maxX) maxX = h.x + h.w;
        if (h.y < minY) minY = h.y;
        if (h.y + h.h > maxY) maxY = h.y + h.h;
      }
    }
    const pad = 52;
    const bw = Math.max(120, maxX - minX + pad * 2);
    const bh = Math.max(120, maxY - minY + pad * 2);
    const scale = Math.max(0.25, Math.min(2.2, Math.min(WIDTH / bw, HEIGHT / bh)));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    setViewport({
      scale,
      x: WIDTH / 2 - cx * scale,
      y: HEIGHT / 2 - cy * scale,
    });
  }, []);

  const syncPositionsFromSim = useCallback(() => {
    const next = new Map<string, { x: number; y: number }>();
    for (const [id, s] of simRef.current.entries()) {
      next.set(id, { x: s.x, y: s.y });
    }
    setPositions(next);
    return next;
  }, []);

  // Recompute layout when nodes, edges, layout, clusterMode, or resetTick change
  useEffect(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (nodes.length === 0) {
      simRef.current.clear();
      setPositions(new Map());
      setViewport({ x: 0, y: 0, scale: 1 });
      return;
    }

    let initial: Map<string, { x: number; y: number }>;
    let hulls: ClusterHull[] | undefined;

    if (layout === "tree-td") {
      initial = computeLayeredPositions(nodes, edges, "td");
    } else if (layout === "tree-lr") {
      initial = computeLayeredPositions(nodes, edges, "lr");
    } else if (layout === "radial") {
      initial = computeRadialPositions(nodes, edges);
    } else if (layout === "smart") {
      const sd = smartData ?? computeSmartClusterPositions(nodes, clusterMode);
      initial = sd.pos;
      hulls = sd.hulls;
    } else {
      initial = seedForcePositions(nodes);
    }

    const prevMap = simRef.current;
    const nextSim = new Map<string, SimNode>();
    for (const n of nodes) {
      const prev = prevMap.get(n.id);
      const seeded = initial.get(n.id) ?? { x: WIDTH / 2, y: HEIGHT / 2 };
      const keepPin = resetTick === 0 && prev && prev.fx !== null && prev.fy !== null;
      nextSim.set(n.id, {
        id: n.id,
        x: keepPin ? prev.fx! : seeded.x,
        y: keepPin ? prev.fy! : seeded.y,
        vx: 0,
        vy: 0,
        fx: keepPin ? prev.fx : null,
        fy: keepPin ? prev.fy : null,
      });
    }
    simRef.current = nextSim;

    if (layout !== "force") {
      const snap = syncPositionsFromSim();
      fitToBounds(snap, hulls);
      return;
    }

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const simNodes = Array.from(nextSim.values());
    if (prefersReduced) {
      let a = 1;
      for (let i = 0; i < 90; i++) {
        stepForce(simNodes, edges, a);
        a *= 0.96;
      }
      const snap = syncPositionsFromSim();
      fitToBounds(snap);
      return;
    }

    // Warm start slightly so frame 1 is legible
    alphaRef.current = 1;
    for (let i = 0; i < 18; i++) {
      stepForce(simNodes, edges, alphaRef.current);
      alphaRef.current *= 0.975;
    }
    const snap = syncPositionsFromSim();
    fitToBounds(snap);

    let frames = 0;
    const tick = () => {
      frames += 1;
      const alpha = alphaRef.current;
      const motion = stepForce(Array.from(simRef.current.values()), edges, alpha);
      alphaRef.current *= 0.97;
      syncPositionsFromSim();
      if (alphaRef.current > 0.03 && motion > 0.12 && frames < 180) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, edges, layout, clusterMode, resetTick]);

  // Helper: convert client pointer to SVG viewBox coordinates
  const clientToSvg = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: clientX, y: clientY };
    const rect = svg.getBoundingClientRect();
    const scaleX = WIDTH / Math.max(1, rect.width);
    const scaleY = HEIGHT / Math.max(1, rect.height);
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  }, []);

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const pt = clientToSvg(e.clientX, e.clientY);
    const factor = e.deltaY < 0 ? 1.14 : 0.88;
    setViewport((prev) => {
      const nextScale = Math.max(0.2, Math.min(4, prev.scale * factor));
      const worldX = (pt.x - prev.x) / prev.scale;
      const worldY = (pt.y - prev.y) / prev.scale;
      return {
        scale: nextScale,
        x: pt.x - worldX * nextScale,
        y: pt.y - worldY * nextScale,
      };
    });
  };

  const handleBgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const pt = clientToSvg(e.clientX, e.clientY);
    dragRef.current = {
      kind: "pan",
      startX: pt.x,
      startY: pt.y,
      origX: viewport.x,
      origY: viewport.y,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleNodePointerDown = (e: React.PointerEvent<SVGGElement>, node: GraphNodeData) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const pt = clientToSvg(e.clientX, e.clientY);
    const sim = simRef.current.get(node.id);
    const curX = sim?.x ?? WIDTH / 2;
    const curY = sim?.y ?? HEIGHT / 2;
    dragRef.current = {
      kind: "node",
      id: node.id,
      startX: pt.x,
      startY: pt.y,
      origX: curX,
      origY: curY,
      moved: false,
    };
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const pt = clientToSvg(e.clientX, e.clientY);
    const dx = pt.x - drag.startX;
    const dy = pt.y - drag.startY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;

    if (drag.kind === "pan") {
      setViewport((prev) => ({ ...prev, x: drag.origX + dx, y: drag.origY + dy }));
      return;
    }

    const sim = simRef.current.get(drag.id);
    if (!sim) return;
    const nx = drag.origX + dx / viewport.scale;
    const ny = drag.origY + dy / viewport.scale;
    sim.x = nx;
    sim.y = ny;
    sim.fx = nx;
    sim.fy = ny;
    sim.vx = 0;
    sim.vy = 0;
    setPinnedIds((prev) => {
      if (prev.has(drag.id)) return prev;
      const next = new Set(prev);
      next.add(drag.id);
      return next;
    });
    setPositions((prev) => {
      const next = new Map(prev);
      next.set(drag.id, { x: nx, y: ny });
      return next;
    });
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if not captured
    }
    if (!drag) return;
    if (!drag.moved) {
      if (drag.kind === "pan") {
        onSelectNode?.(null);
        onSelectEdge?.(null, null);
      } else {
        const node = nodes.find((n) => n.id === drag.id) ?? null;
        onSelectEdge?.(null, null);
        onSelectNode?.(node);
      }
    }
  };

  const handleNodeDoubleClick = (e: React.MouseEvent<SVGGElement>, node: GraphNodeData) => {
    e.stopPropagation();
    const sim = simRef.current.get(node.id);
    if (sim && (sim.fx !== null || sim.fy !== null)) {
      sim.fx = null;
      sim.fy = null;
      setPinnedIds((prev) => {
        const next = new Set(prev);
        next.delete(node.id);
        return next;
      });
    }
    onNodeDoubleClick?.(node);
  };

  const handleUnpinAll = () => {
    for (const s of simRef.current.values()) {
      s.fx = null;
      s.fy = null;
    }
    setPinnedIds(new Set());
    if (layout === "force") {
      setResetTick((t) => t + 1);
    }
  };

  const handleResetLayout = () => {
    for (const s of simRef.current.values()) {
      s.fx = null;
      s.fy = null;
    }
    setPinnedIds(new Set());
    setResetTick((t) => t + 1);
  };

  const handleZoomStep = (factor: number) => {
    setViewport((prev) => {
      const nextScale = Math.max(0.2, Math.min(4, prev.scale * factor));
      const worldX = (WIDTH / 2 - prev.x) / prev.scale;
      const worldY = (HEIGHT / 2 - prev.y) / prev.scale;
      return {
        scale: nextScale,
        x: WIDTH / 2 - worldX * nextScale,
        y: HEIGHT / 2 - worldY * nextScale,
      };
    });
  };

  // Focus set for neighbor highlighting on hover or selection
  const activeNodeId = hoveredNodeId ?? selectedNodeId;
  const neighborSet = useMemo(() => {
    if (!activeNodeId) return null;
    const set = new Set<string>([activeNodeId]);
    for (const e of edges) {
      if (e.source === activeNodeId) set.add(e.target);
      if (e.target === activeNodeId) set.add(e.source);
    }
    return set;
  }, [activeNodeId, edges]);

  const activeEdge = useMemo(() => {
    if (hoveredEdgeIdx !== null && edges[hoveredEdgeIdx]) return edges[hoveredEdgeIdx]!;
    if (selectedEdgeIndex !== null && edges[selectedEdgeIndex]) return edges[selectedEdgeIndex]!;
    return null;
  }, [hoveredEdgeIdx, selectedEdgeIndex, edges]);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  // Mini-map world projection bounds fitted to all positioned nodes (+ cluster hulls)
  const minimapProj = useMemo(() => {
    if (positions.size === 0) return null;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of positions.values()) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    if (layout === "smart" && smartData) {
      for (const h of smartData.hulls) {
        if (h.x < minX) minX = h.x;
        if (h.x + h.w > maxX) maxX = h.x + h.w;
        if (h.y < minY) minY = h.y;
        if (h.y + h.h > maxY) maxY = h.y + h.h;
      }
    }
    const pad = 44;
    const bw = Math.max(120, maxX - minX + pad * 2);
    const bh = Math.max(90, maxY - minY + pad * 2);
    const scale = Math.min(MM_W / bw, MM_H / bh);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const toMmX = (wx: number) => (wx - cx) * scale + MM_W / 2;
    const toMmY = (wy: number) => (wy - cy) * scale + MM_H / 2;
    const toWorld = (mx: number, my: number) => ({
      x: (mx - MM_W / 2) / scale + cx,
      y: (my - MM_H / 2) / scale + cy,
    });
    // Current main canvas viewport rectangle in world coordinates
    const vx0 = (0 - viewport.x) / viewport.scale;
    const vy0 = (0 - viewport.y) / viewport.scale;
    const vw = WIDTH / viewport.scale;
    const vh = HEIGHT / viewport.scale;
    return {
      scale,
      toMmX,
      toMmY,
      toWorld,
      rect: {
        x: toMmX(vx0),
        y: toMmY(vy0),
        w: vw * scale,
        h: vh * scale,
      },
    };
  }, [positions, layout, smartData, viewport]);

  const panToMinimapEvent = useCallback(
    (clientX: number, clientY: number) => {
      if (!minimapRef.current || !minimapProj) return;
      const rect = minimapRef.current.getBoundingClientRect();
      const mx = ((clientX - rect.left) / Math.max(1, rect.width)) * MM_W;
      const my = ((clientY - rect.top) / Math.max(1, rect.height)) * MM_H;
      const world = minimapProj.toWorld(mx, my);
      setViewport((prev) => ({
        ...prev,
        x: WIDTH / 2 - world.x * prev.scale,
        y: HEIGHT / 2 - world.y * prev.scale,
      }));
    },
    [minimapProj],
  );

  const anyFullscreen = isMaximized || isOsFullscreen;
  const stageStyle = anyFullscreen
    ? { height: "100%", flex: "1 1 auto" }
    : isLarge
      ? { height: "min(78vh, 860px)" }
      : { height };

  return (
    <div
      ref={frameRef}
      className={`graph-frame${isLarge ? " graph-frame-large" : ""}${isMaximized ? " graph-frame-maximized" : ""}${isOsFullscreen ? " graph-frame-fullscreen" : ""}`}
    >
      <div className="graph-toolbar" role="toolbar" aria-label="Graph controls">
        <div className="graph-pill-group" role="group" aria-label="Layout algorithm">
          {LAYOUT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`graph-pill${layout === opt.id ? " active" : ""}`}
              aria-pressed={layout === opt.id}
              onClick={() => onLayoutChange(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="graph-toolbar-group">
          <div className="graph-pill-group" role="group" aria-label="Zoom controls">
            <button type="button" className="graph-pill" onClick={() => handleZoomStep(0.8)} title="Zoom out (wheel down)">
              −
            </button>
            <button
              type="button"
              className="graph-pill mono"
              onClick={() => fitToBounds(positions, layout === "smart" ? smartData?.hulls : undefined)}
              title="Reset zoom to fit graph"
            >
              {Math.round(viewport.scale * 100)}%
            </button>
            <button type="button" className="graph-pill" onClick={() => handleZoomStep(1.25)} title="Zoom in (wheel up)">
              +
            </button>
          </div>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => fitToBounds(positions, layout === "smart" ? smartData?.hulls : undefined)}
          >
            Fit
          </button>
          <button type="button" className="btn btn-sm" onClick={handleResetLayout}>
            Reset
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleUnpinAll}
            disabled={pinnedIds.size === 0}
          >
            Unpin{pinnedIds.size > 0 ? ` (${pinnedIds.size})` : ""}
          </button>
          <button
            type="button"
            className={`btn btn-sm${showMinimap ? " btn-primary" : ""}`}
            aria-pressed={showMinimap}
            onClick={() => setShowMinimap((v) => !v)}
            title={showMinimap ? "Hide mini-map" : "Show mini-map"}
          >
            Map
          </button>

          <div className="graph-pill-group" role="group" aria-label="Graph window size">
            <button
              type="button"
              className={`graph-pill${sizeMode === "normal" ? " active" : ""}`}
              aria-pressed={sizeMode === "normal"}
              onClick={() => applySizeMode("normal")}
              title="Default graph size"
            >
              Normal
            </button>
            <button
              type="button"
              className={`graph-pill${isLarge ? " active" : ""}`}
              aria-pressed={isLarge}
              onClick={() => applySizeMode("large")}
              title="Make graph bigger and full width (Esc to restore)"
            >
              ⤢ Bigger
            </button>
            <button
              type="button"
              className={`graph-pill${isMaximized ? " active" : ""}`}
              aria-pressed={isMaximized}
              onClick={() => applySizeMode("browser")}
              title="Fill browser window (Esc to restore)"
            >
              □ Full Browser
            </button>
            <button
              type="button"
              className={`graph-pill${isOsFullscreen ? " active" : ""}`}
              aria-pressed={isOsFullscreen}
              onClick={() => applySizeMode("fullscreen")}
              title="Enter true OS fullscreen (Esc to restore)"
            >
              ⛶ Fullscreen
            </button>
          </div>
          {sizeMode !== "normal" ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => applySizeMode("normal")}
              title="Return to normal size (Esc)"
            >
              Esc ✕
            </button>
          ) : null}
        </div>
      </div>

      <div className="graph-stage-wrap" style={anyFullscreen ? { flex: "1 1 auto", minHeight: 0 } : undefined}>
      <svg
        ref={svgRef}
        className="graph-stage"
        style={stageStyle}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={ariaLabel}
        onWheel={handleWheel}
        onPointerDown={handleBgPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          setHoveredNodeId(null);
          setHoveredEdgeIdx(null);
        }}
      >
        <defs>
          <marker
            id="rg-arrow"
            viewBox="0 0 10 10"
            refX="19"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--or-border)" />
          </marker>
          <marker
            id="rg-arrow-active"
            viewBox="0 0 10 10"
            refX="19"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--or-accent)" />
          </marker>
        </defs>

        <g transform={`translate(${viewport.x},${viewport.y}) scale(${viewport.scale})`}>
          {layout === "smart" && smartData
            ? smartData.hulls.map((h) => (
                <g key={h.key} style={{ pointerEvents: "none" }}>
                  <rect
                    x={h.x}
                    y={h.y}
                    width={h.w}
                    height={h.h}
                    rx={8}
                    fill="var(--or-surface)"
                    fillOpacity={0.62}
                    stroke={h.color}
                    strokeOpacity={0.5}
                    strokeDasharray="5 4"
                    strokeWidth={1.2}
                  />
                  <text
                    x={h.x + 12}
                    y={h.y + 18}
                    fill={h.color}
                    fontSize={11}
                    fontWeight={700}
                  >
                    {h.label.length > 28 ? h.label.slice(0, 27) + "…" : h.label}
                  </text>
                </g>
              ))
            : null}

          {edges.map((e, i) => {
            const a = positions.get(e.source);
            const b = positions.get(e.target);
            if (!a || !b) return null;
            const isSelected = selectedEdgeIndex === i;
            const isHovered = hoveredEdgeIdx === i;
            const touchesActiveNode =
              activeNodeId !== null && (e.source === activeNodeId || e.target === activeNodeId);
            const isHighlighted = isSelected || isHovered || touchesActiveNode;
            const isDimmed =
              (activeNodeId !== null && !touchesActiveNode) ||
              (activeEdge !== null && !isSelected && !isHovered && activeNodeId === null);

            return (
              <g key={`${e.source}-${e.target}-${e.kind ?? ""}-${i}`}>
                <line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke="transparent"
                  strokeWidth={10}
                  style={{ cursor: "pointer" }}
                  onMouseEnter={() => setHoveredEdgeIdx(i)}
                  onMouseLeave={() => setHoveredEdgeIdx(null)}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    onSelectNode?.(null);
                    onSelectEdge?.(e, i);
                  }}
                />
                <line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={isHighlighted ? "var(--or-accent)" : "var(--or-border)"}
                  strokeWidth={isSelected || isHovered ? 2.6 : touchesActiveNode ? 2.1 : 1.1}
                  strokeOpacity={isDimmed ? 0.16 : isHighlighted ? 0.95 : 0.55}
                  markerEnd={isHighlighted ? "url(#rg-arrow-active)" : "url(#rg-arrow)"}
                  style={{ pointerEvents: "none" }}
                />
              </g>
            );
          })}

          {nodes.map((n) => {
            const p = positions.get(n.id);
            if (!p) return null;
            const isSelected = selectedNodeId === n.id;
            const isHovered = hoveredNodeId === n.id;
            const isPinned = pinnedIds.has(n.id);
            const isEndpoint = activeEdge !== null && (activeEdge.source === n.id || activeEdge.target === n.id);
            const isNeighbor = neighborSet ? neighborSet.has(n.id) : true;
            const dimmed =
              (activeNodeId !== null && !isNeighbor) ||
              (activeEdge !== null && !isEndpoint && activeNodeId === null);
            const deg = degrees.get(n.id) ?? 0;
            const r = Math.min(14, 6.5 + Math.sqrt(deg) * 1.4) + (isSelected ? 2.5 : isHovered ? 1.5 : 0);
            const fill = isSelected ? "var(--or-accent)" : "var(--or-surface-2)";
            const stroke = isSelected ? "var(--or-focus)" : nodeColor(n, clusterMode);
            const label = n.label.length > 22 ? n.label.slice(0, 21) + "…" : n.label;

            return (
              <g
                key={n.id}
                transform={`translate(${p.x},${p.y})`}
                style={{ cursor: "pointer", opacity: dimmed ? 0.22 : 1 }}
                onPointerDown={(ev) => handleNodePointerDown(ev, n)}
                onDoubleClick={(ev) => handleNodeDoubleClick(ev, n)}
                onMouseEnter={() => setHoveredNodeId(n.id)}
                onMouseLeave={() => setHoveredNodeId(null)}
              >
                {isPinned ? (
                  <circle
                    r={r + 4}
                    fill="none"
                    stroke="var(--or-focus)"
                    strokeWidth={1.2}
                    strokeDasharray="2 2"
                  />
                ) : null}
                <circle
                  r={r}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={isSelected || isHovered || isEndpoint ? 2.4 : 1.6}
                />
                <text
                  y={-r - 4}
                  textAnchor="middle"
                  fill={isSelected || isHovered ? "var(--or-accent)" : "var(--or-ink)"}
                  fontSize={isSelected || isHovered ? 11.2 : 10}
                  fontWeight={isSelected || isHovered ? 700 : 500}
                  style={{ pointerEvents: "none" }}
                >
                  {label}
                </text>
              </g>
            );
          })}

          {nodes.length === 0 ? (
            <text
              x={WIDTH / 2}
              y={HEIGHT / 2}
              textAnchor="middle"
              fill="var(--or-muted)"
              fontSize={14}
            >
              {loading ? "Loading graph..." : emptyMessage}
            </text>
          ) : null}
        </g>
      </svg>

      {showMinimap && minimapProj && nodes.length > 0 ? (
        <div className="graph-minimap" role="region" aria-label="Graph mini-map">
          <div className="graph-minimap-label">
            <span>MINI-MAP</span>
            <span className="mono">{Math.round(viewport.scale * 100)}%</span>
          </div>
          <svg
            ref={minimapRef}
            width={MM_W}
            height={MM_H}
            viewBox={`0 0 ${MM_W} ${MM_H}`}
            className="graph-minimap-svg"
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              minimapDragRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              panToMinimapEvent(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (!minimapDragRef.current) return;
              e.stopPropagation();
              panToMinimapEvent(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              if (!minimapDragRef.current) return;
              minimapDragRef.current = false;
              try {
                e.currentTarget.releasePointerCapture(e.pointerId);
              } catch {
                // ignore
              }
            }}
          >
            {layout === "smart" && smartData
              ? smartData.hulls.map((h) => (
                  <rect
                    key={`mm-h-${h.key}`}
                    x={minimapProj.toMmX(h.x)}
                    y={minimapProj.toMmY(h.y)}
                    width={Math.max(2, h.w * minimapProj.scale)}
                    height={Math.max(2, h.h * minimapProj.scale)}
                    rx={2}
                    fill={h.color}
                    fillOpacity={0.12}
                    stroke={h.color}
                    strokeOpacity={0.45}
                    strokeWidth={0.8}
                  />
                ))
              : null}
            {edges.slice(0, 400).map((e, i) => {
              const a = positions.get(e.source);
              const b = positions.get(e.target);
              if (!a || !b) return null;
              return (
                <line
                  key={`mm-e-${i}`}
                  x1={minimapProj.toMmX(a.x)}
                  y1={minimapProj.toMmY(a.y)}
                  x2={minimapProj.toMmX(b.x)}
                  y2={minimapProj.toMmY(b.y)}
                  stroke="var(--or-border)"
                  strokeOpacity={0.45}
                  strokeWidth={0.7}
                />
              );
            })}
            {nodes.map((n) => {
              const p = positions.get(n.id);
              if (!p) return null;
              const isSel = selectedNodeId === n.id || hoveredNodeId === n.id;
              return (
                <circle
                  key={`mm-n-${n.id}`}
                  cx={minimapProj.toMmX(p.x)}
                  cy={minimapProj.toMmY(p.y)}
                  r={isSel ? 3.5 : 2.1}
                  fill={isSel ? "var(--or-focus)" : nodeColor(n, clusterMode)}
                />
              );
            })}
            <rect
              x={minimapProj.rect.x}
              y={minimapProj.rect.y}
              width={Math.max(8, minimapProj.rect.w)}
              height={Math.max(6, minimapProj.rect.h)}
              rx={2}
              fill="var(--or-accent)"
              fillOpacity={0.12}
              stroke="var(--or-accent)"
              strokeWidth={1.3}
            />
          </svg>
        </div>
      ) : null}
      </div>

      <div className="graph-footer">
        <span className="graph-kbd-hints">
          <kbd>wheel</kbd> zoom • <kbd>drag</kbd> pan / move node • <kbd>dblclick</kbd> unpin • <kbd>Esc</kbd> return to normal
        </span>
        {activeNodeId && nodeMap.get(activeNodeId) ? (
          <span>
            Focus: <strong className="mono">{nodeMap.get(activeNodeId)!.label}</strong>
          </span>
        ) : activeEdge ? (
          <span>
            Edge: <strong className="mono">{activeEdge.kind || "RELATES"}</strong>
          </span>
        ) : (
          <span className="mono">
            {nodes.length} nodes / {edges.length} edges
          </span>
        )}
      </div>
    </div>
  );
}
