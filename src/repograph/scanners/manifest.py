from __future__ import annotations

import hashlib
import json
import re
import tomllib
from pathlib import Path
from typing import Any
from urllib.parse import quote

_GH_URL_RE = re.compile(r"https?://github\.com/([A-Za-z0-9._-]+/[A-Za-z0-9._-]+?)(?:\.git|/|$|[\s)\]>'\"])")
_ACTION_USE_RE = re.compile(r"^\s*-?\s*uses:\s*([A-Za-z0-9._-]+/[A-Za-z0-9._-]+)(?:/[^@\s]*)?@([^\s#]+)")
_SUBMODULE_URL_RE = re.compile(r"^\s*url\s*=\s*(.+?)\s*$")
_SRC_REF_RE = re.compile(r"(?:~|/home/bill)/src/([A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)?)")
_SLUG_FROM_URL_RE = re.compile(r"(?:github\.com[:/])([A-Za-z0-9._-]+/[A-Za-z0-9._-]+?)(?:\.git)?/?$")


def _ev_id(subject_id: str, target_id: str, rel: str, file_path: str, line_no: int | None) -> str:
    raw = f"{subject_id}|{target_id}|{rel}|{file_path}|{line_no or 0}"
    return "urn:repograph:evidence:" + hashlib.sha256(raw.encode()).hexdigest()[:16]


def _pkg_id(ecosystem: str, name: str) -> str:
    return f"urn:repograph:package:{ecosystem}:{quote(name, safe='')}"


def _extract_slug(url: str) -> str | None:
    m = _SLUG_FROM_URL_RE.search(url.strip())
    return m.group(1) if m else None


def _parse_pyproject(repo_path: Path, subject_id: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    pkgs: list[dict[str, Any]] = []
    evs: list[dict[str, Any]] = []
    f = repo_path / "pyproject.toml"
    if not f.is_file():
        return pkgs, evs
    try:
        data = tomllib.loads(f.read_text(encoding="utf-8", errors="ignore"))
    except (OSError, tomllib.TOMLDecodeError):
        return pkgs, evs
    proj = data.get("project") or {}
    if isinstance(proj.get("name"), str) and proj["name"].strip():
        name = proj["name"].strip()
        pkgs.append(
            {
                "id": _pkg_id("pypi", name),
                "name": name,
                "ecosystem": "pypi",
                "version": str(proj.get("version", "")),
            }
        )
    for dep in proj.get("dependencies") or []:
        if not isinstance(dep, str):
            continue
        slug = _extract_slug(dep)
        if slug:
            target = f"https://github.com/{slug}"
            evs.append(
                {
                    "id": _ev_id(subject_id, target, "dependsOnSourceOf", "pyproject.toml", None),
                    "target_id": target,
                    "target_name": slug.split("/", 1)[1],
                    "target_slug": slug,
                    "supports_relation": "dependsOnSourceOf",
                    "evidence_level": "manifest",
                    "file_path": "pyproject.toml",
                    "line_number": None,
                    "detail_text": dep[:120],
                }
            )
    return pkgs, evs


def _parse_package_json(repo_path: Path, subject_id: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    pkgs: list[dict[str, Any]] = []
    evs: list[dict[str, Any]] = []
    f = repo_path / "package.json"
    if not f.is_file():
        return pkgs, evs
    try:
        data = json.loads(f.read_text(encoding="utf-8", errors="ignore"))
    except (OSError, json.JSONDecodeError):
        return pkgs, evs
    if isinstance(data.get("name"), str) and data["name"].strip():
        name = data["name"].strip()
        pkgs.append(
            {
                "id": _pkg_id("npm", name),
                "name": name,
                "ecosystem": "npm",
                "version": str(data.get("version", "")),
            }
        )
    for section in ("dependencies", "devDependencies"):
        deps = data.get(section)
        if not isinstance(deps, dict):
            continue
        for k, v in deps.items():
            if isinstance(v, str):
                slug = _extract_slug(v)
                if slug:
                    target = f"https://github.com/{slug}"
                    evs.append(
                        {
                            "id": _ev_id(subject_id, target, "dependsOnSourceOf", "package.json", None),
                            "target_id": target,
                            "target_name": slug.split("/", 1)[1],
                            "target_slug": slug,
                            "supports_relation": "dependsOnSourceOf",
                            "evidence_level": "manifest",
                            "file_path": "package.json",
                            "line_number": None,
                            "detail_text": f"{k}={v}"[:120],
                        }
                    )
    return pkgs, evs


def _parse_cargo_toml(repo_path: Path) -> list[dict[str, Any]]:
    f = repo_path / "Cargo.toml"
    if not f.is_file():
        return []
    try:
        data = tomllib.loads(f.read_text(encoding="utf-8", errors="ignore"))
    except (OSError, tomllib.TOMLDecodeError):
        return []
    pkg = data.get("package") or {}
    if isinstance(pkg.get("name"), str) and pkg["name"].strip():
        name = pkg["name"].strip()
        return [
            {
                "id": _pkg_id("cargo", name),
                "name": name,
                "ecosystem": "cargo",
                "version": str(pkg.get("version", "")),
            }
        ]
    return []


def _parse_go_mod(repo_path: Path) -> list[dict[str, Any]]:
    f = repo_path / "go.mod"
    if not f.is_file():
        return []
    try:
        for line in f.read_text(encoding="utf-8", errors="ignore").splitlines():
            if line.startswith("module "):
                name = line.split(None, 1)[1].strip()
                return [
                    {
                        "id": _pkg_id("goModules", name),
                        "name": name,
                        "ecosystem": "goModules",
                        "version": "",
                    }
                ]
    except OSError:
        return []
    return []


def _parse_gitmodules(repo_path: Path, subject_id: str) -> list[dict[str, Any]]:
    f = repo_path / ".gitmodules"
    if not f.is_file():
        return []
    evs: list[dict[str, Any]] = []
    try:
        for idx, line in enumerate(f.read_text(encoding="utf-8", errors="ignore").splitlines(), start=1):
            m = _SUBMODULE_URL_RE.match(line)
            if not m:
                continue
            slug = _extract_slug(m.group(1))
            if slug:
                target = f"https://github.com/{slug}"
                evs.append(
                    {
                        "id": _ev_id(subject_id, target, "includesSubmodule", ".gitmodules", idx),
                        "target_id": target,
                        "target_name": slug.split("/", 1)[1],
                        "target_slug": slug,
                        "supports_relation": "includesSubmodule",
                        "evidence_level": "manifest",
                        "file_path": ".gitmodules",
                        "line_number": idx,
                        "detail_text": m.group(1)[:120],
                    }
                )
    except OSError:
        pass
    return evs


def _parse_workflows(repo_path: Path, subject_id: str, self_slug: str | None) -> list[dict[str, Any]]:
    wf_dir = repo_path / ".github" / "workflows"
    if not wf_dir.is_dir():
        return []
    evs: list[dict[str, Any]] = []
    seen_targets: set[tuple[str, str]] = set()
    for wf in sorted(wf_dir.glob("*.y*ml")):
        rel_path = f".github/workflows/{wf.name}"
        try:
            for idx, line in enumerate(wf.read_text(encoding="utf-8", errors="ignore").splitlines(), start=1):
                m = _ACTION_USE_RE.match(line)
                if not m:
                    continue
                slug, ref = m.group(1), m.group(2)
                if self_slug and slug.lower() == self_slug.lower():
                    continue
                key = (rel_path, slug.lower())
                if key in seen_targets:
                    continue
                seen_targets.add(key)
                target = f"https://github.com/{slug}"
                evs.append(
                    {
                        "id": _ev_id(subject_id, target, "usesActionFrom", rel_path, idx),
                        "target_id": target,
                        "target_name": slug.split("/", 1)[1],
                        "target_slug": slug,
                        "supports_relation": "usesActionFrom",
                        "evidence_level": "manifest",
                        "file_path": rel_path,
                        "line_number": idx,
                        "detail_text": ref[:60],
                    }
                )
        except OSError:
            continue
    return evs


def _parse_doc_mentions(
    repo_path: Path,
    subject_id: str,
    self_slug: str | None,
    known_paths: dict[str, str],
) -> list[dict[str, Any]]:
    evs: list[dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()
    for doc_name in ("README.md", "AGENTS.md", "CLAUDE.md"):
        doc = repo_path / doc_name
        if not doc.is_file():
            continue
        try:
            lines = doc.read_text(encoding="utf-8", errors="ignore").splitlines()[:400]
        except OSError:
            continue
        for idx, line in enumerate(lines, start=1):
            for m in _GH_URL_RE.finditer(line):
                slug = m.group(1)
                if self_slug and slug.lower() == self_slug.lower():
                    continue
                if slug.lower().startswith(("actions/", "sponsors/", "topics/", "features/")):
                    continue
                target = f"https://github.com/{slug}"
                key = ("linksTo", target.lower())
                if key in seen:
                    continue
                seen.add(key)
                evs.append(
                    {
                        "id": _ev_id(subject_id, target, "linksTo", doc_name, idx),
                        "target_id": target,
                        "target_name": slug.split("/", 1)[1],
                        "target_slug": slug,
                        "supports_relation": "linksTo",
                        "evidence_level": "mention",
                        "file_path": doc_name,
                        "line_number": idx,
                        "detail_text": None,
                    }
                )
            for m in _SRC_REF_RE.finditer(line):
                ref_tilde = f"~/src/{m.group(1).rstrip('.,;:)')}"
                target_id = known_paths.get(ref_tilde)
                if not target_id or target_id == subject_id:
                    continue
                key = ("referencesPathIn", target_id)
                if key in seen:
                    continue
                seen.add(key)
                evs.append(
                    {
                        "id": _ev_id(subject_id, target_id, "referencesPathIn", doc_name, idx),
                        "target_id": target_id,
                        "target_name": Path(ref_tilde).name,
                        "target_slug": None,
                        "supports_relation": "referencesPathIn",
                        "evidence_level": "reference",
                        "file_path": doc_name,
                        "line_number": idx,
                        "detail_text": ref_tilde,
                    }
                )
    return evs


def scan_manifests_and_evidence(
    repo: dict[str, Any],
    known_paths: dict[str, str],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Extract provided packages and reco:RelationEvidence for one local repository."""
    repo_path = Path(repo["abs_path"])
    subject_id = repo["local_id"]
    self_slug = repo.get("slug")
    packages: list[dict[str, Any]] = []
    evidences: list[dict[str, Any]] = []

    py_pkgs, py_evs = _parse_pyproject(repo_path, subject_id)
    packages.extend(py_pkgs)
    evidences.extend(py_evs)

    js_pkgs, js_evs = _parse_package_json(repo_path, subject_id)
    packages.extend(js_pkgs)
    evidences.extend(js_evs)

    packages.extend(_parse_cargo_toml(repo_path))
    packages.extend(_parse_go_mod(repo_path))

    evidences.extend(_parse_gitmodules(repo_path, subject_id))
    evidences.extend(_parse_workflows(repo_path, subject_id, self_slug))
    evidences.extend(_parse_doc_mentions(repo_path, subject_id, self_slug, known_paths))

    return packages, evidences
