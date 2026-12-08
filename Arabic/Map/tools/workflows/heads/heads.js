export const meta = {
  name: 'criterion-headings',
  description: 'Rename every classification heading of the three spines so that it names the criterion of the division (not the kinds beneath it): two proposers, a judge, a student skeptic and one revision per unit, then one unifier over the whole set',
  phases: [
    { title: 'Propose', detail: 'a student-minded and a grammarian proposer per unit' },
    { title: 'Judge', detail: 'one heading per classification' },
    { title: 'Check', detail: 'a student skeptic per unit, then one revision' },
    { title: 'Unify', detail: 'one reader over all headings' },
  ],
}

const B = args.base

const RULE = `This is a map of Arabic grammar for an English-speaking student, built from the classical books. Each outline is a tree of two kinds of row: a KIND (a concept with its own page: 'Declinable word', 'Nominative', 'Verbal noun') and a CLASSIFICATION (the question by which the kinds beneath it are sorted; the viewer marks it 'classification'). The user has fixed how a classification is to be headed, and asked that the rule be applied universally:
1. The heading names the CRITERION of the division as a natural English noun phrase, so that the reader sees by what the kinds beneath are told apart, never what they are. Examples the user gave or approved: 'Word declinability' (المعرب والمبني, kinds: declinable word / indeclinable word), 'Word government' or 'Government role' (العامل والمعمول: governor / governed element / idle word), 'Types of inflected units' or 'Unit parsed' (المفرد والجملة: the single word / the sentence), 'Utterance meaningfulness' (المستعمل والمهمل), 'Inflection visibility' (موضع أثر الإعراب: overt / implied / positional), 'Grammatical gender', 'Definiteness', 'Visibility of short vowels', 'Causes of diptote status', 'Pronoun positions'.
2. Never a list of the kinds ('Declinable and indeclinable words', 'Overt, implied and positional inflection', 'The single word and the sentence'): that names the members, not the criterion, and reads as arbitrarily chosen. Never a bare 'Kinds of X' or 'Types of X' where X has another classification beside it (both must then say by what they sort). 'Kinds of X' is acceptable only for a lone classification whose criterion really is nothing more than the established list of kinds and no criterion word exists; prefer a criterion word whenever one is natural ('Pronoun positions' rather than 'Kinds of pronoun' when the kinds are positions).
3. Plain words a student understands, no formula: a noun phrase ('Inflection visibility') rather than a mechanical 'X by Y' ('Inflection by where it shows', which the user found opaque); 'X by Y' is fine where it reads naturally ('Pronouns by attachment'). About six words at most. The formal statement (e.g. 'Inflection by where its effect is placed: overt, implied, or positional') stays on the node's page; the heading need not repeat it, and a parenthesis naming the kinds may follow the criterion only where the criterion word alone would be opaque ('Full declension (triptote or diptote)'): use it sparingly.
4. Say what is classified only when the parent's name does not already say it: under the kind 'Declinable word', 'Declension type' suffices, while at the root 'Word declinability' names its subject. Sibling classifications under one kind must read as distinct criteria of one subject, each unique among its siblings.
5. The same criterion in two outlines takes the same heading; recurring criteria (by case, by position, by number, by gender, by definiteness, by origin, by form, by meaning, by governor) take the same wording everywhere.
6. The Arabic heading is the books' chapter name (a pair such as المعرب والمبني) and does not change. Only the English heading ('en') is decided here.
7. A lone classification (the only one under its kind) is shown in the viewer as a small caption above the kinds rather than as a row, so a terse criterion phrase reads best there; a classification that has siblings is a full row and must carry its subject if the siblings would otherwise be confusable.
Each unit file lists classifications in tree order with: id, outline, path from the root, Arabic and current English heading, the formal statement (question) and the criterion as stated, the parent kind (with its page), the sibling classifications under the same parent, the kinds beneath, and whether it is lone. Ids are exact strings and must be copied exactly.`

const PROPOSALS = { type: 'object', properties: { axes: { type: 'array', items: { type: 'object', properties: {
  id: { type: 'string' }, heading: { type: 'string' }, alt: { type: 'string', description: 'a second option, or empty' }, why: { type: 'string' },
}, required: ['id', 'heading', 'why'] } } }, required: ['axes'] }
const JUDGED = { type: 'object', properties: { axes: { type: 'array', items: { type: 'object', properties: {
  id: { type: 'string' }, heading: { type: 'string' }, why: { type: 'string' },
}, required: ['id', 'heading', 'why'] } } }, required: ['axes'] }
const VERDICTS = { type: 'object', properties: { axes: { type: 'array', items: { type: 'object', properties: {
  id: { type: 'string' }, ok: { type: 'boolean' }, reason: { type: 'string' }, better: { type: 'string', description: 'the heading the skeptic would use instead, when not ok' },
}, required: ['id', 'ok', 'reason'] } } }, required: ['axes'] }
const UNIFY = { type: 'object', properties: { changes: { type: 'array', items: { type: 'object', properties: {
  id: { type: 'string' }, heading: { type: 'string' }, why: { type: 'string' },
}, required: ['id', 'heading', 'why'] } }, note: { type: 'string' } }, required: ['changes'] }

const units = []
for (let i = 1; i <= args.n; i++) units.push(`h-${String(i).padStart(3, '0')}`)

const res = await pipeline(
  units,
  async u => {
    const [a, b] = await parallel([
      () => agent(`${RULE}

You are the student-minded proposer: a reader taught Arabic grammar in English who wants, at a glance, to know by what the rows beneath a classification are sorted. Read ${B}/units/${u}.json (Read tool). For EVERY classification in it, propose the heading under the rules (and one alternative when two readings are equally good). Write the JSON to ${B}/units/${u}.propA.json (Write tool) and return it.`, { label: `propose-student:${u}`, phase: 'Propose', schema: PROPOSALS }),
      () => agent(`${RULE}

You are the grammarian proposer: you know the Arabic doctrine behind each division and the English terms of Wright, Haywood and Nahmad, Ryding and Badawi–Carter–Gully, and you want the criterion named exactly (the right word for what the Arabic division sorts by). Read ${B}/units/${u}.json (Read tool). For EVERY classification in it, propose the heading under the rules (and one alternative when two readings are equally good). Write the JSON to ${B}/units/${u}.propB.json (Write tool) and return it.`, { label: `propose-grammarian:${u}`, phase: 'Propose', schema: PROPOSALS }),
    ])
    if (!a && !b) throw new Error(`${u}: no proposals`)
    return agent(`${RULE}

You are the judge. Read ${B}/units/${u}.json and the two proposals ${B}/units/${u}.propA.json (student-minded) and ${B}/units/${u}.propB.json (grammarian) (Read tool). For EVERY classification decide one heading: choose or edit so that it names the criterion in plain words, is unique among its siblings, says its subject only when the parent does not, and keeps recurring criteria in the same wording across the unit. Keep the current heading only when it already satisfies the rules. Write the JSON to ${B}/units/${u}.judge.json (Write tool) and return it.`, { label: `judge:${u}`, phase: 'Judge', schema: JUDGED })
  },
  async (j, u) => {
    if (!j) throw new Error(`${u}: no judgment`)
    const v = await agent(`${RULE}

You are the student skeptic: a reader who knows no Arabic grammar beyond an English-language course and who will see each heading as a row (or caption) with the kinds beneath it. Read ${B}/units/${u}.json and the judged headings ${B}/units/${u}.judge.json (Read tool). For EVERY heading say whether it is ok: it tells you by what the kinds beneath are sorted (not merely what they are), you would know what to expect beneath it, it is not a list of the kinds, not a bare 'Kinds of X' beside another classification of the same subject, not opaque, not longer than it needs to be, and unique among its siblings. When not ok, give the heading you would use. Write the JSON to ${B}/units/${u}.check.json (Write tool) and return it.`, { label: `check:${u}`, phase: 'Check', schema: VERDICTS })
    const bad = (v && v.axes || []).filter(x => !x.ok)
    if (!bad.length) return { unit: u, judged: j, revised: 0 }
    const r = await agent(`${RULE}

You are the judge again, revising. Read ${B}/units/${u}.json, your headings ${B}/units/${u}.judge.json and the student skeptic's objections ${B}/units/${u}.check.json (Read tool). For each objected heading, accept the objection where it is right under the rules (take the skeptic's heading or write a better one) and keep yours where the objection is wrong, saying why. Return the full set of headings for the unit (every classification, revised or not). Write the JSON to ${B}/units/${u}.final.json (Write tool) and return it.`, { label: `revise:${u}`, phase: 'Check', schema: JUDGED })
    return { unit: u, judged: r || j, revised: bad.length }
  },
)
const done = res.filter(Boolean)
log(`${done.length}/${units.length} units judged; ${done.reduce((s, x) => s + x.revised, 0)} headings revised after the skeptic`)

phase('Unify')
const uni = await agent(`${RULE}

You are the unifier, reading the whole set at once. The judged heading of every classification is in ${B}/units/h-NNN.final.json where that file exists, else ${B}/units/h-NNN.judge.json (${units.length} units; Read them all), and ${B}/headings.tsv lists every classification with its outline, parent, current heading, formal statement and kinds. Find and fix only cross-unit inconsistencies: the same criterion worded two ways in two places (by case / by its case / case taken), the same Arabic classification in two outlines with two headings, sibling classifications that no longer read as parallel, a heading that duplicates another heading under the same parent, and any heading that still lists its kinds or is a bare 'Kinds of X' beside a sibling classification. Return only the headings you change, each with its id and reason. Write the JSON to ${B}/unify.json (Write tool) and return it.`, { label: 'unify', phase: 'Unify', schema: UNIFY })
return { units: done.length, failed: units.filter((u, i) => !res[i]), revised: done.reduce((s, x) => s + x.revised, 0), unified: uni ? (uni.changes || []).length : -1 }
