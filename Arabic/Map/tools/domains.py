"""Tag every node of the assembled tree with the organisations it belongs to:
naḥw, iʿrāb, ṣarf. A node carries a tag when at least one of its rows comes
from a book organised that way, or from a chapter whose title (or an ancestor
title) names that part of the science. Nodes created at reconciliation or
placement (no rows of their own) inherit the tags of their parents.

Usage: python -I -X utf8 domains.py
Writes data/domains.json: {node id: ["nahw", "irab", "sarf"]}
Edit SARF_BOOKS, IRAB_BOOKS and the keyword lists to change the rule.
"""
from __future__ import annotations

import json
import re
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, term_key  # noqa: E402

SARF_BOOKS = {8667, 22391, 11243}                               # الممتع، الشافية، شذا العرف
IRAB_BOOKS = {11371, 11376, 96770, 7840, 38149, 122234}         # الآجرومية، قطر الندى، شذور الذهب، ملحة الإعراب، نحو مير، الكافية
SARF_WORDS = re.compile(r"\b(تصريف|صرفي|علم صرف|فن صرف|ابنيه|بنيه|ميزان|اعلال|ابدال|ادغام|همز|اماله|تصغير|نسب|جمع تكسير|مشتقات|اشتقاق|وقف|قلب|زياده|اصول|وزن|اوزان|مصادر|مجرد|مزيد|صحيح|معتل|مهموز|مضعف|اجوف|ناقص|لفيف|مثال)\b")
IRAB_WORDS = re.compile(r"\b(اعراب|معرب|معربات|مبني|مبنيات|بناء|علامات|علامه|مرفوع|مرفوعات|منصوب|منصوبات|مجرور|مجرورات|مخفوض|مخفوضات|مجزوم|مجزومات|نواصب|جوازم|ناصب|جازم|عوامل|عامل|عمد|فضلات|نواسخ|توابع|رفع|نصب|جر|خفض|جزم|اعمال|عمل|محل)\b")


def chapter_paths() -> dict[tuple[int, int], str]:
    out: dict[tuple[int, int], str] = {}
    for f in (DATA / "books").glob("*.json"):
        d = json.loads(f.read_text(encoding="utf-8"))
        by_id = {o["heading_id"]: o for o in d["outline"]}
        for o in d["outline"]:
            titles = [o["title"]]
            p = o.get("parent_id")
            while p and p in by_id:
                titles.insert(0, by_id[p]["title"]); p = by_id[p].get("parent_id")
            out[(d["book_id"], o["heading_id"])] = " | ".join(term_key(t) for t in titles)
    return out


def main() -> None:
    tree = json.loads((DATA / "tree.json").read_text(encoding="utf-8"))
    paths = chapter_paths()
    tags: dict[str, set[str]] = defaultdict(set)
    for cid, n in tree["nodes"].items():
        for e in n.get("evidence", []):
            b = e["book_id"]
            path = paths.get((b, e["heading_id"]), "")
            if b in SARF_BOOKS or SARF_WORDS.search(path):
                tags[cid].add("sarf")
            else:
                tags[cid].add("nahw")
            if b in IRAB_BOOKS or IRAB_WORDS.search(path):
                tags[cid].add("irab")
    # nodes without rows of their own take their parents' tags (a few rounds for chains)
    parents: dict[str, list[str]] = defaultdict(list)
    for pid, lst in tree["children"].items():
        for c in lst:
            parents[c["id"]].append(pid)
    for _ in range(4):
        for cid in tree["nodes"]:
            if not tags.get(cid):
                for p in parents.get(cid, []):
                    tags[cid] |= tags.get(p, set())
    out = {cid: sorted(t) for cid, t in tags.items()}
    (DATA / "domains.json").write_text(json.dumps(out, ensure_ascii=False, indent=0), encoding="utf-8")
    counts = {k: sum(1 for t in out.values() if k in t) for k in ("nahw", "irab", "sarf")}
    print(f"{len(tree['nodes'])} nodes tagged: {counts}; untagged {sum(1 for c in tree['nodes'] if not out.get(c))}")


if __name__ == "__main__":
    main()
