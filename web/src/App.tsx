import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { ThemeRoot } from "@bsommers/framekit/react";
import {
  FRAMEKIT_THEMES,
  THEME_ORDER,
  THEME_TOKENS,
  applyTheme,
  loadSavedTheme,
  themeStyleVars,
  type ThemeId,
} from "./themes";
import { readHashState, replaceHashState, writeHashState, type HashState, type TabId } from "./urlState";
import { RingMark } from "./components/RingMark";
import { OverviewTab } from "./components/OverviewTab";
import { ReposTab } from "./components/ReposTab";
import { GraphExplorerTab } from "./components/GraphExplorerTab";
import { OntologiesTab } from "./components/OntologiesTab";
import { SchemaCypherTab } from "./components/SchemaCypherTab";

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "repos", label: "Repositories" },
  { id: "graph", label: "Graph Explorer" },
  { id: "ontologies", label: "Ontologies" },
  { id: "schema", label: "Schema & Cypher" },
];

export function App() {
  const [themeId, setThemeId] = useState<ThemeId>(loadSavedTheme);
  const [hashState, setHashState] = useState<HashState>(() => readHashState());
  const activeTab: TabId = hashState.tab ?? "overview";

  useEffect(() => {
    applyTheme(themeId);
  }, [themeId]);

  useEffect(() => {
    const label = TABS.find((t) => t.id === activeTab)?.label ?? "Overview";
    document.title = `${label} — Repograph`;
  }, [activeTab]);

  useEffect(() => {
    const onHashChange = () => setHashState(readHashState());
    window.addEventListener("hashchange", onHashChange);
    window.addEventListener("popstate", onHashChange);
    return () => {
      window.removeEventListener("hashchange", onHashChange);
      window.removeEventListener("popstate", onHashChange);
    };
  }, []);

  const syncHash = useCallback(
    (patch: Partial<Record<keyof HashState, string | null | undefined>>, replace = false) => {
      writeHashState(patch, replace);
      setHashState(readHashState());
    },
    [],
  );

  const navigateTab = useCallback((tab: TabId) => {
    replaceHashState({ tab });
    setHashState(readHashState());
  }, []);

  const openRepo = useCallback((repoName: string) => {
    replaceHashState({ tab: "repos", repo: repoName });
    setHashState(readHashState());
  }, []);

  const openGraph = useCallback((repoName: string, tool?: string) => {
    replaceHashState({
      tab: "graph",
      mode: "code",
      repo: repoName,
      tool: tool && tool !== "all" ? tool : undefined,
      layout: "smart",
    });
    setHashState(readHashState());
  }, []);

  const openOntology = useCallback((ontId: string) => {
    replaceHashState({ tab: "ontologies", ont: ontId, view: "graph" });
    setHashState(readHashState());
  }, []);

  const tokens = THEME_TOKENS[themeId];
  const fkTheme = FRAMEKIT_THEMES[themeId];

  return (
    <ThemeRoot
      theme={fkTheme}
      className="app-shell"
      style={themeStyleVars(tokens) as CSSProperties}
    >
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="app-header">
        <div className="brand-group">
          <RingMark size={30} />
          <div>
            <div className="brand-title">Repograph</div>
            <div className="brand-subtitle">
              Multi-graph repository registry, code maps &amp; BFO 4-tier ontologies
            </div>
          </div>
        </div>

        <div className="header-controls">
          <span className="chip chip-success">0 LLM tokens</span>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontSize: "0.82rem",
              color: "var(--or-muted)",
            }}
          >
            Theme
            <select
              aria-label="Theme"
              className="select"
              value={themeId}
              onChange={(e) => setThemeId(e.target.value as ThemeId)}
            >
              {THEME_ORDER.map((id) => (
                <option key={id} value={id}>
                  {THEME_TOKENS[id].label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>

      <div className="accent-rule" aria-hidden="true" />

      <nav className="nav-bar" aria-label="Primary sections" role="tablist">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            className="nav-tab"
            aria-selected={activeTab === tab.id}
            onClick={() => navigateTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <main id="main-content" className="main-content">
        {activeTab === "overview" ? <OverviewTab onNavigate={navigateTab} /> : null}
        {activeTab === "repos" ? (
          <ReposTab
            initialRepo={hashState.repo}
            initialSearch={hashState.q}
            onSyncHash={syncHash}
            onOpenGraph={openGraph}
            onOpenOntology={openOntology}
          />
        ) : null}
        {activeTab === "graph" ? (
          <GraphExplorerTab
            initialState={hashState}
            onSyncHash={syncHash}
            onOpenRepo={openRepo}
          />
        ) : null}
        {activeTab === "ontologies" ? (
          <OntologiesTab
            initialState={hashState}
            onSyncHash={syncHash}
            onOpenRepo={openRepo}
            onOpenGraph={openGraph}
          />
        ) : null}
        {activeTab === "schema" ? (
          <SchemaCypherTab onOpenRepo={openRepo} onOpenOntology={openOntology} />
        ) : null}
      </main>
    </ThemeRoot>
  );
}
