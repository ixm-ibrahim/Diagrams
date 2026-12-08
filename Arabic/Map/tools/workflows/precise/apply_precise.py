"""Write the precision sweep's decided changes into the spines (2026-11-04): for each unit the final file where
the skeptic objected, else the proposal; then the unifier's changes on top. A change applies only when the
field's current text is the 'old' text the agent saw (else it is skipped and listed). An 'en' change records
the name before the run in design/alts_extra.json (by_id) so that the card still shows it; a name the unifier
put back is not recorded. --exclude FILE skips the (id, field) pairs listed one per line as 'id<TAB>field'
(the changes the verification refuted).
Usage: python -I -X utf8 apply_precise.py [--dry] [--exclude refuted.tsv]
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[3]
DESIGN = MAP / "design"
HERE = Path(__file__).resolve().parent
DRY = "--dry" in sys.argv
FIELDS = {"en", "division_en", "question_en", "criterion_en"}
EXCLUDE = set()
if "--exclude" in sys.argv:
    for line in Path(sys.argv[sys.argv.index("--exclude") + 1]).read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.startswith("id\t"):
            a, b = line.rstrip("\r\n").split("\t")[:2]
            EXCLUDE.add((a, b))


def load_spine(k):
    raw = open(DESIGN / f"spine-{k}.json", encoding="utf-8", newline="").read()
    return json.loads(raw), "\r\n" in raw


def save_spine(k, sp, crlf):
    text = json.dumps(sp, ensure_ascii=False, indent=1)
    if crlf:
        text = text.replace("\n", "\r\n")
    open(DESIGN / f"spine-{k}.json", "w", encoding="utf-8", newline="").write(text + ("\r\n" if crlf else "\n"))


SP = {k: load_spine(k) for k in ("irab", "nahw", "sarf")}
J = {}
for k in SP:
    def walk(n):
        J[n["id"]] = n
        for c in n.get("children") or []:
            walk(c)
    walk(SP[k][0]["root"])
A = json.loads((DESIGN / "alts_extra.json").read_text(encoding="utf-8"))
A.setdefault("by_id", {})


def alt(nid, en, src):
    lst = A["by_id"].setdefault(nid, [])
    if en and not any(x.get("en", "").lower() == en.lower() for x in lst):
        lst.append({"en": en, "src": src})


units = sorted(p for p in (HERE / "units").glob("p-*.json") if p.name.count(".") == 1)
decided = []
for u in units:
    stem = u.stem
    f = HERE / "units" / f"{stem}.final.json"
    if not f.exists():
        f = HERE / "units" / f"{stem}.prop.json"
    if not f.exists():
        print("! no decision for", stem)
        continue
    for c in json.loads(f.read_text(encoding="utf-8")).get("changes") or []:
        decided.append((stem, c))
uni = HERE / "unify.json"
if uni.exists():
    for c in json.loads(uni.read_text(encoding="utf-8")).get("changes") or []:
        decided.append(("unify", c))

applied, skipped, excluded = [], [], []
before = {}  # (id, field) -> the text before this run, for the alternative names
for stem, c in decided:
    nid, field = c.get("id"), c.get("field")
    new = (c.get("new") or "").strip()
    n = J.get(nid)
    if n is None or field not in FIELDS or not new:
        skipped.append((stem, nid, field, "unknown node or field, or empty text"))
        continue
    if (nid, field) in EXCLUDE:
        excluded.append((stem, nid, field))
        continue
    before.setdefault((nid, field), (n.get(field) or "").strip())
    cur = (n.get(field) or "").strip()
    old = (c.get("old") or "").strip()
    if stem != "unify" and old and cur != old:
        # the field moved on since the agent read it (an earlier change in the same run applies first); apply only if the old text is the one before that
        if cur == new:
            continue
        skipped.append((stem, nid, field, f"current text differs from 'old': {cur[:70]!r}"))
        continue
    if cur == new:
        continue
    n[field] = new
    applied.append((stem, nid, n.get("ar", ""), field, cur, new, (c.get("why") or "").strip()))
for (nid, field), orig in before.items():
    final = (J[nid].get(field) or "").strip()
    if field == "en" and final != orig:
        why = next((x[6] for x in applied if x[1] == nid and x[3] == field), "")
        alt(nid, orig, f"the name until 2026-11-04; replaced in the precision sweep: {why[:160]}")

lines = ["unit\tid\tar\tfield\told\tnew\twhy"] + ["\t".join(x).replace("\n", " ") for x in applied]
(HERE / "precise_changes.tsv").write_text("\n".join(lines) + "\n", encoding="utf-8")
(HERE / "skipped.tsv").write_text("\n".join("\t".join(x) for x in skipped) + "\n", encoding="utf-8")
from collections import Counter
net = sum(1 for (nid, field), orig in before.items() if (J[nid].get(field) or "").strip() != orig)
print(f"{len(decided)} decided, {len(applied)} applied ({net} fields differ from before the run), {len(skipped)} skipped, {len(excluded)} excluded;", dict(Counter(x[3] for x in applied)))
if DRY:
    print("dry run")
    sys.exit(0)
for k in SP:
    save_spine(k, SP[k][0], SP[k][1])
(DESIGN / "alts_extra.json").write_text(json.dumps(A, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print("written")
