"""Find every place the map's English must follow a term change.

Input: final_changes.json, a list of {"ar", "en_old", "en_new", "reason"?}.
Output:
  exact.json  - texts equal to an old English (any case): renamed outright, no judgement needed.
  hits/h-NNN.json - every other text containing an old English as whole words (singular or plural,
                    any case), batched; each text lists the changes that touch it, for an agent to
                    rewrite (or leave, where the word is used in another sense).
Sources: data/english.json (concept names), the glossary (compound entries), the three spines
(en, question_en, criterion_en, page, members' en), data/views.json intros (English).
Usage: python -I -X utf8 hits.py final_changes.json [--batch 20]"""
import json, re, sys
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
HERE = Path(__file__).resolve().parent
SCRATCH = HERE.parent
BATCH = int(sys.argv[sys.argv.index("--batch") + 1]) if "--batch" in sys.argv else 20
changes = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
changes = [c for c in changes if c["en_old"].strip().lower() != c["en_new"].strip().lower()]


def core(s: str) -> str:
    return re.sub(r"\s*\(.*?\)\s*$", "", s).strip()


pats = []
for c in changes:
    k = core(c["en_old"])
    if not k:
        continue
    pats.append((c, re.compile(r"(?<![\w-])" + re.escape(k) + r"(s|es)?(?![\w-])", re.I)))

# ---- gather every English text with an address and the Arabic it names
texts = []  # (src, text, ar)
nodes = json.loads((MAP / "data" / "tree.json").read_text(encoding="utf-8"))["nodes"]
english = json.loads((MAP / "data" / "english.json").read_text(encoding="utf-8"))
for k, v in english.items():
    texts.append((f"english:{k}", v, (nodes.get(k) or {}).get("name", k)))
g = json.loads((MAP / "design" / "glossary.json").read_text(encoding="utf-8"))
for t in g["terms"]:
    texts.append((f"glossary:{t['ar']}", t["en"], t["ar"]))
for k in ("irab", "nahw", "sarf"):
    s = json.loads((MAP / "design" / f"spine-{k}.json").read_text(encoding="utf-8"))

    def walk(n):
        for f in ("en", "question_en", "criterion_en", "page"):
            if n.get(f):
                texts.append((f"spine-{k}:{n['id']}:{f}", n[f], n.get("ar", "") + ("" if f == "en" else f" ({f})")))
        for i, m in enumerate(n.get("members") or []):
            if isinstance(m, dict) and m.get("en"):
                texts.append((f"spine-{k}:{n['id']}:member:{i}", m["en"], m.get("ar", "")))
        for c in n.get("children") or []:
            walk(c)

    walk(s["root"])
v = json.loads((MAP / "data" / "views.json").read_text(encoding="utf-8"))
for key in v:
    texts.append((f"views:{key}:intro", v[key]["intro"], v[key].get("title", key) + " (intro)"))

# ---- what the family judges said to keep: (Arabic or slug, English) pairs never touched
keeps = {}  # (Arabic or slug, English) -> the family tags that decided to keep it
fam_path = HERE / "families_result.json"
if fam_path.exists():
    fam = json.loads(fam_path.read_text(encoding="utf-8"))
    for r in fam.get("results", []):
        for x in r["decision"]["decisions"]:
            if x["en_now"].strip().lower() == x["en_final"].strip().lower():
                keeps.setdefault((x["ar"].strip(), x["en_now"].strip().lower()), set()).add(r["tag"])
for c in changes:
    c["tag"] = (c.get("from") or "").split(" ")[0]


def blocked(c, srckey, ar, text) -> bool:
    """A family's keep of this very text blocks that family's changes on it, not another family's."""
    tags = keeps.get((srckey, text.strip().lower()), set()) | keeps.get((ar, text.strip().lower()), set())
    return c["tag"] in tags


def arcore(a: str) -> str:
    a = re.sub(r"\(.*?\)", "", a or "").split("/")[0]
    a = re.sub(r"[ً-ْٰ]", "", a)
    a = a.replace("listed-", "").replace("-", "").replace("ال", "").replace("أ", "ا").replace("إ", "ا").replace("آ", "ا").replace("ة", "ه").replace("ى", "ي")
    return re.sub(r"[^؀-ۿ]", "", a)


def related(ar_change: str, ar_text: str) -> bool:
    a, b = arcore(ar_change), arcore(ar_text)
    return bool(a and b and (a[:4] in b or b[:4] in a))


slugs = set(english.keys())
# ---- classify
old_exact = {}
for c in changes:
    old_exact.setdefault(c["en_old"].strip().lower(), c)
exact, hits, kept = [], {}, 0
for src, text, ar in texts:
    if src.startswith("glossary:"):
        if any(c["ar"] == ar for c in changes):
            continue  # the entry itself is updated by its Arabic
    srckey = src.split(":")[1] if src.startswith("english:") else ar
    key = text.strip().lower()
    if key in old_exact:
        c = old_exact[key]
        textlevel = not c["ar"] or c.get("text")
        if c["ar"] in slugs:
            ok = src == f"english:{c['ar']}"  # a slug-keyed decision names one concept
        else:
            ok = textlevel or related(c["ar"], ar)
        if ok and not blocked(c, srckey, ar, text):
            exact.append({"src": src, "old": text, "new": c["en_new"], "ar": c["ar"], "names": ar})
            continue
        # an equal text about another Arabic term, or one its family kept: the agent decides
    touching = [c for c, p in pats if p.search(text) and not blocked(c, srckey, ar, text)]
    if not touching and any(p.search(text) for c, p in pats):
        kept += 1
    if touching:
        hits.setdefault(text, {"text": text, "srcs": [], "ar": [], "changes": []})
        hits[text]["srcs"].append(src)
        if ar and ar not in hits[text]["ar"]:
            hits[text]["ar"].append(ar)
        for c in touching:
            rec = {"ar": c["ar"], "en_old": c["en_old"], "en_new": c["en_new"]}
            if c.get("forms"):
                rec["forms"] = c["forms"]
            if rec not in hits[text]["changes"]:
                hits[text]["changes"].append(rec)

(HERE / "exact.json").write_text(json.dumps(exact, ensure_ascii=False, indent=1), encoding="utf-8")
out = HERE / "hits"
out.mkdir(exist_ok=True)
for f in out.glob("h-*.json"):
    f.unlink()
items = sorted(hits.values(), key=lambda h: (min(c["en_old"].lower() for c in h["changes"]), h["text"].lower()))
n = 0
for i in range(0, len(items), BATCH):
    n += 1
    chunk = items[i:i + BATCH]
    for j, h in enumerate(chunk):
        h["h"] = j + 1
        h["long"] = len(h["text"]) > 160
    (out / f"h-{n:03d}.json").write_text(json.dumps({"batch": f"h-{n:03d}", "texts": chunk}, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"{len(changes)} changes; {len(exact)} exact renames; {len(items)} texts to rewrite in {n} batches; {kept} texts kept by family decision")
from collections import Counter
cnt = Counter(c["en_old"] for h in items for c in h["changes"])
for en, k in cnt.most_common(25):
    print(f"  {k:4d}  {en}")
