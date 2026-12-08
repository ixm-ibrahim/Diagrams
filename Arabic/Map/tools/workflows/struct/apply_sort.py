"""Apply the structure pass: read every unit's sorter decisions (u-NNN.sort.json) and skeptic verdicts
(u-NNN.check.json); a refuted 'same', 'kind' or 'move' falls back to a ruling of the owner, a refuted
nesting to the nesting the books gave. Writes design/rulings.json (order, nesting, group, merges) and
updates design/placements.json (kinds, moves and folds), and kind_flags.txt for review.

A target (the node a kind goes under, a move goes to, or the concept an entry restates) may be:
  a spine node of this outline or another; a concept a spine node names (then that node);
  a concept hung in this outline or another.
A target in another outline gives the concept a placement there and a pointer ("xref") here.
An entry that restates a kind (not another entry of the folder) gets a "same" placement: it is
folded into that kind. An entry that restates a concept a spine node names is attached to that node.
Usage: python -I -X utf8 apply_sort.py [--dry]"""
import json
import sys
from collections import Counter
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
HERE = Path(__file__).resolve().parent
DRY = "--dry" in sys.argv

hung = json.loads((MAP / "data" / "hung.json").read_text(encoding="utf-8"))
OUTL = hung["outlines"]
N_BOOKS = {cid: n.get("books", []) for cid, n in json.loads((MAP / "data" / "tree.json").read_text(encoding="utf-8"))["nodes"].items()}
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
RL: dict[str, dict[str, dict]] = {k: {} for k in OUTL}
stats = Counter()
flags = []
problems = []


def resolve(t: str, k: str):
    """Where a target id lives: (outline, id to place under, 'node' | 'concept'), or None."""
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


written: set[tuple[str, str]] = set()      # the placements this pass writes


def put(k: str, cid: str, rec: dict, k2: str) -> None:
    """Place cid per rec in outline k2, with a pointer in k when the target is in another outline."""
    PL.setdefault(k2, {})[cid] = rec
    written.add((k2, cid))
    if k2 != k:
        PL.setdefault(k, {})[cid] = {"how": "xref", "outline": k2, "why": rec.get("why", "")}
        written.add((k, cid))
        stats["moved to another outline"] += 1


for uf in sorted((HERE / "units").glob("u-???.json")):
    unit = json.loads(uf.read_text(encoding="utf-8"))
    sf = uf.with_name(uf.stem + ".sort.json")
    cf = uf.with_name(uf.stem + ".check.json")
    if not sf.exists():
        problems.append(f"{uf.stem}: no sorter output")
        continue
    sort = json.loads(sf.read_text(encoding="utf-8"))
    refuted: dict[str, dict[str, str]] = {}
    if cf.exists():
        for fo in json.loads(cf.read_text(encoding="utf-8")).get("folders", []):
            refuted[fo["owner"]] = {v["id"]: v["reason"] for v in fo.get("verdicts", []) if v.get("refuted")}
    by_owner = {f["owner"]["id"]: f for f in unit["folders"]}
    for fo in sort.get("folders", []):
        owner = fo["owner"]
        f = by_owner.get(owner)
        if f is None:
            problems.append(f"{uf.stem}: decisions for unknown owner {owner}")
            continue
        k = f["outline"]
        entries = {e["id"]: e for e in f["entries"]}
        ref = refuted.get(owner, {})
        decided = set()
        for d in fo.get("decisions", []):
            cid = d.get("id")
            if cid not in entries or cid in decided:
                if cid not in entries:
                    problems.append(f"{uf.stem} {owner}: decision for unknown entry {cid}")
                continue
            decided.add(cid)
            e = entries[cid]
            do = d.get("do", "ruling")
            why = (d.get("why") or "")[:300]
            group = d.get("group") if d.get("group") in ("rule", "condition", "property", "part", "topic") else None
            if cid in ref:
                stats["refuted " + do] += 1
                do = "ruling"
                d = {"group": group, "order": d.get("order"), "parent": e["parent"]}
            if do == "kind":
                under = d.get("under") or owner
                r = resolve(under, k)
                if r and r[1] != cid:
                    k2, to, _ = r
                    put(k, cid, {"how": "under", "to": to, "why": why}, k2)
                    stats["kind"] += 1
                    continue
                problems.append(f"{uf.stem} {owner}: kind {cid} under unknown {under!r}, kept as ruling")
                do = "ruling"
            if do == "move":
                r = resolve(d.get("to") or "", k)
                as_kind = d.get("as") == "kind"
                if r and r[1] != cid and not (r[0] == k and r[1] == owner and not as_kind):
                    k2, to, _ = r
                    rec = {"how": "under" if as_kind else "topic", "to": to, "why": why}
                    if not as_kind and group:
                        rec["group"] = group
                    put(k, cid, rec, k2)
                    stats["move as " + ("kind" if as_kind else "ruling")] += 1
                    continue
                if r and r[0] == k and r[1] == owner:
                    stats["move to the owner itself: a ruling"] += 1
                else:
                    problems.append(f"{uf.stem} {owner}: move {cid} to unknown {d.get('to')!r}, kept as ruling")
                do = "ruling"
            rec: dict = {}
            if do == "same":
                same = d.get("same_as") or ""
                if same == cid:
                    stats["listed twice: kept once"] += 1       # the same id reached by two paths: the top-level one stands
                    rec["parent"] = ""
                elif same in entries:
                    rec["same_as"] = same
                    stats["same"] += 1
                else:
                    r = resolve(same, k)
                    if r and r[2] == "concept":
                        put(k, cid, {"how": "same", "to": r[1], "why": why}, r[0])
                        stats["folded into a kind"] += 1
                        continue
                    if r and r[2] == "node":
                        put(k, cid, {"how": "attach", "to": r[1], "why": why}, r[0])
                        stats["attached to a spine node"] += 1
                        continue
                    problems.append(f"{uf.stem} {owner}: same_as {same!r} not found, kept as ruling")
            if group:
                rec["group"] = group
            if isinstance(d.get("order"), int) and d["order"] > 0:
                rec["order"] = d["order"]
            if "parent" not in rec:
                parent = d.get("parent") or ""
                if parent and parent not in entries:
                    problems.append(f"{uf.stem} {owner}: parent {parent!r} not in the folder, nesting kept")
                    parent = e["parent"]
                if parent != e["parent"]:
                    stats["renested"] += 1
                rec["parent"] = parent
            if "same_as" not in rec:
                stats["ruling"] += 1
            RL[k].setdefault(owner, {})[cid] = rec
        for e in f["entries"]:
            if e["id"] not in decided:
                stats["undecided (kept as the books gave)"] += 1
        for fl in fo.get("kind_flags", []) or []:
            flags.append(f"{k} {owner} ({f['owner']['en']}): {fl.get('id')}: {fl.get('problem')} -> {fl.get('suggest', '')}")

# an entry that restates an entry this pass itself placed elsewhere follows it: a fold into that entry where it now is
for k in RL:
    for owner, recs in RL[k].items():
        for cid in list(recs):
            same = recs[cid].get("same_as")
            if same and (k, same) in written:
                p = PL[k].get(same) or {}
                k2 = p.get("outline") if p.get("how") == "xref" and p.get("outline") else k
                put(k, cid, {"how": "same", "to": same, "why": "restates an entry the structure pass placed elsewhere"}, k2)
                del recs[cid]
                stats["same_as following a placed entry"] += 1

# two folders folding the same pair in opposite directions: the concept with more books stays, the other folds into it
for k in PL:
    for cid in sorted(PL[k]):
        p = PL[k].get(cid) or {}
        if p.get("how") != "same":
            continue
        t = p.get("to", "")
        q = PL[k].get(t) or {}
        if q.get("how") == "same" and q.get("to") == cid:
            keep, fold = (t, cid) if len(N_BOOKS.get(t, [])) >= len(N_BOOKS.get(cid, [])) else (cid, t)
            del PL[k][keep]
            PL[k][fold]["to"] = keep
            stats["mutual fold resolved"] += 1

# chase what moved: a pointer to an outline the concept has since left, a nesting under a concept that moved or was folded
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
                if pt.get("how") == "same" and pt.get("to") and pt["to"] != cid:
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
(HERE / "kind_flags.txt").write_text("\n".join(flags) + "\n", encoding="utf-8")
(HERE / "problems.txt").write_text("\n".join(problems) + "\n", encoding="utf-8")
print(f"{len(flags)} kind flags -> kind_flags.txt")
if not DRY:
    (MAP / "design" / "rulings.json").write_text(json.dumps(RL, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    pl_path.write_text(json.dumps(PL, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("written: design/rulings.json, design/placements.json")
else:
    print("dry run, nothing written")
