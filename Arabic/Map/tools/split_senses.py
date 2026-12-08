"""Stage 1.5: apply the sense-check decisions. A provisional concept that a
reader found to hold two or more different concepts (homonyms glued by a
shared written name) is split into one concept per sense.

Two phases. First every split is applied on its own: each extra sense becomes
a new concept with a fresh id. Then senses are merged across concepts when
their main names agree with hamza forms and shadda intact (إنَّ, أنَّ, أنْ
stay apart; the أنَّ cut out of one glued concept joins the أنَّ cut out of
another). Two senses cut from the same concept never merge, whatever their
names: the reader separated them on purpose.

Usage: python -I -X utf8 split_senses.py SENSE_OUTPUT_JSON [MORE ...] [--out TEST_PATH]
Reads data/concepts.json, keeps a copy as data/concepts_stage1.json, writes
the new data/concepts.json and data/splits.json (what changed).
"""
from __future__ import annotations

import json
import re
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, term_key  # noqa: E402
from merge import pick_en, slug  # noqa: E402

SOFT_TASHKEEL = re.compile(r"[ً-ِْٰـۖ-ۭ]")   # everything but shadda


def vkey(s: str) -> str:
    """A name key that keeps what tells homonyms apart: hamza form and shadda."""
    s = SOFT_TASHKEEL.sub("", s.strip())
    s = re.sub(r"[^\w\sّ]", " ", s)
    words = []
    for w in s.split():
        if w.startswith("وال") and len(w) > 4:
            w = w[1:]
        if w.startswith("ال") and len(w) > 3:
            w = w[2:]
        words.append(w)
    return " ".join(words)


def load_results(paths: list[str]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for p in paths:
        o = json.loads(Path(p).read_text(encoding="utf-8"))
        if isinstance(o, dict) and "result" in o:
            o = o["result"]
        for r in o:
            if r:
                out[r["concept_id"]] = r
    return out


def other_names_index() -> dict[tuple[int, int, str], list[str]]:
    idx: dict[tuple[int, int, str], list[str]] = {}
    for f in (DATA / "extracted").glob("*.json"):
        d = json.loads(f.read_text(encoding="utf-8"))
        for e in d["entries"]:
            idx[(d["book_id"], e["heading_id"], e["term_ar"])] = [n for n in e.get("other_names_ar", []) if n and n.strip()]
    return idx


def build(cid: str, name: str, en: str, rows: list[dict], others: dict) -> dict:
    names: dict[str, set[int]] = defaultdict(set)
    parents: dict[str, set[int]] = defaultdict(set)
    for e in rows:
        names[e["term_ar"].strip()].add(e["book_id"])
        for n in others.get((e["book_id"], e["heading_id"], e["term_ar"]), []):
            names[n.strip()].add(e["book_id"])
        if e.get("parent_ar", "").strip():
            parents[e["parent_ar"].strip()].add(e["book_id"])
    name = name.strip() or max(names.items(), key=lambda kv: (len(kv[1]), -len(kv[0])))[0]
    ordered = [name] + [n for n in sorted(names, key=lambda n: -len(names[n])) if n != name]
    members = [dict(e, term_en=e.get("term_en", "")) for e in rows]
    return {
        "id": cid,
        "name": name,
        "names": [{"ar": n, "books": sorted(names.get(n, set()))} for n in ordered],
        "en": en or pick_en(members),
        "parents": [{"ar": p, "books": sorted(b)} for p, b in sorted(parents.items(), key=lambda kv: -len(kv[1]))],
        "books": sorted({e["book_id"] for e in rows}),
        "evidence": rows,
        "keys": sorted(({term_key(n) for n in names} | {term_key(name)}) - {""}),
    }


def absorb(t: dict, rec: dict) -> None:
    """Fold concept rec into concept t."""
    have = {x["ar"]: x for x in t["names"]}
    for nm in rec["names"]:
        if nm["ar"] in have:
            have[nm["ar"]]["books"] = sorted(set(have[nm["ar"]]["books"]) | set(nm["books"]))
        else:
            t["names"].append(nm)
    havep = {x["ar"]: x for x in t["parents"]}
    for p in rec["parents"]:
        if p["ar"] in havep:
            havep[p["ar"]]["books"] = sorted(set(havep[p["ar"]]["books"]) | set(p["books"]))
        else:
            t["parents"].append(p)
    t["evidence"].extend(rec["evidence"])
    t["books"] = sorted(set(t["books"]) | set(rec["books"]))
    t["keys"] = sorted(set(t["keys"]) | set(rec["keys"]))
    if not t.get("en") and rec.get("en"):
        t["en"] = rec["en"]


def main(paths: list[str], out: Path | None = None) -> None:
    concepts = json.loads((DATA / "concepts.json").read_text(encoding="utf-8"))
    if out is None:
        stage1 = DATA / "concepts_stage1.json"
        if not stage1.exists():
            stage1.write_text(json.dumps(concepts, ensure_ascii=False, indent=1), encoding="utf-8")
    results = load_results(paths)
    others = other_names_index()
    taken_ids = {c["id"] for c in concepts}
    # ---- phase 1: split, no joins -------------------------------------------------
    new_concepts: list[dict] = []
    origin: dict[str, str] = {}                   # new concept id -> the concept it was cut from
    is_sense: set[str] = set()                    # ids produced or renamed by a split
    log: list[dict] = []
    problems = 0
    for c in concepts:
        r = results.get(c["id"])
        if not r or r.get("one_concept") or len(r.get("senses", [])) < 2:
            new_concepts.append(c)
            continue
        n = len(c["evidence"])
        senses: list[tuple[dict, list[int]]] = []
        taken: set[int] = set()
        for s in r["senses"]:
            ids = [i for i in s["row_ids"] if 0 <= i < n and i not in taken]
            taken.update(ids)
            if ids:
                senses.append((s, ids))
        if len(senses) < 2:
            problems += 1
            log.append({"old_id": c["id"], "status": "kept (reader's split did not partition the rows)", "senses": []})
            new_concepts.append(c)
            continue
        missing = [i for i in range(n) if i not in taken]
        if missing:                                  # unassigned rows go to the largest sense
            senses.sort(key=lambda si: -len(si[1]))
            senses[0][1].extend(missing)
        main_key = term_key(c["name"])

        def keeps(si: tuple[dict, list[int]]) -> tuple[int, int]:
            s, ids = si
            return (sum(1 for i in ids if term_key(c["evidence"][i]["term_ar"]) == main_key), len(ids))
        senses.sort(key=keeps, reverse=True)
        entry = {"old_id": c["id"], "status": "split", "senses": []}
        for j, (s, ids) in enumerate(senses):
            rows = [c["evidence"][i] for i in sorted(ids)]
            if j == 0:
                cid = c["id"]
            else:
                base = slug(s["name_ar"]) if term_key(s["name_ar"]) else f"{c['id']}-sense{j + 1}"
                cid, k = base, 2
                while cid in taken_ids:
                    cid = f"{base}-{k}"; k += 1
                taken_ids.add(cid)
            rec = build(cid, s["name_ar"] or c["name"], s.get("en", "") or (c.get("en", "") if j == 0 else ""), rows, others)
            new_concepts.append(rec)
            origin[cid] = c["id"]
            is_sense.add(cid)
            entry["senses"].append({"id": cid, "name": rec["name"], "rows": len(rows), "note": s.get("note", "")})
        log.append(entry)
    # ---- phase 2: merge senses across concepts by exact main name ---------------------
    groups: dict[str, list[dict]] = defaultdict(list)
    for c in new_concepts:
        groups[vkey(c["name"])].append(c)
    gone: dict[str, str] = {}
    merges: list[dict] = []
    for key, members in groups.items():
        if not key or len(members) < 2 or not any(m["id"] in is_sense for m in members):
            continue
        untouched = [m for m in members if m["id"] not in is_sense]
        if len(untouched) > 1:
            merges.append({"name": key, "status": "left apart: several untouched concepts share the name", "ids": [m["id"] for m in members]})
            continue
        # senses cut from one concept never merge with each other; merge the rest into one survivor
        by_origin: dict[str, list[dict]] = defaultdict(list)
        for m in members:
            by_origin[origin.get(m["id"], "~" + m["id"])].append(m)
        if any(len(v) > 1 for v in by_origin.values()):
            same = [v for v in by_origin.values() if len(v) > 1]
            merges.append({"name": key, "status": "left apart: two senses of one concept share the name", "ids": [m["id"] for v in same for m in v]})
            members = [m for m in members if len(by_origin[origin.get(m["id"], "~" + m["id"])]) == 1]
            if len(members) < 2:
                continue
        survivor = untouched[0] if untouched else next((m for m in members if m["id"] not in origin or m["id"] == origin[m["id"]]), members[0])
        for m in members:
            if m is survivor:
                continue
            absorb(survivor, m)
            gone[m["id"]] = survivor["id"]
        merges.append({"name": key, "status": "merged", "into": survivor["id"], "ids": [m["id"] for m in members if m is not survivor]})
    new_concepts = [c for c in new_concepts if c["id"] not in gone]
    for entry in log:
        for s in entry["senses"]:
            if s["id"] in gone:
                s["merged_into"] = gone[s["id"]]
    new_concepts.sort(key=lambda c: (-len(c["books"]), c["name"]))
    target = out or DATA / "concepts.json"
    target.write_text(json.dumps(new_concepts, ensure_ascii=False, indent=1), encoding="utf-8")
    report = {"splits": log, "merges": merges}
    target.with_name(target.stem + "_splits.json" if out else "splits.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    split = [e for e in log if e["status"] == "split"]
    merged = [m for m in merges if m["status"] == "merged"]
    print(f"{len(concepts)} concepts -> {len(new_concepts)}; {len(split)} split into {sum(len(e['senses']) for e in split)} senses; "
          f"{sum(len(m['ids']) for m in merged)} senses merged by exact name into {len(merged)} concepts; "
          f"{len(merges) - len(merged)} name clashes left apart; {problems} readers' splits could not be applied")


if __name__ == "__main__":
    argv = sys.argv[1:]
    out = None
    if "--out" in argv:
        i = argv.index("--out"); out = Path(argv[i + 1]); argv = argv[:i] + argv[i + 2:]
    main(argv, out)
