from __future__ import annotations

import argparse
import os
from pathlib import Path
from typing import Any

import uvicorn
from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import FileResponse, JSONResponse, Response
from starlette.routing import Route

from repograph.config import get_settings
from repograph.db.client import EVIDENCE_RANK, GraphDBClient, _REL_TYPE_MAP

WEB_DIST = Path(__file__).resolve().parents[2] / "web" / "dist"
DEFAULT_HOST = os.environ.get("REPOGRAPH_WEB_HOST", "127.0.0.1")
DEFAULT_PORT = int(os.environ.get("REPOGRAPH_WEB_PORT", "8799"))


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Add security headers and basic localhost Host/Origin guards."""

    async def dispatch(self, request: Request, call_next: Any) -> Response:
        host = (request.headers.get("host") or "").split(":")[0].lower()
        if host and host not in ("127.0.0.1", "localhost", "::1", "[::1]", "testserver"):
            return JSONResponse({"error": "Forbidden Host header"}, status_code=403)

        origin = request.headers.get("origin")
        if origin and request.method in ("POST", "PUT", "PATCH", "DELETE"):
            if not (
                origin.startswith("http://127.0.0.1")
                or origin.startswith("http://localhost")
                or origin.startswith("https://127.0.0.1")
                or origin.startswith("https://localhost")
            ):
                return JSONResponse({"error": "Cross-origin request rejected"}, status_code=403)

        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("X-Frame-Options", "DENY")
        if request.url.path.startswith("/api"):
            response.headers["Cache-Control"] = "no-store"
        return response


def _error_response(exc: Exception, status_code: int = 500) -> JSONResponse:
    return JSONResponse({"error": str(exc)}, status_code=status_code)


def _with_db(fn: Any) -> JSONResponse:
    try:
        with GraphDBClient(get_settings()) as db:
            return JSONResponse(fn(db))
    except ValueError as exc:
        return _error_response(exc, status_code=400)
    except Exception as exc:  # pragma: no cover - runtime DB unavailability
        return _error_response(exc, status_code=503)


def _parse_int(value: str | None, default: int, lo: int = 1, hi: int = 1000) -> int:
    if value is None or value == "":
        return default
    try:
        return min(max(int(value), lo), hi)
    except ValueError:
        return default


def _parse_bool(value: str | None) -> bool | None:
    if value is None or value == "":
        return None
    low = value.strip().lower()
    if low in ("1", "true", "yes"):
        return True
    if low in ("0", "false", "no"):
        return False
    return None


async def api_status(_: Request) -> JSONResponse:
    return _with_db(lambda db: db.get_refresh_status())


async def api_schema(_: Request) -> JSONResponse:
    return _with_db(lambda db: db.get_db_schema())


async def api_repos(request: Request) -> JSONResponse:
    qp = request.query_params
    owner = qp.get("owner") or None
    language = qp.get("language") or None
    search = qp.get("search") or None
    has_graph = _parse_bool(qp.get("has_graph"))
    limit = _parse_int(qp.get("limit"), default=250, lo=1, hi=1000)
    return _with_db(
        lambda db: {
            "items": db.list_repos(
                owner=owner,
                language=language,
                has_graph=has_graph,
                search=search,
                limit=limit,
            )
        }
    )


async def api_repo_detail(request: Request) -> JSONResponse:
    name = request.path_params["name"]
    try:
        with GraphDBClient(get_settings()) as db:
            repo = db.get_repo(name)
            if repo is None:
                return JSONResponse({"error": f"Repository not found: {name}"}, status_code=404)
            return JSONResponse(repo)
    except Exception as exc:
        return _error_response(exc, status_code=503)


async def api_dependencies(request: Request) -> JSONResponse:
    name = request.path_params["name"]
    direction = request.query_params.get("direction", "both")
    if direction not in ("in", "out", "both"):
        direction = "both"
    min_level = request.query_params.get("min_evidence_level", "mention")
    if min_level not in EVIDENCE_RANK:
        min_level = "mention"
    return _with_db(
        lambda db: db.get_dependencies(
            name,
            direction=direction,
            min_evidence_level=min_level,
        )
    )


async def api_graph(request: Request) -> JSONResponse:
    name = request.path_params["name"]
    tool = request.query_params.get("tool", "all")
    limit = _parse_int(request.query_params.get("limit"), default=150, lo=1, hi=800)
    return _with_db(lambda db: db.get_repo_graph(name, tool=tool, limit=limit))


async def api_symbols(request: Request) -> JSONResponse:
    q = (request.query_params.get("q") or "").strip()
    if not q:
        return JSONResponse({"items": []})
    repo_id = request.query_params.get("repo_id") or None
    limit = _parse_int(request.query_params.get("limit"), default=25, lo=1, hi=200)
    return _with_db(lambda db: {"items": db.find_symbol(q, repo_id=repo_id, limit=limit)})


async def api_path(request: Request) -> JSONResponse:
    source = (request.query_params.get("source") or "").strip()
    target = (request.query_params.get("target") or "").strip()
    if not source or not target:
        return JSONResponse({"error": "Both 'source' and 'target' query params are required."}, status_code=400)
    return _with_db(lambda db: db.shortest_path(source, target))


def _norm_iri(val: str) -> str:
    return val.strip().rstrip("#/").lower()


async def api_ontologies_graph(request: Request) -> JSONResponse:
    tier = request.query_params.get("tier") or None
    status = request.query_params.get("status") or None

    def _query(db: GraphDBClient) -> dict[str, Any]:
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
        OPTIONAL MATCH (r:LocalRepository)-[:HOSTS_ONTOLOGY]->(o)
        RETURN o.id AS id, o.iri AS iri, o.prefix AS prefix, o.tier AS tier,
               o.label AS label, o.definition AS definition,
               o.publication_status AS publication_status,
               o.term_count AS term_count, o.repo_name AS repo_name,
               o.file_path AS file_path, o.imports AS imports,
               r.id AS repo_id, coalesce(r.slug, r.name) AS repo_slug, r.name AS hosted_repo_name
        ORDER BY o.tier, o.prefix, o.id
        """
        rows = db.run_read_cypher(q, params)
        nodes: list[dict[str, Any]] = []
        iri_to_id: dict[str, str] = {}
        prefix_to_id: dict[str, str] = {}
        id_set: set[str] = set()

        for r in rows:
            oid = r["id"]
            if not oid or oid in id_set:
                continue
            id_set.add(oid)
            tier_val = r.get("tier")
            tier_str = str(tier_val) if tier_val is not None else "unknown"
            prefix = r.get("prefix") or ""
            iri = r.get("iri") or ""
            if iri:
                iri_to_id[_norm_iri(iri)] = oid
            if prefix:
                prefix_to_id[prefix.strip().lower()] = oid
            imports = r.get("imports") or []
            if not isinstance(imports, list):
                imports = [str(imports)] if imports else []
            nodes.append(
                {
                    "id": oid,
                    "iri": iri,
                    "label": prefix or r.get("label") or oid,
                    "prefix": prefix,
                    "tier": tier_str,
                    "kind": f"tier-{tier_str}",
                    "publication_status": r.get("publication_status") or "unknown",
                    "term_count": r.get("term_count") or 0,
                    "repo_name": r.get("hosted_repo_name") or r.get("repo_name"),
                    "repo_slug": r.get("repo_slug") or r.get("repo_name"),
                    "repo_id": r.get("repo_id"),
                    "file_path": r.get("file_path"),
                    "definition": r.get("definition"),
                    "imports": imports,
                }
            )

        edges: list[dict[str, Any]] = []
        seen_edges: set[tuple[str, str, str]] = set()
        for n in nodes:
            src = n["id"]
            for raw_imp in n.get("imports") or []:
                imp = str(raw_imp).strip()
                if not imp:
                    continue
                target = iri_to_id.get(_norm_iri(imp)) or prefix_to_id.get(imp.lower())
                if not target:
                    # Fallback: match trailing segment against prefix or IRI suffix
                    tail = _norm_iri(imp).rsplit("/", 1)[-1].split(".")[0]
                    target = prefix_to_id.get(tail)
                if target and target != src:
                    key = (src, target, "IMPORTS")
                    if key not in seen_edges:
                        seen_edges.add(key)
                        edges.append(
                            {
                                "source": src,
                                "target": target,
                                "kind": "IMPORTS",
                            }
                        )

        repo_links = [
            {
                "ontology_id": n["id"],
                "repo_id": n["repo_id"],
                "repo_name": n["repo_name"],
                "repo_slug": n["repo_slug"],
            }
            for n in nodes
            if n.get("repo_name")
        ]
        return {"nodes": nodes, "edges": edges, "repo_links": repo_links}

    return _with_db(_query)


async def api_ontology_module(request: Request) -> JSONResponse:
    mod_id = request.path_params["id"]

    def _query(db: GraphDBClient) -> dict[str, Any]:
        rows = db.run_read_cypher(
            """
            MATCH (o:OntologyModule)
            WHERE o.id = $id OR o.iri = $id OR toLower(o.prefix) = toLower($id)
            OPTIONAL MATCH (r:LocalRepository)-[:HOSTS_ONTOLOGY]->(o)
            RETURN o.id AS id, o.iri AS iri, o.prefix AS prefix, o.tier AS tier,
                   o.label AS label, o.definition AS definition,
                   o.publication_status AS publication_status,
                   o.term_count AS term_count, o.repo_name AS repo_name,
                   o.file_path AS file_path, o.imports AS imports,
                   o.updated_at AS updated_at,
                   r.id AS repo_id, r.name AS hosted_repo_name, r.slug AS repo_slug
            LIMIT 1
            """,
            {"id": mod_id},
        )
        if not rows:
            return {"_not_found": True}
        mod = rows[0]
        actual_id = mod["id"]
        terms = db.run_read_cypher(
            """
            MATCH (o:OntologyModule {id: $id})-[:DEFINES_TERM]->(t:OntologyTerm)
            RETURN t.iri AS iri, t.label AS label, t.kind AS kind,
                   t.tier AS tier, t.definition AS definition
            ORDER BY t.kind, t.label
            LIMIT 500
            """,
            {"id": actual_id},
        )
        all_mods = db.run_read_cypher(
            """
            MATCH (o:OntologyModule)
            RETURN o.id AS id, o.iri AS iri, o.prefix AS prefix,
                   o.tier AS tier, o.label AS label, o.imports AS imports
            """
        )
        iri_to_mod: dict[str, dict[str, Any]] = {}
        prefix_to_mod: dict[str, dict[str, Any]] = {}
        for m in all_mods:
            if m.get("iri"):
                iri_to_mod[_norm_iri(m["iri"])] = m
            if m.get("prefix"):
                prefix_to_mod[m["prefix"].strip().lower()] = m

        imports = mod.get("imports") or []
        if not isinstance(imports, list):
            imports = [str(imports)] if imports else []
        imported_modules: list[dict[str, Any]] = []
        seen_imp: set[str] = set()
        for raw_imp in imports:
            imp = str(raw_imp).strip()
            target = iri_to_mod.get(_norm_iri(imp)) or prefix_to_mod.get(imp.lower())
            if not target:
                tail = _norm_iri(imp).rsplit("/", 1)[-1].split(".")[0]
                target = prefix_to_mod.get(tail)
            if target and target["id"] != actual_id and target["id"] not in seen_imp:
                seen_imp.add(target["id"])
                imported_modules.append(
                    {
                        "id": target["id"],
                        "prefix": target.get("prefix") or "",
                        "label": target.get("label") or target["id"],
                        "tier": str(target.get("tier") or ""),
                    }
                )

        my_iri = _norm_iri(mod.get("iri") or "")
        my_prefix = (mod.get("prefix") or "").strip().lower()
        imported_by: list[dict[str, Any]] = []
        for m in all_mods:
            if m["id"] == actual_id:
                continue
            m_imps = m.get("imports") or []
            if not isinstance(m_imps, list):
                continue
            for raw_imp in m_imps:
                imp = str(raw_imp).strip()
                n_imp = _norm_iri(imp)
                tail = n_imp.rsplit("/", 1)[-1].split(".")[0]
                if (my_iri and n_imp == my_iri) or (my_prefix and (imp.lower() == my_prefix or tail == my_prefix)):
                    imported_by.append(
                        {
                            "id": m["id"],
                            "prefix": m.get("prefix") or "",
                            "label": m.get("label") or m["id"],
                            "tier": str(m.get("tier") or ""),
                        }
                    )
                    break

        repo = None
        if mod.get("repo_id") or mod.get("hosted_repo_name") or mod.get("repo_name"):
            repo = {
                "id": mod.get("repo_id"),
                "name": mod.get("hosted_repo_name") or mod.get("repo_name"),
                "slug": mod.get("repo_slug") or mod.get("repo_name"),
            }
        return {
            "module": {
                "id": actual_id,
                "iri": mod.get("iri") or "",
                "prefix": mod.get("prefix") or "",
                "tier": str(mod.get("tier") or ""),
                "label": mod.get("label") or actual_id,
                "definition": mod.get("definition"),
                "publication_status": mod.get("publication_status") or "unknown",
                "term_count": mod.get("term_count") or len(terms),
                "repo_name": mod.get("hosted_repo_name") or mod.get("repo_name"),
                "file_path": mod.get("file_path"),
                "imports": imports,
                "updated_at": mod.get("updated_at"),
            },
            "repo": repo,
            "terms": terms,
            "imported_modules": imported_modules,
            "imported_by": imported_by,
        }

    try:
        with GraphDBClient(get_settings()) as db:
            result = _query(db)
            if result.get("_not_found"):
                return JSONResponse({"error": f"Ontology module not found: {mod_id}"}, status_code=404)
            return JSONResponse(result)
    except ValueError as exc:
        return _error_response(exc, status_code=400)
    except Exception as exc:  # pragma: no cover
        return _error_response(exc, status_code=503)


async def api_ontologies(request: Request) -> JSONResponse:
    tier = request.query_params.get("tier") or None
    status = request.query_params.get("status") or None
    return _with_db(lambda db: {"items": db.list_ontologies(tier=tier, status=status)})


async def api_ontologies_search(request: Request) -> JSONResponse:
    q = (request.query_params.get("q") or "").strip()
    tier = request.query_params.get("tier") or None
    kind = request.query_params.get("kind") or None
    limit = _parse_int(request.query_params.get("limit"), default=60, lo=1, hi=200)

    def _query(db: GraphDBClient) -> dict[str, Any]:
        where = [
            "(toLower(t.label) CONTAINS toLower($q) "
            "OR toLower(t.iri) CONTAINS toLower($q) "
            "OR toLower(coalesce(t.definition, '')) CONTAINS toLower($q))"
        ]
        params: dict[str, Any] = {"q": q, "limit": limit}
        if tier:
            where.append("toString(t.tier) = toString($tier)")
            params["tier"] = tier
        if kind:
            where.append("t.kind = $kind")
            params["kind"] = kind
        if not q:
            where = where[1:]
        cypher = "MATCH (o:OntologyModule)-[:DEFINES_TERM]->(t:OntologyTerm) "
        if where:
            cypher += f"WHERE {' AND '.join(where)} "
        cypher += (
            "RETURN t.iri AS iri, t.label AS label, t.kind AS kind, t.tier AS tier, "
            "t.definition AS definition, o.prefix AS prefix, "
            "o.publication_status AS status, o.file_path AS file_path "
            "ORDER BY t.tier, t.label LIMIT $limit"
        )
        return {"items": db.run_read_cypher(cypher, params)}

    return _with_db(_query)


async def api_overview_graph(request: Request) -> JSONResponse:
    min_level = request.query_params.get("min_evidence_level", "mention")
    min_rank = EVIDENCE_RANK.get(min_level, 0)
    limit = _parse_int(request.query_params.get("limit"), default=250, lo=1, hi=1000)

    def _query(db: GraphDBClient) -> dict[str, Any]:
        rel_types = list(_REL_TYPE_MAP.values())
        rows = db.run_read_cypher(
            """
            MATCH (src:Repository)-[rel]->(dst:Repository)
            WHERE type(rel) IN $rel_types
              AND coalesce(rel.level_rank, 0) >= $min_rank
              AND src.id <> dst.id
            RETURN src.id AS source_id,
                   coalesce(src.name, src.slug, src.id) AS source_name,
                   coalesce(src.primary_language, 'unknown') AS source_lang,
                   dst.id AS target_id,
                   coalesce(dst.name, dst.slug, dst.id) AS target_name,
                   coalesce(dst.primary_language, 'unknown') AS target_lang,
                   type(rel) AS relation,
                   coalesce(rel.evidence_level, 'mention') AS evidence_level,
                   coalesce(rel.level_rank, 0) AS level_rank,
                   rel.file_path AS file_path
            ORDER BY level_rank DESC, source_name, target_name
            LIMIT $limit
            """,
            {"rel_types": rel_types, "min_rank": min_rank, "limit": limit},
        )
        node_map: dict[str, dict[str, Any]] = {}
        edges: list[dict[str, Any]] = []
        for r in rows:
            sid = r["source_id"]
            tid = r["target_id"]
            if sid not in node_map:
                node_map[sid] = {
                    "id": sid,
                    "label": r["source_name"],
                    "kind": r["source_lang"],
                }
            if tid not in node_map:
                node_map[tid] = {
                    "id": tid,
                    "label": r["target_name"],
                    "kind": r["target_lang"],
                }
            edges.append(
                {
                    "source": sid,
                    "target": tid,
                    "kind": r["relation"],
                    "evidence_level": r["evidence_level"],
                    "level_rank": r["level_rank"],
                    "file_path": r["file_path"],
                }
            )
        return {"nodes": list(node_map.values()), "edges": edges, "min_evidence_level": min_level}

    return _with_db(_query)


async def api_cypher(request: Request) -> JSONResponse:
    try:
        payload = await request.json()
    except Exception:
        return JSONResponse({"error": "Invalid JSON body."}, status_code=400)
    cypher = (payload.get("cypher") or "").strip() if isinstance(payload, dict) else ""
    params = payload.get("params") if isinstance(payload, dict) else None
    if not cypher:
        return JSONResponse({"error": "Field 'cypher' is required."}, status_code=400)
    if params is None:
        params = {}
    if not isinstance(params, dict):
        return JSONResponse({"error": "Field 'params' must be a JSON object."}, status_code=400)
    return _with_db(lambda db: {"rows": db.run_read_cypher(cypher, params)})


async def spa_serve(request: Request) -> Response:
    dist_root = WEB_DIST.resolve()
    rel = request.path_params.get("path", "")
    if rel:
        candidate = (dist_root / rel).resolve()
        try:
            candidate.relative_to(dist_root)
            if candidate.is_file():
                return FileResponse(candidate)
        except ValueError:
            return JSONResponse({"error": "Forbidden path"}, status_code=403)
    index = dist_root / "index.html"
    if index.is_file():
        return FileResponse(index)
    return JSONResponse(
        {
            "status": "ok",
            "message": "Repograph web UI not built yet. Run `npm run build` in /home/bill/src/repograph/web.",
        },
        status_code=200,
    )


def _scene_tier(raw: Any) -> int:
    s = str(raw or "").strip().lower()
    if s in ("1", "tier1", "tier-1", "meta"):
        return 1
    if s in ("2", "tier2", "tier-2"):
        return 2
    if s in ("3", "tier3", "tier-3", "bridge"):
        return 3
    return 4


async def api_ontologies_scene(request: Request) -> JSONResponse:
    """Export BFO 4-tier ontology graph as ontology-graph-visualizer scene-1.0.0 JSON-IR."""
    tier_filter = request.query_params.get("tier") or None
    status_filter = request.query_params.get("status") or None
    include_repos = _parse_bool(request.query_params.get("include_repos"))
    if include_repos is None:
        include_repos = True
    term_limit = _parse_int(request.query_params.get("term_limit"), default=0, lo=0, hi=500)

    def _query(db: GraphDBClient) -> dict[str, Any]:
        where: list[str] = []
        params: dict[str, Any] = {}
        if tier_filter:
            where.append("toString(o.tier) = toString($tier)")
            params["tier"] = tier_filter
        if status_filter:
            where.append("o.publication_status = $status")
            params["status"] = status_filter
        q = "MATCH (o:OntologyModule)"
        if where:
            q += " WHERE " + " AND ".join(where)
        q += """
        OPTIONAL MATCH (r:LocalRepository)-[:HOSTS_ONTOLOGY]->(o)
        RETURN o.id AS id, o.iri AS iri, o.prefix AS prefix, o.tier AS tier,
               o.label AS label, o.definition AS definition,
               o.publication_status AS publication_status,
               o.term_count AS term_count, o.repo_name AS repo_name,
               o.file_path AS file_path, o.imports AS imports,
               r.id AS repo_id, coalesce(r.slug, r.name) AS repo_slug,
               r.name AS hosted_repo_name, r.primary_language AS primary_language
        ORDER BY o.tier, o.prefix, o.id
        """
        rows = db.run_read_cypher(q, params)

        tier_meta = {
            1: ("tier1-foundation", "Tier 1 — Foundation (BFO / Meta)", "accent"),
            2: ("tier2-middle", "Tier 2 — Middle (CCO / Core)", "info"),
            3: ("tier3-domain", "Tier 3 — Domain & Bridge", "success"),
            4: ("tier4-instance", "Tier 4 — Instances & Code Graphs", "warning"),
        }
        graphs_map: dict[int, dict[str, Any]] = {}
        nodes: list[dict[str, Any]] = []
        edges: list[dict[str, Any]] = []
        iri_to_id: dict[str, str] = {}
        prefix_to_id: dict[str, str] = {}
        node_ids: set[str] = set()
        seen_edges: set[tuple[str, str, str]] = set()

        def _ensure_graph(t: int) -> str:
            gid, glabel, color = tier_meta[t]
            if t not in graphs_map:
                graphs_map[t] = {
                    "id": gid,
                    "label": glabel,
                    "tier": t,
                    "colorToken": color,
                }
            return gid

        for r in rows:
            oid = r.get("id")
            if not oid or oid in node_ids:
                continue
            t = _scene_tier(r.get("tier"))
            gid = _ensure_graph(t)
            node_ids.add(oid)
            prefix = r.get("prefix") or ""
            iri = r.get("iri") or ""
            if iri:
                iri_to_id[_norm_iri(iri)] = oid
            if prefix:
                prefix_to_id[prefix.strip().lower()] = oid

            repo_name = r.get("hosted_repo_name") or r.get("repo_name")
            repo_slug = r.get("repo_slug") or r.get("repo_name")
            raw_imports = r.get("imports") or []
            if not isinstance(raw_imports, list):
                raw_imports = [str(raw_imports)] if raw_imports else []

            nodes.append(
                {
                    "id": oid,
                    "label": prefix or r.get("label") or oid,
                    "tier": t,
                    "graphId": gid,
                    "uri": iri or None,
                    "kind": "instance" if t == 4 else "class",
                    "description": r.get("definition") or r.get("label") or None,
                    "sourceRef": r.get("file_path") or None,
                    "properties": {
                        "fullLabel": r.get("label") or "",
                        "prefix": prefix,
                        "rawTier": str(r.get("tier") or ""),
                        "publicationStatus": r.get("publication_status") or "unknown",
                        "termCount": r.get("term_count") or 0,
                        "repoName": repo_name or "",
                        "repoSlug": repo_slug or "",
                        "drillable": bool(repo_slug or repo_name),
                        "_imports": [str(x) for x in raw_imports if x],
                    },
                }
            )

        # Resolve ontology import edges
        for n in nodes:
            src = n["id"]
            imports = n["properties"].pop("_imports", [])
            for imp in imports:
                target = iri_to_id.get(_norm_iri(imp)) or prefix_to_id.get(imp.lower())
                if not target:
                    tail = _norm_iri(imp).rsplit("/", 1)[-1].split(".")[0]
                    target = prefix_to_id.get(tail)
                if target and target != src:
                    ek = (src, target, "owl:imports")
                    if ek not in seen_edges:
                        seen_edges.add(ek)
                        edges.append(
                            {
                                "id": f"e-imp-{len(edges)}",
                                "source": src,
                                "target": target,
                                "predicate": "owl:imports",
                                "directed": True,
                            }
                        )

        # Include Tier-4 repo/code-graph nodes linked to ontologies for direct drill-down
        if include_repos:
            repo_rows = db.run_read_cypher(
                """
                MATCH (r:LocalRepository)-[:HOSTS_ONTOLOGY]->(o:OntologyModule)
                OPTIONAL MATCH (r)-[:HAS_CODE_GRAPH]->(g:CodeGraph)
                WITH r, collect(DISTINCT o.id) AS ont_ids,
                     count(DISTINCT g) AS graph_count,
                     coalesce(sum(g.node_count), 0) AS total_nodes
                RETURN r.id AS id, r.name AS name, coalesce(r.slug, r.name) AS slug,
                       r.primary_language AS primary_language,
                       ont_ids, graph_count, total_nodes
                ORDER BY r.name
                LIMIT 120
                """
            )
            for rr in repo_rows:
                rid = rr.get("id")
                if not rid:
                    continue
                scene_rid = f"repo:{rr.get('slug') or rr.get('name')}"
                t4_gid = _ensure_graph(4)
                if scene_rid not in node_ids:
                    node_ids.add(scene_rid)
                    nodes.append(
                        {
                            "id": scene_rid,
                            "label": rr.get("slug") or rr.get("name") or rid,
                            "tier": 4,
                            "graphId": t4_gid,
                            "kind": "subgraph",
                            "description": f"Repository code graph ({rr.get('graph_count', 0)} graphs, {rr.get('total_nodes', 0)} nodes)",
                            "properties": {
                                "repoName": rr.get("name") or "",
                                "repoSlug": rr.get("slug") or rr.get("name") or "",
                                "language": rr.get("primary_language") or "",
                                "graphCount": rr.get("graph_count") or 0,
                                "totalNodes": rr.get("total_nodes") or 0,
                                "drillable": True,
                                "isCodeGraph": True,
                            },
                        }
                    )
                for oid in rr.get("ont_ids") or []:
                    if oid in node_ids:
                        ek = (scene_rid, oid, "repograph:hostsOntology")
                        if ek not in seen_edges:
                            seen_edges.add(ek)
                            edges.append(
                                {
                                    "id": f"e-host-{len(edges)}",
                                    "source": scene_rid,
                                    "target": oid,
                                    "predicate": "repograph:hostsOntology",
                                    "directed": True,
                                }
                            )

        # Optional bounded ontology terms
        if term_limit > 0 and node_ids:
            term_rows = db.run_read_cypher(
                """
                MATCH (o:OntologyModule)-[:DEFINES_TERM]->(t:OntologyTerm)
                RETURN o.id AS mod_id, t.iri AS iri, t.label AS label,
                       t.kind AS kind, t.tier AS tier, t.definition AS definition
                LIMIT $lim
                """,
                {"lim": term_limit},
            )
            for tr in term_rows:
                mod_id = tr.get("mod_id")
                t_iri = tr.get("iri")
                if not mod_id or not t_iri or mod_id not in node_ids:
                    continue
                tid = f"term:{t_iri}"
                if tid in node_ids:
                    continue
                t = _scene_tier(tr.get("tier"))
                gid = _ensure_graph(t)
                node_ids.add(tid)
                nodes.append(
                    {
                        "id": tid,
                        "label": tr.get("label") or t_iri.rsplit("#", 1)[-1],
                        "tier": t,
                        "graphId": gid,
                        "uri": t_iri,
                        "kind": "property" if "property" in str(tr.get("kind") or "") else "class",
                        "description": tr.get("definition") or None,
                    }
                )
                ek = (mod_id, tid, "rdfs:isDefinedBy")
                if ek not in seen_edges:
                    seen_edges.add(ek)
                    edges.append(
                        {
                            "id": f"e-term-{len(edges)}",
                            "source": mod_id,
                            "target": tid,
                            "predicate": "rdfs:isDefinedBy",
                            "directed": True,
                        }
                    )

        return {
            "schemaVersion": "1.0.0",
            "id": "repograph-bfo-stack",
            "title": "Repograph BFO 4-Tier Ontology Stack",
            "graphs": [graphs_map[k] for k in sorted(graphs_map)],
            "nodes": nodes,
            "edges": edges,
        }

    return _with_db(_query)


routes = [
    Route("/api/status", api_status, methods=["GET"]),
    Route("/api/schema", api_schema, methods=["GET"]),
    Route("/api/repos", api_repos, methods=["GET"]),
    Route("/api/repos/{name:path}", api_repo_detail, methods=["GET"]),
    Route("/api/dependencies/{name:path}", api_dependencies, methods=["GET"]),
    Route("/api/graph/{name:path}", api_graph, methods=["GET"]),
    Route("/api/symbols", api_symbols, methods=["GET"]),
    Route("/api/path", api_path, methods=["GET"]),
    Route("/api/ontologies/search", api_ontologies_search, methods=["GET"]),
    Route("/api/ontologies/graph", api_ontologies_graph, methods=["GET"]),
    Route("/api/ontologies/scene", api_ontologies_scene, methods=["GET"]),
    Route("/api/ontologies/module/{id:path}", api_ontology_module, methods=["GET"]),
    Route("/api/ontologies", api_ontologies, methods=["GET"]),
    Route("/api/overview-graph", api_overview_graph, methods=["GET"]),
    Route("/api/cypher", api_cypher, methods=["POST"]),
    Route("/", spa_serve, methods=["GET"]),
    Route("/{path:path}", spa_serve, methods=["GET"]),
]

app = Starlette(
    debug=False,
    routes=routes,
    middleware=[Middleware(SecurityHeadersMiddleware)],
)


def main(host: str = DEFAULT_HOST, port: int = DEFAULT_PORT) -> None:
    parser = argparse.ArgumentParser(description="Run the read-only Repograph web server.")
    parser.add_argument("--host", default=host)
    parser.add_argument("--port", type=int, default=port)
    args = parser.parse_args()
    uvicorn.run(app, host=args.host, port=args.port, log_level="info")


if __name__ == "__main__":
    main()
