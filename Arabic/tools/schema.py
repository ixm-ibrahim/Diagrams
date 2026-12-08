"""Pydantic models that define the Arabic Map content contract.

Everything else (build, check, new, migration) imports from here. The models
are deliberately strict (`extra="forbid"`) so a typo in a front-matter key is
a build error rather than a silently ignored field.

Run as a script to export JSON Schemas for the editor:

    python -I -X utf8 Arabic/tools/schema.py --export Arabic/schema
"""

from __future__ import annotations

import argparse
import datetime as _dt
import json
import re
import unicodedata
from enum import Enum
from pathlib import Path
from typing import Literal, Optional, Union

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

# --------------------------------------------------------------------------- #
# Vocabularies
# --------------------------------------------------------------------------- #

SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
QURAN_REF_RE = re.compile(r"^(\d{1,3}):(\d{1,3})(?:-(\d{1,3}))?$")
ARABIC_LETTER_RE = re.compile(r"[ء-يٱ-ۓ]")
LATIN_LETTER_RE = re.compile(r"[A-Za-z]")

# Section headings allowed in the Markdown body, in render order.
BODY_SECTIONS: tuple[str, ...] = (
    "Definition",
    "Rules",
    "Types",
    "Contexts",
    "Caveats",
    "Examples",
    "Iʿrāb",
    "Notes",
    "Khilāf",
    "Mnemonics",
    "See also",
)

# ASCII spellings an author may type; normalised to the canonical heading.
SECTION_ALIASES: dict[str, str] = {
    "irab": "Iʿrāb",
    "i'rab": "Iʿrāb",
    "iʿrāb": "Iʿrāb",
    "khilaf": "Khilāf",
    "khilāf": "Khilāf",
    "see also": "See also",
    "seealso": "See also",
}

# Facet keys and their allowed values. Values are ASCII tokens; the glossary
# supplies the Arabic/English labels for display.
FACETS: dict[str, tuple[str, ...]] = {
    "pos": ("ism", "fil", "harf"),
    "definiteness": ("marifa", "nakira"),
    "gender": ("mudhakkar", "muannath"),
    "number": ("mufrad", "muthanna", "jam"),
    "soundness": ("sahih", "maqsur", "manqus", "mamdud"),
    "irab": ("murab", "mabni"),
    "sign_type": ("lafzi", "taqdiri", "mahalli"),
    "final_vowel": ("damma", "fatha", "kasra", "sukun"),
    "function": ("marfu", "mansub", "majrur", "majzum", "tabi"),
    "derivation": ("jamid", "mushtaqq", "masdar"),
    "tense": ("madi", "mudari", "amr"),
    "governance": ("amil", "ghayr-amil"),
}

CASE_OR_MOOD: tuple[str, ...] = ("رَفْع", "نَصْب", "جَرّ", "جَزْم")
SIGN_TYPES: tuple[str, ...] = ("لَفْظِيّ", "تَقْدِيرِيّ", "مَحَلِّيّ")


class Kind(str, Enum):
    domain = "domain"
    axis = "axis"
    category = "category"
    concept = "concept"
    particle = "particle"
    pattern = "pattern"
    table = "table"
    list = "list"
    note = "note"
    procedure = "procedure"
    pattern_table = "pattern-table"
    mnemonic = "mnemonic"
    minimal_pair = "minimal-pair"


class Status(str, Enum):
    stub = "stub"
    imported = "imported"
    draft = "draft"
    reviewed = "reviewed"
    verified = "verified"


STATUS_ORDER: dict[str, int] = {s.value: i for i, s in enumerate(Status)}

SourceKind = Literal["quoted", "paraphrased", "author-synthesis"]


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #


def is_nfc(s: str) -> bool:
    return unicodedata.normalize("NFC", s) == s


def has_arabic(s: str) -> bool:
    return bool(ARABIC_LETTER_RE.search(s))


def has_latin(s: str) -> bool:
    return bool(LATIN_LETTER_RE.search(s))


def _check_arabic_field(value: str, field: str) -> str:
    value = value.strip()
    if not value:
        raise ValueError(f"{field} must not be empty")
    if not is_nfc(value):
        raise ValueError(f"{field} must be Unicode NFC")
    if not has_arabic(value):
        raise ValueError(f"{field} must contain Arabic letters")
    if has_latin(value):
        raise ValueError(f"{field} must not mix Latin letters into Arabic: {value!r}")
    return value


def _check_english_field(value: str, field: str) -> str:
    value = value.strip()
    if not value:
        raise ValueError(f"{field} must not be empty")
    if has_arabic(value):
        raise ValueError(f"{field} must not contain Arabic letters: {value!r}")
    return value


# --------------------------------------------------------------------------- #
# Sub-models
# --------------------------------------------------------------------------- #


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, populate_by_name=True)


class TurathSource(StrictModel):
    """A citation into the Turath library, in TurathKit's identity scheme."""

    book_id: int = Field(ge=1)
    record_id: Optional[int] = Field(default=None, ge=1)
    text_sha256: Optional[str] = Field(default=None, pattern=r"^[0-9a-f]{64}$")
    heading_id: Optional[str] = None
    volume: Optional[Union[int, str]] = None
    printed_page: Optional[Union[int, str]] = None
    kind: SourceKind = "paraphrased"
    note: Optional[str] = None


class RefSource(StrictModel):
    """A citation into data/sources.yaml (web page, handout, book without Turath id)."""

    ref: str = Field(pattern=SLUG_RE.pattern)
    locator: Optional[str] = None
    kind: SourceKind = "paraphrased"
    note: Optional[str] = None


Source = Union[TurathSource, RefSource]


class Example(StrictModel):
    ar: str
    en: str
    ref: Optional[str] = Field(
        default=None,
        description="q=S:A | h=sunnah.com/<book>:<n> | p=<poet>|<shahid> | c",
    )
    note: Optional[str] = None

    @field_validator("ar")
    @classmethod
    def _ar(cls, v: str) -> str:
        return _check_arabic_field(v, "example.ar")

    @field_validator("en")
    @classmethod
    def _en(cls, v: str) -> str:
        return _check_english_field(v, "example.en")

    @field_validator("ref")
    @classmethod
    def _ref(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        return validate_ref(v)


def validate_ref(ref: str) -> str:
    """Validate an example reference token (without braces)."""
    ref = ref.strip()
    if ref == "c":
        return ref
    if ref.startswith("q="):
        if not QURAN_REF_RE.match(ref[2:]):
            raise ValueError(f"bad Qur'an ref {ref!r}; expected q=S:A or q=S:A-B")
        return ref
    if ref.startswith("h="):
        if not re.match(r"^h=sunnah\.com/[a-z]+:\d+[a-z]?$", ref):
            raise ValueError(f"bad hadith ref {ref!r}; expected h=sunnah.com/<book>:<number>")
        return ref
    if ref.startswith("p="):
        if "|" not in ref[2:]:
            raise ValueError(f"bad poetry ref {ref!r}; expected p=<poet>|<shahid>")
        return ref
    raise ValueError(f"unknown ref {ref!r}; expected q=, h=, p= or c")


class IrabEntry(StrictModel):
    """One parsed word. The analysed word is its own field so copy-paste
    residue (the wrong word carried into a new sentence) cannot recur."""

    sentence: str
    word: str
    role: str = Field(description="glossary key, e.g. فَاعِل")
    case_or_mood: str
    sign: str = Field(description="e.g. الضَّمَّةُ الظَّاهِرَة")
    sign_type: str
    reason: Optional[str] = None
    reason_en: Optional[str] = None

    @field_validator("sentence", "word", "role", "sign", "reason")
    @classmethod
    def _ar(cls, v: Optional[str], info) -> Optional[str]:
        if v is None:
            return v
        return _check_arabic_field(v, f"irab.{info.field_name}")

    @field_validator("case_or_mood")
    @classmethod
    def _case(cls, v: str) -> str:
        if v not in CASE_OR_MOOD:
            raise ValueError(f"case_or_mood must be one of {CASE_OR_MOOD}, got {v!r}")
        return v

    @field_validator("sign_type")
    @classmethod
    def _sign_type(cls, v: str) -> str:
        if v not in SIGN_TYPES:
            raise ValueError(f"sign_type must be one of {SIGN_TYPES}, got {v!r}")
        return v

    @model_validator(mode="after")
    def _word_in_sentence(self) -> "IrabEntry":
        # Compare without diacritics so a differently vocalised citation form still matches.
        if strip_diacritics(self.word) not in strip_diacritics(self.sentence):
            raise ValueError(f"irab.word {self.word!r} does not occur in sentence {self.sentence!r}")
        return self


class SubstitutionTest(StrictModel):
    substitute: str
    gloss: str


class ParticleMeaning(StrictModel):
    n: int = Field(ge=1)
    label_ar: str
    label_en: str
    conditions: list[str] = []
    test: Optional[SubstitutionTest] = None
    examples: list[Example] = []
    overlaps: list[int] = []
    frequency_note: Optional[str] = None
    khilaf: Optional[str] = None

    @field_validator("label_ar")
    @classmethod
    def _ar(cls, v: str) -> str:
        return _check_arabic_field(v, "meaning.label_ar")


class KhilafPosition(StrictModel):
    holder: str = Field(description="school or scholar, e.g. البَصْرِيُّون or سِيبَوَيْه")
    view: str
    source: Optional[Union[TurathSource, RefSource]] = None


class Khilaf(StrictModel):
    claim: str
    positions: list[KhilafPosition] = Field(min_length=2)


class PairSide(StrictModel):
    ar: str
    en: str
    analysis: Optional[str] = None

    @field_validator("ar")
    @classmethod
    def _ar(cls, v: str) -> str:
        return _check_arabic_field(v, "pair.ar")


class MinimalPair(StrictModel):
    a: PairSide
    b: PairSide
    point: str = Field(description="what the contrast teaches, in English")


class Mnemonic(StrictModel):
    text_ar: Optional[str] = None
    text_en: str
    explains: str


class Step(StrictModel):
    n: int = Field(ge=1)
    text_en: str
    text_ar: Optional[str] = None
    example_ar: Optional[str] = None
    example_en: Optional[str] = None


# --------------------------------------------------------------------------- #
# Concept
# --------------------------------------------------------------------------- #


class Concept(StrictModel):
    id: str = Field(pattern=SLUG_RE.pattern)
    term_ar: str
    term_en: str
    alt_en: list[str] = []
    translit: Optional[str] = None
    kind: Kind
    parents: list[str] = []
    children_order: list[str] = []
    related: list[str] = []
    facets: dict[str, str] = {}
    level: int = Field(default=1, ge=1, le=3)
    status: Status = Status.stub
    sources: list[Source] = []
    quran: list[str] = []
    alfiyya: list[int] = []
    irab: list[IrabEntry] = []
    meanings: list[ParticleMeaning] = []
    khilaf: list[Khilaf] = []
    minimal_pairs: list[MinimalPair] = []
    mnemonics: list[Mnemonic] = []
    steps: list[Step] = []
    table: Optional[str] = Field(default=None, pattern=SLUG_RE.pattern)
    # YAML key is `list`; the attribute is renamed so it does not shadow the
    # builtin while the class body's annotations are evaluated.
    list_ref: Optional[str] = Field(default=None, alias="list", pattern=SLUG_RE.pattern)
    summary_en: Optional[str] = Field(default=None, max_length=160)
    summary_ar: Optional[str] = Field(default=None, max_length=160)
    todo: list[str] = []
    legacy_ids: list[str] = []
    aliases: list[str] = []
    legacy_text: Optional[str] = None
    reviewed_by: Optional[str] = None
    verified_on: Optional[_dt.date] = None

    # ---- field validators -------------------------------------------------
    @field_validator("term_ar", "summary_ar")
    @classmethod
    def _term_ar(cls, v: Optional[str], info) -> Optional[str]:
        if v is None:
            return v
        return _check_arabic_field(v, info.field_name)

    @field_validator("term_en", "summary_en")
    @classmethod
    def _term_en(cls, v: Optional[str], info) -> Optional[str]:
        if v is None:
            return v
        return _check_english_field(v, info.field_name)

    @field_validator("alt_en")
    @classmethod
    def _alt_en(cls, v: list[str]) -> list[str]:
        return [_check_english_field(x, "alt_en") for x in v]

    @field_validator("parents", "children_order", "related", "aliases")
    @classmethod
    def _slugs(cls, v: list[str], info) -> list[str]:
        bad = [x for x in v if not SLUG_RE.match(x)]
        if bad:
            raise ValueError(f"{info.field_name} contains non-slug ids: {bad}")
        if len(set(v)) != len(v):
            raise ValueError(f"{info.field_name} contains duplicates")
        return v

    @field_validator("facets")
    @classmethod
    def _facets(cls, v: dict[str, str]) -> dict[str, str]:
        for key, val in v.items():
            if key not in FACETS:
                raise ValueError(f"unknown facet {key!r}; allowed: {sorted(FACETS)}")
            if val not in FACETS[key]:
                raise ValueError(f"facet {key}={val!r} not in {FACETS[key]}")
        return v

    @field_validator("quran")
    @classmethod
    def _quran(cls, v: list[str]) -> list[str]:
        for ref in v:
            if not QURAN_REF_RE.match(ref):
                raise ValueError(f"bad quran ref {ref!r}; expected S:A or S:A-B")
        return v

    @field_validator("alfiyya")
    @classmethod
    def _alfiyya(cls, v: list[int]) -> list[int]:
        bad = [n for n in v if not 1 <= n <= 1002]
        if bad:
            raise ValueError(f"alfiyya bayt numbers out of range 1..1002: {bad}")
        return v

    # ---- model validators -------------------------------------------------
    @model_validator(mode="after")
    def _cross_field(self) -> "Concept":
        if self.kind is Kind.domain:
            if self.parents:
                raise ValueError("a domain has no parents")
        elif not self.parents:
            raise ValueError(f"{self.kind.value} {self.id!r} needs at least one parent")
        if self.id in self.parents:
            raise ValueError("a concept cannot be its own parent")
        if self.kind is Kind.table and not self.table:
            raise ValueError("kind=table requires `table: <id>` pointing at data/tables/<id>.yaml")
        if self.kind is Kind.list and not self.list_ref:
            raise ValueError("kind=list requires `list: <id>` pointing at data/lists/<id>.yaml")
        if self.meanings and self.kind is not Kind.particle:
            raise ValueError("`meanings` is only allowed on kind=particle")
        if self.steps and self.kind is not Kind.procedure:
            raise ValueError("`steps` is only allowed on kind=procedure")
        if self.kind is Kind.procedure and not self.steps:
            raise ValueError("kind=procedure requires `steps`")
        if self.kind is Kind.minimal_pair and not self.minimal_pairs:
            raise ValueError("kind=minimal-pair requires `minimal_pairs`")
        if self.kind is Kind.mnemonic and not self.mnemonics:
            raise ValueError("kind=mnemonic requires `mnemonics`")
        if self.status in (Status.reviewed, Status.verified) and not self.sources:
            raise ValueError(f"status {self.status.value} requires at least one source")
        if self.status is Status.verified and not (self.reviewed_by and self.verified_on):
            raise ValueError("status verified requires reviewed_by and verified_on")
        ns = [m.n for m in self.meanings]
        if ns != sorted(ns) or len(set(ns)) != len(ns):
            raise ValueError("particle meanings must be numbered 1..n without gaps or repeats")
        if self.meanings and ns != list(range(1, len(ns) + 1)):
            raise ValueError("particle meanings must be numbered 1..n consecutively")
        return self


# --------------------------------------------------------------------------- #
# Data files
# --------------------------------------------------------------------------- #


class TableColumn(StrictModel):
    key: str = Field(pattern=r"^[a-z][a-z0-9_]*$")
    label_ar: Optional[str] = None
    label_en: str
    rtl: bool = Field(default=False, description="render cells of this column as Arabic")


class TableRow(StrictModel):
    model_config = ConfigDict(extra="allow", str_strip_whitespace=True)
    concept: Optional[str] = Field(default=None, pattern=SLUG_RE.pattern)
    note_en: Optional[str] = None


class Table(StrictModel):
    id: str = Field(pattern=SLUG_RE.pattern)
    title_ar: str
    title_en: str
    legend_en: Optional[str] = None
    provenance_en: Optional[str] = None
    columns: list[TableColumn] = Field(min_length=1)
    rows: list[TableRow] = Field(min_length=1)
    sources: list[Source] = []

    @model_validator(mode="after")
    def _cells(self) -> "Table":
        keys = {c.key for c in self.columns}
        for i, row in enumerate(self.rows, 1):
            extra = set(row.model_extra or {}) - keys
            if extra:
                raise ValueError(f"row {i} has cells for unknown columns {sorted(extra)}")
        return self


class ListItem(StrictModel):
    ar: str
    en: Optional[str] = None
    concept: Optional[str] = Field(default=None, pattern=SLUG_RE.pattern)
    note_en: Optional[str] = None

    @field_validator("ar")
    @classmethod
    def _ar(cls, v: str) -> str:
        return _check_arabic_field(v, "item.ar")


class ListData(StrictModel):
    id: str = Field(pattern=SLUG_RE.pattern)
    title_ar: str
    title_en: str
    items: list[ListItem] = Field(min_length=1)
    sources: list[Source] = []


class CheckQuestion(StrictModel):
    q: str
    a: str


class PathStep(StrictModel):
    concept: str = Field(pattern=SLUG_RE.pattern)
    note_en: Optional[str] = None
    check: list[CheckQuestion] = Field(default=[], max_length=2)


class LearningPath(StrictModel):
    id: str = Field(pattern=SLUG_RE.pattern)
    title_ar: str
    title_en: str
    description_en: str
    level: int = Field(default=1, ge=1, le=3)
    steps: list[PathStep] = Field(min_length=2)


class GlossaryEntry(StrictModel):
    ar: str
    en: str
    translit: Optional[str] = None
    forbidden_en: list[str] = []
    western_en: Optional[str] = None
    indo_pak_en: Optional[str] = None
    note_en: Optional[str] = None
    concept: Optional[str] = Field(default=None, pattern=SLUG_RE.pattern)

    @field_validator("ar")
    @classmethod
    def _ar(cls, v: str) -> str:
        return _check_arabic_field(v, "glossary.ar")


class Glossary(StrictModel):
    terms: list[GlossaryEntry]

    @model_validator(mode="after")
    def _unique(self) -> "Glossary":
        seen: dict[str, str] = {}
        for t in self.terms:
            key = strip_diacritics(t.ar)
            if key in seen:
                raise ValueError(f"duplicate glossary term {t.ar!r} (also {seen[key]!r})")
            seen[key] = t.ar
        return self


class BibEntry(StrictModel):
    title_ar: Optional[str] = None
    title_en: str
    author_ar: Optional[str] = None
    author_en: Optional[str] = None
    died_ah: Optional[int] = None
    turath_id: Optional[int] = None
    kind: Literal["matn", "sharh", "classical", "modern", "handout", "web", "encyclopedia"]
    tier: Literal["A", "B", "C", "D"]
    licence: str
    excerpt_policy: Literal["full", "short", "paraphrase", "none"]
    url: Optional[str] = None
    retrieved: Optional[_dt.date] = None
    wayback: Optional[str] = None
    note_en: Optional[str] = None


class Bibliography(StrictModel):
    sources: dict[str, BibEntry]

    @field_validator("sources")
    @classmethod
    def _keys(cls, v: dict[str, BibEntry]) -> dict[str, BibEntry]:
        bad = [k for k in v if not SLUG_RE.match(k)]
        if bad:
            raise ValueError(f"source keys must be slugs: {bad}")
        return v


class Domains(StrictModel):
    domains: list[str] = Field(min_length=1)


# --------------------------------------------------------------------------- #
# Small text utilities shared by tools
# --------------------------------------------------------------------------- #

_DIACRITICS_RE = re.compile("[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]")


def strip_diacritics(s: str) -> str:
    """Remove ḥarakāt, Qur'anic marks and tatweel; keep letters and spaces."""
    return _DIACRITICS_RE.sub("", unicodedata.normalize("NFC", s))


# --------------------------------------------------------------------------- #
# Schema export
# --------------------------------------------------------------------------- #

EXPORTS: dict[str, type[BaseModel]] = {
    "concept": Concept,
    "table": Table,
    "list": ListData,
    "path": LearningPath,
    "glossary": Glossary,
    "sources": Bibliography,
}


def export_schemas(out_dir: Path) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []
    for name, model in EXPORTS.items():
        schema = model.model_json_schema()
        schema["$schema"] = "https://json-schema.org/draft/2020-12/schema"
        schema["title"] = f"Arabic Map {name}"
        path = out_dir / f"{name}.schema.json"
        path.write_text(json.dumps(schema, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
        written.append(path)
    return written


def main() -> int:
    ap = argparse.ArgumentParser(description="Export Arabic Map JSON Schemas")
    ap.add_argument("--export", metavar="DIR", default=None, help="write *.schema.json into DIR")
    args = ap.parse_args()
    if args.export:
        for p in export_schemas(Path(args.export)):
            print("wrote", p)
    else:
        print("models:", ", ".join(EXPORTS))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
