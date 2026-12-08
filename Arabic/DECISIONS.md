# Arabic Map: decisions

Locked on 30 October 2026 at the start of the restart. Change a decision here first, then change code or content. The reasoning behind each decision is in `Arabic Map Restart - Analysis and Workflow.md`.

## 1. Goal and scope

- A map of Arabic grammar, نحو and صرف first, later بلاغة and تجويد as side-maps on the same pipeline.
- Readers: students of classical Arabic on phones and desktops. Author: one person, writing in evenings, with Claude Code as a bounded assistant.
- Published at `https://ixm-ibrahim.github.io/Diagrams/Arabic/map/` from this repository. The old draw.io export stays reachable as `ArabicMap_legacy.html` for at least one month after the new map replaces it.
- Success metric: any concept opens in under a second on a phone and any term is found in two keystrokes; the author can add or fix a node in under five minutes at the desk.

## 2. Architecture

- **Content is data.** One concept = one Markdown file with YAML front matter under `Arabic/content/`. Tables, lists, glossary, sources, learning paths and excerpts are YAML or JSON under `Arabic/data/`. Nothing is ever copied; concepts reference each other by `id`.
- **Prerendered static site.** `Arabic/tools/build.py` renders one HTML page per concept plus chapter maps, generated views, table pages, an outline, search records and a status dashboard into `docs/Arabic/map/`. The browser never holds more than one concept's DOM.
- **Hybrid "map" UI.** Pages for content; the map feeling comes from a persistent collapsible outline, breadcrumbs with "also under" chips, a per-page neighbourhood block and per-chapter maps, all plain HTML that reflows. No zoomable whole-graph canvas as the primary UI.
- **Not in scope, by decision:** no runtime graph library, no JavaScript framework, no bundler, no CMS, no server, no database at runtime, no third-party requests from the published pages. Revisit only when a concrete reader need is written down in an Issue.

## 3. Toolchain

- Python 3.14 only. Pinned in `Arabic/tools/requirements.txt`: Jinja2, PyYAML, pydantic, lxml, mistletoe, pytest, plus fonttools and brotli for one-time font subsetting.
- Node 24 exists on the author's machine (Visual Studio bundle, off PATH). It is not used: one toolchain is simpler for one author, and the Comparative Religion retrospective warns against over-engineering.
- Run Python as `python -I -X utf8 …` on Windows so Arabic prints correctly and the current directory is not on the import path.
- Editor: VS Code with the workspace settings in `.vscode/settings.json` (LF, UTF-8 without BOM, word wrap for Markdown and YAML).

## 4. Content model

- **`id`**: an immutable ASCII slug derived from the Arabic term in diacritic-free ALA-LC (`ism-maqsur`, `harf-bi`, `alamat-al-irab`), never from the English gloss. The `id` is the URL. Renames use `aliases:` and produce meta-refresh redirects; cap alias churn.
- **Graph**: a DAG via `parents[]`. `parents[0]` is the breadcrumb spine and is chosen by the pedagogical path first (where a student meets the concept), morphological placement second. Other parents render as "also under". Sibling order lives in the parent's `children_order[]`. Cycles fail the build.
- **Facets** (`facets{}`) carry the cross-cutting classifications so the three old organising principles (by category, by final vowel, by sign and function) become generated views over one dataset. Allowed keys and values are defined in `tools/schema.py`.
- **Kinds**: `domain`, `axis`, `category`, `concept`, `particle`, `pattern`, `table`, `list`, `note`, `procedure`, `pattern-table`, `mnemonic`, `minimal-pair`.
- **Status ladder**: `stub → imported → draft → reviewed → verified`, with the definition of done in section 9. Stubs render greyed, never hidden.
- **Body sections**, in this order and with exactly these H2 headings: Definition, Rules, Types, Contexts, Caveats, Examples, Iʿrāb, Notes, Khilāf, Mnemonics, See also. Unknown headings, `???`, `TODO` and placeholder text fail the build.
- **Structured blocks live in front matter, not prose**: `irab[]` (IrabEntry), `meanings[]` (ParticleMeaning), `khilaf[]`, `minimal_pairs[]`, `mnemonics[]`, `steps[]`. The analysed word in an IrabEntry is its own field so copy-paste residue cannot recur.
- **Examples** are bullets of the form `- ARABIC — ENGLISH {ref}` where `{ref}` is `{q=20:12}` for the Qurʾān, `{h=sunnah.com/bukhari:1}` for ḥadīth, `{p=poet|shāhid}` for poetry, `{c}` for a constructed example. Every example in a `reviewed` concept carries a ref.
- **Record count target** for the migrated old map: about 300 to 350 concepts (re-measured 30 October 2026 in concept titles after the placeholder correction: about 350 distinct titles over 692 tree nodes; 611 card slots hold 157 distinct bodies, about 110 of them finished cards; 382 slots are placeholders: a finished card, a blank template or a bare "-" box standing under a title not yet written). Each title without a finished card becomes one `status: stub` record with its node and placeholder slot cell ids recorded in `legacy_ids[]`; a placeholder's owners are never added to the source card's `parents[]`; when a legacy id already exists among the hand-authored concepts, the hand-authored file wins: its `legacy_ids[]` and `todo[]` grow and the legacy body goes to `build/variants/<id>/` for a manual merge, after homonyms have been split by parent slug. Re-measure in Phase 2 and update this line.

## 5. Terminology and glossary

- Arabic term first, always fully vocalised, one canonical spelling per term, held in `data/glossary.yaml` together with one English gloss, the transliteration and the forbidden variants. Lint rejects forbidden variants.
- English conventions: اسم = noun, فعل = verb, حرف = particle; إعراب of nouns is "case" (nominative, accusative, genitive) and of verbs is "mood" (indicative, subjunctive, jussive); فاعل = subject (agent), مفعول به = direct object, مبتدأ = subject of a nominal sentence, خبر = predicate, مضاف إليه = genitive annex, نعت = adjective (attribute). Alternative conventions (Western linguistic, Indo-Pak) are recorded in the glossary and selectable by the reader, never mixed in one page.
- Arabic punctuation (، ؛ ؟) inside Arabic runs; Latin punctuation outside them.

## 6. Transliteration

- ALA-LC: ā ī ū, ḍ ḥ ṣ ṭ ẓ, ʿ for ع, ʾ for hamza, digraphs sh gh kh th dh, no assimilation of the article (`al-shams`), tāʾ marbūṭa as `-a` (and `-at` in iḍāfa), no sukūn marks.
- Transliteration is generated from the vocalised Arabic by `tools/translit.py` as a reviewed draft and may be overridden per concept.
- The AutoHotkey "English Diacritical Keyboard" stays as an input aid. Its single-character digraph shortcuts (ş ḡ ḵ ṯ ḏ) are an authoring convenience and are normalised to sh gh kh th dh by `check.py --fix`.

## 7. Arabic text rules

- Unicode NFC everywhere. UTF-8 without BOM. LF line endings.
- No sukūn on long-vowel letters (مَجْرُور, not مَجْرُوْر). The legacy corpus uses the sukūn convention; it is converted once, as a single reviewed diff, during migration. Never normalise inside Qurʾān quotations or poetry.
- No Qurʾānic-only glyphs (ٱ, dagger alif, pause marks) outside Qurʾān quotations; no Persian yeh or kāf; no zero-width characters.
- Hamzat al-waṣl words (اسم, اثنان, استفهام, ابتداء, ابن) take no hamza glyph.

## 8. Direction, typography, theming

- The document is left-to-right. Every Arabic run sits in `<span lang="ar" dir="rtl">` (or a block with `dir="rtl"`). The Arabic-first reading mode reorders and resizes the title block only; the layout is never mirrored.
- Arabic body text at 20 px or larger with line-height 1.9. Self-hosted Noto Naskh Arabic (SIL OFL, no Reserved Font Name) subset with `pyftsubset … --layout-features='*' --flavor=woff2`, keeping U+0600–06FF, U+0750–077F, U+08A0–08FF, U+FB50–FDFF and U+FE70–FEFF, never split across `unicode-range` files, with `OFL.txt` shipped beside it. Amiri (also OFL) for āyāt once Qurʾān rendering lands. Until the font files are added, the stylesheet falls back to the system Naskh fonts.
- Colours are semantic tokens in `static/tokens.css`, eight or fewer, keyed by `kind` and `status`; light and dark themes; the maroon banner is kept for site identity only. No gradients, drop shadows or grey text backgrounds.
- Native `<details>` for progressive disclosure. No `hidden="until-found"`. A small script opens ancestor `<details>` when a URL hash targets content inside one.

## 9. Definition of done per status

- `stub`: `id`, `term_ar`, `term_en`, `kind`, `parents`; `legacy_ids` (node and slot cell ids) when migrated from the old map.
- `imported`: parsed from the old map, ids stable, reachable at a URL, `legacy_ids` recorded.
- `draft`: Arabic and English definition present; three or more examples.
- `reviewed`: glossary-clean; transliteration reviewed; every example carries a ref; iʿrāb as `irab[]` entries; zero lint warnings.
- `verified`: at least one Turath or matn source resolved to an excerpt; `reviewed_by` and `verified_on` set.

## 10. Citations and the Qurʾān

- Citation object = TurathKit's: `{book_id, record_id, text_sha256, volume, printed_page}` plus a human label from the catalog. The 213-book NahwSarf collection is an authoring backend only; the site ships small committed excerpts under `data/excerpts/`, resolved and sha-checked by `tools/cite.py` (Phase 4).
- Excerpt policy per source, enforced by the resolver: `full` for public-domain matns (Alfiyyah 356 and 8522, Ājurrūmiyyah 11371, Qaṭr 11376, Shudhūr 96770, Lāmiyyat al-Afʿāl 344, Shāfiya 22391, Kāfiya 122234, Mulḥa 7840); `short` (about six lines) for classical shurūḥ; `paraphrase` with attribution for modern copyrighted works.
- Web sources carry a tier (A: the هداية النحو outline; B: teaching handouts; C: learnarabiconline; D: Kalimah and Wikipedia body text), a licence, a retrieval date and a Wayback link. The two big tables carry the provenance line "author synthesis from هداية النحو §إعراب الاسم and learnarabiconline lessons 7–8".
- Qurʾān: one Tanzil edition (`simple-clean`) committed unmodified with its notice; typed text is matched after stripping and folding, distance ≤ 2 auto-adopts the canonical text and keeps `legacy_text`; more than one candidate āyah needs a manual pick; rendered text is always canonical. Until Phase 4, `check.py` validates only the `{q=S:A}` syntax.

## 11. URLs and publishing

- `map/` home; `map/n/<id>/` concepts; `map/d/<domain>/` chapter maps; `map/t/<table>/` tables; `map/f/<facet>/<value>/` generated views; `map/p/<path>/<step>/` guided paths; `map/search/`; `map/sources/`; `map/glossary/`; `map/outline.html`; `map/_status.html`. All links relative.
- Pages keeps publishing `main:/docs` with the legacy build and `docs/.nojekyll`. Build output is committed. CSS, JS, JSON and font files get content-hashed names. A GitHub Actions workflow (`check.yml`) runs lint, tests and a dry-run build on every push and never deploys. Switching Pages to an Actions deploy is deferred until the static copy of the other draw.io pages is proven.
- Pushes are batched (legacy Pages builds are soft-limited to ten per hour). Tag `content-vN` at each chapter promotion.

## 12. Performance and accessibility budgets

- Enforced by `build.py --check`: concept page ≤ 40 KB, `outline.html` ≤ 200 KB, CSS ≤ 15 KB, JS ≤ 30 KB, `search.json` ≤ 400 KB, fonts ≤ 250 KB, zero third-party requests, first view ≤ 300 KB. Lighthouse mobile ≥ 95 at milestones.
- `lang` and `dir` on every Arabic run; keyboard-operable everything; visible focus; contrast ≥ 4.5:1 in both themes; no hover-only affordances; `prefers-reduced-motion` honoured; list equivalents for every map.

## 13. Licence (provisional, confirm before the first public announcement)

- Prose: CC BY-SA 4.0 (allows reuse of Wikipedia-derived taxonomy text). Code: MIT. Fonts: SIL OFL with their notices. Qurʾān text: Tanzil terms. Turath excerpts: per excerpt policy. A `LICENSE` file and a footer line land with Phase 3.

## 14. Repository conventions

- `main` is the published branch. The Arabic Map is developed on `main` in small commits (one concept or one tool change per commit). History is kept as is; `git filter-repo` only if the repository nears 1 GB.
- `*.bkp`, `desktop.ini`, `Arabic/Sources/`, `Arabic/build/` and the Turath data roots are ignored. `Arabic/TurathKit/` is versioned (it is the author's own tool).
- Never commit another draw.io export or backup. `Arabic/legacy/` is frozen.

## 15. Open items

- Download Noto Naskh Arabic (and Amiri) and run the subset step; needs the author's go-ahead for the download.
- Confirm the licence choice in section 13.
- Check whether the VS Code YAML extension validates front matter inside `.md`; if not, rely on `check.py` run-on-save.
- Decide the grace period for `ArabicMap_legacy.html` after Phase 3 (default one month).
