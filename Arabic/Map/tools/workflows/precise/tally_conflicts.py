import json, sys, collections, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
p = r"C:\Users\IbrahimMahmoud\AppData\Local\Temp\claude\C--Users-IbrahimMahmoud-Documents-Personal-TurathCollections\29c47476-5794-44c3-aff1-c6736f0af6cf\tasks\w0b241z49.output"
raw = open(p, encoding='utf-8').read()
# find the JSON result
i = raw.find('{"flagged"')
d = json.loads(raw[i:]) if i >= 0 else None
if d is None:
    # maybe wrapped
    d = json.loads(raw)
    d = d.get("result", d)
print("keys", list(d.keys()))
print("flagged", d["flagged"], "upheld", len(d["upheld"]), "fixWrong", len(d["fixWrong"]), "notReal", len(d["notReal"]))
out = {"upheld": [], "fixWrong": [], "notReal": []}
for k in ("upheld", "fixWrong", "notReal"):
    for e in d[k]:
        j = e["judge"]; v = e.get("verify") or {}
        out[k].append({
            "gid": j["gid"], "verdict": j["verdict"], "conf": j.get("confidence"),
            "vverdict": v.get("verdict"), "better": v.get("better"),
            "fixes": j.get("fixes", []),
            "notions": j.get("notions", "")[:400],
            "vreason": (v.get("reason") or "")[:600],
        })
json.dump(out, open(r"C:\Users\IbrahimMahmoud\AppData\Local\Temp\claude\C--Users-IbrahimMahmoud-Documents-Personal-TurathCollections\29c47476-5794-44c3-aff1-c6736f0af6cf\scratchpad\conflict_results.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
# summary of upheld fixes
n = 0
for e in out["upheld"]:
    print(f"\n=== {e['gid']} judge={e['verdict']} conf={e['conf']} verify={e['vverdict']}")
    for f in e["fixes"]:
        n += 1
        print(f"  [{f.get('src')}] {f.get('at')}: {f.get('from_en')!r} -> {f.get('to_en')!r}")
    if e["better"]:
        print("  better:", e["better"][:300].replace("\n", " | "))
print("\nTOTAL upheld fixes:", n)
