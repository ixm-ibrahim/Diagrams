export const meta = {
  name: 'mahall-naming-panel',
  description: 'Propose, judge and adversarially test English names for المحل / الإعراب المحلي (now inflectional position / positional inflection), after the user said positional suggests location',
  phases: [{ title: 'Propose', detail: 'four proposers from different angles' }, { title: 'Judge', detail: 'two judges rank' }, { title: 'Refute', detail: 'two skeptics attack the winner' }],
}

const MAP = 'C:/Users/IbrahimMahmoud/Documents/Personal/Diagrams/Arabic/Map'
const DL = 'C:/Users/IbrahimMahmoud/AppData/Local/Temp/claude/C--Users-IbrahimMahmoud-Documents-Personal-TurathCollections/29c47476-5794-44c3-aff1-c6736f0af6cf/scratchpad/dl'
const LIB = 'C:/Users/IbrahimMahmoud/Documents/Personal/TurathCollections/31 - NahwSarf'
const TK = 'C:/Users/IbrahimMahmoud/Documents/Personal/Diagrams/Arabic/TurathKit/turath.py'

const HOUSE = `
THE MAP. A bilingual outline of Arabic grammar for a student of naḥw and ṣarf, judged through a viewer. Files: ${MAP}/design/spine-irab.json, spine-nahw.json, spine-sarf.json (each {outline, purpose_en, root}; nodes have id, ar, en, type axis|kind|list|guide|step, question_en, criterion_en, division_en, page, children), ${MAP}/design/glossary.json ({terms:[{ar,en,note}]}, the binding one-Arabic-one-English list with the history of every decision), ${MAP}/data/english.json (concept-card names, slug -> English), ${MAP}/design/alts_extra.json (rejected names per node with reasons). The library of 213 classical and modern books is searchable: python -X utf8 "${TK}" --root "${LIB}" search "<Arabic phrase>" --phrase --limit 8 --json (results[].book_id, record_id, title, text_snippet); read a record with: python -X utf8 "${TK}" --root "${LIB}" read --book <id> --record <n> --json. Western grammars as plain text for grepping: ${DL}/grammarofarabic02casp.txt (Wright II), ${DL}/aje_ra.txt (Carter, Arab Linguistics), ${DL}/p1grammarofclass04howeuoft.txt and p2grammarofclass04howeuoft.txt (Howell).

HOUSE RULES (the user's, binding): (1) one Arabic term, one English, and no English shared by two notions the student could confuse; (2) plain English a grammar student meets, over a linguist's or logician's word, even when the technical word is exact; (3) take the user's own word unless it is wrong, and when the user's word is refused say exactly which sentence it misdescribes; (4) kind names are singular, name-like noun phrases (Genitive follower; Quote); rows (classification headings) may describe; (5) 'sentence', never 'clause'; (6) a name must survive its compounds, so show the compounds; (7) a name must be right for every case the books cover, so test the hard cases; (8) transliteration only for particles, letters, patterns; (9) change nothing the user did not ask about.

THE QUESTION (the user, 2026-11-05, after a morning of naming work): "So back to 'positional' then: it gives the intuitive meaning of 'where it's located', which I don't think is the right intuition for محل. Are there non-conflicting alternatives?" The user has not offered a word; they ask for alternatives that do not conflict with the rest of the map.

WHAT محل IS. The books: al-Raḍī's definition (al-Ṣabbān 11539): المحل موضع لو كان فيه اسم معرب كان إعرابه كذا, a place where, if a declinable noun stood, its inflection would be such; Khālid al-Azharī's cut (11539): المانع في التقديري قائم بآخر الكلمة وفي المحلي قائم بالكلمة بتمامها. The map's current English: المحل = 'Inflectional position' (glossary entry المحل / المحل من الإعراب, with a long note; read it), الإعراب المحلي = 'Positional inflection' (irab:215, the third kind of inflection by visibility beside Visible inflection irab:203 and Implied inflection irab:204, under Invisible inflection irab:411 whose row irab:412 is 'Where the obstacle to the sign sits'), في محل رفع = 'in the position of a nominative', له محل من الإعراب = 'With an inflectional position', لا محل له = 'With no inflectional position', إعراب الجمل = 'Inflectional position of the sentence' (nahw:590, irab:396's row), الجمل التي لها محل = 'Sentence with an inflectional position' (irab:331), 'Sentence with no inflectional position' (irab:340), irab:103 'Inflectional position of the indeclinable word', the guide's step 4.5 "An indeclinable word, and a sentence: 'in the position of'" and step 6 'then work out the inflectional position of the sentences and quasi-sentences'. The ripple: 56 heading fields, 123 page sentences, 72 card names, 13 glossary entries say 'position' today. ALSO: the map uses 'position(s)' for the related but distinct Arabic المواضع (the places where a case occurs, i.e. the roles): rows 'Nominative positions' (irab:107, مواضع الرفع: doer, deputy doer, subject, predicate...), 'Accusative positions', 'Pronoun positions' / 'Pronouns by the positions they can fill' (مواضع الضمير: nominative, accusative, genitive), and for a letter's place in a word ('Position of the weak letter'); and 'role' for الموقع الإعرابي / the function (the guide's 'Step 4: name the role', nahw:252 'Role in building the sentence'). The glossary records that 'slot' and 'place' were set aside as odd in compounds ('slot inflection'), 'syntactic position' was the earlier English, Wright's 'virtual' was rejected for تقديري as opaque; the user themself asked on 2026-11-04 that the English of محل من الإعراب say 'inflection', which gave 'inflectional position'. Western renderings found: Wright II writes 'is virtually in the accusative' for في محل نصب (and 'virtually' also for تقديري and for several other things); Howell likewise 'virtually'; Carter (Arab Linguistics) renders maḥall as 'status'; the EALL and irab.app say 'position' / 'slot' ('the genitive slot'); English grammar says 'in subject position'. Grep the texts to confirm or correct this.

THE HARD CASES a name must survive: (a) the sentence أبوه قائمٌ in زيدٌ أبوه قائمٌ, في محل رفع خبر; (b) the indeclinable هؤلاء in جاء هؤلاءِ, مبني على الكسر في محل رفع فاعل, where the student must not read the name as 'where the word sits' (word order); (c) الجملة التي لا محل لها من الإعراب (the initial, parenthetical, relative sentences...); (d) the particle في, indeclinable with no محل at all; (e) the disputed redundant-preposition case ربَّ رجلٍ, مجرور لفظًا منصوب محلًّا, a DECLINABLE word with a محل (most books) or an implied state (al-Raḍī); (f) the swap test that defines محل (al-Raḍī): put a declinable noun there and read its ending; (g) the three kinds in one phrase, أحمدُ ربِّي (al-Ṣabbān): visible on أحمد, implied on ربّ, positional on the yāʾ; (h) the verb: the perfect has a محل only as the verb of a jussive condition, في محل جزم; (i) the guide line 'in the position of' and the written inflection's formula في محل رفع; (j) المواضع rows ('Nominative positions') and مواضع الضمير ('positions they can fill'), which must not collide with the new name or must be renamed with it; (k) 'Inflectional position of the sentence' as a row heading and 'Sentence with no inflectional position' as a kind.
`

const PROPOSE_SCHEMA = {
  type: 'object',
  properties: {
    proposals: {
      type: 'array', minItems: 2, maxItems: 3,
      items: {
        type: 'object',
        properties: {
          family: { type: 'object', description: 'the English for every member: المحل, الإعراب المحلي (kind irab:215), في محل رفع (the formula), له محل / لا محل له, إعراب الجمل (row), الجمل التي لها محل / لا محل لها (kinds), irab:103, step 4.5 and step 6 titles, and whether مواضع الرفع / مواضع الضمير keep "positions"', additionalProperties: { type: 'string' } },
          intuition: { type: 'string', description: 'the picture the student gets from the word, in one or two sentences, and why it is the right one for محل' },
          hard_cases: { type: 'string', description: 'each hard case (a) to (k) in the new words, with any that strains marked' },
          collisions: { type: 'string', description: 'every other use of the chosen word(s) in the map (grep design/*.json and data/english.json) and whether it is the same notion' },
          sources: { type: 'string', description: 'which grammars or books use the word for this notion, with the file or the book and record' },
          cost: { type: 'string', description: 'how much changes (headings, pages, cards) and what reads worse afterwards' },
        },
        required: ['family', 'intuition', 'hard_cases', 'collisions', 'sources', 'cost'],
      },
    },
    answer_to_user: { type: 'string', description: 'four to eight sentences for the user, plain English, no em-dashes, no parentheses' },
  },
  required: ['proposals', 'answer_to_user'],
}

const ANGLES = [
  'the KEEPER: argue the strongest case for keeping "position" and curing the location misreading by wording (the row line, the page, the glossary, perhaps "inflectional position" always written in full), and ALSO give the best replacement you can find, so the judges see both sides from you',
  'the STUDENT: find the word an English-speaking learner would understand at sight without reading as word order; test "slot", "standing", "status", "stand-in", "credited", "assigned", "virtual" (Wright), "notional" and your own; reject your own candidates ruthlessly against the hard cases',
  'the LEXICOGRAPHER: grep the Western grammars (Wright II, Carter, Howell texts) and the EALL vocabulary you know for how they render في محل رفع and الإعراب المحلي, quote them, and build your proposals from what the student will meet in those books',
  'the GRAMMARIAN: read the books (al-Ṣabbān 11539 on al-Raḍī and Khālid al-Azharī; 10641; 3284; 10018; 36130) for what محل IS, whether its own metaphor is place (حلّ، موضع) or something else, and propose the English that keeps the books\' own picture; say whether "where it\'s located" is in fact the Arabic intuition, only abstract',
]

phase('Propose')
const proposals = await parallel(ANGLES.map((angle, i) => () => agent(
  `${HOUSE}\n\nYOUR ANGLE: ${angle}.\n\nProduce two or three complete proposals. Each must name EVERY member of the family (the compounds are the test), run all eleven hard cases, grep the map for collisions, cite sources, and state the cost. Do not write to any file.`,
  { label: `propose:${i}`, phase: 'Propose', schema: PROPOSE_SCHEMA })))

const JUDGE_SCHEMA = {
  type: 'object',
  properties: {
    ranking: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, rank: { type: 'integer' }, verdict: { type: 'string' } }, required: ['name', 'rank', 'verdict'] } },
    winner: { type: 'object', properties: { family: { type: 'object', additionalProperties: { type: 'string' } }, why: { type: 'string' } }, required: ['family', 'why'] },
    runner_up: { type: 'object', properties: { family: { type: 'object', additionalProperties: { type: 'string' } }, why: { type: 'string' } }, required: ['family', 'why'] },
    rule_violations_found: { type: 'array', items: { type: 'string' } },
    answer_to_user: { type: 'string' },
  },
  required: ['ranking', 'winner', 'runner_up', 'rule_violations_found', 'answer_to_user'],
}

phase('Judge')
const judges = await parallel([0, 1].map(j => () => agent(
  `${HOUSE}\n\nYou are judge ${j + 1} of 2. Four proposers (keeper, student, lexicographer, grammarian) sent these proposals:\n${JSON.stringify(proposals.filter(Boolean), null, 1)}\n\nVerify their claims yourself where they matter (grep the map for collisions; check a cited book record or grammar text). Rank every distinct proposal, name a winner and a runner-up with the complete family, list every house-rule violation you found in any proposal, and write the answer to the user (four to eight plain sentences, no em-dashes, no parentheses), which must say plainly whether "position" should stay or what replaces it and why, and must answer the user's claim that "where it's located" is the wrong intuition for محل. ${j === 1 ? 'Weigh the cost of change heavily: 56 headings, 123 page sentences, 72 cards, 13 glossary entries; a change must be clearly better for the student to be worth it.' : 'Weigh the student\'s reading at sight heavily: the user is the student, and they have said the current word misleads them.'} Do not write to any file.`,
  { label: `judge:${j}`, phase: 'Judge', schema: JUDGE_SCHEMA })))

const REFUTE_SCHEMA = {
  type: 'object',
  properties: {
    target: { type: 'object', additionalProperties: { type: 'string' } },
    refuted: { type: 'boolean' },
    grounds: { type: 'string' },
    evidence: { type: 'string' },
    final_recommendation: { type: 'object', properties: { family: { type: 'object', additionalProperties: { type: 'string' } }, why: { type: 'string' } }, required: ['family', 'why'] },
    answer_to_user: { type: 'string' },
  },
  required: ['target', 'refuted', 'grounds', 'evidence', 'final_recommendation', 'answer_to_user'],
}

phase('Refute')
const skeptics = await parallel(judges.filter(Boolean).map((jd, k) => () => agent(
  `${HOUSE}\n\nYou are a skeptic. Judge ${k + 1} chose this family:\n${JSON.stringify(jd.winner, null, 1)}\nwith this runner-up:\n${JSON.stringify(jd.runner_up, null, 1)}\n\nTry to refute the winner: find a sentence in the books it misdescribes, a collision in the map it did not see, a house rule it breaks, a compound that reads wrong, or a student reading that goes astray (test the hard cases (a) to (k) yourself, in the books and in the map's files). Default to refuted=true if uncertain. If you refute, give the better family; if you cannot, say so and confirm. Then write the answer to the user (four to eight plain sentences, no em-dashes, no parentheses). Do not write to any file.`,
  { label: `refute:${k}`, phase: 'Refute', schema: REFUTE_SCHEMA })))

return { proposals: proposals.filter(Boolean), judges: judges.filter(Boolean), skeptics: skeptics.filter(Boolean) }