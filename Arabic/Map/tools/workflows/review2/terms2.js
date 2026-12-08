export const meta = {
  name: 'term-review-2',
  description: 'Second term review: translate the transliterations, allow compact word order and exact coinages, record every alternative English name; a panel decides the recurring transliterated words, a lexicographer lists candidates, a judge decides each name, skeptics check each change',
  phases: [
    { title: 'Words', detail: 'sort the transliterated words: particles, names, patterns, or technical terms' },
    { title: 'Panel', detail: 'three proposers, a judge and two skeptics on the technical terms' },
    { title: 'Candidates', detail: 'a lexicographer lists the English names in use for every entry' },
    { title: 'Judge', detail: 'decides each name under the amended rule, recording the alternatives' },
    { title: 'Check', detail: 'a student and a scholar skeptic per change' },
    { title: 'Consistency', detail: 'one reader over all the changes, for families decided two ways' },
  ],
}

const BASE = args.base

const STUDENT = `You are an English-speaking student of classical Arabic grammar (naḥw and ṣarf), a few years in. You learned from teachers and textbooks that teach in English: the Madinah Arabic books, Fundamentals of Classical Arabic, Arabic Tutor, classes on al-Ājurrūmiyya, Qaṭr al-nadā and the Alfiyya given in English, and English summaries of the classical books. You read Arabic and know the Arabic terms, and you know the English names your teachers and books use for them. You are not a linguist.`
const SCHOLAR = `You are a scholar of Arabic grammar who works in English: Wright's Grammar, Haywood & Nahmad, Ryding's Reference Grammar of Modern Standard Arabic, Badawi–Carter–Gully's Modern Written Arabic, Fischer, the Encyclopedia of Arabic Language and Linguistics, Carter's and Owens's studies of the grammatical tradition, Lane's Lexicon, and the English translations of al-Ājurrūmiyya, Qaṭr al-nadā, Ibn ʿAqīl and the Mufaṣṣal are at your fingertips.`
const TRANSLATOR = `You are a translator of classical Arabic grammar texts into English (in the line of the translators of al-Ājurrūmiyya, Qaṭr al-nadā, Ibn ʿAqīl's commentary and Howell's Arabic Grammar), who renders every technical term in English, coining a transparent English word when none exists, and keeps transliteration only for the names of letters, particles, patterns and words.`
const LEXICOGRAPHER = `You are a lexicographer of the English terminology of Arabic grammar: for any Arabic grammatical term you can list the English names actually in use for it, where each is used (the English-language courses: Madinah, Fundamentals of Classical Arabic, Arabic Tutor, Ājurrūmiyya and Alfiyya classes in English; the grammars: Wright, Haywood & Nahmad, Ryding, Badawi–Carter–Gully, Fischer, Thackston, Abu-Chacra, Alhawary; the reference works: the Encyclopedia of Arabic Language and Linguistics, Lane, Carter, Owens, Versteegh; the translations of the classical texts), and the literal translation. You never invent a source: a rendering you cannot place is marked 'descriptive' or 'literal'.`

const RULE = `THE RULE for the English of an Arabic grammatical term in this map (a map of Arabic naḥw and ṣarf for an English-speaking student who reads Arabic and knows the Arabic terms; the English is there so that the map can be read in English). In order:
(1) TRANSLATE. The English of a term is a translation of it or its established English equivalent. Transliteration is kept only for what has no translation because it is a name: the names of letters and vowel marks (wāw, tāʾ marbūṭa, hamza, fatḥa), particles and specific words (illā, qad, kāna and its sisters, niʿma), patterns (faʿala, fuʿayl), mnemonics (saʾaltumūnīhā), proper names and dialects. A technical term that can be translated is translated even where English-language courses use the transliteration: الاسم المقصور is not 'the maqṣūr noun'. The panel's decisions on the recurring transliterated words are given below and are binding: apply each to every name that contains the word, keeping the rest of the name as it is.
(2) Among translations, prefer the one that students of Arabic grammar meet in their English-language courses and textbooks, if a scholar accepts it as a name of this term; else the scholarly standard (Wright, Haywood & Nahmad, Ryding, Badawi–Carter–Gully, Fischer, the EALL); else plain descriptive English that says what the thing is.
(3) A new English word (a coinage built from English parts, as 'nunation' once was, or 'vowellessness') is allowed when it is more exact than any English in use and its meaning is transparent; the user prefers exactness to familiarity where the two conflict. State the reason.
(4) Prefer the compact form when it is as clear as the longer one: 'Genitive nouns' rather than 'Nouns in the genitive', 'Nominative words' rather than 'Words in the nominative', 'Jussive verbs' rather than 'Verbs in the jussive', 'Pronoun doer' rather than 'Doer that is a pronoun'. Established 'X of Y' names stay (Noun of kāna, Predicate of inna, Alif of the shortened noun). Sibling headings share one pattern.
(5) One Arabic term, one English, everywhere; two different Arabic terms never share an English where they could be confused (the file ${BASE}\\all-english.tsv lists every English in use with its Arabic).
(6) Change only when the new English is clearly better under rules 1 to 4 and not worse for a scholar; otherwise keep. The glossary note records why the current English was chosen: weigh it, and override it only for a better reason, stated. Decided already and not to be reopened except where rule 1 or 4 applies: الفاعل Doer and نائب الفاعل Deputy doer; الساكن vowelless; الحذف deletion; الترخيم truncation; الزوائد additional letters; الصفة المشبهة assimilated adjective; المتصرف and الجامد conjugable and non-conjugable; الاسم الموصول relative pronoun; فعل الشرط and جواب الشرط verb of the condition and answer to the condition; المصدر verbal noun ('gerund' is recorded as an alternative, not chosen: a gerund is a verb form, the maṣdar a noun).
(7) Every entry, changed or not, records its ALTERNATIVES: the other English names in use for the term in the literature and the courses, each with its source; the literal translation when it differs; the earlier map name when the entry changes; and any exact coinage set aside. The user will choose among them later, so list every real candidate and nothing invented. Keep the map's capitalisation (sentence case; transliterated particles, letters and patterns lowercase).`

const WORDS = { type: 'object', properties: { words: { type: 'array', items: { type: 'object', properties: {
  word: { type: 'string' }, kind: { type: 'string', enum: ['particle', 'word', 'name', 'verb', 'pattern', 'letter', 'mnemonic', 'term', 'other'] }, ar: { type: 'string' },
}, required: ['word', 'kind'] } } }, required: ['words'] }
const PROPOSAL = { type: 'object', properties: { terms: { type: 'array', items: { type: 'object', properties: {
  word: { type: 'string' }, ar: { type: 'string' }, translate: { type: 'boolean' }, en: { type: 'string' }, reason: { type: 'string' },
  alternatives: { type: 'array', items: { type: 'string' } },
}, required: ['word', 'translate', 'reason'] } } }, required: ['terms'] }
const OBJECTIONS = { type: 'object', properties: { objections: { type: 'array', items: { type: 'object', properties: { word: { type: 'string' }, reason: { type: 'string' } }, required: ['word', 'reason'] } } }, required: ['objections'] }
const CANDIDATES = { type: 'object', properties: { entries: { type: 'array', items: { type: 'object', properties: {
  i: { type: 'integer' }, ar: { type: 'string' }, candidates: { type: 'array', items: { type: 'object', properties: { en: { type: 'string' }, src: { type: 'string' } }, required: ['en', 'src'] } },
  literal: { type: 'string' }, note: { type: 'string' },
}, required: ['i', 'candidates'] } } }, required: ['entries'] }
const DECISION = { type: 'object', properties: { entries: { type: 'array', items: { type: 'object', properties: {
  i: { type: 'integer' }, ar: { type: 'string' }, en_old: { type: 'string' }, en_new: { type: 'string' }, changed: { type: 'boolean' }, panel: { type: 'boolean' },
  reason: { type: 'string' }, alternatives: { type: 'array', items: { type: 'object', properties: { en: { type: 'string' }, src: { type: 'string' } }, required: ['en', 'src'] } },
  follow: { type: 'array', items: { type: 'string' } },
}, required: ['i', 'ar', 'en_old', 'en_new', 'changed', 'reason', 'alternatives'] } } }, required: ['entries'] }
const VERDICT = { type: 'object', properties: { refuted: { type: 'boolean' }, reason: { type: 'string' } }, required: ['refuted', 'reason'] }
const FIXES = { type: 'object', properties: {
  fixes: { type: 'array', items: { type: 'object', properties: { ar: { type: 'string' }, en_now: { type: 'string' }, en_fix: { type: 'string' }, reason: { type: 'string' } }, required: ['ar', 'en_now', 'en_fix', 'reason'] } },
  families: { type: 'array', items: { type: 'object', properties: { family: { type: 'string' }, decision: { type: 'string' } }, required: ['family', 'decision'] } },
}, required: ['fixes', 'families'] }

// ---- phase 1: sort the transliterated words
phase('Words')
const slices = [[0, 191], [191, 382], [382, 600]]
const sorted = await parallel(slices.map(([a, b], k) => () => agent(`${SCHOLAR}

Read ${BASE}\\translit.json (Read tool): its "terms" array lists every transliterated word the map's English uses, with examples. Take the words at positions ${a} to ${b - 1} of that array (0-based) and sort each: "particle" (a particle or a specific word of the language used as a name: lā, illā, kāna, niʿma, dhū), "word" (another specific Arabic word quoted as a word), "name" (a person, tribe, place or dialect), "verb" (a verb cited as a word), "pattern" (a morphological pattern the automatic sort missed), "letter" (a letter or vowel mark name), "mnemonic" (saʾaltumūnīhā and the like), "term" (a technical term of grammar or phonology that could be translated into English: maqṣūr, ilḥāq, imāla, iʿrāb, naṣb, khilāf, muṭāwaʿa, bāb in the sense of a verb class…), "other". Give "ar" (the Arabic) for every "term". Return every word of your slice.`, { label: `words:${k + 1}`, phase: 'Words', schema: WORDS })))
const termWords = sorted.filter(Boolean).flatMap(r => r.words).filter(w => w.kind === 'term')
log(`${termWords.length} technical words for the panel`)

// ---- phase 2: the panel on the technical words
phase('Panel')
const panelTask = `The map's English still uses these transliterated technical terms (the list gives each with its Arabic; ${BASE}\\translit.json has, for each word, how often it appears in names and in page prose and example names): ${JSON.stringify(termWords.map(w => ({ word: w.word, ar: w.ar || '' })))}
The user wants them TRANSLATED wherever a translation exists ('why not just translate them?'), and accepts a new English word when it is more exact than the English in use, as long as it is transparent. For each word decide: translate=true with the English that will replace the word in every name and page (for a word that is a noun in some names and an adjective in others, give the noun and the adjective, 'shortened noun' / 'shortened'), or translate=false when the word is really a name with no translation (then say why, and still give in alternatives the best translation attempts, which the map will show as alternatives). Give the reason and up to four alternatives with their users (Wright, EALL, courses, literal). Mind that the English must not collide with the English of another Arabic term already in the map (${BASE}\\all-english.tsv lists every English in use with its Arabic): 'substitution' is taken by الإبدال, 'deletion' by الحذف, 'appended' by الملحق, 'indeclinable' by المبني.`
const props = await parallel([
  () => agent(`${STUDENT}\n\n${panelTask}\nAnswer as the student: which translation would you understand at once, and which transliterations did your courses leave untranslated and why?`, { label: 'propose:student', phase: 'Panel', schema: PROPOSAL }),
  () => agent(`${SCHOLAR}\n\n${panelTask}\nAnswer as the scholar: which English do the grammars and the EALL use, and which word has no accepted English?`, { label: 'propose:scholar', phase: 'Panel', schema: PROPOSAL }),
  () => agent(`${TRANSLATOR}\n\n${panelTask}\nAnswer as the translator: render every word you can, exactly, and say which you would leave as a name.`, { label: 'propose:translator', phase: 'Panel', schema: PROPOSAL }),
])
const judgePanel = (extra) => agent(`${RULE}

You are the judge of the panel on the recurring transliterated words. ${panelTask}
Three proposers answered. The student: ${JSON.stringify(props[0] && props[0].terms)}
The scholar: ${JSON.stringify(props[1] && props[1].terms)}
The translator: ${JSON.stringify(props[2] && props[2].terms)}
${extra}
Decide every word under the rule (rule 1 first: translate what can be translated; rules 2 and 3 choose among the translations; rule 5 bars collisions). The English you give for translate=true will be substituted mechanically into every name and page that contains the word, so give the exact form(s): for a word used as a noun and as an adjective give both, 'shortened noun; shortened' (noun form first), and name in "reason" any compound where the substitution must read differently. Write your decisions as JSON (the same shape you return) to ${BASE}\\panel.json with the Write tool, then return them.`, { label: 'panel:judge', phase: 'Panel', schema: PROPOSAL })
let panel = await judgePanel('')
const objections = await parallel([
  () => agent(`${STUDENT}\n\nA judge decided how the map will render these transliterated words: ${JSON.stringify(panel && panel.terms)}\nTry to refute any decision that would mislead a student like you (the English suggests another concept, or is opaque where the transliteration was at least a known name) or that leaves untranslated a word that has a good English. Only real objections, each with the word and the reason.`, { label: 'panel-check:student', phase: 'Panel', schema: OBJECTIONS }),
  () => agent(`${SCHOLAR}\n\nA judge decided how the map will render these transliterated words: ${JSON.stringify(panel && panel.terms)}\nThe file ${BASE}\\all-english.tsv lists every English in use with its Arabic. Try to refute any decision that is a mistranslation, a false equivalent, a collision with the English of another Arabic term, or an opaque coinage, and any 'keep' where the grammars do have an English. Only real objections, each with the word and the reason.`, { label: 'panel-check:scholar', phase: 'Panel', schema: OBJECTIONS }),
])
const objs = objections.filter(Boolean).flatMap(o => o.objections)
if (objs.length) {
  log(`${objs.length} objections to the panel, one revision`)
  panel = await judgePanel(`Your first decisions drew these objections from the two skeptics: ${JSON.stringify(objs)}. Revise where an objection is right, keep where it is not, and say which in the reasons.`)
}
const panelText = JSON.stringify((panel && panel.terms) || [])
log(`panel: ${((panel && panel.terms) || []).filter(t => t.translate).length} words translated, ${((panel && panel.terms) || []).filter(t => !t.translate).length} kept`)

// ---- phases 3 to 5: every unit
const units = []
for (let i = 1; i <= args.n; i++) units.push(`u-${String(i).padStart(3, '0')}`)

const res = await pipeline(
  units,
  u => agent(`${LEXICOGRAPHER}

Read the unit file ${BASE}\\units\\${u}.json (Read tool). Each entry is an Arabic grammatical term ("ar") with the English the map uses for it ("en"); glossary entries carry the note that records why ("note") and the alternatives already on record ("on_record"); spine entries show the node's parent and what lies beneath it. For EVERY entry, in order, list the English names in use for this Arabic term (up to six, most used first), each with a short source tag ("Wright", "Ryding", "H&N", "BCG", "EALL", "Madinah course", "Ājurrūmiyya classes", "Lane", "translations of Ibn ʿAqīl", "literal", "descriptive"...), including the map's own English when it is in use somewhere and the on_record ones you can confirm; give the literal translation in "literal" when it differs from all of them. Write the result as JSON (the same shape you return) to ${BASE}\\units\\${u}.cand.json with the Write tool, then return it with every entry.`, { label: `candidates:${u}`, phase: 'Candidates', schema: CANDIDATES }),
  (cand, u) => {
    if (!cand) throw new Error(`${u}: lexicographer failed`)
    return agent(`${RULE}

THE PANEL'S DECISIONS on the recurring transliterated words (binding; "en" is the English that replaces the word, noun form first; translate=false means the word stays, as a name): ${panelText}

You are the judge for unit ${u}. Read the unit file ${BASE}\\units\\${u}.json, and read ${BASE}\\all-english.tsv when you need to check that a proposed English is not already the English of a different Arabic term. A lexicographer listed the English names in use for every entry: ${JSON.stringify(cand.entries)}

Decide EVERY entry of the unit, in order, and return every one: en_new (equal to en_old when kept), changed, the reason (one sentence for a keep, the rule-based reason for a change), the alternatives with sources (rule 7: every real candidate not chosen, the literal rendering, the earlier map name when changed), and for a change the compounds in the map that must change with it in "follow" ("old -> new"). Set panel=true on a change that is only the panel's word substitution (the mechanical replacement of a transliterated word by its decided English, nothing else changed); such changes are not re-checked. Do not reopen rule 6. Write your decisions as JSON (the same shape you return) to ${BASE}\\units\\${u}.judge.json with the Write tool, then return them.`, { label: `judge:${u}`, phase: 'Judge', schema: DECISION })
      .then(d => ({ cand, judge: d }))
  },
  async (r, u) => {
    const entries = (r.judge && r.judge.entries) || []
    const changes = entries.filter(c => c && c.changed && c.en_new && c.en_new !== c.en_old)
    const checked = await parallel(changes.map(c => async () => {
      if (c.panel) return { ...c, student_ok: true, scholar_ok: true }
      const [s1, s2] = await parallel([
        () => agent(`${STUDENT}

The map used "${c.en_old}" for the Arabic term ${c.ar} and a judge proposes "${c.en_new}" instead, reasoning: ${c.reason}. The map's rule now prefers a translation of the Arabic term to a transliteration even when courses use the transliteration, allows a transparent new English word when it is more exact, and prefers the compact form of a name when it is as clear. Try to refute the change as a student: reading "${c.en_new}" alone, would you take it for some other Arabic concept, or fail to see which concept it names where "${c.en_old}" told you? Is it clearly worse for a student like you? Unfamiliarity alone is not a reason when the new English translates the Arabic. refuted=true only for a real problem, stated.`, { label: `student-check:${u}:${c.i}`, phase: 'Check', schema: VERDICT }),
        () => agent(`${SCHOLAR}

The map used "${c.en_old}" for the Arabic term ${c.ar} and a judge proposes "${c.en_new}" instead, reasoning: ${c.reason}. The map's rule now prefers a translation of the Arabic term to a transliteration, allows a transparent new English word when it is more exact than any in use, and prefers the compact form of a name when it is as clear. The file ${BASE}\\all-english.tsv lists every English the map uses with its Arabic. Try to refute the change: is "${c.en_new}" a mistranslation or a false equivalent of ${c.ar}, does it collide with the English of a different Arabic term in that file, is it a coinage whose meaning is not transparent, or is it worse than "${c.en_old}" for a scholar? Unfamiliarity alone is not a reason. refuted=true only for a real problem, stated.`, { label: `scholar-check:${u}:${c.i}`, phase: 'Check', schema: VERDICT }),
      ])
      return { ...c, student_ok: !!s1 && !s1.refuted, scholar_ok: !!s2 && !s2.refuted, student_says: s1 && s1.reason, scholar_says: s2 && s2.reason }
    }))
    const all = checked.filter(Boolean)
    const accepted = all.filter(c => c.student_ok && c.scholar_ok)
    return { unit: u, entries: entries.length, proposed: all.length, accepted: accepted.length, changes: all }
  },
)
const done = res.filter(Boolean)
const acceptedAll = done.flatMap(r => r.changes.filter(c => c.student_ok && c.scholar_ok).map(c => ({ unit: r.unit, ar: c.ar, old: c.en_old, new: c.en_new, panel: !!c.panel })))
log(`${done.length}/${units.length} units; ${done.reduce((n, r) => n + r.proposed, 0)} changes proposed, ${acceptedAll.length} accepted`)

// ---- phase 6: consistency over all accepted changes
phase('Consistency')
const compact = acceptedAll.filter(c => !c.panel).map(c => `${c.ar} | ${c.old} -> ${c.new}`).join('\n')
const fixes = await agent(`${RULE}

THE PANEL'S DECISIONS: ${panelText}

Forty-three judges, each seeing one unit of forty names, accepted these changes (Arabic | old English -> new English; the panel's mechanical word substitutions are left out):
${compact}

The file ${BASE}\\all-english.tsv lists every English the map used before these changes, with its Arabic. Read through the changes as one set and find what single-unit judges cannot see: the same term family decided two ways in two units (one judge compacting 'X in the Y' and another keeping it; one translating a word one way and another another way); sibling headings that lose their shared pattern; a change that collides with an English kept elsewhere; a change whose "follow" compounds were not changed in another unit. For each, give the fix as the Arabic, the English now accepted, and the English it should be, with the reason; and list the families you settled with the pattern decided. Only real inconsistencies.`, { label: 'consistency', phase: 'Consistency', schema: FIXES })
return { panel: (panel && panel.terms) || [], units: done.length, failed: units.filter((u, i) => !res[i]), proposed: done.reduce((n, r) => n + r.proposed, 0), accepted: acceptedAll.length,
  changes: done.flatMap(r => r.changes.map(c => ({ unit: r.unit, ...c }))), fixes: fixes || { fixes: [], families: [] } }
