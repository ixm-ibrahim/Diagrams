"""Hand edits after apply_groups.py (2026-11-04): the Verb's Tense and Conjugability rows were grouped as 'The verb
in itself' in the syntax outline and left single in the morphology outline. 'In itself' names a contrast, not a
criterion; the books define conjugability by the tense forms (10018: المتصرف ما جاء منه الماضي والمضارع والأمر،
وغيره الجامد; 11243: تام التصرف ما يأتي منه الماضي والمضارع والأمر), so the pair is grouped in both outlines under
'The verb by its tense forms'. The earlier heading goes to alts_extra.json. Then the readable spines are re-rendered.
Usage: python -I -X utf8 group_edits.py [--dry]
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[3]
DESIGN = MAP / "design"
DRY = "--dry" in sys.argv

EN = "The verb by its tense forms"
AR = "الفعل باعتبار صيغ زمانه"
Q = "The verb by its tense forms, classified two ways: by the time its form signifies (tense), and by whether it has all the tense forms or is frozen in one (conjugability)"
CRIT_EN = "the tense forms of the verb: which of them its form is (perfect, imperfect, imperative), and whether all of them are formed from it or it keeps one (conjugable, frozen)"
CRIT_AR = "صيغ الفعل الزمانية: أيُّها هو (الماضي والمضارع والأمر)، وهل يأتي منه جميعها أم يلزم واحدة (المتصرف والجامد)"
PAGE = ("Tense and conjugability are both read off the verb's tense forms: tense says which form the word is, and conjugability "
        "whether the other forms are made from it. The books define the conjugable verb by the forms it has (10018: المتصرف ما جاء "
        "منه الماضي والمضارع والأمر، وغيره الجامد كعسى وليس; 11243: تام التصرف ما يأتي منه الماضي والمضارع والأمر، ناقص التصرف ما "
        "يأتي منه الماضي والمضارع فقط، والجامد ملازم للماضي أو للأمر), so the two rows sort the verb by the same thing, and sit "
        "together apart from the rows that sort it by its letters or by its doer and object (grouped 2026-11-04).")


def load(k):
    path = DESIGN / f"spine-{k}.json"
    raw = open(path, encoding="utf-8", newline="").read()
    return path, "\r\n" in raw, json.loads(raw)


def save(path, crlf, sp):
    text = json.dumps(sp, ensure_ascii=False, indent=1)
    if crlf:
        text = text.replace("\n", "\r\n")
    open(path, "w", encoding="utf-8", newline="").write(text + ("\r\n" if crlf else "\n"))


def walk(node, out):
    out[node["id"]] = node
    for c in node.get("children") or []:
        walk(c, out)


alts = json.loads((DESIGN / "alts_extra.json").read_text(encoding="utf-8"))
alts.setdefault("by_id", {})

# syntax: rename the group
path, crlf, sp = load("nahw")
J = {}
walk(sp["root"], J)
verb = J["nahw:154"]
grp = [c for c in verb["children"] if c.get("type") == "axis" and c.get("en") == "The verb in itself"]
assert len(grp) == 1, grp
g = grp[0]
old = g["en"]
alts["by_id"].setdefault(g["id"], []).append({"en": old, "src": "the grouping review's heading (2026-11-04), replaced the same day: 'in itself' names a contrast, not a criterion"})
g.update({"en": EN, "ar": AR, "question_en": Q, "criterion_en": CRIT_EN, "criterion_ar": CRIT_AR, "page": PAGE})
print("nahw:", g["id"], old, "->", EN)
if not DRY:
    save(path, crlf, sp)

# morphology: make the same group
path, crlf, sp = load("sarf")
J = {}
walk(sp["root"], J)
verb = J["sarf:48"]
kids = verb["children"]
by_id = {c["id"]: c for c in kids}
assert "sarf:49" in by_id and "sarf:115" in by_id, [c["id"] for c in kids]
nxt = max(int(i.split(":")[1]) for i in J) + 1
g = {"id": f"sarf:{nxt}", "ar": AR, "en": EN, "type": "axis", "question_ar": "", "question_en": Q,
     "criterion_ar": CRIT_AR, "criterion_en": CRIT_EN, "inferred": True,
     "books": sorted({int(b) for m in ("sarf:49", "sarf:115") for b in (by_id[m].get("books") or [])}),
     "page": PAGE, "children": [by_id["sarf:49"], by_id["sarf:115"]]}
rest = [c for c in kids if c["id"] not in ("sarf:49", "sarf:115")]
verb["children"] = [g] + rest
print("sarf:", g["id"], "grouped sarf:49 + sarf:115; order now:", [c.get("en") for c in verb["children"]])
if not DRY:
    save(path, crlf, sp)
    (DESIGN / "alts_extra.json").write_text(json.dumps(alts, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for k in ["irab", "nahw", "sarf"]:
        subprocess.run([sys.executable, "-I", "-X", "utf8", str(MAP / "tools" / "render_spine.py"), str(DESIGN / f"spine-{k}.json"), str(DESIGN / f"spine-{k}.md"), "--check"], check=False)
