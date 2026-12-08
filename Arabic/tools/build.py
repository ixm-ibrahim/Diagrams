"""Site generator: content/ + data/ → docs/Arabic/map/ (DECISIONS §2, §8, §11, §12).

    python -I -X utf8 Arabic/tools/build.py [--out DIR] [--check] [--no-strict] [--quiet]

The build is deterministic: sorted iteration everywhere, no timestamps, no
random ids, content-hashed asset names. ``manifest.json`` lists every file
written so a later build can delete stale output (only inside ``--out``).
``--check`` enforces the byte budgets of DECISIONS §12 and exits 1 on a
violation. ``serve.py`` imports ``build()`` to rebuild in process.
"""

from __future__ import annotations

import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import argparse
import hashlib
import json
import re
import shutil
import unicodedata
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlsplit

import jinja2
import lxml.etree
import lxml.html
from markupsafe import Markup, escape
from mistletoe import Document, HTMLRenderer

import content
import normalise
import schema
import translit

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DEFAULT_OUT = ROOT.parent / "docs" / "Arabic" / "map"
TEMPLATES = ROOT / "templates"
STATIC = ROOT / "static"
MANIFEST = "manifest.json"

QURAN_URL = "https://corpus.quran.com/translation.jsp?chapter={s}&verse={a}"
# The only external hosts a built page may link to (DECISIONS §2 and §12).
ALLOWED_EXTERNAL = frozenset({"corpus.quran.com"})
ALLOWED_ON_SOURCES = frozenset({"tanzil.net", "creativecommons.org", "scripts.sil.org", "openfontlicense.org"})

KB = 1024
BUDGETS: dict[str, int] = {
    "largest concept page": 40 * KB,
    "outline.html": 200 * KB,
    "css": 15 * KB,
    "js": 30 * KB,
    "search.json": 400 * KB,
    "fonts": 250 * KB,
    "first view": 300 * KB,
}

KIND_LABELS: dict[str, str] = {
    "domain": "Domain", "axis": "Axis", "category": "Category", "concept": "Concept",
    "particle": "Particle", "pattern": "Pattern", "table": "Table", "list": "List",
    "note": "Note", "procedure": "Procedure", "pattern-table": "Pattern table",
    "mnemonic": "Mnemonic", "minimal-pair": "Minimal pair",
}
# Eight colour tokens cover thirteen kinds and five statuses (DECISIONS §8).
KIND_GROUP: dict[str, str] = {
    "domain": "structure", "axis": "structure", "category": "structure",
    "concept": "concept", "pattern": "concept",
    "particle": "particle",
    "table": "data", "list": "data", "pattern-table": "data",
    "note": "device", "procedure": "device", "mnemonic": "device", "minimal-pair": "device",
}
STATUS_LABELS: dict[str, str] = {
    "stub": "Stub", "imported": "Imported", "draft": "Draft", "reviewed": "Reviewed", "verified": "Verified",
}
STATUS_GROUP: dict[str, str] = {"stub": "stub", "imported": "stub", "draft": "draft", "reviewed": "done", "verified": "done"}
LEVEL_LABELS: dict[int, str] = {1: "Beginner", 2: "Intermediate", 3: "Advanced"}

FACET_LABELS: dict[str, tuple[str, dict[str, tuple[str, str]]]] = {
    "pos": ("Part of speech", {"ism": ("Noun", "اِسْم"), "fil": ("Verb", "فِعْل"), "harf": ("Particle", "حَرْف")}),
    "definiteness": ("Definiteness", {"marifa": ("Definite", "مَعْرِفَة"), "nakira": ("Indefinite", "نَكِرَة")}),
    "gender": ("Gender", {"mudhakkar": ("Masculine", "مُذَكَّر"), "muannath": ("Feminine", "مُؤَنَّث")}),
    "number": ("Number", {"mufrad": ("Singular", "مُفْرَد"), "muthanna": ("Dual", "مُثَنًّى"), "jam": ("Plural", "جَمْع")}),
    "soundness": ("Final letter", {"sahih": ("Sound", "صَحِيح"), "maqsur": ("Shortened", "مَقْصُور"), "manqus": ("Deficient", "مَنْقُوص"), "mamdud": ("Extended", "مَمْدُود")}),
    "irab": ("Declinability", {"murab": ("Declinable", "مُعْرَب"), "mabni": ("Indeclinable", "مَبْنِيّ")}),
    "sign_type": ("Sign type", {"lafzi": ("Explicit", "لَفْظِيّ"), "taqdiri": ("Implied", "تَقْدِيرِيّ"), "mahalli": ("Positional", "مَحَلِّيّ")}),
    "final_vowel": ("Final vowel", {"damma": ("Ḍamma", "ضَمَّة"), "fatha": ("Fatḥa", "فَتْحَة"), "kasra": ("Kasra", "كَسْرَة"), "sukun": ("Sukūn", "سُكُون")}),
    "function": ("Function", {"marfu": ("Nominative or indicative", "مَرْفُوع"), "mansub": ("Accusative or subjunctive", "مَنْصُوب"), "majrur": ("Genitive", "مَجْرُور"), "majzum": ("Jussive", "مَجْزُوم"), "tabi": ("Follower", "تَابِع")}),
    "derivation": ("Derivation", {"jamid": ("Primitive", "جَامِد"), "mushtaqq": ("Derived", "مُشْتَقّ"), "masdar": ("Verbal noun", "مَصْدَر")}),
    "tense": ("Tense", {"madi": ("Perfect", "مَاضٍ"), "mudari": ("Imperfect", "مُضَارِع"), "amr": ("Imperative", "أَمْر")}),
    "governance": ("Governance", {"amil": ("Governing", "عَامِل"), "ghayr-amil": ("Non-governing", "غَيْرُ عَامِل")}),
}

TIER_LABELS: dict[str, str] = {
    "A": "Tier A: classical matns, their commentaries and the Hidāyat al-Naḥw outline",
    "B": "Tier B: modern reference grammars and teaching handouts",
    "C": "Tier C: online tutorials",
    "D": "Tier D: encyclopedias",
}
POLICY_LABELS: dict[str, str] = {
    "full": "full excerpts (public domain)",
    "short": "short excerpts (about six lines)",
    "paraphrase": "paraphrase with attribution only",
    "none": "no excerpts",
}

AR_CHARS = "\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff"
AR_RUN_RE = re.compile(f"[{AR_CHARS}«»]+(?:\\s+[{AR_CHARS}«»]+)*")
AR_LETTER_RE = schema.ARABIC_LETTER_RE
SUBITEM_RE = re.compile(r"^(\s+)([a-z])\.\s+")
ORDERED_ITEM_RE = re.compile(r"^\s*\d+[.)]\s+")
REDIRECT_MARK = b'http-equiv="refresh"'
SEE_ALSO_LINK_RE = re.compile(r"^-\s+\[([^\]]+)\]\(([a-z0-9-]+)\)\s*(?:[—:-]\s*(.*))?$")
SEE_ALSO_ID_RE = re.compile(r"^-\s+([a-z0-9-]+)(?::\s*(.*))?$")
ABSOLUTE_URL_RE = re.compile(r"""(?:href|src)\s*=\s*["'](https?://[^"']+)["']""", re.IGNORECASE)
SUMMARY_MAX = 120


class BuildError(Exception):
    pass


# --------------------------------------------------------------------------- #
# Text helpers
# --------------------------------------------------------------------------- #


def hash8(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:8]


def ar_span(text: str) -> Markup:
    return Markup('<span lang="ar" dir="rtl">%s</span>') % text


def _is_arabic_lang(value: str | None) -> bool:
    if not value:
        return False
    v = value.lower()
    return v == "ar" or (v.startswith("ar-") and "latn" not in v)


def _runs(text: str) -> list[tuple[str, bool]]:
    """Alternating (segment, is_arabic) list; starts and ends with a non-Arabic segment."""
    out: list[tuple[str, bool]] = []
    pos = 0
    for m in AR_RUN_RE.finditer(text):
        if not AR_LETTER_RE.search(m.group(0)):
            continue
        out.append((text[pos:m.start()], False))
        out.append((m.group(0), True))
        pos = m.end()
    out.append((text[pos:], False))
    return out


def _wrap_text(parent, index: int, text: str, is_head: bool) -> None:
    segs = _runs(text)
    lead = segs[0][0]
    if is_head:
        parent.text = lead or None
    else:
        parent[index - 1].tail = lead or None
    for seg, is_ar in segs[1:]:
        if is_ar:
            span = parent.makeelement("span", {"lang": "ar", "dir": "rtl"})
            span.text = seg
            parent.insert(index, span)
            index += 1
        else:
            parent[index - 1].tail = seg or None


def _wrap_element(el, in_ar: bool, link: Callable[[str], str | None] | None) -> None:
    if not isinstance(el.tag, str):
        return
    in_ar = in_ar or _is_arabic_lang(el.get("lang"))
    if link is not None and el.tag == "a":
        href = el.get("href")
        if href and schema.SLUG_RE.match(href):
            target = link(href)
            if target:
                el.set("href", target)
    kids = list(el)
    if not in_ar and el.text and AR_LETTER_RE.search(el.text):
        _wrap_text(el, 0, el.text, True)
    for child in kids:
        _wrap_element(child, in_ar, link)
        if not in_ar and child.tail and AR_LETTER_RE.search(child.tail):
            _wrap_text(el, el.index(child) + 1, child.tail, False)


def wrap_arabic(html: str, link: Callable[[str], str | None] | None = None) -> str:
    """Wrap every maximal Arabic run in rendered HTML in ``<span lang="ar" dir="rtl">``.

    Text already inside an element with ``lang="ar"`` is left alone. ``link``
    rewrites ``<a href="<concept-id>">`` to a page URL when it returns one.
    """
    if not html or not (AR_LETTER_RE.search(html) or (link and "href" in html)):
        return html
    root = lxml.html.fragment_fromstring(html, create_parent="div")
    _wrap_element(root, False, link)
    out = lxml.html.tostring(root, encoding="unicode")
    return out[out.index(">") + 1 : out.rindex("<")]


class _TextOnlyRenderer(HTMLRenderer):
    """Raw HTML typed into a body is text, not markup: the prose model never calls
    for it and autoescape would otherwise hold only for templates."""

    def render_html_span(self, token) -> str:
        return self.escape_html_text(token.content)

    def render_html_block(self, token) -> str:
        return "<p>" + self.escape_html_text(token.content.rstrip("\n")) + "</p>\n"


def promote_subitems(md: str) -> str:
    """``   a. …`` lines under an ordered item become ``   - `` bullets (styled lower-alpha).

    Only outside code fences and only when the previous non-blank line is an
    ordered item or another indented line, so ``   i. e.`` in prose is left alone.
    """
    out: list[str] = []
    prev = ""
    in_fence = False
    for line in md.split("\n"):
        original = line
        if content._FENCE_RE.match(line):
            in_fence = not in_fence
        elif not in_fence and SUBITEM_RE.match(line) and (ORDERED_ITEM_RE.match(prev) or prev[:1] in (" ", "\t")):
            line = SUBITEM_RE.sub(r"\1- ", line, count=1)
        out.append(line)
        if original.strip():
            prev = original
    return "\n".join(out)


def md_to_html(md: str) -> str:
    """mistletoe render; ``   a. …`` sub-conditions become nested lists styled lower-alpha."""
    if not md.strip():
        return ""
    with _TextOnlyRenderer() as renderer:
        return renderer.render(Document(promote_subitems(md)))


def truncate(text: str | None, limit: int = SUMMARY_MAX) -> str:
    if not text:
        return ""
    if len(text) <= limit:
        return text
    return text[: limit - 1].rstrip() + "…"


def ref_info(ref: str | None) -> dict[str, str] | None:
    if not ref:
        return None
    if ref == "c":
        return {"kind": "c", "label": "constructed"}
    if ref.startswith("q="):
        m = schema.QURAN_REF_RE.match(ref[2:])
        if m:
            s, a = m.group(1), m.group(2)
            return {"kind": "q", "label": f"Qurʾān {ref[2:]}", "href": QURAN_URL.format(s=s, a=a)}
    if ref.startswith("h="):
        return {"kind": "h", "label": ref[2:]}
    if ref.startswith("p="):
        poet, _, shahid = ref[2:].partition("|")
        return {"kind": "p", "label": f"{poet.strip()}, {shahid.strip()}"}
    return {"kind": "x", "label": ref}


CSS_COMMENT_RE = re.compile(r"/\*.*?\*/", re.S)
CSS_TIGHTEN_RE = re.compile(r"\s*([{};:,>])\s*")
CSS_STRING_RE = re.compile(r""""(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'""")
CSS_PLACEHOLDER_RE = re.compile("\x00(\\d+)\x00")


def minify_css(css: str) -> str:
    """Strip comments and layout whitespace; the source files stay readable, the shipped file small.

    String literals (``content: " > "``, quoted font names and URLs) are set aside
    first so their spaces and punctuation survive the whitespace pass.
    """
    css = CSS_COMMENT_RE.sub("", css)
    strings: list[str] = []

    def stash(m: re.Match[str]) -> str:
        strings.append(m.group(0))
        return f"\x00{len(strings) - 1}\x00"

    css = CSS_STRING_RE.sub(stash, css)
    css = re.sub(r"\s+", " ", css)
    css = CSS_TIGHTEN_RE.sub(r"\1", css)
    css = css.replace(";}", "}").strip()
    return CSS_PLACEHOLDER_RE.sub(lambda m: strings[int(m.group(1))], css)


# --------------------------------------------------------------------------- #
# Builder
# --------------------------------------------------------------------------- #


class Builder:
    def __init__(self, site: content.Site, out: Path, *, quiet: bool = False) -> None:
        self.site = site
        self.out = Path(out)
        self.quiet = quiet
        self.written: dict[str, int] = {}
        self.assets: dict[str, str] = {}
        self.env = jinja2.Environment(
            loader=jinja2.FileSystemLoader(str(TEMPLATES)),
            autoescape=True,
            trim_blocks=True,
            lstrip_blocks=True,
            undefined=jinja2.StrictUndefined,
        )
        self.env.filters["bi"] = self.bi
        self.env.globals.update(
            KIND_LABELS=KIND_LABELS, KIND_GROUP=KIND_GROUP, STATUS_LABELS=STATUS_LABELS,
            STATUS_GROUP=STATUS_GROUP, LEVEL_LABELS=LEVEL_LABELS, ar=ar_span, t=self.lookup, gloss=self.gloss,
        )
        self.turath_index: dict[int, tuple[str, schema.BibEntry]] = {}
        for key in sorted(site.sources.sources):
            entry = site.sources.sources[key]
            if entry.turath_id and entry.turath_id not in self.turath_index:
                self.turath_index[entry.turath_id] = (key, entry)
        self._spine_children: dict[str, list[str]] = {}
        for cid in site.concepts:
            self._spine_children[cid] = [
                k for k in site.children.get(cid, [])
                if site.concepts[k].model.parents and site.concepts[k].model.parents[0] == cid
            ]
        self.order: list[str] = self._dfs_order()
        self.rank = {cid: i for i, cid in enumerate(self.order)}

    # ---- small helpers -----------------------------------------------------
    def log(self, msg: str) -> None:
        if not self.quiet:
            print(msg)

    def lookup(self, ar: str | None) -> schema.GlossaryEntry | None:
        if not ar:
            return None
        return self.site.glossary_for(ar)

    def gloss(self, ar: str | None) -> str:
        entry = self.lookup(ar)
        return entry.en if entry else ""

    def bi(self, text: str | None) -> Markup:
        """Escape English prose and wrap the Arabic terms embedded in it."""
        if not text:
            return Markup("")
        return Markup(wrap_arabic(str(escape(text))))

    def doc(self, cid: str) -> content.ConceptDoc:
        return self.site.concepts[cid]

    def spine_children(self, cid: str) -> list[str]:
        return self._spine_children.get(cid, [])

    def _dfs_order(self) -> list[str]:
        order: list[str] = []
        seen: set[str] = set()

        def visit(cid: str) -> None:
            if cid in seen:
                return
            seen.add(cid)
            order.append(cid)
            for k in self.spine_children(cid):
                visit(k)

        for d in self.site.domains:
            if d in self.site.concepts:
                visit(d)
        for cid in sorted(self.site.concepts):
            visit(cid)
        return order

    def node(self, cid: str, **extra: Any) -> dict[str, Any]:
        doc = self.site.concepts.get(cid)
        if doc is None:
            # Only reachable in --no-strict builds of content with graph errors.
            d = {"id": cid, "ar": "؟", "en": cid, "kind": "concept", "status": "stub", "level": 1, "summary": "", "path": f"n/{cid}/"}
        else:
            m = doc.model
            d = {
                "id": cid, "ar": m.term_ar, "en": m.term_en, "kind": m.kind.value, "status": m.status.value,
                "level": m.level, "summary": m.summary_en or "", "path": f"n/{cid}/",
            }
        d.update(extra)
        return d

    def chapter_label(self, cid: str) -> str:
        chapter = self.site.chapter_of(cid) or self.site.domain_of(cid)
        return self.doc(chapter).model.term_en if chapter in self.site.concepts else chapter

    # ---- outline -----------------------------------------------------------
    def outline_tree(self, current: str | None, *, full: bool) -> list[dict[str, Any]]:
        spine = set(self.site.spine(current)) if current else set()

        def build(cid: str, depth: int) -> dict[str, Any]:
            # The sidebar copy is trimmed so a concept page stays small at 700 concepts:
            # domains always show their chapters; deeper branches render only along the
            # current spine and are filled lazily by tree.js from graph.json otherwise.
            kids = self.spine_children(cid)
            render_kids = full or depth < 1 or cid in spine
            n = self.node(cid, depth=depth, current=cid == current, open=(depth <= 1 if full else depth < 1) or cid in spine, lazy=False, children=None)
            if kids:
                if render_kids:
                    n["children"] = [build(k, depth + 1) for k in kids]
                else:
                    n["children"] = []
                    n["lazy"] = True
            return n

        return [build(d, 0) for d in self.site.domains if d in self.site.concepts]

    # ---- views -------------------------------------------------------------
    def source_view(self, src: schema.TurathSource | schema.RefSource) -> dict[str, Any]:
        if isinstance(src, schema.TurathSource):
            hit = self.turath_index.get(src.book_id)
            key, entry = hit if hit else (None, None)
            locus = [f"record {src.record_id}" if src.record_id else "", f"vol. {src.volume}" if src.volume else "", f"p. {src.printed_page}" if src.printed_page else ""]
            return {
                "turath": True, "key": key or f"turath-{src.book_id}", "book_id": src.book_id, "record_id": src.record_id,
                "title": entry.title_en if entry else f"Turath book {src.book_id}",
                "title_ar": entry.title_ar if entry else None,
                "author": entry.author_en if entry else None, "author_ar": entry.author_ar if entry else None,
                "died_ah": entry.died_ah if entry else None,
                "volume": src.volume, "page": src.printed_page, "heading_id": src.heading_id,
                "locus": ", ".join(x for x in locus if x),
                "kind": src.kind, "note": src.note, "policy": entry.excerpt_policy if entry else None,
            }
        entry = self.site.sources.sources.get(src.ref)
        return {
            "turath": False, "key": src.ref, "book_id": None, "record_id": None,
            "title": entry.title_en if entry else src.ref, "title_ar": entry.title_ar if entry else None,
            "author": entry.author_en if entry else None, "author_ar": entry.author_ar if entry else None,
            "died_ah": entry.died_ah if entry else None, "volume": None, "page": None, "heading_id": None,
            "locator": src.locator, "locus": src.locator or "", "kind": src.kind, "note": src.note,
            "policy": entry.excerpt_policy if entry else None, "tier": entry.tier if entry else None,
        }

    def source_groups(self, sources) -> list[dict[str, Any]]:
        """Consecutive citations of one book collapse into one entry with a list of loci."""
        groups: list[dict[str, Any]] = []
        for src in sources:
            v = self.source_view(src)
            gkey = (v["key"], v["kind"])
            if groups and groups[-1]["gkey"] == gkey:
                groups[-1]["items"].append(v)
            else:
                groups.append({"gkey": gkey, "head": v, "items": [v]})
        return groups

    def example_view(self, ex: schema.Example) -> dict[str, Any]:
        return {"ar": ex.ar, "en": ex.en, "ref": ref_info(ex.ref), "note": ex.note}

    def irab_view(self, e: schema.IrabEntry) -> dict[str, Any]:
        return {
            "sentence": e.sentence, "word": e.word, "role": e.role, "role_en": self.gloss(e.role),
            "case": e.case_or_mood, "case_en": self.gloss(e.case_or_mood), "sign": e.sign,
            "sign_type": e.sign_type, "sign_type_en": self.gloss(e.sign_type),
            "reason": e.reason, "reason_en": e.reason_en,
        }

    def table_view(self, table: schema.Table) -> dict[str, Any]:
        rows = []
        for row in table.rows:
            cells = []
            for col in table.columns:
                if col.key == "concept":
                    value, link = row.concept, (f"n/{row.concept}/" if row.concept in self.site.concepts else None)
                    text = self.doc(row.concept).model.term_en if link else (row.concept or "")
                    cells.append({"text": text, "rtl": False, "link": link})
                    continue
                value = row.note_en if col.key == "note_en" else (row.model_extra or {}).get(col.key)
                cells.append({"text": "" if value is None else str(value), "rtl": col.rtl, "link": None})
            rows.append(cells)
        return {
            "id": table.id, "title_ar": table.title_ar, "title_en": table.title_en, "legend": table.legend_en,
            "provenance": table.provenance_en, "columns": [c.model_dump() for c in table.columns], "rows": rows,
            "sources": self.source_groups(table.sources), "path": f"t/{table.id}/",
            "concept": next((cid for cid in self.order if self.doc(cid).model.table == table.id), None),
        }

    def list_view(self, lst: schema.ListData) -> dict[str, Any]:
        items = []
        for it in lst.items:
            link = f"n/{it.concept}/" if it.concept and it.concept in self.site.concepts else None
            items.append({"ar": it.ar, "en": it.en, "note": it.note_en, "link": link})
        return {"id": lst.id, "title_ar": lst.title_ar, "title_en": lst.title_en, "items": items,
                "sources": self.source_groups(lst.sources)}

    def facet_chips(self, m: schema.Concept) -> list[dict[str, str]]:
        chips = []
        for key in sorted(m.facets):
            value = m.facets[key]
            label_key, values = FACET_LABELS.get(key, (key, {}))
            en, ar = values.get(value, (value, ""))
            chips.append({"key": key, "value": value, "facet": label_key, "en": en, "ar": ar, "path": f"f/{key}/{value}/"})
        return chips

    def see_also_view(self, md: str, link: Callable[[str], str | None]) -> tuple[list[dict[str, Any]], str]:
        items: list[dict[str, Any]] = []
        leftover: list[str] = []
        for line in md.split("\n"):
            s = line.strip()
            if not s:
                continue
            m = SEE_ALSO_LINK_RE.match(s) or SEE_ALSO_ID_RE.match(s)
            cid = m.group(2) if m and m.re is SEE_ALSO_LINK_RE else (m.group(1) if m else None)
            if m and cid in self.site.concepts:
                desc = (m.group(3) if m.re is SEE_ALSO_LINK_RE else m.group(2)) or ""
                items.append({"node": self.node(cid), "desc": desc})
            else:
                leftover.append(line)
        html = wrap_arabic(md_to_html("\n".join(leftover)), link) if leftover else ""
        return items, html

    def concept_view(self, cid: str, rel: str) -> dict[str, Any]:
        doc = self.doc(cid)
        m = doc.model
        site = self.site

        def link(target: str) -> str | None:
            return f"{rel}n/{target}/" if target in site.concepts else None

        def md(text: str | None) -> Markup:
            return Markup(wrap_arabic(md_to_html(text or ""), link))

        spine = site.spine(cid)
        parent = m.parents[0] if m.parents and m.parents[0] in site.concepts else None
        # Spine children only: an "also under" child has its own prev/next elsewhere,
        # so stepping with [ and ] stays symmetric.
        siblings_all = self.spine_children(parent) if parent else []
        idx = siblings_all.index(cid) if cid in siblings_all else -1
        prev_id = siblings_all[idx - 1] if idx > 0 else None
        next_id = siblings_all[idx + 1] if 0 <= idx < len(siblings_all) - 1 else None
        nb = site.neighbourhood(cid)

        definition_rest = ""
        if "Definition" in doc.sections:
            lines = doc.sections["Definition"].split("\n")
            for skip in (doc.definition_ar, doc.definition_en):
                if skip is not None:
                    for i, ln in enumerate(lines):
                        if ln.strip() == skip:
                            del lines[i]
                            break
            definition_rest = "\n".join(lines).strip()

        sections = []
        for name in schema.BODY_SECTIONS:
            if name in ("Definition", "Examples", "See also") or name not in doc.sections:
                continue
            sections.append({"name": name, "slug": re.sub(r"[^a-z]+", "-", name.lower()).strip("-"), "html": md(doc.sections[name])})
        see_also_items, see_also_html = ([], "")
        if "See also" in doc.sections:
            see_also_items, see_also_html = self.see_also_view(doc.sections["See also"], link)

        table = self.table_view(site.tables[m.table]) if m.table and m.table in site.tables else None
        lst = self.list_view(site.lists[m.list_ref]) if m.list_ref and m.list_ref in site.lists else None

        return {
            "id": cid, "ar": m.term_ar, "en": m.term_en, "alt_en": m.alt_en, "translit": doc.translit,
            "kind": m.kind.value, "status": m.status.value, "level": m.level, "summary": m.summary_en,
            "summary_ar": m.summary_ar, "path": f"n/{cid}/",
            "open": m.level == 1,
            "domain": site.domain_of(cid),
            "spine": [self.node(x) for x in spine[:-1]],
            "also_under": [self.node(p) for p in m.parents[1:] if p in site.concepts],
            "facets": self.facet_chips(m),
            "definition_ar": doc.definition_ar, "definition_en": doc.definition_en, "definition_rest": md(definition_rest),
            "sections": sections,
            "section_html": {s["name"]: s["html"] for s in sections},
            "examples": [self.example_view(e) for e in doc.examples],
            "irab": [self.irab_view(e) for e in m.irab],
            "meanings": [
                {
                    "n": mn.n, "label_ar": mn.label_ar, "label_en": mn.label_en, "conditions": mn.conditions,
                    "test": mn.test.model_dump() if mn.test else None,
                    "examples": [self.example_view(e) for e in mn.examples], "overlaps": mn.overlaps,
                    "frequency_note": mn.frequency_note, "khilaf": mn.khilaf,
                }
                for mn in m.meanings
            ],
            "khilaf": [
                {"claim": k.claim, "positions": [
                    {"holder": p.holder, "view": p.view, "source": self.source_view(p.source) if p.source else None}
                    for p in k.positions
                ]}
                for k in m.khilaf
            ],
            "minimal_pairs": [mp.model_dump() for mp in m.minimal_pairs],
            "mnemonics": [mn.model_dump() for mn in m.mnemonics],
            "steps": [s.model_dump() for s in m.steps],
            "table": table, "list": lst,
            "see_also": see_also_items, "see_also_html": Markup(see_also_html),
            "sources": self.source_groups(m.sources),
            "quran": [ref_info(f"q={q}") for q in m.quran],
            "alfiyya": m.alfiyya,
            "children": [self.node(k, also=self.doc(k).model.parents[0] != cid) for k in site.children.get(cid, [])],
            "prev": self.node(prev_id) if prev_id else None,
            "next": self.node(next_id) if next_id else None,
            "parent": self.node(parent) if parent else None,
            "neighbourhood": {key: [self.node(x) for x in ids] for key, ids in nb.items()},
            "todo": m.todo, "aliases": m.aliases, "legacy_ids": m.legacy_ids,
            "reviewed_by": m.reviewed_by, "verified_on": m.verified_on.isoformat() if m.verified_on else None,
        }

    # ---- output ------------------------------------------------------------
    def write(self, rel_path: str, data: str | bytes) -> int:
        if isinstance(data, str):
            data = unicodedata.normalize("NFC", data).encode("utf-8")
        path = self.out / rel_path
        path.parent.mkdir(parents=True, exist_ok=True)
        if not path.exists() or path.read_bytes() != data:
            path.write_bytes(data)
        self.written[rel_path] = len(data)
        return len(data)

    def render(self, template: str, out_rel: str, **ctx: Any) -> None:
        depth = out_rel.count("/")
        rel = "../" * depth
        current = ctx.get("concept_id")
        ctx.setdefault("title", "Arabic Map")
        ctx.setdefault("description", None)
        ctx.setdefault("concept_id", None)
        ctx.setdefault("body_class", "")
        ctx.update(
            rel=rel,
            # href('') on a root-level page would be "", which resolves to the page itself.
            href=lambda path: (rel + path) or "./",
            url=lambda cid: f"{rel}n/{cid}/",
            asset=lambda name: rel + self.assets[name],
            outline=self.outline_tree(current, full=False),
            page_path=out_rel,
            domains=[self.node(d) for d in self.site.domains if d in self.site.concepts],
        )
        html = self.env.get_template(template).render(**ctx)
        self.write(out_rel, html)

    # ---- assets ------------------------------------------------------------
    def build_assets(self) -> None:
        css = "\n".join((STATIC / name).read_text(encoding="utf-8") for name in ("tokens.css", "app.css") if (STATIC / name).is_file())
        fonts_dir = STATIC / "fonts"
        if fonts_dir.is_dir():
            for font in sorted(fonts_dir.iterdir()):
                if not font.is_file():
                    continue
                data = font.read_bytes()
                hashed = f"fonts/{font.stem}.{hash8(data)}{font.suffix}" if font.suffix.lower() in (".woff2", ".woff", ".ttf", ".otf") else f"fonts/{font.name}"
                self.write(hashed, data)
                css = css.replace(f"fonts/{font.name}", hashed)
        css_bytes = minify_css(css).encode("utf-8")
        self.assets["site.css"] = f"site.{hash8(css_bytes)}.css"
        self.write(self.assets["site.css"], css_bytes)
        for name in ("tree.js", "search.js"):
            path = STATIC / name
            data = path.read_bytes() if path.is_file() else b""
            hashed = f"{path.stem}.{hash8(data)}.js"
            self.assets[name] = hashed
            self.write(hashed, data)
        graph = json.dumps(self.graph_records(), ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
        self.assets["graph.json"] = f"graph.{hash8(graph)}.json"
        self.write(self.assets["graph.json"], graph)
        search = json.dumps(self.search_records(), ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
        self.assets["search.json"] = f"search.{hash8(search)}.json"
        self.write(self.assets["search.json"], search)

    def graph_records(self) -> list[dict[str, Any]]:
        records = []
        for cid in sorted(self.site.concepts):
            m = self.doc(cid).model
            records.append({
                "id": cid, "ar": m.term_ar, "en": m.term_en, "kind": m.kind.value, "status": m.status.value,
                "level": m.level, "parents": list(m.parents), "children": list(self.site.children.get(cid, [])),
                "summary": truncate(m.summary_en), "url": f"n/{cid}/",
            })
        return records

    def glossary_anchor_map(self) -> dict[int, str]:
        anchors: dict[int, str] = {}
        used: set[str] = set()
        for i, term in enumerate(self.site.glossary.terms):
            base = translit.slugify(term.ar) or f"term-{i}"
            anchor = base
            n = 2
            while anchor in used:
                anchor = f"{base}-{n}"
                n += 1
            used.add(anchor)
            anchors[i] = f"g-{anchor}"
        return anchors

    def search_records(self) -> list[dict[str, Any]]:
        records = []
        for cid in sorted(self.site.concepts):
            doc = self.doc(cid)
            m = doc.model
            spine = self.site.spine(cid)[:-1]
            records.append({
                "id": cid, "url": f"n/{cid}/", "chapter": self.chapter_label(cid),
                "path": " › ".join(self.doc(x).model.term_en for x in spine),
                "ar": m.term_ar, "ar_key": normalise.key(m.term_ar), "en": m.term_en,
                "alt": [normalise.latin(a) for a in m.alt_en],
                "translit_plain": normalise.latin(doc.translit),
                "summary_key": normalise.search_key(m.summary_en) if m.summary_en else "",
            })
        anchors = self.glossary_anchor_map()
        for i, term in enumerate(self.site.glossary.terms):
            records.append({
                "id": anchors[i], "url": f"glossary/#{anchors[i]}", "chapter": "Glossary", "path": "Glossary",
                "ar": term.ar, "ar_key": normalise.key(term.ar), "en": term.en,
                "alt": [normalise.latin(x) for x in (term.western_en, term.indo_pak_en) if x],
                "translit_plain": normalise.latin(term.translit or translit.transliterate(term.ar)),
                "summary_key": normalise.search_key(term.note_en) if term.note_en else "",
            })
        for pid in sorted(self.site.paths):
            p = self.site.paths[pid]
            records.append({
                "id": f"path-{pid}", "url": f"p/{pid}/", "chapter": "Paths", "path": "Guided paths",
                "ar": p.title_ar, "ar_key": normalise.key(p.title_ar), "en": p.title_en, "alt": [],
                "translit_plain": normalise.latin(translit.transliterate(p.title_ar)),
                "summary_key": normalise.search_key(p.description_en),
            })
        return records

    # ---- pages -------------------------------------------------------------
    def status_counts(self) -> dict[str, Any]:
        by_status = {s: 0 for s in STATUS_LABELS}
        by_kind = {k: 0 for k in KIND_LABELS}
        for doc in self.site.concepts.values():
            by_status[doc.model.status.value] += 1
            by_kind[doc.model.kind.value] += 1
        return {"status": by_status, "kind": {k: v for k, v in by_kind.items() if v}, "total": len(self.site.concepts)}

    def build_home(self) -> None:
        domain_cards = []
        for d in self.site.domains:
            if d not in self.site.concepts:
                continue
            count = sum(1 for cid in self.site.concepts if self.site.domain_of(cid) == d)
            domain_cards.append(self.node(d, count=count, chapters=[self.node(k) for k in self.spine_children(d)]))
        paths = [self.path_view(pid) for pid in sorted(self.site.paths)]
        self.render("home.html", "index.html", title="Arabic Map", description="A map of Arabic grammar: syntax, declension and morphology, one page per concept.",
                    domain_cards=domain_cards, paths=paths, counts=self.status_counts(), body_class="home")

    def build_concepts(self) -> None:
        for cid in sorted(self.site.concepts):
            c = self.concept_view(cid, "../../")
            self.render("concept.html", f"n/{cid}/index.html", title=f"{c['en']} ({c['ar']})", description=c["summary"], concept_id=cid, c=c)

    def map_tree(self, cid: str, depth: int, max_depth: int) -> dict[str, Any]:
        kids = self.spine_children(cid)
        n = self.node(cid, depth=depth, children=[], more=0)
        if depth < max_depth:
            n["children"] = [self.map_tree(k, depth + 1, max_depth) for k in kids]
        else:
            n["more"] = len(kids)
        return n

    def build_domains(self) -> None:
        for d in self.site.domains:
            if d not in self.site.concepts:
                continue
            doc = self.doc(d)
            count = sum(1 for cid in self.site.concepts if self.site.domain_of(cid) == d)
            self.render("domain.html", f"d/{d}/index.html", title=f"{doc.model.term_en}: chapter map", description=doc.model.summary_en,
                        domain=self.node(d, count=count), tree=self.map_tree(d, 0, 3), summary=doc.model.summary_en)

    def build_tables(self) -> None:
        for tid in sorted(self.site.tables):
            table = self.table_view(self.site.tables[tid])
            self.render("table.html", f"t/{tid}/index.html", title=f"{table['title_en']} ({table['title_ar']}): table", description=table["legend"], table=table)

    def facet_index(self) -> list[dict[str, Any]]:
        facets: dict[str, dict[str, list[str]]] = {}
        for cid in self.order:
            for key, value in self.doc(cid).model.facets.items():
                facets.setdefault(key, {}).setdefault(value, []).append(cid)
        out = []
        for key in sorted(facets):
            label, values = FACET_LABELS.get(key, (key, {}))
            out.append({
                "key": key, "label": label,
                "values": [
                    {"value": v, "en": values.get(v, (v, ""))[0], "ar": values.get(v, (v, ""))[1], "count": len(ids), "path": f"f/{key}/{v}/", "ids": ids}
                    for v, ids in sorted(facets[key].items())
                ],
            })
        return out

    def build_facets(self) -> None:
        index = self.facet_index()
        self.render("facet_index.html", "f/index.html", title="Browse by facet", description="Generated views over the concept facets.", facets=index)
        for facet in index:
            for value in facet["values"]:
                groups: dict[str, list[dict[str, Any]]] = {}
                for cid in value["ids"]:
                    groups.setdefault(self.chapter_label(cid), []).append(self.node(cid))
                ordered = [{"chapter": ch, "items": items} for ch, items in groups.items()]
                self.render("facet.html", f"f/{facet['key']}/{value['value']}/index.html",
                            title=f"{facet['label']}: {value['en']}", description=f"Concepts whose {facet['label'].lower()} is {value['en'].lower()}.",
                            facet=facet, value=value, groups=ordered)

    def path_view(self, pid: str) -> dict[str, Any]:
        p = self.site.paths[pid]
        steps = []
        for i, step in enumerate(p.steps, 1):
            doc = self.site.concepts.get(step.concept)
            steps.append({
                "n": i, "concept": step.concept, "note": step.note_en, "check": [c.model_dump() for c in step.check],
                "node": self.node(step.concept) if doc else {"id": step.concept, "ar": "", "en": step.concept, "kind": "concept", "status": "stub", "level": 1, "summary": "", "path": f"n/{step.concept}/"},
                "definition_ar": doc.definition_ar if doc else None, "definition_en": doc.definition_en if doc else None,
                "path": f"p/{pid}/{i}/",
            })
        return {"id": pid, "title_ar": p.title_ar, "title_en": p.title_en, "description": p.description_en, "level": p.level, "steps": steps, "path": f"p/{pid}/"}

    def build_paths(self) -> None:
        for pid in sorted(self.site.paths):
            pv = self.path_view(pid)
            self.render("path.html", f"p/{pid}/index.html", title=f"{pv['title_en']} ({pv['title_ar']})", description=pv["description"], p=pv)
            for step in pv["steps"]:
                i = step["n"]
                self.render("path_step.html", f"p/{pid}/{i}/index.html",
                            title=f"{pv['title_en']} {i}/{len(pv['steps'])}: {step['node']['en']}", description=step["note"],
                            p=pv, step=step, prev=pv["steps"][i - 2] if i > 1 else None, next=pv["steps"][i] if i < len(pv["steps"]) else None)

    def build_search(self) -> None:
        self.render("search.html", "search/index.html", title="Search", description="Search the Arabic Map by Arabic term, English gloss or transliteration.", body_class="search-page")

    def build_sources(self) -> None:
        tiers: dict[str, list[dict[str, Any]]] = {}
        used: dict[str, int] = {}
        for doc in self.site.concepts.values():
            for s in doc.model.sources:
                key = self.turath_index.get(s.book_id, (None,))[0] if isinstance(s, schema.TurathSource) else s.ref
                if key:
                    used[key] = used.get(key, 0) + 1
        for key in sorted(self.site.sources.sources):
            e = self.site.sources.sources[key]
            tiers.setdefault(e.tier, []).append({
                "key": key, "title_en": e.title_en, "title_ar": e.title_ar, "author_en": e.author_en, "author_ar": e.author_ar,
                "died_ah": e.died_ah, "turath_id": e.turath_id, "kind": e.kind, "licence": e.licence,
                "policy": POLICY_LABELS.get(e.excerpt_policy, e.excerpt_policy), "url": e.url,
                "retrieved": e.retrieved.isoformat() if e.retrieved else None, "wayback": e.wayback, "note": e.note_en, "used": used.get(key, 0),
            })
        unlisted = sorted({s.book_id for doc in self.site.concepts.values() for s in doc.model.sources if isinstance(s, schema.TurathSource) and s.book_id not in self.turath_index})
        self.render("sources.html", "sources/index.html", title="Sources", description="Bibliography of the Arabic Map with tiers, licences and excerpt policy.",
                    tiers=[{"tier": t, "label": TIER_LABELS.get(t, t), "entries": tiers[t]} for t in sorted(tiers)], unlisted=unlisted)

    def build_glossary(self) -> None:
        anchors = self.glossary_anchor_map()
        terms = []
        for i, term in enumerate(self.site.glossary.terms):
            terms.append({
                "anchor": anchors[i], "ar": term.ar, "en": term.en, "translit": term.translit or translit.transliterate(term.ar),
                "western": term.western_en, "indo_pak": term.indo_pak_en, "forbidden": term.forbidden_en, "note": term.note_en,
                "concept": self.node(term.concept) if term.concept in self.site.concepts else None,
            })
        self.render("glossary.html", "glossary/index.html", title="Glossary", description="One English gloss per Arabic term, with the Western and Indo-Pak conventions.", terms=terms)

    def build_outline(self) -> None:
        self.render("outline.html", "outline.html", title="Outline", description="The whole map as a nested outline.", full_outline=self.outline_tree(None, full=True))

    def build_status(self) -> None:
        site = self.site
        problems_by_path: dict[str, int] = {}
        for p in site.problems:
            if p.path:
                key = Path(p.path).resolve().as_posix()
                problems_by_path[key] = problems_by_path.get(key, 0) + 1
        rows = []
        for cid in self.order:
            doc = self.doc(cid)
            m = doc.model
            rows.append(self.node(cid, sources=len(m.sources), examples=len(doc.examples), irab=len(m.irab),
                                  warnings=problems_by_path.get(doc.path.resolve().as_posix(), 0), todo=len(m.todo),
                                  has_summary=bool(m.summary_en), has_definition=bool(doc.definition_ar and doc.definition_en),
                                  domain=site.domain_of(cid), depth=site.depth(cid)))
        problems = [
            {"level": p.level, "code": p.code, "path": content.relative_path(p.path, site.root), "line": p.line, "message": p.message}
            for p in sorted(site.problems, key=lambda p: (content.relative_path(p.path, site.root), p.line or 0, p.code, p.message))
        ]
        todos = [{"node": self.node(cid), "text": t} for cid in self.order for t in self.doc(cid).model.todo]
        missing = [self.node(cid) for cid in self.order if not self.doc(cid).model.summary_en]
        self.render("status.html", "_status.html", title="Status", description="Build dashboard: counts per status and kind, warnings, to-dos.",
                    counts=self.status_counts(), rows=rows, problems=problems, todos=todos, missing=missing,
                    n_tables=len(site.tables), n_lists=len(site.lists), n_paths=len(site.paths), n_glossary=len(site.glossary.terms), n_sources=len(site.sources.sources))

    def build_reviews(self) -> None:
        for d in self.site.domains:
            if d not in self.site.concepts:
                continue
            ids = [cid for cid in self.order if self.site.domain_of(cid) == d]
            concepts = [self.concept_view(cid, "../") for cid in ids]
            doc = self.doc(d)
            self.render("review.html", f"review/{d}.html", title=f"Review: {doc.model.term_en}", description=f"Print-friendly review copy of every concept under {doc.model.term_en}.",
                        domain=self.node(d), concepts=concepts, body_class="review")

    def build_redirects(self) -> None:
        """The old id keeps its URL: n/<alias>/ is a meta-refresh to n/<id>/ (DECISIONS §4).
        content.load_site reports a clash with a live id as graph.alias; this guard
        only protects a --no-strict build from overwriting a concept page."""
        for cid in sorted(self.site.concepts):
            for alias in self.doc(cid).model.aliases:
                if alias in self.site.concepts:
                    self.log(f"WARNING alias {alias!r} of {cid!r} is also a concept id; no redirect written")
                    continue
                self.render("redirect.html", f"n/{alias}/index.html", title=f"Moved: {alias}", target=cid, alias=alias)

    # ---- manifest ----------------------------------------------------------
    def finish(self) -> None:
        previous: list[str] = []
        manifest_path = self.out / MANIFEST
        if manifest_path.is_file():
            try:
                previous = json.loads(manifest_path.read_text(encoding="utf-8")).get("files", [])
            except (ValueError, OSError):
                previous = []
        out_resolved = self.out.resolve()
        for stale in sorted(set(previous) - set(self.written)):
            path = (self.out / stale)
            try:
                if path.resolve().is_relative_to(out_resolved) and path.is_file():
                    path.unlink()
            except OSError:
                pass
        for folder in sorted((p for p in self.out.rglob("*") if p.is_dir()), key=lambda p: len(p.parts), reverse=True):
            try:
                if not any(folder.iterdir()):
                    folder.rmdir()
            except OSError:
                pass
        manifest = {"files": sorted(self.written), "assets": dict(sorted(self.assets.items()))}
        manifest_path.parent.mkdir(parents=True, exist_ok=True)
        manifest_path.write_bytes((json.dumps(manifest, ensure_ascii=False, indent=1, sort_keys=True) + "\n").encode("utf-8"))

    def build_all(self) -> None:
        self.build_assets()
        self.build_home()
        self.build_concepts()
        self.build_domains()
        self.build_tables()
        self.build_facets()
        self.build_paths()
        self.build_search()
        self.build_sources()
        self.build_glossary()
        self.build_outline()
        self.build_status()
        self.build_reviews()
        self.build_redirects()
        self.finish()


# --------------------------------------------------------------------------- #
# Budgets
# --------------------------------------------------------------------------- #


def _size(path: Path) -> int:
    return path.stat().st_size if path.is_file() else 0


def _is_redirect(path: Path) -> bool:
    with path.open("rb") as fh:
        return REDIRECT_MARK in fh.read(512)


def check_budgets(out: Path) -> tuple[list[tuple[str, int, int, bool]], list[str]]:
    """Return (rows, violations); each row is (name, actual, limit, ok)."""
    out = Path(out)
    rows: list[tuple[str, int, int, bool]] = []
    violations: list[str] = []
    # Alias redirects live under n/ too; they are tiny and must never be named "largest concept page".
    concept_pages = [p for p in sorted(out.glob("n/*/index.html")) if not _is_redirect(p)]
    largest = max(concept_pages, key=_size, default=None)
    css = sorted(out.glob("site.*.css"))
    js = sorted(out.glob("*.js"))
    search = sorted(out.glob("search.*.json"))
    fonts = sorted((out / "fonts").glob("*")) if (out / "fonts").is_dir() else []

    def add(name: str, actual: int, key: str, detail: str = "") -> None:
        limit = BUDGETS[key]
        ok = actual <= limit
        rows.append((name + (f" ({detail})" if detail else ""), actual, limit, ok))
        if not ok:
            violations.append(f"{name}: {actual} B exceeds {limit} B")

    add("largest concept page", _size(largest) if largest else 0, "largest concept page", largest.parent.name if largest else "none")
    add("outline.html", _size(out / "outline.html"), "outline.html")
    add("css", sum(_size(p) for p in css), "css")
    add("js", sum(_size(p) for p in js), "js")
    add("search.json", sum(_size(p) for p in search), "search.json")
    add("fonts", sum(_size(p) for p in fonts), "fonts")
    first_view = _size(out / "index.html") + sum(_size(p) for p in css) + sum(_size(p) for p in js) + sum(_size(p) for p in fonts)
    add("first view", first_view, "first view", "index + css + js + fonts")

    external = 0
    for html in sorted(out.rglob("*.html")):
        text = html.read_text(encoding="utf-8", errors="replace")
        rel = html.relative_to(out).as_posix()
        allowed = ALLOWED_EXTERNAL | (ALLOWED_ON_SOURCES if rel == "sources/index.html" else frozenset())
        for m in ABSOLUTE_URL_RE.finditer(text):
            host = urlsplit(m.group(1)).hostname or ""
            if host not in allowed:
                external += 1
                violations.append(f"{rel}: external link to {m.group(1)}")
    rows.append(("external links (not allow-listed)", external, 0, external == 0))
    return rows, violations


def format_budget_table(rows: list[tuple[str, int, int, bool]]) -> str:
    width = max(len(r[0]) for r in rows)
    lines = [f"{'budget':<{width}}  {'actual':>9}  {'limit':>9}  ok"]
    for name, actual, limit, ok in rows:
        lines.append(f"{name:<{width}}  {actual:>9,}  {limit:>9,}  {'yes' if ok else 'NO'}")
    return "\n".join(lines)


# --------------------------------------------------------------------------- #
# Entry points
# --------------------------------------------------------------------------- #


def format_problem(p: content.Problem, root: Path) -> str:
    where = content.relative_path(p.path, root)
    if p.line:
        where += f":{p.line}"
    return f"{p.level.upper()} {p.code} {where} {p.message}"


def build(out: Path = DEFAULT_OUT, *, root: Path = ROOT, strict: bool = True, quiet: bool = False) -> content.Site:
    """Load, validate and render. Raises BuildError (after printing) when strict and errors exist."""
    site = content.load_site(root)
    for p in sorted(site.problems, key=lambda p: (p.level != "error", content.relative_path(p.path, root), p.line or 0)):
        if not quiet or p.level == "error":
            print(format_problem(p, root))
    errors = site.errors()
    if errors and strict:
        raise BuildError(f"{len(errors)} content error(s); nothing written (use --no-strict to build anyway)")
    builder = Builder(site, out, quiet=quiet)
    builder.build_all()
    if not quiet:
        total = sum(builder.written.values())
        print(f"wrote {len(builder.written)} files ({total / KB:,.0f} KB) to {out}; {len(site.concepts)} concepts, {len(site.warnings())} warning(s), {len(errors)} error(s)")
    return site


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Build the Arabic Map static site")
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT, help="output folder (default docs/Arabic/map)")
    ap.add_argument("--root", type=Path, default=ROOT, help="the Arabic/ folder (tests use a fixture)")
    ap.add_argument("--check", action="store_true", help="build, then enforce the byte budgets of DECISIONS §12")
    ap.add_argument("--strict", action=argparse.BooleanOptionalAction, default=True, help="refuse to write when content has errors (default)")
    ap.add_argument("--quiet", action="store_true", help="print errors and budget violations only")
    args = ap.parse_args(argv)
    try:
        build(args.out.resolve(), root=args.root.resolve(), strict=args.strict, quiet=args.quiet)
    except BuildError as exc:
        print(f"ERROR build {exc}")
        return 1
    if args.check:
        rows, violations = check_budgets(args.out.resolve())
        if not args.quiet or violations:
            print(format_budget_table(rows))
        for v in violations:
            print(f"ERROR budget {v}")
        return 1 if violations else 0
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    raise SystemExit(main())
