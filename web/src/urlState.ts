export type GraphLayoutId = "force" | "tree-td" | "tree-lr" | "radial" | "smart";
export type TabId = "overview" | "repos" | "graph" | "ontologies" | "schema";

export interface HashState {
  tab?: TabId;
  repo?: string;
  tool?: string;
  layout?: GraphLayoutId;
  mode?: "deps" | "code";
  ont?: string;
  q?: string;
  tier?: string;
  status?: string;
  ev?: string;
  kind?: string;
  view?: "table" | "graph" | "stack";
  src?: string;
  dst?: string;
  limit?: string;
}

const VALID_TABS = new Set<TabId>(["overview", "repos", "graph", "ontologies", "schema"]);
const VALID_LAYOUTS = new Set<GraphLayoutId>(["force", "tree-td", "tree-lr", "radial", "smart"]);

export function readHashState(): HashState {
  const raw = window.location.hash.replace(/^#/, "");
  if (!raw) return {};
  const sp = new URLSearchParams(raw);
  const out: HashState = {};

  const tab = sp.get("tab") as TabId | null;
  if (tab && VALID_TABS.has(tab)) out.tab = tab;

  const layout = sp.get("layout") as GraphLayoutId | null;
  if (layout && VALID_LAYOUTS.has(layout)) out.layout = layout;

  const mode = sp.get("mode");
  if (mode === "code-map" || mode === "code") out.mode = "code";
  else if (mode === "dependencies" || mode === "deps") out.mode = "deps";

  const view = sp.get("view");
  if (view === "table" || view === "graph" || view === "stack") out.view = view;

  const strKeys: Array<keyof HashState> = [
    "repo",
    "tool",
    "ont",
    "q",
    "tier",
    "status",
    "ev",
    "kind",
    "src",
    "dst",
    "limit",
  ];
  for (const k of strKeys) {
    const v = sp.get(k);
    if (v !== null && v !== "") {
      (out as Record<string, string>)[k] = v;
    }
  }
  return out;
}

export function writeHashState(patch: Partial<Record<keyof HashState, string | null | undefined>>, replace = false): void {
  const raw = window.location.hash.replace(/^#/, "");
  const sp = new URLSearchParams(raw);
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || v === null || v === "") {
      sp.delete(k);
    } else if (k === "mode") {
      sp.set(k, v === "code" ? "code-map" : v === "deps" ? "dependencies" : v);
    } else {
      sp.set(k, v);
    }
  }
  const next = sp.toString();
  const nextHash = next ? `#${next}` : "";
  if (window.location.hash === nextHash) return;
  const url = `${window.location.pathname}${window.location.search}${nextHash}`;
  if (replace) {
    window.history.replaceState(null, "", url);
  } else {
    window.history.pushState(null, "", url);
  }
}

export function replaceHashState(state: Partial<Record<keyof HashState, string | null | undefined>>): void {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(state)) {
    if (v === undefined || v === null || v === "") continue;
    if (k === "mode") {
      sp.set(k, v === "code" ? "code-map" : v === "deps" ? "dependencies" : v);
    } else {
      sp.set(k, v);
    }
  }
  const next = sp.toString();
  const nextHash = next ? `#${next}` : "";
  if (window.location.hash === nextHash) return;
  const url = `${window.location.pathname}${window.location.search}${nextHash}`;
  window.history.pushState(null, "", url);
}
