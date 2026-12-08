"""Apply the kind-name review that followed the fold: the decided name of every kind beneath a folded or hand-stated
division (units/d-NNN.final.json where it exists, else .prop.json), then the unifier's changes (unify.json), written
into design/spine-*.json as 'en'; the earlier name goes to design/alts_extra.json (by_id) so that the card still
shows it. Then the readable spines are re-rendered.
Usage: python -I -X utf8 apply_divisions.py [--dry]
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
DRY = "--dry" in sys.argv

decided = {}
for p in sorted((HERE / "units").glob("d-???.json")):
    f = p.with_name(p.stem + ".final.json")
    j = p.with_name(p.stem + ".prop.json")
    src = f if f.exists() else j
    if not src.exists():
        print("no decision for", p.stem)
        continue
    for d in json.loads(src.read_text(encoding="utf-8")).get("divisions", []):
        for kd in d.get("kinds", []):
            decided[kd["id"]] = ((kd.get("en") or "").strip(), d.get("why", ""), p.stem)
uni = HERE / "unify.json"
n_uni = 0
if uni.exists():
    for c in json.loads(uni.read_text(encoding="utf-8")).get("changes", []):
        decided[c["id"]] = ((c.get("en") or "").strip(), "unifier: " + c.get("why", ""), "unify")
        n_uni += 1


def walk(node, out):
    out[node["id"]] = node
    for c in node.get("children") or []:
        walk(c, out)


alts_path = MAP / "design" / "alts_extra.json"
A = json.loads(alts_path.read_text(encoding="utf-8"))
A.setdefault("by_id", {})
changed = same = 0
log = []
for k in ["irab", "nahw", "sarf"]:
    path = MAP / "design" / f"spine-{k}.json"
    raw = open(path, encoding="utf-8", newline="").read()
    crlf = "\r\n" in raw
    sp = json.loads(raw)
    J = {}
    walk(sp["root"], J)
    for nid, n in J.items():
        if nid not in decided or n.get("type") not in ("kind", "list"):
            continue
        new, why, unit = decided[nid]
        old = (n.get("en") or "").strip()
        if not new or new.lower() == old.lower():
            same += 1
            continue
        log.append(f"{nid}\t{n.get('ar')}\t{old}\t{new}\t{unit}\t{why[:160]}")
        if not DRY:
            n["en"] = new
            lst = A["by_id"].setdefault(nid, [])
            if old and not any(x.get("en", "").lower() == old.lower() for x in lst):
                lst.append({"en": old, "src": "the name until 2026-11-04, before the kinds were renamed to show their criterion"})
        changed += 1
    if not DRY:
        text = json.dumps(sp, ensure_ascii=False, indent=1)
        if crlf:
            text = text.replace("\n", "\r\n")
        open(path, "w", encoding="utf-8", newline="").write(text + ("\r\n" if crlf else "\n"))
(HERE / "kind_changes.tsv").write_text("id\tar\told\tnew\tunit\twhy\n" + "\n".join(log) + "\n", encoding="utf-8")
print(f"{changed} kind names changed, {same} kept, {n_uni} unifier changes; {'dry run' if DRY else 'written'}")
if not DRY:
    alts_path.write_text(json.dumps(A, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for k in ["irab", "nahw", "sarf"]:
        subprocess.run([sys.executable, "-I", "-X", "utf8", str(MAP / "tools" / "render_spine.py"), str(MAP / "design" / f"spine-{k}.json"), str(MAP / "design" / f"spine-{k}.md")], check=False)
