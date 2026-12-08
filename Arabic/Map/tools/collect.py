"""Collect reading results into per-book concept files and readable indexes.

Usage: python -I -X utf8 collect.py WORKFLOW_OUTPUT_JSON [MORE_OUTPUT_JSON ...]
Each workflow output holds a list of {task, result} where result follows the
reading schema (entries[], skipped). Writes:
  Arabic/Map/data/extracted/<book_id>.json   every entry, with the task it came from
  Arabic/Map/books/<book_id>.md              the outline plus a Concepts section
"""
from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, MAP  # noqa: E402

OUT = DATA / "extracted"


def load_results(path: str) -> list[dict]:
    o = json.loads(Path(path).read_text(encoding="utf-8"))
    if isinstance(o, dict) and "result" in o:
        o = o["result"]
    return [r for r in o if r and r.get("result")]


def main(paths: list[str]) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    per_book: dict[int, dict] = defaultdict(lambda: {"entries": [], "skipped": [], "tasks": 0})
    for p in paths:
        for r in load_results(p):
            t, res = r["task"], r["result"]
            b = per_book[t["book_id"]]
            b["title"] = t["title"]; b["tasks"] += 1
            if res.get("skipped"):
                b["skipped"].append(res["skipped"])
            for e in res.get("entries", []):
                e = dict(e)
                e["part"] = t.get("part")
                b["entries"].append(e)
    for bid, b in per_book.items():
        b["entries"].sort(key=lambda e: (e.get("heading_id", 0), (e.get("part") or [0])[0]))
        (OUT / f"{bid}.json").write_text(json.dumps({"book_id": bid, **b}, ensure_ascii=False, indent=1), encoding="utf-8")
        render(bid, b)
        print(bid, b.get("title", "")[:40], len(b["entries"]), "entries from", b["tasks"], "tasks")


def render(bid: int, b: dict) -> None:
    md = MAP / "books" / f"{bid}.md"
    base = md.read_text(encoding="utf-8") if md.exists() else f"# {b.get('title', bid)}\n"
    base = base.split("\n## Concepts")[0].rstrip() + "\n"
    outline = json.loads((DATA / "books" / f"{bid}.json").read_text(encoding="utf-8"))["outline"] if (DATA / "books" / f"{bid}.json").exists() else []
    title_of = {h["heading_id"]: h["title"] for h in outline}
    lines = ["", "## Concepts", "",
             "What the book defines, classifies or enumerates, chapter by chapter, in its own words. "
             "Parent = what the text places the concept under; kinds = what it lists beneath it.", ""]
    by_h: dict[int, list[dict]] = defaultdict(list)
    for e in b["entries"]:
        by_h[e.get("heading_id", 0)].append(e)
    for hid in sorted(by_h):
        lines.append(f"### {title_of.get(hid, '(no heading)')}  <!-- h{hid} -->")
        lines.append("")
        for e in by_h[hid]:
            names = e["term_ar"] + ("".join(f" / {n}" for n in e.get("other_names_ar", []) if n))
            head = f"- **{names}**"
            if e.get("term_en"):
                head += f" ({e['term_en']})"
            if e.get("parent_ar"):
                head += f" — {e.get('relation', 'kind-of')} {e['parent_ar']}"
            lines.append(head)
            if e.get("definition_ar"):
                lines.append(f"  - {e['definition_ar']}")
                if e.get("definition_en"):
                    lines.append(f"    {e['definition_en']}")
            if e.get("kinds_ar"):
                lines.append(f"  - kinds: {'، '.join(e['kinds_ar'])}")
            if e.get("khilaf"):
                lines.append(f"  - dispute: {e['khilaf']}")
            if e.get("confidence") == "low":
                lines.append("  - named only, not defined here")
        lines.append("")
    md.write_text(base + "\n".join(lines).replace(" — ", " : "), encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[1:])
