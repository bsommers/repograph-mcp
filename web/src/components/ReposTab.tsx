import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "@bsommers/framekit/react";
import { api, type DependenciesResponse, type RepoDetail, type RepoListItem } from "../api";

export function ReposTab({
  initialRepo,
  initialSearch,
  onSyncHash,
  onOpenGraph,
  onOpenOntology,
}: {
  initialRepo?: string | null;
  initialSearch?: string | null;
  onSyncHash: (patch: { tab?: "repos"; repo?: string | null; q?: string | null }, replace?: boolean) => void;
  onOpenGraph: (repoName: string, tool?: string) => void;
  onOpenOntology: (ontId: string) => void;
}) {
  const [repos, setRepos] = useState<RepoListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState(initialSearch ?? "");
  const [language, setLanguage] = useState("");
  const [hasGraph, setHasGraph] = useState("");

  const [selectedName, setSelectedName] = useState<string | null>(initialRepo ?? null);
  const [detail, setDetail] = useState<RepoDetail | null>(null);
  const [deps, setDeps] = useState<DependenciesResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const loadRepoDetailByKey = (key: string) => {
    setSelectedName(key);
    setDetail(null);
    setDeps(null);
    setDetailError(null);
    setDetailLoading(true);
    onSyncHash({ tab: "repos", repo: key }, true);
    Promise.all([api.repoDetail(key), api.dependencies(key, "both", "mention")])
      .then(([d, dep]) => {
        setDetail(d);
        setDeps(dep);
      })
      .catch((err: Error) => setDetailError(err.message))
      .finally(() => setDetailLoading(false));
  };

  useEffect(() => {
    if (initialRepo && initialRepo !== selectedName) {
      loadRepoDetailByKey(initialRepo);
    } else if (initialRepo && !detail && !detailLoading) {
      loadRepoDetailByKey(initialRepo);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRepo]);

  useEffect(() => {
    onSyncHash({ tab: "repos", q: search.trim() || null }, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const loadRepos = () => {
    setLoading(true);
    setError(null);
    api
      .repos({
        search: search.trim() || undefined,
        language: language || undefined,
        has_graph: hasGraph || undefined,
        limit: 400,
      })
      .then((res) => setRepos(res.items))
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    const timer = window.setTimeout(loadRepos, 180);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, language, hasGraph]);

  const languages = useMemo(() => {
    const set = new Set<string>();
    for (const r of repos) {
      if (r.primary_language) set.add(r.primary_language);
    }
    return Array.from(set).sort();
  }, [repos]);

  const selectRepo = (repo: RepoListItem) => {
    const key = repo.slug || repo.name || repo.id;
    loadRepoDetailByKey(key);
  };

  return (
    <section aria-labelledby="repos-heading">
      <div className="section-header">
        <h1 id="repos-heading" className="section-title" tabIndex={-1}>
          Repositories
        </h1>
        <span className="muted">{repos.length.toLocaleString()} shown</span>
      </div>

      <div className="toolbar">
        <label className="field" style={{ minWidth: 240, flex: "1 1 240px" }}>
          Search name, slug, or path
          <input
            type="search"
            className="input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="e.g. repograph, ontology, ocat"
          />
        </label>
        <label className="field" style={{ minWidth: 160 }}>
          Language
          <select
            className="select"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
          >
            <option value="">All languages</option>
            {languages.map((lang) => (
              <option key={lang} value={lang}>
                {lang}
              </option>
            ))}
          </select>
        </label>
        <label className="field" style={{ minWidth: 150 }}>
          Code Graph
          <select
            className="select"
            value={hasGraph}
            onChange={(e) => setHasGraph(e.target.value)}
          >
            <option value="">All repos</option>
            <option value="true">Has code graph</option>
            <option value="false">No code graph</option>
          </select>
        </label>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setSearch("");
            setLanguage("");
            setHasGraph("");
          }}
        >
          Clear filters
        </button>
      </div>

      {error ? (
        <div className="error-box" role="alert">
          Failed to load repositories: {error}
        </div>
      ) : null}

      <div className="split-layout">
        <div className="table-wrap" role="region" aria-label="Repositories table" tabIndex={0}>
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Repository</th>
                <th scope="col">Language</th>
                <th scope="col">Branch</th>
                <th scope="col">Graphs</th>
                <th scope="col">Nodes</th>
                <th scope="col">Updated</th>
              </tr>
            </thead>
            <tbody>
              {loading && repos.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted">
                    Loading repositories...
                  </td>
                </tr>
              ) : repos.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted">
                    No repositories match the current filters.
                  </td>
                </tr>
              ) : (
                repos.map((r) => {
                  const key = r.slug || r.name || r.id;
                  const selected = selectedName === key;
                  return (
                    <tr
                      key={r.id}
                      className={`clickable${selected ? " selected" : ""}`}
                      onClick={() => selectRepo(r)}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          selectRepo(r);
                        }
                      }}
                    >
                      <td>
                        <div style={{ fontWeight: 600 }}>{r.name}</div>
                        <div className="mono muted" style={{ fontSize: "0.75rem" }}>
                          {r.slug || r.path}
                        </div>
                      </td>
                      <td>{r.primary_language ? <span className="chip">{r.primary_language}</span> : "—"}</td>
                      <td className="mono">
                        {r.branch ?? "—"}
                        {r.is_dirty ? (
                          <>
                            {" "}
                            <span className="chip chip-warning">dirty</span>
                          </>
                        ) : null}
                      </td>
                      <td>
                        {r.graphs?.length ? (
                          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                            {r.graphs.map((g) => (
                              <span key={g} className="chip chip-info">
                                {g}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="muted">none</span>
                        )}
                      </td>
                      <td className="mono">{r.total_nodes ? r.total_nodes.toLocaleString() : "0"}</td>
                      <td className="mono" style={{ whiteSpace: "nowrap" }}>
                        {r.last_commit_iso ? r.last_commit_iso.slice(0, 10) : "—"}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <aside className="panel" aria-label="Repository details">
          {!selectedName ? (
            <EmptyState
              title="Select a repository"
              style={{
                border: "none",
                background: "transparent",
                color: "var(--or-muted)",
              }}
            >
              Click any row to inspect local/hosted metadata, packages, dependencies, code maps, and hosted ontologies.
            </EmptyState>
          ) : detailLoading ? (
            <div className="muted">Loading details for {selectedName}...</div>
          ) : detailError ? (
            <div className="error-box" role="alert">
              {detailError}
            </div>
          ) : detail ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: "1.15rem" }}>
                  {String(detail.local.name ?? selectedName)}
                </h2>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onOpenGraph(String(detail.local.slug ?? detail.local.name ?? selectedName))}
                >
                  Open Graph
                </button>
              </div>

              <div>
                <h3 style={{ margin: "0 0 6px", fontSize: "0.9rem" }}>Local</h3>
                <dl className="kv-grid">
                  <dt>Path</dt>
                  <dd className="mono">{String(detail.local.directory_path ?? "—")}</dd>
                  <dt>Branch</dt>
                  <dd className="mono">{String(detail.local.branch ?? "—")}</dd>
                  <dt>HEAD</dt>
                  <dd className="mono">{String(detail.local.head_sha ?? "—").slice(0, 12)}</dd>
                  <dt>Language</dt>
                  <dd>{String(detail.local.primary_language ?? "—")}</dd>
                  <dt>Dirty</dt>
                  <dd>{detail.local.is_dirty ? "Yes" : "No"}</dd>
                </dl>
              </div>

              {detail.hosted ? (
                <div>
                  <h3 style={{ margin: "0 0 6px", fontSize: "0.9rem" }}>Hosted</h3>
                  <dl className="kv-grid">
                    <dt>Slug</dt>
                    <dd className="mono">{String(detail.hosted.slug ?? "—")}</dd>
                    <dt>Forge</dt>
                    <dd>{String(detail.hosted.forge_host ?? "—")}</dd>
                    <dt>Remote</dt>
                    <dd className="mono">{String(detail.hosted.remote_url ?? "—")}</dd>
                  </dl>
                </div>
              ) : null}

              <div>
                <h3 style={{ margin: "0 0 6px", fontSize: "0.9rem" }}>
                  Code Maps ({detail.graphs.length})
                </h3>
                {detail.graphs.length === 0 ? (
                  <div className="muted" style={{ fontSize: "0.84rem" }}>
                    No code-map graphs indexed.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {detail.graphs.map((g, i) => (
                      <button
                        key={String(g.id ?? i)}
                        type="button"
                        className="panel-muted chip-btn"
                        style={{ width: "100%", textAlign: "left", cursor: "pointer" }}
                        onClick={() =>
                          onOpenGraph(
                            String(detail.local.slug ?? detail.local.name ?? selectedName),
                            String(g.tool ?? "all"),
                          )
                        }
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                          <span className="chip chip-info">{String(g.tool ?? "unknown")}</span>
                          <span className="mono muted">
                            {String(g.node_count ?? 0)} nodes / {String(g.edge_count ?? 0)} edges →
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 style={{ margin: "0 0 6px", fontSize: "0.9rem" }}>
                  Packages ({detail.packages.length})
                </h3>
                {detail.packages.length === 0 ? (
                  <div className="muted" style={{ fontSize: "0.84rem" }}>
                    None detected.
                  </div>
                ) : (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {detail.packages.map((p, i) => (
                      <button
                        key={String(p.id ?? i)}
                        type="button"
                        className="chip chip-btn"
                        onClick={() => setSearch(String(p.name ?? ""))}
                        title="Filter repositories by package name"
                      >
                        {String(p.ecosystem ?? "pkg")}:{String(p.name ?? "?")}
                        {p.version ? `@${String(p.version)}` : ""}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 style={{ margin: "0 0 6px", fontSize: "0.9rem" }}>
                  Dependencies ({(deps?.outgoing.length ?? 0) + (deps?.incoming.length ?? 0)})
                </h3>
                {!deps || (deps.outgoing.length === 0 && deps.incoming.length === 0) ? (
                  <div className="muted" style={{ fontSize: "0.84rem" }}>
                    No inter-repository edges recorded.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: "0.82rem" }}>
                    {deps.outgoing.slice(0, 12).map((e, i) => (
                      <div key={`out-${i}`} className="panel-muted">
                        <span className="chip chip-accent">out</span>{" "}
                        <span className="mono">{e.relation}</span> →{" "}
                        <button
                          type="button"
                          className="btn-link"
                          style={{ fontWeight: 600 }}
                          onClick={() => loadRepoDetailByKey(e.target_slug || e.target_name || e.target_id || "")}
                        >
                          {e.target_name || e.target_id}
                        </button>{" "}
                        <span className="chip">{e.evidence_level}</span>
                      </div>
                    ))}
                    {deps.incoming.slice(0, 12).map((e, i) => (
                      <div key={`in-${i}`} className="panel-muted">
                        <span className="chip chip-info">in</span>{" "}
                        <button
                          type="button"
                          className="btn-link"
                          style={{ fontWeight: 600 }}
                          onClick={() => loadRepoDetailByKey(e.source_slug || e.source_name || e.source_id || "")}
                        >
                          {e.source_name || e.source_id}
                        </button>{" "}
                        → <span className="mono">{e.relation}</span>{" "}
                        <span className="chip">{e.evidence_level}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 style={{ margin: "0 0 6px", fontSize: "0.9rem" }}>
                  Hosted Ontologies ({detail.ontologies.filter((o) => o && o.id).length})
                </h3>
                {detail.ontologies.filter((o) => o && o.id).length === 0 ? (
                  <div className="muted" style={{ fontSize: "0.84rem" }}>
                    No ontology modules hosted here.
                  </div>
                ) : (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {detail.ontologies
                      .filter((o) => o && o.id)
                      .map((o) => (
                        <button
                          key={o.id}
                          type="button"
                          className={`chip chip-btn${o.publication_status === "unpublished" ? " chip-warning" : " chip-success"}`}
                          onClick={() => onOpenOntology(o.id)}
                        >
                          T{String(o.tier)} {o.prefix || o.label} ({o.publication_status})
                        </button>
                      ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </aside>
      </div>
    </section>
  );
}
