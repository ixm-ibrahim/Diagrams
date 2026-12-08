"""The user's second reply of the eighth review (2026-11-04, evening), applied by hand:
  1. 'overt' → 'visible' wherever the thing that is overt is a SIGN (inflection, sign, vowel, nunation, change, a case
     'overtly accusative'): the user: "'Visible' seems way more intuitive", and the row above already reads 'Inflection
     visibility'. 'Overt' stays where the thing is a WORD (overt noun, overt pronoun, overt an, overt doer, overt
     governor, overt negation, overt qualification): a pronoun is visible too, so 'visible noun' would mislead; 'explicit'
     is taken by الصريح. Applied to the spines (every English field and page), the glossary, the concept overlay
     (data/english.json) and the current-term lines of design/README.md.
  2. the four glossary entries that still said 'syntactic position' follow the round's decision ('inflectional position').
  3. the two headings the user found unintuitive, and the word for ركن, as decided after the naming panel
     (tools/workflows/precise/naming.js): see NAMES below.
  4. the old names recorded as alternatives (design/alts_extra.json).
Usage: python -I -X utf8 round8b_edits.py [--dry]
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

# ---- 3. the names decided after the panel (None = not yet decided; section skipped) ----
NAMES = {
    # nahw:481 الجملة الاسمية والفعلية: heading, statement (both judges: 'term' is the word the map already uses for
    # المسند إليه and المسند, Subject term and Predicate term; the statement spells the two out so that 'term' is not read as 'word')
    "opening": ("Opening term", "Sentences by their opening term, the subject term or the predicate term: a noun, a verb, or an adverbial"),
    # nahw:454 الخبر والإنشاء: heading, statement ('Truth value': the one established term, two plain words; the
    # statement says 'whether they have a truth value' so that the row is not read as sorting true from false)
    "truth": ("Truth value", "Sentences by whether they have a truth value, that is, can be true or false"),
    # ركن: 'term' (singular, plural), as in 'the two terms of the predication'
    "rukn": ("term", "terms"),
}

# ---- helpers ----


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


# ---- 1. overt → visible for the sign sense ----
def vis(m):
    o = m.group(1)
    return ("V" if o == "O" else "v") + "isible" + m.group(2)


def visly(m):
    o = m.group(1)
    return ("V" if o == "O" else "v") + "isibly" + m.group(2)


RULES = [
    (re.compile(r"\b([Oo])vert( (?:inflection|sign|signs|vowel|vowels|nunation|change|case sign|case signs)\b)"), vis),
    (re.compile(r"\b([Oo])vertly( (?:accusative|nominative|genitive|jussive|indicative)\b)"), visly),
    (re.compile(r"\b([Oo])vert(, implied,? (?:or |and )?positional\b)"), vis),
    (re.compile(r"\b([Oo])vert( or implied nunation\b)"), vis),
    (re.compile(r"\b([Oo])vert( \(by addition)"), vis),
    (re.compile(r"neither overtly, nor by implication"), lambda m: "neither visibly, nor by implication"),
    (re.compile(r"\b(the sign is|sign is|rather than|fatḥa|nominative is|inflection is not|iʿrāb is) overt\b"), lambda m: m.group(1) + " visible"),
]
WORD_SENSE = re.compile(r"\b[Oo]vert(?:ly)?[ -](?:noun|nouns|pronoun|pronouns|an|doer|subject|governor|governors|negation|qualification|particles|cause|feminine|nominative pronoun|subjunctive|preceding|, implied or semantic)")


def sweep_text(t, where):
    if not t or "vert" not in t:
        return t
    new = t
    for rx, fn in RULES:
        new = rx.sub(fn, new)
    if new != t:
        LOG.append(("overt→visible", where, t[:140], new[:140]))
    return new


FIELDS = ("en", "division_en", "question_en", "criterion_en", "page", "division_page")
for nid, n in J.items():
    for f in FIELDS:
        if n.get(f):
            n[f] = sweep_text(n[f], f"{nid}.{f}")
for k in SP:
    if SP[k][0].get("purpose_en"):
        SP[k][0]["purpose_en"] = sweep_text(SP[k][0]["purpose_en"], f"{k}.purpose_en")
for t in G["terms"]:
    for f in ("en", "note"):
        if t.get(f):
            t[f] = sweep_text(t[f], f"glossary {t['ar'][:25]}.{f}")
for key, v in list(E.items()):
    if isinstance(v, str):
        E[key] = sweep_text(v, f"english.json {key}")
# a stray: العوامل اللفظية on the subject's page are the formal governors, not overt ones
n264 = J.get("nahw:264")
if n264 and "stripped of overt governors" in (n264.get("page") or ""):
    LOG.append(("stray", "nahw:264.page", "stripped of overt governors", "stripped of formal governors"))
    n264["page"] = n264["page"].replace("stripped of overt governors", "stripped of formal governors")
# glossary notes that state the rule for the sign sense
for t in G["terms"]:
    if t["ar"] == "اللفظي (مقابل المعنوي)":
        t["note"] = t["note"].replace("against التقديري it is 'overt' (overt inflection)", "against التقديري it is 'visible' (visible inflection; 'overt' until 2026-11-04, when the user asked for the intuitive word)")
    if t["ar"] == "الظاهر (مقابل المضمر)":
        t["note"] = ("Two senses, two Englishes (2026-11-04): of a NOUN as against the pronoun, 'overt' (a pronoun is visible too, so 'visible noun' would mislead; 'explicit' is taken by الصريح); of a SIGN or inflection (الإعراب الظاهر، العلامة الظاهرة، الحركات الظاهرة، التغيير الظاهر، منصوب لفظاً), 'visible', the user's word, beside the heading 'Inflection visibility'. " + (t.get("note") or "")).strip()
    if t["ar"] == "التغيير الظاهر" and t.get("note"):
        t["note"] = "Sign sense: 'visible' since 2026-11-04 (see الظاهر). " + t["note"]
alt("irab:203", "Overt inflection", "the name until 2026-11-04; the user: 'visible' is the intuitive word, and 'explicit' is the map's word for الصريح")
alt("irab:205", "What prevents the overt sign", "the name until 2026-11-04 (evening); 'overt' → 'visible' at the user's request")
alt("sarf:286", "Overt change", "the name until 2026-11-04; 'overt' → 'visible' for every sign and change, at the user's request")

# ---- 2. the stale glossary entries ----
STALE = {
    "له محل من الإعراب": "With an inflectional position",
    "لا محل له من الإعراب": "With no inflectional position",
    "الجمل التي لها محل من الإعراب": "Sentences with an inflectional position",
    "الجمل التي لا محل لها من الإعراب": "Sentences with no inflectional position",
}
for t in G["terms"]:
    if t["ar"] in STALE and t["en"] != STALE[t["ar"]]:
        LOG.append(("glossary", t["ar"], t["en"], STALE[t["ar"]]))
        t["en"] = STALE[t["ar"]]
# the glossary note on المحل gains the plain explanation given to the user
for t in G["terms"]:
    if t["ar"] == "المحل / المحل من الإعراب":
        add = (" Plainly (2026-11-04, evening): محل is the place where something alights (حلّ); in grammar it is the slot in the sentence that the inflection system assigns a state to. A declinable noun shows that state on its ending; an indeclinable word (هذا، الذي، a pronoun) or a sentence fills the same slot but cannot show it, so the books say it is 'in the position of' that state (هذا كتابٌ: هذا في محل رفع مبتدأ; زيدٌ أبوه قائمٌ: the sentence أبوه قائم is في محل رفع خبر). Other uses of the word: محل التغيير in morphology is where a change falls (in the letters or in the pronunciation), and حلّ محلّ is to stand in for (نائب الفاعل يحل محل الفاعل).")
        if "Plainly (2026-11-04" not in (t.get("note") or ""):
            t["note"] = (t.get("note") or "") + add

# ---- 3. the names decided after the panel ----
if NAMES["opening"]:
    heading, statement = NAMES["opening"]
    n = J["nahw:481"]
    old = n["en"]
    if old != heading:
        alt("nahw:481", old, "the name until 2026-11-04 (evening); the user: 'pillar' is unintuitive")
        LOG.append(("rename", "nahw:481.en", old, heading))
        n["en"] = heading
    if statement and n.get("question_en") != statement:
        LOG.append(("rename", "nahw:481.question_en", n.get("question_en"), statement))
        n["question_en"] = statement
if NAMES["truth"]:
    heading, statement = NAMES["truth"]
    n = J["nahw:454"]
    old = n["en"]
    if old != heading:
        alt("nahw:454", old, "the name until 2026-11-04 (evening); the user: awkward")
        LOG.append(("rename", "nahw:454.en", old, heading))
        n["en"] = heading
    if statement and n.get("question_en") != statement:
        LOG.append(("rename", "nahw:454.question_en", n.get("question_en"), statement))
        n["question_en"] = statement
if NAMES["rukn"]:
    sg, pl = NAMES["rukn"]
    TP = f"{sg} of the predication"
    RX = [
        (re.compile(r"\bthe two pillars of the predication\b"), f"the two {pl} of the predication"),
        (re.compile(r"\bthe first of its two pillars\b"), f"the first of its two {pl}, the subject term or the predicate term"),
        (re.compile(r"\bby the pillar it opens with\b"), f"by the {sg} it opens with"),
        (re.compile(r"\bwhatever pillar the sentence opens with\b"), f"whatever {sg} the sentence opens with"),
        (re.compile(r"\bits third pillar\b"), f"its third {sg}"),
        (re.compile(r"\bfind its two pillars\b"), f"find its two {pl}"),
        (re.compile(r"\bOnce the pillars are found\b"), f"Once the two {pl} are found"),
        (re.compile(r"\brenames the pillars\b"), f"renames the two {pl}"),
        (re.compile(r"\bis not a pillar\b"), f"is not a {TP}"),
        (re.compile(r"\bboth pillar and extra\b"), f"both a {TP} and an extra"),
        (re.compile(r"\btakes a pillar's or an extra's role\b"), f"takes the role of a {TP} or of an extra"),
        (re.compile(r"\bstand in a pillar's or a complement's place\b"), f"stand in the place of a {TP} or of a complement"),
        (re.compile(r"\bneither a pillar nor a follower\b"), f"neither a {TP} nor a follower"),
        (re.compile(r"\bafter the pillars and the complements\b"), f"after the {pl} of the predication and the complements"),
        (re.compile(r"\bof the pillars and the complements\b"), f"of the {pl} of the predication and the complements"),
        (re.compile(r"\bpillar, complement, follower, tool\b"), f"{TP}, complement, follower, tool"),
        (re.compile(r"\ba deleted pillar\b"), f"a deleted {TP}"),
        (re.compile(r"\bThe two pillars of speech\b"), f"The two {pl} of the predication"),
    ]
    if not any(t["ar"].startswith("الركن") for t in G["terms"]):
        G["terms"].append({"ar": "الركن / ركنا الإسناد", "en": "Term of the predication",
                           "note": "2026-11-04 (evening): the two أركان of the predication are المسند إليه and المسند, the map's 'Subject term' and 'Predicate term', so ركن is 'term' and ركنا الإسناد 'the two terms of the predication'; 'pillar' (the name until that day) was unintuitive to the user. In prose the phrase is always 'term of the predication' or spelled out, since a bare 'term' reads as 'word'. The exception's third ركن, the function word, is 'its third term'."})
        LOG.append(("glossary", "الركن / ركنا الإسناد", "", "Term of the predication"))
    alt("nahw:454", "Truth capacity", "the user's suggestion, 2026-11-04; set aside for 'Truth value', the established term, with the statement guarding against the reading 'true against false'")
    alt("nahw:454", "Truth claim", "proposed by the naming panel, 2026-11-04; set aside: it moves the criterion from what the sentence admits to an act of the speaker, and بعتُ looks like a claim though the books count it performative")
    alt("nahw:481", "Opening essential element", "the naming panel's runner-up, 2026-11-04: exact, but three words beside 'Conditionality', and it renders ركن by the English of العمدة")
    for nid, n in J.items():
        for f in FIELDS:
            t = n.get(f)
            if not t or "pillar" not in t:
                continue
            new = t
            for rx, rep in RX:
                new = rx.sub(rep, new)
            if new != t:
                LOG.append(("pillar→" + sg, f"{nid}.{f}", t[:120], new[:120]))
                n[f] = new
    for t in G["terms"]:
        if t["ar"] == "العمدة" and "'pillar' rejected" in (t.get("note") or ""):
            t["note"] = t["note"] + f" ركن itself is '{sg}' (2026-11-04, evening; the user: 'pillar' is unintuitive)."

# ---- write ----
for kind, where, old, new in LOG:
    print(f"{kind:16} {where}: {old!r} -> {new!r}")
print(f"{len(LOG)} edits")
remaining = []
for nid, n in J.items():
    for f in FIELDS:
        for m in re.finditer(r"\b[Oo]vert(?:ly)?\b", n.get(f) or ""):
            ctx = (n.get(f) or "")[max(0, m.start() - 30):m.end() + 30]
            if not WORD_SENSE.search(ctx):
                remaining.append((nid, f, ctx))
print("overt left outside the word sense (check by hand):", len(remaining))
for r in remaining:
    print("   ", r)
if DRY:
    print("dry run")
    sys.exit(0)
for k in SP:
    save_json(DESIGN / f"spine-{k}.json", SP[k][0], SP[k][1])
save_json(DESIGN / "glossary.json", G, G_crlf)
save_json(MAP / "data" / "english.json", E, E_crlf)
save_json(DESIGN / "alts_extra.json", A, A_crlf)
lines = ["kind\twhere\told\tnew"] + ["\t".join(str(x).replace("\n", " ") for x in row) for row in LOG]
(HERE / "round8b_edits.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")
print("written")
