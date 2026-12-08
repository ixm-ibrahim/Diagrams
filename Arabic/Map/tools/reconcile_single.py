"""Deterministic reconciliation for parents whose children all come from one
book: no cross-book merge is possible, so the children are that book's
candidates in heading order. Produces results in the reader's schema.

Usage: python -I -X utf8 reconcile_single.py BUNDLES_DIR OUT_JSON
Also prints the ids of the multi-book parents that still need a reader.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path


def main(bundles_dir: str, out_json: str) -> None:
    d = Path(bundles_dir)
    manifest = json.loads((d / "_manifest.json").read_text(encoding="utf-8"))
    single, multi = [], []
    for m in manifest:
        b = json.loads(Path(m["file"]).read_text(encoding="utf-8"))
        books = {e["book_id"] for e in b["parent"]["evidence"]}
        books |= {e["book_id"] for c in b["children"] for e in c["evidence"]}
        books |= {l["book_id"] for l in b["listed_kinds"]}
        child_books = {e["book_id"] for c in b["children"] for e in c["evidence"]} | {l["book_id"] for l in b["listed_kinds"]}
        if len(child_books) > 1:
            multi.append(m["id"])
            continue
        children = []
        seen = set()
        ordered = sorted(b["children"], key=lambda c: min((e["heading_id"] for e in c["evidence"]), default=0))
        for c in ordered:
            ev = c["evidence"][0] if c["evidence"] else {}
            children.append({"name_ar": c["name"], "en": c.get("en", ""),
                             "names": [{"ar": n["ar"], "book_id": bk} for n in c["names"] for bk in n["books"]],
                             "member_ids": [c["id"]], "listed_by": [],
                             "definition_book_id": ev.get("book_id", 0) if ev.get("definition_ar") else 0,
                             "definition_heading_id": ev.get("heading_id", 0) if ev.get("definition_ar") else 0,
                             "relation": ev.get("relation", "kind-of") if ev.get("relation") in ("kind-of", "part-of", "property-of", "rule-about") else "kind-of",
                             "children_ids": [], "khilaf": ev.get("khilaf", ""), "note": "single-book parent, taken as listed",
                             "confidence": ev.get("confidence", "medium")})
            seen.add(c["id"])
        for l in b["listed_kinds"]:
            if any(x in seen for x in l["matches"]):
                continue
            children.append({"name_ar": l["name_ar"], "en": "", "names": [{"ar": l["name_ar"], "book_id": l["book_id"]}],
                             "member_ids": [x for x in l["matches"] if x not in seen], "listed_by": [l["book_id"]],
                             "definition_book_id": 0, "definition_heading_id": 0, "relation": "kind-of", "children_ids": [],
                             "khilaf": "", "note": "listed as a kind, no entry of its own", "confidence": "low"})
            seen.update(l["matches"])
        single.append({"parent_id": m["id"], "parent_extra_names": [], "children": children, "not_children": [],
                       "same_as_parent": [], "notes": "deterministic: all children from one book"})
    Path(out_json).write_text(json.dumps(single, ensure_ascii=False, indent=1), encoding="utf-8")
    Path(out_json).with_name("multi_ids.json").write_text(json.dumps(multi, ensure_ascii=False), encoding="utf-8")
    print(len(single), "single-book parents reconciled deterministically;", len(multi), "multi-book parents need a reader")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
