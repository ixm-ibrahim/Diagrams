"""The hand decisions on the verification's single-lens verdicts (2026-11-04), applied after apply_precise.py:
each accepted amendment takes the lens's 'better' text from verify/v-NNN.<lens>.json (a few are combined or
written by hand below); the four single-lens reverts went into refuted.tsv by hand. Also: the glossary entry
whose English the sweep's rename changed (الاسم النائب عن الفعل), and the alternative name recorded for the one
rename reverted for consistency (nahw:36, 'Individual proper noun').
Usage: python -I -X utf8 amend.py [--dry]
"""
from __future__ import annotations

import glob
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
MAP = HERE.parents[2]
DESIGN = MAP / "design"
DRY = "--dry" in sys.argv

# (id, field, lens whose 'better' is taken)
TAKE = [
    # amended by two or three lenses
    ("irab:98", "question_en", "student"),
    ("irab:305", "question_en", "grammarian"),
    ("irab:305", "criterion_en", "grammarian"),
    ("irab:326", "division_en", "student"),
    ("nahw:11", "question_en", "student"),
    ("nahw:168", "question_en", "student"),
    ("nahw:227", "question_en", "consistency"),
    ("nahw:361", "criterion_en", "student"),
    ("sarf:5", "criterion_en", "student"),
    ("sarf:393", "division_en", "student"),
    ("sarf:330", "question_en", "student"),
    ("irab:308", "en", "grammarian"),
    # amended by one lens, accepted by hand
    ("irab:32", "question_en", "consistency"),
    ("irab:95", "criterion_en", "consistency"),
    ("irab:401", "division_en", "consistency"),
    ("irab:401", "question_en", "consistency"),
    ("nahw:7", "criterion_en", "consistency"),
    ("nahw:59", "en", "grammarian"),
    ("nahw:96", "question_en", "student"),
    ("nahw:137", "question_en", "grammarian"),
    ("nahw:149", "question_en", "grammarian"),
    ("nahw:586", "question_en", "consistency"),
    ("nahw:559", "question_en", "grammarian"),
    ("nahw:610", "question_en", "consistency"),
    ("nahw:610", "criterion_en", "consistency"),
    ("nahw:611", "criterion_en", "grammarian"),
    ("nahw:183", "question_en", "consistency"),
    ("nahw:214", "question_en", "consistency"),
    ("nahw:227", "criterion_en", "consistency"),
    ("nahw:257", "criterion_en", "consistency"),
    ("nahw:288", "criterion_en", "student"),
    ("nahw:303", "criterion_en", "consistency"),
    ("nahw:565", "question_en", "student"),
    ("nahw:615", "question_en", "grammarian"),
    ("nahw:406", "question_en", "consistency"),
    ("nahw:412", "question_en", "consistency"),
    ("nahw:425", "criterion_en", "consistency"),
    ("nahw:446", "criterion_en", "grammarian"),
    ("nahw:481", "criterion_en", "consistency"),
    ("nahw:456", "criterion_en", "student"),
    ("nahw:458", "criterion_en", "student"),
    ("nahw:458", "question_en", "consistency"),
    ("sarf:456", "question_en", "consistency"),
    ("sarf:456", "criterion_en", "consistency"),
    ("sarf:116", "criterion_en", "consistency"),
    ("sarf:453", "criterion_en", "consistency"),
    ("sarf:183", "criterion_en", "student"),
    ("sarf:188", "criterion_en", "grammarian"),
    ("sarf:358", "criterion_en", "consistency"),
    ("sarf:414", "criterion_en", "consistency"),
    ("sarf:288", "criterion_en", "consistency"),
    ("irab:340", "question_en", "consistency"),
]
# written by hand: the two lenses' wordings for sarf:266 combined (the keeper's 'by the ending of the singular',
# the reader's 'how the end of the word is treated'); nahw:593 follows its siblings nahw:183 and nahw:214
HAND = {
    ("sarf:266", "criterion_en"): "by the ending of the singular: a sound letter (or a quasi-sound letter, or the yāʾ of the defective noun), an alif, an alif + hamza, or a deleted radical; each determines how the end of the word is treated before the dual ending is added",
    ("nahw:593", "question_en"): "Particles specific to verbs by their government of the verb: subjunctive, jussive, or no government",
}


def load_spine(k):
    raw = open(DESIGN / f"spine-{k}.json", encoding="utf-8", newline="").read()
    return json.loads(raw), "\r\n" in raw


def save_spine(k, sp, crlf):
    text = json.dumps(sp, ensure_ascii=False, indent=1)
    if crlf:
        text = text.replace("\n", "\r\n")
    open(DESIGN / f"spine-{k}.json", "w", encoding="utf-8", newline="").write(text + ("\r\n" if crlf else "\n"))


SP = {k: load_spine(k) for k in ("irab", "nahw", "sarf")}
J = {}
for k in SP:
    def walk(n):
        J[n["id"]] = n
        for c in n.get("children") or []:
            walk(c)
    walk(SP[k][0]["root"])

verdict = {}
for f in sorted(glob.glob(str(HERE / "verify" / "v-*.*.json"))):
    lens = Path(f).name.split(".")[1]
    for v in json.load(open(f, encoding="utf-8")).get("verdicts") or []:
        verdict[(v.get("id"), v.get("field"), lens)] = v

changes = []
for nid, field, lens in TAKE:
    v = verdict.get((nid, field, lens))
    if not v or v.get("verdict") != "amend" or not (v.get("better") or "").strip():
        print("! no amendment found for", nid, field, lens)
        continue
    changes.append((nid, field, v["better"].strip(), f"{lens}: {v.get('reason', '').strip()}"))
for (nid, field), text in HAND.items():
    changes.append((nid, field, text, "by hand after the verification (see amend.py)"))

log = ["id\tar\tfield\told\tnew\twhy"]
n_applied = 0
for nid, field, new, why in changes:
    n = J.get(nid)
    if n is None:
        print("! unknown node", nid)
        continue
    cur = (n.get(field) or "").strip()
    if cur == new:
        continue
    n[field] = new
    n_applied += 1
    log.append("\t".join([nid, n.get("ar", ""), field, cur, new, why]).replace("\n", " "))
(HERE / "amend_applied.tsv").write_text("\n".join(log) + "\n", encoding="utf-8")

# glossary: the entry whose English the rename changed
G = json.loads((DESIGN / "glossary.json").read_text(encoding="utf-8"))
g_changed = 0
for t in G["terms"]:
    if t.get("ar") == "الاسم النائب عن الفعل" and t.get("en") == "Noun standing for a verb":
        t["en"] = "Noun standing in for a verb"
        t["note"] = ("Precision sweep 2026-11-04: 'standing for' reads as denoting; النيابة عن الفعل is substitution, 'standing in for', the word of the kind's own heading. " + (t.get("note") or "")).strip()
        g_changed += 1
# alternatives: the rename reverted for consistency is still shown as an alternative name
A = json.loads((DESIGN / "alts_extra.json").read_text(encoding="utf-8"))
A.setdefault("by_id", {})
lst = A["by_id"].setdefault("nahw:36", [])
if not any(x.get("en", "").lower() == "individual proper noun" for x in lst):
    lst.append({"en": "Individual proper noun", "src": "proposed in the precision sweep 2026-11-04 (علم الشخص names an individual of any sort: a town, a horse); kept 'Personal proper noun' because the glossary and the concept overlay use it"})

print(f"{len(changes)} amendments, {n_applied} applied; glossary entries changed: {g_changed}")
if DRY:
    print("dry run")
    sys.exit(0)
for k in SP:
    save_spine(k, SP[k][0], SP[k][1])
(DESIGN / "glossary.json").write_text(json.dumps(G, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
(DESIGN / "alts_extra.json").write_text(json.dumps(A, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print("written")
