export const meta = {
  name: 'name-questions',
  description: 'Short headings for the question nodes of the three spines: two namers per outline, a judge per outline, one reconciler across outlines',
  phases: [
    { title: 'Propose', detail: 'two namers per outline, different angles' },
    { title: 'Judge', detail: 'one judge per outline picks or improves' },
    { title: 'Reconcile', detail: 'the same question reads the same in every outline' },
  ],
}

const RULES = `You are naming the question nodes of a designed outline of Arabic grammar (iʿrāb, naḥw or ṣarf). Each question node sorts its parent concept by one criterion; its children are the kinds that answer it. Today each question is named by a long formula "X باعتبار Y / X by Y" that often enumerates the answers. The reader (a student of naḥw and ṣarf) wants a short heading instead: a single word or phrase that names the concept at a glance, the way a textbook chapter heading does. Examples of what is wanted:
- الإعراب باعتبار نوعه (أنواع الإعراب) / "Iʿrāb by its kind" → أنواع الإعراب / "Types of inflection"
- الكلمة باعتبار العمل: العامل والمعمول والعاطل / "Words by their part in government: governor, governed, inert" → العامل والمعمول / "Words by government"
- الرفع باعتبار موقع المرفوع (المرفوعات) / "Nominative by the position that takes it" → المرفوعات / "The nominative positions"

Rules for every label:
1. English: one to four words, sentence case (a capital only on the first word and on proper terms), a noun phrase. No colon, no parentheses, no list of the answers, no "by its kind". "Types of inflection", "Signs of inflection", "Causes of diptosy", "Words by government", "Pronoun positions", "Verbs by tense".
2. Arabic: one to four words, a heading as the books phrase it (أنواع الإعراب، المرفوعات، علامات الإعراب، أسباب البناء، العامل والمعمول، علل منع الصرف، أقسام الفعل). No باعتبار unless no shorter heading says it; no parentheses or colons; the definite article as the books use it.
3. A label must still tell the question apart from its sibling questions under the same parent (the siblings are given in the file). When a question is the only one under its parent, the "by …" part is usually unnecessary: under الرفع the only question becomes المرفوعات / "The nominative positions"; under الضمير the only question becomes مواضع الضمير / "Pronoun positions".
4. The formal question (X باعتبار Y) and the criterion are kept in other fields and shown beneath the label, so the label need not restate the criterion; it names what the reader will find.
5. Use the books' own terms. Transliterate a term only when that is the usual English way to refer to it (iʿrāb, ḥāl, tamyīz, maṣdar, nisba, ilḥāq, iʿlāl, idghām), with the diacritics as in the input.
6. Keep the English and the Arabic parallel in sense.
7. The file also lists "long_kinds": kinds (not questions) whose names are sentences, with a subtitle after a colon or an explanation in parentheses. For those, give the term alone, the way the books name it, and drop the subtitle: "Iʿrāb and bināʾ: the states of the word-ending" → "Iʿrāb and bināʾ"; "Utterance (lafẓ): the subject of naḥw" → "The utterance (lafẓ)". A parenthesised second name that is itself a term may stay (المفعول فيه (الظرف)). Do not shorten a name that is already the books' term even if long (المختوم بألف التأنيث المقصورة stays). Return a long kind only when you shorten it.

Return every question id with its new ar and en, and the long kinds you shortened under "kinds".`

const LABELS = {
  type: 'object',
  properties: {
    labels: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, ar: { type: 'string' }, en: { type: 'string' } }, required: ['id', 'ar', 'en'] } },
    kinds: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, ar: { type: 'string' }, en: { type: 'string' } }, required: ['id', 'ar', 'en'] } },
    notes: { type: 'string' },
  },
  required: ['labels'],
}
const CHANGES = {
  type: 'object',
  properties: {
    changes: { type: 'array', items: { type: 'object', properties: { outline: { type: 'string' }, id: { type: 'string' }, ar: { type: 'string' }, en: { type: 'string' }, reason: { type: 'string' } }, required: ['outline', 'id', 'ar', 'en'] } },
    notes: { type: 'string' },
  },
  required: ['changes'],
}

const ANGLES = [
  "Angle: the books' chapter headings. Prefer the heading the classical books use for this chapter (باب المرفوعات، أقسام الكلمة، علامات الإعراب، أسباب البناء), and its usual English rendering.",
  'Angle: the reader scanning the tree. Prefer the label that tells, at a glance, what the branch sorts and by what, in the fewest words (Words by government, Verbs by tense, Pronouns by person, Diptotes by cause).',
]

const judged = await pipeline(
  args.units,
  u => parallel(ANGLES.map((angle, i) => () => agent(
    `${RULES}\n\nOutline: ${u.key}. Read the unit file ${u.path} (JSON with purpose, questions[] and long_kinds[]; each question gives id, current ar/en, criterion, parent, sibling_questions and kinds_beneath). ${angle}\nName every question (all ${u.n} ids) and shorten the long kinds that need it.`,
    { label: `propose:${u.key}:${i + 1}`, phase: 'Propose', schema: LABELS }))),
  (props, u) => agent(
    `${RULES}\n\nOutline: ${u.key}. The unit file is ${u.path}; read it for the context (parents, siblings, kinds beneath, criteria). Two namers proposed labels for its questions and long kinds:\n\n${JSON.stringify(props.filter(Boolean))}\n\nFor every question id pick the better proposal or write a better label, applying the rules strictly: one to four English words, a noun phrase in sentence case, no colon or parentheses or enumeration; a short Arabic heading as the books phrase it; siblings told apart; Arabic and English parallel. Where neither proposal is right, write your own. Return the full final list for all ${u.n} question ids, and the final kinds list (the long kinds that should be shortened, with their short names). In notes, mention any label you were unsure about.`,
    { label: `judge:${u.key}`, phase: 'Judge', schema: LABELS }).then(r => r && Object.assign({ key: u.key }, r)),
)
const ok = judged.filter(Boolean)
log(`judged: ${ok.map(j => `${j.key} ${j.labels.length} labels, ${(j.kinds || []).length} kinds`).join('; ')}`)

const rec = await agent(
  `${RULES}\n\nThree outlines have been given short labels for their question nodes. The same question sometimes appears in more than one outline (prepositions by originality in iʿrāb and naḥw; the feminine by real or figurative in naḥw and ṣarf; verbs by transitivity; duals by being genuine or appended; broken plurals by paucity and multitude; kāna's sisters by completeness; the adverb by flexibility; and others). Such a pair must carry the same Arabic and the same English label in both outlines. Find every such pair by comparing the old formal names and criteria (the unit files, one per outline, are ${args.units.map(u => u.path).join(', ')}; read them), and return a change for whichever side should adopt the other's label, or a better label for both. Also return a change for any label that breaks the rules (more than four English words, a colon, parentheses, an enumeration, a title-case word that is not a proper term, Arabic and English not parallel). Return only changes, each with outline (irab|nahw|sarf), id, ar, en and a reason.\n\nThe final labels:\n${JSON.stringify(ok.map(j => ({ outline: j.key, labels: j.labels })))}`,
  { label: 'reconcile', phase: 'Reconcile', schema: CHANGES })
const changes = (rec && rec.changes) || []
for (const c of changes) {
  const j = ok.find(x => x.key === c.outline)
  const l = j && j.labels.find(x => x.id === c.id)
  if (l) { l.ar = c.ar; l.en = c.en }
}
log(`reconciled: ${changes.length} changes`)
return { outlines: ok.map(j => ({ key: j.key, labels: j.labels, kinds: j.kinds || [], notes: j.notes || '' })), changes, reconcile_notes: (rec && rec.notes) || '' }