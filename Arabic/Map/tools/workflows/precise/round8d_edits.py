"""The user's fourth reply of the eighth review (2026-11-04, night), applied by hand:
  - the three meanings of annexation show their relation in the name, in the form the fourth (ka-) already had:
    'Annexation in the sense of li- (possession or belonging)', '… min (part of a kind)', '… fī (time or place)',
    so that a student asking where possession sits finds it under Annexation compound > Implied preposition;
    the concept overlay follows.
  - the nominal/verbal row (nahw:481) and the declarative/performative row (nahw:454) as decided after the second
    naming panel (naming2.js): NAMES below; the old names recorded as alternatives.
Usage: python -I -X utf8 round8d_edits.py [--dry]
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
    # nahw:481: the books' own criterion phrase, نوع صدرها (121373), in the form of the map's 'Naming type', 'Construction type',
    # 'Sign type'; the user asked for a noun phrase ('Opening sentence structure or something like that'), and that phrase
    # reads as the structure of a text's first sentence
    "opening": ("Opening type", "Sentences by the type of their opening, the first of the two essential elements, any particle before it not counted: a noun, a verb, or an adverbial",
                "the name for an evening on 2026-11-04; the user asked for a noun phrase"),
    # nahw:454: kept 'Truth capacity' (the second panel: no plain and exact one-word mirror of 'Affirmation' exists)
    "truth": None,
}
EXTRA_ALTS = {
    "nahw:481": [
        ("Opening sentence structure", "the user's suggestion, 2026-11-04 (night); not used: English reads 'opening sentence' first, the first sentence of a text (the map's 'Initial sentence' already has 'Opening sentence' as an alternative), and 'sentence structure' in school English means simple, compound or complex"),
        ("Opening structure", "the second naming panel's student namer, 2026-11-04: the user's two words without 'sentence'; set aside as more abstract than 'Opening type'"),
        ("Opening of the sentence", "the second naming panel's first judge, 2026-11-04: plain and exact, but it names the thing looked at rather than its type, which is the criterion"),
    ],
    "nahw:454": [
        ("Statement", "the nearest real one-word name (logic primers, Quirk; EALL's English for الخبر), 2026-11-04; set aside: it names the declarative kind rather than the property, and 'statement' is this map's own word for a row's description line"),
        ("Verifiability", "considered 2026-11-04: plain and in the -ity form of 'Conditionality', but it says 'can be checked', stronger than the books' 'can be true or false' (a report of the unseen is declarative and unverifiable)"),
        ("Assertion", "considered 2026-11-04: English grammar's word for what a declarative does, but in Quirk and in Carter 'assertive / non-assertive' is the SISTER row's cut (affirmative against negated, questioned, conditioned), everyday English hears it as 'affirmation', and it makes the contract performatives (بعتُ) look declarative"),
        ("Factuality", "considered 2026-11-04: says 'true', and a lie is still a declarative sentence"),
    ],
}
MEANINGS = {
    "nahw:548": "Annexation in the sense of li- (possession or belonging)",
    "nahw:549": "Annexation in the sense of min (part of a kind)",
    "nahw:550": "Annexation in the sense of fī (time or place)",
}
OVERLAY = {
    "اضافه-بمعني-لام": MEANINGS["nahw:548"], "listed-بمعني-لام": MEANINGS["nahw:548"],
    "اضافه-بمعني-من": MEANINGS["nahw:549"], "listed-بمعني-من": MEANINGS["nahw:549"],
    "اضافه-بمعني-في": MEANINGS["nahw:550"], "listed-بمعني-في": MEANINGS["nahw:550"],
}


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
E, E_crlf = load_json(MAP / "data" / "english.json")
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


for nid, name in MEANINGS.items():
    set_field(nid, "en", name, "the name until 2026-11-04 (night); the relation added so that possession can be found under annexation")
for key, name in OVERLAY.items():
    if key in E and E[key] != name:
        LOG.append(("english.json " + key, E[key], name))
        E[key] = name
for t in G["terms"]:
    if t["ar"] in ("الإضافة بمعنى اللام", "الإضافة بمعنى من", "الإضافة بمعنى في"):
        new = {"الإضافة بمعنى اللام": MEANINGS["nahw:548"], "الإضافة بمعنى من": MEANINGS["nahw:549"], "الإضافة بمعنى في": MEANINGS["nahw:550"]}[t["ar"]]
        if t["en"] != new:
            LOG.append(("glossary " + t["ar"], t["en"], new))
            t["en"] = new

if NAMES["opening"]:
    heading, statement, why = NAMES["opening"]
    set_field("nahw:481", "en", heading, why)
    if statement:
        set_field("nahw:481", "question_en", statement)
if NAMES["truth"]:
    heading, statement, why = NAMES["truth"]
    set_field("nahw:454", "en", heading, why)
    if statement:
        set_field("nahw:454", "question_en", statement)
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
save_json(DESIGN / "glossary.json", G, G_crlf)
save_json(MAP / "data" / "english.json", E, E_crlf)
save_json(DESIGN / "alts_extra.json", A, A_crlf)
lines = ["where\told\tnew"] + ["\t".join(str(x).replace("\n", " ") for x in row) for row in LOG]
(HERE / "round8d_edits.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")
print("written")
