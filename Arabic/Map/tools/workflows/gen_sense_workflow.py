"""Generate the sense-check workflow: one reader per suspicious concept decides
whether its evidence rows are one concept or several homonyms.

Usage: python -I -X utf8 gen_sense_workflow.py BUNDLE_DIR OUT_JS
Run the script with args {"skip": N, "limit": M} to stay under 1,000 agents a run.
"""
import json
import os
import sys

bdir, out = sys.argv[1], sys.argv[2]
manifest = json.load(open(os.path.join(bdir, "_manifest.json"), encoding="utf-8"))
compact = [{"id": m["id"], "n": m["name"], "f": os.path.basename(m["file"]), "r": m["rows"]} for m in manifest]
template = r'''export const meta = {
  name: 'sense-check',
  description: 'For each concept whose name or placement varies across books, decide whether its rows are one concept or several homonyms',
  phases: [{ title: 'Senses', detail: 'one reader per concept' }],
}
const DIR = '__DIR__'
const ALL = __MANIFEST__
const SCHEMA = {
  type: 'object',
  properties: {
    concept_id: { type: 'string' },
    one_concept: { type: 'boolean' },
    senses: { type: 'array', items: { type: 'object', properties: {
      name_ar: { type: 'string' }, en: { type: 'string' },
      row_ids: { type: 'array', items: { type: 'integer' } },
      parent_ar: { type: 'string' }, note: { type: 'string' } },
      required: ['name_ar', 'en', 'row_ids', 'parent_ar', 'note'] } },
    notes: { type: 'string' },
  }, required: ['concept_id', 'one_concept', 'senses', 'notes'],
}
const RULES = `You are checking one provisional concept of an Arabic grammar concept index (نحو وصرف). Its rows were grouped as one concept only because their names match after removing vowels, hamza forms and the article. Read the file with the Read tool. Each row is one book's entry: the term as written, the chapter it sits in, the parent the book gives it, its quoted definition and listed kinds.
Decide whether ALL rows are one concept, or whether they are two or more different concepts that merely share a written name. Different concepts: different essential properties in the definitions, or different parts of the science (البدل the tabi' vs الإبدال in sarf; إنَّ vs إنْ الشرطية vs إنْ النافية vs أنْ الناصبة; الصرف meaning التنوين vs علم الصرف; عَلِمَ the verb vs العَلَم the proper noun; a heading المؤنث inside the plural chapter meaning جمع المؤنث السالم vs المؤنث the gender). The SAME concept in different roles or placements (المضاف under الإضافة and under المنادى; الفاعل under المرفوعات and under الجملة الفعلية) stays ONE concept: do not split by placement, only by what the thing is.
Return senses: one entry when all rows are one concept (one_concept true), otherwise one entry per distinct concept. Every row id goes in exactly one sense. name_ar: the clearest full name for that sense as the books write it, with vowels where they distinguish it (إنَّ, أنْ). en: short English. parent_ar: the parent most rows of that sense give. note: the property that separates it, at most 25 words. Never invent names or definitions. Return nothing but the structured result.`
let tasks = ALL
if (args && args.ids) tasks = tasks.filter(t => args.ids.includes(t.id))
if (args && args.skip) tasks = tasks.slice(args.skip)
if (args && args.limit) tasks = tasks.slice(0, args.limit)
log(`${tasks.length} concepts to sense-check`)
phase('Senses')
const results = await parallel(tasks.map(t => () => agent(`${RULES}\n\nConcept: ${t.n} (id ${t.id}). File: ${DIR}/${t.f}\nReturn concept_id = "${t.id}".`, { label: `sense:${t.n}`, phase: 'Senses', schema: SCHEMA, effort: t.r >= 8 ? 'high' : 'medium' })))
const ok = results.filter(Boolean)
log(`${ok.length} of ${tasks.length} returned; ${ok.filter(r => !r.one_concept).length} split`)
return ok
'''
js = template.replace("__MANIFEST__", json.dumps(compact, ensure_ascii=False, separators=(",", ":"))).replace("__DIR__", bdir.replace("\\", "/"))
open(out, "w", encoding="utf-8").write(js)
print(out, len(js), "chars;", len(compact), "concepts")
