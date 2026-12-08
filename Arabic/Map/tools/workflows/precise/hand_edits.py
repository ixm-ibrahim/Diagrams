"""The hand edits of the eighth review (2026-11-04, later the same day), made before the precision sweep:
the governless word (was 'word outside government'); the 'Part of speech' rows renamed 'Types of … words';
'How words act in a sentence'; the fragment (was 'phrase'); the opening pillar (was 'sentence opening');
truth-aptness (was 'capacity for truth or falsehood'); the inflectional position (was 'syntactic position',
everywhere); what prevents the overt sign (was 'what keeps the sign from showing'); the inflectional state
(was 'case and mood'); the user's 'possession' for annexation recorded and answered; the senses of the word
الإعراب in the glossary; and the placeholders in the two guides for the rhetorical layer and the readings.
Every earlier name goes to design/alts_extra.json (by_id) so that the card still shows it.
Usage: python -I -X utf8 hand_edits.py [--dry]
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[3]
DESIGN = MAP / "design"
DRY = "--dry" in sys.argv
DAY = "2026-11-04"


def load_spine(k):
    raw = open(DESIGN / f"spine-{k}.json", encoding="utf-8", newline="").read()
    return json.loads(raw), "\r\n" in raw


def save_spine(k, sp, crlf):
    text = json.dumps(sp, ensure_ascii=False, indent=1)
    if crlf:
        text = text.replace("\n", "\r\n")
    open(DESIGN / f"spine-{k}.json", "w", encoding="utf-8", newline="").write(text + ("\r\n" if crlf else "\n"))


def index(sp):
    J = {}

    def walk(n, p):
        J[n["id"]] = (n, p)
        for c in n.get("children") or []:
            walk(c, n)
    walk(sp["root"], None)
    return J


A = json.loads((DESIGN / "alts_extra.json").read_text(encoding="utf-8"))
A.setdefault("by_id", {})
A.setdefault("by_ar", {})
G = json.loads((DESIGN / "glossary.json").read_text(encoding="utf-8"))
log = []


def alt(nid, en, src):
    lst = A["by_id"].setdefault(nid, [])
    if en and not any(x.get("en", "").lower() == en.lower() for x in lst):
        lst.append({"en": en, "src": src})


def alt_ar(key, en, src):
    lst = A["by_ar"].setdefault(key, [])
    if en and not any(x.get("en", "").lower() == en.lower() for x in lst):
        lst.append({"en": en, "src": src})


def rename(J, nid, new, src=f"the name until {DAY}"):
    n = J[nid][0]
    old = (n.get("en") or "").strip()
    if old.lower() == new.lower():
        return
    alt(nid, old, src)
    n["en"] = new
    log.append(f"{nid}\t{n.get('ar')}\t{old}\t{new}")


def set_text(J, nid, field, new):
    n = J[nid][0]
    old = n.get(field) or ""
    if old != new:
        n[field] = new
        log.append(f"{nid}\t{n.get('ar')}\t[{field}] {old[:60]}\t{new[:60]}")


def gloss(ar, en=None, note_prefix=None, note=None):
    for t in G["terms"]:
        if t.get("ar") == ar:
            if en and t.get("en") != en:
                log.append(f"glossary\t{ar}\t{t.get('en')}\t{en}")
                t["en"] = en
            if note_prefix:
                t["note"] = note_prefix + (" " + t["note"] if t.get("note") else "")
            if note is not None:
                t["note"] = note
            return t
    raise KeyError(ar)


SP = {k: load_spine(k) for k in ("irab", "nahw", "sarf")}
J = {k: index(SP[k][0]) for k in SP}
ji, jn, js = J["irab"], J["nahw"], J["sarf"]
SRC_USER = f"the name until {DAY}; replaced on the user's review of that day"

# ---- 1. the governless word (the user: a word that lacks governing is governless; what is not governed is ungoverned)
rename(ji, "irab:326", "Governless word", f"the name on {DAY} (one day); replaced by the user's 'governless'")
set_text(ji, "irab:326", "question_en", "The governless word, by what it is: a non-governing particle, or the nunation")
n326 = ji["irab:326"][0]
n326["page"] = n326["page"].replace("The nouns outside government (أسماء الأصوات)", "The governless nouns (أسماء الأصوات)")
set_text(ji, "irab:216", "question_en", "Words by their part in government: governor, governed word, or governless word")
for nid, (n, p) in ji.items():
    pg = n.get("page") or ""
    if "the ones outside government are العاطل" in pg:
        n["page"] = pg.replace("the ones outside government are العاطل", "the governless ones are العاطل")
        log.append(f"{nid}\t{n.get('ar')}\t[page] outside government\tgovernless")
SP["irab"][0]["purpose_en"] = SP["irab"][0]["purpose_en"].replace(
    "which kind of iʿrāb and in which position; where the iʿrāb shows (overt, implied, positional); governor, governed or inert;",
    "which state of iʿrāb and in which position; whether the iʿrāb is overt, implied or positional; governor, governed or governless;")
gloss("العاطل", "Governless word",
      note_prefix=f"The user's decision of {DAY} (the second review of that day): 'governless', because a word that lacks governing is governless, "
                  "while a word that is not governed would be 'ungoverned'; so the name says what the books say, that the word does not govern, "
                  "and the fact that it is not governed either is on its page. 'Word outside government' (one day) and 'idle word' stay as alternatives.")
gloss("العامل والمعمول", "Governing, governed and governless words")

# ---- 2. the 'Part of speech' rows: the user asked for 'Types of … words' (the row names the words it sorts; the card keeps 'part of speech' as the sort key)
SRC_POS = f"the heading until {DAY}; the user found 'part of speech' vague as a row heading and asked for 'types of … words'"
rename(ji, "irab:4", "Types of declinable words", SRC_POS)
rename(ji, "irab:62", "Types of indeclinable words", SRC_POS)
rename(jn, "nahw:7", "Types of words", SRC_POS)
rename(jn, "nahw:406", "Types of conditional words", SRC_POS)
rename(jn, "nahw:607", "How words act in a sentence", f"the heading until {DAY}; the user asked what about the word, and offered this")

# ---- 3. the fragment (the user: a phrase can be complete or incomplete)
rename(jn, "nahw:541", "Fragment (incomplete compound)", f"the name until {DAY}; the user: a phrase can be complete or incomplete, a fragment cannot")
set_text(jn, "nahw:541", "question_en", "Fragments by the relation of their parts")
gloss("المركب غير المفيد", "Fragment",
      note=f"The user's choice ({DAY}): a phrase can be complete or incomplete, so 'phrase' did not show the incompleteness that the Arabic names; "
           "'fragment' is the English teacher's word for a group of words that does not make a sentence. 'Phrase' stays only inside "
           "'prepositional phrase' (الجار والمجرور), a named construction; شبه الجملة is 'quasi-sentence'.")

# ---- 4. the opening pillar (the books: الجملة باعتبار صدرها, and the ṣadr is the first of the two pillars, the particles before it not counted)
rename(jn, "nahw:481", "Opening pillar", f"the heading until {DAY}; 'opening pillar' says which word counts, since the particles before it do not")
set_text(jn, "nahw:481", "question_en", "Sentences by their opening pillar: a noun, a verb, or an adverbial")
set_text(jn, "nahw:481", "criterion_en", "by the part of speech of the first of its two pillars, the particles before it not counted (Ibn Hishām: المراد بصدر الجملة المسند أو المسند إليه فلا عبرة بما تقدم عليهما من الحروف): a noun, a verb, or an adverbial standing as predicate (38149 and 121373 count the adverbial sentence; the conditional sentence is its own classification)")
alt("nahw:481", "Nominality", f"considered {DAY} for the form of 'Conditionality'; not used: it names one of three kinds (nominal, verbal, adverbial), not the criterion")

# ---- 5. truth-aptness (the books' criterion, احتمال الصدق والكذب, as one noun)
rename(jn, "nahw:454", "Truth-aptness", f"the heading until {DAY}; the user asked for one noun in the form of its sibling 'Affirmation'")
set_text(jn, "nahw:454", "question_en", "Sentences by whether they can be true or false")
set_text(jn, "nahw:454", "criterion_en", "by whether the sentence can be true or false, its speaker called truthful or lying (38149: ما يتصف قائلها بالصدق أو الكذب): the declarative sentence can, the performative cannot")
alt("nahw:454", "Illocution", f"the user's thought, {DAY}; not used: every sentence performs an illocutionary act, the declarative included, so illocution does not divide the two; Austin's own first cut, constative against performative, is by whether the sentence can be true or false")
alt("nahw:454", "Speech act", f"the user's thought, {DAY}; not used for the same reason as 'illocution'")
alt("nahw:454", "Truth value", f"considered {DAY}; 'truth-aptness' says capacity (احتمال), which is what the books state, while a declarative sentence has a truth value only once uttered")

# ---- 6. the inflectional position (the user: the Arabic is إعراب, so the English should say so)
SRC_POSN = f"the name until {DAY}; the user asked why محل من الإعراب was not rendered with 'inflection'"
rename(jn, "nahw:590", "Inflectional position", SRC_POSN)
rename(jn, "nahw:591", "Sentence with an inflectional position", SRC_POSN)
rename(jn, "nahw:592", "Sentence with no inflectional position", SRC_POSN)
rename(ji, "irab:103", "Inflectional position", SRC_POSN)
rename(ji, "irab:104", "Indeclinable word with an inflectional position", SRC_POSN)
rename(ji, "irab:105", "Indeclinable word with no inflectional position", SRC_POSN)
rename(ji, "irab:331", "Sentence with an inflectional position", SRC_POSN)
rename(ji, "irab:340", "Sentence with no inflectional position", SRC_POSN)
rename(ji, "irab:339", "As follower of a sentence with an inflectional position, or of a single word", SRC_POSN)
rename(ji, "irab:349", "Follower of a sentence with no inflectional position", SRC_POSN)
rename(ji, "irab:385", "6.1 A sentence with an inflectional position", SRC_POSN)
rename(ji, "irab:386", "6.2 A sentence with no inflectional position", SRC_POSN)
alt("irab:396", "Syntactic position", f"the division's name until {DAY}")
n396 = ji["irab:396"][0]
n396["division_en"] = "Inflectional position"
log.append("irab:396\tالجملة\t[division_en] Syntactic position\tInflectional position")
REPL = [("a syntactic position", "an inflectional position"), ("A syntactic position", "An inflectional position"),
        ("syntactic positions", "inflectional positions"), ("Syntactic positions", "Inflectional positions"),
        ("syntactic position", "inflectional position"), ("Syntactic position", "Inflectional position")]
n_rep = 0


def sweep(n):
    global n_rep
    for f in ("en", "question_en", "criterion_en", "division_en", "page", "division_page"):
        v = n.get(f)
        if isinstance(v, str) and "yntactic position" in v:
            for a, b in REPL:
                v = v.replace(a, b)
            n[f] = v
            n_rep += 1
    for c in n.get("children") or []:
        sweep(c)


for k in SP:
    sweep(SP[k][0]["root"])
log.append(f"(all)\t\t[text] syntactic position → inflectional position in {n_rep} fields")
gloss("المحل / المحل من الإعراب", "Inflectional position",
      note=f"The user's question ({DAY}): the Arabic is إعراب, so the English should say so. The position in the sentence that would carry an "
           "inflection if a single declinable word stood in it; a sentence or an indeclinable word standing there is 'in the position of' a "
           "nominative, an accusative, a genitive or a jussive (في محل رفع، نصب، جر، جزم). 'Syntactic position' (until that day) stays as an alternative.")
gloss("إعراب الجمل", "Sentences by inflectional position")
gloss("مواقع الجملة من الإعراب", "Inflectional positions a sentence can fill")
gloss("الإعراب", note=f"Four uses of the word in the books, each with its own English ({DAY}): (1) the phenomenon, the change of a word's ending with its governor, "
                      "which is inflection, and its opposite indeclinability (البناء); (2) the exercise, stating a word's part of speech, its role, its state and "
                      "its sign, which is parsing (the guide 'How to parse a word or a sentence'); the English keeps the two apart, since to inflect a word is to "
                      "give it its ending, the speaker's act, and to parse it is to state what the ending and the position show, the student's act; (3) محل من الإعراب, "
                      "the position in the sentence that would carry an inflection, which a sentence or an indeclinable word holds, the inflectional position "
                      "(في محل رفع = in the position of a nominative); (4) علم الإعراب, the science, which three books use for النحو, syntax.")

# ---- 7. implied inflection: what prevents the overt sign (the user: 'show' and 'keep' were vague; 'prevent', 'visibility', 'explicit')
rename(ji, "irab:205", "What prevents the overt sign", f"the heading until {DAY}; the user found 'keep' and 'show' vague")
set_text(ji, "irab:205", "question_en", "Implied inflection by what prevents the overt sign")
set_text(ji, "irab:205", "criterion_en", "a weak ending (the vowel impossible on an alif, heavy on a wāw or yāʾ), annexation to the first-person yāʾ (the ending taken by the kasra that suits the yāʾ), quotation (the wording retained as quoted), or use as a name (the form retained as named)")
set_text(ji, "irab:210", "criterion_en", "how much of the word's inflection is implied rather than overt: the whole of it (all three vowels), two of the vowels, the ḍamma only, or the sukūn")
set_text(ji, "irab:202", "question_en", "Inflection by its visibility: overt, implied, or positional")
set_text(ji, "irab:202", "criterion_en", "whether the sign is overt on the spoken ending, implied on it, or assigned to the word's position")

# ---- 8. the inflectional state (the user: the criterion of 'Case and mood' was not clear beside 'Inflection visibility')
rename(ji, "irab:106", "Inflectional state", f"the heading until {DAY}; the user asked for a heading that names the criterion like its sibling 'Inflection visibility'")
alt("irab:106", "Signs of inflection", f"the user's thought, {DAY}; not used: the signs (the vowels and letters that mark the state) are the heading of the declinable word's own classification, 'Signs of inflection'")
n106 = ji["irab:106"][0]
n106["ar"] = "أنواع الإعراب (الحالة الإعرابية)"
set_text(ji, "irab:106", "question_en", "Inflection by its state: nominative, accusative, genitive, or jussive")
set_text(ji, "irab:106", "criterion_en", "which of the four states the governor puts the ending in: nominative (رفع), accusative (نصب), genitive (جر), jussive (جزم); a noun takes the first three and a verb the first, the second and the fourth; each state has its primary sign and its substitutes")
set_text(ji, "irab:404", "question_en", "The inflection itself, classified two ways: by its state, and by its visibility")
set_text(ji, "irab:404", "criterion_en", "what is classified is the inflection itself, not the unit that carries it: by its state (nominative, accusative, genitive, jussive) and by its visibility (overt, implied, positional)")
n404 = ji["irab:404"][0]
n404["page"] = n404["page"].replace("11371 calls the four cases and moods أقسام الإعراب", "11371 calls the four states أقسام الإعراب")
gloss("أنواع الإعراب", "Inflectional state",
      note=f"The user's review ({DAY}): 'case and mood' (the English split, case for the noun and mood for the verb) did not name one criterion; the modern books' "
           "الحالة الإعرابية names it, the state the governor puts the ending in: nominative, accusative, genitive, jussive. The books' heading أنواع الإعراب is "
           "kept beside it in the Arabic. 'Case and mood' stays as an alternative.")
G["terms"].append({"ar": "أقسام الإعراب", "en": "Kinds of inflection",
                   "note": f"The classification of classifications at the inflection root ({DAY}): the two ways the books classify the inflection itself, by its state and by its visibility."})

# ---- 9. annexation: the user's 'possession' recorded and answered
alt_ar("اضافه", "Possession", f"the user's thought, {DAY}; not used: annexation is wider than possession (see the glossary)")
alt_ar("اضافه", "Possessive construction", f"the user's thought, {DAY}; not used for the same reason")
gloss("الإضافة", note=f"'Possession' (the user's thought, {DAY}) is not used: annexation is wider than possession, covering the three relations the books give it, "
                      "in the sense of li- (كتابُ زيدٍ, where alone the second term possesses), of min (خاتمُ فضةٍ, a ring of silver) and of fī (مكرُ الليلِ, plotting by night), "
                      "and the false annexation of an adjective (حسنُ الوجهِ), where nothing is possessed; 'annexation' is the English of Wright and of Haywood and Nahmad, "
                      "'construct' the Semitists' word.")

# ---- 10. the two guides: 'parse', and the placeholders for the readings and the rhetorical layer
g353 = ji["irab:353"][0]
g353["page"] = (g353["page"]
                .replace("the sentence-first companion, how to find a word's place in the sentence, sits under the syntax root.",
                         "the sentence-first companion, how to find each word's role in the sentence, sits under the syntax root.")
                + " The English of the title is 'parse', not 'inflect': to inflect a word is to give it its ending, the speaker's act; to parse it is to "
                  "state what its ending and its position show, the student's act; the Arabic إعراب names both, and this guide is the second. Two placeholders "
                  f"were added on {DAY} for what the Qurʾān will ask of the procedure: 7.6, for the readings, since a parse holds for the reading it is made on; "
                  "and step 8, for the rhetorical layer, which takes a finished parse and asks why the sentence is built as it is. Neither changes the seven "
                  "steps: rhetoric presupposes the parse, and the readings multiply the texts parsed, not the moves.")
s388 = ji["irab:388"][0]
s388["children"] = (s388.get("children") or []) + [{
    "id": "irab:410", "ar": "٧.٦ الكلمة القرآنية: أعرِب على القراءة التي تقرأ بها (موضع محجوز)",
    "en": "7.6 A Qurʾānic word: parse the reading you recite (placeholder)", "type": "step", "placeholder": True, "ids": [], "books": [6972],
    "page": "A placeholder, to be built from the books of readings and of Qurʾānic parsing. A reading (قراءة) can change a word's state, and with it its role: "
            "in فتلقى آدمُ من ربه كلماتٍ the common reading makes Adam the doer and the words the object, and Ibn Kathīr's reading (آدمَ … كلماتٌ) the reverse; "
            "in وأرجلَكم the accusative joins the feet to what is washed and the genitive (وأرجلِكم) to what is wiped, or makes them genitive by proximity. "
            "So a parse holds for the reading it is made on, and the books of إعراب القرآن state the reading before parsing it; Ibn Hishām's rule for the "
            "parser of the Qurʾān, to give only the reading one believes intended (6972, step 7.5), presupposes that the readings are known. What this step "
            "will hold once built: which readings count, which of their differences bear on the parse (a vowel of the ending, a doubled or single letter, "
            "a deleted or added word), and the rule that a parse is not rejected for contradicting a reading. The two examples are the ones every book of "
            "Qurʾānic parsing uses; they are to be checked against the library's own copies when the step is built.",
}]
log.append("irab:410\t٧.٦ الكلمة القرآنية\t(new)\t7.6 A Qurʾānic word: parse the reading you recite (placeholder)")
step8 = {
    "id": "irab:407", "ar": "الخطوة ٨: علِّل اختيار التركيب (البلاغة؛ موضع محجوز)",
    "en": "Step 8: explain the choice of construction (rhetoric; placeholder)", "type": "step", "placeholder": True, "ids": [], "books": [],
    "page": "A placeholder for the layer above parsing, to be built from the books of rhetoric (المعاني، البيان، البديع) when they are read. Parsing ends at "
            "step 7: the parse of a word does not change with the eloquence of its text, and the Qurʾān is parsed by the same seven steps as a line of prose; "
            "what changes is how much of the construction asks for an explanation. The science of meanings (علم المعاني) takes a parsed sentence and asks why it "
            "is built as it is and not otherwise: why the predicate is a noun rather than a verb, why a word is fronted (التقديم والتأخير), mentioned or left out "
            "(الذكر والحذف), definite or indefinite (التعريف والتنكير), why the sentence is restricted (القصر), joined to the one before or separated from it "
            "(الفصل والوصل), long or short for its meaning (الإيجاز والإطناب والمساواة). Each of these presupposes the parse and adds nothing to it: a fronted "
            "object is still the object. So the procedure is not expected to grow new steps for the single word; it gains this step, which asks its questions "
            "of the finished parse, and the step will hold one sub-step per question of المعاني once the rhetoric outline exists, each pointing into it.",
    "children": [
        {"id": "irab:408", "ar": "٨.١ لِمَ هذا النظم دون غيره (علم المعاني؛ موضع محجوز)",
         "en": "8.1 Why this arrangement and not another (the science of meanings; placeholder)", "type": "step", "placeholder": True, "ids": [], "books": [],
         "page": "To be built. The questions the science of meanings asks of a parsed sentence, in the books' order: the states of the predication "
                 "(أحوال الإسناد الخبري: the purpose of telling, the strengthening of a statement for a doubting or denying hearer), of the subject-term "
                 "(أحوال المسند إليه: its mention or omission, definiteness, fronting), of the predicate-term (أحوال المسند), of the verb's complements "
                 "(متعلقات الفعل), restriction (القصر), performative speech (الإنشاء), joining and separation (الفصل والوصل), and concision, amplitude and "
                 "the mean (الإيجاز والإطناب والمساواة). Each takes the roles found by the parse as given and asks what the speaker gained by them."},
        {"id": "irab:409", "ar": "٨.٢ ما يغيره المجاز في الإعراب وما لا يغيره (علم البيان؛ موضع محجوز)",
         "en": "8.2 What figurative use changes in the parse, and what it does not (the science of figurative expression; placeholder)", "type": "step",
         "placeholder": True, "ids": [], "books": [],
         "page": "To be built. The one point where the science of figurative expression (علم البيان) touches the parse: a figurative predication "
                 "(المجاز العقلي: جرى النهرُ، بنى الأميرُ المدينةَ) keeps its parse, the river is the doer and the prince is the doer, while the sense is "
                 "figurative, and the parser must not change the parse to suit the sense; a metaphor is parsed as the word it is (in رأيتُ أسدًا يرمي the "
                 "lion is a direct object whatever it stands for), and a metonymy likewise. The parse records the word; the rhetoric records the transfer."},
    ],
}
g353["children"] = (g353.get("children") or []) + [step8]
for s in (step8, *step8["children"]):
    ji[s["id"]] = (s, g353)
    log.append(f"{s['id']}\t{s['ar'][:30]}\t(new)\t{s['en']}")
g576 = jn["nahw:576"][0]
g576["children"] = (g576.get("children") or []) + [{
    "id": "nahw:618", "ar": "الخطوة ٥: ما يزيده النظم على المعنى (البلاغة؛ موضع محجوز)",
    "en": "Step 5: what the arrangement adds to the meaning (rhetoric; placeholder)", "type": "step", "placeholder": True, "ids": [], "books": [],
    "page": "A placeholder, to be built when the rhetoric outline exists. Once each word's role is found, the science of meanings (علم المعاني) asks what the "
            "speaker gained by this arrangement rather than another: the roles are the same in زيدٌ قام and قام زيدٌ, the subject-term and its predicate-term, "
            "and the difference between them, the strengthening or the particularizing that fronting the subject-term brings, is rhetoric's question, not "
            "syntax's. The roles found in steps 1 to 4 are this step's input; it is not expected to change them.",
}]
log.append("nahw:618\tالخطوة ٥\t(new)\tStep 5: what the arrangement adds to the meaning (rhetoric; placeholder)")

print("\n".join(log))
if DRY:
    print("dry run")
    sys.exit(0)
for k in SP:
    save_spine(k, SP[k][0], SP[k][1])
(DESIGN / "alts_extra.json").write_text(json.dumps(A, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
(DESIGN / "glossary.json").write_text(json.dumps(G, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
(Path(__file__).resolve().parent / "hand_edits.tsv").write_text("\n".join(log) + "\n", encoding="utf-8")
print(f"{len(log)} edits written")
