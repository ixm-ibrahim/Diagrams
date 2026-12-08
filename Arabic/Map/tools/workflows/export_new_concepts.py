"""Export, in units of 30, the concepts of data/tree.json that have no house-style English yet
(not in data/english.json), for the gloss pass (concept_glosses.js), plus the concepts whose
evidence a given book extended (their English may need the new names). Writes OUT/u-NNN.json
and OUT/../concepts.json as export_concepts.py does, so concept_glosses.js and apply_glosses.py
work unchanged with base=OUT's parent.

Usage: python -I -X utf8 export_new_concepts.py OUT_DIR [--book ID]"""
import json, sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[2]   # Arabic/Map
sys.path.insert(0, str(MAP / "tools"))
from assemble import best_definition  # noqa: E402

OUT = Path(sys.argv[1])
book = int(sys.argv[sys.argv.index("--book") + 1]) if "--book" in sys.argv else None
UNIT = 30
tree = json.loads((MAP / "data" / "tree.json").read_text(encoding="utf-8"))
N, E = tree["nodes"], tree["children"]
EN = json.loads((MAP / "data" / "english.json").read_text(encoding="utf-8")) if (MAP / "data" / "english.json").exists() else {}
H = json.loads((MAP / "data" / "hung.json").read_text(encoding="utf-8"))["outlines"]
full = {k: set(H[k]["inside"]) | set(H[k]["attached"]) for k in H}
PAR = {}
for pid, lst in E.items():
    for c in lst:
        PAR.setdefault(c["id"], []).append(pid)
wanted = [c for c in N if c not in EN or (book and book in N[c]["books"] and len(N[c]["books"]) == 1)]
order = sorted(wanted, key=lambda c: (-len(N[c]["books"]), N[c]["name"]))
OUT.mkdir(parents=True, exist_ok=True)
for f in OUT.glob("u-*.json"):
    f.unlink()
manifest = []
for i in range(0, len(order), UNIT):
    chunk = []
    for cid in order[i:i + UNIT]:
        n = N[cid]
        d_ar, d_en, _ = best_definition(n, [0, 0])
        chunk.append({"id": cid, "names": [x["ar"] for x in n["names"][:5]], "en": EN.get(cid) or n.get("en", ""),
                      "definition_ar": d_ar[:260], "definition_en": d_en[:260], "books": len(n["books"]),
                      "parents": [N[p]["name"] for p in PAR.get(cid, [])[:3]],
                      "outlines": [k for k in ("irab", "nahw", "sarf") if cid in full[k]]})
    name = f"u-{i // UNIT + 1:03d}"
    (OUT / f"{name}.json").write_text(json.dumps({"unit": name, "concepts": chunk}, ensure_ascii=False, indent=1), encoding="utf-8")
    manifest.append({"name": name, "n": len(chunk)})
(OUT.parent / "concepts.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
print(len(order), "concepts without house English ->", len(manifest), "units in", OUT)
