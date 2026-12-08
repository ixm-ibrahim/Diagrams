"""Stage 2 input: for every provisional concept that has children in any book,
write one bundle file with the parent's evidence and every candidate child
from every book, so a reader can reconcile the children by their definitions.

Usage: python -I -X utf8 bundle_parents.py OUT_DIR
Writes OUT_DIR/<concept id>.json and OUT_DIR/_manifest.json
"""
from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, TASHKEEL, term_key  # noqa: E402


def has_tashkeel(s: str) -> bool:
    return bool(TASHKEEL.search(s))


def vocalised(s: str) -> str:
    """The name with its vowels, article dropped, for comparing senses that differ only by vowels."""
    s = s.strip().replace("ـ", "")
    return s[2:] if s.startswith("ال") else s


CHUNK = 45          # candidate children per bundle; larger parents are cut into parts


def trim(evidence: list[dict]) -> list[dict]:
    """One evidence row per book (the one with the fullest definition), the
    definition capped, English and long kind lists dropped: readers work in Arabic."""
    best: dict[int, dict] = {}
    for e in evidence:
        cur = best.get(e["book_id"])
        if cur is None or len(e.get("definition_ar", "")) > len(cur.get("definition_ar", "")):
            best[e["book_id"]] = e
    out = []
    for e in sorted(best.values(), key=lambda e: e["book_id"]):
        out.append({"book_id": e["book_id"], "heading_id": e["heading_id"], "term_ar": e["term_ar"],
                    "definition_ar": e.get("definition_ar", "")[:300], "parent_ar": e.get("parent_ar", ""),
                    "relation": e.get("relation", ""), "kinds_ar": e.get("kinds_ar", [])[:15],
                    "khilaf": e.get("khilaf", "")[:200], "confidence": e.get("confidence", ""),
                    "from_editor": e.get("from_editor", False)})
    return out


def main(out_dir: str) -> None:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    concepts = json.loads((DATA / "concepts.json").read_text(encoding="utf-8"))
    by_key: dict[str, list[dict]] = defaultdict(list)
    by_main: dict[str, list[dict]] = defaultdict(list)
    for c in concepts:
        for k in c["keys"]:
            by_key[k].append(c)
        by_main[term_key(c["name"])].append(c)

    def resolve(ref: str, exclude: dict) -> list[dict]:
        """Concepts a parent reference or listed kind points at: a concept whose
        main name matches wins over one that merely has it as another name, and
        vowels decide between senses that differ only by vowels (الفعل, الفَعْل)."""
        key = term_key(ref)
        hits = [x for x in by_main.get(key, []) if x is not exclude] or [x for x in by_key.get(key, []) if x is not exclude]
        if len(hits) > 1:
            if has_tashkeel(ref):
                exact = [x for x in hits if vocalised(x["name"]) == vocalised(ref)]
                hits = exact or hits
            else:                                  # a bare reference means the sense the books use most
                top = max(len(x["evidence"]) for x in hits)
                hits = [x for x in hits if len(x["evidence"]) == top]
        return hits

    titles = {b["book_id"]: b["title"] for b in json.loads((DATA / "catalogue.json").read_text(encoding="utf-8"))}
    # children named as a parent reference by some concept
    named_under: dict[str, dict[str, dict]] = defaultdict(dict)
    for other in concepts:
        for p in other["parents"]:
            for target in resolve(p["ar"], other):
                named_under[target["id"]][other["id"]] = other
    manifest = []
    for c in concepts:
        children: dict[str, dict] = dict(named_under.get(c["id"], {}))
        listed: list[dict] = []
        for ev in c["evidence"]:
            for k in ev["kinds_ar"]:
                hit = resolve(k, c)
                listed.append({"book_id": ev["book_id"], "name_ar": k, "matches": [x["id"] for x in hit]})
                for x in hit:
                    children[x["id"]] = x
        if not children and not listed:
            continue
        kids = list(children.values())
        chunks = [kids] if len(kids) <= CHUNK else [kids[i:i + CHUNK] for i in range(0, len(kids), CHUNK)]
        for n, chunk in enumerate(chunks, start=1):
            pid = c["id"] if len(chunks) == 1 else f"{c['id']}#{n}"
            chunk_keys = {k for x in chunk for k in x["keys"]}
            chunk_listed = listed if len(chunks) == 1 else [l for l in listed if not l["matches"] or term_key(l["name_ar"]) in chunk_keys]
            bundle = {
                "parent": {"id": c["id"], "name": c["name"], "en": c["en"], "names": c["names"], "evidence": trim(c["evidence"])},
                "part": [n, len(chunks)],
                "children": [{"id": x["id"], "name": x["name"], "en": x["en"], "names": x["names"], "parents": x["parents"],
                              "evidence": trim(x["evidence"])} for x in chunk],
                "listed_kinds": chunk_listed,
                "book_titles": {str(b): titles.get(b, "") for b in sorted({ev["book_id"] for ev in c["evidence"]} | {ev["book_id"] for x in chunk for ev in x["evidence"]})},
            }
            f = out / f"{pid}.json"
            f.write_text(json.dumps(bundle, ensure_ascii=False, indent=1), encoding="utf-8")
            manifest.append({"id": pid, "name": c["name"], "file": str(f), "children": len(chunk), "listed": len(chunk_listed),
                             "books": len(c["books"]), "part": [n, len(chunks)]})
    manifest.sort(key=lambda m: (-m["books"], -m["children"]))
    (out / "_manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    print(len(manifest), "parents with children;", sum(m["children"] for m in manifest), "child links")


if __name__ == "__main__":
    main(sys.argv[1])
