export const meta = {
  name: 'naming-panel-2',
  description: 'Three namers and two judges for two headings the user is still unhappy with: a noun phrase for the nominal/verbal row in the direction of the user\'s "Opening sentence structure", and a one-word mirror of "Affirmation" for the declarative/performative row, or the finding that none exists',
  phases: [{ title: 'Propose', detail: 'three namers, one angle each' }, { title: 'Judge', detail: 'two judges' }],
}

const MAP = args.map

const BRIEF = `This is a map of Arabic grammar for an English-speaking student of naḥw and ṣarf, built from the classical books and reviewed in a viewer. A classification row has a short English heading naming the criterion it sorts by, a statement ('Sentences by what they open with, the particles before it not counted: a noun, a verb, or an adverbial') and the kinds beneath. The user is not a linguist; they reject technical, metaphorical or logician's words in headings even when exact (today they rejected, in turn, 'Opening pillar', 'Opening term', 'Truth-aptness', 'Truth value'), and they like plain headings in their own style ('Types of words', 'How words act in a sentence', 'What prevents the visible sign'). They also want sibling headings to read in parallel where possible.

TARGET 1: the row nahw:481, Arabic الجملة الاسمية والفعلية (some books add الظرفية), under the group 'Structure of the sentence', beside its sister row 'Conditionality' (kinds: Conditional sentence, Non-conditional sentence). Its kinds: Nominal sentence, Verbal sentence, Adverbial sentence. The books' criterion: نوع صدرها, the type of the sentence's opening, where the opening means the first of the two essential elements (Ibn Hishām: المراد بصدر الجملة المسند أو المسند إليه فلا عبرة بما تقدم عليهما من الحروف), so a particle in front does not count: إنّ زيداً قائمٌ is nominal, هل قام زيدٌ verbal. Today the heading has been 'Opening pillar' (user: pillar is unintuitive), 'Opening term' (user: 'term' seems weird, the criterion is not "term"), and now 'What the sentence opens with'. The user's latest words: "Ok, why not 'Opening sentence structure' or something like that?" So they want a NOUN PHRASE, apparently in the direction of 'opening' plus 'structure' (the parent group is 'Structure of the sentence', and the kinds are sentence structures). Propose up to three noun-phrase headings in that direction, each with its statement, saying for each whether a student could misread it (for example 'Opening sentence structure' can be read as 'the structure of an opening sentence', the first sentence of a text), and mark the one you recommend. The particle caveat may live in the statement, not the heading.

TARGET 2: the row nahw:454, Arabic الخبر والإنشاء, under 'Meaning of the sentence', beside its sister row 'Affirmation' (kinds: Affirmative sentence, Negative sentence; Arabic الإثبات والنفي). Its kinds: Declarative sentence (الخبر), Performative sentence (الإنشاء). Criterion: whether the sentence can be true or false (ما يحتمل الصدق والكذب; 38149: ما يتصف قائلها بالصدق أو الكذب). Headings tried today: 'Capacity for truth or falsehood', 'Truth-aptness' (user: awkward), 'Truth value' (user: off), now 'Truth capacity' (the user's own floor: "even truth-capacity would be better"). The user's latest words: "As for truth capacity - now we're back to where we started. Does this mean that there's no mirror for its sibling node that works here too?" That is: is there no single property noun, in the form of 'Affirmation' or 'Conditionality', that names 'can be true or false' plainly and exactly? Candidates to weigh honestly, with their costs: Assertion (English grammar's word for what a declarative does; but 'Affirmation' is its near-synonym in everyday English, and Carter renders the SISTER pair موجب/غير موجب as assertive/non-assertive), Verifiability (plain, -ity form; but it says 'can be checked', stronger than 'can be true or false': a claim about the unseen past is truth-apt yet unverifiable), Factuality, Declarativeness, Truth-aptness, Statementhood, Propositionality, Informativeness, and any other you find in English grammars (Quirk, Huddleston and Pullum: 'declarative', 'assertion', 'truth value', 'polarity' for the sister). Also consider whether renaming the SISTER would free a word: in English linguistics the affirmative/negative distinction is 'Polarity'; if the sister were 'Polarity', would 'Assertion' then serve this row without collision, and would the user, who dislikes jargon, accept 'Polarity'? Give your honest finding: either a mirror word that is plain and exact, or the statement that none exists and the nearest two with their costs, and mark your recommendation (which may be to keep 'Truth capacity').

The map's binding English for Arabic terms is in ${MAP}/design/glossary.json ({"terms":[{"ar","en","note"}]}); grep it before proposing so that you do not propose a word already used for another notion (for example 'attachment' is taken by three notions). Return JSON.`

const ANGLES = {
  student: `Your angle: you are the student the map is for. You do not know the Arabic terms by heart. Which heading would make you understand at once what the row sorts by, with no gloss, and not mislead you? Say how you would misread each candidate, if you would.`,
  textbooks: `Your angle: the English-language grammars, of Arabic (Wright, Haywood and Nahmad, Ryding, Badawi–Carter–Gully, Carter) and of English (Quirk et al., Huddleston and Pullum). What words do they use for these two distinctions, and which of those is plain enough for a student?`,
  style: `Your angle: the house style of this map: a heading is a short noun phrase naming the criterion; sibling headings read in parallel ('Conditionality' beside target 1; 'Affirmation' beside target 2); one Arabic term, one English; a word used for one notion is not used for another (grep the glossary). Find the candidates that fit beside their sisters best.`,
}

const PROPOSAL = { type: 'object', properties: { candidates: { type: 'array', items: { type: 'object', properties: {
  target: { type: 'string', enum: ['opening', 'truth'] }, name: { type: 'string' }, statement: { type: 'string' },
  why_plain: { type: 'string' }, why_exact: { type: 'string' }, misreading: { type: 'string' }, recommended: { type: 'boolean' },
}, required: ['target', 'name', 'statement', 'why_plain', 'why_exact', 'misreading', 'recommended'] } },
  mirror_finding: { type: 'string', description: 'for target 2: whether a plain and exact one-word mirror of Affirmation exists, in two or three sentences' } }, required: ['candidates', 'mirror_finding'] }

phase('Propose')
const props = (await parallel(Object.keys(ANGLES).map(a => () => agent(`${BRIEF}\n\n${ANGLES[a]}`, { label: `name:${a}`, phase: 'Propose', schema: PROPOSAL })))).filter(Boolean)
const all = props.flatMap(p => p.candidates || [])
const findings = props.map(p => p.mirror_finding)
log(`propose: ${props.length}/3 namers, ${all.length} candidates`)

phase('Judge')
const JUDGEMENT = { type: 'object', properties: { verdicts: { type: 'array', items: { type: 'object', properties: {
  target: { type: 'string', enum: ['opening', 'truth'] }, best: { type: 'string' }, statement: { type: 'string' }, runner_up: { type: 'string' }, reason: { type: 'string' }, rejected: { type: 'string' },
}, required: ['target', 'best', 'statement', 'reason', 'rejected'] } }, mirror_verdict: { type: 'string', description: 'does a plain and exact one-word mirror of Affirmation exist for target 2? two or three sentences' } }, required: ['verdicts', 'mirror_verdict'] }
const judges = await parallel(['student', 'grammarian'].map(j => () => agent(`${BRIEF}

You are the judge, ${j === 'student' ? 'reading as the student the map is for: you weigh above all whether the heading tells you at once what the row sorts by, in words you know, while being exact' : 'reading as a grammarian of Arabic who teaches in English: you weigh above all exactness and consistency with the glossary, then plainness'}. The three namers proposed these candidates (JSON):

${JSON.stringify(all, null, 1)}

Their findings on whether a one-word mirror of 'Affirmation' exists for target 2:
${findings.map((f, i) => `(${i + 1}) ${f}`).join('\n')}

For each target choose the best candidate (or a wording of your own if every candidate fails, saying so), give its statement, name the runner-up, and say in a few words why each other candidate loses. Then give your own verdict on the mirror question. Return JSON.`, { label: `judge:${j}`, phase: 'Judge', schema: JUDGEMENT })))
return { candidates: all, findings, judges: judges.filter(Boolean) }