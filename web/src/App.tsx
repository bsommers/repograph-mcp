import { useEffect, useState, type CSSProperties } from "react";
import { ThemeRoot } from "framekit/react";
import {
  FRAMEKIT_THEMES,
  THEME_ORDER,
  THEME_TOKENS,
  applyTheme,
  loadSavedTheme,
  themeStyleVars,
  type ThemeId,
} from "./themes";
import { RingMark } from "./components/RingMark";
import { OverviewTab, type TabId } from "./components/OverviewTab";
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
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [graphRepo, setGraphRepo] = useState<string | null>(null);

  useEffect(() => {
    applyTheme(themeId);
  }, [themeId]);

  useEffect(() => {
    const label = TABS.find((t) => t.id === activeTab)?.label ?? "Overview";
    document.title = `${label} — Repograph`;
  }, [activeTab]);

  const handleOpenGraph = (repoName: string) => {
    setGraphRepo(repoName);
    setActiveTab("graph");
  };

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
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <main id="main-content" className="main-content">
        {activeTab === "overview" ? <OverviewTab onNavigate={setActiveTab} /> : null}
        {activeTab === "repos" ? <ReposTab onOpenGraph={handleOpenGraph} /> : null}
        {activeTab === "graph" ? <GraphExplorerTab initialRepo={graphRepo} /> : null}
        {activeTab === "ontologies" ? <OntologiesTab /> : null}
        {activeTab === "schema" ? <SchemaCypherTab /> : null}
      </main>
    </ThemeRoot>
  );
}
