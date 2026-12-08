export const meta = {
  name: 'built-and-tool-sweep',
  description: 'Rewrite the map pages that say built for مبني and tool for أداة into the glossary words (indeclinable, function word), one rewriter and one verifier per batch',
  phases: [{ title: 'Rewrite', detail: 'one agent per batch of nodes' }, { title: 'Verify', detail: 'one checker per batch' }],
}

const MAP = 'C:/Users/IbrahimMahmoud/Documents/Personal/Diagrams/Arabic/Map'
const FILES = { irab: MAP + '/design/spine-irab.json', nahw: MAP + '/design/spine-nahw.json', sarf: MAP + '/design/spine-sarf.json' }

const BATCHES = [
  ['irab:1', 'irab:2', 'irab:22', 'irab:24', 'irab:61', 'irab:63', 'irab:64', 'irab:66'],
  ['irab:67', 'irab:68', 'irab:69', 'irab:70', 'irab:71', 'irab:81', 'irab:82', 'irab:83'],
  ['irab:84', 'irab:85', 'irab:88', 'irab:89', 'irab:92', 'irab:93', 'irab:94', 'irab:96'],
  ['irab:97', 'irab:99', 'irab:100', 'irab:102', 'irab:104', 'irab:105', 'irab:134', 'irab:135'],
  ['irab:136', 'irab:148', 'irab:184', 'irab:202', 'irab:204', 'irab:215', 'irab:411', 'irab:359'],
  ['irab:377', 'nahw:11', 'nahw:149', 'nahw:312', 'nahw:328', 'nahw:370', 'sarf:411', 'sarf:421'],
  ['irab:246', 'irab:161', 'irab:200', 'irab:362', 'irab:364', 'irab:376', 'irab:382', 'irab:389'],
  ['nahw:382', 'nahw:615', 'nahw:388', 'nahw:393', 'nahw:398', 'nahw:406', 'nahw:414', 'nahw:418'],
  ['nahw:616', 'nahw:532', 'nahw:534', 'nahw:462', 'nahw:576', 'irab:353', 'irab:394', 'irab:396'],
]

const RULES = `
You are editing the English prose of a bilingual outline of Arabic grammar (the Arabic Map). The map's glossary (${MAP}/design/glossary.json) fixes one English per Arabic term. Two terms are written inconsistently in the page prose and you will make them consistent:

RULE A, المبني / البناء (the naḥw sense: a word whose ending does not change with its governor). The glossary's English is "indeclinable" (noun: "indeclinability"); the glossary note on المبني says "'Built word' dropped everywhere; 'built on sukūn' becomes 'indeclinable on sukūn'". The page prose still says "built". Rewrite every "built" that means مبني:
  - "built on X" (مبني على) -> "indeclinable on X"; "built on what is heard" -> "indeclinable on what is heard";
  - "is built", "are built" (مبني) -> "is indeclinable", "are indeclinable"; "built noun / word / adverb / vocative / reading / compound" -> "indeclinable noun / ...";
  - "built for / because ..." (مبني لتضمنه معنى الحرف) -> "indeclinable for / because ..."; "built by origin" -> "indeclinable by origin"; "built or declined" -> "indeclinable or declined";
  - "building vowel", "its building is sukūn", "their building varies" (حركة البناء) -> "vowel of indeclinability" (the glossary entry حركة البناء); "whether its building is permanent" -> "whether its indeclinability is permanent"; "why it is built" -> "why it is indeclinable"; "the aspect of resemblance" stays;
  - "the built" used as a noun -> "the indeclinable"; "built against declinable" -> "indeclinable against declinable"; "declinable or built" -> "declinable or indeclinable".
  KEEP "built" where it means formed, made, constructed (the ṣarf sense of بناء = word structure, or ordinary English): "built from the perfect", "built of", "how words are built", "the passive is built from the transitive", "the base from which the dual is built", "the object forms built on إيا", "built as it is" (a sentence's construction), "to be built" / "once built" (placeholders), "a phrase built on the definition", "exercise problems built from". When in doubt, ask: would the Arabic be مبني (indeclinable) or مبنيّ من / مصوغ من (formed)? Only the first changes.

RULE B, الأداة (the word that does a job in the sentence without being an essential or non-essential element: particles and the nouns used like them, إنْ، مَن، إلا، هل). The glossary's English is "function word" ('tool' rejected as a calque); the map's names: أداة الشرط / أدوات الشرط = "conditional word(s)", كلم المجازاة (the jussive conditional words) = "jussive conditional words", أدوات الاستثناء = "exception words", أدوات الاستفهام = "interrogative words", الأداة = "function word". The page prose still says "tool". Rewrite every "tool(s)" that means أداة:
  - "conditional tool" -> "conditional word"; "jussive tool" (a conditional word that governs the jussive) -> "jussive conditional word"; "non-jussive tool" -> "non-jussive conditional word";
  - "exception tool", "the tool used" (of exception), "the tool's governor", "the mother of the tools" -> "exception word", "the exception word used", "the exception word's governor", "the mother of the exception words";
  - "the tools" of interrogation -> "the interrogative words"; "The tools that make the imperfect jussive" -> "The function words that make the imperfect jussive"; "a tool then a verb" -> "a conditional word then a verb"; "an أداة (a tool that links)" -> "an أداة (a function word)"; "referred here as tools" -> "referred here as function words"; "classify the tools by their meaning" -> "classify the function words by their meaning"; "its third part, the tool" -> "its third part, the exception word".
  KEEP "tool" in ordinary English that is not أداة ("تضمين is the legitimate tool", "the Turath kit's tools", a software tool).

HOUSE RULES: change nothing else. Every Arabic word, every digit, every book number, every example and every punctuation mark stays exactly as it is; do not improve, shorten or reorder sentences; do not touch fields that contain no "built" or "tool" in the two senses above. British/American spelling as found. The result must read as natural English after the change (fix an article if "a indeclinable" would result: "an indeclinable").
`

function fileFor(id) { return FILES[id.split(':')[0]] }

const OUT_SCHEMA = {
  type: 'object',
  properties: {
    changes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          field: { type: 'string', description: 'page | en | question_en | criterion_en | division_en | members' },
          before: { type: 'string', description: 'the field as it was (for members: JSON of the members list)' },
          after: { type: 'string', description: 'the field as it should be (for members: JSON of the full members list with ar and en)' },
          kept: { type: 'string', description: 'any "built" or "tool" left in this field on purpose, with the reason (formation sense / ordinary English), or empty' },
        },
        required: ['id', 'field', 'before', 'after'],
      },
    },
    untouched: { type: 'array', items: { type: 'string' }, description: 'node ids in the batch that needed no change, each with a few words why' },
  },
  required: ['changes', 'untouched'],
}

const CHECK_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    issues: { type: 'array', items: { type: 'string' } },
    corrected: {
      type: 'array',
      description: 'the changes list after your corrections (same shape as the rewriter\'s); copy unchanged entries as they are',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, field: { type: 'string' }, before: { type: 'string' }, after: { type: 'string' }, kept: { type: 'string' } },
        required: ['id', 'field', 'before', 'after'],
      },
    },
    missed: { type: 'array', items: { type: 'string' }, description: 'fields in the batch nodes that still say built (مبني sense) or tool (أداة sense) and were not in the changes; give id, field and the phrase' },
  },
  required: ['ok', 'issues', 'corrected', 'missed'],
}

const results = await pipeline(
  BATCHES,
  (ids, _, i) => agent(
    `${RULES}\n\nYOUR BATCH: the nodes ${ids.join(', ')}. Each node lives in the spine file named by its prefix: ${JSON.stringify(FILES)}. Each spine file is one JSON object {outline, purpose_en, root}; walk root.children recursively and find each node by its "id". Read, for every node in the batch, the fields en, question_en, criterion_en, division_en, page and members (a list of {ar, en}). Apply RULE A and RULE B to those fields. Return one change entry per field you change, with the complete field text before and after (for members, the complete list as JSON). Do not write to any file.`,
    { label: `rewrite:${i}`, phase: 'Rewrite', schema: OUT_SCHEMA }),
  (rw, ids, i) => rw ? agent(
    `${RULES}\n\nYou are the checker for the batch ${ids.join(', ')} (spine files: ${JSON.stringify(FILES)}). A rewriter proposed these changes:\n${JSON.stringify(rw, null, 1)}\n\nCheck every change against the file: (1) "before" must equal the field as it stands in the file, character for character; (2) "after" must differ from "before" only in the words RULE A and RULE B name (built -> indeclinable family; tool -> function word / conditional word / exception word / interrogative word / jussive conditional word) and in an article fixed for them; every Arabic token, digit and punctuation mark identical; (3) no "built" in the مبني sense and no "tool" in the أداة sense may remain in any English field of any node in the batch (read the nodes the rewriter marked untouched too), and no "built" in the formation sense may have been changed; (4) the English after the change must be natural. Correct what is wrong in "corrected" (copy the correct entries unchanged) and list in "missed" any field that still needs the change. Do not write to any file.`,
    { label: `check:${i}`, phase: 'Verify', schema: CHECK_SCHEMA }) : null,
)

const out = results.map((r, i) => ({ batch: BATCHES[i], check: r }))
log(`${out.filter(x => x.check && x.check.ok).length}/${out.length} batches clean after checking`)
return out