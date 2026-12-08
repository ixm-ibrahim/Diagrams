export const meta = {
  name: 'term-families',
  description: 'Find every term family the per-unit term review decided inconsistently, decide each family as a whole under the rule, check each decision with a student and a scholar',
  phases: [
    { title: 'Find', detail: 'six lenses over the accepted and rejected changes' },
    { title: 'Merge', detail: 'one list of families' },
    { title: 'Decide', detail: 'a judge per family, with a revision round if a skeptic objects' },
  ],
}

const B = args.base      // review dir, forward slashes
const MAP = args.map     // Arabic/Map dir
const GLOSS = args.gloss // glossary dump: "ar = en   #note" lines

const RULE = `THE RULE for the English of an Arabic grammatical term in this map (a map of Arabic naḥw and ṣarf for English-speaking learners, beginners and experts alike). The English must be understood by a student who learns Arabic grammar in English, and accepted by a scholar of Arabic grammar. In order:
(1) Prefer the English name that English-language students of Arabic grammar most often meet in their textbooks and classes, if a scholar accepts it as a name of this Arabic term.
(2) Otherwise the standard scholarly term (Wright, Haywood & Nahmad, Ryding, Badawi–Carter–Gully, Carter's translations), if it is a real English term a student can look up.
(3) Otherwise plain descriptive English that says what the thing is. Never a coined word; transliteration only for particles, letters, patterns and words that have no English (illā, imāla, ilḥāq, rawm).
(4) One Arabic term, one English, everywhere in the map: a term family (a term, its compounds, its opposites and its siblings in the same classification) must use one vocabulary; and two different Arabic terms never share an English where they could be confused (${B}/all-english.tsv lists every English in use with its Arabic).
(5) Change a term only when the new English is clearly better for the student and not worse for the scholar; otherwise keep it. The glossary (${GLOSS}, lines "Arabic = English   #note") records why the current English was chosen and which alternatives were rejected: weigh those reasons, and override them only for a better reason, stated.
(6) Decided already, not to be reopened: الفاعل = Doer (was Agent), نائب الفاعل = Deputy doer, and the same inside compounds.
(7) Names are read in a tree: a heading over kinds should be short and tell a newcomer what lies beneath; sibling headings should share one pattern; every name is in sentence case.`

const CONTEXT = `CONTEXT. A term review of the map's 1,726 English names ran in 44 units; in each unit a student and a scholar read the names, a judge decided changes, and two skeptics (student, scholar) checked each change. Results:
- ${B}/accepted.txt — the 268 changes both skeptics accepted (one per line: unit#i, Arabic | old English -> new English; D = decided by rule 6).
- ${B}/rejected.txt — the 95 changes a skeptic refused (S = the student refused, H = the scholar refused); the map keeps the old English for these unless a family decision overrides.
- ${B}/accepted_brief.txt and ${B}/rejected_brief.txt — the same with the judge's reason and the refusers' reasons (grep by "unit#i" or by the Arabic).
- ${GLOSS} — the glossary: every Arabic term with its current English and the note recording why.
- ${B}/all-english.tsv — every English in use, tab, its Arabic.
- ${MAP}/data/english.json — the English name of every concept (7,349), where compounds built on the terms live; grep it to see how a term is used.
- ${MAP}/design/spine-irab.json, spine-nahw.json, spine-sarf.json — the three outlines (nodes with "ar", "en", "type", "question_en", "children").
The judges worked one unit at a time and could not see each other, so the same term family may have been decided differently in different units, or changed in one place and kept in another.`

const ISSUES = { type: 'object', properties: { issues: { type: 'array', items: { type: 'object', properties: {
  family: { type: 'string', description: 'short name of the family, e.g. "sākin: quiescent / vowelless / unvowelled"' },
  problem: { type: 'string' },
  terms: { type: 'array', items: { type: 'object', properties: { ar: { type: 'string' }, en_now: { type: 'string' }, en_accepted: { type: 'string', description: 'the accepted new English, or "" if unchanged/refused' }, where: { type: 'string', description: 'accepted u-NNN#i, rejected u-NNN#i, glossary, or spine' } }, required: ['ar', 'en_now'] } },
  recommendation: { type: 'string' },
}, required: ['family', 'problem', 'terms', 'recommendation'] } } }, required: ['issues'] }

const FAMILIES = { type: 'object', properties: { families: { type: 'array', items: { type: 'object', properties: {
  name: { type: 'string' }, problem: { type: 'string' },
  terms: { type: 'array', items: { type: 'object', properties: { ar: { type: 'string' }, en_now: { type: 'string' }, en_accepted: { type: 'string' }, where: { type: 'string' } }, required: ['ar', 'en_now'] } },
  options: { type: 'array', items: { type: 'string' } }, notes: { type: 'string' },
}, required: ['name', 'problem', 'terms', 'options'] } } }, required: ['families'] }

const DECISION = { type: 'object', properties: {
  family_reason: { type: 'string' },
  decisions: { type: 'array', items: { type: 'object', properties: { ar: { type: 'string' }, en_now: { type: 'string' }, en_final: { type: 'string' }, reason: { type: 'string' } }, required: ['ar', 'en_now', 'en_final'] } },
}, required: ['family_reason', 'decisions'] }
const VERDICT = { type: 'object', properties: { refuted: { type: 'boolean' }, reason: { type: 'string' } }, required: ['refuted', 'reason'] }

const STUDENT = `You are an English-speaking student of classical Arabic grammar (naḥw and ṣarf), a few years in. You learned from teachers and textbooks that teach in English: the Madinah Arabic books, Fundamentals of Classical Arabic, Arabic Tutor, classes on al-Ājurrūmiyya, Qaṭr al-nadā and the Alfiyya given in English, and English summaries of the classical books. You read Arabic and know the Arabic terms, and you know the English names your teachers and books use for them. You are not a linguist and have not read Wright, Ryding or academic articles.`
const SCHOLAR = `You are a scholar of Arabic grammar who works in English: Wright's Grammar, Haywood & Nahmad, Ryding's Reference Grammar of Modern Standard Arabic, Badawi–Carter–Gully's Modern Written Arabic, Carter's and Owens's studies of the grammatical tradition, Lane's Lexicon, and the English translations of al-Ājurrūmiyya, Qaṭr al-nadā and Ibn ʿAqīl are at your fingertips.`

const LENSES = [
  { key: 'cross-unit', prompt: `Lens: CROSS-UNIT CONSISTENCY. Read both lists in full. Find every case where the same Arabic term, root or word family was rendered with different English in different accepted changes (one unit says "vowelless", another "unvowelled"; one "partly", another "partially"; one "conjugable", another "frozen"; the same Arabic term accepted twice with different wording). Group by family; list every affected term with its unit#i.` },
  { key: 'accepted-vs-kept', prompt: `Lens: CHANGED HERE, KEPT THERE. For every accepted change, check whether a related English stays unchanged somewhere else so that the map would now use two vocabularies for one Arabic family: the kinds beneath a renamed heading (grep the spines), compounds of the term in english.json or the glossary that were not in the change's follow list, the same word kept in a refused change, the opposite term (a renamed X while non-X keeps the old word). Be exhaustive: grep ${MAP}/data/english.json and ${GLOSS} for the OLD English of each accepted change (as a whole word, any case) and report where it survives in the same sense.` },
  { key: 'parallel', prompt: `Lens: PARALLEL STRUCTURE. Sibling headings in a classification should share one pattern. Check the accepted changes against their siblings in the spines (grep the Arabic in ${MAP}/design/spine-*.json and look at the parent's other children): the four case headings المرفوعات / المنصوبات / المجرورات / المجزومات, the headings "X by Y", the numbered steps of the parsing guides, pairs like "Fully ... / Partly ...", and any heading changed to a pattern its siblings do not use. Report each broken pattern with all the sibling names.` },
  { key: 'rule', prompt: `Lens: RULE FIDELITY. Check every accepted change against the rule: (a) rule 3: is the new English a coinage, or a transliteration where a real English exists, or a literal calque no English book uses? (b) rule 4: does the new English equal or closely resemble the English of a different Arabic term in ${B}/all-english.tsv, or does it now make two Arabic terms share one English that a reader could confuse? (c) rule 5: does the glossary note (${GLOSS}) record a reason for the old English that the judge did not answer (for instance a note saying another word was "replaced throughout" under rule 1)? (d) is the new English longer or clumsier than needed for a tree row without a gain in clarity? Report only clear cases, each with the evidence.` },
  { key: 'rejections', prompt: `Lens: THE REFUSED CHANGES. Read ${B}/rejected.txt and the reasons in ${B}/rejected_brief.txt. Find (a) refused changes whose refusal now breaks consistency with an ACCEPTED change of the same family (the family must then be decided as a whole: either the refused one follows or the accepted ones revert), (b) refusals whose stated reason is factually wrong or beside the point, where the judge's change was clearly right, (c) refusals that show the whole family should stay as it was. Group by family.` },
  { key: 'reader', prompt: `Lens: THE READER. The map's owner is an English-speaking student of Arabic grammar, not an expert; they read the names in a tree, one per row, with the Arabic beside each. Read the accepted list as that reader. Flag only clear cases: a new English that would still stop them (unfamiliar, or suggesting a different concept), a new English that is a long sentence where a short standard name exists, or a changed name that no longer matches its siblings in the tree so the row reads oddly. Suggest the plain alternative in each case.` },
]

const findings = (await parallel(LENSES.map(l => () => agent(`${CONTEXT}

${RULE}

${l.prompt}

Use the Read and Grep tools on the files named above. Return your findings as JSON: issues, each with the family, the problem, every affected term (copy each Arabic EXACTLY as it appears in the files, with its current English "en_now" as the map has it before any change, and "en_accepted" when an accepted change proposes a new English), and your recommendation. Write the same JSON to ${B}/families/find-${l.key}.json with the Write tool, then return it.`, { label: `find:${l.key}`, phase: 'Find', schema: ISSUES })))).filter(Boolean)

const allIssues = findings.flatMap(f => f.issues)
log(`${findings.length}/${LENSES.length} lenses done; ${allIssues.length} issues raised`)

const merged = await agent(`${CONTEXT}

Six readers looked at the accepted and refused changes through six lenses and raised these issues (JSON):
${JSON.stringify(allIssues)}

Merge them into ONE list of term families to decide, each family once: join issues about the same family, keep every affected Arabic term (copy the Arabic exactly), with its current English and its accepted new English if any, and record every option the readers proposed. A family is any set of names that must use one vocabulary: a term with its compounds, opposites, siblings and the kinds beneath its heading. Do not decide anything; do not drop an issue because you disagree with it. If one reader's issue is just a single term with no family (one name to fix), keep it as a family of one. Write the result as JSON to ${B}/families/merged.json with the Write tool, then return it.`, { label: 'merge', phase: 'Merge', schema: FAMILIES })

const extra = Array.isArray(args.extra) ? args.extra : []
const families = [...(merged ? merged.families : []), ...extra]
log(`${families.length} families to decide (${extra.length} added by the parent)`)

const decided = await parallel(families.map((f, i) => async () => {
  const tag = `f-${String(i + 1).padStart(2, '0')}`
  const judgePrompt = (objections) => `${CONTEXT}

${RULE}

You are the judge for the term family "${f.name}". The problem: ${f.problem}
Affected terms (Arabic, current English, accepted new English if any, where): ${JSON.stringify(f.terms)}
Options raised by the readers: ${JSON.stringify(f.options)}
${f.notes ? 'Notes: ' + f.notes : ''}
${objections ? '\nA student and a scholar objected to your previous decision (' + objections.join(' | ') + '). Revise where the objection is right; keep what it does not touch; say in family_reason what you changed and why.' : ''}
Read the reasons behind the accepted and refused changes of this family in ${B}/accepted_brief.txt and ${B}/rejected_brief.txt (grep by the Arabic or by unit#i), the glossary notes in ${GLOSS}, and grep ${MAP}/data/english.json and ${B}/all-english.tsv when you need to see a term's compounds or check a collision. Then decide the family AS A WHOLE under the rule: one vocabulary for the family, consistent across every term listed and across compounds. Give en_final for EVERY term in the family, including the ones kept as they are (en_final = en_now) and including refused changes you override for consistency and accepted changes you revert for consistency. Decide also any further Arabic term of this family that you find in the glossary or spines and that must follow (add it with its Arabic copied exactly). Be decisive; prefer the plain, short, standard name; keep sentence case and the map's conventions (transliterated particles and patterns stay lowercase). Write your decision as JSON to ${B}/families/${tag}.judge${objections ? '2' : ''}.json with the Write tool, then return it.`
  let d = await agent(judgePrompt(null), { label: `judge:${tag}`, phase: 'Decide', schema: DECISION })
  if (!d) return null
  const check = async (dec) => parallel([
    () => agent(`${STUDENT}

For the term family "${f.name}" a judge decided these English names (Arabic, current English, final English): ${JSON.stringify(dec.decisions.map(x => [x.ar, x.en_now, x.en_final]))}. The judge's reasoning: ${dec.family_reason}
Try to refute the decision from your own experience as a student: is any final English not a name you were taught or have met for its Arabic term, less clear to you than the current one, or suggestive of some other Arabic concept? Is the family consistent (one vocabulary throughout)? Refute only for a clear reason, stated with the term; a family decision that is consistent and understandable is not refuted because you would have chosen differently.`, { label: `student-check:${tag}`, phase: 'Decide', schema: VERDICT }),
    () => agent(`${SCHOLAR}

For the term family "${f.name}" a judge decided these English names (Arabic, current English, final English): ${JSON.stringify(dec.decisions.map(x => [x.ar, x.en_now, x.en_final]))}. The judge's reasoning: ${dec.family_reason}
The file ${B}/all-english.tsv lists every English the map uses with its Arabic. Try to refute the decision: would a scholar reject any final English as a name of its Arabic term, is any a coinage or a mistranslation, does any collide with the English of a different Arabic term so that a reader could confuse the two, or is the family inconsistent? Refute only for a clear reason, stated with the term.`, { label: `scholar-check:${tag}`, phase: 'Decide', schema: VERDICT }),
  ])
  let [s1, s2] = await check(d)
  let objections = [s1 && s1.refuted ? 'student: ' + s1.reason : null, s2 && s2.refuted ? 'scholar: ' + s2.reason : null].filter(Boolean)
  let round = 1
  if (objections.length) {
    const d2 = await agent(judgePrompt(objections), { label: `judge2:${tag}`, phase: 'Decide', schema: DECISION })
    if (d2) {
      d = d2; round = 2
      ;[s1, s2] = await check(d)
      objections = [s1 && s1.refuted ? 'student: ' + s1.reason : null, s2 && s2.refuted ? 'scholar: ' + s2.reason : null].filter(Boolean)
    }
  }
  return { tag, family: f.name, problem: f.problem, round, decision: d, student_ok: !!s1 && !s1.refuted, scholar_ok: !!s2 && !s2.refuted, objections, student_says: s1 && s1.reason, scholar_says: s2 && s2.reason }
}))

const done = decided.filter(Boolean)
log(`${done.length}/${families.length} families decided; ${done.filter(r => r.student_ok && r.scholar_ok).length} clean, ${done.filter(r => r.objections.length).length} with standing objections`)
return { families: done.length, clean: done.filter(r => r.student_ok && r.scholar_ok).length, results: done }
