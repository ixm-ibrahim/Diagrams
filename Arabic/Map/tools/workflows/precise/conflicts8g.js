export const meta = {
  name: 'name-conflict-sweep',
  description: 'Judge every English-name collision group in the Arabic Map, then adversarially verify the flagged ones',
  phases: [
    { title: 'Judge', detail: 'one judge per batch of 12 collision groups' },
    { title: 'Verify', detail: 'one skeptic per flagged group' },
  ],
}
const DIR = 'C:\\Users\\IbrahimMahmoud\\AppData\\Local\\Temp\\claude\\C--Users-IbrahimMahmoud-Documents-Personal-TurathCollections\\29c47476-5794-44c3-aff1-c6736f0af6cf\\scratchpad\\conflict_batches'
const N = 67
const HOUSE = `
House rules of the Arabic Map (a student's bilingual outline of naḥw and ṣarf; files under C:\\Users\\IbrahimMahmoud\\Documents\\Personal\\Diagrams\\Arabic\\Map):
- One Arabic notion has one English name, and one English name stands for one Arabic notion. Two Arabic WORDINGS of one notion (الفعل المجهول / المبني للمفعول / ما لم يسم فاعله) sharing one English is NOT a conflict. One English standing for two notions a grammarian defines differently IS a conflict (the user caught 'Inflectional position' used for both المحل and إعراب الجمل).
- Row headings (type axis, or a kind's folded division, marked src 'row') are criterion headings scoped under their parent; a row called 'Meaning' under several parents is NOT a conflict. A row IS in conflict when its heading equals a glossary term or a kind's name that stands for a different notion.
- Concept cards (src 'concept', 7,474 of them, English in data/english.json) are the book-sourced leaves; a concept whose English equals a spine or glossary NAME but is a different notion is a conflict (the viewer search would merge them). Alternative Arabic names of a concept are listed under other_arabic_names.
- Settled English: الإعراب = inflection (the phenomenon; the exercise is parsing, under review), المحل من الإعراب = inflectional position, المبني = indeclinable, المعرب = declinable, التابع = follower, المتبوع = followed word, الإضافة = annexation, المضاف = annexed noun, المضاف إليه = second noun of the annexation (under review), الظاهر of a noun = overt noun, of a sign = visible, الفاعل = doer, الجملة = sentence (never clause in names), الصرف = full declension (the science: morphology), النحو = syntax, الحرف = particle (letter for حرف الهجاء), الأداة = function word, الركن = essential element, الفضلة = non-essential element, العامل = governor, المعمول = governed word.
- Names are plain English a non-linguist student reads at once; kinds get name-like noun phrases (Genitive follower), rows may describe or ask (Type of sentence opening). No logician's or metaphorical terms.
- To check a definition, the library CLI: python -X utf8 "C:\\Users\\IbrahimMahmoud\\Documents\\Personal\\Diagrams\\Arabic\\TurathKit\\turath.py" --root "C:\\Users\\IbrahimMahmoud\\Documents\\Personal\\TurathCollections\\31 - NahwSarf" search "<phrase>" --phrase --limit 10 --json (no -I; --root before the command). To check whether a proposed English is already taken: grep -ri "<name>" over design/spine-*.json design/glossary.json data/english.json.
- Do NOT edit any file. Return data only.`

const JUDGE_SCHEMA = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          gid: { type: 'string' },
          verdict: { type: 'string', enum: ['same', 'conflict', 'two_englishes', 'two_senses', 'unsure'] },
          notions: { type: 'string', description: 'one line: what notion(s) the members denote' },
          fixes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                at: { type: 'string', description: 'locator: spine id, spine id/row, glossary ar key, or concept slug' },
                src: { type: 'string' },
                from_en: { type: 'string' },
                to_en: { type: 'string' },
                reason: { type: 'string' },
              },
              required: ['at', 'src', 'from_en', 'to_en', 'reason'],
            },
          },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
        },
        required: ['gid', 'verdict', 'notions', 'fixes', 'confidence'],
      },
    },
  },
  required: ['results'],
}
const VERIFY_SCHEMA = {
  type: 'object',
  properties: {
    gid: { type: 'string' },
    upheld: { type: 'boolean', description: 'true only if the conflict (or double English) is real AND the proposed fix is right' },
    verdict: { type: 'string', enum: ['real_fix_right', 'real_fix_wrong', 'not_real'] },
    better: { type: 'string', description: 'the fix to apply, as "at => to_en" lines, or empty' },
    reason: { type: 'string' },
    evidence: { type: 'string', description: 'book ids / records or grep hits that decide it' },
  },
  required: ['gid', 'upheld', 'verdict', 'better', 'reason', 'evidence'],
}

const batches = Array.from({ length: N }, (_, i) => i)
const judged = await pipeline(
  batches,
  i => agent(`${HOUSE}

Your batch: read the JSON file ${DIR}\\batch_${String(i).padStart(2, '0')}.json with python (-X utf8) or cat. It holds up to 12 collision groups. Kinds: A = one English used by two or more spine/glossary NAMES with different Arabic; B = a name and a row heading share one English; C = a name and one or more concept cards share one English; AR = one Arabic term carries two or more different Englishes somewhere in the map (direction 'one Arabic, several English').

For EACH group decide:
- 'same': the members are one notion under variant wording (no fix).
- 'conflict' (A, B, C only): one English stands for two notions. Say which member keeps the English and give a fix for every other member: a plain, titular, untaken English that says the notion (check with grep that it is not already used for something else).
- 'two_englishes' (AR only): one notion with two Englishes by accident; pick the one that follows the house rules and the glossary, and give fixes turning the others into it.
- 'two_senses' (AR only): the Arabic word has two notions (الظاهر of a noun vs of a sign) and the two Englishes are both right; no fix.
- 'unsure' with your best reading.
Be strict about what counts as a different notion: consult the definitions (the member's statement, criterion, glossary note, hangs_under, or the library) before saying 'conflict'; most groups will be 'same'. Return every gid in the batch, in order.`,
    { label: `judge:batch${i}`, phase: 'Judge', schema: JUDGE_SCHEMA }),
  (res, i) => (res && res.results ? res.results.filter(r => r.verdict === 'conflict' || r.verdict === 'two_englishes' || r.verdict === 'unsure').map(r => ({ ...r, batch: i })) : []),
  flagged => parallel(flagged.map(r => () =>
    agent(`${HOUSE}

A judge flagged collision group ${r.gid} (in ${DIR}\\batch_${String(r.batch).padStart(2, '0')}.json; read that file and find the group by gid) as '${r.verdict}', saying: ${r.notions}. Proposed fixes: ${JSON.stringify(r.fixes)}.
Try to REFUTE it. Is this really one English for two notions (or one notion with two accidental Englishes), or just variant wording of one notion? If real, is the proposed English right by the house rules (plain, titular for kinds, untaken: grep the map for it), or is there a better one? Default to not upheld when uncertain. Cite what decides it.`,
      { label: `verify:${r.gid}`, phase: 'Verify', schema: VERIFY_SCHEMA })
      .then(v => ({ judge: r, verify: v }))
  )),
)
const all = judged.flat().filter(Boolean)
const upheld = all.filter(x => x.verify && x.verify.upheld)
const fixWrong = all.filter(x => x.verify && x.verify.verdict === 'real_fix_wrong')
const notReal = all.filter(x => x.verify && x.verify.verdict === 'not_real')
log(`flagged ${all.length}; upheld ${upheld.length}; real but fix wrong ${fixWrong.length}; not real ${notReal.length}`)
return { flagged: all.length, upheld, fixWrong, notReal }