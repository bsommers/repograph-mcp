import { useEffect, useState } from "react";
import { api, type SchemaResponse } from "../api";

const PRESET_QUERIES: Array<{ label: string; cypher: string }> = [
  {
    label: "Top Repos by Graph Nodes",
    cypher: `MATCH (r:LocalRepository)-[:HAS_CODE_GRAPH]->(g:CodeGraph)
RETURN r.name AS repo, g.tool AS tool, g.node_count AS nodes, g.edge_count AS edges
ORDER BY g.node_count DESC
LIMIT 25`,
  },
  {
    label: "Strongest Inter-Repo Dependencies",
    cypher: `MATCH (a:Repository)-[rel]->(b:Repository)
WHERE rel.level_rank >= 2 AND a.id <> b.id
RETURN a.name AS source, type(rel) AS relation, b.name AS target, rel.evidence_level AS level
ORDER BY rel.level_rank DESC, a.name
LIMIT 40`,
  },
  {
    label: "Ontologies by Tier & Status",
    cypher: `MATCH (o:OntologyModule)
RETURN o.tier AS tier, o.publication_status AS status, count(o) AS modules, sum(coalesce(o.term_count, 0)) AS terms
ORDER BY tier, status`,
  },
];

function renderCell(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

export function SchemaCypherTab({
  onOpenRepo,
  onOpenOntology,
}: {
  onOpenRepo: (repoName: string) => void;
  onOpenOntology: (ontId: string) => void;
}) {
  const [schema, setSchema] = useState<SchemaResponse | null>(null);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [cypher, setCypher] = useState(PRESET_QUERIES[0]!.cypher);
  const [rows, setRows] = useState<Array<Record<string, unknown>> | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    api
      .schema()
      .then(setSchema)
      .catch((err: Error) => setSchemaError(err.message));
  }, []);

  const runQuery = () => {
    setRunning(true);
    setQueryError(null);
    api
      .cypher(cypher)
      .then((res) => setRows(res.rows))
      .catch((err: Error) => {
        setRows(null);
        setQueryError(err.message);
      })
      .finally(() => setRunning(false));
  };

  const columns = rows && rows.length > 0 ? Object.keys(rows[0]!) : [];

  return (
    <section aria-labelledby="schema-heading">
      <div className="section-header">
        <h1 id="schema-heading" className="section-title" tabIndex={-1}>
          Schema &amp; Read-Only Cypher
        </h1>
        <span className="chip chip-info">Writes &amp; APOC blocked server-side</span>
      </div>

      {schemaError ? (
        <div className="error-box" role="alert">
          Failed to load schema: {schemaError}
        </div>
      ) : null}

      <div className="grid-2" style={{ marginBottom: 18 }}>
        <div className="panel">
          <h2 style={{ margin: "0 0 8px", fontSize: "1rem" }}>
            Node Labels ({schema?.labels.length ?? 0})
          </h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {(schema?.labels ?? []).map((lbl) => (
              <button
                key={lbl}
                type="button"
                className="chip chip-btn"
                title={`Query sample ${lbl} nodes`}
                onClick={() => setCypher(`MATCH (n:\`${lbl}\`)\nRETURN properties(n) AS props\nLIMIT 25`)}
              >
                {lbl}: <strong className="mono">{schema?.node_counts[lbl] ?? 0}</strong>
              </button>
            ))}
          </div>
        </div>

        <div className="panel">
          <h2 style={{ margin: "0 0 8px", fontSize: "1rem" }}>
            Relationship Types ({schema?.relationship_types.length ?? 0})
          </h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {(schema?.relationship_types ?? []).map((rt) => (
              <button
                key={rt}
                type="button"
                className="chip chip-info chip-btn"
                title={`Query sample ${rt} edges`}
                onClick={() =>
                  setCypher(
                    `MATCH (a)-[r:\`${rt}\`]->(b)\nRETURN coalesce(a.name, a.label, a.id) AS source, type(r) AS rel, coalesce(b.name, b.label, b.id) AS target\nLIMIT 25`,
                  )
                }
              >
                {rt}: <strong className="mono">{schema?.relationship_counts[rt] ?? 0}</strong>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="panel" style={{ marginBottom: 18 }}>
        <h2 style={{ margin: "0 0 8px", fontSize: "1rem" }}>
          Constraints ({schema?.constraints.length ?? 0})
        </h2>
        {!schema?.constraints.length ? (
          <div className="muted" style={{ fontSize: "0.84rem" }}>
            No constraints reported.
          </div>
        ) : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {schema.constraints.map((c) => (
              <span key={c.name} className="chip chip-success mono">
                {c.name} ({c.labelsOrTypes.join(",")} → {c.properties.join(",")})
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="panel">
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 10, marginBottom: 10 }}>
          <h2 style={{ margin: 0, fontSize: "1rem" }}>Read-Only Cypher Console</h2>
          <div className="quick-links">
            {PRESET_QUERIES.map((p) => (
              <button
                key={p.label}
                type="button"
                className="btn"
                onClick={() => setCypher(p.cypher)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <label className="field" style={{ marginBottom: 10 }}>
          Cypher Query
          <textarea
            className="textarea"
            value={cypher}
            onChange={(e) => setCypher(e.target.value)}
            spellCheck={false}
          />
        </label>

        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
          <button type="button" className="btn btn-primary" onClick={runQuery} disabled={running}>
            {running ? "Running..." : "Run Query"}
          </button>
          {rows ? <span className="muted">{rows.length} rows returned</span> : null}
        </div>

        {queryError ? (
          <div className="error-box" role="alert">
            {queryError}
          </div>
        ) : null}

        {rows ? (
          <div className="table-wrap" role="region" aria-label="Cypher query results" tabIndex={0}>
            <table className="data-table">
              <thead>
                <tr>
                  {columns.map((col) => (
                    <th key={col} scope="col" className="mono">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={Math.max(columns.length, 1)} className="muted">
                      Query returned 0 rows.
                    </td>
                  </tr>
                ) : (
                  rows.map((row, i) => (
                    <tr key={i}>
                      {columns.map((col) => {
                        const raw = row[col];
                        const text = renderCell(raw);
                        const lc = col.toLowerCase();
                        if (typeof raw === "string" && raw) {
                          if (lc === "repo" || lc === "repository" || lc === "source" || lc === "target" || lc === "repo_name") {
                            return (
                              <td key={col} className="mono">
                                <button type="button" className="btn-link" onClick={() => onOpenRepo(raw)}>
                                  {text}
                                </button>
                              </td>
                            );
                          }
                          if (lc === "prefix" || lc === "ontology" || lc === "ont") {
                            return (
                              <td key={col} className="mono">
                                <button type="button" className="btn-link" onClick={() => onOpenOntology(raw)}>
                                  {text}
                                </button>
                              </td>
                            );
                          }
                        }
                        return (
                          <td key={col} className="mono">
                            {text}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </section>
  );
}
