"""Amendments taken from the verification of the round-8f decisions (tools/workflows/precise/verify8f.js: two skeptics per
decision, a grammarian and a student, 18 agents, 2026-11-04 late night). No decision was reverted; the wordings below are
the ones taken from the 18 verdicts (the rest were set aside, with the reasons in design/README.md):
  - the date of the round is 2026-11-04 (late night), not 2026-11-05;
  - irab:394: 'Unit parsed' -> 'Unit of parsing' (the pages beneath already said so); the Ibn Hishām line on its page was
    misread (the parser's first duty is to understand the MEANING of what he parses, 6972) and is restated with the books'
    example (خالد يعمل الخير) and the quasi-sentence noted as an open question; the 'Units of meaning' alternative cites
    al-Ṣabbān (11539: المفرد عندهم اللفظة الواحدة ...);
  - irab:411: Arabic label الإعراب غير الظاهر (ما لا يظهر فيه الإعراب) mirroring its sibling; the line between implied and
    positional is Khālid al-Azharī's as al-Ṣabbān reports it (11539: ... قاله الشيخ خالد), with the dropped words restored
    and 2135 quoted in its own words; al-Khwārizmī's own second cut is wider; the genus named in passing (11539, 16826);
    the four-way split's middle members placed; Ibn Hishām's narrower phrase placed under implied;
  - irab:215: the position explained by the books' swap test with four worked examples, al-Ṣabbān's three-kinds phrase,
    the redundant-preposition case, the English of the four positions, refers_to irab:104 and irab:331;
  - irab:208: the quotation vowel's citations put right and the quoted-sentence case given its own (3284, 6972, 2099,
    10641); the old name chased out of irab:361 and nahw:4; 'verbatim' -> 'word for word'; جمل-محكيه named by its content;
  - 'second term' chased out of the page texts (irab:195 with an example, irab:298, irab:366, nahw:550, nahw:582), the
    overlay and placements ('second noun', 'two nouns'); the glossary ground for 'second noun' (نسبة بين اسمين توجب لثانيهما الجر);
  - followers: the overlay's 'Genitive as a follower' and the two Anna-clause entries, the irab:192 criterion, the two
    kind pages with examples, the glossary note; the overlay's stale 'syntactic position' -> 'inflectional position';
  - nahw:590 and irab:396's row: 'Inflection of sentences' -> 'Inflectional position of the sentence' (the glossary's
    third sense of إعراب, and the form of irab:103's new name);
  - nahw:617's stale 'Capacity for truth or falsehood'; nahw:535's statement spelled out; examples on nahw:536/537;
  - irab:367 'Step 4: name the position' -> 'Step 4: name the role', so that 'position' in the guide is the inflectional one;
  - glossary: موضع أثر الإعراب = Inflection visibility; ما-لا-يظهر-اعرابه = Declinable word whose inflection is not visible.
Usage: python -I -X utf8 round8f_amend.py [--dry]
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
DAY = "2026-11-04, late night"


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
P, P_crlf = load_json(DESIGN / "placements.json")


def alt(nid, en, src):
    lst = A["by_id"].setdefault(nid, [])
    for x in lst:
        if x.get("en", "").lower() == en.lower():
            if x.get("src") != src:
                LOG.append(("alt " + nid + " " + en, x.get("src", "")[:60], src[:60]))
                x["src"] = src
            return
    lst.append({"en": en, "src": src})
    LOG.append(("alt " + nid, "", en))


def set_field(nid, field, new, why=""):
    n = J[nid]
    old = n.get(field) or ""
    if old == new:
        return
    if field == "en" and why:
        alt(nid, old, why)
    LOG.append((nid + "." + field, old if isinstance(old, str) else json.dumps(old, ensure_ascii=False), new if isinstance(new, str) else json.dumps(new, ensure_ascii=False)))
    n[field] = new


def rep(nid, field, old, new):
    t = J[nid].get(field) or ""
    assert t.count(old) == 1, (nid, field, old[:60], t.count(old))
    set_field(nid, field, t.replace(old, new))


def gloss(ar, en=None, note=None, append=False, new_ar=None):
    for t in G["terms"]:
        if t["ar"] == ar:
            if new_ar:
                LOG.append(("glossary ar " + ar, ar, new_ar))
                t["ar"] = new_ar
            if en is not None and t["en"] != en:
                LOG.append(("glossary " + ar, t["en"], en))
                t["en"] = en
            if note is not None:
                cur = t.get("note") or ""
                new = (cur.rstrip() + " " + note).strip() if append else note
                if new != cur:
                    LOG.append(("glossary note " + ar, cur[:60], new[:60]))
                    t["note"] = new
            return
    raise KeyError(ar)


def overlay(key, new):
    assert key in E, key
    if E[key] != new:
        LOG.append(("english.json " + key, E[key], new))
        E[key] = new


# ---- 0. the date ----
def fix_date(s):
    return s.replace("2026-11-05", DAY)


for nid, n in J.items():
    for f, v in list(n.items()):
        if isinstance(v, str) and "2026-11-05" in v:
            n[f] = fix_date(v)
            LOG.append((nid + "." + f + " date", "2026-11-05", DAY))
for t in G["terms"]:
    for f in ("en", "note"):
        if "2026-11-05" in (t.get(f) or ""):
            t[f] = fix_date(t[f])
            LOG.append(("glossary " + t["ar"] + " date", "2026-11-05", DAY))
for nid, lst in A["by_id"].items():
    for x in lst:
        if "2026-11-05" in (x.get("src") or ""):
            x["src"] = fix_date(x["src"])
            LOG.append(("alt " + nid + " date", "2026-11-05", DAY))

# ---- 1. the unit row ----
set_field("irab:394", "en", "Unit of parsing", f"the name for an hour on {DAY}; the pages beneath say 'the unit of parsing'")
for x in A["by_id"]["irab:394"]:
    if x["en"] == "Unit parsed":
        x["src"] = f"the name until 2026-11-04 and again for an hour on {DAY}; the pages beneath say 'the unit of parsing'"
alt("irab:394", "Units of meaning",
    f"the user's thought, {DAY}; not used: the row sorts what the parser handles, and the two units are told apart by how they "
    "take their state, a word by its own ending, a sentence by its position; al-Ṣabbān reports the grammarians' مفرد as the "
    "single word for just this reason (11539: المفرد عندهم اللفظة الواحدة بدليل إعراب كل منهما بإعراب مستقل والإعراب إنما يكون على "
    "آخر الكلمة) and calls the definition by meaning (ما لا يدل جزؤه على جزء معناه) the logicians' convention; 'unit of meaning' in "
    "English names a morpheme or a sense, not a word against a sentence; the معنى in Ibn Hishām's line (أن يفهم معنى ما يعربه) "
    "is the parser's duty to understand what he parses, not the ground of the division")
rep("irab:394", "page",
    "Ibn Hishām makes knowing which of the two one is parsing the parser's first duty (6972: أن يفهم معنى ما يعربه مفردًا أو مركبًا). ",
    "Ibn Hishām's parser takes the single words first and then asks of each sentence whether it holds a position (6972: ثم بعد "
    "الكلام على المفردات يتكلم على الجمل ألها محل أم لا); the parser's first duty, in either case, is to understand the meaning of "
    "what he parses, which is why the opening letters of the sūras cannot be parsed (6972: أول واجب على المعرب أن يفهم معنى ما "
    "يعربه مفردًا أو مركبًا، ولهذا لا يجوز إعراب فواتح السور). Example: in خالدٌ يعملُ الخيرَ the word خالد is parsed by its ending "
    "(nominative, by the ḍamma) and the sentence يعمل الخير by its position, in the position of a nominative, because the single "
    "word عامل could stand in its place (خالدٌ عاملٌ للخير); in كان خالدٌ يعملُ الخيرَ the same sentence is in the position of an "
    "accusative (عاملًا), in مررتُ برجلٍ يعملُ الخيرَ of a genitive (عاملٍ); and in جاء الذي كتبَ the sentence كتب holds no position, "
    "since no single word could stand there (3284; 38149). The quasi-sentence (شبه الجملة: الظرف والجار والمجرور), which Ibn "
    "Hishām sets between the two (6972: ما يتردد بين المفردات والجمل), is parsed word by word and holds a position through what "
    f"it attaches to; the guide's step 6 takes it with the sentences; whether it deserves a third kind here is an open question "
    f"for the user ({DAY}). ")
rep("irab:1", "page", "the unit parsed and the kinds of inflection", "the unit of parsing and the kinds of inflection")

# ---- 2. the invisible kind and its row ----
set_field("irab:411", "ar", "الإعراب غير الظاهر (ما لا يظهر فيه الإعراب)")
gloss("ما لا يظهر فيه الإعراب (الإعراب غير الظاهر)", new_ar="الإعراب غير الظاهر / ما لا يظهر فيه الإعراب",
      note=(f"New node irab:411 ({DAY}): the user's mirror of 'Visible inflection', holding implied and positional inflection. "
            "The first cut is al-Khwārizmī's (1011: ما لا يظهر فيه الإعراب على شيئين: أحدهما أن يكون مبنيًّا والآخر أن يكون معربًا), though "
            "his own second cut is built against declinable and wider than ours; the line between the two hidden kinds is Khālid "
            "al-Azharī's, as al-Ṣabbān reports it (11539: والفرق بين التقديري والمحلي أن المانع في الأول من ظهور الإعراب قائم بآخر "
            "الكلمة وفي الثاني قائم بالكلمة بتمامها، قاله الشيخ خالد); al-Ṣabbān's own phrase for the two together is إعراب غير ظاهر "
            "(11539: في إعراب غير ظاهر، بل هو محلي في المتبوع وتقديري في التابع), Nāẓir al-Jaysh's اشتركا في عدم ظهور الإعراب لفظًا (16826). "
            "Most books list the three flat (3284) or cut the declinable word alone (11825). 'Hidden' and 'unseen' not used: nobody "
            "hides it, and the sign is unheard as much as unseen; 'invisible' is the plain opposite of the sibling's word."))
set_field("irab:411", "criterion_ar",
          "الصبان عن الشيخ خالد الأزهري (11539): والفرق بين التقديري والمحلي أن المانع في الأول من ظهور الإعراب قائم بآخر الكلمة وفي الثاني قائم "
          "بالكلمة بتمامها، قاله الشيخ خالد؛ 2135: التقديري يكون في الأسماء المعربة أو الأفعال وهو على الحرف الأخير فقط، أما المحلي فهو في الأسماء "
          "المبنية والجمل التي لها محل من الإعراب وهو على الكلمة المبنية كلها؛ 10641 مثله")
set_field("irab:411", "page",
          (f"The inflection whose sign is not heard on the ending, whatever the reason: the mirror of the visible kind, and the "
           f"user's cut ({DAY}). The first cut, by whether the sign shows, is al-Khwārizmī's (1011: ما لا يظهر فيه الإعراب على "
           "شيئين: أحدهما أن يكون مبنيًّا، والآخر أن يكون معربًا, the sentence counted with the built word); his own second cut is built "
           "against declinable, and his built side also takes the particle, the perfect and the imperative, which have no inflection "
           "at all, so it is wider than positional inflection. The books also name the genus in passing: al-Ṣabbān's إعراب غير ظاهر، "
           "بل هو محلي في المتبوع وتقديري في التابع (11539) and Nāẓir al-Jaysh's اشتركا في عدم ظهور الإعراب لفظًا (16826); Abū Ḥayyān "
           "reports a four-way split of some grammarians, ملفوظ به ومقدر ومنوي ومعتبر, whose last member is the positional and whose "
           "middle two (مقدر: الملهى; منوي: حبلى، غلامي) both fall under the implied kind here (17116; 16826). Ibn Hishām's ما لا يظهر "
           "إعرابه (11825) is the narrower phrase: it cuts the declinable word alone, so it is the implied kind and sits there. Two "
           "kinds beneath, by where the obstacle to the sign sits, Khālid al-Azharī's line as al-Ṣabbān reports it (11539: والفرق "
           "بين التقديري والمحلي أن المانع في الأول من ظهور الإعراب قائم بآخر الكلمة وفي الثاني قائم بالكلمة بتمامها، قاله الشيخ خالد). In "
           "implied inflection the word is declinable and the state is its own ending's, only unheard, because the last letter cannot "
           "carry the vowel (جاء الفتى; رأيتُ القاضيَ with the fatḥa heard but مررتُ بالقاضي with the kasra implied; كتابي). In positional "
           "inflection the word or sentence has no inflected ending at all, so the state is credited to the position it fills (جاء "
           "هؤلاءِ: هؤلاء in the position of a nominative as doer, في محل رفع فاعل; زيدٌ أبوه قائمٌ: the sentence أبوه قائمٌ in the position "
           "of a nominative as predicate). Pairing the two cuts in one axis is the spine's; the books more often list the three kinds "
           "flat (3284, 124755, 10641) or cut the declinable word alone in two (11825, 96770, 122234)."))
rep("irab:202", "criterion_ar", " — the two-level cut is 1011's; the wording is the spine's",
    " — the first cut is 1011's, the line inside the hidden side Khālid al-Azharī's (11539), their pairing the spine's")
rep("irab:202", "page",
    "Al-Khwārizmī cuts as this axis does, with the built word and the sentence on the hidden side (1011: ما لا يظهر فيه الإعراب على شيئين), and",
    "Al-Khwārizmī makes the first cut as this axis does, with the built word and the sentence on the hidden side (1011: ما لا يظهر فيه "
    "الإعراب على شيئين), though his own second cut is built against declinable and wider than ours; and")
rep("irab:202", "page", "then, for the invisible kind, by where the obstacle sits.",
    "then, for the invisible kind, by where the obstacle sits, Khālid al-Azharī's line as al-Ṣabbān reports it (11539).")
rep("irab:204", "page",
    "(11539: المانع في الأول قائم بآخر الكلمة وفي الثاني قائم بالكلمة بتمامها; 2135, 10641)",
    "(Khālid al-Azharī, as al-Ṣabbān reports it, 11539: والفرق بين التقديري والمحلي أن المانع في الأول من ظهور الإعراب قائم بآخر الكلمة "
    "وفي الثاني قائم بالكلمة بتمامها، قاله الشيخ خالد; 2135, 10641)")
set_field("irab:215", "page",
          ("The word or sentence has no inflected ending at all, so the state is credited to the position it fills (3284: تغيّر "
           "اعتباري بسبب العامل، فلا يكون ظاهرًا ولا مقدَّرًا): في محل رفع ونصب وجر وجزم, in the position of a nominative, an accusative, a "
           "genitive or a jussive. What 'in the position of a nominative' means, in al-Raḍī's words: the place is one where a "
           "declinable word, if put there, would be nominative (11539: أنها في موضع لو كان فيه اسم معرب كان إعرابه كذا; 10018: لو أن "
           "اسمًا معربًا حل محلها لكان مرفوعًا; 3284: لو حل محله معرب لكان مرفوعًا أو منصوبًا أو مجرورًا أو مجزومًا). So the test is a swap: "
           "put a declinable word in the place and read its ending. جاء هؤلاءِ: هؤلاء ends the same in every sentence; swap in a "
           "declinable noun, جاء الطلابُ, and it is nominative, so هؤلاء is in the position of a nominative as doer (في محل رفع فاعل). "
           "رأيتُ الذي قامَ: swap in رأيتُ القائمَ, accusative, so الذي is in the position of an accusative as object (في محل نصب مفعول "
           "به). رأيتُ طفلًا يبكي: the sentence يبكي describes the child; swap in one word, رأيتُ طفلًا باكيًا, accusative, so the sentence "
           "is in the position of an accusative as adjective (في محل نصب صفة; 2135; 10641's رأيتُ ضيفًا يبتسم). زيدٌ أبوه قائمٌ: the "
           "sentence أبوه قائمٌ is the predicate, and a one-word predicate there is nominative (زيدٌ قائمٌ), so the sentence is in the "
           "position of a nominative as predicate (في محل رفع خبر). The difference from implied inflection: there the word is "
           "declinable and the state is its own ending's, only unheard (الفتى), the obstacle in the last letter; here the obstacle is "
           "the whole word, which has no inflection of its own (Khālid al-Azharī as al-Ṣabbān reports it, 11539; 2135), and the "
           "position carries the state instead. Al-Ṣabbān's one phrase with all three kinds: أحمدُ ربِّي, visible on أحمد, implied on "
           "ربّ, positional on the ي (11539). One case looks like an exception, and the student will meet it in the parses: a declinable "
           "noun whose visible ending belongs to a redundant preposition is also said to be in the position of its real state, مجرور "
           "لفظًا مرفوع محلًّا (3284: ربَّ رجلٍ كريمٍ أكرمتُ, رجل an object in the position of an accusative; كفى باللهِ شهيدًا, الله the doer in "
           "the position of a nominative, the guide's step 4.3); most grammarians count it positional, while al-Raḍī's definition "
           "makes it implied, and 10018 writes مجرور لفظًا منصوب تقديرًا for it (11539: وهذا قول الأكثر، والثاني أنه تقديري لا محلي بناءً على "
           "اختصاص المحلي بالمبنيات والجمل). What carries it: the indeclinable word with an inflectional position (irab:104) and the "
           "sentence with an inflectional position (irab:331), each housed under its own axis and referred to here; the sentence "
           "quoted after القول is one of them (قال إني عبد الله: في محل نصب مفعول به, 3284, 6972)."))
set_field("irab:215", "refers_to", ["irab:104", "irab:331"])
overlay("ما-لا-يظهر-اعرابه", "Declinable word whose inflection is not visible")
gloss("موضع أثر الإعراب", "Inflection visibility", note=f"{DAY}: brought to the spine heading of irab:202 (the entry had kept the old member-list form).", append=True)

# ---- 3. quotation ----
rep("irab:208", "page",
    "(منع من ظهورها حركة الحكاية: 3284, 121373, 6975; the quotation vowel is one of the end-vowels that are not inflection, 174, 17116)",
    "(3284: منع من ظهوره حركة الحكاية; 6975 and 174: حركة حكاية; 121373 lists المحكي among the four words whose three vowels are all "
    "implied; the quotation vowel is not an inflection vowel, 174, 17116)")
t = J["irab:208"]["page"]
i = t.index("A whole sentence quoted after القول")
set_field("irab:208", "page", t[:i] + (
    "A whole sentence quoted after القول (قال إني عبد الله; قرأتُ قل هو الله أحد) has no one ending to hold a vowel, so it is given "
    "a position instead, في محل نصب, under positional inflection (3284: فهذه الجمل محكية، ومحلها النصب بالفعل قبلها فإعرابها محلي; 6972: "
    "ومحلها النصب; the moderns agree for the sentence after القول: 2099 في محل نصب مقول القول, 10641 محلها النصب). Where a quoted "
    "sentence or a quoted word stands as subject, predicate or second noun of an annexation, 10641 and 2099 treat it as one word "
    "and write the vowel of its role as implied (10641: خبر مرفوع بضمة مقدرة على آخره منع من ظهورها حركة الحكاية)."))
rep("irab:361", "page", "the noun annexed to the speaker's yāʾ, the quoted form, the word used as a name",
    "the noun annexed to the first-person yāʾ, the word quoted as it was said, the word used as a name")
rep("nahw:4", "page", "the inflection of the quoted form is the inflection outline's",
    "the inflection of the word quoted as it was said is the inflection outline's")
overlay("جمل-محكيه", "Sentence quoted as a name")
overlay("حكايه", "Quotation (word for word)")
gloss("المحكي / الحكاية", "Word quoted as it was said / quotation (word for word)")

# ---- 4. the second noun of the annexation ----
set_field("irab:195", "page",
          "The noun the annexed noun is annexed to, the second of the pair, made genitive by the annexed noun (or by the implied "
          "preposition, on the dispute): كتابُ التلميذِ، خاتمُ فضةٍ (3284); annexation as governing is housed under الأسماء العاملة › المضاف.")
set_field("irab:298", "page",
          "The annexed noun makes the second noun of the annexation genitive (or the implied preposition does; the dispute is "
          "recorded); its omission and the separation of the two nouns. The meanings of annexation (اللام، من، في) are the syntax outline's.")
rep("irab:366", "page", "an adjective after a construct describes the مضاف by default",
    "an adjective after an annexation describes the annexed noun by default")
set_field("nahw:550", "page", "The second noun of the annexation is a time or place (مكرُ الليلِ).")
rep("nahw:582", "page", "compared to the annexed-to noun", "compared to the second noun of the annexation")
RX = [
    (r"\btwo terms of annexation\b", "two nouns of the annexation"),
    (r"\btwo terms\b", "two nouns"),
    (r"\b([Ss])econd term\b", r"\1econd noun"),
    (r"\b([Ff])irst term\b", r"\1irst noun"),
]


def sweep(s):
    # 'term' is replaced only where the text is about annexation (مطلق الجمع speaks of 'the two terms' of a conjunction)
    if re.search(r"annex|iḍāfa|مضاف|إضافة|الإضافة", s, re.I):
        for rx, rp in RX:
            s = re.sub(rx, rp, s)
    s = s.replace("syntactic position", "inflectional position").replace("Syntactic position", "Inflectional position")
    return s


for key, v in list(E.items()):
    if isinstance(v, str):
        nv = sweep(v)
        if nv != v:
            overlay(key, nv)
for outline, d in P.items():
    if not isinstance(d, dict):
        continue
    for cid, rec in d.items():
        if isinstance(rec, dict) and rec.get("why"):
            nv = sweep(rec["why"])
            if nv != rec["why"]:
                LOG.append(("placements " + outline + " " + cid, rec["why"][:50], nv[:50]))
                rec["why"] = nv
gloss("الإضافة", note=None)
for t in G["terms"]:
    if t["ar"] == "الإضافة" and "where alone the second term possesses" in (t.get("note") or ""):
        t["note"] = t["note"].replace("where alone the second term possesses", "where alone the second noun possesses")
        LOG.append(("glossary note الإضافة", "second term possesses", "second noun possesses"))
gloss("المضاف إليه", note=(f"The ground ({DAY}): the books define annexation as a relation between two nouns that makes the second "
                           "of them genitive (نسبة بين اسمين توجب لثانيهما الجر: Abū Ḥayyān 16595, al-Suyūṭī 6975, al-Ṣabbān 11539), al-Ghalāyīnī "
                           "gives كتابُ التلميذِ and خاتمُ فضةٍ (3284), and the commentators name the parts 'the first is the annexed, the "
                           "second the annexed-to' (7341: والثاني مضاف إليه); a sentence standing as the second noun is reckoned as a noun "
                           "(في تأويل الاسم), so 'noun' covers pronouns and annexed-to clauses."), append=True)

# ---- 5. followers ----
overlay("جر-بالتبعيه", "Genitive as a follower")
overlay("وقوعها-في-موضع-تابع-لمنصوب", "Anna-clause as accusative follower")
overlay("وقوعها-في-موضع-تابع-لمجرور", "Anna-clause as genitive follower")
rep("irab:192", "criterion_en", "or by following a genitive (", "or as a follower of a genitive word (")
set_field("irab:191", "page",
          "النعت، التوكيد، العطف، البدل of an accusative word take its accusative by التبعية (11371: والتابع للمنصوب، وهو أربعة أشياء: النعت، "
          "والعطف، والتوكيد، والبدل): رأيتُ زيدًا العاقلَ، رأيتُ زيدًا نفسَه، رأيتُ زيدًا وبكرًا، رأيتُ زيدًا أخاك; the followers themselves: المعمول بالتبعية.")
set_field("irab:196", "page",
          "النعت، التوكيد، العطف، البدل of a genitive word take its genitive by التبعية (11371: وتابع للمخفوض; 9904: مررتُ بغلامِ زيدٍ الفاضلِ, "
          "where الفاضل is genitive as a follower): مررتُ بزيدٍ العاقلِ، مررتُ بزيدٍ نفسِه; the followers themselves: المعمول بالتبعية.")
gloss("التابع للمرفوع / للمنصوب / للمجرور",
      note=(f"The user's request ({DAY}) for a name usable as a name settles the form: 'Nominative follower', 'Accusative follower', "
            "'Genitive follower' (irab:121, 191, 196), overriding accepted u-005#34 ('Follower of a nominative word'); each sits as a "
            "kind under its row, mirroring the Ājurrūmiyya's own unparallel triad (11371: مخفوض بالحرف، ومخفوض بالإضافة، وتابع للمخفوض). "
            "'Genitive by following' not used for the kind: that English belongs to the concept جر-بالتبعية ('Genitive as a follower')."))

# ---- 6. the sentence's position ----
set_field("nahw:590", "en", "Inflectional position of the sentence",
          f"the name for an hour on {DAY}; the chapter is the glossary's third sense of إعراب, the position, not the first, and "
          "the form matches 'Inflectional position of the indeclinable word'")
old = J["irab:396"]["division_en"]
assert old == "Inflection of sentences", old
J["irab:396"]["division_en"] = "Inflectional position of the sentence"
LOG.append(("irab:396.division_en", old, "Inflectional position of the sentence"))
gloss("إعراب الجمل", "Inflectional position of the sentence",
      note=(f"{DAY}: the row's name (nahw:590, and the Sentence node's row in the inflection outline), in the form of irab:103's "
            "'Inflectional position of the indeclinable word'; its statement stays 'Sentences by inflectional position'. إعراب here "
            "is the glossary's third sense of the word, محل من الإعراب, not the first, so 'Inflection of sentences' (an hour that "
            "night) was the wrong sense; 'Inflectional position' alone is المحل. 'Sentence declension' (the user's thought) not "
            "used: the map says 'inflection' for إعراب and keeps 'declension' for الصرف (Full declension, Declension class)."))
overlay("اعراب-جمل", "Inflectional position of the sentence")

# ---- 7. affirmation ----
rep("nahw:617", "page", "Order inside: 'Capacity for truth or falsehood' first", "Order inside: 'Ability to be true or false' first")
set_field("nahw:535", "question_en", "Sentences by whether they affirm or carry a negation, a prohibition or a question")
set_field("nahw:536", "page", "The sentence free of negation and its like (قام القومُ إلا زيدًا); the default that exception and other rules refer to.")
set_field("nahw:537", "page", "The sentence that carries negation or its like, a negation (ما جاءني أحدٌ), a prohibition (لا تضربْ أحدًا) or a "
                              "question (هل جاءك أحدٌ؟); المستثنى and الابتداء بالنكرة refer to it.")

# ---- 8. the guide's fourth step ----
set_field("irab:367", "en", "Step 4: name the role", f"the name until {DAY}; inside the guide 'position' now means only the inflectional position")

for where, old, new in LOG:
    print(f"{where}: {str(old)[:100]!r} -> {str(new)[:100]!r}")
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
(HERE / "round8f_amend.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")
print("written")
