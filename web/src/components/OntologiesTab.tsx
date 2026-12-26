import { useEffect, useMemo, useState } from "react";
import {
  api,
  type OntologyGraphPayload,
  type OntologyModule,
  type OntologyModuleDetail,
  type OntologySceneDocument,
  type OntologySceneNode,
  type OntologyTerm,
} from "../api";
import type { GraphLayoutId, HashState } from "../urlState";
import { InteractiveGraph } from "./InteractiveGraph";
import { OntologyStackView } from "./OntologyStackView";

const TIERS = ["", "1", "2", "3", "4", "bridge", "meta"];
const STATUSES = ["", "catalog", "vendored", "example-tier4", "unpublished"];
const KINDS = ["", "class", "object_property", "data_property", "annotation_property", "individual"];

interface OntologiesTabProps {
  initialState: HashState;
  onSyncHash: (patch: Partial<Record<keyof HashState, string | null | undefined>>, replace?: boolean) => void;
  onOpenRepo: (repoName: string) => void;
  onOpenGraph: (repoName: string, tool?: string) => void;
}

export function OntologiesTab({ initialState, onSyncHash, onOpenRepo, onOpenGraph }: OntologiesTabProps) {
  const [viewMode, setViewMode] = useState<"table" | "graph" | "stack">(initialState.view ?? "graph");
  const [layout, setLayout] = useState<GraphLayoutId>(initialState.layout ?? "tree-td");
  const [tier, setTier] = useState(initialState.tier ?? "");
  const [status, setStatus] = useState(initialState.status ?? "");
  const [query, setQuery] = useState(initialState.q ?? "");
  const [kind, setKind] = useState(initialState.kind ?? "");

  const [modules, setModules] = useState<OntologyModule[]>([]);
  const [graphData, setGraphData] = useState<OntologyGraphPayload | null>(null);
  const [sceneData, setSceneData] = useState<OntologySceneDocument | null>(null);
  const [selectedSceneNode, setSelectedSceneNode] = useState<OntologySceneNode | null>(null);
  const [modLoading, setModLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [terms, setTerms] = useState<OntologyTerm[]>([]);
  const [termLoading, setTermLoading] = useState(false);

  const [selectedModId, setSelectedModId] = useState<string | null>(initialState.ont ?? null);
  const [modDetail, setModDetail] = useState<OntologyModuleDetail | null>(null);
  const [modDetailLoading, setModDetailLoading] = useState(false);
  const [modTermFilter, setModTermFilter] = useState("");

  useEffect(() => {
    if (initialState.ont && initialState.ont !== selectedModId) {
      setSelectedModId(initialState.ont);
    }
    if (initialState.view && initialState.view !== viewMode) setViewMode(initialState.view);
    if (initialState.tier !== undefined && initialState.tier !== tier) setTier(initialState.tier);
    if (initialState.status !== undefined && initialState.status !== status) setStatus(initialState.status);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialState.ont, initialState.view, initialState.tier, initialState.status]);

  useEffect(() => {
    onSyncHash(
      {
        tab: "ontologies",
        view: viewMode,
        layout: viewMode === "graph" ? layout : null,
        tier: tier || null,
        status: status || null,
        ont: selectedModId || null,
        q: query.trim() || null,
        kind: kind || null,
      },
      true,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, layout, tier, status, selectedModId, query, kind]);

  useEffect(() => {
    setModLoading(true);
    setError(null);
    Promise.all([
      api.ontologies(tier || undefined, status || undefined),
      api.ontologyGraph(tier || undefined, status || undefined),
      api.ontologyScene({ tier: tier || undefined, status: status || undefined, include_repos: true }),
    ])
      .then(([listRes, graphRes, sceneRes]) => {
        setModules(listRes.items);
        setGraphData(graphRes);
        setSceneData(sceneRes);
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setModLoading(false));
  }, [tier, status]);

  useEffect(() => {
    if (!selectedModId) {
      setModDetail(null);
      return;
    }
    setModDetailLoading(true);
    setModTermFilter("");
    api
      .ontologyModule(selectedModId)
      .then(setModDetail)
      .catch((err: Error) => {
        setModDetail(null);
        setError(err.message);
      })
      .finally(() => setModDetailLoading(false));
  }, [selectedModId]);

  useEffect(() => {
    const q = query.trim();
    if (!q && !kind) {
      setTerms([]);
      return;
    }
    const timer = window.setTimeout(() => {
      setTermLoading(true);
      api
        .searchOntologies(q, tier || undefined, kind || undefined, 80)
        .then((res) => setTerms(res.items))
        .catch((err: Error) => setError(err.message))
        .finally(() => setTermLoading(false));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query, tier, kind]);

  const filteredDetailTerms = useMemo(() => {
    const list = modDetail?.terms ?? [];
    const q = modTermFilter.trim().toLowerCase();
    if (!q) return list;
    return list.filter((t) =>
      `${t.label} ${t.kind} ${t.iri} ${t.definition ?? ""}`.toLowerCase().includes(q),
    );
  }, [modDetail, modTermFilter]);

  const selectModule = (id: string) => {
    setSelectedSceneNode(null);
    setSelectedModId(id);
  };

  const handleExportScene = () => {
    if (!sceneData) return;
    const blob = new Blob([JSON.stringify(sceneData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "repograph-bfo-scene-1.0.0.json";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section aria-labelledby="ont-heading">
      <div className="section-header">
        <h1 id="ont-heading" className="section-title" tabIndex={-1}>
          Ontologies (BFO 4-Tier Stack)
        </h1>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="muted">
            {modules.length} modules
            {graphData ? ` • ${graphData.edges.length} imports` : ""}
          </span>
          <div className="view-toggle" role="group" aria-label="Ontology view mode">
            <button
              type="button"
              aria-pressed={viewMode === "graph"}
              onClick={() => setViewMode("graph")}
            >
              Graph View
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "stack"}
              onClick={() => setViewMode("stack")}
            >
              3D Stack
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "table"}
              onClick={() => setViewMode("table")}
            >
              Table View
            </button>
          </div>
        </div>
      </div>

      <div className="banner-note" role="note">
        <span>
          <strong>Read-only ontology browser.</strong> Click any module node or prefix to inspect imports, hosting repo, and searchable terms.
        </span>
        <span className="chip chip-info">ontology-ro MCP :8798</span>
      </div>

      <div className="toolbar">
        <label className="field">
          Tier
          <select className="select" value={tier} onChange={(e) => setTier(e.target.value)}>
            {TIERS.map((t) => (
              <option key={t || "all"} value={t}>
                {t ? `Tier ${t}` : "All tiers"}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Publication Status
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUSES.map((s) => (
              <option key={s || "all"} value={s}>
                {s || "All statuses"}
              </option>
            ))}
          </select>
        </label>
        <label className="field" style={{ minWidth: 220, flex: "1 1 220px" }}>
          Live Term Search
          <input
            type="search"
            className="input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search classes, properties, individuals..."
          />
        </label>
        <label className="field">
          Term Kind
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
            {KINDS.map((k) => (
              <option key={k || "all"} value={k}>
                {k || "All kinds"}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : null}

      {query.trim() || kind ? (
        <div style={{ marginBottom: 20 }}>
          <h2 style={{ margin: "0 0 8px", fontSize: "1.05rem" }}>
            Term Matches ({termLoading ? "..." : terms.length})
          </h2>
          <div className="table-wrap" role="region" aria-label="Ontology term search results" tabIndex={0}>
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Label</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Tier</th>
                  <th scope="col">Module</th>
                  <th scope="col">Definition / IRI</th>
                </tr>
              </thead>
              <tbody>
                {termLoading ? (
                  <tr>
                    <td colSpan={5} className="muted">
                      Searching terms...
                    </td>
                  </tr>
                ) : terms.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="muted">
                      No matching terms.
                    </td>
                  </tr>
                ) : (
                  terms.map((t, i) => (
                    <tr key={`${t.iri}-${i}`}>
                      <td style={{ fontWeight: 600 }}>{t.label}</td>
                      <td>
                        <button
                          type="button"
                          className="chip chip-btn"
                          onClick={() => setKind(t.kind)}
                        >
                          {t.kind}
                        </button>
                      </td>
                      <td className="mono">{String(t.tier)}</td>
                      <td>
                        <button
                          type="button"
                          className={`chip chip-btn${t.status === "unpublished" ? " chip-warning" : " chip-info"}`}
                          onClick={() => selectModule(t.prefix)}
                        >
                          {t.prefix}
                        </button>
                      </td>
                      <td>
                        {t.definition ? <div>{t.definition}</div> : null}
                        <div className="mono muted" style={{ fontSize: "0.75rem" }}>
                          {t.iri}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="split-layout">
        <div>
          {viewMode === "graph" ? (
            <InteractiveGraph
              nodes={graphData?.nodes ?? []}
              edges={graphData?.edges ?? []}
              layout={layout}
              onLayoutChange={setLayout}
              selectedNodeId={selectedModId}
              onSelectNode={(n) => {
                setSelectedSceneNode(null);
                setSelectedModId(n?.id ?? null);
              }}
              onNodeDoubleClick={(n) => {
                const slug = String(n.repo_slug || n.repo_name || "");
                if (String(n.tier) === "4" && slug) onOpenGraph(slug);
              }}
              clusterMode="tier"
              loading={modLoading}
              ariaLabel="Ontology stack import graph"
              emptyMessage="No ontology modules match selected filters."
            />
          ) : viewMode === "stack" ? (
            <OntologyStackView
              scene={sceneData}
              loading={modLoading}
              selectedNodeId={selectedSceneNode?.id ?? selectedModId}
              onSelectNode={(n) => {
                setSelectedSceneNode(n);
                if (n && !n.id.startsWith("repo:") && !n.id.startsWith("term:")) {
                  setSelectedModId(n.id);
                } else {
                  setSelectedModId(null);
                }
              }}
              onDrillToGraph={(slug) => onOpenGraph(slug)}
              onExportScene={handleExportScene}
            />
          ) : (
            <div className="table-wrap" role="region" aria-label="Ontology modules" tabIndex={0}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Tier</th>
                    <th scope="col">Prefix</th>
                    <th scope="col">Label</th>
                    <th scope="col">Status</th>
                    <th scope="col">Terms</th>
                    <th scope="col">Repository</th>
                  </tr>
                </thead>
                <tbody>
                  {modLoading ? (
                    <tr>
                      <td colSpan={6} className="muted">
                        Loading ontology modules...
                      </td>
                    </tr>
                  ) : modules.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="muted">
                        No ontology modules found for selected filters.
                      </td>
                    </tr>
                  ) : (
                    modules.map((m) => (
                      <tr
                        key={m.id}
                        className={`clickable${selectedModId === m.id ? " selected" : ""}`}
                        onClick={() => selectModule(m.id)}
                      >
                        <td className="mono">{String(m.tier)}</td>
                        <td>
                          <button
                            type="button"
                            className="chip chip-info chip-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              selectModule(m.id);
                            }}
                          >
                            {m.prefix || "—"}
                          </button>
                        </td>
                        <td style={{ fontWeight: 600 }}>{m.label}</td>
                        <td>
                          <span
                            className={`chip${
                              m.publication_status === "unpublished"
                                ? " chip-warning"
                                : m.publication_status === "catalog"
                                  ? " chip-success"
                                  : ""
                            }`}
                          >
                            {m.publication_status}
                          </span>
                        </td>
                        <td className="mono">{m.term_count ?? 0}</td>
                        <td className="mono">
                          {m.repo_name ? (
                            <button
                              type="button"
                              className="btn-link"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenRepo(m.repo_name!);
                              }}
                            >
                              {m.repo_name}
                            </button>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <aside className="panel" aria-label="Ontology module inspector">
          <h2 style={{ margin: "0 0 8px", fontSize: "1rem" }}>
            {selectedSceneNode?.id.startsWith("repo:") ? "Tier-4 Code Graph" : "Module Inspector"}
          </h2>
          {selectedSceneNode?.id.startsWith("repo:") ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span className="chip chip-warning mono">T4</span>
                  <strong>{selectedSceneNode.label}</strong>
                </div>
                <span className="chip chip-info">code-graph</span>
              </div>
              {selectedSceneNode.description ? (
                <div style={{ fontSize: "0.84rem" }}>{selectedSceneNode.description}</div>
              ) : null}
              <dl className="kv-grid">
                <dt>Repository</dt>
                <dd className="mono">{String(selectedSceneNode.properties?.repoName || selectedSceneNode.label)}</dd>
                <dt>Language</dt>
                <dd className="mono">{String(selectedSceneNode.properties?.language || "—")}</dd>
                <dt>Graphs</dt>
                <dd className="mono">{String(selectedSceneNode.properties?.graphCount ?? 0)}</dd>
                <dt>Total Nodes</dt>
                <dd className="mono">{String(selectedSceneNode.properties?.totalNodes ?? 0)}</dd>
              </dl>
              <div className="quick-links">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onOpenGraph(String(selectedSceneNode.properties?.repoSlug || selectedSceneNode.properties?.repoName || selectedSceneNode.label))}
                >
                  Drill into Graph Explorer →
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOpenRepo(String(selectedSceneNode.properties?.repoSlug || selectedSceneNode.properties?.repoName || selectedSceneNode.label))}
                >
                  Open Repo
                </button>
              </div>
            </div>
          ) : !selectedModId ? (
            <div className="muted" style={{ fontSize: "0.84rem" }}>
              Select any ontology module node or table row to inspect its imports, hosting repository, publication status, and defined terms.
            </div>
          ) : modDetailLoading ? (
            <div className="muted">Loading module details...</div>
          ) : !modDetail ? (
            <div className="muted">Module details unavailable.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span className="chip chip-info mono">T{modDetail.module.tier}</span>
                  <strong>{modDetail.module.prefix || modDetail.module.label}</strong>
                </div>
                <span
                  className={`chip${
                    modDetail.module.publication_status === "unpublished"
                      ? " chip-warning"
                      : modDetail.module.publication_status === "catalog"
                        ? " chip-success"
                        : ""
                  }`}
                >
                  {modDetail.module.publication_status}
                </span>
              </div>

              {modDetail.module.definition ? (
                <div style={{ fontSize: "0.84rem" }}>{modDetail.module.definition}</div>
              ) : null}

              <dl className="kv-grid">
                <dt>Label</dt>
                <dd>{modDetail.module.label}</dd>
                <dt>IRI</dt>
                <dd className="mono" style={{ fontSize: "0.75rem" }}>{modDetail.module.iri || "—"}</dd>
                {modDetail.repo?.name ? (
                  <>
                    <dt>Hosted By</dt>
                    <dd>
                      <button
                        type="button"
                        className="btn-link mono"
                        onClick={() => onOpenRepo(modDetail.repo!.slug || modDetail.repo!.name!)}
                      >
                        {modDetail.repo.name} →
                      </button>
                    </dd>
                  </>
                ) : null}
                {modDetail.module.file_path ? (
                  <>
                    <dt>File</dt>
                    <dd className="mono" style={{ fontSize: "0.75rem" }}>{modDetail.module.file_path}</dd>
                  </>
                ) : null}
                <dt>Terms</dt>
                <dd className="mono">{modDetail.terms.length}</dd>
              </dl>

              {modDetail.repo?.name ? (
                <div className="quick-links">
                  <button
                    type="button"
                    className={`btn btn-sm${String(modDetail.module.tier) === "4" ? " btn-primary" : ""}`}
                    onClick={() => onOpenGraph(modDetail.repo!.slug || modDetail.repo!.name!)}
                  >
                    Drill into Graph Explorer →
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={handleExportScene}
                  >
                    Export OGV JSON
                  </button>
                </div>
              ) : null}

              {modDetail.imported_modules.length > 0 ? (
                <div>
                  <h3 style={{ margin: "0 0 6px", fontSize: "0.86rem" }}>
                    Imports ({modDetail.imported_modules.length})
                  </h3>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {modDetail.imported_modules.map((im) => (
                      <button
                        key={im.id}
                        type="button"
                        className="chip chip-info chip-btn"
                        onClick={() => selectModule(im.id)}
                      >
                        T{im.tier} {im.prefix || im.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {modDetail.imported_by.length > 0 ? (
                <div>
                  <h3 style={{ margin: "0 0 6px", fontSize: "0.86rem" }}>
                    Imported By ({modDetail.imported_by.length})
                  </h3>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {modDetail.imported_by.map((im) => (
                      <button
                        key={im.id}
                        type="button"
                        className="chip chip-btn"
                        onClick={() => selectModule(im.id)}
                      >
                        T{im.tier} {im.prefix || im.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div>
                <h3 style={{ margin: "0 0 6px", fontSize: "0.86rem" }}>
                  Defined Terms ({filteredDetailTerms.length})
                </h3>
                <input
                  type="search"
                  className="input"
                  style={{ width: "100%", marginBottom: 8 }}
                  value={modTermFilter}
                  onChange={(e) => setModTermFilter(e.target.value)}
                  placeholder="Filter terms in this module..."
                />
                {filteredDetailTerms.length === 0 ? (
                  <div className="muted" style={{ fontSize: "0.82rem" }}>
                    No terms match.
                  </div>
                ) : (
                  <div style={{ display: "flex", gap: 5, flexWrap: "wrap", maxHeight: 240, overflowY: "auto" }}>
                    {filteredDetailTerms.slice(0, 120).map((t) => (
                      <button
                        key={t.iri}
                        type="button"
                        className="chip chip-btn"
                        title={t.definition || t.iri}
                        onClick={() => {
                          setQuery(t.label);
                          setKind("");
                        }}
                      >
                        {t.label}
                      </button>
                    ))}
                    {filteredDetailTerms.length > 120 ? (
                      <span className="muted" style={{ fontSize: "0.75rem" }}>
                        +{filteredDetailTerms.length - 120} more
                      </span>
                    ) : null}
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
