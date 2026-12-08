export const meta = {
  name: 'naming-panel',
  description: 'Four namers from different angles and two judges for three names the user finds unintuitive: the row headed Opening pillar, the row headed Truth-aptness, and the word pillar for ركن',
  phases: [{ title: 'Propose', detail: 'four namers, each from one angle' }, { title: 'Judge', detail: 'two judges score every candidate' }],
}

const MAP = args.map

const BRIEF = `This is a map of Arabic grammar for an English-speaking student, built from the classical books, reviewed in a viewer. A classification row has a short English heading that names the criterion it sorts by (a noun phrase, never a list of the kinds), a statement ('Sentences by their opening pillar: a noun, a verb, or an adverbial') and the kinds beneath. The user has just written: "I see what you meant by 'opening pillar', but 'pillar' is kind of unintuitive. Rethink this please." and "'Truth-aptness' is also kind of awkward. Is there nothing better? Even 'truth-capacity' would be better." The user is a student of naḥw and ṣarf, not a linguist; they want words that are exact AND that a student understands without the Arabic. They dislike vague everyday words ('show', 'keep', 'place') and dislike jargon that is only a dressier synonym.

THE THREE NAMES
1. The row nahw:481, Arabic الجملة الاسمية والفعلية (the books add الظرفية), under the group 'Structure of the sentence', beside its sister row 'Conditionality' (kinds: Conditional sentence, Non-conditional sentence). Its kinds: Nominal sentence, Verbal sentence, Adverbial sentence. Its statement: 'Sentences by their opening pillar: a noun, a verb, or an adverbial'. Its criterion: 'by the part of speech of the first of its two pillars, the particles before it not counted (Ibn Hishām: المراد بصدر الجملة المسند أو المسند إليه فلا عبرة بما تقدم عليهما من الحروف): a noun, a verb, or an adverbial standing as predicate'. Earlier names: 'Sentence opening' (the user: the nominal/verbal cut is not just about how the sentence starts), 'Opening pillar' (today; the user: pillar is unintuitive). 'Nominality' was rejected because there are three kinds. The heading must name the criterion, read naturally beside 'Conditionality', and not mislead: the division is by what the sentence's first essential element is (noun, verb, or adverbial), the particles before it not counting.
2. The row nahw:454, Arabic الخبر والإنشاء, under 'Meaning of the sentence', beside its sister row 'Affirmation' (kinds: Affirmative sentence, Negative sentence). Its kinds: Declarative sentence (الخبر), Performative sentence (الإنشاء). Statement: 'Sentences by whether they can be true or false'. Criterion: 'by whether the sentence can be true or false, its speaker called truthful or lying (38149: ما يتصف قائلها بالصدق أو الكذب)'. Earlier names: 'Capacity for truth or falsehood', 'Truth-aptness' (today; the user: awkward). The user looked up 'illocution' / 'speech act' and they were set aside because every sentence performs an illocutionary act, so they do not separate the two kinds. The user's own suggestion: 'truth-capacity'.
3. The word for ركن where the map says 'pillar': 'the two pillars of the predication' (ركنا الإسناد: the subject term المسند إليه and the predicate term المسند), 'the first of its two pillars', a guide step 'Step 2: identify the two pillars of the predication'. The map already uses 'Essential element' for العمدة (glossary: 'pillar' rejected there), 'Non-essential element' for الفضلة, 'Subject term' for المسند إليه, and 'term' for the parts of an annexation ('second term of annexation'). The user finds 'pillar' unintuitive. Propose the word or phrase for ركن that is exact, plain, and consistent with those names.

The map's binding English for Arabic terms is in ${MAP}/design/glossary.json ({"terms":[{"ar","en","note"}]}); grep it for المسند, الركن, العمدة, الخبر, الإنشاء, الجملة الاسمية before proposing, so that you do not propose a word the map already uses for another notion. Propose for each of the three up to three candidates, each with the reason a student would understand it, the reason it is exact, and its risks (misleading, used elsewhere, jargon), and mark the one you recommend. A candidate for 1 and 2 is a heading: a noun phrase of one to three words naming the criterion; also give the statement that would go with it, of the same shape as the current one.`

const ANGLES = {
  textbooks: `Your angle: the English-language textbooks and courses of Arabic grammar (Haywood and Nahmad, Ryding's Reference Grammar, Wright, Al-Kitaab, Badawi–Carter–Gully, Carter's translations). What do THEY call these things? Prefer a name a student meets there, if it is exact.`,
  student: `Your angle: you are the student. You do not know the Arabic terms by heart and you learn from the English. Which heading would make you understand at once what the row sorts by, without being wrong? Plain words, no coinage unless nothing else is exact.`,
  logic: `Your angle: precision. For the declarative/performative cut, what do logicians and philosophers of language call the property of being capable of truth or falsity, and which of their words is plain enough for a student (truth value, truth-apt, truth-conditional, assertoric, constative…)? For the nominal/verbal cut and for ركن, insist on the exact notion: the first essential element of the sentence by its part of speech; the two terms of the predication.`,
  style: `Your angle: the house style of this map. Headings are short noun phrases naming the criterion; sibling headings read in parallel ('Conditionality', 'Affirmation', 'Inflection visibility', 'Inflectional state'); one Arabic term, one English; a kind is named singular; the same word is not used for two notions. Find the candidates that fit beside their sisters best, and check each against the glossary.`,
}

const PROPOSAL = { type: 'object', properties: { candidates: { type: 'array', items: { type: 'object', properties: {
  target: { type: 'string', enum: ['opening', 'truth', 'rukn'] }, name: { type: 'string' }, statement: { type: 'string', description: 'for opening and truth: the statement that goes with the heading' },
  why_plain: { type: 'string' }, why_exact: { type: 'string' }, risks: { type: 'string' }, recommended: { type: 'boolean' },
}, required: ['target', 'name', 'why_plain', 'why_exact', 'risks', 'recommended'] } }, note: { type: 'string' } }, required: ['candidates'] }

phase('Propose')
const props = (await parallel(Object.keys(ANGLES).map(a => () => agent(`${BRIEF}\n\n${ANGLES[a]}\n\nReturn the JSON.`, { label: `name:${a}`, phase: 'Propose', schema: PROPOSAL })))).filter(Boolean)
const all = props.flatMap(p => p.candidates || [])
log(`propose: ${props.length}/4 namers, ${all.length} candidates`)

phase('Judge')
const JUDGEMENT = { type: 'object', properties: { verdicts: { type: 'array', items: { type: 'object', properties: {
  target: { type: 'string', enum: ['opening', 'truth', 'rukn'] }, best: { type: 'string' }, statement: { type: 'string' }, runner_up: { type: 'string' }, reason: { type: 'string' }, rejected: { type: 'string', description: 'the other candidates and in a few words why each loses' },
}, required: ['target', 'best', 'reason', 'rejected'] } } }, required: ['verdicts'] }
const judges = await parallel(['student', 'grammarian'].map(j => () => agent(`${BRIEF}

You are the judge, ${j === 'student' ? 'reading as the student the map is for: you weigh above all whether the heading tells you at once what the row sorts by, in words you know, while being exact' : 'reading as a grammarian of Arabic who also teaches in English: you weigh above all exactness and consistency with the glossary, then plainness'}. Here are the candidates four namers proposed, as JSON:

${JSON.stringify(all, null, 1)}

For each of the three targets choose the best candidate (you may also choose a wording of your own if every candidate fails, saying so), give the statement that goes with it, name the runner-up, and say in a few words why each other candidate loses. Return the JSON.`, { label: `judge:${j}`, phase: 'Judge', schema: JUDGEMENT })))
return { candidates: all, judges: judges.filter(Boolean) }