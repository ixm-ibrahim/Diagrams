"""Apply the inheritance check: the decided moves of every unit (units/i-NNN.final.json where it exists, else
.sort.json) go into design/placements.json as placements:
  lift / push / move  -> {"how": "topic", "to": <node>, "group": <the ruling's group>}   the ruling changes node
  merge, and a lift that merges a restatement into the kept entry -> {"how": "same", "to": <kept ruling>}
A ruling shown here as a pointer into another outline is left alone (its home outline decides it), and a move whose
ruling, node or kept entry is not in the unit is refused; both are logged. Dependencies reported by the sorters are
collected into dependencies.txt for the user. Then hang_spines.py and build_viewer.py must be run.
Usage: python -I -X utf8 apply_inherit.py [--dry]
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
DRY = "--dry" in sys.argv
KEY = {"inflection": "irab", "syntax": "nahw", "morphology": "sarf"}

P = json.loads((MAP / "design" / "placements.json").read_text(encoding="utf-8"))
log, deps = [], []
applied = skipped = 0
for p in sorted((HERE / "units").glob("i-???.json")):
    unit = json.loads(p.read_text(encoding="utf-8"))
    f = p.with_name(p.stem + ".final.json")
    s = p.with_name(p.stem + ".sort.json")
    src = f if f.exists() else s
    if not src.exists():
        log.append(f"{p.stem}\t\tno decision")
        continue
    d = json.loads(src.read_text(encoding="utf-8"))
    k = KEY[unit["outline"]]
    nodes = {unit["owner"]["id"]} | {x["id"] for x in unit["kinds"]}
    rulings = {}
    for r in unit["owner"]["rulings"]:
        rulings[r["id"]] = (unit["owner"]["id"], r)
    for x in unit["kinds"]:
        for r in x["rulings"]:
            rulings[r["id"]] = (x["id"], r)
    for dep in d.get("dependencies") or []:
        if dep.get("note"):
            deps.append(f"{p.stem}\t{unit['owner']['id']} {unit['owner']['en']} / {unit['division']['en']}\t{dep['note']}")
    for m in d.get("moves") or []:
        rid, act, to, same = m.get("ruling", ""), m.get("action"), m.get("to", ""), m.get("same_as") or ""
        if rid not in rulings:
            log.append(f"{p.stem}\t{rid}\trefused: not a ruling of this unit")
            skipped += 1
            continue
        where, rec = rulings[rid]
        if rec.get("pointer"):
            log.append(f"{p.stem}\t{rid}\tskipped: a pointer into another outline ({act} -> {to})")
            skipped += 1
            continue
        if act in ("merge",) or (act == "lift" and same):
            keep = same
            if keep not in rulings or keep == rid:
                log.append(f"{p.stem}\t{rid}\trefused: kept entry {keep!r} not in the unit")
                skipped += 1
                continue
            pl = {"how": "same", "to": keep, "why": f"Inheritance check (2026-11-04): restates {keep} on {rulings[keep][0]}; {m.get('why', '')[:200]}"}
        else:
            if to not in nodes:
                log.append(f"{p.stem}\t{rid}\trefused: target {to!r} not in the unit")
                skipped += 1
                continue
            if to == where:
                log.append(f"{p.stem}\t{rid}\tskipped: already on {to}")
                skipped += 1
                continue
            pl = {"how": "topic", "to": to, "group": rec.get("group") or "topic",
                  "why": f"Inheritance check (2026-11-04): {act} from {where}; {m.get('why', '')[:200]}"}
        old = P[k].get(rid)
        if old and old.get("how") in ("attach", "under", "xref", "drop"):
            log.append(f"{p.stem}\t{rid}\tskipped: has a {old['how']} placement already")
            skipped += 1
            continue
        log.append(f"{p.stem}\t{rid}\t{act}\t{where} -> {pl['to']}\t{pl['how']}")
        if not DRY:
            P[k][rid] = pl
        applied += 1
(HERE / "applied.tsv").write_text("\n".join(log) + "\n", encoding="utf-8")
(HERE / "dependencies.txt").write_text("\n".join(deps) + "\n", encoding="utf-8")
print(f"{applied} moves applied, {skipped} skipped or refused, {len(deps)} dependencies noted; {'dry run' if DRY else 'written'}")
if not DRY:
    (MAP / "design" / "placements.json").write_text(json.dumps(P, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
