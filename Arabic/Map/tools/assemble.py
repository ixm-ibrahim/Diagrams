"""Stage 3: turn the reconciled parent/child decisions into trees.

Usage: python -I -X utf8 assemble.py RECONCILE_OUTPUT_JSON [MORE ...] [--candidates BUNDLE_DIR] [--placements PLACEMENT_JSON ...]
Reads data/concepts.json (stage 1) and the reconciliation results (stage 2),
merges concepts that a reader judged to be one, and writes:
  data/tree.json              nodes and edges
  trees/all.md                the whole forest, every node once in full and
                              again as a short line wherever it also belongs
  trees/evidence.md           every node with each book's quoted definition
"""
from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, MAP, term_key  # noqa: E402

TREES = MAP / "trees"


def load_results(path: str) -> list[dict]:
    o = json.loads(Path(path).read_text(encoding="utf-8"))
    if isinstance(o, dict) and "result" in o:
        o = o["result"]
    return [r for r in o if r]


class Nodes:
    def __init__(self, concepts: list[dict]) -> None:
        self.by_id = {c["id"]: c for c in concepts}
        self.alias: dict[str, str] = {}          # merged id -> surviving id

    def canon(self, cid: str) -> str:
        while cid in self.alias:
            cid = self.alias[cid]
        return cid

    def merge(self, keep: str, other: str) -> None:
        keep, other = self.canon(keep), self.canon(other)
        if keep == other or other not in self.by_id or keep not in self.by_id:
            return
        a, b = self.by_id[keep], self.by_id[other]
        seen = {n["ar"] for n in a["names"]}
        for n in b["names"]:
            if n["ar"] in seen:
                for m in a["names"]:
                    if m["ar"] == n["ar"]:
                        m["books"] = sorted(set(m["books"]) | set(n["books"]))
            else:
                a["names"].append(n); seen.add(n["ar"])
        a["evidence"].extend(b["evidence"])
        a["books"] = sorted(set(a["books"]) | set(b["books"]))
        a["keys"] = sorted(set(a["keys"]) | set(b["keys"]))
        self.alias[other] = keep


def current_candidates(bundle_dir: Path) -> dict[str, set[str]]:
    """Per parent, the concept ids its current bundles offer as children (parts joined)."""
    out: dict[str, set[str]] = defaultdict(set)
    for m in json.loads((bundle_dir / "_manifest.json").read_text(encoding="utf-8")):
        b = json.loads(Path(m["file"]).read_text(encoding="utf-8"))
        base = m["id"].split("#")[0]
        out[base] |= {c["id"] for c in b["children"]}
        out[base] |= {x for l in b["listed_kinds"] for x in l["matches"]}
    return out


def main(paths: list[str], placement_paths: list[str] | None = None, bundle_dir: Path | None = None) -> None:
    concepts = json.loads((DATA / "concepts.json").read_text(encoding="utf-8"))
    nodes = Nodes(concepts)
    titles = {b["book_id"]: b["title"] for b in json.loads((DATA / "catalogue.json").read_text(encoding="utf-8"))}
    results = [r for p in paths for r in load_results(p)]
    for r in results:                            # a large parent was reconciled in parts: X#1, X#2 ...
        r["parent_id"] = r["parent_id"].split("#")[0]
    if bundle_dir is not None:                   # after a sense split, a child whose concept moved to another
        cands = current_candidates(bundle_dir)   # parent must not linger under the old one
        dropped = 0
        for r in results:
            c = cands.get(r["parent_id"])
            if c is None:
                continue
            keep = [ch for ch in r["children"] if not ch["member_ids"] or any(m in c for m in ch["member_ids"])]
            dropped += len(r["children"]) - len(keep)
            r["children"] = keep
        print(dropped, "children dropped because their concept is no longer a candidate of that parent")
    placements = [p for path in (placement_paths or []) for p in load_results(path)]
    # 1. apply merges and same-as-parent
    for r in results:
        pid = r["parent_id"]
        for cid in r.get("same_as_parent", []):
            nodes.merge(pid, cid)
        for ch in r["children"]:
            ids = [c for c in ch["member_ids"] if c in nodes.by_id]
            if len(ids) > 1:
                for other in ids[1:]:
                    nodes.merge(ids[0], other)
    for p in placements:                         # a loose node that a reader found to duplicate another
        if p["action"] == "same-as" and p.get("target_id") in nodes.by_id and p["node_id"] in nodes.by_id:
            nodes.merge(p["target_id"], p["node_id"])
    # 2. children edges, in the reconciled order; listed-only kinds become new nodes
    children: dict[str, list[dict]] = defaultdict(list)
    extra_id = 0
    for r in results:
        pid = nodes.canon(r["parent_id"])
        if pid not in nodes.by_id:
            continue
        for n in r.get("parent_extra_names", []):
            if n["ar"] and n["ar"] not in {x["ar"] for x in nodes.by_id[pid]["names"]}:
                nodes.by_id[pid]["names"].append({"ar": n["ar"], "books": [n["book_id"]]})
        for ch in r["children"]:
            ids = [nodes.canon(c) for c in ch["member_ids"] if c in nodes.by_id]
            if ids:
                cid = ids[0]
            else:
                extra_id += 1
                cid = f"listed-{term_key(ch['name_ar']).replace(' ', '-') or extra_id}"
                if cid not in nodes.by_id:
                    nodes.by_id[cid] = {"id": cid, "name": ch["name_ar"], "en": ch["en"], "names": [{"ar": ch["name_ar"], "books": ch["listed_by"]}],
                                        "books": ch["listed_by"], "evidence": [], "keys": [term_key(ch["name_ar"])], "parents": []}
            node = nodes.by_id[cid]
            for n in ch["names"]:
                if n["ar"] and n["ar"] not in {x["ar"] for x in node["names"]}:
                    node["names"].append({"ar": n["ar"], "books": [n["book_id"]]})
            if ch.get("en") and not node.get("en"):
                node["en"] = ch["en"]
            children[pid].append({"id": cid, "relation": ch["relation"], "khilaf": ch["khilaf"], "note": ch["note"],
                                  "confidence": ch["confidence"], "definition": [ch["definition_book_id"], ch["definition_heading_id"]]})
    # a repaired result may nest some children under a sibling (children_ids)
    for r in results:
        pid = nodes.canon(r["parent_id"])
        for ch in r["children"]:
            nest = ch.get("children_ids") or []
            if not nest:
                continue
            ids = [nodes.canon(c) for c in ch["member_ids"] if c in nodes.by_id]
            outer = ids[0] if ids else f"listed-{term_key(ch['name_ar']).replace(' ', '-')}"
            if outer not in nodes.by_id:
                continue
            nested_ids = set()
            for n in nest:
                n_c = nodes.canon(n)
                if n_c in nodes.by_id:
                    nested_ids.add(n_c)
                else:
                    cand = f"listed-{term_key(n).replace(' ', '-')}"
                    if cand in nodes.by_id:
                        nested_ids.add(cand)
                    else:
                        for cid, node in nodes.by_id.items():
                            if term_key(n) in node["keys"]:
                                nested_ids.add(cid); break
            moved = [c for c in children.get(pid, []) if c["id"] in nested_ids and c["id"] != outer]
            if moved:
                children[pid] = [c for c in children[pid] if c["id"] not in nested_ids or c["id"] == outer]
                children[outer] = moved + [c for c in children.get(outer, []) if c["id"] not in nested_ids]
    # 3. placements of loose nodes (stage 4). First the same-as decisions whose target is a
    #    listed-only kind (created only now): the real node takes the listed node's place.
    for p in placements:
        if p["action"] != "same-as":
            continue
        nid, target = nodes.canon(p["node_id"]), p.get("target_id", "")
        if nid not in nodes.by_id or target not in nodes.by_id or nodes.canon(target) == nid or not target.startswith("listed-"):
            continue
        for lst in children.values():
            for c in lst:
                if c["id"] == target:
                    c["id"] = nid
        children[nid] = children.get(nid, []) + [c for c in children.pop(target, []) if c["id"] != nid]
        node = nodes.by_id[nid]
        for n in nodes.by_id[target]["names"]:
            if n["ar"] not in {x["ar"] for x in node["names"]}:
                node["names"].append(n)
        node["books"] = sorted(set(node["books"]) | set(nodes.by_id[target]["books"]))
        del nodes.by_id[target]
    #    then attach under an existing node, or under a parent the books name that had no node of its own
    for p in placements:
        nid = nodes.canon(p["node_id"])
        if nid not in nodes.by_id or p["action"] not in ("attach", "new-parent"):
            continue
        edge = {"id": nid, "relation": p.get("relation") or "kind-of", "khilaf": "", "note": "placed: " + p.get("note", ""),
                "confidence": p.get("confidence", "medium"), "definition": [0, 0]}
        if p["action"] == "attach":
            parent = nodes.canon(p.get("parent_id", ""))
            if parent in nodes.by_id and parent != nid:
                children[parent].append(edge)
            continue
        np = p.get("new_parent") or {}
        under = nodes.canon(np.get("under_id", ""))
        if not np.get("name_ar") or under not in nodes.by_id:
            continue
        new_id = f"new-{term_key(np['name_ar']).replace(' ', '-')}"
        if new_id not in nodes.by_id:
            nodes.by_id[new_id] = {"id": new_id, "name": np["name_ar"], "en": np.get("en", ""),
                                   "names": [{"ar": np["name_ar"], "books": np.get("book_ids", [])}], "books": np.get("book_ids", []),
                                   "evidence": [], "keys": [term_key(np["name_ar"])], "parents": []}
            children[under].append({"id": new_id, "relation": "kind-of", "khilaf": "", "note": "parent named by the books, created at placement",
                                    "confidence": p.get("confidence", "medium"), "definition": [0, 0]})
        children[new_id].append(edge)
    # dedupe children per parent, keep first order; a node is never its own child
    for pid, lst in children.items():
        seen, out = set(), []
        for c in lst:
            if c["id"] in seen or c["id"] == pid:
                continue
            seen.add(c["id"]); out.append(c)
        children[pid] = out
    parents: dict[str, list[str]] = defaultdict(list)
    for pid, lst in children.items():
        for c in lst:
            parents[c["id"]].append(pid)
    live = {cid for cid in nodes.by_id if nodes.canon(cid) == cid}
    roots = [cid for cid in live if not parents.get(cid)]
    roots.sort(key=lambda cid: (-len(nodes.by_id[cid]["books"]), nodes.by_id[cid]["name"]))
    tree = {"nodes": {cid: nodes.by_id[cid] for cid in live}, "children": children, "roots": roots}
    (DATA / "tree.json").write_text(json.dumps(tree, ensure_ascii=False, indent=1), encoding="utf-8")
    index = ["# id	names	english	parent ids	books"]
    for cid in sorted(live, key=lambda c: (-len(nodes.by_id[c]["books"]), nodes.by_id[c]["name"])):
        n = nodes.by_id[cid]
        index.append(f"{cid}	{' / '.join(x['ar'] for x in n['names'][:6])}	{n.get('en', '')}	{', '.join(parents.get(cid, []))}	{len(n['books'])}")
    (DATA / "node_index.txt").write_text(chr(10).join(index) + chr(10), encoding="utf-8")
    render(tree, parents, titles)
    print(len(live), "nodes;", sum(len(v) for v in children.values()), "edges;", len(roots), "roots;",
          sum(1 for cid in live if len(parents.get(cid, [])) > 1), "nodes with more than one parent")


def line(node: dict, parents_n: int, en: bool = True) -> str:
    names = " / ".join(n["ar"] for n in node["names"][:5])
    s = f"**{names}**"
    if en and node.get("en"):
        s += f" : {node['en']}"
    s += f" : {len(node['books'])} book{'s' if len(node['books']) != 1 else ''}"
    if parents_n > 1:
        s += " : also elsewhere"
    return s


def best_definition(node: dict, pick: list[int]) -> tuple[str, str, int]:
    evs = [e for e in node.get("evidence", []) if e.get("definition_ar")]
    if not evs:
        return "", "", 0
    for e in evs:
        if [e["book_id"], e["heading_id"]] == pick:
            return e["definition_ar"], e.get("definition_en", ""), e["book_id"]
    e = max(evs, key=lambda e: (e["confidence"] == "high", len(e["definition_ar"])))
    return e["definition_ar"], e.get("definition_en", ""), e["book_id"]


def depths_from(children: dict[str, list[dict]], roots: list[str]) -> dict[str, int]:
    """Shallowest distance of every node from the given roots (breadth first, roots in order)."""
    depth: dict[str, int] = {}
    frontier = [r for r in roots]
    for r in frontier:
        depth.setdefault(r, 0)
    while frontier:
        nxt = []
        for u in frontier:
            for c in children.get(u, []):
                v = c["id"]
                if v not in depth:
                    depth[v] = depth[u] + 1
                    nxt.append(v)
        frontier = nxt
    return depth


def render(tree: dict, parents: dict[str, list[str]], titles: dict[int, str]) -> None:
    TREES.mkdir(parents=True, exist_ok=True)
    nodes, children = tree["nodes"], tree["children"]
    depth = depths_from(children, tree["roots"])
    out = ["# The merged outline", "",
           "Every concept the read books define, placed under the parent the books give it. "
           "Names separated by slashes are the names the books use for one concept. "
           "A node that belongs in more than one place is written in full once and as a short line elsewhere. "
           "Each node's definitions, book by book, are in evidence.md.", ""]
    done: set[str] = set()

    def walk(cid: str, d: int, edge: dict | None) -> None:
        node = nodes[cid]
        ind = "  " * d
        if cid in done or d > depth.get(cid, d):      # shown in full at its shallowest place only
            out.append(f"{ind}- {line(node, 2, en=False)}  <!-- {cid}, see elsewhere -->")
            return
        done.add(cid)
        out.append(f"{ind}- {line(node, len(parents.get(cid, [])))}  <!-- {cid} -->")
        d_ar, d_en, b = best_definition(node, edge["definition"] if edge else [0, 0])
        if d_ar:
            out.append(f"{ind}  - {d_ar}  ({titles.get(b, b)})")
            if d_en:
                out.append(f"{ind}    {d_en}")
        if edge and edge.get("khilaf"):
            out.append(f"{ind}  - dispute: {edge['khilaf']}")
        for ch in children.get(cid, []):
            walk(ch["id"], d + 1, ch)

    for r in tree["roots"]:
        walk(r, 0, None)
        out.append("")
    (TREES / "all.md").write_text("\n".join(out) + "\n", encoding="utf-8")
    ev = ["# Evidence, node by node", "", "Each book's own words for each concept, with the book and heading they come from.", ""]
    for cid in sorted(nodes, key=lambda c: (-len(nodes[c]["books"]), nodes[c]["name"])):
        node = nodes[cid]
        ev.append(f"## {' / '.join(n['ar'] for n in node['names'])}  <!-- {cid} -->")
        if node.get("en"):
            ev.append(f"{node['en']}")
        ev.append("")
        for e in sorted(node.get("evidence", []), key=lambda e: (e["book_id"], e["heading_id"])):
            where = f"{titles.get(e['book_id'], e['book_id'])}, heading {e['heading_id']}"
            ev.append(f"- {e['term_ar']} ({where})" + (f": {e['definition_ar']}" if e["definition_ar"] else ": named only"))
            if e.get("definition_en"):
                ev.append(f"  {e['definition_en']}")
            if e.get("kinds_ar"):
                ev.append(f"  kinds: {'، '.join(e['kinds_ar'])}")
            if e.get("khilaf"):
                ev.append(f"  dispute: {e['khilaf']}")
        ev.append("")
    (TREES / "evidence.md").write_text("\n".join(ev) + "\n", encoding="utf-8")


if __name__ == "__main__":
    argv = sys.argv[1:]
    placement_paths: list[str] = []
    bundle_dir: Path | None = None
    if "--candidates" in argv:
        i = argv.index("--candidates")
        bundle_dir = Path(argv[i + 1]); argv = argv[:i] + argv[i + 2:]
    if "--placements" in argv:
        i = argv.index("--placements")
        placement_paths, argv = argv[i + 1:], argv[:i]
    main(argv, placement_paths, bundle_dir)
