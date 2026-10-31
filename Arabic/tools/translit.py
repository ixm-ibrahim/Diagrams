"""Vocalised Arabic → ALA-LC transliteration draft, and the id slug rule.

The output is a reviewed draft (DECISIONS §6): the article is written ``al-``
without assimilation, hamza is omitted word-initially, tāʾ marbūṭa is ``a``
(``āh`` after a long ā, ``t`` before a vowel or tanwīn), nothing is capitalised.

``slugify`` implements DECISIONS §4: the id is the diacritic-free ALA-LC of
the Arabic term with the leading article dropped. Internal articles are kept
when they open the second term of an iḍāfa or follow a preposition, and
dropped when they merely agree with a preceding article-bearing word
(``al-ism al-maqṣūr`` → ``ism-maqsur``; ``ḥurūf al-jarr`` → ``huruf-al-jarr``).

Usage: ``python -I -X utf8 translit.py [--slug] <arabic>``
"""

from __future__ import annotations

import re
import sys
import unicodedata
from dataclasses import dataclass, field

FATHA, DAMMA, KASRA = "\u064e", "\u064f", "\u0650"
SHADDA, SUKUN = "\u0651", "\u0652"
TANWIN_FATH, TANWIN_DAMM, TANWIN_KASR = "\u064b", "\u064c", "\u064d"
DAGGER_ALIF = "\u0670"
TATWEEL = "\u0640"

SHORT_VOWELS = {FATHA: "a", DAMMA: "u", KASRA: "i"}
TANWIN = {TANWIN_FATH: "an", TANWIN_DAMM: "un", TANWIN_KASR: "in"}
MARK_RE = re.compile("[\u064b-\u0652\u0653-\u0655\u0670\u0640]")
ARABIC_LETTER_RE = re.compile("[ء-يٱ-ۓ]")

CONSONANTS: dict[str, str] = {
    "ء": "ʾ", "ب": "b", "ت": "t", "ث": "th", "ج": "j", "ح": "ḥ", "خ": "kh",
    "د": "d", "ذ": "dh", "ر": "r", "ز": "z", "س": "s", "ش": "sh", "ص": "ṣ",
    "ض": "ḍ", "ط": "ṭ", "ظ": "ẓ", "ع": "ʿ", "غ": "gh", "ف": "f", "ق": "q",
    "ك": "k", "ل": "l", "م": "m", "ن": "n", "ه": "h", "و": "w", "ي": "y",
    "ؤ": "ʾ", "ئ": "ʾ", "أ": "ʾ", "إ": "ʾ",
    "ک": "k", "ی": "y",
}
ALIFS = ("ا", "ٱ")
HAMZA_SEATS = ("أ", "إ", "ؤ", "ئ", "ء")
PREFIX_PARTICLES = {"و": "wa", "ف": "fa", "ب": "bi", "ك": "ka"}


@dataclass
class _Token:
    ch: str
    marks: list[str] = field(default_factory=list)

    @property
    def vowel(self) -> str | None:
        for m in self.marks:
            if m in SHORT_VOWELS:
                return SHORT_VOWELS[m]
        return None

    @property
    def tanwin(self) -> str | None:
        for m in self.marks:
            if m in TANWIN:
                return TANWIN[m]
        return None

    @property
    def shadda(self) -> bool:
        return SHADDA in self.marks

    @property
    def dagger(self) -> bool:
        return DAGGER_ALIF in self.marks

    @property
    def bare(self) -> bool:
        """No vowel, no shadda, no tanwīn (a sukūn still counts as bare)."""
        return self.vowel is None and not self.shadda and self.tanwin is None


def _tokenise(word: str) -> list[_Token]:
    tokens: list[_Token] = []
    for ch in word:
        if MARK_RE.match(ch):
            if ch != TATWEEL and tokens:
                tokens[-1].marks.append(ch)
            continue
        tokens.append(_Token(ch))
    return tokens


def _is_article(tokens: list[_Token], i: int) -> bool:
    if i + 2 >= len(tokens):
        return False
    alif, lam = tokens[i], tokens[i + 1]
    if alif.ch not in ALIFS or alif.vowel in ("i", "u"):
        return False
    if lam.ch != "ل" or not lam.bare:
        return False
    return ARABIC_LETTER_RE.match(tokens[i + 2].ch) is not None


def _is_lil(tokens: list[_Token], i: int) -> bool:
    """لِلْكِتَاب: preposition li- fused with the article."""
    if i + 2 >= len(tokens):
        return False
    a, b = tokens[i], tokens[i + 1]
    return a.ch == "ل" and a.vowel == "i" and b.ch == "ل" and b.bare and ARABIC_LETTER_RE.match(tokens[i + 2].ch) is not None


class _Writer:
    def __init__(self) -> None:
        self.pieces: list[str] = []

    @property
    def last(self) -> str:
        return self.pieces[-1] if self.pieces else ""

    def add(self, piece: str) -> None:
        if piece:
            self.pieces.append(piece)

    def replace_last(self, piece: str) -> None:
        self.pieces[-1] = piece

    def text(self) -> str:
        return "".join(self.pieces)


def _emit_vowels(w: _Writer, tok: _Token) -> None:
    if tok.dagger:
        w.add("ā")
    elif tok.vowel:
        w.add(tok.vowel)
    if tok.tanwin:
        w.add(tok.tanwin)


def _translit_word(word: str) -> tuple[str, bool]:
    """Return (transliteration, had_article) for one whitespace-free word."""
    tokens = _tokenise(unicodedata.normalize("NFC", word))
    w = _Writer()
    i = 0
    had_article = False
    after_article = False

    if tokens and tokens[0].ch in PREFIX_PARTICLES and tokens[0].vowel and _is_article(tokens, 1):
        w.add(PREFIX_PARTICLES[tokens[0].ch] + "-")
        i = 1
    if _is_article(tokens, i):
        w.add("al-")
        i += 2
        had_article = after_article = True
    elif _is_lil(tokens, i):
        w.add("lil-")
        i += 2
        had_article = after_article = True

    start = i
    for idx in range(i, len(tokens)):
        tok = tokens[idx]
        ch = tok.ch
        initial = idx == start
        final = idx == len(tokens) - 1
        shadda = tok.shadda and not after_article
        after_article = False

        if not ARABIC_LETTER_RE.match(ch):
            w.add(ch)
            continue

        if ch in ALIFS:
            if initial:
                w.add(tok.vowel or "a")
            elif tok.vowel or tok.dagger:
                _emit_vowels(w, tok)
            elif w.last == "a":
                w.replace_last("ā")
            if tok.tanwin:
                w.add(tok.tanwin)
            continue

        if ch == "آ":
            w.add("ā" if initial else "ʾā")
            if tok.tanwin:
                w.add(tok.tanwin)
            continue

        if ch == "ى":
            if w.last in TANWIN.values():
                continue
            if w.last == "a":
                w.replace_last("á")
            else:
                w.add("á")
            continue

        if ch == "ة":
            if tok.vowel or tok.tanwin:
                w.add("t")
                _emit_vowels(w, tok)
            elif w.last == "ā":
                w.add("h")
            elif w.last == "a":
                pass
            else:
                w.add("a")
            continue

        if ch in HAMZA_SEATS:
            if initial:
                default = "i" if ch == "إ" else "a"
                w.add(tok.vowel or default)
                if tok.tanwin:
                    w.add(tok.tanwin)
            else:
                w.add("ʾ")
                _emit_vowels(w, tok)
            continue

        if ch == "و" and tok.bare and not initial and w.last == "u":
            w.replace_last("ū")
            continue

        if ch == "ي" and not initial and w.last == "i":
            if tok.bare:
                w.replace_last("ī")
                continue
            if shadda and final and tok.vowel is None and tok.tanwin is None:
                w.replace_last("ī")
                continue

        base = CONSONANTS.get(ch, ch)
        w.add(base * 2 if shadda else base)
        _emit_vowels(w, tok)

    return w.text(), had_article


def transliterate(ar: str) -> str:
    return " ".join(_translit_word(word)[0] for word in ar.split())


# --------------------------------------------------------------------------- #
# id slugs
# --------------------------------------------------------------------------- #

_FINAL_MARKS = set(SHORT_VOWELS) | set(TANWIN) | {SUKUN}
_COMBINING_RE = re.compile("[\u0300-\u036f]")
_NON_SLUG_RE = re.compile(r"[^a-z0-9]+")


def _strip_final_marks(word: str) -> str:
    """Drop iʿrāb vowels/tanwīn from the end of a word with ≥ 2 letters."""
    if len(ARABIC_LETTER_RE.findall(word)) < 2:
        return word
    while word and word[-1] in _FINAL_MARKS:
        word = word[:-1]
    return word


def strip_latin_diacritics(s: str) -> str:
    s = unicodedata.normalize("NFD", s)
    s = _COMBINING_RE.sub("", s)
    return s.replace("ʿ", "").replace("ʾ", "").lower()


def slugify(ar: str) -> str:
    words = [_strip_final_marks(w) for w in unicodedata.normalize("NFC", ar).split()]
    parts: list[str] = []
    prev_had_article = False
    for index, word in enumerate(words):
        text, had_article = _translit_word(word)
        if had_article and (index == 0 or prev_had_article):
            text = text.replace("al-", "", 1) if text.startswith("al-") else text.replace("-al-", "-", 1)
            text = text.replace("lil-", "li-", 1)
        parts.append(text)
        prev_had_article = had_article
    slug = _NON_SLUG_RE.sub("-", strip_latin_diacritics(" ".join(parts)))
    return slug.strip("-")


def main(argv: list[str]) -> int:
    if not argv:
        print("usage: translit.py [--slug] <arabic>", file=sys.stderr)
        return 2
    want_slug = argv[0] == "--slug"
    text = " ".join(argv[1:] if want_slug else argv)
    print(slugify(text) if want_slug else transliterate(text))
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    raise SystemExit(main(sys.argv[1:]))
