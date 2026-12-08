export const meta = {
  name: 'truth-capacity-debate',
  description: 'A case for and a case against the heading "Truth capacity", each by an independent advocate, then a judge who says what wins',
  phases: [{ title: 'Cases', detail: 'advocate for, advocate against' }, { title: 'Verdict', detail: 'one judge' }],
}

const MAP = args.map

const BRIEF = `This is a map of Arabic grammar for an English-speaking student of naḥw and ṣarf (not a linguist), built from the classical books and reviewed in a viewer. A classification row has a short English heading naming the criterion it sorts by, a statement and the kinds beneath. The user rejects technical, metaphorical or logician's words in headings even when exact, and likes plain headings; they also like sibling headings to read in parallel.

THE ROW: nahw:454, Arabic الخبر والإنشاء, under the group 'Meaning of the sentence', beside its sister row 'Affirmation' (Arabic الإثبات والنفي; kinds: Affirmative sentence, Negative sentence; statement 'Sentences by whether they affirm or contain a negation, a prohibition or a question'). Its kinds: Declarative sentence (الخبر), Performative sentence (الإنشاء). Its statement: 'Sentences by whether they can be true or false'. Its criterion: 'by whether the sentence can be true or false, its speaker called truthful or lying (38149: ما يتصف قائلها بالصدق أو الكذب): the declarative sentence can, the performative cannot'. The books define الخبر as ما يحتمل الصدق والكذب لذاته and الإنشاء as ما لا يحتمل الصدق والكذب; the performatives include the request kinds (command, prohibition, question, wish, hope, offer, vocative) and the non-request kinds (wonder, praise and blame, oath, the contract formulas بعتُ وقبلتُ).

THE HISTORY (every rejected name is closed; do not re-propose it): 'Capacity for truth or falsehood' (the first name), 'Truth-aptness' (user: awkward), 'Truth value' (user: off), 'Illocution' and 'Speech act' (the user looked them up; set aside because every sentence performs an illocutionary act), 'Truth claim' and 'Assertion' (set aside: they name the speaker's act, and in Quirk et al. and in Carter 'assertive / non-assertive' is the sister row's cut, affirmative against negated, questioned and conditioned), 'Verifiability' (says 'can be checked'; a report of the unseen is declarative yet unverifiable), 'Factuality' (says 'true'; a lie is still declarative), 'Statement' (names the declarative kind, and is this map's own word for a row's description line), 'Declarativeness', 'Propositionality', 'Statementhood' (coinages). The current heading is 'Truth capacity', the user's own earlier suggestion ("even truth-capacity would be better"), and a panel of five found no plain and exact one-word mirror of 'Affirmation' exists, because Arabic itself has a property noun for the sister's cut (الإيجاب) but heads this pair by its kinds and states its criterion as a phrase (احتمال الصدق والكذب).

THE USER NOW SAYS: "for 'Truth capacity', 'Capacity' kind of sounds off... is that just me? make a case for and against it and see what wins."

The map's binding English for Arabic terms is in ${MAP}/design/glossary.json ({"terms":[{"ar","en","note"}]}); grep it before proposing any word, so that you do not propose one already used for another notion. Headings in this map that may guide the shape: 'Affirmation', 'Conditionality', 'Inflection visibility', 'Inflectional state', 'Type of sentence opening', 'What prevents the visible sign', 'How words act in a sentence', 'Types of words'.`

const CASE = { type: 'object', properties: { heading: { type: 'string' }, statement: { type: 'string' }, case: { type: 'string', description: 'the argument, in plain prose, at most 350 words' }, is_capacity_off: { type: 'string', description: 'honest answer to the user: does "capacity" sound off to a native ear here, and why' } }, required: ['heading', 'statement', 'case', 'is_capacity_off'] }

phase('Cases')
const [pro, con] = await parallel([
  () => agent(`${BRIEF}

You are the ADVOCATE FOR 'Truth capacity'. Make the strongest honest case for keeping it: its exactness to the books' احتمال, its plainness, how it sits beside 'Affirmation', what every rival loses, and how the statement guards its weak points. Say honestly whether 'capacity' sounds off to a native English ear here and why it is still the best. Return the JSON with heading 'Truth capacity'.`, { label: 'for', phase: 'Cases', schema: CASE }),
  () => agent(`${BRIEF}

You are the ADVOCATE AGAINST 'Truth capacity'. Make the strongest honest case that 'capacity' is the wrong word here (what 'capacity' means to a native ear: a container's volume, an ability or role, 'in my capacity as'; what the collocation 'truth capacity' suggests; whether a student would read it right at sight), and then propose the ONE replacement heading you would fight for, not on the closed list, with its statement, and argue that it beats 'Truth capacity' for this student: plain at sight, exact to the books (can be true or false; the contract formulas and the request kinds all performative), no collision with the glossary or the sister row, and as parallel to 'Affirmation' as English allows (a two-or-three-word noun phrase, or a question-form heading like 'What prevents the visible sign' if that is better). Return the JSON with your replacement as the heading.`, { label: 'against', phase: 'Cases', schema: CASE }),
])

phase('Verdict')
const VERDICT = { type: 'object', properties: { winner: { type: 'string' }, statement: { type: 'string' }, reasoning: { type: 'string', description: 'plain prose for the user, at most 300 words: the two cases weighed, what wins and why' }, is_capacity_off: { type: 'string' }, margin: { type: 'string', enum: ['clear', 'narrow'] } }, required: ['winner', 'statement', 'reasoning', 'is_capacity_off', 'margin'] }
const judge = await agent(`${BRIEF}

You are the JUDGE. Two advocates have argued. Weigh them as the student the map is for would (does the heading tell me at sight what the row sorts by, in words I know, without misleading me?) and as a grammarian would (is it exact to the books; does it collide with any other name in the glossary or with the sister row?). Decide what wins, say by what margin, and answer the user's question whether 'capacity' sounds off.

CASE FOR (heading '${pro ? pro.heading : 'Truth capacity'}'):
${pro ? pro.case : '(the advocate for returned nothing)'}
Its statement: ${pro ? pro.statement : ''}
On 'capacity': ${pro ? pro.is_capacity_off : ''}

CASE AGAINST, proposing '${con ? con.heading : '(none)'}':
${con ? con.case : '(the advocate against returned nothing)'}
Its statement: ${con ? con.statement : ''}
On 'capacity': ${con ? con.is_capacity_off : ''}

Return the JSON.`, { label: 'judge', phase: 'Verdict', schema: VERDICT })
return { pro, con, judge }