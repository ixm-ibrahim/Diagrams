"""Export every English name the viewer shows, for the second term review: the glossary (its 1,150
Arabic terms with their English and note), then every spine node whose English is not a glossary
entry; each with the alternatives already on record (the first review's proposals, the family
decisions, the readers' own English for the concepts of that name). Units of UNIT entries ->
review2/units/u-NNN.json, and all-english.tsv (every English in use with its Arabic)."""
import json
import re
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
HERE = Path(__file__).resolve().parent
REVIEW1 = HERE.parent / "review"
UNIT = 40
TASHKEEL = re.compile("[\u064b-\u0652\u0670\u0640]")


def norm(s: str) -> str:
    s = TASHKEEL.sub("", s)
    s = re.sub("[أإآٱ]", "ا", s).replace("ى", "ي").replace("ة", "ه")
    s = re.sub(r"^ال", "", s.strip())
    return re.sub(r"\s+", " ", s)


glossary = json.loads((MAP / "design" / "glossary.json").read_text(encoding="utf-8"))["terms"]
english = json.loads((MAP / "data" / "english.json").read_text(encoding="utf-8"))
tree = json.loads((MAP / "data" / "tree.json").read_text(encoding="utf-8"))
values = list(english.values())

# the readers' own English, by normalised Arabic name of the concept
readers: dict[str, set[str]] = {}
for cid, n in tree["nodes"].items():
    r = (n.get("en") or "").strip()
    cur = (english.get(cid) or "").strip()
    if r and r.lower() != cur.lower():
        for nm in n.get("names", []):
            readers.setdefault(norm(nm["ar"]), set()).add(r)

# the first review's proposals (accepted or refused) and the family decisions, by Arabic
prior: dict[str, list[dict]] = {}
for c in json.loads((REVIEW1 / "changes_all.json").read_text(encoding="utf-8")):
    ok = c.get("student_ok") and c.get("scholar_ok")
    for key in (c.get("ar") or "").split(" / "):
        prior.setdefault(norm(key), []).append({"en": c["en_new"], "src": "first review, " + ("accepted" if ok else "refused"), "was": c.get("en_old", "")})
fam = json.loads((REVIEW1 / "families_result.json").read_text(encoding="utf-8"))
for r in fam.get("results", []):
    for d in (r.get("decision") or {}).get("decisions", []) or []:
        for key in (d.get("ar") or "").split(" / "):
            if d.get("en_final") and d.get("en_now") and d["en_final"] != d["en_now"]:
                prior.setdefault(norm(key), []).append({"en": d["en_now"], "src": "family decision replaced it", "was": ""})


def uses(en: str) -> int:
    core = re.sub(r"\s*\(.*?\)\s*", " ", en).strip()
    if not core:
        return 0
    pat = re.compile(r"\b" + re.escape(core) + r"s?\b", re.I)
    return sum(1 for v in values if pat.search(v))


def on_record(ar: str, en: str) -> list[dict]:
    out, seen = [], {en.strip().lower()}
    for key in ar.split(" / "):
        k = norm(key)
        for p in prior.get(k, []):
            if p["en"].strip().lower() not in seen:
                seen.add(p["en"].strip().lower())
                out.append({"en": p["en"], "src": p["src"]})
        for r in sorted(readers.get(k, [])):
            if r.lower() not in seen:
                seen.add(r.lower())
                out.append({"en": r, "src": "a reader's English for a concept of this name"})
    return out[:8]


entries = []
seen_en = set()
for t in glossary:
    rec = {"k": "term", "ar": t["ar"], "en": t["en"], "note": t.get("note", ""), "uses": uses(t["en"]), "on_record": on_record(t["ar"], t["en"])}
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
                   "beneath": [c.get("en", "") for c in (n.get("children") or [])][:6], "on_record": on_record(n["ar"], en)}
            if n.get("type") == "axis":
                rec["question_en"] = n.get("question_en", "")
                rec["criterion_en"] = n.get("criterion_en", "")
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
withrec = sum(1 for e in entries if e["on_record"])
print(f"{len(entries)} entries ({terms} glossary terms, {len(entries) - terms} spine names; {withrec} with alternatives on record) -> {n_units} units")
flat = sorted({(e["en"], e["ar"]) for e in entries})
(HERE / "all-english.tsv").write_text("\n".join(f"{en}\t{ar}" for en, ar in flat) + "\n", encoding="utf-8")
print("all-english.tsv:", len(flat), "pairs")
