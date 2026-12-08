export const meta = {
  name: 'term-propagate-2',
  description: 'Carry the second review’s term changes and the panel’s translations of transliterated words into every compound name and page of the map: an editor rewrites each touched text where the sense applies, a checker verifies each batch',
  phases: [
    { title: 'Rewrite', detail: 'one editor per batch of touched texts' },
    { title: 'Check', detail: 'one checker per batch' },
  ],
}

const B = args.base
const RESULT = { type: 'object', properties: { results: { type: 'array', items: { type: 'object', properties: {
  h: { type: 'integer' },
  action: { type: 'string', enum: ['leave', 'rewrite'] },
  new_text: { type: 'string', description: 'the whole rewritten text, for a short text (a name)' },
  subs: { type: 'array', description: 'for a long text: exact fragments to replace, each unique in the text', items: { type: 'object', properties: { old: { type: 'string' }, new: { type: 'string' } }, required: ['old', 'new'] } },
  note: { type: 'string' },
}, required: ['h', 'action'] } } }, required: ['results'] }

const CONVENTIONS = `This is a map of Arabic grammar (naḥw and ṣarf) for an English-speaking student; every concept has an Arabic name and an English one. A term review has decided new English for some Arabic terms (each change: the Arabic term, old English, new English), and a panel has decided that certain transliterated words are to be translated wherever they occur (a change with an empty Arabic: the word, and its English; "forms" gives the noun form and the adjective form, 'shortened noun; shortened', and you use whichever the sentence needs). Your job is to carry each change into the texts that contain the old English, but only where the English word is used in the sense of that Arabic term.
Rules:
- Each text comes with the Arabic it names ("ar"). Apply a term change when the old English stands for that Arabic term in this text (the Arabic contains the term, or the English clearly means it). Leave the word when it is used in another sense: "Rule" for حكم is not القياس; "Bare" for المجرد (unaugmented) is not المجرد من أل والإضافة; "Head" of a sentence is not المتبوع; "ṣarf" meaning the tanwīn of full declension is not the science of morphology; "shortened" for a shortened (apocopated) form of a word is not the shortened noun (المقصور); a letter name (tāʾ, wāw, hamza) stays a letter name.
- A panel word is translated in every text where it is that term (a page saying 'the maṣdar governs' becomes 'the verbal noun governs'; 'takes tanwīn' becomes 'takes nunation'); keep an Arabic gloss in parentheses only where the text already carries one for a different purpose.
- Keep everything else of the text exactly as it is: no other wording, no punctuation, no capitalisation changes beyond the replaced words. Sentence case: capitalise the new English only where the old one was capitalised. Adjust the grammar of the replaced phrase only as far as the replacement requires ("the maqṣūr noun's alif" -> "the shortened noun's alif"; "Nouns in the genitive by cause" -> "Genitive nouns by cause").
- When a replacement would make the name clumsy or wrong, produce the natural English that keeps the same meaning and the map's pattern for sibling names, reordering minimally.
- A text can be touched by several changes: apply every one whose sense applies, in one rewrite.
- For a short text (a name, flagged "long": false) return the whole new text in new_text. For a long text ("long": true, a page or an intro) return subs: exact fragments to replace, each fragment copied verbatim from the text and long enough to be unique in it (a few words of context), with its replacement; do not return the whole text.
- action "leave" when nothing applies (say why in note, briefly).`

const batches = []
for (let i = 1; i <= args.n; i++) batches.push(`h-${String(i).padStart(3, '0')}`)

const res = await pipeline(
  batches,
  b => agent(`${CONVENTIONS}

Read the batch file ${B}/hits/${b}.json (Read tool). For EVERY text in "texts", in order of "h", decide and return the result. Write the same JSON to ${B}/hits/${b}.rewrite.json with the Write tool, then return it.`, { label: `rewrite:${b}`, phase: 'Rewrite', schema: RESULT }),
  (r, b) => {
    if (!r) throw new Error(`${b}: no rewrite`)
    return agent(`${CONVENTIONS}

You are the checker. Read the batch file ${B}/hits/${b}.json and the editor's rewrites ${B}/hits/${b}.rewrite.json (Read tool). For EVERY text, verify the editor's result against the rules: (a) every change whose sense applies was applied, and none whose sense does not apply; (b) nothing else in the text changed; (c) a rewritten name is natural English in the map's pattern; (d) for a long text each "old" fragment occurs verbatim exactly once in the text. Return the FINAL result for every text (the editor's where right, your corrected one where wrong), in the same shape, with note saying "ok" or what you corrected. Write it to ${B}/hits/${b}.final.json with the Write tool, then return it.`, { label: `check:${b}`, phase: 'Check', schema: RESULT })
  },
)
const done = res.filter(Boolean)
log(`${done.length}/${batches.length} batches done`)
return { batches: done.length, failed: batches.filter((b, i) => !res[i]) }
