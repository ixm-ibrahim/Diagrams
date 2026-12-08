"""Render a spine (the designed upper structure of one outline) as a bilingual
Markdown outline, and check it mechanically against the structural principles:
one criterion per node (an axis never sits beside kinds; a list is a kind
whose members stay on its page), few children at the top, ids attached where
a node corresponds to an existing concept.

Usage: python -I -X utf8 render_spine.py SPINE.json OUT.md [--check]
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA  # noqa: E402

TYPE_LABEL = {"axis": "تقسيم / classification", "kind": "نوع / kind", "list": "قائمة / list", "guide": "دليل / guide", "step": "خطوة / step"}


def load_index() -> dict[str, str]:
    out = {}
    p = DATA / "node_index.txt"
    if not p.exists():
        return out
    for line in p.read_text(encoding="utf-8").splitlines():
        if line.startswith("#") or "\t" not in line:
            continue
        cid, names = line.split("\t")[:2]
        out[cid] = names.split(" / ")[0]
    return out


def walk(node, depth, lines, stats, problems, path, index):
    ar, en, typ = node.get("ar", "?"), node.get("en", ""), node.get("type", "kind")
    stats["nodes"] += 1
    stats[typ] = stats.get(typ, 0) + 1
    stats["max_depth"] = max(stats["max_depth"], depth)
    here = path + [ar]
    ids = node.get("ids") or []
    bad_ids = [i for i in ids if index and i not in index]
    if bad_ids:
        problems.append(f"{' > '.join(here)}: ids not in node_index: {', '.join(bad_ids)}")
    if ids:
        stats["with_ids"] += 1
    tag = TYPE_LABEL.get(typ, typ)
    extra = ""
    if typ == "axis":
        q, q_en = node.get("question_ar") or "", node.get("question_en") or ""
        if q or q_en:
            extra = f" ⟨{q}" + (f" / {q_en}" if q_en else "") + "⟩"
        crit = node.get("criterion_ar") or ""
        crit_en = node.get("criterion_en") or ""
        extra += f" ⟨{crit}" + (f" / {crit_en}" if crit_en else "") + ("؛ مستنبط / inferred" if node.get("inferred") else "") + "⟩"
    elif node.get("division_en") or node.get("division_ar"):      # a lone classification folded into this node: it is the classification
        extra = f" ⟨divided by: {node.get('division_ar') or ''}" + (f" / {node['division_en']}" if node.get("division_en") else "") + "⟩"
        q, q_en = node.get("question_ar") or "", node.get("question_en") or ""
        if q or q_en:
            extra += f" ⟨{q}" + (f" / {q_en}" if q_en else "") + "⟩"
        crit, crit_en = node.get("criterion_ar") or "", node.get("criterion_en") or ""
        if crit or crit_en:
            extra += f" ⟨{crit}" + (f" / {crit_en}" if crit_en else "") + ("؛ مستنبط / inferred" if node.get("division_inferred") else "") + "⟩"
    books = node.get("books") or []
    bk = f" (books {', '.join(str(b) for b in books)})" if books else ""
    line = f"{'  ' * depth}- **{ar}** — {en} ⟨{tag}⟩{extra}{bk}"
    if ids:
        line += f"  `{' '.join(ids)}`"
    if node.get("id"):
        line += f"  <!-- {node['id']} -->"
    if node.get("refers_to"):
        line += "  see: " + ", ".join((r.get("id") or r.get("to") or "") if isinstance(r, dict) else str(r) for r in node["refers_to"])
    lines.append(line)
    page = (node.get("page") or "").strip()
    if page:
        lines.append(f"{'  ' * depth}  {page}")
    members = node.get("members") or []
    if members:
        lines.append(f"{'  ' * depth}  members: " + "، ".join(m.get('ar', '') + (f" ({m['en']})" if m.get('en') else "") for m in members))
    kids = node.get("children") or []
    if kids:
        types = {k.get("type", "kind") for k in kids} - {"guide"}
        if "axis" in types and len(types) > 1:
            problems.append(f"{' > '.join(here)}: an axis beside kinds {sorted(types)} (P4)")
        if typ == "axis" and len(kids) < 2:
            problems.append(f"{' > '.join(here)}: axis with a single kind (not a partition)")
        if typ == "kind" and types and types <= {"kind", "list"} and not (node.get("division_en") or node.get("question_en") or node.get("criterion_en")):
            problems.append(f"{' > '.join(here)}: kinds beneath it with no stated criterion (a folded division needs one)")
        if typ == "kind" and types <= {"kind", "list"} and len([k for k in kids if k.get("type") != "guide"]) == 1:
            problems.append(f"{' > '.join(here)}: a single kind beneath it (not a partition)")
        if typ not in ('guide', 'step') and typ == "axis" and len(kids) > 8:
            problems.append(f"{' > '.join(here)}: axis with {len(kids)} kinds (P6)")
        if depth == 0 and len([k for k in kids if k.get(chr(116)+chr(121)+chr(112)+chr(101)) != chr(103)+chr(117)+chr(105)+chr(100)+chr(101)]) > 5:
            problems.append(f"{ar}: root with {len(kids)} children (P6)")
        if typ == "list":
            problems.append(f"{' > '.join(here)}: a list node with children (P5)")
        if typ in ("guide", "step") and types - {"step"}:
            problems.append(f"{' > '.join(here)}: a guide holds only steps")
    for k in kids:
        walk(k, depth + 1, lines, stats, problems, here, index)


def main() -> None:
    src, dst = Path(sys.argv[1]), Path(sys.argv[2])
    spine = json.loads(src.read_text(encoding="utf-8"))
    index = load_index()
    lines, problems = [], []
    stats = {"nodes": 0, "with_ids": 0, "max_depth": 0}
    root = spine["root"]
    head = [f"# {root.get('ar', '')} — {root.get('en', '')}", ""]
    if spine.get("purpose_en"):
        head += [spine["purpose_en"], ""]
    head += ["Each line: Arabic term — English ⟨node type⟩ ⟨for a question: what is classified by what, then the criterion⟩ (books that make the partition) `ids of existing concepts` <!-- the node's permanent id -->; beneath it, what the page covers.", ""]
    walk(root, 0, lines, stats, problems, [], index)
    dst.write_text("\n".join(head + lines) + "\n", encoding="utf-8")
    print(f"{src.name}: {stats['nodes']} nodes (axis {stats.get('axis', 0)}, kind {stats.get('kind', 0)}, list {stats.get('list', 0)}), depth {stats['max_depth']}, {stats['with_ids']} with ids")
    if "--check" in sys.argv:
        for p in problems:
            print("  !", p)
        print(f"  {len(problems)} structural warnings")


if __name__ == "__main__":
    main()
