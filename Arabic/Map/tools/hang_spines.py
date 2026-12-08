"""Hang the merged concepts (data/tree.json) under the designed spines
(design/spine-*.json), one hung outline per organisation, and write:

  data/hung.json                 what build_viewer.py reads
  trees/irab.md, nahw.md, sarf.md  the three outlines as hung, readable
  trees/unplaced.md              the concepts no spine reaches

How a concept finds its place. A spine node names the existing concepts it
stands for (its ids). The spine node takes those concepts' names and wording
onto its own page, and their children hang beneath it:
  - a child that is a kind hangs beneath the node (or beneath the kind it is
    a kind of), and is shown in the tree;
  - a child that is not a kind (the books' rulings, conditions, properties,
    parts and topics of the concept) is a RULING of the node: it hangs beneath
    it with the link marked `rl` (its group: rule, condition, property, part,
    topic), and the viewer shows it in the node's card, not in the tree; its
    own children are its cases (`rl` = case) or sub-rulings, nested with it;
  - a child the same spine names elsewhere is shown at its own spine place;
  - a child only another outline's spine names is a pointer into that outline
    (`xref`): a link row in the tree when it is a kind, a link in the card when
    it is a ruling;
  - the child's own subtree comes with it under the same rules.
design/placements.json (written from the classification pass) overrides the
mechanical rule for single concepts: {outline: {concept id: {"how": ...}}}
  "attach"  to: spine id   the concept is that spine node; it joins its page
  "under"   to: spine id   the concept hangs beneath that node, as a kind
  "topic"   [to: spine id] the concept is a ruling, not a kind (of that node
                           when "to" is given, else of its own)
  "xref"    outline: k     the concept belongs to that outline: pointer
  "pending"                treated as a kind
  "keep"                   the mechanical place is right, and the concept stays
                           in this outline even if another outline's node later
                           claims it (it is not turned into a pointer)
  "same"    to: concept id the concept restates that concept (hung in this
                           outline) and is folded into it: no row of its own;
                           its names, books and wording are shown in that
                           concept's card, and its own children hang beneath
                           that concept
  "drop"    from: [ids]     the rows of the concept beneath those parents are
                           wrong and go; only when the concept keeps a row
                           elsewhere (here or in another outline)
A "topic" placement that names "to" (and may carry "group") is applied even
where the concept is not reached by its own parent, so a ruling can be moved
to a node of another outline (with an "xref" placement in the outline it
leaves); so is "under". A concept placed this way is not shown at the place
its book parent would give it.
Each may carry "why", shown with the concept in the viewer and the Markdown.
design/rulings.json (written from the structure pass) orders and nests the
rulings of each node and merges the duplicates:
  {outline: {owner id: {entry id: {"group": g, "order": n, "parent": id or "",
                                    "same_as": id (the entry it restates)}}}}
A concept reached twice in one outline is shown in full at its shallowest
place and referred to elsewhere (the viewer and the Markdown both do this).
What no spine reaches at all goes to trees/unplaced.md.

Every spine node carries a permanent id ({outline}:{n}); a node without one
is given the next free number and the spine file is rewritten.

Usage: python -I -X utf8 hang_spines.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from assemble import TREES, best_definition, line  # noqa: E402
from bundle_senses import heading_titles  # noqa: E402
from common import DATA, MAP  # noqa: E402

DESIGN = MAP / "design"
PLACEMENTS = DESIGN / "placements.json"
RULINGS = DESIGN / "rulings.json"
OUTLINES = ["irab", "nahw", "sarf"]
NAMES = {"nahw": "naḥw", "irab": "iʿrāb", "sarf": "ṣarf"}
TYPE_LABEL = {"axis": "تقسيم / classification", "kind": "نوع / kind", "list": "قائمة / list",
              "guide": "دليل / guide", "step": "خطوة / step"}
KIND_RELATIONS = {"kind-of"}
RULING_GROUP = {"rule-about": "rule", "property-of": "property", "part-of": "part", "topic": "topic"}
GROUP_ORDER = {"rule": 0, "condition": 1, "property": 2, "part": 3, "topic": 4, "case": 5}
ORDER = {"axis": 0, "kind": 0, "list": 0, "step": 0, "guide": 1}
ENGLISH = DATA / "english.json"   # house-style English for the book concepts, written by the gloss pass


def stamp_ids(spine: dict, key: str) -> bool:
    """Give every node a permanent id ({key}:{n}); nodes that have one keep it."""
    used: set[str] = set()

    def collect(n: dict) -> None:
        if n.get("id"):
            used.add(n["id"])
        for c in n.get("children") or []:
            collect(c)

    collect(spine["root"])
    counter = 0
    changed = False

    def assign(n: dict) -> None:
        nonlocal counter, changed
        if not n.get("id"):
            while True:
                counter += 1
                i = f"{key}:{counter}"
                if i not in used:
                    break
            used.add(i)
            rest = dict(n)
            n.clear()
            n["id"] = i
            n.update(rest)
            changed = True
        for c in n.get("children") or []:
            assign(c)

    assign(spine["root"])
    return changed


def group_of(edge: dict) -> str:
    return RULING_GROUP.get(edge.get("relation", "kind-of"), "topic")


class Outline:
    def __init__(self, key: str):
        self.key = key
        self.nodes: dict[str, dict] = {}       # spine id -> record
        self.edges: dict[str, list[dict]] = {}  # parent id -> edges (spine or concept)
        self.attached: dict[str, str] = {}      # concept id -> the spine node that names it (first wins)
        self.hung: set[str] = set()             # concepts hung beneath some node of this outline
        self.root = ""
        self.placed = 0
        self.loose = 0                          # kinds hung straight beneath a node that has designed children
        self.dropped: list[str] = []            # structure-pass decisions that could not be applied

    def add_edge(self, pid: str, edge: dict) -> None:
        lst = self.edges.setdefault(pid, [])
        if any(e["id"] == edge["id"] for e in lst):
            return
        lst.append(edge)

    def walk(self, node: dict, N: dict, parent: str | None = None) -> str:
        sid = node["id"]
        typ = node.get("type", "kind")
        ids = [i for i in (node.get("ids") or []) if i in N]
        self.nodes[sid] = {
            "ar": node["ar"], "en": node.get("en", ""), "type": typ, "page": node.get("page", ""),
            "question_ar": node.get("question_ar", ""), "question_en": node.get("question_en", ""),
            "criterion_ar": node.get("criterion_ar", ""), "criterion_en": node.get("criterion_en", ""),
            "inferred": bool(node.get("inferred")), "members": node.get("members") or [],
            "books": sorted({int(b) for b in (node.get("books") or [])}), "ids": ids,
            "refers_to": [(r.get("id") or r.get("to") or "") if isinstance(r, dict) else str(r) for r in (node.get("refers_to") or [])],
            # a lone classification folded into this node (fold_lone.py): the node is the classification
            "division_en": node.get("division_en", ""), "division_ar": node.get("division_ar", ""),
            "division_page": node.get("division_page", ""), "division_inferred": bool(node.get("division_inferred")),
            "division_books": sorted({int(b) for b in (node.get("division_books") or [])}), "division_id": node.get("division_id", ""),
        }
        for i in ids:
            self.attached.setdefault(i, sid)
        if parent is None:
            self.root = sid
        else:
            self.add_edge(parent, {"id": sid, "relation": typ})
        for c in node.get("children") or []:
            self.walk(c, N, sid)
        return sid

    def attach(self, cid: str, sid: str) -> None:
        rec = self.nodes[sid]
        if cid not in rec["ids"]:
            rec["ids"].append(cid)
        self.attached.setdefault(cid, sid)

    def hang(self, others: set[str], E: dict, PL: dict, edge_of: dict, RL: dict) -> None:
        """Hang beneath every spine node the children of the concepts it names."""
        designed = {sid for sid in self.nodes if self.edges.get(sid)}
        placed: set[str] = set()

        def is_kind(ch: dict, pl: dict) -> bool:
            if pl.get("how") == "topic":
                return False
            if pl.get("how") in ("pending", "under"):
                return True
            return ch.get("relation", "kind-of") in KIND_RELATIONS

        def place(edge: dict, under: str, rl: str | None = None) -> None:
            """Hang `edge` beneath `under`; rl names the ruling group when the edge is a ruling, or a case inside one."""
            cid = edge["id"]
            if cid in self.attached:                 # shown at its own spine place
                return
            e = dict(edge)
            if rl:
                e["rl"] = rl
            if cid in others:                        # another outline's: point there
                e["xref"] = True
                self.add_edge(under, e)
                return
            self.add_edge(under, e)
            if cid in self.hung:
                return
            self.hung.add(cid)
            for ch in E.get(cid, []):
                if ch["id"] in placed:               # placed by hand elsewhere: not shown at its book place
                    continue
                pl = PL.get(ch["id"]) or {}
                c = dict(ch)
                if pl.get("why"):
                    c["placed"] = pl["why"]
                if rl:                               # inside a ruling: its cases and its sub-rulings stay with it
                    place(c, cid, "case" if is_kind(ch, pl) else group_of(ch))
                elif is_kind(ch, pl):
                    place(c, cid)
                else:
                    to = pl.get("to", "")
                    owner = to if pl.get("how") == "topic" and (to in self.nodes or to in self.hung) else cid
                    place(c, owner, group_of(ch))

        # what the classification and structure passes placed by hand: beneath a named spine node now,
        # beneath a book concept once that concept is hung (deferred); as a kind ("under") or a ruling ("topic" with "to")
        deferred = []

        def kept(to: str) -> str:
            """A target folded into another concept ("same") stands for that concept."""
            hops = 0
            while (PL.get(to) or {}).get("how") == "same" and hops < 5:
                to = PL[to].get("to", "")
                hops += 1
            return to

        # every concept placed by hand is known before anything is hung, so that none is also dragged in beneath its book parent
        placed |= {cid for cid, pl in PL.items() if cid in edge_of and (pl.get("how") == "under" or (pl.get("how") == "topic" and pl.get("to")))}
        for cid, pl in PL.items():
            how = pl.get("how")
            if how not in ("under", "topic") or (how == "topic" and not pl.get("to")):
                continue
            to = kept(pl.get("to", ""))
            if cid not in edge_of:
                print(f"{self.key}: placement of unknown concept {cid!r} ignored")
                continue
            edge = dict(edge_of[cid])
            if pl.get("why"):
                edge["placed"] = pl["why"]
            rl = None if how == "under" else (pl.get("group") or group_of(edge))
            self.placed += 1
            if to in self.nodes:
                place(edge, to, rl)
            elif to in edge_of:
                deferred.append((edge, to, rl))
            else:
                print(f"{self.key}: placement of {cid} under unknown node {to!r} ignored")

        # the rest: the children of the concepts each spine node stands for
        for sid in list(self.nodes):
            rec = self.nodes[sid]
            seen: set[str] = set()
            todo = []
            for cid in rec["ids"]:
                for ch in E.get(cid, []):
                    c = ch["id"]
                    if c in self.attached or c in placed or c in seen:
                        continue
                    seen.add(c)
                    todo.append(ch)
            for ch in todo:
                cid = ch["id"]
                pl = PL.get(cid) or {}
                edge = dict(ch)
                if pl.get("why"):
                    edge["placed"] = pl["why"]
                if pl:
                    self.placed += 1
                if is_kind(ch, pl):
                    if sid in designed and cid not in others:
                        self.loose += 1
                    place(edge, sid)
                else:
                    to = pl.get("to", "")
                    owner = to if pl.get("how") == "topic" and to in self.nodes else sid
                    place(edge, owner, group_of(ch))

        while deferred:                              # a target may itself be placed by hand: keep going until nothing more can be hung
            rest = []
            for edge, to, rl in deferred:
                if to in self.hung:
                    place(edge, to, rl)
                else:
                    rest.append((edge, to, rl))
            if len(rest) == len(deferred):
                for edge, to, rl in rest:
                    print(f"{self.key}: placement of {edge['id']} under {to!r} ignored, that concept is not hung here")
                break
            deferred = rest

        # "same" placements: a concept that restates another concept hung here is folded into it
        for cid, pl in PL.items():
            if pl.get("how") != "same":
                continue
            to = pl.get("to", "")
            hops = 0
            while (PL.get(to) or {}).get("how") == "same" and hops < 5:   # a chain of folds ends at the kept concept
                to = PL[to].get("to", "")
                hops += 1
            if cid in self.attached or to == cid or not to:
                print(f"{self.key}: fold of {cid} into {to!r} ignored")
                continue
            keeper = next((e for lst in self.edges.values() for e in lst if e["id"] == to and not e.get("xref")), None)
            if keeper is None:
                print(f"{self.key}: fold of {cid} into {to!r} ignored, that concept is not hung here")
                continue
            for lst in self.edges.values():
                lst[:] = [e for e in lst if e["id"] != cid]
            self.edges.pop(cid, None)
            keeper.setdefault("also", []).append(cid)
            if pl.get("why"):
                keeper.setdefault("also_why", {})[cid] = pl["why"]
            self.hung.add(cid)
            self.placed += 1
            for ch in E.get(cid, []):                # its own children now hang beneath the kept concept
                if ch["id"] in placed:
                    continue
                pl2 = PL.get(ch["id"]) or {}
                c = dict(ch)
                if pl2.get("why"):
                    c["placed"] = pl2["why"]
                if is_kind(ch, pl2):
                    place(c, to)
                else:
                    place(c, to, group_of(ch))

        # the structure pass: order, nesting and merging of each owner's rulings
        for owner, decisions in RL.items():
            if owner not in self.nodes and owner not in self.hung:
                self.dropped.append(f"{owner}: owner not in this outline")
                continue
            where: dict[str, str] = {}               # every edge beneath the owner (rulings, and the kinds they may now sit under)

            def index(pid: str, d: int = 0) -> None:
                for e in self.edges.get(pid, []):
                    if e["id"] not in where and d < 6:
                        where[e["id"]] = pid
                        index(e["id"], d + 1)

            index(owner)
            for cid, d in decisions.items():
                if self.attached.get(cid) == owner:      # the entry stands for the owner's own page now: nothing to sort
                    continue
                if (PL.get(cid) or {}).get("how") in ("same", "attach"):
                    continue                             # folded, or a spine node's page now: the decision is moot (a pointer row keeps its order)
                pl_to = (PL.get(cid) or {}).get("to") or ""
                by_hand = bool(pl_to) and pl_to != owner      # a placement nests it under another node: its group and order apply, not its nesting
                if cid not in where:
                    # a ruling that moved with its parent to another node keeps its group and order there
                    pid = next((p for p, lst in self.edges.items() for e in lst if e["id"] == cid and e.get("rl")), None)
                    if pid is not None:
                        e = next(x for x in self.edges[pid] if x["id"] == cid)
                        if d.get("group") and e.get("rl") != "case":
                            e["rl"] = d["group"]
                        if d.get("order"):
                            e["order"] = d["order"]
                    elif not by_hand and not any(e["id"] == cid and not e.get("rl") for lst in self.edges.values() for e in lst):
                        self.dropped.append(f"{owner}/{cid}: not beneath it")   # (a kind somewhere in this outline now: moot)
                    continue
                lst = self.edges[where[cid]]
                e = next(x for x in lst if x["id"] == cid)
                if not e.get("rl"):
                    if (PL.get(cid) or {}).get("how") in ("under", "attach") or not d.get("group"):
                        continue                         # made a kind by a placement: the ruling decision is moot
                    e["rl"] = d["group"]                 # fell back to a kind (its parent was folded or attached): the decision still holds
                if d.get("same_as"):
                    same = kept(d["same_as"])            # a folded target stands for the concept it was folded into
                    if same in where and same != cid:
                        e["same"] = same
                    elif same == owner or self.attached.get(same) == owner or same in self.hung:
                        pass                             # restates the owner's own page, or an entry shown elsewhere in this outline: left as it is
                    else:
                        self.dropped.append(f"{owner}/{cid}: same_as {d['same_as']!r} not beneath it")
                if d.get("group") and e.get("rl") != "case":
                    e["rl"] = d["group"]
                if d.get("order"):
                    e["order"] = d["order"]
                if by_hand:
                    continue
                parent = d.get("parent", "")
                if parent and (parent == owner or self.attached.get(parent) == owner):
                    parent = ""                          # its parent entry is the owner's own page: the owner holds it
                target = parent if parent else owner
                if target != where[cid] and (target == owner or target in where) and target != cid:
                    lst.remove(e)
                    tl = self.edges.setdefault(target, [])
                    if not any(x["id"] == cid for x in tl):   # already there by another path: one edge, not two
                        tl.append(e)
                    where[cid] = target

        # kinds first (spine nodes in their fixed order), then the rulings by group and decided order
        def key_of(pid: str):
            def k(ie):
                i, e = ie
                if e["id"] in self.nodes:
                    return (0, ORDER.get(self.nodes[e["id"]]["type"], 1), 0, i)
                if not e.get("rl"):
                    return (1, 1 if e.get("xref") else 0, 0, i)
                return (2, GROUP_ORDER.get(e["rl"], 9), e.get("order", 10**6), i)
            return k

        for pid, lst in self.edges.items():
            lst[:] = [e for _, e in sorted(enumerate(lst), key=key_of(pid))]

    @property
    def inside(self) -> set[str]:
        return set(self.nodes) | self.hung


def bfs(edges: dict[str, list[dict]], root: str, inside: set[str]) -> tuple[dict[str, int], dict[str, str | None]]:
    depth, prev = {root: 0}, {root: None}
    frontier = [root]
    while frontier:
        nxt = []
        for u in frontier:
            for c in edges.get(u, []):
                v = c["id"]
                if v not in depth and v in inside:
                    depth[v], prev[v] = depth[u] + 1, u
                    nxt.append(v)
        frontier = nxt
    return depth, prev


def render(o: Outline, outlines: dict[str, Outline], N: dict, PAR: dict, titles: dict, view: dict) -> int:
    inside = o.inside
    depth, prev = bfs(o.edges, o.root, inside)
    out: list[str] = []

    def walk(nid: str, d: int, edge: dict | None, parent: str | None) -> None:
        ind = "  " * d
        placed = f"  <!-- placed: {edge['placed']} -->" if edge and edge.get("placed") else ""
        rl = f" ⟨{edge['rl']}⟩" if edge and edge.get("rl") else ""
        same = f"  <!-- same as {edge['same']} -->" if edge and edge.get("same") else ""
        if nid in o.nodes:
            rec = o.nodes[nid]
            extra = ""
            if rec["type"] == "axis":
                q = rec["question_ar"] + (f" / {rec['question_en']}" if rec["question_en"] else "")
                extra = (f" ⟨{q}⟩" if q else "") + f" ⟨{rec['criterion_ar']}" + (f" / {rec['criterion_en']}" if rec["criterion_en"] else "") + ("؛ مستنبط / inferred" if rec["inferred"] else "") + "⟩"
            elif rec.get("division_en") or rec.get("division_ar"):
                q = rec["question_ar"] + (f" / {rec['question_en']}" if rec["question_en"] else "")
                extra = f" ⟨divided by: {rec['division_ar']}" + (f" / {rec['division_en']}" if rec["division_en"] else "") + "⟩" + (f" ⟨{q}⟩" if q else "")
                if rec["criterion_ar"] or rec["criterion_en"]:
                    extra += f" ⟨{rec['criterion_ar']}" + (f" / {rec['criterion_en']}" if rec["criterion_en"] else "") + ("؛ مستنبط / inferred" if rec.get("division_inferred") else "") + "⟩"
            bk = f" (books {', '.join(str(b) for b in rec['books'])})" if rec["books"] else ""
            s = f"{ind}- **{rec['ar']}** — {rec['en']} ⟨{TYPE_LABEL[rec['type']]}⟩{extra}{bk}"
            if rec["ids"]:
                s += f"  `{' '.join(rec['ids'])}`"
            s += f"  <!-- {nid} -->"
            out.append(s)
            if rec["page"].strip():
                out.append(f"{ind}  {rec['page'].strip()}")
            if rec["members"]:
                out.append(f"{ind}  members: " + "، ".join(m.get("ar", "") + (f" ({m['en']})" if m.get("en") else "") for m in rec["members"]))
            if rec["refers_to"]:
                out.append(f"{ind}  see: " + ", ".join(f"{r} ({o.nodes[r]['ar']})" if r in o.nodes else (f"{r} ({N[r]['name']})" if r in N else r) for r in rec["refers_to"]))
        else:
            node = N[nid]
            if nid not in inside:
                where = [NAMES[k] for k in OUTLINES if k != o.key and nid in outlines[k].inside]
                out.append(f"{ind}- {line(node, 2, en=False)}{rl}  <!-- {nid}: see the {' / '.join(where)} outline -->{placed}")
                return
            if d > depth.get(nid, d) or prev.get(nid) != parent:
                out.append(f"{ind}- {line(node, 2, en=False)}{rl}  <!-- {nid}, see elsewhere -->")
                return
            out.append(f"{ind}- {line(node, len(PAR.get(nid, [])))}{rl}  <!-- {nid} -->{placed}{same}")
            d_ar, d_en, b = best_definition(node, edge["definition"] if edge and edge.get("definition") else [0, 0])
            if d_ar:
                out.append(f"{ind}  - {d_ar}  ({titles.get(b, b)})")
                if d_en:
                    out.append(f"{ind}    {d_en}")
            if edge and edge.get("khilaf"):
                out.append(f"{ind}  - dispute: {edge['khilaf']}")
            for a in (edge.get("also") if edge else None) or []:
                if a in N:
                    out.append(f"{ind}  - also stated as: {line(N[a], len(PAR.get(a, [])))}  <!-- {a} -->")
        for ch in o.edges.get(nid, []):
            walk(ch["id"], d + 1, ch, nid)

    walk(o.root, 0, None, None)
    head = [f"# {view['title']} — {view.get('title_en', '')}", "", view.get("intro", ""), "", view.get("intro_ar", ""), "",
            "Each line: a spine node (Arabic — English ⟨question / kind / list⟩ ⟨for a question: what is classified by what, then the criterion⟩ (books) `the concepts it stands for`) "
            "or a concept from the books (names : English : number of books) with its best definition. "
            "A line marked ⟨rule⟩, ⟨condition⟩, ⟨property⟩, ⟨part⟩ or ⟨topic⟩ is a ruling of the node above it, shown in that node's card in the viewer rather than in the tree; "
            "⟨case⟩ marks a case of the ruling above it; 'same as' marks an entry that restates another and is folded into it; "
            "'also stated as' lists the concepts folded into the one above them (their names and books are shown in its card). "
            "'see elsewhere' marks a concept shown in full higher up; 'see the … outline' one that another outline holds; 'placed:' the reason the classification pass gave.", ""]
    (TREES / f"{o.key}.md").write_text("\n".join(head + out) + "\n", encoding="utf-8")
    return len(depth)


def load_placements() -> dict[str, dict[str, dict]]:
    if not PLACEMENTS.exists():
        return {k: {} for k in OUTLINES}
    raw = json.loads(PLACEMENTS.read_text(encoding="utf-8"))
    return {k: dict(raw.get(k, {})) for k in OUTLINES}


def load_rulings() -> dict[str, dict[str, dict]]:
    if not RULINGS.exists():
        return {k: {} for k in OUTLINES}
    raw = json.loads(RULINGS.read_text(encoding="utf-8"))
    return {k: dict(raw.get(k, {})) for k in OUTLINES}


def main() -> None:
    tree = json.loads((DATA / "tree.json").read_text(encoding="utf-8"))
    N, E = tree["nodes"], tree["children"]
    if ENGLISH.exists():
        for cid, en in json.loads(ENGLISH.read_text(encoding="utf-8")).items():
            if cid in N and en:
                N[cid]["en"] = en
    PAR: dict[str, list[str]] = {}
    edge_of: dict[str, dict] = {}
    for pid, lst in E.items():
        for c in lst:
            PAR.setdefault(c["id"], []).append(pid)
            edge_of.setdefault(c["id"], c)
    views = json.loads((DATA / "views.json").read_text(encoding="utf-8"))
    titles = {b["book_id"]: b["title"] for b in json.loads((DATA / "catalogue.json").read_text(encoding="utf-8"))}
    spines = {}
    for k in OUTLINES:
        p = DESIGN / f"spine-{k}.json"
        spines[k] = json.loads(p.read_text(encoding="utf-8"))
        if stamp_ids(spines[k], k):
            p.write_text(json.dumps(spines[k], ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
            print(f"{k}: spine nodes given permanent ids, {p.name} rewritten")
    PL = load_placements()
    RL = load_rulings()

    # hang; a pointer placement whose target outline does not hold the concept is dropped and the hang redone
    dropped: set[tuple[str, str]] = set()
    for _ in range(4):
        outlines = {k: Outline(k) for k in OUTLINES}
        for k, o in outlines.items():
            o.walk(spines[k]["root"], N)
            missing = sorted(set(spines[k]["root"].get("ids") or []) - set(N))
            if missing:
                print(f"{k}: root ids not in the tree: {missing}")
            for cid, pl in PL[k].items():
                if pl.get("how") == "attach":
                    if pl.get("to") in o.nodes and cid in N:
                        o.attach(cid, pl["to"])
                    else:
                        print(f"{k}: attachment of {cid} to {pl.get('to')!r} ignored")
        for k, o in outlines.items():
            base = {cid for k2, o2 in outlines.items() if k2 != k for cid in o2.attached} - set(o.attached)
            forced = {cid for cid, pl in PL[k].items() if pl.get("how") in ("under", "topic", "pending", "keep", "same")}
            xr = {cid for cid, pl in PL[k].items() if pl.get("how") == "xref" and (k, cid) not in dropped}
            o.hang((base | xr) - forced, E, PL[k], edge_of, RL[k])
        # "drop" placements: a wrong row goes when the concept is shown somewhere else
        for k, o in outlines.items():
            for cid, pl in PL[k].items():
                if pl.get("how") != "drop":
                    continue
                frm = pl.get("from") or []
                frm = [frm] if isinstance(frm, str) else list(frm)
                held = [pid for pid, lst in o.edges.items() for e in lst if e["id"] == cid and pid not in frm]
                elsewhere = any(cid in o2.inside or cid in o2.attached for k2, o2 in outlines.items() if k2 != k)
                if not held and not elsewhere:
                    print(f"{k}: drop of {cid} beneath {frm} ignored, it is shown nowhere else")
                    continue
                for pid in frm:
                    if pid in o.edges:
                        o.edges[pid] = [e for e in o.edges[pid] if e["id"] != cid]
                if not held:
                    o.hung.discard(cid)
                    o.edges.pop(cid, None)
        bad = []
        for k in OUTLINES:
            for cid, pl in PL[k].items():
                if pl.get("how") != "xref" or (k, cid) in dropped:
                    continue
                tgt = outlines.get(pl.get("outline", ""))
                if tgt is None or (cid not in tgt.inside and cid not in tgt.attached):
                    bad.append((k, cid))
        if not bad:
            break
        for k, cid in bad:
            print(f"{k}: pointer for {cid} dropped, the {PL[k][cid].get('outline')} outline does not hold it")
        dropped |= set(bad)

    TREES.mkdir(parents=True, exist_ok=True)
    out = {"outlines": {}, "unplaced": []}
    reached: set[str] = set()
    for k, o in outlines.items():
        v = views[k]
        shown = render(o, outlines, N, PAR, titles, v)
        inside = o.inside
        reached |= o.hung | set(o.attached)
        if o.dropped:
            print(f"{k}: {len(o.dropped)} structure decisions not applied: {o.dropped if len(o.dropped) <= 12 else o.dropped[:3]}")
        designed = {sid for sid, lst in o.edges.items() if sid in o.nodes and any(e["id"] in o.nodes for e in lst)}
        o.loose = sum(1 for sid in designed for e in o.edges[sid]      # counted after drops and folds
                      if e["id"] not in o.nodes and not e.get("rl") and not e.get("xref"))
        stats = {"spine_nodes": len(o.nodes), "attached": len(o.attached), "hung": len(o.hung),
                 "rulings": sum(1 for lst in o.edges.values() for e in lst if e.get("rl") and e["rl"] != "case"),
                 "cases": sum(1 for lst in o.edges.values() for e in lst if e.get("rl") == "case"),
                 "merged": sum(1 for lst in o.edges.values() for e in lst if e.get("same")),
                 "folded": sum(len(e.get("also", [])) for lst in o.edges.values() for e in lst),
                 "loose_kinds": o.loose,
                 "cross_references": sum(1 for lst in o.edges.values() for e in lst if e.get("xref")),
                 "placed": o.placed, "shown": shown}
        print(f"{k}: {stats}")
        out["outlines"][k] = {"root": o.root, "title": v["title"], "title_en": v.get("title_en", ""),
                              "intro": v.get("intro", ""), "intro_ar": v.get("intro_ar", ""),
                              "nodes": o.nodes, "edges": o.edges, "inside": sorted(inside), "attached": o.attached,
                              "stats": stats}

    heads = heading_titles()
    loose = [cid for cid in N if cid not in reached]
    loose.sort(key=lambda c: (-len(N[c]["books"]), N[c]["name"]))
    out["unplaced"] = loose
    md = ["# Not reached by any spine", "",
          "Concepts that none of the three spines names and that hang under none of the concepts they name, "
          "with the chapter each book placed them in. They are kept here so that nothing read from the books is lost.", ""]
    for cid in loose:
        n = N[cid]
        md.append(f"- {line(n, len(PAR.get(cid, [])))}  <!-- {cid} -->")
        for e in n.get("evidence", [])[:4]:
            md.append(f"  - {titles.get(e['book_id'], e['book_id'])}: {heads.get((e['book_id'], e['heading_id']), '')}")
    (TREES / "unplaced.md").write_text("\n".join(md) + "\n", encoding="utf-8")
    (DATA / "hung.json").write_text(json.dumps(out, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"unplaced: {len(loose)} of {len(N)} concepts; in some outline: {len(reached)}")


if __name__ == "__main__":
    main()
