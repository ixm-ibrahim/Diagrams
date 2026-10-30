# Arabic Map — project context for Claude Code

Cold-start brief. Read this, then `DECISIONS.md`, before touching content or code. The long-form reasoning is in `Arabic Map Restart - Analysis and Workflow.md`.

## What this is

A map of Arabic grammar (نحو and صرف) published as a static site at `https://ixm-ibrahim.github.io/Diagrams/Arabic/map/`. Every concept is one Markdown file with YAML front matter; a Python build prerenders one HTML page per concept into `docs/Arabic/map/`. The old draw.io map lives frozen in `legacy/` and is being migrated (Phase 2). Phases, milestones and the daily loop: `Arabic Map Restart - Analysis and Workflow.md`, Part 3.

## Current phase

Phase 1: schema and build skeleton proven on hand-written content. Check the last commit message and `docs/Arabic/map/_status.html` for where things stand.

## Layout

```
Arabic/
├── CLAUDE.md, DECISIONS.md              # this brief; locked decisions
├── Arabic Map Restart - Analysis and Workflow.md
├── content/                             # ONE Markdown file per concept (source of truth)
│   ├── _domains.yaml                    # domain order
│   ├── nahw/<chapter>/<id>.md
│   ├── irab/<chapter>/<id>.md
│   └── sarf/...
├── data/
│   ├── glossary.yaml                    # Arabic term → one English gloss, translit, forbidden variants
│   ├── sources.yaml                     # bibliography: Turath ids, tiers, licences, excerpt policy
│   ├── tables/<id>.yaml                 # declension signs, diptotes, ṣarf paradigms …
│   ├── lists/<id>.yaml                  # حروف الجر, نواصب, جوازم …
│   ├── paths/<id>.yaml                  # guided learning paths
│   ├── excerpts/<book>/<record>.json    # committed Turath excerpts (Phase 4)
│   └── quran/                           # pinned Tanzil text (Phase 4)
├── schema/*.schema.json                 # exported from tools/schema.py for the editor
├── tools/
│   ├── requirements.txt
│   ├── schema.py                        # pydantic models: the contract for everything
│   ├── build.py                         # content + data → docs/Arabic/map/
│   ├── check.py                         # schema, lint, glossary, links, budgets (pre-commit)
│   ├── new.py                           # scaffold a concept file
│   ├── translit.py                      # vocalised Arabic → ALA-LC draft
│   ├── normalise.py                     # search normaliser (ported 1:1 to static/search.js)
│   ├── serve.py                         # no-cache dev server with rebuild, LAN-reachable
│   └── tests/                           # pytest; golden files; normalise_cases.json
├── templates/*.html                     # Jinja2, autoescape on
├── static/                              # tokens.css, app.css, tree.js, search.js, fonts/
└── legacy/                              # frozen draw.io sources and PNG exports
docs/Arabic/map/                         # BUILD OUTPUT ONLY — never edit by hand
```

## Commands (run from the repository root)

```
python -I -X utf8 -m pip install -r Arabic/tools/requirements.txt
python -I -X utf8 Arabic/tools/new.py --parent ism --ar "الاِسْمُ المَقْصُور" --en "Shortened noun" --kind concept
python -I -X utf8 Arabic/tools/check.py --all          # schema + lint + links + budgets
python -I -X utf8 Arabic/tools/build.py                # writes docs/Arabic/map/
python -I -X utf8 Arabic/tools/build.py --check        # byte budgets, fails non-zero
python -I -X utf8 Arabic/tools/serve.py                # http://localhost:8000/Arabic/map/, LAN with --host 0.0.0.0
python -I -X utf8 -m pytest Arabic/tools/tests -q
```

## The schema in one screen

Front matter (full definitions in `tools/schema.py`; unknown keys fail):

```yaml
id: ism-maqsur                 # immutable slug from the ARABIC term (ALA-LC, no diacritics); = URL
term_ar: الاِسْمُ المَقْصُور      # fully vocalised, NFC, one canonical spelling
term_en: Shortened noun        # one gloss; must agree with data/glossary.yaml
alt_en: [Noun ending in a fixed alif]
translit: al-ism al-maqṣūr     # optional override of the generated draft
kind: concept                  # domain|axis|category|concept|particle|pattern|table|list|note|procedure|pattern-table|mnemonic|minimal-pair
parents: [sahih-wa-itilal, irab-taqdiri]   # DAG; parents[0] = breadcrumb spine; domains have none
children_order: []             # ids of children, in display order (kept on the PARENT)
related: [ism-manqus, ism-mamdud]
facets: {pos: ism, soundness: maqsur, sign_type: taqdiri}
level: 1                       # 1 beginner · 2 intermediate · 3 advanced
status: draft                  # stub|imported|draft|reviewed|verified
sources:
  - {book_id: 11371, record_id: 12, printed_page: 7, kind: paraphrased}      # Turath
  - {ref: hidayat-al-nahw, locator: "إعراب الاسم §7", kind: paraphrased}      # key in data/sources.yaml
quran: ["20:12"]
alfiyya: []
irab: []                       # IrabEntry blocks (see below)
meanings: []                   # ParticleMeaning blocks, particles only
khilaf: []
minimal_pairs: []
mnemonics: []
steps: []                      # procedures only
table: null                    # kind table: id in data/tables/
list: null                     # kind list: id in data/lists/
summary_en: One-line summary for cards, search and chapter maps.
todo: []
legacy_ids: []
aliases: []
reviewed_by: null
verified_on: null
```

Body: H2 headings only from this ordered set, each optional: `## Definition` (first line Arabic, second line English), `## Rules`, `## Types`, `## Contexts`, `## Caveats`, `## Examples`, `## Iʿrāb`, `## Notes`, `## Khilāf`, `## Mnemonics`, `## See also`.

Examples: `- ARABIC — ENGLISH {q=20:12}`; refs are `{q=S:A}`, `{h=sunnah.com/<book>:<n>}`, `{p=<poet>|<shāhid>}`, `{c}` (constructed). The separator is an em dash with spaces.

IrabEntry: `{sentence, word, role, case_or_mood, sign, sign_type, reason}` with `role` a glossary key (فَاعِل, مُبْتَدَأ …), `case_or_mood` one of رَفْع نَصْب جَرّ جَزْم, `sign_type` one of لَفْظِيّ تَقْدِيرِيّ مَحَلِّيّ.

## Authoring rules (non-negotiable)

1. **One concept = one file.** Never bulk-generate concept files. Never copy a definition into another file; link with `parents`, `related` or `See also`.
2. **Never change an `id`** once committed. Rename through `aliases`.
3. **Every AI-written draft is `status: draft`** and carries at least one `sources` entry. Promotion to `reviewed` or `verified` is the author's act, never Claude's.
4. **Arabic is fully vocalised**, NFC, with Arabic punctuation; no sukūn on long vowels; no Qurʾān-only glyphs outside quotations; no Persian yeh or kāf. Arabic and English are never mixed in one field.
5. **Glossary wins.** Use the English gloss in `data/glossary.yaml`; propose additions in the glossary, do not improvise synonyms in files.
6. **Cite before you write.** Look up the definition in the Turath library first (`py Arabic/TurathKit/turath.py search "…" --json`, `read --json`) and record `book_id` and `record_id`; paraphrase modern copyrighted works, quote public-domain matns.
7. **Qurʾān examples carry `{q=S:A}`**, typed carefully from the muṣḥaf; prefer short, well-known āyāt. Verification against Tanzil arrives in Phase 4.
8. **Do not add features, pages, scripts or dependencies that `DECISIONS.md` does not list.** Open an Issue instead.
9. **`docs/Arabic/map/` is build output.** Edit `content/`, `data/`, `templates/` or `static/`, then rebuild.
10. Comment WHY in code, never WHAT. No comments that narrate the current task.

## Validation checklist before any commit

- `python -I -X utf8 Arabic/tools/check.py --all` passes (schema, lint, glossary, links).
- `python -I -X utf8 -m pytest Arabic/tools/tests -q` passes.
- `python -I -X utf8 Arabic/tools/build.py --check` passes the byte budgets.
- The built page was opened at phone width (375 px) and desktop width; Arabic is legible, no horizontal scroll, `<details>` toggles by keyboard, dark mode readable.
- `git diff --stat docs/Arabic/map/` touches only the pages the edit should touch (deterministic build).
