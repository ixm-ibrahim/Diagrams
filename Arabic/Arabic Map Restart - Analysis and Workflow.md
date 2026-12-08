# Arabic Map restart: what you attempted, the best way to do each part, and the workflow

Prepared 30 October 2026 for the Arabic Map project (`Diagrams/Arabic`).

**How this was produced.** The old draw.io file, the planning page, the PNG exports, the saved sources, the AutoHotkey keyboards, TurathKit and the seven Turath collections, the Food Map and Comparative Religion projects, the repo history and the live page at `ixm-ibrahim.github.io/Diagrams/Arabic/ArabicMap.html` were all read or measured directly. Three independent designs (an engineer's, a learner's and a solo-author's) were then drafted and scored by three judges, merged into one recommendation, and the ten load-bearing facts behind it were each attacked by two independent fact-checkers. Five facts survived unchanged, four were corrected and one was measured, and the corrections are folded in below (Appendix A lists them); the measured one, the record count, was re-read on 30 October 2026 after you explained the placeholder convention. Where a number in this document conflicts with anything you may have seen elsewhere, the number here comes from the primary source (the XML file, the live HTTP response, or the machine itself).

---

## Summary

*Amended 30 October 2026 after your correction: the repeated cards in the old map are placeholders for concepts not yet written, not copies made to show one card in several places. The amendment touches Summary points 1 and 4, the numbers table in 1.1, the placeholder paragraph in 1.2, the "Propagated typos" and "Placeholders shipped" bullets in 1.4, diagnosis point 4 in 1.8, the content-storage, information-architecture, migration, QA and search aspects in 2.2, the facts paragraph, migration rules 6, 7 and 11 and the acceptance line in 2.5, the Phase 2 and Phase 5 plans, the definition of done, Appendices A and B, and the record-count target and definition of done in DECISIONS.md. The measurements behind it are given in 1.2; a review pass the same day corrected the unit errors of the first amendment and found about nine cards, not four, written in two divergent versions.*

1. **What you built** was a single 10 MB draw.io canvas holding about 2,740 boxes and 1,180 arrows: a bilingual (vocalised Arabic over English) taxonomy of نحو and إعراب with about 350 distinct concept titles and about 110 distinct finished definition cards in a fixed "definition, rules, examples, notes, iʿrāb" template. The cards belong to fewer titles than that, since some titles hold several cards, so roughly 280 to 310 titles have no card of their own. You built the skeleton first and filled cards later: about 380 card slots still hold a placeholder: a finished card copied under a new title as a stand-in, a blank template or a bare "-" box. Genuine reuse of one card in two places is rare (about 30 copies). About nine cards exist in two divergent versions, most of them concepts such as المقصور and المثنى that sit under two classification axes and were written out twice. الصرف, التجويد and البلاغة are empty stubs. No book, scholar or verse reference appears anywhere in the map.
2. **Why the export lags** is structural, not a settings problem: the whole XML is inlined into one HTML attribute (12.7 MB, 2.35 MB over the wire), a 4.9 MB third-party viewer parses it synchronously, renders every visible label as an SVG foreignObject, and re-lays out everything on every zoom or fold. The viewer also auto-fits the canvas to the window, so labels you authored at 4 px render at about 1.3 px. There is no search, no deep link, no mobile layout.
3. **The best way to redo it** is to stop treating the map as a drawing and treat it as data: one Markdown file per concept with validated YAML front matter, tables and lists as YAML, references instead of copies, and a small Python build (everything needed is already installed) that prerenders one small HTML page per concept plus an outline, chapter maps, generated views, a flat search index and sha-checked Turath excerpts into `docs/Arabic/map/` on the GitHub Pages site you already have. No framework, no graph library, no server. The "map" feeling comes from a persistent collapsible outline, breadcrumbs with "also under" chips, a per-page neighbourhood block and per-chapter maps, all plain HTML that reflows on a phone.
4. **The workflow** is seven phases: decisions and repo hygiene; schema and build skeleton proven on 10 to 20 hand-written concepts; extraction of the old map with a triage pass; reader UI completion; the citation layer against your Turath library; the nahw editorial pass chapter by chapter; then ṣarf as a greenfield, data-driven module. Engineering to replace the old map is roughly two to three months part-time. Triage of the old content is an estimated 35 to 55 hours. The long pole is writing the 280 to 310 concepts you planned but never filled, so the plan publishes the imported core early and shows every unfilled concept as a greyed stub with a status badge instead of hiding it.

---

## Part 1. What you attempted before

### 1.1 The artefact in numbers

`Arabic/Arabic.drawio`, one page named "ArabicMap", uncompressed XML saved by draw.io 26.0.16.

| Measure | Value |
|---|---|
| File size | 10,146,923 bytes (plus a 9.5 MB `.$Arabic.drawio.bkp` beside it) |
| Cells | 3,921 = 2,740 vertices + 1,179 edges |
| Canvas extent | about 4,000 × 2,350 model px; 80% of boxes sit in three 400-px columns |
| Nesting depth | up to 5 levels; 1,269 top-level boxes, 1,471 nested |
| Swimlane wrappers | 545, of which 518 wrap exactly one child; 402 of those are saved collapsed |
| Grey definition cards (`#E6E6E6`) | 498, of which 449 sit directly inside a one-child wrapper |
| Cyan hexagons (`#00FFFF`) | about 300 classification headers, property folders and alphabet letters |
| Distinct fill colours | about 95 |
| Tables (`shape=table`) | 96 containers, 168 rows, 553 cells, deduplicating to 45 distinct tables |
| Tree-folding nodes | 839 with `treeFolding=1`; 517 cells saved `collapsed=1` |
| Invisible edges (`opacity=0`) | 642 (404 into card wrappers, 96 wrapper to wrapper, 96 wrapper to property folder, 46 concept to concept or dangling) |
| Opaque edges | 537, of which only 90 to 147 are visible when the page opens; 19 edges dangle |
| Labelled boxes | 1,848: 692 tree-node labels (381 distinct; the repeats are the property-folder label, the alphabet letters and section headers), 611 card slots (157 distinct bodies, about 110 of them finished cards) and 545 table cells (173 distinct) |
| Long labelled boxes (> 200 characters) | 548 (439 card slots, 107 table cells, 2 node labels), collapsing to about 150 distinct (98 card bodies, 50 table cells, 2 labels); the حرف identifier card alone fills about 110 of the slots |
| Visible text | about 615,000 to 626,000 characters, carried by 3.95 million characters of label HTML |
| Font sizes | 890 boxes at 4 px, 118 at 1 px, 369 at 8 px; inline 6 to 8 px runs everywhere |
| Embedded images | 3 PNGs as base64, 18% of the file, all hidden at load |
| Orphans | 680 hidden cells (417 top-level boxes with their children) unreachable from the root in 133 islands, plus 23 visible islands (13 sticky TODOs and 10 legend and example boxes); roughly 100,000 to 120,000 characters of text (about 16% of everything). 130 of the hidden cells are the 65 edge-less card wrappers and their cards, which rule 2 re-attaches by geometry |
| Rendered at load | 172 vertices and 166 edges; 2,793 cells hidden |

### 1.2 How you authored it: the conventions you invented

**Bilingual node labels.** Every concept is one HTML label: fully vocalised Arabic term, then the English gloss, then a bracketed alternative, for example `الاِسْمُ المَنْقُوْص / Deficient Nominals / [Ending with ـِي]`. Arabic and English share one string, which is the root of the bidi damage (`(ِAnd`, `تُمَا ,تُمْ`) seen in many labels.

**Colour as type.** Cyan hexagons mark a classification criterion (مِنْ حَيْثُ…, أَقْسَامُ…) and every "عَلَمَات/خَصَائِص Identifiers/Properties" folder (120 of them) and every alphabet letter; grey `#E6E6E6` is a definition card; `#B3B3B3` is a table header row; `#FFCCCC` is a caveat or counterexample row; everything else is a per-subtree hue with lighter children (greens for sentences, yellows for phrases and plurals, pinks for gender, blues for pronouns and definiteness, purples for derivation, a unique pastel per particle meaning). Seven boxes carry the invalid fill "-" and one uses a `light-dark()` CSS value. The convention was never written down or given a legend.

**The hover-card idiom.** To make a definition appear on demand you wrapped a grey 150 × 150 px card (font size 4) inside an empty-label swimlane 1.67 px tall, saved it collapsed, and attached it to its owning concept with an invisible (`opacity=0`) arrow. There are 518 such wrappers. This is why the published page looks like a grey field with a few boxes: the content is there, folded shut, and only revealed by clicking plus signs that readers never discover.

**The card template.** Cards follow a consistent matn-then-sharḥ order: vocalised Arabic definition, English definition, numbered rules with a./b. sub-conditions, a `***caveat***` line, "Examples" (usually five, mostly Qurʾānic, never referenced by sūrah and āyah), then "Notes" holding iʿrāb triples for رفع, نصب and جر, for example `نَعَتٌ لِ(أَيَّام) مَجْرُوْرٌ، وَعَلَامَةُ جَرِّهِ الفَتْحَةُ، لِأَنَّهُ مَمْنُوْعٌ مِنْ الصَّرْف`. This template is the single most reusable thing in the old map: it maps one-to-one onto a schema.

**Tables as stacked boxes.** The 21-row declension-signs table and the 14-row diptote table were built as draw.io table shapes and then pasted in slices wherever needed; 43 smaller tables hold paradigms and "Simple Cases".

**Placeholder cards, not duplication.** The 611 card slots hold only 157 distinct bodies, and 454 slots repeat a body found elsewhere. Almost all of that repetition is scaffolding: you created the node, attached a copy of some finished card or a blank template as a stand-in, and meant to come back. Measured by the titles of the nodes they hang under, 382 of the 454 repeats sit under differing titles, 30 are the same card deliberately reused under the same title, and 42 are header slots, repeated section headings rather than cards. A few source cards dominate the placeholder class: the "always indeclinable" card alone stands under 30 titles including اسم الفاعل, الصفة and المصدر; the حرف identifier card (لَا يَقْبَلَ شَيْئًا مِنْ عَلَامَاتِ الاسْم) fills about 110 slots, mostly in the property folders of the particle branches, and the حرف definition another 90 under the same titles; the اسم definition stands under 8 titles; the 36 bare "-" boxes and 27 blank "تَعْرِيفُ الإِصْطِلَاحِي" templates are placeholders of the emptier kind. Drift between versions of one card is real but small, about nine families: three where two versions share one owner (البناء, حروف الجر and the تقديري rule for verbs ending in alif) and at least five where a concept that sits under two classification axes was written out twice with divergent text (المقصور under soundness and under تقديري, المثنى, جمع المذكر السالم, جمع المؤنث السالم, منتهى الجموع). Those five are the one place where the first reading of the map, repeated cards as one concept shown in several places, was right. The remaining near-duplicates are placeholders you had begun to edit, or distinct cards that merely share an opening formula. Titles that recur in several branches (المصدر and الأسامي المبهمة under four parents; الألوان and اسم التفضيل under three) may be intended multi-parent concepts or placeholder subtrees; only you can say, so the extractor folds each into one flagged record by default and lists it on the migration review page rather than deciding silently. Only four boxes have two opaque incoming arrows from existing boxes (eight if dangling arrows are counted), and two of them (مَصْدَر and مُشْتَقّ) form a cycle. The big tables are pasted once in full plus nine slices.

**Three organising principles at once.** The نحو branch classifies by category; a separate "تَقْسِيمُ الأَلْفَاظِ حَسَبَ الإِعْرَاب" branch classifies by final vowel (مضموم, مفتوح, مكسور, مجزوم × اسم, فعل, حرف, twelve empty cyan stubs); the إعراب branch classifies by explicit versus implied sign. They were drawn as parallel subtrees instead of being views over one set of concepts.

### 1.3 What the map covers

The root "Arabic Map" fans out to five domains. التَّجْوِيد, الصَّرْف and البَلَاغَة are "(WIP)" with zero children.

**النَّحْو** follows the classical "map of the language": لَفْظ → مُهْمَل / مَوْضُوع → الكَلِمَة (اسم, فعل, حرف, each with its علامات) and مُرَكَّب (phrase types: بياني, عطفي, إضافي, إشاري, عددي, مزجي; sentence types: خبرية فعلية / اسمية and إنشائية طلبي / غير طلبي with eleven leaf kinds). Nouns are then classified along eight independent axes: definiteness, gender, number (including sound and broken plurals, قلة, كثرة, منتهى الجموع, جمع الجمع, اسم الجمع), soundness (صحيح, ممدود, مقصور, منقوص), proper-noun onomastics (four sub-axes), descriptive predication (موصوف and صفة with the derived-noun family), derivation (جامد, مشتق, and eight kinds of مصدر), and special phenomena (تعجب, أصوات, مدح وذم, قسم). Particles get a governing versus non-governing taxonomy, 17 meaning-kinds, 21 حروف جر, 10 نواصب, 18 جوازم, a 26-letter alphabetical index, and 13-meaning deep dives for بِ and مِنْ with substitution tests ("يُعرَفُ بِصِحَّةِ وَضْعِ (X) مَكَانَهُ").

**الإِعْرَاب** is the strongest part: معربات versus مبنيات, لفظي versus تقديري, the full 21-row table of declension signs (eleven "Types"), the 14-row diptote table with reasons, examples, counter-examples and Qurʾānic cells, the five/six nouns, duals, sound plurals, تقديري cases, the imperfect verb moods, and the mabnī noun classes. The evident backbone is the outline of هداية النحو (nine categories of إعراب الاسم became your 21 rows; nine diptote causes became your 14 rows).

**Missing or stubbed:** المرفوعات, المنصوبات and المجرورات as syntactic functions, التوابع, النواسخ, الإضافة as a chapter, العدد, جملة الشرط, الإعراب المحلي; العوامل / غير عاملة / لا محل لها من الإعراب are three empty stubs; the entire ṣarf system (ميزان, أبواب, إعلال, مشتقات as morphology) exists only as fragments under nahw and in the planning page.

### 1.4 Content defects found

These are catalogued so the new build can turn each class into a lint rule rather than fix them one by one.

- **Copy-paste residue in iʿrāb lines:** the analysed word is wrong in about 30 lines ("Ahmad came" glosses under Qurʾānic verses; "There is no envy…" under four different verses; أَحْمَد examples inside the عُمَر box).
- **Propagated typos:** مَفْسِهَا (one card, pasted 23 times), فَي (the حرف definition and its variants, about 90 slots), مرْفُوْعٌ missing its fatḥah throughout, hamzat qaṭʿ on waṣl words, stray kasrah glued to "(", Persian yeh and zero-width characters pasted from the web.
- **Content errors:** مُسْتَغْفِر labelled اسم مفعول; عَصَا called مبني; "Preposition of Place" for اسم المكان; "Broken" for المنقوص; "active participle" rendered for فاعل.
- **Misquoted verses:** about 15 of roughly 100 Qurʾānic examples differ from the muṣḥaf text (أَوْحَيْتَا أِلَى, يَغُضُّوْنَ for يَغْضُضْنَ, لِمَسْجِدٌ…), some carrying Uthmani-only glyphs.
- **Truncated lists:** نواصب and جوازم lists incomplete; سيفان 7 to 14 and أولو 8 to 12 missing; بِ البدل absent.
- **Placeholders shipped:** about 320 finished cards copied under another title as stand-ins (see 1.2), 27 unfilled "تَعْرِيفُ الإِصْطِلَاحِي" templates (`مُحَمَّدٌ (Muhammad)` examples), 36 bare "-" boxes, about 110 empty property folders, 13 sticky TODOs ("what are the rules for قبل???", "BULTTET POINTS EXISTTTT…"), nine "؟؟؟" items.
- **Inconsistent transliteration:** mu`arab, i3raab, ḍammah, dammah side by side; ş and ḡ (from your AutoHotkey layout) are not ALA-LC (sh, gh).
- **Unexplained conventions:** black versus grey ḥarakāt in the tables (explicit versus تقديري), the blob regions, the dotted grey cross-reference arrows.

### 1.5 Pedagogical devices worth carrying over verbatim

The old map contains teaching devices that have no home in a plain taxonomy and must get their own record types in the new schema:

- Minimal pairs: ضَرَبَنَا / ضَرَبْنَا, يَا رَجُلُ / يَا رَجُلًا, لا رَجُلَ / لا رَجُلٌ, أَسَاوِرَ مِنْ ذَهَبٍ / أَسَاوِرٌ ذَهَبٌ.
- Mnemonics: أَنَيْتُ; dotted ن = نَوَاصِب / fatḥah versus dotless م = جزم / sukūn; م before ن = لَمْ past / لَنْ future.
- Procedures: the four-step imperative-formation algorithm; the six-step "Grammatical Priority" precedence.
- Pattern tables: the 23 "Simple Cases" of إضافة and نعت; the "six non-diptotic prophets" heuristic; مِمَّا / مِمَّنْ assimilation.
- Substitution tests for particle meanings (بِ and مِنْ).
- Notes on qirāʾāt diptotes and the مسح الرأس fiqh example.

### 1.6 Companion artefacts

**The planning page** ("Scratch", exported as `docs/Arabic/ArabicMap_Planning_Notes.html`, 1.5 MB): 828 cells from at least nine paste sessions; 200 swimlane headers of which 156 are empty "-" stubs; about 44 finished cards (the verb trio الفعل / الماضي / المضارع / الأمر, the imperative algorithm, the five signs of the noun); several competing noun taxonomies side by side (نحو مير, جامع الدروس, app.turath.io's categories, a ChatGPT-generated ASCII tree); page pointers into جامع الدروس (108, 115, 147, 155, 159, 160); a "Questions" block and a truncated teacher Q&A; the rule "MAKE ALL NODES UP FRONT, BOTTOM TO TOP, LEFT TO RIGHT"; and your own note that the categories "seem to be overlapping". By your own tags, the real inputs to the map were جامع الدروس, نحو مير, النحو التطبيقي, the Turath category list, a teacher, ChatGPT, learnarabiconline (one URL, `/hamza-verbs/`), and هداية النحو by inference.

**Images.** Four PNG exports in `Arabic/Images/` (Declensional Categories 1,968 × 2,304; Types of Diptotes 1,968 × 2,103; Declinable and Indeclinable 2,583 × 2,574; Types of Isms 6,603 × 2,103, unreadable at page width). Three PNGs embedded in the file as base64: the Arabic-Wikipedia sunburst of حروف المعاني (1.4 MB), a browser screenshot of learnarabiconline's weak-letter table (bookmarks bar included), and a screenshot of an AI-chat answer titled "Types of Radicals in a Word". None is searchable or editable.

**Sources (`Arabic/Sources/`).** Saved 27 October 2026, nineteen months after the map was built, so they are restart inputs rather than the map's inputs. Three learnarabiconline pages (grammar introduction with the لفظ tree and a 24-lesson plan; plurals; patterns reference with 21 prepositions and dialect notes); the ejtaal.net FreeMind outline of هداية النحو (the evident backbone of your إعراب regions; about 35 TODO/LINK placeholders of its own); the Arabic Wikipedia article حرف معنى (thin body, but its navbox is a complete modern-school taxonomy checklist); a Kalimah SEO article dated April 2026 with several errors; and two 2018 ṣarf handouts (`sarf-families.pdf`: Forms II to X by weak-letter type, no Form IX, no quadriliterals; `sarf-summary-table.pdf` from Dar-ul-Huda: 28 gardaans, 6 + 12 abwāb × 12 forms, derived-noun patterns, Indo-Pak terminology). Both PDFs lack ToUnicode maps, so their Arabic cannot be extracted and must be re-typed or read visually.

**AutoHotkey keyboards.** "English Diacritical Keyboard for Arabic" v1 and v2 (160 lines each, plus compiled `.exe`): left-Alt + letter types ā ī ū ḍ ḥ ṣ ṭ ẓ ʿ, right-Alt types ḏ ḡ ḵ ş ṯ, Shift gives capitals, and with an Arabic layout active Alt + a/n/q/w/e/r/t type ٱ, dagger alif and the Qurʾānic stop signs; Alt + p/j give ﷺ / ﷻ.

**TurathKit and the collections.** TurathKit 2.1.1 is a stdlib-only Python CLI (about 1,400 lines with tests) that mirrors turath.io books into a local archive, verifies hashes, builds a SQLite FTS5 index, and answers `search`, `read`, `toc`, `book`, `section` and `copy --category` with versioned `--json` output. Its data contract defines a record identity `(book_id, record_id, text_sha256)`, a heading map where `page` is the 1-based record index (not the printed page), a `numbers` map that for the Alfiyyah (book 356) maps bayt 1 to 1002 to records, and Arabic normalisation rules (strip ḥarakāt, tatweel and Qurʾānic marks; fold أإآٱ to ا and ى to ي; strip one article prefix). You copied seven category collections to `TurathCollections/`; the one that matters here is **31 - NahwSarf: 213 books, 126,107 page records, 3.6 GB on disk (text.json 287 MB), a 1.08 GB index with 494,634 unique words**, including سيبويه, المقتضب, الأصول, الخصائص, المفصل with ابن يعيش, the whole Alfiyyah cluster (356 with the bayt map, ابن عقيل 9904, ابن الناظم 18115, الأشموني 11742 with الصبان 11539, المرادي 9988, الشاطبي 20562, أوضح المسالك 11825), the Ājurrūmiyyah cluster (11371 and its shurūḥ), Ibn Hishām (قطر 11376 / 6970, شذور 96770 / 6969, مغني 6972), and the ṣarf classics (لامية الأفعال 344, الشافية 22391 with شرح الرضي 21567, الممتع 8667, المنصف 10545, شذا العرف 11243), plus النحو الوافي 10641 and جامع الدروس 3284. Nothing in the kit is web-deployable: GitHub limits files to 100 MB and recommends sites under 1 GB. What is reusable is the citation identity, the normalisation rules, the heading and bayt maps, and the per-record HTML conventions for footnotes.

**Your other builds, which set the pattern.** Food Map (`Other/Food Map`, deployed to `docs/Other/Food Map`): vanilla ES modules, Three.js via import map, `tokens.css` light/dark, one observable `state.js`, localStorage plus URL hash, 768 px breakpoint, 44 px targets, `dev_server.py`, a `CLAUDE.md` cold-start brief and a phased plan with validation checklists; deployed by hand-copying into `docs/`, and the two copies have already drifted. Comparative Religion (`Comparative Religion/Final Draft/Website`): a DAG SPA with per-node JSON composed by `compose_data.py`, staged PLAN → AUDIT → VERIFY → APPLY prompts, then a v2 greenfield handoff whose recorded lesson is "the previous site over-engineered… don't add features the user hasn't asked for". Neither is published to `docs/`. The restart should reuse their patterns, not their code.

### 1.7 Publishing setup and measured behaviour

Repo `ixm-ibrahim/Diagrams` (public, pack 541 MB). GitHub Pages serves `main:/docs` through the legacy Jekyll build; there is no `.nojekyll` at the publishing root (the one inside `docs/Other/Food Map/` is inert), no viewport meta on the index pages, and `body { padding: 0 10rem }` in the shared stylesheet. Your checkout sits on branch `phenomenological-grounding` (last commit 9 October 2026) while Pages publishes `main` (23 October 2026) and the two differ under `docs/`. Eighteen revisions of the `.drawio` (7.08 to 10.15 MB) and twelve of the export (7.04 to 12.70 MB) are in history, each re-export adding about 10 MB; a 10.5 MB `docs/Arabic/.$ArabicMap.html.bkp` is tracked but never served.

`docs/Arabic/ArabicMap.html` is a draw.io "Export as HTML": ten lines, one `<div class="mxgraph" data-mxgraph="…">` whose attribute holds the entire XML triple-escaped (10,063,237 characters), and a script tag loading `viewer.diagrams.net/js/viewer-static.min.js`. Config: `zoom: 3, nav, resize, toolbar "zoom layers tags lightbox"`.

Measured 30 October 2026 in Chromium, desktop:

| Metric | Value |
|---|---|
| HTML size, raw / over the wire | 12,702,068 B / 2,348,014 B gzip (no Brotli from Pages) |
| Viewer script | 4.92 MB, 1.10 MB compressed, external dependency |
| Main-thread block before first paint | 0.4 to 1.8 s depending on run; DOMContentLoaded 2.4 s in one run |
| JS heap after load | 60 to 95 MB |
| Auto-fit scale at a 1,000 px viewport | 0.316 (0.44 at 1,366 px, 0.62 at 1,920 px); `zoom: 3` is only a cap |
| Effective size of 4-px labels | about 1.3 to 2.5 px; readers need roughly 10× zoom |
| Rendered SVG | about 9,200 × 7,100 px inside a 993 × 6,905 px scrolling div |
| DOM after load | about 3,200 elements, 104 foreignObject labels, 91 fold icons |
| One Ctrl + wheel zoom step | about 1,050 ms (full SVG re-render) |
| Fold-expand click | median 26 ms rising to 56 ms as the DOM grows; p90 up to 79 ms |
| 307 expansions | 15.3 s cumulative, 78,031 DOM elements, 1,287 foreignObjects |
| Scrolling | 17 to 33 ms per frame (30 fps) |
| Third-party requests | 1 (the viewer) |

### 1.8 Diagnosis

The lag has four independent causes, and any one of them would be enough:

1. **Payload and synchronous decode.** The browser downloads 2.35 MB, inflates it to 12.7 MB, and the viewer runs `JSON.parse`, `DOMParser` and a full model decode of all 3,921 cells in one go, although 81% of those bytes are never visible without folding.
2. **Rendering model.** mxGraph draws one SVG; every label is a `foreignObject`; there is no viewport culling; any scale change invalidates and revalidates every state from the root; and because the viewer scales via CSS transform the browser re-rasterises the whole SVG on each zoom.
3. **Legibility design.** The viewer fits the canvas to the window regardless of your `zoom: 3`, so the title renders at 9 px and the detail cards at about 1.3 px. Readers must click zoom roughly twelve times and drag a canvas that becomes 5,400 × 4,000 px, with a hover-only toolbar offering only zoom, fit, layers, tags and fullscreen.
4. **Information architecture.** Content is folded shut by default behind plus icons; a concept can sit in only one place, so anything cross-cutting must be pasted rather than linked, and nothing marks a placeholder as unfinished; three organising principles are drawn as three trees; nothing is bookmarkable, searchable, selectable, or reachable by a screen reader; and the Arabic text, being inside SVG at tiny sizes, is unreadable on a phone.

### 1.9 Timeline

- 12 February to 13 March 2025: 18 commits on the map (types of isms → sound plurals → definiteness → ism tree → the five/six nouns → مقصور and ممدود → diptotes in three sections → إضافة versus adjective → the five special verbs and weak verbs → "new diagram for logical flow"); 12 export republishes, the last on 10 March 2025 ("finished the 5 special verbs and weak verbs"). No map edits since.
- April 2026: Language Richness Comparison page added.
- May 2026: Food Map web app built and published, the one precedent in the repo for a hand-built interactive page.
- 27 to 29 October 2026: Sources saved, TurathKit installed, seven Turath collections copied and indexed. The project had been stalled for nineteen months when you decided to restart.

---

## Part 2. The best way to do each thing

### 2.0 The recommendation, and what was weighed

**Recommendation in one sentence:** a Markdown-sourced, Python-built static "concept garden" published into `docs/Arabic/map/` on the existing GitHub Pages site, where every concept is a real HTML page, the taxonomy is a DAG with facets, the map feeling comes from cheap HTML devices rather than a canvas, and your Turath library is an authoring backend that produces committed, sha-checked excerpts.

**What was weighed.** Three designs were drafted independently and scored by three judges on performance, learner experience, authoring effort, migration feasibility, maintainability and GitHub Pages fit (each out of 60):

| Design | Stack | Scores |
|---|---|---|
| Engineer: outline plus concept pages | Python stdlib build, TOML front matter, flat-record search, byte budgets | 49, 50, 51 |
| Learner: guided page-per-concept site | Astro 6/7 with islands, Zod, MiniSearch, elkjs, Playwright, GitHub Actions deploy | 44, 43, 42 |
| Author: Markdown concept garden | Python with Jinja2, PyYAML, pydantic; status ladder; `new.py`; manifest cleanup | 50, 51, 49 |

All three converged on the same architecture (one record per concept, DAG via `parents[]`, prerendered small pages, progressive disclosure, no runtime graph library, Turath as a sha-checked backend). Two judges picked the author design, one the engineer design, and the gap was one or two points. The learner design lost on toolchain weight: it adds a second ecosystem for a solo author and a framework with real major-version churn, while every one of its good ideas (guided paths, level-driven disclosure, structured iʿrāb, bilingual toggle, excerpt policy) can be implemented as data plus a few kilobytes of plain JavaScript. The final recommendation is therefore the author design's skeleton and authoring loop, the engineer design's extractor rigour, byte budgets, no-JS outline, hashed assets and flat-record search, and the learner design's pedagogy re-expressed as data.

**A zoomable whole-graph canvas (Cytoscape, Sigma, React Flow) was rejected as the primary UI** because it reproduces the failure: tiny labels, hunting by panning, canvas text that is not shaped, selectable or indexable, phones fighting scroll, and a JS toolchain. A per-chapter graph view (150 nodes or fewer) remains an optional late addition if a concrete reader need appears.

### 2.1 Toolchain premise (corrected)

One of the three designs and the first synthesis claimed Node.js is absent from your machine. That is wrong: **Node 24.12.0 LTS and npm 11.6.4 are installed** in the Visual Studio 2022 bundle (`C:\Program Files\Microsoft Visual Studio\2022\Professional\MSBuild\Microsoft\VisualStudio\NodeJs\`), just not on PATH, and winget offers Node LTS. The Python-only decision still stands, but on the right grounds: one toolchain is simpler for one author, your own Comparative Religion retrospective warns against over-engineering, and TurathKit is already Python.

What is on the machine today (checked with `python -I -X utf8`): Python 3.14.5; Jinja2 3.1.6, PyYAML 6.0.3, pydantic 2.13.5, lxml 6.1.3, mistletoe 1.5.1 (a CommonMark renderer with tables), pytest 9. Not installed: fontTools and brotli (needed once for font subsetting), markdown-it-py (unneeded; use mistletoe). Pin all of these in `Arabic/tools/requirements.txt`.

### 2.2 Aspect by aspect

Each aspect states what the old map did, what to do instead, and why.

**Content storage.**
Before: everything as draw.io label HTML inside one 10 MB XML; finished cards or blank templates pasted into about 380 card slots as stand-ins under some 60 titles, with most other planned titles carrying no card at all, so every typo in a source card multiplied and nothing marks which cards are real.
Do this: one Markdown file per concept (`Arabic/content/<domain>/<chapter>/<slug>.md`), UTF-8 without BOM, LF endings, NFC, with YAML front matter validated by a pydantic model whose JSON Schema is exported for the editor; tables, lists, glossary, sources and learning paths as YAML; references via `parents[]` and `related[]`, never copies.
Why: a single source of truth with an explicit status per concept separates written from planned content, which the old map could not, cuts the text by more than half, is diffable and reviewable in git, and your existing card template maps one-to-one onto a schema. YAML is preferred over TOML because editor validation and Claude Code's output are both more reliable with it.

**Information architecture.**
Before: one canvas, half the nodes in one column, three competing organising principles as parallel subtrees, cross-cutting concepts pasted rather than linked, the عوامل layer and three domains as empty stubs.
Do this: a DAG with facets. `parents[0]` is the breadcrumb spine; the other parents render as "also under" chips; the three organisations (by category, by final vowel, by explicit/implied sign and function) become generated views over one `facets{}` field; stubs carry `status: stub` and render greyed, never hidden.
Why: nouns are classified on eight independent axes, so no single tree can be right; generated views cost nothing and never diverge.

**Rendering.**
Before: an mxGraph viewer painting every label as an SVG foreignObject at 4 to 8 px, auto-fitted to scale 0.32, re-laying out everything on each zoom or fold.
Do this: a prerendered HTML page per concept (20 to 60 KB), one concept in the DOM at a time, real Arabic text in a self-hosted Naskh webfont at 20 px or larger with line-height 1.9, native `<details>` progressive disclosure in matn-then-sharḥ order, no runtime graph library.
Why: zero lag is guaranteed structurally rather than by tuning; native shaping, selection, Ctrl-F, screen readers and search engines all work for free.

**Navigation and the "map" feel.**
Before: pan, zoom and fold on a canvas with a hover-only toolbar; no search, deep links or breadcrumbs.
Do this: a persistent lazily-expanded outline (static nested `<details>` collapsed beyond depth 2, enhanced by about 6 KB of JavaScript, state in localStorage and `?expand=`); breadcrumbs plus "also under" chips; a per-page neighbourhood block (parents → current → children plus related, 40 nodes or fewer) rendered as HTML chips, not SVG; a per-domain chapter map of levels 1 to 3 as nested CSS boxes that reflow at phone width; tap or focus cards fed from a small `graph.json` that revive your collapsed-card idiom lazily (never hover-only); prev/next along `children_order`; guided learning paths; keyboard shortcuts (`/` search, `[` `]` prev/next).
Why: this keeps the "where am I, what is next to me" affordance you value while every step is cheap, legible and linkable. HTML rather than SVG because Python cannot measure shaped, vocalised Arabic widths, and `textLength` distorts glyphs.

**Search.**
Before: none.
Do this: a build-time flat `search.json` (about 350 concept records plus table, list and glossary entries, each with `id, chapter, path, ar, ar_folded, en, alt, translit_plain, summary_folded`) scanned linearly in vanilla JavaScript; the normaliser ported one-to-one from TurathKit's `arabic.py` (NFC; strip U+0610 to 061A, U+064B to 065F, U+0670, U+06D6 to 06ED, tatweel and zero-width characters; fold أإآٱ to ا, ى to ي, ة to ه; strip one article when three letters remain; Latin lowercased with combining marks removed and ʿ ʾ dropped; map 3 to ʿ and 7 to ḥ first); fuzzy matching only for Latin; a shared `normalise_cases.json` golden table executed by both the Python and JavaScript implementations in tests, plus a 30-query gold set.
Why: at this corpus size a linear scan is 1 to 3 ms per keystroke with zero dependencies, and the normaliser is already proven on 126,000 Turath records. MiniSearch is the documented upgrade if ranking disappoints; Pagefind stays out because its Arabic diacritic handling is unverified.

**Bilingual text, direction and typography.**
Before: Arabic and English in one string, Helvetica at 1 to 8 px, gradients and grey backgrounds, about 95 fills, mixed Latin and Arabic punctuation, inconsistent transliteration.
Do this: separate `term_ar` and `term_en` fields everywhere; the document is LTR with every Arabic run in `<span lang="ar" dir="rtl">` (Arabic-first mode reorders and resizes the title block only, no layout mirroring); Arabic punctuation enforced by lint; eight or fewer semantic colour tokens keyed by `kind` and `status`; one ALA-LC transliteration generated from the vocalised Arabic as a reviewed draft; a glossary pinning one English per Arabic term with a convention switch (classical / Western / Indo-Pak).
Fonts: self-host **Noto Naskh Arabic** (OFL, no Reserved Font Name) for body text, or Scheherazade New only if you rename the subset (its OFL reserves the names "Scheherazade" and "SIL", and a pyftsubset output is a Modified Version); Amiri for āyāt after checking its OFL the same way; ship `OFL.txt` beside each woff2; subset with `pyftsubset … --layout-features='*' --flavor=woff2` keeping U+0600 to 06FF, U+0750 to 077F, U+08A0 to 08FF and U+FB50 to FDFF / FE70 to FEFF, never splitting Arabic across `unicode-range` files; preload the regular face and use `size-adjust` or `font-display: optional` to protect layout stability.
Why: field separation removes the whole bidi-damage class; mirroring the page would double CSS QA for no reader benefit; OpenType shaping works over the base block via GSUB/GPOS, so keeping layout features matters and Presentation Forms do not.

**Citations and sources.**
Before: none in the main map; free-text tags on the planning page; Qurʾān quoted by text only and sometimes misquoted.
Do this: `sources[]` on every concept using TurathKit's citation object verbatim (`book_id, record_id, text_sha256, heading_id?, volume, printed_page`) plus a human label from the catalog; `tools/cite.py resolve` runs locally, reads the passage from `search.sqlite` or `books/{id}/text.json`, verifies the sha (fails loudly if Turath republished), sanitises the record HTML with an allow-list, trims to the cited bayt or anchor window, and writes small JSON excerpts under `data/excerpts/` that are committed so CI never needs the library. An `excerpt_policy` per source, enforced by the resolver: `full` for public-domain matns (Alfiyyah 356 / 8522, Ājurrūmiyyah 11371, Qaṭr 11376, Shudhūr 96770, Lāmiyyat al-Afʿāl 344, Shāfiya 22391, Kāfiya 122234, Mulḥa 7840), `short` (about six lines) for classical shurūḥ, `paraphrase` plus attribution for modern copyrighted works (النحو الوافي 10641, جامع الدروس 3284, al-ʿUthaymīn and al-Ḥāzimī). `alfiyya: [bayt]` resolves bayt → record through book 356's `numbers` map and locates the verse in the shurūḥ for a matn → shurūḥ panel. Web sources enter `data/sources.yaml` with tier (A: هداية النحو outline; B: handouts; C: learnarabiconline; D: Kalimah and Wikipedia body text), licence and a Wayback link. Hadith cite `sunnah.com` book:number by hand; poetry carries poet and شاهد number from the cited sharḥ. The two big tables carry the provenance line "author synthesis from هداية النحو §إعراب الاسم and learnarabiconline lessons 7 to 8" and an explicit legend for explicit versus implied signs.
Why: the 213-book collection is already on disk; verification at build time catches misquotes and republished books; excerpt caps keep the public site legally safe.

**Qurʾān text.**
Do this: commit one Tanzil edition unmodified with its notice (recommend `simple-clean` for matching, Uthmani only as a display option); `verify_quran` strips and folds both sides (including ٱ to ا, dagger alif, U+06D6 to 06ED, zero-width joiners, Persian yeh); exact match passes; Levenshtein distance of 2 or less auto-adopts the canonical text and stores your typed string as `legacy_text` for review; more than one candidate āyah requires a manual pick; otherwise the build fails. The rendered text is always the canonical edition, with links to corpus.quran.com.
Why: Tanzil permits redistribution only verbatim with attribution; about 15 of your typed verses are currently wrong; recurring formulas match several āyāt.

**Images and tables.**
Before: three base64 PNGs (18% of the file, all hidden); tables built as stacked boxes pasted in slices; paradigm data only as a screenshot.
Do this: tables as YAML rendered to `<table>` with a sticky header, horizontal scroll on phones and an explicit legend, each row linking to its concept (`data/tables/declension-signs.yaml` 21 rows, `diptotes.yaml` 14 rows plus counterexamples, `sarf-abwab.yaml`, `sarf-families.yaml`, `gardaan.yaml` 28 forms, `derived-noun-patterns.yaml`, `prepositions-dialectal.yaml`); ṣarf paradigms generated from root × bāb data; PNGs exported to files and used only where needed with `loading="lazy"`, or replaced by data.
Why: tabular data belongs in data; the two big tables are the most complete assets of the old map and deserve to be first-class pages.

**Authoring input.**
Before: typing into draw.io labels, a copy-paste palette node, the AutoHotkey keyboard.
Do this: write in VS Code; keep the AutoHotkey script for Latin diacritics but align ş → sh and ḡ → gh to ALA-LC; use the Windows Arabic (101) layout for ḥarakāt plus VS Code snippets; `tools/new.py --parent X --ar … --en … --kind concept` scaffolds a file; transliteration is generated by `translit.py` and reviewed; `check.py --fix` handles mechanical rules. Whether the VS Code YAML extension validates front matter inside `.md` files is unverified (it targets `.yaml` files), so wire `check.py --file` to a run-on-save task as the fallback.
Why: generated transliteration removes most special-character typing; schema and lint catch the recurring typos (مَفْسِهَا, فَي, مرْفُوْعٌ, hamzat qaṭʿ on waṣl words) at save time.

**IDs and URLs.**
Do this: `id` is a diacritic-free ALA-LC slug of the Arabic term (`ism-maqsur`, `harf-bi`), immutable once published, never derived from the English gloss; `aliases:` generate meta-refresh redirect pages when something is renamed (the only redirect mechanism on Pages, so cap churn); `legacy_ids[]` keep the draw.io cell ids for provenance.
Why: English glosses are exactly what you keep changing ("Broken" became "Deficient"); stable URLs are what make the map citable.

**Versioning and provenance.**
Before: whole 10 MB files committed on every change, a 10.5 MB backup tracked, work on a branch that diverged from the published one, random cell ids from 22 paste sessions, no status tracking beyond "؟؟؟" and "(WIP)".
Do this: small text files with stable slugs; deterministic build output (sorted iteration, no timestamps) so `git diff --stat` after a content edit is itself a regression test; a `manifest.json` so the build deletes stale output and `docs/` never drifts from source (the Food Map lesson); a status ladder `stub → imported → draft → reviewed → verified` with `reviewed_by` and `verified_on`; `todo[]` fields and GitHub Issues instead of sticky notes; a `_status.html` dashboard; `known_defects.yaml` turning every defect class above into a lint assertion; git tags `content-vN` at each chapter promotion; the draw.io file frozen in `Arabic/legacy/`. Keep the existing 541 MB history (use `git filter-repo` only if the repo nears 1 GB); moving the `.drawio` adds no blob. Version `Arabic/TurathKit/` (it is your own tool and `cite.py` will depend on it) and ignore only the data roots.
Why: git becomes useful again, unfinished work is visible instead of hidden, and the repo stops growing by 10 MB per publish.

**Publishing and hosting.**
Before: legacy Jekyll build from `main:/docs`, a draw.io export plus a 4.9 MB external script, no `.nojekyll`, no viewport meta, a hand-copied Food Map that drifted.
Do this: stay in the same repo with the same Pages source; `build.py` writes only into `docs/Arabic/map/`; add an empty `docs/.nojekyll`; content-hash the CSS, JS, JSON and font filenames to beat Pages' fixed `Cache-Control: max-age=600`; all links relative so `/Diagrams/` is never hard-coded; `ArabicMap.html` becomes a meta-refresh to `map/` with the old page kept as `ArabicMap_legacy.html` for a fixed grace period; a GitHub Actions `check.yml` runs lint, pytest and a dry-run build on every push without touching Pages; batch pushes because legacy builds are soft-limited to ten per hour. Switching Pages to an Actions deploy (output out of git) is a later optional step, taken only after the static copy of the seven other draw.io pages is proven.
Why: zero infrastructure change, no server, no CDN dependency, output a few MB; deferring the Actions switch avoids changing publishing for the rest of the site.

**Performance.**
Do this: byte budgets enforced by `build.py --check` (concept page ≤ 40 KB, outline ≤ 200 KB, CSS ≤ 15 KB, JS ≤ 30 KB, `search.json` ≤ 400 KB, fonts ≤ 250 KB, zero third-party requests); first view ≤ 300 KB; graph and search JSON loaded lazily; Lighthouse mobile ≥ 95 at milestones.
Why: budgets fail the build rather than relying on review discipline, and the architecture never holds more than one concept's DOM.

**Mobile.**
Do this: single column, 16 px gutters, 44 px targets, outline as a drawer, tables scroll horizontally or stack under 640 px, neighbourhood map collapses to chip rows, viewport meta added to the site shell, tested on your phone over LAN via `serve.py` (open the Windows Firewall prompt once).
Why: most study happens on phones; HTML reflows for free and a canvas never does.

**Accessibility.**
Do this: `lang` and `dir` on every Arabic span, native `<details>` / `<summary>`, visible focus, skip links, keyboard shortcuts, contrast ≥ 4.5:1 in light and dark, `prefers-reduced-motion`, list equivalents for the maps, no hover-only affordances. Use native `<details>` only: Chrome 97+, Firefox 139+ and Safari 26.2+ auto-open closed details on find-in-page, text fragments and hash navigation, so `hidden="until-found"` is redundant there and harmful on older Safari (it degrades to `display: none` with no toggle). Keep the small script that opens ancestor `<details>` on hash navigation for older browsers.
Why: this comes almost free with semantic HTML and is impossible on a canvas.

**Migration.**
Do this: see 2.5. The extractor must keep the `opacity=0` edges (they are the card attachments), type edges by their endpoints, use expanded geometry for the 65 wrappers without an incoming edge, break the one cycle, dedup by body hash automatically, fold recurring titles into one flagged record by default and split homonyms by parent slug on review, quarantine every cell still unreachable after the inferred attachments, and pass an acceptance test of ≥ 95% text recovery. Hand-author 10 to 20 concepts across every `kind` and build them before writing the extractor.
Why: extraction is the one-time risky phase, and the schema will change on contact with real content; changing it after 350 generated files is painful.

**QA and editorial review.**
Before: none beyond re-reading the canvas.
Do this: `check.py` in a pre-commit hook (schema, Arabic and English lint, glossary, links, Qurʾān diff, excerpt sha); pytest golden-file tests for the parser, normaliser and transliterator; byte budgets; a 15-minute manual browser checklist per release (Chrome desktop, Android, iOS: outline, search with and without ḥarakāt, deep links, dark mode, 200% zoom, JS disabled); the `_status.html` dashboard; chapter-by-chapter promotion in Alfiyyah order; a print-friendly `review.html` per chapter (single page, large Arabic) you can hand to a teacher, with `reviewed_by` recorded; Claude Code review prompts bounded by `CLAUDE.md`.
Why: editorial debt is the long pole (280 to 310 planned concepts still to write, 40 to 45% of the finished cards needing line-level edits, 100% of citations needing references); gates and a dashboard make progress visible and stop regressions.

**Licensing.**
Do this: add a `LICENSE` and a footer line. Your prose under CC BY-SA 4.0 (which makes Wikipedia-derived taxonomy text usable) or CC BY 4.0 (then Wikipedia body text is excluded and its navbox is used as facts only); code MIT; fonts OFL with their `OFL.txt`; Qurʾān text under Tanzil's terms; Turath excerpts per `excerpt_policy`.
Why: a public site quoting classical and modern texts needs a stated position before the first citation ships.

### 2.3 The content model

**Front matter** (validated by a pydantic `Concept` model; JSON Schema exported to `schema/concept.schema.json`):

```yaml
id: ism-maqsur                 # immutable ASCII slug from the Arabic term; = URL
term_ar: الاِسْمُ المَقْصُور      # fully vocalised, one canonical spelling
term_en: Shortened noun        # one glossary-checked gloss
alt_en: [Noun ending in a fixed alif]
translit: al-ism al-maqṣūr     # generated draft, reviewed, overridable
kind: concept                  # domain | axis | category | concept | particle | pattern |
                               # table | list | note | procedure | pattern-table | mnemonic | minimal-pair
parents: [sahih-wa-itilal, irab-taqdiri]   # DAG; parents[0] is the breadcrumb spine
related: [ism-manqus, ism-mamdud]
facets: {pos: ism, irab: murab, sign_type: taqdiri, final_vowel: fatha}
level: 1                       # 1 beginner, 2 intermediate, 3 advanced
status: draft                  # stub | imported | draft | reviewed | verified
sources:
  - {book_id: 3284, record_id: 412, text_sha256: "…", volume: 1, printed_page: 108}
  - {ref: lao-grammar-intro, locator: Lesson 7, kind: paraphrased}
quran: ["20:12"]
alfiyya: [8]
reviewed_by: null
verified_on: null
todo: []
legacy_ids: [YzQPixye5Q92RvCkrc6g-212]
```

The parent file holds `children_order[]` so sibling order is edited in one place.

**Body**: a fixed, validated set of H2 headings in your matn-then-sharḥ order: Definition (Arabic line, English line), Rules (numbered, a./b. sub-conditions), Types or Contexts, Caveats, Examples (`- ar — en {q=20:12 | h=… | p=… | c}` where `c` marks a constructed example), Iʿrāb, Notes, Khilāf, Mnemonics, See also. The build fails on unknown headings or on `???`, `TODO` or placeholder tokens in the body.

**Structured sub-blocks in YAML, not prose**: `IrabEntry {sentence, word, role, case_or_mood, sign, sign_type, reason}` so the analysed word is a field of its own (this eliminates the copy-paste-residue class and lets the English of فاعل or نائب فاعل be rendered from the glossary); `ParticleMeaning {n, label_ar, label_en, conditions, test {substitute, gloss}, examples[], overlaps[], frequency_note, khilaf?}` (بِ and مِنْ are ready prototypes); `Khilaf {claim, positions[{school or scholar, view, source}]}`; `MinimalPair`; `Mnemonic`; `Procedure` (ordered steps).

**Data files**: `data/tables/*.yaml`, `data/lists/*.yaml` (21 حروف جر, 10 نواصب, 18 جوازم, irregular plurals, tens), `data/glossary.yaml` (Arabic term → fixed English, transliteration, forbidden variants, Indo-Pak and Western synonyms), `data/sources.yaml`, `data/paths/*.yaml` (guided paths with a two-question self-check per step), `data/excerpts/<book>/<record>.json`, `data/quran/` (the pinned Tanzil edition).

### 2.4 Page anatomy and site map

A concept page: breadcrumb along the primary spine plus "also under" chips and facet chips; a title block (Arabic at 28 to 32 px, English, transliteration, status and level badges); Definition and Examples open by default (learners infer rules from examples); Rules, Iʿrāb, Notes, Khilāf and Mnemonics as `<details>` whose default state follows `level` and a reader preference (Beginner hides khilāf); Iʿrāb as a real table; examples linking to corpus.quran.com; a Sources footer with the excerpt; prev and next; children with one-line summaries; the neighbourhood block. Cross-document View Transitions give an app feel with zero JS, and everything is readable with JS disabled. Light and dark via `tokens.css`, maroon banner only for site identity.

URLs: `map/` home (three doors: start here, browse, search), `map/n/<slug>/` concepts, `map/d/<domain>/` chapter maps, `map/t/<table>/` tables, `map/f/<facet>/<value>/` generated views, `map/p/<path>/<step>/` guided paths, `map/search/`, `map/sources/`, `map/glossary/`, `map/outline.html` (static, no-JS), `map/_status.html`.

### 2.5 Migration rules for `tools/migrate_drawio.py`

Facts the extractor is built on (all verified against the XML): 3,921 cells; 2,740 vertices; 545 swimlanes, all empty-labelled; 518 wrap exactly one text child; 402 of those are saved `collapsed="1"` with `alternateBounds`; 449 of 498 grey cards sit directly in one-child wrappers, 27 in multi-child swimlanes, 22 in `group` cells; 642 `opacity=0` edges (404 into wrappers, 96 wrapper → wrapper, 96 wrapper → cyan property folder, 46 concept → concept or dangling); 537 opaque edges; 65 wrappers have no incoming edge and 19 have two or three; 19 edges dangle; sourceless dashed `opacity=25` edges are decoration; 4 vertices have two opaque parents among existing cells (8 if dangling arrows count) and مَصْدَر ↔ مُشْتَقّ is a two-cycle; the taxonomy reachable from the root uses 876 edges over 829 top-level vertices; 417 hidden top-level orphans plus 263 nested children make 680 cells in 133 islands, and 23 visible islands bring the root-unreachable total to 703; 96 table containers deduplicate to 45 distinct tables.

Steps:

1. Parse with ElementTree; compute absolute geometry by ancestor accumulation, using `alternateBounds` (the expanded size) whenever a cell is collapsed.
2. Compute reachability from the root over all non-dangling edges first, then type each edge by its endpoints: concept → concept at any opacity = `parents[]` (hidden ones are tree-fold children; the final-vowel branch is the exception in rule 7); concept → wrapper or wrapper → concept = card attachment; wrapper → wrapper = chained card (merge bodies in order); wrapper → hexagon = the concept's property folder → `facets{}` and `identifiers[]`; dotted grey (`dashed=1`) = `related[]`; sourceless dashed = drop. For the 65 edge-less wrappers infer the owner from expanded geometry and flag `inferred`. Cycle rule: when A → B and B → A both exist, keep the edge whose source is the ancestor on the shortest path from the root; the other becomes `related`.
3. Classify vertices in priority order, emitting an editable colour → type CSV: image → table chain → grey long card → empty one-child wrapper → cyan axis, property folder or letter → `#B3B3B3` header → `#FFCCCC` caveat → domain and logic colours → sticky note (font size 1, 4 or 5 with no edges) → concept.
4. Parse label HTML structurally (`<br>`, `<div>`, `<p>` → newlines; drop `<font>` and `<span>`; collapse nbsp spacer runs; strip trailing " - " and U+0650 glued to "("), never the flattened text; lxml is installed and forgiving; every string is written out in NFC.
5. Split bilingual labels by script range into `term_ar`, `term_en`, `alt_en`.
6. Run a state-machine card parser into sections, examples, `IrabEntry` where the analysed word occurs in the sentence (otherwise prose under Iʿrāb with a `todo[]` entry, which is where the ~30 residue lines go) and particle meanings; drop lone "-" lines and empty sections, and move every `???`, `؟؟؟` and TODO fragment into `todo[]`, which the lint exempts. Arabic words left inside an English line and examples without an English half stay as written and are reported as warnings under the imported profile that Phase 2 step 1 adds to `check.py`.
7. Dedup by normalised body hash (expect about 157 distinct bodies across 611 card slots), then resolve each slot's owner to the nearest concept-titled ancestor, skipping the property-folder label, alphabet letters, Examples and Notes. A slot whose body is a bare heading (عَلَامَاتُ الإِعْرَاب, "Type N:", Examples, Notes) is a header slot, counted separately in the reconciliation and never a card. Read each repeated body by the titles of its owners. Under one concept title it is reuse: the identically titled nodes fold into one record whose `parents[]` are all their parents, with a `todo[]` entry and a line on the migration review page that rule 11 generates, for you to confirm whether it is a multi-parent concept or a placeholder subtree. The final-vowel branch is the exception: its header stays a record of kind `axis`, the four vowel hexagons (مضموم, مفتوح, مكسور, مجزوم) become the values of `facets.final_vowel`, and the twelve leaves (الأسماء, الأفعال and الأحرف under each vowel) are neither records nor parents; no legacy concept carries that facet yet, so the generated view fills in Phase 5. Under differing titles it is a placeholder. The body stays only with the owner it describes: the title whose term the body names, or, when none does, the owner whose slot comes first in the XML, and the choice is listed on the migration review page. Every other owner title becomes one record with `status: stub`, an empty body and its node and slot cell ids in `legacy_ids[]`; never add a placeholder's owners to the source card's `parents[]`. The owners of bare "-" boxes and blank "تَعْرِيفُ الإِصْطِلَاحِي" templates become stubs the same way. Run a near-duplicate detector as well (shared opening formula or high text similarity): every family whose bodies name the same concept is a drift candidate regardless of owner title, written to `build/variants/<slug>/` with diffs for a manual pick, and no variant body is ever discarded. Titles whose slug coincides, and that the detector has not paired as versions of one card, fold into one record unless both have bodies; in that case the ids are split by the parent's slug (`nasb-ism`, `nasb-fil`) or, when the parents coincide too, by a facet value, never by domain, since the homonyms all live in nahw. Each such case gets a `todo[]` entry and a line on the migration review page, because differing glosses alone do not prove homonymy (الاستفهام is glossed both "interrogative" and "interrogative question"). When a legacy title's id already exists among the hand-authored concepts in `Arabic/content/` (ten of the 29 Phase 1 ids collide, among them `ism`, `fil`, `harf`, `irab` and `masdar`), the hand-authored file wins: the extractor appends the legacy node and slot cell ids to its `legacy_ids[]`, records any legacy parent it lacks as a `todo[]` entry, writes the legacy body to `build/variants/<id>/legacy.md` with a diff against the hand-authored body for the migration review page (twelve finished bodies, under الفعل, الحرف and الإعراب), and never writes a file whose id is already live. The slug-collision clause above runs first, so a homonym such as إِسْم as a given name gets its own id (`ism-alam`) rather than merging into `ism`.
8. Convert the 45 distinct tables to YAML and drop the pasted slices; classify the 43 small ones as paradigms or pattern tables.
9. Auto-match Qurʾān text with manual confirmation when more than one candidate matches.
10. Run a residue detector: an English gloss reused under a different Arabic string.
11. Write reports whose counts reconcile exactly as Appendix B lays them out, with the root-unreachable cells tagged inside their classes rather than summed separately; send every cell still unreachable from the root after rule 2's inferred attachments (about 570: the hidden orphans less the 65 re-attached wrappers and their cards, plus the 23 visible islands) to `content/_quarantine/`; emit one `status: stub` record per concept title that owns no finished body (whether it holds a placeholder slot, a blank template, a "-" box or no card at all), carrying `id`, `term_ar`, `term_en` (the glossary gloss when `data/glossary.yaml` has the term, else the English half of the legacy label, else the `translit.py` draft with a `todo[]` entry; a displaced legacy gloss goes to `legacy_text`), `kind` (always `concept`, `category` or `axis`, since tables, lists and procedures need fields a stub lacks), `parents` and `legacy_ids`, so `_status.html` shows the planned map from day one; generate a side-by-side legacy-versus-parsed page for the first 100 records, and a migration review page listing every title that recurs under more than one parent, every repeated body with the owner chosen for it, and every slug collision, for you to confirm or correct.
12. `--scratch` mode on the planning page keeps the roughly 44 real bodies, drops the filler copies and 156 "-" stubs, turns page pointers into `sources` and the Q&A into Issues.

Acceptance: ≥ 95% of deduplicated visible text recovered, every opaque tree edge preserved except the twelve final-vowel leaf edges recorded as facet values, table row counts match. Plan for **about 300 to 350 concept records** (about 350 distinct titles in the tree and its islands, of which some 30 island titles join only when their quarantine is resolved in Phase 2 step 5; the roughly 110 distinct finished cards belong to fewer titles than that, since some titles hold several cards, so 280 to 310 titles start as stubs, and the extractor re-run settles the split) plus 45 tables; lock the measured numbers in `DECISIONS.md` at the end of Phase 2 step 3.

---

## Part 3. Recommended workflow, start to finish

All commands run with `python -I -X utf8` on Windows (the `-I` flag ignores `PYTHONUTF8`, so `-X utf8` is required to print Arabic).

### Phase 0: decisions and repo hygiene (one or two evenings)

1. In `Diagrams/`: `git checkout main && git merge phenomenological-grounding`; resolve the `docs/` differences (Pages publishes `main`).
2. `git rm --cached` the 10.5 MB `docs/Arabic/.$ArabicMap.html.bkp` and every `desktop.ini`; add `*.bkp`, `desktop.ini`, `Arabic/Sources/` and the Turath data roots to `.gitignore`; keep `Arabic/TurathKit/` versioned.
3. `git config core.autocrlf false`; add `.gitattributes` with `* text=auto eol=lf`; add `.vscode/settings.json` with `files.eol: "\n"`, `files.encoding: utf8`, word wrap on for `.md` and `.yaml`.
4. Create an empty `docs/.nojekyll`; move `Arabic.drawio`, its backup and the PNG exports to `Arabic/legacy/` (frozen, never re-exported).
5. Fix `docs/styles/styles.css` and the index pages: viewport meta, `padding: 0 1rem` under 768 px.
6. Write `Arabic/DECISIONS.md` locking: hybrid UI, Python-only, YAML schema, ism/noun and case/mood vocabulary, section order, primary-parent rule (pedagogical path first, morphological second), ALA-LC transliteration with sh and gh, long-vowel sukūn policy (applied once as a reviewed diff, never inside Qurʾān or poetry), Tanzil edition, excerpt caps, licence, and "no runtime graph library, no framework, no CMS". Write `Arabic/CLAUDE.md`: schema, glossary, lint, "one concept = one file, never bulk-generate, never change `id`, every AI draft is `status: draft` with sources, don't add unrequested features".
7. Align the AutoHotkey script to ALA-LC or keep it only for ḥ ḍ ṣ ṭ ẓ ʿ ā ī ū.

Milestone: decisions locked, `main` clean and publishable.

### Phase 1: schema and build skeleton on hand-written content (about one week, 10 to 12 hours)

1. `Arabic/tools/requirements.txt`: Jinja2 3.1.6, PyYAML 6.0.3, pydantic 2.13.5, lxml 6.1.3, mistletoe 1.5.1, pytest 9, fonttools, brotli; `python -I -X utf8 -m pip install -r Arabic/tools/requirements.txt`.
2. Write `tools/schema.py` (pydantic models, schema export), `tools/new.py`, `tools/translit.py`, `tools/arabic_lint.py`, `tools/build.py` (Jinja2 templates with autoescape: base, concept, chapter, outline, table, particle, facet, path, home, sources, glossary, status, review), `tools/check.py`, `tools/serve.py` (the Food Map `dev_server.py` pattern: no-cache, mtime-poll rebuild, reachable from your phone over LAN).
3. Hand-author 10 to 20 concepts across every `kind`: الكلمة, الاسم, الفعل, الحرف, المقصور, المنقوص, الممدود, بِ with 13 meanings, مِنْ, a multi-parent leaf (المصدر), a stub, one procedure, one minimal pair, the declension and diptote tables as YAML, one guided path.
4. `static/tokens.css` (light and dark), `app.css`, `tree.js`, `search.js`; subset the fonts; ship `OFL.txt`.
5. `python -I -X utf8 Arabic/tools/build.py && python -I -X utf8 Arabic/tools/serve.py`; check on phone and desktop; `build.py --check` budgets; commit `docs/Arabic/map/` behind an "alpha" link on `docs/Arabic/index.html`.
6. Verify whether the VS Code YAML extension validates `.md` front matter; if not, wire `check.py --file` to a run-on-save task and add snippets.

Milestone: a 20-page, phone-usable site with search, outline, one table and one path live at `/Diagrams/Arabic/map/`.

### Phase 2: extraction and triage (about 15 hours of coding, then 35 to 55 hours of triage over three to five weeks)

1. Write `tools/migrate_drawio.py` against `Arabic/legacy/Arabic.drawio` with pytest fixtures captured from real labels (glued bullets, nbsp spacers, `light-dark`, stray kasrah). The first run must print structural counts matching 2.5, the concept-title count and the finished-card count. Step 1 also gives `check.py` a profile for `status: imported` and `stub` that downgrades the editorial codes to warnings (`en.arabic`, `ar.latin`, `gloss.term`, `gloss.forbidden` on `term_en`, `alt_en` and example glosses, `body.examples`, and `graph.related` when the target sits in `_quarantine/`), while structural codes (duplicate ids, unknown headings, placeholder tokens, missing parents, schema rejections) stay errors, and adds `identifiers: list[str]` to the schema for the property folders.
2. Run it on the map, then `--scratch` on the planning page export.
3. Review the extractor's inputs with Claude Code and re-run it: edit the colour → type CSV and confirm the 65 inferred card owners, the wrappers without an incoming edge that rule 2 flags `inferred` (about two hours). These feed the extractor, so they are settled before anything is published; lock the counts printed by the re-run in `DECISIONS.md`.
4. Move every record into `Arabic/content/`, finished cards as `status: imported` and every other title as `status: stub`; run `check.py --fix` and then `check.py --all`; publish behind the alpha link. This is day one.
5. Triage in place, working `build/migration_report.md` with Claude Code: pick canonical variants from `build/variants/`, resolve the quarantined cells, about 570 (keep or drop), work through the migration review page and the side-by-side page, confirm Qurʾān matches with more than one candidate, open Issues from the `todo[]` entries and the sticky notes. Budget one to two minutes per stub across 280 to 310 titles, ten to fifteen minutes per finished card across about 110 (40 to 45% need line-level fixes), three to five minutes per example reference across about 100, and half a minute per quarantined cell. The acceptance test passes at the end.

Milestone, split in two: **imported** (automatic, at the end of step 4: every finished card reachable from the root at a URL with an "imported" badge or, where a hand-authored concept already holds its id, waiting in `build/variants/` for a merge, every planned concept in the tree visible as a greyed stub, island titles joining as their quarantine is resolved, old page linked as legacy) and **reviewed per chapter** (manual, continues through Phase 5).

### Phase 3: reader UI completion (about two weeks, 20 hours)

Breadcrumbs and "also under"; neighbourhood chips; chapter maps as nested boxes; the three generated views (category, final vowel, marker and function); particle accordion; table pages with legend; tap and focus cards; bilingual and level toggles; the hash-opens-details script; View Transitions; keyboard shortcuts; `_status.html`; the per-chapter `review.html`; the 15-minute QA checklist; Lighthouse mobile ≥ 95. Replace the Arabic index link; `ArabicMap.html` becomes a meta-refresh; the old export is renamed `ArabicMap_legacy.html`.

Milestone: the new map is the published map.

### Phase 4: citations layer (about one week)

`data/sources.yaml` (Turath ids, tiers, licences; web sources with their 27 October 2026 retrieval date and Wayback links); `tools/cite.py resolve` reading `TurathCollections/31 - NahwSarf/indexes/search.sqlite` or `books/{id}/text.json`, sha-checked, sanitised, policy-capped excerpts committed to `data/excerpts/`; `cite.py toc 356` dumps the 119 Alfiyyah headings as the first chapter-coverage checklist (diff your chapters against it; the هداية النحو outline, 8 مرفوعات, 12 منصوبات, 5 توابع, 8 مبني classes, 17 حروف types, 9 إعراب الاسم categories and 9 diptote causes, is the second; the Ājurrūmiyyah 11371 TOC the third; the ~35 Hidayat TODO items become Issues); commit the Tanzil text with its licence line; wire `verify_quran` into `check.py`; the Sources page.

Daily loop for a citation: `py turath.py search "أَلِفٌ لَازِمَةٌ" --json` → pick a record → `python -I -X utf8 Arabic/tools/cite.py add 3284 412 --anchor "…"`.

Milestone: every Qurʾānic example referenced; 50 or more concepts with a Turath excerpt; the Alfiyyah → shurūḥ panel working.

### Phase 5: nahw and iʿrāb editorial pass (six to ten weeks of evenings for the imported cards; writing the stubs continues beyond it)

Chapter by chapter in Alfiyyah or Ājurrūmiyyah order: write the planned-but-empty concepts of the chapter and outline records for the missing chapters (Claude Code drafts from Turath excerpts, you review); rewrite the ~30 residue iʿrāb lines as `IrabEntry` blocks; fix the catalogued content and gloss errors through the glossary; complete the truncated lists; re-home the "sisters" notes into إنّ وأخواتها, أفعال الرجاء and المدح والذم; publish two guided paths; hand a chapter's `review.html` to your teacher and record `reviewed_by`.

Daily loop: `new.py --parent X --ar … --en … --kind concept` → edit in VS Code (lint on save) → `serve.py` preview on phone → `git commit` (pre-commit runs `check.py --changed`) → push in batches (ten legacy builds per hour) → Pages updates within a minute. Tag `content-vN` at each chapter promotion. For a five-minute fix from your phone, use the GitHub web editor on the `.md` file and let `check.yml` report.

Milestone: every imported card of نحو and إعراب `reviewed` and sourced; stubs written chapter by chapter, with progress shown on `_status.html`.

### Phase 6: ṣarf greenfield (four to six weeks)

Re-type the two PDFs into `data/tables/sarf-abwab.yaml`, `sarf-families.yaml`, `gardaan.yaml` and `derived-noun-patterns.yaml`; add Form IX and the quadriliterals; verify against لامية الأفعال (344) and الشافية (22391) through TurathKit; a data-driven paradigm renderer (root + bāb → 12 forms); concepts for الميزان الصرفي, مجرد and مزيد with معاني الأوزان, weak-verb classes, الإعلال, الإبدال and الإدغام, المصادر, المشتقات, الجموع, النسب, التصغير; re-home the ṣarf fragments now under nahw via parents and facets; the Indo-Pak terminology from the handout feeds the glossary convention switch; a ṣarf path.

Milestone: الصرف is no longer "(WIP)".

### Phase 7: optional polish

Switch Pages to a GitHub Actions deploy (output out of git) once the static copy of the seven other draw.io pages is proven; MiniSearch only if ranking disappoints; an opt-in per-chapter graph view (≤ 150 nodes) only if a concrete reader need appears; بلاغة and تجويد side-maps reusing the pipeline; migrate the other draw.io exports the same way if you wish.

### Definition of done per status

- `stub`: `id`, `term_ar`, `term_en`, `kind`, `parents`; `legacy_ids` (node and slot cell ids) when migrated from the old map.
- `imported`: parsed from the old map, ids stable, reachable at a URL, `legacy_ids` recorded.
- `draft`: Arabic and English definition present, three or more examples.
- `reviewed`: glossary-clean, transliteration reviewed, every example referenced, iʿrāb as `IrabEntry` blocks, no lint warnings.
- `verified`: at least one Turath or matn source resolved, `reviewed_by` and `verified_on` set.

The `_status.html` dashboard computes completeness from these rules.

### Ongoing maintenance and success metrics

Monthly: review `_status.html`; triage Issues labelled content, gloss, source and sarf; read ten random pages; run `cite.py verify` for Turath sha drift; keep the Tanzil edition pinned; extend `known_defects.yaml` whenever a new residue class appears. The health metric is the status dashboard, not the feature list. Success: a reader on a phone opens any concept in under a second and can find any term in two keystrokes; you can add or fix a node in under five minutes from your desk.

### Working with Claude Code on this project

Keep tasks bounded by `CLAUDE.md`: "turn Turath record 3284/412 into Definition and Rules sections", "propose English glosses for chapter X and run lint", "find all Qurʾān examples lacking `{q=}` and resolve them", "review the first 100 migrated records against the legacy page". Never ask it to bulk-generate concepts, change ids, or add features not in `DECISIONS.md`. Every AI draft lands as `status: draft` with sources and is promoted only by you.

---

## Appendix A. Facts checked and corrections made

Ten load-bearing claims were each attacked by two independent fact-checkers against primary sources.

| # | Claim | Result |
|---|---|---|
| 1 | Node.js and npm are not installed; Python 3.14.5 with Jinja2, PyYAML, pydantic and lxml is | **Corrected**: Node 24.12.0 and npm 11.6.4 exist in the Visual Studio 2022 bundle, off PATH. Python facts confirmed; mistletoe and pytest also present; fontTools and brotli absent |
| 2 | 518 one-child wrappers, none collapsed; 476 cards inside; all incoming edges invisible; 4 multi-parent vertices | **Corrected**: 402 of 518 wrappers are saved collapsed; 449 cards in one-child wrappers; 4 vertices with 2 opaque parents among existing cells (8 if dangling arrows count), including one two-cycle |
| 3 | 537 visible edges form the taxonomy; 417 orphan vertices with 45,717 label characters | **Corrected**: only 90 to 147 edges are visible at load; the taxonomy spine is largely the invisible edges (876 edges reachable from the root); hidden orphans are 680 cells, 703 with the visible islands, and roughly 100,000 to 120,000 plain characters |
| 4 | Export is 12.7 MB (2.35 MB gzip) plus a 4.9 MB viewer; ~1.5 s block; auto-fit scale 0.316 makes 4-px labels ~1.3 px | **Confirmed** with hedges: block 0.4 to 1.8 s by run; scale is viewport-dependent; `zoom: 3` is a cap |
| 5 | Dedup is substantial but the record count is unmeasured (700 versus 1,300) | **Measured, then re-read**: the first measurement, 687 to 706 distinct label texts across all 1,848 labelled boxes, stands; after you explained that repeated cards are placeholders, the record unit became the concept title (about 350, with about 110 finished cards among 157 distinct card bodies) and the plan 300 to 350 records |
| 6 | Browsers skip layout inside closed `<details>`; `hidden="until-found"` makes them searchable; Safari falls back | **Corrected**: Chrome 97+, Firefox 139+ and Safari 26.2+ auto-open closed details on find; `until-found` is redundant and harmful on older Safari. Use native `<details>` only |
| 7 | Pages legacy builds skip `_`, `.` and `#` paths without `.nojekyll`; fixed `max-age=600` with gzip; ≤ 1 GB recommended | **Confirmed** (also skips `~`-prefixed files and symlinks) |
| 8 | The three fonts are OFL; shaping is GSUB/GPOS over the base block; keep layout features, skip Presentation Forms, never split Arabic across `unicode-range` | **Confirmed**, with the Reserved Font Name caveat for Scheherazade New |
| 9 | TurathKit citation object; headings `page` is the record index; book 356 has a bayt map; the kit says nothing about licensing | **Confirmed** (note: `text_sha256` is the digest of the whole `text.json`, not per record) |
| 10 | Tanzil permits only verbatim redistribution with attribution; phrase matching can hit several āyāt | **Confirmed** |

## Appendix B. Numbers the extractor report must reconcile

2,740 vertices = 692 labelled tree nodes (about 350 distinct concept titles plus the property-folder label, alphabet letters and section headers) + 611 card slots (157 distinct bodies, of which about 110 finished; 382 placeholder copies, 30 reuse copies, 42 header slots) + 545 labelled table cells + 545 swimlane wrappers + 168 table rows + 96 table containers + 3 images + 80 unlabelled cells (8 empty table cells, 24 `group` containers, 48 empty boxes), with the 703 root-unreachable cells (680 hidden, 23 visible) tagged inside whichever class they fall in. 1,179 edges = 876 taxonomy edges reachable from the root + card attachments + decoration + 19 dangling. If the sums do not close, the classification is wrong. A sum that closes does not prove the classes are read right: the placeholder-versus-reuse split is checked against owning titles, never inferred from the body alone.

## Appendix C. Turath book ids you will cite most

Alfiyyah 356 (bayt map) and 8522; ابن عقيل 9904; ابن الناظم 18115; الأشموني 11742 with الصبان 11539; المرادي 9988; الشاطبي 20562; أوضح المسالك 11825; الآجرومية 11371; قطر الندى 11376 / شرحه 6970; شذور الذهب 96770 / شرحه 6969; مغني اللبيب 6972; الكافية 122234; ملحة الإعراب 7840; لامية الأفعال 344; الشافية 22391 with شرح الرضي 21567; الممتع 8667; المنصف 10545; شذا العرف 11243; الكتاب 23018; المقتضب 6965; المفصل 759 with شرح ابن يعيش 13301; النحو الوافي 10641; جامع الدروس 3284; همع الهوامع 6975; الجنى الداني 26099.
