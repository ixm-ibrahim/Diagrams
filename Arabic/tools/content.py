"""Shared loader: content/*.md + data/*.yaml → a validated, graph-checked ``Site``.

Every other tool (build, check, new) goes through ``load_site`` so the
structural rules live in one place. Problems are collected, never raised,
unless ``strict=True`` is requested.
"""

from __future__ import annotations

import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import re
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable

import yaml
from pydantic import ValidationError

import normalise
import schema
import translit

EM_DASH_SEP = " — "
HYPHEN_SEP = " - "

_H1_RE = re.compile(r"^#(?!#)\s*(.*?)\s*$")
_H2_RE = re.compile(r"^##(?!#)\s*(.*?)\s*#*\s*$")
_FENCE_RE = re.compile(r"^\s*(```|~~~)")
_BULLET_RE = re.compile(r"^[-*]\s+(.*\S)\s*$")
_REF_RE = re.compile(r"\{([^{}]*)\}\s*$")
# A ref token that is not at the end of the bullet (the only place parse_examples reads it).
_REF_ANYWHERE_RE = re.compile(r"\{((?:q=|h=|p=|c\b)[^{}]*)\}")
_SECTION_INDEX = {name: i for i, name in enumerate(schema.BODY_SECTIONS)}


def is_front_matter_fence(line: str) -> bool:
    """A front-matter fence is ``---`` at column 0. Indented ``---`` lines belong to
    YAML block scalars (a ``todo: - |`` note), so they must not close the block."""
    return line.rstrip() == "---"


class ContentError(Exception):
    def __init__(self, message: str, problems: list["Problem"] | None = None) -> None:
        super().__init__(message)
        self.problems = problems or []


@dataclass
class Problem:
    level: str
    code: str
    path: Path | None
    message: str
    line: int | None = None

    def __str__(self) -> str:
        where = str(self.path) if self.path else "-"
        if self.line:
            where += f":{self.line}"
        return f"{self.level.upper()} {self.code} {where} {self.message}"


def _one_line(message: str) -> str:
    return " ".join(message.split())


def error(code: str, path: Path | None, message: str, line: int | None = None) -> Problem:
    return Problem("error", code, path, _one_line(message), line)


def warning(code: str, path: Path | None, message: str, line: int | None = None) -> Problem:
    return Problem("warning", code, path, _one_line(message), line)


@dataclass
class ConceptDoc:
    model: schema.Concept
    path: Path
    domain: str
    front_matter: dict
    body: str
    sections: dict[str, str]
    definition_ar: str | None
    definition_en: str | None
    examples: list[schema.Example]
    translit: str
    body_line: int = 1
    section_lines: dict[str, int] = field(default_factory=dict)

    @property
    def id(self) -> str:
        return self.model.id


@dataclass
class Site:
    root: Path
    domains: list[str]
    concepts: dict[str, ConceptDoc]
    tables: dict[str, schema.Table]
    lists: dict[str, schema.ListData]
    paths: dict[str, schema.LearningPath]
    glossary: schema.Glossary
    sources: schema.Bibliography
    children: dict[str, list[str]]
    problems: list[Problem]
    _glossary_index: dict[str, schema.GlossaryEntry] = field(default_factory=dict, repr=False)
    _reverse_related: dict[str, list[str]] = field(default_factory=dict, repr=False)

    def errors(self) -> list[Problem]:
        return [p for p in self.problems if p.level == "error"]

    def warnings(self) -> list[Problem]:
        return [p for p in self.problems if p.level == "warning"]

    def spine(self, cid: str) -> list[str]:
        chain: list[str] = []
        seen: set[str] = set()
        cur: str | None = cid
        while cur is not None and cur in self.concepts and cur not in seen:
            seen.add(cur)
            chain.append(cur)
            parents = self.concepts[cur].model.parents
            cur = parents[0] if parents else None
        chain.reverse()
        return chain

    def domain_of(self, cid: str) -> str:
        chain = self.spine(cid)
        return chain[0] if chain else cid

    def chapter_of(self, cid: str) -> str | None:
        chain = self.spine(cid)
        return chain[1] if len(chain) > 1 else None

    def depth(self, cid: str) -> int:
        return max(len(self.spine(cid)) - 1, 0)

    def siblings(self, cid: str) -> list[str]:
        """Children of the spine parent (parents[0]) other than ``cid`` whose own
        spine is that parent too; "also under" children live elsewhere, so
        prev/next built from this list stays symmetric."""
        doc = self.concepts.get(cid)
        if doc is None or not doc.model.parents:
            return []
        parent = doc.model.parents[0]
        return [
            c for c in self.children.get(parent, [])
            if c != cid and self.concepts[c].model.parents and self.concepts[c].model.parents[0] == parent
        ]

    def neighbourhood(self, cid: str) -> dict[str, list[str]]:
        doc = self.concepts.get(cid)
        if doc is None:
            return {"parents": [], "children": [], "siblings": [], "related": []}
        related = [r for r in doc.model.related if r in self.concepts]
        for other in self._reverse_related.get(cid, []):
            if other not in related and other != cid:
                related.append(other)
        return {
            "parents": [p for p in doc.model.parents if p in self.concepts],
            "children": list(self.children.get(cid, [])),
            "siblings": self.siblings(cid),
            "related": related,
        }

    def glossary_for(self, ar: str) -> schema.GlossaryEntry | None:
        """Lookup by diacritic-free skeleton; the leading article is optional on either side."""
        skeleton = schema.strip_diacritics(ar).strip()
        hit = self._glossary_index.get(skeleton)
        if hit is None and skeleton.startswith("ال"):
            hit = self._glossary_index.get(skeleton[2:])
        if hit is None and not skeleton.startswith("ال"):
            hit = self._glossary_index.get("ال" + skeleton)
        return hit

    def glossary_entries_for(self, doc: "ConceptDoc") -> list[schema.GlossaryEntry]:
        """The glossary entries that claim this concept: by term_ar skeleton or by ``concept:`` link."""
        entries: list[schema.GlossaryEntry] = []
        by_term = self.glossary_for(doc.model.term_ar)
        if by_term is not None:
            entries.append(by_term)
        for t in self.glossary.terms:
            if t.concept == doc.model.id and t not in entries:
                entries.append(t)
        return entries


# --------------------------------------------------------------------------- #
# Parsing
# --------------------------------------------------------------------------- #


def _split_front_matter(text: str) -> tuple[str, str, int]:
    """Return (yaml_text, body, body_first_line). Raises ContentError."""
    text = text.lstrip("\ufeff")
    lines = text.split("\n")
    if not lines or not is_front_matter_fence(lines[0]):
        raise ContentError("file must start with a '---' front matter line")
    for i in range(1, len(lines)):
        if is_front_matter_fence(lines[i]):
            return "\n".join(lines[1:i]), "\n".join(lines[i + 1:]), i + 2
    raise ContentError("front matter is not closed by a second '---' line")


def parse_front_matter(text: str) -> tuple[dict, str]:
    fm_text, body, _ = _split_front_matter(text)
    try:
        data = yaml.safe_load(fm_text) if fm_text.strip() else {}
    except yaml.YAMLError as exc:
        raise ContentError(f"front matter is not valid YAML: {exc}") from exc
    if data is None:
        data = {}
    if not isinstance(data, dict):
        raise ContentError("front matter must be a YAML mapping")
    return data, body


def canonical_heading(raw: str) -> str | None:
    text = raw.strip().rstrip(":").strip()
    folded = text.casefold()
    for name in schema.BODY_SECTIONS:
        if folded == name.casefold():
            return name
    return schema.SECTION_ALIASES.get(folded)


def _parse_sections_with_lines(body: str) -> tuple[dict[str, str], dict[str, int], dict[str, int], list[Problem]]:
    """Return (sections, heading line per section, leading blank lines stripped per section, problems)."""
    problems: list[Problem] = []
    collected: dict[str, list[str]] = {}
    starts: dict[str, int] = {}
    current: str | None = None
    skip_current = False
    last_index = -1
    in_fence = False
    preamble: list[str] = []

    for lineno, line in enumerate(body.split("\n"), 1):
        if _FENCE_RE.match(line):
            in_fence = not in_fence
        if not in_fence:
            h2 = _H2_RE.match(line)
            if h2:
                name = canonical_heading(h2.group(1))
                if name is None:
                    problems.append(error("body.heading", None, f"unknown heading '## {h2.group(1)}'", lineno))
                    current, skip_current = None, True
                    continue
                index = _SECTION_INDEX[name]
                if name in collected:
                    problems.append(error("body.heading", None, f"duplicate heading '## {name}'", lineno))
                    current, skip_current = None, True
                    continue
                if index < last_index:
                    expected = " → ".join(schema.BODY_SECTIONS)
                    problems.append(error("body.heading", None, f"'## {name}' is out of order; order is {expected}", lineno))
                last_index = max(last_index, index)
                collected[name] = []
                starts[name] = lineno
                current, skip_current = name, False
                continue
            if _H1_RE.match(line) and line.startswith("#"):
                problems.append(error("body.heading", None, "H1 headings are not allowed; use the H2 section set", lineno))
                continue
        if current is not None:
            collected[current].append(line)
        elif not skip_current and line.strip():
            preamble.append(line)

    if preamble:
        problems.append(warning("body.text", None, "text before the first '## ' heading is ignored", 1))

    raw = {name: "\n".join(collected[name]) for name in schema.BODY_SECTIONS if name in collected}
    sections = {name: text.strip("\n") for name, text in raw.items()}
    leads = {name: len(text) - len(text.lstrip("\n")) for name, text in raw.items()}
    return sections, starts, leads, problems


def parse_sections(body: str) -> tuple[dict[str, str], list[Problem]]:
    sections, _, _, problems = _parse_sections_with_lines(body)
    return sections, problems


def _split_example(text: str) -> tuple[str, str, Problem | None]:
    cuts = [m.start() for m in re.finditer(EM_DASH_SEP, text)]
    if cuts:
        # An em dash may also punctuate the Arabic side, so cut at the script
        # boundary: Arabic-only on the left, no Arabic on the right. First dash otherwise.
        for pos in cuts:
            left, right = text[:pos], text[pos + len(EM_DASH_SEP):]
            if schema.has_arabic(left) and not schema.has_latin(left) and not schema.has_arabic(right):
                return left.strip(), right.strip(), None
        return text[: cuts[0]].strip(), text[cuts[0] + len(EM_DASH_SEP):].strip(), None
    for m in re.finditer(re.escape(HYPHEN_SEP), text):
        left, right = text[: m.start()], text[m.end():]
        if schema.has_arabic(left) and not schema.has_latin(left) and schema.has_latin(right):
            return left.strip(), right.strip(), warning("body.examples", None, "example uses ' - '; the separator is an em dash ' — '")
    return text, "", error("body.examples", None, "example lacks the ' — ' separator between Arabic and English")


def parse_examples(md: str) -> tuple[list[schema.Example], list[Problem]]:
    examples: list[schema.Example] = []
    problems: list[Problem] = []
    for lineno, line in enumerate(md.split("\n"), 1):
        if not line.strip():
            continue
        if line[0] in " \t":
            note = line.strip().lstrip("-*").strip()
            if examples and note:
                prev = examples[-1]
                examples[-1] = prev.model_copy(update={"note": f"{prev.note} {note}".strip() if prev.note else note})
            else:
                problems.append(warning("body.examples", None, "indented line without a preceding example", lineno))
            continue
        m = _BULLET_RE.match(line)
        if not m:
            problems.append(warning("body.examples", None, "line is not an example bullet ('- AR — EN {ref}')", lineno))
            continue
        text = m.group(1)
        ref: str | None = None
        rm = _REF_RE.search(text)
        if rm:
            ref = rm.group(1).strip()
            text = text[: rm.start()].rstrip()
        else:
            inner = _REF_ANYWHERE_RE.search(text)
            if inner:
                ref = inner.group(1).strip()
                text = (text[: inner.start()].rstrip() + " " + text[inner.end():].lstrip()).strip()
                problems.append(warning("body.examples", None, f"ref token {{{ref}}} must end the line; it was moved out of the English text", lineno))
        ar, en, prob = _split_example(text)
        if prob is not None:
            prob.line = lineno
            problems.append(prob)
            if prob.level == "error":
                continue
        try:
            examples.append(schema.Example(ar=ar, en=en, ref=ref))
        except ValidationError as exc:
            problems.append(error("body.examples", None, _format_validation(exc), lineno))
    return examples, problems


def _format_validation(exc: ValidationError) -> str:
    parts = []
    for err in exc.errors():
        loc = ".".join(str(x) for x in err.get("loc", ()))
        msg = err.get("msg", "")
        parts.append(f"{loc}: {msg}" if loc else msg)
    return "; ".join(parts)


def _parse_definition(md: str) -> tuple[str | None, str | None]:
    """First non-empty line with Arabic → definition_ar; the next line with Latin
    letters → definition_en (lint reports Arabic mixed into it)."""
    lines = [ln.strip() for ln in md.split("\n") if ln.strip()]
    definition_ar = definition_en = None
    for ln in lines:
        if definition_ar is None:
            if schema.has_arabic(ln):
                definition_ar = ln
                continue
            if schema.has_latin(ln):
                definition_en = ln
                break
        elif schema.has_latin(ln):
            definition_en = ln
            break
    return definition_ar, definition_en


def _read_text(path: Path) -> str:
    raw = path.read_bytes()
    text = raw.decode("utf-8")
    if text.startswith("\ufeff"):
        text = text[1:]
    return text.replace("\r\n", "\n").replace("\r", "\n")


def load_concept(path: Path, root: Path) -> tuple[ConceptDoc | None, list[Problem]]:
    problems: list[Problem] = []
    try:
        text = _read_text(path)
    except UnicodeDecodeError as exc:
        return None, [error("text.encoding", path, f"not valid UTF-8: {exc}")]
    try:
        fm_text, body, body_line = _split_front_matter(text)
        front_matter, _ = parse_front_matter(text)
    except ContentError as exc:
        return None, [error("schema", path, str(exc), 1)]

    try:
        model = schema.Concept.model_validate(front_matter)
    except ValidationError as exc:
        for err in exc.errors():
            loc = ".".join(str(x) for x in err.get("loc", ()))
            msg = err.get("msg", "")
            problems.append(error("schema", path, f"{loc}: {msg}" if loc else msg, 1))
        return None, problems

    sections, starts, leads, section_problems = _parse_sections_with_lines(body)
    for p in section_problems:
        p.path = path
        p.line = (p.line or 1) + body_line - 1
        problems.append(p)

    is_stub = model.status is schema.Status.stub
    for name, content in sections.items():
        if not content.strip() and not is_stub:
            problems.append(error("body.empty", path, f"'## {name}' is empty", starts[name] + body_line - 1))

    examples: list[schema.Example] = []
    if "Examples" in sections:
        examples, ex_problems = parse_examples(sections["Examples"])
        # Heading line + blank lines stripped from the top of the section; the
        # parser numbers from the first kept line.
        offset = starts["Examples"] + leads["Examples"] + body_line - 1
        for p in ex_problems:
            p.path = path
            p.line = (p.line or 0) + offset
            problems.append(p)

    definition_ar = definition_en = None
    if "Definition" in sections:
        definition_ar, definition_en = _parse_definition(sections["Definition"])
    if not is_stub:
        line = starts.get("Definition", 1) + body_line - 1
        if definition_ar is None:
            problems.append(warning("body.definition", path, "Definition lacks an Arabic first line", line))
        if definition_en is None:
            problems.append(warning("body.definition", path, "Definition lacks an English line after the Arabic one", line))

    try:
        rel = path.relative_to(root / "content")
        domain = rel.parts[0] if len(rel.parts) > 1 else ""
    except ValueError:
        domain = ""

    doc = ConceptDoc(
        model=model,
        path=path,
        domain=domain,
        front_matter=front_matter,
        body=body,
        sections=sections,
        definition_ar=definition_ar,
        definition_en=definition_en,
        examples=examples,
        translit=model.translit or translit.transliterate(model.term_ar),
        body_line=body_line,
        section_lines={k: v + body_line - 1 for k, v in starts.items()},
    )
    return doc, problems


# --------------------------------------------------------------------------- #
# Data files
# --------------------------------------------------------------------------- #


def _load_yaml(path: Path) -> tuple[Any, Problem | None]:
    try:
        data = yaml.safe_load(_read_text(path))
    except UnicodeDecodeError as exc:
        return None, error("text.encoding", path, f"not valid UTF-8: {exc}")
    except yaml.YAMLError as exc:
        return None, error("schema", path, f"invalid YAML: {exc}", 1)
    return data, None


def load_data_file(path: Path, model: type[schema.StrictModel]) -> tuple[Any, list[Problem]]:
    data, prob = _load_yaml(path)
    if prob is not None:
        return None, [prob]
    if not isinstance(data, dict):
        return None, [error("schema", path, "top level must be a mapping", 1)]
    try:
        return model.model_validate(data), []
    except ValidationError as exc:
        return None, [error("schema", path, _format_validation(exc), 1)]


def concept_files(root: Path) -> list[Path]:
    content = root / "content"
    if not content.is_dir():
        return []
    files = []
    for p in content.rglob("*.md"):
        rel = p.relative_to(content)
        if any(part.startswith("_") for part in rel.parts):
            continue
        files.append(p)
    return sorted(files, key=lambda p: p.as_posix())


def data_files(root: Path, folder: str) -> list[Path]:
    d = root / "data" / folder
    if not d.is_dir():
        return []
    return sorted(d.glob("*.yaml"), key=lambda p: p.as_posix())


# --------------------------------------------------------------------------- #
# Site assembly
# --------------------------------------------------------------------------- #


def _term_sort_key(doc: ConceptDoc) -> tuple[str, str]:
    # Article stripped and hamza folded, so الاسم sorts under س like a dictionary, not under ا.
    return (normalise.key(doc.model.term_ar), doc.model.id)


def _find_cycles(concepts: dict[str, ConceptDoc]) -> list[list[str]]:
    """Cycles over parent edges, each reported once as [a, b, ..., a]."""
    colour: dict[str, int] = {}
    cycles: list[list[str]] = []
    seen_cycles: set[frozenset[str]] = set()
    for start in sorted(concepts):
        if colour.get(start):
            continue
        stack: list[tuple[str, int]] = [(start, 0)]
        path: list[str] = []
        colour[start] = 1
        path.append(start)
        while stack:
            node, idx = stack[-1]
            parents = [p for p in concepts[node].model.parents if p in concepts]
            if idx < len(parents):
                stack[-1] = (node, idx + 1)
                nxt = parents[idx]
                c = colour.get(nxt, 0)
                if c == 0:
                    colour[nxt] = 1
                    path.append(nxt)
                    stack.append((nxt, 0))
                elif c == 1:
                    cyc = path[path.index(nxt):] + [nxt]
                    key = frozenset(cyc)
                    if key not in seen_cycles:
                        seen_cycles.add(key)
                        cycles.append(cyc)
            else:
                colour[node] = 2
                stack.pop()
                path.pop()
    return cycles


def load_site(root: Path, *, strict: bool = False) -> Site:
    root = Path(root)
    problems: list[Problem] = []
    concepts: dict[str, ConceptDoc] = {}

    domains_path = root / "content" / "_domains.yaml"
    domains: list[str] = []
    if domains_path.is_file():
        dom_model, probs = load_data_file(domains_path, schema.Domains)
        problems.extend(probs)
        if dom_model is not None:
            domains = list(dom_model.domains)
    else:
        problems.append(error("graph.domains", domains_path, "content/_domains.yaml is missing"))

    for path in concept_files(root):
        doc, probs = load_concept(path, root)
        problems.extend(probs)
        if doc is None:
            continue
        if doc.id in concepts:
            problems.append(error("graph.duplicate", path, f"duplicate id {doc.id!r}; first defined in {concepts[doc.id].path.name}", 1))
            continue
        if path.stem != doc.id:
            problems.append(error("file.name", path, f"file name {path.stem!r} does not match id {doc.id!r}", 1))
        concepts[doc.id] = doc

    tables: dict[str, schema.Table] = {}
    for path in data_files(root, "tables"):
        model, probs = load_data_file(path, schema.Table)
        problems.extend(probs)
        if model is not None:
            if model.id != path.stem:
                problems.append(error("data.table", path, f"table id {model.id!r} does not match file name {path.stem!r}", 1))
            tables[model.id] = model

    lists: dict[str, schema.ListData] = {}
    for path in data_files(root, "lists"):
        model, probs = load_data_file(path, schema.ListData)
        problems.extend(probs)
        if model is not None:
            if model.id != path.stem:
                problems.append(error("data.list", path, f"list id {model.id!r} does not match file name {path.stem!r}", 1))
            lists[model.id] = model

    paths: dict[str, schema.LearningPath] = {}
    for path in data_files(root, "paths"):
        model, probs = load_data_file(path, schema.LearningPath)
        problems.extend(probs)
        if model is not None:
            if model.id != path.stem:
                problems.append(error("data.path", path, f"path id {model.id!r} does not match file name {path.stem!r}", 1))
            paths[model.id] = model

    glossary_path = root / "data" / "glossary.yaml"
    glossary = schema.Glossary(terms=[])
    if glossary_path.is_file():
        model, probs = load_data_file(glossary_path, schema.Glossary)
        problems.extend(probs)
        if model is not None:
            glossary = model
    else:
        problems.append(error("schema", glossary_path, "data/glossary.yaml is missing"))

    sources_path = root / "data" / "sources.yaml"
    sources = schema.Bibliography(sources={})
    if sources_path.is_file():
        model, probs = load_data_file(sources_path, schema.Bibliography)
        problems.extend(probs)
        if model is not None:
            sources = model
    else:
        problems.append(error("schema", sources_path, "data/sources.yaml is missing"))

    problems.extend(_check_graph(concepts, domains))
    children = _build_children(concepts, problems)
    problems.extend(_check_data_refs(concepts, tables, lists, paths, glossary, root))

    site = Site(
        root=root,
        domains=domains,
        concepts=concepts,
        tables=tables,
        lists=lists,
        paths=paths,
        glossary=glossary,
        sources=sources,
        children=children,
        problems=problems,
    )
    site._glossary_index = {schema.strip_diacritics(t.ar): t for t in glossary.terms}
    reverse: dict[str, list[str]] = {}
    for cid in sorted(concepts):
        for r in concepts[cid].model.related:
            reverse.setdefault(r, []).append(cid)
    site._reverse_related = reverse

    if strict and site.errors():
        raise ContentError(f"{len(site.errors())} content error(s)", site.errors())
    return site


def _check_graph(concepts: dict[str, ConceptDoc], domains: list[str]) -> list[Problem]:
    problems: list[Problem] = []
    missing_parent: set[str] = set()

    for cid in sorted(concepts):
        doc = concepts[cid]
        for p in doc.model.parents:
            if p not in concepts:
                missing_parent.add(cid)
                problems.append(error("graph.parent", doc.path, f"parent {p!r} does not exist", 1))
        for r in doc.model.related:
            if r not in concepts:
                problems.append(error("graph.related", doc.path, f"related id {r!r} does not exist", 1))

    for cyc in _find_cycles(concepts):
        problems.append(error("graph.cycle", concepts[cyc[0]].path, "parent cycle: " + " → ".join(cyc), 1))

    # An alias becomes a redirect page at n/<alias>/, so it must not be a live id
    # (the redirect would clobber a concept page) nor be claimed twice.
    alias_owner: dict[str, str] = {}
    for cid in sorted(concepts):
        doc = concepts[cid]
        for alias in doc.model.aliases:
            if alias in concepts:
                problems.append(error("graph.alias", doc.path, f"alias {alias!r} is also a live concept id", 1))
            elif alias in alias_owner:
                problems.append(error("graph.alias", doc.path, f"alias {alias!r} is already claimed by {alias_owner[alias]!r}", 1))
            else:
                alias_owner[alias] = cid

    domain_ids = sorted(cid for cid, d in concepts.items() if d.model.kind is schema.Kind.domain)
    for cid in domain_ids:
        if cid not in domains:
            problems.append(error("graph.domains", concepts[cid].path, f"domain {cid!r} is not listed in content/_domains.yaml", 1))
    for d in domains:
        if d not in concepts:
            problems.append(error("graph.domains", None, f"_domains.yaml lists {d!r} but no concept file defines it"))
        elif concepts[d].model.kind is not schema.Kind.domain:
            problems.append(error("graph.domains", concepts[d].path, f"{d!r} is listed as a domain but has kind {concepts[d].model.kind.value!r}", 1))

    children_edges: dict[str, list[str]] = {}
    for cid, doc in concepts.items():
        for p in doc.model.parents:
            children_edges.setdefault(p, []).append(cid)
    reached: set[str] = set()
    queue = deque(d for d in domain_ids)
    reached.update(queue)
    while queue:
        node = queue.popleft()
        for child in children_edges.get(node, []):
            if child not in reached:
                reached.add(child)
                queue.append(child)
    for cid in sorted(concepts):
        if cid not in reached and cid not in missing_parent and concepts[cid].model.kind is not schema.Kind.domain:
            problems.append(error("graph.unreachable", concepts[cid].path, f"{cid!r} is not reachable from any domain root", 1))

    for cid in sorted(concepts):
        doc = concepts[cid]
        if doc.domain and doc.domain in concepts and doc.model.parents:
            spine_root = _spine_root(concepts, cid)
            if spine_root in domains and spine_root != doc.domain:
                problems.append(warning("file.domain", doc.path, f"file is under content/{doc.domain}/ but its spine leads to {spine_root!r}", 1))
    return problems


def _spine_root(concepts: dict[str, ConceptDoc], cid: str) -> str:
    seen: set[str] = set()
    cur = cid
    while cur in concepts and cur not in seen:
        seen.add(cur)
        parents = concepts[cur].model.parents
        if not parents or parents[0] not in concepts:
            return cur
        cur = parents[0]
    return cur


def _build_children(concepts: dict[str, ConceptDoc], problems: list[Problem]) -> dict[str, list[str]]:
    actual: dict[str, set[str]] = {cid: set() for cid in concepts}
    for cid, doc in concepts.items():
        for p in doc.model.parents:
            if p in actual:
                actual[p].add(cid)

    children: dict[str, list[str]] = {}
    for cid in sorted(concepts):
        doc = concepts[cid]
        kids = actual[cid]
        ordered: list[str] = []
        for x in doc.model.children_order:
            if x in kids:
                ordered.append(x)
            elif x in concepts:
                problems.append(error("graph.children_order", doc.path, f"children_order lists {x!r}, whose parents do not include {cid!r}", 1))
            else:
                problems.append(error("graph.children_order", doc.path, f"children_order lists unknown id {x!r}", 1))
        extras = sorted((k for k in kids if k not in ordered), key=lambda k: _term_sort_key(concepts[k]))
        if extras:
            problems.append(warning("graph.children_order", doc.path, "children missing from children_order (appended by term_ar): " + ", ".join(extras), 1))
        children[cid] = ordered + extras
    return children


def _check_data_refs(
    concepts: dict[str, ConceptDoc],
    tables: dict[str, schema.Table],
    lists: dict[str, schema.ListData],
    paths: dict[str, schema.LearningPath],
    glossary: schema.Glossary,
    root: Path,
) -> list[Problem]:
    problems: list[Problem] = []
    for cid in sorted(concepts):
        doc = concepts[cid]
        if doc.model.table and doc.model.table not in tables:
            problems.append(error("data.table", doc.path, f"table {doc.model.table!r} has no data/tables/{doc.model.table}.yaml", 1))
        if doc.model.list_ref and doc.model.list_ref not in lists:
            problems.append(error("data.list", doc.path, f"list {doc.model.list_ref!r} has no data/lists/{doc.model.list_ref}.yaml", 1))
    for tid in sorted(tables):
        for i, row in enumerate(tables[tid].rows, 1):
            if row.concept and row.concept not in concepts:
                problems.append(warning("data.concept", root / "data" / "tables" / f"{tid}.yaml", f"row {i} points at unknown concept {row.concept!r}"))
    for lid in sorted(lists):
        for i, item in enumerate(lists[lid].items, 1):
            if item.concept and item.concept not in concepts:
                problems.append(warning("data.concept", root / "data" / "lists" / f"{lid}.yaml", f"item {i} points at unknown concept {item.concept!r}"))
    for pid in sorted(paths):
        for i, step in enumerate(paths[pid].steps, 1):
            if step.concept not in concepts:
                problems.append(error("data.path", root / "data" / "paths" / f"{pid}.yaml", f"step {i} points at unknown concept {step.concept!r}"))
    for term in glossary.terms:
        if term.concept and term.concept not in concepts:
            problems.append(warning("data.concept", root / "data" / "glossary.yaml", f"glossary term {term.ar!r} points at unknown concept {term.concept!r}"))
    return problems


def relative_path(path: Path | None, root: Path) -> str:
    """Repo-relative, forward-slash path for messages (root is the Arabic/ folder)."""
    if path is None:
        return "-"
    base = root.parent
    try:
        return Path(path).resolve().relative_to(base.resolve()).as_posix()
    except ValueError:
        return Path(path).as_posix()
