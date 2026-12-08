export const meta = {
  name: 'naming-panel-round8g',
  description: 'Propose, judge and adversarially test English names for four open points in the Arabic Map (inflect/parse, quotes, annexation, follower)',
  phases: [
    { title: 'Propose', detail: 'proposers by lens, one set per question' },
    { title: 'Judge', detail: 'two judges rank each question' },
    { title: 'Refute', detail: 'a skeptic attacks the winner' },
  ],
}

const HOUSE = `
You are on a naming panel for a bilingual outline of Arabic grammar (the "Arabic Map"), built for ONE reader: a student of naḥw and ṣarf who reads English and is learning the Arabic terms. Every English name is judged by that student.

FILES (read-only; make NO edits):
- Map folder: C:\\Users\\IbrahimMahmoud\\Documents\\Personal\\Diagrams\\Arabic\\Map
- Spines: design/spine-irab.json, design/spine-nahw.json, design/spine-sarf.json (nested nodes: id, ar, en, type (axis|kind|list|guide|step), page, question_en, criterion_en, division_en, children). The viewer shows "en" as the node name.
- Glossary: design/glossary.json, {"terms":[{ar,en,note}]}; the notes record earlier panel decisions and REJECTED names with reasons. Read the notes for the terms you work on before proposing.
- Concept cards: data/concepts.json (name, en, evidence) with the English overlay data/english.json (slug -> en). Around 7,400 entries; many compound names are built from the term you are naming (e.g. ~300 compounds contain "annexed").
- Earlier alternatives considered: design/alts_extra.json and the judge files under tools/workflows/review/units and tools/workflows/review2/units (grep them for the Arabic term to see what was weighed and why it lost).

LIBRARY (the classical books, for definitions and usage; cite book id + record):
python -X utf8 "C:\\Users\\IbrahimMahmoud\\Documents\\Personal\\Diagrams\\Arabic\\TurathKit\\turath.py" --root "C:\\Users\\IbrahimMahmoud\\Documents\\Personal\\TurathCollections\\31 - NahwSarf" search "<arabic phrase>" --phrase --limit 20 --json
python -X utf8 "...\\turath.py" --root "..." read --book <ID> --record <N> --json
(--root goes BEFORE the subcommand; no -I flag.)

HOUSE RULES (binding; the user wrote or confirmed each):
1. One notion <-> one English. Two different notions never share an English name; one notion never carries two Englishes. Before proposing a name, grep design/*.json, data/english.json and data/concepts.json for the candidate (case-insensitive) and report the hits: a candidate already used for another notion is dead.
2. Plain names over technical, metaphorical or logician's words. The user has rejected "pillar", "term", "overt", "truth-aptness", "truth value" even when exact. A word the student would have to look up loses to a plain phrase.
3. Take the user's own word unless it is wrong. If the user's word is wrong, say exactly which sentence it misdescribes.
4. Kinds (type kind) get name-like noun phrases, singular ("Genitive follower", not "followers" and not "the words that follow"). Rows (axis headings, division_en) may describe ("Where the obstacle to the sign sits").
5. "Sentence", never "clause", for الجملة.
6. A compound family must survive the rename: if المضاف إليه is renamed, every compound ("deletion of the مضاف إليه", "ḥāl from the مضاف إليه", "sentence standing as مضاف إليه") must still read naturally. Show five compounds rewritten.
7. No name may be wrong for a case the books cover. Test each candidate against the hard cases listed under each question.
8. Transliterations are allowed as last resort for particles and patterns (lā, inna, faʿala) but not for grammatical roles.

OUTPUT: return only the structured object the schema asks for. Be concrete: names, not advice.
`

const QUESTIONS = [
  {
    key: 'inflect',
    title: 'The verb for إعراب (the student\'s act) and the row "Unit of parsing"',
    brief: `
CURRENT STATE: The map renders الإعراب as "inflection" everywhere (Inflectional state, Inflectional position, Visible/Implied/Positional inflection, Inflection visibility). But the guide irab:353 (ar: كيف تُعرِب كلمةً أو جملةً) is titled "How to parse a word or a sentence: name its role and its inflection", and the row irab:394 (ar: المفرد والجملة) is "Unit of parsing" with the question "What is parsed, by its unit: a single word or a sentence". "parse/parsing" also appears in steps irab:384 "Step 6: then parse the sentences and quasi-sentences", irab:388 "Step 7: when the word admits more than one parsing", irab:390 "7.2 ... what wins when parsings tie", irab:393 "7.5 Otherwise record both parsings", irab:410 "7.6 A Qurʾānic word: parse the reading you recite", irab:409 "8.2 What figurative use changes in the parse", in the pages of irab:394/395/396/353, and in glossary الإعراب sense (2) which says: "to inflect a word is to give it its ending, the speaker's act, and to parse it is to state what the ending and the position show, the student's act".

THE USER'S WORDS (2026-11-05): "'Units of parsing' is weird, for the same reason 'how to parse ...' felt weird." and "Ok... why can't we use 'inflect' again?"

WHAT TO DECIDE: (a) the verb/noun family for the student's act of إعراب in headings: "inflect/inflection" (the user's wish) vs "parse/parsing" vs a third option ("work out the inflection", "give the inflection", "analyse"); (b) the name of row irab:394 and its question line; (c) the guide title irab:353 (keep the Arabic); (d) the exact rewording of each step heading listed above; (e) the one-sentence replacement for glossary sense (2).
HARD CASES: an English reader knows "inflect a noun" as producing its forms (the Latin classroom "decline this noun"); the Arabic student given an unvoweled sentence decides the endings, which IS inflecting; but "inflect the sentence" has no English sense, and a sentence in Arabic is "inflected" only by position. Does "How to inflect a word or a sentence" mislead, and if so where exactly? Would "Unit of inflection" / "What is inflected" / "Inflected unit" read well above the kinds "Single word" and "Sentence"?
`,
    lenses: [
      'LENS: the user\'s wish. Argue the strongest case FOR "inflect" everywhere (the user asked "why can\'t we use inflect again?"); find the wording of every heading that makes "inflect" read naturally, and name honestly the one or two places where it still misleads.',
      'LENS: the English reader. Argue from how "inflect", "parse", "decline", "analyse" are used in English grammar teaching and in English-language Arabic grammars (Wright, Haywood-Nahmad, Ryding, Badawi-Carter-Gully, Abu-Chacra); say which verb those books use for doing الإعراب of a sentence; then give the best wording for each heading.',
    ],
  },
  {
    key: 'quotes',
    title: 'المحكي / الحكاية and its family',
    brief: `
CURRENT STATE: kind irab:208 (ar المحكي, under axis irab:205 "What prevents the visible sign", siblings "Weak-ending word", "Noun annexed to the first-person yāʾ", "Word used as a name") = "Word quoted as it was said". Glossary: المحكي / الحكاية = "Word quoted as it was said / quotation (word for word)". Concept overlays (data/english.json): حكايه "Quotation (word for word)", محكي "Word quoted as it was said", جمل-محكيه "Sentence quoted as a name", جمله-محكيه-بالقول "Clause quoted by qāla" (breaks rule 5), حكايه-ب-من "Quotation with man". The page of irab:208 covers: a word kept with its original ending when cited (كتبتُ "يعلمُ"), the echo question with مَن (someone says جاءني زيدٌ and you ask مَن زيدٌ؟; رأيتُ زيدًا → مَن زيدًا؟), and a sentence used as a proper name (تأبطَ شرًّا).

THE USER'S WORDS (2026-11-05): "Why can't it just be 'Quotes and Echos' or just 'Quotes' or maybe if 'echo' is more general than 'Echoed speech', idk - all these are more intuitive."

WHAT TO DECIDE: names for المحكي (the kind, singular), الحكاية (the phenomenon/act), حكاية بمن (the echo question), الجملة المحكية (sentence used as a name), المحكي بالقول (sentence after قال). Is "echo" wider or narrower than "quote" in the books' usage of الحكاية (check 11825, 3284, 9904, 10018 definitions of الحكاية: إيراد اللفظ على صورته)? Is "Quote" as a singular kind name acceptable English for the quoted word itself?
HARD CASES: the quoted word keeps its ending so its sign is implied (that is why it sits under "What prevents the visible sign"); the echo مَن زيدًا؟ is not a quotation of a text but a repetition of a case; تأبط شرًّا is a whole sentence frozen as a name.
`,
    lenses: [
      'LENS: the user\'s words. Build the family from "Quote"/"Quotes" and "Echo" as the user suggested; make each name singular and titular; check the books\' definition of الحكاية to see whether "echo" fits the general notion or only مَن زيدًا؟.',
      'LENS: faithfulness to the books. Read the definitions of الحكاية and المحكي (search "الحكاية" and "المحكي" with --phrase), list the cases the books put under it, and name each so the student sees what the book means; prefer plain words.',
      'LENS: the viewer. Read the page of irab:208 and the sibling kinds under irab:205 in design/spine-irab.json and propose the name that reads best in that list and in the glossary; test "Quote", "Quoted word", "Echo", "Echoed word", "Word kept as said" against the three cases.',
    ],
  },
  {
    key: 'annexation',
    title: 'الإضافة / المضاف / المضاف إليه',
    brief: `
CURRENT STATE: الإضافة = "Annexation"; المضاف = "Annexed noun"; المضاف إليه = "Second noun of the annexation" (irab:195 "Genitive by annexation (second noun of the annexation)", glossary, and 14 compounds in data/english.json such as حذف-مضاف-يه "Deletion of the second noun of the annexation", حال-من-مضاف-يه, جمله-واقعه-مضافا-يها). About 300 compounds contain "annexed" (Annexed vocative, Elative annexed to a definite, Noun annexed to the first-person yāʾ, Nouns annexed only to a pronoun...).
RECORDED REJECTIONS (read the glossary notes for المضاف إليه and الإضافة): "annexed-to noun" (judged ugly), "genitive of annexation" (rejected), "possessor" (wrong for حسنُ الوجهِ, خاتمُ فضةٍ, مكرُ الليلِ), "annexing noun" (inverted: in Arabic the مضاف is what is added TO the مضاف إليه), "attachment" (taken by three other notions), "possession" (wrong for the same three cases). "Construct" (Wright's "construct state") was weighed; check the note.

THE USER'S WORDS (2026-11-05), about "second noun of the annexation" and "annexation": "This is unfortunate, for both parts of this answer. Is there really no better solution?"

WHAT TO DECIDE: a triple (الإضافة, المضاف, المضاف إليه) that is plain, name-like, right for every case, and makes the ~300 compounds read well. The user wants something better than both "annexation" and "second noun of the annexation"; if nothing better exists, say so with the reason that would convince a student, not a grammarian.
HARD CASES: حسنُ الوجهِ (annexation of the adjective to what it describes), خاتمُ فضةٍ (material), مكرُ الليلِ (time), كتابُ زيدٍ (possession), ضربُ زيدٍ (the verbal noun to its doer), غلامي (annexed to the first-person yāʾ), يا عبدَ اللهِ (annexed vocative), كلُّ / بعضُ / غيرُ (nouns always annexed), الإضافة اللفظية vs المعنوية (formal vs meaningful annexation), المضاف إليه deleted with its ending kept (قبلُ / بعدُ).
`,
    lenses: [
      'LENS: English-language Arabic grammars. What do Wright, Haywood-Nahmad, Ryding, Badawi-Carter-Gully, Fischer, Abu-Chacra, and Carter\'s Sībawayhi translation call الإضافة, المضاف and المضاف إليه? Give their exact terms, then propose the triple a student meeting these books would recognise, tested against every hard case and against the house rules (plain, singular, no collision).',
      'LENS: the plain-English student. Forget the Arabists\' vocabulary; find the words an English-speaking teacher would use in class for كتابُ زيدٍ and the two nouns in it ("of-phrase", "owner", "head", "possessive", "linked nouns", "chain"...), then test each against the hard cases and name the first that is never wrong.',
      'LENS: literal faithfulness. Start from the Arabic root (أضاف إلى: to add, join, attach, lean one thing against another; the مضاف is the thing added, the مضاف إليه is what it is added to) and from the books\' own definitions (search "الإضافة" and "المضاف إليه" with --phrase in 11825, 3284, 10018, 9904), and build the triple that keeps the direction of the Arabic; check whether "attached"/"joined"/"leaning" words are free in the map (grep).',
      'LENS: the map\'s compounds. Read 40 of the ~300 "annexed" compounds in data/english.json and the 14 "second noun of the annexation" compounds, plus irab:192-196 and nahw\'s annexation nodes in the spines; propose the triple under which ALL of them read best, show twelve rewritten, and say what breaks under each rival triple.',
    ],
  },
  {
    key: 'follower',
    title: 'التابع / المتبوع',
    brief: `
CURRENT STATE: التابع = "Follower" (nahw:420/422 "Followers by what they add to their followed word"; irab:121 "Nominative follower", irab:191 "Accusative follower", irab:196 "Genitive follower"); المتبوع = "Followed word"; glossary notes reject Wright's "appositive" (too narrow: only one of the kinds). The kinds: النعت adjective, التوكيد emphasis, البدل substitute, عطف البيان explanatory apposition, عطف النسق conjunction (coordinated word). Definition (10018, 11371): the word that takes the same inflection as the word before it, through that word.
RECORDED CONSTRAINTS: "dependent" is taken ("Dependent noun" = ما يُفتقر إليه, the particle-like noun that needs a complement; Carter also uses "dependent" for naṣb); "agreeing word" is wrong for the conjunction (عطف النسق shares the case without agreeing in anything else); "appositive" names only عطف البيان/البدل.

THE USER'S WORDS (2026-11-05): "'Follower' kind of sounds vague, but I guess it's fine. Are there more precise alternatives?"

WHAT TO DECIDE: whether a more precise, still plain, singular, name-like English exists for التابع (and its pair المتبوع) that covers all five kinds and the three compounds "Nominative/Accusative/Genitive follower", or whether "Follower" stays with its definition shown on the row. Candidates to test: "Follower", "Case-sharer", "Inflection-sharer", "Co-inflected word", "Satellite", "Attached word", "Concord word", "Tag-along", "Dependent" (taken), "Appositive" (narrow), "Agreeing word" (wrong), "Follower of X", "Word that follows the inflection".
HARD CASES: عطف النسق (coordination: زيدٌ وعمرٌو, shares the case only); التوكيد (emphasis: جاء زيدٌ نفسُه); البدل (substitute: may replace the head entirely); the follower of a positionally inflected word (جاء هؤلاءِ الطلابُ: the follower is nominative on the position); the سببي adjective (مررتُ برجلٍ حسنٍ وجهُه).
`,
    lenses: [
      'LENS: precision. Find the name that states exactly what all five kinds share and nothing else (the shared inflection through the earlier word); test "Case-sharer", "Co-inflected word", "Inflection-sharer", "Follower" against the hard cases and the three compounds; grep for collisions.',
      'LENS: English-language Arabic grammars and linguistics. What do Wright, Haywood-Nahmad, Ryding, Badawi-Carter-Gully, Carter (Sībawayhi) and general linguistics ("satellite", "adjunct", "apposition", "concord") call التوابع? Propose the best, tested for plainness and singular titular form.',
      'LENS: the student. Which name would make a learner, reading "Genitive follower" or "Followers by what they add to their followed word", understand at once what the word does? Weigh "Follower" with a definition on the row against each rival; say plainly whether "Follower" should stay.',
    ],
  },
]

const PROPOSE_SCHEMA = {
  type: 'object',
  properties: {
    question: { type: 'string' },
    lens: { type: 'string' },
    proposals: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          names: { type: 'object', additionalProperties: { type: 'string' }, description: 'Arabic term -> proposed English (and for the inflect question, heading id -> wording)' },
          reading_rule: { type: 'string', description: 'how the student should read the name, one sentence' },
          compounds_sample: { type: 'array', items: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'] } },
          tested_against: { type: 'array', items: { type: 'string' }, description: 'each hard case with the verdict: fits / fails and why' },
          collisions_checked: { type: 'array', items: { type: 'object', properties: { candidate: { type: 'string' }, hits: { type: 'string' }, verdict: { type: 'string' } }, required: ['candidate', 'hits', 'verdict'] } },
          sources: { type: 'array', items: { type: 'string' }, description: 'book id + record, or grammar name + section' },
          why: { type: 'string' },
        },
        required: ['names', 'reading_rule', 'tested_against', 'collisions_checked', 'why'],
      },
    },
    best_index: { type: 'integer' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
  },
  required: ['question', 'lens', 'proposals', 'best_index', 'confidence'],
}

const JUDGE_SCHEMA = {
  type: 'object',
  properties: {
    question: { type: 'string' },
    ranking: { type: 'array', items: { type: 'object', properties: { names: { type: 'object', additionalProperties: { type: 'string' } }, score: { type: 'number' }, reasons: { type: 'string' } }, required: ['names', 'score', 'reasons'] } },
    winner: { type: 'object', properties: { names: { type: 'object', additionalProperties: { type: 'string' } }, why: { type: 'string' } }, required: ['names', 'why'] },
    runner_up: { type: 'object', properties: { names: { type: 'object', additionalProperties: { type: 'string' } }, why: { type: 'string' } }, required: ['names', 'why'] },
    rule_violations_found: { type: 'array', items: { type: 'string' } },
    answer_to_user: { type: 'string', description: 'two or three plain sentences answering the user\'s own question, no jargon' },
  },
  required: ['question', 'ranking', 'winner', 'runner_up', 'rule_violations_found', 'answer_to_user'],
}

const SKEPTIC_SCHEMA = {
  type: 'object',
  properties: {
    question: { type: 'string' },
    target_names: { type: 'object', additionalProperties: { type: 'string' } },
    refuted: { type: 'boolean' },
    grounds: { type: 'string' },
    evidence: { type: 'array', items: { type: 'string' } },
    final_recommendation: { type: 'object', properties: { names: { type: 'object', additionalProperties: { type: 'string' } }, why: { type: 'string' } }, required: ['names', 'why'] },
    answer_to_user: { type: 'string' },
  },
  required: ['question', 'target_names', 'refuted', 'grounds', 'evidence', 'final_recommendation', 'answer_to_user'],
}

const results = await pipeline(
  QUESTIONS,
  async (q) => {
    const props = await parallel(q.lenses.map((lens, i) => () =>
      agent(`${HOUSE}\n\nQUESTION: ${q.title}\n${q.brief}\n\n${lens}\n\nProduce two or three concrete proposals (full name sets), test each against every hard case, grep for collisions, cite sources, and mark the best.`,
        { label: `propose:${q.key}:${i}`, phase: 'Propose', schema: PROPOSE_SCHEMA })))
    return { q, props: props.filter(Boolean) }
  },
  async ({ q, props }) => {
    const judges = await parallel([0, 1].map(i => () =>
      agent(`${HOUSE}\n\nQUESTION: ${q.title}\n${q.brief}\n\nYou are judge ${i + 1} of 2. Below are the proposals from ${props.length} proposers (different lenses). Rank every distinct name set against the house rules and the user's own words; verify the collision claims yourself with a grep (do not trust them); verify one book citation per proposal with the library CLI. Pick a winner and a runner-up. Then write two or three plain sentences that answer the user's question in the user's terms.\n\nPROPOSALS:\n${JSON.stringify(props, null, 1)}`,
        { label: `judge:${q.key}:${i}`, phase: 'Judge', schema: JUDGE_SCHEMA })))
    return { q, props, judges: judges.filter(Boolean) }
  },
  async ({ q, props, judges }) => {
    const winners = judges.map(j => j.winner)
    const nSkeptics = q.key === 'annexation' ? 2 : 1
    const skeptics = await parallel(Array.from({ length: nSkeptics }, (_, i) => () =>
      agent(`${HOUSE}\n\nQUESTION: ${q.title}\n${q.brief}\n\nYou are a skeptic. Two judges chose these winners (they may agree or differ):\n${JSON.stringify(winners, null, 1)}\nRunner-ups: ${JSON.stringify(judges.map(j => j.runner_up), null, 1)}\n\nTry hard to REFUTE the winning name set: find a case in the books where it is wrong (search the library), a collision in the map (grep), a breach of the house rules, or a reason the student would misread it. Default to refuted=true if you find a real fault. If refuted, recommend the runner-up or a better set you can defend; if not refuted, say so and restate the winner. Finish with the plain answer the user should hear.${i === 1 ? ' (Second skeptic: attack from the opposite side, the STUDENT\'s reading rather than the books.)' : ''}`,
        { label: `refute:${q.key}:${i}`, phase: 'Refute', schema: SKEPTIC_SCHEMA })))
    return { key: q.key, title: q.title, props, judges, skeptics: skeptics.filter(Boolean) }
  }
)

return results.filter(Boolean).map(r => ({
  key: r.key,
  title: r.title,
  judges: r.judges.map(j => ({ winner: j.winner, runner_up: j.runner_up, violations: j.rule_violations_found, answer: j.answer_to_user })),
  skeptics: r.skeptics.map(s => ({ refuted: s.refuted, grounds: s.grounds, final: s.final_recommendation, answer: s.answer_to_user, evidence: s.evidence })),
  proposals: r.props.map(p => ({ lens: p.lens, best: p.proposals[p.best_index] || p.proposals[0], all: p.proposals.map(x => x.names) })),
}))
