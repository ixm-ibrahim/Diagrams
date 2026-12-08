export const meta = {
  name: 'loose-pointers',
  description: 'Re-place every link row that sits beside a node’s designed classifications (bypassing them): a reviser decides each by the books and the map’s rules, a skeptic checks each unit',
  phases: [
    { title: 'Revise', detail: 'one reviser per unit of link rows' },
    { title: 'Check', detail: 'one skeptic per unit' },
  ],
}

const B = args.base
const MAPDIR = 'C:/Users/IbrahimMahmoud/Documents/Personal/Diagrams/Arabic/Map'

const MODEL = `This is a map of Arabic grammar built from classical books for an English-speaking student. Three outlines (inflection = iʿrāb, syntax = naḥw, morphology = ṣarf), each a designed spine of classification nodes (an 'axis' asks by what criterion its children are sorted; its children are its kinds) and kind nodes, with the books' concepts hung beneath. Every node and concept has an id (a spine id like nahw:264, or a concept id like مبتدا-وصف); ids are exact strings and must be copied exactly.
The rules the user fixed:
1. A node sorts by ONE criterion; its kinds are same-level, exhaustive siblings on that criterion.
2. The tree holds only classifications and their kinds. Everything the books say about a concept that is not a kind of it (its rulings, conditions, properties, parts, the topics discussed beside it) is shown in the concept's card as a 'ruling', grouped as rule / condition / property / part / topic.
3. One concept is shown in full at one place; wherever else it belongs it appears as a LINK ROW (a pointer: not bold, with an arrow to the place where it is shown in full).
4. Two entries that are one concept under two books' names are one node.
5. A kind is a sub-kind of another kind only when its definition adds a property to that kind's definition; an instance or example word of a kind nests under it.
6. Nothing read from the books is lost: a row is dropped only when the concept keeps a row elsewhere.
The problem under review: link rows that sit directly beneath a spine node BESIDE that node's designed classifications and kinds, bypassing them. The user's examples: 'Particle' and 'Vocative hamza' as rows under the morphology root beside 'The two divisions of morphology'; 'Lengthened noun', 'Bare noun' and 'Augmented noun' under 'Declinable word' beside its classification 'Triptotes and diptotes'. A kind of a node must sit under one of the node's classifications, within the kind it specialises; a row that is not a kind of the node belongs in the node's card as a ruling; a row the books gave by a misreading goes. Each unit file gives, per node: the node (its page, question and criterion), its path from the root, its designed children (classifications with the kinds beneath each, or kinds) with their ids, the bold concept kinds already hung beneath it, the number of rulings in its card, and each loose pointer with its names, English, the book's wording (evidence: the term, its parent in that book, the relation and the definition), the reader's note and relation here, its book parents, where it is shown in full (another outline's node page, or a kind or ruling there), what hangs beneath it, and any placement already recorded for it here.
Decide every pointer with exactly one of:
- under: it is a kind of the node and belongs beneath one of the node's designed classifications: "to" = the id of the designed kind (or of a concept beneath the node) whose definition it specialises; it stays a link row there, nested where it belongs.
- ruling: it is not a kind of the node but something the books say about it or treat beside it (a part, a property, a condition, a rule, a topic): "to" empty (the node's own card), "group" = rule, condition, property, part or topic.
- same: it duplicates a kind already beneath the node (two books' names for one concept): "to" = that kind's id.
- move: it belongs under another node anywhere in the three outlines: "to" = that node's id (spine or concept), "as" = kind or ruling (with "group" for a ruling).
- drop: the row is wrong here (the book's relation was misread, or the concept is already shown beneath a designed kind of this node) and the concept keeps its row elsewhere: say where in "why".
- keep: it is a genuine kind of the node that none of the designed classifications can sort, because a classification is missing from the design: say in "why" which classification is missing (its criterion) and what its kinds would be. Use keep for nothing else.
Look any id up with Grep in ${B}/index-irab.tsv, ${B}/index-nahw.tsv, ${B}/index-sarf.tsv (columns: id, type, arabic, english, parent). For more of a book's text than the excerpts given, the book files are ${MAPDIR}/books/<book id>.md (Grep the Arabic term). Decide by the books' wording and the rules, not by the English names.`

const DECISIONS = { type: 'object', properties: { owners: { type: 'array', items: { type: 'object', properties: {
  owner: { type: 'string' },
  decisions: { type: 'array', items: { type: 'object', properties: {
    id: { type: 'string' },
    do: { type: 'string', enum: ['keep', 'same', 'under', 'ruling', 'move', 'drop'] },
    to: { type: 'string', description: 'same: the kept kind; under: the kind it nests under; ruling: empty (the owner); move: the node it goes to' },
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
for (let i = 1; i <= args.n; i++) units.push(`p-${String(i).padStart(3, '0')}`)

const res = await pipeline(
  units,
  u => agent(`${MODEL}

Read the unit file ${B}/ptrs/${u}.json (Read tool). For EVERY pointer of EVERY owner, in order, return one decision (every pointer id exactly once per owner; the owner field is the node's id). Write the same JSON to ${B}/ptrs/${u}.rev.json with the Write tool, then return it.`, { label: `revise:${u}`, phase: 'Revise', schema: DECISIONS }),
  (r, u) => {
    if (!r) throw new Error(`${u}: no decisions`)
    return agent(`${MODEL}

You are the skeptic. Read the unit file ${B}/ptrs/${u}.json and the reviser's decisions ${B}/ptrs/${u}.rev.json (Read tool). For EVERY decision, try to refute it: it nests the concept under a kind of a different criterion, or under a kind that is not its genus; it makes a kind a ruling, or a ruling a kind, against the books' wording; it folds two different concepts; it moves the concept to an id that does not exist (check with Grep in the index files) or to a node of a different concept; it drops a row that has no other place; it keeps a row beside the classifications although one of them could sort it; or it is simply wrong by the books. Mark refuted=true only on a clear reason from the books or the rules; a defensible decision stands. A refuted decision falls back to the row as it is. Return a verdict for every decision. Write the same JSON to ${B}/ptrs/${u}.check.json with the Write tool, then return it.`, { label: `check:${u}`, phase: 'Check', schema: VERDICTS })
  },
)
const done = res.filter(Boolean)
const counts = { units: done.length, failed: units.filter((u, i) => !res[i]), refuted: 0 }
for (const v of done) for (const o of (v.owners || [])) for (const x of (o.verdicts || [])) if (x.refuted) counts.refuted++
log(`${done.length}/${units.length} units checked, ${counts.refuted} decisions refuted`)
return counts
