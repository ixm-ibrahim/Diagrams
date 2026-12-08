"""Collect the second term review's result into final_changes.json for hits.py / apply_final.py:
the judges' changes both skeptics accepted (the consistency reader's fixes laid over them), and the
panel's word substitutions as text-level changes. Also writes readable accepted.txt, rejected.txt,
panel.txt and fixes.txt.
Usage: python -I -X utf8 collect2.py <workflow output file>"""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
raw = Path(sys.argv[1]).read_text(encoding="utf-8")
res = json.loads(raw)
res = res.get("result", res)
if isinstance(res, str):
    res = json.loads(res)

panel = res.get("panel") or []
changes = res.get("changes") or []
fixes = (res.get("fixes") or {}).get("fixes") or []
families = (res.get("fixes") or {}).get("families") or []
print(f"units {res.get('units')}, failed {res.get('failed')}, proposed {res.get('proposed')}, accepted {res.get('accepted')}; panel {len(panel)}; fixes {len(fixes)}")

accepted = [c for c in changes if c.get("student_ok") and c.get("scholar_ok") and c.get("en_new") and c["en_new"].strip().lower() != (c.get("en_old") or "").strip().lower()]
rejected = [c for c in changes if not (c.get("student_ok") and c.get("scholar_ok"))]

# the consistency reader's fixes: by Arabic and the English now accepted
final = []
fixed = 0
for c in accepted:
    rec = {"ar": c["ar"], "en_old": c["en_old"], "en_new": c["en_new"], "reason": c.get("reason", ""), "from": c.get("unit", ""), "panel": bool(c.get("panel"))}
    for f in fixes:
        if f["ar"].strip() == c["ar"].strip() and f["en_now"].strip().lower() == c["en_new"].strip().lower():
            rec["en_new"] = f["en_fix"]
            rec["reason"] = f["reason"] + " " + rec["reason"]
            fixed += 1
    final.append(rec)
seen = {(c["ar"], c["en_old"].strip().lower()) for c in final}
added = 0
for f in fixes:
    if not any(f["ar"].strip() == c["ar"].strip() and f["en_now"].strip().lower() in (c["en_new"].strip().lower(), c["en_old"].strip().lower()) for c in final):
        if (f["ar"], f["en_now"].strip().lower()) not in seen:
            final.append({"ar": f["ar"], "en_old": f["en_now"], "en_new": f["en_fix"], "reason": f["reason"], "from": "consistency", "panel": False})
            added += 1

# the panel's substitutions: text-level, the noun form first for an exact match, every form for the editor
n_panel = 0
for t in panel:
    if not t.get("translate") or not t.get("en"):
        continue
    forms = [x.strip() for x in t["en"].replace(",", ";").split(";") if x.strip()]
    if not forms:
        continue
    final.append({"ar": "", "en_old": t["word"], "en_new": forms[0], "forms": t["en"], "reason": t.get("reason", ""), "from": "panel", "text": True, "panel": True})
    n_panel += 1
(HERE / "final_changes.json").write_text(json.dumps(final, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"final_changes.json: {len(final)} ({len(accepted)} accepted, {fixed} fixed by the consistency reader, {added} added by it, {n_panel} panel words)")


def cut(s, n=300):
    s = (s or "").replace("\n", " ")
    return s if len(s) <= n else s[:n] + "…"


lines = []
for c in sorted(accepted, key=lambda c: (c.get("unit", ""), c.get("i", 0))):
    lines.append(f"{c.get('unit')}#{c.get('i')}  {c['ar']}\n   {c['en_old']}  ->  {c['en_new']}{'  [panel]' if c.get('panel') else ''}\n   {cut(c.get('reason'))}")
(HERE / "accepted.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
lines = []
for c in sorted(rejected, key=lambda c: (c.get("unit", ""), c.get("i", 0))):
    who = []
    if not c.get("student_ok"):
        who.append("student: " + cut(c.get("student_says"), 250))
    if not c.get("scholar_ok"):
        who.append("scholar: " + cut(c.get("scholar_says"), 250))
    lines.append(f"{c.get('unit')}#{c.get('i')}  {c['ar']}\n   {c['en_old']}  ->  {c['en_new']}\n   judge: {cut(c.get('reason'), 250)}\n   " + "\n   ".join(who))
(HERE / "rejected.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
lines = []
for t in panel:
    lines.append(f"{t['word']}  ({t.get('ar', '')})  ->  {t.get('en') if t.get('translate') else 'KEPT'}\n   {cut(t.get('reason'))}\n   alternatives: {', '.join(t.get('alternatives') or [])}")
(HERE / "panel.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
lines = [f"{f['ar']}: {f['en_now']} -> {f['en_fix']}\n   {cut(f['reason'])}" for f in fixes] + [""] + [f"FAMILY {f['family']}: {cut(f['decision'])}" for f in families]
(HERE / "fixes.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"accepted {len(accepted)}, rejected {len(rejected)}; panel translated {sum(1 for t in panel if t.get('translate'))}, kept {sum(1 for t in panel if not t.get('translate'))}")
