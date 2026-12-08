export const meta = {
  name: 'concept-glosses',
  description: 'House-style English for the 7,052 book concepts, in units of 30: one glosser per unit, one skeptic per unit who writes the result',
  phases: [
    { title: 'Gloss', detail: 'one glosser per unit of 30 concepts, following the glossary' },
    { title: 'Verify', detail: 'one skeptic per unit, writes the result' },
  ],
}

const BASE = args.base
const STYLE = `House style for the English name of a concept. The reader is an English speaker learning Arabic grammar; the Arabic names are always shown beside the English, so the English never carries the Arabic. The name must be simple enough for a beginner and accurate enough for an expert.
1. Use the standard English grammatical term when one exists with the same scope, as fixed in the glossary (${BASE}\\glossary.json, which you must read and follow: one English per Arabic term): inflection, indeclinability, declinable, indeclinable, nominative, accusative, genitive, jussive, nunation, diptote, verbal noun, active participle, passive participle, verbal adjective, elative, diminutive, relative adjective, broken plural, sound plural, dual, agent, deputy agent, subject, predicate, direct object, absolute object, adverbial object, object of purpose, object of accompaniment, circumstantial accusative, specifier, exception, vocative, adjective, emphasis, coordination, substitute, annexation, relative noun, relative clause, demonstrative, pronoun, particle, preposition, abrogator, assimilation, letter substitution, weak-letter change, elision, pause, augmentation, radical, augment, pattern, morphology, syntax, and so on.
2. No transliteration in parentheses after an English term, and no literal gloss beside it: "Agent (fāʿil)" becomes "Agent"; "Built (indeclinable) word (al-mabnī)" becomes "Indeclinable word"; "Specifier (tamyīz) of a relation" becomes "Specifier of a relation".
3. A transliterated Arabic word is used, alone and with its diacritics, only where English has no term of the same scope and the Arabic word is how English books name it: the particles and words themselves (inna, kāna, illā, law, ḥattā, rubba; the names of letters), the verb and noun patterns (faʿala, afʿala, fāʿil, fuʿayl), the vowels and signs (fatḥa, kasra, ḍamma, sukūn), ilḥāq, imāla, ishmām, rawm. A concept that is a particular word or pattern keeps that word as its name, in transliteration, with what it is in plain English after it only when the Arabic name itself adds it (إنّ المكسورة: "inna with kasra").
4. Sentence case; a noun phrase of one to eight words; no colon; no explanation and no example (the definition does that); a parenthesised second term only when it is itself an English term the reader may meet.
5. The English says what the Arabic names say, no more and no less; when the current English already follows the style, keep it unchanged.
6. The same Arabic term gets the same English everywhere; two concepts with different Arabic names should not end with the same English unless the Arabic names are synonyms.`

const GL = {
  type: 'object',
  properties: {
    glosses: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, en: { type: 'string' }, changed: { type: 'boolean' }, reason: { type: 'string' } }, required: ['id', 'en'] } },
    notes: { type: 'string' },
  },
  required: ['glosses'],
}

const units = []
for (let i = 1; i <= args.n; i++) units.push(`u-${String(i).padStart(3, '0')}`)
const res = await pipeline(
  units,
  u => agent(
    `${STYLE}\n\nRead the unit file ${BASE}\\concepts\\${u}.json: thirty concepts, each with its id, the Arabic names the books use, the current English, the best definition in Arabic and English, the parents the books give it, and the outlines that show it. Give every concept its English name under the style. Return every id of the unit, with changed=true and a short reason where you changed the current English.`,
    { label: `gloss:${u}`, phase: 'Gloss', schema: GL }),
  (v, u) => v && agent(
    `${STYLE}\n\nThe unit file is ${BASE}\\concepts\\${u}.json (read it, and the glossary). A glosser proposed these English names:\n${JSON.stringify(v.glosses)}\n\nCheck each adversarially against the six rules: a transliteration left where English has the term; a parenthesised transliteration or gloss; a glossary term rendered differently; an English that says more or less than the Arabic names (compare with the definition); title case; more than eight words; two different concepts given the same English. Correct what fails, keep the rest. Then write the final list as JSON to ${BASE}\\concepts\\${u}.out.json in the form {"unit": "${u}", "glosses": [...]} (Write tool, UTF-8) and return it, with changed=true and a reason wherever you changed the glosser's proposal.`,
    { label: `verify:${u}`, phase: 'Verify', schema: GL }),
  (v, u) => v ? { unit: u, n: v.glosses.length, changed: v.glosses.filter(x => x.changed).length } : { unit: u, failed: true },
)
const failed = res.filter(r => !r || r.failed)
log(`${res.length - failed.length} units done, ${failed.length} failed; ${res.filter(Boolean).reduce((n, r) => n + (r.changed || 0), 0)} names changed`)
return { units: res.length, failed: failed.map(r => r && r.unit), changed: res.filter(Boolean).reduce((n, r) => n + (r.changed || 0), 0) }
