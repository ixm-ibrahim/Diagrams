"""Build judge batches for the English-name conflict sweep. Axis nodes count as rows (criterion headings), not names."""
import json, re, sys
from collections import defaultdict
from pathlib import Path
MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from conflict_sweep import norm_ar, norm_en  # noqa (module runs its sweep on import; harmless)

J = {}; ROOTS = {}
for k in ("irab", "nahw", "sarf"):
    sp = json.load(open(MAP / "design" / f"spine-{k}.json", encoding="utf-8"))
    def walk(n, p=None):
        n["_p"] = p; J[n["id"]] = n
        for c in n.get("children") or []: walk(c, n["id"])
    walk(sp["root"])
def chain(nid):
    out = []; n = J.get(nid)
    while n and n["_p"]:
        n = J[n["_p"]]; out.append(n.get("en") or "")
    return " < ".join(out[:3])
G = json.load(open(MAP / "design" / "glossary.json", encoding="utf-8"))
GN = {t["ar"]: t for t in G["terms"]}
E = json.load(open(MAP / "data" / "english.json", encoding="utf-8"))
C = {c["id"]: c for c in json.load(open(MAP / "data" / "concepts.json", encoding="utf-8"))}
H = json.load(open(MAP / "data" / "hung.json", encoding="utf-8"))
ATT = {}
for k, o in H["outlines"].items():
    for slug, nid in o.get("attached", {}).items():
        ATT.setdefault(slug, []).append(nid)

pairs = []
for n in J.values():
    if n.get("ar") and n.get("en"):
        src = "row" if n.get("type") == "axis" else "name"
        pairs.append((n["ar"], n["en"], src, n["id"]))
    if n.get("division_ar") and n.get("division_en"):
        pairs.append((n["division_ar"], n["division_en"], "row", n["id"] + "/row"))
for t in G["terms"]:
    for ar in re.split(r"\s*/\s*", t["ar"]):
        for en in re.split(r"\s*/\s*", t["en"]):
            pairs.append((ar.strip(), en.strip(), "glossary", t["ar"]))
for cid, c in C.items():
    en = E.get(cid) or c.get("en")
    if en: pairs.append((c["name"], en, "concept", cid))

by_en = defaultdict(lambda: defaultdict(list)); by_ar = defaultdict(lambda: defaultdict(list))
for ar, en, src, loc in pairs:
    ne, na = norm_en(en), norm_ar(ar)
    if ne and na:
        by_en[ne][na].append((ar, en, src, loc)); by_ar[na][ne].append((ar, en, src, loc))

def ctx(ar, en, src, loc):
    d = {"ar": ar, "en": en, "src": src, "at": loc}
    if src in ("name", "row") and not loc.endswith("/row"):
        n = J[loc]; d["type"] = n.get("type"); d["under"] = chain(loc)
        if n.get("question_en"): d["statement"] = n["question_en"][:200]
        if n.get("criterion_en"): d["criterion"] = n["criterion_en"][:200]
    elif src == "row":
        n = J[loc[:-4]]; d["type"] = "row of " + (n.get("en") or ""); d["under"] = chain(loc[:-4])
        if n.get("question_en"): d["statement"] = n["question_en"][:200]
    elif src == "glossary":
        t = GN.get(loc, {}); d["note"] = (t.get("note") or "")[:300]
    elif src == "concept":
        c = C[loc]; d["other_arabic_names"] = c.get("names", [])[:5]
        d["hangs_under"] = [f"{nid} {J.get(nid, {}).get('en', '')}" for nid in ATT.get(loc, [])][:4]
    return d

groups = []
for key, sub in by_en.items():
    members = [{"norm_ar": na, "items": [ctx(*x) for x in lst]} for na, lst in sub.items()]
    names = [m for m in members if any(i["src"] in ("name", "glossary") for i in m["items"])]
    rows = [m for m in members if all(i["src"] == "row" for i in m["items"])]
    cons = [m for m in members if all(i["src"] == "concept" for i in m["items"])]
    if len(names) >= 2: kind = "A"
    elif len(names) == 1 and rows: kind = "B"
    elif len(names) == 1 and cons: kind = "C"
    else: continue
    groups.append({"kind": kind, "direction": "one English, several Arabic", "english": key, "members": members})
for key, sub in by_ar.items():
    if len(sub) < 2: continue
    members = [{"norm_en": ne, "items": [ctx(*x) for x in lst]} for ne, lst in sub.items()]
    if not any(i["src"] in ("name", "glossary") for m in members for i in m["items"]): continue
    groups.append({"kind": "AR", "direction": "one Arabic, several English", "arabic": key, "members": members})
from collections import Counter
print(Counter(g["kind"] for g in groups))
order = {"A": 0, "B": 1, "C": 2, "AR": 3}
groups.sort(key=lambda g: (order[g["kind"]], g.get("english") or g.get("arabic")))
for i, g in enumerate(groups): g["gid"] = f"g{i:03d}"
out = HERE / "conflict_batches"; out.mkdir(exist_ok=True)
for f in out.glob("*.json"): f.unlink()
SIZE = 12
batches = [groups[i:i + SIZE] for i in range(0, len(groups), SIZE)]
for i, b in enumerate(batches):
    json.dump(b, open(out / f"batch_{i:02d}.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
json.dump(groups, open(HERE / "conflict_groups.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("groups", len(groups), "batches", len(batches))
