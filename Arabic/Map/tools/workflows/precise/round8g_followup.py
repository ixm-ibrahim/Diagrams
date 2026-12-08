"""Round 8g, after round8g_edits.py had run: the Follower skeptic (naming panel wf_518be921-36b, refute:follower:0)
upheld 'Follower' but refuted three lines of the judges' set, which the edit script had already written:
  1. the definition line on the Follower pages (nahw:422, irab:316) said 'the word before it ... nominative after a
     nominative', which is wrong for the fronted follower (عليكِ ورحمةُ اللهِ السلامُ), the separated follower
     (ذلك حشرٌ علينا يسيرٌ) and the follower of a built vocative that copies its wording (يا زيدُ الفاضلُ, 3284),
     and teaches the misreading 'follower = the next word';
  2. the heading of nahw:420, 'Where the word's inflection comes from', asks the governor's question (the books'
     answer is 'the governor', for the follower too on the majority view) and gives الأصالة والتبعية a third English
     beside the glossary's accepted 'In its own right or as a follower';
  3. the card حذف-معطوف-عليه 'Deletion of the followed word in a coordination' is wrong for both of its sources, where
     the deleted part is a sentence (9904: ألم تأتكم; 11825: أنهملكم); and a typo on جمله-تابعه-لجمله-لها-محل-من-اعراب.
Run once, after round8g_edits.py: python -I -X utf8 round8g_followup.py [--dry]
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
MAP = HERE.parents[2]
DESIGN = MAP / "design"
DRY = "--dry" in sys.argv
DAY = "2026-11-05"
LOG = []


def load_json(p):
    raw = open(p, encoding="utf-8", newline="").read()
    return json.loads(raw), ("\r\n" in raw)


def save_json(p, obj, crlf):
    text = json.dumps(obj, ensure_ascii=False, indent=1)
    if crlf:
        text = text.replace("\n", "\r\n")
    open(p, "w", encoding="utf-8", newline="").write(text + ("\r\n" if crlf else "\n"))


SP = {k: load_json(DESIGN / f"spine-{k}.json") for k in ("irab", "nahw")}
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
GI = {t["ar"]: t for t in G["terms"]}


def page_replace(nid, old, new):
    pg = J[nid].get("page") or ""
    assert old in pg, (nid, old[:60])
    J[nid]["page"] = pg.replace(old, new)
    LOG.append((nid + ".page", old[:60], new[:60]))


def alt(nid, en, src):
    lst = A.setdefault("by_id", {}).setdefault(nid, [])
    if not any(x.get("en", "").lower() == en.lower() for x in lst):
        lst.append({"en": en, "src": src})


# 1. the definition line
OLD_422 = ("A follower takes the same inflection as the word before it because of that word, and changes with it: "
           "nominative after a nominative, genitive after a genitive, even when that inflection is only positional "
           "(يا زيدُ الفاضلَ); sharing an ending by chance is not following, so in زيدٌ قائمٌ the predicate is no follower "
           "(9904: ما يتبع ما قبله في الإعراب مطلقًا; 11825, 9134: الحاصل والمتجدد).")
NEW_422 = ("A follower takes its inflection from the word it follows, through that word, and changes whenever that word's "
           "inflection changes: nominative with a nominative, genitive with a genitive, even when the followed word's "
           "inflection is only positional (يا زيدُ الفاضلَ) or only its wording is followed (يا زيدُ الفاضلُ, 3284). "
           "Sharing an ending by chance is not following: in زيدٌ قائمٌ the predicate is no follower "
           "(9904: ما يتبع ما قبله في الإعراب مطلقًا; 11825, 9134: الحاصل والمتجدد). The followed word normally stands "
           "before the follower, but other words may come between them (ذلك حشرٌ علينا يسيرٌ) and, rarely, the follower "
           "comes first (عليكِ ورحمةُ اللهِ السلامُ, 6984).")
page_replace("nahw:422", OLD_422, NEW_422)
page_replace("irab:316",
             "What takes its inflection from the word before it, because of that word and changing with it, rather than from the governor directly",
             "What takes its inflection from the word it follows, through that word and changing with it, rather than from the governor directly")

# 2. the heading of nahw:420
n = J["nahw:420"]
assert n["en"] == "Where the word's inflection comes from", n["en"]
alt("nahw:420", n["en"], f"the judges' heading of {DAY}, refuted the same day: it asks the governor's question (the books' answer is the governor, for the follower too on the majority view) and gives الأصالة والتبعية a third English")
LOG.append(("nahw:420.en", n["en"], "Inflection in its own right or as a follower"))
n["en"] = "Inflection in its own right or as a follower"

# 3. the two cards, the page that quoted the old heading, and the one card the parse sweep had missed
for key, new in (("حذف-معطوف-عليه", "Deletion of the followed word or sentence in a coordination"),
                 ("جمله-تابعه-لجمله-لها-محل-من-اعراب", "Sentence as follower of a sentence with an inflectional position"),
                 ("اعراب-عطف-بيان-بدل-كل", "Inflection of ʿaṭf al-bayān as a whole-for-whole substitute")):
    LOG.append(("english.json " + key, E.get(key, ""), new))
    E[key] = new
page_replace("nahw:607", "'Inflectional dependence' asks whether", "'Inflection in its own right or as a follower' asks whether")

# glossary notes
t = GI["المتبوع / الأصل (في المتبوع)"]
t["note"] = (t.get("note") or "").rstrip() + (f" {DAY}: 'word' stands for the unit followed, which may be a sentence (عطف الجمل, 9985); "
                                              "a compound whose case is a sentence says 'word or sentence' (Deletion of the followed word or sentence in a coordination).")
LOG.append(("glossary note المتبوع", "", "unit followed may be a sentence"))
t = GI["التابع"]
t["note"] = (t.get("note") or "").rstrip() + (" The skeptic's corrections the same day: the definition line says 'the word it follows', not 'the word before it', "
                                              "since the follower may stand first (عليكِ ورحمةُ اللهِ السلامُ) or apart (ذلك حشرٌ علينا يسيرٌ) and may follow a built "
                                              "vocative's wording (يا زيدُ الفاضلُ); the heading above became 'Inflection in its own right or as a follower', the glossary's "
                                              "English of الأصالة والتبعية, because 'Where the word's inflection comes from' asked the governor's question. Open suggestion, not "
                                              "done: about forty names use 'following / followed by' for plain 'coming after' (Perfect verb following illā), which is what makes "
                                              "'Follower' feel loose; saying 'after' there would leave 'follow' to the follower alone.")
LOG.append(("glossary note التابع", "", "skeptic's corrections"))
t = GI["الأصالة والتبعية"]
t["note"] = (t.get("note") or "").rstrip() + f" {DAY}: the axis nahw:420 (التابع والمتبوع) now carries this English with its subject named, 'Inflection in its own right or as a follower'."

for k, a, b in LOG:
    print(f"{k}: {a!r} -> {b!r}")
print(len(LOG), "edits")
if DRY:
    print("dry run")
else:
    for k, (obj, crlf) in SP.items():
        save_json(DESIGN / f"spine-{k}.json", obj, crlf)
    save_json(DESIGN / "glossary.json", G, G_crlf)
    save_json(MAP / "data" / "english.json", E, E_crlf)
    save_json(DESIGN / "alts_extra.json", A, A_crlf)
    print("written")
