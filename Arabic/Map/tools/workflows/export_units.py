"""Export the classification units: for every spine node that has book concepts hung
beneath it (pending kinds, direct kinds, rulings), the context a classifier needs and
the candidates. Packs blocks into units of at most MAXC candidates.
Writes units/<k>/u-NNN.json, units/<k>.json (manifest) and units/spine-<k>.tsv."""
import json, sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[2]   # Arabic/Map
sys.path.insert(0, str(MAP / "tools"))
from assemble import best_definition  # noqa: E402

HERE = Path(__file__).resolve().parent
PENDING_ONLY = "--pending" in sys.argv          # a second pass over what is still 'not yet classified'
NEW_ONLY = "--new" in sys.argv                  # a pass over the concepts no placement covers yet (a newly added book)
UNITS = HERE / ("units3" if NEW_ONLY else ("units2" if PENDING_ONLY else "units"))
OUTLINES = ["irab", "nahw", "sarf"]
GROUPS = {"pending", "topics", "xrefs"}
MAXC = 25

tree = json.loads((MAP / "data" / "tree.json").read_text(encoding="utf-8"))
N, E = tree["nodes"], tree["children"]
hung = json.loads((MAP / "data" / "hung.json").read_text(encoding="utf-8"))
domains = json.loads((MAP / "data" / "domains.json").read_text(encoding="utf-8"))
purpose = {k: json.loads((MAP / "design" / f"spine-{k}.json").read_text(encoding="utf-8")).get("purpose_en", "") for k in OUTLINES}
reach = {k: set(hung["outlines"][k]["inside"]) | set(hung["outlines"][k]["attached"]) for k in OUTLINES}
PL = json.loads((MAP / "design" / "placements.json").read_text(encoding="utf-8")) if (MAP / "design" / "placements.json").exists() else {}
# concepts an outline pointed at another outline that does not hold them: the target outline must place them
homeless = {k: [] for k in OUTLINES}
for k in OUTLINES:
    for cid, pl in PL.get(k, {}).items():
        if pl.get("how") == "xref" and pl.get("outline") in OUTLINES and cid not in reach[pl["outline"]] and cid in N:
            homeless[pl["outline"]].append((cid, k, pl.get("why", "")))
only = [a for a in sys.argv[1:] if a in OUTLINES] or OUTLINES


def cand(k, g, e):
    cid = e["id"]
    n = N[cid]
    d_ar, d_en, _ = best_definition(n, e.get("definition") or [0, 0])
    kids = E.get(cid, [])
    return {
        "id": cid, "now": g, "relation": e.get("relation", ""),
        "names": [x["ar"] for x in n["names"][:5]], "en": n.get("en", ""),
        "definition_ar": d_ar[:350], "definition_en": d_en[:350], "books": len(n["books"]),
        "children": [{"id": c["id"], "ar": N[c["id"]]["name"], "en": N[c["id"]].get("en", ""), "relation": c.get("relation", "")} for c in kids[:15]],
        "children_total": len(kids),
        "keyword_tags": domains.get(cid, []),
        "also_in_outlines": [k2 for k2 in OUTLINES if k2 != k and cid in reach[k2]],
        "note": (e.get("note") or "")[:200], "khilaf": (e.get("khilaf") or "")[:200],
    }


for k in only:
    o = hung["outlines"][k]
    S, ED = o["nodes"], o["edges"]
    par = {e["id"]: pid for pid, lst in ED.items() for e in lst if e["id"] in S}
    order = []

    def pre(sid):
        order.append(sid)
        for e in ED.get(sid, []):
            if e["id"] in S:
                pre(e["id"])
    pre(o["root"])
    pos = {sid: i for i, sid in enumerate(order)}

    def brief(sid, depth=0):
        r = S[sid]
        d = {"id": sid, "depth": depth, "type": r["type"], "ar": r["ar"], "en": r["en"]}
        if r["type"] == "axis":
            d["criterion_en"] = r["criterion_en"][:160]
            d["criterion_ar"] = r["criterion_ar"][:160]
        elif r["type"] in ("kind", "list"):
            d["page_start"] = (r["page"] or "")[:160]
            if r["ids"]:
                d["stands_for"] = [N[i]["name"] for i in r["ids"][:6] if i in N]
        return d

    def beneath(sid, maxdepth=3, cap=60):
        out = []

        def w(s, d):
            for e in ED.get(s, []):
                c = e["id"]
                if c not in S or S[c]["type"] in GROUPS:
                    continue
                out.append(brief(c, d))
                if d < maxdepth and len(out) < cap:
                    w(c, d + 1)
        w(sid, 1)
        return out[:cap]

    def path(sid):
        p = []
        s = par.get(sid)
        while s:
            p.append({"id": s, "ar": S[s]["ar"], "en": S[s]["en"], "type": S[s]["type"]})
            s = par.get(s)
        return p[::-1]

    # the whole spine as an index the agents can read
    lines = ["# id\ttype\tArabic\tEnglish\tcriterion / page start"]
    for sid in order:
        r = S[sid]
        if r["type"] in GROUPS:
            continue
        extra = r["criterion_en"][:120] if r["type"] == "axis" else (r["page"] or "")[:100].replace("\n", " ")
        lines.append(f"{sid}\t{r['type']}\t{'  ' * len(path(sid))}{r['ar']}\t{r['en']}\t{extra}")
    (UNITS / f"spine-{k}.tsv").parent.mkdir(parents=True, exist_ok=True)
    (UNITS / f"spine-{k}.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")

    blocks = []
    for sid in order:
        r = S[sid]
        if r["type"] in GROUPS:
            continue
        cands = []
        for e in ED.get(sid, []):
            c = e["id"]
            if c in S:
                g = S[c]["type"]
                if g == "pending" or (g == "topics" and not PENDING_ONLY):
                    cands += [cand(k, g, e2) for e2 in ED.get(c, []) if not e2.get("xref") and not (NEW_ONLY and g != "pending" and e2["id"] in PL.get(k, {}))]
            elif not e.get("xref") and not PENDING_ONLY and not (NEW_ONLY and e["id"] in PL.get(k, {})):
                cands.append(cand(k, "direct", e))
        if not cands:
            continue
        designed = any(e["id"] in S and S[e["id"]]["type"] not in GROUPS for e in ED.get(sid, []))
        node = brief(sid)
        node.update({"page": (r["page"] or "")[:700], "question_ar": r.get("question_ar", ""), "question_en": r.get("question_en", ""),
                     "criterion_ar": r["criterion_ar"][:300], "criterion_en": r["criterion_en"][:300],
                     "stands_for": [{"id": i, "ar": N[i]["name"], "en": N[i].get("en", "")} for i in r["ids"] if i in N],
                     "has_questions": designed, "path": path(sid)})
        p = par.get(sid)
        sibs = [brief(e["id"]) for e in ED.get(p, [])] if p else []
        sibs = [s for s in sibs if s["id"] != sid and s["type"] not in GROUPS]
        ctx = {"node": node, "designed_beneath": beneath(sid), "siblings": sibs}
        for i in range(0, len(cands), MAXC):
            blocks.append((sid, ctx, cands[i:i + MAXC]))

    if PENDING_ONLY and homeless[k]:
        root = o["root"]
        PARN = {}
        for pid, lst in E.items():
            for c in lst:
                PARN.setdefault(c["id"], []).append(pid)
        node = brief(root)
        node.update({"page": (S[root]["page"] or "")[:400], "has_questions": True, "path": [], "homeless": True,
                     "note": "These concepts were judged by another outline to belong here, but no node of this outline holds them yet."})
        cands = []
        for cid, src, why in homeless[k]:
            e = next((c for pid in PARN.get(cid, []) for c in E.get(pid, []) if c["id"] == cid), {"id": cid, "relation": "kind-of"})
            c = cand(k, "homeless", e)
            c["from_outline"] = src
            c["judged_there"] = why
            c["parents_in_books"] = [N[pid]["name"] for pid in PARN.get(cid, [])[:4]]
            cands.append(c)
        ctx = {"node": node, "designed_beneath": beneath(root, maxdepth=2, cap=40), "siblings": []}
        for i in range(0, len(cands), MAXC):
            blocks.append((root, ctx, cands[i:i + MAXC]))

    # pack small blocks together, in spine order
    units, cur, cur_n = [], [], 0
    for sid, ctx, cands in blocks:
        if cur and cur_n + len(cands) > MAXC:
            units.append(cur)
            cur, cur_n = [], 0
        cur.append({"context": ctx, "candidates": cands})
        cur_n += len(cands)
    if cur:
        units.append(cur)
    d = UNITS / k
    d.mkdir(parents=True, exist_ok=True)
    for f in d.glob("u-*.json"):
        f.unlink()
    manifest = []
    for i, blks in enumerate(units, 1):
        name = f"u-{i:03d}"
        path_ = d / f"{name}.json"
        path_.write_text(json.dumps({"outline": k, "purpose": purpose[k], "unit": name, "spine_index": str(UNITS / f"spine-{k}.tsv"),
                                     "blocks": blks}, ensure_ascii=False, indent=1), encoding="utf-8")
        manifest.append({"name": name, "path": str(path_), "out": str(d / f"{name}.out.json"),
                         "n": sum(len(b["candidates"]) for b in blks), "nodes": [b["context"]["node"]["id"] for b in blks]})
    (UNITS / f"{k}.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    total = sum(m["n"] for m in manifest)
    print(f"{k}: {len(blocks)} blocks -> {len(manifest)} units, {total} candidates "
          f"(pending {sum(1 for _, _, cs in blocks for c in cs if c['now'] == 'pending')}, direct {sum(1 for _, _, cs in blocks for c in cs if c['now'] == 'direct')}, topics {sum(1 for _, _, cs in blocks for c in cs if c['now'] == 'topics')}, homeless {sum(1 for _, _, cs in blocks for c in cs if c['now'] == 'homeless')})")
