"""Write the units of the inheritance check (2026-11-04): for every classification of the hung outlines (a
classification row, or a node whose kinds sit directly beneath it), the node that owns it with its rulings, and each
kind beneath with its rulings, so that a reader can ask: is a ruling repeated on every kind one that belongs to the
node above (lift it); does a kind's ruling merely restate one the node above already carries (merge it); does a
ruling sit on the wrong kind (move it); does a ruling of the node above in fact hold for one kind only (push it)?
Each ruling is given with its names, group, best definition and number of cases.
Usage: python -I -X utf8 export_inherit.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(MAP / "tools"))
from assemble import best_definition  # noqa: E402

NAMES = {"irab": "inflection", "nahw": "syntax", "sarf": "morphology"}
TEXT = 240

tree = json.loads((MAP / "data" / "tree.json").read_text(encoding="utf-8"))
N, E = tree["nodes"], tree["children"]
EN = json.loads((MAP / "data" / "english.json").read_text(encoding="utf-8"))
hung = json.loads((MAP / "data" / "hung.json").read_text(encoding="utf-8"))
titles = {b["book_id"]: b["title"] for b in json.loads((MAP / "data" / "catalogue.json").read_text(encoding="utf-8"))}


def ruling(o, e):
    cid = e["id"]
    n = N.get(cid)
    if not n:
        return None
    d_ar, d_en, b = best_definition(n, [0, 0])
    cases = [x for x in o["edges"].get(cid, []) if x.get("rl") == "case"]
    subs = [x for x in o["edges"].get(cid, []) if x.get("rl") and x.get("rl") != "case"]
    return {"id": cid, "en": EN.get(cid) or n.get("en", ""), "ar": n["name"], "group": e.get("rl"),
            "books": len(n.get("books", [])), "definition_ar": (d_ar or "")[:TEXT], "definition_en": (d_en or "")[:TEXT],
            "cases": len(cases), "sub_rulings": len(subs), "pointer": bool(e.get("xref")),
            "also": [EN.get(a) or N.get(a, {}).get("en", "") for a in (e.get("also") or [])][:6]}


def node_brief(o, sid, pagelen=350):
    rec = o["nodes"][sid]
    return {"id": sid, "en": rec["en"], "ar": rec["ar"], "type": rec["type"], "page": (rec.get("page") or "")[:pagelen]}


units = []
for k, o in hung["outlines"].items():
    nodes, edges = o["nodes"], o["edges"]
    parent_of = {}
    for pid, lst in edges.items():
        for e in lst:
            parent_of.setdefault(e["id"], pid)

    def rulings_of(sid):
        return [r for r in (ruling(o, e) for e in edges.get(sid, []) if e.get("rl") and e["rl"] != "case") if r]

    for sid, rec in nodes.items():
        if rec["type"] not in ("kind", "axis"):
            continue
        kids = [e["id"] for e in edges.get(sid, []) if e["id"] in nodes and nodes[e["id"]]["type"] in ("kind", "list")]
        if len(kids) < 2:
            continue
        if rec["type"] == "axis":
            owner = parent_of.get(sid)
            if not owner or owner not in nodes:
                continue
            division = {"id": sid, "en": rec["en"], "ar": rec["ar"], "question_en": rec.get("question_en", ""), "criterion_en": rec.get("criterion_en", "")}
        else:
            owner = sid
            division = {"id": sid, "en": rec.get("division_en", ""), "ar": rec.get("division_ar", ""), "question_en": rec.get("question_en", ""), "criterion_en": rec.get("criterion_en", "")}
        own = rulings_of(owner)
        kinds = []
        for c in kids:
            kinds.append({**node_brief(o, c, 260), "rulings": rulings_of(c)})
        n_rl = len(own) + sum(len(x["rulings"]) for x in kinds)
        if n_rl == 0:
            continue
        units.append({"outline": NAMES[k], "owner": {**node_brief(o, owner), "rulings": own}, "division": division, "kinds": kinds, "rulings_in_play": n_rl})

units.sort(key=lambda u: (u["outline"], u["owner"]["id"]))
(HERE / "units").mkdir(exist_ok=True)
for f in (HERE / "units").glob("*.json"):
    f.unlink()
for i, u in enumerate(units, 1):
    u["unit"] = f"i-{i:03d}"
    (HERE / "units" / f"i-{i:03d}.json").write_text(json.dumps(u, ensure_ascii=False, indent=1), encoding="utf-8")
lines = ["unit\toutline\towner\towner_en\tdivision_en\tkinds\trulings_in_play"]
for u in units:
    lines.append("\t".join([u["unit"], u["outline"], u["owner"]["id"], u["owner"]["en"], u["division"]["en"] or "", str(len(u["kinds"])), str(u["rulings_in_play"])]))
(HERE / "index.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(len(units), "units;", sum(u["rulings_in_play"] for u in units), "rulings in play; largest", max(u["rulings_in_play"] for u in units))
