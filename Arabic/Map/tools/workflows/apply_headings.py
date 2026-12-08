"""Apply the verified classification headings (units/u-NNN.out.json) to the spine files.
Usage: python -I -X utf8 apply_headings.py [--dry]   (prints every change: id, Arabic, old -> new, reason)"""
import json, subprocess, sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[2]   # Arabic/Map
HERE = Path(__file__).resolve().parent
dry = "--dry" in sys.argv
names, reasons = {}, {}
for m in json.loads((HERE / "units.json").read_text(encoding="utf-8")):
    f = HERE / "units" / f"{m['name']}.out.json"
    if not f.exists():
        print("missing", m["name"])
        continue
    for x in json.loads(f.read_text(encoding="utf-8-sig"))["names"]:
        names[x["id"]] = x["en"].strip()
        reasons[x["id"]] = x.get("reason", "")
total = 0
for k in ("irab", "nahw", "sarf"):
    p = MAP / "design" / f"spine-{k}.json"
    sp = json.loads(p.read_text(encoding="utf-8"))
    changed, warn = [], []

    def walk(n, parent):
        if n.get("type") == "axis" and n.get("id") in names:
            new = names[n["id"]]
            if new != n.get("en", ""):
                changed.append((n["id"], n["ar"], n.get("en", ""), new, reasons.get(n["id"], "")))
                if not dry:
                    n["en"] = new
            if len(new.split()) > 6:
                warn.append(f"long: {n['id']} {new!r}")
        for c in n.get("children") or []:
            walk(c, n)
    walk(sp["root"], None)
    # siblings must still differ
    def sibs(n):
        seen = set()
        for c in n.get("children") or []:
            e = names.get(c.get("id"), c.get("en"))
            if e in seen:
                warn.append(f"siblings share {e!r} under {n['ar']}")
            seen.add(e)
            sibs(c)
    sibs(sp["root"])
    print(f"\n[{k}] {len(changed)} headings change; {len(warn)} warnings")
    for w in warn:
        print("   !", w)
    for sid, ar, old, new, why in changed:
        print(f"   {sid}  {ar}\n        {old!r} -> {new!r}   ({why[:110]})")
    total += len(changed)
    if not dry:
        p.write_text(json.dumps(sp, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        subprocess.run([sys.executable, "-I", "-X", "utf8", str(MAP / "tools" / "render_spine.py"), str(p), str(p.with_suffix(".md")), "--check"], check=True)
print("\ntotal", total)
