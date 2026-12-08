export const meta = {
  name: 'planning-notes-check',
  description: "Check the user's old planning-notes diagram against the current outline: what organisations or concepts it has that the outline lacks; a checker and a skeptic per chunk",
  phases: [
    { title: 'Check', detail: 'one checker per chunk of the notes' },
    { title: 'Refute', detail: 'one skeptic per chunk tries to find every item reported missing' },
  ],
}

const BASE = args.base
const MAP = args.map
const WHERE = `Where to look (all UTF-8; search with the Arabic stripped of diacritics, since the notes are vocalised and the data mostly is not; use the Grep tool or a short Python one-liner that removes U+064B–U+0652 and U+0670 before comparing):
- ${MAP}\\data\\node_index.txt: one line per concept of the outline as merged from fifteen books (id, every Arabic name, English, parents, number of books). This is the main place to look.
- ${MAP}\\design\\spine-irab.md, spine-nahw.md, spine-sarf.md: the designed upper structure of the three outlines (inflection, syntax, morphology): classification nodes with their criterion and kinds. An organisation in the notes is "present" when the same classification (same subject, same criterion, the same members or a superset) exists here, even under a different name.
- ${MAP}\\trees\\all.md: the whole merged forest with every concept's definition (large; grep it).
- ${MAP}\\data\\english.json: house-style English name per concept id.
The notes' diagram was drawn from a handful of classical books years ago; the outline was built from fifteen read books plus the library of 213. Expect most of it to be present under other names.`

const FOUND = {
  type: 'object',
  properties: {
    items: { type: 'array', items: { type: 'object', properties: {
      label: { type: 'string' }, kind: { type: 'string', enum: ['organisation', 'concept', 'rule', 'other'] },
      found: { type: 'string' }, status: { type: 'string', enum: ['present', 'present-differently', 'missing'] }, note: { type: 'string' } },
      required: ['label', 'kind', 'status'] } },
    summary: { type: 'string' },
  },
  required: ['items', 'summary'],
}

const chunks = []
for (let i = 1; i <= args.n; i++) chunks.push(`c-${String(i).padStart(2, '0')}`)
const res = await pipeline(
  chunks,
  c => agent(
    `${WHERE}\n\nRead ${BASE}\\chunks\\${c}.md: a chunk of the old planning-notes diagram, rendered as edge trees (a parent with the children it was drawn pointing to), containers, and loose labels. Labels are concept cards: an Arabic term, an English rendering, often a definition, examples and notes. For EVERY organisation (a parent with two or more children, i.e. a classification) and every named grammatical concept in the chunk, decide whether the current outline has it: 'present' (give the concept id or spine node where it is), 'present-differently' (it is there but organised differently: say how), or 'missing' (you could not find it under any name after searching the stripped Arabic and the English). A rule or example that is not a concept or an organisation is 'other' and needs no search unless it states a classification. Be exhaustive over the chunk and honest about what you could not find.`,
    { label: `check:${c}`, phase: 'Check', schema: FOUND }),
  (v, c) => v && agent(
    `${WHERE}\n\nA checker went through ${BASE}\\chunks\\${c}.md (read it) and reported these items as missing or present-differently from the outline:\n${JSON.stringify(v.items.filter(x => x.status !== 'present'))}\n\nTry hard to refute each: search again with other spellings, synonyms, the English, the classical name, the parent's name; a concept may sit under a different parent or be a member of a list node's page (the spine .md shows list members). Return the same items with status corrected where you found them (found = where), and for the ones that remain missing, say in note where in the outline they would belong (which spine node) and whether they are worth adding (a classification the books make, or a note of the user's own).`,
    { label: `refute:${c}`, phase: 'Refute', schema: FOUND }),
  (v, c) => v ? { chunk: c, missing: v.items.filter(x => x.status === 'missing'), differently: v.items.filter(x => x.status === 'present-differently'), summary: v.summary } : { chunk: c, failed: true },
)
const missing = res.filter(Boolean).flatMap(r => r.missing || [])
const differently = res.filter(Boolean).flatMap(r => r.differently || [])
log(`${missing.length} items confirmed missing, ${differently.length} present differently`)
return { chunks: res.length, missing, differently, summaries: res.filter(Boolean).map(r => ({ chunk: r.chunk, summary: r.summary })) }
