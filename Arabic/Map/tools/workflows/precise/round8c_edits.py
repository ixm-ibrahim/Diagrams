"""The user's third reply of the eighth review (2026-11-04, night): 'term' is weird, 'Truth value' is off.
  - ركن: 'term' (an hour old) → 'essential element', the books' own equation (3284: ويسمى كل منهما عمدة لأنه ركن
    الكلام) and the English the map already uses for العمدة; where the two are enumerated, the plain definition
    'what is spoken about and what is said of it' (المسند إليه والمسند).
  - nahw:481 → 'What the sentence opens with', the criterion in the user's own kind of heading ('How words act in a
    sentence', 'What prevents the visible sign'); the statement carries the particle caveat.
  - nahw:454 → 'Truth capacity', the user's own suggestion, with the plain statement restored.
  - the old names recorded as alternatives; the glossary brought into line.
Usage: python -I -X utf8 round8c_edits.py [--dry]
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
MAP = HERE.parents[2]
DESIGN = MAP / "design"
DRY = "--dry" in sys.argv
LOG = []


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
G, G_crlf = load_json(DESIGN / "glossary.json")
A, A_crlf = load_json(DESIGN / "alts_extra.json")
A.setdefault("by_id", {})


def alt(nid, en, src):
    lst = A["by_id"].setdefault(nid, [])
    if en and not any(x.get("en", "").lower() == en.lower() for x in lst):
        lst.append({"en": en, "src": src})


def set_field(nid, field, new, why):
    n = J[nid]
    old = n.get(field) or ""
    if old == new:
        return
    if field == "en":
        alt(nid, old, why)
    LOG.append((nid + "." + field, old, new))
    n[field] = new


# ---- the two headings ----
set_field("nahw:481", "en", "What the sentence opens with", "the name for an hour on 2026-11-04; the user: 'term' is weird, and the criterion is what the sentence opens with")
set_field("nahw:481", "question_en", "Sentences by what they open with, the particles before it not counted: a noun, a verb, or an adverbial", "")
c = J["nahw:481"]["criterion_en"]
head_old = "by the part of speech of the first of its two terms, the subject term or the predicate term, the particles before it not counted"
head_new = "by the part of speech of whichever of its two essential elements comes first, what is spoken about or what is said of it, the particles before them not counted"
assert c.startswith(head_old), c[:120]
set_field("nahw:481", "criterion_en", head_new + c[len(head_old):], "")

set_field("nahw:454", "en", "Truth capacity", "the name for an hour on 2026-11-04; the user: 'Truth value' seems off; their own 'truth capacity' taken")
set_field("nahw:454", "question_en", "Sentences by whether they can be true or false", "")

# ---- ركن: 'term of the predication' → 'essential element' ----
RX = [
    (r"\bThe two terms of the predication\b", "The two essential elements"),
    (r"\bthe two terms of the predication\b", "the two essential elements"),
    (r"\bby the term it opens with\b", "by what it opens with"),
    (r"\bwhatever term the sentence opens with\b", "whatever the sentence opens with"),
    (r"\bnot by its third term, the function word\b", "not by its third element, the function word"),
    (r"\bfind its two terms\b", "find its two essential elements"),
    (r"\brenames the two terms\b", "renames the two essential elements"),
    (r"\bOnce the two terms are found\b", "Once the two essential elements are found"),
    (r"\bis not a term of the predication\b", "is not an essential element"),
    (r"\bboth a term of the predication and an extra\b", "both an essential element and an extra"),
    (r"\btakes the role of a term of the predication or of an extra\b", "takes the role of an essential element or of an extra"),
    (r"\bstand in the place of a term of the predication or of a complement\b", "stand in the place of an essential element or of a complement"),
    (r"\bneither a term of the predication nor a follower\b", "neither an essential element nor a follower"),
    (r"\bof the terms of the predication and the complements\b", "of the essential elements and the complements"),
    (r"\bafter the terms of the predication and the complements\b", "after the essential elements and the complements"),
    (r"\bterm of the predication, complement, follower, tool\b", "essential element, complement, follower, tool"),
    (r"\ba deleted term of the predication\b", "a deleted essential element"),
]
FIELDS = ("en", "division_en", "question_en", "criterion_en", "page", "division_page")
set_field("nahw:578", "en", "Step 2: identify the two essential elements: what is spoken about and what is said of it", "the name for an hour on 2026-11-04 ('the two terms of the predication'); the user: 'term' is weird")
for nid, n in J.items():
    for f in FIELDS:
        t = n.get(f)
        if not t or "term" not in t:
            continue
        new = t
        for rx, rep in RX:
            new = re.sub(rx, rep, new)
        if new != t:
            LOG.append((nid + "." + f, t[:120], new[:120]))
            n[f] = new

# ---- glossary ----
for t in G["terms"]:
    if t["ar"] == "الركن / ركنا الإسناد":
        t["en"] = "Essential element"
        t["note"] = ("2026-11-04 (night): the two أركان of the predication are المسند إليه and المسند; the books equate ركن with عمدة (3284: ويسمى كل منهما عمدة لأنه ركن الكلام), so the map says 'essential element' for both, and where the two are enumerated, 'what is spoken about and what is said of it'. 'Pillar' (the literal word) and 'term' (an hour on the same day) were unintuitive to the user. The exception's third ركن, the function word, is 'its third element'.")
        LOG.append(("glossary الركن", "Term of the predication", "Essential element"))
    if t["ar"] == "العمدة" and "ركن itself is 'term'" in (t.get("note") or ""):
        t["note"] = t["note"].replace("ركن itself is 'term' (2026-11-04, evening; the user: 'pillar' is unintuitive).",
                                      "ركن itself is 'essential element' too (2026-11-04, night): the books equate them, and the user found 'pillar' and 'term' unintuitive.")
        LOG.append(("glossary العمدة note", "ركن = term", "ركن = essential element"))

for where, old, new in LOG:
    print(f"{where}: {old!r} -> {new!r}")
print(f"{len(LOG)} edits")
left = [(nid, f, (n.get(f) or "")[max(0, m.start()-30):m.end()+30]) for nid, n in J.items() for f in FIELDS for m in re.finditer(r"\bterms? of the predication\b|\bopening term\b|\btwo terms\b", n.get(f) or "")]
print("'term' phrases left for ركن:", left)
if DRY:
    print("dry run")
    sys.exit(0)
for k in SP:
    save_json(DESIGN / f"spine-{k}.json", SP[k][0], SP[k][1])
save_json(DESIGN / "glossary.json", G, G_crlf)
save_json(DESIGN / "alts_extra.json", A, A_crlf)
lines = ["where\told\tnew"] + ["\t".join(str(x).replace("\n", " ") for x in row) for row in LOG]
(HERE / "round8c_edits.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")
print("written")
