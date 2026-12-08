export const meta = {
  name: 'precision-sweep',
  description: 'Replace the everyday words that do not name the grammatical notion exactly in every classification heading, statement, criterion, kind name and guide step: a proposer, a skeptic and one revision per unit, then one unifier',
  phases: [
    { title: 'Sweep', detail: 'per unit of six classifications (or one guide): proposer, skeptic, revision' },
    { title: 'Unify', detail: 'one reader over every change' },
  ],
}

const B = args.base

const RULE = `This is a map of Arabic grammar for an English-speaking student, built from the classical books. Each outline is a tree of KINDS (concepts) and CLASSIFICATIONS: a node classified in one way holds its kinds directly beneath it and its card says 'Its kinds, sorted by: <division>'; a node classified in several ways has a row for each way, headed by a short noun phrase, with the kinds beneath. Every row and kind has an English name, and a classification has an English statement ('question_en': 'Sentences by their opening pillar: a noun, a verb, or an adverbial') and criterion ('criterion_en': 'by the part of speech of the first of its two pillars, the particles before it not counted …').

The user's complaint, in their words: "In general, 'show' how you use it seems to be vague - like with 'What keeps the sign from showing' for example. Why not 'visibility', or a conjugation of 'explicit' or something like that? Same with 'keep' - why not 'prevent'? Like the words you use are not as precise as they could be." And: "'How to find a word's place in the sentence' is also badly translated - what does 'place' mean? It's too vague." The user applies such principles universally. Your task is that universal application: in the English names, statements and criteria of this unit, find every everyday word that stands where an exact word exists, and replace it with the exact word, changing nothing else.

What the user decided today, the standard to match (these names are FIXED; never change them, and name the same notion the same way): 'What keeps the sign from showing' → 'What prevents the overt sign'; 'Sentence role' → 'Role in building the sentence'; 'How to find a word's place in the sentence' → 'How to find each word's role in the sentence'; 'Syntactic position' → 'Inflectional position' (محل من الإعراب); 'Case and mood' → 'Inflectional state' (رفع، نصب، جر، جزم); 'Capacity for truth or falsehood' → 'Truth-aptness'; 'Phrase (incomplete compound)' → 'Fragment (incomplete compound)' ('phrase' stays only in 'prepositional phrase'; شبه الجملة is 'quasi-sentence'); 'Part of speech' as a row heading → 'Types of declinable words', 'Types of words' (but 'part of speech' stays as a sort key in a card and inside statements); 'The word in the sentence' → 'How words act in a sentence'; 'Word outside government' → 'Governless word'; 'Sentence opening' → 'Opening pillar'. Also fixed, the user's own earlier names: 'Meaningful utterance', 'Meaningless utterance', 'Single word', 'Compound', 'Sentence (complete compound)', 'Units of inflection', 'Kinds of inflection', 'Inflection visibility', 'Overt inflection', 'Implied inflection', 'Positional inflection', 'How much of the inflection is implied', 'Signs of inflection', 'Affirmation', 'Conditionality', 'Structure of the sentence', 'Meaning of the sentence', 'Agreement features of the noun', 'The verb by its tense forms', the guide titles, and every step name that begins 'Step N:' keeps that prefix.

The test for a word: does a student learn the exact grammatical notion from it, or only a gesture at it? Words that usually fail it, with the exact words they stand for: 'show / shows / showing / shown' (the sign is overt, visible, appears; a word carries or bears a sign; a meaning is signified; a form marks); 'keep / kept' (retain, remain, preserve, stay); 'place' when it means a position or a role (position, role, function; 'in the position of'), though 'adverb of place', 'noun of time or place' and 'place-adverb' are exact (ظرف المكان, اسم المكان) and stay; 'find' (identify, determine, locate); 'get / gets' (receive, take, obtain); 'thing / things / something' (name it: the word, the element, the meaning, the notion); 'what it is' (say what is asked: 'which word', 'which particle'); 'way / ways' (manner, form, means, respect); 'put' (set, assign); 'go / goes' (pass, enter, become); 'happen / happens' (occur; or the exact process: elision, assimilation, substitution); 'like' used for 'such as'; 'bit', 'part' when a technical term exists (radical, affix, ending, pillar, element); 'one' as a vague noun. 'Make / made' stays in the standard phrases 'made definite', 'made accusative', 'made nominative', 'made jussive', 'made subjunctive' (التعريف، النصب…), and goes only where a precise verb exists and is better. Judge every other word by the same test. Standard grammatical terms (noun, verb, particle, nominative, annexation, predicate, doer, subject, follower, abrogator, pattern, radical, augmentation, assimilation, nunation, diptote…) and the transliterations are exact and stay.

Form: the smallest change that makes the word exact (swap the word, keep the rest); a kind name stays singular, parallel to its siblings and about six words; a heading stays a natural noun phrase; a statement stays a sentence of the same shape; the same Arabic kind is named alike in every outline; nothing is renamed that is already exact, and a fancier synonym for an exact word is not a change but churn. Accuracy before everything: never write a word a grammarian would call wrong. Only English fields change ('en', 'division_en', 'question_en', 'criterion_en'; for a guide, the step names 'en'); the Arabic and the pages do not. Ids are exact strings; copy them exactly.`

const CHANGES = { type: 'object', properties: { changes: { type: 'array', items: { type: 'object', properties: {
  id: { type: 'string' }, field: { type: 'string', enum: ['en', 'division_en', 'question_en', 'criterion_en'] },
  old: { type: 'string' }, new: { type: 'string' }, why: { type: 'string' },
}, required: ['id', 'field', 'old', 'new', 'why'] } }, note: { type: 'string', description: 'what was read and left as it is, in a sentence' } }, required: ['changes'] }
const CHECK = { type: 'object', properties: { verdicts: { type: 'array', items: { type: 'object', properties: {
  id: { type: 'string' }, field: { type: 'string' }, ok: { type: 'boolean' }, reason: { type: 'string' }, better: { type: 'string', description: 'the wording the skeptic would use instead, when not ok and a change is still needed; empty to keep the current wording' },
}, required: ['id', 'field', 'ok', 'reason'] } }, missed: { type: 'array', items: { type: 'object', properties: {
  id: { type: 'string' }, field: { type: 'string' }, old: { type: 'string' }, new: { type: 'string' }, why: { type: 'string' },
}, required: ['id', 'field', 'old', 'new', 'why'] }, description: 'vague words the proposer left that fail the test' } }, required: ['verdicts', 'missed'] }

const units = []
for (let i = 1; i <= args.n; i++) units.push(`p-${String(i).padStart(3, '0')}`)
for (let i = 1; i <= args.ng; i++) units.push(`p-guide-${i}`)

const res = await pipeline(
  units,
  u => agent(`${RULE}

You are the proposer: a grammarian who writes plain, exact English for students. Read ${B}/units/${u}.json (Read tool). For every classification (or every step of the guide) read the English names, statement and criterion, apply the test to each word, and list every change with the exact field, the old text in full, the new text in full and the reason. Write the JSON to ${B}/units/${u}.prop.json (Write tool) and return it.`, { label: `propose:${u}`, phase: 'Sweep', schema: CHANGES }),
  async (p, u) => {
    if (!p) throw new Error(`${u}: no proposal`)
    const v = await agent(`${RULE}

You are the skeptic. Read ${B}/units/${u}.json and the proposal ${B}/units/${u}.prop.json (Read tool). For every proposed change say whether it is ok: the new word is exact and what the books mean; no standard term and no fixed name is replaced; the siblings still read in parallel; the change is the smallest that works; it is not a fancier synonym for a word that was already exact. Default to not ok when uncertain, since a wrong change costs more than a missed one. Then read the unit again for vague words the proposer missed (apply the same test) and list them under 'missed'. Write the JSON to ${B}/units/${u}.check.json (Write tool) and return it.`, { label: `check:${u}`, phase: 'Sweep', schema: CHECK })
    const bad = (v && v.verdicts || []).filter(x => !x.ok), missed = (v && v.missed) || []
    if (!bad.length && !missed.length) return { unit: u, final: p, revised: 0, changes: (p.changes || []).length }
    const r = await agent(`${RULE}

You are the proposer again, revising. Read ${B}/units/${u}.json, your proposal ${B}/units/${u}.prop.json and the skeptic's file ${B}/units/${u}.check.json (Read tool). Drop or amend each change the skeptic rightly refused (take the skeptic's wording where it is better), keep a change where the objection is wrong and say why, and add the missed words where the skeptic is right under the test. Return the full list of changes for the unit, final. Write the JSON to ${B}/units/${u}.final.json (Write tool) and return it.`, { label: `revise:${u}`, phase: 'Sweep', schema: CHANGES })
    const f = r || p
    return { unit: u, final: f, revised: 1, changes: (f.changes || []).length }
  },
)
const done = res.filter(Boolean)
log(`sweep: ${done.length}/${units.length} units, ${done.reduce((s, x) => s + x.changes, 0)} changes, ${done.filter(x => x.revised).length} revised`)

phase('Unify')
const uni = await agent(`${RULE}

You are the unifier, reading every change at once. The decided changes of each unit are in ${B}/units/<unit>.final.json where that file exists, else ${B}/units/<unit>.prop.json (units p-001 … p-${String(args.n).padStart(3, '0')} and p-guide-1 … p-guide-${args.ng}; Read them all), and ${B}/classifications.tsv lists every classification with its heading and its kinds' names before the sweep. Find and fix only cross-unit inconsistencies: the same vague word replaced two ways for one sense ('show' → 'overt' here and 'visible' there for the same notion), the same Arabic kind now named two ways in two outlines, a new name that duplicates another name in the same outline, a change that breaks the parallel between sibling kinds split across units, and any change into a word a grammarian would call wrong. Return only the changes you make, each with its id, field, the final new text and the reason. Write the JSON to ${B}/unify.json (Write tool) and return it.`, { label: 'unify', phase: 'Unify', schema: CHANGES })
return { units: done.length, failed: units.filter((u, i) => !res[i]), changes: done.reduce((s, x) => s + x.changes, 0), revised: done.filter(x => x.revised).length, unified: uni ? (uni.changes || []).length : -1 }
