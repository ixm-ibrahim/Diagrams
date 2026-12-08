# Arabic Map restart: a second answer

Written 31 October 2026, one day after the first report, as a fresh answer to the same three questions: what you attempted, the best way to do each part, and the workflow from start to finish. It is written from what I know now rather than edited from the first report: that the repeated cards in the old map were placeholders, that the migration rules survived four rounds of adversarial review, that Phase 0 and Phase 1 already exist as two local commits, and what building those phases taught about the budgets and the schema. The first report stays as the detailed reference (the measured tables, the migration rules in its section 2.5, the appendices); this one is the shorter, corrected reading. Where the two differ, this one is current.

## The answer in six points

1. You did not build a half-finished reference. You built the complete table of contents of a grammar book, about 350 titled concepts in a tree, and then finished about 110 entries, belonging to somewhat fewer titles since some titles hold several cards, before the project stalled in March 2025.
2. The tool made the writing slow and hid the stall: a canvas has no idea of "planned but unwritten", so you pasted finished cards and blank templates under unwritten titles as stand-ins, and the file ended up looking four times fuller than it is.
3. The published page lags because draw.io's viewer decodes all 12.7 MB and draws one SVG, and it is unreadable because it fits the whole canvas to the window, so a card's text renders at about two pixels tall.
4. The right shape for the restart is one Markdown file per concept, built by a Python script into one small HTML page per concept, with the tree, the cross-cutting classifications and the status of every concept generated from the data. That is the architecture locked in `DECISIONS.md` and built in Phase 1, and nothing I learned since argues against it.
5. The migration is small: all 350 titles get a page on day one, the roughly 110 finished cards as imported pages under the titles they describe, the 280 to 310 titles without a card as grey stubs, and the 45 tables and lists become data. The project is the writing that follows, roughly 300 concepts, and the workflow should be organised around making one sourced concept cheap to write, not around the migration.
6. The Turath library you installed is the thing that makes the writing possible: every new concept starts from a search over 213 classical and modern grammars rather than from memory, and ships with a sha-checked excerpt.

## Part 1. What you attempted before

### 1.1 The plan and the writing

The planning page in the old file carries your own working rule: make all nodes up front, bottom to top, left to right. The main file shows that you did exactly that. Under the root sit two worked domains, الإعراب and النحو, and three empty ones marked WIP, الصرف, البلاغة and التجويد. The tree under those two domains, with the detached islands around it, holds 692 labelled nodes carrying about 350 distinct concept titles (some 30 of them in islands no longer connected to the root), nearly all bilingual (vocalised Arabic over an English gloss, with alternates in brackets), cyan hexagons for categories and coloured rounded boxes for leaves, with three organising principles drawn as three trees: by category (utterance, word, noun, verb, particle, compound, sentence), by final vowel (ḍamma, fatḥa, kasra, sukūn), and by sign and function (declinable and indeclinable, explicit and implied, the marks of each case).

Then came the entries. Each concept was meant to get a grey card in a fixed template: technical definition, examples, notes, and the iʿrāb of the examples. The file has 611 card slots, but they hold only 157 distinct texts, and about 110 of those are finished cards. The slots reconcile like this:

| Card slots | Count | What they are |
|---|---|---|
| First occurrence of each distinct body | 157 | about 110 finished cards, the writing you completed; the rest are section headings, one blank template, one lone dash, and unfinished or drifted drafts |
| Repeat of a body under a different title | 382 | placeholders: about 320 finished cards pasted as stand-ins (the حرف identifier card alone fills about 110 slots, the "always indeclinable" card stands under 30 titles) and about 60 repeats of the blank template or the lone dash |
| Repeat of a body under the same title | 30 | genuine reuse, rare |
| Repeated section headings counted as slots | 42 | not cards |

The four rows sum to 611.

So the honest count is: about 350 titles planned and about 110 cards written. Several titles hold more than one card, so those cards cover fewer than 110 titles, which leaves 280 to 310 titles still to write. The exact split waits for the extractor, because 143 cards sit in 65 wrapper boxes with no connecting edge, and the owner of each box has to be inferred from position.

The commit history says which entries got written, in order: types of nouns, sound plurals, definiteness, the noun tree, the five nouns, المقصور and الممدود, diptotes in three passes, إضافة against adjective, then the five special verbs and the weak verbs. Eighteen commits between 12 February and 13 March 2025, twelve re-exports of the HTML, and nothing since. The finished cards cluster in the إعراب region (declension signs, diptotes, implied declension, the five nouns and five verbs), in the particle meanings, and in two of the noun axes, number and soundness (the sound plurals, المثنى, منتهى الجموع, المقصور, المنقوص and الممدود, several of them the twice-written concepts of 1.2). The other noun axes are thinner, with stand-ins under many of their leaves; derivation, compounds and sentences are titled but empty; the syntactic functions (المرفوعات, المنصوبات, التوابع, النواسخ) are missing or barely titled; and الصرف is a bare WIP domain with no children, its fragments scattered under nahw and on the planning page.

### 1.2 What the stand-ins cost you

Pasting a finished card as a stand-in copies its mistakes. One card's مَفْسِهَا for نَفْسِهَا appears 23 times; the حرف definition's فَي for فِي appears in about 90 slots. A reader who finds the حرف definition under حروف الجر has no way to know it is a stand-in, and neither did I on first reading: the first report described the map as 700 cards with copies that had drifted apart, which was wrong.

A canvas also forbids a concept from being in two places, so five concepts that genuinely sit under two classification axes were written out twice: المقصور (under soundness and under implied declension), المثنى, جمع المذكر السالم, جمع المؤنث السالم and منتهى الجموع. Those pairs have drifted; about nine cards in all exist in two versions. This is the clearest evidence in the file for the one structural change the restart makes: a concept must have several parents, and the "by final vowel" and "by sign and function" trees must be generated views over one dataset rather than second and third copies of it.

### 1.3 What is worth keeping verbatim

Three things in the old file are better than most published grammar sites and must survive as first-class record types, not as prose:

- The teaching devices: minimal pairs (ضَرَبَنَا / ضَرَبْنَا, لا رَجُلَ / لا رَجُلٌ), mnemonics (أَنَيْتُ, the dotted ن for نواصب against the dotless م for جزم), procedures (the four steps of forming the imperative, the six-step order of grammatical priority), substitution tests for the meanings of بِ and مِنْ.
- The tables: the declension signs (eleven word types across twenty-one rows), the thirteen causes of diptotes with Qurʾānic cells, the 23 "Simple Cases" of إضافة and نعت, and the particle lists (21 حروف الجر, 10 نواصب, 18 جوازم, 17 kinds of particle meaning). About 45 tables and lists in all, 545 labelled cells.
- The property folders that were actually filled, among them those of اسم, فعل and حرف: the identifying marks of each part of speech. Only about ten of the map's 120 "Identifiers/Properties" folders carry their own content; the rest hold the حرف card as a stand-in or nothing.

The finished cards themselves need work before they are published as yours: 40 to 45 percent need line-level edits, about 30 iʿrāb lines are copy residue from other sentences, about 100 Qurʾānic examples carry no reference, several lists are truncated, and the whole corpus writes sukūn on long vowels (مَجْرُوْر), a convention `DECISIONS.md` has since dropped.

### 1.4 Around the map

The planning page (828 cells from at least nine paste sessions) holds the verb trio and the imperative algorithm as finished cards, several competing noun taxonomies side by side (نحو مير, جامع الدروس, Turath's category list, a ChatGPT tree), page pointers into جامع الدروس, and your own note that the categories "seem to be overlapping". Four PNG exports and three pasted screenshots (a Wikipedia sunburst, a weak-letter table, an AI chat answer) are unsearchable images. The sources folder was saved on 27 October 2026, nineteen months after the map, so it is restart input rather than evidence of what the map was built from; the evident backbone of the إعراب regions is the هداية النحو outline. Two ṣarf handouts are PDFs whose Arabic cannot be extracted and will be re-typed. The AutoHotkey keyboard for ā ī ū ḍ ḥ ṣ ṭ ẓ ʿ is a working input aid and stays.

TurathKit and the 213-book النحو والصرف collection (126,107 page records, 3.6 GB on disk of which 287 MB is text, a 1.08 GB full-text index) are the most valuable thing on the disk. They are not deployable, and they do not need to be: they are the author's library, and the site ships only short, policy-capped excerpts.

### 1.5 Why the published page lags

The export is a ten-line HTML file whose one attribute holds the whole 10 MB diagram, plus a 4.9 MB viewer script from diagrams.net. Measured on 30 October 2026 on a desktop:

| What happens | Measured |
|---|---|
| Download, then inflate | 2.35 MB over the wire, 12.7 MB in memory |
| Decode and first paint | 0.4 to 1.8 seconds of blocked main thread; 60 to 95 MB heap |
| Fit to window | scale 0.32 at 1,000 px, so a card's text is about 2 px tall; readers need about a dozen zoom clicks |
| One zoom step | about 1,050 ms, because the whole SVG is re-rasterised |
| Each fold opened | 26 ms, rising to 56 ms as the DOM grows; 307 folds took 15 seconds and left 78,000 DOM elements |
| Scrolling | 30 frames per second |

Three causes, each sufficient on its own: the payload is decoded in one go although four fifths of it is folded shut; the viewer draws one SVG with a `foreignObject` per label and no culling; and the fit-to-window makes everything unreadable by design. A fourth defect is not about speed: a canvas has no URL per concept, no search, no text selection, no screen-reader path, no phone layout and no notion of status, so it cannot show what is planned and what is written. The lag is the symptom that sent you here, but that fourth defect is the one that stalled the project: a format that cannot distinguish planned from written cannot show progress, and a writing loop that starts with "paste a template into a box on a canvas" is slow enough that the writing stopped.

## Part 2. The best way to do each thing

The architecture in `DECISIONS.md` is right and is already built; this part explains it from the corrected reading and marks the few places where I would now adjust it.

### 2.1 Make "planned but unwritten" a visible state

This is the change that matters most and it costs nothing. Every concept is one file with a `status` field on the ladder `stub`, `imported`, `draft`, `reviewed`, `verified`, and the build renders stubs greyed rather than hiding them. The 280 to 310 unwritten titles appear on the site from day one in their place in the tree: greyed and dashed in chapter maps, children cards, "also under" chips and their own title block, and listed in the sidebar and in `outline.html` (the tree macro does not carry the status class yet; adding it is a one-line item for Step 3). `_status.html` shows the counts per status and per kind and lists every concept with its status, indented by depth; a per-chapter matrix is another small Step 3 item. Imported cards share the stubs' grey by design (eight colour tokens cover thirteen kinds and five statuses) and differ by their badge. Nothing is ever pasted as a stand-in again, because a stand-in has no purpose when the tree can show an empty slot honestly. A draft that Claude writes enters at `draft`, carries a source, and moves up only when you say so.

### 2.2 One page per concept, prerendered

The browser never holds more than one concept. `build.py` writes one HTML page per concept into `docs/Arabic/map/`, under 40 KB each today (2.10 proposes 64 KB for particle and table pages), with no framework, no bundler, no runtime graph library and no third-party request. Phase 1's whole output for 29 concepts, including the search index and the outline, is 1.7 MB on disk, and a single concept page is what a phone downloads. This removes the three causes of the lag at once and gives every concept a URL, and it is why the map stays on GitHub Pages as it is: static files under `docs/`, published from `main`.

### 2.3 The map feeling without a canvas

What you liked about the canvas was seeing where a concept sits. The site gives that with cheap HTML: a persistent collapsible outline of the whole tree (no JavaScript needed to read it), breadcrumbs along the primary parent with "also under" chips for the other parents, a neighbourhood block on every page (parents, children, siblings, related), chapter maps as nested boxes, and generated views for each cross-cutting classification (by category, by final vowel, by sign and function) built from `facets{}`. A concept now has as many parents as it needs; the five twice-written concepts become one record each, placed under both axes. A zoomable graph of the whole map is rejected as the primary interface because it reproduces every failure of the old one; a per-chapter graph of under 150 nodes stays as an optional late addition.

### 2.4 Readable Arabic on a phone

Arabic body text at 20 px or larger with generous line height, every Arabic run marked with its language and direction so screen readers and line breaking behave, a self-hosted subset of Noto Naskh Arabic (the download still waits for your go-ahead; the system Naskh stack is the fallback), Amiri for āyāt later, light and dark themes from eight semantic colour tokens, native `<details>` for progressive disclosure, keyboard-operable everything, and a 375 px check before every commit. Transliteration is generated from the vocalised Arabic by `translit.py` as a draft you can override.

### 2.5 Finding things

Search is a flat JSON index of every concept, glossary entry and guided path, under 400 KB (table and list rows are not indexed yet; Step 3 adds them if the budget holds, so a diptote cause or a declension sign can be found by search), queried by a few kilobytes of plain JavaScript that normalises Arabic the same way the Python side does (`normalise.py` is ported line for line to `search.js` and tested against the same case file). Two keystrokes find any term. Every concept has a stable URL derived from its Arabic term in ALA-LC (`ism-maqsur`), so links from outside, from your teacher, or from your own notes never break; renames go through aliases and redirects.

### 2.6 Writing a concept

This is where the project lives now, so it gets the most care. One concept is one Markdown file with YAML front matter; the structured parts (iʿrāb entries, particle meanings, khilāf, minimal pairs, mnemonics, procedure steps) are typed fields in the front matter, not prose, so copy residue cannot recur and the renderer can lay them out. The body has a fixed set of headings in a fixed order. `new.py` scaffolds a file, a stub by default, from a parent, a kind, an Arabic term and an English gloss; `check.py --file` lints the open file on save once Step 0 wires it to an editor task (today only the schema-to-file mapping exists, and whether the YAML extension applies it inside Markdown front matter is still unverified, `DECISIONS.md` section 15); `serve.py` previews on the phone over the LAN; `check.py --all` runs in the pre-commit hook that Step 0 writes and rejects unknown headings, placeholder tokens, forbidden spellings and broken links.

The glossary is the other half: one canonical Arabic spelling, one English gloss, the transliteration and the forbidden variants per term, with the lint enforcing it. The convention "noun, verb, particle; case for nouns, mood for verbs" is fixed there and the alternative conventions become a reader toggle rather than a mixture.

Claude Code's job in this loop is bounded: search the Turath library for the concept, read the records, draft the Definition and Rules sections with the citation recorded, propose glosses, and never promote a status, change an id or add a feature. Your job is to review, correct and promote.

### 2.7 Sources from the start

Every new concept should begin with `turath.py search` over the 213 books, not with memory. The site stores the citation as TurathKit's identity (book, record, text hash, volume, printed page) and ships a committed excerpt capped by policy: full text for public-domain matns (the Alfiyya, the Ājurrūmiyya, Qaṭr, Shudhūr, the Lāmiyya, the Shāfiya, the Kāfiya, the Mulḥa), about six lines for classical commentaries, paraphrase with attribution for modern copyrighted works. Qurʾānic examples are matched against one pinned Tanzil edition so the rendered text is always canonical. Web sources carry a tier, a licence, a retrieval date and an archive link. The 119 Alfiyya headings, the هداية النحو outline and the Ājurrūmiyya table of contents serve as three independent coverage checklists against your 350 titles.

### 2.8 Migrating the old map

The migration is smaller than it first looked and should be done once, by a script, with every count reconciled. The script reads the XML directly, never the flattened text; takes the 692 tree nodes as the tree, inferring the owners of the 65 unattached wrapper boxes (143 cards) from position and flagging them; maps each filled property folder to its concept's `identifiers[]` (one Arabic line per mark, a field Step 1 adds to the schema) and the classification hexagons to `facets{}`; de-duplicates the 611 card slots by text; keeps each finished card with the one title it describes; turns every other title into a `stub` with the old cell ids recorded; detects drifted versions by text similarity and keeps every variant for a manual pick; folds a title that recurs under several parents into one multi-parent record flagged for your confirmation; splits true homonyms by their parent's slug; lets a hand-authored Phase 1 file win when a legacy title collides with its id (ten of the 29 Phase 1 ids do); converts the sukūn convention in one reviewed diff; moves every `???` and TODO fragment into a `todo` list the lint exempts; quarantines the roughly 570 cells that cannot be reached from the root; and prints a reconciliation that accounts for every one of the 2,740 vertices by class. The full rule set, at implementation depth, is section 2.5 of the first report and is the specification for `tools/migrate_drawio.py`. It has been reviewed, not run; the first run will find what the reviews could not.

### 2.9 Quality, publishing and the repository

Two gates guard the content. A pre-commit hook, which Step 0 writes since none exists yet, runs `check.py --all` (schema, lint, glossary, links) on every commit; `pytest` and `build.py --check` (byte budgets for the largest page, stylesheet, script, index and fonts; zero third-party requests) are run by hand before a push, and the GitHub Actions workflow that Phase 1 already added repeats all three on every push without deploying. Pages keeps serving `main:/docs`; the build output is committed; assets carry content-hashed names; pushes are batched because the legacy Pages build is soft-limited to ten an hour. The old export stays reachable as a legacy page for a month after the switch. The repository never receives another draw.io export or backup; the legacy folder is frozen.

### 2.10 What I would adjust now

- **Page budget for particles.** The budgets were set before any page existed. After Phase 1, the مِنْ page sits at 40,376 of 40,960 bytes and the stylesheet at 15,169 of 15,360, with most particles still unwritten. The build has one page budget, applied to the largest page under `n/` whatever its kind, and the `t/` table pages (17 to 18 KB) are not budgeted at all. Amend `DECISIONS.md` section 12 to a per-kind page budget, 40 KB for concepts and 64 KB for `particle` and `kind: table` pages (still about 15 KB compressed), teach `check_budgets()` in `build.py` to read each page's kind from `graph.json`, and give the stylesheet 20 KB. Splitting particle meanings into sub-pages would fragment exactly the page a reader wants whole.
- **Migrate before writing more.** Ten of the 29 hand-authored ids already collide with legacy titles. The hand-authored file wins each time: all ten gain `legacy_ids` and a `todo` for any parent they lack, and the twelve finished legacy bodies among them (under الفعل, الحرف and الإعراب) also wait in `build/variants/` for a manual merge. Run the extractor and publish the imported cards and stubs before authoring beyond the 29, or author only titles the old map does not have.
- **Citations before interface polish.** The Phase 1 site already renders most of the reader interface, and what the writing loop lacks is `cite.py`. Swap the locked order: citations become Phase 3 and the remaining interface work Phase 4, so that every concept written from here on starts sourced. `DECISIONS.md` says a decision changes there first, so the swap means editing the phase numbers in its sections 10, 13 and 15, the three Phase 4 mentions in `CLAUDE.md`, and items 14 and 16 of `OPEN-QUESTIONS.md` (16 is closed anyway by the budget change in Step 0). The steps in Part 3 are numbered as workflow steps, not as those phases.
- **Answer the seven convention questions before the migration.** Items 1 to 7 of `OPEN-QUESTIONS.md` (the Alfiyya bayt map, the bare article and the waṣl alif, مَحَلِّيّ after a redundant preposition, verbs in `irab[]`, the shared "cause" gloss, a fixed string for anonymous shawāhid, remarks in example glosses) fix how every file is written, so settling them before the extractor writes some 300 files saves a corpus-wide edit later. The other ten can wait for their moment: 8 to 11 are decisions on single files that belong to the chapter that reaches them, 12 and 13 are small edits to a provenance line and two `data/sources.yaml` entries, 14 is the Qurʾān re-read that Step 2 performs, 15 is the fonts go-ahead in Step 0, 16 is the budget bullet above, and 17 is three interface gaps for Step 3.
- **Measure before you write a number.** The two counts in the first report that came from a heuristic were both wrong: a 50-character prefix match found four drifted pairs where text similarity finds about nine families, and tracing card ownership by edges alone missed the 143 cards in unattached boxes. Each had to be re-measured against the file with the real definition. Make the extractor's reconciliation the only source of counts from Step 1 on.

## Part 3. The workflow from here

### Where you are

Phase 0 (repository hygiene, `DECISIONS.md`, `CLAUDE.md`) and Phase 1 (schema, build, lint, templates, tests, the Actions check, 29 concepts: 27 drafts and 2 stubs) are the top two of six unpushed commits on `main`; beneath them sits the merge of your `phenomenological-grounding` branch that Phase 0 called for, carrying three reasoning commits that already exist on the remote under that branch. The first report and `DECISIONS.md` carry uncommitted amendments to the placeholder reading. You have not yet said whether to keep the two restart commits, and the first push will carry all six to the branch Pages serves, so decide about the merge in the same breath. My recommendation is to keep them: they implement the locked decisions, their tests pass, every step in this workflow builds on them, and the one thing in them that ran ahead (27 concepts drafted before the migration) is handled by the "hand-authored file wins" rule. If you revert, keep the two documents and the `legacy/` folder, and Phase 1 is a one-week rebuild from the same brief.

### Step 0. Settle the ground (this week, two evenings)

Decide on the two commits; commit the amended documents; answer the seven convention questions and move them into `DECISIONS.md`; give the go-ahead for the font download and run the subset step; make the per-kind budget change to `build.py` and `DECISIONS.md` described in 2.10; write the pre-commit hook (`.githooks/pre-commit` running `check.py --all`, enabled with `git config core.hooksPath .githooks`, recorded in `DECISIONS.md`) and wire `check.py --file` to an editor task on save. The Actions check already exists. Nothing is published yet.

### Step 1. Migrate and publish the plan (two weeks to the alpha link, then triage beside Steps 2, 3 and 5)

Write `migrate_drawio.py` with the reconciliation report, the `identifiers` field in the schema, and a relaxed lint profile for `imported` and `stub` (editorial checks become warnings, structural checks stay errors; today the code relaxes only two body checks for stubs, so this is a real change that gets a line in `DECISIONS.md`). Run it on the map, then in its scratch mode on the planning-page export: that page's roughly 44 finished cards (the verb trio, the imperative algorithm, the signs of the noun) enter as `imported`, or go to `build/variants/` where a Phase 1 file already holds the id; its page pointers into جامع الدروس become `sources` entries, its questions become Issues, and its filler copies and 156 dash stubs are dropped. Review the inputs (the colour-to-type table and the 65 inferred owners, about two hours); re-run and lock the counts in `DECISIONS.md`. Move everything into `content/`, run the lint with `--fix`, build, and publish behind an alpha link. From this day the site shows the whole planned map: the finished cards readable at a URL under fewer than 110 titles, a few dozen more from the planning page, 280 to 310 grey stubs in their places, 45 tables as pages. The alpha publish ends the two weeks and is the day Steps 2, 3 and 5 can begin. The triage then runs in place over three to five weeks of evenings (35 to 55 hours) beside them: pick variants, confirm multi-parent titles, resolve the quarantine, and give each imported card its ten to fifteen minutes of line-level fixes (the roughly 30 residue iʿrāb lines, the catalogued gloss and content errors, the truncated lists), the largest share of that budget. Milestone: every finished card and every planned title reachable at a URL, the counts locked, the migration report closed.

### Step 2. Citations (one week)

`data/sources.yaml` (29 entries with tiers, licences and excerpt policy), the generated Sources page and the reference check in `check.py` already exist from Phase 1. The week builds what is missing: `cite.py` (resolve, add, verify) reading the local Turath index and writing sha-checked, policy-capped excerpts under `data/excerpts/`; the Tanzil edition committed with its notice and `verify_quran` wired into `check.py`; excerpt rendering on the concept page; and the three coverage checklists diffed against the tree. Milestone: the 119 Qurʾānic references in the 29 hand-authored files (81 distinct āyāt typed from memory; 2:19 and 2:69 first) and every Qurʾānic example in the imported cards matched against the pinned text, and the daily loop for a citation working in two commands.

### Step 3. Finish the reader interface (one week)

Phase 1 already renders most of the reader: breadcrumbs with "also under" chips, the neighbourhood block, chapter maps, seven generated facet views, the particle accordion, table pages, the bilingual toggle, the hash-opens-details script, keyboard shortcuts, `_status.html` and a review page per domain for your teacher. What remains is short: the level toggle (a beginner hides khilāf), the status class on the outline tree, table and list rows in the search index, a per-chapter matrix on `_status.html`, fuzzy matching for Latin search queries, per-column widths for data tables at 375 px, and one Lighthouse mobile run with fixes until it reads 95 or above. Then switch the Arabic index link to the new map, turn the old export into a redirect, and keep it as a legacy page for a month. Milestone: the new map is the published map.

### Step 4. Write the book (the long tail)

This is the project. Work chapter by chapter in a matn's order, the Ājurrūmiyya for the beginner path and the Alfiyya for coverage, not in tree order: open the chapter's stubs and its imported cards, search Turath, draft with Claude Code, review, promote, commit, push in batches, tag `content-vN` at each chapter promotion, and hand the review page of the chapter's domain to your teacher. A chapter is done when its imported cards and its new concepts are all `reviewed`, which is where the ladder's step from `imported` to `reviewed` lives. Budget 20 to 40 minutes per sourced concept, which puts the 280 to 310 stubs at roughly 100 to 200 hours, four to twelve months at four to six hours a week. Publish two guided paths early so a reader has a route through what exists. `_status.html` is the progress bar.

### Step 5. Ṣarf (four to six weeks, can start the day Step 1 publishes the alpha)

Ṣarf is data-shaped and barely present in the old map, so it is a clean build: the two handouts re-typed into pattern tables (abwāb, weak-verb families, gardaans, derived-noun patterns, with Form IX and the quadriliterals added and verified against the Lāmiyya and the Shāfiya), a paradigm renderer from root and bāb, and the concept pages for الميزان, مجرد and مزيد, الإعلال and الإبدال, المصادر and المشتقات. Milestone: الصرف is no longer marked WIP.

### Step 6. Later, only on a written need

An Actions deploy once the other draw.io pages are copied statically; a ranked search library only if the flat index disappoints; a per-chapter graph view only if a reader asks; بلاغة and تجويد on the same pipeline.

### The loops

- **Daily:** `new.py` or open a stub; `turath.py search`; draft; `check.py --file` on save; `serve.py` on the phone; commit (the hook runs `check.py --all`).
- **Weekly:** run `pytest` and `build.py --check`, then push in a batch; read `_status.html`; pick next week's chapter; file Issues from the `todo` lists.
- **Monthly:** ten random pages read end to end; `cite.py verify` for source drift; triage Issues; a Lighthouse run.

### Done means

The ladder is the one locked in `DECISIONS.md` section 9, in plain words:

- `stub`: an id, the Arabic term, the English gloss, a kind and its parents, plus the old cell ids when it came from the map.
- `imported`: the old card parsed and placed, id stable, old cell ids recorded, readable at a URL.
- `draft`: a definition in both languages and at least three examples.
- `reviewed`: glossary terms only, transliteration checked, a reference on every example, iʿrāb as structured entries rather than prose, lint clean.
- `verified`: one Turath or matn source resolved to an excerpt, with reviewer and date recorded.

Success is the metric in `DECISIONS.md`: any concept opens in under a second on a phone, any term is found in two keystrokes, and you can add or fix a concept in under five minutes at the desk.

### Risks, named

- **Scope.** 350 titles is a book. The mitigations are already in the design: stubs are published, chapters are milestones, and nothing is hidden, so a half-written map is still a useful map.
- **Scope creep through Claude.** Bounded tasks only, and `DECISIONS.md` lists what may not be added. The accidental button press that started Phase 0 is the cautionary example: confirm before any multi-hour step begins, and keep every phase a small, revertible set of commits that is never pushed automatically.
- **Sourcing.** Licences and excerpt caps are per source and enforced by the resolver; confirm the site licence before the first public announcement.
- **Accuracy.** Two sets of Qurʾānic text are unverified until Step 2: about 100 Qurʾānic examples in the imported cards, none carrying a sūra and āya reference, and the 119 references in the hand-authored files, typed from memory. The imported cards also carry other known errors. The badges and the status ladder keep all of it honest until each chapter is reviewed.
- **The library stays local.** The Turath collection is on one disk. Back it up; the committed excerpts make the site independent of it.
