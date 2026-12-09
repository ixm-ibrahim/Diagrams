# Food Map — project context for Claude Code

Read this before touching code. The plan, including the contract that modules
share, is `DEVELOPMENT-PLAN.md`. What is known to be wrong or left open is in
`KNOWN-ISSUES.md`: read it before "fixing" something that is listed there.

## What this is

A static single-page app (vanilla JS ES modules + Three.js, no build step, no
framework) that plots foods and meals as spheres in a 3D nutrient space, with
filters, nutrient thresholds, a table view, a meal builder and a day plan. It
is a general nutrient explorer with a first-class Keto view.

## Layout

```
index.html              shell, load watchdog, import map (Three.js from src/vendor)
dev_server.py           local static server
DEVELOPMENT-PLAN.md     plan + contract + status
HAND-TEST.md            what to test by hand in a browser, by area
KNOWN-ISSUES.md         what is known to be wrong, left open, or the owner's to rule on
src/main.js             boot, data loading, filter pipeline, wiring
src/state.js            observable state (get / set / subscribe)
src/state-shape.js      every state key with its meaning and default
src/core/               pure logic: aggregations, keto, diet-compatibility, scoring,
                        filters, restrictions, meal-rules, persistence, text-match,
                        day-plan, micronutrients, unit, normalize
src/data/schema.js      nutrient list, serving sizes, diet rules, validators
src/data/*.json         ingredients, three meal files, cookbook pack, micronutrients
src/scene/              Three.js scene, points, picking, axes
src/ui/                 one module per panel or control
src/styles/             tokens.css, layout.css, components.css, and one sheet per area
                        (boot, detail, filters, keto, meals, table, tour)
tests/                  unit/ and e2e/ (JS, run in a headless browser), test_*.py (data)
tools/                  run_tests.py, apply_patches.py, validate.py, publish.py, data-patches/
unused/                 history: old plan, one-shot scripts, audits, backups (not shipped)
```

## Running and testing

```sh
python dev_server.py                       # http://localhost:8000
python -X utf8 tools/run_tests.py all      # data + unit + e2e
python -X utf8 tools/run_tests.py unit --filter keto
```

There is no Node.js here. The JS tests run in headless Edge or Chrome, started
by `tools/run_tests.py`. Unit tests import modules from `src/core` and
`src/data` directly; e2e tests drive the real app in an iframe through
`tests/lib/app-driver.js` (`window.__foodMapState`, `window.__foodMap`).

Only one headless browser runs at a time on the machine: a second run waits
for its turn. Never start a headless browser any other way; several at once
have taken this laptop down. The whole e2e suite takes ten to twenty minutes,
so use `--filter` (and `--timeout`) for the files that cover a change.

## Conventions

- **ES modules only**, relative imports, no bundler, no new dependencies.
- **State**: one observable in `src/state.js`. Views subscribe with a selector
  and re-render when their slice changes. New keys go in `state-shape.js` with
  a comment, and in `PERSISTABLE_KEYS` if they should survive a reload.
- **Nutrients** are per 100 g in the data. `state.nutrientUnit` switches every
  surface to per serving through `src/core/unit.js`. `net_carbs` is derived at
  load (`deriveNutrients`), never stored.
- **Keto is defined once**, in `src/core/keto.js`. Diets are evaluated at
  runtime by `src/core/diet-compatibility.js`; the `diet_compatibility` arrays
  in the meal JSON are not read.
- **Meals** are either category-shaped (nutrients estimated from category
  averages, `isEstimate: true`) or gram recipes (`ingredients` with grams,
  exact). See the plan, section 4.5.
- **Data changes go through patch files** in `tools/data-patches/`, applied by
  `tools/apply_patches.py`. Do not hand-edit `src/data/*.json`. A new patch
  takes a number after the last applied one; an applied patch is never edited.
  `src/data/cookbook-meals.json` is generated (`tools/build_cookbook_pack.py`).
- **Restriction tags** (`contains`) are what the dietary restrictions read.
  In doubt, tag and say why in the row's note; pin the pair in
  `tests/expected-tags.json`. A recipe is the dish alone: a side served beside
  it is not in its numbers or its tags.
- **Saved state** is one blob in localStorage plus the meals and the day plan
  under keys of their own. Several tabs share it, so a save writes only what
  this page changed (`src/core/persistence.js`). Everything read back is
  checked field by field: a key without a check is never read.
- **Theming**: colours, spacing and type sizes come from `src/styles/tokens.css`.
  Three.js code reads scene colours from CSS custom properties so it follows
  the theme. One breakpoint at 1150 px (phone layout up to 1150, desktop from 1151); 44 px minimum touch targets.
- **Performance**: spheres are one `InstancedMesh`; no per-item draw calls.
- **Escape** anything that comes from user input or an imported file
  (`escapeHtml` / `escapeAttr` in `src/util/dom.js`).
- **Comments say why**, not what, and never mention a task, plan or reviewer.
- **Line endings**: keep each file's own (some are CRLF, most are LF).

## Working rules

- Edit files in place. Do not paste whole files into the conversation.
- No git commands that change anything unless the owner asks. He runs git.
- Publishing means mirroring into `docs/Other/Food Map` with `tools/publish.py`,
  then commit and push. Only on his say.
- Add a test with every change, and run the suites before reporting done.
