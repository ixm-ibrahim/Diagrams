# Food Map — Development Plan (November 2026)

This plan follows the audit of 2026-11-11. It replaces the phase plan in
`unused/food-map-development-plan.md`, which is kept as history.

Sections 1–3 say what was built and under which rules. Section 4 is the
**contract**: the exact names, shapes and signatures that separate pieces of
work share. Section 5 lists the work. Section 8 is the status and section 9
says what to test by hand (the list itself is `HAND-TEST.md`). What is known
to be wrong or left open is in `KNOWN-ISSUES.md`.

---

## 1. Goal

For any food, serving or meal, the app shows honest numbers — including net
carbs — and says whether it fits the way you eat. It lets you add up a day
against a carb budget, and it never crashes or loses your meals on the way.

It stays a general nutrient explorer. Keto is a first-class view on top of it,
not a fork of it.

"Done" for this plan means: every item in section 5 is implemented or listed in
section 7 with a reason; `python -X utf8 tools/run_tests.py all` passes; and the
manual checks in section 9 pass.

## 2. Decisions taken (all are defaults you can change)

| Question | Decision |
|---|---|
| Daily carb limit | **20 g net carbs a day** as the starting value of a setting. Keto meal limit 10 g net per serving; single food 5 g per serving; density guard 10 g per 100 g. All four are editable in *Keto settings*. Clinical references give 20–50 g a day as total carbohydrate; counting net carbs is a common convention. |
| What "net carbs" means | carbs − fiber − non-impact carbs (erythritol and allulose in full). Defined once, in `deriveNutrients` (`src/data/schema.js`). |
| Halal | Hides pork, alcohol, gelatin of unstated origin, and frog and alligator (the schools of law differ on them). A meal whose only restricted ingredient is a flavouring extract (vanilla, almond) stays visible with a note to use an alcohol-free one. Wine vinegars are not flagged. The app says plainly that it does not verify slaughter or certification. |
| Personal tool or general explorer | General explorer. Meals view shows recipes with real gram quantities by default (hand-written meals, your cookbook, your own). The 2,882 corpus-derived patterns are behind a *Meal sources* switch and labelled as estimates. |
| What a recipe counts | The dish alone (your ruling). Bread, rice, potatoes or noodles served beside a dish are left out of 108 recipes, and their notes say so. A starch that is cooked into the dish, wraps it or is in its name stays. |
| Doubt about a restriction tag | Hide, and say why in the row's note. A row gets a tag when about a fifth or more of the usual products carry the thing; a corpus pattern gets one when its own description names the food. The cases that are yours to rule on are listed in `KNOWN-ISSUES.md`. |
| "Clear all" | Clears every filter but never a dietary restriction: those come off one at a time. |
| Layout | One breakpoint: the phone layout up to 1150 px wide, the desktop layout from 1151 px. |
| Not done without your say | Committing, pushing, publishing to `docs/`, deleting anything under `unused/`, editing the cookbook HTML. |

## 3. Ground rules for the work

These rules governed the build, when many people worked on the code at once.
Rules 1, 2 and 5 belong to that time; the others still hold, and `CLAUDE.md`
states them for any later change.

1. **One owner per file.** Each workstream in section 5 lists the files it may
   edit. Nobody edits a file they do not own; they report what they need instead.
2. **Additive and backward compatible.** After any single workstream lands, the
   app must still boot with every other file as it was.
3. **No git commands that change anything.** No add, commit, checkout, restore,
   stash, worktree. Reading (`git diff`, `git show`, `git status`) is fine.
4. **Data changes go through patch files** (section 4.11), never by hand-editing
   or directly rewriting the JSON under `src/data/`.
5. **`src/styles/components.css`, `layout.css` and `tokens.css` were not edited
   during the build.** New rules went into the sheet of the area they belong
   to (section 4.10).
6. **Tests come with the change.** Pure logic gets a unit test; behaviour the
   user sees gets an e2e test. Tests work out their expected values from the
   live data rather than hard-coding counts, because the data is changing too.
7. **Comments say why**, never what, and never mention this plan, a task, or a
   reviewer. No new dependency, no build step, no framework.
8. Everything user-visible that comes from user input or imported files is
   escaped with `escapeHtml` / `escapeAttr` (`src/util/dom.js`).

## 4. Contract

### 4.1 Nutrients

- `NUTRIENT_FIELDS` (`src/data/schema.js`) now includes **`net_carbs`**, placed
  after `carbs`. It is derived, not stored: `deriveNutrients(ingredient)` sets
  `net_carbs = max(0, carbs − fiber − (non_impact_carbs || 0))`.
  `DERIVED_NUTRIENT_FIELDS = ['net_carbs']`.
- `non_impact_carbs` is an optional per-100 g ingredient field (erythritol 100,
  allulose 100, xylitol 50).
- `main.js` calls `deriveNutrients` on every ingredient before `computeRanges`.
  Aggregates get `net_carbs` through the existing `NUTRIENT_FIELDS` loops.
- Default Score weight for `net_carbs` is 0 (it would count carbohydrate twice).
- **Optional nutrients:** `OPTIONAL_NUTRIENT_FIELDS = ['potassium', 'magnesium']`
  with `OPTIONAL_NUTRIENT_META`. Values live in `src/data/micronutrients.json`
  as `{ "<ingredient id>": { "potassium": mg, "magnesium": mg, "fdc_id": n } }`
  (per 100 g). `attachMicronutrients(ingredients, table)` in
  `src/core/micronutrients.js` copies them onto the ingredient records at boot;
  an ingredient without data has the field undefined. They are shown where a
  total is useful, always with coverage (“from 5 of 6 ingredients”).
  `micronutrientTotals(parts)` takes `[{ ingredient, grams }]` and returns
  `{ potassium: { mg, known, total }, magnesium: { mg, known, total } }`.
  They are never axes, sliders or Score inputs.

### 4.2 Keto rules — `src/core/keto.js` (written; do not change signatures)

```js
KETO_DEFAULTS            // { dailyNetCarbs: 20, perMealNetCarbs: 10, perItemNetCarbs: 5, per100gNetCarbs: 10 }
resolveKetoSettings(saved)            // merge + clamp state.ketoSettings
netCarbsPer100g(item)   netCarbsPerServing(item)   perServing(item, nutrient)   servingScale(item)
energySplit(item)                     // { fat, protein, carbs } shares of energy (0..1) or null
ketoTier(item, settings)              // 'friendly' | 'limit' | 'avoid'  (ingredients, category averages)
KETO_TIER_LABELS
isKetoMeal(agg, settings, categories) // meals; gram recipes on numbers alone, estimates also by category
isLowCarbMeal(agg, settings, categories) // twice the per-meal limit, same refusal of estimates as isKetoMeal
estimateListsHighCarbCategory(agg, categories) // true for an estimate (isEstimate !== false) that lists a
                                      // KETO_HIGH_CARB_CATEGORIES name; its carb figure cannot clear it
KETO_HIGH_CARB_CATEGORIES             // Set; must equal DIETS.keto.excludedCategories (a unit test checks)
RULE_FILTERS, RULE_FILTER_KEYS        // { keto, 'low-carb' } each { key, label, item(), meal(), describe() }
ruleFilterHiddenIds(activeKeys, level, dataset, { settings, categoriesOf })  // Set of ids | null
```

### 4.3 Diets at runtime — `src/core/diet-compatibility.js` (written)

```js
mealCategoryNames(agg, ingredientById)                 // category names of any meal aggregate
computeDiets(agg, { ingredientById, ketoSettings })    // diet keys the aggregate fits, DIETS order
ingredientFailsDiet(rule, ingredient)                  // true when one ingredient rules a meal out of DIETS[key]
describeDiet(diet, ketoSettings)                       // the diet's rule in plain sentences, for hover texts
```

`DIETS` entries (`src/data/schema.js`) may carry, besides `excludedCategories`
and `nutrientMax`: `excludedContains` (restriction tags such as gluten or soy
that rule an ingredient out), `excludedIngredients` (ingredient ids),
`allowedIngredients` (ids kept even when their category is excluded, such as
cassava flour for Paleo), `needsIngredientList: true` (the diet cannot be
judged from categories, so a meal without a listed ingredient never fits),
`tag` (the diet is a nutrient tag, such as `high_protein` → `'high-protein'`)
and `ingredientSummary` (the ingredient rules in words, for `describeDiet`).

The `diet_compatibility` arrays stored in the meal JSON are no longer read by
the app. The Diet filter, diet badges and anything else that asks "is this meal
keto / paleo / …" call `computeDiets` on the aggregate as plotted.

### 4.4 State (all persisted unless marked session-only)

Every key, with its meaning and starting value, is in `src/state-shape.js`;
that file is the authority. The keys this plan added, with their defaults
(readers use a fallback, `state.get('ruleFilters') || []`):

| Key | Shape and default | Meaning |
|---|---|---|
| `ruleFilters` | `[]` of `'keto' \| 'low-carb'` | Active rule filters (section 4.2). An item must satisfy every one. |
| `ketoSettings` | `null` → `KETO_DEFAULTS` | Saved overrides; always read through `resolveKetoSettings`. |
| `ketoView` | `false` | Whether the Keto view is on. |
| `ketoViewSnapshot` | `null` | The view state to restore when the Keto view is switched off. |
| `dayPlan` | `{ entries: [] }` | Entries are `{ id, refType: 'ingredient' \| 'meal', refId, servings }`. `servings` multiplies one serving of the referenced item. A `meal` refId may be a shipped, cookbook or user meal id. |
| `dayTargets` | `null` | `{ net_carbs, protein, calories, fiber, sodium, potassium, magnesium }`, each a number or null. When null, the net-carb target is `ketoSettings.dailyNetCarbs` and the rest are unset. |
| `mealSources` | `{ curated: true, cookbook: true, mine: true, corpus: false }` | Which meal sources are plotted and listed at Meals level. |
| `tableSort` | `null` | Already exists; becomes persisted. |
| `mealDataVersion` | `0` (session-only) | Bumped by `main.js` whenever the set of loaded meal records changes (corpus files arriving). Lists built from meal data re-read on change. |

User meal records gain optional `servings` (number ≥ 1, default 1) and
`yield_grams` (finished weight; default the sum of the ingredient grams).

**Saving** (`src/core/persistence.js`). The saved keys (`PERSISTABLE_KEYS`)
are written to localStorage as one JSON blob under `foodMap.state.v1`, marked
`version: 2`. Version 1 blobs and exports are still read; a page of the older
code that meets version 2 starts from its defaults and finds the meals under
their own key. The meals and the day plan are also written under
`foodMap.userMeals` and `foodMap.dayPlan`, which is how they outlive *Reset
settings* and a blob too large to store. Whatever is read back, from storage,
from a link or from a file, goes through `sanitizeSnapshot`: a value that
fails its check is repaired or dropped, so nothing stored can stop the app
from starting. Unknown dietary restrictions are dropped and named.

The app may be open in several tabs that share one storage. A save writes
only the keys this page changed, on top of what storage holds; meals, day
entries and dietary restrictions are merged entry by entry; the settings in
`COUPLED_SETTINGS` (unit, axes, rule filters, Score weights, the Keto view)
are written together; and a page takes in what another tab saved
(`takeInFromStorage`, on the storage event and when the page is shown again).
A version 1 blob that appears after this page has seen version 2 was written
by a tab still running the older code: only what it adds is taken in, and
this page writes its state back over it.

```js
loadPersisted()   hydratePatch()   sanitizeSnapshot(raw, { unit })
snapshotPersistable(state)   applySnapshot(state, snapshot)   // around the tour and the Keto view
attachAutoSave(state, { unsavedKeys })   // unsavedKeys: what the load re-read and must write back
savePersisted(state, { syncWith })   debouncedSave(state, ms)   pauseAutoSave()   resumeAutoSave()
takeInFromStorage(state)   clearPersisted(state)
exportJson(state)   inspectImport(text, { unit })   importJson(state, text, { mode })   IMPORT_MODES
mergeUserMeals(existing, incoming)
```

**Limits nobody set.** `rebaseUntouchedThresholds(saved, defaults, presets,
previousRests)` in `src/core/filters.js` moves a saved slider side that rests
at or beyond its fixed preset to today's default. `main.js` applies it on
load, on reading a link and after an import, so that a change in the data
never comes back as a filter the user did not set. Known cost: a limit set on
purpose between a preset and today's default is reset (today only iron
between 100 and 124 mg per 100 g).

### 4.5 Meal records and aggregates

**Raw records** (JSON files, user meals):

- *Category-shaped* (every existing shipped record): `ingredient_categories`,
  `example_ingredients`, no quantities.
- *Gram recipe*: `ingredients: [{ ingredientId, grams }]` (grams as eaten, for
  the whole recipe), `servings` (≥ 1), optional `serving_label` ("slice"),
  optional `url`. It still carries `ingredient_categories` and
  `example_ingredients` (derived from its ingredients by the data tools) so
  category filters, colour and ingredient search keep working.
- `source`: `'curated' | 'corpus' | 'corpus-titled' | 'cookbook'`; user meals
  have none (the aggregate gets `'user'`).

**Aggregates** (output of `src/core/aggregations.js`) keep every field they have
today and add:

| Field | Value |
|---|---|
| `isEstimate` | `true` when nutrients come from category averages (category-shaped records, category remixes); `false` for gram recipes and user gram meals. |
| `kind` | `'exact'` for a shipped gram recipe. User meals keep `'ingredient'` / `'category'`. Category-shaped shipped meals have no `kind`, as today. |
| `examplesAreIngredients` | `true` when `examples` holds ingredient names (user gram meals, ingredient-mode remix drafts). |
| `ingredients` | For `'exact'` and `'ingredient'`: the resolved `[{ ingredientId, grams }]`. |
| `servings`, `serving_label`, `url` | Passed through. `serving_grams` = total grams (or `yield_grams`) ÷ servings. |
| `micronutrients` | For `'exact'` and `'ingredient'`: `micronutrientTotals` for ONE serving. |
| `isCurated` | `source === 'curated' \|\| source === 'cookbook'`. |

Function signatures gain one optional trailing argument:

```js
aggregateByCategory(ingredients, groupBy, opts)
aggregateMeals(ingredients, meals, composition, opts)
aggregateAllMeals(ingredients, curatedMeals, userMeals, composition, opts)
aggregateUserMeal(userMeal, ingredients, opts)
// opts.allowedIngredientIds: Set | null — when set, category averages use only
// allowed members (a category with none falls back to all its members).
```

Numbers for category-shaped meals must not change when `opts` is absent.

Also in `aggregations.js`: `COOKING_LIQUID_IDS` (a frozen Set of water, broth
and stock ids). They count in a recipe's weight and nutrients but not in what
the dish is made of (its food group and colour). Category averages
(`aggregateByCategory`) carry `member_categories`: the categories of the foods
averaged, so the keto rules can tell a subcategory or food-group row made of
sugar or flour.

A saved user meal may carry `amounts: 'typical'` (gram weights are typical
servings nobody chose; its aggregate has `isEstimate: true` until a weight is
edited), `serving_grams` (a Categories remix keeps the serving of the pattern
it came from) and `contains` (restriction tags copied from the meal it was
remixed from).

**Swaps** (`src/data/swaps.js`): `SWAPS_BY_INGREDIENT`, `SWAPS_BY_CATEGORY`,
`resolveSwaps(item, ingredientById, { netCarbs })` for foods to eat instead,
and `MEAL_SWAPS_BY_INGREDIENT` with `resolveMealSwaps(item, mealById, { netCarbs })`
for recipes to make instead (`mealById` is a Map of meal aggregates; with
`netCarbs`, only recipes with fewer net carbs per 100 g than `item`).

**Nutrient tags** (`src/data/schema.js`): `NUTRIENT_TAG_SERVING_LIMITS` holds
the per-serving limits of high-protein, high-fiber, high-sodium and iron-rich
(one figure for a single food, one for a meal); an item without a serving of
its own is judged per 100 g, and low-cal is always per 100 g.
`nutrientTagRuleText(tag)` says the rule in one sentence for hover texts.

**Day plan** (`src/core/day-plan.js`): `dayTotals(dayPlan, resolve)` returns
`{ entries, totals, micronutrients, grams, missing, uncertain }`. Each entry
has `carbsUncertain` when it is a meal estimate that lists a high-carb
category (its net carbs may be far too low); `uncertain` counts them.

### 4.6 Restrictions

- `CONTAINS_TAGS` gains `'gelatin'` and `'halal_disputed_animal'` (frog,
  alligator: animals the schools of law disagree on). Halal excludes `pork`,
  `alcohol`, `gelatin`, `halal_disputed_animal`. Each entry of `DIETARY_RESTRICTIONS` gains a `note`: one sentence
  on what it does and does not check.
- `src/core/meal-rules.js` (new, owner M1) exports the meal-level rule:

```js
SOFT_RESTRICTED_INGREDIENT_IDS   // Set: flavouring extracts that do not hide a meal by themselves
mealRestrictionStatus(rawMeal, agg, { excludedTags, ingredientById, ingredientsByCategory })
//   → { hidden: boolean, reasons: string[], soft: [{ ingredientId, tags }] }
```

  A meal is hidden when its own `contains` has an excluded tag, or any of its
  listed ingredients (gram-recipe ingredients, else `example_ingredients`) has
  one and is not soft, or one of its categories is restricted in full.
- With restrictions on, category averages and category-shaped meals are computed
  from allowed ingredients only (section 4.5 `opts`).

### 4.7 Text matching — `src/core/text-match.js` (stub written; W-SEARCH owns)

```js
normalizeText(text)   singularize(word)   tokenize(text)
matchesQuery(text, query)                         // every query word is a word-prefix in text
searchItems(items, query, { getName, getAliases, getExtra, limit, insideWords, nearMisses })
//   → [{ item, score, matched, via, nearMiss? }]
```

`nearMisses` (default true): when nothing matches as typed, names and aliases
that are a near miss in spelling ("brocoli") are returned with `nearMiss: true`
and a low score. A caller shows them as spelling guesses, not as matches.

Used by the header search, the table search box and both add-ingredient pickers.

### 4.8 Boot, errors, debug handles

- `src/boot-error.js`: `showBootError(err)` (boot failed), **`showRuntimeNotice(err)`**
  (error after boot: a dismissible notice that never covers the app),
  **`markBooted()`**, `hideBootOverlay()`, `wireBootResetButton()`.
- After boot, `window.__foodMapBooted === true`. `index.html` has a classic-script
  watchdog that replaces the spinner with a real message and a Reload button if
  that flag is not set in time or the module script fails to load.
- Three.js is served from `src/vendor/`, not a CDN.
- "Clear saved settings" never deletes saved meals without offering a download.
  A data file that cannot be fetched gets a connection message with Reload and
  Download my meals, and no offer to clear settings (they are not the cause).
- **Without WebGL the app still starts.** `createScene(container)` in
  `src/scene/setup.js` throws a `SceneUnavailableError` (`isSceneUnavailable(err)`);
  `main.js` then builds a scene that is never drawn
  (`createScene(container, { draw: false })`), puts a note where the map would
  be, switches to the table and disables the 3D button. Filters, the meal
  builder and the day plan work as usual.
- **The scene is drawn when something changed**: the camera moved, a dot is
  animating, or there was input, a state change or a resize in the last
  second. At rest it is drawn at most twice a second. The loop compares the
  camera's pose itself; `controls.update()` does not report the last small
  steps of damping.
- When the browser refuses to store (full or blocked), the first refused save
  shows a notice that points to Export.
- Debug handles (always present, used by tests): `window.__foodMapState` and
  `window.__foodMap = { state, getDataset(), getIngredients(), getHiddenIds(),
  getMealAggregate(id), getSourceCounts(), getMealRecords(), projectItem(id),
  resetScene(), snapToAxis(), scene, renderer, controls, camera, axes, points(),
  rebaseImportedThresholds(keys), sceneUnavailable }`.

### 4.9 How the UI added by this plan is mounted

| Call (in `main.js`) | Module | Deps passed |
|---|---|---|
| `mountKetoView(document.getElementById('keto-view-slot'), deps)` | `src/ui/keto-view.js` | `{ state, ranges }` |
| `mountMealSources(leftRail.getContentEl(), deps)` — placed before *Filter by diet & cuisine* | `src/ui/meal-sources.js` | `{ state, getSourceCounts }` where `getSourceCounts()` → `{ curated, cookbook, mine, corpus }` |
| `mountDayPlan(leftRail.getContentEl(), deps)` — placed last | `src/ui/day-plan.js` | `{ state, ingredients, getMealAggregate, getMeals }`; `getMeals()` gives the shipped records of the sources switched on |
| `mountDetailPanel(root, deps)` | `src/ui/detail-panel.js` | its earlier deps plus `getMealAggregate` |
| `mountMealBuilder(host, deps)` | `src/ui/meal-builder.js` | `{ state, ingredients }` |
| `mountViewToggle(host, deps)` | `src/ui/view-toggle.js` | `unavailable: { '3d': reason }` greys the 3D button when the scene cannot be drawn |
| `mountConfigMenu(host, deps)` | `src/ui/config-menu.js` | `onImported(keys)`: called with every key an import set |

`getMealAggregate(id)` returns the aggregate of any shipped, cookbook or user
meal whatever the current view level or source filter, or null.

`index.html` provides `<div id="keto-view-slot">` in the header and links the
style sheets of the areas after `components.css`.

### 4.10 Style sheets

`tokens.css`, `layout.css` and `components.css`, then one sheet per area:
`boot.css`, `table.css`, `meals.css`, `detail.css`, `keto.css`, `filters.css`,
`tour.css`. Colours, spacing and type sizes come from the tokens; both themes.
One breakpoint (`--bp-desktop: 1151px`): the phone layout up to 1150 px, with
44 px minimum touch targets; the desktop layout from 1151 px. Under reduced
motion the `--duration-*` tokens are `0ms` and nothing slides.

### 4.11 Data patches

Data changes are JSON patch files in `tools/data-patches/`, applied in file-name
order by `python -X utf8 tools/apply_patches.py`, which records what it applied
in `tools/data-patches/applied.json`, validates the result, and writes
`src/data/*.json` in the files' existing formatting.

```json
{
  "id": "310-restriction-tags",
  "description": "why this patch exists, in a sentence",
  "ingredients": {
    "set":             { "<id>": { "<field>": "<value>" } },
    "add":             [ { "…full ingredient row…": "" } ],
    "remove":          [ "<id>" ],
    "contains_add":    { "<id>": ["pork"] },
    "contains_remove": { "<id>": ["meat"] },
    "aliases_add":     { "<id>": ["courgette"] }
  },
  "meals": {
    "set":          { "<meal id>": { "<field>": "<value>" } },
    "contains_add": { "<meal id>": ["pork"] },
    "remove":       [ "<meal id>" ],
    "recipes":      { "<meal id>": { "ingredients": [ { "ingredientId": "egg-whole", "grams": 100 } ], "servings": 1 } }
  }
}
```

Number ranges of the first patches: 1xx value corrections, 2xx servings and
categories, 3xx restriction tags, 4xx new ingredients, 5xx aliases, 6xx iron
and meal sweeps, 7xx gram recipes for hand-written meals, 8xx potassium and
magnesium, 9xx what the reviews found. A new patch takes a number that sorts
after every patch already applied: one that sorts before an applied patch is
refused, and re-applying a changed patch (`--force-reapply`) applies every
later patch again on top of it. A corrected or new ingredient row carries
`source: { "db": "USDA FDC", "fdc_id": 173707 }` or
`{ "db": "label", "note": "…" }`.

The format has grown since this section was written (`tags_add`,
`contains_remove` on meals, `aliases_remove`, a `micronutrients` section and
more). `tools/data-patches/README.md` holds the full format, the commands
(`--status`, `--check`, `--dry-run`, `--strict`, `--data-dir`) and what the
tool refuses.

`src/data/cookbook-meals.json` is generated by `tools/build_cookbook_pack.py`
from the cookbook HTML, so it can be rebuilt when the book changes.

### 4.12 Tests

```
python -X utf8 tools/run_tests.py unit      # tests/unit/*.test.js  (pure logic, no 3D)
python -X utf8 tools/run_tests.py e2e       # tests/e2e/*.test.js   (the real app in an iframe)
python -X utf8 tools/run_tests.py data      # tests/test_*.py       (pytest)
python -X utf8 tools/run_tests.py all  [--filter text]
```

A JS test file registers tests with `test(name, fn)` from `tests/lib/harness.js`;
files are discovered by name, so adding one needs no registration. e2e tests use
`openApp` / `withApp` from `tests/lib/app-driver.js`. `tests/lib/` is the
harness every test shares.

Test files are named after the area they cover (`pipeline-*`, `aggregation-*`,
`detail-*`, `meals-*`, `scene-*`, `search-*`, `state-*`, `thresholds-*`,
`tour-*`, `boot-*`, `filter-panels*`, `table-view`). `tests/expected-tags.json`
lists restriction tags that named rows must carry; the data suite fails when
one is missing. A `--filter` that selects no test file fails the run. Only one
headless browser runs at a time on the machine (`tools/browser_slot.py`), on a
quarter of the cores and at normal priority.

---

## 5. Work

### 5.1 Foundation (done before the parallel work)

- Test runner and harness (`tools/run_tests.py`, `tests/lib/`, `tests/unit.html`, `tests/e2e.html`).
- Crash fix: the category and food-group lookup maps were declared inside a `try` block and used outside it.
- `net_carbs`, `src/core/keto.js`, `src/core/diet-compatibility.js`, stubs for the new modules.

### 5.2 Code workstreams

The ids are the workstreams of the first build, and the file names are those
of that time: the style sheets of the areas were `ws-*.css` then, and test
files carried the id of their workstream.

| Id | Owns | Does |
|---|---|---|
| **M1** | `src/main.js`, `src/core/filters.js`, `src/core/restrictions.js`, `src/core/inactive-reasons.js`, `src/core/meal-rules.js` | **Filter pipeline:** thresholds no longer applied twice at Categories/Meals level; tag filter at Meals level uses the meal's own tags and ingredients; excluding a category or unchecking an ingredient hides the meals that contain it; restrictions judge a meal by its own ingredients (4.6) and recompute averages from allowed foods; Diet filter uses `computeDiets`; rule filters (4.2); URL hash applies ranges as written, except a side resting at a slider default of the day the link was made, which moves to today's default, and carries the unit; one function computes the hidden set for both the 3D view and the table. **Wiring:** load `cookbook-meals.json` and `micronutrients.json`; corpus meal files load only when that source is switched on; `mealSources`; `getMealAggregate`; runtime errors go to `showRuntimeNotice`; mount the new UI (4.9); legend and axes panels start closed on a phone; tour reset uses the slider defaults. |
| **W-AGG** | `src/core/aggregations.js` | Everything in 4.5. |
| **W-SCORE** | `src/core/scoring.js`, `src/ui/table-view.js`, `ws-table.css` | Score mode scores only sliders the user moved, with one-sided ranges read as "lower is better" / "higher is better"; table sorts by the value it displays; sort order is kept; Score column takes each nutrient's direction from the user's "Best when" setting, respects the unit, and treats a missing weight the same everywhere; estimate marker and source on meal rows; rows reachable by keyboard; table search uses `matchesQuery`. |
| **W-SEARCH** | `src/core/text-match.js`, `src/ui/search.js` | Real matcher (plurals, accents, word order, aliases, ranking before any cap); header search uses it. |
| **W-MEALS** | `src/ui/meal-builder.js`, `src/core/day-plan.js`, `src/ui/day-plan.js`, `src/core/micronutrients.js`, `ws-meals.css` | Meal builder: typed gram amounts, new ingredients start at their serving size, servings, per-serving totals for calories, net carbs, fat and protein with share of energy, alias-aware picker that marks restricted foods, no re-render while a slider is dragged, escaped output. Day plan: add foods and meals, running totals against targets, net carbs left. |
| **W-DETAIL** | `src/ui/detail-panel.js`, `src/data/swaps.js`, `ws-detail.css` | Net carbs and share of energy; keto tier and diet badges; "estimate" or "recipe" label; recipe link; Remix save without `window.prompt` and without the Categories-mode crash; copy a recipe to *Your meals*; restricted ingredients marked; extract note; *Add to today*; optional nutrients; lower-carb swap suggestions. |
| **W-SCENE** | `src/scene/*.js` | Dots stay clickable after an axis or unit change (bounding sphere); touch picks the nearest dot within reach; meal-ring code tolerates meals without an ingredient list; portrait framing; buffers released on rebuild. |
| **W-BOOT** | `index.html`, `src/boot-error.js`, `src/state.js`, `src/util/*.js`, `src/vendor/`, `dev_server.py`, `ws-boot.css` | Everything in 4.8; one failing subscriber no longer stops the others; threaded dev server that can also serve the cookbook next door. |
| **W-STATE** | `src/state-shape.js`, `src/core/persistence.js`, `src/ui/config-menu.js` | New state keys (4.4); imported and stored state is checked field by field; import can merge meals instead of replacing them; menu wording says what Reset and Export cover; link to the cookbook. |
| **W-FILTERUI** | `src/ui/restrictions.js`, `diet-cuisine-filter.js`, `tag-filter.js`, `category-filter.js`, `food-group-filter.js`, `ingredient-filter.js`, `active-filters.js`, `unit-toggle.js`, `view-toggle.js`, `view-controls.js`, `meal-sources.js`, `ws-filters.css` | Restriction notes (4.6); keto per-meal limit beside the Keto diet box; *Meal sources* control; chips for rule filters and sources; tooltips that match behaviour; pressed state exposed to assistive technology. |
| **W-THRESH** | `src/ui/nutrient-thresholds.js`, `src/ui/keto-view.js`, `src/ui/axis-picker.js`, `src/ui/axis-controls.js`, `ws-keto.css` | Presets with separate per-100 g and per-serving numbers; Keto and Low-carb presets switch on the rule filters; unit switch no longer moves a threshold; axis picker names the active unit and keeps a window per unit; *Keto view* button (per serving, net carbs / fat / protein axes, keto filter, keto Score weights; second press restores the previous view) and *Keto settings*. |
| **W-TOUR** | `src/ui/tutorial.js`, `src/ui/legend.js`, `src/ui/shortcuts.js`, `ws-tour.css` | Tour restores the user's setup when it ends; text matches behaviour and says what the app is for; mentions the Keto view and meal sources. |

### 5.3 Data workstreams (patch files only, see 4.11)

| Id | Does |
|---|---|
| **T-DATA** | `tools/apply_patches.py`, `tools/validate.py`, `tools/recipe_check.py`, `tools/publish.py`, `tests/test_data.py`, `tools/data-patches/README.md`. |
| **D1** | Correct the rows found to hold values for the wrong state, species or record (tuna, canned coconut milk, fresh turmeric, three herbs, seaweeds, ricotta, cheddar, and the rest of the list), each from a USDA FoodData Central record with its id. |
| **D2** | Serving sizes that give absurd per-serving figures (cooked grains with dry servings, spirits, beer, bouillon cubes, milk powders, aromatics). Categories: `Sugar substitutes`, `Nut & seed flours`, `Concentrated & flavoured milks`, avocado out of *Temperate fruits*; owns the category tables in `schema.js` and the category set in `keto.js`. |
| **D3** | Restriction tags: lard, fish no longer tagged `meat`, the allergen gaps and false positives, `gelatin`; `contains` on the meals that state pork or alcohol. |
| **D4** | New ingredients: halal substitutes, missing keto pantry items, foods the gram recipes need (each with a source). |
| **D5** | Aliases for common synonyms and regional names. |
| **D6** | `tools/build_cookbook_pack.py`, the cookbook's missing ingredients, and `src/data/cookbook-meals.json`, checked against the numbers printed in the book. |
| **D7** | Gram recipes for the 607 hand-written meals (eight batches), then an independent review. |
| **D8** | Potassium and magnesium for the foods that matter most on keto, each from a USDA record. |
| **D9** | Iron placeholder cleanup; duplicate meals collapsed; categories that contradict a dish's own description; flavoured salts that stand in for plain salt. |
| **Second round** (patches 930 to 978) | Values corrected from cited records (930); 37 new ingredient rows (940); recipes that had used a stand-in ingredient (950); more names for search (960); tag fixes (970); and 108 recipes brought to "the dish alone" (975 to 978). |
| **After the review** (patches 980 and later) | Restriction tags on ingredient rows (980) and on corpus patterns (985) that the review found missing or wrong, with 25 corrected rows, serving sizes and food-group moves; frog, alligator and land snails under Halal (986, 987); the gaps an independent check of those patches found (987). |

### 5.4 Integration, review, documentation

- Apply all patches, run every suite, fix until green.
- Independent review of the whole change by dimension (correctness, regressions, data, accessibility), each finding re-checked before it is fixed.
- Live check of the main flows in a browser.
- `README.md`, `CLAUDE.md`, `KNOWN-ISSUES.md`, `NOTICE`, `HAND-TEST.md`; this file's sections 8 and 9.

### 5.5 The review and what came of it

- Seventeen reviewers each took one aspect of the whole change: the filters,
  the keto numbers, meals and the day plan, saved state and import, security,
  the restriction tags of foods and of meals, the data of foods and of meals,
  layout, accessibility, the scene and its speed, code quality, tests and
  tools, completeness against this plan, regressions against the version
  before it, and whole journeys through the app. They reported 112 findings
  of medium severity or above.
- 109 items (those findings, with the leftovers known from the build) went to
  seven owners of code and two authors of data, one owner per file. Eight
  findings were set aside; `KNOWN-ISSUES.md` lists them.
- An integration step carried out what crossed the borders between owners and
  gave the files that were named after workstreams the names of their areas.
- The 21 must-fix items were each checked by someone who had not written the
  fix: the change read against the code before it, the reported case and two
  variations tried in the running app, and the fix taken out to see its test
  fail. What those checks found was repaired, with a test for each repair.

## 6. Order

1. Foundation (5.1).
2. All code workstreams and all data workstreams in parallel (files do not overlap).
3. Integration and stabilisation.
4. Review, live check, documentation.

## 7. Not in this plan, or waiting on you

- **Committing and publishing.** Nothing of this work is committed. `tools/publish.py`
  mirrors the app into `docs/Other/Food Map`; it is not run until you have
  tested, so the published copy is still the version before this plan.
- **Your rulings.** Where the right answer is a matter of how you eat or what
  you hold permitted, a choice was made on the cautious side and listed for you
  in `KNOWN-ISSUES.md` ("Yours to rule on"), each with how to undo it.
- **Deleting leftovers.** 30 MB under `unused/` (backups, audit dumps, one-shot scripts) is tracked in git. Nothing is deleted without your say.
- **The cookbook file** is not edited (a link back to the Food Map would go in its top bar).
- **A dated food log** (history across days) — the day plan covers one day.
- **A shopping list.**
- **Keyboard and screen-reader gaps** that the review found and this round did not take on (`KNOWN-ISSUES.md`).

## 8. Status

_As of 13 November 2026._

| Step | State |
|---|---|
| Foundation | Done: test runner, crash fix, net carbs, keto rules, diet rules |
| Code workstreams | Done, all twelve, and wired into `src/main.js`: the Keto view button, the Today section and Meal sources are in the app |
| Data | Done: 39 patches applied. 1,450 ingredients, 607 hand-written meals (every one a gram recipe), 92 cookbook recipes, 2,882 corpus patterns, potassium and magnesium for 644 foods |
| Review | Done: seventeen reviewers, 112 findings of medium severity or above (5.5) |
| Fixes from the review | Done: 109 items, integration, an independent check of the 21 must-fix items, and a repair of what those checks found, each with a test. Eight findings were set aside (`KNOWN-ISSUES.md` section 1) |
| Tests | Data 117 passed and 2 skipped (by design), unit 399 of 399, end-to-end 266 of 266 |
| Hand-test list | `HAND-TEST.md`: 243 points, each checked against the finished app before it was written down |
| Live check | Part A of that list walked in a real browser window on the laptop's own graphics card, at desktop and phone widths: all 16 points as written |
| Documentation | `README.md`, `CLAUDE.md`, `KNOWN-ISSUES.md`, `NOTICE`, `HAND-TEST.md` and this file |
| Yours | Testing by hand; the rulings in `KNOWN-ISSUES.md` section 5; committing; publishing |

## 9. What to test by hand

The list is `HAND-TEST.md`.

- **Part A** (about 20 minutes): one walk through loading, the map, the levels,
  a filter, Halal, the Keto view, a recipe with its numbers, Today, building a
  meal, the table, search, export and import, and the phone layout. If it
  passes, the app basically works.
- **Part B** (by area, B1 to B21): everything else. The areas stand alone and
  can be done on different days. The ones that matter most for daily keto use
  are B3 (dietary restrictions), B6 (the Keto view), B7 to B9 (meals, your own
  meals, Today) and B10 (the panel on the right): about three hours together.
- **Part C** (about an hour): judgement calls only you can make, such as
  serving sizes, the keto limits, what Halal hides, and how a plate with a
  side is counted.

How the list was made. A first draft came from the notes of the people who
built each part. After the review fixes, nine people each took some areas,
checked every point against the finished app (figures and lists by running the
app itself, wording by reading it in the source), corrected what had changed
and added points for what was new. What they found broken on the way was fixed
or went into `KNOWN-ISSUES.md`.

What the list cannot replace is in `KNOWN-ISSUES.md` section 4: nothing was
tried on a real phone, with a screen reader, or on your own saved settings.
