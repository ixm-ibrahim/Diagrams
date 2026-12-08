export const meta = {
  name: 'precision-verify',
  description: 'Three independent refuters (grammarian, student, keeper of the vocabulary) over every net change of the precision sweep, fifteen changes per unit',
  phases: [{ title: 'Verify', detail: 'per unit of fifteen changes: three lenses in parallel' }],
}

const B = args.base
const MAP = args.map

const RULE = `This is a map of Arabic grammar for an English-speaking student, built from the classical books. Each outline is a tree of KINDS (concepts) and CLASSIFICATIONS: a node classified in one way holds its kinds directly beneath it and its card says 'Its kinds, sorted by: <division>'; a node classified in several ways has a row for each way, headed by a short noun phrase, with the kinds beneath. Every row and kind has an English name ('en'), and a classification has an English statement ('question_en', e.g. 'Sentences by their opening pillar: a noun, a verb, or an adverbial'), a criterion ('criterion_en') and, for a folded node, a division ('division_en', the sort key after 'Its kinds, sorted by:').

The user's complaint, in their words: "In general, 'show' how you use it seems to be vague - like with 'What keeps the sign from showing' for example. Why not 'visibility', or a conjugation of 'explicit' or something like that? Same with 'keep' - why not 'prevent'? Like the words you use are not as precise as they could be." A sweep has now replaced, in every classification and guide step, the everyday words that stood where an exact word exists ('show', 'keep', 'place', 'find', 'get', 'thing', 'what it is', 'way', 'put', 'go', 'happen', 'part', 'one'), and aligned names with the map's glossary. The test for a word: does a student learn the exact grammatical notion from it, or only a gesture at it? Names the user fixed, which no change may touch: 'What prevents the overt sign', 'Role in building the sentence', 'How to find each word's role in the sentence', 'Inflectional position', 'Inflectional state', 'Truth-aptness', 'Fragment (incomplete compound)' ('phrase' only in 'prepositional phrase'; شبه الجملة = 'quasi-sentence'), 'Types of declinable words', 'Types of words', 'How words act in a sentence', 'Governless word', 'Opening pillar', 'Meaningful utterance', 'Single word', 'Compound', 'Sentence (complete compound)', 'Units of inflection', 'Kinds of inflection', 'Inflection visibility', 'Overt inflection', 'Implied inflection', 'Positional inflection', 'Signs of inflection', 'Affirmation', 'Conditionality', 'Structure of the sentence', 'Meaning of the sentence', 'Agreement features of the noun', 'The verb by its tense forms', the guide titles, and the 'Step N:' prefixes. The map's binding English for each Arabic term is in ${MAP}/design/glossary.json ({"terms":[{"ar","en","note"}]}; grep the Arabic term to see it).

You are verifying the sweep's changes, one unit of fifteen. Read ${B}/verify/UNIT.json (Read tool): each change gives the node id, its Arabic, the field, the text 'before' and 'after', the sweep's reason ('why'), and the classification it sits in ('context': the node with its page, the heading, statement and criterion in both languages, and the kinds beneath, each with its page), or the guide with all its steps. Try to REFUTE each change under your lens, and give a verdict for every change: 'keep' when you cannot refute it; 'revert' when the text before was better or the text after is wrong under your lens, with the reason; 'amend' when the change goes the right way but the wording should be different, giving the full new text of the field in 'better' and the reason. A wrong change costs more than a missed one, so a refutation needs a reason you can state; but do not revert a change only because the old wording was also acceptable. Copy ids and field names exactly. Write the JSON to ${B}/verify/UNIT.LENS.json (Write tool) and return it.`

const LENSES = {
  grammarian: `Your lens: ACCURACY. You are a grammarian of Arabic who knows the classical books (the Alfiyya and its commentaries, Ibn Hishām, al-Ghalāyīnī's Jāmiʿ al-durūs, Shadhā al-ʿarf). Read the Arabic of the node, the heading, the statement, the criterion and the pages, and refute a change when the text after says something the books do not say, names the wrong notion, misstates the criterion, or is less accurate than the text before. Accept any wording that is accurate and exact; your lens is not style.`,
  student: `Your lens: THE READER. You are an English-speaking student of Arabic grammar, at the level of the Alfiyya, who reads this map to learn and does not know the Arabic terms by heart. Refute a change when the text after is jargon you would not understand without the Arabic, awkward or unnatural English, longer with no gain in exactness, or a fancier synonym for a word that was already exact (that is churn, not precision: the user asked for precise words, not fancy ones). Accept a change that makes the notion clearer to you, even when the word is technical, if a student at your level meets that word in English books on Arabic grammar.`,
  consistency: `Your lens: ONE NOTION, ONE NAME. You are the keeper of the map's vocabulary. Refute a change when the text after names a notion differently from the glossary's binding English for its Arabic term (grep ${MAP}/design/glossary.json for the Arabic), from one of the fixed names, or from the name the same notion carries on the kinds and siblings shown in the context; when it breaks the parallel between sibling kinds (singular, about six words, the same shape); when it changes the shape of a statement ('<kinds> by <criterion>') or a heading (a short noun phrase); or when two changes in your unit render one Arabic word two ways. Check also that no fixed name was altered.`,
}

const VERDICTS = { type: 'object', properties: { verdicts: { type: 'array', items: { type: 'object', properties: {
  id: { type: 'string' }, field: { type: 'string' }, verdict: { type: 'string', enum: ['keep', 'revert', 'amend'] },
  better: { type: 'string', description: 'for amend: the full new text of the field' }, reason: { type: 'string' },
}, required: ['id', 'field', 'verdict', 'reason'] } }, note: { type: 'string' } }, required: ['verdicts'] }

const units = []
for (let i = 1; i <= args.n; i++) units.push(`v-${String(i).padStart(3, '0')}`)

const res = await pipeline(units, async (u) => {
  const out = await parallel(Object.keys(LENSES).map(lens => () =>
    agent(`${RULE.split('UNIT').join(u).split('LENS').join(lens)}\n\n${LENSES[lens]}`, { label: `${lens}:${u}`, phase: 'Verify', schema: VERDICTS })))
  const got = {}
  Object.keys(LENSES).forEach((lens, i) => { got[lens] = out[i] ? (out[i].verdicts || []).length : -1 })
  return { unit: u, lenses: got }
})
const done = res.filter(Boolean)
const missing = done.flatMap(r => Object.entries(r.lenses).filter(([, n]) => n < 0).map(([l]) => `${r.unit}:${l}`))
log(`verify: ${done.length}/${units.length} units; lens results missing: ${missing.length ? missing.join(', ') : 'none'}`)
return { units: done.length, failed: units.filter((u, i) => !res[i]), missing }