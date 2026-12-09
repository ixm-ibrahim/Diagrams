"""Checks on the other names ("aliases") ingredients are found by, in the data and
in the patches that are not applied yet.

    python -X utf8 tools/run_tests.py data
    python -X utf8 -m pytest -q -rs tests/test_aliases.py

An alias is another name for the same food as its row: courgette for zucchini,
double cream for heavy cream. The search reads an alias the way it reads a name,
so a wrong alias sends a search to the wrong food and its figures. Two mistakes
do that without looking wrong in the file: an alias that is the name of a
different ingredient, and an alias patch that gives one name to two rows. An
alias patch is any patch that adds aliases, with aliases_add or on the rows it
adds, whatever its number.

The checks run on the ingredient table as it will be once every pending patch is
applied, so a clash is caught before it reaches the data, and the file passes
both before and after the patches are applied.

To check a rehearsal copy of the data:

    FOODMAP_DATA_DIR=COPY python -X utf8 -m pytest -q -rs tests/test_aliases.py
"""

from __future__ import annotations

import os
import re
import sys
import unicodedata

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))

import apply_patches as AP  # noqa: E402
import validate as V  # noqa: E402

DATA_DIR = os.environ.get("FOODMAP_DATA_DIR") or V.DATA_DIR
PATCH_DIR = os.environ.get("FOODMAP_PATCH_DIR") or AP.PATCH_DIR
LEDGER = os.environ.get("FOODMAP_LEDGER") or os.path.join(
    DATA_DIR if os.environ.get("FOODMAP_DATA_DIR") else PATCH_DIR, AP.LEDGER_NAME)

# Names people type, and the row each should lead to. Before the rows had
# aliases each of these searches found nothing, only a different food, or the
# right food at the bottom of the list.
EVERYDAY_NAMES = (
    # British / Australian / Indian names
    ("aubergine", "eggplant"), ("rocket", "arugula"), ("spring onion", "scallion"), ("green onion", "scallion"),
    ("capsicum", "bell-pepper-red"), ("beetroot", "beet"), ("swede", "rutabaga"), ("mangetout", "snow-peas"),
    ("coriander", "cilantro"), ("broad beans", "fava-beans"), ("garbanzo", "chickpea"),
    ("double cream", "heavy-cream"), ("single cream", "light-cream"), ("icing sugar", "powdered-sugar"),
    ("caster sugar", "white-sugar"), ("cornflour", "cornstarch"), ("bicarbonate of soda", "baking-soda"),
    ("plain flour", "all-purpose-flour"), ("minced beef", "ground-beef-80-20"), ("gammon", "ham"),
    ("streaky bacon", "bacon"), ("parma ham", "prosciutto"),
    # keto shop terms
    ("almond meal", "almond-flour"), ("ground almonds", "almond-flour"), ("flaxseed meal", "flax-seed"),
    ("linseed", "flax-seed"), ("hemp hearts", "hemp-seed"), ("psyllium husk powder", "psyllium-husk"),
    ("heavy whipping cream", "heavy-cream"), ("granular sweetener", "erythritol"),
    # cuts and forms
    ("rib eye", "beef-ribeye"), ("fillet steak", "beef-tenderloin"), ("chicken stock", "chicken-broth"),
    ("extra virgin olive oil", "olive-oil"), ("evoo", "olive-oil"),
    # asked for by the recipe writers
    ("chourico", "chorizo-spanish"), ("dende", "palm-oil"), ("jamon serrano", "prosciutto"),
    # British / Australian / Indian / American names
    ("maize", "corn"), ("purple cabbage", "cabbage-red"), ("bitter gourd", "bitter-melon"), ("cep", "mushroom-porcini"),
    ("eschalot", "shallot"), ("beef shin", "beef-shank"), ("chicken leg", "chicken-drumstick"),
    ("cornish game hen", "cornish-hen"), ("dried yeast", "yeast-active-dry"), ("shortcrust pastry", "pie-crust"),
    ("instant noodles", "ramen-noodle"), ("risotto rice", "arborio-rice"), ("split red lentils", "masoor-dal"),
    ("black seed", "nigella-seed"), ("sweet soy sauce", "kecap-manis"), ("iodized salt", "salt-table"),
    ("seven spice", "baharat"), ("raw sugar", "turbinado"), ("sugar syrup", "simple-syrup"),
    # names of other languages
    ("matar", "green-peas"), ("camarones", "shrimp"), ("samneh", "ghee"), ("kousa", "zucchini"), ("badam", "almond"),
    ("frijoles negros", "black-beans"), ("pimenton", "paprika-smoked"),
)


# --------------------------------------------------------------------------- #
# Fixtures and helpers
# --------------------------------------------------------------------------- #

def check(condition, message):
    if not condition:
        pytest.fail(message, pytrace=False)


def none_left(items, heading, limit=40):
    items = list(items)
    more = f"\n  ... and {len(items) - limit} more" if len(items) > limit else ""
    check(not items, f"{heading} ({len(items)}):\n  " + "\n  ".join(str(i) for i in items[:limit]) + more)


def words(text):
    """The words of a name the way a search reads them: no case, no accents, no plural "s".

    It is a plainer reading than the app's own (src/core/text-match.js), enough
    to see that "Garbanzo beans" and "garbanzo bean" are one name.
    """
    plain = unicodedata.normalize("NFKD", str(text)).lower()
    plain = "".join(ch for ch in plain if not unicodedata.combining(ch))
    plain = re.sub(r"['\u2019]s\b", "s", plain)
    out = []
    for word in re.findall(r"[^\W_]+", plain):
        if len(word) > 3 and word.endswith("s") and not word.endswith(("ss", "us", "is")):
            word = word[:-1]
        out.append(word)
    return tuple(out)


# Generic names that fit each of the rows that carry them equally: a search for
# one should list them all.
SHARED_ON_PURPOSE = {words("halal bacon")}


def contains_run(haystack, needle):
    """True when the words of `needle` appear in `haystack` next to each other, in order."""
    size = len(needle)
    return size > 0 and any(haystack[i:i + size] == needle for i in range(len(haystack) - size + 1))


def alias_edits(patch, operation):
    """{ingredient id: [aliases]} for one alias operation of a patch; {} when it has none."""
    section = patch.body.get("ingredients") if isinstance(patch.body, dict) else None
    mapping = section.get(operation) if isinstance(section, dict) else None
    if not isinstance(mapping, dict):
        return {}
    edits = {}
    for record_id, values in mapping.items():
        values = [values] if isinstance(values, str) else values
        if isinstance(values, list):
            edits[record_id] = [value for value in values if isinstance(value, str)]
    return edits


def added_aliases(patch):
    """{ingredient id: [aliases]} a patch gives, by aliases_add and on the rows it adds."""
    edits = {record_id: list(values) for record_id, values in alias_edits(patch, "aliases_add").items()}
    section = patch.body.get("ingredients") if isinstance(patch.body, dict) else None
    for row in (section.get("add") if isinstance(section, dict) else None) or []:
        if isinstance(row, dict) and isinstance(row.get("id"), str) and isinstance(row.get("aliases"), list):
            edits.setdefault(row["id"], []).extend(alias for alias in row["aliases"] if isinstance(alias, str))
    return edits


def apply_names_and_aliases(table, patch):
    """Apply what one patch does to names and aliases, in the order the patch tool works in."""
    section = patch.body.get("ingredients") if isinstance(patch.body, dict) else None
    if not isinstance(section, dict):
        return
    for record_id in section.get("remove") or []:
        table.pop(record_id, None)
    for row in section.get("add") or []:
        if isinstance(row, dict) and isinstance(row.get("id"), str):
            aliases = row.get("aliases") if isinstance(row.get("aliases"), list) else []
            table[row["id"]] = {"name": str(row.get("name") or ""), "aliases": [a for a in aliases if isinstance(a, str)]}
    for record_id, fields in (section.get("set") or {}).items():
        if record_id in table and isinstance(fields, dict):
            if isinstance(fields.get("name"), str):
                table[record_id]["name"] = fields["name"]
            if "aliases" in fields:
                value = fields["aliases"]
                table[record_id]["aliases"] = [a for a in value if isinstance(a, str)] if isinstance(value, list) else []
    for record_id, values in alias_edits(patch, "aliases_add").items():
        if record_id in table:
            have = {alias.strip().lower() for alias in table[record_id]["aliases"]}
            table[record_id]["aliases"] += [v for v in values if v.strip().lower() not in have]
    for record_id, values in alias_edits(patch, "aliases_remove").items():
        if record_id in table:
            gone = {value.strip().lower() for value in values}
            table[record_id]["aliases"] = [a for a in table[record_id]["aliases"] if a.strip().lower() not in gone]


@pytest.fixture(scope="module")
def rows():
    return V.load_dataset(DATA_DIR).ingredient_index()


@pytest.fixture(scope="module")
def patches():
    return [patch for patch in (AP.load_patch(path) for path in AP.list_patch_files(PATCH_DIR)) if patch.usable]


@pytest.fixture(scope="module")
def applied_ids():
    return {entry["id"] for entry in AP.read_ledger(LEDGER)}


@pytest.fixture(scope="module")
def table(rows, patches, applied_ids):
    """{id: {"name", "aliases"}} once every pending patch is applied: the data the next search will see."""
    result = {}
    for record_id, row in rows.items():
        aliases = row.get("aliases") if isinstance(row.get("aliases"), list) else []
        result[record_id] = {"name": str(row.get("name") or ""), "aliases": [a for a in aliases if isinstance(a, str)]}
    for patch in patches:
        if patch.id not in applied_ids:
            apply_names_and_aliases(result, patch)
    return result


@pytest.fixture(scope="module")
def alias_patches(patches):
    """The patches that add aliases, applied or not."""
    return [patch for patch in patches if any(added_aliases(patch).values())]


def need_alias_patch(alias_patches, applied_ids):
    if not any(patch.id in applied_ids for patch in alias_patches):
        pytest.skip("waiting for a patch that adds aliases to be applied")


# --------------------------------------------------------------------------- #
# Every alias, wherever it came from
# --------------------------------------------------------------------------- #

def test_no_alias_is_the_name_of_another_ingredient(table):
    # Typing the name of one food must not list a different food as if it were
    # the same thing.
    by_name = {}
    for record_id, row in table.items():
        by_name.setdefault(words(row["name"]), []).append(record_id)
    clashes = []
    for record_id, row in table.items():
        for alias in row["aliases"]:
            others = [owner for owner in by_name.get(words(alias), []) if owner != record_id]
            if others:
                clashes.append(f'{record_id}: alias "{alias}" is the name of {", ".join(others)}')
    none_left(clashes, "aliases that are another ingredient's name")


def test_no_row_lists_an_alias_twice(table):
    repeats = []
    for record_id, row in table.items():
        seen = set()
        for alias in row["aliases"]:
            key = words(alias)
            if key in seen:
                repeats.append(f'{record_id}: "{alias}"')
            seen.add(key)
    none_left(repeats, "aliases a row lists twice (plural, accent or case aside)")


# --------------------------------------------------------------------------- #
# The alias patches
# --------------------------------------------------------------------------- #

def test_alias_patches_write_plain_lower_case_text(alias_patches):
    # The search ignores case, so capitals only make the same alias possible twice.
    if not alias_patches:
        pytest.skip("no patch in the patch folder adds aliases yet")
    odd = []
    for patch in alias_patches:
        for record_id, values in added_aliases(patch).items():
            for alias in values:
                if not alias.strip() or alias != alias.strip() or alias != alias.lower() or "  " in alias:
                    odd.append(f'{patch.id}: {record_id}: {alias!r}')
    none_left(odd, "aliases that are empty, padded with spaces or not lower case")


def test_alias_patches_give_no_name_to_two_foods(alias_patches, table):
    # A few aliases are shared on purpose ("protein powder" on every protein
    # powder, "halal bacon" on each pork-free bacon). Otherwise what an alias
    # patch adds is the name of one food and must lead to one row.
    if not alias_patches:
        pytest.skip("no patch in the patch folder adds aliases yet")
    holders = {}
    for record_id, row in table.items():
        for alias in row["aliases"]:
            holders.setdefault(words(alias), set()).add(record_id)
    shared = []
    for patch in alias_patches:
        for record_id, values in added_aliases(patch).items():
            for alias in values:
                # An alias a later patch took off the row again is no longer this row's.
                if record_id not in holders.get(words(alias), set()) or words(alias) in SHARED_ON_PURPOSE:
                    continue
                others = sorted(holders[words(alias)] - {record_id})
                if others:
                    shared.append(f'{patch.id}: "{alias}" on {record_id} is also an alias of {", ".join(others)}')
    none_left(shared, "aliases an alias patch gives to a second row")


def test_pending_alias_patches_name_rows_that_exist(alias_patches, table, applied_ids):
    # Only the patches still to be applied: a row an applied patch named may since
    # have been merged into another.
    pending = [patch for patch in alias_patches if patch.id not in applied_ids]
    if not pending:
        pytest.skip("no patch that adds aliases is waiting to be applied")
    missing = []
    for patch in pending:
        for operation in ("aliases_add", "aliases_remove"):
            for record_id in alias_edits(patch, operation):
                if record_id not in table:
                    missing.append(f"{patch.id}: {operation}: {record_id}")
    none_left(missing, "alias edits for ingredients that are not in the table once the patches are applied")


# --------------------------------------------------------------------------- #
# Once an alias patch is applied
# --------------------------------------------------------------------------- #

def test_everyday_names_reach_their_ingredient(alias_patches, applied_ids, rows):
    need_alias_patch(alias_patches, applied_ids)
    unreached = []
    for typed, record_id in EVERYDAY_NAMES:
        row = rows.get(record_id)
        if row is None:
            continue   # the row was merged into another or renamed; the pair no longer applies
        texts = [row["name"]] + list(row.get("aliases") or [])
        if not any(contains_run(words(text), words(typed)) for text in texts):
            unreached.append(f'"{typed}" does not find {record_id} ({row["name"]})')
    none_left(unreached, "everyday names that no longer lead to their ingredient")


def test_an_alias_does_not_point_at_figures_for_another_form(alias_patches, applied_ids, rows):
    need_alias_patch(alias_patches, applied_ids)
    wrong = []
    # The isolate has its own row, with less than half the carbohydrate of the 80% powder.
    if "whey-protein-isolate" in rows and "whey-protein-powder" in rows:
        for alias in rows["whey-protein-powder"].get("aliases") or []:
            if words(alias) in (words("whey isolate"), words("wpi")):
                wrong.append(f'whey-protein-powder still answers to "{alias}"')
    # Dried kombu is several times as concentrated as the fresh kelp the row describes.
    kombu = rows.get("kombu")
    if kombu and "fresh" in str(kombu.get("notes") or "").lower():
        for alias in kombu.get("aliases") or []:
            if "dried" in words(alias):
                wrong.append(f'kombu holds values for fresh kelp but answers to "{alias}"')
    none_left(wrong, "aliases that lead to the figures of a different form of the food")
