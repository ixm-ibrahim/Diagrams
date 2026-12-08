"""After apply_heads: the six classifications added by hand on 2026-11-03 (not in the review) take the heading of their
twin in another outline where they have one, or the criterion-form heading given here; two reviewed headings are
adjusted by hand; then the readable spines are re-rendered."""
import json
import subprocess
import sys
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
S, RAW = {}, {}


def walk(node, out):
    out[node["id"]] = node
    for c in node.get("children") or []:
        walk(c, out)


for k in ["irab", "nahw", "sarf"]:
    raw = open(MAP / "design" / f"spine-{k}.json", encoding="utf-8", newline="").read()
    RAW[k] = (json.loads(raw), "\r\n" in raw)
    S[k] = {}
    walk(RAW[k][0]["root"], S[k])

BY_HAND = {
    "irab:330": "Syntactic position",                       # was 'Having a syntactic position'
    "irab:16": "Shared cause (proper noun or adjective)",     # was 'Constant cause'
    "irab:400": "Accusative vocative form",
    "nahw:583": "Absolute object versatility",
    "nahw:593": "Government",                                 # beside its sibling 'Meaning' under the verb-specific particle
}
for nid, en in BY_HAND.items():
    k = nid.split(":")[0]
    print(nid, S[k][nid].get("en"), "→", en)
    S[k][nid]["en"] = en
# twins: the same Arabic classification in another outline takes the same heading
for nid in ["nahw:586", "nahw:590", "sarf:446"]:
    k = nid.split(":")[0]
    ar = S[k][nid]["ar"]
    twin = None
    for k2 in S:
        if k2 == k:
            continue
        for i, n in S[k2].items():
            if n.get("type") == "axis" and n.get("ar") == ar:
                twin = (i, n)
    if twin:
        print(nid, S[k][nid].get("en"), "→", twin[1]["en"], f"(twin {twin[0]})")
        S[k][nid]["en"] = twin[1]["en"]
        for f in ("question_en", "criterion_en"):
            if twin[1].get(f):
                S[k][nid][f] = twin[1][f]
    else:
        print(nid, "no twin:", ar)
for k in S:
    sp, crlf = RAW[k]
    text = json.dumps(sp, ensure_ascii=False, indent=1)
    if crlf:
        text = text.replace("\n", "\r\n")
    open(MAP / "design" / f"spine-{k}.json", "w", encoding="utf-8", newline="").write(text + ("\r\n" if crlf else "\n"))
    subprocess.run([sys.executable, "-I", "-X", "utf8", str(MAP / "tools" / "render_spine.py"), str(MAP / "design" / f"spine-{k}.json"), str(MAP / "design" / f"spine-{k}.md")], check=False)
