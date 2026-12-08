"""Stage 4 input: for every node of the assembled tree that has no parent and
is not one of the agreed top-level hubs, write one file with everything a
reader needs to place it: the node's own evidence (with the chapter each row
comes from and the parent each book names), the parents the books name and
whether a node of that name exists, and the reconcilers' reasons for leaving
it out of a parent.

Usage: python -I -X utf8 bundle_roots.py OUT_DIR [--hubs id,id,...]
Writes OUT_DIR/<node id>.json and OUT_DIR/_manifest.json
"""
from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bundle_senses import heading_titles  # noqa: E402
from common import DATA, term_key  # noqa: E402


def main(out_dir: str, hubs: list[str]) -> None:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    tree = json.loads((DATA / "tree.json").read_text(encoding="utf-8"))
    nodes = tree["nodes"]
    rec = json.loads((DATA / "reconciled.json").read_text(encoding="utf-8"))
    titles = {b["book_id"]: b["title"] for b in json.loads((DATA / "catalogue.json").read_text(encoding="utf-8"))}
    heads = heading_titles()
    rejections: dict[str, list[dict]] = defaultdict(list)
    for r in rec:
        pid = r["parent_id"].split("#")[0]
        for n in r.get("not_children", []):
            rejections[n["id"]].append({"parent_id": pid, "parent_name": nodes.get(pid, {}).get("name", pid), "reason": n["reason"]})
    by_key: dict[str, list[str]] = defaultdict(list)
    for cid, n in nodes.items():
        for k in n.get("keys", []):
            by_key[k].append(cid)
    hub_list = [{"id": h, "name": nodes[h]["name"]} for h in hubs if h in nodes]
    manifest = []
    for cid in tree["roots"]:
        if cid in hubs:
            continue
        n = nodes[cid]
        rows = []
        for e in n.get("evidence", []):
            rows.append({"book_id": e["book_id"], "book": titles.get(e["book_id"], ""), "heading_id": e["heading_id"],
                         "chapter": heads.get((e["book_id"], e["heading_id"]), ""), "term_ar": e["term_ar"],
                         "parent_ar": e.get("parent_ar", ""), "relation": e.get("relation", ""),
                         "definition_ar": (e.get("definition_ar") or "")[:400], "kinds_ar": (e.get("kinds_ar") or [])[:10]})
        named = []
        for p in n.get("parents", []):
            hits = [x for x in by_key.get(term_key(p["ar"]), []) if x != cid]
            named.append({"ar": p["ar"], "books": p["books"], "existing_nodes": [{"id": x, "name": nodes[x]["name"]} for x in hits[:6]]})
        bundle = {"node": {"id": cid, "name": n["name"], "en": n.get("en", ""), "names": n["names"], "books": n["books"],
                           "children_count": len(tree["children"].get(cid, []))},
                  "rows": rows, "parents_named_by_books": named, "left_out_by": rejections.get(cid, []), "hubs": hub_list}
        f = out / f"{cid}.json"
        f.write_text(json.dumps(bundle, ensure_ascii=False, indent=1), encoding="utf-8")
        manifest.append({"id": cid, "name": n["name"], "file": str(f), "rows": len(rows), "books": len(n["books"])})
    manifest.sort(key=lambda m: (-m["books"], m["id"]))
    (out / "_manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    print(len(manifest), "loose nodes to place;", len(hub_list), "hubs kept as tops")


if __name__ == "__main__":
    hubs = []
    argv = sys.argv[1:]
    if "--hubs" in argv:
        i = argv.index("--hubs")
        hubs = [h for h in argv[i + 1].split(",") if h]
        argv = argv[:i] + argv[i + 2:]
    main(argv[0], hubs)
