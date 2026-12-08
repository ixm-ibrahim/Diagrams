"""Read the three lenses' verdicts on the precision sweep (verify/v-NNN.{grammarian,student,consistency}.json)
and decide: a change refuted ('revert') by two or three lenses is reverted (written to refuted.tsv, the
exclude list of apply_precise.py); a change refuted by one lens, or amended by any, is listed with the
reasons in review.tsv for a hand decision. Usage: python -I -X utf8 decide_verify.py
"""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
V = HERE / "verify"
LENSES = ("grammarian", "student", "consistency")

changes = {}
for p in sorted(V.glob("v-*.json")):
    if p.name.count(".") != 1:
        continue
    for c in json.loads(p.read_text(encoding="utf-8"))["changes"]:
        changes[(c["id"], c["field"])] = c
verdicts = defaultdict(dict)  # (id, field) -> lens -> verdict dict
missing = []
for p in sorted(V.glob("v-*.json")):
    if p.name.count(".") != 1:
        continue
    for lens in LENSES:
        f = V / f"{p.stem}.{lens}.json"
        if not f.exists():
            missing.append(f.name)
            continue
        for v in json.loads(f.read_text(encoding="utf-8")).get("verdicts") or []:
            verdicts[(v.get("id"), v.get("field"))][lens] = v

refuted, review = [], []
counts = defaultdict(int)
for key, ch in changes.items():
    vs = verdicts.get(key, {})
    rev = [l for l in LENSES if vs.get(l, {}).get("verdict") == "revert"]
    amend = [l for l in LENSES if vs.get(l, {}).get("verdict") == "amend"]
    absent = [l for l in LENSES if l not in vs]
    counts[(len(rev), len(amend))] += 1
    if len(rev) >= 2:
        refuted.append((key, rev, [vs[l]["reason"] for l in rev]))
    elif rev or amend:
        review.append((key, rev, amend, {l: vs[l] for l in rev + amend}))
    if absent:
        counts["absent"] += 1

lines = ["id\tfield\tlenses\treasons"]
for (nid, field), rev, reasons in refuted:
    lines.append("\t".join([nid, field, ",".join(rev), " || ".join(r.replace("\n", " ") for r in reasons)]))
(HERE / "refuted.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")
lines = ["id\tar\tfield\tbefore\tafter\trevert_by\tamend_by\tdetail"]
for (nid, field), rev, amend, d in review:
    ch = changes[(nid, field)]
    detail = " || ".join(f"{l}: {v['verdict']}: {v.get('reason', '')}" + (f" => {v.get('better', '')}" if v.get("verdict") == "amend" else "") for l, v in d.items())
    lines.append("\t".join([nid, ch["ar"], field, ch["before"], ch["after"], ",".join(rev), ",".join(amend), detail]).replace("\n", " "))
(HERE / "review.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"{len(changes)} changes; {len(refuted)} refuted by two or three lenses; {len(review)} for hand review; verdict files missing: {missing or 'none'}")
print("(reverts, amends) -> count:", {str(k): v for k, v in sorted(counts.items(), key=str)})
