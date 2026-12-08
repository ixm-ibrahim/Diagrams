"""Write data/english_alts.json, the other English names on record for every term and concept,
which the viewer shows in a card under 'Other English names':
  by_ar: normalised Arabic term -> [{en, src}]   from the term reviews (the judges' alternatives,
         with their sources) and the glossary's rejected names
  by_id: concept id -> [{en, src}]               the readers' own English for the concept when it
         differs from the house English
Usage: python -I -X utf8 build_alts.py [review units dir...]   (each dir holds u-NNN.judge.json)
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, MAP  # noqa: E402

TASHKEEL = re.compile("[ً-ْٰـ]")


def norm(s: str) -> str:
    """The viewer's own normalisation of an Arabic name (viewer.html, norm): no tashkīl, one alif, ى→ي, ة→ه, no article."""
    s = TASHKEEL.sub("", s or "")
    s = re.sub("[أإآٱ]", "ا", s).replace("ى", "ي").replace("ة", "ه")
    s = re.sub(r"^ال", "", s.strip())
    s = s.replace(" ال", " ")
    return re.sub(r"\s+", " ", s).lower()


def keys_of(ar: str) -> list[str]:
    """A glossary Arabic may be several names with slashes and a sense in parentheses."""
    out = []
    for part in ar.split(" / "):
        part = re.sub(r"\s*\(.*?\)\s*", " ", part).strip()
        if part:
            out.append(norm(part))
    return out


def main() -> None:
    by_ar: dict[str, list[dict]] = {}
    by_id: dict[str, list[dict]] = {}

    def add(key: str, en: str, src: str, cur: str = "") -> None:
        en = (en or "").strip()
        if not en or en.lower() == (cur or "").strip().lower():
            return
        lst = by_ar.setdefault(key, [])
        if any(x["en"].lower() == en.lower() for x in lst):
            return
        lst.append({"en": en, "src": src})

    glossary = json.loads((MAP / "design" / "glossary.json").read_text(encoding="utf-8"))["terms"]
    current = {k: t["en"] for t in glossary for k in keys_of(t["ar"])}
    n_judge = 0
    for d in sys.argv[1:]:
        for p in sorted(Path(d).glob("u-*.judge.json")):
            data = json.loads(p.read_text(encoding="utf-8"))
            for e in data.get("entries", []):
                keys = keys_of(e.get("ar", ""))
                cur = e.get("en_new") or e.get("en_old") or ""
                for k in keys:
                    for a in e.get("alternatives", []) or []:
                        add(k, a.get("en", ""), a.get("src", ""), current.get(k, cur))
                    if e.get("changed") and e.get("en_old"):
                        add(k, e["en_old"], "the map's earlier name", current.get(k, cur))
                    n_judge += 1
    tree = json.loads((DATA / "tree.json").read_text(encoding="utf-8"))
    english = json.loads((DATA / "english.json").read_text(encoding="utf-8"))
    n_readers = 0
    for cid, n in tree["nodes"].items():
        r = (n.get("en") or "").strip()
        cur = (english.get(cid) or "").strip()
        if r and cur and r.lower() != cur.lower():
            by_id[cid] = [{"en": r, "src": "the readers' rendering"}]
            n_readers += 1
    extra = DATA.parent / "design" / "alts_extra.json"   # alternatives added by hand (a name a review kept on the card)
    if extra.exists():
        x = json.loads(extra.read_text(encoding="utf-8"))
        for k, lst in (x.get("by_ar") or {}).items():
            by_ar.setdefault(k, []).extend(lst)
        for k, lst in (x.get("by_id") or {}).items():
            by_id.setdefault(k, []).extend(lst)
    out = {"by_ar": by_ar, "by_id": by_id}
    (DATA / "english_alts.json").write_text(json.dumps(out, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"english_alts.json: {len(by_ar)} terms with alternatives ({sum(len(v) for v in by_ar.values())} names, from {n_judge} judged entries), {n_readers} concepts with the readers' English")


if __name__ == "__main__":
    main()
