"""Scaffold one concept file.

    python -I -X utf8 Arabic/tools/new.py --parent ism --ar "الاِسْمُ المَقْصُور" --en "Shortened noun" --kind concept

The id is derived from the Arabic term (``translit.slugify``) unless ``--id``
is given. The file lands next to the parent's file unless ``--dir`` names a
folder under content/. The parent's front-matter ``children_order`` is extended
when it is a one-line flow list, or inserted when absent; a block-style list
gets a reminder instead.
"""

from __future__ import annotations

import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import argparse
import re
import unicodedata
from pathlib import Path

import yaml

import content
import schema
import translit

HERE = Path(__file__).resolve().parent
DEFAULT_ROOT = HERE.parent
CHILDREN_ORDER_RE = re.compile(r"^(children_order:\s*)\[(.*)\][ \t]*$", re.MULTILINE)
CHILDREN_ORDER_KEY_RE = re.compile(r"^children_order:", re.MULTILINE)
PARENTS_FLOW_RE = re.compile(r"^parents:\s*\[.*\][ \t]*$", re.MULTILINE)
REQUIRED_BLOCKS = {
    schema.Kind.procedure: "steps",
    schema.Kind.minimal_pair: "minimal_pairs",
    schema.Kind.mnemonic: "mnemonics",
}


def build_front_matter(cid: str, ar: str, en: str, kind: str, parent: str, status: str) -> dict:
    fm: dict = {
        "id": cid,
        "term_ar": unicodedata.normalize("NFC", ar.strip()),
        "term_en": en.strip(),
        "kind": kind,
        "parents": [parent],
        "facets": {},
        "level": 1,
        "status": status,
        "sources": [],
    }
    if kind == schema.Kind.table.value:
        fm["table"] = cid
    if kind == schema.Kind.list.value:
        fm["list"] = cid
    return fm


def render(fm: dict) -> str:
    dumped = yaml.safe_dump(fm, allow_unicode=True, sort_keys=False, default_flow_style=None, width=1000)
    return f"---\n{dumped}---\n## Definition\n"


def add_to_children_order(parent_path: Path, cid: str) -> bool:
    """Extend the parent's front-matter ``children_order``; the body is never touched.

    A one-line flow list is extended in place; a missing key is inserted after a
    one-line ``parents:`` (or appended to the block); a block-style list is left
    to the author. The result is re-validated before anything is written.
    """
    text = parent_path.read_bytes().decode("utf-8")
    try:
        fm_text, body, _ = content._split_front_matter(text)
    except content.ContentError:
        return False
    m = CHILDREN_ORDER_RE.search(fm_text)
    if m:
        items = [x.strip() for x in m.group(2).split(",") if x.strip()]
        if cid in items:
            return True
        items.append(cid)
        new_fm = fm_text[: m.start()] + f"{m.group(1)}[{', '.join(items)}]" + fm_text[m.end():]
    elif CHILDREN_ORDER_KEY_RE.search(fm_text):
        return False
    else:
        line = f"children_order: [{cid}]"
        pm = PARENTS_FLOW_RE.search(fm_text)
        new_fm = fm_text[: pm.end()] + "\n" + line + fm_text[pm.end():] if pm else fm_text.rstrip("\n") + "\n" + line
    try:
        schema.Concept.model_validate(yaml.safe_load(new_fm))
    except Exception:
        return False
    parent_path.write_text(f"---\n{new_fm}\n---\n{body}", encoding="utf-8", newline="\n")
    return True


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Scaffold a concept file")
    ap.add_argument("--parent", required=True, help="id of the spine parent")
    ap.add_argument("--ar", required=True, help="fully vocalised Arabic term")
    ap.add_argument("--en", required=True, help="English gloss (must agree with data/glossary.yaml)")
    ap.add_argument("--kind", required=True, choices=[k.value for k in schema.Kind])
    ap.add_argument("--id", dest="cid", default=None, help="override the derived slug")
    ap.add_argument("--dir", default=None, help="folder under content/ (default: the parent's folder)")
    ap.add_argument("--status", default="stub", choices=[s.value for s in schema.Status])
    ap.add_argument("--root", type=Path, default=DEFAULT_ROOT, help="the Arabic/ folder")
    args = ap.parse_args(argv)

    root = args.root.resolve()
    site = content.load_site(root)
    parent = site.concepts.get(args.parent)
    if parent is None:
        print(f"error: parent {args.parent!r} is not a known concept id", file=sys.stderr)
        return 2

    cid = args.cid or translit.slugify(args.ar)
    if not schema.SLUG_RE.match(cid or ""):
        print(f"error: derived id {cid!r} is not a valid slug; pass --id", file=sys.stderr)
        return 2
    if cid in site.concepts:
        print(f"error: id {cid!r} already exists at {site.concepts[cid].path}", file=sys.stderr)
        return 1

    folder = (root / "content" / args.dir) if args.dir else parent.path.parent
    target = folder / f"{cid}.md"
    if target.exists():
        print(f"error: {target} already exists; refusing to overwrite", file=sys.stderr)
        return 1

    fm = build_front_matter(cid, args.ar, args.en, args.kind, parent.id, args.status)
    try:
        schema.Concept.model_validate(fm)
    except Exception as exc:  # the scaffold must at least be schema-valid when it can be
        kind = schema.Kind(args.kind)
        if kind not in REQUIRED_BLOCKS:
            print(f"error: scaffold would not validate: {exc}", file=sys.stderr)
            return 1

    folder.mkdir(parents=True, exist_ok=True)
    target.write_text(render(fm), encoding="utf-8", newline="\n")
    print(f"created {content.relative_path(target, root)}")

    if add_to_children_order(parent.path, cid):
        print(f"added {cid!r} to children_order in {content.relative_path(parent.path, root)}")
    else:
        print(f"reminder: add {cid!r} to children_order in {content.relative_path(parent.path, root)} (not a one-line flow list)")

    kind = schema.Kind(args.kind)
    if args.status != schema.Status.stub.value:
        print(f"reminder: status {args.status} needs '## Definition' filled (Arabic line, then English line) before check.py passes; only stubs may leave it empty")
    if kind in REQUIRED_BLOCKS:
        print(f"reminder: kind {kind.value} requires a `{REQUIRED_BLOCKS[kind]}:` block in the front matter before check.py passes")
    if kind is schema.Kind.table:
        print(f"reminder: create data/tables/{cid}.yaml")
    if kind is schema.Kind.list:
        print(f"reminder: create data/lists/{cid}.yaml")
    print(f"next: python -I -X utf8 {content.relative_path(HERE / 'check.py', root)} --file {content.relative_path(target, root)}")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    raise SystemExit(main())
