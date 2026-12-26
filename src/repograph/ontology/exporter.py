from __future__ import annotations

from pathlib import Path
from typing import Any

from rdflib import Graph, Literal, Namespace, RDF, RDFS, URIRef, XSD

CCO = Namespace("https://www.commoncoreontologies.org/")
ASSESS = Namespace("https://bsommers.github.io/ontology-catalog/tier2/assessment#")
RECO = Namespace("https://bsommers.github.io/ontology-catalog/tier3/repo-ecosystem#")
CMAP = Namespace("https://bsommers.github.io/ontology-catalog/tier3/code-mapping#")


def export_tier4_turtle(snapshot: dict[str, Any], out_path: Path) -> Path:
    """Serialize the Neo4j registry snapshot into BFO/CCO/reco/cmap-aligned Tier-4 Turtle."""
    g = Graph()
    g.bind("rdfs", RDFS)
    g.bind("cco", CCO)
    g.bind("assess", ASSESS)
    g.bind("reco", RECO)
    g.bind("cmap", CMAP)

    for owner in snapshot.get("owners") or []:
        oid = owner.get("id")
        if not oid:
            continue
        uri = URIRef(oid)
        g.add((uri, RDF.type, CCO.ont00001180))
        if owner.get("name"):
            g.add((uri, RDFS.label, Literal(owner["name"])))

    for h in snapshot.get("hosted_repos") or []:
        hid = h.get("id")
        if not hid:
            continue
        uri = URIRef(hid)
        g.add((uri, RDF.type, RECO.HostedRepository))
        if h.get("slug"):
            g.add((uri, RDFS.label, Literal(h["slug"])))
            g.add((uri, RECO.repositorySlug, Literal(h["slug"], datatype=XSD.string)))
        if h.get("forge_host"):
            g.add((uri, RECO.forgeHost, Literal(h["forge_host"], datatype=XSD.string)))
        g.add((uri, RECO.isPrivate, Literal(bool(h.get("is_private", False)), datatype=XSD.boolean)))
        g.add((uri, RECO.isArchived, Literal(bool(h.get("is_archived", False)), datatype=XSD.boolean)))
        g.add((uri, RECO.isFork, Literal(bool(h.get("is_fork", False)), datatype=XSD.boolean)))
        if h.get("slug") and "/" in h["slug"] and h.get("forge_host"):
            owner_name = h["slug"].split("/", 1)[0]
            g.add((uri, RECO.hasOwner, URIRef(f"https://{h['forge_host']}/{owner_name}")))

    for lr in snapshot.get("local_repos") or []:
        lid = lr.get("id")
        if not lid:
            continue
        uri = URIRef(lid)
        g.add((uri, RDF.type, RECO.LocalRepository))
        if lr.get("directory_path"):
            g.add((uri, RDFS.label, Literal(lr["directory_path"])))
            g.add((uri, RECO.directoryPath, Literal(lr["directory_path"], datatype=XSD.string)))
        if lr.get("branch"):
            g.add((uri, RECO.checkedOutBranch, Literal(lr["branch"], datatype=XSD.string)))
        if lr.get("change_signature"):
            g.add((uri, CMAP.changeSignature, Literal(lr["change_signature"], datatype=XSD.string)))

    for cl in snapshot.get("clones") or []:
        if cl.get("local") and cl.get("hosted"):
            g.add((URIRef(cl["local"]), RECO.cloneOf, URIRef(cl["hosted"])))

    for ev in snapshot.get("evidences") or []:
        eid = ev.get("id")
        subj = ev.get("subject_id")
        tgt = ev.get("target_id")
        rel_name = ev.get("supports_relation")
        lvl = ev.get("evidence_level")
        fp = ev.get("file_path")
        if not (eid and subj and tgt and rel_name and lvl and fp):
            continue
        euri = URIRef(eid)
        suri = URIRef(subj)
        turi = URIRef(tgt)
        rel_uri = RECO[rel_name]
        g.add((euri, RDF.type, RECO.RelationEvidence))
        g.add((euri, RDFS.label, Literal(f"{fp}:{ev['line_number']}" if ev.get("line_number") else fp)))
        g.add((euri, ASSESS.hasSubject, suri))
        g.add((euri, RECO.pointsAt, turi))
        g.add((euri, RECO.supportsRelation, rel_uri))
        g.add((euri, RECO.hasEvidenceLevel, RECO[lvl]))
        g.add((euri, RECO.filePath, Literal(fp, datatype=XSD.string)))
        if ev.get("line_number"):
            g.add((euri, RECO.lineNumber, Literal(int(ev["line_number"]), datatype=XSD.integer)))
        if ev.get("detail_text"):
            g.add((euri, RECO.detailText, Literal(str(ev["detail_text"]), datatype=XSD.string)))
        if suri != turi:
            g.add((suri, rel_uri, turi))

    for cg in snapshot.get("graphs") or []:
        gid = cg.get("id")
        if not gid:
            continue
        guri = URIRef(gid)
        g.add((guri, RDF.type, CMAP.CodeGraph))
        g.add((guri, RDFS.label, Literal(f"{cg.get('tool', 'graph')}:{cg.get('repo_id', '')}")))
        if cg.get("repo_id"):
            g.add((guri, CMAP.mapsRepository, URIRef(cg["repo_id"])))
        if cg.get("node_count") is not None:
            g.add((guri, CMAP.nodeCount, Literal(int(cg["node_count"]), datatype=XSD.integer)))
        if cg.get("edge_count") is not None:
            g.add((guri, CMAP.edgeCount, Literal(int(cg["edge_count"]), datatype=XSD.integer)))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    g.serialize(destination=str(out_path), format="turtle")
    return out_path
