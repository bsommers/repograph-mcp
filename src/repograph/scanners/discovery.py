from __future__ import annotations

import hashlib
import os
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SKIP_DIRS = {
    ".git",
    ".venv",
    "venv",
    "node_modules",
    "target",
    "dist",
    "build",
    "__pycache__",
    ".pytest_cache",
    ".ruff_cache",
    ".mypy_cache",
    ".cache",
    ".cargo",
    "vendor",
    "output",
}

MANIFEST_FILES = (
    "pyproject.toml",
    "package.json",
    "Cargo.toml",
    "go.mod",
    ".gitmodules",
    "pom.xml",
    "build.gradle",
    "Makefile",
    "docker-compose.yml",
)

LICENSE_NAMES = ("LICENSE", "LICENSE.md", "LICENSE.txt", "COPYING")

_LANG_MARKERS = {
    "pyproject.toml": "Python",
    "requirements.txt": "Python",
    "Cargo.toml": "Rust",
    "package.json": "TypeScript/JavaScript",
    "go.mod": "Go",
    "pom.xml": "Java",
    "build.gradle": "Java",
    "CMakeLists.txt": "C/C++",
    "Makefile": "C/C++/Make",
    "Project.toml": "Julia",
}

_REMOTE_RE = re.compile(
    r"^(?:https?://|ssh://git@|git://)?(?:git@)?(?P<host>[A-Za-z0-9.-]+)[:/](?P<slug>[A-Za-z0-9._-]+/[A-Za-z0-9._-]+?)(?:\.git)?/?$"
)


def _git(repo_path: Path, *args: str) -> str:
    try:
        res = subprocess.run(
            ["git", "-C", str(repo_path), *args],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        return res.stdout.strip() if res.returncode == 0 else ""
    except (OSError, subprocess.TimeoutExpired):
        return ""


def _parse_remote(url: str) -> tuple[str | None, str | None, str | None]:
    if not url:
        return None, None, None
    m = _REMOTE_RE.match(url.strip())
    if not m:
        return None, None, None
    host = m.group("host").lower()
    slug = m.group("slug")
    owner = slug.split("/", 1)[0]
    return host, owner, slug


def _tilde_path(path: Path) -> str:
    home = Path.home().resolve()
    try:
        rel = path.resolve().relative_to(home)
        return f"~/{rel}"
    except ValueError:
        return str(path.resolve())


def _manifest_hash(repo_path: Path) -> tuple[list[str], str]:
    present: list[str] = []
    h = hashlib.sha256()
    for name in MANIFEST_FILES:
        f = repo_path / name
        if f.is_file():
            present.append(name)
            try:
                h.update(name.encode())
                h.update(f.read_bytes()[:65536])
            except OSError:
                pass
    wf_dir = repo_path / ".github" / "workflows"
    if wf_dir.is_dir():
        for wf in sorted(wf_dir.glob("*.y*ml")):
            present.append(f".github/workflows/{wf.name}")
            try:
                h.update(wf.name.encode())
                h.update(wf.read_bytes()[:32768])
            except OSError:
                pass
    return present, h.hexdigest()[:16]


def _primary_language(repo_path: Path, manifests: list[str]) -> str:
    for marker, lang in _LANG_MARKERS.items():
        if marker in manifests or (repo_path / marker).is_file():
            return lang
    return "unknown"


def _inspect_repo(repo_path: Path) -> dict[str, Any]:
    git_entry = repo_path / ".git"
    is_worktree = git_entry.is_file()
    remote_url = _git(repo_path, "remote", "get-url", "origin")
    forge_host, owner_name, slug = _parse_remote(remote_url)
    branch = _git(repo_path, "rev-parse", "--abbrev-ref", "HEAD") or "detached"
    head_sha = _git(repo_path, "rev-parse", "HEAD")
    last_commit_iso = _git(repo_path, "log", "-1", "--format=%cI")
    dirty_out = _git(repo_path, "status", "--porcelain", "--untracked-files=no")
    is_dirty = bool(dirty_out)
    has_license = any((repo_path / name).is_file() for name in LICENSE_NAMES)
    manifests, mhash = _manifest_hash(repo_path)
    tilde = _tilde_path(repo_path)
    local_id = f"urn:repograph:clone:{tilde}"
    hosted_id = f"https://{forge_host}/{slug}" if (forge_host and slug) else None
    owner_id = f"https://{forge_host}/{owner_name}" if (forge_host and owner_name) else None
    sig = hashlib.sha256(f"{head_sha}:{mhash}".encode()).hexdigest()[:24]
    return {
        "local_id": local_id,
        "hosted_id": hosted_id,
        "owner_id": owner_id,
        "owner_name": owner_name,
        "forge_host": forge_host,
        "remote_url": remote_url or None,
        "slug": slug,
        "name": repo_path.name,
        "directory_path": tilde,
        "abs_path": str(repo_path),
        "branch": branch,
        "head_sha": head_sha,
        "is_dirty": is_dirty,
        "last_commit_iso": last_commit_iso,
        "has_license": has_license,
        "primary_language": _primary_language(repo_path, manifests),
        "manifest_files": manifests,
        "manifest_hash": mhash,
        "change_signature": sig,
        "is_worktree": is_worktree,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }


def discover_repositories(
    roots: list[Path],
    max_depth: int = 3,
    include_worktrees: bool = False,
) -> list[dict[str, Any]]:
    """Walk scan roots up to `max_depth` and return metadata for discovered git repositories."""
    repos: list[dict[str, Any]] = []
    seen_paths: set[str] = set()
    for root in roots:
        root = root.expanduser().resolve()
        if not root.is_dir():
            continue
        root_depth = len(root.parts)
        for dirpath, dirnames, _filenames in os.walk(root):
            cur = Path(dirpath)
            depth = len(cur.parts) - root_depth
            if depth > max_depth:
                dirnames[:] = []
                continue
            git_entry = cur / ".git"
            if git_entry.exists():
                resolved = str(cur.resolve())
                if resolved not in seen_paths:
                    seen_paths.add(resolved)
                    info = _inspect_repo(cur)
                    if include_worktrees or not info["is_worktree"]:
                        repos.append(info)
                # Do not recurse into nested repos beyond discovery root pruning.
                dirnames[:] = []
                continue
            dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS and not d.startswith("."))
    return repos
