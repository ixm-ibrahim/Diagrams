"""The user's sixth reply of the eighth review (2026-11-05, small hours), applied by hand:
  1. irab:394 'Units of inflection' → 'Unit parsed' (the user asked whether 'units of meaning' was the criterion; it is
     not: the two units differ by form and by how they take their state, so the heading now says what the row sorts).
  2. Inflection visibility (irab:202) cut in two levels, as the user proposed: Visible inflection beside a new kind
     'Invisible inflection' (irab:411, الإعراب غير الظاهر), whose own row (irab:412) holds Implied and Positional
     inflection by where the state belongs (the word's own ending, or the position it fills). One criterion per node.
  3. irab:208 المحكي 'Quoted form' → NAMES['hikaya'], with a page that says what quotation is.
  4. المضاف إليه 'second term of annexation' → 'second noun of the annexation' everywhere (spines, glossary, overlay,
     placements); the prose form 'the noun it is annexed to' is used in the explanation.
  5. The follower kinds brought to the glossary's own form: 'Genitive follower', 'Accusative follower' (beside the
     existing 'Nominative follower').
  6. إعراب الجمل 'Inflectional position' → 'Inflection of sentences' (nahw:590, irab:396's row, glossary); the English
     'Inflectional position' is المحل, so a row named by it was wrong; irab:103 says whose position it classifies.
  7. 'Affirmation' kept; 'Ability to affirm' recorded as an alternative with the reason.
  8. The guide irab:353 titled with what parsing means: 'How to parse a word or a sentence: name its role and its
     inflection'; the glossary's الإعراب note follows.
  9. Positional inflection and المحل explained in plain words on their pages and in the glossary.
Usage: python -I -X utf8 round8f_edits.py [--dry]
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
DAY = "2026-11-05"

NEW_ID, NEW_DIV = "irab:411", "irab:412"
NAMES = {
    # the mirror of its sibling 'Word used as a name'; the books' own test is in it (3284: الحكاية إيراد اللفظ على ما تسمعه)
    "hikaya": "Word quoted as it was said",
}
HIKAYA_PAGE = (
    "Quotation (الحكاية): a word repeated exactly as it was said or written, its own vowel kept (3284: إيراد اللفظ على ما "
    "تسمعه), so that the state it takes in the new sentence cannot show and is implied, its ending occupied by the quotation "
    "vowel (منع من ظهورها حركة الحكاية: 3284, 121373, 6975; the quotation vowel is one of the end-vowels that are not "
    "inflection, 174, 17116). The cases: a word cited as a word (كتبتُ 'يعلمُ'; 'سعيدًا مفعولٌ به' when parsing, 3284); a "
    "proper name echoed after مَن with the first speaker's case (رأيتُ زيدًا asks مَن زيدًا؟, the Ḥijāzī usage, only for a "
    "proper name, with no conjunction or follower; Tamīm say مَن زيدٌ: 356, 9904, 17905, 9985); and an indefinite echoed by "
    "أيّ or مَن, which copies the word's case, gender and number rather than the word (أيًّا؟ for رأيتُ رجلًا, 9904). A sentence "
    "that has become a name (تأبّط شرًّا) is the sibling المسمى به, ruled the same way (11825). A whole sentence quoted after "
    "القول (قال إني عبد الله; قرأتُ قل هو الله أحد) has no one ending to hold a vowel, so 3284 and 6972 give it a position "
    "instead (في محل نصب مفعول به), under positional inflection; some moderns write an implied ḍamma for it too (10641, 2099)."
)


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
P, P_crlf = load_json(DESIGN / "placements.json")
assert NEW_ID not in J and NEW_DIV not in J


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


def gloss(ar, en=None, note=None, append=False):
    for t in G["terms"]:
        if t["ar"] == ar:
            if en is not None and t["en"] != en:
                LOG.append(("glossary " + ar, t["en"], en))
                t["en"] = en
            if note is not None:
                new = ((t.get("note") or "").rstrip() + " " + note).strip() if append else note
                if new != (t.get("note") or ""):
                    LOG.append(("glossary note " + ar, (t.get("note") or "")[:80], new[:80]))
                    t["note"] = new
            return
    assert en is not None, ar
    G["terms"].append({"ar": ar, "en": en, "note": note or ""})
    LOG.append(("glossary " + ar, "", en))


def overlay(key, new):
    if key in E and E[key] != new:
        LOG.append(("english.json " + key, E[key], new))
        E[key] = new


# ---- 1. the unit row ----
set_field("irab:394", "en", "Unit parsed", f"the name until {DAY}; 'units of inflection' read as if the sign were the unit")
alt("irab:394", "Units of meaning", f"the user's thought, {DAY}; not used: the two units differ by form (one word, or a compound of words) and by how they take their state (an ending, or a position), not by their meaning")

# ---- 2. inflection visibility in two levels ----
axis = J["irab:202"]
kinds = {c["id"]: c for c in axis["children"]}
assert list(kinds) == ["irab:203", "irab:204", "irab:215"], list(kinds)
# 1011 (التخمير، الخوارزمي) makes the two-way cut with the built word and the sentence on the hidden side: ما لا يظهر فيه
# الإعراب على شيئين: أحدهما أن يكون مبنيًّا والآخر أن يكون معربًا; 17116 and 16826 report a ملفوظ به / مقدر / منوي / معتبر split,
# the last being the positional; 11539 (الصبان) states the line between the two hidden kinds: المانع في الأول قائم بآخر
# الكلمة وفي الثاني قائم بالكلمة بتمامها (so too 2135, 10641, 36130).
CUT_BOOKS = [1011, 17116, 16826]
DIFF_BOOKS = [11539, 2135, 10641, 36130, 16826]
books = sorted({*kinds["irab:204"]["books"], *kinds["irab:215"]["books"], *CUT_BOOKS})
new = {
    "id": NEW_ID,
    "ar": "ما لا يظهر فيه الإعراب",
    "en": "Invisible inflection",
    "type": "kind",
    "page": ("The inflection whose sign is not heard on the ending, whatever the reason: the mirror of the visible kind, the "
             "user's cut (2026-11-05), and al-Khwārizmī's (1011: ما لا يظهر فيه الإعراب على شيئين: أحدهما أن يكون مبنيًّا، والآخر أن "
             "يكون معربًا, the sentence counted with the built word); Abū Ḥayyān reports a four-way split of some grammarians, "
             "ملفوظ به ومقدر ومنوي ومعتبر, whose last member is the positional (17116; 16826). Two kinds beneath, by where the "
             "obstacle to the sign sits (11539: الفرق بين التقديري والمحلي أن المانع في الأول قائم بآخر الكلمة وفي الثاني قائم بالكلمة "
             "بتمامها). In implied inflection the word is declinable and the state is its own ending's, only unheard, because "
             "the last letter cannot carry the vowel (جاء الفتى; رأيتُ القاضيَ with the fatḥa heard but مررتُ بالقاضي with the kasra "
             "implied; كتابي). In positional inflection the word or sentence has no inflected ending at all, so the state is "
             "credited to the position it fills (جاء هؤلاءِ: هؤلاء in the position of a nominative as doer, في محل رفع فاعل; زيدٌ أبوه "
             "قائمٌ: the sentence أبوه قائمٌ in the position of a nominative as predicate). The books more often list the three "
             "kinds flat (3284, 124755, 10641) or cut the declinable word alone in two (11825, 96770, 122234)."),
    "ids": [],
    "books": books,
    "inferred": False,
    "question_en": "Invisible inflection by where the obstacle to the sign sits: in the last letter alone, the state implied on it, or in the whole word or sentence, the state belonging to the position it fills",
    "question_ar": "ما لا يظهر فيه الإعراب باعتبار موضع المانع: آخر الكلمة وحده (فيُقدَّر)، أو الكلمة بتمامها (فيُنسب إلى المحل)",
    "criterion_en": ("whether the obstacle to the sign sits in the last letter alone, the word being declinable and the state its "
                     "own ending's (implied), or in the whole word or sentence, which has no inflection of its own, so that the "
                     "state belongs to the position it fills (positional)"),
    "criterion_ar": "11539: الفرق بين التقديري والمحلي أن المانع في الأول قائم بآخر الكلمة وفي الثاني قائم بالكلمة بتمامها؛ 2135: التقديري على الحرف الأخير فقط، والمحلي على الكلمة المبنية كلها أو الجملة كلها؛ 10641 مثله",
    "division_en": "Where the obstacle to the sign sits",
    "division_ar": "موضع المانع من ظهور الإعراب: آخر الكلمة أو الكلمة بتمامها",
    "division_id": NEW_DIV,
    "division_books": sorted(set(DIFF_BOOKS)),
    "division_inferred": False,
    "children": [kinds["irab:204"], kinds["irab:215"]],
}
axis["children"] = [kinds["irab:203"], new]
J[NEW_ID] = new
LOG.append((NEW_ID, "", "new kind 'Invisible inflection' beneath irab:202, holding irab:204 and irab:215; its row " + NEW_DIV))
set_field("irab:202", "question_en", "Inflection by its visibility: visible, or invisible (implied or positional)")
set_field("irab:202", "question_ar", "الإعراب باعتبار ظهوره في اللفظ: ظاهر، أو غير ظاهر (ما لا يظهر فيه الإعراب)")
set_field("irab:202", "criterion_en", "whether the sign of the state is heard on the spoken ending or not")
set_field("irab:202", "criterion_ar", "1011: ما لا يظهر فيه الإعراب على شيئين: أحدهما أن يكون مبنيًّا والآخر أن يكون معربًا (والجملة مع المبني)؛ 17116، 16826: الإعراب ملفوظ به ومقدر ومنوي ومعتبر؛ " + axis["criterion_ar"].replace(" — the books give a flat list; the criterion wording is the spine's", " — the two-level cut is 1011's; the wording is the spine's"))
axis["inferred"] = False
LOG.append(("irab:202.inferred", "True", "False (1011 makes the cut)"))
axis["books"] = sorted({*axis["books"], *CUT_BOOKS})
LOG.append(("irab:202.books", "", "+1011, 17116, 16826"))
set_field("irab:202", "page", ("Most books give the kinds flat (3284: أقسام الإعراب ثلاثة: لفظي وتقديري ومحلي; 124755, 10641) or cut the "
                               "declinable word alone in two (11825: المعرب نوعان ما يظهر إعرابه وما لا يظهر إعرابه; 96770, 122234) and "
                               "leave المحلي to the indeclinable word and the sentence. Al-Khwārizmī cuts as this axis does, with "
                               "the built word and the sentence on the hidden side (1011: ما لا يظهر فيه الإعراب على شيئين), and "
                               "al-Suyūṭī records the triad as 'some grammarians'' (6975). The spine cuts twice, one criterion at "
                               "each level (the user's proposal, 2026-11-05): first by whether the sign is heard, then, for the "
                               "invisible kind, by where the obstacle sits. 3284 calls the three 'أقسام الإعراب', but 11371 uses the "
                               "same phrase for the four kinds ('وأقسامه أربعة: رفع ونصب وخفض وجزم'), so the parenthetical is not used "
                               "as this axis's name."))
p204 = J["irab:204"]["page"]
set_field("irab:204", "page", p204.rstrip() + (" The books' own line between this kind and the positional: the obstacle to the sign sits in the "
                                                "last letter here, in the whole word there (11539: المانع في الأول قائم بآخر الكلمة وفي الثاني قائم "
                                                "بالكلمة بتمامها; 2135, 10641); 16826 warns against confusing the two: the implied sign is on the word, "
                                                "the positional judgement on its place."))
set_field("irab:215", "page", ("The word or sentence has no inflected ending at all, so the state is credited to the position it fills "
                               "(3284: تغيّر اعتباري بسبب العامل، فلا يكون ظاهرًا ولا مقدَّرًا): في محل رفع ونصب وجر وجزم. What 'in the "
                               "position of a nominative' means, in al-Raḍī's words: the place is one where a declinable word, if "
                               "put there, would be nominative (11539: أنها في موضع لو كان فيه اسم معرب كان إعرابه كذا; 10018: لو أن اسمًا "
                               "معربًا حل محلها لكان مرفوعًا). جاء هؤلاءِ: هؤلاء ends the same in every sentence, yet it is the doer, so it "
                               "is in the position of a nominative (في محل رفع فاعل); رأيتُ الذي قامَ: الذي in the position of an "
                               "accusative as object; زيدٌ أبوه قائمٌ: the sentence أبوه قائمٌ in the position of a nominative as "
                               "predicate. The difference from implied inflection: there the word is declinable and the state is "
                               "its own ending's, only unheard (الفتى), the obstacle in the last letter; here the obstacle is the "
                               "whole word, which has no inflection of its own (11539, 2135), and the position carries the state "
                               "instead. What carries it: المبني الذي له محل and الجمل التي لها محل, each housed "
                               "under its own axis and referred to here; the sentence quoted after القول is one of them (قال إني "
                               "عبد الله: في محل نصب مفعول به, 3284, 6972)."))
alt("irab:215", "Inflection by position", f"considered {DAY}: the same sense in plainer order; not used, so that the three kinds keep one shape (visible, implied, positional)")
sp = SP["irab"][0]
old = "whether the iʿrāb is visible, implied or positional"
assert old in sp["purpose_en"]
sp["purpose_en"] = sp["purpose_en"].replace(old, "whether the iʿrāb is visible or invisible, and if invisible, implied or positional")
LOG.append(("irab purpose_en", old, "visible or invisible, and if invisible, implied or positional"))
c = J["irab:404"]["criterion_en"]
assert "(visible, implied, positional)" in c
set_field("irab:404", "criterion_en", c.replace("(visible, implied, positional)", "(visible, or invisible: implied or positional)"))
gloss("ما لا يظهر فيه الإعراب (الإعراب غير الظاهر)", "Invisible inflection",
      f"New node irab:411 ({DAY}): the user's mirror of 'Visible inflection', holding implied and positional inflection. "
      "The cut is al-Khwārizmī's (1011: ما لا يظهر فيه الإعراب على شيئين: أحدهما أن يكون مبنيًّا والآخر أن يكون معربًا), the "
      "line between its two halves al-Ṣabbān's (11539: the obstacle in the last letter, or in the whole word); most books "
      "list the three flat (3284) or cut the declinable word alone (11825). 'Hidden' and 'unseen' not used: nobody hides it, "
      "and the sign is unheard as much as unseen; 'invisible' is the plain opposite of the sibling's word.")
gloss("الإعراب المحلي", None,
      f"Plainly ({DAY}): the word or sentence has no inflected ending, so the state of the position it fills is credited to "
      "it: جاء هؤلاءِ, هؤلاء is the doer and so 'in the position of a nominative' (في محل رفع فاعل) though its ending never "
      "changes; زيدٌ أبوه قائمٌ, the sentence أبوه قائمٌ is in the position of a nominative as predicate. Against implied "
      "inflection, where the word is declinable and the state is its own ending's, only unheard (جاء الفتى). 'Position' kept "
      "for المحل: it is the word of EALL and of English grammar ('in subject position'); 'slot' and 'place' were weighed and "
      "set aside as odd in compounds ('slot inflection').", append=True)
gloss("المحل / المحل من الإعراب", None,
      f"Examples for the student ({DAY}): زيدٌ قائمٌ, زيد shows its state (ḍamma); هذا قائمٌ, هذا shows nothing, but it fills "
      "the same slot, so it is 'in the position of a nominative' (في محل رفع مبتدأ); زيدٌ أبوه قائمٌ, the whole sentence أبوه "
      "قائمٌ fills the predicate slot, so it is in the position of a nominative as predicate; a particle (في, لم) fills no such "
      "slot and 'has no position' (لا محل له من الإعراب). The position, not the word, is what the state is attached to. The "
      "books' definition: al-Raḍī, معنى كون الكلمة معربة بكذا محلًّا أنها في موضع لو كان فيه اسم معرب كان إعرابه كذا (11539); "
      "the same test in 10018, 2135, 10641, 17116, and for the sentence 12933 (التي لو ذُكر بدلها مفرد لكان معربًا).", append=True)

# ---- 3. quotation ----
set_field("irab:208", "en", NAMES["hikaya"], f"the name until {DAY}; the user found it awkward (and could not tell from it what the thing is)")
set_field("irab:208", "page", HIKAYA_PAGE)
alt("irab:208", "Verbatim quotation", f"considered {DAY}: a name rather than a phrase, but it points at the act and at whole sentences, where the books give a position, not an implied sign; the node is the quoted word")
alt("irab:208", "Quoted word", f"considered {DAY}: short, but it does not say what the user could not tell from 'Quoted form', that the word keeps the vowel it was said with")
c205 = J["irab:205"]["criterion_en"]
assert "quotation (the wording retained as quoted)" in c205, c205
set_field("irab:205", "criterion_en", c205.replace("quotation (the wording retained as quoted)", "quotation (the word kept as it was said, its own vowel still on the ending)"))
gloss("المحكي / الحكاية", NAMES["hikaya"] + " / quotation (verbatim)",
      f"{DAY}: 'Quoted form' (until then) told the user nothing. الحكاية is repeating a word exactly as it was said, its own "
      "vowel kept (3284: إيراد اللفظ على ما تسمعه; مَن زيدًا؟ echoing رأيتُ زيدًا), and المحكي is the word so repeated; the "
      "quotation vowel occupies its ending, so the state it takes in the new sentence is implied (121373, 6975). A whole "
      "sentence quoted after القول is given a position instead (3284, 6972). The node's name mirrors its sibling 'Word used "
      "as a name'; 'Verbatim quotation' and 'Quoted word' are recorded on the card.")
for key in ("حكايه", "محكي"):
    overlay(key, NAMES["hikaya"] if key == "محكي" else "Quotation (verbatim)")

# ---- 4. the second noun of the annexation ----
RX = [
    (r"\bSecond term of annexation\b", "Second noun of the annexation"),
    (r"\bsecond term of annexation\b", "second noun of the annexation"),
    (r"\bAs second term of annexation\b", "As second noun of an annexation"),
    (r"\bby its second noun of the annexation\b", "by the second noun of its annexation"),
]
FIELDS = ("en", "division_en", "question_en", "criterion_en", "page", "division_page", "purpose_en")
for nid, n in J.items():
    for f in FIELDS:
        t = n.get(f)
        if not t or "term of annexation" not in t:
            continue
        new_t = t
        for rx, rep in RX:
            new_t = re.sub(rx, rep, new_t)
        if new_t != t:
            if f == "en":
                alt(nid, t, f"the name until {DAY}: 'term' replaced by 'noun'")
            LOG.append((nid + "." + f, t[:120], new_t[:120]))
            n[f] = new_t
for t in G["terms"]:
    for f in ("en", "note"):
        v = t.get(f) or ""
        if "term of annexation" in v:
            new_v = v
            for rx, rep in RX:
                new_v = re.sub(rx, rep, new_v)
            if new_v != v:
                LOG.append(("glossary " + t["ar"] + "." + f, v[:100], new_v[:100]))
                t[f] = new_v
gloss("المضاف إليه", "Second noun of the annexation",
      f"{DAY}: 'second term of annexation' (Ryding's 'second term') was a poor name to the user; 'noun' is the concrete word, "
      "and in prose the pair is 'the annexed noun and the noun it is annexed to'. 'Possessor' is wrong for خاتمُ فضةٍ and مكرُ الليلِ; "
      "'annexed-to noun' and 'genitive of annexation' were rejected earlier. 'Construct' (the Semitists' family: construct "
      "phrase, construct state) is the one real alternative to 'annexation' and is no plainer.", append=True)
for key, v in list(E.items()):
    if isinstance(v, str) and "term of annexation" in v:
        new_v = v
        for rx, rep in RX:
            new_v = re.sub(rx, rep, new_v)
        overlay(key, new_v)
for outline, d in P.items():
    if not isinstance(d, dict):
        continue
    for cid, rec in d.items():
        if isinstance(rec, dict) and "term of annexation" in (rec.get("why") or ""):
            v = rec["why"]
            new_v = v
            for rx, rep in RX:
                new_v = re.sub(rx, rep, new_v)
            if new_v != v:
                LOG.append(("placements " + outline + " " + cid, v[:80], new_v[:80]))
                rec["why"] = new_v

# ---- 5. followers ----
set_field("irab:196", "en", "Genitive follower", f"the name until {DAY}; the glossary's own form ('Nominative follower' already stood beside it), and the user asked for a name rather than a description")
set_field("irab:191", "en", "Accusative follower", f"the name until {DAY}; brought to the form of its siblings")
alt("irab:196", "Genitival dependent", f"the user's suggestion, {DAY}; 'follower' is the map's word for التابع, so the name keeps it")
for key, v in (("تابع-للمخفوض", "Genitive follower"), ("جر-بالتبعيه", "Genitive by following"), ("تابع-للمنصوب", "Accusative follower")):
    overlay(key, v)

# ---- 6. the inflection of sentences ----
set_field("nahw:590", "en", "Inflection of sentences", f"the name until {DAY}; 'Inflectional position' is the English of المحل, so a row named by it was wrong (the user)")
alt("nahw:590", "Sentence declension", f"the user's suggestion, {DAY}; not used: the map says 'inflection' for إعراب, and 'declension' in English names a noun's set of case forms")
old = J["irab:396"]["division_en"]
assert old == "Inflectional position", old
J["irab:396"]["division_en"] = "Inflection of sentences"
LOG.append(("irab:396.division_en", old, "Inflection of sentences"))
gloss("إعراب الجمل", "Inflection of sentences", f"{DAY}: the row's name (nahw:590, and the Sentence node's row in the inflection outline); its statement stays 'Sentences by inflectional position'. 'Inflectional position' alone is المحل.")
set_field("irab:103", "en", "Inflectional position of the indeclinable word", f"the name until {DAY}; the bare 'Inflectional position' is the English of المحل itself")
overlay("اعراب-جمل", "Inflection of sentences")

# ---- 7. affirmation kept ----
aff = [n for n in J.values() if n.get("en") == "Affirmation"]
assert len(aff) == 1, [n["id"] for n in aff]
alt(aff[0]["id"], "Ability to affirm", f"the user's suggestion, {DAY}, to match 'Ability to be true or false'; not used: a negated, questioned or forbidding sentence is not one unable to affirm but one that does not, and the sister row's 'ability' is the books' احتمال, which this row has no counterpart of")

# ---- 8. the guide ----
set_field("irab:353", "en", "How to parse a word or a sentence: name its role and its inflection", f"the name until {DAY}; the user: 'parse' is the wrong word or not qualified; the title now says what parsing is")
for t in G["terms"]:
    if t["ar"] == "الإعراب" and "the guide 'How to parse a word or a sentence'" in (t.get("note") or ""):
        t["note"] = t["note"].replace("the guide 'How to parse a word or a sentence'",
                                      "the guide 'How to parse a word or a sentence: name its role and its inflection'; 'parse' in its old school sense, to state each word's part of speech, inflectional form and relation, which is what a written إعراب does (فاعل مرفوع بالضمة), not the computing sense")
        LOG.append(("glossary note الإعراب", "guide title", "guide title qualified"))

for where, old, new in LOG:
    print(f"{where}: {str(old)[:110]!r} -> {str(new)[:110]!r}")
print(f"{len(LOG)} edits")
if DRY:
    print("dry run")
    sys.exit(0)
for k in SP:
    save_json(DESIGN / f"spine-{k}.json", SP[k][0], SP[k][1])
save_json(DESIGN / "glossary.json", G, G_crlf)
save_json(MAP / "data" / "english.json", E, E_crlf)
save_json(DESIGN / "alts_extra.json", A, A_crlf)
save_json(DESIGN / "placements.json", P, P_crlf)
lines = ["where\told\tnew"] + ["\t".join(str(x).replace("\n", " ") for x in row) for row in LOG]
(HERE / "round8f_edits.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")
print("written")
