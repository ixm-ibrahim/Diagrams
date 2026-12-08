"""Apply the decided term changes to the map's English.

Inputs: final_changes.json ({"ar","en_old","en_new","reason"?}), exact.json (from hits.py) and
rewrites.json ([{"src","old","new"}] from the propagation pass; "new" == "old" means leave).
Writes: the glossary (entry en by Arabic, note prefixed with the reason), data/english.json,
the three spines (en, question_en, criterion_en, page, members), data/views.json intros.
--dry prints the counts without writing."""
import json, sys
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
HERE = Path(__file__).resolve().parent
SCRATCH = HERE.parent
DRY = "--dry" in sys.argv
changes = json.loads((HERE / "final_changes.json").read_text(encoding="utf-8"))
changes = [c for c in changes if c["en_old"].strip().lower() != c["en_new"].strip().lower()]
exact = json.loads((HERE / "exact.json").read_text(encoding="utf-8"))
rewrites = json.loads((HERE / "rewrites.json").read_text(encoding="utf-8")) if (HERE / "rewrites.json").exists() else []

# first words that start a name in lowercase on purpose (transliterations: naṣara class, lā of ...)
import re as _re
starters = set()


def _collect(t):
    w = (t or "").split(" ")[0]
    if w and w[0].islower():
        starters.add(w.lower())


for t in json.loads((MAP / "data" / "english.json").read_text(encoding="utf-8")).values():
    _collect(t)
for t in json.loads((MAP / "design" / "glossary.json").read_text(encoding="utf-8"))["terms"]:
    _collect(t["en"])


def recase(old: str, new: str) -> str:
    """A lowercase fragment the judge quoted becomes a name: capitalise it as the old name was,
    unless its first word is a transliteration the map keeps lowercase."""
    if old[:1].isupper() and new[:1].islower():
        w = new.split(" ")[0]
        if w.lower() in starters or _re.search(r"[āīūṣḍṭẓḥʿʾġḏṯ]", w):
            return new
        return new[:1].upper() + new[1:]
    return new


edits = {}  # src -> (old, new)
for e in exact:
    edits[e["src"]] = (e["old"], recase(e["old"], e["new"]))
for r in rewrites:
    if r["new"].strip() and r["new"] != r["old"]:
        for src in (r["srcs"] if "srcs" in r else [r["src"]]):
            edits[src] = (r["old"], recase(r["old"], r["new"]))
counts, misses = {}, []


def put(src, text):
    if src in edits:
        old, new = edits[src]
        if text != old:
            misses.append((src, old, text))
            return text
        counts[src.split(":")[0]] = counts.get(src.split(":")[0], 0) + 1
        return new
    return text


# glossary: entries by Arabic, compounds by address
gp = MAP / "design" / "glossary.json"
g = json.loads(gp.read_text(encoding="utf-8"))
by_ar = {}
for c in changes:
    by_ar.setdefault(c["ar"], []).append(c)
for t in g["terms"]:
    cs = by_ar.get(t["ar"])
    if cs:
        match = [c for c in cs if t["en"].strip().lower() == c["en_old"].strip().lower()]
        news = {c["en_new"] for c in cs}
        if match:
            c = match[0]
        elif len(news) == 1:
            c = cs[0]  # the node's old name differed from the glossary's, but the new English is one
        else:
            c = None
        if c and t["en"] != c["en_new"]:
            t["en"] = c["en_new"]
            if c.get("reason"):
                t["note"] = (c["reason"] + " " + t.get("note", "")).strip()
            counts["glossary entry"] = counts.get("glossary entry", 0) + 1
        elif c is None:
            misses.append((f"glossary:{t['ar']}", sorted(news), t["en"]))
    else:
        t["en"] = put(f"glossary:{t['ar']}", t["en"])
if not DRY:
    gp.write_text(json.dumps(g, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

ep = MAP / "data" / "english.json"
e = json.loads(ep.read_text(encoding="utf-8"))
for k in e:
    e[k] = put(f"english:{k}", e[k])
if not DRY:
    ep.write_text(json.dumps(e, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

for k in ("irab", "nahw", "sarf"):
    sp = MAP / "design" / f"spine-{k}.json"
    s = json.loads(sp.read_text(encoding="utf-8"))

    def walk(n):
        for f in ("en", "question_en", "criterion_en", "page"):
            if n.get(f):
                n[f] = put(f"spine-{k}:{n['id']}:{f}", n[f])
        for i, m in enumerate(n.get("members") or []):
            if isinstance(m, dict) and m.get("en"):
                m["en"] = put(f"spine-{k}:{n['id']}:member:{i}", m["en"])
        for c in n.get("children") or []:
            walk(c)

    walk(s["root"])
    if not DRY:
        sp.write_text(json.dumps(s, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

vp = MAP / "data" / "views.json"
v = json.loads(vp.read_text(encoding="utf-8"))
for key in v:
    v[key]["intro"] = put(f"views:{key}:intro", v[key]["intro"])
if not DRY:
    vp.write_text(json.dumps(v, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

for where, n in sorted(counts.items()):
    print(f"{where}: {n}")
print(f"edits planned: {len(edits)}, applied: {sum(counts.values())}, misses: {len(misses)}")
for m in misses[:40]:
    print("  MISS", m)
print("dry run, nothing written" if DRY else "written")
