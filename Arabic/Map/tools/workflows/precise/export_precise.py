"""Write the units of the precision sweep (2026-11-04, after the eighth review's hand edits):
  units/p-NNN.json  six classifications each: every classification row (an axis) and every folded division, with
                    its heading, statement and criterion and the kinds beneath it, in English and Arabic, so that
                    a reader can replace the everyday words that do not name the grammatical notion exactly
                    ('show', 'keep', 'place', 'find', 'what it is') with the exact ones.
  units/p-guide-N.json  one per guide, with every step.
Usage: python -I -X utf8 export_precise.py
"""
from __future__ import annotations

import json
from pathlib import Path

MAP = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
UNIT = 6
NAMES = {"irab": "inflection", "nahw": "syntax", "sarf": "morphology"}


def walk(node, out, parent=None, path=()):
    out[node["id"]] = (node, parent, path)
    for c in node.get("children") or []:
        walk(c, out, node, path + (node,))


def brief(n, pagelen):
    d = {"id": n["id"], "en": n.get("en"), "ar": n.get("ar"), "type": n.get("type"), "page": (n.get("page") or "")[:pagelen]}
    if n.get("division_en"):
        d["division_en"] = n["division_en"]
    return d


classifications = []
guides = []
for k in NAMES:
    sp = json.loads((MAP / "design" / f"spine-{k}.json").read_text(encoding="utf-8"))
    J = {}
    walk(sp["root"], J)
    for nid, (n, p, path) in J.items():
        kids = n.get("children") or []
        if n.get("type") == "guide":
            steps = []

            def grab(s, depth):
                steps.append({"id": s["id"], "en": s.get("en"), "ar": s.get("ar"), "depth": depth, "page": (s.get("page") or "")[:240]})
                for c in s.get("children") or []:
                    grab(c, depth + 1)
            for c in kids:
                grab(c, 1)
            guides.append({"id": nid, "outline": NAMES[k], "node": brief(n, 500), "steps": steps})
            continue
        is_axis = n.get("type") == "axis"
        is_folded = bool(n.get("division_en") or n.get("division_ar"))
        if not (is_axis or is_folded):
            continue
        kinds = [c for c in kids if c.get("type") in ("kind", "list", "axis")]
        classifications.append({
            "id": nid, "outline": NAMES[k],
            "path": " > ".join((x.get("en") or x.get("ar") or "") for x in path),
            "node": brief(n, 360),
            "row": "classification row" if is_axis else "node whose kinds sit directly beneath it (its card says 'Its kinds, sorted by: <division>')",
            "heading": {"en": n.get("en") if is_axis else n.get("division_en"), "ar": n.get("ar") if is_axis else n.get("division_ar"),
                        "question_en": n.get("question_en"), "question_ar": n.get("question_ar"),
                        "criterion_en": n.get("criterion_en"), "criterion_ar": n.get("criterion_ar")},
            "kinds": [brief(c, 160) for c in kinds],
        })

(HERE / "units").mkdir(exist_ok=True)
for f in (HERE / "units").glob("*.json"):
    f.unlink()
units = [classifications[i:i + UNIT] for i in range(0, len(classifications), UNIT)]
for i, u in enumerate(units, 1):
    (HERE / "units" / f"p-{i:03d}.json").write_text(json.dumps({"unit": f"p-{i:03d}", "classifications": u}, ensure_ascii=False, indent=1), encoding="utf-8")
for i, g in enumerate(guides, 1):
    (HERE / "units" / f"p-guide-{i}.json").write_text(json.dumps({"unit": f"p-guide-{i}", "guide": g}, ensure_ascii=False, indent=1), encoding="utf-8")
lines = ["id\toutline\theading_en\tkinds_en"]
for c in classifications:
    lines.append("\t".join([c["id"], c["outline"], c["heading"]["en"] or "", " | ".join(kd["en"] or "" for kd in c["kinds"])]))
(HERE / "classifications.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(len(classifications), "classifications in", len(units), "units;", len(guides), "guides")
