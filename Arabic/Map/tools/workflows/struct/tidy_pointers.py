"""After a hang: remove from design/placements.json every pointer (xref) whose target outline holds the concept
neither hung nor attached, and every 'topic' placement without a target in an outline that does not hold the
concept. Both are dead: the hang already drops such pointers and shows the concept at its book place.
Usage: python -I -X utf8 tidy_pointers.py [--dry]"""
import json
import sys
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
DRY = "--dry" in sys.argv
H = json.loads((MAP / "data" / "hung.json").read_text(encoding="utf-8"))["outlines"]
holds = {k: set(o["inside"]) | set(o["attached"]) for k, o in H.items()}
pl_path = MAP / "design" / "placements.json"
PL = json.loads(pl_path.read_text(encoding="utf-8"))
removed = []
for k in list(PL):
    for cid, p in list(PL[k].items()):
        how = p.get("how")
        if how == "xref":
            t = p.get("outline", "")
            if t not in holds or cid not in holds[t]:
                removed.append(f"{k} {cid}: pointer to {t}, which does not hold it")
                del PL[k][cid]
        elif how == "topic" and not p.get("to") and cid not in holds.get(k, set()):
            removed.append(f"{k} {cid}: ruling placement without a target in an outline that does not hold it")
            del PL[k][cid]
for r in removed:
    print("  ", r)
print(f"{len(removed)} dead placements" + (" (dry run)" if DRY else " removed"))
if not DRY:
    pl_path.write_text(json.dumps(PL, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
