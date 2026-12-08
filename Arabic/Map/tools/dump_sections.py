"""Write each chapter of the given books as a plain text file, for reading.

Usage: python -I -X utf8 dump_sections.py OUT_DIR BOOK_ID [BOOK_ID ...]
Creates OUT_DIR/<book_id>/<heading_id:04d>.txt with a header line giving the
book, heading path and record range, then the chapter text. Also writes
OUT_DIR/<book_id>/_index.json listing the sections and their sizes.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_metadata, load_pages, sections_of  # noqa: E402


def main(out_dir: str, ids: list[str]) -> None:
    out = Path(out_dir)
    for bid_s in ids:
        bid = int(bid_s)
        meta = load_metadata(bid)
        pages = load_pages(bid)
        title = meta["meta"].get("name", "")
        secs = sections_of(bid, meta, pages)
        d = out / str(bid)
        d.mkdir(parents=True, exist_ok=True)
        index = []
        for h, text in secs:
            if not text.strip():
                continue
            name = f"{h.heading_id:04d}.txt"
            head = f"BOOK {bid} | {title} | HEADING {h.heading_id} | LEVEL {h.level} | PATH: {' > '.join(h.path) or h.title} | RECORDS {h.start_record}-{h.end_record} | WORDS {h.words}\n\n"
            (d / name).write_text(head + text + "\n", encoding="utf-8")
            index.append({"heading_id": h.heading_id, "title": h.title, "level": h.level, "path": h.path,
                          "file": name, "words": h.words, "start_record": h.start_record, "end_record": h.end_record})
        (d / "_index.json").write_text(json.dumps({"book_id": bid, "title": title, "sections": index}, ensure_ascii=False, indent=1), encoding="utf-8")
        print(bid, title[:40], len(index), "sections", sum(s["words"] for s in index), "words")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
