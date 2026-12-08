"""Export, for the structure pass, every 'rulings and topics' folder of the hung outlines: the owner
(the spine node or book concept the folder sits under) with its kinds for context, the folder's
entries as a flattened subtree, and the owner's cross-outline entries. Units of up to UNIT entries,
a folder never split -> struct/units/u-NNN.json; an index of every node per outline -> struct/index-<k>.tsv."""
import json
import sys
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
sys.path.insert(0, str(MAP / "tools"))
from assemble import best_definition  # noqa: E402

HERE = Path(__file__).resolve().parent
UNIT = 18
NAMES = {"irab": "inflection", "nahw": "syntax", "sarf": "morphology"}
GROUP = {"pending", "topics", "xrefs"}

tree = json.loads((MAP / "data" / "tree.json").read_text(encoding="utf-8"))
N = tree["nodes"]
english = json.loads((MAP / "data" / "english.json").read_text(encoding="utf-8"))
hung = json.loads((MAP / "data" / "hung.json").read_text(encoding="utf-8"))


def cen(cid: str) -> str:
    return english.get(cid) or N[cid].get("en", "")


def cdef(cid: str, n: int = 240):
    d_ar, d_en, b = best_definition(N[cid], [0, 0])
    if not d_ar:
        return None
    return {"ar": d_ar[:n], "en": d_en[:n], "book": b}


folders = []
for k, o in hung["outlines"].items():
    nodes, edges = o["nodes"], o["edges"]
    parent_of: dict[str, str] = {}
    for pid, lst in edges.items():
        for e in lst:
            parent_of.setdefault(e["id"], pid)

    def label(i: str) -> tuple[str, str, str]:
        if i in nodes:
            return nodes[i]["ar"], nodes[i]["en"], nodes[i]["type"]
        return N[i]["name"], cen(i), "concept"

    rows = ["id\ttype\tarabic\tenglish\tparent"]
    for i in list(nodes) + [c for c in o["inside"] if c not in nodes]:
        ar, en, typ = label(i)
        if typ in GROUP:
            continue
        p = parent_of.get(i, "")
        while p in nodes and nodes[p]["type"] in GROUP:  # a folder is not a parent
            p = parent_of.get(p, "")
        par = label(p)[0] if p else ""
        rows.append(f"{i}\t{typ}\t{ar}\t{en}\t{par}")
    (HERE / f"index-{k}.tsv").write_text("\n".join(rows) + "\n", encoding="utf-8")

    for gid, rec in nodes.items():
        if rec["type"] != "topics":
            continue
        owner = gid[:-1]
        if owner in nodes:
            r = nodes[owner]
            own = {"id": owner, "what": "spine node", "type": r["type"], "ar": r["ar"], "en": r["en"],
                   "page": (r.get("page") or "")[:600], "question_en": r.get("question_en", ""), "criterion_en": r.get("criterion_en", "")}
        else:
            own = {"id": owner, "what": "book concept", "type": "concept", "ar": N[owner]["name"], "en": cen(owner),
                   "books": len(N[owner]["books"]), "def": cdef(owner, 300)}
        kinds = []
        for e in edges.get(owner, []):
            cid = e["id"]
            ar, en, typ = label(cid)
            if typ in GROUP:
                continue
            kids = []
            for ch in edges.get(cid, []):
                a2, e2, t2 = label(ch["id"])
                if t2 in GROUP:
                    continue
                kids.append({"id": ch["id"], "ar": a2, "en": e2, "type": t2, "relation": ch.get("relation", ""), "xref": bool(ch.get("xref"))})
            kinds.append({"id": cid, "ar": ar, "en": en, "type": typ, "relation": e.get("relation", ""), "xref": bool(e.get("xref")),
                          "criterion_en": nodes[cid].get("criterion_en", "") if cid in nodes else "", "children": kids[:14]})
        entries = []
        seen: set[str] = set()

        def flatten(pid: str, depth: int, parent: str) -> None:
            for e in edges.get(pid, []):
                cid = e["id"]
                ar, en, typ = label(cid)
                if typ in GROUP:
                    continue
                again = cid in seen
                seen.add(cid)
                row = {"id": cid, "ar": ar, "en": en, "relation": e.get("relation", ""), "depth": depth, "parent": parent,
                       "books": len(N[cid]["books"]) if cid in N else 0, "xref": bool(e.get("xref"))}
                if e.get("placed"):
                    row["placed"] = e["placed"][:240]
                if cid in N and not again:
                    row["def"] = cdef(cid)
                if again:
                    row["again"] = True
                entries.append(row)
                if not again and depth < 4 and not e.get("xref"):
                    flatten(cid, depth + 1, cid)

        flatten(gid, 0, "")
        xrefs = []
        for e in edges.get(owner + "x", []):
            ar, en, typ = label(e["id"])
            xrefs.append({"id": e["id"], "ar": ar, "en": en, "relation": e.get("relation", "")})
        folders.append({"outline": k, "outline_name": NAMES[k], "owner": own, "kinds": kinds, "entries": entries, "xrefs": xrefs[:20]})

folders.sort(key=lambda f: (f["outline"], len(f["entries"])))
units: list[list[dict]] = []
cur: list[dict] = []
n = 0
for f in folders:
    m = len(f["entries"])
    if cur and n + m > UNIT:
        units.append(cur)
        cur, n = [], 0
    cur.append(f)
    n += m
if cur:
    units.append(cur)
out = HERE / "units"
out.mkdir(exist_ok=True)
for p in out.glob("u-*.json"):
    p.unlink()
for i, u in enumerate(units, 1):
    (out / f"u-{i:03d}.json").write_text(json.dumps({"unit": f"u-{i:03d}", "folders": u}, ensure_ascii=False, indent=1), encoding="utf-8")
(HERE / "units.json").write_text(json.dumps({"n": len(units), "units": [{"unit": f"u-{i:03d}", "folders": len(u), "entries": sum(len(f["entries"]) for f in u)} for i, u in enumerate(units, 1)]}, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"{len(folders)} folders, {sum(len(f['entries']) for f in folders)} entries -> {len(units)} units; largest {max(sum(len(f['entries']) for f in u) for u in units)}")
