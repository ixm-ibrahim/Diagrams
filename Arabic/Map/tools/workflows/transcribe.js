export const meta = {
  name: 'transcribe-pages',
  description: 'Transcribe scanned Arabic book pages from their images, one agent per page, writing one JSON per page',
  phases: [{ title: 'Transcribe', detail: 'one agent per page image' }],
}

const DIR = args.dir
const OUT = args.out
const SCHEMA = {
  type: 'object',
  properties: { page: { type: 'integer' }, printed_page: { type: ['integer', 'null'] }, chars: { type: 'integer' }, kind: { type: 'string' } },
  required: ['page', 'chars', 'kind'],
}
const pages = []
for (let i = args.start; i <= args.end; i++) pages.push(i)
const res = await pipeline(
  pages,
  i => {
    const name = `p${String(i).padStart(3, '0')}`
    return agent(
      `You are transcribing one scanned page of a printed Arabic grammar textbook (النحو التطبيقي، خالد عبد العزيز) so that it can be read like the other books in a digital library. Open the image ${DIR}\\${name}.png with the Read tool and transcribe it EXACTLY as printed: every word, in reading order, with the diacritics the print shows (do not add or remove vowels), the Arabic-Indic numerals as printed, punctuation as printed, footnote markers as (١) (٢). Keep the printed line breaks only where they are paragraph or list breaks; join the lines of one paragraph with a space. Put each heading (the larger or bold centred titles such as "ثانيا الفعل", "أقسام الفعل", "الباب الأول: ...") on its own line prefixed by "## ". Keep the lists and examples one per line as printed (lines starting with "-" or numbered). Do not translate, do not explain, do not correct the author, do not summarise. If the page is a cover, a blank, a title page, a table of contents or a publisher's page, transcribe it too and say so in kind.
Then write a JSON file to ${OUT}\\${name}.json (Write tool, UTF-8, no BOM) of the form {"page": ${i}, "printed_page": <the printed page number in the running head, as an integer, or null>, "running_head": "<the running head text without the number, or empty>", "kind": "<text|cover|blank|title|contents|publisher|other>", "body": "<the transcription, headings prefixed ##, lines separated by \\n>", "footnotes": "<the footnotes below the rule, one per line, or empty>"}. Return only {page, printed_page, chars (length of body), kind}.`,
      args.model ? { label: `page:${i}`, phase: 'Transcribe', schema: SCHEMA, effort: 'low', model: args.model } : { label: `page:${i}`, phase: 'Transcribe', schema: SCHEMA, effort: 'low' })
  },
  (v, i) => v ? v : { page: i, failed: true },
)
const failed = res.filter(r => !r || r.failed)
log(`${res.length - failed.length} pages transcribed, ${failed.length} failed`)
return { pages: res.length, failed: failed.map(r => r && r.page), kinds: res.filter(r => r && !r.failed).map(r => `${r.page}:${r.kind}:${r.printed_page}`) }
