"""Export every classification node of the three spines, with its context, in units of 40,
for the heading pass (subject + criterion instead of a list of the kinds).
Writes headings/units/u-NNN.json and headings/units.json."""
import json, re
from pathlib import Path

MAP = Path(__file__).resolve().parents[2]   # Arabic/Map
HERE = Path(__file__).resolve().parent
OUT = HERE / "units"
OUT.mkdir(parents=True, exist_ok=True)
for f in OUT.glob("u-*.json"):
    f.unlink()
rows = []
for k in ("irab", "nahw", "sarf"):
    sp = json.loads((MAP / "design" / f"spine-{k}.json").read_text(encoding="utf-8"))

    def walk(n, parent):
        kids = n.get("children") or []
        if n.get("type") == "axis":
            sibs = [c.get("en", "") for c in (parent.get("children") or []) if c is not n and c.get("type") == "axis"] if parent else []
            en = n.get("en", "")
            lists = bool(re.search(r"\b(and|or)\b", en)) and " by " not in en.lower()
            rows.append({"id": n["id"], "outline": k, "ar": n["ar"], "en": en,
                         "question_en": n.get("question_en", ""), "criterion_en": n.get("criterion_en", ""),
                         "parent": {"ar": parent["ar"], "en": parent.get("en", ""), "type": parent.get("type", "kind")} if parent else None,
                         "sibling_classifications": sibs,
                         "kinds": [c.get("en", "") + " (" + c["ar"] + ")" for c in kids][:12],
                         "lists_kinds": lists})
        for c in kids:
            walk(c, n)
    walk(sp["root"], None)
UNIT = 40
manifest = []
for i in range(0, len(rows), UNIT):
    name = f"u-{i // UNIT + 1:03d}"
    (OUT / f"{name}.json").write_text(json.dumps({"unit": name, "nodes": rows[i:i + UNIT]}, ensure_ascii=False, indent=1), encoding="utf-8")
    manifest.append({"name": name, "n": len(rows[i:i + UNIT])})
(HERE / "units.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
print(len(rows), "classifications ->", len(manifest), "units;", sum(r["lists_kinds"] for r in rows), "headings list their kinds")
for r in rows:
    if r["lists_kinds"]:
        print("  ", r["id"], r["en"], "|", r["ar"])
