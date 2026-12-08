export const meta = {
  name: 'english-names',
  description: 'Standard English terms for every spine node: a glossary of the Arabic terms, then renaming per unit of 40 nodes, each unit checked by a skeptic',
  phases: [
    { title: 'Glossary', detail: 'one proposer per outline, one judge merges' },
    { title: 'Rename', detail: 'one namer per unit of 40 nodes' },
    { title: 'Verify', detail: 'one skeptic per unit, writes the result' },
  ],
}

const BASE = args.base
const STYLE = `House style for the English names. The reader is an English speaker learning Arabic grammar; the Arabic name is always shown beside the English, so the English never needs to carry the Arabic. The names must be simple enough for a beginner to navigate and accurate enough that an expert in Arabic grammar would accept them.
1. Use the standard English grammatical term when one exists with the same scope: inflection (الإعراب), indeclinability (البناء), declinable / indeclinable (المعرب / المبني), nominative, accusative, genitive, jussive (الرفع، النصب، الجر، الجزم; for verbs the first two are the indicative and the subjunctive, which the page says), nunation (التنوين), diptote (الممنوع من الصرف), triptote (المنصرف), verbal noun (المصدر), active participle, passive participle, verbal adjective (الصفة المشبهة), elative (اسم التفضيل), noun of place, noun of time, noun of instrument, diminutive (التصغير), relative adjective (النسبة), broken plural, sound masculine plural, sound feminine plural, dual, agent (الفاعل), deputy agent (نائب الفاعل), subject and predicate (المبتدأ والخبر), direct object, absolute object (المفعول المطلق), adverbial object (المفعول فيه), object of purpose (المفعول له), object of accompaniment (المفعول معه), circumstantial accusative (الحال), specifier (التمييز), exception and excepted noun (الاستثناء والمستثنى), vocative (المنادى), adjective (النعت), emphasis (التوكيد), coordination and conjunction (العطف وحرف العطف), substitute (البدل), explicative apposition (عطف البيان), annexation (الإضافة), relative noun and relative clause (الموصول والصلة), demonstrative, pronoun, particle, preposition, conditional particle, interrogative, negation, abrogator (الناسخ; kāna and its sisters, inna and its sisters), verb of the heart (فعل القلوب), assimilation (الإدغام), letter substitution (الإبدال), weak-letter change (الإعلال), elision (الحذف), pause (الوقف), augmentation (الزيادة), radical and augment (الأصل والزائد), bare and augmented (المجرد والمزيد), pattern (الوزن), morphology (الصرف والتصريف), syntax (النحو), gemination (التضعيف), quiescence (السكون as a state), vowel (الحركة), hamza of connection and hamza of disjunction (همزة الوصل والقطع), sound and weak (الصحيح والمعتل), hollow, defective, assimilated verb (الأجوف، الناقص، المثال), doubled verb (المضعف), hamzated (المهموز), transitive and intransitive, active and passive voice, perfect, imperfect, imperative (الماضي، المضارع، الأمر), definite and indefinite, proper noun (العلم), masculine and feminine, singular, dual, plural, collective noun, nominal and verbal sentence, predication (الإسناد), governor and governed (العامل والمعمول), government (العمل), sign of inflection (علامة الإعراب), substitute sign (العلامة الفرعية), syntactic position (المحل من الإعراب), apocopation of the vocative (الترخيم), verbal interjection (اسم الفعل), sound-noun (اسم الصوت), conjugation class (الباب), verb forms I to X for the augmented patterns where the books give the pattern (أفعل = Form IV).
2. No transliteration in parentheses after an English term, and no literal gloss beside the term: "Built (indeclinable) word (al-mabnī)" becomes "Indeclinable word"; "Declinable word (al-muʿrab)" becomes "Declinable word"; "Agent (fāʿil)" becomes "Agent"; "Preliminaries of taṣrīf" becomes "Morphological preliminaries"; "Iʿrāb and bināʾ: the states of the word-ending" becomes "Inflection and indeclinability".
3. A transliterated Arabic word is used, alone and with its diacritics, only where English has no term of the same scope and the Arabic word is how English books name it: the particles and words themselves (inna, anna, kāna, ẓanna, illā, law, lawlā, ḥattā, rubba, mudh, mundhu, aw, am, bal, lākin, the names of letters such as the wāw and the fāʾ), the verb and noun patterns (faʿala, faʿila, afʿala, fāʿil, mafʿūl, fuʿayl), the names of vowels and signs (fatḥa, kasra, ḍamma, sukūn, tanwīn is nunation), ilḥāq, imāla, ishmām, rawm. Everything else is translated.
4. Sentence case (a capital only on the first word and on proper names); a kind is a noun phrase of one to six words; no colon; no explanation (the page does that); a parenthesised second term only when it is itself an English term the reader may meet (for example "Adverbial object (adverb of time or place)"), never a transliteration.
5. A classification node (type axis) is a heading of one to four words. When overlapping_cuts is given (the same subject is cut by other classifications beside this one), the heading names the subject and the criterion, "<Subject> by <criterion>": Inflection by kind; Inflection by where it shows; Vocatives by form; Vocatives by purpose; Circumstantial accusatives by time; never "Kinds of X", "Types of X", "Forms of X", "States of X", which claim to be the only classification. "Causes of X", "Meanings of X", "Signs of X", "Purposes of X", "Conditions of X", "Number of X" are acceptable because they name the criterion. When a classification is the only one of its subject (no overlapping_cuts), "Kinds of X", the pair of answers ("Masculine and feminine nouns"), or "<Subject> by <criterion>" are all fine; keep the current heading unless it breaks rules 1 to 4.
6. The English says what the Arabic says, no more: a node named المفعول فيه is "Adverbial object", not "Adverbial object of time and place".
7. The same Arabic term gets the same English everywhere (the glossary), and siblings must be told apart by their English alone.`

const GLOSS = {
  type: 'object',
  properties: {
    terms: { type: 'array', items: { type: 'object', properties: { ar: { type: 'string' }, en: { type: 'string' }, note: { type: 'string' } }, required: ['ar', 'en'] } },
    notes: { type: 'string' },
  },
  required: ['terms'],
}
const NAMES = {
  type: 'object',
  properties: {
    names: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, en: { type: 'string' }, changed: { type: 'boolean' }, reason: { type: 'string' } }, required: ['id', 'en'] } },
    notes: { type: 'string' },
  },
  required: ['names'],
}

phase('Glossary')
const proposals = await parallel(['irab', 'nahw', 'sarf'].map(k => () => agent(
  `${STYLE}\n\nRead ${BASE}\\terms-${k}.tsv: every node of the ${k} outline, one per line (id, type, Arabic name, current English). Extract every distinct Arabic grammatical term that occurs in those names (the term itself, without the classification wording: from "المعرب باعتبار نوع الكلمة" the terms المعرب and نوع الكلمة; from "جمع المؤنث السالم وما ألحق به" the terms جمع المؤنث السالم and الملحق) and give each its English under the style above: the standard English term, a translation when none is standard, a transliteration only under rule 3. Add a one-line note where a choice needs defending (scope, an alternative that was rejected). Return every term; expect several hundred.`,
  { label: `glossary:${k}`, phase: 'Glossary', schema: GLOSS })))
const judge = await agent(
  `${STYLE}\n\nThree proposers extracted the Arabic grammatical terms of the three outlines (inflection, syntax, morphology) and proposed English for each. Merge them into one glossary: one English per Arabic term across all three outlines; where the proposals disagree, choose by the style rules (standard English term first; translation second; transliteration only under rule 3) and say why in the note; where one proposer missed a term another found, keep it; where the same English would serve two different Arabic terms that must be told apart, fix one of them. Then write the glossary as JSON to ${BASE}\\glossary.json in the form {"terms": [{"ar": "...", "en": "...", "note": "..."}], "notes": "..."} (use the Write tool, UTF-8) and return it.\n\nThe proposals:\n${JSON.stringify(proposals.filter(Boolean))}`,
  { label: 'glossary:judge', phase: 'Glossary', schema: GLOSS })
log(`glossary: ${judge ? judge.terms.length : 0} terms`)

const units = []
for (const [k, n] of Object.entries(args.units)) for (let i = 1; i <= n; i++) units.push({ k, name: `u-${String(i).padStart(3, '0')}` })
const res = await pipeline(
  units,
  u => agent(
    `${STYLE}\n\nThe glossary of terms, which you must follow, is ${BASE}\\glossary.json. Read the unit file ${BASE}\\spine\\${u.k}\\${u.name}.json: nodes of the ${u.k} outline, each with its id, type, Arabic name, current English, the start of its page, its parent, its siblings, its children, and for a classification its formal statement, its criterion and (when it has them) the overlapping classifications beside it. Give every node its English name under the style. Keep a current English that already follows the style. Set changed=true where you changed it and say why in one short clause. Return every node id of the unit.`,
    { label: `rename:${u.k}:${u.name}`, phase: 'Rename', schema: NAMES }),
  (v, u) => v && agent(
    `${STYLE}\n\nThe glossary is ${BASE}\\glossary.json; the unit file is ${BASE}\\spine\\${u.k}\\${u.name}.json (read both). A namer proposed these English names for the unit's nodes:\n${JSON.stringify(v.names)}\n\nCheck each name adversarially against the seven rules and the glossary: a transliteration left where English has the term; a parenthesised transliteration or gloss; a classification in an overlapping group named "Kinds of…"/"Types of…"/"Forms of…"; a heading that does not tell the node apart from its siblings; an English that says more or less than the Arabic; a glossary term rendered differently; title case; more than six words for a kind or four for a classification. Correct what fails and keep the rest. Then write the final list as JSON to ${BASE}\\spine\\${u.k}\\${u.name}.out.json in the form {"outline": "${u.k}", "unit": "${u.name}", "names": [...]} (Write tool, UTF-8) and return it, with changed=true and a reason wherever you changed the namer's proposal.`,
    { label: `verify:${u.k}:${u.name}`, phase: 'Verify', schema: NAMES }),
  (v, u) => v ? { k: u.k, name: u.name, n: v.names.length, changed: v.names.filter(x => x.changed).length } : { k: u.k, name: u.name, failed: true },
)
const failed = res.filter(r => !r || r.failed)
log(`${res.length - failed.length} units done, ${failed.length} failed`)
return { glossary: judge, units: res }
