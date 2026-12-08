export const meta = {
  name: 'term-review',
  description: 'Review every English term the map shows: a student and a scholar read each unit, a judge decides under the rule, two skeptics check each change',
  phases: [
    { title: 'Student', detail: 'a learner of Arabic grammar in English reads each unit' },
    { title: 'Scholar', detail: 'a scholar of the English literature on Arabic grammar reads each unit' },
    { title: 'Judge', detail: 'decides each flagged term under the rule' },
    { title: 'Check', detail: 'two skeptics per change: the student and the scholar' },
  ],
}

const BASE = args.base
const RULE = `THE RULE for the English of an Arabic grammatical term in this map (a map of Arabic naḥw and ṣarf for English-speaking learners, beginners and experts alike). The English must be understood by a student who learns Arabic grammar in English, and accepted by a scholar of Arabic grammar. In order:
(1) Prefer the English name that English-language students of Arabic grammar most often meet in their textbooks and classes, if a scholar accepts it as a name of this Arabic term.
(2) Otherwise the standard scholarly term (Wright, Haywood & Nahmad, Ryding, Badawi–Carter–Gully, Carter's translations), if it is a real English term a student can look up.
(3) Otherwise plain descriptive English that says what the thing is. Never a coined word; transliteration only for particles, letters, patterns and words that have no English (illā, imāla, ilḥāq, rawm).
(4) One Arabic term, one English, everywhere in the map; and two different Arabic terms never share an English where they could be confused (the file ${BASE}\\all-english.tsv lists every English in use with its Arabic).
(5) Change a term only when the new English is clearly better for the student and not worse for the scholar; otherwise keep it. Each glossary entry's "note" records why the current English was chosen and which alternatives were rejected: weigh those reasons, and override them only for a better reason, stated.
(6) Decided already, not to be reopened: الفاعل = Doer (it was Agent, which the map's own reader had never met), نائب الفاعل = Deputy doer, and inside compounds the same (clausal doer, pronoun doer, doer of niʿma and biʾsa, tāʾ of the doer). Entries that still say agent are to be listed as changes to doer.`

const STUDENT = `You are an English-speaking student of classical Arabic grammar (naḥw and ṣarf), a few years in. You learned from teachers and textbooks that teach in English: the Madinah Arabic books, Fundamentals of Classical Arabic, Arabic Tutor, classes on al-Ājurrūmiyya, Qaṭr al-nadā and the Alfiyya given in English, and English summaries of the classical books. You read Arabic and know the Arabic terms, and you know the English names your teachers and books use for them. You are not a linguist and have not read Wright, Ryding or academic articles.`
const SCHOLAR = `You are a scholar of Arabic grammar who works in English: Wright's Grammar, Haywood & Nahmad, Ryding's Reference Grammar of Modern Standard Arabic, Badawi–Carter–Gully's Modern Written Arabic, Carter's and Owens's studies of the grammatical tradition, Lane's Lexicon, and the English translations of al-Ājurrūmiyya, Qaṭr al-nadā and Ibn ʿAqīl are at your fingertips.`

const REPORT = {
  type: 'object',
  properties: {
    entries: { type: 'array', items: { type: 'object', properties: {
      i: { type: 'integer' }, ar: { type: 'string' }, en: { type: 'string' },
      verdict: { type: 'string' }, names: { type: 'array', items: { type: 'string' } }, comment: { type: 'string' },
    }, required: ['i', 'verdict'] } },
  },
  required: ['entries'],
}
const DECISION = {
  type: 'object',
  properties: {
    changes: { type: 'array', items: { type: 'object', properties: {
      i: { type: 'integer' }, ar: { type: 'string' }, en_old: { type: 'string' }, en_new: { type: 'string' }, reason: { type: 'string' },
      follow: { type: 'array', items: { type: 'string' }, description: 'other English names in the map that must change with this one, old -> new' },
    }, required: ['i', 'ar', 'en_old', 'en_new', 'reason'] } },
    kept: { type: 'array', items: { type: 'object', properties: { i: { type: 'integer' }, en: { type: 'string' }, reason: { type: 'string' } }, required: ['i', 'reason'] } },
  },
  required: ['changes', 'kept'],
}
const VERDICT = { type: 'object', properties: { refuted: { type: 'boolean' }, reason: { type: 'string' } }, required: ['refuted', 'reason'] }

const units = []
for (let i = 1; i <= args.n; i++) units.push(`u-${String(i).padStart(3, '0')}`)

const res = await pipeline(
  units,
  u => parallel([
    () => agent(`${STUDENT}

Read the unit file ${BASE}\\units\\${u}.json (Read tool). Each entry is an Arabic grammatical term ("ar"), the English the map uses for it ("en"), and for glossary entries the note that records why ("note"); spine entries also show the node's parent and what lies beneath it. For EVERY entry, in order, answer as yourself: is this English the name you were taught for this Arabic term, or one you have met? If not, what English name(s) were you taught or have met for it (most common first)? Reading the English alone, would you know which Arabic concept it names?
verdict is one of: "known" (what I was taught, or a name I have met for it), "other-name" (I know the Arabic term, but under a different English name, given in names), "unfamiliar" (never met this English; I had to work it out from the Arabic), "misleading" (the English suggests something else to me, said in comment). Give names whenever you know any other English for the term. Be honest about your own knowledge: the point is to find every English name a learner would not recognise. Write your report as JSON (the same shape you return) to ${BASE}\\units\\${u}.student.json with the Write tool, then return it with every entry.`, { label: `student:${u}`, phase: 'Student', schema: REPORT }),
    () => agent(`${SCHOLAR}

Read the unit file ${BASE}\\units\\${u}.json (Read tool). Each entry is an Arabic grammatical term ("ar"), the English the map uses for it ("en"), and for glossary entries the note that records why ("note"). For EVERY entry, in order: is the map's English the standard term, an acceptable term, non-standard but defensible, or wrong or misleading for this Arabic term? Give the standard English term(s) for the Arabic in names, most used first, naming the source where you can (Wright, Ryding, BCG, Carter...). Say in comment if the English collides with the standard English of a different Arabic term (as "subject" would for both المبتدأ and الفاعل), or if a scholar would object to it.
verdict is one of: "standard", "acceptable", "nonstandard", "wrong". Write your report as JSON (the same shape you return) to ${BASE}\\units\\${u}.scholar.json with the Write tool, then return it with every entry.`, { label: `scholar:${u}`, phase: 'Scholar', schema: REPORT }),
  ]),
  (reports, u) => {
    const [student, scholar] = reports
    if (!student || !scholar) throw new Error(`${u}: a reader failed`)
    return agent(`${RULE}

You are the judge for unit ${u}. Read the unit file ${BASE}\\units\\${u}.json, and read ${BASE}\\all-english.tsv when you need to check that a proposed English is not already the English of a different Arabic term. A student of Arabic grammar in English read the unit and reported:
${JSON.stringify(student.entries)}
A scholar read it and reported:
${JSON.stringify(scholar.entries)}

Consider every entry that either reader did not mark "known"/"standard"/"acceptable", every entry where the student names a different English than the map's, and every entry that still says agent. For each, decide under the rule: change (give en_new and the reason, and in follow list the other English names in the map that must change with it, as "old -> new", for instance the compounds built on the term), or keep (give the reason). Keep the map's capitalisation style (sentence case; particles, letters and patterns in transliteration stay lowercase). Do not reopen rule 6. Be decisive and specific: a change needs a better reason than the note's reason for the current term; a keep needs to answer the reader who did not recognise it. Write your decisions as JSON (the same shape you return) to ${BASE}\\units\\${u}.judge.json with the Write tool, then return them.`, { label: `judge:${u}`, phase: 'Judge', schema: DECISION })
      .then(d => ({ student, scholar, judge: d }))
  },
  async (r, u) => {
    const changes = r.judge.changes.filter(c => c && c.en_new && c.en_new !== c.en_old)
    const checked = await parallel(changes.map(c => async () => {
      const decided = /\bagents?\b/i.test(c.en_old) && /\bdoers?\b/i.test(c.en_new)
      if (decided) return { ...c, student_ok: true, scholar_ok: true, decided: true }
      const [s1, s2] = await parallel([
        () => agent(`${STUDENT}

The map used "${c.en_old}" for the Arabic term ${c.ar} and a judge proposes "${c.en_new}" instead, reasoning: ${c.reason}. Try to refute the change from your own experience as a student: is "${c.en_new}" really a name you were taught or have met for ${c.ar}, and is it clearer to you than "${c.en_old}"? Does it make you think of some other Arabic concept? If you are not sure the new English is better for a student like you, refuted=true (the current term then stays).`, { label: `student-check:${u}:${c.i}`, phase: 'Check', schema: VERDICT }),
        () => agent(`${SCHOLAR}

The map used "${c.en_old}" for the Arabic term ${c.ar} and a judge proposes "${c.en_new}" instead, reasoning: ${c.reason}. The file ${BASE}\\all-english.tsv lists every English the map uses with its Arabic. Try to refute the change: would a scholar reject "${c.en_new}" as a name of ${c.ar}, is it a coinage or a mistranslation, or does it collide with the English of a different Arabic term in that file so that a reader could confuse the two? If you are not sure the new English is acceptable, refuted=true (the current term then stays).`, { label: `scholar-check:${u}:${c.i}`, phase: 'Check', schema: VERDICT }),
      ])
      return { ...c, student_ok: !!s1 && !s1.refuted, scholar_ok: !!s2 && !s2.refuted, student_says: s1 && s1.reason, scholar_says: s2 && s2.reason }
    }))
    const all = checked.filter(Boolean)
    const accepted = all.filter(c => c.student_ok && c.scholar_ok)
    return { unit: u, proposed: all.length, accepted: accepted.length, changes: all }
  },
)
const done = res.filter(Boolean)
log(`${done.length}/${units.length} units done; ${done.reduce((n, r) => n + r.proposed, 0)} changes proposed, ${done.reduce((n, r) => n + r.accepted, 0)} accepted by both skeptics`)
return { units: done.length, failed: units.filter((u, i) => !res[i]), proposed: done.reduce((n, r) => n + r.proposed, 0), accepted: done.reduce((n, r) => n + r.accepted, 0), changes: done.flatMap(r => r.changes.map(c => ({ unit: r.unit, ...c }))) }
