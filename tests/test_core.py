from __future__ import annotations

from pathlib import Path

from repograph.db.schema import FORBIDDEN_READ_TOKENS
from repograph.ontology.exporter import export_tier4_turtle
from repograph.scanners.discovery import _parse_remote
from repograph.scanners.manifest import scan_manifests_and_evidence


def test_parse_remote_variants() -> None:
    assert _parse_remote("https://github.com/acme/repo.git") == ("github.com", "acme", "acme/repo")
    assert _parse_remote("git@github.com:acme/repo.git") == ("github.com", "acme", "acme/repo")
    assert _parse_remote("ssh://git@github.com/acme/repo") == ("github.com", "acme", "acme/repo")


def test_manifest_scanner_extracts_evidence(tmp_path: Path) -> None:
    (tmp_path / "pyproject.toml").write_text(
        '[project]\nname = "demo"\nversion = "0.1.0"\ndependencies = ["pkg @ git+https://github.com/acme/dep.git"]\n',
        encoding="utf-8",
    )
    wf = tmp_path / ".github" / "workflows"
    wf.mkdir(parents=True)
    (wf / "ci.yml").write_text("steps:\n  - uses: actions/checkout@v4\n", encoding="utf-8")
    (tmp_path / "README.md").write_text("See https://github.com/other/tool and ~/src/sibling\n", encoding="utf-8")

    repo = {
        "abs_path": str(tmp_path),
        "local_id": "urn:repograph:clone:~/src/demo",
        "slug": "me/demo",
    }
    pkgs, evs = scan_manifests_and_evidence(repo, {"~/src/sibling": "urn:repograph:clone:~/src/sibling"})
    assert any(p["name"] == "demo" and p["ecosystem"] == "pypi" for p in pkgs)
    rels = {e["supports_relation"] for e in evs}
    assert "dependsOnSourceOf" in rels
    assert "usesActionFrom" in rels
    assert "linksTo" in rels
    assert "referencesPathIn" in rels


def test_export_tier4_turtle(tmp_path: Path) -> None:
    snap = {
        "owners": [{"id": "https://github.com/acme", "name": "acme"}],
        "hosted_repos": [{"id": "https://github.com/acme/demo", "slug": "acme/demo", "forge_host": "github.com"}],
        "local_repos": [
            {
                "id": "urn:repograph:clone:~/src/demo",
                "directory_path": "~/src/demo",
                "branch": "main",
                "change_signature": "abc123",
            }
        ],
        "clones": [{"local": "urn:repograph:clone:~/src/demo", "hosted": "https://github.com/acme/demo"}],
        "evidences": [],
        "graphs": [
            {
                "id": "urn:repograph:graph:graphify:demo",
                "repo_id": "urn:repograph:clone:~/src/demo",
                "tool": "graphify",
                "node_count": 10,
                "edge_count": 12,
            }
        ],
        "ontologies": [],
    }
    out = export_tier4_turtle(snap, tmp_path / "out.ttl")
    text = out.read_text(encoding="utf-8")
    assert "reco:HostedRepository" in text or "HostedRepository" in text
    assert "CodeGraph" in text


def test_forbidden_cypher_tokens_present() -> None:
    for tok in ("CREATE ", "MERGE ", "DELETE ", "DROP "):
        assert tok in FORBIDDEN_READ_TOKENS
