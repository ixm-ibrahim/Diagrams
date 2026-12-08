"""Export, per outline, the question nodes (and the kinds whose names are sentences)
with the context a namer needs: parent, sibling questions, the kinds beneath, criterion.
Writes names/units-<k>.json next to this script."""
import json, sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[2]   # Arabic/Map
OUT = Path(__file__).resolve().parent
PURPOSE = {}

def long_kind(n):
    en, ar = n.get("en", ""), n["ar"]
    return n.get("type") != "axis" and (":" in en or ":" in ar or len(en.split()) > 7 or len(ar.split()) > 6)

for k in ["irab", "nahw", "sarf"]:
    s = json.loads((MAP / "design" / f"spine-{k}.json").read_text(encoding="utf-8"))
    axes, kinds = [], []

    def walk(n, parent, depth):
        kids = n.get("children") or []
        if n.get("type") == "axis":
            sibs = [c for c in (parent.get("children") or []) if c is not n] if parent else []
            axes.append({
                "id": n["id"], "depth": depth, "ar": n["ar"], "en": n.get("en", ""),
                "criterion_ar": n.get("criterion_ar", ""), "criterion_en": n.get("criterion_en", ""),
                "parent": {"id": parent["id"], "ar": parent["ar"], "en": parent.get("en", "")} if parent else None,
                "sibling_questions": [{"id": c["id"], "ar": c["ar"], "en": c.get("en", "")} for c in sibs],
                "kinds_beneath": [{"id": c["id"], "ar": c["ar"], "en": c.get("en", "")} for c in kids],
            })
        elif long_kind(n):
            kinds.append({"id": n["id"], "ar": n["ar"], "en": n.get("en", ""), "type": n.get("type", "kind"),
                          "page_start": (n.get("page") or "")[:200],
                          "parent": {"id": parent["id"], "ar": parent["ar"], "en": parent.get("en", "")} if parent else None})
        for c in kids:
            walk(c, n, depth + 1)

    walk(s["root"], None, 0)
    (OUT / f"units-{k}.json").write_text(json.dumps({"outline": k, "purpose": s.get("purpose_en", ""), "questions": axes, "long_kinds": kinds},
                                                    ensure_ascii=False, indent=1), encoding="utf-8")
    print(k, len(axes), "questions,", len(kinds), "long kinds")
