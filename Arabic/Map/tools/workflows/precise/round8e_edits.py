"""The user's fifth reply of the eighth review (2026-11-04, night), applied by hand:
  - nahw:481 → 'Type of sentence opening', the user's own clearer form of 'Opening type' (the statement already says
    'by the type of their opening'); 'Opening type' recorded as an alternative.
  - nahw:454: the verdict of the debate on 'Truth capacity' (tools/workflows/precise/debate.js): NAMES['truth'] below,
    None when 'Truth capacity' won.
Usage: python -I -X utf8 round8e_edits.py [--dry]
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
MAP = HERE.parents[2]
DESIGN = MAP / "design"
DRY = "--dry" in sys.argv
LOG = []

NAMES = {
    "opening": ("Type of sentence opening", None, "the name for an hour on 2026-11-04 (night); the user's 'Type of sentence opening' is clearer"),
    # the debate's clear verdict: 'noun + capacity' is a quantity in English (storage capacity, and the map's own 'Measure of
    # capacity' for الكيل), so 'Truth capacity' reads as how much truth a sentence holds; the books' criterion in plain words,
    # both halves kept, in the form the map already has ('Ability to take pronouns', nahw:186)
    "truth": ("Ability to be true or false", None, "the name for an evening on 2026-11-04; the debate (tools/workflows/precise/debate.js): 'noun + capacity' is read as a quantity, as in the map's own 'Measure of capacity'"),
}
EXTRA_ALTS = {}


def load_json(p):
    raw = open(p, encoding="utf-8", newline="").read()
    return json.loads(raw), ("\r\n" in raw)


def save_json(p, obj, crlf):
    text = json.dumps(obj, ensure_ascii=False, indent=1)
    if crlf:
        text = text.replace("\n", "\r\n")
    open(p, "w", encoding="utf-8", newline="").write(text + ("\r\n" if crlf else "\n"))


SP = {k: load_json(DESIGN / f"spine-{k}.json") for k in ("irab", "nahw", "sarf")}
J = {}
for k in SP:
    def walk(n):
        J[n["id"]] = n
        for c in n.get("children") or []:
            walk(c)
    walk(SP[k][0]["root"])
A, A_crlf = load_json(DESIGN / "alts_extra.json")
A.setdefault("by_id", {})


def alt(nid, en, src):
    lst = A["by_id"].setdefault(nid, [])
    if en and not any(x.get("en", "").lower() == en.lower() for x in lst):
        lst.append({"en": en, "src": src})


def set_field(nid, field, new, why=""):
    n = J[nid]
    old = n.get(field) or ""
    if old == new:
        return
    if field == "en" and why:
        alt(nid, old, why)
    LOG.append((nid + "." + field, old, new))
    n[field] = new


for nid, key in (("nahw:481", "opening"), ("nahw:454", "truth")):
    if NAMES[key]:
        heading, statement, why = NAMES[key]
        set_field(nid, "en", heading, why)
        if statement:
            set_field(nid, "question_en", statement)
for nid, lst in EXTRA_ALTS.items():
    for en, src in lst:
        alt(nid, en, src)

for where, old, new in LOG:
    print(f"{where}: {old!r} -> {new!r}")
print(f"{len(LOG)} edits")
if DRY:
    print("dry run")
    sys.exit(0)
for k in SP:
    save_json(DESIGN / f"spine-{k}.json", SP[k][0], SP[k][1])
save_json(DESIGN / "alts_extra.json", A, A_crlf)
lines = ["where\told\tnew"] + ["\t".join(str(x).replace("\n", " ") for x in row) for row in LOG]
(HERE / "round8e_edits.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")
print("written")
