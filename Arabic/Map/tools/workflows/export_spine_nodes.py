"""Export every spine node with the context an English namer needs, in units of UNIT nodes
(preorder), plus one compact term list per outline for the glossary stage.
Writes english/spine/<k>/u-NNN.json, english/spine/<k>.json (manifest), english/terms-<k>.tsv."""
import json, re, sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[2]   # Arabic/Map
HERE = Path(__file__).resolve().parent
OUT = HERE / "spine"
UNIT = 40
OUTLINES = ["irab", "nahw", "sarf"]

for k in OUTLINES:
    s = json.loads((MAP / "design" / f"spine-{k}.json").read_text(encoding="utf-8"))
    nodes, groups = [], {}

    def walk(n, parent, depth):
        kids = n.get("children") or []
        rec = {"id": n["id"], "depth": depth, "type": n.get("type", "kind"), "ar": n["ar"], "en": n.get("en", ""),
               "page_start": (n.get("page") or "")[:220],
               "parent": {"id": parent["id"], "ar": parent["ar"], "en": parent.get("en", "")} if parent else None,
               "siblings": [{"id": c["id"], "ar": c["ar"], "en": c.get("en", "")} for c in (parent.get("children") or []) if c is not n] if parent else [],
               "children": [{"id": c["id"], "ar": c["ar"], "en": c.get("en", "")} for c in kids][:12]}
        if rec["type"] == "axis":
            rec["question_ar"], rec["question_en"] = n.get("question_ar", ""), n.get("question_en", "")
            rec["criterion_en"] = (n.get("criterion_en") or "")[:200]
            q = n.get("question_ar") or n["ar"]
            subj = re.sub(r"\s*\(.*?\)\s*", "", re.split(r"\s+باعتبار\s+", q)[0]).strip()
            rec["subject_ar"] = subj
            if parent:
                groups.setdefault((parent["id"], subj), []).append(rec)
        if rec["type"] == "list":
            rec["members"] = [m.get("ar", "") for m in (n.get("members") or [])][:12]
        nodes.append(rec)
        for c in kids:
            walk(c, n, depth + 1)

    walk(s["root"], None, 0)
    for (pid, subj), recs in groups.items():
        if len(recs) >= 2:
            for r in recs:
                r["overlapping_cuts"] = [{"id": x["id"], "ar": x["ar"], "en": x["en"], "criterion_en": x["criterion_en"]} for x in recs if x is not r]
    d = OUT / k
    d.mkdir(parents=True, exist_ok=True)
    for f in d.glob("u-*.json"):
        f.unlink()
    manifest = []
    for i in range(0, len(nodes), UNIT):
        name = f"u-{i // UNIT + 1:03d}"
        chunk = nodes[i:i + UNIT]
        (d / f"{name}.json").write_text(json.dumps({"outline": k, "purpose": s.get("purpose_en", ""), "unit": name, "nodes": chunk}, ensure_ascii=False, indent=1), encoding="utf-8")
        manifest.append({"name": name, "n": len(chunk)})
    (OUT / f"{k}.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    lines = ["# id\ttype\tArabic\tcurrent English"]
    lines += [f"{r['id']}\t{r['type']}\t{r['ar']}\t{r['en']}" for r in nodes]
    (HERE / f"terms-{k}.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(k, len(nodes), "nodes ->", len(manifest), "units;", sum(1 for r in nodes if r.get("overlapping_cuts")), "questions in overlapping groups")
