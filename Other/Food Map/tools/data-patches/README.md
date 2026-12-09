# Data patches

Every change to `src/data/*.json` is a patch file in this folder. The JSON files
are not edited by hand. `tools/apply_patches.py` applies the patches in
file-name order, checks the result, writes the data files in the formatting
they already have, and records what it applied in `applied.json`.

## Commands

```sh
python -X utf8 tools/apply_patches.py --status      # which patches are applied, pending or changed
python -X utf8 tools/apply_patches.py --check       # validate every patch; writes nothing
python -X utf8 tools/apply_patches.py --check 310-restriction-tags.json path/to/draft.json
python -X utf8 tools/apply_patches.py --dry-run     # show what applying would change; writes nothing
python -X utf8 tools/apply_patches.py               # apply every pending patch
python -X utf8 tools/apply_patches.py 110-values.json   # apply only the named pending patches
python -X utf8 tools/apply_patches.py --skip 720-recipes-b.json   # apply all pending but this one
python -X utf8 tools/apply_patches.py --strict      # apply only if the result validates with no error at all

python -X utf8 tools/validate.py                    # validate the dataset as it is now
python -X utf8 tools/recipe_check.py --flagged      # per-serving figures of the gram recipes
python -X utf8 tools/recipe_check.py 710-recipes-a.json   # ...of the recipes in a patch, before it is applied
```

Add `--verbose` to list every change, note and warning. `--data-dir DIR` runs
against a copy of the JSON files (the ledger is then `DIR/applied.json`), which
is how to try something without touching the real data.

To rehearse everything on a copy, tests included (PowerShell; in a POSIX shell
put `FOODMAP_DATA_DIR=...` in front of the last command instead):

```powershell
$copy = "$env:TEMP\foodmap-data"
Remove-Item $copy -Recurse -ErrorAction SilentlyContinue
Copy-Item src\data -Destination $copy -Recurse
python -X utf8 tools/apply_patches.py --data-dir $copy
python -X utf8 tools/validate.py --data-dir $copy
$env:FOODMAP_DATA_DIR = $copy; python -X utf8 -m pytest -q -rs tests/test_data.py; Remove-Item Env:FOODMAP_DATA_DIR
```

## File names

`<three digits>-<short-name>.json`, and the `"id"` inside is the file name
without `.json`. The number decides the order. The first patches took their
number from the kind of change they made, by the ranges below; a new patch
takes a number that sorts after every patch already applied (see "The ledger"):

| Range | Kind of change |
|---|---|
| 1xx | value corrections |
| 2xx | servings and categories |
| 3xx | restriction tags |
| 4xx | new ingredients |
| 5xx | aliases |
| 6xx | iron and meal sweeps |
| 7xx | gram recipes for hand-written meals |
| 8xx | micronutrients (potassium, magnesium) |
| 9xx | fixes found during integration |

## Format

```json
{
  "id": "310-restriction-tags",
  "description": "why this patch exists, in a sentence",
  "ingredients": {
    "set":             { "<id>": { "<field>": "<value>" } },
    "add":             [ { "id": "...", "name": "...", "…": "the full row" } ],
    "remove":          [ "<id>" ],
    "contains_add":    { "<id>": ["pork"] },
    "contains_remove": { "<id>": ["meat"] },
    "tags_add":        { "<id>": ["snack"] },
    "tags_remove":     { "<id>": ["snack"] },
    "aliases_add":     { "<id>": ["courgette"] },
    "aliases_remove":  { "<id>": ["courgette"] }
  },
  "meals": {
    "set":             { "<meal id>": { "<field>": "<value>" } },
    "remove":          [ "<meal id>" ],
    "contains_add":    { "<meal id>": ["pork"] },
    "contains_remove": { "<meal id>": ["pork"] },
    "tags_add":        { "<meal id>": ["dinner"] },
    "tags_remove":     { "<meal id>": ["dinner"] },
    "recipes":         { "<meal id>": { "ingredients": [ { "ingredientId": "egg-whole", "grams": 100 } ], "servings": 1 } }
  },
  "micronutrients": {
    "<ingredient id>": { "potassium": 485, "magnesium": 29, "fdc_id": 171705 }
  }
}
```

Every section and every operation is optional. Inside one patch the order is:
ingredients (remove, add, set, then the tag and alias edits), meals (remove,
set, tag edits, recipes), micronutrients. So a recipe may use an ingredient the
same patch adds.

What each operation means:

- **set** writes the fields given and leaves the rest of the row alone. A value
  of `null` removes an optional field (`"form": null`). An id cannot be changed.
- **add** (ingredients only) appends a full row whose id does not exist yet. The
  row needs every field the existing rows have (id, name, category,
  subcategory, food_group, contains, group_weights, examples, the nine
  nutrients per 100 g, notes, tags, serving_grams) and a `source`:
  `{ "db": "USDA FDC", "fdc_id": 173707 }` or `{ "db": "label", "note": "…" }`.
  Optional: `aliases`, `form`, `non_impact_carbs`.
- **remove** deletes a row. It is refused if a meal still lists the ingredient.
- **contains_add / contains_remove, tags_add / tags_remove, aliases_add /
  aliases_remove** add or remove single values. Adding one that is there, or
  removing one that is not, does nothing. An alias is matched without regard to
  case.
- **recipes** gives a meal real gram quantities: `ingredients` (ingredient id
  and grams as eaten, for the whole recipe) and `servings` (at least 1);
  optionally `serving_label` ("slice"), `url`, and `yield_grams` (the finished
  weight, only when it differs from the sum of the ingredients: a loaf loses
  water in the oven). The entry is the whole recipe: giving a meal a new recipe
  drops a label, link or yield the new entry does not state. The tool then
  works out, and keeps up to date on every later run:
  `example_ingredients` (the ingredient ids in order, each once),
  `ingredient_categories` (their categories in order of first use) and
  `serving_grams` (`yield_grams`, else the total grams, ÷ servings, rounded
  half up).
- **micronutrients** sets rows of `src/data/micronutrients.json`. The longer
  form `{ "set": { … }, "remove": [ "<ingredient id>" ] }` also works.

Meal ids are looked up across `meals.json`, `compositional-meals.json` and
`corpus-titled-meals.json`. `cookbook-meals.json` is generated by
`tools/build_cookbook_pack.py` and is not patched. Meals cannot be added by a
patch.

`tags_*`, `contains_remove` for meals, `aliases_remove`, `null` in `set`,
`serving_label` / `url` / `yield_grams` in a recipe and the `micronutrients`
section are additions to the format in the development plan (section 4.11);
everything in the plan works as written there.

## What the tool checks

A patch is refused, and nothing at all is written, when:

- the file name or `"id"` is wrong, the JSON does not parse, or a key appears
  twice inside one object;
- it names an operation or a top-level key the tool does not know (a typo such
  as `"ingredient"` would otherwise do nothing, silently);
- an id it refers to does not exist at that point, or an id it adds already does;
- a recipe has an unknown ingredient, a gram amount that is not above 0, no
  `servings`, or a key other than the five above;
- a new ingredient has no `source`;
- the dataset the patches produce has a validation error that was not there
  before (`tools/validate.py`: required fields and types, vocabularies, one-hot
  `group_weights`, every category has a serving size in `schema.js`, every
  ingredient a meal lists exists, …).

`--check` lists every problem it finds, not the first. When it is given file
names it first applies, in memory, the pending patches that sort before them,
so an id added by an earlier patch counts as existing. Warnings (for example
nutrient values changed on a row that has no `source`, or one patch overriding
another) do not stop a patch. New validation warnings the patches cause are
listed with the patch that touched the record, which is how to see the meals an
ingredient leaves behind when it moves to another category.

An error that was in the data before the run does not stop it: the patch that
fixes it could not be applied otherwise. The last line of a run says how many
errors remain (`dataset check: 2 errors (2 were there before)`). With
`--strict` a run is refused unless the dataset it leaves has no error at all.

`src/data/cookbook-meals.json` is never written by this tool. If a patch moves
an ingredient to another category, the cookbook recipes that use it keep the
old category until the pack is built again; the run goes through, says so and
names the recipes, and `tools/validate.py` reports them as errors until
`tools/build_cookbook_pack.py` has been run. Removing an ingredient the pack
uses is refused.

## The ledger

`applied.json` lists the patches that have been applied, oldest first, each with
a hash of what the patch does (its `description` is left out of the hash, so it
can be reworded). A patch in the ledger is skipped. If its content changes after
it was applied, the tool stops with an error: put the new change in a new patch,
or run with `--force-reapply`, which applies the changed patch again on top of
the current data and then every applied patch that sorts after it, so that what
the later patches set stays on top (in such a run an added row replaces the
existing one, removing something already gone is not an error, and a change to
a record that a later patch removes is skipped). What the earlier version did
and the new one no longer does is not undone. Deleting `applied.json` and
applying everything with `--force-reapply` goes through the whole folder in
file-name order; on data that already holds every patch it changes nothing.

Patches are applied in file-name order, and the data must not depend on when
each one was applied. A pending patch whose name sorts before a patch already in
the ledger is therefore refused: give it a number that sorts after the last
applied patch, whatever kind of change it makes.

`applied.json` is written by the tool and not edited by hand. The one time to
touch it: if the data files are put back to an earlier state (restored from
git), the ledger no longer describes them, and `tests/test_data.py` says so.
Delete `applied.json` then, and every patch is pending again. If some of the
patches are still in the data, apply with `--force-reapply`: patches say what
the data should hold, so applying one twice changes nothing, and in such a run
a row that is already there is replaced instead of reported as a duplicate.

There is no undo. To take a change back, write a new patch (9xx) that sets the
old values. `--skip <patch>` leaves a patch out of a run without removing the
file, which is the way to apply the rest while one patch is being fixed. Once
any patch is in the ledger, `tests/test_data.py` expects every patch file in
this folder to be applied, so a patch that is held back shows there as a
failure until it is applied or taken out of the folder.

## Formatting of the data files

The tool writes each file the way it found it, so a diff shows only what a
patch changed: 2-space indent everywhere; `meals.json` with LF line endings;
the two corpus files with CRLF; `ingredients.json` with LF, **no** newline after
the closing bracket, and non-ASCII letters written as `\uXXXX` escapes (the
other files hold them as plain UTF-8). A file that no patch touches is not
rewritten. `--rewrite` writes every file back through the formatter, which is a
no-op on files that are already in form.

A field a patch adds to an ingredient row goes where the rows usually have it
(`form` after `notes`; `aliases`, `non_impact_carbs`, `source` at the end, in
that order), so the file reads the same whatever order the patches came in. A
new row is written in that order too, whatever order the patch lists its fields.

## Validation warnings

`tools/validate.py` also prints warnings, grouped by kind with counts. They do
not fail anything; they are for a person to look at: stored energy that does not
fit the macronutrients, fibre or sugar above carbohydrate, cooked grains listed
with a dry-weight serving, a meal that lists an example ingredient whose
category is not among the meal's categories (its numbers leave that ingredient
out), the same meal name twice in one file, and meals or ingredients whose name
or notes use a pork, alcohol or gelatin word without carrying the tag or listing
a tagged ingredient. The word lists, and the contexts in which a word is not
counted ("turkey bacon", "wine vinegar", "root beer", an ingredient named as a
halal or alcohol-free stand-in), are printed by:

```sh
python -X utf8 tools/validate.py --word-lists
```
