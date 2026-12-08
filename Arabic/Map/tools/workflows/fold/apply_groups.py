"""Apply the grouping review: for every node classified three or more ways whose decision (units/g-NNN.final.json
where it exists, else .judge.json) is 'group', insert a classification of classifications (a new axis with the next
free id) holding the member classifications in the decided order, and order the node's children as the layout
says; a 'flat' decision changes nothing. Dependencies reported are collected into dependencies.tsv for the user.
Then the readable spines are re-rendered.
Usage: python -I -X utf8 apply_groups.py [--dry]
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
DRY = "--dry" in sys.argv

decisions = {}
deps = []
for p in sorted((HERE / "units").glob("g-???.json")):
    f = p.with_name(p.stem + ".final.json")
    j = p.with_name(p.stem + ".judge.json")
    src = f if f.exists() else j
    unit = json.loads(p.read_text(encoding="utf-8"))
    nid = unit["node"]["id"]
    if not src.exists():
        print("no decision for", p.stem, nid)
        continue
    d = json.loads(src.read_text(encoding="utf-8"))
    decisions[nid] = (d, p.stem)
    for x in d.get("dependencies") or []:
        deps.append(f"{nid}\t{x.get('classification')}\t{x.get('depends_on')}\t{x.get('note', '')}")


def walk(node, out):
    out[node["id"]] = node
    for c in node.get("children") or []:
        walk(c, out)


log = []
for k in ["irab", "nahw", "sarf"]:
    path = MAP / "design" / f"spine-{k}.json"
    raw = open(path, encoding="utf-8", newline="").read()
    crlf = "\r\n" in raw
    sp = json.loads(raw)
    J = {}
    walk(sp["root"], J)
    nxt = max(int(i.split(":")[1]) for i in J) + 1
    touched = False
    for nid, (d, unit) in decisions.items():
        if nid not in J:
            continue
        n = J[nid]
        if d.get("decision") != "group":
            log.append(f"{nid}\t{n.get('en')}\tflat\t{d.get('why', '')[:200]}")
            continue
        kids = n.get("children") or []
        by_id = {c["id"]: c for c in kids}
        axes = [c["id"] for c in kids if c.get("type") == "axis"]
        layout = d.get("layout") or []
        used = []
        new_children = []
        ok = True
        for item in layout:
            if item.get("kind") == "single":
                cid = item.get("id")
                if cid not in by_id or cid in used:
                    ok = False
                    break
                new_children.append(by_id[cid])
                used.append(cid)
            else:
                members = item.get("members") or []
                if len(members) < 2 or any(m not in by_id or m in used for m in members):
                    ok = False
                    break
                g = {"id": f"{k}:{nxt}", "ar": item.get("heading_ar") or "", "en": item.get("heading_en") or "", "type": "axis",
                     "question_ar": "", "question_en": item.get("question_en") or "",
                     "criterion_ar": item.get("criterion_ar") or "", "criterion_en": item.get("criterion_en") or "",
                     "inferred": True,
                     "books": sorted({int(b) for m in members for b in (by_id[m].get("books") or [])}),
                     "page": item.get("why") or "", "children": [by_id[m] for m in members]}
                nxt += 1
                new_children.append(g)
                used.extend(members)
        if ok and set(used) != set(axes):
            ok = False
        if not ok:
            log.append(f"{nid}\t{n.get('en')}\tREFUSED (layout does not cover the classifications exactly)\t{json.dumps(layout, ensure_ascii=False)[:300]}")
            continue
        if len(new_children) < 2:
            log.append(f"{nid}\t{n.get('en')}\tREFUSED (a single item at the top)")
            continue
        rest = [c for c in kids if c.get("type") != "axis"]
        n["children"] = new_children + rest
        touched = True
        log.append(f"{nid}\t{n.get('en')}\tgrouped\t" + " | ".join((c.get("en") or "") + (" {" + ", ".join(x.get("en") or "" for x in c["children"]) + "}" if c.get("inferred") and all(x.get("type") == "axis" for x in c.get("children") or []) and c["id"] not in by_id else "") for c in new_children))
    if touched and not DRY:
        text = json.dumps(sp, ensure_ascii=False, indent=1)
        if crlf:
            text = text.replace("\n", "\r\n")
        open(path, "w", encoding="utf-8", newline="").write(text + ("\r\n" if crlf else "\n"))
(HERE / "group_changes.tsv").write_text("\n".join(log) + "\n", encoding="utf-8")
(HERE / "dependencies.tsv").write_text("node\tclassification\tdepends_on\tnote\n" + "\n".join(deps) + "\n", encoding="utf-8")
print("\n".join(log))
print(f"{sum(1 for l in log if chr(9) + 'grouped' in l)} nodes grouped, {sum(1 for l in log if chr(9) + 'flat' in l)} left flat, {len(deps)} dependencies reported; {'dry run' if DRY else 'written'}")
if not DRY:
    for k in ["irab", "nahw", "sarf"]:
        subprocess.run([sys.executable, "-I", "-X", "utf8", str(MAP / "tools" / "render_spine.py"), str(MAP / "design" / f"spine-{k}.json"), str(MAP / "design" / f"spine-{k}.md")], check=False)
