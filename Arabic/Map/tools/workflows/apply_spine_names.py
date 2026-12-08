"""Apply the verified English names (spine/<k>/u-NNN.out.json) to the spine files and re-render them.
Usage: python -I -X utf8 apply_spine_names.py [--dry]"""
import json, re, subprocess, sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[2]   # Arabic/Map
HERE = Path(__file__).resolve().parent
dry = "--dry" in sys.argv
BAD = re.compile(r"\((?:al-|an-|a[lt]-)?[a-zʿʾāīūḥṣḍṭẓ\- ]*\)|\btaṣrīf\b|\bnaḥw\b|\biʿrāb\b|\bbināʾ\b|\bṣarf\b", re.I)
for k in ["irab", "nahw", "sarf"]:
    p = MAP / "design" / f"spine-{k}.json"
    spine = json.loads(p.read_text(encoding="utf-8"))
    by_id = {}

    def walk(n):
        by_id[n["id"]] = n
        for c in n.get("children") or []:
            walk(c)
    walk(spine["root"])
    names, missing_units = {}, []
    for m in json.loads((HERE / "spine" / f"{k}.json").read_text(encoding="utf-8")):
        f = HERE / "spine" / k / f"{m['name']}.out.json"
        if not f.exists():
            missing_units.append(m["name"])
            continue
        for x in json.loads(f.read_text(encoding="utf-8-sig"))["names"]:
            names[x["id"]] = x["en"].strip()
    changed, warn = 0, []
    for sid, n in by_id.items():
        en = names.get(sid)
        if en is None:
            warn.append(f"no name for {sid} {n['ar']}")
            continue
        if BAD.search(en):
            warn.append(f"style: {sid} {en!r}")
        if len(en.split()) > (4 if n.get("type") == "axis" else 7):
            warn.append(f"long: {sid} {en!r}")
        if en != n.get("en", ""):
            n["en"] = en
            changed += 1
    # siblings must differ
    def sibs(n):
        seen = {}
        for c in n.get("children") or []:
            if c.get("en") in seen:
                warn.append(f"siblings share an English under {n['ar']}: {c.get('en')!r}")
            seen[c.get("en")] = 1
            sibs(c)
    sibs(spine["root"])
    print(f"{k}: {changed} names changed of {len(by_id)}; {len(warn)} warnings; missing units: {missing_units}")
    for w in warn[:40]:
        print("   !", w)
    if not dry:
        p.write_text(json.dumps(spine, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        subprocess.run([sys.executable, "-I", "-X", "utf8", str(MAP / "tools" / "render_spine.py"), str(p), str(p.with_suffix(".md")), "--check"], check=True)
