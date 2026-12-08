"""Generate the repair workflow: for every parent the skeptic flagged, one agent
rewrites the reconciliation applying the confirmed problems.

Usage: python -I -X utf8 gen_fix_workflow.py VERIFY_OUTPUT_JSON [MORE ...] [--bundles DIR] [--out NAME.js]
Reads verify_in/<id>.json (the reconciliation) and writes fix_in/<id>.json
(the skeptic's problems), then fix.js.
"""
import json, os, sys
root = r"C:\Users\IBRAHI~1\AppData\Local\Temp\claude\C--Users-IbrahimMahmoud-Documents-Personal-TurathCollections\3dc1f8ad-7a49-4e76-a1f5-fd37d5c5dd08\scratchpad"
argv = sys.argv[1:]
bundles_dir = os.path.join(root, "bundles")
out_name = "fix.js"
if "--bundles" in argv:
    i = argv.index("--bundles"); bundles_dir = argv[i + 1]; argv = argv[:i] + argv[i + 2:]
if "--out" in argv:
    i = argv.index("--out"); out_name = argv[i + 1]; argv = argv[:i] + argv[i + 2:]
results = []
for src in argv:
    o = json.load(open(src, encoding="utf-8"))
    results += o["result"] if isinstance(o, dict) and "result" in o else o
fin = os.path.join(root, "fix_in")
os.makedirs(fin, exist_ok=True)
tasks = []
for r in results:
    if not r or r.get("verdict") == "sound" or not r.get("problems"):
        continue
    pid = r["parent_id"]
    json.dump(r, open(os.path.join(fin, f"{pid}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    tasks.append({"id": pid, "f": f"{pid}.json", "n": len(r["problems"])})
template = r'''export const meta = {
  name: 'repair-merges',
  description: 'Rewrite each flagged reconciliation applying the skeptic\'s confirmed problems',
  phases: [{ title: 'Repair', detail: 'one agent per flagged parent' }],
}
const VIN = 'C:/Users/IBRAHI~1/AppData/Local/Temp/claude/C--Users-IbrahimMahmoud-Documents-Personal-TurathCollections/3dc1f8ad-7a49-4e76-a1f5-fd37d5c5dd08/scratchpad/verify_in'
const FIN = 'C:/Users/IBRAHI~1/AppData/Local/Temp/claude/C--Users-IbrahimMahmoud-Documents-Personal-TurathCollections/3dc1f8ad-7a49-4e76-a1f5-fd37d5c5dd08/scratchpad/fix_in'
const BUNDLES = '__BUNDLES__'
const SECTIONS = 'C:/Users/IBRAHI~1/AppData/Local/Temp/claude/C--Users-IbrahimMahmoud-Documents-Personal-TurathCollections/3dc1f8ad-7a49-4e76-a1f5-fd37d5c5dd08/scratchpad/sections'
const ALL = __TASKS__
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
      children_ids: { type: 'array', items: { type: 'string' }, description: 'ids of other children of this parent that nest under this child instead' },
      khilaf: { type: 'string' }, note: { type: 'string' }, confidence: { type: 'string', enum: ['high', 'medium', 'low'] } },
      required: ['name_ar', 'en', 'names', 'member_ids', 'listed_by', 'definition_book_id', 'definition_heading_id', 'relation', 'children_ids', 'khilaf', 'note', 'confidence'] } },
    not_children: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, reason: { type: 'string' } }, required: ['id', 'reason'] } },
    same_as_parent: { type: 'array', items: { type: 'string' } },
    applied: { type: 'array', items: { type: 'string' } },
    rejected: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string' },
  }, required: ['parent_id', 'parent_extra_names', 'children', 'not_children', 'same_as_parent', 'applied', 'rejected', 'notes'],
}
const RULES = `You are repairing one node of a merged Arabic grammar concept tree. Read, with the Read tool: the reconciliation result (verify_in), the skeptic's problems about it (fix_in), and the bundle it came from (bundles); open the chapter texts under sections/<book_id>/ when a wording is in question.
Return the corrected reconciliation in the same shape. Apply each problem whose evidence you confirm in the texts and list it in applied; reject a problem only when the texts contradict it and list it in rejected with the reason. When a problem says one child should nest under another, keep both in children and put the nested child's member id (or its name_ar when it has no id) in the outer child's children_ids. Never invent names or definitions; every wording must come from the bundle or the chapter texts. Return nothing but the structured result.`
let tasks = ALL
if (args && args.ids) tasks = tasks.filter(t => args.ids.includes(t.id))
if (args && args.skip) tasks = tasks.slice(args.skip)
if (args && args.limit) tasks = tasks.slice(0, args.limit)
log(`${tasks.length} parents to repair`)
phase('Repair')
const results = await parallel(tasks.map(t => () => agent(`${RULES}\n\nParent id: ${t.id}. Reconciliation: ${VIN}/${t.f}. Problems: ${FIN}/${t.f}. Bundle: ${BUNDLES}/${t.f}. Sections root: ${SECTIONS}.`, { label: `repair:${t.id}`, phase: 'Repair', schema: SCHEMA, effort: 'high' })))
return results.filter(Boolean)
'''
js = template.replace("__TASKS__", json.dumps(tasks, ensure_ascii=False, separators=(",", ":"))).replace("__BUNDLES__", bundles_dir.replace("\\", "/"))
out = os.path.join(root, out_name)
open(out, "w", encoding="utf-8").write(js)
print(out, len(tasks), "parents to repair")
