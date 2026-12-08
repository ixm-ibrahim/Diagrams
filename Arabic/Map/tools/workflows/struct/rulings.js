export const meta = {
  name: 'rulings-sort',
  description: 'Sort every rulings-and-topics folder of the outlines: each entry becomes a ruling in its concept card (ordered, nested, duplicates merged), a kind under a classification, or moves to its right place; a skeptic checks each unit',
  phases: [
    { title: 'Sort', detail: 'one sorter per unit of folders' },
    { title: 'Check', detail: 'one skeptic per unit, refuting the merges, kinds, moves and nestings' },
  ],
}

const BASE = args.base
const MODEL = `THE MAP. A tree of Arabic grammar concepts (naḥw, ṣarf, iʿrāb) read out of sixteen classical and modern books, shown in a viewer. In the tree, a concept's children are only its KINDS, sorted under its classifications (الفاعل › 'Doers by form' › explicit-noun doer, pronoun doer, doer that is a clause). Everything else the books say about a concept is to be shown in the concept's CARD, in a section 'Rulings': its rulings (أحكام: what is obligatory, permissible or impossible for it, and when), its conditions (شروط), its properties (صفات), its parts (أجزاء) and the questions discussed about it (مسائل), as an ordered list, the cases of a ruling nested under it, and one ruling stated by several books under different names shown once with all their wording. Until now these entries were put in a folder 'Rulings and topics' under the concept, in the order the books happened to come, with the duplicates unmerged, and some kinds and some rulings of other concepts among them. The user, a student of Arabic grammar, wants the folder gone and every entry in its right place.

THE UNIT FILE lists one or more folders. For each: "owner" (the concept or spine node the folder sits under, with its page or definition), "kinds" (what already hangs under the owner as its kinds: classification nodes with the kinds beneath them, and plain kinds), "entries" (the folder's contents as a flattened subtree: "depth" and "parent" give the nesting the books gave; "relation" is what the reader called it; "placed" is the reason the earlier classification pass gave for putting it here; "def" its best definition; "again" marks an entry already listed above in the same folder; "xref" an entry whose own page is in another outline), and "xrefs" (the owner's other cross-outline entries, for context only). The file ${BASE}\\index-<outline>.tsv lists every node of the outline (id, type, Arabic, English, parent) for move targets: Grep it rather than reading it whole.`

const DECISIONS = {
  type: 'object',
  properties: {
    folders: { type: 'array', items: { type: 'object', properties: {
      owner: { type: 'string' },
      decisions: { type: 'array', items: { type: 'object', properties: {
        id: { type: 'string' },
        do: { type: 'string', enum: ['ruling', 'same', 'kind', 'move'] },
        group: { type: 'string', enum: ['rule', 'condition', 'property', 'part', 'topic'] },
        order: { type: 'integer' },
        parent: { type: 'string' },
        same_as: { type: 'string' },
        under: { type: 'string' },
        to: { type: 'string' },
        as: { type: 'string', enum: ['ruling', 'kind'] },
        why: { type: 'string' },
      }, required: ['id', 'do', 'why'] } },
      kind_flags: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, problem: { type: 'string' }, suggest: { type: 'string' } }, required: ['id', 'problem'] } },
      note: { type: 'string' },
    }, required: ['owner', 'decisions'] } },
  },
  required: ['folders'],
}
const VERDICTS = {
  type: 'object',
  properties: {
    folders: { type: 'array', items: { type: 'object', properties: {
      owner: { type: 'string' },
      verdicts: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, refuted: { type: 'boolean' }, reason: { type: 'string' } }, required: ['id', 'refuted', 'reason'] } },
      note: { type: 'string' },
    }, required: ['owner', 'verdicts'] } },
  },
  required: ['folders'],
}

const units = []
for (let i = 1; i <= args.n; i++) units.push(`u-${String(i).padStart(3, '0')}`)

const res = await pipeline(
  units,
  u => agent(`${MODEL}

You are the sorter for unit ${u}. Read ${BASE}\\units\\${u}.json (Read tool). For EVERY entry of every folder (nested ones too, and the ones marked "again"), decide one of:
- "ruling": it stays with this owner, shown in the owner's card. Give "group" (rule: what is obligatory, permissible or impossible for the concept; condition: a condition on it; property: a property or a sign of it; part: a part or element of it; topic: a question discussed about it that is none of those), "order" (its place among its siblings, 1 first, following the order in which the classical books give this concept's rulings, the Alfiyya's and Ibn Hishām's order where you know it: the defining rulings first, then word order, agreement, deletion, and the disputed and rare ones last), and "parent" ("" for a ruling of the owner itself, or the id of the entry it is a case or sub-ruling of; an entry with depth > 0 normally keeps its parent, give it only a better one).
- "same": it restates another entry of this folder (the same ruling from another book under another name, or the same entry listed twice). Give "same_as" = the id of the entry that stands for both (the clearer name, the more books); that entry gets its own decision. Only merge what is truly one ruling: 'the verb stays singular with a dual or plural doer' and 'stripping the verb of dual and plural marks' are one; 'obligatory feminine marking' and 'optional feminine marking' are two.
- "kind": it is in fact a kind of the owner (a kind answers 'what sorts of X are there', a ruling answers 'what holds for X'). Give "under" = the id of the classification in "kinds" it belongs under, or of the kind it is a sub-kind of, or the owner's id when the owner has no classifications.
- "move": it is about a different concept and belongs to that concept's card or kinds (word-order rulings about the object belong to the object only if the books treat them there; the rulings of الفاعل's chapter stay with الفاعل). Give "to" = the id of that node (from the index file), "as" = ruling or kind. Move only when you are sure of the target; otherwise "ruling" with the doubt in "why".
A short "why" for each. Also list "kind_flags": any of the owner's existing kinds (in "kinds") that sit under the wrong classification or kind, or are not kinds at all (id, problem, suggest); leave empty when all is well. Write your decisions as JSON (the same shape you return) to ${BASE}\\units\\${u}.sort.json with the Write tool, then return them.`, { label: `sort:${u}`, phase: 'Sort', schema: DECISIONS }),
  (sorted, u) => {
    if (!sorted) throw new Error(`${u}: sorter failed`)
    return agent(`${MODEL}

You are the skeptic for unit ${u}. Read ${BASE}\\units\\${u}.json (Read tool). A sorter decided, for every entry, whether it is a ruling of the owner (with its group, order and parent), the same as another entry, a kind, or belongs elsewhere:
${JSON.stringify(sorted.folders)}

Try to refute the decisions that would change the map wrongly: a "same" that merges two different rulings or two different concepts; a "kind" that is not a kind of the owner or sits under the wrong classification; a "move" to the wrong node or of a ruling that the books treat under this very concept; a "parent" that nests an entry under something it is not a case of; a "group" that is plainly wrong; an order that puts a defining ruling after rare cases. Judge from the entries' definitions and names and from what you know of the books. A refuted "same", "kind" or "move" will fall back to a plain ruling of the owner; a refuted "parent" to the nesting the books gave. Give a verdict for every decision that is "same", "kind" or "move", and for every "ruling" whose parent differs from the entry's listed parent; for the rest only when you object. Write your verdicts as JSON (the same shape you return) to ${BASE}\\units\\${u}.check.json with the Write tool, then return them.`, { label: `check:${u}`, phase: 'Check', schema: VERDICTS })
      .then(v => ({ unit: u, sorted, verdicts: v }))
  },
)
const done = res.filter(Boolean)
const count = (f, d) => done.reduce((n, r) => n + r.sorted.folders.reduce((m, fo) => m + fo.decisions.filter(x => x.do === d).length, 0), 0)
const refuted = done.reduce((n, r) => n + ((r.verdicts && r.verdicts.folders) || []).reduce((m, fo) => m + fo.verdicts.filter(v => v.refuted).length, 0), 0)
log(`${done.length}/${units.length} units; rulings ${count(0, 'ruling')}, same ${count(0, 'same')}, kinds ${count(0, 'kind')}, moves ${count(0, 'move')}; ${refuted} decisions refuted`)
return { units: done.length, failed: units.filter((u, i) => !res[i]), rulings: count(0, 'ruling'), same: count(0, 'same'), kinds: count(0, 'kind'), moves: count(0, 'move'), refuted }
