"""2026-11-03, after the link-row review: the rows its skeptics refuted and the rows my own design additions exposed."""
import json
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
S, RAW = {}, {}


def walk(node, out, parent=None):
    out[node["id"]] = (node, parent)
    for c in node.get("children") or []:
        walk(c, out, node)


for k in ["irab", "nahw", "sarf"]:
    raw = open(MAP / "design" / f"spine-{k}.json", encoding="utf-8", newline="").read()
    RAW[k] = (json.loads(raw), "\r\n" in raw)
    S[k] = {}
    walk(RAW[k][0]["root"], S[k])
NEXT = {k: max(int(i.split(":")[1]) for i in S[k]) + 1 for k in S}


def nid(k):
    i = f"{k}:{NEXT[k]}"
    NEXT[k] += 1
    return i


def node(k, i):
    return S[k][i][0]


def by_ar(k, ar):
    for i, (n, p) in S[k].items():
        if n.get("ar") == ar:
            return n
    return None


PL = json.loads((MAP / "design" / "placements.json").read_text(encoding="utf-8"))
RLJ = json.loads((MAP / "design" / "rulings.json").read_text(encoding="utf-8"))
H = json.loads((MAP / "data" / "hung.json").read_text(encoding="utf-8"))["outlines"]
log = []

# 1. the inflection outline's absolute object is the position; its kinds and the substitutes for the verbal noun are syntax
n146 = node("irab", "irab:146")
n146["children"] = [c for c in (n146.get("children") or []) if c["id"] != "irab:397"]
for e in H["irab"]["edges"].get("irab:146", []):
    if e.get("rl") or e["id"] in H["irab"]["nodes"]:
        continue
    PL["irab"][e["id"]] = {"how": "drop", "from": ["irab:146"], "why": "The inflection outline's absolute object is the accusative position; its kinds by function and the words that deputize for the verbal noun are syntax and are shown in the syntax outline's card of the absolute object (2026-11-03)."}
    log.append(("drop irab:146", e["id"]))

# 2. rows the review's skeptics refuted: bundles of a bare letter or word whose concept has its rows elsewhere
for k, owner, cid, why in [
    ("irab", "irab:225", "listed-واو", "the bare wāw bundle; the wāw of oath among the prepositions is واو-قسم, shown under the genitive by a particle"),
    ("irab", "irab:225", "listed-تاء", "the bare tāʾ bundle; the tāʾ of oath among the prepositions is تاء-قسم, shown under the genitive by a particle"),
    ("irab", "irab:239", "ان-2", "the أن bundle (light and heavy); the light subjunctive أنْ is on the page of the particles governing by themselves (irab:241), the heavy أنّ in syntax"),
    ("nahw", "nahw:412", "listed-حرف", "the bare الحرف bundle (11825's 'the particle' among the exception words is إلا, a designed kind); its own home is the letter standing in for a vowel"),
    ("nahw", "nahw:412", "listed-فعلان", "the bare فعلان bundle (11825's 'the two verbs' among the exception words are ليس and لا يكون, a designed kind); its own pages are in morphology"),
    ("irab", "irab:285", "مصدر", "the verbal noun itself has its pages in syntax and morphology; the inflection node is about its government, whose kinds stand beneath it"),
]:
    PL[k][cid] = {"how": "drop", "from": [owner], "why": why + " (link-row review, 2026-11-03)."}
    log.append((f"drop {owner}", cid))

# 3. the sound masculine plural annexed to the speaker's yāʾ: a rule of the true sound masculine plural
PL["irab"]["جمع-مذكر-سالم-مضاف-الي-ياء-متكلم"] = {"how": "topic", "to": "irab:51", "group": "rule", "why": "How the sound masculine plural ends when annexed to the speaker's yāʾ (مسلمِيَّ): a rule of the plural, not a kind of it."}
# 4. the pause with the hāʾ of silence is a kind of pause (morphology), not a particle
PL["nahw"].pop("وقف-بهاء-سكت", None)
# 5. the emphasizing verbal noun: 3284's morphology chapter lists it beside the nouns of single occurrence and manner,
#    as the plain verbal noun whose form does not change; it stands for the morphology kind that marks neither
n200 = node("sarf", "sarf:200")
if "مصدر-مؤكد" not in (n200.get("ids") or []):
    n200.setdefault("ids", []).append("مصدر-مؤكد")
    log.append(("attach sarf:200", "مصدر-مؤكد"))
PL["sarf"].pop("مصدر-مؤكد", None)

# 6. the accusative vocative by form (every book: المضاف، شبه المضاف، النكرة غير المقصودة); the syntax nodes mirrored
n137 = node("irab", "irab:137")
src_annexed = by_ar("nahw", "المنادى المضاف") or {}
src_quasi = by_ar("nahw", "شبه المضاف") or by_ar("nahw", "المنادى الشبيه بالمضاف") or {}
src_indef = by_ar("nahw", "النكرة غير المقصودة") or by_ar("nahw", "المنادى النكرة غير المقصودة") or {}
print("syntax twins:", src_annexed.get("id"), src_quasi.get("id"), src_indef.get("id"))
ax = {"id": nid("irab"), "ar": "المضاف وشبه المضاف والنكرة غير المقصودة", "en": "Accusative vocative form", "type": "axis",
      "question_ar": "المنادى المنصوب باعتبار صورته", "question_en": "Accusative vocatives by their form: annexed, quasi-annexed, or an unintended indefinite",
      "criterion_ar": "المضاف (يا عبدَ الله)، والشبيه بالمضاف (يا طالعًا جبلًا)، والنكرة غير المقصودة (يا رجلًا خذ بيدي)",
      "criterion_en": "the three forms that take the accusative: annexed to a following noun (يا عبدَ الله), quasi-annexed (يا طالعًا جبلًا), or an indefinite not meant as one person (يا رجلًا خذ بيدي)",
      "inferred": False, "ids": [], "books": [356, 3284, 9904, 10018, 11825, 121373, 900001], "children": []}
annexed = {"id": nid("irab"), "ar": "المنادى المضاف", "en": src_annexed.get("en") or "Annexed vocative", "type": "kind",
           "page": src_annexed.get("page") or "The vocative annexed to a following noun (يا عبدَ الله، يا رسولَ الله): accusative; its special case, annexed to the speaker's yāʾ, beneath it.",
           "ids": sorted(set((src_annexed.get("ids") or []) + ["listed-مضاف"])), "books": list(src_annexed.get("books") or [356, 3284, 9904, 11825]), "children": []}
quasi = {"id": nid("irab"), "ar": "شبه المضاف", "en": src_quasi.get("en") or "Quasi-annexed vocative", "type": "kind",
         "page": src_quasi.get("page") or "A vocative that governs what completes its meaning (يا طالعًا جبلًا، يا حسنًا وجهُه): accusative like the annexed.",
         "ids": sorted(set((src_quasi.get("ids") or []) + ["listed-شبيه-بالمضاف"])), "books": list(src_quasi.get("books") or [356, 3284, 9904, 11825]), "children": []}
indef = {"id": nid("irab"), "ar": "النكرة غير المقصودة", "en": src_indef.get("en") or "Unintended indefinite vocative", "type": "kind",
         "page": src_indef.get("page") or "An indefinite vocative not meant as one particular person (يا رجلًا خذ بيدي, said by the blind): accusative.",
         "ids": sorted(set((src_indef.get("ids") or []) + ["نكره-غير-مقصوده"])), "books": list(src_indef.get("books") or [356, 3284, 9904, 11825]), "children": []}
moved = [c for c in (n137.get("children") or []) if c["id"] == "irab:142"]
annexed["children"] = moved
n137["children"] = [c for c in (n137.get("children") or []) if c["id"] != "irab:142"] + [ax]
ax["children"] = [annexed, quasi, indef]
n137["ids"] = [i for i in (n137.get("ids") or []) if i not in ("نكره-غير-مقصوده", "listed-شبيه-بالمضاف")]
PL["irab"].pop("listed-مضاف", None)
PL["irab"]["منادي-مكرر-مضاف"] = {"how": "topic", "to": annexed["id"], "group": "rule", "why": "The repeated annexed vocative (يا سعدُ سعدَ الأوس): a rule stated about the annexed vocative, not a kind beside it."}
log.append(("axis irab:137", ax["id"], annexed["id"], quasi["id"], indef["id"]))

# 7. verb-specific particles by what they do to the verb (3284 h113 types 25 and 26; 11825; the Ājurrūmiyya's نواصب and جوازم)
n213 = node("nahw", "nahw:213")
ax2 = {"id": nid("nahw"), "ar": "الحرف المختص بالأفعال باعتبار عمله", "en": "Verb-specific particle government", "type": "axis",
       "question_ar": "الحرف المختص بالأفعال باعتبار عمله في الفعل", "question_en": "Verb-specific particles by what they do to the verb: subjunctive, jussive, or no government",
       "criterion_ar": "ما ينصب المضارع (أنْ، لن، كي، إذن)، وما يجزمه (لم، لمّا، لام الأمر، لا الناهية، إنْ)، وما لا يعمل فيه (قد، السين، سوف، أحرف التحضيض)",
       "criterion_en": "whether the particle makes the imperfect subjunctive (أنْ، لن، كي، إذن), makes it jussive (لم، لمّا، لام الأمر، لا الناهية، إنْ), or governs nothing (قد، السين، سوف، the particles of urging)",
       "inferred": False, "ids": [], "books": [3284, 11825, 11371], "children": [
           {"id": nid("nahw"), "ar": "أحرف نصب المضارع", "en": "Subjunctive particles", "type": "kind", "page": "The particles that make the imperfect verb subjunctive: أنْ، لن، كي، إذن (and أنْ suppressed after other words); their government is treated in the inflection outline.", "ids": ["احرف-نصب-مضارع"], "books": [3284, 11371], "children": []},
           {"id": nid("nahw"), "ar": "أحرف جزم المضارع", "en": "Jussive particles", "type": "kind", "page": "The particles that make the imperfect verb jussive: لم، لمّا، لام الأمر، لا الناهية for one verb, إنْ and إذما for two; their government is treated in the inflection outline.", "ids": ["احرف-جزم-مضارع"], "books": [3284, 11371], "children": []},
           {"id": nid("nahw"), "ar": "الحرف المختص بالفعل غير العامل", "en": "Non-governing verb-specific particle", "type": "kind", "page": "A particle that enters only on verbs without changing their ending: قد, the future particles السين and سوف, the particles of urging and offering.", "ids": [], "books": [11825], "children": []},
       ]}
n213.setdefault("children", []).append(ax2)
log.append(("axis nahw:213", ax2["id"]))

# 8. the vowelless feminine tāʾ of the verb is not the tied tāʾ of nouns
n243 = node("sarf", "sarf:243")
if "تاء-تانيث-ساكنه" in (n243.get("ids") or []):
    n243["ids"].remove("تاء-تانيث-ساكنه")
    log.append(("detach sarf:243", "تاء-تانيث-ساكنه"))
n589 = node("nahw", "nahw:589")
n589.update({"ar": "تاء التأنيث الساكنة", "en": "Vowelless feminine tāʾ", "page": "The vowelless tāʾ attached to the end of the perfect verb to mark a feminine doer (قامت، قعدت): a sign of the verb, not the tied tāʾ of nouns.", "books": [3284, 122234, 11825]})

for k in S:
    sp, crlf = RAW[k]
    text = json.dumps(sp, ensure_ascii=False, indent=1)
    if crlf:
        text = text.replace("\n", "\r\n")
    open(MAP / "design" / f"spine-{k}.json", "w", encoding="utf-8", newline="").write(text + ("\r\n" if crlf else "\n"))
(MAP / "design" / "placements.json").write_text(json.dumps(PL, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
for x in log:
    print(x)
