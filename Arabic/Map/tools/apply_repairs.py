"""Combine reconciliation results with their repairs: a repaired parent replaces
the original. Writes data/reconciled.json, which assemble.py then reads.

Usage: python -I -X utf8 apply_repairs.py RECONCILE_JSON ... [--drop IDS_JSON RECONCILE_JSON ...] --repairs REPAIR_JSON ...
Files are read in order. `--drop IDS_JSON` removes every result read so far
whose parent (part suffix ignored) is listed in IDS_JSON, so a parent
reconciled again after a sense split loses its old parts before the new ones
are read. A repair replaces the reconciliation it repairs; a repair for a
parent that was dropped is ignored.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA  # noqa: E402


def load(path: str) -> list[dict]:
    o = json.loads(Path(path).read_text(encoding="utf-8"))
    if isinstance(o, dict) and "result" in o:
        o = o["result"]
    return [r for r in o if r]


def main(argv: list[str]) -> None:
    results: dict[str, dict] = {}
    dropped: set[str] = set()
    repairs_mode = False
    repaired = 0
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--repairs":
            repairs_mode = True
        elif a == "--drop":
            i += 1
            o = json.loads(Path(argv[i]).read_text(encoding="utf-8"))
            ids = set(o["redo"]) | set(o.get("gone", [])) if isinstance(o, dict) else set(o)
            bases = {x.split("#")[0] for x in ids}
            dropped |= bases
            for k in [k for k in results if k.split("#")[0] in bases]:
                del results[k]
        elif repairs_mode:
            for r in load(a):
                if r["parent_id"].split("#")[0] in dropped and r["parent_id"] not in results:
                    continue
                if r["parent_id"] in results:
                    repaired += 1
                results[r["parent_id"]] = r
        else:
            for r in load(a):
                results[r["parent_id"]] = r
                dropped.discard(r["parent_id"].split("#")[0])
        i += 1
    out = list(results.values())
    (DATA / "reconciled.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(len(out), "reconciled parents,", repaired, "of them repaired")


if __name__ == "__main__":
    main(sys.argv[1:])
