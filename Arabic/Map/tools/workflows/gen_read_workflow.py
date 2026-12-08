import json, os
root = r"C:\Users\IBRAHI~1\AppData\Local\Temp\claude\C--Users-IbrahimMahmoud-Documents-Personal-TurathCollections\3dc1f8ad-7a49-4e76-a1f5-fd37d5c5dd08\scratchpad"
manifest = open(os.path.join(root, "sections", "manifest_compact.json"), encoding="utf-8").read()
template = r'''export const meta = {
  name: 'read-books',
  description: 'Read grammar books chapter by chapter and extract every defined concept with its quoted definition, parent and kinds',
  phases: [{ title: 'Read', detail: 'one agent per chapter batch or chapter part' }],
}
const ROOT = 'C:/Users/IBRAHI~1/AppData/Local/Temp/claude/C--Users-IbrahimMahmoud-Documents-Personal-TurathCollections/3dc1f8ad-7a49-4e76-a1f5-fd37d5c5dd08/scratchpad/sections'
const ALL = __MANIFEST__
const SCHEMA = {
  type: 'object',
  properties: {
    entries: { type: 'array', items: { type: 'object', properties: {
      term_ar: { type: 'string' }, other_names_ar: { type: 'array', items: { type: 'string' } }, term_en: { type: 'string' },
      definition_ar: { type: 'string' }, definition_en: { type: 'string' }, parent_ar: { type: 'string' },
      relation: { type: 'string', enum: ['kind-of', 'part-of', 'property-of', 'rule-about', 'topic'] },
      kinds_ar: { type: 'array', items: { type: 'string' } }, heading_id: { type: 'integer' },
      khilaf: { type: 'string' }, confidence: { type: 'string', enum: ['high', 'medium', 'low'] }, from_editor: { type: 'boolean' } },
      required: ['term_ar', 'other_names_ar', 'term_en', 'definition_ar', 'definition_en', 'parent_ar', 'relation', 'kinds_ar', 'heading_id', 'khilaf', 'confidence', 'from_editor'] } },
    skipped: { type: 'string' },
  }, required: ['entries', 'skipped'],
}
const RULES = `You are reading a classical or modern Arabic grammar book (naḥw or ṣarf) chapter by chapter, to build a concept index of the book: every named grammatical concept the text DEFINES, CLASSIFIES or ENUMERATES, with the book's own words.
Read every file listed, in full, with the Read tool. Each file starts with a header line: BOOK id | title | HEADING id | LEVEL | PATH (the heading hierarchy) | RECORDS | WORDS, and possibly PART i of n for a long chapter cut into parts.
Return one entry per concept, following these rules:
1. A concept is a named grammatical notion: a chapter's subject (الفاعل, الحال, الإعلال), each kind the text enumerates under it ("وهو قسمان: ظاهر ومضمر" gives two entries: الظاهر and المضمر with parent الفاعل), a named property or operation (الإدغام, التنوين), or a named rule-topic. Items of counted lists ("ثلاثة أقسام", "اثنا عشر") are concepts, one entry each, in the order given.
2. term_ar: the name exactly as the text writes it, keeping its diacritics, without باب/فصل/ذكر. other_names_ar: other names the text itself gives for the same thing ("ويسمى", "ويقال له", "وتسميه الكوفيون"). term_en: a short conventional English rendering.
3. definition_ar: the text's own defining words, verbatim, at most 40 words; if the text only names the concept without defining it, leave definition_ar empty and set confidence to low. Never invent or paraphrase a definition. definition_en: a short faithful translation of definition_ar, or empty.
4. parent_ar: the concept this one is a kind of, part of, or a topic under, as the text states or as the heading path implies (for a chapter's own subject, the parent is the higher heading's subject, or empty at the top). relation: kind-of (a species of the parent), part-of (a component), property-of (an attribute or state of the parent), rule-about (a named rule or operation applied to the parent), topic (a chapter subject with no stated parent).
5. kinds_ar: the sub-kinds the text lists under this concept, in order, by name. heading_id: the HEADING id of the file the entry comes from.
6. khilaf: a disagreement the text records about this concept (who holds what), at most 30 words, else empty.
7. Skip: examples, proper names, verses and poetry quoted as evidence, the editor's introduction and apparatus (مقدمة المحقق, manuscript notes), exercises, and anything that is not a grammatical concept. A concept defined only in an editor's or translator's footnote may be kept with from_editor true; everything from the author's own text has from_editor false. For a PART file, extract only what that part contains.
8. Write Arabic in Arabic script only; English fields in English only. Return nothing but the structured result.`
function expand(t) {
  const files = t.f.map(f => `${ROOT}/${t.b}/${f}`)
  return { book_id: t.b, title: t.t, files, headings: t.h.map(h => ({ heading_id: h[0], path: h[1] })), part: t.p || null }
}
let tasks = ALL.map(expand)
if (args && args.pilot) {
  const pick = [tasks.findIndex(t => t.book_id === 11371), tasks.findIndex(t => t.book_id === 38149), tasks.findIndex(t => t.book_id === 9904 && t.part)]
  tasks = pick.map(i => tasks[i])
} else if (args && args.books) {
  tasks = tasks.filter(t => args.books.includes(t.book_id))
}
log(`${tasks.length} reading tasks`)
phase('Read')
const results = await parallel(tasks.map((t, i) => () => agent(`${RULES}\n\nBook: ${t.title} (Turath ${t.book_id}). Files to read, in order:\n${t.files.map(f => '- ' + f).join('\n')}\nHeadings covered: ${t.headings.map(h => `h${h.heading_id} ${h.path}`).join(' | ')}${t.part ? `\nThis is PART ${t.part[0]} of ${t.part[1]} of one long chapter.` : ''}`, { label: `read:${t.book_id}:${t.headings[0].heading_id}${t.part ? '.' + t.part[0] : ''}`, phase: 'Read', schema: SCHEMA, effort: 'high' }).then(r => ({ task: t, result: r }))))
const ok = results.filter(Boolean)
log(`${ok.length} of ${tasks.length} tasks returned`)
return ok
'''
js = template.replace("__MANIFEST__", manifest)
out = os.path.join(root, "read_books.js")
open(out, "w", encoding="utf-8").write(js)
print(out, len(js))
