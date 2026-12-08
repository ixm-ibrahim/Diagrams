"""The user's eighth reply (2026-11-05, morning): 'built' and 'indeclinable' were being used interchangeably for المبني,
and the pages said 'tool' for الأداة where the glossary says 'function word'. The glossary had decided both long ago
('Built word' dropped everywhere; 'tool' rejected), the page prose never followed. A workflow (sweep8h.js: one rewriter
and one checker per batch of eight nodes, 18 agents) rewrote the fields; this script applies the checked changes
(asserting the text it replaces), then the few edits outside the nodes: three concept cards, the inflection outline's
purpose line, and two glossary notes that had taken 'built' from this week's prose.
Usage: python -I -X utf8 round8h_edits.py <workflow-output.json> [--dry]
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
MAP = HERE.parents[2]
DESIGN = MAP / "design"
DRY = "--dry" in sys.argv
ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
LOG, MISS = [], []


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
GI = {t["ar"]: t for t in G["terms"]}

# ---- the workflow's checked changes
raw = json.load(open(ARGS[0], encoding="utf-8"))
result = raw.get("result", raw)
seen = set()
for batch in result:
    chk = batch.get("check") or {}
    for m in chk.get("missed") or []:
        MISS.append(("missed", m))
    for ch in chk.get("corrected") or []:
        nid, field, before, after = ch["id"], ch["field"], ch["before"], ch["after"]
        key = (nid, field)
        if key in seen:
            continue
        seen.add(key)
        n = J.get(nid)
        if n is None:
            MISS.append(("no node", nid))
            continue
        if field == "members":
            cur = json.dumps(n.get("members") or [], ensure_ascii=False)
            try:
                new_members = json.loads(after)
            except Exception:
                MISS.append(("members json", nid, after[:80]))
                continue
            cur_en = [m.get("en") for m in n.get("members") or []]
            new_en = [m.get("en") for m in new_members]
            cur_ar = [m.get("ar") for m in n.get("members") or []]
            new_ar = [m.get("ar") for m in new_members]
            if cur_ar != new_ar or len(cur_en) != len(new_en):
                MISS.append(("members ar changed", nid))
                continue
            if cur_en != new_en:
                for m, en in zip(n["members"], new_en):
                    if m.get("en") != en:
                        LOG.append((nid + " member " + (m.get("ar") or ""), m.get("en", ""), en))
                        m["en"] = en
            continue
        cur = n.get(field) or ""
        if cur == after:
            continue
        if cur != before:
            MISS.append(("before mismatch", nid, field, before[:80], cur[:80]))
            continue
        # safety: Arabic and digits identical
        import re
        def keep(s):
            return re.findall(r"[؀-ۿ]+|\d+", s)
        if keep(before) != keep(after):
            MISS.append(("arabic/digits differ", nid, field))
            continue
        LOG.append((nid + "." + field, before[:70], after[:70]))
        n[field] = after

# ---- edits outside the nodes
for key, new in (("مبني-علي-فتح", "Indeclinable on fatḥa"),
                 ("مبني-علي-كسر", "Indeclinable on kasra"),
                 ("مبني-من-اسماء", "Indeclinable nouns")):
    if E.get(key) != new:
        LOG.append(("english.json " + key, E.get(key, ""), new))
        E[key] = new

pur = SP["irab"][0].get("purpose_en") or ""
if "declinable or built" in pur:
    SP["irab"][0]["purpose_en"] = pur.replace("declinable or built", "declinable or indeclinable")
    LOG.append(("irab purpose_en", "declinable or built", "declinable or indeclinable"))

for ar, old, new in (("الإعراب", "a built word (هؤلاء)", "an indeclinable word (هؤلاء)"),
                     ("التابع", "a built vocative's wording", "an indeclinable vocative's wording"),
                     ("التابع", "may follow a built ", "may follow an indeclinable ")):
    t = GI[ar]
    if old in (t.get("note") or ""):
        t["note"] = t["note"].replace(old, new)
        LOG.append(("glossary note " + ar, old, new))
t = GI["المبني"]
tag = "2026-11-05, later: the pages said 'built' in a hundred places"
if tag not in (t.get("note") or ""):
    t["note"] = (t.get("note") or "").rstrip() + (" " + tag + " ('built on fatḥa', 'the built noun', 'its building vowel') though this entry had dropped the word; "
                "the user asked whether the two are meant to be interchangeable. They are not: 'indeclinable' is the one English of المبني, 'indeclinable on X' of مبني على X, "
                "'vowel of indeclinability' of حركة البناء, and 'built' is kept only for the morphology sense of بناء, how a word is formed (built from the perfect, the letters a word is built of), "
                "which is the reason the two senses need two English words. Swept by sweep8h.js and round8h_edits.py.")
    LOG.append(("glossary note المبني", "", "sweep recorded"))
t = GI["الأداة"]
tag = "2026-11-05, later:"
if tag not in (t.get("note") or ""):
    t["note"] = (t.get("note") or "").rstrip() + (" " + tag + " the guide pages still said 'conditional tool', 'jussive tool', 'exception tool' (the calque of أداة); "
                "they now say 'conditional word', 'jussive conditional word', 'exception word', 'interrogative word' and 'function word', the names the tree already used (nahw:398, 402, 404, 412, 400).")
    LOG.append(("glossary note الأداة", "", "sweep recorded"))

# ---- Part 2: the noun 'building' for البناء in eight pages the sweep's grep (\bbuilt\b) had not caught; the formation
# sense ('Role in building the sentence', 'word-building') stays.
for nid, old, new in (
        ("irab:86", "here their building and that they have no محل", "here their indeclinability and that they have no محل"),
        ("irab:101", "the building on kasr for معاملة الأصل", "the indeclinability on kasra for معاملة الأصل"),
        ("irab:235", "the building of its single noun", "the indeclinability of its single noun"),
        ("irab:249", "Their building: أسماء الشرط under المبني", "Their indeclinability: أسماء الشرط under المبني"),
        ("irab:284", "its building and position", "its indeclinability and position"),
        ("irab:303", "their building under المبني", "their indeclinability under المبني"),
        ("irab:358", "a vowel that is a building vowel and not a case sign", "a vowel that is a vowel of indeclinability and not a case sign"),
        ("nahw:223", "the building of the verb with them", "the indeclinability of the verb with them")):
    pg = J[nid].get("page") or ""
    if old in pg:
        J[nid]["page"] = pg.replace(old, new)
        LOG.append((nid + ".page", old, new))
    elif new not in pg:
        MISS.append(("part 2 not found", nid, old))

# ---- Part 3: the user asked 'why not Repetition?' for المحكي. The map's own prose had described الحكاية as 'repeating',
# which invited the word; the books define it by إيراد (giving the wording as it was given), and 'repetition' is the
# books' and the map's word for التكرار / التوكيد اللفظي (إعادة اللفظ). The two descriptions now say 'given'.
pg = J["irab:208"].get("page") or ""
old = "Quotation (الحكاية): a word repeated exactly as it was said or written, its own vowel kept"
new = "Quotation (الحكاية): a word or sentence given exactly as it was said or written, its own vowel kept"
if old in pg:
    J["irab:208"]["page"] = pg.replace(old, new)
    LOG.append(("irab:208.page", old, new))
t = GI["المحكي / الحكاية"]
note = t.get("note") or ""
old = "الحكاية is repeating a word exactly as it was said, its own vowel kept"
new = "الحكاية is giving a word exactly as it was said, its own vowel kept"
if old in note:
    note = note.replace(old, new).replace("and المحكي is the word so repeated", "and المحكي is the word so given")
    LOG.append(("glossary note المحكي / الحكاية", old, new))
tag = "2026-11-05, later: the user asked why not 'Repetition'."
if tag not in note:
    note = note.rstrip() + (" " + tag + " Not taken, for two reasons a student can check. 'Repetition' is already the map's English for التكرار and التوكيد اللفظي "
            "(Repetition of illā, Repetition of lā, Emphasis by repetition, Repeated vocative: 46 names), and the books define that notion by the very word, "
            "إعادة اللفظ الأول بعينه (Ibn Hishām's Qaṭr 6970; Ibn Mālik's Tashīl 13257; al-Kāfiya 122234: تكرير اللفظ الأول), while they define الحكاية by "
            "إيراد, giving the wording as the speaker gave it (Ibn Hishām's Ḥudūd 18280 and Abū Ḥayyān 16595: إيراد لفظ المتكلم على حسب ما أورده في الكلام; "
            "al-Ghalāyīnī 3284: إيراد اللفظ على ما تسمعه), so the two Arabic terms would share one English. And in two of the four cases nothing is said again: "
            "the cited word (كتبتُ 'يعلمُ') and the sentence used as a name (تأبط شرًّا) are quotes, not repetitions. Only the echo question repeats, and its cards say so. "
            "Nāẓir al-Jaysh's line (16826): حركة الحكاية قسيمة لحركة الإعراب, the quotation vowel is the counterpart of the inflection vowel.")
    LOG.append(("glossary note المحكي / الحكاية", "", "Repetition answered"))
t["note"] = note

for k, a, b in LOG:
    print(f"{k}: {a!r} -> {b!r}")
print(len(LOG), "edits")
if MISS:
    print(len(MISS), "MISSED/REFUSED:")
    for m in MISS:
        print("  ", m)
if DRY:
    print("dry run")
else:
    for k, (obj, crlf) in SP.items():
        save_json(DESIGN / f"spine-{k}.json", obj, crlf)
    save_json(DESIGN / "glossary.json", G, G_crlf)
    save_json(MAP / "data" / "english.json", E, E_crlf)
    with open(HERE / "round8h_edits.tsv", "w", encoding="utf-8", newline="") as f:
        for k, a, b in LOG:
            f.write(f"{k}\t{a}\t{b}\n")
    print("written")
