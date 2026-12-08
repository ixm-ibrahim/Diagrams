"""The hand edits of the seventh review (2026-11-04), made before the fold:
the inflection root arranged as units of inflection beside the kinds of inflection (a classification of
classifications holding case-and-mood and visibility); the two classifications of implied inflection named by
their criteria; the syntax guide renamed; the word outside government (was 'idle word'); the word's role in
building the sentence (was 'sentence role'); the count-named nodes given their members (the two interrogative
particles, the two nūns of emphasis, the two particles of comparison; the ten nouns as members of their list);
and division names for the four lone classifications that had none but 'Kinds of X'.
Every earlier name goes to design/alts_extra.json (by_id) so that the card still shows it.
Usage: python -I -X utf8 hand_edits.py [--dry]
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[3]
DESIGN = MAP / "design"
DRY = "--dry" in sys.argv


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
G = json.loads((DESIGN / "glossary.json").read_text(encoding="utf-8"))
P = json.loads((DESIGN / "placements.json").read_text(encoding="utf-8"))
log = []


def alt(nid, en, src):
    lst = A["by_id"].setdefault(nid, [])
    if en and not any(x.get("en", "").lower() == en.lower() for x in lst):
        lst.append({"en": en, "src": src})


def rename(J, nid, new, src="the name until 2026-11-04"):
    n = J[nid][0]
    old = (n.get("en") or "").strip()
    if old.lower() == new.lower():
        return
    alt(nid, old, src)
    n["en"] = new
    log.append(f"{nid}\t{n.get('ar')}\t{old}\t{new}")


SP = {k: load_spine(k) for k in ("irab", "nahw", "sarf")}
J = {k: index(SP[k][0]) for k in SP}

# ---- 1. the inflection root: units of inflection, and the kinds of inflection as a group of two classifications
ji = J["irab"]
rename(ji, "irab:394", "Units of inflection")
rename(ji, "irab:395", "Single word")
rename(ji, "irab:396", "Sentence")
root = ji["irab:1"][0]
a106, a202, g353 = ji["irab:106"][0], ji["irab:202"][0], ji["irab:353"][0]
group = {
    "id": "irab:404", "ar": "أقسام الإعراب", "en": "Kinds of inflection", "type": "axis",
    "question_ar": "الإعراب نفسه باعتبار نوعه وباعتبار موضع أثره",
    "question_en": "The inflection itself, classified two ways: by its case or mood, and by where its sign shows",
    "criterion_ar": "ما يُقسَّم هنا هو الإعراب نفسه لا الوحدة التي تحمله: فينقسم باعتبار نوعه (رفع ونصب وجر وجزم) وباعتبار موضع أثره (لفظي وتقديري ومحلي)",
    "criterion_en": "what is classified is the inflection itself, not the unit that carries it: by its case or mood (nominative, accusative, genitive, jussive) and by where its sign shows (overt, implied, positional)",
    "inferred": True,
    "books": sorted({int(b) for b in (a106.get("books") or [])} | {int(b) for b in (a202.get("books") or [])}),
    "page": "A classification of classifications: the two ways the books classify the inflection itself, held together so that they are not read as a flat list beside the classification of what is parsed (the unit: a single word or a sentence). 11371 calls the four cases and moods أقسام الإعراب and 3284 gives the same name to the three kinds by visibility; both are kinds of the inflection, and each kind under either classification carries its own rules while sharing those of inflection as such.",
    "children": [a106, a202],
}
root["children"] = [ji["irab:394"][0], group, g353]
root["page"] = (root.get("page") or "").replace("Five axes hang from it, each one question:", "Two things hang from it, the unit parsed and the kinds of inflection; the questions the books ask:")
ji["irab:404"] = (group, root)
log.append("irab:404\tأقسام الإعراب\t(new)\tKinds of inflection")

# ---- 2. implied inflection: the two classifications named by their criteria
n205 = ji["irab:205"][0]
rename(ji, "irab:205", "What keeps the sign from showing")
n205["question_en"] = "Implied inflection by what keeps the sign from showing"
n205["criterion_en"] = "a weak ending (the vowel impossible on an alif, heavy on a wāw or yāʾ), annexation to the first-person yāʾ (the ending taken by the kasra that suits the yāʾ), quotation (the wording kept as quoted), or use as a name (the form kept as named)"
n210 = ji["irab:210"][0]
rename(ji, "irab:210", "How much of the inflection is implied")
n210["question_en"] = "Implied inflection by how much of it is implied: all three vowels, two of them, the ḍamma only, or the sukūn"
n210["criterion_en"] = "how much of the word's inflection is implied rather than shown: the whole of it (all three vowels), two of the vowels, the ḍamma only, or the sukūn"
for nid, new in [("irab:211", "All three vowels implied"), ("irab:212", "Two vowels implied"),
                 ("irab:213", "Only the ḍamma implied"), ("irab:214", "The sukūn implied")]:
    rename(ji, nid, new)

# ---- 3. the word outside government (was 'idle word'); its lone classification's division name
rename(ji, "irab:326", "Word outside government", "the name until 2026-11-04 (ʿāṭil, 'idle')")
alt("irab:326", "Non-governing word", "suggested in review, 2026-11-04; says only half, since the word is also not governed")
alt("irab:326", "Inert word", "considered 2026-11-04")
rename(ji, "irab:327", "What it is: a particle, or the nunation")
for t in G["terms"]:
    if t.get("ar") == "العاطل":
        t["en"] = "Word outside government"
        t["note"] = ("The user's review of 2026-11-04: 'idle word' was opaque. The books define العاطل as what neither governs nor is governed "
                     "(3284: ما ليس بمعمول ولا عامل), so a name saying only 'non-governing' (the reviewer's first thought) says half; "
                     "'word outside government' sets it beside its two partners, the governor and the governed word. 'Idle word' and "
                     "'non-governing word' stay on record as alternatives. " + (t.get("note") or ""))
# the other three lone classifications that were headed 'Kinds of X': a division name each (shown in the card after the fold)
rename(ji, "irab:283", "Which verb-like noun")
js = J["sarf"]
rename(js, "sarf:321", "Operation on the letters")
rename(js, "sarf:394", "What happens in pronunciation")

# ---- 4. syntax: the guide, and the word's role in building the sentence
jn = J["nahw"]
rename(jn, "nahw:576", "How to find each word's role in the sentence")
rename(jn, "nahw:252", "Role in building the sentence")
alt("nahw:252", "Types of meaning in a sentence", "suggested in review, 2026-11-04")

# ---- 5. count-named nodes: each gets the members its name counts
def add_kinds(k, pid, kids, division_en, division_ar, question_en, criterion_en, criterion_ar, books):
    p = J[k][pid][0]
    p["children"] = (p.get("children") or []) + kids
    p["division_en"], p["division_ar"] = division_en, division_ar
    p["question_en"], p["criterion_en"], p["criterion_ar"] = question_en, criterion_en, criterion_ar
    p["division_books"] = books
    for c in kids:
        J[k][c["id"]] = (c, p)
        log.append(f"{c['id']}\t{c['ar']}\t(new)\t{c['en']}")

n240 = jn["nahw:240"][0]
n240["ids"] = [i for i in n240.get("ids") or [] if i not in ("همزه-استفهام", "هل")]
add_kinds("nahw", "nahw:240",
          [{"id": "nahw:597", "ar": "الهمزة", "en": "The interrogative hamza", "type": "kind", "ids": ["همزه-استفهام"],
            "page": "The first of the two interrogative particles (3284, 122234, 900001: الهمزة وهل); the one with the wider use (122234: الهمزة أعمّ تصرفًا)."},
           {"id": "nahw:598", "ar": "هل", "en": "Hal", "type": "kind", "ids": ["هل"],
            "page": "The second of the two interrogative particles, for a yes-or-no question only."}],
          "The two particles", "الهمزة وهل", "The two interrogative particles, one by one",
          "which of the two particles: the hamza, or hal", "الهمزة، أو هل", [3284, 122234, 900001])
n223 = jn["nahw:223"][0]
n223["ids"] = [i for i in n223.get("ids") or [] if i not in ("نون-توكيد-ثقيله", "نون-توكيد-خفيفه", "مشدده")]
add_kinds("nahw", "nahw:223",
          [{"id": "nahw:599", "ar": "نون التوكيد الثقيلة", "en": "Heavy nūn", "type": "kind", "ids": ["نون-توكيد-ثقيله", "مشدده"],
            "refers_to": ["sarf:149"], "page": "The doubled nūn, vowelled with fatḥa (3284: ثقيلة مفتوحة); its twin in the morphology outline carries the rules of its form."},
           {"id": "nahw:600", "ar": "نون التوكيد الخفيفة", "en": "Light nūn", "type": "kind", "ids": ["نون-توكيد-خفيفه"],
            "refers_to": ["sarf:150"], "page": "The single vowelless nūn (3284: خفيفة ساكنة); its twin in the morphology outline carries the rules of its form."}],
          "Doubling of the nūn", "النون الثقيلة والخفيفة", "The two nūns of emphasis, one by one",
          "which of the two nūns: the heavy (doubled) one, or the light (single, vowelless) one", "الثقيلة المشددة، أو الخفيفة الساكنة",
          [356, 3284, 9904, 10018, 11243, 11825])
P["nahw"]["نون-توكيد-ثقيله"] = {"how": "attach", "to": "nahw:599", "why": "The heavy (doubled) nūn is the first of the two nūns of emphasis, now a kind of its own beneath them (2026-11-04)."}
P["nahw"]["listed-ثقيله"] = {"how": "attach", "to": "nahw:599", "why": "Restates the heavy nūn, the first of the two nūns of emphasis (2026-11-04)."}
add_kinds("nahw", "nahw:210",
          [{"id": "nahw:601", "ar": "الكاف", "en": "The kāf of comparison", "type": "kind", "refers_to": ["nahw:201"],
            "page": "The kāf in its sense of comparison (3284: وهما الكاف وكأنّ); its full page, with its other senses, is under the prepositions."},
           {"id": "nahw:602", "ar": "كأنّ", "en": "Ka-anna", "type": "kind", "refers_to": ["nahw:525"],
            "page": "Ka-anna as a particle of comparison; its full page, as one of inna and its sisters, is under the abrogating particles."}],
          "The two particles", "الكاف وكأنّ", "The two particles of comparison, one by one",
          "which of the two particles: the kāf, or ka-anna", "الكاف، أو كأنّ", [3284])
n409 = js["sarf:409"][0]
n409["members"] = [{"ar": "اسم", "en": "ism"}, {"ar": "است", "en": "ist"}, {"ar": "ابن", "en": "ibn"}, {"ar": "ابنم", "en": "ibnum"},
                   {"ar": "ابنة", "en": "ibna"}, {"ar": "اثنان", "en": "ithnān"}, {"ar": "اثنتان", "en": "ithnatān"},
                   {"ar": "امرؤ", "en": "imruʾ"}, {"ar": "امرأة", "en": "imraʾa"}, {"ar": "ايمن", "en": "aymun (in oaths)"}]
n409["page"] = (n409.get("page") or "").rstrip() + (" " if n409.get("page") else "") + "The ten nouns (9904: اسم واست وابن وابنم واثنين وامرئ وامرأة وابنة واثنتين وايمن) are its members."
log.append("sarf:409\tهمزة الوصل في الاسم\t(members)\tthe ten nouns")

print("\n".join(log))
if DRY:
    print("dry run")
    sys.exit(0)
for k in SP:
    save_spine(k, SP[k][0], SP[k][1])
(DESIGN / "alts_extra.json").write_text(json.dumps(A, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
(DESIGN / "glossary.json").write_text(json.dumps(G, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
(DESIGN / "placements.json").write_text(json.dumps(P, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
(Path(__file__).resolve().parent / "hand_edits.tsv").write_text("\n".join(log) + "\n", encoding="utf-8")
print(f"{len(log)} edits written")
