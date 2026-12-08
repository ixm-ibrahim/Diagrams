"""After the second review is applied: report every transliterated word (a word carrying a macron,
a dot or ʾ/ʿ) still in the map's English (names, headings, pages, intros), grouped by word with
example texts, so that the leftovers can be swept; letter names, particles and patterns are the
panel's allowed transliterations and are set apart. With --apply, apply RULES (regex -> replacement,
case-preserving) to every text and print the counts.
Usage: python -I -X utf8 residue.py [--apply]"""
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
APPLY = "--apply" in sys.argv
TOK = re.compile(r"\b[\w\u0100-\u024F\u1E00-\u1EFFʾʿ'’-]*[āīūḍḥṣṭẓṯḏġʾʿ][\w\u0100-\u024F\u1E00-\u1EFFʾʿ'’-]*\b")
LETTERS = {"tāʾ", "wāw", "yāʾ", "hāʾ", "bāʾ", "fāʾ", "kāf", "lām", "mīm", "nūn", "sīn", "dāl", "ṣād", "ḍād", "ṭāʾ", "ẓāʾ", "ʿayn", "ghayn", "qāf",
           "rāʾ", "zāy", "shīn", "thāʾ", "dhāl", "jīm", "ḥāʾ", "khāʾ", "hamza", "alif", "fatḥa", "kasra", "ḍamma", "sukūn", "shadda", "tanwīn"}
PARTICLES = {"inna", "anna", "an", "in", "lam", "lammā", "lan", "law", "lawlā", "idhā", "idh", "ḥattā", "kay", "lākin", "lākinna", "laysa", "kāna", "ẓanna",
             "illā", "ghayr", "siwā", "khalā", "ʿadā", "ḥāshā", "mā", "lā", "ʿasā", "kāda", "niʿma", "biʾsa", "ḥabbadhā", "ayy", "man", "min", "ʿan", "ilā",
             "ʿalā", "fī", "rubba", "mundhu", "mudh", "matā", "ayna", "annā", "kayfa", "kam", "ḥaythu", "idhan", "sawfa", "qad", "hal", "yā", "ayā", "hayā",
             "wā", "ā", "iyyā", "ʿinda", "ladā", "ladun", "maʿa", "ʿindamā", "baynamā", "kullamā", "lammā", "immā", "ammā", "alā", "amā", "bal", "thumma", "aw", "am", "fa", "wa"}
PATTERN = re.compile(r"^(a|i|u|ta|tu|ya|ma|mi|mu|in|is|ist|if|yu|mus|muf)?f[āaiuīū]*ʿ[āaiuīū]*l", re.I)

RULES = [  # applied with --apply; case kept from the matched text
]

texts = []   # (where, key, text, setter)
g = json.loads((MAP / "design" / "glossary.json").read_text(encoding="utf-8"))
for t in g["terms"]:
    texts.append(("glossary", t["ar"], t["en"], (t, "en")))
e = json.loads((MAP / "data" / "english.json").read_text(encoding="utf-8"))
for k in e:
    texts.append(("english", k, e[k], (e, k)))
spines = {}
for k in ("irab", "nahw", "sarf"):
    p = MAP / "design" / f"spine-{k}.json"
    spines[k] = json.loads(p.read_text(encoding="utf-8"))

    def walk(n):
        for f in ("en", "question_en", "criterion_en", "page"):
            if n.get(f):
                texts.append((f"spine-{k}:{f}", n.get("id", ""), n[f], (n, f)))
        for m in n.get("members") or []:
            if m.get("en"):
                texts.append((f"spine-{k}:member", n.get("id", ""), m["en"], (m, "en")))
        for c in n.get("children") or []:
            walk(c)
    walk(spines[k]["root"])
v = json.loads((MAP / "data" / "views.json").read_text(encoding="utf-8"))
for k in v:
    if v[k].get("intro"):
        texts.append((f"views:{k}", k, v[k]["intro"], (v[k], "intro")))

if APPLY and RULES:
    def recase(src, new):
        return new[:1].upper() + new[1:] if src[:1].isupper() else new
    counts = Counter()
    for where, key, text, (obj, f) in texts:
        out = text
        for pat, rep in RULES:
            out, n = re.subn(pat, lambda m: recase(m.group(0), m.expand(rep) if "\\" in rep else rep), out, flags=re.I)
            if n:
                counts[where.split(":")[0]] += n
        if out != text:
            obj[f] = out
            print(f"{where} {key}: {text[:90]!r} -> {out[:90]!r}")
    (MAP / "design" / "glossary.json").write_text(json.dumps(g, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (MAP / "data" / "english.json").write_text(json.dumps(e, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for k in spines:
        (MAP / "design" / f"spine-{k}.json").write_text(json.dumps(spines[k], ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (MAP / "data" / "views.json").write_text(json.dumps(v, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(dict(counts))
    sys.exit()

words: dict[str, Counter] = defaultdict(Counter)
examples: dict[str, list] = defaultdict(list)
for where, key, text, _ in texts:
    for m in TOK.finditer(text):
        w = m.group(0).strip("-'’")
        base = w.lower().rstrip("s") if w.lower().endswith("s") and not w.lower().endswith("ss") else w.lower()
        words[base][where.split(":")[0]] += 1
        if len(examples[base]) < 3:
            examples[base].append((where, text[:110]))
allowed, pats, other = [], [], []
for w, c in sorted(words.items(), key=lambda x: -sum(x[1].values())):
    n = sum(c.values())
    if w in LETTERS or w.rstrip("ʾ") in LETTERS or w in PARTICLES:
        allowed.append((w, n))
    elif PATTERN.match(w):
        pats.append((w, n))
    else:
        other.append((w, n, dict(c), examples[w]))
print(f"{len(texts)} texts; words with diacritics: {len(words)} (letters/particles {len(allowed)}, patterns {len(pats)}, other {len(other)})")
print("\n== OTHER (to decide) ==")
for w, n, c, ex in other:
    print(f"{n:4}  {w:22} {c}")
    for where, t in ex[:2]:
        print(f"        [{where}] {t}")
print("\n== patterns ==", ", ".join(f"{w} ({n})" for w, n in pats[:60]))
print("\n== letters / particles ==", ", ".join(f"{w} ({n})" for w, n in allowed[:80]))
