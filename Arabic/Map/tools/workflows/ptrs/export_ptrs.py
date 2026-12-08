"""Write, for review, every link row (a pointer to a concept shown in full elsewhere) that sits directly beneath a spine
node BESIDE that node's designed classifications or kinds, bypassing them: ptrs/p-NNN.json (units of up to 18 pointers,
grouped by node), ptrs.json, index-<k>.tsv (every node of each outline: id, type, arabic, english, parent).
Usage: python -I -X utf8 export_ptrs.py"""
import json
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
HERE = Path(__file__).resolve().parent
UNIT = 18
NAMES = {"irab": "inflection", "nahw": "syntax", "sarf": "morphology"}

H = json.loads((MAP / "data" / "hung.json").read_text(encoding="utf-8"))["outlines"]
tree = json.loads((MAP / "data" / "tree.json").read_text(encoding="utf-8"))
T = tree["nodes"]
EN = json.loads((MAP / "data" / "english.json").read_text(encoding="utf-8"))
PL = json.loads((MAP / "design" / "placements.json").read_text(encoding="utf-8"))
titles = {}
try:
    for line in (MAP / "books" / "catalogue.md").read_text(encoding="utf-8").splitlines():
        if line.startswith("|") and line.count("|") >= 3:
            cells = [c.strip() for c in line.strip("|").split("|")]
            if cells and cells[0].isdigit():
                titles[int(cells[0])] = cells[1][:40]
except Exception:
    pass


def en_of(cid):
    return EN.get(cid) or T.get(cid, {}).get("en") or ""


def concept(cid, k, edge):
    n = T[cid]
    ev = []
    for e in (n.get("evidence") or [])[:3]:
        ev.append({"book": e.get("book_id"), "title": titles.get(e.get("book_id"), ""), "term": e.get("term_ar"),
                   "parent_in_book": e.get("parent_ar"), "relation": e.get("relation"),
                   "definition_ar": (e.get("definition_ar") or "")[:300], "definition_en": (e.get("definition_en") or "")[:300]})
    shown = []
    for k2, o2 in H.items():
        if k2 == k:
            continue
        if cid in o2["attached"]:
            sid = o2["attached"][cid]
            shown.append({"outline": NAMES[k2], "as": "the page of the spine node", "node": sid, "node_en": o2["nodes"][sid]["en"], "node_ar": o2["nodes"][sid]["ar"]})
        for sid, es in o2["edges"].items():
            for e2 in es:
                if e2["id"] == cid and not e2.get("xref"):
                    pe = o2["nodes"][sid]["en"] if sid in o2["nodes"] else en_of(sid)
                    pa = o2["nodes"][sid]["ar"] if sid in o2["nodes"] else T[sid]["name"]
                    shown.append({"outline": NAMES[k2], "as": "a ruling in the card of" if e2.get("rl") else "a kind beneath", "node": sid, "node_en": pe, "node_ar": pa})
    kids = [{"id": e2["id"], "en": en_of(e2["id"]), "relation": e2.get("relation")} for e2 in (tree["children"].get(cid) or [])[:12]]
    return {"id": cid, "ar": n["name"], "names": [x["ar"] for x in n.get("names", [])][:6], "en": en_of(cid), "books": len(n.get("books", [])),
            "relation_here": edge.get("relation"), "reader_note": (edge.get("note") or "")[:300], "confidence": edge.get("confidence"),
            "book_parents": [p["ar"] for p in n.get("parents", [])][:5], "evidence": ev, "shown_in_full": shown,
            "children": kids, "placement_here": {a: b for a, b in (PL.get(k, {}).get(cid) or {}).items() if a != "why"}}


def node_rec(k, sid):
    o = H[k]
    nodes = o["nodes"]
    rec = nodes[sid]
    designed = []
    for e in o["edges"].get(sid, []):
        c = e["id"]
        if c in nodes:
            kinds = []
            for e2 in o["edges"].get(c, []):
                if e2["id"] in nodes:
                    kinds.append({"id": e2["id"], "ar": nodes[e2["id"]]["ar"], "en": nodes[e2["id"]]["en"], "type": nodes[e2["id"]]["type"]})
                elif not e2.get("rl") and not e2.get("xref"):
                    kinds.append({"id": e2["id"], "ar": T[e2["id"]]["name"], "en": en_of(e2["id"]), "type": "concept"})
            designed.append({"id": c, "ar": rec_ar(nodes, c), "en": nodes[c]["en"], "type": nodes[c]["type"],
                             "question_en": nodes[c].get("question_en") or "", "criterion_en": nodes[c].get("criterion_en") or "", "kinds": kinds[:40]})
    bold = [{"id": e["id"], "ar": T[e["id"]]["name"], "en": en_of(e["id"])} for e in o["edges"].get(sid, [])
            if e["id"] not in nodes and not e.get("rl") and not e.get("xref")][:40]
    rulings_n = sum(1 for e in o["edges"].get(sid, []) if e.get("rl"))
    return {"id": sid, "ar": rec["ar"], "en": rec["en"], "type": rec["type"], "page": (rec.get("page") or "")[:600],
            "question_en": rec.get("question_en") or "", "criterion_en": rec.get("criterion_en") or "",
            "designed_children": designed, "bold_kinds_beneath": bold, "rulings_in_card": rulings_n}


def rec_ar(nodes, c):
    return nodes[c]["ar"]


def path_of(k, sid):
    o = H[k]
    parent = {}
    for p, es in o["edges"].items():
        for e in es:
            parent.setdefault(e["id"], p)
    out = []
    x = sid
    while x in parent and len(out) < 12:
        x = parent[x]
        out.append(o["nodes"][x]["en"] if x in o["nodes"] else en_of(x))
    return " > ".join(reversed(out))


owners = []
total = 0
for k, o in H.items():
    nodes = o["nodes"]
    designed = {sid for sid, es in o["edges"].items() if sid in nodes and any(e["id"] in nodes for e in es)}
    for sid in o["nodes"]:
        if sid not in designed:
            continue
        ptrs = [e for e in o["edges"].get(sid, []) if e.get("xref") and not e.get("rl")]
        if not ptrs:
            continue
        owners.append({"outline": k, "outline_name": NAMES[k], "owner": node_rec(k, sid), "path": path_of(k, sid),
                       "pointers": [concept(e["id"], k, e) for e in ptrs]})
        total += len(ptrs)
    lines = ["id\ttype\tarabic\tenglish\tparent"]
    parent = {}
    for p, es in o["edges"].items():
        for e in es:
            parent.setdefault(e["id"], p)
    for sid, rec in nodes.items():
        lines.append("\t".join([sid, rec["type"], rec["ar"], rec["en"], parent.get(sid, "")]))
    for cid in o["inside"]:
        if cid in nodes:
            continue
        lines.append("\t".join([cid, "concept", T[cid]["name"], en_of(cid), parent.get(cid, "")]))
    (HERE / f"index-{k}.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")

# units: owners in order, split so that no unit exceeds UNIT pointers (a large owner is split across units)
units = []
cur = []
n = 0
for ow in owners:
    ps = ow["pointers"]
    while ps:
        room = UNIT - n
        if room <= 0:
            units.append(cur)
            cur, n = [], 0
            room = UNIT
        take = ps[:room]
        ps = ps[room:]
        cur.append(dict(ow, pointers=take))
        n += len(take)
if cur:
    units.append(cur)
(HERE / "ptrs").mkdir(exist_ok=True)
for i, u in enumerate(units, 1):
    (HERE / "ptrs" / f"p-{i:03d}.json").write_text(json.dumps({"unit": f"p-{i:03d}", "owners": u}, ensure_ascii=False, indent=1), encoding="utf-8")
(HERE / "ptrs.json").write_text(json.dumps(owners, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"{len(owners)} nodes, {total} loose pointers, {len(units)} units (largest {max(sum(len(o['pointers']) for o in u) for u in units)})")
