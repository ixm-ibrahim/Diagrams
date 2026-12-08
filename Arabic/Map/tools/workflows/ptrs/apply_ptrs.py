"""Apply the loose-pointer pass (derived from apply_flags.py): read every unit's reviser decisions (flags/f-NNN.rev.json) and skeptic
verdicts (f-NNN.check.json); a refuted decision falls back to keep. Writes the placements into
design/placements.json: same -> a fold into the kept kind; under -> a nesting; ruling -> a 'topic'
placement with its group; move -> a nesting or a ruling elsewhere (with a pointer when the target is in
another outline); drop -> the row goes where the concept has another place.
Usage: python -I -X utf8 apply_flags.py [--dry]"""
import json
import sys
from collections import Counter
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
HERE = Path(__file__).resolve().parent
DRY = "--dry" in sys.argv

hung = json.loads((MAP / "data" / "hung.json").read_text(encoding="utf-8"))
OUTL = hung["outlines"]
_TREE = json.loads((MAP / "data" / "tree.json").read_text(encoding="utf-8"))["nodes"]
N_BOOKS = {cid: n.get("books", []) for cid, n in _TREE.items()}
N_EV = {cid: len(n.get("evidence") or []) for cid, n in _TREE.items()}   # a row without evidence has no definition


def weight(cid: str) -> tuple:
    """Which of two rows folded into each other stays: the one with a definition, then the one with more books."""
    return (1 if N_EV.get(cid, 0) else 0, len(N_BOOKS.get(cid, [])))
spine_of = {k: set(o["nodes"]) for k, o in OUTL.items()}
hung_in: dict[str, list[str]] = {}
for k, o in OUTL.items():
    for cid in o["inside"]:
        if cid not in o["nodes"]:
            hung_in.setdefault(cid, []).append(k)
attached_in: dict[str, tuple[str, str]] = {}
for k, o in OUTL.items():
    for cid, sid in o["attached"].items():
        attached_in.setdefault(cid, (k, sid))
pl_path = MAP / "design" / "placements.json"
PL = json.loads(pl_path.read_text(encoding="utf-8"))
stats = Counter()
problems = []
log = []
CUR_OWNER = ""
SRC: dict = {}


def resolve(t: str, k: str):
    if not t:
        return None
    if t in spine_of[k]:
        return (k, t, "node")
    for k2 in OUTL:
        if t in spine_of[k2]:
            return (k2, t, "node")
    if t in attached_in:
        k2, sid = attached_in[t]
        return (k2, sid, "node")
    ks = hung_in.get(t, [])
    if k in ks:
        return (k, t, "concept")
    if ks:
        return (ks[0], t, "concept")
    return None


def put(k: str, cid: str, rec: dict, k2: str) -> None:
    prev = PL.setdefault(k2, {}).get(cid) or {}
    if prev.get("how") == "attach" and rec.get("how") != "attach":   # it already stands for a spine node there
        log.append(f"{k2} {cid}: {rec.get('how')} not written, the concept stands for a spine node")
        return
    PL[k2][cid] = rec
    if k2 != k:   # sent to another outline: the link row here goes (the concept keeps its row there)
        PL.setdefault(k, {})[cid] = {"how": "drop", "from": [CUR_OWNER], "why": "its place is in another outline: " + rec.get("why", "")}
        stats["moved to another outline"] += 1


for uf in sorted((HERE / "ptrs").glob("p-???.json")):
    unit = json.loads(uf.read_text(encoding="utf-8"))
    rf = uf.with_name(uf.stem + ".rev.json")
    cf = uf.with_name(uf.stem + ".check.json")
    if not rf.exists():
        problems.append(f"{uf.stem}: no reviser output")
        continue
    rev = json.loads(rf.read_text(encoding="utf-8"))
    refuted: dict[str, dict[str, str]] = {}
    if cf.exists():
        for o in json.loads(cf.read_text(encoding="utf-8")).get("owners", []):
            refuted[o["owner"]] = {v["id"]: v["reason"] for v in o.get("verdicts", []) if v.get("refuted")}
    by_owner = {o["owner"]["id"]: o for o in unit["owners"]}
    for o in rev.get("owners", []):
        owner = o["owner"]
        CUR_OWNER = owner
        u = by_owner.get(owner)
        if u is None:
            problems.append(f"{uf.stem}: decisions for unknown owner {owner}")
            continue
        k = u["outline"]
        flagged = {f["id"] for f in u["pointers"]}
        # a reviser may also decide an unflagged row of the owner (a duplicate the flag named as the
        # row to fold); accepted when it is one of the owner's kinds and the skeptic did not refute it
        kinds_here = set()
        for kd in u["owner"].get("bold_kinds_beneath", []) + u["owner"].get("designed_children", []):
            kinds_here.add(kd["id"])
            for kd2 in kd.get("kinds", []) or []:
                kinds_here.add(kd2["id"] if isinstance(kd2, dict) else kd2)
        ref = refuted.get(owner, {})
        decided = set()
        for d in o.get("decisions", []):
            cid = d.get("id")
            if cid in decided:
                continue
            if cid not in flagged:
                if cid in kinds_here and cid not in ref:
                    stats["extra (unflagged kind decided)"] += 1
                else:
                    problems.append(f"{uf.stem} {owner}: decision for unflagged {cid}")
                    continue
            decided.add(cid)
            do = d.get("do", "keep")
            why = (d.get("why") or "")[:300]
            group = d.get("group") if d.get("group") in ("rule", "condition", "property", "part", "topic") else None
            if cid in ref:
                stats["refuted " + do] += 1
                log.append(f"{k} {owner} {cid}: {do} refuted: {ref[cid][:200]}")
                continue
            if any(cid in spine_of[k3] for k3 in spine_of):   # a spine node: the design itself changes, by hand
                log.append(f"{k} {owner} {cid}: spine node, {do} {d.get('to', '')!r} is a design change applied by hand: {why[:200]}")
                stats["spine node (design change by hand)"] += 1
                for k3 in list(PL):
                    PL[k3].pop(cid, None)
                continue
            if do == "keep":
                stats["keep"] += 1
                continue
            if do == "drop":
                prev = PL.setdefault(k, {}).get(cid) or {}
                if prev.get("how") == "drop":            # decided under another owner too: both rows go
                    prev["from"] = sorted(set(prev.get("from") or []) | {owner})
                    prev["why"] = (prev.get("why", "") + " | " + why)[:700]
                elif prev.get("how") in ("attach", "same", "under", "topic"):
                    log.append(f"{k} {owner} {cid}: drop not written, the earlier decision ({prev.get('how')}) stands")
                else:
                    PL[k][cid] = {"how": "drop", "from": [owner], "why": why}
                stats["drop"] += 1
                continue
            to = d.get("to") or ""
            if do == "ruling" and not to:
                to = owner
            r = resolve(to, k)
            if r is None or r[1] == cid:
                problems.append(f"{uf.stem} {owner}: {do} {cid} -> unknown {to!r}, kept")
                continue
            k2, tgt, what = r
            if do == "same":
                if what == "node":
                    put(k, cid, {"how": "attach", "to": tgt, "why": why}, k2)
                    stats["same: attached to a spine node"] += 1
                else:
                    put(k, cid, {"how": "same", "to": tgt, "why": why}, k2)
                    SRC[(k2, cid)] = f"{uf.stem} {owner}"
                    stats["same"] += 1
            elif do == "under" or (do == "move" and d.get("as") == "kind"):
                put(k, cid, {"how": "under", "to": tgt, "why": why}, k2)
                stats[do] += 1
            elif do in ("ruling", "move"):
                rec = {"how": "topic", "to": tgt, "why": why}
                if group:
                    rec["group"] = group
                put(k, cid, rec, k2)
                stats[do if do == "ruling" else "move as ruling"] += 1
            else:
                problems.append(f"{uf.stem} {owner}: unknown action {do!r} for {cid}")
        for f in u["pointers"]:
            if f["id"] not in decided:
                stats["undecided"] += 1

# two folds in opposite directions: the concept with a definition stays, then the one with more books
for k in PL:
    for cid in sorted(PL[k]):
        p = PL[k].get(cid) or {}
        if p.get("how") != "same":
            continue
        t = p.get("to", "")
        q = PL[k].get(t) or {}
        if q.get("how") == "same" and q.get("to") == cid:
            keep, fold = (t, cid) if weight(t) >= weight(cid) else (cid, t)
            log.append(f"mutual fold in {k}: {cid} -> {t} ({SRC.get((k, cid), '?')}, {len(N_BOOKS.get(cid, []))} books) and {t} -> {cid} ({SRC.get((k, t), '?')}, {len(N_BOOKS.get(t, []))} books): {keep} stays")
            del PL[k][keep]
            PL[k][fold]["to"] = keep
            stats["mutual fold resolved"] += 1

# chase what moved
for _ in range(6):
    changed = False
    for k in list(PL):
        for cid, p in list(PL[k].items()):
            how = p.get("how")
            if how == "xref":
                k2 = p.get("outline")
                p2 = (PL.get(k2) or {}).get(cid) or {}
                if p2.get("how") == "xref" and p2.get("outline") and p2["outline"] != k:
                    p["outline"] = p2["outline"]
                    changed = True
                    stats["pointer chain shortened"] += 1
                continue
            if how in ("under", "topic", "same") and p.get("to"):
                pt = PL[k].get(p["to"]) or {}
                if pt.get("how") == "attach" and pt.get("to"):   # the target now stands for a spine node
                    if how == "same":
                        PL[k][cid] = {"how": "attach", "to": pt["to"], "why": p.get("why", "")}
                    else:
                        p["to"] = pt["to"]
                    changed = True
                    stats["target attached: goes to its spine node"] += 1
                elif pt.get("how") == "same" and pt.get("to") and pt["to"] != cid:
                    p["to"] = pt["to"]
                    changed = True
                    stats["target folded: follows the kept concept"] += 1
                elif pt.get("how") == "xref" and pt.get("outline") and pt["outline"] != k:
                    k2 = pt["outline"]
                    PL.setdefault(k2, {})[cid] = dict(p)
                    PL[k][cid] = {"how": "xref", "outline": k2, "why": p.get("why", "")}
                    changed = True
                    stats["follows its target to another outline"] += 1
    if not changed:
        break

print(dict(stats))
print(f"{len(problems)} problems")
for p in problems[:40]:
    print("  ", p)
(HERE / "ptrs_problems.txt").write_text("\n".join(problems) + "\n", encoding="utf-8")
(HERE / "ptrs_refuted.txt").write_text("\n".join(log) + "\n", encoding="utf-8")
if not DRY:
    pl_path.write_text(json.dumps(PL, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("written: design/placements.json")
else:
    print("dry run, nothing written")
