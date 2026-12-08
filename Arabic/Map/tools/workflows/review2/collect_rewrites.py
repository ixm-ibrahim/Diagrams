"""Turn the propagation pass's per-batch final results into rewrites.json for apply_final.py.
For a short text the editor gave the whole new text; for a long text, exact fragment
substitutions, applied here and verified (each old fragment must occur exactly once).
Usage: python -I -X utf8 collect_rewrites.py [propagate_result.json]"""
import json, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
hits_dir = HERE / "hits"
rewrites, left, problems = [], 0, []
for bf in sorted(hits_dir.glob("h-*.json")):
    if ".rewrite." in bf.name or ".final." in bf.name:
        continue
    batch = json.loads(bf.read_text(encoding="utf-8"))
    ff = hits_dir / (bf.stem + ".final.json")
    rf = hits_dir / (bf.stem + ".rewrite.json")
    src = ff if ff.exists() else rf if rf.exists() else None
    if src is None:
        problems.append(f"{bf.name}: no result file")
        continue
    res = {r["h"]: r for r in json.loads(src.read_text(encoding="utf-8"))["results"]}
    for t in batch["texts"]:
        r = res.get(t["h"])
        if r is None:
            problems.append(f"{bf.name}#{t['h']}: no result")
            continue
        if r["action"] == "leave":
            left += 1
            continue
        text = t["text"]
        if r.get("new_text") and not t.get("long"):
            new = r["new_text"]
        elif r.get("subs"):
            new = text
            for s in r["subs"]:
                n = new.count(s["old"])
                if n != 1:
                    problems.append(f"{bf.name}#{t['h']}: fragment occurs {n} times: {s['old'][:60]!r}")
                    if n == 0:
                        continue
                new = new.replace(s["old"], s["new"])
        elif r.get("new_text"):
            new = r["new_text"]
        else:
            problems.append(f"{bf.name}#{t['h']}: rewrite without new_text or subs")
            continue
        if new == text:
            left += 1
            continue
        rewrites.append({"srcs": t["srcs"], "ar": t.get("ar"), "old": text, "new": new, "note": r.get("note", ""), "batch": f"{bf.stem}#{t['h']}"})
(HERE / "rewrites.json").write_text(json.dumps(rewrites, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"rewrites: {len(rewrites)}, left as they were: {left}, problems: {len(problems)}")
for p in problems[:50]:
    print("  ", p)
lines = [f"{r['batch']:<10} {' / '.join(r['ar'] or [])[:60]}\n   {r['old'][:150]}\n-> {r['new'][:150]}" for r in rewrites if not any(len(r['old']) > 160 for _ in [0])]
(HERE / "rewrites.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
