"""Apply the naming workflow's result (names/result.json) to the spine files:
for every question, the old 'ar'/'en' become 'question_ar'/'question_en' and the short
labels become 'ar'/'en'; the shortened kinds get their short names. Then re-renders the .md.
Usage: python -I -X utf8 apply_names.py [--dry]"""
import json, re, subprocess, sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[2]   # Arabic/Map
HERE = Path(__file__).resolve().parent
dry = "--dry" in sys.argv
res = json.loads((HERE / "result.json").read_text(encoding="utf-8"))

BAD = re.compile(r"[:()]|باعتبار")
for o in res["outlines"]:
    k = o["key"]
    p = MAP / "design" / f"spine-{k}.json"
    spine = json.loads(p.read_text(encoding="utf-8"))
    by_id = {}

    def walk(n):
        by_id[n["id"]] = n
        for c in n.get("children") or []:
            walk(c)
    walk(spine["root"])
    labels = {x["id"]: x for x in o["labels"]}
    kinds = {x["id"]: x for x in o.get("kinds", [])}
    done, warn = 0, []
    for sid, n in by_id.items():
        if n.get("type") == "axis":
            x = labels.get(sid)
            if not x:
                warn.append(f"no label for {sid} {n['ar']}")
                continue
            ar, en = x["ar"].strip(), x["en"].strip()
            if BAD.search(ar) or BAD.search(en) or len(en.split()) > 5 or not ar or not en:
                warn.append(f"label breaks the rules: {sid} {ar!r} / {en!r}")
            if not n.get("question_ar"):
                n["question_ar"], n["question_en"] = n["ar"], n.get("en", "")
            n["ar"], n["en"] = ar, en
            done += 1
        elif sid in kinds:
            x = kinds[sid]
            n["ar"], n["en"] = x["ar"].strip(), x["en"].strip()
            done += 1
    # put question_ar/en right after en for readability
    def reorder(n):
        if "question_ar" in n:
            keys = list(n.keys())
            rest = {k2: n[k2] for k2 in keys if k2 not in ("question_ar", "question_en")}
            out = {}
            for k2, v2 in rest.items():
                out[k2] = v2
                if k2 == "en":
                    out["question_ar"], out["question_en"] = n["question_ar"], n.get("question_en", "")
            n.clear(); n.update(out)
        for c in n.get("children") or []:
            reorder(c)
    reorder(spine["root"])
    # sibling labels must differ
    def sibs(n):
        kids = n.get("children") or []
        seen = {}
        for c in kids:
            key = (c["ar"], c.get("en", ""))
            if key in seen:
                warn.append(f"siblings share a label under {n['ar']}: {key}")
            seen[key] = 1
        for c in kids:
            sibs(c)
    sibs(spine["root"])
    print(f"{k}: {done} renamed; {len(warn)} warnings")
    for w in warn:
        print("   !", w)
    if not dry:
        p.write_text(json.dumps(spine, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        subprocess.run([sys.executable, "-I", "-X", "utf8", str(MAP / "tools" / "render_spine.py"), str(p), str(p.with_suffix(".md")), "--check"], check=True)
