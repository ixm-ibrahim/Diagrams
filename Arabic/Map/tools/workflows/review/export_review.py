"""Export every English name the viewer shows, for a term review: the glossary (1,150 Arabic terms
with their English and the note that records why), then every spine node whose English is not
already a glossary entry. Units of UNIT entries -> review/units/u-NNN.json."""
import json, re, sys
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
HERE = Path(__file__).resolve().parent
SCRATCH = HERE.parent
UNIT = 40

glossary = json.loads((MAP / "design" / "glossary.json").read_text(encoding="utf-8"))["terms"]
english = json.loads((MAP / "data" / "english.json").read_text(encoding="utf-8"))
values = list(english.values())


def uses(en: str) -> int:
    """How many concept names in english.json contain this English, whole words, any case."""
    core = re.sub(r"\s*\(.*?\)\s*", " ", en).strip()
    if not core:
        return 0
    pat = re.compile(r"\b" + re.escape(core) + r"s?\b", re.I)
    return sum(1 for v in values if pat.search(v))


entries = []
seen_en = set()
for t in glossary:
    rec = {"k": "term", "ar": t["ar"], "en": t["en"], "note": t.get("note", ""), "uses": uses(t["en"])}
    entries.append(rec)
    seen_en.add(t["en"].strip().lower())

OUTLINE = {"irab": "inflection", "nahw": "syntax", "sarf": "morphology"}
for k, name in OUTLINE.items():
    s = json.loads((MAP / "design" / f"spine-{k}.json").read_text(encoding="utf-8"))
    seen_pair = set()

    def walk(n, parent):
        en = (n.get("en") or "").strip()
        key = (n["ar"], en)
        if en and en.lower() not in seen_en and key not in seen_pair:
            seen_pair.add(key)
            rec = {"k": "node", "id": n["id"], "outline": name, "type": n.get("type", "kind"), "ar": n["ar"], "en": en,
                   "parent": {"ar": parent["ar"], "en": parent.get("en", "")} if parent else None,
                   "beneath": [c.get("en", "") for c in (n.get("children") or [])][:6]}
            if n.get("type") == "axis":
                rec["question_en"] = n.get("question_en", "")
            if n.get("type") == "list":
                rec["members"] = [m.get("en") or m.get("ar", "") for m in (n.get("members") or [])][:8]
            entries.append(rec)
        for c in n.get("children") or []:
            walk(c, n)

    walk(s["root"], None)

out = HERE / "units"
out.mkdir(exist_ok=True)
for f in out.glob("u-*.json"):
    f.unlink()
n_units = 0
for i in range(0, len(entries), UNIT):
    n_units += 1
    chunk = entries[i:i + UNIT]
    for j, e in enumerate(chunk):
        e["i"] = j + 1
    (out / f"u-{n_units:03d}.json").write_text(json.dumps({"unit": f"u-{n_units:03d}", "entries": chunk}, ensure_ascii=False, indent=1), encoding="utf-8")
terms = sum(1 for e in entries if e["k"] == "term")
print(f"{len(entries)} entries ({terms} glossary terms, {len(entries) - terms} spine names) -> {n_units} units")
# a flat list of every English in use, for collision checks by the judges
flat = sorted({(e["en"], e["ar"]) for e in entries})
(HERE / "all-english.tsv").write_text("\n".join(f"{en}\t{ar}" for en, ar in flat) + "\n", encoding="utf-8")
print("all-english.tsv:", len(flat), "pairs")
