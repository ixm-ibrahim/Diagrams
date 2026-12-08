"""Merge one newly read book's entries into the existing provisional concepts (data/concepts.json)
without rebuilding the merge from scratch, so that the sense splits and the reconciliations already
made stay valid. The same grouping rules as merge.py apply to the new entries, one at a time:
  - an entry joins the concept that carries its name key (or one of its alternative names);
    a polysemous name (a letter, a vowel, a one- or two-letter particle) joins only when the parent
    names agree; where several concepts carry the key (the senses split earlier), the one whose
    parents agree is taken, else the one with the most books;
  - entries that match no concept become new provisional concepts, grouped among themselves as
    merge.py would group them.
Writes data/concepts.json (a copy of the previous one is kept beside it as concepts_before_<book>.json)
and prints what was joined and what is new.

Usage: python -I -X utf8 add_book.py BOOK_ID [--dry]
"""
from __future__ import annotations

import json
import re
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, term_key  # noqa: E402
from merge import POLYSEMOUS, group, pick_en, slug  # noqa: E402


def main(argv: list[str]) -> None:
    bid = int(argv[0])
    dry = "--dry" in argv
    o = json.loads((DATA / "extracted" / f"{bid}.json").read_text(encoding="utf-8"))
    entries = []
    for i, e in enumerate(o["entries"]):
        e = dict(e)
        e["book_id"] = o["book_id"]
        e["book_title"] = o.get("title", "")
        e["entry_id"] = f"{o['book_id']}:{i}"
        e["key"] = term_key(e["term_ar"])
        e["alt_keys"] = [term_key(n) for n in e.get("other_names_ar", []) if n.strip()]
        e["parent_key"] = term_key(e.get("parent_ar", "") or "")
        e["kind_keys"] = [term_key(k) for k in e.get("kinds_ar", []) if k.strip()]
        entries.append(e)
    concepts = json.loads((DATA / "concepts.json").read_text(encoding="utf-8"))
    if any(bid in c["books"] for c in concepts):
        print(f"book {bid} is already merged into data/concepts.json; nothing done")
        return
    by_key: dict[str, list[dict]] = defaultdict(list)
    for c in concepts:
        for k in c["keys"]:
            by_key[k].append(c)

    def parent_keys(c: dict) -> set[str]:
        return {term_key(p["ar"]) for p in c["parents"]}

    joined, new_entries = [], []
    for e in entries:
        cands = []
        for k in [e["key"]] + e["alt_keys"]:
            for c in by_key.get(k, []):
                if c not in cands:
                    cands.append(c)
        if not cands:
            new_entries.append(e)
            continue
        polysemous = e["key"] in POLYSEMOUS or len(e["key"].replace(" ", "")) <= 2
        pk = e["parent_key"]
        agreeing = [c for c in cands if pk and (pk in parent_keys(c) or any(set(pk.split()) & set(q.split()) for q in parent_keys(c)))]
        if polysemous:
            if not agreeing:
                new_entries.append(e)
                continue
            target = max(agreeing, key=lambda c: len(c["books"]))
        else:
            target = max(agreeing or cands, key=lambda c: len(c["books"]))
        joined.append((e, target))
    # attach the joined entries
    for e, c in joined:
        c["books"] = sorted(set(c["books"]) | {bid})
        names = {n["ar"]: n for n in c["names"]}
        for n in [e["term_ar"].strip()] + [x.strip() for x in e.get("other_names_ar", []) if x.strip()]:
            if n in names:
                names[n]["books"] = sorted(set(names[n]["books"]) | {bid})
            else:
                c["names"].append({"ar": n, "books": [bid]})
        if e["parent_key"]:
            pars = {p["ar"]: p for p in c["parents"]}
            pa = e["parent_ar"].strip()
            if pa in pars:
                pars[pa]["books"] = sorted(set(pars[pa]["books"]) | {bid})
            else:
                c["parents"].append({"ar": pa, "books": [bid]})
        c["evidence"].append({"book_id": e["book_id"], "heading_id": e["heading_id"], "term_ar": e["term_ar"],
                              "definition_ar": e["definition_ar"], "definition_en": e["definition_en"],
                              "parent_ar": e["parent_ar"], "relation": e["relation"], "kinds_ar": e["kinds_ar"],
                              "khilaf": e["khilaf"], "confidence": e["confidence"], "from_editor": e.get("from_editor", False)})
        c["keys"] = sorted(set(c["keys"]) | {e["key"]} | set(e["alt_keys"]))
    # group the rest among themselves as merge.py would
    fresh = group(new_entries) if new_entries else []
    taken = {c["id"] for c in concepts}
    for c in fresh:
        base = c["id"]
        n = 1
        while c["id"] in taken:
            n += 1
            c["id"] = f"{base}-{n}"
        taken.add(c["id"])
    print(f"book {bid}: {len(entries)} entries; {len(joined)} joined existing concepts "
          f"({len({c['id'] for _, c in joined})} concepts touched); {len(new_entries)} entries -> {len(fresh)} new concepts")
    for e, c in joined[:12]:
        print(f"   join  {e['term_ar']} -> {c['id']} ({c['name']}; {len(c['books'])} books)")
    for c in fresh[:40]:
        print(f"   new   {c['id']}  {c['name']}  | parents: {'; '.join(p['ar'] for p in c['parents'][:2])}")
    if dry:
        return
    (DATA / f"concepts_before_{bid}.json").write_text(json.dumps(concepts, ensure_ascii=False, indent=1), encoding="utf-8")
    out = concepts + fresh
    out.sort(key=lambda c: (-len(c["books"]), c["name"]))
    (DATA / "concepts.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print("data/concepts.json written:", len(out), "concepts")


if __name__ == "__main__":
    main(sys.argv[1:])
