"""Condensed briefs of the term review for the family pass: one line per change with the judge's
reason (shortened) and, for rejected changes, who refused and why (shortened)."""
import json
from pathlib import Path
HERE = Path(__file__).resolve().parent
def cut(s, n):
    s = (s or "").replace("\n", " ").strip()
    return s if len(s) <= n else s[:n].rsplit(" ", 1)[0] + " ..."
acc = json.loads((HERE / "changes_accepted.json").read_text(encoding="utf-8"))
rej = json.loads((HERE / "changes_rejected.json").read_text(encoding="utf-8"))
out = []
for c in sorted(acc, key=lambda c: (c["unit"], c["i"])):
    out.append(f"{c['unit']}#{c['i']} | {c['ar']} | {c['en_old']} -> {c['en_new']}" + (" | decided by rule 6" if c.get("decided") else "") +
               f"\n   judge: {cut(c['reason'], 500)}" + (f"\n   follow: {'; '.join(c['follow'])}" if c.get("follow") else ""))
(HERE / "accepted_brief.txt").write_text("\n".join(out) + "\n", encoding="utf-8")
out = []
for c in sorted(rej, key=lambda c: (c["unit"], c["i"])):
    who = [w for w, ok in (("the student", c.get("student_ok")), ("the scholar", c.get("scholar_ok"))) if not ok]
    out.append(f"{c['unit']}#{c['i']} | {c['ar']} | {c['en_old']} -> {c['en_new']} | REFUSED by {' and '.join(who)}"
               f"\n   judge: {cut(c['reason'], 400)}"
               + ("" if c.get("student_ok") else f"\n   student refused: {cut(c.get('student_says'), 400)}")
               + ("" if c.get("scholar_ok") else f"\n   scholar refused: {cut(c.get('scholar_says'), 400)}"))
(HERE / "rejected_brief.txt").write_text("\n".join(out) + "\n", encoding="utf-8")
for f in ("accepted_brief.txt", "rejected_brief.txt", "accepted.txt", "rejected.txt", "all-english.tsv"):
    print(f, (HERE / f).stat().st_size)
