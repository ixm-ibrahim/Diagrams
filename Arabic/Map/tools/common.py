"""Shared helpers for the Arabic Map outline work.

Reads the Turath category copy (books/<id>/metadata.json and text.json) and
cuts each book into chapter sections at the heading markers Turath stamps
into the page text (<span data-type="title" id=toc-N>).
"""
from __future__ import annotations

import html
import json
import re
from dataclasses import dataclass, field
from pathlib import Path

LIBRARY = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\TurathCollections\31 - NahwSarf")
BOOKS = LIBRARY / "books"
MAP = Path(__file__).resolve().parents[1]          # Arabic/Map
DATA = MAP / "data"

TASHKEEL = re.compile(r"[\u064B-\u0652\u0670\u0640\u06D6-\u06ED]")
TITLE_MARK = re.compile(r'<span data-type="title" id=toc-(\d+)>(.*?)</span>', re.S)
TAG = re.compile(r"<[^>]+>")
ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")


def strip_tashkeel(s: str) -> str:
    return TASHKEEL.sub("", s)


PATTERN_LETTERS = set("فعلاويتنمسةء")


def is_pattern(s: str) -> bool:
    """A morphological pattern cited bare (فَعَّلَ, فُعُل, فَاعَلَ): vocalised, no
    article, built on ف ع ل. Its vowels are its identity, so they are kept."""
    bare = s.strip()
    if bare.startswith("ال") or " " in bare or not TASHKEEL.search(bare):
        return False
    letters = strip_tashkeel(bare)
    if not set(letters) <= PATTERN_LETTERS:
        return False
    i = letters.find("ف")
    j = letters.find("ع", i + 1) if i >= 0 else -1
    k = letters.find("ل", j + 1) if j >= 0 else -1
    return i >= 0 and j > i and k > j


def term_key(s: str) -> str:
    """Normalise an Arabic term for matching across books: no diacritics, one
    hamza and tāʾ marbūṭa form, no leading article on each word, single spaces.
    A bare vocalised pattern keeps its vowels (فُعَل and فَعَل are different)."""
    if is_pattern(s):
        return "وزن " + re.sub(r"[ـٰ]", "", s.strip())
    s = strip_tashkeel(s)
    s = re.sub("[أإآٱ]", "ا", s).replace("ى", "ي").replace("ة", "ه")
    s = re.sub(r"[^\w\s]", " ", s)
    words = []
    for w in s.split():
        if w.startswith("وال") and len(w) > 4:
            w = w[1:]
        if w.startswith("ال") and len(w) > 3:
            w = w[2:]
        words.append(w)
    return " ".join(words)


def clean_text(s: str) -> str:
    """HTML to plain text, keeping line breaks."""
    s = html.unescape(s)
    s = re.sub(r"<br\s*/?>", "\n", s)
    s = TAG.sub("", s)
    s = html.unescape(s)
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


LIBRARIES = [LIBRARY, LIBRARY.parent / "Custom" / "Nahw"]   # the Turath copy, then books added by hand


def book_dir(book_id: int) -> Path:
    for root in LIBRARIES:
        d = root / "books" / str(book_id)
        if d.exists():
            return d
    raise FileNotFoundError(f"book {book_id} is in none of {[str(r) for r in LIBRARIES]}")


def book_ids() -> list[int]:
    ids = set()
    for root in LIBRARIES:
        if (root / "books").exists():
            ids |= {int(p.name) for p in (root / "books").iterdir() if p.name.isdigit()}
    return sorted(ids)


def load_metadata(book_id: int) -> dict:
    return json.loads((book_dir(book_id) / "metadata.json").read_text(encoding="utf-8"))


def load_pages(book_id: int) -> list[dict]:
    t = json.loads((book_dir(book_id) / "text.json").read_text(encoding="utf-8"))
    return t["pages"] if isinstance(t, dict) else t


def parse_info(info: str) -> dict:
    """Pull author, death year and page count out of the free-text info block."""
    out = {"author": "", "died_ah": None, "pages": None, "publisher": ""}
    m = re.search(r"المؤلف:\s*(.+)", info)
    if m:
        out["author"] = m.group(1).strip()
    m = re.search(r"\(ت\s*([٠-٩0-9]+)", info)
    if m:
        out["died_ah"] = int(m.group(1).translate(ARABIC_DIGITS))
    m = re.search(r"عدد الصفحات:\s*([٠-٩0-9]+)", info)
    if m:
        out["pages"] = int(m.group(1).translate(ARABIC_DIGITS))
    m = re.search(r"الناشر:\s*(.+)", info)
    if m:
        out["publisher"] = m.group(1).strip()
    return out


@dataclass
class Heading:
    heading_id: int          # 1-based position in the book's heading list; matches toc-N
    title: str
    level: int
    start_record: int        # 1-based page record where the heading marker sits
    end_record: int = 0      # last record of the section (inclusive)
    parent_id: int | None = None
    path: list[str] = field(default_factory=list)
    words: int = 0


def headings_of(meta: dict) -> list[Heading]:
    raw = meta.get("indexes", {}).get("headings", []) or []
    hs = [Heading(i + 1, h.get("title", "").strip(), int(h.get("level", 1) or 1), int(h.get("page", 1) or 1))
          for i, h in enumerate(raw)]
    stack: list[Heading] = []
    for h in hs:
        while stack and stack[-1].level >= h.level:
            stack.pop()
        h.parent_id = stack[-1].heading_id if stack else None
        h.path = [s.title for s in stack] + [h.title]
        stack.append(h)
    return hs


def sections_of(book_id: int, meta: dict | None = None, pages: list[dict] | None = None) -> list[tuple[Heading, str]]:
    """Return (heading, plain text) for every heading, cut exactly at the toc markers.

    Text before the first heading is returned under a synthetic heading 0.
    """
    meta = meta or load_metadata(book_id)
    pages = pages or load_pages(book_id)
    hs = headings_of(meta)
    by_id = {h.heading_id: h for h in hs}
    marked = {int(m.group(1)) for p in pages for m in TITLE_MARK.finditer(p.get("text", "") or "")}
    if hs and len(marked & set(by_id)) < len(hs) / 2:
        return _sections_by_page(hs, pages)
    # Walk the records once; split each record at its title markers.
    current = Heading(0, "(before the first heading)", 0, 1)
    buf: dict[int, list[str]] = {0: []}
    order: list[Heading] = [current]
    for idx, p in enumerate(pages, start=1):
        text = p.get("text", "") or ""
        pos = 0
        for m in TITLE_MARK.finditer(text):
            before = text[pos:m.start()]
            if before.strip():
                buf.setdefault(current.heading_id, []).append(clean_text(before))
            hid = int(m.group(1))
            h = by_id.get(hid)
            if h is None:                      # marker without a heading entry: keep text flowing
                pos = m.end()
                continue
            h.start_record = idx
            current.end_record = idx
            current = h
            order.append(h)
            buf.setdefault(hid, [])
            pos = m.end()
        rest = text[pos:]
        if rest.strip():
            buf.setdefault(current.heading_id, []).append(clean_text(rest))
    current.end_record = len(pages)
    out = []
    for h in order:
        t = "\n\n".join(x for x in buf.get(h.heading_id, []) if x)
        h.words = len(t.split())
        out.append((h, t))
    return out


def _sections_by_page(hs: list[Heading], pages: list[dict]) -> list[tuple[Heading, str]]:
    """Fallback for editions whose text carries no heading markers: cut at the
    page record each heading starts on (a shared boundary page goes to the
    later heading, so a chapter may lose a few lines to its neighbour)."""
    hs = sorted(hs, key=lambda h: (h.start_record, h.heading_id))
    out: list[tuple[Heading, str]] = []
    first = hs[0].start_record if hs else len(pages) + 1
    pre = "\n\n".join(clean_text(p.get("text", "") or "") for p in pages[: first - 1]).strip()
    h0 = Heading(0, "(before the first heading)", 0, 1, max(first - 1, 1))
    h0.words = len(pre.split())
    out.append((h0, pre))
    for i, h in enumerate(hs):
        nxt = hs[i + 1].start_record if i + 1 < len(hs) else len(pages) + 1
        h.end_record = max(h.start_record, nxt - 1)
        t = "\n\n".join(clean_text(p.get("text", "") or "") for p in pages[h.start_record - 1: nxt - 1]).strip()
        h.words = len(t.split())
        out.append((h, t))
    return out
