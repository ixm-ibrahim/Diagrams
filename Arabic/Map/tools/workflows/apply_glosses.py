"""Merge the verified concept glosses (concepts/u-NNN.out.json) into data/english.json,
the house-style English overlay that hang_spines.py and build_viewer.py apply.
Usage: python -I -X utf8 apply_glosses.py [--dry]"""
import json, re, sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[2]   # Arabic/Map
HERE = Path(__file__).resolve().parent
dry = "--dry" in sys.argv
N = json.loads((MAP / "data" / "tree.json").read_text(encoding="utf-8"))["nodes"]
BAD = re.compile(r"\((?:al-|an-|a[lt]-)[a-zʿʾāīūḥṣḍṭẓ\- ]*\)", re.I)
out, missing, warn, changed = {}, [], [], 0
for m in json.loads((HERE / "concepts.json").read_text(encoding="utf-8")):
    f = HERE / "concepts" / f"{m['name']}.out.json"
    if not f.exists():
        missing.append(m["name"])
        continue
    for g in json.loads(f.read_text(encoding="utf-8-sig"))["glosses"]:
        cid, en = g.get("id", ""), (g.get("en") or "").strip()
        if cid not in N or not en:
            continue
        if BAD.search(en):
            warn.append(f"{cid}: {en!r}")
        if len(en.split()) > 10:
            warn.append(f"long {cid}: {en!r}")
        out[cid] = en
        if en != (N[cid].get("en") or ""):
            changed += 1
print(f"{len(out)} glosses ({changed} differ from the readers' English); missing units: {len(missing)} {missing[:10]}; warnings {len(warn)}")
for w in warn[:30]:
    print("   !", w)
if not dry:
    (MAP / "data" / "english.json").write_text(json.dumps(out, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
    print("written data/english.json")
