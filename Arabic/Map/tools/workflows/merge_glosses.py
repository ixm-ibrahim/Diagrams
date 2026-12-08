"""Merge a gloss pass's verified results (BASE/concepts/u-NNN.out.json) into data/english.json,
keeping every existing entry that the pass did not cover.
Usage: python -I -X utf8 merge_glosses.py BASE [--dry]"""
import json, re, sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[2]   # Arabic/Map
BASE = Path(sys.argv[1])
dry = "--dry" in sys.argv
N = json.loads((MAP / "data" / "tree.json").read_text(encoding="utf-8"))["nodes"]
p = MAP / "data" / "english.json"
EN = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
BAD = re.compile(r"\((?:al-|an-|a[lt]-)[a-zʿʾāīūḥṣḍṭẓ\- ]*\)", re.I)
added = changed = 0
warn = []
for f in sorted((BASE / "concepts").glob("u-*.out.json")):
    for g in json.loads(f.read_text(encoding="utf-8-sig"))["glosses"]:
        cid, en = g.get("id", ""), (g.get("en") or "").strip()
        if cid not in N or not en:
            continue
        if BAD.search(en) or len(en.split()) > 10:
            warn.append(f"{cid}: {en!r}")
        if cid not in EN:
            added += 1
        elif EN[cid] != en:
            changed += 1
        EN[cid] = en
print(f"{added} added, {changed} changed; {len(EN)} entries; warnings {len(warn)}")
for w in warn[:20]:
    print("   !", w)
if not dry:
    p.write_text(json.dumps(EN, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
    print("written data/english.json")
