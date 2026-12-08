export const meta = {
  name: 'classify-concepts',
  description: 'Place the book concepts hung under the spine nodes of one outline: classify each unit, verify level and criterion, verify ownership and typing, write the verdicts',
  phases: [
    { title: 'Classify', detail: 'one classifier per unit of up to 25 concepts' },
    { title: 'Verify level', detail: 'a skeptic checks criterion, level and typing' },
    { title: 'Verify ownership', detail: 'a skeptic checks which outline owns each concept, then writes the file' },
  ],
}

const NAMES = { irab: 'iʿrāb', nahw: 'naḥw', sarf: 'ṣarf' }
const outline = args.outline
const oname = NAMES[outline]

const RULES = `The rules the outline follows: a node's children answer one question (they are kinds sharing one criterion, excluding one another, at one level of generality); a question never sits beside kinds, so a node that has questions holds its kinds beneath those questions; each outline serves its own purpose, a concept that belongs to two outlines appears in each at the place that outline's criteria give it, and a concept that belongs only to another outline is a pointer; the rulings, conditions, properties, parts and discussions of a concept are not kinds of it: they belong on its page, in its group 'rulings and topics'.

One verdict per candidate; "how" is one of:
- "attach": the candidate IS a designed spine node (the same concept under another name or wording; not a sub-kind, not a ruling about it). to = that node's id. Attaching puts the candidate's names and wording on that node's page.
- "under": the candidate is a kind that belongs beneath a specific spine node: beneath the question it answers (to = the question's id) when it is an answer the spine lacks, or beneath the kind it is a sub-kind of (to = that kind's id). to may be any node of this outline, but never a node that has questions beneath it (its kinds go beneath its questions) and never a group.
- "topic": the candidate is not a kind of anything here but a ruling, condition, property, part or discussion of its current node: it goes to that node's 'rulings and topics'.
- "keep": for a "direct" or "topics" candidate only: the mechanical place is right.
- "xref": the candidate belongs to another outline only, and in this outline it becomes a pointer. outline = irab | nahw | sarf: prefer an outline listed in the candidate's also_in_outlines; otherwise the outline whose purpose owns it. Use this for leaked subtrees: noun patterns, conjugation, the shapes of plurals and diminutives, letter changes inside the iʿrāb or naḥw outlines; sentence roles and government inside ṣarf; a particle's meanings inside iʿrāb. Do not use it merely because keyword_tags says so; the tags are unreliable.
- "pending": a kind that answers none of the node's questions and is a sub-kind of none of its kinds, so that a new question would be needed: say in why which question is missing.
When a candidate stays in this outline but some of its listed children clearly belong to another outline, list them in children_xref.
why: one short English sentence a student can read beside the concept (it is shown in the viewer). confidence: high, medium or low. Be decisive: prefer a placement with medium confidence to pending.`

const OUTL = { type: 'string', enum: ['irab', 'nahw', 'sarf'] }
const V = {
  type: 'object',
  properties: {
    verdicts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' }, from: { type: 'string' },
          how: { type: 'string', enum: ['attach', 'under', 'topic', 'keep', 'xref', 'pending'] },
          to: { type: 'string' }, outline: OUTL, why: { type: 'string' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
          children_xref: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, outline: OUTL }, required: ['id', 'outline'] } },
          changed: { type: 'boolean' }, reason: { type: 'string' },
        },
        required: ['id', 'from', 'how', 'why', 'confidence'],
      },
    },
    notes: { type: 'string' },
  },
  required: ['verdicts'],
}

const classify = u => `You are placing book-sourced concepts of Arabic grammar into the designed ${oname} outline. Read the unit file ${u.path} (JSON). It gives the outline's purpose, then blocks; each block has a context (the spine node: its id, type, page, the concepts it stands for, its path from the root, whether it has questions beneath it, the designed nodes beneath it with their criteria, and its sibling nodes) and candidates: concepts the books listed under that node, which the mechanical hanging left as "pending" (a kind not yet placed under one of the node's questions), "direct" (hung as a kind beneath a node that has no questions) or "topics" (treated as a ruling, not a kind, because the reader marked its relation as rule-about, property-of, part-of or topic). A candidate marked "homeless" was judged by another outline (from_outline, with its reason in judged_there) to belong to this outline, but no node here holds it yet: place it "under" the node it belongs beneath, anywhere in the spine index (or "attach" it when it is that node), or, if it does not belong here after all, "xref" it back to its from_outline, where it then stays. The whole spine of this outline, one node per line (id, type, Arabic, English, criterion or page start), is in ${u.spine_index}; read it when a candidate belongs beneath a node outside its block.

${RULES}

Decide for every candidate of every block and return all ${u.n} verdicts, from = the id of the block's node.`

const verifyLevel = (u, v) => `A classifier placed the candidates of the unit file ${u.path} into the ${oname} outline (read the file; the spine index is ${u.spine_index}). Its verdicts:
${JSON.stringify(v.verdicts)}

${RULES}

Check every verdict adversarially and correct what fails:
(a) "under": the target's criterion really admits the concept, and the level is right: a sub-kind of kind K goes under K, not under the question above K; a new answer to a question goes under the question; nothing goes under a node that has questions beneath it (has_questions true in the context, or the index shows questions beneath it) or under a group.
(b) "attach": only when the concept and the node are the same concept (the same definition), never a sub-kind or a ruling.
(c) "topic": the concept is really a ruling, condition, property, part or discussion, not a kind of its node.
(d) "pending": only when no question or kind beneath the node fits; if one fits, place it.
(e) "keep": the mechanical place is right (a direct kind really is a kind of the node; a topic really is not a kind).
Return the full list (all ${u.n} candidates) with the same fields; set changed=true and give reason wherever you changed how, to, outline or the typing. Keep why readable for a student.`

const verifyOwner = (u, v) => `A classifier placed the candidates of the unit file ${u.path} into the ${oname} outline and a first skeptic checked the levels (read the file; the spine index is ${u.spine_index}). The verdicts now:
${JSON.stringify(v.verdicts)}

${RULES}

Check every verdict for ownership and typing, adversarially:
(a) Does the concept belong in the ${oname} outline at all, given the purpose stated in the file? Noun patterns, conjugation, the shapes of plurals and diminutives, and letter changes are ṣarf's; sentence roles, the meanings of particles and the parts of speech as meanings are naḥw's; declinability, case, signs, positions and government are iʿrāb's; many concepts belong to both iʿrāb and naḥw and then stay in both. A concept that belongs only to another outline becomes "xref" with the outline that owns it, preferring one in its also_in_outlines. One that belongs here too keeps its placement.
(b) Kind versus ruling: a kind is "an X that is Y" (a member of the class); a ruling is what happens to X, when X is allowed, what X requires, or how X is formed. Correct "under" or "keep" to "topic", or "topic" to "under", where the typing is wrong.
(c) children_xref: add listed children that clearly belong to another outline.
Then write the final verdicts as JSON to ${u.out}, in the form {"outline": "${outline}", "unit": "${u.name}", "verdicts": [...]} (use the Write tool; UTF-8), and return the same ${u.n} verdicts, with changed=true and a reason wherever you changed anything.`

const units = args.units.map(u => u.path ? u : ({ name: u.name, n: u.n, path: `${args.base}\\${u.name}.json`, out: `${args.base}\\${u.name}.out.json`, spine_index: args.index }))
const res = await pipeline(
  units,
  u => agent(classify(u), { label: `classify:${u.name}`, phase: 'Classify', schema: V }),
  (v, u) => v && agent(verifyLevel(u, v), { label: `level:${u.name}`, phase: 'Verify level', schema: V }),
  (v, u) => v && agent(verifyOwner(u, v), { label: `owner:${u.name}`, phase: 'Verify ownership', schema: V }),
  (v, u) => {
    if (!v) return { name: u.name, failed: true }
    const c = {}
    for (const x of v.verdicts) c[x.how] = (c[x.how] || 0) + 1
    return { name: u.name, n: v.verdicts.length, expected: u.n, changed: v.verdicts.filter(x => x.changed).length, how: c, notes: (v.notes || '').slice(0, 300) }
  },
)
const failed = res.filter(r => !r || r.failed)
log(`${outline}: ${res.length - failed.length} units done, ${failed.length} failed`)
return { outline, units: res }
