"""Export, for the kind-flags pass, every node whose kinds the structure pass flagged, and every kind it
left loose beneath a classification node that has designed kinds: the owner with its path, its kinds
(two levels), its rulings, each flagged concept with the books' wording and its other places, and the
flags. Units of up to UNIT flags, an owner never split -> struct/flags/f-NNN.json; an index of every
node per outline -> struct/index-<k>.tsv.
Usage: python -I -X utf8 export_flags.py"""
import json
import sys
from collections import defaultdict
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
sys.path.insert(0, str(MAP / "tools"))
from assemble import best_definition  # noqa: E402

HERE = Path(__file__).resolve().parent
UNIT = 20
NAMES = {"irab": "inflection", "nahw": "syntax", "sarf": "morphology"}

tree = json.loads((MAP / "data" / "tree.json").read_text(encoding="utf-8"))
N = tree["nodes"]
english = json.loads((MAP / "data" / "english.json").read_text(encoding="utf-8"))
hung = json.loads((MAP / "data" / "hung.json").read_text(encoding="utf-8"))
OUTL = hung["outlines"]
PL = json.loads((MAP / "design" / "placements.json").read_text(encoding="utf-8"))
titles = {b["book_id"]: b["title"] for b in json.loads((MAP / "data" / "catalogue.json").read_text(encoding="utf-8"))}


def cen(cid: str) -> str:
    return english.get(cid) or N[cid].get("en", "")


def cdef(cid: str, n: int = 240):
    d_ar, d_en, b = best_definition(N[cid], [0, 0])
    if not d_ar:
        return None
    return {"ar": d_ar[:n], "en": d_en[:n], "book": titles.get(b, b)}


# the flags: the sorter's, then the loose kinds
flags: dict[tuple[str, str], list[dict]] = defaultdict(list)
for sf in sorted((HERE / "units").glob("u-???.sort.json")):
    uf = sf.with_name(sf.name.replace(".sort.json", ".json"))
    unit = json.loads(uf.read_text(encoding="utf-8"))
    sort = json.loads(sf.read_text(encoding="utf-8"))
    by_owner = {f["owner"]["id"]: f for f in unit["folders"]}
    for fo in sort.get("folders", []):
        f = by_owner.get(fo["owner"])
        if f is None:
            continue
        for fl in fo.get("kind_flags") or []:
            if fl.get("id"):
                flags[(f["outline"], fo["owner"])].append({"id": fl["id"], "problem": fl.get("problem", ""), "suggest": fl.get("suggest", "")})
LOOSE = ("A kind hung directly beneath a classification node that already has designed kinds. The node sorts by one criterion, "
         "so this concept must be a sub-kind or an instance of one of the designed kinds, or a ruling of the node (a division by "
         "another criterion is a property shown in the card), or belong elsewhere.")
n_loose = 0
for k, o in OUTL.items():
    nodes, edges = o["nodes"], o["edges"]
    for sid in nodes:
        lst = edges.get(sid, [])
        if not any(e["id"] in nodes for e in lst):
            continue
        for e in lst:
            if e["id"] not in nodes and not e.get("rl") and not e.get("xref"):
                if not any(fl["id"] == e["id"] for fl in flags[(k, sid)]):
                    flags[(k, sid)].append({"id": e["id"], "problem": LOOSE, "suggest": "", "loose": True})
                    n_loose += 1

owners = []
for (k, owner), fls in sorted(flags.items()):
    o = OUTL[k]
    nodes, edges = o["nodes"], o["edges"]
    parent_of: dict[str, str] = {}
    for pid, lst in edges.items():
        for e in lst:
            parent_of.setdefault(e["id"], pid)

    def label(i: str) -> tuple[str, str, str]:
        if i in nodes:
            return nodes[i]["ar"], nodes[i]["en"], nodes[i]["type"]
        if i in N:
            return N[i]["name"], cen(i), "concept"
        return i, "", "?"

    path = []
    p = parent_of.get(owner)
    while p and len(path) < 6:
        ar, en, typ = label(p)
        path.insert(0, {"id": p, "ar": ar, "en": en, "type": typ})
        p = parent_of.get(p)
    if owner in nodes:
        r = nodes[owner]
        own = {"id": owner, "what": "spine node", "type": r["type"], "ar": r["ar"], "en": r["en"],
               "page": (r.get("page") or "")[:500], "question_en": r.get("question_en", ""), "criterion_en": r.get("criterion_en", "")}
    else:
        own = {"id": owner, "what": "book concept", "type": "concept", "ar": N[owner]["name"], "en": cen(owner),
               "books": len(N[owner]["books"]), "def": cdef(owner, 300)}
    kinds = []
    for e in edges.get(owner, []):
        if e.get("rl"):
            continue
        cid = e["id"]
        ar, en, typ = label(cid)
        row = {"id": cid, "ar": ar, "en": en, "type": typ, "relation": e.get("relation", ""), "xref": bool(e.get("xref"))}
        if cid in nodes:
            if nodes[cid].get("criterion_en"):
                row["criterion_en"] = nodes[cid]["criterion_en"]
        elif cid in N:
            row["books"] = len(N[cid]["books"])
            if not e.get("xref"):
                row["def"] = cdef(cid, 160)
        if e.get("placed"):
            row["placed"] = e["placed"][:160]
        if e.get("also"):
            row["folded_into_it"] = e["also"]
        kids = []
        for ch in edges.get(cid, []):
            if ch.get("rl"):
                continue
            a2, e2, t2 = label(ch["id"])
            kids.append({"id": ch["id"], "ar": a2, "en": e2, "type": t2, "xref": bool(ch.get("xref"))})
        row["kinds"] = kids[:16]
        row["rulings_n"] = sum(1 for ch in edges.get(cid, []) if ch.get("rl"))
        kinds.append(row)
    rulings = []
    for e in edges.get(owner, []):
        if e.get("rl"):
            ar, en, _ = label(e["id"])
            rulings.append({"id": e["id"], "ar": ar, "en": en, "group": e["rl"], "xref": bool(e.get("xref"))})
    flagged = []
    seen = set()
    for fl in fls:
        cid = fl["id"]
        if cid in seen:
            continue
        seen.add(cid)
        if cid in nodes:
            flagged.append({"id": cid, "what": "spine node", "ar": nodes[cid]["ar"], "en": nodes[cid]["en"], "type": nodes[cid]["type"]})
            continue
        if cid not in N:
            flagged.append({"id": cid, "missing": True})
            continue
        n = N[cid]
        ev = []
        for x in n.get("evidence", [])[:4]:
            ev.append({"book": titles.get(x["book_id"], x["book_id"]), "term": x.get("term_ar", ""), "under": x.get("parent_ar", ""),
                       "relation": x.get("relation", ""), "def": (x.get("definition_ar") or "")[:300], "kinds": (x.get("kinds_ar") or [])[:8]})
        here = [pid for pid, lst in edges.items() for e in lst if e["id"] == cid]
        elsewhere = {}
        for k2, o2 in OUTL.items():
            if k2 == k:
                continue
            ps = [pid for pid, lst in o2["edges"].items() for e in lst if e["id"] == cid and not e.get("xref")]
            if ps:
                elsewhere[NAMES[k2]] = [{"id": p, "ar": o2["nodes"][p]["ar"] if p in o2["nodes"] else N.get(p, {}).get("name", p)} for p in ps[:3]]
            elif cid in o2["attached"]:
                s = o2["attached"][cid]
                elsewhere[NAMES[k2]] = [{"id": s, "ar": o2["nodes"][s]["ar"], "named_by_the_spine": True}]
        kids = []
        for ch in edges.get(cid, []):
            a2, e2, t2 = label(ch["id"])
            kids.append({"id": ch["id"], "ar": a2, "en": e2, "ruling": ch.get("rl", "")})
        flagged.append({"id": cid, "ar": n["name"], "names": [x["ar"] for x in n.get("names", [])][:6], "en": cen(cid),
                        "books": len(n["books"]), "def": cdef(cid, 300), "evidence": ev,
                        "parents_here": [{"id": p, "ar": label(p)[0]} for p in here[:4]], "elsewhere": elsewhere,
                        "children": kids[:12], "placement": PL.get(k, {}).get(cid)})
    owners.append({"outline": k, "outline_name": NAMES[k], "owner": own, "path": path, "kinds": kinds[:70],
                   "kinds_total": len(kinds), "rulings": rulings[:40], "flagged": flagged, "flags": fls})

    # the index of every node of the outline, for looking ids up
    if not (HERE / f"index-{k}.tsv").exists() or True:
        rows = ["id\ttype\tarabic\tenglish\tparent"]
        for i in list(nodes) + [c for c in o["inside"] if c not in nodes]:
            ar, en, typ = label(i)
            p = parent_of.get(i, "")
            rows.append(f"{i}\t{typ}\t{ar}\t{en}\t{label(p)[0] if p else ''}")
        (HERE / f"index-{k}.tsv").write_text("\n".join(rows) + "\n", encoding="utf-8")

units: list[list[dict]] = []
cur: list[dict] = []
n = 0
for ow in owners:
    m = len(ow["flags"])
    if cur and n + m > UNIT:
        units.append(cur)
        cur, n = [], 0
    cur.append(ow)
    n += m
if cur:
    units.append(cur)
out = HERE / "flags"
out.mkdir(exist_ok=True)
for p in out.glob("f-*.json"):
    p.unlink()
for i, u in enumerate(units, 1):
    (out / f"f-{i:03d}.json").write_text(json.dumps({"unit": f"f-{i:03d}", "owners": u}, ensure_ascii=False, indent=1), encoding="utf-8")
(HERE / "flags.json").write_text(json.dumps({"n": len(units), "units": [{"unit": f"f-{i:03d}", "owners": len(u), "flags": sum(len(o['flags']) for o in u)} for i, u in enumerate(units, 1)]}, ensure_ascii=False, indent=1), encoding="utf-8")
total = sum(len(o["flags"]) for o in owners)
print(f"{len(owners)} owners, {total} flags ({n_loose} loose kinds) -> {len(units)} units; largest {max(sum(len(o['flags']) for o in u) for u in units)}")
