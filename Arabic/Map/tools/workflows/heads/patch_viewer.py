"""viewer.html, 2026-11-03 (the user's review): the legend's rulings row only while the switch is on; a link row names the
page it goes to when that is a spine node under another name; a concept's only classification is a caption above its
kinds (switch 'Every classification as a row' to compare); the Unreached tab leaves out concepts folded into another's
card; a folded concept's own card says whose card shows it."""
from pathlib import Path

P = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map\viewer.html")
s = P.read_text(encoding="utf-8")
reps = []

# CSS
reps.append(("  .row.rl .nm { font-weight: 500; }\n",
             "  .row.rl .nm { font-weight: 500; }\n"
             "  .row.cap { padding-top: 3px; padding-bottom: 0; }\n"
             "  .row.cap .nm { font-weight: 500; font-size: 0.86em; color: var(--accent); }\n"
             "  .row.cap .sec { font-size: 0.8em; }\n"
             "  .row.cap .tg { visibility: hidden; }\n"
             "  .legend .s-x { color: var(--accent); font-size: 0.86em; font-weight: 500; }\n"))
# header switch
reps.append(('    <label><input type="checkbox" id="showrl"> <span id="rlLabel"></span></label>\n',
             '    <label><input type="checkbox" id="showrl"> <span id="rlLabel"></span></label>\n'
             '    <label><input type="checkbox" id="showax"> <span id="axLabel"></span></label>\n'))
# labels
reps.append(("showRl: 'الأحكام في الشجرة',", "showRl: 'الأحكام في الشجرة', showAx: 'كل تقسيم سطرًا', foldedInto: 'يُعرض في بطاقة',"))
reps.append(("showRl: 'Rulings in the tree',", "showRl: 'Rulings in the tree', showAx: 'Every classification as a row', foldedInto: 'Shown in the card of',"))
# legend rows
reps.append(("        ['s-k', 'الأحكام', 'ما قالته الكتب في المفهوم مما ليس نوعًا منه (أحكامه وشروطه وصفاته وأجزاؤه ومباحثه) في بطاقته لا في الشجرة؛ وخيار «الأحكام في الشجرة» في الرأس يعرضها سطورًا تحت مفهومها.'],\n",
             "        ['s-x', 'عنوان صغير', 'التقسيم الوحيد للمفهوم: يُعرض عنوانًا صغيرًا فوق الأنواع التي يفرزها لا سطرًا مستقلًا؛ وخيار «كل تقسيم سطرًا» في الرأس يعرضه سطرًا.'],\n"
             "        ['s-k', 'الأحكام (سطور بشارة المجموعة)', 'لا تظهر إلا إذا شُغّل خيار «الأحكام في الشجرة» في الرأس: ما قالته الكتب في المفهوم مما ليس نوعًا منه (أحكامه وشروطه وصفاته وأجزاؤه ومباحثه)؛ وإلا فهي في بطاقة المفهوم.'],\n"))
reps.append(("        ['s-k', 'Rulings', \"what the books say about a concept that is not a kind of it (its rulings, conditions, properties, parts and topics) is in the concept's card, not in the tree; 'Rulings in the tree' in the header shows them as rows under their concept.\"],\n",
             "        ['s-x', 'Small caption', \"a concept's only classification, shown as a caption above the kinds it sorts rather than as a row of its own; 'Every classification as a row' in the header shows it as a row.\"],\n"
             "        ['s-k', 'Rulings (rows with a group badge)', \"shown only while 'Rulings in the tree' is on in the header: what the books say about a concept that is not a kind of it (its rules, conditions, properties, parts and topics); otherwise these are in the concept's card.\"],\n"))
# legend builder: rows that depend on the switches
reps.append(("      for (const [cls, sample, text] of L.legend.rows) { const li = el('li'); li.appendChild(el('span', cls, sample)); li.append(' — ' + text); lu.appendChild(li); }\n",
             "      for (const [cls, sample, text] of L.legend.rows) { if ((cls === 's-k' && !SHOW_RL) || (cls === 's-x' && SHOW_AX)) continue; const li = el('li'); li.appendChild(el('span', cls, sample)); li.append(' — ' + text); lu.appendChild(li); }\n"))
# state
reps.append(("  try { SHOW_RL = localStorage.getItem('map-rl') === 'on'; } catch (e) {}\n",
             "  try { SHOW_RL = localStorage.getItem('map-rl') === 'on'; } catch (e) {}\n"
             "  // a concept's only classification is a caption above its kinds; the header switch shows every classification as a row\n"
             "  let SHOW_AX = false;\n"
             "  try { SHOW_AX = localStorage.getItem('map-ax') === 'on'; } catch (e) {}\n"))
# link rows name the page they go to
reps.append(("""    if (!primary) {
      if (view.inside(id)) { const j = el('a', 'jump', L.seePlace); j.onclick = ev => { ev.stopPropagation(); jump(id); }; row.appendChild(j); }
      else {
        const where = n.v && n.v.length ? n.v : (n.d || []);
        const others = where.filter(x => x !== view.tag && L.views[x]).map(x => L.views[x]);
        const j = el('a', 'jump', others.length ? L.inOutline(others.join(' / ')) : L.inWhole);
        j.onclick = ev => { ev.stopPropagation(); const k = where.find(x => VIEWS[x] && x !== view.tag) || 'all'; setView(k); jump(id); };
        row.appendChild(j);
      }
    }
""", """    if (!primary) {
      // the link names the page it goes to when that page is a spine node under another name (the concept is attached to it)
      const nameOf = x => (LANG === 'en' && N[x].e) ? N[x].e : N[x].n;
      if (view.inside(id)) {
        const at = (AT[curKey] || {})[id];
        const j = el('a', 'jump', (at && N[at] ? nameOf(at) + ' · ' : '') + L.seePlace);
        j.onclick = ev => { ev.stopPropagation(); jump(id); }; row.appendChild(j);
      } else {
        const where = n.v && n.v.length ? n.v : (n.d || []);
        const others = where.filter(x => x !== view.tag && L.views[x]).map(x => L.views[x]);
        const k = where.find(x => VIEWS[x] && x !== view.tag) || 'all';
        const at = (AT[k] || {})[id];
        const j = el('a', 'jump', (at && N[at] ? nameOf(at) + ' · ' : '') + (others.length ? L.inOutline(others.join(' / ')) : L.inWhole));
        j.onclick = ev => { ev.stopPropagation(); setView(k); jump(id); };
        row.appendChild(j);
      }
    }
"""))
# a lone classification as a caption
reps.append(("""  function renderChildren(li) {
    if (li.dataset.done) return li.querySelector(':scope > ul');
    li.dataset.done = '1';
    const id = li.dataset.id, d = +li.dataset.d;
    const kids = treeKids(id);
    if (!kids.length) return null;
    const ul = el('ul');
    for (const c of kids) ul.appendChild(makeLi(c.i, Object.assign({ parent: id }, c), d + 1));
    li.appendChild(ul);
    return ul;
  }
""", """  function renderChildren(li) {
    if (li.dataset.done || li.dataset.cap) return li.querySelector(':scope > ul');
    li.dataset.done = '1';
    const id = li.dataset.id, d = +li.dataset.d;
    const kids = treeKids(id);
    if (!kids.length) return null;
    const ul = el('ul');
    // a concept's only classification is a caption above the kinds it sorts, not a row of its own (unless the switch is on)
    const main = kids.filter(c => !c.g);
    const lone = !SHOW_AX && cur.spine && main.length === 1 && N[main[0].i] && N[main[0].i].t === 'axis' && cur.prev[main[0].i] === id;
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
    li.appendChild(ul);
    return ul;
  }
"""))
# jump walks past a caption (its kinds sit in the same list)
reps.append(("""    const path = pathTo(id);
    let li = null, last = null;
    for (let i = 0; i < path.length; i++) {
      if (i === 0) li = [...treeBox.querySelectorAll(':scope > ul > li')].find(x => x.dataset.id === path[0]);
      else { open(li); const ul = li.querySelector(':scope > ul'); li = ul ? [...ul.children].find(x => x.dataset.id === path[i] && !x.querySelector(':scope > .row').classList.contains('ref')) : null; }
      if (!li) break;
      last = li;
    }
""", """    const path = pathTo(id);
    let li = null, last = null, ul = null;
    for (let i = 0; i < path.length; i++) {
      if (i === 0) li = [...treeBox.querySelectorAll(':scope > ul > li')].find(x => x.dataset.id === path[0]);
      else {
        if (!li.dataset.cap) { open(li); ul = li.querySelector(':scope > ul'); }   // a caption's kinds sit in the same list as the caption
        li = ul ? [...ul.children].find(x => x.dataset.id === path[i] && !x.querySelector(':scope > .row').classList.contains('ref')) : null;
      }
      if (!li) break;
      last = li;
    }
"""))
# unreached: a concept folded into another's card is reached
reps.append(("    for (const id in N) if (N[id].t) reached[id] = 1;\n",
             "    for (const id in N) if (N[id].t) reached[id] = 1;\n"
             "    for (const id in SAME) reached[id] = 1;      // folded into another concept: shown in its card\n"))
# a folded concept's own card
reps.append(("    foldedBlock(detail, id);\n",
             "    foldedBlock(detail, id);\n"
             "    if (SAME[id] && N[SAME[id]]) { const fd = el('div', 'note'); fd.append(L.foldedInto + ' '); const fa = el('a', 'link'); nameInto(fa, SAME[id]); fa.onclick = () => jump(SAME[id]); fd.appendChild(fa); detail.appendChild(fd); }\n"))
# header wiring
reps.append(("  showrl.onchange = () => { SHOW_RL = showrl.checked; try { localStorage.setItem('map-rl', SHOW_RL ? 'on' : 'off'); } catch (e) {} if (cur) { const s = snapshot(); setView(curKey, true); restore(s); } };\n",
             "  showrl.onchange = () => { SHOW_RL = showrl.checked; try { localStorage.setItem('map-rl', SHOW_RL ? 'on' : 'off'); } catch (e) {} if (cur) { const s = snapshot(); setView(curKey, true); restore(s); } };\n"
             "  const showax = document.getElementById('showax');\n"
             "  showax.checked = SHOW_AX;\n"
             "  showax.onchange = () => { SHOW_AX = showax.checked; try { localStorage.setItem('map-ax', SHOW_AX ? 'on' : 'off'); } catch (e) {} if (cur) { const s = snapshot(); setView(curKey, true); restore(s); } };\n"))
reps.append(("    document.getElementById('rlLabel').textContent = L.showRl;\n",
             "    document.getElementById('rlLabel').textContent = L.showRl;\n"
             "    document.getElementById('axLabel').textContent = L.showAx;\n"))

for old, new in reps:
    n = s.count(old)
    assert n == 1, (n, old[:90])
    s = s.replace(old, new)
P.write_text(s, encoding="utf-8")
print(len(reps), "replacements applied")
