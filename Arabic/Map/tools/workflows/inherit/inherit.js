export const meta = {
  name: 'inheritance-check',
  description: 'For every classification of the hung outlines, check that each ruling sits at the right level: lifted to the node above when it holds for every kind, merged when it restates one the node above carries, pushed down when it holds for one kind only, moved when it is about another kind; a sorter and a skeptic per unit, one revision',
  phases: [
    { title: 'Sort', detail: 'one sorter per classification' },
    { title: 'Check', detail: 'a skeptic per unit, then one revision' },
  ],
}

const B = args.base

const RULE = `This is a map of Arabic grammar for an English-speaking student, built from the classical books. Every node of an outline has a card holding its RULINGS: what the books say about the concept that is not a kind of it (its rules, conditions, properties, parts and topics), each a concept from the books with its own wording. The user's principle, which this check tests: a kind inherits the rulings of the node above it, so a ruling must sit at the highest node where it is true of everything beneath, and no higher: "nominative, accusative, genitive and jussive each have their own rules, but they all share the rules that their parent node has." Each unit is one classification: the node that owns it (with its rulings), the division (its heading, statement and criterion), and the kinds beneath it (each with its rulings). Each ruling is given with its id, names, group, number of books, best definition in Arabic and English, and the number of cases and sub-rulings nested under it.

Decide, for the rulings in the unit:
- LIFT: a ruling that holds for every kind of the division (stated on all or most of the kinds in near-identical content, or stated on one kind but true of all of them by its own wording) belongs to the node above. Name the entry to keep (the fullest wording) and list the restatements on the other kinds that merge into it.
- MERGE: a kind's ruling that merely restates a ruling the node above already carries (the same content, perhaps in another book's words) is folded into that ruling.
- PUSH: a ruling of the node above that in fact holds for one kind only (its wording names that kind, or the condition it states applies to that kind alone) goes down to that kind.
- MOVE: a ruling that sits on one kind but is, by its wording, about another kind of the same division goes there.
- STAY: everything else, which is most rulings. Do not move a ruling because it mentions the parent's name; do not merge rulings that differ in content (a rule and its exception; two books disagreeing; a general statement and a detailed one are not the same ruling); do not lift a ruling that is true of all kinds only trivially. Read the definitions; when the wording does not settle it, leave it.
Also report DEPENDENCIES, in words, for the user: a case where the rulings of these kinds presuppose a different classification of the same node (so that this classification would belong beneath one kind of that other classification), or where a kind's rulings only make sense for one kind of a sibling classification.
Ids are exact strings (ruling ids are Arabic slugs, sometimes with a prefix such as 'listed-'; node ids look like nahw:262); copy them exactly. A ruling marked pointer is shown in full in another outline; it may still be lifted, merged, pushed or moved here.`

const MOVES = { type: 'object', properties: {
  unit: { type: 'string' }, owner: { type: 'string' },
  moves: { type: 'array', items: { type: 'object', properties: {
    ruling: { type: 'string' }, from: { type: 'string', description: 'the node it sits on now' }, to: { type: 'string', description: 'the node it goes to (for merge: the node holding the ruling it merges into)' },
    action: { type: 'string', enum: ['lift', 'merge', 'push', 'move'] },
    same_as: { type: 'string', description: 'for merge: the ruling it restates; for a lift that merges restatements: the kept ruling (empty when this ruling is itself the kept one)' },
    why: { type: 'string' },
  }, required: ['ruling', 'from', 'to', 'action', 'why'] } },
  dependencies: { type: 'array', items: { type: 'object', properties: { note: { type: 'string' } }, required: ['note'] } },
  stays: { type: 'integer', description: 'how many rulings of the unit are left where they are' },
}, required: ['unit', 'owner', 'moves', 'dependencies', 'stays'] }
const VERDICT = { type: 'object', properties: {
  unit: { type: 'string' }, ok: { type: 'boolean' }, reason: { type: 'string' },
  moves: { type: 'array', items: { type: 'object', properties: { ruling: { type: 'string' }, ok: { type: 'boolean' }, reason: { type: 'string' } }, required: ['ruling', 'ok', 'reason'] } },
  missed: { type: 'array', items: { type: 'object', properties: { ruling: { type: 'string' }, action: { type: 'string' }, to: { type: 'string' }, why: { type: 'string' } }, required: ['ruling', 'action', 'to', 'why'] }, description: 'moves the sorter should have made' },
}, required: ['unit', 'ok', 'reason', 'moves', 'missed'] }

const units = []
for (let i = 1; i <= args.n; i++) units.push(`i-${String(i).padStart(3, '0')}`)

const res = await pipeline(
  units,
  u => agent(`${RULE}

You are the sorter. Read ${B}/units/${u}.json (Read tool). Go through every ruling of the node above and of each kind and decide lift, merge, push, move or stay under the rules; return only the moves, with the count of what stays. Write the JSON to ${B}/units/${u}.sort.json (Write tool) and return it.`, { label: `sort:${u}`, phase: 'Sort', schema: MOVES }),
  async (s, u) => {
    if (!s) throw new Error(`${u}: no sort`)
    const v = await agent(`${RULE}

You are the skeptic, trying to refute the sorter. Read ${B}/units/${u}.json and the sorter's moves ${B}/units/${u}.sort.json (Read tool). For EVERY move, say whether the definitions support it: a lift only if the ruling holds for every kind by its wording; a merge only if the two rulings say the same thing; a push only if the ruling names or applies to that one kind; a move only if the ruling is about the other kind. Default to not ok when the wording does not settle it. Then look for moves the sorter missed (a ruling plainly repeated on every kind, a plain restatement of the parent's ruling) and list them under 'missed'; an empty list is the normal result. Write the JSON to ${B}/units/${u}.check.json (Write tool) and return it.`, { label: `check:${u}`, phase: 'Check', schema: VERDICT })
    const bad = (v && v.moves || []).filter(x => !x.ok)
    const missed = (v && v.missed) || []
    if (!bad.length && !missed.length) return { unit: u, final: s, refuted: 0, missed: 0 }
    const r = await agent(`${RULE}

You are the sorter again, revising. Read ${B}/units/${u}.json, your moves ${B}/units/${u}.sort.json and the skeptic's verdicts ${B}/units/${u}.check.json (Read tool). Drop each refuted move where the skeptic is right, keep it where the skeptic is wrong (say why), and add the missed moves that hold under the rules. Return the full revised set of moves. Write the JSON to ${B}/units/${u}.final.json (Write tool) and return it.`, { label: `revise:${u}`, phase: 'Check', schema: MOVES })
    return { unit: u, final: r || s, refuted: bad.length, missed: missed.length }
  },
)
const done = res.filter(Boolean)
const moves = done.reduce((s, x) => s + ((x.final && x.final.moves) || []).length, 0)
log(`${done.length}/${units.length} units; ${moves} moves decided; ${done.reduce((s, x) => s + x.refuted, 0)} refuted, ${done.reduce((s, x) => s + x.missed, 0)} missed`)
return { units: done.length, failed: units.filter((u, i) => !res[i]), moves, refuted: done.reduce((s, x) => s + x.refuted, 0), missed: done.reduce((s, x) => s + x.missed, 0),
         by_action: ['lift', 'merge', 'push', 'move'].map(a => [a, done.reduce((s, x) => s + ((x.final && x.final.moves) || []).filter(m => m.action === a).length, 0)]),
         dependencies: done.reduce((s, x) => s + ((x.final && x.final.dependencies) || []).length, 0) }