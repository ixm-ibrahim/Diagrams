"""Mirror the app into the folder GitHub Pages serves.

    python -X utf8 tools/publish.py --check     # compare the app with the published copy; change nothing
    python -X utf8 tools/publish.py --dry-run   # list what a mirror would copy and delete; change nothing
    python -X utf8 tools/publish.py             # mirror, then print the git commands to put it online

What is published: index.html, .nojekyll and everything under src/. They are
copied into ../../docs/Other/Food Map (relative to this project), and a file
under the published src/ that the app no longer has is deleted. Nothing else
in the published folder is touched; anything else found there is listed.

--check compares the two trees file by file (SHA-256) and exits with status 1
if anything differs, so it can be used as a gate.

A mirror that would delete more than 20 files and more than a quarter of the
published copy stops and asks for --allow-deletions: that many deletions mean
the destination is probably not a published copy of this app.

This tool never runs git. It prints the commands; the owner runs them.
"""

from __future__ import annotations

import argparse
import hashlib
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DESTINATION = os.path.normpath(os.path.join(ROOT, "..", "..", "docs", "Other", "Food Map"))

PUBLISHED_FILES = ("index.html", ".nojekyll")
PUBLISHED_DIRS = ("src",)

# Never part of the app, wherever they turn up.
SKIP_DIRS = {"__pycache__", ".git", ".pytest_cache", "node_modules"}
SKIP_FILES = {"Thumbs.db", "desktop.ini", ".DS_Store"}
SKIP_SUFFIXES = (".pyc", ".tmp", ".bak", ".orig", "~")

MANY_DELETIONS = 20


def wanted(name):
    return name not in SKIP_FILES and not name.endswith(SKIP_SUFFIXES)


def tree(base, app=False):
    """Relative paths (with /) of the published files found under `base`.

    With app=True, caches and editor leftovers are left out: they are not part
    of the app. In the published folder everything is listed, so that such a
    file, if one ever got there, is seen and removed.
    """
    found = set()
    for name in PUBLISHED_FILES:
        if os.path.isfile(os.path.join(base, name)):
            found.add(name)
    for top in PUBLISHED_DIRS:
        start = os.path.join(base, top)
        for folder, dirs, files in os.walk(start):
            dirs[:] = sorted(d for d in dirs if not (app and d in SKIP_DIRS))
            for name in files:
                full = os.path.join(folder, name)
                if os.path.islink(full) or (app and not wanted(name)):
                    continue
                found.add(os.path.relpath(full, base).replace(os.sep, "/"))
    return found


def unmanaged(base):
    """Things in the published folder that this tool does not manage."""
    if not os.path.isdir(base):
        return []
    known = set(PUBLISHED_FILES) | set(PUBLISHED_DIRS)
    return sorted(name for name in os.listdir(base) if name not in known)


def digest(path):
    sha = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            sha.update(chunk)
    return sha.hexdigest()


def compare(source, destination):
    """What a mirror has to do: (to_copy, to_update, to_delete, same), each a sorted list of relative paths."""
    here = tree(source, app=True)
    there = tree(destination) if os.path.isdir(destination) else set()
    to_copy = sorted(here - there)
    to_delete = sorted(there - here)
    to_update = []
    same = []
    for path in sorted(here & there):
        a = os.path.join(source, *path.split("/"))
        b = os.path.join(destination, *path.split("/"))
        if os.path.getsize(a) == os.path.getsize(b) and digest(a) == digest(b):
            same.append(path)
        else:
            to_update.append(path)
    return to_copy, to_update, to_delete, same


def repository_root(start):
    folder = os.path.abspath(start)
    while True:
        if os.path.exists(os.path.join(folder, ".git")):
            return folder
        parent = os.path.dirname(folder)
        if parent == folder:
            return None
        folder = parent


def inside(folder, parent):
    try:
        return os.path.commonpath([os.path.abspath(folder), os.path.abspath(parent)]) == os.path.abspath(parent)
    except ValueError:      # different drives
        return False


def git_commands(source, destination):
    repo = repository_root(source)
    if not repo or not inside(destination, repo):
        return ["(no git repository holds both folders; commit them by hand)"]
    app = os.path.relpath(source, repo).replace(os.sep, "/")
    site = os.path.relpath(destination, repo).replace(os.sep, "/")
    return [
        f'cd "{repo}"',
        f'git status --short -- "{app}" "{site}"',
        f'git add -- "{app}" "{site}"',
        'git commit -m "Food Map: publish"',
        "git push origin main",
    ]


def print_list(title, paths, limit):
    if not paths:
        return
    print(f"{title}: {len(paths)}")
    for path in paths if limit is None else paths[:limit]:
        print(f"    {path}")
    if limit is not None and len(paths) > limit:
        print(f"    ... {len(paths) - limit} more (--verbose lists them)")


def main(argv=None):
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError, OSError):
            pass
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true", help="compare only; exit 1 if the published copy differs")
    parser.add_argument("--dry-run", action="store_true", help="list what would be copied and deleted; change nothing")
    parser.add_argument("--verbose", action="store_true", help="list every file")
    parser.add_argument("--allow-deletions", action="store_true",
                        help="go ahead although the mirror would delete a large part of the published copy")
    parser.add_argument("--source", default=ROOT, help="the app folder (default: this project)")
    parser.add_argument("--dest", default=DESTINATION, help="the published folder (default: ../../docs/Other/Food Map)")
    args = parser.parse_args(argv)
    if args.check and args.dry_run:
        parser.error("--check and --dry-run are separate modes")

    source = os.path.abspath(args.source)
    destination = os.path.abspath(args.dest)
    limit = None if args.verbose else 25
    print(f"app:       {source}")
    print(f"published: {destination}")

    for name in PUBLISHED_FILES:
        if not os.path.isfile(os.path.join(source, name)):
            print(f"cannot publish: {name} is missing from the app", file=sys.stderr)
            return 2
    if not os.path.isdir(os.path.join(source, "src")):
        print("cannot publish: src/ is missing from the app", file=sys.stderr)
        return 2
    if inside(source, destination) or inside(destination, source):
        print("cannot publish: the published folder and the app folder contain one another", file=sys.stderr)
        return 2

    to_copy, to_update, to_delete, same = compare(source, destination)
    extras = unmanaged(destination)
    different = len(to_copy) + len(to_update) + len(to_delete)

    if args.check or args.dry_run:
        print_list("missing from the published copy", to_copy, limit)
        print_list("different in the published copy", to_update, limit)
        print_list("in the published copy but no longer in the app", to_delete, limit)
        if extras:
            print("not managed by this tool (left alone): " + ", ".join(extras))
        print(f"{len(same)} files identical, {different} to bring up to date")
        if args.check:
            if different:
                print("\nRESULT: the published copy DIFFERS from the app. To bring it up to date:")
                print("    python -X utf8 tools/publish.py")
                return 1
            print("\nRESULT: the published copy matches the app. If it is not online yet:")
            for line in git_commands(source, destination):
                print(f"    {line}")
            return 0
        print("\nRESULT: dry run; nothing copied or deleted")
        return 0

    # A release removes a handful of files at most. Many deletions mean the folder
    # given is not a published copy of this app (a mistyped --dest), and deleting is
    # the one thing here that cannot be taken back.
    published = len(to_update) + len(to_delete) + len(same)
    if len(to_delete) > max(MANY_DELETIONS, published // 4) and not args.allow_deletions:
        print_list("would be deleted", to_delete, limit)
        print(f"\nRESULT: nothing copied or deleted: {len(to_delete)} of the {published} files under the published "
              f"src/ are not in the app. If that folder really is the published copy, run again with "
              f"--allow-deletions.", file=sys.stderr)
        return 2

    try:
        # Deletions first: on a file system that ignores case, a file renamed only in
        # case is both "to delete" and "to copy", and the copy must come last.
        for path in to_delete:
            os.remove(os.path.join(destination, *path.split("/")))
        for top in PUBLISHED_DIRS:
            start = os.path.join(destination, top)
            for folder, dirs, files in os.walk(start, topdown=False):
                if folder != start and not os.listdir(folder):
                    os.rmdir(folder)
        for path in to_copy + to_update:
            target = os.path.join(destination, *path.split("/"))
            os.makedirs(os.path.dirname(target), exist_ok=True)
            temporary = target + ".publishing"
            shutil.copyfile(os.path.join(source, *path.split("/")), temporary)
            os.replace(temporary, target)
    except OSError as exc:
        print(f"\nRESULT: the mirror stopped part-way: {exc}\nThe published copy is half updated. Remove the cause "
              f"(a file open in another program?) and run the same command again; --check shows what is left.",
              file=sys.stderr)
        return 1

    print_list("copied (new)", to_copy, limit)
    print_list("copied (changed)", to_update, limit)
    print_list("deleted", to_delete, limit)
    if extras:
        print("not managed by this tool (left alone): " + ", ".join(extras))
    again = compare(source, destination)
    left = len(again[0]) + len(again[1]) + len(again[2])
    if left:
        print(f"\nRESULT: {left} files still differ after the mirror; run it again or look at the folder", file=sys.stderr)
        return 1
    print(f"\nRESULT: published copy brought up to date ({different} files changed, {len(same)} already identical).")
    print("Nothing is online until it is committed and pushed. This tool does not run git; the commands are:")
    for line in git_commands(source, destination):
        print(f"    {line}")
    print("GitHub Pages serves docs/ from the main branch: on another branch, the commit has to reach main to go online.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
