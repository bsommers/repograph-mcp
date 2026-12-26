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
