"""Sweep every (Arabic term, English name) pair in the map and group them to find
(i) one English name standing for two or more different Arabic terms, and
(ii) one Arabic term carrying two or more English names.
Sources: spine nodes (en/ar, division_en/ar), glossary terms, concepts (name/names + english.json overlay)."""
import json, re, sys, unicodedata
from collections import defaultdict
from pathlib import Path
MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).with_name("conflicts.json")

DIA = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]")
def norm_ar(s):
    s = DIA.sub("", s)
    s = re.sub(r"[إأآا]", "ا", s).replace("ى", "ي").replace("ة", "ه").replace("ؤ", "و").replace("ئ", "ي")
    s = re.sub(r"[()\[\]«»\"'،,:;.]", " ", s)
    words = [w for w in s.split() if w]
    words = [re.sub(r"^(وال|بال|لل|ال)", "", w) if len(w) > 3 else w for w in words]
    return " ".join(words)
def norm_en(s):
    s = s.lower()
    s = re.sub(r"\(.*?\)", " ", s)          # drop parenthesised tails
    s = re.sub(r"[^a-z0-9ʾʿāīūḍṣṭẓḥ\s-]", " ", s)
    words = [w for w in s.split() if w not in ("the", "a", "an", "of")]
    return " ".join(words)

pairs = []  # (ar, en, source, locator)
# spines
for k in ("irab", "nahw", "sarf"):
    sp = json.load(open(MAP / "design" / f"spine-{k}.json", encoding="utf-8"))
    def walk(n):
        if n.get("ar") and n.get("en"):
            pairs.append((n["ar"], n["en"], "spine", n["id"]))
        if n.get("division_ar") and n.get("division_en"):
            pairs.append((n["division_ar"], n["division_en"], "spine-row", n["id"]))
        for c in n.get("children") or []:
            walk(c)
    walk(sp["root"])
# glossary
G = json.load(open(MAP / "design" / "glossary.json", encoding="utf-8"))
for t in G["terms"]:
    for ar in re.split(r"\s*/\s*", t["ar"]):
        for en in re.split(r"\s*/\s*", t["en"]):
            pairs.append((ar.strip(), en.strip(), "glossary", t["ar"]))
# concepts
E = json.load(open(MAP / "data" / "english.json", encoding="utf-8"))
C = json.load(open(MAP / "data" / "concepts.json", encoding="utf-8"))
for c in C:
    en = E.get(c["id"]) or c.get("en")
    if not en:
        continue
    pairs.append((c["name"], en, "concept", c["id"]))

by_en = defaultdict(lambda: defaultdict(list))
by_ar = defaultdict(lambda: defaultdict(list))
for ar, en, src, loc in pairs:
    ne, na = norm_en(en), norm_ar(ar)
    if not ne or not na:
        continue
    by_en[ne][na].append((ar, en, src, loc))
    by_ar[na][ne].append((ar, en, src, loc))

def group_report(index, key_is_en, min_distinct=2, scope=None):
    out = []
    for key, sub in index.items():
        if len(sub) < min_distinct:
            continue
        if scope and not any(x[2] in scope for lst in sub.values() for x in lst):
            continue
        members = []
        for k2, lst in sub.items():
            members.append({"norm": k2, "items": [{"ar": a, "en": e, "src": s, "at": l} for a, e, s, l in lst]})
        out.append({"key": key, "members": members})
    return sorted(out, key=lambda g: -len(g["members"]))

terms_scope = {"spine", "spine-row", "glossary"}
en_terms = group_report(by_en, True, scope=terms_scope)
en_all = group_report(by_en, True)
ar_terms = group_report(by_ar, False, scope=terms_scope)
ar_all = group_report(by_ar, False)
print("pairs", len(pairs))
print("English names with >=2 Arabic (term scope):", len(en_terms), " (all):", len(en_all))
print("Arabic terms with >=2 English (term scope):", len(ar_terms), " (all):", len(ar_all))
json.dump({"en_terms": en_terms, "en_all": en_all, "ar_terms": ar_terms, "ar_all": ar_all}, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("written", OUT)
