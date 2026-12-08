"""After a change to data/concepts.json (a sense split), find which parents
must be reconciled again: those whose candidate children or listed kinds
gained candidates or changed listed kinds since the old bundles, and parents that are new.

Usage: python -I -X utf8 diff_bundles.py OLD_BUNDLE_DIR NEW_BUNDLE_DIR OUT_JSON
Writes OUT_JSON: {"redo": [bundle ids in the new manifest], "unchanged": [...], "gone": [...]}
"""
from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path


def signature(bundle_dir: Path) -> dict[str, tuple[frozenset, frozenset]]:
    manifest = json.loads((bundle_dir / "_manifest.json").read_text(encoding="utf-8"))
    cands: dict[str, set] = defaultdict(set)
    listed: dict[str, dict] = defaultdict(dict)
    for m in manifest:
        base = m["id"].split("#")[0]
        b = json.loads(Path(m["file"]).read_text(encoding="utf-8"))
        cands[base].update(c["id"] for c in b["children"])
        for l in b["listed_kinds"]:
            listed[base].setdefault((l["book_id"], l["name_ar"]), set()).update(l["matches"])
    return {base: (frozenset(cands[base]), dict(listed[base])) for base in set(cands) | set(listed)}


def main(old_dir: str, new_dir: str, out: str) -> None:
    old, new = signature(Path(old_dir)), signature(Path(new_dir))
    manifest = json.loads((Path(new_dir) / "_manifest.json").read_text(encoding="utf-8"))
    ids_by_base: dict[str, list[str]] = defaultdict(list)
    for m in manifest:
        ids_by_base[m["id"].split("#")[0]].append(m["id"])
    redo, unchanged = [], []
    for base, sig in new.items():
        # unchanged when no candidate was added and the listed kinds match the same ids:
        # a reconciliation made over a superset of candidates still stands
        same_listed = base in old and all(k in old[base][1] and v <= old[base][1][k] for k, v in sig[1].items())
        if base in old and sig[0] <= old[base][0] and same_listed:
            unchanged.extend(ids_by_base[base])
        else:
            redo.extend(ids_by_base[base])
    gone = sorted(set(old) - set(new))
    Path(out).write_text(json.dumps({"redo": redo, "unchanged": unchanged, "gone": gone}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(new)} parents now; {len(redo)} bundles to reconcile again, {len(unchanged)} unchanged, {len(gone)} parents gone")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3])
