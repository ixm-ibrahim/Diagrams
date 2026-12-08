"""The editor's last word on the family decisions: the narrow fixes the standing objections asked
for, and one wording fix ('in need' reads as poverty in a tree row). Patches final_changes.json
in place: an entry whose Arabic (or slug, or old English) matches is retargeted; a missing one is
added."""
import json, re
from pathlib import Path

HERE = Path(__file__).resolve().parent
MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
norm = lambda s: re.sub(r"\s+", " ", (s or "").strip().lower())
final = json.loads((HERE / "final_changes.json").read_text(encoding="utf-8"))
english = json.loads((MAP / "data" / "english.json").read_text(encoding="utf-8"))

FIX = [
    # f-03 / f-07: the truncation names take the feminine-marker family's 'tāʾ marbūṭa'
    {"ar": "ترخيم-مؤنث-بالهاء", "new": "Truncation of nouns feminine by tāʾ marbūṭa", "why": "f-03 and f-07 objections: the feminine marker is named in full"},
    {"ar": "ترخيم-ما-ليس-مؤنثا-بالهاء", "new": "Truncation of nouns not feminine by tāʾ marbūṭa", "why": "f-03 objection"},
    {"ar": "ترخيم المؤنث بالهاء", "was": "Apocopation of nouns feminine by tāʾ marbūṭa", "new": "Truncation of nouns feminine by tāʾ marbūṭa", "why": "f-07 objection: الترخيم is Truncation everywhere"},
    # f-04 / f-17: one English for the same Arabic
    {"ar": "تصحيح عين ما آخره زيادة تخص الاسم", "was": "Second radical unaltered with a final additional letter proper to the noun", "new": "Second radical kept sound with a final additional letter proper to the noun", "why": "f-04 objection: joins the التصحيح and الزائد families"},
    {"ar": "تصحيح-عين-ما-اخره-زياده-تخص-اسم", "was": "Second radical kept sound with a final noun-specific augment", "new": "Second radical kept sound with a final additional letter proper to the noun", "why": "f-04 objection"},
    # f-33: 'declension class' would collide with 'Full declension' (الصرف)
    {"ar": "المعرب بالحركات باعتبار الباب", "was": "Declined by vowels, by declension class", "new": "Declined by vowels, by class", "why": "f-33 objection: 'declension' is now the English of الصرف; 'class' is the map's word for الباب"},
    {"ar": "المعرب بالحروف باعتبار الباب", "was": "Declined by letters, by declension class", "new": "Declined by letters, by class", "why": "f-33 objection"},
    # f-48: no closed list of the remaining nunations
    {"old": "the remaining kinds: excessive nunation, nunation of poetic necessity and nunation of quotation", "new": "the remaining kinds of nunation", "why": "f-48 objection: the list is open"},
    # f-49: the glossary term follows the node it names
    {"ar": "موضع أثر الإعراب", "new": "Overt, implied and positional inflection", "why": "f-49 objection: the node irab:202 for the same Arabic reads so (u-034#15)", "old_hint": "Where inflection shows"},
    # f-50: the concept follows the node
    {"old": "States of the elative", "new": "Elatives: without the article or annexation, with the article, or annexed", "why": "f-50 objection: same Arabic as the spine node (f-44)"},
    # f-57: '(ṣarf)' is the map's pointer to the morphology outline
    {"old": "Declinable noun by full declension (ṣarf)", "new": "Declinable noun by full declension", "why": "f-57 objection: the bracketed cue names the morphology outline"},
    # f-61: the concept is about the temporary form, not only a vowel
    {"ar": "الاعتداد بالعارض", "was": "Reckoning with a temporary vowel", "new": "Reckoning with the temporary form", "why": "f-61 objection: Ibn ʿUṣfūr's defining passage (يُوعَدُ / سُويِرَ) is about the form, not a vowel"},
    {"ar": "اعتداد-بالعارض", "was": "Reckoning with a temporary vowel", "new": "Reckoning with the temporary form", "why": "f-61 objection"},
    # f-63: the diptote cause is the compounding
    {"ar": "علميه-مع-تركيب-مزجي", "new": "Proper-noun status with mixed compounding", "why": "f-63 objection: التركيب is the cause, not المركب"},
    # the editor: 'in need' alone reads as poverty; say what is needed
    {"ar": "في الافتقار", "was": "In need", "new": "In needing a complement", "why": "editor: 'in need' alone reads as poverty in a tree row"},
    {"ar": "ما أشبه الحرف في الافتقار", "was": "Resemblance to the particle in need", "new": "Resemblance to the particle in needing a complement", "why": "editor"},
    {"ar": "الافتقار", "was": "Need", "new": "Need of a complement", "why": "editor"},
    {"ar": "الافتقار الأصلي", "was": "Inherent need", "new": "Inherent need of a complement", "why": "editor"},
    {"ar": "الشبه الافتقاري", "was": "Resemblance in need", "new": "Resemblance in needing a complement", "why": "editor"},
    {"ar": "الشبه الافتقاري الملازم", "was": "Resemblance in constant need", "new": "Resemblance in constant need of a complement", "why": "editor"},
    {"old": "in which respect the noun resembles the particle: structure, meaning, usage, or need (Ibn Mālik adds wording) — plus the classes the books only list as built",
     "new": "in which respect the noun resembles the particle: structure, meaning, usage, or need of a complement (Ibn Mālik adds wording) — plus the classes the books only list as built", "why": "editor"},
]

cur_en = {}  # current English per Arabic/slug, for additions
for c in final:
    cur_en.setdefault(c["ar"], c["en_old"])
hits = 0
for f in FIX:
    matched = False
    for c in final:
        if ("ar" in f and c["ar"] == f["ar"]) or ("old" in f and norm(c["en_old"]) == norm(f["old"])) or ("old" in f and norm(c["en_new"]) == norm(f["old"])) \
                or ("was" in f and norm(c["en_new"]) == norm(f["was"])):
            c["en_new"] = f["new"]
            c["reason"] = f["why"] + ". " + c.get("reason", "")
            c["from"] = c.get("from", "") + " +override"
            matched = True
            hits += 1
    if not matched:
        # add a new entry: find the current English
        if "ar" in f:
            old = english.get(f["ar"]) or f.get("old_hint")
            if old is None:
                g = json.loads((MAP / "design" / "glossary.json").read_text(encoding="utf-8"))
                old = next((t["en"] for t in g["terms"] if t["ar"] == f["ar"]), None)
            if old is None:
                print("  NOT FOUND for addition:", f)
                continue
            final.append({"ar": f["ar"], "en_old": old, "en_new": f["new"], "reason": f["why"], "from": "override (added)"})
        else:
            final.append({"ar": "", "en_old": f["old"], "en_new": f["new"], "reason": f["why"], "from": "override (added) [text]"})
        hits += 1
# text-level entries for the page fragments and criterion lines the judges quoted loosely:
# the propagation pass finds every text containing the old words and rewrites it in context
ADD = [
    ("منع الصرف", "diptosy", "diptote status", "f-57: page notes say 'diptosy'"),
    ("التأنيث", "femininity", "feminine gender", "f-46: criterion line"),
    ("المركب المزجي", "fused compounding", "mixed compounding", "f-63"),
    ("المركب المزجي", "fusion", "mixing", "f-63: the diptote cause"),
    ("العاطل", "inert", "idle", "f-64: page texts and question lines"),
    ("المجزومات", "jussive elements", "Verbs in the jussive", "f-32"),
    ("الافتقار", "constant dependence", "constant need of a complement", "f-47 + editor"),
    ("الافتقار", "dependence", "need of a complement", "f-47 + editor: الافتقار"),
    ("المعدول / العدل", "deflected", "deviated", "f-12: العدل only; الانحراف keeps 'deflection'"),
    ("المعدول / العدل", "deflection", "deviation", "f-12: العدل only; الانحراف keeps 'deflection'"),
    ("بناء فعل الأمر", "Invariable endings of the imperative", "Fixed endings of the imperative", "f-62"),
    ("أحوال بناء الفعل الماضي", "States of the perfect verb's indeclinability", "Fixed endings of the perfect", "f-62"),
    ("المقصور", "Extending the shortened noun", "Lengthening the maqṣūr noun", "f-07"),
    ("الممدود", "Shortening the extended noun", "Shortening the mamdūd noun", "f-07"),
    ("التبعية", "Genitive by following", "Genitive as a follower", "f-40"),
    ("الملحق به", "What is attached to it", "What is appended to it", "f-05"),
    ("الملحق به", "Duals by being true duals or attached to the dual", "The dual by being a true dual or a word appended to it", "f-05"),
    ("الإلحاق بالرباعي", "by attachment (ilḥāq) to the quadriliteral", "by ilḥāq (which quadriliteral pattern it is appended to, if any)", "f-05"),
]
have = {(c["ar"], norm(c["en_old"])) for c in final}
for ar, old, new, why in ADD:
    if (ar, norm(old)) in have or ("", norm(old)) in have:
        continue
    final.append({"ar": ar, "en_old": old, "en_new": new, "reason": why, "from": "override (added) [text]", "text": True})
final = [c for c in final if norm(c["en_old"]) != norm(c["en_new"])]
(HERE / "final_changes.json").write_text(json.dumps(final, ensure_ascii=False, indent=1), encoding="utf-8")
lines = [f"{c['from']:<48} {c['ar']}  |  {c['en_old']}  ->  {c['en_new']}" for c in final]
(HERE / "final.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"overrides applied: {hits}; final changes: {len(final)}")
