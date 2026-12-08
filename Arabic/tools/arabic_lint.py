"""Arabic and English text lint for concept and data files (DECISIONS §5–§7).

Two layers:

* ``lint_text`` / ``fix_text`` work on the raw file text line by line, so
  they can report line numbers and apply the mechanical fixes (``--fix``).
  Inside YAML regions a Latin comma is only touched when the line is not
  part of a flow collection, where the comma is syntax.
* ``lint_concept`` / ``lint_data_file`` work on parsed values: glossary
  agreement, forbidden variants, vocalisation density, mixed scripts.

A quotation is a body bullet carrying ``{q=…}`` / ``{p=…}``, or a YAML ``ar`` /
``sentence`` scalar whose sibling ``ref`` is ``q=…`` / ``p=…`` (``meanings[].examples[]``
in the front matter, rows in data files). Qurʾān quotations are never normalised
and may carry Qurʾān-only glyphs; poetry keeps its sukūns.
"""

from __future__ import annotations

import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable, Iterator

import yaml

import schema
from content import ConceptDoc, Problem, Site, error, is_front_matter_fence, warning

LETTER = "\u0621-\u064a\u0671-\u06d3"
HARAKAT = "\u064b-\u0652"
AR_LETTER_RE = re.compile(f"[{LETTER}]")
AR_MARK_RE = re.compile(f"[{HARAKAT}\u0670]")
LATIN_RE = re.compile("[A-Za-z]")
ZERO_WIDTH_RE = re.compile("[\u200b-\u200f\u2060\ufeff]")
PERSIAN_MAP = {"\u06cc": "\u064a", "\u06a9": "\u0643"}
PERSIAN_RE = re.compile("[\u06cc\u06a9]")
SUKUN_LONG_RE = re.compile("(\u064e\u0627|\u0650\u064a|\u064f\u0648)\u0652")
AR_COMMA_RE = re.compile(f"(?<=[{LETTER}{HARAKAT}])[,;](?=\\s*[{LETTER}])")
AR_QMARK_RE = re.compile(f"(?<=[{LETTER}{HARAKAT}])(\\s*)\\?")
PUNCT_MAP = {",": "،", ";": "؛"}
GLUED_RE = re.compile("[\u064e\u0650](?=[(A-Za-z])|(?<=[(A-Za-z])[\u064e\u0650]")
QURAN_GLYPH_RE = re.compile("[\u0671\u0670\u06d6-\u06ed]")
WASL_WORDS = frozenset({"اسم", "اثنان", "اثنتان", "استفهام", "ابتداء", "ابن", "ابنة", "امرؤ", "امرأة"})
WASL_SUFFIXES = frozenset({"", "ه", "ها", "هم", "هن", "ك", "كم", "ي", "نا", "ان", "ين"})
WASL_RE = re.compile(f"(?<![{LETTER}{HARAKAT}])(?:ال)?([أإ][{HARAKAT}]*(?:[{LETTER}][{HARAKAT}]*)+)")
MIN_AL_RE = re.compile("مِنْ(?=\\s+[\u0627\u0671]\u0644)")
DIGRAPH_MAP = {"ş": "sh", "ḡ": "gh", "ḵ": "kh", "ṯ": "th", "ḏ": "dh", "Ş": "Sh", "Ḡ": "Gh", "Ḵ": "Kh", "Ṯ": "Th", "Ḏ": "Dh"}
DIGRAPH_RE = re.compile("[" + "".join(DIGRAPH_MAP) + "]")
PLACEHOLDER_RE = re.compile(r"\?\?\?|؟؟؟|\bTODO\b|\bFIXME\b")
# draw.io's default label survives migration only as a whole value or list item,
# never as the word "Text" inside a sentence.
TEXT_PLACEHOLDER_RE = re.compile(r"""^\s*(?:[-*]\s+|\d+\.\s+)?(?:[A-Za-z_][\w-]*:\s*)?["']?Text["']?\s*$""")
RAW_HTML_RE = re.compile(r"<[a-zA-Z/!]")
QUOTE_BULLET_RE = re.compile(r"^\s*[-*]\s.*\{(q|p)=[^{}]*\}\s*$")
BULLET_AR_SIDE_RE = re.compile(r"^\s*[-*]\s+(.*?) — ")
YAML_LEAD_RE = re.compile(r"^\s*(?:-\s+)?(?:[A-Za-z_][\w-]*:\s*)?")
YAML_KEY_RE = re.compile(r"^\s*(?:-\s+)?([A-Za-z_][\w-]*):")
DENSITY_THRESHOLD = 0.6

AR_KEYS = frozenset({"ar", "sentence", "word", "role", "sign", "reason"})
QUOTABLE_KEYS = ("ar", "sentence")
EN_FREE_KEYS = frozenset({"note_en", "forbidden_en", "provenance_en", "legend_en"})
# English prose inside the structured blocks, checked against glossary.forbidden_en.
FORBIDDEN_CHECK_KEYS = frozenset({
    "en", "label_en", "conditions", "frequency_note", "khilaf", "gloss", "claim", "view",
    "analysis", "point", "explains", "text_en", "example_en", "reason_en",
})
FORBIDDEN_CHECK_SECTIONS = ("Rules", "Types", "Contexts", "Caveats", "Notes", "Khilāf", "Mnemonics")
# Free-form commentary may talk about placeholders without being one.
PLACEHOLDER_FREE_KEYS = frozenset({"todo", "note", "note_en"})
EXAMPLE_KINDS = (schema.Kind.concept, schema.Kind.particle, schema.Kind.pattern)
DRAFT_EXAMPLE_MINIMUM = 3


# --------------------------------------------------------------------------- #
# Line classification
# --------------------------------------------------------------------------- #


@dataclass
class _Line:
    no: int
    text: str
    yaml: bool
    flow: bool
    quran: bool
    poetry: bool
    yaml_key: str | None


def _front_matter_end(lines: list[str], is_md: bool) -> int:
    """1-based line number of the closing ``---`` of a Markdown front matter, else 0."""
    if is_md and lines and is_front_matter_fence(lines[0]):
        for i in range(1, len(lines)):
            if is_front_matter_fence(lines[i]):
                return i + 1
    return 0


def _quoted_yaml_lines(lines: list[str], is_md: bool, fm_end: int) -> tuple[set[int], set[int]]:
    """1-based line numbers of YAML ``ar`` / ``sentence`` scalars whose sibling ``ref``
    is a Qurʾān (``q=``) or poetry (``p=``) ref: (quran, poetry).

    Works on the node graph (flow or block style, any quoting) so a constructed
    example that repeats a Qurʾānic string is not exempted with it. Unparseable
    YAML exempts nothing; the parse error is reported by the loader.
    """
    if is_md:
        if not fm_end:
            return set(), set()
        src, offset = "\n".join(lines[1 : fm_end - 1]), 2
    else:
        src, offset = "\n".join(lines), 1
    try:
        root = yaml.compose(src, Loader=yaml.SafeLoader)
    except yaml.YAMLError:
        return set(), set()
    quran: set[int] = set()
    poetry: set[int] = set()

    def walk(node: Any) -> None:
        if isinstance(node, yaml.MappingNode):
            pairs = [(k, v) for k, v in node.value if isinstance(k, yaml.ScalarNode)]
            ref = next((v for k, v in pairs if k.value == "ref"), None)
            bucket = None
            if isinstance(ref, yaml.ScalarNode):
                bucket = quran if ref.value.startswith("q=") else poetry if ref.value.startswith("p=") else None
            for k, v in pairs:
                if bucket is not None and k.value in QUOTABLE_KEYS and isinstance(v, yaml.ScalarNode):
                    last = v.end_mark.line
                    if v.end_mark.column == 0 and last > v.start_mark.line:
                        last -= 1  # block scalar: the end mark sits at the start of the next line
                    bucket.update(range(v.start_mark.line + offset, last + offset + 1))
                walk(v)
        elif isinstance(node, yaml.SequenceNode):
            for v in node.value:
                walk(v)

    walk(root)
    return quran, poetry


def _classify(text: str, path: Path) -> list[_Line]:
    is_md = path.suffix.lower() == ".md"
    lines = text.split("\n")
    fm_end = _front_matter_end(lines, is_md)
    q_lines, p_lines = _quoted_yaml_lines(lines, is_md, fm_end)
    out: list[_Line] = []
    depth = 0
    key: str | None = None
    for i, ln in enumerate(lines, 1):
        in_yaml = (not is_md) or i <= fm_end
        flow = False
        if in_yaml:
            m = YAML_KEY_RE.match(ln)
            if m:
                key = m.group(1)
            flow = depth > 0 or ("[" in ln or "{" in ln)
            depth = max(0, depth + ln.count("[") + ln.count("{") - ln.count("]") - ln.count("}"))
        quran = poetry = False
        if in_yaml:
            quran, poetry = i in q_lines, i in p_lines
        else:
            qm = QUOTE_BULLET_RE.match(ln)
            if qm:
                quran, poetry = qm.group(1) == "q", qm.group(1) == "p"
        out.append(_Line(i, ln, in_yaml, flow, quran, poetry, key if in_yaml else None))
    return out


def _clean(text: str) -> str:
    return text.lstrip("\ufeff").replace("\r\n", "\n").replace("\r", "\n")


# --------------------------------------------------------------------------- #
# Raw text rules
# --------------------------------------------------------------------------- #


def _punct_zone(s: str, in_yaml: bool) -> tuple[int, int] | None:
    """Span whose Latin , ; ? should be Arabic: the Arabic side of an example
    bullet, or a line (after its YAML key) that holds Arabic and no Latin word.
    English prose with embedded Arabic terms keeps its English punctuation."""
    if not in_yaml:
        m = BULLET_AR_SIDE_RE.match(s)
        if m:
            return m.start(1), m.end(1)
    start = YAML_LEAD_RE.match(s).end() if in_yaml else 0
    words = s[start:].split()
    if not words or any(LATIN_RE.search(w) for w in words) or not any(AR_LETTER_RE.search(w) for w in words):
        return None
    return start, len(s)


def _zone_sub(s: str, zone: tuple[int, int], fn) -> str:
    a, b = zone
    return s[:a] + fn(s[a:b]) + s[b:]


def _wasl_hits(s: str) -> list[str]:
    hits = []
    for m in WASL_RE.finditer(s):
        skeleton = AR_MARK_RE.sub("", m.group(1))
        skeleton = "ا" + skeleton[1:]
        for w in WASL_WORDS:
            if skeleton.startswith(w) and skeleton[len(w):] in WASL_SUFFIXES:
                hits.append(m.group(0))
                break
    return hits


def lint_text(text: str, path: Path) -> list[Problem]:
    problems: list[Problem] = []
    if text.startswith("\ufeff"):
        problems.append(error("text.bom", path, "file starts with a UTF-8 BOM", 1))
    if "\r" in text:
        problems.append(error("text.crlf", path, "CRLF line endings; files use LF", 1))
    for L in _classify(_clean(text), path):
        s, n = L.text, L.no
        if ZERO_WIDTH_RE.search(s):
            problems.append(error("text.zero_width", path, "zero-width character", n))
        if unicodedata.normalize("NFC", s) != s:
            problems.append(error("text.nfc", path, "text is not Unicode NFC", n))
        if PERSIAN_RE.search(s):
            problems.append(error("text.persian", path, "Persian yeh (U+06CC) or kāf (U+06A9); use ي / ك", n))
        if not (L.quran or L.poetry) and SUKUN_LONG_RE.search(s):
            problems.append(warning("ar.sukun_long", path, "sukūn on a long-vowel letter (مَجْرُور, not مَجْرُوْر)", n))
        zone = _punct_zone(s, L.yaml)
        if zone is not None:
            segment = s[zone[0]:zone[1]]
            if not L.flow and AR_COMMA_RE.search(segment):
                problems.append(warning("ar.punct", path, "Latin , or ; inside an Arabic run; use ، ؛", n))
            if AR_QMARK_RE.search(segment):
                problems.append(warning("ar.punct", path, "Latin ? after an Arabic run; use ؟", n))
        if GLUED_RE.search(s):
            problems.append(warning("ar.glued", path, "fatḥa or kasra glued to '(' or to a Latin letter", n))
        if not L.quran and QURAN_GLYPH_RE.search(s):
            problems.append(warning("ar.quran_glyph", path, "Qurʾān-only glyph (ٱ, dagger alif or pause mark) outside a {q=} example", n))
        hits = _wasl_hits(s)
        if hits:
            problems.append(warning("ar.wasl", path, "hamza glyph on a hamzat al-waṣl word: " + ", ".join(hits), n))
        if MIN_AL_RE.search(s):
            problems.append(warning("ar.min_al", path, "مِنْ before ال should be مِنَ", n))
        if DIGRAPH_RE.search(s):
            problems.append(warning("translit.digraph", path, "AutoHotkey digraph character (ş ḡ ḵ ṯ ḏ); use sh gh kh th dh", n))
        if L.yaml_key not in PLACEHOLDER_FREE_KEYS and (PLACEHOLDER_RE.search(s) or TEXT_PLACEHOLDER_RE.match(s)):
            problems.append(error("text.placeholder", path, "placeholder token (???, TODO, FIXME, or a bare 'Text')", n))
        if not L.yaml and s.strip() == "-":
            problems.append(error("text.placeholder", path, "lone '-' placeholder", n))
        if not L.yaml and RAW_HTML_RE.search(s):
            problems.append(error("body.html", path, "raw HTML in a body; the build escapes it, write Markdown instead", n))
    return problems


def fix_text(text: str, path: Path) -> tuple[str, list[str]]:
    """Apply the mechanical fixes; return (new_text, names of fixes applied)."""
    applied: list[str] = []
    t = text
    if t.startswith("\ufeff"):
        t, _ = t[1:], applied.append("bom")
    if "\r" in t:
        t, _ = t.replace("\r\n", "\n").replace("\r", "\n"), applied.append("crlf")
    for name, fn in (
        ("zero_width", lambda x: ZERO_WIDTH_RE.sub("", x)),
        ("nfc", lambda x: unicodedata.normalize("NFC", x)),
        ("persian", lambda x: PERSIAN_RE.sub(lambda m: PERSIAN_MAP[m.group()], x)),
        ("digraph", lambda x: DIGRAPH_RE.sub(lambda m: DIGRAPH_MAP[m.group()], x)),
    ):
        n = fn(t)
        if n != t:
            applied.append(name)
            t = n

    fixed_lines: list[str] = []
    touched: set[str] = set()
    for L in _classify(t, path):
        s = L.text
        if not (L.quran or L.poetry):
            n = SUKUN_LONG_RE.sub(r"\1", s)
            if n != s:
                touched.add("sukun_long")
                s = n
        zone = _punct_zone(s, L.yaml)
        if zone is not None:
            n = s
            if not L.flow:
                n = _zone_sub(n, zone, lambda seg: AR_COMMA_RE.sub(lambda m: PUNCT_MAP[m.group()], seg))
            n = _zone_sub(n, zone, lambda seg: AR_QMARK_RE.sub(lambda m: m.group(1) + "؟", seg))
            if n != s:
                touched.add("punct")
                s = n
        n = GLUED_RE.sub("", s)
        if n != s:
            touched.add("glued")
            s = n
        fixed_lines.append(s)
    t = "\n".join(fixed_lines)
    applied.extend(sorted(touched))
    if t and not t.endswith("\n"):
        t += "\n"
        applied.append("eol")
    return t, applied


# --------------------------------------------------------------------------- #
# Value-level helpers
# --------------------------------------------------------------------------- #


def vocalisation_density(s: str) -> float | None:
    """Share of letters that carry a mark, ignoring letters that never take one.

    Alifs, the lām of the article, bare long-vowel wāw/yāʾ, bare tāʾ marbūṭa and
    a bare final letter (pausal form) are left out of the denominator.
    """
    marked = countable = 0
    for word in s.split():
        letters: list[tuple[str, bool]] = []
        for ch in word:
            if AR_LETTER_RE.match(ch):
                letters.append((ch, False))
            elif AR_MARK_RE.match(ch) and letters:
                letters[-1] = (letters[-1][0], True)
        if not letters:
            continue
        article = len(letters) >= 3 and letters[0][0] in "اٱ" and letters[1][0] == "ل"
        for i, (ch, has_mark) in enumerate(letters):
            last = i == len(letters) - 1
            if ch in "اٱىآ":
                continue
            if article and i == 1:
                continue
            if ch in "وي" and not has_mark and i > 0:
                continue
            if ch == "ة" and not has_mark:
                continue
            if last and not has_mark:
                continue
            countable += 1
            marked += has_mark
    return marked / countable if countable else None


def _walk_strings(obj: Any, key: str | None = None) -> Iterator[tuple[str | None, str]]:
    if isinstance(obj, str):
        yield key, obj
    elif isinstance(obj, dict):
        for k, v in obj.items():
            yield from _walk_strings(v, str(k))
    elif isinstance(obj, (list, tuple)):
        for v in obj:
            yield from _walk_strings(v, key)


def _is_ar_key(key: str | None) -> bool:
    return key is not None and (key in AR_KEYS or key.endswith("_ar"))


def _is_en_key(key: str | None) -> bool:
    return key is not None and key not in EN_FREE_KEYS and (key == "en" or key.endswith("_en"))


def _script_problems(data: Any, path: Path, line: int | None = None) -> list[Problem]:
    problems: list[Problem] = []
    for key, value in _walk_strings(data):
        if _is_ar_key(key) and LATIN_RE.search(value):
            problems.append(error("ar.latin", path, f"{key}: Latin letters inside an Arabic field: {value!r}", line))
        if _is_en_key(key) and AR_LETTER_RE.search(value):
            problems.append(error("en.arabic", path, f"{key}: Arabic letters inside an English field: {value!r}", line))
        if value.strip() == "-":
            problems.append(error("text.placeholder", path, f"{key}: lone '-' placeholder value", line))
    return problems


_FORBIDDEN_CACHE: dict[int, list[tuple[re.Pattern[str], str, str]]] = {}


def forbidden_patterns(glossary: schema.Glossary) -> list[tuple[re.Pattern[str], str, str]]:
    """Compiled whole-word patterns for forbidden variants, with the term they belong to.

    Variants carrying a parenthetical qualifier are guidance, not rules, and
    are skipped; so is a variant that the glossary itself uses as or inside a
    gloss or a note (``verbal`` inside ``verbal noun``).
    """
    cached = _FORBIDDEN_CACHE.get(id(glossary))
    if cached is not None:
        return cached
    glosses = [t.en.casefold() for t in glossary.terms]
    notes = " ".join(t.note_en for t in glossary.terms if t.note_en).casefold()
    patterns: list[tuple[re.Pattern[str], str, str]] = []
    for term in glossary.terms:
        for variant in term.forbidden_en:
            if "(" in variant:
                continue
            v = variant.casefold().strip()
            if not v:
                continue
            word_re = re.compile(r"(?<![\w-])" + re.escape(v) + r"(?![\w-])", re.IGNORECASE)
            if any(word_re.search(g) for g in glosses) or word_re.search(notes):
                continue
            patterns.append((word_re, term.en, term.ar))
    _FORBIDDEN_CACHE[id(glossary)] = patterns
    return patterns


def forbidden_hits(text: str, glossary: schema.Glossary) -> list[tuple[str, str, str]]:
    hits = []
    for pattern, en, ar in forbidden_patterns(glossary):
        m = pattern.search(text)
        if m:
            hits.append((m.group(0), en, ar))
    return hits


def _glossary_term_mismatch(term_en: str, entry: schema.GlossaryEntry) -> bool:
    a, b = term_en.casefold().strip(), entry.en.casefold().strip()
    if a == b:
        return False
    for suffix in ("es", "s"):
        if a.endswith(suffix) and a[: -len(suffix)] == b:
            return False
    return True


# --------------------------------------------------------------------------- #
# Concept and data lint
# --------------------------------------------------------------------------- #


def lint_concept(doc: ConceptDoc, site: Site) -> list[Problem]:
    problems: list[Problem] = []
    path, m = doc.path, doc.model
    def_line = doc.section_lines.get("Definition")
    ex_line = doc.section_lines.get("Examples")

    if doc.definition_ar and LATIN_RE.search(doc.definition_ar):
        problems.append(error("ar.latin", path, "Definition's Arabic line contains Latin letters", def_line))
    if doc.definition_en and AR_LETTER_RE.search(doc.definition_en):
        problems.append(error("en.arabic", path, "Definition's English line contains Arabic letters", def_line))

    for label, value, line in (("term_ar", m.term_ar, 1), ("definition_ar", doc.definition_ar, def_line)):
        if value:
            density = vocalisation_density(value)
            if density is not None and density < DENSITY_THRESHOLD:
                problems.append(warning("ar.density", path, f"{label} is under-vocalised ({density:.0%} of letters carry a mark)", line))

    english_fields: list[tuple[str, str | None, int | None]] = [("term_en", m.term_en, 1), ("summary_en", m.summary_en, 1), ("definition_en", doc.definition_en, def_line)]
    english_fields += [("alt_en", a, 1) for a in m.alt_en]
    english_fields += [("example.en", e.en, ex_line) for e in doc.examples]
    # Most English prose of a particle page lives in the structured blocks, so
    # DECISIONS §5 has to be enforced there too.
    blocks = m.model_dump(mode="json", exclude={"term_en", "summary_en", "alt_en", "sources", "todo", "legacy_text"})
    english_fields += [(key, value, 1) for key, value in _walk_strings(blocks) if key in FORBIDDEN_CHECK_KEYS]
    for label, value, line in english_fields:
        if not value:
            continue
        for hit, en, ar in forbidden_hits(value, site.glossary):
            problems.append(error("gloss.forbidden", path, f"{label}: {hit!r} is a forbidden variant; the glossary gloss for {ar} is {en!r}", line))
    # Section prose is long free text where variants such as "built" or "fixed" also
    # occur as ordinary English, so a hit there is a warning for the author to judge.
    for name in FORBIDDEN_CHECK_SECTIONS:
        for hit, en, ar in forbidden_hits(doc.sections.get(name, ""), site.glossary):
            problems.append(warning("gloss.forbidden", path, f"body.{name}: {hit!r} reads like a forbidden variant; the glossary gloss for {ar} is {en!r}", doc.section_lines.get(name)))

    for entry in site.glossary_entries_for(doc):
        if _glossary_term_mismatch(m.term_en, entry):
            problems.append(error("gloss.term", path, f"term_en {m.term_en!r} must equal the glossary gloss {entry.en!r} for {entry.ar}", 1))

    fm = {k: v for k, v in doc.front_matter.items() if k != "todo"}
    problems.extend(_script_problems(fm, path, 1))

    if m.status in (schema.Status.reviewed, schema.Status.verified):
        missing = [e.ar for e in doc.examples if not e.ref]
        if missing:
            problems.append(error("example.ref", path, f"status {m.status.value} requires a ref on every example; missing on: " + "، ".join(missing), ex_line))

    if m.kind in EXAMPLE_KINDS and schema.STATUS_ORDER[m.status.value] >= schema.STATUS_ORDER["draft"]:
        total = len(doc.examples) + sum(len(mn.examples) for mn in m.meanings)
        if total < DRAFT_EXAMPLE_MINIMUM:
            problems.append(warning("status.examples", path, f"status {m.status.value} expects at least {DRAFT_EXAMPLE_MINIMUM} examples; found {total}", ex_line or 1))
    return problems


def lint_data_file(path: Path, data: Any) -> list[Problem]:
    problems = _script_problems(data, path)
    if isinstance(data, dict) and isinstance(data.get("columns"), list) and isinstance(data.get("rows"), list):
        rtl = {c.get("key"): bool(c.get("rtl")) for c in data["columns"] if isinstance(c, dict)}
        for i, row in enumerate(data["rows"], 1):
            if not isinstance(row, dict):
                continue
            for key, is_rtl in rtl.items():
                cell = row.get(key)
                if not isinstance(cell, str):
                    continue
                if is_rtl and LATIN_RE.search(cell):
                    problems.append(error("ar.latin", path, f"row {i}, column {key}: Latin letters in an rtl cell: {cell!r}"))
                elif not is_rtl and AR_LETTER_RE.search(cell):
                    problems.append(warning("data.rtl", path, f"row {i}, column {key}: Arabic text in a column not marked rtl"))
    return problems


def load_yaml_for_lint(path: Path) -> tuple[str, Any]:
    text = path.read_bytes().decode("utf-8")
    try:
        data = yaml.safe_load(_clean(text))
    except yaml.YAMLError:
        data = None
    return text, data
