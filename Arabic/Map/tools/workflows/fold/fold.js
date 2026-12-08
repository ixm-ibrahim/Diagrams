export const meta = {
  name: 'fold-review',
  description: 'After folding every lone classification into its node: (1) rename the kinds beneath each folded division so that the criterion shows from their names alone, with a skeptic and a unifier; (2) for every node classified three or more ways, decide whether its classifications group by what they classify',
  phases: [
    { title: 'Kinds', detail: 'per unit of 14 divisions: a proposer, a student skeptic, one revision' },
    { title: 'Groups', detail: 'per node: two proposers, a judge, a skeptic, one revision' },
    { title: 'Unify', detail: 'one reader over all renamed kinds' },
  ],
}

const B = args.base

const RULE_D = `This is a map of Arabic grammar for an English-speaking student, built from the classical books. Each outline is a tree. The user's structure: a node is classified by ONE criterion into its KINDS, which sit directly beneath it (the node is the classification, and its criterion is stated in its card); only when a node is classified in two or more ways does each way get a CLASSIFICATION row of its own (a brown row naming its criterion) with its kinds beneath it. Until today every classification was a row headed by its criterion ('Composition', 'Completeness of sense'); the lone ones have now been folded into the node above, so the reader sees, for example, 'Meaningful utterance' with 'Word' and 'Compound' directly beneath it and no row saying 'Composition' in between. The user's rule for this case: the criterion must now be visible from the kind names themselves, "so that the composition part is embedded in the titles": 'Single word' and 'Compound' rather than 'Word' and 'Compound'. Your task: for each division in the unit, judge whether a student reading the node's name and its kinds' names alone can tell by what the kinds are told apart, and where they cannot, rename the kinds so that they can.

Rules for kind names:
1. A kind is named by how it is a member of the criterion, and sibling kinds read in parallel so that together they reveal the criterion: 'Declinable word' / 'Indeclinable word' (declinability), 'Overt inflection' / 'Implied inflection' / 'Positional inflection' (visibility), 'Single word' / 'Compound' (composition), 'Meaningful utterance' / 'Meaningless utterance', 'Heavy nūn' / 'Light nūn'.
2. Keep the standard English term of the Arabic (the map's glossary follows Wright, Haywood and Nahmad, Ryding, Carter) as the head of the name; where the standard term alone does not show the criterion, add the criterion as a short qualifier or parenthesis rather than replacing the term: 'Sentence (complete compound)' / 'Phrase (incomplete compound)', not 'Complete sentence' / 'Incomplete sentence', since a phrase is not a sentence. Accuracy before symmetry: never rename a term into something a grammarian would call wrong.
3. Singular, as every kind in the map ('Noun', not 'Nouns'); about six words at most; unique within the outline; the same Arabic kind named the same way in every outline (the unit lists a twin node in another outline where the same division stands there: name both alike).
4. Where the names already show the criterion (Noun / Verb / Particle; Nominative / Accusative / Genitive / Jussive; Perfect verb / Imperfect verb / Imperative verb; Triptote / Diptote under full declension; Form IV / Form II / Form III under the pattern), change nothing and say 'keep'. Change only where a student would otherwise not see what sorts the kinds, or where a name is opaque, out of step with its siblings, or carries a word that only made sense beside the old classification row (the former 'Words with all three vowels implied' beneath 'Implied inflection').
5. The node's own name does not change here (it is itself a kind of its parent); only the names of the kinds beneath it. The Arabic does not change.
6. The division's former heading, statement and criterion (in the unit) are what the names must make visible; read them before judging. A page excerpt is given for each kind so that the name stays true to what the page covers.
Each unit lists divisions with: the node (id, names, page), the node above it, the division (former heading, statement, criterion), the kinds (id, names, page excerpt), twins in other outlines, and, where the user suggested names, the suggestion (weigh it; accuracy wins, and explain if it is not taken). Ids are exact strings; copy them exactly.`

const RULE_G = `This is a map of Arabic grammar for an English-speaking student, built from the classical books. Each outline is a tree of KINDS (concepts with a page) and CLASSIFICATIONS (brown rows, each headed by the criterion that sorts the kinds beneath it). A node classified in one way holds its kinds directly; a node classified in several ways holds one classification row per way. The user's rule for the second case: the classifications themselves are to be arranged by what they classify, not left as a flat list: "classifications of classifications, based on some classification criterion". The user's own example, now in the map: the inflection root had three classifications in a row (the unit parsed; case and mood; visibility); two of them classify the inflection itself and one classifies the unit that carries it, so the root now reads 'Units of inflection' beside 'Kinds of inflection', and under the latter 'Case and mood' and 'Inflection visibility'. Your task, for ONE node classified in three or more ways: decide whether its classifications fall into groups by what aspect of the node they classify (its form / its meaning / its use; the word in itself / the word in the sentence; the thing / its carrier; what it is / what it does), as the books themselves sometimes arrange them (الاسم باعتبار لفظه وباعتبار معناه), or whether they are best left flat.

Rules:
1. A group is itself a classification (a brown row) whose members are classifications. It is headed, like every classification, by a natural noun phrase that says what its members have in common ('Kinds of inflection' for the classifications of the inflection itself; 'The word in itself' / 'The word in the sentence'; 'Form of the noun' / 'Meaning of the noun'); its Arabic heading is the books' phrase where one exists (أقسام الإعراب), else a plain Arabic phrase. Its statement ('question') says what the group holds, and its criterion says what its members share.
2. Grouping adds a level, so it must pay for itself: either at least two groups each holding two or more classifications, or one group of two or more beside at least one classification left ungrouped. Never a group of one, and never a single group holding everything (that is the flat list under another name). Every classification goes into exactly one group or stays ungrouped. The grouping criterion must be stateable in a short phrase and self-evidently true of each member; when it is debatable, or when the student gains nothing, leave the node flat and say why: a flat list of three or four distinct criteria is often right.
3. The order of groups, and of the classifications inside them, follows the books' order where there is one; else form before meaning, and the primary classification first.
4. A dependence between classifications (one classification only applies to one kind of another, and so belongs beneath that kind) is not a grouping: report it under 'dependencies' and leave the structure alone; the user decides such moves.
5. The classifications' own headings and kinds do not change here.
The unit holds the node (names, page), the node above it, and its classifications (id, headings, statement, criterion, books, kinds). Ids are exact strings; copy them exactly.`

const DIV = { type: 'object', properties: { divisions: { type: 'array', items: { type: 'object', properties: {
  id: { type: 'string', description: 'the node id' },
  decision: { type: 'string', enum: ['keep', 'rename'] },
  kinds: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, en: { type: 'string', description: 'the kind name to use (the current one when unchanged)' }, changed: { type: 'boolean' } }, required: ['id', 'en', 'changed'] } },
  why: { type: 'string' },
}, required: ['id', 'decision', 'kinds', 'why'] } } }, required: ['divisions'] }
const DIV_CHECK = { type: 'object', properties: { divisions: { type: 'array', items: { type: 'object', properties: {
  id: { type: 'string' }, ok: { type: 'boolean' }, reason: { type: 'string' },
  better: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, en: { type: 'string' } }, required: ['id', 'en'] }, description: 'the kind names the skeptic would use instead, when not ok' },
}, required: ['id', 'ok', 'reason'] } } }, required: ['divisions'] }
const UNIFY = { type: 'object', properties: { changes: { type: 'array', items: { type: 'object', properties: {
  id: { type: 'string', description: 'the kind id' }, en: { type: 'string' }, why: { type: 'string' },
}, required: ['id', 'en', 'why'] } }, note: { type: 'string' } }, required: ['changes'] }

const LAYOUT_ITEM = { type: 'object', properties: {
  kind: { type: 'string', enum: ['group', 'single'] },
  id: { type: 'string', description: 'for a single: the classification id left ungrouped' },
  heading_en: { type: 'string' }, heading_ar: { type: 'string' }, question_en: { type: 'string' }, criterion_en: { type: 'string' }, criterion_ar: { type: 'string' },
  members: { type: 'array', items: { type: 'string' }, description: 'for a group: the classification ids it holds, in order' },
  why: { type: 'string' },
}, required: ['kind'] }
const GROUP = { type: 'object', properties: {
  id: { type: 'string' }, decision: { type: 'string', enum: ['flat', 'group'] },
  layout: { type: 'array', items: LAYOUT_ITEM, description: 'the node\'s classifications in display order, grouped or single; empty when flat' },
  dependencies: { type: 'array', items: { type: 'object', properties: { classification: { type: 'string' }, depends_on: { type: 'string' }, note: { type: 'string' } }, required: ['classification', 'depends_on', 'note'] } },
  why: { type: 'string' },
}, required: ['id', 'decision', 'layout', 'dependencies', 'why'] }
const GROUP_CHECK = { type: 'object', properties: { id: { type: 'string' }, ok: { type: 'boolean' }, reason: { type: 'string' }, better: { type: 'string', description: 'what the skeptic would do instead, in words' } }, required: ['id', 'ok', 'reason'] }

const dunits = [], gunits = []
for (let i = 1; i <= args.nd; i++) dunits.push(`d-${String(i).padStart(3, '0')}`)
for (let i = 1; i <= args.ng; i++) gunits.push(`g-${String(i).padStart(3, '0')}`)

const divisions = pipeline(
  dunits,
  u => agent(`${RULE_D}

You are the proposer: a grammarian who reads with a student's eye. Read ${B}/units/${u}.json (Read tool). For EVERY division in it decide 'keep' or 'rename', and give the full list of its kinds with the name each should carry (changed or not). Write the JSON to ${B}/units/${u}.prop.json (Write tool) and return it.`, { label: `propose:${u}`, phase: 'Kinds', schema: DIV }),
  async (p, u) => {
    if (!p) throw new Error(`${u}: no proposal`)
    const v = await agent(`${RULE_D}

You are the student skeptic: a reader who knows no Arabic grammar beyond an English-language course and who will see each node as a row with its kinds directly beneath it, no classification row between. Read ${B}/units/${u}.json and the proposal ${B}/units/${u}.prop.json (Read tool). For EVERY division say whether the proposed kind names are ok: from the node's name and the kinds' names alone you can tell by what the kinds are told apart; the names are parallel; each keeps its standard term and says nothing a grammarian would call wrong; nothing is renamed that was already clear; twins in other outlines are named alike. When not ok, give the names you would use. Write the JSON to ${B}/units/${u}.check.json (Write tool) and return it.`, { label: `check:${u}`, phase: 'Kinds', schema: DIV_CHECK })
    const bad = (v && v.divisions || []).filter(x => !x.ok)
    if (!bad.length) return { unit: u, final: p, revised: 0 }
    const r = await agent(`${RULE_D}

You are the proposer again, revising. Read ${B}/units/${u}.json, your proposal ${B}/units/${u}.prop.json and the student skeptic's objections ${B}/units/${u}.check.json (Read tool). For each objected division, accept the objection where it is right under the rules (take the skeptic's names or write better ones) and keep yours where the objection is wrong, saying why. Return the full set for the unit (every division, revised or not). Write the JSON to ${B}/units/${u}.final.json (Write tool) and return it.`, { label: `revise:${u}`, phase: 'Kinds', schema: DIV })
    return { unit: u, final: r || p, revised: bad.length }
  },
)

const groups = pipeline(
  gunits,
  async u => {
    const [a, b] = await parallel([
      () => agent(`${RULE_G}

You are the grammarian proposer: you know how the books arrange the divisions of this node (which they state باعتبار اللفظ, باعتبار المعنى, and so on) and you group only where the books' own arrangement or the doctrine supports it. Read ${B}/units/${u}.json (Read tool). Decide flat or grouped, give the layout, and report dependencies. Write the JSON to ${B}/units/${u}.propA.json (Write tool) and return it.`, { label: `propose-grammarian:${u}`, phase: 'Groups', schema: GROUP }),
      () => agent(`${RULE_G}

You are the student-minded proposer: a reader who wants the classifications of a node to be arranged so that their point is clear at a glance, and who will not accept a level that explains nothing. Read ${B}/units/${u}.json (Read tool). Decide flat or grouped, give the layout, and report dependencies. Write the JSON to ${B}/units/${u}.propB.json (Write tool) and return it.`, { label: `propose-student:${u}`, phase: 'Groups', schema: GROUP }),
    ])
    if (!a && !b) throw new Error(`${u}: no proposals`)
    return agent(`${RULE_G}

You are the judge. Read ${B}/units/${u}.json and the two proposals ${B}/units/${u}.propA.json (grammarian) and ${B}/units/${u}.propB.json (student-minded) (Read tool). Decide one layout for the node: flat, or grouped as one of them (or an edit of one) proposes, under the rules; keep every dependency either reported. Write the JSON to ${B}/units/${u}.judge.json (Write tool) and return it.`, { label: `judge:${u}`, phase: 'Groups', schema: GROUP })
  },
  async (j, u) => {
    if (!j) throw new Error(`${u}: no judgment`)
    const v = await agent(`${RULE_G}

You are the skeptic, trying to refute the judge's layout. Read ${B}/units/${u}.json and the judgment ${B}/units/${u}.judge.json (Read tool). It is ok only if: every group has two or more members and a criterion self-evidently true of each; the layout has at least two items at the top (two groups, or a group beside an ungrouped classification); no group holds everything; the group headings name what their members share in plain words and are not lists of the members; the order follows the books or form-before-meaning; and, if the decision is 'flat', no grouping that passes these tests was passed over. Default to not ok when uncertain. Write the JSON to ${B}/units/${u}.check.json (Write tool) and return it.`, { label: `check:${u}`, phase: 'Groups', schema: GROUP_CHECK })
    if (v && v.ok) return { unit: u, final: j, revised: 0 }
    const r = await agent(`${RULE_G}

You are the judge again, revising. Read ${B}/units/${u}.json, your judgment ${B}/units/${u}.judge.json and the skeptic's objection ${B}/units/${u}.check.json (Read tool). Accept the objection where it is right under the rules and keep your layout where it is wrong, saying why. Write the full decision to ${B}/units/${u}.final.json (Write tool) and return it.`, { label: `revise:${u}`, phase: 'Groups', schema: GROUP })
    return { unit: u, final: r || j, revised: 1 }
  },
)

const [dres, gres] = await Promise.all([divisions, groups])
const ddone = dres.filter(Boolean), gdone = gres.filter(Boolean)
log(`kinds: ${ddone.length}/${dunits.length} units, ${ddone.reduce((s, x) => s + x.revised, 0)} revised; groups: ${gdone.length}/${gunits.length} nodes, ${gdone.filter(x => x.final && x.final.decision === 'group').length} grouped`)

phase('Unify')
const uni = await agent(`${RULE_D}

You are the unifier, reading the whole set at once. The decided kind names of every division are in ${B}/units/d-NNN.final.json where that file exists, else ${B}/units/d-NNN.prop.json (${dunits.length} units; Read them all), and ${B}/divisions.tsv lists every division with its node and its kinds' names before the review. Find and fix only cross-unit inconsistencies: the same Arabic kind named two ways in two outlines (the twins), sibling kinds that no longer read in parallel, a kind name that duplicates another kind name in the same outline, and any kind renamed into something inaccurate. Return only the kind names you change, each with its id and reason. Write the JSON to ${B}/unify.json (Write tool) and return it.`, { label: 'unify', phase: 'Unify', schema: UNIFY })
return { kinds_units: ddone.length, kinds_failed: dunits.filter((u, i) => !dres[i]), kinds_revised: ddone.reduce((s, x) => s + x.revised, 0),
         group_nodes: gdone.length, groups_failed: gunits.filter((u, i) => !gres[i]), grouped: gdone.filter(x => x.final && x.final.decision === 'group').map(x => x.unit),
         unified: uni ? (uni.changes || []).length : -1 }