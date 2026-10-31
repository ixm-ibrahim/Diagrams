"""Pre-commit gate: schema, graph, Arabic/English lint, data refs, source refs.

    python -I -X utf8 Arabic/tools/check.py --all [--fix] [--json] [--built]
    python -I -X utf8 Arabic/tools/check.py --changed
    python -I -X utf8 Arabic/tools/check.py --file PATH [PATH ...]

Problems print as ``LEVEL code path:line message`` sorted by file; exit 1 on
any error. ``--root`` points at a different Arabic/ folder (used by tests).
"""

from __future__ import annotations

import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import argparse
import json
import re
import subprocess
import time
from pathlib import Path

import arabic_lint
import content
import schema
from content import Problem, error, warning

HERE = Path(__file__).resolve().parent
DEFAULT_ROOT = HERE.parent
DEFAULT_BUILD = DEFAULT_ROOT.parent / "docs" / "Arabic" / "map"
LINT_SUFFIXES = {".md", ".yaml", ".yml"}
LINK_RE = re.compile(r"""(?:href|src)\s*=\s*["']([^"']+)["']""")
EXTERNAL_RE = re.compile(r"^(?:[a-z][a-z0-9+.-]*:|//|#)", re.IGNORECASE)
LEVEL_ORDER = {"error": 0, "warning": 1}


def changed_files(root: Path) -> list[Path]:
    repo = root.parent
    names: set[str] = set()
    for cmd in (
        ["git", "-C", str(repo), "diff", "--name-only", "HEAD"],
        ["git", "-C", str(repo), "ls-files", "--others", "--exclude-standard", "--", root.name],
    ):
        try:
            out = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", check=False).stdout
        except OSError:
            continue
        names.update(ln.strip() for ln in out.splitlines() if ln.strip())
    files = []
    for name in sorted(names):
        p = (repo / name).resolve()
        if p.suffix.lower() in LINT_SUFFIXES and p.is_file() and (_is_under(p, root / "content") or _is_under(p, root / "data")):
            files.append(p)
    return files


def _is_under(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False


def _data_targets(root: Path) -> list[tuple[Path, type[schema.StrictModel] | None]]:
    targets: list[tuple[Path, type[schema.StrictModel] | None]] = []
    for folder, model in (("tables", schema.Table), ("lists", schema.ListData), ("paths", schema.LearningPath)):
        targets += [(p, model) for p in content.data_files(root, folder)]
    for name, model in (("glossary.yaml", schema.Glossary), ("sources.yaml", schema.Bibliography)):
        p = root / "data" / name
        if p.is_file():
            targets.append((p, model))
    domains = root / "content" / "_domains.yaml"
    if domains.is_file():
        targets.append((domains, schema.Domains))
    return targets


def apply_fixes(files: list[Path]) -> list[str]:
    notes = []
    for path in files:
        try:
            text = path.read_bytes().decode("utf-8")
        except UnicodeDecodeError:
            continue
        new, applied = arabic_lint.fix_text(text, path)
        if new != text:
            path.write_text(new, encoding="utf-8", newline="\n")
            notes.append(f"fixed {path.as_posix()}: {', '.join(applied)}")
    return notes


def source_problems(site: content.Site) -> list[Problem]:
    known_refs = set(site.sources.sources)
    turath_ids = {e.turath_id for e in site.sources.sources.values() if e.turath_id}
    problems: list[Problem] = []

    def check(sources, path: Path) -> None:
        for s in sources:
            if isinstance(s, schema.RefSource):
                if s.ref not in known_refs:
                    problems.append(error("source.ref", path, f"source ref {s.ref!r} is not a key in data/sources.yaml", 1))
            elif isinstance(s, schema.TurathSource) and s.book_id not in turath_ids:
                problems.append(warning("source.turath", path, f"Turath book {s.book_id} has no entry in data/sources.yaml (add one with turath_id: {s.book_id})", 1))

    for cid in sorted(site.concepts):
        doc = site.concepts[cid]
        check(doc.model.sources, doc.path)
        for k in doc.model.khilaf:
            check([p.source for p in k.positions if p.source is not None], doc.path)
    for tid in sorted(site.tables):
        check(site.tables[tid].sources, site.root / "data" / "tables" / f"{tid}.yaml")
    for lid in sorted(site.lists):
        check(site.lists[lid].sources, site.root / "data" / "lists" / f"{lid}.yaml")
    return problems


def built_problems(build_dir: Path) -> list[Problem]:
    if not build_dir.is_dir():
        return [error("built.missing", build_dir, "build output folder does not exist; run build.py first")]
    problems: list[Problem] = []
    for html in sorted(build_dir.rglob("*.html"), key=lambda p: p.as_posix()):
        text = html.read_text(encoding="utf-8", errors="replace")
        for m in LINK_RE.finditer(text):
            href = m.group(1).strip()
            if not href or EXTERNAL_RE.match(href):
                continue
            if href.startswith("/"):
                problems.append(error("built.absolute", html, f"absolute link {href!r}; all links must be relative"))
                continue
            target = href.split("#", 1)[0].split("?", 1)[0]
            if not target:
                continue
            resolved = (html.parent / target).resolve()
            if target.endswith("/") or resolved.is_dir():
                resolved = resolved / "index.html"
            if not resolved.is_file():
                line = text.count("\n", 0, m.start()) + 1
                problems.append(error("built.link", html, f"link target {href!r} does not exist", line))
    return problems


def run(root: Path, selected: list[Path] | None, *, built: Path | None = None) -> tuple[list[Problem], int]:
    site = content.load_site(root)
    problems = list(site.problems)
    problems.extend(source_problems(site))

    concept_paths = content.concept_files(root)
    data_targets = _data_targets(root)
    all_paths = concept_paths + [p for p, _ in data_targets]
    wanted: set[Path] | None = None
    if selected is not None:
        wanted = {p.resolve() for p in selected}
        problems = [p for p in problems if p.path is None or Path(p.path).resolve() in wanted]

    by_path = {doc.path.resolve(): doc for doc in site.concepts.values()}
    checked = 0
    for path in all_paths:
        rp = path.resolve()
        if wanted is not None and rp not in wanted:
            continue
        checked += 1
        try:
            text = path.read_bytes().decode("utf-8")
        except UnicodeDecodeError:
            continue
        problems.extend(arabic_lint.lint_text(text, path))
        doc = by_path.get(rp)
        if doc is not None:
            problems.extend(arabic_lint.lint_concept(doc, site))
        elif path.suffix.lower() in (".yaml", ".yml"):
            _, data = arabic_lint.load_yaml_for_lint(path)
            if data is not None:
                problems.extend(arabic_lint.lint_data_file(path, data))

    if wanted is not None:
        for path in sorted(wanted):
            if not path.is_file():
                # A typo in --file must not pass silently through a pre-commit hook.
                problems.append(error("file.missing", path, "file does not exist"))
            elif path not in {p.resolve() for p in all_paths}:
                checked += 1
                text = path.read_bytes().decode("utf-8", errors="replace")
                problems.extend(arabic_lint.lint_text(text, path))
                if path.suffix.lower() == ".md":
                    problems.append(warning("file.unlisted", path, "file is not under content/ (or is in a '_' folder) and is not part of the site"))

    if built is not None:
        problems.extend(built_problems(built))
    return _dedupe(problems), checked


def _dedupe(problems: list[Problem]) -> list[Problem]:
    seen: set[tuple] = set()
    out: list[Problem] = []
    for p in problems:
        key = (p.level, p.code, str(p.path), p.line, p.message)
        if key not in seen:
            seen.add(key)
            out.append(p)
    return out


def sort_key(p: Problem, root: Path) -> tuple:
    return (content.relative_path(p.path, root) if p.path else "", p.line or 0, LEVEL_ORDER.get(p.level, 9), p.code, p.message)


def format_problem(p: Problem, root: Path) -> str:
    where = content.relative_path(p.path, root)
    if p.line:
        where += f":{p.line}"
    return f"{p.level.upper()} {p.code} {where} {p.message}"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Arabic Map content checks")
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--all", action="store_true", help="check every content and data file (default)")
    mode.add_argument("--changed", action="store_true", help="files changed or untracked under Arabic/ per git")
    mode.add_argument("--file", nargs="+", metavar="PATH", help="check only these files")
    ap.add_argument("--fix", action="store_true", help="apply the mechanical fixes before checking")
    ap.add_argument("--json", action="store_true", help="print problems as JSON")
    ap.add_argument("--built", action="store_true", help="also verify internal links in the build output")
    ap.add_argument("--root", type=Path, default=DEFAULT_ROOT, help="the Arabic/ folder")
    ap.add_argument("--build-dir", type=Path, default=None, help="build output folder (with --built)")
    args = ap.parse_args(argv)

    root = args.root.resolve()
    started = time.perf_counter()
    selected: list[Path] | None = None
    if args.changed:
        selected = changed_files(root)
    elif args.file:
        selected = [Path(f).resolve() for f in args.file]

    fix_notes: list[str] = []
    if args.fix:
        targets = selected if selected is not None else content.concept_files(root) + [p for p, _ in _data_targets(root)]
        fix_notes = apply_fixes(targets)

    build_dir = (args.build_dir or (DEFAULT_BUILD if root == DEFAULT_ROOT.resolve() else root.parent / "docs" / "Arabic" / "map")) if args.built else None
    problems, checked = run(root, selected, built=build_dir)
    problems.sort(key=lambda p: sort_key(p, root))
    n_err = sum(p.level == "error" for p in problems)
    n_warn = sum(p.level == "warning" for p in problems)
    elapsed = time.perf_counter() - started

    if args.json:
        payload = {
            "errors": n_err,
            "warnings": n_warn,
            "files": checked,
            "fixed": fix_notes,
            "problems": [
                {"level": p.level, "code": p.code, "path": content.relative_path(p.path, root) if p.path else None, "line": p.line, "message": p.message}
                for p in problems
            ],
        }
        print(json.dumps(payload, ensure_ascii=False, indent=2))
    else:
        for note in fix_notes:
            print(note)
        for p in problems:
            print(format_problem(p, root))
        print(f"{n_err} error(s), {n_warn} warning(s) in {checked} file(s), {elapsed:.2f} s")
    return 1 if n_err else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    raise SystemExit(main())
