"""Add one book's chapter list to data/books/ and books/ without rewriting the other books'
pages (whose Concepts sections collect.py appends), then rebuild books/catalogue.md and
data/catalogue.json from every data/books/<id>.json.

Usage: python -I -X utf8 scrape_one.py BOOK_ID [BOOK_ID ...]
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import scrape_headings as sh  # noqa: E402
from common import DATA, load_metadata, load_pages, parse_info, sections_of  # noqa: E402


def one(bid: int) -> dict:
    meta = load_metadata(bid)
    pages = load_pages(bid)
    info = parse_info(meta["meta"].get("info", "") or "")
    secs = sections_of(bid, meta, pages)
    hs = [h for h, _ in secs if h.heading_id]
    total_words = sum(h.words for h, _ in secs)
    entry = {
        "book_id": bid, "title": meta["meta"].get("name", ""), "author": info["author"], "died_ah": info["died_ah"],
        "pages": info["pages"], "records": len(pages), "words": total_words, "headings": len(hs),
        "max_level": max((h.level for h in hs), default=0),
        "outline": [{"heading_id": h.heading_id, "title": h.title, "level": h.level, "parent_id": h.parent_id,
                     "start_record": h.start_record, "end_record": h.end_record, "words": h.words} for h in hs],
    }
    (sh.OUT_DATA / f"{bid}.json").write_text(json.dumps(entry, ensure_ascii=False, indent=1), encoding="utf-8")
    lines = [f"# {entry['title']}", "", f"- Turath book {bid}",
             f"- Author: {entry['author'] or 'not given'}" + (f", died {entry['died_ah']} AH" if entry["died_ah"] else ""),
             f"- {entry['records']} page records, about {total_words:,} words, {len(hs)} headings on {entry['max_level']} level(s)",
             "", "## Outline", ""]
    if not hs:
        lines.append("(this edition carries no table of contents)")
    for h in hs:
        lines.append(f"{'  ' * (h.level - 1)}- {h.title or '(untitled)'}  <!-- h{h.heading_id} r{h.start_record}-{h.end_record} {h.words}w -->")
    (sh.OUT_MD / f"{bid}.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(bid, entry["title"][:40], len(hs), "headings", total_words, "words")
    return entry


def catalogue() -> None:
    rows = []
    for f in sh.OUT_DATA.glob("*.json"):
        if f.stem.isdigit():
            d = json.loads(f.read_text(encoding="utf-8"))
            rows.append({k: v for k, v in d.items() if k != "outline"})
    rows.sort(key=lambda r: (r["died_ah"] or 9999, r["book_id"]))
    cat = ["# The books, one row each", "",
           "Sorted by the author's death year where the edition states it. Click a title for that book's outline.", "",
           "| Book | Author | Died AH | Words | Headings | Levels |", "| --- | --- | --- | ---: | ---: | ---: |"]
    for r in rows:
        cat.append(f"| [{r['title']}]({r['book_id']}.md) | {r['author'][:60]} | {r['died_ah'] or ''} | {r['words']:,} | {r['headings']} | {r['max_level']} |")
    (sh.OUT_MD / "catalogue.md").write_text("\n".join(cat) + "\n", encoding="utf-8")
    json.dump(rows, open(DATA / "catalogue.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("catalogue:", len(rows), "books")


if __name__ == "__main__":
    for arg in sys.argv[1:]:
        one(int(arg))
    catalogue()
