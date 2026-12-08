"""Write every classification node (axis) of the three spines, with its context, in units for the heading review:
units/h-NNN.json (16 axes each, in tree order), all_axes.json, headings.tsv (one line per axis for the unifier).
Usage: python -I -X utf8 export_heads.py"""
import json
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
HERE = Path(__file__).resolve().parent
UNIT = 16


def walk(node, out, parent=None, path=()):
    out[node["id"]] = (node, parent, path)
    for c in node.get("children") or []:
        walk(c, out, node, path + (node,))


axes_all = []
for k, name in [("irab", "inflection"), ("nahw", "syntax"), ("sarf", "morphology")]:
    sp = json.loads((MAP / "design" / f"spine-{k}.json").read_text(encoding="utf-8"))
    J = {}
    walk(sp["root"], J)
    for nid, (n, p, path) in J.items():
        if n.get("type") != "axis":
            continue
        sibs = [c for c in (p.get("children") or []) if c.get("type") == "axis" and c["id"] != nid] if p else []
        rec = {
            "id": nid, "outline": name,
            "path": " > ".join((x.get("en") or x.get("ar") or "") for x in path),
            "ar": n.get("ar"), "en": n.get("en"),
            "question_en": n.get("question_en"), "question_ar": n.get("question_ar"),
            "criterion_en": n.get("criterion_en"), "criterion_ar": n.get("criterion_ar"),
            "inferred": bool(n.get("inferred")),
            "parent": {"id": p["id"], "ar": p.get("ar"), "en": p.get("en"), "type": p.get("type"), "page": (p.get("page") or "")[:300]} if p else None,
            "sibling_classifications": [{"id": c["id"], "ar": c.get("ar"), "en": c.get("en")} for c in sibs],
            "kinds": [{"id": c["id"], "ar": c.get("ar"), "en": c.get("en"), "type": c.get("type")} for c in (n.get("children") or [])],
            "lone": not sibs,
        }
        axes_all.append(rec)

units = [axes_all[i:i + UNIT] for i in range(0, len(axes_all), UNIT)]
(HERE / "units").mkdir(exist_ok=True)
for i, u in enumerate(units, 1):
    (HERE / "units" / f"h-{i:03d}.json").write_text(json.dumps({"unit": f"h-{i:03d}", "axes": u}, ensure_ascii=False, indent=1), encoding="utf-8")
(HERE / "all_axes.json").write_text(json.dumps(axes_all, ensure_ascii=False, indent=1), encoding="utf-8")
lines = ["id\toutline\tparent_en\tcurrent_heading\tformal_statement\tkinds_en"]
for a in axes_all:
    lines.append("\t".join([a["id"], a["outline"], (a["parent"] or {}).get("en") or "", a["en"] or "", a["question_en"] or "",
                            " | ".join((kd["en"] or "") for kd in a["kinds"])]))
(HERE / "headings.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(len(axes_all), "axes in", len(units), "units;", sum(1 for a in axes_all if a["lone"]), "lone")
