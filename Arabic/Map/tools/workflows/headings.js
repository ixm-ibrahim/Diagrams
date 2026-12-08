export const meta = {
  name: 'classification-headings',
  description: 'Rename classification headings that merely list their kinds into subject + criterion form; one namer and one skeptic per unit of 40',
  phases: [
    { title: 'Name', detail: 'one namer per unit of 40 classifications' },
    { title: 'Verify', detail: 'one skeptic per unit, writes the result' },
  ],
}

const BASE = args.base
const RULE = `RULE for the English heading of a classification node (the Arabic heading is the books' own phrasing and is not changed). The heading names the subject that is classified and the criterion it is classified by, so that the reader learns how the tree cuts; it never merely lists the kinds. Two forms:
(a) "<Subject> by <criterion>": Utterances by meaningfulness (المستعمل والمهمل), Nouns by definiteness, Verbs by transitivity, Pronouns by attachment, Plurals by number (paucity or multitude), Inflection by kind, Annexation by its effect (semantic or formal), Emphasis by its means (formal or semantic).
(b) "<Criterion noun> of <subject>" where English says it that way: Causes of indeclinability, Signs of the nominative, Meanings of the prepositions, Positions of the accusative, Conditions of the agent.
A heading that lists the kinds ("Meaningful and meaningless utterances", "Sound and weak verbs", "Attached and detached pronouns", "True and appended") is replaced by form (a) or (b). The one exception: a pair that is itself the established English name of the topic in English grammars of Arabic, with no criterion word that reads naturally (Triptotes and diptotes; Parts of speech; Radicals and augments). When in doubt, prefer the criterion form.
The subject word is the plural generic (Nouns, Verbs, Adverbs, Pronouns, Plurals, Sentences) or the mass noun (Inflection, Annexation, Emphasis, Negation); it must be the thing the parent node is, or the thing the question_en names. Where a node has sibling classifications of the same subject, every one of them carries that same subject word (Inflection by kind / Inflection by where it shows). Where the parent kind already names the subject and the classification is its only one, the subject is still named (the heading is read on its own in search results).
The criterion word must truly separate the kinds beneath (read question_en, criterion_en and the kinds). Sentence case; at most five words; no parentheses; standard English grammatical terms as in the rest of the outline (declinability, transitivity, definiteness, gender, number, soundness, augmentation, conjugation, attachment, position, kind, meaning, cause, sign, form, origin). A heading that already follows the rule is kept unchanged (changed=false).`

const SCHEMA = {
  type: 'object',
  properties: {
    names: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, en: { type: 'string' }, changed: { type: 'boolean' }, reason: { type: 'string' } }, required: ['id', 'en', 'changed'] } },
    notes: { type: 'string' },
  },
  required: ['names'],
}

const units = []
for (let i = 1; i <= args.n; i++) units.push(`u-${String(i).padStart(3, '0')}`)
const res = await pipeline(
  units,
  u => agent(
    `${RULE}\n\nRead the unit file ${BASE}\\units\\${u}.json (Read tool): forty classification nodes of the outlines, each with its id, Arabic heading, current English heading, its formal statement (question_en), its criterion, its parent, its sibling classifications and the kinds beneath it. Apply the rule to every node and return every id with its English heading, changed=true and a one-line reason where you changed it.`,
    { label: `name:${u}`, phase: 'Name', schema: SCHEMA }),
  (v, u) => v && agent(
    `${RULE}\n\nThe unit file is ${BASE}\\units\\${u}.json (read it). A namer proposed these headings:\n${JSON.stringify(v.names)}\n\nCheck each adversarially: does it still merely list the kinds; does the subject word name what is actually classified (compare the parent and question_en); does the criterion word truly separate the kinds beneath; is the exception (established topic name) claimed only where English grammars really use that pair; are sibling classifications of one subject given the same subject word; more than five words, parentheses, title case, a non-standard term. Correct what fails, keep the rest. Then write the final list as JSON to ${BASE}\\units\\${u}.out.json in the form {"unit": "${u}", "names": [...]} (Write tool, UTF-8) and return it, with changed=true and a reason wherever the heading differs from the current English in the unit file.`,
    { label: `verify:${u}`, phase: 'Verify', schema: SCHEMA }),
  (v, u) => v ? { unit: u, n: v.names.length, changed: v.names.filter(x => x.changed).length } : { unit: u, failed: true },
)
const failed = res.filter(r => !r || r.failed)
log(`${res.length - failed.length} units done, ${failed.length} failed; ${res.filter(Boolean).reduce((n, r) => n + (r.changed || 0), 0)} headings changed`)
return { units: res.length, failed: failed.map(r => r && r.unit), changed: res.filter(Boolean).reduce((n, r) => n + (r.changed || 0), 0) }
