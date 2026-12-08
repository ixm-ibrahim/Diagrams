"""Write the data files behind viewer.html: a compact copy of the concepts
(names, English, books, tags, parent links with their notes), the three hung
outlines from data/hung.json (the spine nodes, and the links of each outline),
and, separately, every book's wording for each concept. Both are plain
JavaScript files so the viewer works when opened straight from disk.

Usage: python -I -X utf8 build_viewer.py   (after hang_spines.py)
Writes data/viewer_data.js and data/viewer_evidence.js
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bundle_senses import heading_titles  # noqa: E402
from common import DATA  # noqa: E402


def compact(e: dict) -> dict:
    out = {"i": e["id"], "r": e.get("relation", "")}
    for src, dst in (("khilaf", "k"), ("confidence", "c"), ("note", "t"), ("definition", "f")):
        if e.get(src):
            out[dst] = e[src]
    if e.get("xref"):
        out["x"] = 1
    if e.get("placed"):
        out["w"] = e["placed"]
    if e.get("rl"):          # a ruling of the node above (rule, condition, property, part, topic) or a case inside one
        out["g"] = e["rl"]
    if e.get("same"):        # restates that other ruling: folded into it in the card
        out["s"] = e["same"]
    if e.get("also"):        # concepts folded into this one (a "same" placement): shown in its card
        out["al"] = e["also"]
    return out


def main() -> None:
    tree = json.loads((DATA / "tree.json").read_text(encoding="utf-8"))
    if (DATA / "english.json").exists():
        for cid, en in json.loads((DATA / "english.json").read_text(encoding="utf-8")).items():
            if cid in tree["nodes"] and en:
                tree["nodes"][cid]["en"] = en
    hung = json.loads((DATA / "hung.json").read_text(encoding="utf-8"))
    domains = json.loads((DATA / "domains.json").read_text(encoding="utf-8")) if (DATA / "domains.json").exists() else {}
    cat = json.loads((DATA / "catalogue.json").read_text(encoding="utf-8"))
    titles = {b["book_id"]: b["title"] for b in cat}
    heads = heading_titles()
    nodes = {}
    evidence = {}
    for cid, n in tree["nodes"].items():
        nodes[cid] = {
            "n": n["name"],
            "a": [{"ar": x["ar"], "b": x.get("books", [])} for x in n["names"][:12]],
            "e": n.get("en", ""),
            "b": n.get("books", []),
            "d": domains.get(cid, []),
            "p": [p["ar"] for p in n.get("parents", [])][:6],
            "v": [],
        }
        rows = []
        for e in n.get("evidence", []):
            rows.append({"b": e["book_id"], "h": e["heading_id"], "c": heads.get((e["book_id"], e["heading_id"]), ""),
                         "t": e["term_ar"], "d": e.get("definition_ar", ""), "de": e.get("definition_en", ""),
                         "k": e.get("kinds_ar", []), "kh": e.get("khilaf", ""), "ed": bool(e.get("from_editor")),
                         "pa": e.get("parent_ar", ""), "r": e.get("relation", "")})
        if rows:
            evidence[cid] = rows
    edges = {pid: [compact(c) for c in lst] for pid, lst in tree["children"].items()}

    # the hung outlines: spine nodes join the node table; each outline carries its own links
    views, vedges, at = {}, {}, {}
    for k, o in hung["outlines"].items():
        views[k] = {"title": o["title"], "title_en": o["title_en"], "intro": o["intro"], "intro_ar": o["intro_ar"],
                    "roots": [o["root"]], "tag": k, "stats": o["stats"]}
        for sid, rec in o["nodes"].items():
            nodes[sid] = {"n": rec["ar"], "a": [], "e": rec["en"], "b": rec["books"], "d": [], "p": [], "v": [k],
                          "t": rec["type"], "pg": rec["page"], "cr": rec["criterion_ar"], "ce": rec["criterion_en"],
                          "q": rec.get("question_ar", ""), "qe": rec.get("question_en", ""), "rt": rec.get("refers_to") or [],
                          "inf": rec["inferred"], "m": rec["members"], "at": rec["ids"],
                          "dv": rec.get("division_en", ""), "dva": rec.get("division_ar", ""), "dpg": rec.get("division_page", ""),
                          "dbk": rec.get("division_books") or [], "dinf": bool(rec.get("division_inferred"))}
        for cid in list(o["inside"]) + list(o["attached"]):
            if cid in nodes and "t" not in nodes[cid] and k not in nodes[cid]["v"]:
                nodes[cid]["v"].append(k)
        vedges[k] = {pid: [compact(c) for c in lst] for pid, lst in o["edges"].items()}
        at[k] = o["attached"]
    # the alternative English names (data/english_alts.json, written by build_alts.py): by Arabic term and by node id
    alts = json.loads((DATA / "english_alts.json").read_text(encoding="utf-8")) if (DATA / "english_alts.json").exists() else {"by_ar": {}, "by_id": {}}
    data = {"nodes": nodes, "edges": edges, "vedges": vedges, "at": at, "roots": tree["roots"], "views": views,
            "unplaced": hung["unplaced"], "books": {str(k): v for k, v in titles.items()}, "alts": alts}
    (DATA / "viewer_data.js").write_text("window.MAP_DATA = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    (DATA / "viewer_evidence.js").write_text("window.MAP_EVIDENCE = " + json.dumps(evidence, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    spine = sum(1 for n in nodes.values() if "t" in n)
    print(len(nodes) - spine, "concepts +", spine, "spine nodes;", sum(len(v) for v in edges.values()), "merged links;",
          {k: sum(len(v) for v in e.values()) for k, e in vedges.items()}, "outline links;", sum(len(v) for v in evidence.values()), "evidence rows")
    print("sizes:", (DATA / "viewer_data.js").stat().st_size // 1024, "KB data,", (DATA / "viewer_evidence.js").stat().st_size // 1024, "KB evidence")


if __name__ == "__main__":
    main()
