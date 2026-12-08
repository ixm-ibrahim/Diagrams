"""Merge the verified verdict files (units/<k>/u-NNN.out.json) into design/placements.json.
Validates every target against the hung outlines; what cannot be applied is downgraded and reported.
Usage: python -I -X utf8 merge_verdicts.py [irab nahw sarf] [--write]"""
import json, sys, collections
from pathlib import Path

MAP = Path(__file__).resolve().parents[2]   # Arabic/Map
HERE = Path(__file__).resolve().parent
ADD = "--add" in sys.argv or "--new" in sys.argv   # overlay a later pass on the existing placements
UNITS = HERE / ("units3" if "--new" in sys.argv else ("units2" if ADD else "units"))
OUTLINES = ["irab", "nahw", "sarf"]
NAMES = {"irab": "iʿrāb", "nahw": "naḥw", "sarf": "ṣarf"}
GROUPS = {"pending", "topics", "xrefs"}
write = "--write" in sys.argv
only = [a for a in sys.argv[1:] if a in OUTLINES] or OUTLINES

N = json.loads((MAP / "data" / "tree.json").read_text(encoding="utf-8"))["nodes"]
hung = json.loads((MAP / "data" / "hung.json").read_text(encoding="utf-8"))
existing = json.loads((MAP / "design" / "placements.json").read_text(encoding="utf-8")) if (MAP / "design" / "placements.json").exists() else {}
out = {k: dict(existing.get(k, {})) for k in OUTLINES}
report = []

for k in only:
    S, ED = hung["outlines"][k]["nodes"], hung["outlines"][k]["edges"]
    designed = {sid for sid in S if any(e["id"] in S and S[e["id"]]["type"] not in GROUPS for e in ED.get(sid, []))}
    manifest = json.loads((UNITS / f"{k}.json").read_text(encoding="utf-8"))
    cnt = collections.Counter()
    missing, seen = [], {}
    if not ADD:
        out[k] = {}
    for m in manifest:
        p = Path(m["out"])
        if not p.exists():
            missing.append(m["name"])
            continue
        try:
            d = json.loads(p.read_text(encoding="utf-8-sig"))
        except Exception as ex:  # noqa: BLE001
            missing.append(f"{m['name']} (unreadable: {ex})")
            continue
        for v in d.get("verdicts", []):
            cid, how, why = v.get("id", ""), v.get("how", ""), (v.get("why") or "").strip()
            if cid not in N:
                cnt["unknown concept"] += 1
                continue
            if cid in seen and seen[cid] != "keep":
                cnt["duplicate verdict (first kept)"] += 1
                continue
            seen[cid] = how
            cnt[how] += 1
            if how == "keep":
                out[k][cid] = {"how": "keep", "why": why}
            elif how in ("attach", "under"):
                to = v.get("to", "")
                if to in S and S[to]["type"] not in GROUPS:
                    if how == "under" and to in designed:
                        out[k][cid] = {"how": "pending", "why": why + " (its place has questions beneath it; it needs one of them)"}
                        cnt["under a node with questions -> pending"] += 1
                    else:
                        out[k][cid] = {"how": how, "to": to, "why": why}
                elif how == "under" and to in N and to in hung["outlines"][k]["inside"]:
                    out[k][cid] = {"how": how, "to": to, "why": why}
                    cnt["under a book concept"] += 1
                else:
                    cnt[f"{how} to unknown target -> dropped"] += 1
                    report.append(f"{k}: {how} {cid} -> {to!r} unknown")
            elif how == "xref":
                o2 = v.get("outline", "")
                if o2 in OUTLINES and o2 != k:
                    out[k][cid] = {"how": "xref", "outline": o2, "why": why}
                else:
                    cnt["xref without a valid outline -> dropped"] += 1
            elif how in ("topic", "pending"):
                out[k][cid] = {"how": how, "why": why}
            else:
                cnt[f"unknown how {how!r}"] += 1
            for cx in v.get("children_xref") or []:
                c2, o2 = cx.get("id", ""), cx.get("outline", "")
                if c2 in N and o2 in OUTLINES and o2 != k and c2 not in out[k] and c2 not in seen:
                    out[k][c2] = {"how": "xref", "outline": o2, "why": f"Belongs to the {NAMES[o2]} outline (listed under {N[cid]['name']})."}
                    cnt["child pointer"] += 1
    print(f"== {k}: {len(manifest) - len(missing)} of {len(manifest)} unit files; placements {len(out[k])}")
    print("   ", dict(cnt))
    if missing:
        print("    missing:", ", ".join(missing))
for r in report[:40]:
    print("   ", r)
if write:
    (MAP / "design" / "placements.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("written: design/placements.json")
else:
    (HERE / "placements.preview.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("preview written beside this script (use --write to apply)")
