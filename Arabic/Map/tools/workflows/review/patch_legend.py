"""A legend in the viewer ('How to read this tree'), hover text for grey rows, and plain words
(folder, not holder) in the intros and the folder pages."""
import json, re
from pathlib import Path

MAP = Path(r"C:\Users\IbrahimMahmoud\Documents\Personal\Diagrams\Arabic\Map")

# ---- viewer.html
p = MAP / "viewer.html"
s = p.read_text(encoding="utf-8")

# 1. CSS for the legend
old = "  .row.topics .nm, .row.xrefs .nm { font-weight: 400; font-style: italic; }\n"
new = old + """  .legend { font-size: 0.86em; color: var(--muted); margin: -4px 0 12px; }
  .legend summary { cursor: pointer; font-weight: 600; }
  .legend ul { margin: 6px 0 0; padding-inline-start: 1.2em; }
  .legend li { margin: 2px 0; }
  .legend .s-c { color: var(--ink); font-weight: 700; }
  .legend .s-a { color: var(--accent); font-style: italic; font-weight: 700; }
  .legend .s-f { color: var(--ink); font-style: italic; }
  .legend .s-r { color: var(--ref); }
  .legend .s-b { font-size: 0.85em; color: var(--muted); background: var(--chip); border-radius: 999px; padding: 0 7px; }
"""
assert s.count(old) == 1
s = s.replace(old, new)

# 2. the legend text, both languages (inserted after the seePlace lines)
old_ar = "      khilaf: 'خلاف', seePlace: 'انظر موضعه ↗', inOutline: x => 'في مخطط ' + x + ' ↗', inWhole: 'في الشجرة كلها ↗',\n"
new_ar = old_ar + """      refTip: 'هذا المفهوم ينتمي إلى هنا أيضًا، لكن صفحته الكاملة بأنواعها معروضة في موضع آخر؛ «انظر موضعه» ينقلك إليه.',
      legend: { title: 'كيف تقرأ هذه الشجرة', rows: [
        ['s-c', 'غامق', 'مفهوم، له صفحة وكتبٌ تتناوله.'],
        ['s-a', 'مائل بُنّي', 'تقسيم: سؤال يفرز المفهوم الذي فوقه إلى الأنواع التي تحته.'],
        ['s-f', 'مائل غير غامق', 'مجلد لا مفهوم. «أحكام ومسائل» فيه ما قالته الكتب في المفهوم الذي فوقه مما ليس نوعًا منه (أحكامه وشروطه وأجزاؤه ومسائله)؛ و«في مخطط آخر» فيه مفاهيم تذكرها الكتب هنا لكن صفحتها في مخطط آخر، وكل سطر فيه وصلة إليها.'],
        ['s-r', 'رمادي', 'مفهوم ينتمي إلى هنا أيضًا، لكن صفحته الكاملة بأنواعها معروضة في موضع آخر واحد؛ «انظر موضعه» ينقلك إليه. كل مفهوم يُعرض كاملًا مرة واحدة.'],
        ['s-b', 'الشارات', '«تقسيم» و«نوع» و«قائمة» و«دليل» و«خطوة» تقول ما السطر؛ و«كتب» عدد الكتب التي تتناوله؛ و«خلاف» اختلاف بين الكتب.'],
      ] },
"""
assert s.count(old_ar) == 1
s = s.replace(old_ar, new_ar)
old_en = "      khilaf: 'khilāf', seePlace: 'see its place ↗', inOutline: x => 'in the ' + x + ' outline ↗', inWhole: 'in the whole tree ↗',\n"
new_en = old_en + """      refTip: "This concept also belongs here, but its full entry, with its kinds, is shown at another place; 'see its place' goes there.",
      legend: { title: 'How to read this tree', rows: [
        ['s-c', 'Bold', 'a concept, with its page and the books that treat it.'],
        ['s-a', 'Brown italic', 'a classification: a question that sorts the concept above it into the kinds beneath.'],
        ['s-f', 'Italic, not bold', "a folder, not a concept. 'Rulings and topics' holds what the books say about the concept above it that is not one of its kinds (its rules, conditions, parts and questions); 'In another outline' holds concepts the books mention here whose entry lives in another outline, each line a link there."],
        ['s-r', 'Grey', "a concept that also belongs here, but whose full entry, with its kinds, is shown at one other place; 'see its place' goes there. Every concept is shown in full once."],
        ['s-b', 'Badges', "'classification', 'kind', 'list', 'guide' and 'step' say what the row is; 'N books' how many books treat it; 'khilāf' a disagreement among the books."],
      ] },
"""
assert s.count(old_en) == 1
s = s.replace(old_en, new_en)

# 3. render the legend under the intro, remembering whether the reader closed it
old = "    if (intro) treeBox.appendChild(el('p', 'intro', intro));\n"
new = old + """    if (L.legend) {
      const d = el('details', 'legend'); d.dir = L.dir;
      let closed = false; try { closed = localStorage.getItem('map-legend') === 'closed'; } catch (e) {}
      d.open = !closed;
      d.appendChild(el('summary', null, L.legend.title));
      const lu = el('ul');
      for (const [cls, sample, text] of L.legend.rows) { const li = el('li'); li.appendChild(el('span', cls, sample)); li.append(' — ' + text); lu.appendChild(li); }
      d.appendChild(lu);
      d.addEventListener('toggle', () => { try { localStorage.setItem('map-legend', d.open ? 'open' : 'closed'); } catch (e) {} });
      treeBox.appendChild(d);
    }
"""
assert s.count(old) == 1
s = s.replace(old, new)

# 4. hover text for grey rows
old = "    const tip = holder ? ((n.pg || '').split('\\n')[LANG === 'en' ? 0 : 1] || n.pg || '') : n.t ?"
new = "    const tip = !primary ? L.refTip : holder ? ((n.pg || '').split('\\n')[LANG === 'en' ? 0 : 1] || n.pg || '') : n.t ?"
assert s.count(old) == 1, s.count(old)
s = s.replace(old, new)
p.write_text(s, encoding="utf-8")
print("viewer: legend, grey-row hover text")

# ---- the intros: plain words
p = MAP / "data" / "views.json"
d = json.loads(p.read_text(encoding="utf-8"))
EN_OLD = re.compile(r"Under a node, two holders in italics[^.]*\. ?")
EN_NEW = "Under a concept, the two italic rows 'Rulings and topics' and 'In another outline' are folders, not concepts; the legend below says what each style of row means. "
AR_OLD = re.compile(r"وتحت العقدة حاضنتان بخط مائل[^.]*\. ?")
AR_NEW = "وتحت المفهوم سطران مائلان، «أحكام ومسائل» و«في مخطط آخر»، مجلدان لا مفهومان؛ ويشرح «كيف تقرأ هذه الشجرة» أدناه معنى كل نمط من السطور. "
for k, v in d.items():
    v["intro"], n1 = EN_OLD.subn(EN_NEW, v["intro"])
    v["intro_ar"], n2 = AR_OLD.subn(AR_NEW, v["intro_ar"])
    print(k, "intro replaced:", n1, n2)
p.write_text(json.dumps(d, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

# ---- the folder pages
p = MAP / "tools" / "hang_spines.py"
s = p.read_text(encoding="utf-8")
start = s.index("GROUP_PAGES = {")
end = s.index("}\n", start) + 2
new = '''GROUP_PAGES = {
    "t": "A folder, not a concept. It holds what the books say about the concept above it that is not one of its kinds: its rules, conditions, properties, parts, and the questions raised about it. The kinds themselves sit above, under the concept's classifications; this folder keeps everything else apart so that the list of kinds stays clean. Nothing here is missing or unfinished: every concept in it was put here on purpose by the classification pass, and the reason is shown beside it.\\nمجلد لا مفهوم. فيه ما قالته الكتب في المفهوم الذي فوقه مما ليس نوعًا منه: أحكامه وشروطه وصفاته وأجزاؤه ومسائله. الأنواع نفسها فوق، تحت تقسيمات المفهوم؛ وهذا المجلد يعزل ما سواها كي تبقى قائمة الأنواع نظيفة. ولا نقص هنا ولا عمل ناقص: كل مفهوم فيه وُضع عمدًا بقرار التصنيف، وسببه مكتوب بجانبه.",
    "x": "A folder, not a concept. The books mention these concepts under the concept above it, but their own entry lives in another outline, because they are that outline's business (a verb pattern belongs to morphology, a government ruling to inflection). Each line is a link to the place where the concept's page and kinds are shown. Nothing here is missing or unfinished.\\nمجلد لا مفهوم. تذكر الكتب هذه المفاهيم تحت المفهوم الذي فوقه، لكن صفحتها في مخطط آخر لأنها من شأنه (وزن الفعل للصرف، وحكم العمل للإعراب). كل سطر وصلة إلى الموضع الذي تُعرض فيه صفحة المفهوم وأنواعه. ولا نقص هنا ولا عمل ناقص.",
    "p": "Kinds the classification pass could not yet place under one of the concept's classifications. Empty when every concept has been placed.\\nما لم يُصنَّف بعد: أنواع لم يستطع التصنيف وضعها بعد تحت أحد تقسيمات المفهوم. وهي خالية حين يُوضع كل مفهوم.",
}
'''
s = s[:start] + new + s[end:]
p.write_text(s, encoding="utf-8")
print("hang_spines: folder pages in plain words")
