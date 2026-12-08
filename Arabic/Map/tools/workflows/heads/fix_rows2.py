"""2026-11-03: the last rows beside designed children, by hand."""
import json
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")


def walk(node, out, parent=None):
    out[node["id"]] = (node, parent)
    for c in node.get("children") or []:
        walk(c, out, node)


# 1. the yāʾ-annexed vocative stays on its own node (irab:142), not also on the annexed vocative's page
path = MAP / "design" / "spine-irab.json"
raw = open(path, encoding="utf-8", newline="").read()
crlf = "\r\n" in raw
sp = json.loads(raw)
J = {}
walk(sp["root"], J)
n401 = J["irab:401"][0]
n401["ids"] = [i for i in n401["ids"] if i != "منادي-مضاف-الي-ياء-متكلم"]
text = json.dumps(sp, ensure_ascii=False, indent=1)
if crlf:
    text = text.replace("\n", "\r\n")
open(path, "w", encoding="utf-8", newline="").write(text + ("\r\n" if crlf else "\n"))

PL = json.loads((MAP / "design" / "placements.json").read_text(encoding="utf-8"))
# 2. bundles and duplicates whose concept has its rows or pages elsewhere
PL["irab"]["مصدر"]["from"] = ["irab:285", "irab:282", "irab:280"]
PL["irab"]["مصدر"]["why"] += " Its rows among the governing nouns and the verb-like nouns repeat the designed kind 'verbal noun and quasi-verbal noun' (irab:285)."
PL["irab"]["listed-واو"]["from"] = ["irab:225", "irab:71"]
PL["irab"]["listed-واو"]["why"] += " Beneath the pronouns it stands for the pronoun wāw (واو الجماعة), a designed kind."
PL["irab"]["الف-اصليه-فيما-لا-يدخله-تصريف"] = {"how": "drop", "from": ["irab:107"], "why": "A morphology statement (the alif of words that admit no morphology is radical), shown on the morphology root's page; it had hung under the nominative through the alif of the dual."}
for cid in ["مجرد", "اسم-مزيد-فيه"]:
    PL["nahw"][cid]["from"] = sorted(set(PL["nahw"][cid].get("from") or []) | {"nahw:154", "nahw:8"})
    PL["nahw"][cid]["why"] += " The same row stood under the noun and under the verb; both are the morphology outline's division of the word by its letters."
PL["nahw"]["وقف-بهاء-سكت"] = {"how": "drop", "from": ["nahw:181"], "why": "The pause with the hāʾ of silence is a kind of pause, shown in the morphology outline; 3284 lists the hāʾ among the particles, which is where this row came from."}
PL["nahw"].pop("تاء-تانيث-ساكنه", None)          # stands for nahw:589 now; no row to drop
for cid in ["حروف-مشبهه-ب-ليس", "listed-ما-واخواتها"]:
    PL["nahw"][cid] = {"how": "attach", "to": "nahw:529", "why": "The particles that act like laysa (ما، لا، لات، إنْ) are the designed kind nahw:529; two books' names for it (link-row review, 2026-11-03)."}
(MAP / "design" / "placements.json").write_text(json.dumps(PL, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print("fixed")
