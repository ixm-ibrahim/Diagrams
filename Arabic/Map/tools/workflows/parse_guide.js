export const meta = {
  name: 'parse-guide',
  description: 'Research and design the "how to parse a word" guide for the inflection outline (and its syntax counterpart): find the sources, read them, design, judge, refute, repair',
  phases: [
    { title: 'Find', detail: 'three search angles over the 213-book collection and the read books' },
    { title: 'Read', detail: 'one reader per relevant chapter' },
    { title: 'Design', detail: 'two designers, one judge' },
    { title: 'Refute', detail: 'two skeptics, one repair' },
  ],
}

const MAP = 'C:\\Users\\IbrahimMahmoud\\Documents\\Personal\\Diagrams\\Arabic\\Map'
const CLI = 'python -X utf8 "C:\\Users\\IbrahimMahmoud\\Documents\\Personal\\Diagrams\\Arabic\\TurathKit\\turath.py" --root "C:\\Users\\IbrahimMahmoud\\Documents\\Personal\\TurathCollections\\31 - NahwSarf"'
const SECTIONS = args.sections
const OUT = args.out

const BRIEF = `The project: a map of Arabic grammar built from classical books, for English-speaking students, in three outlines (inflection = iʿrāb, syntax = naḥw, morphology = ṣarf). Each outline is a designed tree ("spine") whose rules are in ${MAP}\\design\\README.md (read the section "The rules every node follows"); the inflection spine is readable in ${MAP}\\design\\spine-irab.md and the syntax spine in ${MAP}\\design\\spine-nahw.md (each line ends with the node's permanent id in an HTML comment, e.g. irab:109). The 7,052 concepts read from fifteen books are indexed one per line in ${MAP}\\data\\node_index.txt (id, names, English, parents, number of books).

What the student asked for: a node under the inflection outline about grammatical priority: "if you see a word in a sentence and have no idea what its iʿrāb is, how to figure it out, including how to navigate when a word could satisfy multiple things at once"; a logical tree of what a word could be, by priority. And, if beneficial, a counterpart under syntax: how to identify a word's role in the sentence. The books call this material الإعراب as a practice (كيف تُعرب), قواعد الإعراب, the signs of the parts of speech (علامات الاسم والفعل والحرف), the search for the governor (العامل), the precedence of one parsing over another (الأَوْلى، الراجح، الأصل، الترجيح بين الأوجه الإعرابية), what to do when a word admits several parsings (تعدد الأوجه), the parsing of sentences and quasi-sentences (الجمل التي لها محل), and the words that students parse wrongly (كلمات يحتاج إليها المعرب). Ibn Hishām's الإعراب عن قواعد الإعراب is the classic; modern teaching books have chapters called كيف تعرب or طريقة الإعراب.

Sources available to you:
- the whole 213-book collection, searchable with the TurathKit CLI from the shell: ${CLI} search "قواعد الإعراب" --phrase --limit 20 --json (full-text; filter the JSON by book); ${CLI} toc --book ID --json (a book's chapter list with heading numbers); ${CLI} section --book ID --heading N --json (one chapter's text). Run it without -I. The collection's catalogue with every book's title and outline is ${MAP}\\books\\catalogue.md and ${MAP}\\books\\<id>.md.
- the fifteen books already read, chapter by chapter, as text files in ${SECTIONS}\\<book id>\\NNNN.txt (first line: book, title, heading, path): 11371 الآجرومية, 11376, 96770 شذور الذهب, 7840 قطر الندى, 122234, 356 الألفية, 38149 نحو مير, 121373 المنهاج المختصر, 22391, 11243, 10018 النحو الواضح, 3284, 8667 الممتع, 9904, 11825.`

const FIND = {
  type: 'object',
  properties: {
    sources: { type: 'array', items: { type: 'object', properties: { book: { type: 'string' }, title: { type: 'string' }, heading: { type: 'string' }, heading_title: { type: 'string' }, file: { type: 'string' }, why: { type: 'string' }, quote: { type: 'string' }, priority: { type: 'string', enum: ['must', 'should', 'may'] } }, required: ['book', 'why', 'priority'] } },
    concepts: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, why: { type: 'string' } }, required: ['id', 'why'] } },
    notes: { type: 'string' },
  },
  required: ['sources'],
}
const READ = {
  type: 'object',
  properties: {
    book: { type: 'string' }, heading: { type: 'string' },
    findings: { type: 'array', items: { type: 'object', properties: { rule: { type: 'string' }, quote: { type: 'string' }, kind: { type: 'string', enum: ['sign', 'procedure', 'priority', 'ambiguity', 'position', 'caution'] }, applies_to: { type: 'string' } }, required: ['rule', 'quote', 'kind'] } },
    notes: { type: 'string' },
  },
  required: ['findings'],
}
const DESIGN = {
  type: 'object',
  properties: {
    irab_guide: { type: 'object' }, nahw_guide: { type: 'object' },
    rationale: { type: 'string' },
  },
  required: ['irab_guide', 'rationale'],
}
const VERDICT = {
  type: 'object',
  properties: {
    findings: { type: 'array', items: { type: 'object', properties: { where: { type: 'string' }, problem: { type: 'string' }, evidence: { type: 'string' }, fix: { type: 'string' }, severity: { type: 'string', enum: ['must', 'should', 'may'] } }, required: ['where', 'problem', 'fix', 'severity'] } },
    notes: { type: 'string' },
  },
  required: ['findings'],
}

const NODE_SHAPE = `The guide is a JSON fragment in the spine's own node form, with two new node types: "guide" (a procedure page: the root of the fragment) and "step" (one step of the procedure, in order, each a page; a step may have steps beneath it when the procedure branches, which is how the logical tree is drawn: "if the word is a noun → …; if a verb → …"). Node fields: ar (the Arabic heading, as the books would phrase it), en (plain English for a learner), type ("guide" | "step"), page (the content, in English with Arabic terms and examples, citing books by id in parentheses as the spine pages do; a step's page says what to look for, what decides it, which parsing wins when several fit and why, with examples), refers_to (a list of spine ids the step sends the reader to, e.g. "irab:109", or concept ids from node_index.txt), ids (existing concept ids the step itself stands for, e.g. the signs of the noun), books (the book ids that state the rule), children (sub-steps). Keep steps short and few at each level (three to seven); the depth of the branching is the logical tree the student asked for. Everything a step asserts must be stated in a book you cite; what you infer, mark "(inferred)".`

phase('Find')
const angles = [
  `Angle: the whole collection. Use the CLI's full-text search with a dozen phrases (قواعد الإعراب، كيف تعرب، طريقة الإعراب، الأوجه الإعرابية، الترجيح، الأولى بالإعراب، يحتمل وجهين، علامات الاسم، علامات الفعل، البحث عن العامل، ما يحتاج إليه المعرب، تعدد الأوجه) and the tocs of the books whose titles promise this material (Ibn Hishām's الإعراب عن قواعد الإعراب and its commentaries, any كيف تعرب, قواعد الإعراب, الإعراب الميسر, التطبيق النحوي, معجم الإعراب). Return the chapters to read, best first, with the heading number so a reader can fetch it with "section --book ID --heading N".`,
  `Angle: the fifteen read books. Scan their chapter files in ${SECTIONS} (grep the first lines for علامات، الإعراب، العامل، الأصل، الأولى، الترجيح، أوجه, then open the likely chapters) for: the signs by which a word is known to be a noun, verb or particle; how the governor is found; what the default (الأصل) parsing is and when it yields; disputes over which parsing is better. Return the chapter files to read, best first.`,
  `Angle: the concept index. Read ${MAP}\\data\\node_index.txt and list every concept the guide should point at or stand for: signs of the parts of speech, the governor and its search, the default positions, الأصل rules, the parsings of sentences, words with several parsings, ترجيح. Return them as concepts (id, name, why), and any chapter the index points you to.`,
]
const found = (await parallel(angles.map((a, i) => () => agent(`${BRIEF}\n\n${a}`, { label: `find:${i + 1}`, phase: 'Find', schema: FIND })))).filter(Boolean)
const sources = []
const seen = new Set()
for (const f of found) for (const s of (f.sources || [])) { const key = `${s.book}:${s.heading || s.file || ''}`; if (!seen.has(key)) { seen.add(key); sources.push(s) } }
const rank = { must: 0, should: 1, may: 2 }
sources.sort((a, b) => (rank[a.priority] ?? 3) - (rank[b.priority] ?? 3))
const toRead = sources.slice(0, 14)
log(`found ${sources.length} sources, reading ${toRead.length}`)
const concepts = found.flatMap(f => f.concepts || [])

phase('Read')
const readings = (await parallel(toRead.map((s, i) => () => agent(
  `${BRIEF}\n\nRead this source in full: book ${s.book} (${s.title || ''}), ${s.file ? 'file ' + s.file : 'heading ' + s.heading + ' (' + (s.heading_title || '') + '), fetched with: ' + CLI + ' section --book ' + s.book + ' --heading ' + s.heading + ' --json'}. Why it was chosen: ${s.why}. Extract every rule a student could use to parse a word: the signs that fix the part of speech; the order of the procedure; what the default parsing is and what overrides it; what decides between two possible parsings; the cautions about words commonly misparsed; the parsing of sentences. Quote the Arabic for each (short), and say what it applies to.`,
  { label: `read:${s.book}:${s.heading || i + 1}`, phase: 'Read', schema: READ })))).filter(Boolean)
log(`read ${readings.length} sources, ${readings.reduce((n, r) => n + r.findings.length, 0)} findings`)

phase('Design')
const material = JSON.stringify({ readings, concepts }).slice(0, 180000)
const designers = [
  'Angle: faithful to the books. Build the procedure the classical books imply (signs first, then the governor, then the position, then the sign of inflection; sentences last), with every step a quotation away from a book.',
  'Angle: the learner facing a sentence. Build the decision tree a student actually walks: what to look at first, the questions in order, what to do when two parsings fit (which one wins and why), the traps; then tie each decision to the books.',
]
const designs = (await parallel(designers.map((a, i) => () => agent(
  `${BRIEF}\n\n${NODE_SHAPE}\n\n${a}\n\nDesign the inflection guide (irab_guide: a "guide" node "كيف تُعرِب كلمةً / How to parse a word" to sit under the inflection root irab:1) and, if it adds something the inflection guide does not, a syntax counterpart (nahw_guide: a "guide" node under the syntax root nahw:1 about identifying a word's part of speech and its role in the sentence; otherwise return an empty object and say in the rationale why one guide is enough). Use refers_to to send the reader to the spine's existing nodes (ids from the spine .md files) instead of repeating their content. The material gathered from the books (findings with quotes, and the concepts the guide can stand for):\n${material}`,
  { label: `design:${i + 1}`, phase: 'Design', schema: DESIGN })))).filter(Boolean)
const judged = await agent(
  `${BRIEF}\n\n${NODE_SHAPE}\n\nTwo designers built the guide. Judge them against: faithfulness to the books (every rule cited, no invented rule), usefulness to a student facing a sentence (does the order work; are the priority rules there: which parsing wins when several fit; are the traps there), the rules of the spine (short pages, few steps per level, terms the books use, English a learner can read), and whether the syntax counterpart earns its place. Then produce the best single version, taking the stronger design and grafting the other's better parts. Return irab_guide, nahw_guide (or {} with the reason) and a rationale.\n\nDesign A:\n${JSON.stringify(designs[0] || {})}\n\nDesign B:\n${JSON.stringify(designs[1] || {})}`,
  { label: 'judge', phase: 'Design', schema: DESIGN })

phase('Refute')
const skeptics = [
  `Lens: the books. Try to refute every rule and every citation in the guide: open the cited chapters (the read files in ${SECTIONS} or the CLI section command) and check that the book says what the step says; flag a rule no book states and is not marked inferred; flag a book-stated rule the guide contradicts; flag a priority claim (X wins over Y) the books do not support.`,
  `Lens: the student and the rules. Walk the guide with five real sentences of your own choosing (a nominal sentence with two definite nouns; a verb followed by two nouns; a noun that could be an adverbial object or a direct object; a sentence after إنّ; a conditional sentence) and try to break it: a step that does not say what to look at; a branch that is missing; a word the guide cannot place; a step longer than a page; a step that repeats a spine page instead of pointing to it; an English a learner would not understand; a refers_to id that does not exist in ${MAP}\\design\\spine-irab.md or spine-nahw.md.`,
]
const verdicts = (await parallel(skeptics.map((s, i) => () => agent(
  `${BRIEF}\n\n${NODE_SHAPE}\n\n${s}\n\nThe guide:\n${JSON.stringify(judged || {})}`,
  { label: `skeptic:${i + 1}`, phase: 'Refute', schema: VERDICT })))).filter(Boolean)
const repaired = await agent(
  `${BRIEF}\n\n${NODE_SHAPE}\n\nApply the skeptics' findings to the guide: fix every "must", fix each "should" unless you can show it wrong (say so in the rationale), consider the "may" items. Then write the result as JSON to ${OUT}\\guide.json in the form {"irab_guide": ..., "nahw_guide": ..., "rationale": "...", "sources": [...]} (Write tool, UTF-8), where sources lists every book and heading cited, and return it.\n\nThe guide:\n${JSON.stringify(judged || {})}\n\nFindings:\n${JSON.stringify(verdicts)}`,
  { label: 'repair', phase: 'Refute', schema: DESIGN })
return { sources: toRead.map(s => `${s.book}:${s.heading || s.file || ''} ${s.heading_title || s.title || ''}`), findings: readings.reduce((n, r) => n + r.findings.length, 0), skeptic_findings: verdicts.map(v => v.findings.length), rationale: repaired ? repaired.rationale : '', has_nahw: !!(repaired && repaired.nahw_guide && Object.keys(repaired.nahw_guide).length) }
