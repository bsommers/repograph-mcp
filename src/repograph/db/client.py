from __future__ import annotations

import re
from typing import Any

from neo4j import Driver, GraphDatabase

from repograph.config import Settings
from repograph.db.schema import (
    FORBIDDEN_READ_TOKENS,
    MAPPING_TOOLS,
    SCHEMA_CONSTRAINTS,
    SCHEMA_INDEXES,
)

EVIDENCE_RANK = {"mention": 0, "reference": 1, "manifest": 2, "declared": 3}

_REL_TYPE_MAP = {
    "declaresDependencyOn": "DECLARES_DEPENDENCY_ON",
    "dependsOnPackageOf": "DEPENDS_ON_PACKAGE_OF",
    "dependsOnSourceOf": "DEPENDS_ON_SOURCE_OF",
    "includesSubmodule": "INCLUDES_SUBMODULE",
    "usesActionFrom": "USES_ACTION_FROM",
    "referencesPathIn": "REFERENCES_PATH_IN",
    "linksTo": "LINKS_TO",
}


class GraphDBClient:
    """Thin Neo4j 5 wrapper managing multi-graph repo, code-map, and ontology storage."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._driver: Driver = GraphDatabase.driver(
            settings.neo4j_uri,
            auth=(settings.neo4j_user, settings.neo4j_password),
        )

    def close(self) -> None:
        self._driver.close()

    def __enter__(self) -> GraphDBClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def ping(self) -> bool:
        with self._driver.session() as session:
            return bool(session.run("RETURN 1 AS ok").single()["ok"])

    def init_schema(self) -> dict[str, int]:
        with self._driver.session() as session:
            for stmt in SCHEMA_CONSTRAINTS:
                session.run(stmt).consume()
            for stmt in SCHEMA_INDEXES:
                session.run(stmt).consume()
            for tool in MAPPING_TOOLS:
                session.run(
                    """
                    MERGE (t:CodeMappingTool {id: $id})
                    SET t.name = $name,
                        t.kind = $kind,
                        t.llm_required = ($llm_required = 'true'),
                        t.description = $description
                    """,
                    **tool,
                ).consume()
        return {
            "constraints": len(SCHEMA_CONSTRAINTS),
            "indexes": len(SCHEMA_INDEXES),
            "tools": len(MAPPING_TOOLS),
        }

    # --- Write operations ---

    def get_repo_signatures(self) -> dict[str, str]:
        with self._driver.session() as session:
            rows = session.run(
                """
                MATCH (l:LocalRepository)
                RETURN l.directory_path AS path, coalesce(l.change_signature, '') AS sig
                """
            )
            return {r["path"]: r["sig"] for r in rows}

    def upsert_repository(self, repo: dict[str, Any]) -> None:
        with self._driver.session() as session:
            session.run(
                """
                MERGE (l:Repository {id: $local_id})
                SET l:LocalRepository,
                    l.name = $name,
                    l.slug = $slug,
                    l.directory_path = $directory_path,
                    l.branch = $branch,
                    l.head_sha = $head_sha,
                    l.is_dirty = $is_dirty,
                    l.last_commit_iso = $last_commit_iso,
                    l.has_license = $has_license,
                    l.primary_language = $primary_language,
                    l.manifest_files = $manifest_files,
                    l.manifest_hash = $manifest_hash,
                    l.change_signature = $change_signature,
                    l.is_worktree = $is_worktree,
                    l.updated_at = $updated_at
                WITH l
                WHERE $hosted_id IS NOT NULL
                MERGE (h:Repository {id: $hosted_id})
                SET h:HostedRepository,
                    h.name = $name,
                    h.slug = $slug,
                    h.forge_host = $forge_host,
                    h.remote_url = $remote_url,
                    h.primary_language = $primary_language,
                    h.updated_at = $updated_at
                MERGE (l)-[:CLONE_OF]->(h)
                WITH h
                WHERE $owner_id IS NOT NULL
                MERGE (o:Owner {id: $owner_id})
                SET o.name = $owner_name,
                    o.forge_host = $forge_host
                MERGE (h)-[:HAS_OWNER]->(o)
                """,
                **repo,
            ).consume()

    def replace_packages(self, repo_id: str, packages: list[dict[str, Any]]) -> None:
        with self._driver.session() as session:
            session.run(
                "MATCH (r:Repository {id: $repo_id})-[rel:PROVIDES_PACKAGE]->() DELETE rel",
                repo_id=repo_id,
            ).consume()
            if not packages:
                return
            session.run(
                """
                MATCH (r:Repository {id: $repo_id})
                UNWIND $packages AS pkg
                MERGE (p:Package {id: pkg.id})
                SET p.name = pkg.name,
                    p.ecosystem = pkg.ecosystem,
                    p.version = pkg.version
                MERGE (r)-[:PROVIDES_PACKAGE]->(p)
                """,
                repo_id=repo_id,
                packages=packages,
            ).consume()

    def replace_evidence(self, repo_id: str, evidences: list[dict[str, Any]]) -> None:
        with self._driver.session() as session:
            # Remove prior evidence owned by this source repository.
            session.run(
                """
                MATCH (r:Repository {id: $repo_id})-[:EMITTED_EVIDENCE]->(e:RelationEvidence)
                DETACH DELETE e
                """,
                repo_id=repo_id,
            ).consume()
            # Also drop derived inter-repo relations generated by this repo's scan.
            for rel_type in _REL_TYPE_MAP.values():
                session.run(
                    f"MATCH (r:Repository {{id: $repo_id}})-[rel:{rel_type}]->() DELETE rel",
                    repo_id=repo_id,
                ).consume()
            if not evidences:
                return
            for ev in evidences:
                rel_type = _REL_TYPE_MAP.get(ev["supports_relation"], "RELATES_TO_REPOSITORY")
                session.run(
                    f"""
                    MATCH (src:Repository {{id: $repo_id}})
                    MERGE (dst:Repository {{id: $target_id}})
                    ON CREATE SET dst.name = $target_name,
                                  dst.slug = $target_slug,
                                  dst.placeholder = true
                    MERGE (e:RelationEvidence {{id: $ev_id}})
                    SET e.subject_id = $repo_id,
                        e.target_id = $target_id,
                        e.supports_relation = $supports_relation,
                        e.evidence_level = $evidence_level,
                        e.level_rank = $level_rank,
                        e.file_path = $file_path,
                        e.line_number = $line_number,
                        e.detail_text = $detail_text
                    MERGE (src)-[:EMITTED_EVIDENCE]->(e)
                    MERGE (e)-[:POINTS_AT]->(dst)
                    WITH src, dst
                    WHERE src.id <> dst.id
                    MERGE (src)-[r:{rel_type}]->(dst)
                    SET r.evidence_level = $evidence_level,
                        r.level_rank = $level_rank,
                        r.file_path = $file_path
                    """,
                    repo_id=repo_id,
                    ev_id=ev["id"],
                    target_id=ev["target_id"],
                    target_name=ev.get("target_name", ev["target_id"]),
                    target_slug=ev.get("target_slug"),
                    supports_relation=ev["supports_relation"],
                    evidence_level=ev["evidence_level"],
                    level_rank=EVIDENCE_RANK.get(ev["evidence_level"], 0),
                    file_path=ev["file_path"],
                    line_number=ev.get("line_number"),
                    detail_text=ev.get("detail_text"),
                ).consume()

    def replace_code_graph(
        self,
        repo_id: str,
        tool: str,
        nodes: list[dict[str, Any]],
        edges: list[dict[str, Any]],
        metadata: dict[str, Any],
    ) -> None:
        graph_id = f"urn:repograph:graph:{tool}:{repo_id}"
        with self._driver.session() as session:
            # Drop old graph nodes scoped to (repo_id, tool).
            session.run(
                """
                MATCH (n:GraphNode {repo_id: $repo_id, tool: $tool})
                DETACH DELETE n
                """,
                repo_id=repo_id,
                tool=tool,
            ).consume()
            session.run(
                """
                MATCH (r:Repository {id: $repo_id})
                MERGE (g:CodeGraph {id: $graph_id})
                SET g.repo_id = $repo_id,
                    g.tool = $tool,
                    g.node_count = $node_count,
                    g.edge_count = $edge_count,
                    g.raw_node_count = $raw_node_count,
                    g.raw_edge_count = $raw_edge_count,
                    g.truncated = $truncated,
                    g.timed_out = $timed_out,
                    g.source_path = $source_path,
                    g.updated_at = $updated_at,
                    g.llm_tokens_used = 0
                MERGE (r)-[:HAS_CODE_GRAPH]->(g)
                WITH g
                MATCH (t:CodeMappingTool {name: $tool})
                MERGE (g)-[:PRODUCED_BY]->(t)
                """,
                repo_id=repo_id,
                graph_id=graph_id,
                tool=tool,
                node_count=len(nodes),
                edge_count=len(edges),
                raw_node_count=int(metadata.get("raw_node_count", len(nodes))),
                raw_edge_count=int(metadata.get("raw_edge_count", len(edges))),
                truncated=bool(metadata.get("truncated", False)),
                timed_out=bool(metadata.get("timed_out", False)),
                source_path=metadata.get("source_path", ""),
                updated_at=metadata.get("updated_at", ""),
            ).consume()
            if nodes:
                for i in range(0, len(nodes), 500):
                    chunk = nodes[i : i + 500]
                    session.run(
                        """
                        MATCH (g:CodeGraph {id: $graph_id})
                        UNWIND $nodes AS nd
                        MERGE (n:GraphNode {id: nd.id})
                        SET n.repo_id = $repo_id,
                            n.tool = $tool,
                            n.label = nd.label,
                            n.kind = nd.kind,
                            n.file_path = nd.file_path,
                            n.community = nd.community
                        MERGE (g)-[:CONTAINS_NODE]->(n)
                        """,
                        graph_id=graph_id,
                        repo_id=repo_id,
                        tool=tool,
                        nodes=chunk,
                    ).consume()
            if edges:
                for i in range(0, len(edges), 500):
                    chunk = edges[i : i + 500]
                    session.run(
                        """
                        UNWIND $edges AS ed
                        MATCH (a:GraphNode {id: ed.source})
                        MATCH (b:GraphNode {id: ed.target})
                        MERGE (a)-[rel:CODE_EDGE {kind: ed.kind, tool: $tool}]->(b)
                        SET rel.weight = ed.weight
                        """,
                        tool=tool,
                        edges=chunk,
                    ).consume()

    def upsert_ontologies(self, modules: list[dict[str, Any]]) -> None:
        with self._driver.session() as session:
            for mod in modules:
                session.run(
                    """
                    MERGE (o:OntologyModule {id: $id})
                    SET o.iri = $iri,
                        o.prefix = $prefix,
                        o.tier = $tier,
                        o.label = $label,
                        o.definition = $definition,
                        o.file_path = $file_path,
                        o.repo_name = $repo_name,
                        o.publication_status = $publication_status,
                        o.term_count = $term_count,
                        o.imports = $imports,
                        o.updated_at = $updated_at
                    """,
                    **{k: v for k, v in mod.items() if k != "terms"},
                ).consume()
                if mod.get("local_repo_id"):
                    session.run(
                        """
                        MATCH (o:OntologyModule {id: $ont_id})
                        MATCH (r:LocalRepository {id: $repo_id})
                        MERGE (r)-[:HOSTS_ONTOLOGY]->(o)
                        """,
                        ont_id=mod["id"],
                        repo_id=mod["local_repo_id"],
                    ).consume()
                terms = mod.get("terms") or []
                for i in range(0, len(terms), 500):
                    session.run(
                        """
                        MATCH (o:OntologyModule {id: $ont_id})
                        UNWIND $terms AS t
                        MERGE (n:OntologyTerm {id: t.iri})
                        SET n.iri = t.iri,
                            n.label = t.label,
                            n.kind = t.kind,
                            n.definition = t.definition,
                            n.tier = $tier
                        MERGE (o)-[:DEFINES_TERM]->(n)
                        """,
                        ont_id=mod["id"],
                        tier=mod["tier"],
                        terms=terms[i : i + 500],
                    ).consume()

    def record_poll_run(self, run: dict[str, Any]) -> None:
        with self._driver.session() as session:
            session.run(
                """
                MERGE (p:PollRun {id: $id})
                SET p.started_at = $started_at,
                    p.finished_at = $finished_at,
                    p.duration_s = $duration_s,
                    p.mode = $mode,
                    p.discovered = $discovered,
                    p.changed = $changed,
                    p.skipped = $skipped,
                    p.failed = $failed,
                    p.graphs_updated = $graphs_updated,
                    p.ontologies_synced = $ontologies_synced,
                    p.llm_tokens_used = $llm_tokens_used
                """,
                **run,
            ).consume()

    # --- Read operations ---

    def get_db_schema(self) -> dict[str, Any]:
        with self._driver.session() as session:
            labels = [r["label"] for r in session.run("CALL db.labels() YIELD label RETURN label ORDER BY label")]
            rel_types = [
                r["relationshipType"]
                for r in session.run(
                    "CALL db.relationshipTypes() YIELD relationshipType RETURN relationshipType ORDER BY relationshipType"
                )
            ]
            props = [
                r["propertyKey"]
                for r in session.run(
                    "CALL db.propertyKeys() YIELD propertyKey RETURN propertyKey ORDER BY propertyKey"
                )
            ]
            node_counts: dict[str, int] = {}
            for lbl in labels:
                if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", lbl):
                    cnt = session.run(f"MATCH (n:`{lbl}`) RETURN count(n) AS c").single()["c"]
                    node_counts[lbl] = cnt
            rel_counts: dict[str, int] = {}
            for rt in rel_types:
                if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", rt):
                    cnt = session.run(f"MATCH ()-[r:`{rt}`]->() RETURN count(r) AS c").single()["c"]
                    rel_counts[rt] = cnt
            constraints = [
                {"name": r["name"], "type": r["type"], "labelsOrTypes": r["labelsOrTypes"], "properties": r["properties"]}
                for r in session.run("SHOW CONSTRAINTS YIELD name, type, labelsOrTypes, properties")
            ]
            return {
                "labels": labels,
                "relationship_types": rel_types,
                "property_keys": props,
                "node_counts": node_counts,
                "relationship_counts": rel_counts,
                "constraints": constraints,
            }

    def list_repos(
        self,
        owner: str | None = None,
        language: str | None = None,
        changed_since: str | None = None,
        has_graph: bool | None = None,
        search: str | None = None,
        limit: int = 100,
    ) -> list[dict[str, Any]]:
        clauses = ["MATCH (l:LocalRepository)"]
        where: list[str] = []
        params: dict[str, Any] = {"limit": limit}
        if owner:
            where.append("toLower(coalesce(l.slug, '')) STARTS WITH toLower($owner) + '/'")
            params["owner"] = owner
        if language:
            where.append("toLower(coalesce(l.primary_language, '')) = toLower($language)")
            params["language"] = language
        if changed_since:
            where.append("coalesce(l.last_commit_iso, '') >= $changed_since")
            params["changed_since"] = changed_since
        if search:
            where.append(
                "(toLower(l.name) CONTAINS toLower($search) OR toLower(coalesce(l.slug, '')) CONTAINS toLower($search) OR toLower(l.directory_path) CONTAINS toLower($search))"
            )
            params["search"] = search
        if where:
            clauses.append("WHERE " + " AND ".join(where))
        clauses.append("OPTIONAL MATCH (l)-[:HAS_CODE_GRAPH]->(g:CodeGraph)")
        clauses.append("OPTIONAL MATCH (l)-[:CLONE_OF]->(h:HostedRepository)")
        clauses.append(
            "WITH l, h, collect(DISTINCT g.tool) AS tools, sum(coalesce(g.node_count, 0)) AS total_nodes"
        )
        if has_graph is True:
            clauses.append("WHERE size(tools) > 0")
        elif has_graph is False:
            clauses.append("WHERE size(tools) = 0")
        clauses.append(
            """
            RETURN l.id AS id,
                   l.name AS name,
                   l.slug AS slug,
                   l.directory_path AS path,
                   l.branch AS branch,
                   l.head_sha AS head_sha,
                   l.is_dirty AS is_dirty,
                   l.last_commit_iso AS last_commit_iso,
                   l.primary_language AS primary_language,
                   l.has_license AS has_license,
                   h.remote_url AS remote_url,
                   tools AS graphs,
                   total_nodes
            ORDER BY l.last_commit_iso DESC
            LIMIT $limit
            """
        )
        with self._driver.session() as session:
            return [dict(r) for r in session.run("\n".join(clauses), **params)]

    def get_repo(self, identifier: str) -> dict[str, Any] | None:
        with self._driver.session() as session:
            rec = session.run(
                """
                MATCH (l:LocalRepository)
                WHERE l.id = $id OR l.slug = $id OR l.name = $id OR l.directory_path = $id
                OPTIONAL MATCH (l)-[:CLONE_OF]->(h:HostedRepository)
                OPTIONAL MATCH (l)-[:HAS_CODE_GRAPH]->(g:CodeGraph)
                OPTIONAL MATCH (l)-[:PROVIDES_PACKAGE]->(p:Package)
                OPTIONAL MATCH (l)-[:HOSTS_ONTOLOGY]->(o:OntologyModule)
                RETURN properties(l) AS local,
                       CASE WHEN h IS NULL THEN null ELSE properties(h) END AS hosted,
                       collect(DISTINCT properties(g)) AS graphs,
                       collect(DISTINCT properties(p)) AS packages,
                       collect(DISTINCT {id: o.id, tier: o.tier, prefix: o.prefix, label: o.label, publication_status: o.publication_status}) AS ontologies
                LIMIT 1
                """,
                id=identifier,
            ).single()
            if not rec:
                return None
            return dict(rec)

    def get_dependencies(
        self,
        identifier: str,
        direction: str = "both",
        min_evidence_level: str = "mention",
    ) -> dict[str, Any]:
        min_rank = EVIDENCE_RANK.get(min_evidence_level, 0)
        with self._driver.session() as session:
            repo_rec = session.run(
                """
                MATCH (r:Repository)
                WHERE r.id = $id OR r.slug = $id OR r.name = $id OR r.directory_path = $id
                RETURN r.id AS id, r.name AS name, r.slug AS slug
                LIMIT 1
                """,
                id=identifier,
            ).single()
            if not repo_rec:
                return {"error": f"Repository not found: {identifier}"}
            rid = repo_rec["id"]
            outgoing: list[dict[str, Any]] = []
            incoming: list[dict[str, Any]] = []
            rel_list = list(_REL_TYPE_MAP.values())
            if direction in ("out", "both"):
                rows = session.run(
                    """
                    MATCH (src:Repository {id: $rid})-[rel]->(dst:Repository)
                    WHERE type(rel) IN $rel_types AND coalesce(rel.level_rank, 0) >= $min_rank
                    RETURN type(rel) AS relation, dst.id AS target_id, dst.name AS target_name,
                           dst.slug AS target_slug, rel.evidence_level AS evidence_level,
                           rel.file_path AS file_path
                    ORDER BY rel.level_rank DESC, dst.name
                    """,
                    rid=rid,
                    rel_types=rel_list,
                    min_rank=min_rank,
                )
                outgoing = [dict(r) for r in rows]
            if direction in ("in", "both"):
                rows = session.run(
                    """
                    MATCH (src:Repository)-[rel]->(dst:Repository {id: $rid})
                    WHERE type(rel) IN $rel_types AND coalesce(rel.level_rank, 0) >= $min_rank
                    RETURN type(rel) AS relation, src.id AS source_id, src.name AS source_name,
                           src.slug AS source_slug, rel.evidence_level AS evidence_level,
                           rel.file_path AS file_path
                    ORDER BY rel.level_rank DESC, src.name
                    """,
                    rid=rid,
                    rel_types=rel_list,
                    min_rank=min_rank,
                )
                incoming = [dict(r) for r in rows]
            return {
                "repo": dict(repo_rec),
                "outgoing": outgoing,
                "incoming": incoming,
            }

    def get_repo_graph(self, identifier: str, tool: str = "all", limit: int = 200) -> dict[str, Any]:
        with self._driver.session() as session:
            repo_rec = session.run(
                """
                MATCH (l:LocalRepository)
                WHERE l.id = $id OR l.slug = $id OR l.name = $id OR l.directory_path = $id
                RETURN l.id AS id
                LIMIT 1
                """,
                id=identifier,
            ).single()
            if not repo_rec:
                return {"error": f"Repository not found: {identifier}"}
            rid = repo_rec["id"]
            if tool == "all":
                nodes = [
                    dict(r)
                    for r in session.run(
                        """
                        MATCH (n:GraphNode {repo_id: $rid})
                        RETURN n.id AS id, n.label AS label, n.kind AS kind,
                               n.tool AS tool, n.file_path AS file_path, n.community AS community
                        LIMIT $limit
                        """,
                        rid=rid,
                        limit=limit,
                    )
                ]
            else:
                nodes = [
                    dict(r)
                    for r in session.run(
                        """
                        MATCH (n:GraphNode {repo_id: $rid, tool: $tool})
                        RETURN n.id AS id, n.label AS label, n.kind AS kind,
                               n.tool AS tool, n.file_path AS file_path, n.community AS community
                        LIMIT $limit
                        """,
                        rid=rid,
                        tool=tool,
                        limit=limit,
                    )
                ]
            node_ids = [n["id"] for n in nodes]
            edges = []
            if node_ids:
                edges = [
                    dict(r)
                    for r in session.run(
                        """
                        MATCH (a:GraphNode)-[rel:CODE_EDGE]->(b:GraphNode)
                        WHERE a.id IN $ids AND b.id IN $ids
                        RETURN a.id AS source, b.id AS target, rel.kind AS kind,
                               rel.tool AS tool, rel.weight AS weight
                        LIMIT $limit
                        """,
                        ids=node_ids,
                        limit=limit * 3,
                    )
                ]
            return {"repo_id": rid, "tool": tool, "nodes": nodes, "edges": edges}

    def find_symbol(self, query: str, repo_id: str | None = None, limit: int = 25) -> list[dict[str, Any]]:
        with self._driver.session() as session:
            if repo_id:
                rows = session.run(
                    """
                    MATCH (n:GraphNode)
                    WHERE n.repo_id = $repo_id AND toLower(n.label) CONTAINS toLower($q)
                    RETURN n.repo_id AS repo_id, n.tool AS tool, n.label AS label,
                           n.kind AS kind, n.file_path AS file_path, n.id AS id
                    LIMIT $limit
                    """,
                    repo_id=repo_id,
                    q=query,
                    limit=limit,
                )
            else:
                rows = session.run(
                    """
                    MATCH (n:GraphNode)
                    WHERE toLower(n.label) CONTAINS toLower($q)
                    RETURN n.repo_id AS repo_id, n.tool AS tool, n.label AS label,
                           n.kind AS kind, n.file_path AS file_path, n.id AS id
                    LIMIT $limit
                    """,
                    q=query,
                    limit=limit,
                )
            return [dict(r) for r in rows]

    def shortest_path(self, source: str, target: str) -> dict[str, Any]:
        with self._driver.session() as session:
            rec = session.run(
                """
                MATCH (a), (b)
                WHERE (a.id = $s OR a.name = $s OR a.slug = $s OR a.label = $s)
                  AND (b.id = $t OR b.name = $t OR b.slug = $t OR b.label = $t)
                MATCH p = shortestPath((a)-[*..6]-(b))
                RETURN [n IN nodes(p) | {labels: labels(n), id: n.id, name: coalesce(n.name, n.label, n.id)}] AS nodes,
                       [r IN relationships(p) | type(r)] AS relationships
                LIMIT 1
                """,
                s=source,
                t=target,
            ).single()
            if not rec:
                return {"found": False, "source": source, "target": target}
            return {"found": True, "nodes": rec["nodes"], "relationships": rec["relationships"]}

    def run_read_cypher(self, cypher: str, params: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        upper = " " + re.sub(r"\s+", " ", cypher.upper()) + " "
        for token in FORBIDDEN_READ_TOKENS:
            if token in upper:
                raise ValueError(f"Write/admin Cypher forbidden in read-only mode: {token.strip()}")
        with self._driver.session() as session:
            rows = session.run(cypher, **(params or {}))
            return [dict(r) for r in rows]

    def list_ontologies(self, tier: str | None = None, status: str | None = None) -> list[dict[str, Any]]:
        where: list[str] = []
        params: dict[str, Any] = {}
        if tier:
            where.append("toString(o.tier) = toString($tier)")
            params["tier"] = tier
        if status:
            where.append("o.publication_status = $status")
            params["status"] = status
        q = "MATCH (o:OntologyModule)"
        if where:
            q += " WHERE " + " AND ".join(where)
        q += """
        RETURN o.id AS id, o.iri AS iri, o.prefix AS prefix, o.tier AS tier,
               o.label AS label, o.publication_status AS publication_status,
               o.term_count AS term_count, o.repo_name AS repo_name, o.file_path AS file_path
        ORDER BY o.tier, o.prefix, o.id
        """
        with self._driver.session() as session:
            return [dict(r) for r in session.run(q, **params)]

    def get_refresh_status(self) -> dict[str, Any]:
        with self._driver.session() as session:
            runs = [
                dict(r)
                for r in session.run(
                    """
                    MATCH (p:PollRun)
                    RETURN properties(p) AS run
                    ORDER BY p.started_at DESC
                    LIMIT 10
                    """
                )
            ]
            totals = session.run(
                """
                OPTIONAL MATCH (l:LocalRepository) WITH count(l) AS repos
                OPTIONAL MATCH (g:CodeGraph) WITH repos, count(g) AS graphs
                OPTIONAL MATCH (n:GraphNode) WITH repos, graphs, count(n) AS graph_nodes
                OPTIONAL MATCH (e:RelationEvidence) WITH repos, graphs, graph_nodes, count(e) AS evidence
                OPTIONAL MATCH (o:OntologyModule) WITH repos, graphs, graph_nodes, evidence, count(o) AS ontologies
                RETURN repos, graphs, graph_nodes, evidence, ontologies
                """
            ).single()
            return {
                "totals": dict(totals) if totals else {},
                "recent_runs": [r["run"] for r in runs],
            }

    def export_rdf_snapshot(self) -> dict[str, Any]:
        """Collect repositories, clones, packages, evidence, code graphs, and ontologies for TTL export."""
        with self._driver.session() as session:
            repos = [dict(r["props"]) for r in session.run("MATCH (l:LocalRepository) RETURN properties(l) AS props")]
            hosted = [dict(r["props"]) for r in session.run("MATCH (h:HostedRepository) RETURN properties(h) AS props")]
            owners = [dict(r["props"]) for r in session.run("MATCH (o:Owner) RETURN properties(o) AS props")]
            clones = [
                dict(r)
                for r in session.run("MATCH (l:LocalRepository)-[:CLONE_OF]->(h:HostedRepository) RETURN l.id AS local, h.id AS hosted")
            ]
            evidences = [
                dict(r["props"])
                for r in session.run("MATCH (e:RelationEvidence) RETURN properties(e) AS props")
            ]
            graphs = [
                dict(r["props"])
                for r in session.run("MATCH (g:CodeGraph) RETURN properties(g) AS props")
            ]
            ontologies = [
                dict(r["props"])
                for r in session.run("MATCH (o:OntologyModule) RETURN properties(o) AS props")
            ]
            return {
                "local_repos": repos,
                "hosted_repos": hosted,
                "owners": owners,
                "clones": clones,
                "evidences": evidences,
                "graphs": graphs,
                "ontologies": ontologies,
            }
