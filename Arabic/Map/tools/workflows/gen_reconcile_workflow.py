"""Generate the reconciliation workflow.

Usage: python -I -X utf8 gen_reconcile_workflow.py [BUNDLE_DIR] [OUT_JS] [MULTI_IDS_JSON]
"""
import json, os, sys
root = r"C:\Users\IBRAHI~1\AppData\Local\Temp\claude\C--Users-IbrahimMahmoud-Documents-Personal-TurathCollections\3dc1f8ad-7a49-4e76-a1f5-fd37d5c5dd08\scratchpad"
bundles = sys.argv[1] if len(sys.argv) > 1 else os.path.join(root, "bundles")
out_name = sys.argv[2] if len(sys.argv) > 2 else "reconcile.js"
manifest = json.load(open(os.path.join(bundles, "_manifest.json"), encoding="utf-8"))
multi_path = sys.argv[3] if len(sys.argv) > 3 else os.path.join(root, "multi_ids.json")
multi = set(json.load(open(multi_path, encoding="utf-8"))) if os.path.exists(multi_path) else set()
compact = [{"id": m["id"], "n": m["name"], "f": os.path.basename(m["file"]), "c": m["children"], "l": m["listed"],
            "b": m["books"], "p": m.get("part", [1, 1]), "kb": os.path.getsize(m["file"]) // 1024, "m": m["id"] in multi}
           for m in manifest]
template = r'''export const meta = {
  name: 'reconcile-children',
  description: 'For each parent concept, reconcile its candidate children across books by their quoted definitions',
  phases: [{ title: 'Reconcile', detail: 'one agent per parent concept' }],
}
const DIR = '__DIR__'
const ALL = __MANIFEST__
const SCHEMA = {
  type: 'object',
  properties: {
    parent_id: { type: 'string' },
    parent_extra_names: { type: 'array', items: { type: 'object', properties: { ar: { type: 'string' }, book_id: { type: 'integer' } }, required: ['ar', 'book_id'] } },
    children: { type: 'array', items: { type: 'object', properties: {
      name_ar: { type: 'string' }, en: { type: 'string' },
      names: { type: 'array', items: { type: 'object', properties: { ar: { type: 'string' }, book_id: { type: 'integer' } }, required: ['ar', 'book_id'] } },
      member_ids: { type: 'array', items: { type: 'string' } },
      listed_by: { type: 'array', items: { type: 'integer' } },
      definition_book_id: { type: 'integer' }, definition_heading_id: { type: 'integer' },
      relation: { type: 'string', enum: ['kind-of', 'part-of', 'property-of', 'rule-about'] },
      children_ids: { type: 'array', items: { type: 'string' } },
      khilaf: { type: 'string' }, note: { type: 'string' }, confidence: { type: 'string', enum: ['high', 'medium', 'low'] } },
      required: ['name_ar', 'en', 'names', 'member_ids', 'listed_by', 'definition_book_id', 'definition_heading_id', 'relation', 'children_ids', 'khilaf', 'note', 'confidence'] } },
    not_children: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, reason: { type: 'string' } }, required: ['id', 'reason'] } },
    same_as_parent: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string' },
  }, required: ['parent_id', 'parent_extra_names', 'children', 'not_children', 'same_as_parent', 'notes'],
}
const RULES = `You are reconciling one node of an Arabic grammar concept tree across several books. Read the bundle file with the Read tool. It holds: the PARENT concept (its names and each book's quoted definition), the CANDIDATE CHILDREN (provisional concepts that some book places under this parent, each with its names, the parents each book gives it, and each book's quoted definition), and LISTED KINDS (names a book lists as kinds of the parent, with the candidate ids they matched, possibly none).
Produce the reconciled list of this parent's children, following these rules:
1. Two candidates are ONE child when their definitions agree in substance, the same essential properties under this same parent, even if their names differ (المفعول الذي لم يسم فاعله and النائب عن الفاعل are one child). Put all their ids in member_ids and every name with its book in names. When one book's definition adds or removes a property, they are different children; say so in note.
2. A candidate whose definition shows it is not a kind, part or property of this parent goes to not_children with the reason. A candidate that is really the parent itself under another name goes to same_as_parent. A candidate that is a kind of ANOTHER candidate rather than of the parent directly stays in children, and its id goes into that other candidate's children_ids.
3. A listed kind with no matching candidate still becomes a child, with member_ids empty, listed_by set, confidence low.
4. name_ar: the clearest common name, as the books write it. en: a short English rendering. definition_book_id and definition_heading_id: the book and heading whose quoted definition states the child best (prefer a matn over a commentary, the fuller definition over the shorter); use 0 and 0 when no book defines it.
5. Order the children as the most systematic book orders them; keep one book's order rather than mixing. relation: how the child relates to the parent. khilaf: disagreement between books or schools about this child, at most 30 words. note: anything a reviewer should check, at most 30 words.
6. Never invent a definition or a name; everything must come from the bundle. Return nothing but the structured result.`
let tasks = ALL
if (args && args.ids) tasks = tasks.filter(t => args.ids.includes(t.id))
else if (!(args && args.all)) tasks = tasks.filter(t => t.m)
if (args && args.skip) tasks = tasks.slice(args.skip)
if (args && args.limit) tasks = tasks.slice(0, args.limit)
log(`${tasks.length} parents to reconcile`)
phase('Reconcile')
const results = await parallel(tasks.map(t => () => agent(`${RULES}\n\nParent: ${t.n} (id ${t.id}). Bundle file: ${DIR}/${t.f}${t.p[1] > 1 ? `\nThis bundle is PART ${t.p[0]} of ${t.p[1]} of the parent's candidates; reconcile within this part only.` : ''}\nReturn parent_id = "${t.id}".`, { label: `reconcile:${t.n}${t.p[1] > 1 ? '#' + t.p[0] : ''}`, phase: 'Reconcile', schema: SCHEMA, effort: t.kb < 30 ? 'medium' : 'high' })))
const ok = results.filter(Boolean)
log(`${ok.length} of ${tasks.length} returned`)
return ok
'''
js = template.replace("__MANIFEST__", json.dumps(compact, ensure_ascii=False, separators=(",", ":"))).replace("__DIR__", bundles.replace("\\", "/"))
out = os.path.join(root, out_name)
open(out, "w", encoding="utf-8").write(js)
print(out, len(js), "tasks", len(compact), "multi", sum(1 for c in compact if c["m"]))
