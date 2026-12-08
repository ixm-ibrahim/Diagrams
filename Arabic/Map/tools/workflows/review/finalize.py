"""Merge the per-unit accepted changes with the family decisions into final_changes.json.

A family decision (ar, en_now, en_final) overrides every accepted change for the same Arabic term;
en_final == en_now keeps the term (and cancels an accepted change for it). Each term's current
English is verified against the map (glossary, spines, english.json via all-english.tsv); a
decision whose en_now is not the current English is reported, and used only when the Arabic has
exactly one current English.
Usage: python -I -X utf8 finalize.py families_result.json"""
import json, re, sys
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRATCH = HERE.parent
MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")
norm = lambda s: re.sub(r"\s+", " ", (s or "").strip().lower())

# current English per Arabic
cur = defaultdict(set)
for l in (HERE / "all-english.tsv").read_text(encoding="utf-8").splitlines():
    if "\t" in l:
        en, ar = l.split("\t", 1)
        cur[ar.strip()].add(en.strip())
g = json.loads((MAP / "design" / "glossary.json").read_text(encoding="utf-8"))
for t in g["terms"]:
    cur[t["ar"]].add(t["en"])
for k in ("irab", "nahw", "sarf"):
    s = json.loads((MAP / "design" / f"spine-{k}.json").read_text(encoding="utf-8"))

    def walk(n):
        if n.get("en"):
            cur[n["ar"]].add(n["en"])
        for c in n.get("children") or []:
            walk(c)

    walk(s["root"])

# english.json slugs count as Arabic keys too (the family judges named concepts by slug)
english = json.loads((MAP / "data" / "english.json").read_text(encoding="utf-8"))
for slug, en in english.items():
    cur[slug].add(en)
# every English text in the map, for decisions that name a text rather than a term
alltexts = set(english.values()) | {t["en"] for t in g["terms"]}
for k in ("irab", "nahw", "sarf"):
    s = json.loads((MAP / "design" / f"spine-{k}.json").read_text(encoding="utf-8"))

    def walk2(n):
        for f in ("en", "question_en", "criterion_en", "page", "purpose_en"):
            if n.get(f):
                alltexts.add(n[f])
        for m in n.get("members") or []:
            if isinstance(m, dict) and m.get("en"):
                alltexts.add(m["en"])
        for c in n.get("children") or []:
            walk2(c)

    walk2(s["root"])

alltexts_n = {norm(t) for t in alltexts}
acc = json.loads((HERE / "changes_accepted.json").read_text(encoding="utf-8"))
fam = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
fam = fam.get("result", fam)

final = {}  # (ar, norm(en_old)) -> change
for c in acc:
    final[(c["ar"], norm(c["en_old"]))] = {"ar": c["ar"], "en_old": c["en_old"], "en_new": c["en_new"], "reason": c["reason"], "from": f"{c['unit']}#{c['i']}"}

overridden, kept, added, warnings = 0, 0, 0, []
for r in fam["results"]:
    d = r["decision"]
    status = "clean" if r["student_ok"] and r["scholar_ok"] else "objected"
    for x in d["decisions"]:
        ar, now, fin = x["ar"].strip(), x["en_now"].strip(), x["en_final"].strip()
        have = cur.get(ar, set())
        if not have:
            # a decision about a text (a question line, a member, a page fragment) rather than a term
            if norm(now) in alltexts_n:
                if norm(fin) != norm(now):
                    key = ("", norm(now))
                    final[key] = {"ar": "", "en_old": now, "en_new": fin, "reason": (x.get("reason") or d["family_reason"])[:600], "from": f"{r['tag']} {r['family']} ({status}) [text]"}
                    added += 1
                continue
            warnings.append(f"{r['tag']}: Arabic not in the map and text not found: {ar} ({now[:60]} -> {fin[:60]})")
            continue
        if now not in have:
            m = [h for h in have if norm(h) == norm(now)]
            if m:
                now = m[0]
            elif norm(fin) == norm(now):
                continue  # a keep of an English the map does not use for this Arabic: nothing to do
            elif norm(now) in alltexts_n:
                # the judge quoted a text (a question line, a member) rather than the term's name
                key = ("", norm(now))
                final[key] = {"ar": "", "en_old": now, "en_new": fin, "reason": (x.get("reason") or d["family_reason"])[:600], "from": f"{r['tag']} {r['family']} ({status}) [text]"}
                added += 1
                continue
            else:
                warnings.append(f"{r['tag']}: en_now '{now[:70]}' not among the map's {sorted(have)[:4]} for {ar}; SKIPPED")
                continue
        # cancel accepted changes for this Arabic (any en_old)
        for key in [k for k in final if k[0] == ar]:
            if final[key].get("from", "").startswith("u-"):
                del final[key]
                overridden += 1
        key = (ar, norm(now))
        if norm(fin) == norm(now):
            kept += 1
            final.pop(key, None)
            continue
        final[key] = {"ar": ar, "en_old": now, "en_new": fin, "reason": (x.get("reason") or d["family_reason"])[:600], "from": f"{r['tag']} {r['family']} ({status})"}
        added += 1

out = sorted(final.values(), key=lambda c: (c["from"], c["ar"]))
(HERE / "final_changes.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"accepted {len(acc)}; family decisions: overrode {overridden}, kept {kept}, changed {added}; final {len(out)}")
for w in warnings:
    print("  WARN", w)
# residual conflicts
by_ar = defaultdict(list)
for c in out:
    if c["ar"]:
        by_ar[c["ar"]].append(c)
for ar, cs in by_ar.items():
    if len({norm(c["en_new"]) for c in cs}) > 1:
        print("  CONFLICT same Arabic, different new:", ar, [(c["en_old"], c["en_new"], c["from"]) for c in cs])
by_new = defaultdict(set)
for c in out:
    if c["ar"]:
        by_new[norm(c["en_new"])].add(c["ar"])
strip = lambda a: re.sub(r"^(listed-|ال|أل)", "", a.replace("-", " ").replace("ـ", "")).strip()
for en, ars in by_new.items():
    # benign when the Arabic strings are one term in two spellings (a slug and a term)
    cores = {re.sub(r"[^؀-ۿ ]", "", strip(a)).replace("ال", "").replace(" ", "")[:12] for a in ars}
    if len(ars) > 1 and len(cores) > 1:
        print("  NOTE same new English for:", sorted(ars), "->", en)
lines = [f"{c['from']:<40} {c['ar']}  |  {c['en_old']}  ->  {c['en_new']}" for c in out]
(HERE / "final.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
