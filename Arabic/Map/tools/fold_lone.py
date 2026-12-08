"""Fold every lone classification into the node above it.

A node classified in one way only does not need a classification node between
it and its kinds: the node is that classification. This tool lifts the kinds of
every lone classification (an axis that is its parent's only child apart from
parsing guides) to the parent, and keeps the classification's heading, formal
statement, criterion, page, books and attached concepts on the parent as its
division (division_en / division_ar / question_* / criterion_* / division_page /
division_books / division_inferred / division_id). The viewer then shows the
parent's kinds directly beneath it and states the criterion in the parent's
card. A node classified in two or more ways keeps a classification node for
each way.

Every reference to a folded classification is moved to its parent: placements
(to / from), rulings (owner, parent), refers_to in the spines; the earlier
headings on record for the classification (alts_extra.json, by_id) go to the
fold record. design/folded.json records every fold (the classification's id,
names, statement and earlier headings, and the node it was folded into).

Usage: python -I -X utf8 fold_lone.py [--dry]
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[1]
DESIGN = MAP / "design"
OUTLINES = ["irab", "nahw", "sarf"]
DRY = "--dry" in sys.argv


def load_spine(k: str) -> tuple[dict, bool]:
    raw = open(DESIGN / f"spine-{k}.json", encoding="utf-8", newline="").read()
    return json.loads(raw), "\r\n" in raw


def save_spine(k: str, sp: dict, crlf: bool) -> None:
    text = json.dumps(sp, ensure_ascii=False, indent=1)
    if crlf:
        text = text.replace("\n", "\r\n")
    open(DESIGN / f"spine-{k}.json", "w", encoding="utf-8", newline="").write(text + ("\r\n" if crlf else "\n"))


def ref_id(r) -> str:
    return (r.get("id") or r.get("to") or "") if isinstance(r, dict) else str(r)


folded: dict[str, dict] = {}
warnings: list[str] = []


def fold(node: dict, k: str) -> None:
    kids = node.get("children") or []
    axes = [c for c in kids if c.get("type") == "axis"]
    kinds = [c for c in kids if c.get("type") in ("kind", "list")]
    if node.get("type") not in ("axis", "guide", "step") and len(axes) == 1 and not kinds:
        a = axes[0]
        rec = {"into": node["id"], "en": a.get("en", ""), "ar": a.get("ar", ""),
               "question_en": a.get("question_en", ""), "question_ar": a.get("question_ar", ""),
               "criterion_en": a.get("criterion_en", ""), "criterion_ar": a.get("criterion_ar", ""),
               "kinds": [c["id"] for c in (a.get("children") or [])]}
        for f in ("question_en", "question_ar", "criterion_en", "criterion_ar"):
            if (node.get(f) or "").strip() and (a.get(f) or "").strip() and node[f] != a[f]:
                warnings.append(f"{node['id']}: its own {f} replaced by the folded classification's")
            if a.get(f):
                node[f] = a[f]
        node["division_en"] = a.get("en", "")
        node["division_ar"] = a.get("ar", "")
        node["division_id"] = a["id"]
        if a.get("inferred"):
            node["division_inferred"] = True
        if a.get("books"):
            node["division_books"] = sorted({int(b) for b in a["books"]})
        if (a.get("page") or "").strip():
            node["division_page"] = a["page"].strip()
        if a.get("members"):
            node["division_members"] = a["members"]
        ids = list(node.get("ids") or [])
        for i in a.get("ids") or []:
            if i not in ids:
                ids.append(i)
        if ids:
            node["ids"] = ids
        rt = list(node.get("refers_to") or [])
        for r in a.get("refers_to") or []:
            if ref_id(r) not in {ref_id(x) for x in rt}:
                rt.append(r)
        if rt:
            node["refers_to"] = rt
        new_kids = []
        for c in kids:
            if c is a:
                new_kids.extend(a.get("children") or [])
            else:
                new_kids.append(c)
        node["children"] = new_kids
        folded[a["id"]] = rec
    for c in node.get("children") or []:
        fold(c, k)


def remap(x: str) -> str:
    seen = 0
    while x in folded and seen < 8:
        x = folded[x]["into"]
        seen += 1
    return x


def fix_refs(n: dict) -> None:
    if n.get("refers_to"):
        out = []
        for r in n["refers_to"]:
            i = remap(ref_id(r))
            if i == n["id"] or i in {ref_id(o) for o in out}:
                continue
            if isinstance(r, dict):
                r = dict(r)
                if r.get("id"):
                    r["id"] = i
                else:
                    r["to"] = i
                out.append(r)
            else:
                out.append(i)
        n["refers_to"] = out
    for c in n.get("children") or []:
        fix_refs(c)


def main() -> None:
    spines = {k: load_spine(k) for k in OUTLINES}
    for k, (sp, _) in spines.items():
        fold(sp["root"], k)
    for k, (sp, _) in spines.items():
        fix_refs(sp["root"])
    P = json.loads((DESIGN / "placements.json").read_text(encoding="utf-8"))
    R = json.loads((DESIGN / "rulings.json").read_text(encoding="utf-8"))
    A = json.loads((DESIGN / "alts_extra.json").read_text(encoding="utf-8"))
    n_pl = n_rl = n_alt = 0
    for k in P:
        for cid, pl in P[k].items():
            if pl.get("to") in folded:
                pl["to"] = remap(pl["to"])
                n_pl += 1
            frm = pl.get("from")
            if frm:
                lst = [frm] if isinstance(frm, str) else list(frm)
                if any(f in folded for f in lst):
                    pl["from"] = sorted({remap(f) for f in lst})
                    n_pl += 1
    for k in R:
        for owner in list(R[k]):
            if owner in folded:
                tgt = remap(owner)
                dst = R[k].setdefault(tgt, {})
                base = max([d.get("order", 0) for d in dst.values()] or [0])
                for cid, d in R[k].pop(owner).items():
                    if cid in dst:
                        continue
                    d = dict(d)
                    if d.get("order"):
                        d["order"] = base + d["order"]
                    dst[cid] = d
                n_rl += 1
        for owner in R[k]:
            for cid, d in R[k][owner].items():
                if d.get("parent") in folded:
                    d["parent"] = remap(d["parent"])
    for aid in list(A.get("by_id", {})):
        if aid in folded:
            folded[aid]["earlier_headings"] = A["by_id"].pop(aid)
            n_alt += 1
    print(f"{len(folded)} classifications folded; {n_pl} placements, {n_rl} ruling owners and {n_alt} heading records moved")
    for w in warnings:
        print("  !", w)
    if DRY:
        return
    for k, (sp, crlf) in spines.items():
        save_spine(k, sp, crlf)
    (DESIGN / "placements.json").write_text(json.dumps(P, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (DESIGN / "rulings.json").write_text(json.dumps(R, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (DESIGN / "alts_extra.json").write_text(json.dumps(A, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    old = json.loads((DESIGN / "folded.json").read_text(encoding="utf-8")) if (DESIGN / "folded.json").exists() else {}
    old.update(folded)
    (DESIGN / "folded.json").write_text(json.dumps(old, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for k in OUTLINES:
        subprocess.run([sys.executable, "-I", "-X", "utf8", str(MAP / "tools" / "render_spine.py"),
                        str(DESIGN / f"spine-{k}.json"), str(DESIGN / f"spine-{k}.md"), "--check"], check=False)


if __name__ == "__main__":
    main()
