"""Collect the term-review result: every proposed change with the skeptics' verdicts, the accepted
set, and deterministic conflict checks (same new English for two Arabic terms, new English already
used for another Arabic term, chains old->new->newer, the same Arabic decided twice)."""
import json, re, sys
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = Path(sys.argv[1])
raw = OUT.read_text(encoding="utf-8")
res = json.loads(raw)
res = res.get("result", res)
changes = res["changes"]
print("units", res["units"], "failed", res["failed"], "proposed", res["proposed"], "accepted", res["accepted"], "len", len(changes))

(HERE / "changes_all.json").write_text(json.dumps(changes, ensure_ascii=False, indent=1), encoding="utf-8")
acc = [c for c in changes if c.get("student_ok") and c.get("scholar_ok")]
rej = [c for c in changes if not (c.get("student_ok") and c.get("scholar_ok"))]
(HERE / "changes_accepted.json").write_text(json.dumps(acc, ensure_ascii=False, indent=1), encoding="utf-8")
(HERE / "changes_rejected.json").write_text(json.dumps(rej, ensure_ascii=False, indent=1), encoding="utf-8")
print("accepted", len(acc), "rejected", len(rej), "decided(agent->doer)", sum(1 for c in acc if c.get("decided")))

# all English in use
pairs = [l.split("\t") for l in (HERE / "all-english.tsv").read_text(encoding="utf-8").splitlines() if "\t" in l]
en2ar = defaultdict(set)
for en, ar in pairs:
    en2ar[en.strip().lower()].add(ar)

norm = lambda s: re.sub(r"\s+", " ", s.strip().lower())
problems = []
# 1. same Arabic decided more than once (with different results)
by_ar = defaultdict(list)
for c in acc:
    by_ar[c["ar"]].append(c)
for ar, cs in by_ar.items():
    news = {norm(c["en_new"]) for c in cs}
    if len(news) > 1:
        problems.append(("same-ar-different-new", ar, [(c["unit"], c["en_old"], c["en_new"]) for c in cs]))
# 2. same new English for different Arabic terms (among accepted)
by_new = defaultdict(list)
for c in acc:
    by_new[norm(c["en_new"])].append(c)
for en, cs in by_new.items():
    ars = {c["ar"] for c in cs}
    if len(ars) > 1:
        problems.append(("same-new-different-ar", en, [(c["unit"], c["ar"], c["en_old"]) for c in cs]))
# 3. new English already in use for a different Arabic (and that Arabic's English is not itself changing away)
changing_away = {(c["ar"], norm(c["en_old"])) for c in acc}
for c in acc:
    others = {ar for ar in en2ar.get(norm(c["en_new"]), set()) if ar != c["ar"] and (ar, norm(c["en_new"])) not in changing_away}
    if others:
        problems.append(("new-already-used", c["unit"], c["ar"], c["en_old"], "->", c["en_new"], "used by", sorted(others)))
# 4. chains: new of one == old of another (different ar)
olds = {norm(c["en_old"]): c for c in acc}
for c in acc:
    o = olds.get(norm(c["en_new"]))
    if o and o["ar"] != c["ar"]:
        problems.append(("chain", c["unit"], c["ar"], c["en_old"], "->", c["en_new"], "which", o["unit"], o["ar"], "changes to", o["en_new"]))
# 5. accepted change whose en_old is not in use any more (stale), or whose ar is not in the units
for p in problems:
    print(json.dumps(p, ensure_ascii=False))
print("problems:", len(problems))

# a compact table for reading
lines = []
for c in sorted(acc, key=lambda c: (c["unit"], c["i"])):
    flag = "D" if c.get("decided") else " "
    lines.append(f"{c['unit']}#{c['i']:>2} {flag} {c['ar']}  |  {c['en_old']}  ->  {c['en_new']}")
(HERE / "accepted.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
lines = []
for c in sorted(rej, key=lambda c: (c["unit"], c["i"])):
    who = ("S" if not c.get("student_ok") else "-") + ("H" if not c.get("scholar_ok") else "-")
    lines.append(f"{c['unit']}#{c['i']:>2} {who} {c['ar']}  |  {c['en_old']}  ->  {c['en_new']}")
(HERE / "rejected.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
print("wrote accepted.txt, rejected.txt")
