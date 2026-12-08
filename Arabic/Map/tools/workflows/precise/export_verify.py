"""Write the units of the verification pass over the precision sweep (2026-11-04): the net change of every
field the sweep touched (the text before the run and the text after unit + unifier), with the classification
or guide it sits in for context, fifteen changes per unit, into verify/v-NNN.json. Run after
apply_precise.py --dry (reads precise_changes.tsv).
Usage: python -I -X utf8 export_verify.py
"""
from __future__ import annotations

import csv
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
UNIT = 15

rows = list(csv.reader(open(HERE / "precise_changes.tsv", encoding="utf-8"), delimiter="\t"))[1:]
net = {}
order = []
for unit, nid, ar, field, old, new, why in rows:
    key = (nid, field)
    if key not in net:
        net[key] = {"id": nid, "ar": ar, "field": field, "before": old, "after": new, "why": why, "units": [unit]}
        order.append(key)
    else:
        net[key]["after"] = new
        net[key]["units"].append(unit)
        net[key]["why"] = net[key]["why"] + " || " + why
changes = [net[k] for k in order if net[k]["before"].strip() != net[k]["after"].strip()]

# context: the classification record (node, heading, kinds) or the guide record that holds the node
ctx_by_node = {}
ctx_by_kind = {}
guide_by_step = {}
for p in sorted(HERE.glob("units/p-*.json")):
    if p.name.count(".") != 1:
        continue
    d = json.loads(p.read_text(encoding="utf-8"))
    for c in d.get("classifications") or []:
        ctx_by_node.setdefault(c["id"], c)
        for kd in c.get("kinds") or []:
            ctx_by_kind.setdefault(kd["id"], c)
    g = d.get("guide")
    if g:
        for s in g["steps"]:
            guide_by_step[s["id"]] = g


def trim(c):
    return {"id": c["id"], "outline": c["outline"], "path": c["path"], "node": c["node"], "row": c["row"],
            "heading": c["heading"], "kinds": [{"id": k["id"], "en": k["en"], "ar": k["ar"], "page": (k.get("page") or "")[:120]} for k in c.get("kinds") or []]}


for ch in changes:
    nid = ch["id"]
    if nid in guide_by_step:
        g = guide_by_step[nid]
        ch["context"] = {"guide": g["node"]["en"], "outline": g["outline"], "steps": [{"id": s["id"], "en": s["en"], "ar": s["ar"], "depth": s["depth"]} for s in g["steps"]]}
    elif nid in ctx_by_node:
        ch["context"] = trim(ctx_by_node[nid])
    elif nid in ctx_by_kind:
        ch["context"] = {"as_kind_of": trim(ctx_by_kind[nid])}
    else:
        ch["context"] = {}

out = HERE / "verify"
out.mkdir(exist_ok=True)
for f in out.glob("v-*.json"):
    f.unlink()
units = [changes[i:i + UNIT] for i in range(0, len(changes), UNIT)]
for i, u in enumerate(units, 1):
    (out / f"v-{i:03d}.json").write_text(json.dumps({"unit": f"v-{i:03d}", "changes": u}, ensure_ascii=False, indent=1), encoding="utf-8")
print(len(changes), "net changes in", len(units), "units")
