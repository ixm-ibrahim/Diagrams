"""Extract the structure of the old planning-notes diagram: every vertex with its plain-text label,
its container (parent) and its position, and every edge (source -> target). Writes notes_tree.json
and notes_tree.md (containment and edges rendered as indented trees)."""
import sys, re, html, base64, zlib, urllib.parse, json
import xml.etree.ElementTree as ET
from pathlib import Path

src = Path(sys.argv[1])
out = Path(sys.argv[2])
raw = src.read_text(encoding="utf-8", errors="replace")
m = re.search(r'data-mxgraph="([^"]*)"', raw)
cfg = json.loads(html.unescape(m.group(1)))
root = ET.fromstring(cfg["xml"])


def inflate(d):
    if len(d) and d[0].tag == "mxGraphModel":
        return d[0]
    data = base64.b64decode((d.text or "").strip())
    s = urllib.parse.unquote(zlib.decompress(data, -15).decode("utf-8"))
    return ET.fromstring(s)


def plain(v):
    v = re.sub(r"<br\s*/?>", "\n", v or "", flags=re.I)
    v = re.sub(r"</(div|p|li)>", "\n", v, flags=re.I)
    v = re.sub(r"<[^>]+>", "", v)
    v = html.unescape(v)
    return re.sub(r"[ \t]+\n", "\n", v).strip()


pages = []
for d in root.findall(".//diagram"):
    g = inflate(d)
    cells = {}
    for c in g.iter():
        if c.tag in ("mxCell",):
            cid = c.get("id")
            if cid is None:
                continue
            cells[cid] = c
        elif c.tag in ("UserObject", "object"):
            inner = c.find("mxCell")
            if inner is not None:
                inner.set("value", c.get("label") or c.get("value") or "")
                cells[c.get("id")] = inner
    verts, edges = {}, []
    for cid, c in cells.items():
        if c.get("vertex") == "1":
            geo = c.find("mxGeometry")
            verts[cid] = {"id": cid, "label": plain(c.get("value")), "parent": c.get("parent"),
                          "x": float(geo.get("x") or 0) if geo is not None else 0, "y": float(geo.get("y") or 0) if geo is not None else 0,
                          "style": (c.get("style") or "")[:60]}
        elif c.get("edge") == "1":
            edges.append({"id": cid, "source": c.get("source"), "target": c.get("target"), "label": plain(c.get("value"))})
    pages.append({"name": d.get("name"), "vertices": verts, "edges": edges})
    print(f"page {d.get('name')}: {len(verts)} vertices, {len(edges)} edges, {sum(1 for v in verts.values() if v['label'])} labelled")

out.mkdir(parents=True, exist_ok=True)
(out / "notes_tree.json").write_text(json.dumps(pages, ensure_ascii=False, indent=1), encoding="utf-8")

lines = []
for pg in pages:
    V, E = pg["vertices"], pg["edges"]
    lines.append(f"# page {pg['name']}\n")
    # containment tree (vertex parent = container vertex), roots = parent not a vertex
    kids = {}
    for v in V.values():
        kids.setdefault(v["parent"], []).append(v["id"])
    # edge graph
    outs = {}
    for e in E:
        if e["source"] in V and e["target"] in V:
            outs.setdefault(e["source"], []).append((e["target"], e["label"]))
    indeg = {t: 0 for t in V}
    for s_, lst in outs.items():
        for t, _ in lst:
            indeg[t] += 1
    lines.append("## edge trees (source -> target), roots have no incoming edge\n")
    seen = set()

    def walk(vid, depth):
        if vid in seen or depth > 12:
            return
        seen.add(vid)
        lab = V[vid]["label"].replace("\n", " ⏎ ")[:160]
        lines.append("  " * depth + f"- {lab}  <!-- {vid} -->")
        for t, el in sorted(outs.get(vid, []), key=lambda x: (V[x[0]]["y"], V[x[0]]["x"])):
            if el:
                lines.append("  " * (depth + 1) + f"({el})")
            walk(t, depth + 1)

    roots = [v for v in V if indeg.get(v, 0) == 0 and outs.get(v)]
    for r in sorted(roots, key=lambda v: (V[v]["y"], V[v]["x"])):
        walk(r, 0)
    lines.append("\n## containment (vertices inside containers)\n")

    def walkc(pid, depth):
        for cid in sorted(kids.get(pid, []), key=lambda v: (V[v]["y"], V[v]["x"])):
            if cid in seen and depth == 0:
                continue
            lab = V[cid]["label"].replace("\n", " ⏎ ")[:160]
            if lab or kids.get(cid):
                lines.append("  " * depth + f"- {lab}  <!-- {cid} -->")
            walkc(cid, depth + 1)

    for pid in kids:
        if pid not in V:
            walkc(pid, 0)
    lines.append("\n## labels not reached by any edge or container\n")
    for v in sorted(V.values(), key=lambda v: (v["y"], v["x"])):
        if v["id"] not in seen and v["label"] and v["parent"] not in V:
            lines.append(f"- {v['label'].replace(chr(10), ' ⏎ ')[:200]}  <!-- {v['id']} -->")
(out / "notes_tree.md").write_text("\n".join(lines), encoding="utf-8")
print("written", out / "notes_tree.md", len(lines), "lines")
