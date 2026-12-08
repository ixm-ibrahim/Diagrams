"""Write the units of the two reviews that follow the fold (2026-11-04):
  units/d-NNN.json  every node whose kinds sit directly beneath it (a folded or hand-stated division), with its
                    division heading, statement and criterion, its kinds, the node above it, and its twin in another
                    outline when the same Arabic division stands there: do the kind names alone let a student see the
                    criterion, now that no classification row stands between the node and its kinds?
  units/g-NNN.json  every node classified in three or more ways, with its classifications: should those
                    classifications be arranged under classifications of classifications, by what they classify?
Usage: python -I -X utf8 export_fold.py
"""
from __future__ import annotations

import json
from pathlib import Path

MAP = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
UNIT_D = 14
NAMES = {"irab": "inflection", "nahw": "syntax", "sarf": "morphology"}

SUGGESTED = {   # what the user wrote in review (2026-11-04), to be weighed, not followed blindly
    "nahw:4": "the user suggested, for the kinds beneath 'Meaningful utterance': 'Words' and 'Compounds', or 'Single words' and 'Word chains' or 'Syntactic phrases', so that composition is embedded in the names",
    "nahw:451": "the user suggested 'complete sentences' and 'incomplete sentences' for the kinds beneath 'Compound' (the criterion being completeness); note that a phrase is not a sentence, so the accurate form must be found",
    "nahw:6": "the user asked why the classification 'Part of speech' is not 'Types of words'",
}


def walk(node, out, parent=None, path=()):
    out[node["id"]] = (node, parent, path)
    for c in node.get("children") or []:
        walk(c, out, node, path + (node,))


all_nodes = {}
spines = {}
for k in NAMES:
    sp = json.loads((MAP / "design" / f"spine-{k}.json").read_text(encoding="utf-8"))
    spines[k] = sp
    J = {}
    walk(sp["root"], J)
    for nid, v in J.items():
        all_nodes[nid] = (k,) + v

by_div_ar = {}
for nid, (k, n, p, path) in all_nodes.items():
    if n.get("division_ar"):
        by_div_ar.setdefault(n["division_ar"].strip(), []).append(nid)


def brief(n, pagelen=300):
    return {"id": n["id"], "en": n.get("en"), "ar": n.get("ar"), "type": n.get("type"), "page": (n.get("page") or "")[:pagelen]}


divisions = []
groups = []
for nid, (k, n, p, path) in all_nodes.items():
    kids = n.get("children") or []
    axes = [c for c in kids if c.get("type") == "axis"]
    kinds = [c for c in kids if c.get("type") in ("kind", "list")]
    if n.get("type") in ("kind",) and kinds and not axes:
        twins = [t for t in by_div_ar.get((n.get("division_ar") or "").strip(), []) if t != nid]
        rec = {
            "id": nid, "outline": NAMES[k],
            "path": " > ".join((x.get("en") or x.get("ar") or "") for x in path),
            "node": brief(n, 400),
            "above": brief(p) if p else None,
            "division": {"en": n.get("division_en"), "ar": n.get("division_ar"), "question_en": n.get("question_en"),
                         "criterion_en": n.get("criterion_en"), "criterion_ar": n.get("criterion_ar"),
                         "inferred": bool(n.get("division_inferred"))},
            "kinds": [brief(c, 200) for c in kinds],
            "twins": [{"id": t, "outline": NAMES[all_nodes[t][0]], "node_en": all_nodes[t][1].get("en"),
                       "kinds_en": [c.get("en") for c in (all_nodes[t][1].get("children") or []) if c.get("type") in ("kind", "list")]} for t in twins],
        }
        if nid in SUGGESTED:
            rec["user_suggestion"] = SUGGESTED[nid]
        divisions.append(rec)
    if len(axes) >= 3 and nid != "irab:1":
        groups.append({
            "id": nid, "outline": NAMES[k],
            "path": " > ".join((x.get("en") or x.get("ar") or "") for x in path),
            "node": brief(n, 700),
            "above": brief(p) if p else None,
            "classifications": [{"id": a["id"], "en": a.get("en"), "ar": a.get("ar"), "question_en": a.get("question_en"),
                                 "criterion_en": a.get("criterion_en"), "books": a.get("books") or [],
                                 "kinds": [{"id": c["id"], "en": c.get("en"), "ar": c.get("ar")} for c in (a.get("children") or [])]}
                                for a in axes],
            "note": SUGGESTED.get(nid, ""),
        })

(HERE / "units").mkdir(exist_ok=True)
for f in (HERE / "units").glob("*.json"):
    f.unlink()
du = [divisions[i:i + UNIT_D] for i in range(0, len(divisions), UNIT_D)]
for i, u in enumerate(du, 1):
    (HERE / "units" / f"d-{i:03d}.json").write_text(json.dumps({"unit": f"d-{i:03d}", "divisions": u}, ensure_ascii=False, indent=1), encoding="utf-8")
for i, g in enumerate(groups, 1):
    (HERE / "units" / f"g-{i:03d}.json").write_text(json.dumps({"unit": f"g-{i:03d}", "node": g}, ensure_ascii=False, indent=1), encoding="utf-8")
(HERE / "all_divisions.json").write_text(json.dumps(divisions, ensure_ascii=False, indent=1), encoding="utf-8")
lines = ["node_id\toutline\tnode_en\tdivision_en\tkinds_en"]
for d in divisions:
    lines.append("\t".join([d["id"], d["outline"], d["node"]["en"] or "", d["division"]["en"] or "", " | ".join(kd["en"] or "" for kd in d["kinds"])]))
(HERE / "divisions.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(len(divisions), "divisions in", len(du), "units;", len(groups), "nodes with three or more classifications;",
      sum(1 for d in divisions if d["twins"]), "with twins")
