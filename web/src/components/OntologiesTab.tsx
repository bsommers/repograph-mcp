import { useEffect, useState } from "react";
import { api, type OntologyModule, type OntologyTerm } from "../api";

const TIERS = ["", "1", "2", "3", "4", "meta", "bridge"];
const STATUSES = ["", "catalog", "vendored", "example-tier4", "unpublished"];
const KINDS = ["", "class", "object_property", "data_property", "annotation_property", "individual"];

export function OntologiesTab() {
  const [tier, setTier] = useState("");
  const [status, setStatus] = useState("");
  const [modules, setModules] = useState<OntologyModule[]>([]);
  const [modLoading, setModLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [terms, setTerms] = useState<OntologyTerm[]>([]);
  const [termLoading, setTermLoading] = useState(false);

  useEffect(() => {
    setModLoading(true);
    setError(null);
    api
      .ontologies(tier || undefined, status || undefined)
      .then((res) => setModules(res.items))
      .catch((err: Error) => setError(err.message))
      .finally(() => setModLoading(false));
  }, [tier, status]);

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

  return (
    <section aria-labelledby="ont-heading">
      <div className="section-header">
        <h1 id="ont-heading" className="section-title" tabIndex={-1}>
          Ontologies (BFO 4-Tier Stack)
        </h1>
        <span className="muted">{modules.length} modules</span>
      </div>

      <div className="banner-note" role="note">
        <span>
          <strong>Read-only ontology browser.</strong> Mutation and automated SHACL/HermiT update gates are deferred to{" "}
          <span className="mono">docs/ONTOLOGY-UPDATE-ROADMAP.md</span>.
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
        <label className="field" style={{ minWidth: 240, flex: "1 1 240px" }}>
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
                        <span className="chip">{t.kind}</span>
                      </td>
                      <td className="mono">{String(t.tier)}</td>
                      <td>
                        <span className={`chip${t.status === "unpublished" ? " chip-warning" : " chip-info"}`}>
                          {t.prefix}
                        </span>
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

      <h2 style={{ margin: "0 0 8px", fontSize: "1.05rem" }}>Ontology Modules</h2>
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
              <th scope="col">IRI</th>
            </tr>
          </thead>
          <tbody>
            {modLoading ? (
              <tr>
                <td colSpan={7} className="muted">
                  Loading ontology modules...
                </td>
              </tr>
            ) : modules.length === 0 ? (
              <tr>
                <td colSpan={7} className="muted">
                  No ontology modules found for selected filters.
                </td>
              </tr>
            ) : (
              modules.map((m) => (
                <tr key={m.id}>
                  <td className="mono">{String(m.tier)}</td>
                  <td>
                    <span className="chip chip-info">{m.prefix || "—"}</span>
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
                  <td className="mono">{m.repo_name ?? "—"}</td>
                  <td className="mono muted" style={{ fontSize: "0.75rem" }}>
                    {m.iri}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
