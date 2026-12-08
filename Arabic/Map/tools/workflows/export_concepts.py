"""Export the 7,052 book concepts in units of UNIT for the English gloss pass:
id, names, current English, best definition, parents, outlines. Writes english/concepts/u-NNN.json + manifest."""
import json, sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[2]   # Arabic/Map
sys.path.insert(0, str(MAP / "tools"))
from assemble import best_definition  # noqa: E402

HERE = Path(__file__).resolve().parent
OUT = HERE / "concepts"
UNIT = 30
tree = json.loads((MAP / "data" / "tree.json").read_text(encoding="utf-8"))
N, E = tree["nodes"], tree["children"]
H = json.loads((MAP / "data" / "hung.json").read_text(encoding="utf-8"))["outlines"]
full = {k: set(H[k]["inside"]) | set(H[k]["attached"]) for k in H}
PAR = {}
for pid, lst in E.items():
    for c in lst:
        PAR.setdefault(c["id"], []).append(pid)
order = sorted(N, key=lambda c: (-len(N[c]["books"]), N[c]["name"]))
OUT.mkdir(parents=True, exist_ok=True)
for f in OUT.glob("u-*.json"):
    f.unlink()
manifest = []
for i in range(0, len(order), UNIT):
    chunk = []
    for cid in order[i:i + UNIT]:
        n = N[cid]
        d_ar, d_en, _ = best_definition(n, [0, 0])
        chunk.append({"id": cid, "names": [x["ar"] for x in n["names"][:5]], "en": n.get("en", ""),
                      "definition_ar": d_ar[:260], "definition_en": d_en[:260], "books": len(n["books"]),
                      "parents": [N[p]["name"] for p in PAR.get(cid, [])[:3]],
                      "outlines": [k for k in ("irab", "nahw", "sarf") if cid in full[k]]})
    name = f"u-{i // UNIT + 1:03d}"
    (OUT / f"{name}.json").write_text(json.dumps({"unit": name, "concepts": chunk}, ensure_ascii=False, indent=1), encoding="utf-8")
    manifest.append({"name": name, "n": len(chunk)})
(HERE / "concepts.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
print(len(order), "concepts ->", len(manifest), "units")
