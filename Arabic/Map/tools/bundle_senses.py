"""Stage 1.5 input: for every provisional concept that could hide two senses
(more than one distinct name, or books naming different parents), write one
small file with its evidence rows so a reader can decide whether the rows are
one concept or several homonyms.

Usage: python -I -X utf8 bundle_senses.py OUT_DIR [--all]
Writes OUT_DIR/<concept id>.json and OUT_DIR/_manifest.json
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, term_key  # noqa: E402


def heading_titles() -> dict[tuple[int, int], str]:
    """(book, heading) -> 'grandparent > parent > heading' from the scraped outlines."""
    out: dict[tuple[int, int], str] = {}
    for f in (DATA / "books").glob("*.json"):
        d = json.loads(f.read_text(encoding="utf-8"))
        by_id = {o["heading_id"]: o for o in d["outline"]}
        for o in d["outline"]:
            path = [o["title"]]
            p = o.get("parent_id")
            while p and p in by_id and len(path) < 3:
                path.insert(0, by_id[p]["title"])
                p = by_id[p].get("parent_id")
            out[(d["book_id"], o["heading_id"])] = " > ".join(path)
    return out


def suspicious(c: dict) -> bool:
    names = {term_key(n["ar"]) for n in c["names"]}
    parents = {term_key(e.get("parent_ar", "")) for e in c["evidence"] if e.get("parent_ar")}
    return len(names) >= 2 or len(parents) >= 2


def main(out_dir: str, everything: bool = False) -> None:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    concepts = json.loads((DATA / "concepts.json").read_text(encoding="utf-8"))
    titles = {b["book_id"]: b["title"] for b in json.loads((DATA / "catalogue.json").read_text(encoding="utf-8"))}
    heads = heading_titles()
    manifest = []
    for c in concepts:
        if not everything and not suspicious(c):
            continue
        rows = []
        for i, e in enumerate(c["evidence"]):
            rows.append({"r": i, "book_id": e["book_id"], "heading_id": e["heading_id"],
                         "chapter": heads.get((e["book_id"], e["heading_id"]), ""),
                         "term_ar": e["term_ar"], "parent_ar": e.get("parent_ar", ""), "relation": e.get("relation", ""),
                         "definition_ar": (e.get("definition_ar") or "")[:400], "kinds_ar": (e.get("kinds_ar") or [])[:10],
                         "khilaf": (e.get("khilaf") or "")[:150], "from_editor": e.get("from_editor", False)})
        bundle = {"concept": {"id": c["id"], "name": c["name"], "en": c["en"], "names": c["names"]},
                  "rows": rows,
                  "book_titles": {str(b): titles.get(b, "") for b in sorted({r["book_id"] for r in rows})}}
        f = out / f"{c['id']}.json"
        f.write_text(json.dumps(bundle, ensure_ascii=False, indent=1), encoding="utf-8")
        manifest.append({"id": c["id"], "name": c["name"], "file": str(f), "rows": len(rows), "books": len(c["books"])})
    manifest.sort(key=lambda m: (-m["rows"], m["id"]))
    (out / "_manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    print(len(manifest), "concepts to sense-check;", sum(m["rows"] for m in manifest), "rows")


if __name__ == "__main__":
    main(sys.argv[1], "--all" in sys.argv)
