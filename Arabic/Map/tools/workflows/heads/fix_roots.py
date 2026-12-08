"""2026-11-03, on the user's questions: the morphology root stands for the science itself only (spelling and the science's
scope become topics in its card); orthography is a topic on the syntax root's card like the other sciences; the syntax
axis المستعمل والمهمل and its kinds are named meaningful / meaningless, 'used' kept as an alternative."""
import json
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")


def walk(node, out):
    out[node["id"]] = node
    for c in node.get("children") or []:
        walk(c, out)


def load(path):
    raw = open(path, encoding="utf-8", newline="").read()
    return json.loads(raw), "\r\n" in raw


def save(path, sp, crlf):
    text = json.dumps(sp, ensure_ascii=False, indent=1)
    if crlf:
        text = text.replace("\n", "\r\n")
    open(path, "w", encoding="utf-8", newline="").write(text + ("\r\n" if crlf else "\n"))


def dump(path, obj, indent=1):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=indent) + "\n", encoding="utf-8")


# 1. the morphology root
path = MAP / "design" / "spine-sarf.json"
sp, crlf = load(path)
J = {}
walk(sp["root"], J)
root = J["sarf:1"]
keep = ["علم-صرف-تصريف", "موضوع-صرف", "ثمره-صرف", "استمداد-صرف", "مسائل-صرف", "احوال-ابنيه"]
removed = [i for i in root["ids"] if i not in keep]
root["ids"] = keep
note = (" The science's own page: its definition, subject, benefit and sources. What morphology applies to and what it "
        "excludes (the particle, foreign nouns, nouns of sound), and the spelling appendix the morphology books end with "
        "(الخط: where the hamza is written, the final alif, what is written but not pronounced), are topics in this card, "
        "not kinds of the science.")
if "spelling appendix" not in (root.get("page") or ""):
    root["page"] = (root.get("page") or "").rstrip() + note
save(path, sp, crlf)
print("sarf:1 ids kept", len(keep), "removed", len(removed))

# 2. meaningful / meaningless
path = MAP / "design" / "spine-nahw.json"
sp, crlf = load(path)
J = {}
walk(sp["root"], J)
J["nahw:2"]["en"] = "Utterance meaningfulness"
J["nahw:2"]["question_en"] = "Utterances by meaningfulness (meaningful, or meaningless)"
J["nahw:3"]["en"] = "Meaningless utterance"
J["nahw:4"]["en"] = "Meaningful utterance"
J["nahw:4"]["page"] = (J["nahw:4"].get("page") or "").replace(
    "The utterance coined for a meaning (القول)", "The utterance coined for a meaning (القول), the meaningful utterance")
save(path, sp, crlf)
print("nahw:2-4 renamed")

# 3. placements
pl_path = MAP / "design" / "placements.json"
PL = json.loads(pl_path.read_text(encoding="utf-8"))
PL["sarf"]["رسم"] = {"how": "topic", "to": "sarf:1", "group": "topic", "why": (
    "Orthography (الخط، الرسم): the spelling appendix the morphology books end with (where the hamza is written, the final "
    "alif, what is written but not pronounced); a topic treated beside the science, not a kind of it, so it sits in the "
    "root's card with its rules beneath it (2026-11-03, on the user's question).")}
PL["sarf"]["ما-يدخله-تصريف"] = {"how": "topic", "to": "sarf:1", "group": "property", "why": (
    "What morphology applies to (the declinable noun and the conjugable verb) is a property of the science stated on its "
    "page, with what the book lists beneath it as cases.")}
PL["sarf"]["ما-لا-يدخله-تصريف"] = {"how": "topic", "to": "sarf:1", "group": "property", "why": (
    "What morphology does not apply to (the particle, foreign nouns, nouns of sound, deeply indeclinable nouns) is a "
    "property of the science stated on its page; its members are cases in the card, shown in full in the inflection and "
    "syntax outlines, not kinds of morphology sitting beside its two divisions (2026-11-03, on the user's question).")}
PL["nahw"]["رسم"] = {"how": "topic", "to": "nahw:1", "group": "topic", "why": (
    "One of the thirteen Arabic sciences جامع الدروس lists; like its sisters (المعاني، البيان، البديع…) a topic on the "
    "root's page, not a kind of the utterance; its own rules are in the morphology root's card.")}
dump(pl_path, PL)

# 4. glossary, english overlay, alternatives
g_path = MAP / "design" / "glossary.json"
G = json.loads(g_path.read_text(encoding="utf-8"))
for t in G["terms"]:
    if t["ar"] == "المستعمل":
        t["en"] = "Meaningful utterance"
        t["note"] = ("The user's choice (2026-11-03): the student's word for the division ما دل على معنى / ما لا يدل على معنى; "
                     "Carter's 'used' (Shirbīnī) and Lane's 'used, employed' are the literal sense of استعمل and stay on record as alternatives.")
    if t["ar"] == "المهمل":
        t["en"] = "Meaningless utterance"
        t["note"] = ("The partner of 'meaningful utterance' (the user's choice, 2026-11-03); 'unused' (Carter, Lane 'disused, neglected') "
                     "stays as an alternative. The undotted letter (الحروف المهملة) is a different term with its own English.")
dump(g_path, G)
en_path = MAP / "data" / "english.json"
EN = json.loads(en_path.read_text(encoding="utf-8"))
EN["مستعمل"] = "Meaningful utterance"
EN["مهمل"] = "Meaningless utterance"
dump(en_path, EN, indent=0)
a_path = MAP / "design" / "alts_extra.json"
A = json.loads(a_path.read_text(encoding="utf-8"))
A.setdefault("by_ar", {})
A["by_ar"]["مستعمل"] = [{"en": "Used utterance", "src": "Carter's English for Shirbīnī's المستعمل, Lane 'used, employed'; the map's name until 2026-11-03"}]
A["by_ar"]["مهمل"] = [{"en": "Unused utterance", "src": "Carter's English for Shirbīnī's المهمل, Lane 'disused, neglected'; the map's name until 2026-11-03"}]
dump(a_path, A)
print("glossary, english.json, alts_extra updated")
