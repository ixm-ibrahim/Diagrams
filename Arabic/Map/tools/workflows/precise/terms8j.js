export const meta = {
  name: 'terms-panel-8j',
  description: 'Judge the user\'s terms for the inflection pipeline against the outline\'s, then try to refute the verdicts',
  phases: [{ title: 'Judge', detail: 'three lenses, one verdict per term pair' }, { title: 'Refute', detail: 'two skeptics attack the majority verdicts' }],
}

const MAP = 'C:\\Users\\IbrahimMahmoud\\Documents\\Personal\\Diagrams\\Arabic\\Map'

const BACKGROUND = `
You are judging English terminology for a bilingual outline of Arabic grammar (naḥw) built for a student. The outline lives in
${MAP}\\design\\spine-irab.json (inflection), spine-nahw.json (syntax), spine-sarf.json (morphology), with the glossary at ${MAP}\\design\\glossary.json
and an overlay of concept-card names at ${MAP}\\data\\english.json. You may read them with the Read/Grep tools if you need to confirm something; the evidence below is already gathered.

THE USER'S OWN WORDS (a grammar student restating the theory of inflection in their own terms; judge these terms):
"* Each semantic unit or whatever (I'll just say word for brevity) has a semantic/grammatical purpose (like the structural/type of meaning it conveys), a grammatical state, and a grammatical sign.
* The semantic purposes are classified under one of the 4 grammatical states (nominative, accusative, genitive, and jussive), and each grammatical state has its respective grammatical sign. This is the proper pipeline.
* There are some words that their semantic purposes don't fall under one of the 4 grammatical states (like particles), and so as a result, they don't have a grammatical sign - meaning that the enunciation of these words is the same no matter what.
* There are other words that their semantic purpose does fall under a grammatical state - but for whatever reason, the grammatical sign doesn't inflect it as expected. These are the "invisible" kinds of signs.
* One kind of invisible sign is a word where it's letter just can't take certain signs, so this is the "implied" kind."
The user then asked: "consider if my terms are better than the ones in the outline, and why or why not".

THE OUTLINE'S CURRENT TERMS for the same ideas:
 a. unit: "Unit of inflection" (irab:394; the unit whose inflection is worked out: a single word, on its own ending, or a sentence, by its inflectional position). The user says "semantic unit" / "word".
 b. role: "role" (الموقع الإعرابي / الوظيفة النحوية; e.g. "Step 4: name the role" irab:367, "Sentence roles" irab:340, "Words by their role in predication" nahw:252, "How to find each word's role in the sentence" nahw:576). The user says "semantic/grammatical purpose (the structural/type of meaning it conveys)".
 c. state: "Inflectional state" (الحالة الإعرابية, axis irab:106 with kinds Nominative, Accusative, Genitive, Jussive; decided 2026-11-04 after 'case and mood' was rejected for naming two things). The user says "grammatical state".
 d. sign: "sign" / "Signs of inflection" (العلامة, irab:406; "original signs" irab:55, "secondary signs" irab:56, "Letter standing in for a vowel"). The user says "grammatical sign".
 e. visibility: "Inflection visibility" (axis irab:202, criterion "whether the sign of the state is heard on the spoken ending or not") with kinds "Visible inflection" (irab:203) and "Invisible inflection" (irab:411, الإعراب غير الظاهر), the latter split into "Implied inflection" (irab:204, التقديري) and "Positional inflection" (irab:215, المحلي). The user says "the invisible kinds of signs", "one kind of invisible sign ... the implied kind".
 f. the chain itself: the user calls governor → role → state → sign "the proper pipeline". The outline has no name or heading for the chain; its guide page irab:353 ("How to work out the inflection of a word or a sentence, and name its role") walks the steps.

EVIDENCE FROM THE MAP (counts of the word across every English field; headings = en/question/criterion/division/member/glossary-en/overlay):
 - "purpose": 62 uses; in headings it is the English of الغرض and of المفعول لأجله: "Object of purpose" (irab:147, nahw:307–311), "lām of purpose" (irab:244), "Purpose of the call" (nahw:333), "Speaker's purpose" (nahw:468), "Purpose of mentioning it" (nahw:614), overlay "Semantic purpose" (غرض معنوي), "Deletion of the object for a semantic purpose".
 - "role": 49 uses; the map's word for الموقع/الوظيفة (headings listed under b).
 - "function": 47 uses; "Function word" is the map's English of الأداة (nahw:398, glossary, overlays), but three criteria also say "function" for the role: irab:107 "the function that requires the nominative", irab:331 "which single-word function the sentence fills", and the overlay كلمه-اعرابيه "Word by syntactic function". So the outline itself is not uniform: role / function.
 - "state": 188 uses; "Inflectional state" (irab:106) always qualified; bare "state" also used for the circumstantial accusative's meaning (irab:124 criterion "the action's objects, a state, a specification, an exception"; nahw:612 "the state it describes"), for "State of the governor" (irab:311), and for the verbal noun's state (irab:285: annexed, nunated, with al).
 - "sign": 213 uses; "Signs of inflection" (irab:406) etc.; the pages also say "sign" for علامات الاسم/الفعل, the marks by which a part of speech is recognised (irab:354, irab:356), as the books say علامة for both.
 - "unit": 28 uses, "Unit of inflection" the only heading.
 - "visible/invisible": 70 uses, a consistent family: Inflection visibility, Governor visibility (irab:239), Pronoun visibility (nahw:18), Visibility of the change (sarf:285).
 - "semantic": 22 uses; it is the map's English of المعنوي as opposed to اللفظي (glossary المعنوي = Semantic; "Semantic change", "Semantic negation", "Semantic obstacle"). So "semantic unit" would read as a معنوي unit.
 - "grammatical": 13 uses; the map's word for the grammar's own categories as opposed to natural ones: "Grammatical gender", "Grammatical number", "Grammatical person", "Grammatical obstacle" (مانع صناعي).
 - "meaning": 445 uses; the map's English of المعنى everywhere ("Function words by meaning", "Meaning-resemblance", "By their meaning").
 - Division captions of the state nodes: Nominative → "Nominative positions"; Accusative → "Accusative positions"; Genitive → "Genitive nouns"; Jussive → "Jussive verbs". The "positions" there are the roles that take the state (doer, deputy doer, subject, predicate, …) plus the imperfect indicative. The word "position" is ALSO the map's current English for المحل (Positional inflection, "in the position of a nominative"), which the user has already objected to because it suggests location in the line; "slot" was recommended and is undecided.

EVIDENCE FROM THE BOOKS (the user's library, searched today):
 - الحالة الإعرابية: Fāḍil al-Sāmarrāʾī, معاني النحو (17801): "وسميت الحالة الإعرابية جزما"; ʿAbbās Ḥasan, النحو الوافي (10641); and a study (13595) quoting Muḥammad Ḥamāsa ʿAbd al-Laṭīf's list of cohesion devices: «الموقع الإعرابي، الحالة الإعرابية، العلامة الإعرابية», i.e. exactly the user's triple: role, state, sign.
 - الموقع الإعرابي: ʿAbduh al-Rājiḥī, التطبيق النحوي (9976): the two pronouns of رأيتني are «متحدين في المعنى مختلفين في الموقع الإعرابي» (same meaning, different role); Ibn Hishām's glosses (560): a book «مرتبا حسب الموقع الإعرابي، فذكر المرفوعات…».
 - الوظيفة النحوية: Muḥammad ʿĪd, النحو المصفى (2099): «أعربها ملتزما الوظيفة والشكل» (name its function and its form).
 - المعاني النحوية / معاني الإعراب / الإبانة عن المعاني: Ibn Jinnī's الخصائص (9986) «الإعراب هو الإبانة عن المعاني بالألفاظ» and its chapter «في مشابهة معاني الإعراب معاني الشعر»; دراسات في النحو (2120): «مواقعه فيه، فاعلة أو مفعولة أو مضافا إليها … وقد جاءت حركات الإعراب لتكشف عن المعاني النحوية هذه» (the roles are the 'grammatical meanings' the inflection vowels reveal). So the user's gloss of the role as "the type of meaning it conveys" is the classical way of putting it; "grammatical meaning" is a book term; "purpose" is not.
 - The classification by visibility is of الإعراب (the effect of the governor): لفظي / تقديري / محلي (al-Ghalāyīnī 3284: أقسام الإعراب ثلاثة); the implied kind has an implied SIGN (علامة مقدرة); the positional kind has no sign at all, the state being credited to the محل, and no book says علامة محلية.

THE MAP'S STANDING RULES (the user's, from earlier rounds): one Arabic term, one English, no confusable collisions across the map; plain names over technical, metaphorical or logician's words; take the user's own word unless it is wrong; kind names are name-like noun phrases; "sentence, never clause"; a heading should let a student guess what sits under it.
`

const PAIRS = ['a. unit', 'b. role', 'c. state', 'd. sign', 'e. visibility', 'f. the pipeline']

const VERDICTS = {
  type: 'object',
  properties: {
    verdicts: { type: 'array', items: { type: 'object', properties: {
      pair: { type: 'string' },
      better: { type: 'string', enum: ['user', 'outline', 'neither', 'outline-with-change'] },
      reason: { type: 'string', description: 'two to five sentences a student can check, citing the map or the books' },
      change: { type: 'string', description: 'the exact change you would make to the outline, if any; empty if none' },
    }, required: ['pair', 'better', 'reason'] } },
    side_findings: { type: 'array', items: { type: 'string' }, description: 'inconsistencies in the outline the comparison exposed (e.g. role vs function, "positions" for the roles), each with node ids' },
  },
  required: ['verdicts'],
}

const LENSES = [
  { key: 'student', brief: 'You are the student-first judge: which word lets a learner who knows no grammar jargon guess what is meant, hold the four-layer model (unit, role, state, sign) in mind, and not be misled? The user IS the student; their own word wins unless it is wrong or misleading.' },
  { key: 'books', brief: 'You are the books-and-lexicon judge: which English word renders the Arabic term the books actually use for the idea (الموقع الإعرابي / الوظيفة النحوية / المعاني النحوية; الحالة الإعرابية; العلامة; الإعراب غير الظاهر), and which has standing in English grammars of Arabic (Wright, Haywood & Nahmad, Ryding, Badawi–Carter–Gully, Carter)? A word with no Arabic behind it is suspect.' },
  { key: 'keeper', brief: 'You are the consistency keeper: the map has ~10,000 English names; one Arabic term must map to one English word and no English word may carry two confusable Arabic notions. Grep the spines, glossary and overlay yourself for any collision you suspect (e.g. "purpose" vs المفعول لأجله; "state" vs the circumstantial accusative; "semantic" vs المعنوي; "grammatical" vs صناعي). Also report where the OUTLINE is inconsistent with itself (role / function / positions).' },
]

phase('Judge')
const judged = (await parallel(LENSES.map(l => () => agent(
  BACKGROUND + `\n\nYOUR LENS: ${l.brief}\n\nFor EACH of the six pairs ${JSON.stringify(PAIRS)} give one verdict: is the user's term better than the outline's, or the outline's better, or neither, or the outline's with a specific change? Give reasons a grammar student can check. Then list side findings. Be concrete: name node ids and quote the words.`,
  { label: `judge:${l.key}`, phase: 'Judge', schema: VERDICTS })))).filter(Boolean)

const tally = {}
for (const p of PAIRS) {
  tally[p] = {}
  for (const j of judged) {
    const v = (j.verdicts || []).find(x => x.pair && x.pair.toLowerCase().startsWith(p[0]))
    if (v) tally[p][v.better] = (tally[p][v.better] || 0) + 1
  }
}
log('judge tally: ' + JSON.stringify(tally))

const REFUTE = {
  type: 'object',
  properties: {
    refutations: { type: 'array', items: { type: 'object', properties: {
      pair: { type: 'string' },
      majority: { type: 'string' },
      refuted: { type: 'boolean' },
      why: { type: 'string', description: 'the strongest case against the majority verdict, with evidence; if it survives, say what would have refuted it' },
      better_answer: { type: 'string', description: 'if refuted, the verdict and wording you would give instead' },
    }, required: ['pair', 'majority', 'refuted', 'why'] } },
    missed: { type: 'array', items: { type: 'string' }, description: 'angles none of the judges considered' },
  },
  required: ['refutations'],
}

phase('Refute')
const skeptics = (await parallel([0, 1].map(i => () => agent(
  BACKGROUND + `\n\nThree judges (student-first, books-and-lexicon, consistency keeper) returned these verdicts:\n${JSON.stringify(judged, null, 1)}\n\nTally per pair: ${JSON.stringify(tally)}\n\nYou are skeptic ${i + 1} of 2. ${i === 0 ? 'Attack from the student\'s side: argue that the user\'s words are better wherever a learner would find them clearer, and that the outline is hiding behind jargon.' : 'Attack from the grammarian\'s side: argue that any verdict for the user\'s word mistakes an intuition for a term, and find the collisions and the book usage the judges missed.'} For each pair, try to REFUTE the majority verdict; default to refuted=true only if you have evidence, otherwise say what would have refuted it. Then list angles everyone missed.`,
  { label: `skeptic:${i + 1}`, phase: 'Refute', schema: REFUTE })))).filter(Boolean)

return { tally, judged, skeptics }