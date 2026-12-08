export const meta = {
  name: 'parse-to-inflect-pages',
  description: 'Rewrite the page prose of the Arabic Map from the parse family to the inflection family, one batch per group of nodes, each batch verified',
  phases: [
    { title: 'Rewrite', detail: 'one agent per batch of nodes' },
    { title: 'Verify', detail: 'a checker diffs old and new' },
  ],
}

const RULES = `
CONTEXT: a bilingual outline of Arabic grammar for a student. Its English for الإعراب is "inflection" everywhere, but the page prose of some nodes still uses the "parse" family for the student's act of doing إعراب. The user decided (2026-11-05) that the map uses the inflection family for both the ending a word takes and the student's working it out, as the Arabic uses one word. Your job: rewrite ONLY the parse-family words in the pages named below, in design/spine-irab.json or design/spine-nahw.json under C:\\Users\\IbrahimMahmoud\\Documents\\Personal\\Diagrams\\Arabic\\Map (read the file, find each node by its "id", take its "page" string). Make NO edits to any file; return the new page strings.

REPLACEMENT RULES
- parse (verb) -> inflect; parses -> inflects; parsed -> inflected; "the unit parsed" -> "the unit inflected"; "What is parsed" -> "What is inflected".
- parsing (the activity, noun) -> inflecting, or "the inflection" where a noun reads better ("the parsing steps" -> "the inflection steps"; "when parsing" -> "when inflecting").
- "a parse" / "the parse" / "a written parse" (the result the student writes, e.g. فاعل مرفوع بالضمة) -> "the inflection" / "a written inflection".
- parsings (الأوجه, the possible readings of one word) -> inflections ("record both inflections", "when inflections tie").
- "the parser" (المُعرِب, the person) -> "the student" when the sentence addresses or describes the student's procedure (this is a student's guide), otherwise "whoever inflects". "the parser's first duty" -> "the student's first duty".
- "How to parse a word or a sentence" (the guide's title, quoted in cross-references) -> "How to inflect a word or a sentence".
- "Unit of parsing" -> "Unit of inflection".
- Keep "parse" only inside a book title or a transliterated Arabic word (none expected).
- Repair grammar the swap breaks (an article, agreement), nothing more.
- Do NOT change Arabic text, book numbers (6972, 3284…), record numbers, dates, names, or any English outside the parse family.
- ONE sentence is rewritten wholesale, in the page of irab:353: the sentence beginning "The English of the title is 'parse', not 'inflect':" and ending "and this guide is the second." becomes exactly: "The English of the title is 'inflect' (the user's decision, 2026-11-05): the Arabic إعراب names both the ending a word takes and the student's act of working that ending out and stating it, and the map uses one English for both, as the books use one Arabic; 'parse', the word until then, was dropped because every other heading says inflection."
- Return the FULL new page for every id listed, including any id whose page needed no change (return it verbatim).
`

const BATCHES = [
  { file: 'design/spine-irab.json', ids: ['irab:1', 'irab:394', 'irab:395', 'irab:396', 'irab:404', 'irab:208', 'irab:215'] },
  { file: 'design/spine-irab.json', ids: ['irab:353', 'irab:354', 'irab:355', 'irab:356', 'irab:357'] },
  { file: 'design/spine-irab.json', ids: ['irab:359', 'irab:360', 'irab:361', 'irab:362', 'irab:365', 'irab:367', 'irab:371'] },
  { file: 'design/spine-irab.json', ids: ['irab:375', 'irab:377', 'irab:378', 'irab:379', 'irab:380', 'irab:381', 'irab:382'] },
  { file: 'design/spine-irab.json', ids: ['irab:384', 'irab:387', 'irab:388', 'irab:389', 'irab:390', 'irab:391', 'irab:393'] },
  { file: 'design/spine-irab.json', ids: ['irab:410', 'irab:407', 'irab:408', 'irab:409'] },
  { file: 'design/spine-nahw.json', ids: ['nahw:607', 'nahw:612', 'nahw:615', 'nahw:576', 'nahw:577', 'nahw:578', 'nahw:580'] },
]

const PAGES_SCHEMA = {
  type: 'object',
  properties: {
    pages: { type: 'object', additionalProperties: { type: 'string' }, description: 'node id -> full new page text' },
    notes: { type: 'string' },
  },
  required: ['pages'],
}

const VERIFY_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    issues: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, problem: { type: 'string' } }, required: ['id', 'problem'] } },
    pages: { type: 'object', additionalProperties: { type: 'string' }, description: 'node id -> final page text after the verifier\'s own repairs (every id of the batch)' },
  },
  required: ['ok', 'issues', 'pages'],
}

const results = await pipeline(
  BATCHES,
  (b, _, i) => agent(`${RULES}\n\nFILE: ${b.file}\nNODE IDS: ${b.ids.join(', ')}\n\nRead the file, rewrite the page of each listed node by the rules, and return {pages: {id: newPage}} for all ${b.ids.length} ids.`,
    { label: `rewrite:${i}`, phase: 'Rewrite', schema: PAGES_SCHEMA }),
  (r, b, i) => agent(`${RULES}\n\nYou are the VERIFIER for this batch. FILE: ${b.file}. NODE IDS: ${b.ids.join(', ')}.\nRead the ORIGINAL pages from the file and compare them with the rewriter's NEW pages below. Check, for every id: (1) no word of the parse family remains (parse, parses, parsed, parsing, parsings, parser), except inside Arabic or a title; (2) the diff touches only parse-family words, the one wholesale sentence in irab:353, and grammar repairs; list EVERY other change as an issue; (3) the Arabic text, the book and record numbers and the dates are byte-identical (compare the Arabic tokens and the digit sequences of old and new); (4) each changed sentence is correct, natural English. Repair any fault yourself and return the final pages for ALL ids (verbatim where the rewriter was right), with ok=false only if something could not be repaired.\n\nNEW PAGES:\n${JSON.stringify(r ? r.pages : {}, null, 1)}`,
    { label: `verify:${i}`, phase: 'Verify', schema: VERIFY_SCHEMA })
)

const pages = {}
const issues = []
for (const r of results.filter(Boolean)) {
  Object.assign(pages, r.pages)
  for (const it of r.issues) issues.push(it)
}
log(`${Object.keys(pages).length} pages, ${issues.length} issues noted`)
return { pages, issues }
