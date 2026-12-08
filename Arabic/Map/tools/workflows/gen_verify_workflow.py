"""Generate a verification workflow: one skeptic per reconciled parent.

Usage: python -I -X utf8 gen_verify_workflow.py RECONCILE_OUTPUT_JSON [MORE ...] [--bundles DIR] [--out NAME.js]
Writes verify.js and a folder verify_in/<parent id>.json holding that parent's
reconciliation result, so each skeptic reads only its own case plus the bundle.
"""
import json, os, sys
root = r"C:\Users\IBRAHI~1\AppData\Local\Temp\claude\C--Users-IbrahimMahmoud-Documents-Personal-TurathCollections\3dc1f8ad-7a49-4e76-a1f5-fd37d5c5dd08\scratchpad"
argv = sys.argv[1:]
bundles_dir = os.path.join(root, "bundles")
out_name = "verify.js"
if "--bundles" in argv:
    i = argv.index("--bundles"); bundles_dir = argv[i + 1]; argv = argv[:i] + argv[i + 2:]
if "--out" in argv:
    i = argv.index("--out"); out_name = argv[i + 1]; argv = argv[:i] + argv[i + 2:]
results = []
for src in argv:
    o = json.load(open(src, encoding="utf-8"))
    results += o["result"] if isinstance(o, dict) and "result" in o else o
vin = os.path.join(root, "verify_in")
os.makedirs(vin, exist_ok=True)
tasks = []
for r in results:
    if not r:
        continue
    pid = r["parent_id"]
    f = os.path.join(vin, f"{pid}.json")
    json.dump(r, open(f, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    tasks.append({"id": pid, "n": len(r["children"]), "f": os.path.basename(f)})
template = r'''export const meta = {
  name: 'verify-merges',
  description: 'One skeptic per reconciled parent: refute wrong merges, missed merges, misplaced children and misquoted definitions',
  phases: [{ title: 'Verify', detail: 'one skeptic per parent' }],
}
const VIN = 'C:/Users/IBRAHI~1/AppData/Local/Temp/claude/C--Users-IbrahimMahmoud-Documents-Personal-TurathCollections/3dc1f8ad-7a49-4e76-a1f5-fd37d5c5dd08/scratchpad/verify_in'
const BUNDLES = '__BUNDLES__'
const SECTIONS = 'C:/Users/IBRAHI~1/AppData/Local/Temp/claude/C--Users-IbrahimMahmoud-Documents-Personal-TurathCollections/3dc1f8ad-7a49-4e76-a1f5-fd37d5c5dd08/scratchpad/sections'
const ALL = __TASKS__
const SCHEMA = {
  type: 'object',
  properties: {
    parent_id: { type: 'string' },
    verdict: { type: 'string', enum: ['sound', 'fix', 'redo'] },
    problems: { type: 'array', items: { type: 'object', properties: {
      kind: { type: 'string', enum: ['wrong-merge', 'missed-merge', 'misplaced', 'misquoted', 'wrong-order', 'other'] },
      child: { type: 'string' }, detail: { type: 'string' }, fix: { type: 'string' }, severity: { type: 'string', enum: ['high', 'medium', 'low'] } },
      required: ['kind', 'child', 'detail', 'fix', 'severity'] } },
    notes: { type: 'string' },
  }, required: ['parent_id', 'verdict', 'problems', 'notes'],
}
const RULES = `You are checking one node of a merged Arabic grammar concept tree. A reader reconciled the children of a parent concept across several books. Your job is to REFUTE that work wherever it is wrong.
Read, with the Read tool: (1) the reconciliation result file, (2) the bundle file it was built from (same id under the bundles folder), and (3) where a definition's wording matters, the chapter text under sections/<book_id>/<heading id padded to 4 digits>.txt (or sections/<book_id>/parts/ for long chapters).
Look for: wrong-merge (two candidates merged whose definitions differ in an essential property, or that different books clearly treat as different things); missed-merge (two children that the definitions show to be one concept under other names); misplaced (a child that the definitions show is not a kind, part, property or rule of this parent, or a not_children entry that actually is one); misquoted (a definition_ar that is not the book's wording, or that is attributed to the wrong book or heading); wrong-order (an order that follows no book); other.
Be concrete: name the child, quote the words that prove the problem, and give the smallest fix. If the work is sound, say so with verdict sound and an empty problems list. Do not raise matters of taste. Return nothing but the structured result.`
let tasks = ALL
if (args && args.ids) tasks = tasks.filter(t => args.ids.includes(t.id))
if (args && args.skip) tasks = tasks.slice(args.skip)
if (args && args.limit) tasks = tasks.slice(0, args.limit)
log(`${tasks.length} parents to verify`)
phase('Verify')
const results = await parallel(tasks.map(t => () => agent(`${RULES}\n\nParent id: ${t.id}. Reconciliation result: ${VIN}/${t.f}. Bundle: ${BUNDLES}/${t.f}. Sections root: ${SECTIONS}.`, { label: `verify:${t.id}`, phase: 'Verify', schema: SCHEMA, effort: 'high' })))
const ok = results.filter(Boolean)
log(`${ok.length} verified; ${ok.filter(r => r.verdict !== 'sound').length} need attention`)
return ok
'''
js = template.replace("__TASKS__", json.dumps(tasks, ensure_ascii=False, separators=(",", ":"))).replace("__BUNDLES__", bundles_dir.replace("\\", "/"))
out = os.path.join(root, out_name)
open(out, "w", encoding="utf-8").write(js)
print(out, len(tasks), "parents")
