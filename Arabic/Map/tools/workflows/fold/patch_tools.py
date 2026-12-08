"""Teach the tools and the viewer the folded division (a node whose kinds sit directly beneath it, its criterion in
its card): render_spine.py and hang_spines.py show and check it, build_viewer.py passes it, and viewer.html shows it
in the card, drops the caption rows and the 'Every classification as a row' switch, and reads the legend accordingly.
Each replacement must apply exactly once. Usage: python -I -X utf8 patch_tools.py [--dry]
"""
from __future__ import annotations

import sys
from pathlib import Path

MAP = Path(__file__).resolve().parents[3]
DRY = "--dry" in sys.argv


def patch(path: Path, pairs: list[tuple[str, str]]) -> None:
    raw = open(path, encoding="utf-8", newline="").read()
    crlf = "\r\n" in raw
    text = raw.replace("\r\n", "\n") if crlf else raw
    for old, new in pairs:
        n = text.count(old)
        if n != 1:
            raise SystemExit(f"{path.name}: expected one match, found {n} for:\n{old[:160]}")
        text = text.replace(old, new)
    if not DRY:
        open(path, "w", encoding="utf-8", newline="").write(text.replace("\n", "\r\n") if crlf else text)
    print(f"{path.name}: {len(pairs)} replacements{' (dry)' if DRY else ''}")


# ---- render_spine.py: a kind with a division shows it; kinds beneath a kind need a stated criterion
patch(MAP / "tools" / "render_spine.py", [
    ("""        extra += f" ⟨{crit}" + (f" / {crit_en}" if crit_en else "") + ("؛ مستنبط / inferred" if node.get("inferred") else "") + "⟩"
""",
     """        extra += f" ⟨{crit}" + (f" / {crit_en}" if crit_en else "") + ("؛ مستنبط / inferred" if node.get("inferred") else "") + "⟩"
    elif node.get("division_en") or node.get("division_ar"):      # a lone classification folded into this node: it is the classification
        extra = f" ⟨divided by: {node.get('division_ar') or ''}" + (f" / {node['division_en']}" if node.get("division_en") else "") + "⟩"
        q, q_en = node.get("question_ar") or "", node.get("question_en") or ""
        if q or q_en:
            extra += f" ⟨{q}" + (f" / {q_en}" if q_en else "") + "⟩"
        crit, crit_en = node.get("criterion_ar") or "", node.get("criterion_en") or ""
        if crit or crit_en:
            extra += f" ⟨{crit}" + (f" / {crit_en}" if crit_en else "") + ("؛ مستنبط / inferred" if node.get("division_inferred") else "") + "⟩"
"""),
    ("""        if typ == "axis" and len(kids) < 2:
            problems.append(f"{' > '.join(here)}: axis with a single kind (not a partition)")
""",
     """        if typ == "axis" and len(kids) < 2:
            problems.append(f"{' > '.join(here)}: axis with a single kind (not a partition)")
        if typ == "kind" and types and types <= {"kind", "list"} and not (node.get("division_en") or node.get("question_en") or node.get("criterion_en")):
            problems.append(f"{' > '.join(here)}: kinds beneath it with no stated criterion (a folded division needs one)")
        if typ == "kind" and types <= {"kind", "list"} and len([k for k in kids if k.get("type") != "guide"]) == 1:
            problems.append(f"{' > '.join(here)}: a single kind beneath it (not a partition)")
"""),
])

# ---- hang_spines.py: the division travels with the node record and shows in trees/*.md
patch(MAP / "tools" / "hang_spines.py", [
    ("""            "refers_to": [(r.get("id") or r.get("to") or "") if isinstance(r, dict) else str(r) for r in (node.get("refers_to") or [])],
        }
""",
     """            "refers_to": [(r.get("id") or r.get("to") or "") if isinstance(r, dict) else str(r) for r in (node.get("refers_to") or [])],
            # a lone classification folded into this node (fold_lone.py): the node is the classification
            "division_en": node.get("division_en", ""), "division_ar": node.get("division_ar", ""),
            "division_page": node.get("division_page", ""), "division_inferred": bool(node.get("division_inferred")),
            "division_books": sorted({int(b) for b in (node.get("division_books") or [])}), "division_id": node.get("division_id", ""),
        }
"""),
    ("""            if rec["type"] == "axis":
                q = rec["question_ar"] + (f" / {rec['question_en']}" if rec["question_en"] else "")
                extra = (f" ⟨{q}⟩" if q else "") + f" ⟨{rec['criterion_ar']}" + (f" / {rec['criterion_en']}" if rec["criterion_en"] else "") + ("؛ مستنبط / inferred" if rec["inferred"] else "") + "⟩"
""",
     """            if rec["type"] == "axis":
                q = rec["question_ar"] + (f" / {rec['question_en']}" if rec["question_en"] else "")
                extra = (f" ⟨{q}⟩" if q else "") + f" ⟨{rec['criterion_ar']}" + (f" / {rec['criterion_en']}" if rec["criterion_en"] else "") + ("؛ مستنبط / inferred" if rec["inferred"] else "") + "⟩"
            elif rec.get("division_en") or rec.get("division_ar"):
                q = rec["question_ar"] + (f" / {rec['question_en']}" if rec["question_en"] else "")
                extra = f" ⟨divided by: {rec['division_ar']}" + (f" / {rec['division_en']}" if rec["division_en"] else "") + "⟩" + (f" ⟨{q}⟩" if q else "")
                if rec["criterion_ar"] or rec["criterion_en"]:
                    extra += f" ⟨{rec['criterion_ar']}" + (f" / {rec['criterion_en']}" if rec["criterion_en"] else "") + ("؛ مستنبط / inferred" if rec.get("division_inferred") else "") + "⟩"
"""),
])

# ---- build_viewer.py: pass the division to the viewer
patch(MAP / "tools" / "build_viewer.py", [
    ("""                          "inf": rec["inferred"], "m": rec["members"], "at": rec["ids"]}
""",
     """                          "inf": rec["inferred"], "m": rec["members"], "at": rec["ids"],
                          "dv": rec.get("division_en", ""), "dva": rec.get("division_ar", ""), "dpg": rec.get("division_page", ""),
                          "dbk": rec.get("division_books") or [], "dinf": bool(rec.get("division_inferred"))}
"""),
])

# ---- viewer.html
V = MAP / "viewer.html"
patch(V, [
    # the caption styles and the legend's caption row go
    ("""  .row.cap { padding-top: 3px; padding-bottom: 0; }
  .row.cap .nm { font-weight: 500; font-size: 0.86em; color: var(--accent); }
  .row.cap .sec { font-size: 0.8em; }
  .row.cap .tg { visibility: hidden; }
  .legend .s-x { color: var(--accent); font-size: 0.86em; font-weight: 500; }
""", """  .crit .dv { font-weight: 600; }
"""),
    ("""    <label><input type="checkbox" id="showax"> <span id="axLabel"></span></label>
""", ""),
    # labels
    ("""showRl: 'الأحكام في الشجرة', showAx: 'كل تقسيم سطرًا', foldedInto: 'يُعرض في بطاقة',""",
     """showRl: 'الأحكام في الشجرة', divL: 'أنواعه بحسب: ', divNote: 'تقسيمه الوحيد، فأنواعه تحته مباشرة', foldedInto: 'يُعرض في بطاقة',"""),
    ("""showRl: 'Rulings in the tree', showAx: 'Every classification as a row', foldedInto: 'Shown in the card of',""",
     """showRl: 'Rulings in the tree', divL: 'Its kinds, sorted by: ', divNote: 'its only classification, so its kinds sit directly beneath it', foldedInto: 'Shown in the card of',"""),
    # legend rows
    ("""        ['s-c', 'غامق', 'مفهوم، له بطاقة وكتبٌ تتناوله. انقر عليه لترى بطاقته: أسماءه وأحكامه وكلام الكتب فيه.'],
        ['s-a', 'بُنّي', 'تقسيم: سؤال يفرز المفهوم الذي فوقه إلى الأنواع التي تحته.'],
""",
     """        ['s-c', 'غامق', 'مفهوم، له بطاقة وكتبٌ تتناوله. إذا لم يكن له إلا تقسيم واحد فأنواعه تحته مباشرة، وبطاقته تذكر المعيار الذي يفرزها. انقر عليه لترى بطاقته: أسماءه وأحكامه وكلام الكتب فيه.'],
        ['s-a', 'بُنّي', 'تقسيم: إذا قُسّم المفهوم بأكثر من اعتبار كان لكل اعتبار سطر بُنّي يسمّي معياره وتحته أنواعه؛ وقد يجمع السطر البُنّي تقسيمات تشترك في موضوعها (أقسام الإعراب).'],
"""),
    ("""        ['s-x', 'عنوان صغير', 'التقسيم الوحيد للمفهوم: يُعرض عنوانًا صغيرًا فوق الأنواع التي يفرزها لا سطرًا مستقلًا؛ وخيار «كل تقسيم سطرًا» في الرأس يعرضه سطرًا.'],
""", ""),
    ("""        ['s-c', 'Bold', 'a concept, with its card and the books that treat it. Click it to see its card: its names, its rulings, and what each book says.'],
        ['s-a', 'Brown', 'a classification: a question that sorts the concept above it into the kinds beneath.'],
""",
     """        ['s-c', 'Bold', 'a concept, with its card and the books that treat it. When it is classified in one way only, its kinds sit directly beneath it and its card states the criterion that sorts them. Click it to see its card: its names, its rulings, and what each book says.'],
        ['s-a', 'Brown', 'a classification: when a concept is classified in more than one way, each way is a brown row naming its criterion, with its kinds beneath; a brown row may also hold classifications that share a subject (Kinds of inflection).'],
"""),
    ("""        ['s-x', 'Small caption', "a concept's only classification, shown as a caption above the kinds it sorts rather than as a row of its own; 'Every classification as a row' in the header shows it as a row."],
""", ""),
    # state
    ("""  // a concept's only classification is a caption above its kinds; the header switch shows every classification as a row
  let SHOW_AX = false;
  try { SHOW_AX = localStorage.getItem('map-ax') === 'on'; } catch (e) {}
""", ""),
    # rendering: plain rows again
    ("""    if (li.dataset.done || li.dataset.cap) return li.querySelector(':scope > ul');
""", """    if (li.dataset.done) return li.querySelector(':scope > ul');
"""),
    ("""    const ul = el('ul');
    // a concept's only classification is a caption above the kinds it sorts, not a row of its own (unless the switch is on)
    const main = kids.filter(c => !c.g && N[c.i] && N[c.i].t !== 'guide');   // a parsing guide beside the classification is not a second classification
    const lone = !SHOW_AX && cur.spine && main.length === 1 && N[main[0].i].t === 'axis' && cur.prev[main[0].i] === id;
    for (const c of kids) {
      if (lone && c === main[0]) {
        const ax = c.i, edge = Object.assign({ parent: id }, c), a = N[ax];
        const cap = el('li'); cap.dataset.id = ax; cap.dataset.d = d + 1; cap.dataset.cap = '1';
        const row = el('div', 'row spine axis cap');
        row.appendChild(el('span', 'tg leaf', closedGlyph()));
        const tip = [LANG === 'en' ? (a.qe || a.q) : (a.q || a.qe), LANG === 'en' ? (a.ce || a.cr) : (a.cr || a.ce)].filter(Boolean).join('\\n');
        if (LANG === 'en' && a.e) { const nm = el('span', 'nm', a.e); nm.title = tip; row.appendChild(nm); row.appendChild(el('bdi', 'sec ar', a.n)); }
        else { const nm = el('bdi', 'nm ar', a.n); nm.title = tip; row.appendChild(nm); if (a.e) row.appendChild(el('span', 'sec en ltr', a.e)); }
        row.appendChild(el('span', 'badge axis', L.types.axis));
        row.onclick = () => select(ax, edge, row);
        cap.appendChild(row); primaryLi.set(ax, cap); ul.appendChild(cap);
        for (const c2 of treeKids(ax)) ul.appendChild(makeLi(c2.i, Object.assign({ parent: ax }, c2), d + 2));
      } else ul.appendChild(makeLi(c.i, Object.assign({ parent: id }, c), d + 1));
    }
""", """    const ul = el('ul');
    for (const c of kids) ul.appendChild(makeLi(c.i, Object.assign({ parent: id }, c), d + 1));
"""),
    ("""if ((cls === 's-k' && !SHOW_RL) || (cls === 's-x' && SHOW_AX)) continue;""",
     """if (cls === 's-k' && !SHOW_RL) continue;"""),
    ("""        if (!li.dataset.cap) { open(li); ul = li.querySelector(':scope > ul'); }   // a caption's kinds sit in the same list as the caption
""", """        open(li); ul = li.querySelector(':scope > ul');
"""),
    ("""  const showax = document.getElementById('showax');
  showax.checked = SHOW_AX;
  showax.onchange = () => { SHOW_AX = showax.checked; try { localStorage.setItem('map-ax', SHOW_AX ? 'on' : 'off'); } catch (e) {} if (cur) { const s = snapshot(); setView(curKey, true); restore(s); } };
""", ""),
    ("""    document.getElementById('axLabel').textContent = L.showAx;
""", ""),
    # the card: a kind's division, before its formal statement and criterion
    ("""    detail.appendChild(el('div', 'note', L.types[n.t] + (n.inf ? ' — ' + L.inferredL : '')));
    if (n.q || n.qe) {""",
     """    detail.appendChild(el('div', 'note', L.types[n.t] + (n.inf ? ' — ' + L.inferredL : '')));
    if (n.dv || n.dva) {   // a lone classification folded into this node: the node is the classification, and this names it
      const d = el('div', 'crit'); d.appendChild(el('b', null, L.divL));
      const nm = el('span', 'dv');
      if (LANG === 'en') { nm.append((n.dv || '') + (n.dva ? ' ' : '')); if (n.dva) nm.appendChild(ar(n.dva)); }
      else { if (n.dva) nm.appendChild(ar(n.dva)); if (n.dv) nm.appendChild(el('span', 'en ltr', (n.dva ? ' ' : '') + n.dv)); }
      d.appendChild(nm);
      d.appendChild(el('div', 'note', L.divNote + (n.dinf ? ' — ' + L.inferredL : '')));
      detail.appendChild(d);
    }
    if (n.q || n.qe) {"""),
    ("""    if (n.pg) { detail.appendChild(el('h3', null, L.pageL)); const p = el('div', 'page'); p.dir = 'auto'; p.textContent = n.pg; detail.appendChild(p); }
""",
     """    if (n.dpg) { const p = el('div', 'page'); p.dir = 'auto'; p.textContent = n.dpg; detail.appendChild(p); }
    if (n.dbk && n.dbk.length) { const b = el('div', 'note'); b.append(L.partition); b.appendChild(ar(n.dbk.map(bookTitle).join(L.comma))); detail.appendChild(b); }
    if (n.pg) { detail.appendChild(el('h3', null, L.pageL)); const p = el('div', 'page'); p.dir = 'auto'; p.textContent = n.pg; detail.appendChild(p); }
"""),
])
print("done")
