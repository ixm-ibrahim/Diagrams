"""Search normaliser, shared by the build and by ``static/search.js``.

The JavaScript port must behave identically; ``tests/normalise_cases.json``
is the golden table both implementations run against. Keep the character
classes below in sync with that port:

* ``plain``   NFC, strip ḥarakāt / Qurʾānic marks / tatweel / zero-width, lowercase
* ``folded``  ``plain`` then fold hamza forms, alif maqṣūra, tāʾ marbūṭa, Persian yeh and kāf
* ``key``     ``folded`` then strip one leading article prefix when ≥ 3 characters remain
* ``latin``   ASCII-ish fold of a transliteration (digraph shortcuts first, then diacritics)
* ``search_key``  ``key`` for Arabic input, ``latin`` otherwise

Usage: ``python -I -X utf8 normalise.py <text>``
"""

from __future__ import annotations

import re
import sys
import unicodedata

MARKS_RE = re.compile("[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640\u200b-\u200f\ufeff]")
ARABIC_LETTER_RE = re.compile("[ء-يٱ-ۓ]")
COMBINING_RE = re.compile("[\u0300-\u036f]")
LATIN_DROP_RE = re.compile("[ʿʾʼ`'’‘]")
WHITESPACE_RE = re.compile(r"\s+")

FOLD_MAP = str.maketrans(
    {
        "أ": "ا",
        "إ": "ا",
        "آ": "ا",
        "ٱ": "ا",
        "ى": "ي",
        "ة": "ه",
        "ی": "ي",
        "ک": "ك",
    }
)

# Longest first; at most one of these can match a given string.
ARTICLE_PREFIXES: tuple[str, ...] = (
    "وبال", "فبال", "وكال", "فكال",
    "وال", "فال", "بال", "كال", "ولل", "فلل",
    "لل", "ال",
)
MIN_STEM_LENGTH = 3

DIGRAPH_MAP: dict[str, str] = {
    "ş": "sh", "ḡ": "gh", "ḵ": "kh", "ṯ": "th", "ḏ": "dh",
    "Ş": "sh", "Ḡ": "gh", "Ḵ": "kh", "Ṯ": "th", "Ḏ": "dh",
}
DIGRAPH_RE = re.compile("[" + "".join(DIGRAPH_MAP) + "]")
DIGIT_MAP = str.maketrans({"3": "", "7": "h"})


def plain(s: str) -> str:
    return MARKS_RE.sub("", unicodedata.normalize("NFC", s)).lower()


def folded(s: str) -> str:
    return plain(s).translate(FOLD_MAP)


def key(s: str) -> str:
    f = folded(s)
    for prefix in ARTICLE_PREFIXES:
        if f.startswith(prefix):
            rest = f[len(prefix):]
            if len(rest) >= MIN_STEM_LENGTH:
                return rest
            return f
    return f


def latin(s: str) -> str:
    t = DIGRAPH_RE.sub(lambda m: DIGRAPH_MAP[m.group(0)], s)
    t = unicodedata.normalize("NFD", t.lower())
    t = COMBINING_RE.sub("", t)
    t = LATIN_DROP_RE.sub("", t)
    t = t.translate(DIGIT_MAP)
    return WHITESPACE_RE.sub(" ", t).strip()


def has_arabic(s: str) -> bool:
    return bool(ARABIC_LETTER_RE.search(s))


def search_key(s: str) -> str:
    return key(s) if has_arabic(s) else latin(s)


def main(argv: list[str]) -> int:
    if not argv:
        print("usage: normalise.py <text>", file=sys.stderr)
        return 2
    text = " ".join(argv)
    for name, fn in (("plain", plain), ("folded", folded), ("key", key), ("latin", latin), ("search_key", search_key)):
        print(f"{name:<11}{fn(text)}")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    raise SystemExit(main(sys.argv[1:]))
