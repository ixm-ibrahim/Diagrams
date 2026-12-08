"""The user's seventh reply of the eighth review (2026-11-05), applied by hand and by table:
  A. The English-name conflict sweep (tools/workflows/precise/round8g_conflicts.json, 216 renames from a 257-agent
     workflow: 67 judges over 798 collision groups, a skeptic on each of the 190 flagged; the overrides in the table
     are the skeptics' better names and one row-parallel fix). Every rename asserts the old value it replaces.
  B. Point 2 of the reply ('I still don't understand the difference', الفتى against هؤلاء): the pages of Invisible,
     Implied and Positional inflection (irab:411, 204, 215) and the glossary entries المبني, الإعراب المحلي get the
     books' own line, with two new glossary entries (حركة البناء, حركة الإعراب).
  C. Points 1 and 7 ('why can't we use inflect again?'): 'parse' leaves every heading for the inflection family
     (irab:394 and the guide's title and steps); the page prose follows from tools/workflows/precise/round8g_pages.json
     (written by the page-rewrite workflow and checked by a verifier per batch); glossary الإعراب sense (2) and the
     views.json introduction follow.
  D. Points 3, 4, 5 (quotes, annexation, follower): names from the naming panel (tools/workflows/precise/round8g_panel.json),
     applied in NAMES below once decided.
Usage: python -I -X utf8 round8g_edits.py [--dry]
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
MISS = []
DAY = "2026-11-05"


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
V, V_crlf = load_json(MAP / "data" / "views.json")
GI = {t["ar"]: t for t in G["terms"]}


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
    t = GI.get(ar)
    if t is None:
        assert en is not None, ar
        t = {"ar": ar, "en": en, "note": note or ""}
        G["terms"].append(t)
        GI[ar] = t
        LOG.append(("glossary " + ar, "", en))
        return
    if en is not None and t["en"] != en:
        LOG.append(("glossary " + ar, t["en"], en))
        t["en"] = en
    if note is not None:
        new = ((t.get("note") or "").rstrip() + " " + note).strip() if append else note
        if new != (t.get("note") or ""):
            LOG.append(("glossary note " + ar, (t.get("note") or "")[:80], new[:80]))
            t["note"] = new


def overlay(key, new):
    if E.get(key) != new:
        LOG.append(("english.json " + key, E.get(key, ""), new))
        E[key] = new


# ---------------------------------------------------------------- A. the conflict sweep
TABLE = json.load(open(HERE / "round8g_conflicts.json", encoding="utf-8"))["fixes"]
FIELDS = ("en", "question_en", "division_en", "criterion_en")


def node_field_matching(n, old):
    """The field of n whose value is old (exactly, else ignoring case)."""
    for f in FIELDS:
        if (n.get(f) or "") == old:
            return f
    for f in FIELDS:
        if (n.get(f) or "").lower() == (old or "").lower():
            return f
    return None


for fx in TABLE:
    src, at, old, new = fx["src"], fx["at"], fx.get("from_en"), fx["to_en"]
    why = f"{DAY}, conflict sweep {fx['gid']}: {fx['reason']}"
    if src == "concept":
        cur = E.get(at)
        if old is not None and cur is not None and cur != old and cur.lower() != old.lower():
            MISS.append((fx["gid"], at, f"overlay reads {cur!r}, judge saw {old!r}"))
            continue
        overlay(at, new)
    elif src == "glossary":
        t = GI.get(at)
        if t is None:
            MISS.append((fx["gid"], at, "no glossary entry"))
            continue
        if old is not None and t["en"] != old and t["en"].lower() != old.lower():
            if old in t["en"]:  # the judge quoted one half of a 'Proverb / proverbial …' entry
                new = t["en"].replace(old, new)
            else:
                MISS.append((fx["gid"], at, f"glossary reads {t['en']!r}, judge saw {old!r}"))
                continue
        gloss(at, new, f"{DAY}: {fx['reason']}", append=True)
    elif src.startswith("list member"):
        member_ar = src[len("list member ("):-1]
        n = J[at]
        hit = [m for m in (n.get("members") or []) if m.get("ar") == member_ar]
        if not hit:
            MISS.append((fx["gid"], at, f"no member {member_ar}"))
            continue
        m = hit[0]
        if m.get("en") != old:
            MISS.append((fx["gid"], at, f"member reads {m.get('en')!r}, judge saw {old!r}"))
            continue
        LOG.append((f"{at} member {member_ar}", m["en"], new))
        m["en"] = new
    elif "/" in at and at.split("/", 1)[1] != "row":
        nid, member_ar = at.split("/", 1)
        n = J[nid]
        hit = [m for m in (n.get("members") or []) if m.get("ar") == member_ar]
        if not hit or hit[0].get("en") != old:
            MISS.append((fx["gid"], at, "member not found or changed"))
            continue
        LOG.append((f"{nid} member {member_ar}", old, new))
        hit[0]["en"] = new
    else:
        nid = at.split("/")[0]
        n = J.get(nid)
        if n is None:
            MISS.append((fx["gid"], at, "no node"))
            continue
        if src in ("criterion_en", "question_en", "question"):
            field = "question_en" if src == "question" else src
            if old is not None and (n.get(field) or "") != old:
                MISS.append((fx["gid"], at, f"{field} reads {n.get(field)!r}"))
                continue
        elif at.endswith("/row"):
            field = "division_en"
            if (n.get(field) or "") != old:
                field = node_field_matching(n, old)  # an axis's row is its own question line
                if field is None:
                    MISS.append((fx["gid"], at, f"division_en reads {n.get('division_en')!r}"))
                    continue
        else:
            field = node_field_matching(n, old)
            if field is None:
                MISS.append((fx["gid"], at, f"no field reads {old!r}; en={n.get('en')!r}"))
                continue
        set_field(nid, field, new, why if field == "en" else "")
        if fx.get("ar"):
            LOG.append((nid + ".ar", n.get("ar"), fx["ar"]))
            n["ar"] = fx["ar"]

# the glossary rows that the conflict table renamed and whose spine twins must follow (one Arabic, one English)
for ar, nid, field in (("أحوال العامل", "irab:311", "division_en"),):
    t = GI.get(ar)
    if t and J[nid].get(field) != t["en"]:
        LOG.append((nid + "." + field, J[nid].get(field), t["en"]))
        J[nid][field] = t["en"]

# ---------------------------------------------------------------- C (first half). the page prose, parse -> inflect
# applied before B so that B's paragraphs are appended to the rewritten pages, not overwritten by them
PAGES = HERE / "round8g_pages.json"
if PAGES.exists():
    for nid, page in json.load(open(PAGES, encoding="utf-8")).items():
        if nid in J and (J[nid].get("page") or "") != page:
            LOG.append((nid + ".page", (J[nid].get("page") or "")[:60], page[:60]))
            J[nid]["page"] = page
else:
    print("NOTE: round8g_pages.json not present; page prose not swept")

# ---------------------------------------------------------------- B. الفتى against هؤلاء (point 2)
TEST_411 = (
    " How the student tells the two apart (the user's question, " + DAY + "): ask first what kind of word it is, declinable or "
    "indeclinable, and only then look at its last letter (36130: هل هي مبنية أو معربة؟ إذا كانت معربة حينئذٍ نقول: هل الحرف "
    "الأخير قابل لظهور الحركة أو لا؟). الفتى is declinable: its state changes with the governor exactly as زيد's does, "
    "nominative as doer, accusative as object, genitive after a preposition, and only the alif refuses to carry the vowel "
    "(6970: ذات الألف لا تقبل الحركة لذاتها; 23018: لأن الألف لا تحرك أبدًا), so the vowel is there, unheard, and the books "
    "count it inflection (6969: وتلك الحركات المقدرة إعراب كما أن الحركات الظاهرة في آخر زيد إعراب). The proof that the "
    "vowel exists is the dual, where the alif goes back to its origin and the vowel appears on it: فَتَيانِ, عَصَوانِ (6986: "
    "ظهرت الحركة لما عاد الحرف إلى أصله; 8570; 10641). هؤلاء is indeclinable: its ending never changes with the governor at "
    "all, جاء هؤلاءِ، رأيتُ هؤلاءِ، مررتُ بهؤلاءِ (132514; 9976: بقيت كلمة هذا دون تغيير رغم تغير العوامل نفسها), so there "
    "is no state of its own to be hidden; the kasra it ends in is a vowel of indeclinability, not a vowel of inflection "
    "(11539: المقدر هنا حركة بناء لا حركة إعراب; Sībawayh's two sets of names, 13301: رفع ونصب وجر for inflection, ضم وفتح "
    "وكسر for the fixed ending), and the state the sentence needs is credited to the position the word fills (10018: لو أن "
    "اسمًا معربًا حل محلها لكان منصوبًا بالفتحة، ولذلك يقال في إعرابها إنها مبنية على الكسرة في محل نصب). So the two are "
    "not two reasons why a vowel cannot be heard: in the first the vowel is there and the letter blocks it, in the second "
    "there is no inflection vowel to block. The definition of indeclinability is written to keep الفتى out: لزوم آخر "
    "الكلمة حركةً أو سكونًا لغير عاملٍ أو اعتلال, where 'nor a weak letter' is added for exactly this word (11539: قوله أو "
    "اعتلال خرج به نحو الفتى; 11742; 174; 9988). And the last letter decides nothing by itself: هذا ends in an alif like "
    "الفتى, yet it is indeclinable on sukūn, not declinable with an implied vowel, because it is a demonstrative (36087: "
    "خرج المبني فلا يكون المقصور مبنيًّا كـ ذا اسم إشارة، لأنه مبني والمقصور معرب; 6969; 150600: لم تظهر الحركة في ذلك "
    "لأنه اسم إشارة)."
)
KASRA_215 = (
    " Why هؤلاء ends in a kasra (the user's question, " + DAY + "): demonstratives are indeclinable because they do the work "
    "of a particle, pointing being a meaning a particle ought to have been coined for (9904: ما أشبه حرفًا غير موجود; 174: "
    "إذ الإشارة معنى من المعاني فمن حقها أن يوضع لها حرف; 3284), so their endings are fixed on whatever the Arabs said "
    "(36954: اسم الإشارة مبني على ما سُمع عن العرب; 12933). The default fixed ending is sukūn (36130: الأصل في المبني أن "
    "يُسكَّن), which is what ذا and ذي take, and the shortened هؤلا too (6969; 18273). In هؤلاء the hamza follows a long "
    "alif, which is always vowelless, so a vowelless hamza would make two vowelless letters meet, and the Arabs broke the "
    "meeting with the kasra, the default breaker, as in أمسِ (18262: وحُرِّك آخره بالكسر للمعنى الذي كُسرت له سين أمس، ولولا "
    "ذلك لكان ساكنًا; 13301: وكان القياس أن تكون ساكنة على أصل البناء، وإنما كُسرت لالتقاء الساكنين; 36130; 9134, which "
    "adds that some Arabs chose the ḍamma of the first letter instead). That kasra is a vowel of indeclinability and never "
    "a genitive sign (8570: الفتح والضم والكسر والسكون علامات بناء، والنصب والرفع والجر والجزم علامات إعراب), which is why "
    "the written inflection of جاء هؤلاءِ reads 'indeclinable on kasra in the position of a nominative as doer' (10641: "
    "مبنية على الكسر في محل رفع فاعل; 9976) and never 'genitive'. The same holds of every indeclinable word: its vowel, if "
    "it has one, is a vowel of indeclinability, so nothing is implied on it, and the judgement falls on its position "
    "(11539: المبنيات إنما يُحكم على محلها فلا يقدر فيها; 174; 13301: إنما يُحكم على محلها بالرفع والنصب والخفض)."
)
PROOF_204 = (
    " The word with implied inflection is declinable: it has a state of its own that changes with the governor (11539: "
    "ليدخل التغيير لفظًا كما في زيد وتقديرًا كما في الفتى), and only the sign is unheard, impossible on an alif (التعذر: "
    "36087: لو حاول أن يأتي بالفتحة على الألف لم يستطع; 17673; 7368: فاعل مرفوع بضمة مقدرة على الألف منع من ظهورها "
    "التعذر), heavy on a wāw or yāʾ (الثقل), or displaced by another vowel the ending must carry (غلامي: 36130: إعراب "
    "تقديري لا لذات الحرف وإنما لما عرض للحرف). Two proofs that the state is really there: the dual and the broken plural "
    "bring the hidden letter back with its vowel (فَتَيانِ، فِتْيان; عَصَوانِ: 8570; 6986; 10641), and one and the same word "
    "in the three positions is read with three different implied vowels (9985: بلفظ واحد في الأحوال الثلاثة والتقدير "
    "مختلف; 18115). That is what separates it from the indeclinable word, whose ending never changes and which takes a "
    "position instead (هؤلاء; see Positional inflection), and the definition of indeclinability says so in one clause, "
    "لغير عامل أو اعتلال (11539: خرج به نحو الفتى)."
)
for nid, add in (("irab:411", TEST_411), ("irab:215", KASRA_215), ("irab:204", PROOF_204)):
    pg = J[nid].get("page") or ""
    if add.strip() not in pg:
        J[nid]["page"] = pg.rstrip() + add
        LOG.append((nid + ".page", pg[-60:], "…" + add[:80]))

gloss("حركة البناء", "Vowel of indeclinability",
      f"New entry ({DAY}, the user's question on هؤلاء): the vowel an indeclinable word's ending is fixed on (هؤلاءِ on kasra, "
      "حيثُ on ḍamma, أينَ on fatḥa), against the vowel of inflection, which a governor brings and takes away. Sībawayh keeps two "
      "sets of names for the two (13301: حركات الإعراب رفعًا ونصبًا وجرًّا وجزمًا، وحركات البناء ضمًّا وفتحًا وكسرًا ووقفًا; 8570), "
      "and the commentators say outright that nothing is implied on an indeclinable word, since its vowel is a vowel of "
      "indeclinability, not of inflection, and the judgement falls on its position (11539, 174: المقدر هنا حركة بناء لا حركة "
      "إعراب). 'Building vowel' not used: the map says indeclinability for البناء.")
gloss("حركة الإعراب", "Vowel of inflection",
      f"New entry ({DAY}): the vowel a governor brings to a declinable word's ending, heard (زيدٌ) or implied (الفتى); its pair is "
      "the vowel of indeclinability (حركة البناء). Sībawayh names the two sets differently (13301; 8570).")
gloss("المبني", note=(
    f" {DAY} (the user's question on الفتى against هؤلاء): the test is the kind of word first, the last letter second (36130). An "
    "indeclinable word's ending never changes with the governor (9976; 132514), so its vowel, if it has one, is a vowel of "
    "indeclinability and nothing is implied on it; the state the sentence needs is credited to its position (11539, 174). The "
    "definition لزوم آخر الكلمة حركةً أو سكونًا لغير عاملٍ أو اعتلال keeps الفتى out by its last clause (11539: خرج به نحو الفتى), "
    "and هذا, alif-final like الفتى, is indeclinable on sukūn because it is a demonstrative (36087)."), append=True)
gloss("الإعراب المحلي", note=(
    f" {DAY}: why هؤلاء ends in a kasra: demonstratives are indeclinable for doing a particle's work (9904, 174), the default "
    "fixed ending is sukūn, and in هؤلاء the vowelless alif before the hamza would make two vowelless letters meet, so the "
    "kasra breaks the meeting, as in أمسِ (18262, 13301, 36130); it is a vowel of indeclinability, never a genitive sign (8570), "
    "so the written inflection says 'indeclinable on kasra in the position of a nominative as doer' (10641)."), append=True)
gloss("الإعراب التقديري / المقدر", note=(
    f" {DAY}: the word is declinable and the state is its own; the dual brings the hidden letter back with its vowel (فَتَيانِ, "
    "عَصَوانِ: 8570, 6986, 10641), and the same word in three positions carries three implied vowels (9985)."), append=True)

# ---------------------------------------------------------------- C. 'inflect' for 'parse' (points 1 and 7)
set_field("irab:394", "en", "Unit of inflection",
          f"the name until {DAY}; the user: 'Units of parsing is weird, for the same reason how to parse felt weird'; the map's word for إعراب is inflection")
set_field("irab:394", "question_en", "The unit whose inflection is worked out: a single word, on its own ending, or a sentence, by its inflectional position")
set_field("irab:394", "criterion_en", "whether the unit is a single word, whose own ending carries the state, or a sentence, which holds an inflectional position only when it can be construed as a single word")
set_field("irab:353", "en", "How to work out the inflection of a word or a sentence, and name its role",
          f"the name until {DAY}; the user asked for 'inflect': the noun is taken everywhere, the bare verb stays the governor's (a sentence, a built word or a particle cannot be inflected, but its inflection can be worked out)")
alt("irab:353", "How to inflect a word or a sentence: find its role and its state", f"considered {DAY} and not taken: 'then inflect the sentences' (step 6) and 'inflect هؤلاء' (step 2.1) would say what cannot be done; in the books the bare أعرب is the governor's act (فأعرب ليت خبرًا), which the map already calls 'inflected by the governor'")
set_field("irab:384", "en", "Step 6: then work out the inflectional position of the sentences and quasi-sentences", f"the name until {DAY}")
set_field("irab:388", "en", "Step 7: when the word can be taken in more than one way", f"the name until {DAY}; أكثر من وجه is more than one answer, not more than one method")
set_field("irab:390", "en", "7.2 Prefer the default and the apparent: which way wins when two fit", f"the name until {DAY}")
set_field("irab:393", "en", "7.5 Otherwise record both ways", f"the name until {DAY}")
set_field("irab:410", "en", "7.6 A Qurʾānic word: work out its inflection according to the reading you recite (placeholder)", f"the name until {DAY}")
set_field("irab:409", "en", "8.2 What figurative use changes in the role and the inflection, and what it does not (the science of figurative expression; placeholder)", f"the name until {DAY}")

t = GI["الإعراب"]
old_note = t["note"]
new_note = re.sub(
    r"\(2\) the exercise, stating a word's part of speech, its role, its state and its sign, which is parsing \(the guide 'How to parse a word or a sentence: name its role and its inflection'; 'parse' in its old school sense, to state each word's part of speech, inflectional form and relation, which is what a written إعراب does \(فاعل مرفوع بالضمة\), not the computing sense\); the English keeps the two apart, since to inflect a word is to give it its ending, the speaker's act, and to parse it is to state what the ending and the position show, the student's act;",
    "(2) the exercise, which the map calls working out the inflection and never 'parsing' (the guide 'How to work out the inflection of a word or a sentence, and name its role'): for a word, stating its part of speech, its role, its state and its sign (فاعل مرفوع بالضمة), for a particle its kind, its meaning and what it governs (6972: بيّن نوعه ومعناه وعمله), and for a sentence the inflectional position it holds or that it holds none; the noun is the same English as sense (1) because the Arabic is one word for both, as the user asked (" + DAY + ": 'why can't we use inflect again?'), while the bare verb 'inflect' stays the governor's act (يُعرَب على حسب العوامل, 'inflected by the governor'; 16826: فأعرب ليت خبرًا), so the student works out the inflection and does not 'inflect' the word, since a sentence, a built word (هؤلاء) and a particle cannot be inflected though their إعراب can be worked out; 'parse', the English until then, was dropped because every other heading says inflection;",
    old_note)
if new_note != old_note:
    t["note"] = new_note
    LOG.append(("glossary note الإعراب", "sense (2) parsing", "sense (2) inflecting"))
else:
    MISS.append(("C", "glossary الإعراب", "sense (2) sentence not found"))


def sweep_views(obj):
    changed = 0
    if isinstance(obj, dict):
        for k, v in obj.items():
            if isinstance(v, str) and re.search(r"\bpars", v, re.I):
                nv = v.replace("What is parsed", "The unit whose inflection is worked out").replace("how to parse", "how to work out the inflection of")
                nv = re.sub(r"\bthe parsing guide\b", "the inflection guide", nv)
                nv = re.sub(r"\bparsing\b", "working out the inflection", nv)
                nv = re.sub(r"\bparsed\b", "worked out", nv)
                nv = re.sub(r"\bparse\b", "work out the inflection of", nv)
                if nv != v:
                    obj[k] = nv
                    LOG.append(("views.json " + k, v[:60], nv[:60]))
                    changed += 1
            else:
                changed += sweep_views(v)
    elif isinstance(obj, list):
        for x in obj:
            changed += sweep_views(x)
    return changed


sweep_views(V)

# ---------------------------------------------------------------- D. the naming panel (points 3, 4, 5)
PANEL = HERE / "round8g_panel.json"
NAMES = json.load(open(PANEL, encoding="utf-8")) if PANEL.exists() else None
if NAMES is None:
    print("NOTE: round8g_panel.json not present; points 3, 4, 5 not applied")
else:
    for item in NAMES["edits"]:
        kind = item["kind"]
        if kind == "node":
            set_field(item["id"], item.get("field", "en"), item["to"], item.get("why", ""))
            if item.get("ar"):
                LOG.append((item["id"] + ".ar", J[item["id"]].get("ar"), item["ar"]))
                J[item["id"]]["ar"] = item["ar"]
        elif kind == "glossary":
            gloss(item["ar"], item.get("to"), item.get("note"), append=item.get("append", True))
        elif kind == "overlay":
            overlay(item["key"], item["to"])
        elif kind == "alt":
            alt(item["id"], item["en"], item["src"])
        elif kind == "page":
            n = J[item["id"]]
            pg = n.get("page") or ""
            if item["from"] in pg:
                n["page"] = pg.replace(item["from"], item["to"])
                LOG.append((item["id"] + ".page", item["from"][:60], item["to"][:60]))
            else:
                MISS.append(("D page", item["id"], item["from"][:80]))
        elif kind == "regex":
            rx = re.compile(item["pattern"])
            scope = item.get("scope", ["spines", "glossary", "overlay", "placements"])
            if "spines" in scope:
                for n in J.values():
                    for f in ("en", "page", "question_en", "criterion_en", "division_en"):
                        v = n.get(f)
                        if isinstance(v, str) and rx.search(v):
                            nv = rx.sub(item["repl"], v)
                            if nv != v:
                                LOG.append((n["id"] + "." + f, v[:60], nv[:60]))
                                n[f] = nv
                    for m in n.get("members") or []:
                        v = m.get("en")
                        if isinstance(v, str) and rx.search(v):
                            m["en"] = rx.sub(item["repl"], v)
                            LOG.append((n["id"] + " member", v, m["en"]))
            if "glossary" in scope:
                for tt in G["terms"]:
                    for f in ("en", "note"):
                        v = tt.get(f) or ""
                        if rx.search(v):
                            nv = rx.sub(item["repl"], v)
                            if nv != v:
                                LOG.append(("glossary " + f + " " + tt["ar"], v[:60], nv[:60]))
                                tt[f] = nv
            if "overlay" in scope:
                for key, v in list(E.items()):
                    if isinstance(v, str) and rx.search(v):
                        nv = rx.sub(item["repl"], v)
                        if nv != v:
                            LOG.append(("english.json " + key, v, nv))
                            E[key] = nv
            if "placements" in scope:
                for outline, d in P.items():
                    if not isinstance(d, dict):
                        continue
                    for cid, rec in d.items():
                        if isinstance(rec, dict) and isinstance(rec.get("why"), str) and rx.search(rec["why"]):
                            nv = rx.sub(item["repl"], rec["why"])
                            if nv != rec["why"]:
                                LOG.append(("placements " + outline + " " + cid, rec["why"][:60], nv[:60]))
                                rec["why"] = nv

# ---------------------------------------------------------------- report and save
for where, old, new in LOG:
    print(f"{where}: {str(old)[:100]!r} -> {str(new)[:100]!r}")
print(f"{len(LOG)} edits")
if MISS:
    print(f"{len(MISS)} MISSED:")
    for m in MISS:
        print("  ", m)
if DRY:
    print("dry run")
    sys.exit(0)
for k in SP:
    save_json(DESIGN / f"spine-{k}.json", SP[k][0], SP[k][1])
save_json(DESIGN / "glossary.json", G, G_crlf)
save_json(MAP / "data" / "english.json", E, E_crlf)
save_json(DESIGN / "alts_extra.json", A, A_crlf)
save_json(DESIGN / "placements.json", P, P_crlf)
save_json(MAP / "data" / "views.json", V, V_crlf)
lines = ["where\told\tnew"] + ["\t".join(str(x).replace("\n", " ").replace("\t", " ") for x in row) for row in LOG]
(HERE / "round8g_edits.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")
print("written")
