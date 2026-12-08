"""Generate the placement workflow: one reader per loose node of the assembled
tree decides where it belongs, from the parents the books themselves name.

Usage: python -I -X utf8 gen_place_workflow.py ROOTS_DIR OUT_JS NODE_INDEX_TXT
Run with args {"skip": N, "limit": M} to stay under 1,000 agents a run.
"""
import json
import os
import sys

rdir, out, index = sys.argv[1], sys.argv[2], sys.argv[3]
manifest = json.load(open(os.path.join(rdir, "_manifest.json"), encoding="utf-8"))
compact = [{"id": m["id"], "n": m["name"], "f": os.path.basename(m["file"]), "r": m["rows"]} for m in manifest]
template = r'''export const meta = {
  name: 'place-loose-nodes',
  description: 'For each concept left without a parent, place it under the parent the books name',
  phases: [{ title: 'Place', detail: 'one reader per loose node' }],
}
const DIR = '__DIR__'
const INDEX = '__INDEX__'
const ALL = __MANIFEST__
const SCHEMA = {
  type: 'object',
  properties: {
    node_id: { type: 'string' },
    action: { type: 'string', enum: ['attach', 'new-parent', 'same-as', 'top'] },
    parent_id: { type: 'string', description: 'attach: id of the existing node to place it under' },
    relation: { type: 'string', enum: ['kind-of', 'part-of', 'property-of', 'rule-about', 'topic'] },
    new_parent: { type: 'object', properties: { name_ar: { type: 'string' }, en: { type: 'string' }, under_id: { type: 'string' }, book_ids: { type: 'array', items: { type: 'integer' } } }, required: ['name_ar', 'en', 'under_id', 'book_ids'] },
    target_id: { type: 'string', description: 'same-as: id of the node this one duplicates' },
    note: { type: 'string' }, confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
  }, required: ['node_id', 'action', 'parent_id', 'relation', 'target_id', 'note', 'confidence'],
}
const RULES = `You are placing one loose node of a merged Arabic grammar concept tree (نحو وصرف). Read its file with the Read tool: the node's names, each book's entry for it (the chapter it sits in, the parent that book names, its quoted definition), the parents the books name and the existing nodes of that name, the reasons other readers gave for leaving it out of a parent, and the agreed top-level hubs. The whole tree's nodes are listed one per line in the index file (tab-separated: id, names, english, parent ids, number of books); search it with Grep to find a node by name.
Decide, from the books' own words only:
- attach: the node belongs under an existing node. Prefer the parent the books name when a node of that name exists and the definitions fit; otherwise the nearest node the definitions justify. Give parent_id and relation.
- new-parent: the books name a parent that has no node of its own (its name was absorbed into another concept, e.g. المؤنث the gender inside جمع المؤنث السالم). Give new_parent with the name as the books write it, an English rendering, under_id (the existing node the new parent itself belongs under) and the book_ids that use that name; also give relation (node to new parent). parent_id stays empty.
- same-as: the node is the same concept as an existing node under another name. Give target_id.
- top: it is a genuine top-level division (a science or a hub the books treat as a starting point). Rare.
A book's top-level chapter is not thereby top-level in the merged tree: a chapter on نعم وبئس belongs under what the books say those are (أفعال المدح والذم, الأفعال الجامدة). Never invent names. note: at most 30 words saying which book's words decided it. Return nothing but the structured result.`
let tasks = ALL
if (args && args.ids) tasks = tasks.filter(t => args.ids.includes(t.id))
if (args && args.skip) tasks = tasks.slice(args.skip)
if (args && args.limit) tasks = tasks.slice(0, args.limit)
log(`${tasks.length} loose nodes to place`)
phase('Place')
const results = await parallel(tasks.map(t => () => agent(`${RULES}\n\nNode: ${t.n} (id ${t.id}). File: ${DIR}/${t.f}. Index: ${INDEX}\nReturn node_id = "${t.id}".`, { label: `place:${t.n}`, phase: 'Place', schema: SCHEMA, effort: 'high' })))
const ok = results.filter(Boolean)
log(`${ok.length} of ${tasks.length} placed; ${ok.filter(r => r.action === 'top').length} kept as tops`)
return ok
'''
js = (template.replace("__MANIFEST__", json.dumps(compact, ensure_ascii=False, separators=(",", ":")))
      .replace("__DIR__", rdir.replace("\\", "/")).replace("__INDEX__", index.replace("\\", "/")))
open(out, "w", encoding="utf-8").write(js)
print(out, len(js), "chars;", len(compact), "loose nodes")
