"""After the fold, the check found kinds beneath a kind with no stated criterion, and single kinds beneath a kind.
These are the hand repairs (2026-11-04):
  - the verb forms beneath 'augmented by N letters' (sarf:88, 92, 98, 110, 112): the division is the pattern;
  - the annexed vocative (irab:401) and the regular diminutive (sarf:296) each had one special kind beneath them:
    the complement kind is added so that the division is a partition;
  - the interrogative words (nahw:400) held one list, 'meanings of the interrogative words', which in turn held the
    words themselves as topics: the words become its kinds, the list goes;
  - the deputy doer (nahw:262) held one list, 'what deputizes for the doer': the four substitutes become its kinds and
    the rulings placed on the list go to the kind each is about;
  - the conditions of the sound masculine plural (nahw:87) and the nouns that take the sound feminine plural (nahw:89)
    were single lists beneath their plural: they go into the plural's card (the concept as a condition or topic of it,
    the list's members and page onto the plural's page).
Usage: python -I -X utf8 fix_kinds.py [--dry]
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


SP = {k: load_spine(k) for k in ("irab", "nahw", "sarf")}
J = {k: index(SP[k][0]) for k in SP}
P = json.loads((DESIGN / "placements.json").read_text(encoding="utf-8"))
F = json.loads((DESIGN / "folded.json").read_text(encoding="utf-8")) if (DESIGN / "folded.json").exists() else {}
log = []


def division(k, nid, en, ar, q_en, c_en, c_ar, books=None):
    n = J[k][nid][0]
    n["division_en"], n["division_ar"] = en, ar
    n["question_en"], n["criterion_en"], n["criterion_ar"] = q_en, c_en, c_ar
    if books:
        n["division_books"] = books
    log.append(f"{nid}\tdivision\t{en}")


def add_kind(k, pid, kid):
    p = J[k][pid][0]
    kid.setdefault("type", "kind")
    p["children"] = (p.get("children") or []) + [kid]
    J[k][kid["id"]] = (kid, p)
    log.append(f"{kid['id']}\tnew kind under {pid}\t{kid['en']}")


def remove_node(k, nid):
    n, p = J[k][nid]
    p["children"] = [c for c in p["children"] if c is not n]
    del J[k][nid]
    log.append(f"{nid}\tremoved\t{n.get('en')}")
    return n


def append_page(k, nid, text):
    n = J[k][nid][0]
    n["page"] = ((n.get("page") or "").rstrip() + " " + text).strip()


# ---- the verb forms: the division is the pattern
for nid in ("sarf:88", "sarf:92", "sarf:98", "sarf:110", "sarf:112"):
    division("sarf", nid, "Pattern", "الصيغة", "The forms of this augmentation, one by one",
             "the pattern itself (its letters and vowels), each with its meanings and verbal noun", "الصيغة نفسها")

# ---- the annexed vocative: annexed to the first-person yāʾ, or to any other noun
division("irab", "irab:401", "What it is annexed to", "المضاف إليه", "The annexed vocative by what it is annexed to",
         "whether the vocative is annexed to the first-person yāʾ (special readings of the yāʾ) or to any other noun (plain accusative)",
         "المضاف إلى ياء المتكلم، أو المضاف إلى غيرها", [3284, 9904, 11825])
add_kind("irab", "irab:401", {"id": "irab:405", "ar": "المنادى المضاف إلى غير ياء المتكلم", "en": "Vocative annexed to another noun",
                              "books": [3284, 9904, 10018, 11371, 11825],
                              "page": "The plain case: يا عبدَ الله، يا طالعَ جبلٍ; accusative, the second term of annexation as usual (3284, 11825)."})

# ---- the regular diminutive: by truncation, or without it
division("sarf", "sarf:296", "Truncation", "الترخيم", "The regular diminutive by whether the additional letters are first stripped",
         "whether the word is diminished whole, or first stripped of its additional letters (truncation) and then diminished",
         "تصغير الكلمة على حالها، أو بعد حذف زوائدها (تصغير الترخيم)", [356, 3284, 9904, 11243, 11825, 22391])
add_kind("sarf", "sarf:296", {"id": "sarf:449", "ar": "التصغير غير الترخيمي", "en": "Diminutive without truncation",
                              "books": [356, 3284, 9904, 10018, 11243, 22391, 121373],
                              "page": "The word diminished with its additional letters kept, on فُعَيْل، فُعَيْعِل or فُعَيْعِيل by its length (the rules on the diminutive's own page)."})

# ---- the interrogative words: the words themselves are its kinds; the list of their meanings goes
n401 = remove_node("nahw", "nahw:401")
division("nahw", "nahw:400", "Which word, and what it asks about", "الأداة وما يُسأل بها عنه", "The interrogative words, one by one, each with what it asks about",
         "the word itself and what it asks about: the content of the sentence (the hamza, hal), rational beings (man), non-rational (mā), time (matā), place (ayna), state (kayfa), number (kam), any of these (ayy)",
         "الهمزة وهل عن مضمون الجملة، من عن العقلاء، ما عن غير العقلاء، متى عن الزمان، أين عن المكان، كيف عن الحال، كم عن العدد، أي عن جميع ما تقدم (10018)", [10018])
n400 = J["nahw"]["nahw:400"][0]
n400["members"] = n401.get("members") or []
n400["refers_to"] = (n400.get("refers_to") or []) + ["nahw:597", "nahw:598"]
append_page("nahw", "nahw:400", "The two interrogative particles, the hamza and hal, are kinds of particle and have their pages there; the interrogative nouns are the kinds beneath. " + (n401.get("page") or ""))
for cid in ("اي-استفهاميه", "كيف-استفهاميه", "listed-ما-استفهاميه", "من-استفهاميه", "ما-استفهاميه", "اي-5", "متي"):
    pl = P["nahw"].get(cid)
    if pl and pl.get("to") == "nahw:401":
        pl["how"], pl["to"] = "under", "nahw:400"
        pl.pop("group", None)
        pl["why"] = (pl.get("why") or "") + " An interrogative word is a kind of the interrogative words (2026-11-04)."
        log.append(f"{cid}\tplacement under nahw:400")
F["nahw:401"] = {"into": "nahw:400", "en": n401.get("en"), "ar": n401.get("ar"), "list": True, "members": n401.get("members") or []}

# ---- the deputy doer: what deputizes becomes its kinds
n263 = remove_node("nahw", "nahw:263")
division("nahw", "nahw:262", "What deputizes for the doer", "ما ينوب عن الفاعل", "The deputy doer by what stands as deputy",
         "which element stands as deputy when the verb is passive: the direct object, the verbal noun, the adverb, or the prepositional phrase (Alfiyya: وقابل من ظرف أو من مصدر أو حرف جر بنيابة حري)",
         "المفعول به، أو المصدر، أو الظرف، أو الجار والمجرور", [3284, 9904, 11825, 121373])
append_page("nahw", "nahw:262", n263.get("page") or "")
for kid in [{"id": "nahw:603", "ar": "المفعول به نائباً عن الفاعل", "en": "Direct object as deputy doer",
             "page": "The first choice when the verb has one: it takes the doer's place and its nominative (3284, 11825)."},
            {"id": "nahw:604", "ar": "المصدر نائباً عن الفاعل", "en": "Verbal noun as deputy doer",
             "page": "On condition that it is specific (مختص) and versatile (متصرف): سِيرَ سيرٌ حسنٌ (3284, 11825)."},
            {"id": "nahw:605", "ar": "الظرف نائباً عن الفاعل", "en": "Adverb as deputy doer",
             "page": "On condition that it is specific and versatile: صِيمَ يومُ الخميس (3284, 11825)."},
            {"id": "nahw:606", "ar": "الجار والمجرور نائباً عن الفاعل", "en": "Prepositional phrase as deputy doer",
             "page": "The phrase stands in the deputy doer's position: مُرَّ بزيدٍ; its conditions on its page (3284, 11825)."}]:
    kid["books"] = [3284, 9904, 11825, 121373]
    add_kind("nahw", "nahw:262", kid)
for cid, to, how, group in (("شروط-نيابه-جار-مجرور", "nahw:606", "topic", "condition"), ("مجرور-بحرف-جر", "nahw:606", "attach", None),
                            ("listed-ظرف-مختص-متصرف", "nahw:605", "topic", "condition"), ("ضمير-مصدر-عائد-يه", "nahw:604", "topic", "topic")):
    pl = P["nahw"].get(cid)
    if pl and pl.get("to") == "nahw:263":
        pl["how"], pl["to"] = how, to
        if group:
            pl["group"] = group
        else:
            pl.pop("group", None)
        pl["why"] = (pl.get("why") or "") + " Moved to the substitute it concerns when the substitutes became kinds (2026-11-04)."
        log.append(f"{cid}\tplacement {how} {to}")
F["nahw:263"] = {"into": "nahw:262", "en": n263.get("en"), "ar": n263.get("ar"), "list": True, "members": n263.get("members") or [], "kinds": ["nahw:603", "nahw:604", "nahw:605", "nahw:606"]}

# ---- the two lists beneath the sound plurals go into the plural's card
n87 = remove_node("nahw", "nahw:87")
append_page("nahw", "nahw:86", "Its conditions (on this card): " + (n87.get("page") or "") + " Members: " + "; ".join(m.get("en", "") for m in n87.get("members") or []) + ".")
P["nahw"]["شروط-جمع-مذكر-سالم"] = {"how": "topic", "to": "nahw:86", "group": "condition", "why": "The conditions of the sound masculine plural are conditions of it, shown in its card, not a kind beneath it (2026-11-04)."}
F["nahw:87"] = {"into": "nahw:86", "en": n87.get("en"), "ar": n87.get("ar"), "list": True, "members": n87.get("members") or []}
n89 = remove_node("nahw", "nahw:89")
n88 = J["nahw"]["nahw:88"][0]
n88["members"] = n89.get("members") or []
append_page("nahw", "nahw:88", "What takes this plural (its members on this card): " + (n89.get("page") or ""))
P["nahw"]["اسماء-تي-تجمع-هذا-جمع"] = {"how": "topic", "to": "nahw:88", "group": "topic", "why": "The nouns that take the sound feminine plural are a topic about it, shown in its card, not a kind beneath it (2026-11-04)."}
F["nahw:89"] = {"into": "nahw:88", "en": n89.get("en"), "ar": n89.get("ar"), "list": True, "members": n89.get("members") or []}

print("\n".join(log))
if DRY:
    print("dry run")
    sys.exit(0)
for k in SP:
    save_spine(k, SP[k][0], SP[k][1])
(DESIGN / "placements.json").write_text(json.dumps(P, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
(DESIGN / "folded.json").write_text(json.dumps(F, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
(Path(__file__).resolve().parent / "fix_kinds.tsv").write_text("\n".join(log) + "\n", encoding="utf-8")
print(f"{len(log)} edits written")
