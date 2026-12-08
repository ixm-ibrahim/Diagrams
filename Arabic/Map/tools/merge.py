"""Stage 1 of the merge: group the books' entries into provisional concepts.

Two entries are grouped when they carry the same name (after normalising
diacritics, hamza, tāʾ marbūṭa and the article) under the same parent name,
or when one book explicitly gives the other's name as an alternative name.
A name used under clearly different parents (الواو as a sign of rafʿ and as
the wāw of oath) stays split. The result is a list of concept groups with
every book's wording kept as evidence; stage 2 lets a reader reconcile the
children of each parent across books.

Usage: python -I -X utf8 merge.py            (reads data/extracted/*.json, writes data/concepts.json)
"""
from __future__ import annotations

import json
import re
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, term_key  # noqa: E402


POLYSEMOUS = set("""الف باء تاء ثاء جيم حاء خاء دال ذال راء زاي سين شين صاد ضاد طاء ظاء عين غين فاء قاف كاف لام ميم
نون هاء واو ياء همزه فتحه ضمه كسره سكون فتح ضم كسر تنوين حذف حذف نون حذف حرف عله ثبوت نون ضمير
مفرد مثني جمع مذكر مؤنث ظاهر مضمر متصل منفصل""".split("\n")[0].split() + [
    "حذف نون", "حذف حرف عله", "ثبوت نون", "الف لام", "تاء تانيث", "نون توكيد", "نون وقايه"])


class UnionFind:
    def __init__(self) -> None:
        self.p: dict[str, str] = {}

    def find(self, x: str) -> str:
        self.p.setdefault(x, x)
        while self.p[x] != x:
            self.p[x] = self.p[self.p[x]]
            x = self.p[x]
        return x

    def union(self, a: str, b: str) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.p[rb] = ra


def load_entries() -> list[dict]:
    out = []
    for p in sorted((DATA / "extracted").glob("*.json")):
        o = json.loads(p.read_text(encoding="utf-8"))
        for i, e in enumerate(o["entries"]):
            e = dict(e)
            e["book_id"] = o["book_id"]
            e["book_title"] = o.get("title", "")
            e["entry_id"] = f"{o['book_id']}:{i}"
            e["key"] = term_key(e["term_ar"])
            e["alt_keys"] = [term_key(n) for n in e.get("other_names_ar", []) if n.strip()]
            e["parent_key"] = term_key(e.get("parent_ar", "") or "")
            e["kind_keys"] = [term_key(k) for k in e.get("kinds_ar", []) if k.strip()]
            out.append(e)
    return out


def group(entries: list[dict]) -> list[dict]:
    uf = UnionFind()
    # 1. same name under the same parent name -> same concept
    by_name_parent: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for e in entries:
        by_name_parent[(e["key"], e["parent_key"])].append(e)
    for members in by_name_parent.values():
        for e in members[1:]:
            uf.union(members[0]["entry_id"], e["entry_id"])
    # 2. same name, parents that are themselves synonyms (same parent key or linked by alt names)
    alt_links: dict[str, set[str]] = defaultdict(set)
    for e in entries:
        for k in e["alt_keys"]:
            alt_links[e["key"]].add(k); alt_links[k].add(e["key"])
    by_name: dict[str, list[dict]] = defaultdict(list)
    for e in entries:
        by_name[e["key"]].append(e)
    for key, members in by_name.items():
        # Letter, vowel and one-or-two-letter particle names mean different things
        # under different parents (الواو of oath, الواو as a sign of rafʿ); any other
        # name is one concept across books unless one book itself uses it under two
        # unrelated parents.
        polysemous = key in POLYSEMOUS or len(key.replace(" ", "")) <= 2
        for i, a in enumerate(members):
            for b in members[i + 1:]:
                pa, pb = a["parent_key"], b["parent_key"]
                same_parent = pa == pb or pb in alt_links.get(pa, ()) or bool(set(pa.split()) & set(pb.split()))
                if polysemous:
                    if same_parent:
                        uf.union(a["entry_id"], b["entry_id"])
                    continue
                da, db = term_key(a["definition_ar"] or ""), term_key(b["definition_ar"] or "")
                same_book_split = (a["book_id"] == b["book_id"] and pa and pb and not same_parent
                                   and da and db and da != db)
                if not same_book_split:
                    uf.union(a["entry_id"], b["entry_id"])
    # 3. explicit alternative names under the same parent
    for e in entries:
        for k in e["alt_keys"]:
            for other in by_name.get(k, []):
                if other["parent_key"] == e["parent_key"] or not other["parent_key"] or not e["parent_key"]:
                    uf.union(e["entry_id"], other["entry_id"])
    groups: dict[str, list[dict]] = defaultdict(list)
    for e in entries:
        groups[uf.find(e["entry_id"])].append(e)
    concepts = []
    for members in groups.values():
        names: dict[str, set[int]] = defaultdict(set)
        for e in members:
            names[e["term_ar"].strip()].add(e["book_id"])
            for n in e.get("other_names_ar", []):
                if n.strip():
                    names[n.strip()].add(e["book_id"])
        parents: dict[str, set[int]] = defaultdict(set)
        for e in members:
            if e["parent_key"]:
                parents[e["parent_ar"].strip()].add(e["book_id"])
        main = max(names.items(), key=lambda kv: (len(kv[1]), -len(kv[0])))[0]
        concepts.append({
            "id": slug(main),
            "name": main,
            "names": [{"ar": n, "books": sorted(b)} for n, b in sorted(names.items(), key=lambda kv: -len(kv[1]))],
            "en": pick_en(members),
            "parents": [{"ar": p, "books": sorted(b)} for p, b in sorted(parents.items(), key=lambda kv: -len(kv[1]))],
            "books": sorted({e["book_id"] for e in members}),
            "evidence": [{"book_id": e["book_id"], "heading_id": e["heading_id"], "term_ar": e["term_ar"],
                          "definition_ar": e["definition_ar"], "definition_en": e["definition_en"],
                          "parent_ar": e["parent_ar"], "relation": e["relation"], "kinds_ar": e["kinds_ar"],
                          "khilaf": e["khilaf"], "confidence": e["confidence"], "from_editor": e.get("from_editor", False)}
                         for e in members],
            "keys": sorted({e["key"] for e in members} | {k for e in members for k in e["alt_keys"]}),
        })
    concepts.sort(key=lambda c: (-len(c["books"]), c["name"]))
    return concepts


def pick_en(members: list[dict]) -> str:
    counts: dict[str, int] = defaultdict(int)
    for e in members:
        if e.get("term_en"):
            counts[e["term_en"].strip()] += 1
    return max(counts.items(), key=lambda kv: kv[1])[0] if counts else ""


def slug(ar: str) -> str:
    k = term_key(ar)
    return re.sub(r"\s+", "-", k) or "x"


def main() -> None:
    entries = load_entries()
    concepts = group(entries)
    ids: dict[str, int] = defaultdict(int)
    for c in concepts:                      # make ids unique
        ids[c["id"]] += 1
        if ids[c["id"]] > 1:
            c["id"] = f"{c['id']}-{ids[c['id']]}"
    (DATA / "concepts.json").write_text(json.dumps(concepts, ensure_ascii=False, indent=1), encoding="utf-8")
    multi = sum(1 for c in concepts if len(c["books"]) > 1)
    print(f"{len(entries)} entries from {len({e['book_id'] for e in entries})} books -> {len(concepts)} provisional concepts, {multi} seen in more than one book")
    for c in concepts[:15]:
        print(" ", len(c["books"]), c["name"], "|", " / ".join(n["ar"] for n in c["names"][:4]), "| parents:", "; ".join(p["ar"] for p in c["parents"][:3]))


if __name__ == "__main__":
    main()
