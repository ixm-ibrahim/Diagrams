"""Group chapter text files into reading tasks of a comfortable size.

Usage: python -I -X utf8 plan_reading.py SECTIONS_DIR MANIFEST_JSON BOOK_ID [BOOK_ID ...]
A task is a list of consecutive chapters of one book of at most MAX_WORDS
words; a chapter longer than that is cut into parts at blank lines, each part
its own task that names the chapter it belongs to.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

MAX_WORDS = 5500


def split_parts(text: str, max_words: int) -> list[str]:
    paras = [p for p in text.split("\n\n") if p.strip()]
    parts, cur, n = [], [], 0
    for p in paras:
        w = len(p.split())
        if cur and n + w > max_words:
            parts.append("\n\n".join(cur)); cur, n = [], 0
        cur.append(p); n += w
    if cur:
        parts.append("\n\n".join(cur))
    return parts


def main(sections_dir: str, manifest: str, ids: list[str]) -> None:
    root = Path(sections_dir)
    tasks = []
    for bid in ids:
        d = root / bid
        idx = json.loads((d / "_index.json").read_text(encoding="utf-8"))
        batch, n = [], 0
        def flush():
            nonlocal batch, n
            if batch:
                tasks.append({"book_id": int(bid), "title": idx["title"], "kind": "chapters",
                              "files": [str(d / s["file"]) for s in batch],
                              "headings": [{"heading_id": s["heading_id"], "title": s["title"], "path": s["path"]} for s in batch]})
            batch, n = [], 0
        for s in idx["sections"]:
            if s["words"] > MAX_WORDS:
                flush()
                text = (d / s["file"]).read_text(encoding="utf-8")
                head, _, body = text.partition("\n\n")
                parts = split_parts(body, MAX_WORDS - 200)
                pdir = d / "parts"; pdir.mkdir(exist_ok=True)
                for i, part in enumerate(parts, start=1):
                    f = pdir / f"{s['heading_id']:04d}_{i:02d}.txt"
                    f.write_text(f"{head} | PART {i} of {len(parts)}\n\n{part}\n", encoding="utf-8")
                    tasks.append({"book_id": int(bid), "title": idx["title"], "kind": "part",
                                  "files": [str(f)], "part": [i, len(parts)],
                                  "headings": [{"heading_id": s["heading_id"], "title": s["title"], "path": s["path"]}]})
                continue
            if n + s["words"] > MAX_WORDS:
                flush()
            batch.append(s); n += s["words"]
        flush()
    Path(manifest).write_text(json.dumps(tasks, ensure_ascii=False, indent=1), encoding="utf-8")
    by_book = {}
    for t in tasks:
        by_book[t["book_id"]] = by_book.get(t["book_id"], 0) + 1
    print("tasks:", len(tasks), "| per book:", by_book)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
