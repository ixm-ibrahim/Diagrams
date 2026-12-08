"""Page texts that still said 'idle' after the rename of العاطل to 'word outside government' (2026-11-04), and the
three pointer rows that the two nūns of emphasis dragged in beside their new kinds (the morphology outline's
classification of the verb by eligibility for emphasis), dropped here.
Usage: python -I -X utf8 text_sweep.py [--dry]
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[3]
DESIGN = MAP / "design"
DRY = "--dry" in sys.argv

REPL = [
    ("Usage-resemblance by resembling a governing or an idle particle", "Usage-resemblance by resembling a governing or a non-governing particle"),
    ("like a governing particle (verbal interjections) or like an idle particle (nouns of sound)", "like a governing particle (verbal interjections) or like a non-governing particle (nouns of sound)"),
    ("Words by their part in government: governor, governed, idle", "Words by their part in government: governor, governed word, or outside government"),
    ("the idle ones are العاطل", "the ones outside government are العاطل"),
    ("The idle nouns (أسماء الأصوات)", "The nouns outside government (أسماء الأصوات)"),
    ("Idle elements by kind", "The word outside government, by what it is: a non-governing particle, or the nunation"),
    ("Everything else is idle and leaves the word", "Everything else does not govern and leaves the word"),
]

path = DESIGN / "spine-irab.json"
raw = open(path, encoding="utf-8", newline="").read()
crlf = "\r\n" in raw
text = raw
n = 0
for old, new in REPL:
    c = text.count(old)
    if c != 1:
        print(f"! {c} matches for: {old[:70]}")
        if c == 0:
            continue
    text = text.replace(old, new)
    n += c
print(f"{n} page texts changed")
P = json.loads((DESIGN / "placements.json").read_text(encoding="utf-8"))
for cid in ("ما-لا-يجوز-تاكيده-اصلا", "ما-يجوز-تاكيده-دائما", "ما-يجوز-تاكيده-احيانا"):
    old = P["nahw"].get(cid) or {}
    if old.get("how") in ("attach", "under"):
        print("left alone:", cid, old["how"])
        continue
    P["nahw"][cid] = {"how": "drop", "from": ["nahw:223"], "why": "The verb's eligibility for emphasis is the morphology outline's classification (sarf:138), shown there in full; beside the two nūns' own kinds it was a stray link row (2026-11-04)."}
    print("drop beside nahw:223:", cid)
if not DRY:
    open(path, "w", encoding="utf-8", newline="").write(text)
    (DESIGN / "placements.json").write_text(json.dumps(P, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("written")
