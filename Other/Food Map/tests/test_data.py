"""Data checks: the dataset validates, the patch ledger is truthful, and the
corrections the patches are meant to make are really in the data.

    python -X utf8 tools/run_tests.py data
    python -X utf8 -m pytest -q -rs tests/test_data.py

Three kinds of test live here.

* Always on: the validator finds no errors, the data files are in the formatting
  the patch tool writes, the ledger agrees with the patch files and with the data.
* On once a kind of patch has been applied: a test about restriction tags is
  skipped until a 3xx patch is in the ledger, and so on. The skip message says
  what it is waiting for. After that the test must pass, so a patch that forgets
  the thing it was for is caught.
* A self-test of the patch tool on a throwaway copy of the data.

Nothing here hard-codes a count; expected values are worked out from the data.

To rehearse an integration without touching src/data, apply the patches to a
copy and point the tests at it:

    python -X utf8 tools/apply_patches.py --data-dir COPY
    FOODMAP_DATA_DIR=COPY python -X utf8 -m pytest -q -rs tests/test_data.py

(FOODMAP_PATCH_DIR and FOODMAP_LEDGER can be set the same way; the ledger of a
copy is COPY/applied.json.)
"""

from __future__ import annotations

import copy
import json
import os
import re
import subprocess
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))

import apply_patches as AP  # noqa: E402
import validate as V  # noqa: E402

DATA_DIR = os.environ.get("FOODMAP_DATA_DIR") or V.DATA_DIR
PATCH_DIR = os.environ.get("FOODMAP_PATCH_DIR") or AP.PATCH_DIR
LEDGER = os.environ.get("FOODMAP_LEDGER") or os.path.join(
    DATA_DIR if os.environ.get("FOODMAP_DATA_DIR") else PATCH_DIR, AP.LEDGER_NAME)

# Meals whose own name or description states pork, or wine, sherry or mirin, as an
# ingredient with no alternative offered (each record's text was read, not
# matched by a word list). None was hidden by the Halal restriction when the
# only thing judged was the meal's own `contains` list.
STATES_PORK = """
cobb-salad club-sandwich crepes-savory paella raclette-platter stuffed-cabbage swedish-meatballs souvlaki-plate
mapo-tofu dim-sum-platter xiao-long-bao wonton-soup lions-head-meatball yuxiang-eggplant dan-dan-noodles ramen-shoyu
ramen-miso okonomiyaki kimchi-jjigae korean-bbq banh-mi bun-bo-hue bun-cha com-tam sinigang lumpia tacos-al-pastor
tacos-carnitas pozole-rojo mofongo brunch-platter bunless-bacon-cheeseburger pork-rind-chicken-tenders
corpus-loaded-broccoli-salad corpus-loaded-broccoli-salad-2 corpus-titled-chicken-gumbo corpus-titled-rice-dressing
corpus-titled-sour-cream-potato-salad
""".split()
STATES_ALCOHOL = """
shrimp-pasta donburi-gyudon sukiyaki nikujaga corpus-titled-chicken-divan corpus-titled-chicken-divine
corpus-titled-chicken-tetrazzini corpus-titled-chicken-a-la-king corpus-titled-chicken-ala-king
corpus-titled-chicken-delight corpus-titled-teriyaki-chicken corpus-titled-chicken-teriyaki
corpus-titled-teriyaki-chicken-wings corpus-titled-seafood-pasta
""".split()

SPIRIT_SUBCATEGORIES = ("Whisky", "Rum", "Vodka", "Gin", "Tequila", "Brandy")

_ABSENT = object()
_DERIVED = ("example_ingredients", "ingredient_categories", "serving_grams")


# --------------------------------------------------------------------------- #
# Fixtures and helpers
# --------------------------------------------------------------------------- #

@pytest.fixture(scope="module")
def vocab():
    return V.load_vocab()


@pytest.fixture(scope="module")
def dataset():
    return V.load_dataset(DATA_DIR)


@pytest.fixture(scope="module")
def report(dataset, vocab):
    return V.validate_dataset(dataset, vocab)


@pytest.fixture(scope="module")
def ingredients(dataset):
    return dataset.ingredient_index()


@pytest.fixture(scope="module")
def meals(dataset):
    """Every meal record by id, as (file name, row)."""
    return {row["id"]: (name, row) for name, row in dataset.meal_rows()
            if isinstance(row, dict) and isinstance(row.get("id"), str)}


@pytest.fixture(scope="module")
def patches():
    return [AP.load_patch(path) for path in AP.list_patch_files(PATCH_DIR)]


@pytest.fixture(scope="module")
def ledger():
    return AP.read_ledger(LEDGER)


@pytest.fixture(scope="module")
def applied(patches, ledger):
    """The applied patches in file-name order, the order the data must reflect whenever each was applied, as
    (id, body); and the hundreds they cover."""
    by_id = {patch.id: patch for patch in patches}
    bodies = [(by_id[entry["id"]].id, by_id[entry["id"]].body)
              for entry in sorted(ledger, key=lambda e: by_id[e["id"]].name if e["id"] in by_id else e["id"])
              if entry["id"] in by_id and isinstance(by_id[entry["id"]].body, dict)]
    hundreds = {int(patch_id[:3]) // 100 for patch_id, _ in bodies if patch_id[:3].isdigit()}
    return {"bodies": bodies, "hundreds": hundreds}


def need(applied, hundred):
    """Skip the calling test until a patch of this kind has been applied."""
    if hundred not in applied["hundreds"]:
        pytest.skip(f"waiting for a {hundred}xx patch ({AP.NUMBER_RANGES[hundred]}) to be applied")


def need_patch_that(applied, hundred, does, makes_the_change):
    """Skip the calling test until an applied patch of this kind makes the change the test is about.

    A range can hold patches that land at different times (the iron cleanup and the meal sweep are both
    6xx), so the number alone does not say that the thing a test checks has been corrected.
    """
    for patch_id, body in applied["bodies"]:
        if patch_id[:3].isdigit() and int(patch_id[:3]) // 100 == hundred and makes_the_change(body):
            return
    pytest.skip(f"waiting for a {hundred}xx patch that {does} to be applied")


def check(condition, message):
    """Fail with the message alone; the values that matter are in it."""
    if not condition:
        pytest.fail(message, pytrace=False)


def none_left(items, heading, limit=40):
    items = list(items)
    more = f"\n  ... and {len(items) - limit} more" if len(items) > limit else ""
    check(not items, f"{heading} ({len(items)}):\n  " + "\n  ".join(str(i) for i in items[:limit]) + more)


def caught_by_restriction(meal, tag, ingredients, soft):
    """Would a restriction on `tag` hide this meal: its own tag, or a listed ingredient that is not a flavouring extract."""
    if tag in (meal.get("contains") or []):
        return True
    return any(tag in (ingredients[i].get("contains") or [])
               for i in V.listed_ingredient_ids(meal) if i in ingredients and i not in soft)


def per_serving_kcal(row):
    return row["calories"] * row["serving_grams"] / 100.0


def numbers_of(row, *names):
    """The named values of a row, or None when one is missing or not a number (the validator reports those)."""
    values = [row.get(name) for name in names]
    return values if all(V.is_number(value) for value in values) else None


# --------------------------------------------------------------------------- #
# Always on
# --------------------------------------------------------------------------- #

def test_vocabularies_are_read_from_the_app_sources(vocab):
    check(len(vocab.food_groups) >= 10 and "Dairy" in vocab.food_groups, "FOOD_GROUPS was not read from schema.js")
    check("pork" in vocab.contains_tags and "alcohol" in vocab.contains_tags, "CONTAINS_TAGS was not read from restrictions.js")
    check("high-protein" in vocab.tags and "canned" in vocab.forms, "TAGS or FORMS was not read from schema.js")
    check(bool(vocab.diets.get("keto")), "DIETS.keto.excludedCategories was not read from schema.js")
    check("Milk" in vocab.serving_categories, "SERVING_GRAMS_BY_CATEGORY was not read from schema.js")
    check("calories" in vocab.stored_nutrients and "net_carbs" not in vocab.stored_nutrients,
          "the stored nutrients were not worked out from NUTRIENT_FIELDS and DERIVED_NUTRIENT_FIELDS")


def test_dataset_has_no_validation_errors(report):
    none_left((f"[{e.code}] {e.where}: {e.message}" for e in report.errors),
              "validation errors (python -X utf8 tools/validate.py)", limit=60)


def test_data_files_keep_the_formatting_the_patch_tool_writes():
    files = AP.load_data_files(DATA_DIR)
    off = [name for name in AP.WRITABLE_FILES if files[name].exists and not files[name].canonical]
    check(not off, f"{', '.join(off)} would not come back byte for byte from the patch tool; "
                   f"python -X utf8 tools/apply_patches.py --rewrite puts a file back in form")


def test_patch_files_are_well_formed(patches):
    none_left((f"{patch.name}: {'; '.join(patch.load_errors + AP.shape_problems(patch) if patch.usable else patch.load_errors)}"
               for patch in patches if patch.load_errors or (patch.usable and AP.shape_problems(patch))),
              "patch files that cannot be applied")


def test_ledger_agrees_with_the_patch_files(patches, ledger):
    by_id = {patch.id: patch for patch in patches}
    wrong = []
    for entry in ledger:
        if entry["id"] not in by_id:
            wrong.append(f'the ledger lists "{entry["id"]}" but tools/data-patches has no such file')
        elif by_id[entry["id"]].sha256 != entry["sha256"]:
            wrong.append(f'{entry["id"]}.json changed after it was applied; apply it again with --force-reapply, '
                         f"or put the change in a new patch")
    none_left(wrong, "ledger entries that do not match")


def test_every_patch_is_applied_once_patching_has_started(patches, ledger):
    if not ledger:
        pytest.skip(f"no patch has been applied yet ({len(patches)} waiting in tools/data-patches)")
    done = {entry["id"] for entry in ledger}
    none_left((patch.name for patch in patches if patch.id not in done),
              "patches not applied (python -X utf8 tools/apply_patches.py)")


def _expected_state(bodies):
    """What the applied patches, replayed in order, say the data must hold."""
    exists = {}     # (kind, id) -> bool
    fields = {}     # (kind, id, field) -> value, or _ABSENT
    members = {}    # (kind, id, field, folded value) -> bool

    def forget(kind, record_id):
        for store in (fields, members):
            for key in [k for k in store if k[0] == kind and k[1] == record_id]:
                del store[key]

    def edit(kind, record_id, name, values, present):
        for value in [values] if isinstance(values, str) else values:
            key = (kind, record_id, name)
            folded = value.strip().lower()
            if isinstance(fields.get(key), list):
                kept = [item for item in fields[key] if item.strip().lower() != folded]
                fields[key] = kept + [value] if present else kept
            else:
                members[(kind, record_id, name, folded)] = present

    for _, body in bodies:
        for section, kind in (("ingredients", "ingredient"), ("meals", "meal")):
            ops = body.get(section)
            if not isinstance(ops, dict):
                continue
            for record_id in ops.get("remove") or []:
                exists[(kind, record_id)] = False
                forget(kind, record_id)
            for row in ops.get("add") or []:
                exists[(kind, row["id"])] = True
                forget(kind, row["id"])
                for name, value in row.items():
                    fields[(kind, row["id"], name)] = value
            for record_id, changes in (ops.get("set") or {}).items():
                for name, value in changes.items():
                    fields[(kind, record_id, name)] = _ABSENT if value is None else value
                    for key in [k for k in members if k[:3] == (kind, record_id, name)]:
                        del members[key]
            for name in ("contains", "tags", "aliases"):
                for record_id, values in (ops.get(f"{name}_add") or {}).items():
                    edit(kind, record_id, name, values, True)
                for record_id, values in (ops.get(f"{name}_remove") or {}).items():
                    edit(kind, record_id, name, values, False)
            for record_id, recipe in (ops.get("recipes") or {}).items():
                fields[(kind, record_id, "ingredients")] = [
                    {"ingredientId": part["ingredientId"], "grams": part["grams"]} for part in recipe["ingredients"]]
                fields[(kind, record_id, "servings")] = recipe["servings"]
                for name in AP.RECIPE_OPTIONAL_KEYS:
                    fields[(kind, record_id, name)] = recipe.get(name, _ABSENT)
        micro = body.get("micronutrients")
        if isinstance(micro, dict):
            op_form = AP._is_micronutrient_op_form(micro)
            for record_id in (micro.get("remove") or []) if op_form else []:
                exists[("micronutrient", record_id)] = False
                forget("micronutrient", record_id)
            for record_id, values in ((micro.get("set") or {}) if op_form else micro).items():
                exists[("micronutrient", record_id)] = True
                for name, value in values.items():
                    fields[("micronutrient", record_id, name)] = _ABSENT if value is None else value
    return exists, fields, members


def test_applied_patches_are_still_in_the_data(applied, dataset, ingredients, meals):
    if not applied["bodies"]:
        pytest.skip("no patch has been applied yet")
    rows = {"ingredient": ingredients, "meal": {key: row for key, (_, row) in meals.items()},
            "micronutrient": dataset.micronutrients}
    exists, fields, members = _expected_state(applied["bodies"])
    wrong = []
    for (kind, record_id), present in exists.items():
        if (record_id in rows[kind]) != present:
            wrong.append(f"{kind} {record_id} should {'exist' if present else 'be gone'}")
    for (kind, record_id, name), value in fields.items():
        row = rows[kind].get(record_id)
        if row is None:
            if (kind, record_id) not in exists and f"{kind} {record_id} is missing" not in wrong:
                wrong.append(f"{kind} {record_id} is missing")
            continue
        if kind == "meal" and name in _DERIVED and V.has_recipe(row):
            continue
        if value is _ABSENT:
            if name in row:
                wrong.append(f"{kind} {record_id}.{name} should be absent")
        elif name not in row or row[name] != value:
            wrong.append(f"{kind} {record_id}.{name} is {json.dumps(row.get(name), ensure_ascii=False)[:60]}, "
                         f"the applied patches say {json.dumps(value, ensure_ascii=False)[:60]}")
    for (kind, record_id, name, folded), present in members.items():
        row = rows[kind].get(record_id)
        if row is None:
            continue
        has = any(isinstance(item, str) and item.strip().lower() == folded for item in row.get(name) or [])
        if has != present:
            wrong.append(f"{kind} {record_id}.{name} should {'list' if present else 'not list'} {folded}")
    none_left(wrong, "things the ledger says were applied that are not in src/data (was a data file restored or edited by hand?)")


# --------------------------------------------------------------------------- #
# The patch tool itself, on a throwaway copy
# --------------------------------------------------------------------------- #

def _run_tool(data_dir, patch_dir, *args):
    return subprocess.run(
        [sys.executable, "-X", "utf8", os.path.join(ROOT, "tools", "apply_patches.py"),
         "--data-dir", str(data_dir), "--patch-dir", str(patch_dir), *args],
        capture_output=True, text=True, encoding="utf-8", check=False)


def _throwaway_copy(folder):
    """A small copy of the data in the tool's own formatting, with one ingredient and one meal made plain.

    The copy does not depend on what the real data holds by now: the ingredient
    has no aliases, the meal no recipe and no tags of its own, whatever patches
    have been applied. The two large corpus files are left empty.
    """
    files = AP.load_data_files(DATA_DIR)
    ingredient_rows = copy.deepcopy(files[V.INGREDIENTS_FILE].original)
    meal_rows = copy.deepcopy(files["meals.json"].original)
    plain = ingredient_rows[0]
    plain.pop("aliases", None)
    plain["contains"] = [tag for tag in plain["contains"] if tag != "caffeine"]
    meal = next(row for row in meal_rows if len(row.get("example_ingredients") or []) >= 2)
    for name in ("ingredients", "servings", *AP.RECIPE_OPTIONAL_KEYS, "contains"):
        meal.pop(name, None)
    styles = {name: files[name].style for name in (V.INGREDIENTS_FILE, *V.MEAL_FILES)}
    folder.mkdir()
    (folder / V.INGREDIENTS_FILE).write_bytes(AP.serialize(ingredient_rows, styles[V.INGREDIENTS_FILE]))
    (folder / "meals.json").write_bytes(AP.serialize(meal_rows, styles["meals.json"]))
    for name in ("compositional-meals.json", "corpus-titled-meals.json"):
        (folder / name).write_bytes(AP.serialize([], styles[name]))
    return plain, meal, styles


def test_patch_tool_round_trip_on_a_copy(tmp_path, ingredients):
    data_dir = tmp_path / "data"
    patch_dir = tmp_path / "patches"
    patch_dir.mkdir()
    plain, meal, styles = _throwaway_copy(data_dir)
    before = {name: (data_dir / name).read_bytes() for name in (V.INGREDIENTS_FILE, "meals.json")}
    parts = [{"ingredientId": i, "grams": 100} for i in dict.fromkeys(meal["example_ingredients"])]

    forward = {
        "id": "910-forward", "description": "self-test",
        "ingredients": {"contains_add": {plain["id"]: ["caffeine"]}, "aliases_add": {plain["id"]: ["self-test alias é"]}},
        "meals": {"contains_add": {meal["id"]: ["caffeine"]},
                  "recipes": {meal["id"]: {"ingredients": parts, "servings": 2}}},
        "micronutrients": {plain["id"]: {"potassium": 1, "magnesium": 1, "fdc_id": 1}},
    }
    (patch_dir / "910-forward.json").write_text(json.dumps(forward, ensure_ascii=False), encoding="utf-8")
    result = _run_tool(data_dir, patch_dir)
    check(result.returncode == 0, "applying a sound patch failed:\n" + result.stdout + result.stderr)

    rows = {row["id"]: row for row in json.loads((data_dir / V.INGREDIENTS_FILE).read_text(encoding="utf-8"))}
    check(rows[plain["id"]]["contains"][-1] == "caffeine", "contains_add did not add the tag")
    check(rows[plain["id"]]["aliases"] == ["self-test alias é"], "aliases_add did not add the alias")
    changed = next(row for row in json.loads((data_dir / "meals.json").read_text(encoding="utf-8")) if row["id"] == meal["id"])
    expected = V.derive_recipe_fields({"ingredients": parts, "servings": 2}, ingredients)
    check(changed.get("ingredients") == parts and changed.get("servings") == 2, "the recipe was not written")
    check({name: changed[name] for name in expected} == expected, "the derived fields do not follow the recipe")
    check(changed["serving_grams"] == V.round_half_up(100 * len(parts) / 2), "serving_grams is not total grams / servings")
    check(json.loads((data_dir / V.MICRONUTRIENTS_FILE).read_text(encoding="utf-8")) == forward["micronutrients"],
          "the micronutrient row was not written")
    check(json.loads((data_dir / AP.LEDGER_NAME).read_text(encoding="utf-8"))["applied"][0]["id"] == "910-forward",
          "the ledger does not record the patch")
    written = AP.load_data_files(str(data_dir))
    for name in (V.INGREDIENTS_FILE, "meals.json"):
        check(written[name].canonical and written[name].style == styles[name],
              f"{name} was not written in the style it had ({styles[name]}): now {written[name].style}")

    again = _run_tool(data_dir, patch_dir)
    check(again.returncode == 0 and "nothing to apply" in again.stdout, "an applied patch was not skipped:\n" + again.stdout)

    back = {
        "id": "920-back", "description": "self-test",
        "ingredients": {"contains_remove": {plain["id"]: ["caffeine"]}, "aliases_remove": {plain["id"]: ["self-test alias é"]}},
        "meals": {"contains_remove": {meal["id"]: ["caffeine"]},
                  "set": {meal["id"]: {"ingredients": None, "servings": None,
                                       **{name: meal[name] for name in _DERIVED}}}},
        "micronutrients": {"remove": [plain["id"]]},
    }
    (patch_dir / "920-back.json").write_text(json.dumps(back, ensure_ascii=False), encoding="utf-8")
    result = _run_tool(data_dir, patch_dir)
    check(result.returncode == 0, "applying the inverse patch failed:\n" + result.stdout + result.stderr)
    for name, content in before.items():
        check((data_dir / name).read_bytes() == content, f"{name} is not byte-identical after a patch and its inverse")

    broken = {"id": "930-broken", "description": "self-test",
              "ingredients": {"set": {"no-such-ingredient-id": {"calories": 1}}, "remove": [meal["example_ingredients"][0]]}}
    (patch_dir / "930-broken.json").write_text(json.dumps(broken), encoding="utf-8")
    result = _run_tool(data_dir, patch_dir)
    check(result.returncode == 1 and "nothing written" in result.stdout, "a broken patch was not refused:\n" + result.stdout)
    check("no-such-ingredient-id" in result.stdout and "meal.unknown-ingredient" in result.stdout,
          "the refusal does not list both problems:\n" + result.stdout)
    for name, content in before.items():
        check((data_dir / name).read_bytes() == content, f"{name} was written although the patch was refused")


def _write_patch(patch_dir, body):
    (patch_dir / f'{body["id"]}.json').write_text(json.dumps(body, ensure_ascii=False), encoding="utf-8")


def test_reapplying_a_changed_patch_keeps_what_later_patches_did(tmp_path):
    data_dir = tmp_path / "data"
    patch_dir = tmp_path / "patches"
    patch_dir.mkdir()
    plain, meal, _ = _throwaway_copy(data_dir)
    first = {"id": "910-first", "description": "self-test",
             "ingredients": {"set": {plain["id"]: {"notes": "first"}}},
             "meals": {"contains_add": {meal["id"]: ["caffeine"]}}}
    _write_patch(patch_dir, first)
    _write_patch(patch_dir, {"id": "920-second", "description": "self-test",
                             "ingredients": {"set": {plain["id"]: {"notes": "second"}}},
                             "meals": {"remove": [meal["id"]]}})
    result = _run_tool(data_dir, patch_dir)
    check(result.returncode == 0, "applying two sound patches failed:\n" + result.stdout + result.stderr)

    first["ingredients"]["aliases_add"] = {plain["id"]: ["self-test edited"]}
    _write_patch(patch_dir, first)
    result = _run_tool(data_dir, patch_dir, "--force-reapply")
    check(result.returncode == 0, "re-applying an edited patch whose meal a later patch removed failed:\n"
          + result.stdout + result.stderr)
    rows = {row["id"]: row for row in json.loads((data_dir / V.INGREDIENTS_FILE).read_text(encoding="utf-8"))}
    check(rows[plain["id"]].get("aliases") == ["self-test edited"], "the edited patch was not applied again")
    check(rows[plain["id"]]["notes"] == "second",
          f'the re-applied 910 wrote over what 920 set later: notes is {rows[plain["id"]]["notes"]!r}')
    check(meal["id"] not in {row["id"] for row in json.loads((data_dir / "meals.json").read_text(encoding="utf-8"))},
          "the meal 920 removes is back")


def test_a_patch_that_sorts_before_an_applied_one_is_refused(tmp_path):
    data_dir = tmp_path / "data"
    patch_dir = tmp_path / "patches"
    patch_dir.mkdir()
    plain, _, _ = _throwaway_copy(data_dir)
    _write_patch(patch_dir, {"id": "920-late", "description": "self-test",
                             "ingredients": {"set": {plain["id"]: {"notes": "late"}}}})
    result = _run_tool(data_dir, patch_dir)
    check(result.returncode == 0, "applying a sound patch failed:\n" + result.stdout + result.stderr)
    before = (data_dir / V.INGREDIENTS_FILE).read_bytes()

    _write_patch(patch_dir, {"id": "910-early", "description": "self-test",
                             "ingredients": {"set": {plain["id"]: {"notes": "early"}}}})
    for mode in ((), ("--check",)):
        result = _run_tool(data_dir, patch_dir, *mode)
        check(result.returncode == 1 and "sorts before 920-late.json" in result.stdout,
              f"a patch that sorts before an applied one was not refused {mode}:\n" + result.stdout + result.stderr)
    check((data_dir / V.INGREDIENTS_FILE).read_bytes() == before, "the refused patch was written")


def test_applying_every_patch_again_in_file_order_changes_nothing(patches, ledger, vocab):
    """The data is what the patch files say in file-name order, however and whenever they were applied, and the
    remedy the README gives for a damaged ledger (delete it, apply everything with --force-reapply) can run."""
    recorded = {entry["id"]: entry["sha256"] for entry in ledger}
    if not patches or any(recorded.get(patch.id) != patch.sha256 for patch in patches):
        pytest.skip("not every patch in the folder is applied as it stands")
    files = AP.load_data_files(DATA_DIR)
    ordered = sorted(patches, key=lambda patch: patch.name)
    result = AP.RunResult()
    AP.apply_sequence(files, vocab, ordered, {patch.id for patch in ordered}, True, result, ordered)
    none_left((f"{patch_id} {problem.path}: {problem.message}" for patch_id, outcome in result.outcomes.items()
               for problem in outcome.of("error")), "errors when every patch is applied again")
    none_left((name for name in AP.WRITABLE_FILES if files[name].exists and files[name].new_bytes() != files[name].raw),
              "data files that applying every patch again in file-name order would change")


# --------------------------------------------------------------------------- #
# 1xx: value corrections
# --------------------------------------------------------------------------- #

def test_yellowfin_tuna_is_lean(applied, ingredients):
    need(applied, 1)
    row = ingredients["tuna"]
    # USDA FDC 172006, yellowfin cooked: 130 kcal, 0.59 g fat. The row used to hold bluefin's 184 kcal and 6.3 g.
    check(row["fat"] <= 2 and row["calories"] <= 150, f'tuna still reads {row["calories"]} kcal and {row["fat"]} g fat per 100 g')


def test_canned_coconut_milk_matches_the_canned_record(applied, ingredients):
    need(applied, 1)
    row = ingredients["coconut-milk-canned"]
    # USDA FDC 170173: 197 kcal, 21.3 g fat. The row used to hold the raw record's 230 kcal and 24 g.
    check(180 <= row["calories"] <= 215 and row["fat"] <= 22.5,
          f'canned coconut milk reads {row["calories"]} kcal and {row["fat"]} g fat per 100 g')


def test_corrected_rows_carry_a_source(applied, vocab, ingredients):
    need(applied, 1)
    unsourced = []
    for patch_id, body in applied["bodies"]:
        if not patch_id.startswith("1"):
            continue
        for record_id, changes in (body.get("ingredients", {}).get("set") or {}).items():
            if any(name in vocab.stored_nutrients for name in changes) and record_id in ingredients \
                    and "source" not in ingredients[record_id]:
                unsourced.append(f"{record_id} ({patch_id})")
    none_left(unsourced, "nutrient values corrected without a source")


def test_no_ingredient_has_more_fibre_than_carbohydrate(applied, ingredients):
    need(applied, 1)
    # Fibre is counted inside total carbohydrate, so more fibre than carbs means the two figures come from
    # different records (or one was mistyped), and net carbs for the row would be floored at zero.
    over = []
    for row in ingredients.values():
        values = numbers_of(row, "fiber", "carbs")
        if values and values[0] > values[1] + 1e-9:
            over.append(f'{row["id"]}: fiber {values[0]} g, carbs {values[1]} g')
    none_left(over, "ingredients with more fibre than carbohydrate per 100 g")


def test_macronutrients_fit_in_100_g(applied, ingredients):
    need(applied, 1)
    # One gram of slack, because each of the three figures is rounded on its own.
    over = []
    for row in ingredients.values():
        values = numbers_of(row, "carbs", "protein", "fat")
        if values and sum(values) > 101:
            over.append(f'{row["id"]}: carbs + protein + fat = {sum(values):.1f} g')
    none_left(over, "ingredients whose carbs, protein and fat add up to more than 101 g per 100 g")


def test_roasted_chestnut_has_the_energy_of_roasted_chestnut(applied, ingredients):
    need(applied, 1)
    row = ingredients.get("chestnut")
    if row is None:
        pytest.skip("there is no chestnut row")
    # USDA FDC 170190 (chestnuts, European, roasted): 245 kcal, 53 g carbs. The row said "Roasted" over the
    # 131 kcal and 28 g of the boiled and steamed record (170168).
    says_roasted = isinstance(row.get("notes"), str) and re.search(r"\broasted\b", row["notes"], re.I)
    check(not says_roasted or row["calories"] >= 200,
          f'chestnut reads {row["calories"]} kcal per 100 g under a note that says roasted')


# --------------------------------------------------------------------------- #
# 2xx: servings and categories
# --------------------------------------------------------------------------- #

def test_avocado_is_out_of_temperate_fruits(applied, ingredients):
    need(applied, 2)
    check(ingredients["avocado"]["category"] != "Temperate fruits", "avocado is still in Temperate fruits")


def test_new_categories_have_their_members(applied, ingredients):
    need(applied, 2)
    used = {row["category"] for row in ingredients.values()}
    wrong = [f'no ingredient is in "{category}"'
             for category in ("Sugar substitutes", "Nut & seed flours", "Concentrated & flavoured milks") if category not in used]
    for record_id, category in (("erythritol", "Sugar substitutes"), ("allulose", "Sugar substitutes"),
                                ("almond-flour", "Nut & seed flours"), ("coconut-flour", "Nut & seed flours"),
                                ("milk-powder", "Concentrated & flavoured milks")):
        if record_id in ingredients and ingredients[record_id]["category"] != category:
            wrong.append(f'{record_id} is in "{ingredients[record_id]["category"]}", not "{category}"')
    none_left(wrong, "category moves that did not happen")


def test_servings_no_longer_give_absurd_figures(applied, ingredients):
    need(applied, 2)
    absurd = []
    for row in ingredients.values():
        kcal = per_serving_kcal(row)
        # one shot of a spirit is about 100 kcal; a 150 g "serving" read 350
        if row["category"] == "Alcoholic beverages" and row["subcategory"] in SPIRIT_SUBCATEGORIES and kcal > 160:
            absurd.append(f'{row["id"]}: {kcal:.0f} kcal in a {row["serving_grams"]} g serving')
        # a cube makes a cup of broth of 10 to 20 kcal; a 245 g "serving" of cube read over 500
        if row["id"].startswith("bouillon-cube") and kcal > 60:
            absurd.append(f'{row["id"]}: {kcal:.0f} kcal in a {row["serving_grams"]} g serving')
        # a quarter cup of milk powder is about 160 kcal; a 240 g "serving" read about 1,200
        if row["id"].startswith("milk-powder") and kcal > 250:
            absurd.append(f'{row["id"]}: {kcal:.0f} kcal in a {row["serving_grams"]} g serving')
        # a thumb of fresh ginger is 10 to 15 g; these three stood at 85 g, a vegetable portion
        if row["id"] in ("ginger-fresh", "galangal", "turmeric-fresh") and row["serving_grams"] > 30:
            absurd.append(f'{row["id"]}: a {row["serving_grams"]} g serving of an aromatic')
    none_left(absurd, "servings that still give an absurd per-serving figure")


def test_cooked_grains_have_cooked_servings(applied, report):
    need(applied, 2)
    none_left((issue.where.split(":", 1)[-1] for issue in report.warnings if issue.code == "ingredient.cooked-grain-dry-serving"),
              "grains whose notes say cooked but whose serving is a dry-weight one")


# --------------------------------------------------------------------------- #
# 3xx: restriction tags
# --------------------------------------------------------------------------- #

def test_lard_is_tagged_pork(applied, ingredients):
    need(applied, 3)
    check("pork" in ingredients["lard"]["contains"], f'lard is tagged {ingredients["lard"]["contains"]}')


def test_no_fish_is_tagged_meat(applied, ingredients):
    need(applied, 3)
    none_left((row["id"] for row in ingredients.values() if "fish" in row["contains"] and "meat" in row["contains"]),
              "fish also tagged meat, which makes Pescatarian hide them")


def test_named_allergen_gaps_are_closed(applied, ingredients):
    need(applied, 3)
    wrong = [f"{record_id} has no {tag} tag"
             for record_id, tag in (("fish-sauce", "fish"), ("oyster-sauce", "shellfish"), ("shrimp-paste", "shellfish"),
                                    ("hummus", "sesame"), ("white-tortilla", "gluten"))
             if record_id in ingredients and tag not in ingredients[record_id]["contains"]]
    if "baking-powder" in ingredients and "gluten" in ingredients["baking-powder"]["contains"]:
        wrong.append("baking-powder is tagged gluten")
    # The recipe sold today has no wheat and is labelled gluten-free.
    if "impossible-burger" in ingredients and "gluten" in ingredients["impossible-burger"]["contains"]:
        wrong.append("impossible-burger is tagged gluten")
    none_left(wrong, "allergen tags")


EXPECTED_TAGS = os.path.join(ROOT, "tests", "expected-tags.json")


def _pending_tag_additions(patches, ledger):
    """(ingredient id, tag) pairs that a patch not yet applied as it stands would put on a row."""
    recorded = {entry["id"]: entry["sha256"] for entry in ledger}
    out = set()
    for patch in patches:
        if not patch.usable or recorded.get(patch.id) == patch.sha256:
            continue
        ops = patch.body.get("ingredients")
        if not isinstance(ops, dict):
            continue
        for record_id, values in (ops.get("contains_add") or {}).items():
            out.update((record_id, tag) for tag in ([values] if isinstance(values, str) else values or []))
        for row in ops.get("add") or []:
            if isinstance(row, dict):
                out.update((row.get("id"), tag) for tag in row.get("contains") or [])
        for record_id, fields in (ops.get("set") or {}).items():
            if isinstance(fields, dict) and isinstance(fields.get("contains"), list):
                out.update((record_id, tag) for tag in fields["contains"])
    return out


def test_carriers_keep_their_restriction_tags(patches, ledger, vocab, ingredients):
    with open(EXPECTED_TAGS, encoding="utf-8") as handle:
        carriers = json.load(handle)["carriers"]
    pending = _pending_tag_additions(patches, ledger)
    unknown = [f"{record_id}: {tag}" for record_id, tags in carriers.items() for tag in tags
               if tag not in vocab.contains_tags]
    none_left(unknown, "tags in tests/expected-tags.json that are not restriction tags of the app")
    lost, waiting = [], []
    for record_id, tags in carriers.items():
        row = ingredients.get(record_id)
        for tag in tags:
            if row is not None and tag in (row.get("contains") or []):
                continue
            what = f"{record_id} has no {tag} tag" if row is not None else f"{record_id} is not in the data ({tag})"
            (waiting if (record_id, tag) in pending else lost).append(what)
    none_left(lost, "rows without a restriction tag tests/expected-tags.json says they carry")
    if waiting:
        pytest.skip(f"{len(waiting)} tags wait for a pending patch: " + "; ".join(waiting[:8]))


def test_restriction_words_spare_stand_ins_and_marshmallow_fluff(vocab):
    if "gelatin" not in vocab.contains_tags:
        pytest.skip("restrictions.js has no gelatin tag")
    rows = [{"id": "turkey-bacon", "name": "Turkey bacon", "contains": ["meat"]},
            {"id": "marshmallow-creme", "name": "Marshmallow creme", "contains": ["eggs"]},
            {"id": "cream-cheese", "name": "Cream cheese", "contains": ["dairy"]}]
    meals = [
        {"id": "dip", "name": "Fruit dip", "notes": "A cream-cheese-and-marshmallow-fluff dip.",
         "example_ingredients": ["cream-cheese"]},
        {"id": "whoopie", "name": "Whoopie pies", "notes": "Cookies around a fluffy marshmallow filling.",
         "example_ingredients": ["marshmallow-creme"]},
        {"id": "soup", "name": "Lentil soup", "notes": "Sometimes with bacon or ham hock.",
         "example_ingredients": ["turkey-bacon"]},
        {"id": "squares", "name": "Marshmallow squares", "notes": "Melted marshmallows.",
         "example_ingredients": ["cream-cheese"]},
        {"id": "club", "name": "Club sandwich", "notes": "With bacon.", "example_ingredients": ["cream-cheese"]},
    ]
    dataset = V.Dataset(ingredients=rows, meals={name: (meals if name == "meals.json" else []) for name in V.MEAL_FILES})
    report = V.Report()
    V.check_restriction_words(dataset, vocab, report, dataset.ingredient_index())
    flagged = sorted((issue.ids[0], issue.code) for issue in report.warnings)
    check(flagged == [("club", "meal.pork-word-untagged"), ("squares", "meal.gelatin-word-untagged")],
          f"word warnings {flagged}: marshmallow fluff and meals that list a stand-in are not to be flagged, "
          f"the others are")


def test_restriction_words_after_instead_of_are_not_in_the_dish(vocab):
    if "gelatin" not in vocab.contains_tags:
        pytest.skip("restrictions.js has no gelatin tag")
    rows = [{"id": "sugar", "name": "Sugar", "contains": []}]
    meals = [
        {"id": "teriyaki", "name": "Teriyaki", "notes": "Written with sugar in place of mirin.",
         "example_ingredients": ["sugar"]},
        {"id": "panna", "name": "Panna cotta", "notes": "Set with agar instead of gelatin.",
         "example_ingredients": ["sugar"]},
        {"id": "wok", "name": "Wok noodles", "notes": "Sugar and sake.", "example_ingredients": ["sugar"]},
    ]
    dataset = V.Dataset(ingredients=rows, meals={name: (meals if name == "meals.json" else []) for name in V.MEAL_FILES})
    report = V.Report()
    V.check_restriction_words(dataset, vocab, report, dataset.ingredient_index())
    flagged = sorted((issue.ids[0], issue.code) for issue in report.warnings)
    check(flagged == [("wok", "meal.alcohol-word-untagged")],
          f"word warnings {flagged}: a drink or gelatin named after 'in place of' or 'instead of' is not in the "
          f"dish, a plain mention is")


def test_stand_ins_carry_no_tag_of_what_they_stand_in_for(ingredients):
    none_left((f"{record_id} ({tag})" for tag, ids in V.STAND_INS.items() for record_id in ids
               if record_id in ingredients and tag in (ingredients[record_id].get("contains") or [])),
              "rows the validator treats as stand-ins that carry the tag they stand in for")


def test_ingredient_names_agree_with_their_restriction_tags(applied, report):
    need(applied, 3)
    none_left((f"{issue.where.split(':', 1)[-1]}: {issue.message}" for issue in report.warnings
               if issue.code.startswith("ingredient.") and issue.code.endswith("-word-untagged")),
              "ingredients whose name states pork, alcohol or gelatin without the tag")


def test_gelatin_has_its_own_tag(applied, vocab, ingredients):
    if "gelatin" not in vocab.contains_tags:
        pytest.skip("src/core/restrictions.js has no 'gelatin' tag yet")
    need(applied, 3)
    none_left((record_id for record_id in ("gelatin", "gelatin-unflavored")
               if record_id in ingredients and "gelatin" not in ingredients[record_id]["contains"]),
              "gelatin rows without the gelatin tag")


def test_meals_that_state_pork_or_alcohol_are_caught(applied, vocab, ingredients, meals):
    need(applied, 3)
    soft = V.soft_restricted_ids(vocab, ingredients)
    none_left((f"{meal_id} ({tag})" for tag, ids in (("pork", STATES_PORK), ("alcohol", STATES_ALCOHOL)) for meal_id in ids
               if meal_id in meals and not caught_by_restriction(meals[meal_id][1], tag, ingredients, soft)),
              "meals still shown under Halal although their own record states pork or alcohol")


# --------------------------------------------------------------------------- #
# 4xx: new ingredients
# --------------------------------------------------------------------------- #

def test_added_ingredients_carry_a_source(applied, ingredients):
    added = [(row["id"], patch_id) for patch_id, body in applied["bodies"]
             for row in (body.get("ingredients", {}).get("add") or [])]
    if not added:
        pytest.skip("no applied patch adds an ingredient yet")
    none_left((f"{record_id} ({patch_id})" for record_id, patch_id in added
               if record_id in ingredients and "source" not in ingredients[record_id]),
              "ingredients added without a source")


def test_a_pork_free_bacon_exists(applied, ingredients):
    need(applied, 4)
    wanted = re.compile(r"\b(turkey|beef) bacon\b", re.I)
    found = [row["id"] for row in ingredients.values()
             if wanted.search(" ; ".join([row["name"]] + list(row.get("aliases") or []))) and "pork" not in row["contains"]]
    check(found, "no turkey bacon or beef bacon among the ingredients")


def test_non_impact_sweeteners_have_no_net_carbs(ingredients):
    if not any("non_impact_carbs" in row for row in ingredients.values()):
        pytest.skip("no ingredient carries non_impact_carbs yet")
    none_left((f"{record_id} still counts {V.net_carbs_per_100g(ingredients[record_id]):g} g net carbs per 100 g"
               for record_id in ("erythritol", "allulose")
               if record_id in ingredients and V.net_carbs_per_100g(ingredients[record_id]) > 1),
              "sweeteners that the body does not use as carbohydrate")


# --------------------------------------------------------------------------- #
# 5xx: aliases
# --------------------------------------------------------------------------- #

def test_regional_names_find_the_ingredient(applied, ingredients):
    need(applied, 5)
    missing = []
    for word, record_id in (("courgette", "zucchini"), ("aubergine", "eggplant"), ("garbanzo", "chickpea")):
        if record_id in ingredients:
            row = ingredients[record_id]
            if word not in " ; ".join([row["name"]] + list(row.get("aliases") or [])).lower():
                missing.append(f'"{word}" does not find {record_id}')
    none_left(missing, "regional names")


# --------------------------------------------------------------------------- #
# 6xx: iron and meal sweeps
# --------------------------------------------------------------------------- #

def test_iron_is_no_longer_raised_to_the_tag_threshold(applied, ingredients):
    need_patch_that(applied, 6, "corrects iron values", lambda body: any(
        isinstance(changes, dict) and "iron" in changes
        for changes in (body.get("ingredients", {}).get("set") or {}).values()))
    # Iron per 100 g in USDA FoodData Central: raw orange juice 0.20 mg (169098), sweet dessert wine 0.24 mg
    # (173176), rendered animal fats 0.00 mg (beef tallow 171400, lard 171401). Each of these rows had been set to
    # exactly 3.5 mg, the figure from which a food is tagged iron-rich.
    none_left((f'{record_id}: {ingredients[record_id]["iron"]} mg per 100 g'
               for record_id in ("orange-juice", "port-wine", "schmaltz")
               if record_id in ingredients and ingredients[record_id]["iron"] >= 3.5),
              "foods with almost no iron that still carry the 3.5 mg placeholder")


def test_no_meal_name_is_repeated_within_a_file(applied, report):
    need_patch_that(applied, 6, "removes duplicate meals", lambda body: bool(body.get("meals", {}).get("remove")))
    none_left((f"{issue.where}: {issue.message}" for issue in report.warnings
               if issue.code == "meal.name-repeated" and issue.where in V.MEAL_FILES),
              "names used by more than one meal in the same file", limit=30)


# --------------------------------------------------------------------------- #
# Gram recipes, the cookbook pack, micronutrients
# --------------------------------------------------------------------------- #

def test_every_recipe_resolves_and_its_derived_fields_agree(dataset, ingredients):
    recipes = [(name, row) for name, row in dataset.meal_rows() if V.has_recipe(row)]
    if not recipes:
        pytest.skip("no meal has a gram recipe yet")
    wrong = []
    for file_name, row in recipes:
        unknown = [part.get("ingredientId") for part in row["ingredients"] if part.get("ingredientId") not in ingredients]
        if unknown:
            wrong.append(f'{row["id"]}: unknown ingredient {", ".join(map(str, unknown))}')
            continue
        if not all(V.is_number(part.get("grams")) and part["grams"] > 0 for part in row["ingredients"]):
            wrong.append(f'{row["id"]}: a gram amount is missing or not above 0')
            continue
        derived = V.derive_recipe_fields(row, ingredients)
        if set(row.get("example_ingredients") or []) != set(derived["example_ingredients"]):
            wrong.append(f'{row["id"]}: example_ingredients does not match the recipe')
        if set(row.get("ingredient_categories") or []) != set(derived["ingredient_categories"]):
            wrong.append(f'{row["id"]}: ingredient_categories does not match the recipe')
        # the patch tool writes these three exactly; the cookbook builder may round or order its own way
        if file_name in V.MEAL_FILES and any(row.get(name) != derived[name] for name in derived):
            wrong.append(f'{row["id"]}: derived fields are not what tools/apply_patches.py writes')
    none_left(wrong, f"problems in the {len(recipes)} gram recipes")


def test_recipe_servings_are_within_gross_bounds(dataset, ingredients):
    recipes = [row for _, row in dataset.meal_rows() if V.has_recipe(row)]
    if not recipes:
        pytest.skip("no meal has a gram recipe yet")
    wild = []
    for row in recipes:
        per = V.recipe_nutrition(row, ingredients)
        if not (0 < per["kcal"] <= V.RECIPE_HARD_MAX_KCAL and 5 <= per["grams"] <= V.RECIPE_HARD_MAX_GRAMS):
            wild.append(f'{row["id"]}: {per["grams"]:.0f} g and {per["kcal"]:.0f} kcal per serving')
    none_left(wild, "recipes with a serving outside 5 to 1,500 g or above 2,500 kcal, which means a wrong gram amount "
                    "or serving count (python -X utf8 tools/recipe_check.py --flagged)")


def test_cookbook_meals_are_gram_recipes(dataset):
    if not dataset.cookbook:
        pytest.skip("src/data/cookbook-meals.json is empty")
    none_left((row.get("id", "?") for row in dataset.cookbook
               if not (V.has_recipe(row) and row.get("source") == "cookbook"
                       and V.is_number(row.get("servings")) and row["servings"] >= 1)),
              "cookbook meals that are not a gram recipe with source 'cookbook' and a serving count")


def test_micronutrient_rows_name_an_ingredient_and_a_record(dataset, ingredients):
    table = dataset.micronutrients
    if not table:
        pytest.skip("src/data/micronutrients.json is empty")
    wrong = []
    for record_id, entry in table.items():
        if record_id not in ingredients:
            wrong.append(f"{record_id}: not an ingredient id")
        elif not isinstance(entry, dict) or not (isinstance(entry.get("fdc_id"), int) and not isinstance(entry.get("fdc_id"), bool)):
            wrong.append(f"{record_id}: no fdc_id")
        elif not any(V.is_number(entry.get(name)) for name in V.MICRONUTRIENT_FIELDS):
            wrong.append(f"{record_id}: neither potassium nor magnesium")
    none_left(wrong, "micronutrient rows")


def test_avocado_micronutrients_are_in_milligrams_per_100_g(dataset):
    entry = dataset.micronutrients.get("avocado") if isinstance(dataset.micronutrients, dict) else None
    if not isinstance(entry, dict):
        pytest.skip("src/data/micronutrients.json has no row for avocado yet")
    # USDA FoodData Central 171705 (avocados, raw, all commercial varieties): potassium 485 mg, magnesium 29 mg;
    # 171706 (California) reads 507 and 29. A value outside these bands is another unit (grams, per serving) or
    # the wrong record.
    wrong = [f"{name} {entry[name]} (expected {low} to {high} mg per 100 g)"
             for name, (low, high) in (("potassium", (400, 600)), ("magnesium", (20, 40)))
             if name in entry and not (V.is_number(entry[name]) and low <= entry[name] <= high)]
    none_left(wrong, "avocado micronutrients out of range")
