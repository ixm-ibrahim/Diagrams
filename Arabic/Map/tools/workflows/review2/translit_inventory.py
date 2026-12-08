"""Every transliterated word the map's English uses (a word carrying a macron, a dot or ʿ/ʾ), with how
often it appears in names and in page prose, examples, and the Arabic term it stands for when a
glossary entry is just that word. Patterns (faʿala…) and letter names are set aside automatically.
Writes review2/translit.json for the panel."""
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
HERE = Path(__file__).resolve().parent
TOK = re.compile(r"[A-Za-z\u0101\u012b\u016b\u1e63\u1e0d\u1e6d\u1e93\u1e25\u02bf\u02be\u0121\u1e0f\u1e6f-]*[\u0101\u012b\u016b\u1e63\u1e0d\u1e6d\u1e93\u1e25\u02bf\u02be\u0121\u1e0f\u1e6f][A-Za-z\u0101\u012b\u016b\u1e63\u1e0d\u1e6d\u1e93\u1e25\u02bf\u02be\u0121\u1e0f\u1e6f-]*")
PATTERN = re.compile(r"^(a|i|u|ta|tu|ya|ma|mi|mu|in|is|ist|if|yu)?f[\u0101aiu\u012b\u016b]*\u02bf[\u0101aiu\u012b\u016b]*l")   # f-ʿ-l skeleton
LETTER = {"bāʾ", "tāʾ", "thāʾ", "jīm", "ḥāʾ", "khāʾ", "dāl", "dhāl", "rāʾ", "zāy", "sīn", "shīn", "ṣād", "ḍād", "ṭāʾ", "ẓāʾ", "ʿayn",
          "ghayn", "fāʾ", "qāf", "kāf", "lām", "mīm", "nūn", "hāʾ", "wāw", "yāʾ", "alif", "hamza", "marbūṭa", "maftūḥa", "fatḥa", "ḍamma", "kasra",
          "shadda", "tāʾs", "wāws", "nūns", "lāms", "yāʾs", "hāʾs", "alifs", "āʾ", "ād", "āl", "ʿ"}

names_c, pages_c = Counter(), Counter()
ex = defaultdict(list)


def add(field: str, text: str) -> None:
    for m in TOK.findall(text):
        w = m.strip("-").lower()
        if not w:
            continue
        if field == "page":
            pages_c[w] += 1
        else:
            names_c[w] += 1
            if len(ex[w]) < 4 and text[:100] not in ex[w]:
                ex[w].append(text[:100])


english = json.loads((MAP / "data" / "english.json").read_text(encoding="utf-8"))
for v in english.values():
    add("concept", v)
for k in ("irab", "nahw", "sarf"):
    s = json.loads((MAP / "design" / f"spine-{k}.json").read_text(encoding="utf-8"))

    def walk(n):
        for f in ("en", "question_en", "criterion_en", "page"):
            if n.get(f):
                add(f, n[f])
        for m in n.get("members") or []:
            if isinstance(m, dict) and m.get("en"):
                add("member", m["en"])
        for c in n.get("children") or []:
            walk(c)

    walk(s["root"])
g = json.loads((MAP / "design" / "glossary.json").read_text(encoding="utf-8"))
by_en = defaultdict(list)
for t in g["terms"]:
    add("glossary", t["en"])
    by_en[t["en"].strip().lower()].append(t["ar"])
views = json.loads((MAP / "data" / "views.json").read_text(encoding="utf-8"))
for v in views.values():
    add("page", v.get("intro", ""))

terms, patterns, letters = [], [], []
for w in sorted(set(names_c) | set(pages_c), key=lambda w: -(names_c[w] + pages_c[w])):
    rec = {"word": w, "in_names": names_c[w], "in_pages": pages_c[w]}
    if w in LETTER:
        letters.append(rec)
        continue
    if PATTERN.match(w) and w not in ("fāʿil", "mafʿūl"):   # the two pattern names that double as term names stay for the panel
        patterns.append(rec)
        continue
    rec["examples"] = ex[w][:4]
    if w in by_en:
        rec["glossary_arabic_for_this_word"] = by_en[w]
    terms.append(rec)
out = {"note": "Every transliterated word in the map's English (names: concept names, spine names, questions, criteria, members, glossary; pages: the spine pages and intros). "
               "'patterns' and 'letters' were set aside automatically (patterns on the f-ʿ-l skeleton; letter and vowel names).",
       "terms": terms, "patterns": [p["word"] for p in patterns], "letters": [p["word"] for p in letters]}
(HERE / "translit.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"{len(terms)} words for the panel, {len(patterns)} patterns and {len(letters)} letters set aside")
print(", ".join(f"{t['word']}:{t['in_names']}/{t['in_pages']}" for t in terms[:120]))
