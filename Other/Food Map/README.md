# Food Map

A map of food. Every ingredient and every meal is a dot in a 3D space whose
three axes are nutrients you choose, so you can see at a glance what is high in
protein, low in carbs, or both. Around the map there are filters, nutrient
limits, a table, a meal builder and a plan for today.

It is a general nutrient explorer. On top of that it has a Keto view: net carbs
on every surface, a rule for what counts as keto, and a day total against a
carb limit.

For any food, serving or meal, the app shows the numbers and says whether it
fits the way you eat.

It is a static page: plain JavaScript modules and Three.js, no framework, no
build step, nothing to install. It keeps your settings and meals in the
browser. Nothing is sent anywhere.

## What you can do with it

- **Look.** Pick the three axes, switch between per 100 g and per serving, move
  between ingredients, categories and meals. Dots are coloured by food group.
- **Narrow down.** Filter by category, food group, tag, diet and cuisine. Set a
  dietary restriction (halal, kosher, vegetarian, the common allergies). Put a
  limit on any nutrient, or use a preset.
- **Rank.** Score mode ranks what is left by the nutrients you care about.
- **Keto view.** One button: per serving, net carbs against fat and protein, the
  keto rule on. *Keto settings* holds the limits (20 g net carbs a day to start
  with). A second press puts your previous view back.
- **Meals.** Four sources, each with its own switch:
  hand-written meals with gram recipes (607), the recipes of the keto cookbook
  next door (92), meals you build yourself, and 2,882 patterns derived from a
  recipe corpus. The corpus patterns are estimates from category averages; they
  are off by default and labelled wherever they show.
- **Today.** Add foods and meals with a number of servings and see the day's
  totals against your targets, with net carbs left.
- **Find.** Search by name or by another name a food goes by ("courgette" finds
  zucchini). The table view sorts and searches the same set as the map.
- **Keep.** Export your settings and meals to a file and import them again.

## Running it

It needs a static HTTP server, because browsers do not load modules from a
plain file.

```sh
python dev_server.py                 # http://localhost:8000, opens the browser
python dev_server.py --port 8080
python dev_server.py --no-browser
python dev_server.py --host 0.0.0.0  # reachable from a phone on the same network
```

`dev_server.py` sends no-cache headers, so an edit shows on a normal reload.
When the cookbook file sits next to this folder, it serves both the way the
published site does, so the link from the app to the cookbook works locally.

Any other static server works too (`python -m http.server 8000`).

The 3D map needs WebGL. A browser without it still gets the table, the
filters, the meal builder and the day plan.

## Tests

```sh
python -X utf8 tools/run_tests.py all             # data, then unit, then end-to-end
python -X utf8 tools/run_tests.py unit            # pure logic
python -X utf8 tools/run_tests.py e2e             # the real app, driven in an iframe
python -X utf8 tools/run_tests.py data            # the data files and the tools (pytest)
python -X utf8 tools/run_tests.py e2e --filter keto --timeout 900
```

There is no Node.js here. The JavaScript suites run in a headless Edge or
Chrome that the runner starts and stops. Things worth knowing:

- Only one headless browser runs at a time on the machine. A second run waits
  for its turn and says so.
- The browser draws the 3D scene on the processor, so the runner keeps it on
  a quarter of the cores, the frugal kind where the processor has two kinds,
  and at normal priority (it asks for more; below normal it stalls beside any
  program that keeps those cores busy). A run that is cut off takes its
  browser with it.
- On a machine with nothing else to do, `FOODMAP_BROWSER_CORES=0` lifts the
  limit on cores and the suites finish sooner.
- `FOODMAP_TEST_BROWSER` names a browser executable when none is found.

## The data

| File in `src/data/` | Holds |
|---|---|
| `ingredients.json` | 1,450 ingredients in 12 food groups and 71 categories. Values are per 100 g. |
| `meals.json` | 607 hand-written meals, each a recipe in grams for one serving of the dish. |
| `cookbook-meals.json` | 92 recipes generated from the keto cookbook. |
| `compositional-meals.json`, `corpus-titled-meals.json` | 2,882 corpus patterns (loaded only when that source is switched on). |
| `micronutrients.json` | Potassium and magnesium for 644 ingredients. |
| `schema.js` | The nutrient list, serving sizes, diet rules and validators. |

- **Net carbs** are worked out when the app loads: carbs minus fiber minus the
  sweeteners that do not count (erythritol, allulose). They are never stored.
- **A recipe is the dish alone.** Bread, rice, potatoes or noodles served beside
  a dish are not in its numbers, and the meal's notes say so. A starch that is
  cooked into the dish, wraps it, or is in its name stays.
- **Sources.** Rows that were corrected or added carry their source (a USDA
  FoodData Central record, another national table, or a product label). `NOTICE`
  lists them, and says which rows have no citation.
- **Changing data.** Nobody edits the JSON by hand. A change is a patch file in
  `tools/data-patches/`, applied by `tools/apply_patches.py`. The format is in
  `tools/data-patches/README.md`.

```sh
python -X utf8 tools/apply_patches.py --status     # applied, pending, changed
python -X utf8 tools/validate.py                   # errors, then warnings by kind
python -X utf8 tools/recipe_check.py --flagged     # recipes with unlikely servings
python -X utf8 tools/build_cookbook_pack.py --check   # is the cookbook pack up to date?
```

## A caution

The numbers and the dietary filters are an aid, not a guarantee. A product on a
shelf can differ from the row that stands for it, and a tag can be missing. For
an allergy, a religious rule or a medical diet, read the label of the thing in
your hand. The Halal filter hides pork, alcohol, gelatin of unstated origin,
and the few animals the schools of law differ on (frog, alligator, land
snails); it does not know how an animal was slaughtered or what is certified.
Where a tag was in doubt the food is hidden, and its note says why.

## Where things are

```
index.html            the page
dev_server.py         local server
src/main.js           start-up, data loading, the filter pipeline, wiring
src/state.js          the one observable state; src/state-shape.js lists every key
src/core/             logic without a screen: totals, keto, diets, restrictions, search, day plan
src/data/             the data files and schema.js
src/scene/            the 3D scene
src/ui/               one module per panel or control
src/styles/           style sheets
src/vendor/           Three.js
tests/                unit and end-to-end tests (JavaScript), data tests (Python)
tools/                test runner, data patches, validator, cookbook pack, publish
unused/               history; not part of the app
```

- `CLAUDE.md`: conventions for anyone (or any assistant) changing the code.
- `DEVELOPMENT-PLAN.md`: what was built and why, and what modules promise one
  another.
- `HAND-TEST.md`: what to test by hand in a browser, a fifteen-minute walk
  first and then area by area.
- `KNOWN-ISSUES.md`: what is known to be wrong or left open, and the choices
  that are the owner's to rule on.
- `NOTICE`: licences and data sources.

## Publishing

The public copy lives in the repository's `docs/Other/Food Map`, which GitHub
Pages serves. `tools/publish.py` mirrors `index.html` and `src/` into it and
prints the git commands; it never runs git itself.

```sh
python -X utf8 tools/publish.py --check     # does the published copy match? changes nothing
python -X utf8 tools/publish.py --dry-run   # what a mirror would copy and delete
python -X utf8 tools/publish.py             # mirror
```
