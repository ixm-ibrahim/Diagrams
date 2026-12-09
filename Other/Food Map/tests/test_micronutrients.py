"""Checks on the potassium and magnesium table (src/data/micronutrients.json) and on
the micronutrient rows that pending patches would write into it.

    python -X utf8 tools/run_tests.py data
    python -X utf8 -m pytest -q -rs tests/test_micronutrients.py

The table is keyed by ingredient id. A row is {"potassium": mg, "magnesium": mg,
"fdc_id": n}: milligrams per 100 g, read from the USDA FoodData Central record
whose id is given. A nutrient USDA does not report is left out; a 0 means USDA
reports none (oils, rendered fats).

The same checks run on the table and on the rows of patches that are not applied
yet, so a bad value is caught before it reaches the data, and the file passes
both while the table is still empty and once it is filled.

To check a rehearsal copy of the data:

    FOODMAP_DATA_DIR=COPY python -X utf8 -m pytest -q -rs tests/test_micronutrients.py
"""

from __future__ import annotations

import math
import os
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

NUTRIENTS = ("potassium", "magnesium")
SOURCE_FIELD = "fdc_id"

# Ceilings for ordinary foods, in mg per 100 g. The richest foods USDA lists sit well
# inside them (sun-dried tomatoes 3,430 mg potassium, hulled hemp seed 700 mg
# magnesium), so a figure above one is far more likely a slip of unit (per kilogram,
# micrograms) or of row than a food.
FOOD_MAX = {"potassium": 6000, "magnesium": 1000}

# Rows that are a potassium compound rather than a food. Their ceiling is the
# potassium content of pure potassium chloride (52,445 mg per 100 g).
POTASSIUM_COMPOUNDS = {
    "lite-salt": "table salt cut with potassium chloride",
    "cream-of-tartar": "potassium bitartrate",
}
COMPOUND_MAX = {"potassium": 52500, "magnesium": 1000}

# Foods whose figures are well known. Each band is wide enough for any USDA record of
# the food in the state the table describes and narrow enough to catch a value in the
# wrong unit or copied from a neighbouring row.
ANCHORS = {
    "avocado": {"potassium": (400, 600), "magnesium": (20, 40)},
    "banana": {"potassium": (300, 420), "magnesium": (20, 35)},
    "spinach": {"potassium": (400, 650), "magnesium": (60, 100)},
    "almond": {"potassium": (650, 800), "magnesium": (240, 300)},
    "salmon": {"potassium": (300, 650), "magnesium": (20, 45)},
    "egg-whole": {"potassium": (110, 170), "magnesium": (8, 16)},
    "whole-milk": {"potassium": (120, 170), "magnesium": (8, 14)},
    "olive-oil": {"potassium": (0, 5), "magnesium": (0, 2)},
    "salt-table": {"potassium": (0, 30), "magnesium": (0, 10)},
}

# What the table is for: the foods a ketogenic day is built from, and the staples
# they are compared with, should each be able to contribute to a potassium total.
STAPLES = """
egg-whole butter avocado salmon chicken-breast ground-beef-80-20 bacon cheddar heavy-cream
spinach broccoli cauliflower zucchini almond olive-oil coconut-oil mushroom-white lemon
salt-table coffee-brewed white-rice potato-russet banana white-bread whole-milk black-beans
oats-rolled
""".split()


# --------------------------------------------------------------------------- #
# Fixtures and helpers
# --------------------------------------------------------------------------- #

@pytest.fixture(scope="module")
def dataset():
    return V.load_dataset(DATA_DIR)


@pytest.fixture(scope="module")
def ingredient_ids(dataset):
    return set(dataset.ingredient_index())


@pytest.fixture(scope="module")
def table(dataset):
    return dataset.micronutrients


@pytest.fixture(scope="module")
def pending():
    """The usable patches that the ledger does not list yet, in file-name order."""
    applied = {entry["id"] for entry in AP.read_ledger(LEDGER)}
    patches = [AP.load_patch(path) for path in AP.list_patch_files(PATCH_DIR)]
    return [patch for patch in patches if patch.usable and patch.id not in applied]


@pytest.fixture(scope="module")
def applied_numbers():
    """The leading digit of every applied patch (8 once a micronutrient patch is in)."""
    return {int(entry["id"][0]) for entry in AP.read_ledger(LEDGER) if entry["id"][:1].isdigit()}


def check(condition, message):
    if not condition:
        pytest.fail(message, pytrace=False)


def none_left(items, heading, limit=40):
    items = list(items)
    more = f"\n  ... and {len(items) - limit} more" if len(items) > limit else ""
    check(not items, f"{heading} ({len(items)}):\n  " + "\n  ".join(str(i) for i in items[:limit]) + more)


def rows_written_by(patch):
    """The micronutrient rows a patch sets, whichever of the two forms it uses."""
    section = patch.body.get("micronutrients")
    if not isinstance(section, dict):
        return {}
    if section and set(section) <= {"set", "remove"}:
        rows = section.get("set")
        return rows if isinstance(rows, dict) else {}
    return section


def pending_ingredient_changes(pending):
    """Ingredient ids that patches still to be applied add, and those they remove."""
    added, removed = set(), set()
    for patch in pending:
        targets = AP.patch_targets(patch.body)["ingredients"]
        added |= targets.get("add", set())
        removed |= targets.get("remove", set())
    return added, removed


def is_measure(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def row_problems(ingredient_id, row):
    """Everything wrong with one row, as sentences; an empty list when it is sound."""
    if not isinstance(row, dict):
        return [f"{ingredient_id}: the row must be an object"]
    problems = []
    unknown = sorted(set(row) - set(NUTRIENTS) - {SOURCE_FIELD})
    if unknown:
        # the app reads only the three known names, so a misspelt one is a value lost
        problems.append(f"{ingredient_id}: unknown field {', '.join(unknown)}")
    if not any(name in row for name in NUTRIENTS):
        problems.append(f"{ingredient_id}: neither potassium nor magnesium")
    ceilings = COMPOUND_MAX if ingredient_id in POTASSIUM_COMPOUNDS else FOOD_MAX
    for name in NUTRIENTS:
        if name not in row:
            continue
        value = row[name]
        if not is_measure(value):
            problems.append(f"{ingredient_id}: {name} is not a finite number ({value!r})")
        elif not 0 <= value <= ceilings[name]:
            problems.append(f"{ingredient_id}: {name} {value:g} mg per 100 g is outside 0 to {ceilings[name]:,}")
    source = row.get(SOURCE_FIELD)
    if not (isinstance(source, int) and not isinstance(source, bool) and source > 0):
        problems.append(f"{ingredient_id}: fdc_id must be a positive whole number ({source!r})")
    return problems


def anchor_problems(rows):
    problems = []
    for ingredient_id, bands in ANCHORS.items():
        row = rows.get(ingredient_id)
        if not isinstance(row, dict):
            continue
        for name, (low, high) in bands.items():
            value = row.get(name)
            if is_measure(value) and not low <= value <= high:
                problems.append(f"{ingredient_id}: {name} {value:g} mg per 100 g, expected {low} to {high}")
    return problems


# --------------------------------------------------------------------------- #
# The table as it is
# --------------------------------------------------------------------------- #

def test_the_table_is_an_object_keyed_by_ingredient_id(table):
    check(isinstance(table, dict), "micronutrients.json must hold an object keyed by ingredient id")
    none_left((repr(key) for key in table if not (isinstance(key, str) and key)), "keys that are not ingredient ids")


def test_every_key_names_an_ingredient(table, ingredient_ids, pending):
    added, _ = pending_ingredient_changes(pending)
    # a row may arrive before the patch that adds its ingredient; those are reported by the next test
    none_left(sorted(key for key in table if not key.startswith("_") and key not in ingredient_ids and key not in added),
              "rows whose key is not an ingredient id (a renamed or removed ingredient leaves its row behind)")


def test_rows_that_wait_on_a_pending_patch_are_reported(table, ingredient_ids, pending):
    added, removed = pending_ingredient_changes(pending)
    waiting = sorted(key for key in table if key not in ingredient_ids and key in added)
    leaving = sorted(key for key in table if key in ingredient_ids and key in removed and key not in added)
    if waiting or leaving:
        parts = []
        if waiting:
            parts.append(f"rows waiting for a pending patch to add their ingredient ({len(waiting)}): {', '.join(waiting)}")
        if leaving:
            parts.append(f"rows of ingredients that a pending patch removes ({len(leaving)}): {', '.join(leaving)}")
        pytest.skip("; ".join(parts))


def test_values_are_finite_and_within_bounds_and_carry_a_source(table):
    none_left((problem for key in sorted(table) if not key.startswith("_") for problem in row_problems(key, table[key])),
              "micronutrient rows that cannot be right")


def test_well_known_foods_are_in_milligrams_per_100_g(table):
    none_left(anchor_problems(table), "figures far from what USDA gives for the food")


def test_the_staples_have_potassium(table, ingredient_ids, applied_numbers):
    if 8 not in applied_numbers:
        pytest.skip("waiting for an 8xx patch (micronutrients) to be applied")
    none_left((key for key in STAPLES if key in ingredient_ids
               and not is_measure((table.get(key) or {}).get("potassium"))),
              "everyday foods without a potassium figure")


# --------------------------------------------------------------------------- #
# Rows that patches not yet applied would write
# --------------------------------------------------------------------------- #

def test_pending_patch_rows_are_sound(pending, ingredient_ids):
    writers = [(patch, rows_written_by(patch)) for patch in pending]
    writers = [(patch, rows) for patch, rows in writers if rows]
    if not writers:
        pytest.skip("no pending patch writes micronutrient rows")
    added, removed = pending_ingredient_changes(pending)
    problems = []
    merged = {}
    for patch, rows in writers:
        for key in sorted(rows):
            row = rows[key]
            if key not in ingredient_ids and key not in added:
                problems.append(f"{patch.name}: {key} is not an ingredient and no pending patch adds it")
            elif key in removed and key not in added:
                problems.append(f"{patch.name}: {key} is removed by a pending patch")
            problems.extend(f"{patch.name}: {problem}" for problem in row_problems(key, row))
            if isinstance(row, dict):
                merged.setdefault(key, {}).update(row)
    problems.extend(anchor_problems(merged))
    none_left(problems, "micronutrient rows in pending patches that cannot be right")
