export const meta = {
  name: 'kind-flags',
  description: 'Review every kind the structure pass flagged (duplicates, misplaced sub-kinds, rulings sitting among the kinds, kinds left loose beneath a designed classification): a reviser decides each flag by the books and the map’s rules, a skeptic checks each unit',
  phases: [
    { title: 'Revise', detail: 'one reviser per unit of flags' },
    { title: 'Check', detail: 'one skeptic per unit' },
  ],
}

const B = args.base
const MAPDIR = 'C:/Users/IbrahimMahmoud/Documents/Personal/Diagrams/Arabic/Map'

const MODEL = `This is a map of Arabic grammar built from classical books for an English-speaking student. Three outlines (inflection = iʿrāb, syntax = naḥw, morphology = ṣarf), each a designed spine of classification nodes (an 'axis' asks by what criterion its children are sorted; its children are its kinds) and kind nodes, with the books' concepts hung beneath. Every node and concept has an id (a spine id like nahw:264, or a concept id like مبتدا-وصف); ids are exact strings and must be copied exactly.
The rules the user fixed:
1. A node sorts by ONE criterion; its kinds are same-level, exhaustive siblings on that criterion. A division by another criterion is not a second row of kinds: it is a property shown in the node's card.
2. The tree holds only classifications and their kinds. Everything the books say about a concept that is not a kind of it (its rulings, conditions, properties, parts, the topics discussed about it) is shown in the concept's card as a 'ruling', grouped as rule / condition / property / part / topic.
3. One concept is shown in full at one place; wherever else it belongs it appears as a link.
4. Two entries that are one concept under two books' names are one node: the one with more books (or the standard name) stays, the other is folded into it and its names and wording are shown in the kept one's card.
5. A kind is a sub-kind of another kind only when its definition adds a property to that kind's definition; an instance or example word of a kind nests under it.
6. Nothing read from the books is lost: a row is dropped only when the concept keeps a row elsewhere.

The structure pass that sorted the rulings also flagged kinds it found wrong (a duplicate of another kind, a sub-kind listed as a sibling, a ruling sitting among the kinds, an example word listed as a kind, a kind that belongs under another node), and kinds now hung loose beneath a classification node that has designed kinds. Each unit file gives, for every flagged owner: the owner (a spine node with its page, question and criterion, or a book concept with its definition), its path from the root, its current kinds with their own kinds, the rulings already in its card, each flagged concept with its names, definition, the books' wording, where else it is shown and what hangs beneath it, and the flags (problem and the flagger's suggestion, which you weigh but need not follow).
Decide every flag with exactly one of:
- keep: the flag is wrong or the row stands as it is (say why).
- same: the concept is the same as another kind: "to" = the id of the kind that stays (a kind in this outline; it must not itself be folded; prefer the one with more books or the standard name).
- under: it is a sub-kind or an instance of another kind: "to" = that kind's id (or a spine node's id) in this outline.
- ruling: it is not a kind of the node but something said about it: "to" = the id whose card shows it (leave empty for this owner), "group" = rule, condition, property, part or topic.
- move: it belongs under another node anywhere in the three outlines: "to" = that node's id (a spine id or a concept id), "as" = kind or ruling (with "group" for a ruling).
- drop: the row is wrong and the concept already has its right row elsewhere (say where in "why"); the apply step keeps the row if the concept is shown nowhere else.
Look any id up with Grep in ${B}/index-irab.tsv, ${B}/index-nahw.tsv, ${B}/index-sarf.tsv (columns: id, type, arabic, english, parent). For more of a book's text than the excerpts given, the book files are ${MAPDIR}/books/<book id>.md (Grep the Arabic term). Decide by the books' wording and the rules, not by the English names.`

const DECISIONS = { type: 'object', properties: { owners: { type: 'array', items: { type: 'object', properties: {
  owner: { type: 'string' },
  decisions: { type: 'array', items: { type: 'object', properties: {
    id: { type: 'string' },
    do: { type: 'string', enum: ['keep', 'same', 'under', 'ruling', 'move', 'drop'] },
    to: { type: 'string', description: 'same: the kept kind; under: the kind it nests under; ruling: the node whose card shows it (empty = the owner); move: the node it goes to' },
    as: { type: 'string', enum: ['kind', 'ruling'], description: 'move only' },
    group: { type: 'string', enum: ['rule', 'condition', 'property', 'part', 'topic'], description: 'ruling, or move as ruling' },
    why: { type: 'string' },
  }, required: ['id', 'do', 'why'] } },
  note: { type: 'string' },
}, required: ['owner', 'decisions'] } } }, required: ['owners'] }

const VERDICTS = { type: 'object', properties: { owners: { type: 'array', items: { type: 'object', properties: {
  owner: { type: 'string' },
  verdicts: { type: 'array', items: { type: 'object', properties: {
    id: { type: 'string' }, refuted: { type: 'boolean' }, reason: { type: 'string' },
  }, required: ['id', 'refuted', 'reason'] } },
  note: { type: 'string' },
}, required: ['owner', 'verdicts'] } } }, required: ['owners'] }

const units = []
for (let i = 1; i <= args.n; i++) units.push(`f-${String(i).padStart(3, '0')}`)

const res = await pipeline(
  units,
  u => agent(`${MODEL}

Read the unit file ${B}/flags/${u}.json (Read tool). For EVERY flag of EVERY owner, in order, return one decision (every flagged id exactly once per owner). Write the same JSON to ${B}/flags/${u}.rev.json with the Write tool, then return it.`, { label: `revise:${u}`, phase: 'Revise', schema: DECISIONS }),
  (r, u) => {
    if (!r) throw new Error(`${u}: no decisions`)
    return agent(`${MODEL}

You are the skeptic. Read the unit file ${B}/flags/${u}.json and the reviser's decisions ${B}/flags/${u}.rev.json (Read tool). For EVERY decision other than keep, try to refute it: it folds two different concepts into one; it nests a concept under a node of a different criterion, or under a node that is not its genus; it makes a kind a ruling, or a ruling a kind, against the books' wording; it moves the concept to an id that does not exist (check with Grep in the index files) or to a node of a different concept; it drops a row that has no other place; or it is simply wrong by the books. Mark refuted=true only on a clear reason from the books or the rules; a defensible decision stands. A refuted decision falls back to keep. Return a verdict for every decision other than keep. Write the same JSON to ${B}/flags/${u}.check.json with the Write tool, then return it.`, { label: `check:${u}`, phase: 'Check', schema: VERDICTS })
  },
)
const done = res.filter(Boolean)
const counts = { units: done.length, failed: units.filter((u, i) => !res[i]), refuted: 0 }
for (const v of done) for (const o of (v.owners || [])) for (const x of (o.verdicts || [])) if (x.refuted) counts.refuted++
log(`${done.length}/${units.length} units checked, ${counts.refuted} decisions refuted`)
return counts
