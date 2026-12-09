"""Checks on the cookbook meal pack and on tools/build_cookbook_pack.py, which builds it.

    python -X utf8 -m pytest -q -rs tests/test_cookbook.py
    FOODMAP_DATA_DIR=<a copy of src/data> python -X utf8 -m pytest -q -rs tests/test_cookbook.py

Nothing here hard-codes a count or a number from the book: the expectations are
worked out from the book, the conversion tables and the ingredient table as
they are when the tests run. The tests of how a line is read use a small book
written in this file, so they do not move when the real one is edited.
"""

import json
import math
import os
import re
import statistics
import sys
import urllib.parse

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))

import build_cookbook_pack as B  # noqa: E402

DATA_DIR = os.environ.get("FOODMAP_DATA_DIR") or B.DATA_DIR
USING_A_COPY = bool(os.environ.get("FOODMAP_DATA_DIR"))
PATCH_420 = os.path.join(B.PATCH_DIR, "420-cookbook-ingredients.json")
MEAL_TAGS = {"breakfast", "lunch", "dinner", "snack", "dessert"}
ROW_KEYS = {"id", "name", "source", "ingredients", "servings", "serving_label", "url", "notes", "tags", "frequency",
            "stated", "ingredient_categories", "example_ingredients", "serving_grams"}
STORED_NUTRIENTS = ("calories", "carbs", "protein", "fiber", "fat", "sodium", "sugar", "saturated_fat", "iron")


def none_left(items, what):
    items = list(items)
    assert not items, f"{len(items)} {what}:\n  " + "\n  ".join(map(str, items[:40]))


@pytest.fixture(scope="module")
def book_text():
    if not os.path.isfile(B.BOOK_PATH):
        pytest.skip("the cookbook HTML is not beside the Food Map folder")
    with open(B.BOOK_PATH, encoding="utf-8") as handle:
        return handle.read()


@pytest.fixture(scope="module")
def built(book_text):
    return B.build(data_dir=DATA_DIR)


@pytest.fixture(scope="module")
def table():
    """Every ingredient row the build can see: the table, and rows that pending 4xx patch files add."""
    rows, pending = B.load_ingredients(DATA_DIR)
    return {**pending, **rows}


@pytest.fixture(scope="module")
def tables():
    return B.load_tables()


# --------------------------------------------------------------------------- #
# The book is read whole
# --------------------------------------------------------------------------- #

def test_every_card_of_the_book_is_read(book_text, built):
    in_the_file = len(re.findall(r'<details\b[^>]*\bclass="recipe"', book_text))
    cards = [r.card for r in built.results]
    assert in_the_file > 0 and len(cards) == in_the_file
    assert len({c.id for c in cards}) == len(cards), "two cards share an id"
    none_left((c.id for c in cards if not (c.title and c.makes and c.strip_label and c.base_label)),
              "cards without a title, a Makes line, a nutrition strip or a base label")
    none_left((c.id for c in cards if not all(math.isfinite(v) and v >= 0 for v in c.stated.values())),
              "cards whose printed numbers are not numbers")


def test_every_card_is_in_the_pack_or_listed_as_left_out(built):
    included = [r.record["id"] for r in built.results if r.included]
    left_out = built.excluded_document()["excluded"]
    assert sorted(included + [e["id"] for e in left_out]) == sorted("kb-" + r.card.id for r in built.results)
    assert len(set(included)) == len(included)
    none_left((e["id"] for e in left_out if not e["reason"].strip()), "cards left out without a reason")
    none_left((e["id"] for e in left_out if set(e["stated"]) != {"kcal", "net", "protein", "fat", "fiber"}),
              "cards left out without the printed numbers")
    assert built.excluded_document()["cards"] == len(built.results)
    assert built.excluded_document()["included"] == len(included)


# --------------------------------------------------------------------------- #
# The numbers
# --------------------------------------------------------------------------- #

def net_carbs_per_100g(row):
    """carbs - fiber - non-impact carbs, as the app derives it; erythritol and allulose count in full even
    before the category patch has written that on their rows."""
    non_impact = row.get("non_impact_carbs")
    if non_impact is None and row["id"] in ("erythritol", "allulose"):
        non_impact = 100
    return max(0.0, row["carbs"] - row["fiber"] - (non_impact or 0))


def per_serving(row, table):
    kcal = sum(p["grams"] / 100 * table[p["ingredientId"]]["calories"] for p in row["ingredients"])
    net = sum(p["grams"] / 100 * net_carbs_per_100g(table[p["ingredientId"]]) for p in row["ingredients"])
    return kcal / row["servings"], net / row["servings"]


def test_recipes_in_the_pack_reproduce_the_printed_numbers(built, table):
    wrong = []
    for row in built.rows:
        kcal, net = per_serving(row, table)
        stated = row["stated"]
        if abs(kcal - stated["kcal"]) > max(B.KCAL_ABSOLUTE, B.KCAL_RELATIVE * stated["kcal"]) + 1e-6:
            wrong.append(f'{row["id"]}: {kcal:.0f} kcal per serving, the card prints {stated["kcal"]}')
        if abs(net - stated["net"]) > B.NET_CARBS_ABSOLUTE + 1e-6:
            wrong.append(f'{row["id"]}: {net:.1f} g net carbs per serving, the card prints {stated["net"]}')
    none_left(wrong, "recipes in the pack outside 15% (or 15 kcal) and 1.0 g net carbs of their card")


def test_cards_left_out_do_miss_their_printed_numbers(built, table):
    kept_out_for_nothing = []
    for result in built.excluded:
        if result.record is None:
            assert result.recipe.problems or "serving" in result.reason, result.card.id
            continue
        kcal, net = per_serving(result.record, table)
        stated = result.card.stated
        if (abs(kcal - stated["kcal"]) <= max(B.KCAL_ABSOLUTE, B.KCAL_RELATIVE * stated["kcal"])
                and abs(net - stated["net"]) <= B.NET_CARBS_ABSOLUTE):
            kept_out_for_nothing.append(result.card.id)
    none_left(kept_out_for_nothing, "cards left out although their numbers are within the tolerance")


def test_most_of_the_book_reads_and_agrees(built):
    """A broken conversion table shows up here first: most cards stop matching at once."""
    cards = len(built.results)
    unread = [r.card.id for r in built.results if r.recipe.problems and not r.recipe.problems[0].startswith("not a recipe")]
    assert len(unread) <= cards * 0.05, f"{len(unread)} of {cards} cards have a line the tables cannot read: {unread}"
    assert len(built.rows) >= cards * 0.75, f"only {len(built.rows)} of {cards} cards reproduce their printed numbers"
    kcal, net = built.differences()
    assert statistics.median(abs(d) for d, _ in kcal) <= 5.0, "the typical energy difference is above 5%"
    assert statistics.median(abs(d) for d, _ in net) <= 0.5, "the typical net-carb difference is above 0.5 g"


# --------------------------------------------------------------------------- #
# The rows
# --------------------------------------------------------------------------- #

def test_rows_have_the_shape_the_app_reads(built, table, book_text):
    book_url = "../" + urllib.parse.quote(os.path.basename(B.BOOK_PATH), safe="")
    anchors = set(re.findall(r'<details\b[^>]*\bclass="recipe"[^>]*\bid="([^"]+)"', book_text))
    cards = {r.card.id: r.card for r in built.results}
    wrong = []
    for row in built.rows:
        rid = row.get("id", "?")
        card_id = rid[3:]
        if set(row) - {"contains"} != ROW_KEYS:
            wrong.append(f"{rid}: keys {sorted((set(row) - {'contains'}) ^ ROW_KEYS)} are missing or unexpected")
            continue
        if not (rid.startswith("kb-") and card_id in anchors):
            wrong.append(f"{rid}: the id is not kb-<card id>")
            continue
        if row["source"] != "cookbook" or row["frequency"] != 1:
            wrong.append(f"{rid}: source or frequency")
        if row["url"] != f"{book_url}#{card_id}":
            wrong.append(f'{rid}: url {row["url"]!r} is not the card in the book next door')
        if not (isinstance(row["name"], str) and row["name"].strip()):
            wrong.append(f"{rid}: no name")
        if not (isinstance(row["notes"], str) and row["notes"].strip() and "\n" not in row["notes"]):
            wrong.append(f"{rid}: notes are not one line")
        if not (isinstance(row["serving_label"], str) and row["serving_label"].strip()):
            wrong.append(f"{rid}: no serving label")
        if not (isinstance(row["servings"], (int, float)) and not isinstance(row["servings"], bool) and row["servings"] >= 1):
            wrong.append(f'{rid}: servings {row["servings"]!r}')
            continue
        if not row["tags"] or not set(row["tags"]) <= MEAL_TAGS or len(set(row["tags"])) != len(row["tags"]):
            wrong.append(f'{rid}: tags {row["tags"]}')
        stated = cards[card_id].stated
        if set(row["stated"]) != set(stated) or any(abs(row["stated"][k] - stated[k]) > 1e-9 for k in stated):
            wrong.append(f"{rid}: stated is not what the card prints")
        parts = row["ingredients"]
        if not parts or any(set(p) != {"ingredientId", "grams"} for p in parts):
            wrong.append(f"{rid}: ingredients are not a list of ingredientId and grams")
            continue
        ids = [p["ingredientId"] for p in parts]
        if len(set(ids)) != len(ids):
            wrong.append(f"{rid}: an ingredient is listed twice")
        if any(not (isinstance(p["grams"], (int, float)) and p["grams"] > 0) for p in parts):
            wrong.append(f"{rid}: a gram amount is not above 0")
        unknown = [i for i in ids if i not in table]
        if unknown:
            wrong.append(f"{rid}: {unknown} are neither in the ingredient table nor added by a 4xx patch")
            continue
        if row["example_ingredients"] != ids:
            wrong.append(f"{rid}: example_ingredients is not the recipe's ingredient ids")
        categories = list(dict.fromkeys(table[i]["category"] for i in ids))
        if row["ingredient_categories"] != categories:
            wrong.append(f"{rid}: ingredient_categories is not the categories of the recipe's ingredients")
        each = sum(p["grams"] for p in parts) / row["servings"]
        if row["serving_grams"] != int(math.floor(each + 0.5)):
            wrong.append(f'{rid}: serving_grams {row["serving_grams"]} is not the batch divided by the servings ({each:.1f})')
    none_left(wrong, "problems in the pack's rows")


RESTRICTIONS_JS = os.path.join(ROOT, "src", "core", "restrictions.js")
# The book's "Without" words and the tag each one means in the app.
AVOID_MEANS = {"gluten": "gluten", "nuts": "tree_nut", "eggs": "eggs", "dairy": "dairy", "meat": "meat"}
# Wording on a card that names an allergen, written here apart from the conversion tables, so that a table entry
# that stops reading one of these words shows up as a recipe the restriction no longer hides.
ALLERGEN_WORDS = {
    "sesame": r"\bsesame\b|\beverything seasoning\b",
    "dairy": r"(?<!peanut )(?<!almond )(?<!nut )(?<!seed )(?<!cocoa )(?<!cacao )(?<!coconut )\bbutter\b|\bghee\b"
             r"|\bparmesan\b|\bmozzarella\b|\bricotta\b|\bcheddar\b|\bcream cheese\b",
    "tree_nut": r"\balmond (?:flour|meal)\b|\bpecans?\b|\bwalnuts?\b|\bhazelnuts?\b",
    "gluten": r"\bvital wheat gluten\b",
}


def tags_of_record(row, table):
    tags = set(row.get("contains") or [])
    for part in row["ingredients"]:
        tags.update(table[part["ingredientId"]].get("contains") or [])
    return tags


def test_contains_holds_known_tags_only_and_adds_to_the_counted_ones(built, table):
    with open(RESTRICTIONS_JS, encoding="utf-8") as handle:
        block = re.search(r"CONTAINS_TAGS\s*=\s*\[(.*?)\]", handle.read(), re.S).group(1)
    known_tags = set(re.findall(r"'([a-z_]+)'", block))
    wrong = []
    for row in built.rows:
        if "contains" not in row:
            continue
        own = row["contains"]
        counted = set().union(*(table[p["ingredientId"]].get("contains") or [] for p in row["ingredients"]))
        if not own or own != sorted(set(own)):
            wrong.append(f'{row["id"]}: contains {own} is empty, unsorted or repeats a tag')
        if set(own) - known_tags:
            wrong.append(f'{row["id"]}: {sorted(set(own) - known_tags)} are not restriction tags of the app')
        if set(own) & counted:
            wrong.append(f'{row["id"]}: {sorted(set(own) & counted)} are already carried by a counted ingredient')
    none_left(wrong, "problems in the pack's contains")


def test_every_allergen_a_card_states_hides_its_recipe(built, table):
    """A line left out of the numbers (a topping with no quantity, an optional line, the other half of 'olive oil
    or butter') is still on the card, and so is the card's own 'Without' list: a restriction must hide the
    recipe as it would a hand-written meal that lists the food."""
    missing = []
    for result in built.results:
        if not result.included:
            continue
        row, card_ = result.record, result.card
        have = tags_of_record(row, table)
        for word in (card_.attrs.get("data-avoid") or "").split():
            if word in AVOID_MEANS and AVOID_MEANS[word] not in have:
                missing.append(f'{row["id"]}: the card is not for "{word}" avoiders, the record has no {AVOID_MEANS[word]}')
        for heading, lines in card_.lists:
            if heading.strip().lower() not in ("ingredients", "options"):
                continue
            for line in lines:
                text = B.normalize(line)
                for tag, pattern in ALLERGEN_WORDS.items():
                    if re.search(pattern, text, re.I) and tag not in have:
                        missing.append(f'{row["id"]}: "{line}" names {tag}, the record does not carry it')
    none_left(missing, "allergens on a card that its recipe does not carry")


@pytest.mark.parametrize("record_id, tag", [
    ("kb-psyllium-buns", "sesame"), ("kb-fathead-bagels", "sesame"), ("kb-challah", "sesame"),
    ("kb-souffle-pancakes", "dairy"),
])
def test_recipes_whose_card_lists_an_allergen_carry_it(built, table, record_id, tag):
    row = next((r for r in built.rows if r["id"] == record_id), None)
    if row is None:
        pytest.skip(f"{record_id} is not in the pack")
    assert tag in tags_of_record(row, table)


def test_pasta_is_a_main_dish_and_bread_is_filed_by_the_book(built):
    cards = {"kb-" + r.card.id: r.card for r in built.results}
    wrong = []
    for row in built.rows:
        card = cards[row["id"]]
        filed = set((card.attrs.get("data-cat") or "").split())
        if card.attrs.get("data-type") == "pasta":
            if set(row["tags"]) != {"lunch", "dinner"}:
                wrong.append(f'{row["id"]}: pasta tagged {row["tags"]}')
        else:
            if ("breakfast" in filed) != ("breakfast" in row["tags"]):
                wrong.append(f'{row["id"]}: breakfast tag does not follow the book ({sorted(filed)})')
            if not set(row["tags"]) & {"breakfast", "snack", "lunch", "dinner"}:
                wrong.append(f'{row["id"]}: bread with no meal to go with: {row["tags"]}')
    none_left(wrong, "rows whose tags do not follow the book's filing")


def test_the_build_is_repeatable(built):
    again = B.build(data_dir=DATA_DIR)
    assert B.to_json(again.rows) == B.to_json(built.rows)
    assert B.to_json(again.excluded_document()) == B.to_json(built.excluded_document())


# --------------------------------------------------------------------------- #
# The files on disk
# --------------------------------------------------------------------------- #

def test_files_on_disk_are_what_the_tool_builds(built):
    pack_path = os.path.join(DATA_DIR, B.PACK_FILE)
    excluded_path = (os.path.join(DATA_DIR, B.EXCLUDED_FILE_IN_COPY) if USING_A_COPY
                     else os.path.join(B.TABLE_DIR, B.EXCLUDED_FILE))
    on_disk = []
    if os.path.isfile(pack_path):
        with open(pack_path, encoding="utf-8") as handle:
            on_disk = json.load(handle)
    if not built.ready:
        waiting = sorted(set(built.pending_used.values())) + (["the patch that marks " + ", ".join(built.assumed_non_impact)
                                                               + " as non-impact"] if built.assumed_non_impact else [])
        if on_disk:
            assert B.to_json(on_disk) == B.to_json(built.rows), "the pack on disk was built from other data"
        pytest.skip("the pack is built after the pending data patches are applied (" + "; ".join(waiting) + ")")
    remedy = "run: python -X utf8 tools/build_cookbook_pack.py" + (f' --data-dir "{DATA_DIR}"' if USING_A_COPY else "")
    assert on_disk, f"{pack_path} is empty although the data is ready; {remedy}"
    assert B.to_json(on_disk) == B.to_json(built.rows), f"{pack_path} is not what the tool builds now; {remedy}"
    assert os.path.isfile(excluded_path), f"{excluded_path} is missing; {remedy}"
    with open(excluded_path, encoding="utf-8") as handle:
        assert B.to_json(json.load(handle)) == B.to_json(built.excluded_document()), \
            f"{excluded_path} is not what the tool builds now; {remedy}"


# --------------------------------------------------------------------------- #
# The conversion tables
# --------------------------------------------------------------------------- #

def test_tables_name_only_known_ingredients_and_cards(built, table, tables):
    units = tables.units
    unknown = [f"units.json {section}: {key}" for section in ("cup_grams", "count_grams", "ml_grams")
               for key in units.get(section, {}) if key != "about" and key not in table]
    unknown += [f'ingredient-map.json "{e.source}": {i}' for e in tables.entries
                for i in ([e.id] if e.id else list(e.mix or {})) if i not in table]
    cards = {r.card.id for r in built.results}
    unknown += [f'bases.json "{b["match"]}": card {b["card"]}' for b in tables.bases if b["card"] not in cards]
    none_left(unknown, "names in the conversion tables that match nothing")
    none_left((f"{section}: {key}" for section in ("cup_grams", "count_grams") for key, row in units[section].items()
               if not (isinstance(row, dict) and any(isinstance(v, (int, float)) and v > 0 for v in row.values()))),
              "table rows without a weight")


def test_every_table_row_says_where_its_figure_comes_from(tables):
    none_left((f"{section}: {key}" for section in ("cup_grams", "count_grams")
               for key, row in tables.units[section].items() if not str(row.get("from", "")).strip()),
              "cup or count weights without a source")


# --------------------------------------------------------------------------- #
# How a line is read (a small book written here)
# --------------------------------------------------------------------------- #

def card(card_id, makes, strip, lines, heading="Ingredients", kind="bread", filed="loaf", avoid=""):
    items = "".join(f"<li>{line}</li>" for line in lines)
    return (f'<details class="recipe" id="{card_id}" data-base="G" data-kcal="100" data-protein="5" data-net="2" '
            f'data-fat="5" data-fiber="1" data-type="{kind}" data-cat="{filed}" data-avoid="{avoid}" open>'
            f'<summary class="rtoggle"><h3>{card_id} title</h3><span class="tag">Test base</span></summary>'
            f'<div class="facts"><span>Makes <b>{makes}</b></span><span>Time <b>5 min</b></span></div>'
            f'<div class="nutri"><span class="nl">{strip}</span><span><b>100</b> kcal</span></div>'
            f'<div class="cols"><div><h4>{heading}</h4><ul>{items}</ul></div>'
            f'<div><h4>Method</h4><ol><li>Mix 2 cups of everything.</li></ol></div></div></details>')


SMALL_BOOK = "\n".join([
    card("master-blend", "2 cups (~220 g)", "Per ¼ cup (27.5 g)", [
        "1 cup (120 g) vital wheat gluten",
        "1 cup (100 g) super-fine blanched almond flour (buy this one; 5 g more does no harm)",
    ]),
    card("sandwich-loaf", "1 loaf, 16 slices", "Per slice", [
        "1 cup (110 g) master blend",
        "2 tsp sugar or honey (the yeast eats it; under 0.5 g net per slice even if it didn't)",
        "1 tsp (6 g) salt",
        "1 cup (240 ml) warm water, 105–110°F, starting with ¾ cup",
        "2 large eggs, room temperature",
        "2 tbsp (28 g) butter, melted, or olive oil",
        "Optional: 1 tsp baking powder as insurance on the rise",
    ]),
    card("less-water", "8 rolls or 2 small loaves", "Per roll", [
        "1 batch loaf dough made with ¼ cup less water, plus:",
        "2 egg yolks",
        "½ tsp baking powder (optional lift)",
        "3 quarts water + 1 tbsp baking soda, for the boil",
        "To serve: 4 tbsp butter",
        "Butter for the pan",
        "Egg wash: 1 egg white + 1 tbsp water",
    ]),
    card("half-batch", "about 40 crackers", "Per 5 crackers", [
        "½ batch loaf dough",
        "6 tbsp (85 g) butter, melted, plus 1 tbsp for the skillet",
        "¼ tsp salt, pepper",
        "1 stick butter",
    ]),
    card("changed-base", "6 bagels", "Per bagel", [
        "1 batch loaf dough with 1 cup (70 g) almond flour and 1 tsp baking powder (a sturdier ratio), "
        "swapping ¼ cup of the water for ¼ cup sour cream (or yogurt)",
    ]),
    card("plainer-base", "6 bagels", "Per bagel", [
        "1 batch loaf dough, risen in the bowl 30 minutes, without the salt",
    ]),
    card("two-ways", "12 sticks or 4 buns", "Per bun", [
        "Plain version: 1 cup (100 g) almond flour, 1 large egg",
        "Bun version: 1 cup (120 g) vital wheat gluten, 3 large egg whites",
        "Pick one: ¾ cup blueberries · ½ cup pecans",
        "1 medium head cauliflower (about 1½ lb), or 4 cups riced",
        "1 tbsp butter or olive oil",
    ]),
    card("no-such-thing", "4 servings", "Per serving", [
        "1 cup (100 g) almond flour",
        "2 tbsp powdered unicorn horn",
    ]),
    card("no-list", "a jar goes a long way", "Per teaspoon (3 g)", ["½ tsp per cup of flour"], heading="Uses"),
])


@pytest.fixture(scope="module")
def reader(tables):
    return B.Reader(B.parse_book(SMALL_BOOK), tables)


def grams(recipe):
    return {ingredient_id: round(value, 2) for ingredient_id, value in recipe.amounts.items()}


def test_a_printed_weight_wins_and_a_remark_is_not_a_weight(reader):
    loaf = reader.recipe("sandwich-loaf")
    assert not loaf.problems
    got = grams(loaf)
    assert got["vital-wheat-gluten"] == 60 and got["almond-flour"] == 50, "half of the 220 g blend"
    assert got["white-sugar"] == 8.4, "2 tsp of sugar, not the 0.5 g of the remark; honey is the alternative"
    assert "honey" not in got
    assert got["salt-table"] == 6
    assert got["water"] == 240, "240 ml; the temperature and 'starting with 3/4 cup' are not amounts"
    assert got["egg-whole"] == 100
    assert got["butter"] == 28 and "olive-oil" not in got
    assert "baking-powder" not in got, "an optional line is left out"
    assert loaf.servings == 16 and loaf.serving_label == "slice"


def test_a_base_is_expanded_and_changed_as_the_line_says(reader):
    rolls = reader.recipe("less-water")
    assert not rolls.problems
    got = grams(rolls)
    assert got["water"] == 240 - 60 + 15, "the loaf's water less a quarter cup, plus the tablespoon in the egg wash"
    assert got["vital-wheat-gluten"] == 60 and got["egg-whole"] == 100
    assert got["egg-yolk"] == 34 and got["egg-white"] == 33
    assert "baking-soda" not in got and "baking-powder" not in got
    assert got["butter"] == 28, "only the loaf's butter: 'to serve' and 'for the pan' are left out"
    assert rolls.servings == 8
    left = " | ".join(rolls.left_out)
    assert "for the boil" in left and "To serve" in left and "Butter for the pan" in left and "optional" in left

    bagels = reader.recipe("changed-base")
    assert not bagels.problems, bagels.problems
    got = grams(bagels)
    assert got["almond-flour"] == 70, "'with 1 cup (70 g) almond flour' sets the amount, and the printed weight wins"
    assert got["baking-powder"] == 4.6, "an ingredient the base does not have is added"
    assert got["water"] == 180 and got["sour-cream"] == 57.5, "a quarter cup of water gives way to sour cream"
    assert got["vital-wheat-gluten"] == 60, "the rest of the base is untouched"

    plainer = reader.recipe("plainer-base")
    assert not plainer.problems, plainer.problems
    assert "salt-table" not in plainer.amounts and grams(plainer)["water"] == 240

    crackers = reader.recipe("half-batch")
    assert not crackers.problems
    got = grams(crackers)
    assert got["vital-wheat-gluten"] == 30 and got["water"] == 120
    assert got["butter"] == 14 + 85 + 14 + 113, "half the loaf's, the 85 g, 'plus 1 tbsp', and a stick"
    assert got["salt-table"] == 3 + 1.5
    assert "black-pepper" not in got and any("pepper" in note for note in crackers.left_out)
    assert crackers.servings == 8, "40 crackers, 5 to a serving"


def test_the_version_the_strip_names_is_the_one_counted(reader):
    buns = reader.recipe("two-ways")
    assert not buns.problems
    got = grams(buns)
    assert got == {"vital-wheat-gluten": 120, "egg-white": 99, "cauliflower": 428, "butter": 14}, got
    assert buns.servings == 4, "'12 sticks or 4 buns' makes 4 buns"
    assert any("Plain version" in note for note in buns.left_out)
    assert any("Pick one" in note for note in buns.left_out), "a free choice the strip does not name is left out"


def test_a_line_the_tables_cannot_read_stops_the_card(reader):
    stopped = reader.recipe("no-such-thing")
    assert stopped.problems and "unicorn" in stopped.problems[0]
    empty = reader.recipe("no-list")
    assert empty.problems and empty.problems[0].startswith("not a recipe")


def test_servings_follow_the_strip(reader, tables):
    blend = reader.recipe("master-blend")
    assert blend.servings == pytest.approx(220 / 27.5)
    assert blend.serving_label == "serving (¼ cup)"
    more = B.Reader(B.parse_book("\n".join([
        card("a", "3 baguettes (about 36 one-inch slices)", "Per 1-inch slice", ["1 cup (100 g) almond flour"]),
        card("b", "one 9×13 sheet (12 pieces) or 20 tots", "Per 4 tots or 1 piece", ["1 cup (100 g) almond flour"]),
        card("c", "1 batch (one 12-inch pizza)", "Per ⅛ batch", ["1 cup (100 g) almond flour"]),
        card("d", "about 30 wrappers, 4 servings", "Per 8 dumplings with chicken filling", ["1 cup (100 g) almond flour"]),
        card("e", "1 package (7–8 oz) ≈ 1–2 servings", "Per 100 g serving", ["1 package shirataki noodles"]),
        card("f", "4 thin pancakes (one serving)", "Per serving, all 4", ["1 cup (100 g) almond flour"]),
    ])), tables)
    assert [more.recipe(i).servings for i in "abcd"] == [36, 5, 8, 4]
    assert more.recipe("e").servings == pytest.approx(7.5 * 28.35 / 100), "the package's weight comes from the Makes line"
    assert more.recipe("f").servings == 1


def test_a_card_states_what_its_uncounted_lines_and_its_avoid_list_name(tables, table):
    topped = B.parse_book(card("topped", "1 loaf, 8 slices", "Per slice", [
        "1 cup (100 g) almond flour",
        "1 tsp cream of tartar",
        "2 tbsp olive oil or melted butter",
        "Sesame seeds",
        "Optional: 1 tsp vital wheat gluten",
    ], avoid="eggs nuts yeast"))
    recipe = B.Reader(topped, tables).recipe("topped")
    assert not recipe.problems
    assert "butter" not in recipe.amounts and "sesame-seed" not in recipe.amounts
    stated = B.stated_contains(topped[0], tables, table, list(recipe.amounts))
    # butter from the alternative, sesame from the line with no quantity, gluten from the optional line, eggs
    # from the avoid list; tree_nut is carried by the counted almond flour, cream of tartar is not cream, and
    # yeast is no restriction
    assert stated == ["dairy", "eggs", "gluten", "sesame"], stated
    assert B.mentioned_ids(tables, "1 tsp cream of tartar") == ["cream-of-tartar"]


# --------------------------------------------------------------------------- #
# The patch that adds the book's ingredients
# --------------------------------------------------------------------------- #

def test_patch_420_adds_whole_rows_that_no_other_patch_adds():
    if not os.path.isfile(PATCH_420):
        pytest.skip("patch 420 has been folded into the data")
    with open(PATCH_420, encoding="utf-8") as handle:
        patch = json.load(handle)
    assert patch["id"] == "420-cookbook-ingredients"
    rows = patch["ingredients"]["add"]
    ids = [row["id"] for row in rows]
    assert len(set(ids)) == len(ids)
    wrong = []
    for row in rows:
        missing = [k for k in ("name", "category", "subcategory", "food_group", "contains", "group_weights", "examples",
                               "notes", "tags", "serving_grams", "source", *STORED_NUTRIENTS) if k not in row]
        if missing:
            wrong.append(f'{row["id"]}: no {", ".join(missing)}')
            continue
        if sorted(row["group_weights"]) != [0, 0, 1]:
            wrong.append(f'{row["id"]}: group_weights')
        if any(not isinstance(row[k], (int, float)) or row[k] < 0 for k in STORED_NUTRIENTS):
            wrong.append(f'{row["id"]}: a nutrient is not a number')
        source = row["source"]
        if not ((source.get("db") == "USDA FDC" and isinstance(source.get("fdc_id"), int))
                or (source.get("db") == "label" and str(source.get("note", "")).strip())):
            wrong.append(f'{row["id"]}: source names neither a USDA record nor a label')
    none_left(wrong, "incomplete rows in patch 420")
    none_left((key for key in patch.get("micronutrients", {}) if key not in ids), "micronutrient rows for other ingredients")
    elsewhere = {}
    for name in sorted(os.listdir(B.PATCH_DIR)):
        if re.fullmatch(r"\d{3}-[\w.-]+\.json", name) and name != os.path.basename(PATCH_420):
            with open(os.path.join(B.PATCH_DIR, name), encoding="utf-8") as handle:
                section = json.load(handle).get("ingredients") or {}
            for row in section.get("add") or []:
                elsewhere[row.get("id")] = name
    none_left((f"{i} (also in {elsewhere[i]})" for i in ids if i in elsewhere), "ids that another patch adds too")
