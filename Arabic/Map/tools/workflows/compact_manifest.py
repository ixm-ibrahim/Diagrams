import json, os
root = r"C:\Users\IBRAHI~1\AppData\Local\Temp\claude\C--Users-IbrahimMahmoud-Documents-Personal-TurathCollections\3dc1f8ad-7a49-4e76-a1f5-fd37d5c5dd08\scratchpad\sections"
tasks = json.load(open(os.path.join(root, "manifest.json"), encoding="utf-8"))
compact = []
for t in tasks:
    files = []
    for f in t["files"]:
        f = f.replace("\\", "/")
        rel = f.split("/sections/", 1)[1]           # <book>/<file> or <book>/parts/<file>
        files.append(rel.split("/", 1)[1])
    c = {"b": t["book_id"], "t": t["title"][:30], "f": files,
         "h": [[h["heading_id"], " > ".join(h["path"])[:80]] for h in t["headings"]]}
    if t.get("part"):
        c["p"] = t["part"]
    compact.append(c)
s = json.dumps(compact, ensure_ascii=False, separators=(",", ":"))
open(os.path.join(root, "manifest_compact.json"), "w", encoding="utf-8").write(s)
print(len(s))
print(s)
