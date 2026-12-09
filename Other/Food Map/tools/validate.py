"""Validate the Food Map dataset.

    python -X utf8 tools/validate.py                  # errors, then warnings grouped by kind with counts
    python -X utf8 tools/validate.py --verbose        # every warning in full
    python -X utf8 tools/validate.py --json           # the same findings as JSON
    python -X utf8 tools/validate.py --data-dir DIR   # check a copy of the JSON files
    python -X utf8 tools/validate.py --word-lists     # print the pork / alcohol / gelatin word lists

Exit status is 0 when there are no errors and 1 otherwise. Warnings never change
the exit status: they are things a person should look at, not things that break
the app.

What is checked

  Ingredients   required fields and their types, unique kebab-case ids, one-hot
                group_weights, the vocabularies (food groups, forms, tags, contains
                tags), the optional fields aliases / form / non_impact_carbs / source.
                Plausibility (warnings): energy against the macronutrients, fibre or
                sugar above carbs, saturated fat above fat, macros above 100 g,
                cooked grains listed with a dry-weight serving.
  Meals         ids unique across the three meal files and the cookbook pack, every
                category name is a real category, every ingredient id resolves,
                grams > 0, servings >= 1, serving_grams > 0, known source values, and
                for gram recipes that the derived fields agree with the recipe.
                Warnings: an example ingredient whose category the meal does not
                list, the same name twice in one file.
  Micronutrients every key is an ingredient id, values are numbers.
  Schema sync   every category in the data has a serving size in schema.js, every
                category named in DIETS exists, the keto category set in keto.js
                equals DIETS.keto.excludedCategories.
  Restrictions  (warnings) a meal whose name or notes use a pork, alcohol or gelatin
                word carries the tag, lists a tagged ingredient, or lists a stand-in
                for the food the word names (turkey bacon, marshmallow creme).

The vocabularies are read from src/data/schema.js, src/core/restrictions.js and
src/core/keto.js by pattern, so this file cannot drift from the app.

Other tools import this module for the dataset model (load_dataset, load_vocab,
validate_dataset, derive_recipe_fields, recipe_nutrition).
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
import textwrap
import unicodedata
from dataclasses import dataclass, field

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "src", "data")

INGREDIENTS_FILE = "ingredients.json"
MEAL_FILES = ("meals.json", "compositional-meals.json", "corpus-titled-meals.json")
COOKBOOK_FILE = "cookbook-meals.json"
MICRONUTRIENTS_FILE = "micronutrients.json"

# The `source` value each meal file is expected to hold.
MEAL_FILE_SOURCE = {
    "meals.json": "curated",
    "compositional-meals.json": "corpus",
    "corpus-titled-meals.json": "corpus-titled",
    COOKBOOK_FILE: "cookbook",
}
MEAL_SOURCES = ("curated", "corpus", "corpus-titled", "cookbook")

# Used only when schema.js cannot say (it always can today).
STORED_NUTRIENTS_FALLBACK = (
    "calories", "carbs", "protein", "fiber", "fat", "sodium", "sugar", "saturated_fat", "iron",
)

OPTIONAL_INGREDIENT_FIELDS = ("aliases", "form", "non_impact_carbs", "source")

REQUIRED_MEAL_FIELDS = ("id", "name", "ingredient_categories", "example_ingredients", "serving_grams", "source")
OPTIONAL_MEAL_FIELDS = (
    "notes", "cuisine", "diet_compatibility", "frequency", "tags", "contains",
    "ingredients", "servings", "serving_label", "url", "yield_grams",
    # the figures a cookbook card prints, kept beside the recipe they were checked against
    "stated",
)

# A recipe link is an http(s) address. The cookbook pack points at the book that
# sits beside the app, so its rows hold a relative address: a path with no scheme,
# which the app resolves against its own page. Anything with a scheme other than
# http(s) (javascript:, data:) stays an error in every file.
URL_RE = re.compile(r"https?://\S+$")
RELATIVE_URL_RE = re.compile(r"\.{1,2}/[^\s:]+$")

SOURCE_DBS = ("USDA FDC", "label")

KEBAB_RE = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")

# Staple grains are listed at a dry-weight serving (about 45 g). A row whose notes
# say the values are for the cooked food needs a cooked serving, or its
# per-serving figures come out at a third of a real portion.
COOKED_GRAIN_CATEGORIES = ("Whole grains", "Refined grains")
COOKED_RE = re.compile(r"\bcooked\b", re.I)

# An example ingredient used a few grams at a time (garlic, a herb, a spice) does
# not move a meal's numbers, so it is not reported when the meal leaves its
# category out. Butter and oil, at 14 g a serving, do move them.
PINCH_SERVING_GRAMS = 10

# Where the two meanings of "plausible" are drawn.
ENERGY_ABS_KCAL = 30
ENERGY_REL = 0.20
PURE_FAT_KCAL = 905        # 100 g of fat is about 900 kcal; nothing can exceed it
PURE_SALT_SODIUM_MG = 39500  # 100 g of table salt holds about 38,800 mg sodium

# Gross-error bounds for one serving of a gram recipe. tools/recipe_check.py has
# the tighter "have a look" thresholds; these are the ones nothing should cross.
RECIPE_HARD_MAX_KCAL = 2500
RECIPE_HARD_MAX_GRAMS = 1500


# --------------------------------------------------------------------------- #
# Restriction word lists
#
# A meal (name + notes) or an ingredient (name + aliases) that uses one of these
# words is expected to carry the matching `contains` tag. The lists are meant to
# be precise rather than complete: every entry is a word that, on its own, means
# the food is present. Generic words (sausage, ribs, hot dog, punch, cocktail)
# are left out because the dataset has beef, lamb and alcohol-free versions.
# --------------------------------------------------------------------------- #

PORK_WORDS = (
    "pork", "bacon", "ham", "hams", "prosciutto", "pancetta", "guanciale", "lard", "lardons?",
    "chorizo", "salami", "pepperoni", "mortadella", "soppressata", "capicola", "'?nduja",
    "carnitas", "al pastor", "char siu", "chashu", "tonkotsu", "tonkatsu", "katsudon",
    "andouille", "kielbasa", "bratwurst", "spam", "jam[oó]n", "lech[oó]n", "pernil",
    "cochinita", "chicharr[oó]n(?:es)?", "fatback", "morcilla",
    "black pudding", "blood sausage", "boudin", "longganisa", "tocino", "lingui[cç]a",
    "sisig", "baby back", "spare ?ribs", "pigs in (?:a )?blankets?",
)
# "turkey bacon", "beef pepperoni", "no ham": the word is there, the pork is not.
# "a side served with ham": the dish described is the side.
PORK_NOT_AFTER = (
    r"(?:\b(?:turkey|beef|chicken|veal|lamb|duck|venison|halal|vegan|vegetarian|veggie|plant[- ]based|"
    r"meatless|soy|tempeh|tofu|seitan|mushroom|coconut|carrot|eggplant|faux|mock|imitation|"
    r"no|not|without|instead of|in place of)[ -]+"
    r"|\bside\b[^.;]{0,40}\b(?:with|alongside|for|to)\s+)$"
)
PORK_NOT_BEFORE = r"^(?:[ -]free\b)"
PORK_WORD_NOT_BEFORE = {
    "tonkatsu": r"^\s+sauce\b",   # the sauces have no pork in them
    "char siu": r"^\s+sauce\b",
}
# An INGREDIENT whose name or alias says one of these is a stand-in for the real
# thing wherever the word sits ("Marshmallows (halal, beef gelatin)", "Bacon bits,
# imitation"). Meals are not read this way: their notes are long enough for
# "vegetarian" to be about something else.
PORK_SUBSTITUTE = (r"\b(?:halal|kosher|pork[- ]free|vegan|vegetarian|veggie|plant[- ]based|meatless|meat[- ]free|"
                   r"imitation|mock|faux)\b")

ALCOHOL_WORDS = (
    "wine", "wines", "sherry", "mirin", "sake", "shaoxing", "beer", "lager", "guinness",
    "rum", "brandy", "cognac", "bourbon", "whiske?y", "vodka", "gin", "tequila", "mezcal",
    "liqueurs?", "liquor", "marsala", "madeira", "champagne", "prosecco", "vermouth",
    "amaretto", "kahl[uú]a", "grand marnier", "cointreau", "triple sec", "kirsch",
    "calvados", "armagnac", "schnapps", "sambuca", "ouzo", "pernod", "pastis", "absinthe",
    "soju", "makgeolli", "baijiu", "cacha[cç]a", "pisco", "limoncello", "frangelico",
    "baileys", "irish cream", "cr[eè]me de (?:menthe|cassis|cacao|banane|violette)",
    "hard cider", "vin santo", "spirits", "alcohol", "alcoholic", "flamb[eé](?:e?d)?",
)
# "non-alcoholic", "no wine", "sugar in place of mirin"; "for dipping in coffee or wine": the drink is beside the dish.
ALCOHOL_NOT_AFTER = (
    r"(?:(?:\bnon|\bno|\bwithout|\binstead of|\bin place of)[ -]+"
    # "non-alcoholic sparkling wine": the marker may sit a word or two before the drink
    r"|(?:alcohol[- ]free|\bnon[- ]?alcoholic|\bde-?alcoholi[sz]ed|\bzero[- ]alcohol)(?:[ -]+\w+){0,2}[ -]+"
    r"|\b(?:dipping|dunking|dipped|dunked)\s+in\s+(?:\w+\s+or\s+)?)$"
)
# Wine vinegars are not flagged (Halal in this app does not hide them), nor is anything "-free".
ALCOHOL_NOT_BEFORE = r"^(?:[ -]+(?:vinegars?|vinaigrettes?)\b|[ -]free\b)"
ALCOHOL_SUBSTITUTE = r"\b(?:halal|alcohol[- ]free|non[- ]?alcoholic|de-?alcoholi[sz]ed|zero[- ]alcohol)\b"
ALCOHOL_WORD_NOT_AFTER = {
    "beer": r"(?:root|ginger|birch)[ -]+$",   # soft drinks
    "liquor": r"(?:pot|oyster|clam|their|its)[ -]+$",   # pot liquor, oyster liquor: cooking juices
    "sake": r"(?:\bthe|s'|'s|ness)\s+$",       # "for the sake of"
}
ALCOHOL_WORD_NOT_BEFORE = {
    "beer": r"^[ -]+(?:gardens?|halls?)\b",
    "sake":r"^\s+(?:of|nigiri|sashimi|don|maki|rolls?)\b",   # sake is also salmon
    "bourbon": r"^\s+vanilla\b",
    "madeira": r"^\s+cake\b",
    "champagne": r"^\s+(?:mango(?:es)?|grapes?|salad)\b",   # champagne salad is a frozen fruit dessert
    "rum": r"^\s+(?:extract|essence|flavou?r(?:ing)?)\b",
    "brandy": r"^\s+(?:extract|essence|flavou?r(?:ing)?|snaps?)\b",
}

# Only used once restrictions.js has a 'gelatin' tag.
GELATIN_WORDS = (
    "gelatine?", "jell-?o", "marshmallows?", "gummy bears?", "gummies", "gumdrops?", "aspic",
)
GELATIN_NOT_AFTER = (
    r"(?:agar|vegan|vegetarian|beef|bovine|fish|halal|kosher|plant[- ]based|no|without|instead of|in place of)[ -]+$"
)
GELATIN_NOT_BEFORE = r"^(?:[ -]free\b)"
GELATIN_WORD_NOT_BEFORE = {
    "marshmallow": r"^[\s-]+(?:fluff|cr[eè]me|cream|root)\b",   # marshmallow creme is egg white
}
GELATIN_SUBSTITUTE = r"\b(?:halal|kosher|vegan|vegetarian|plant[- ]based|gelatine?[- ]free|agar|pectin)\b"

# Rows that stand in for the food a word names: turkey bacon for bacon, sucuk
# (beef) for a pork sausage, marshmallow creme (egg white) for marshmallows. A
# meal that lists one has put the stand-in where its name or notes say the
# word, so the word does not ask for the tag.
STAND_INS = {
    "pork": ("turkey-bacon", "beef-bacon", "turkey-sausage", "deli-turkey", "sucuk"),
    "gelatin": ("marshmallow-creme",),
}


class WordList:
    """One restriction tag with the words that imply it and the contexts that do not."""

    def __init__(self, tag, words, not_after, not_before, word_not_after=None, word_not_before=None, substitute=None):
        self.tag = tag
        self.words = tuple(words)
        self.pattern = re.compile(r"(?<![\w])(?:" + "|".join(words) + r")(?![\w])", re.I)
        self.not_after = re.compile(not_after, re.I)
        self.not_before = re.compile(not_before, re.I)
        self.word_not_after = {k: re.compile(v, re.I) for k, v in (word_not_after or {}).items()}
        self.word_not_before = {k: re.compile(v, re.I) for k, v in (word_not_before or {}).items()}
        self.substitute = re.compile(substitute, re.I) if substitute else None

    def name_hits(self, text):
        """hits() for an ingredient's name and aliases: nothing when the name marks it as a stand-in."""
        if self.substitute is not None and self.substitute.search(text or ""):
            return []
        return self.hits(text)

    def hits(self, text):
        """The distinct words of this list that `text` uses in a sense that counts."""
        found = []
        for match in self.pattern.finditer(text or ""):
            word = match.group(0).lower()
            before = text[max(0, match.start() - 60):match.start()]
            after = text[match.end():match.end() + 20]
            if self.not_after.search(before) or self.not_before.search(after):
                continue
            skip = False
            for key, guard in self.word_not_after.items():
                if word.startswith(key) and guard.search(before):
                    skip = True
            for key, guard in self.word_not_before.items():
                if word.startswith(key) and guard.search(after):
                    skip = True
            if not skip and word not in found:
                found.append(word)
        return found


WORD_LISTS = {
    "pork": WordList("pork", PORK_WORDS, PORK_NOT_AFTER, PORK_NOT_BEFORE, None, PORK_WORD_NOT_BEFORE, PORK_SUBSTITUTE),
    "alcohol": WordList("alcohol", ALCOHOL_WORDS, ALCOHOL_NOT_AFTER, ALCOHOL_NOT_BEFORE,
                        ALCOHOL_WORD_NOT_AFTER, ALCOHOL_WORD_NOT_BEFORE, ALCOHOL_SUBSTITUTE),
    "gelatin": WordList("gelatin", GELATIN_WORDS, GELATIN_NOT_AFTER, GELATIN_NOT_BEFORE,
                        None, GELATIN_WORD_NOT_BEFORE, GELATIN_SUBSTITUTE),
}


# --------------------------------------------------------------------------- #
# Reading constants out of the JavaScript sources
# --------------------------------------------------------------------------- #

class VocabError(Exception):
    """A constant this tool depends on could not be read from the JS source."""


_JS_STRING = re.compile(r"'((?:[^'\\\n]|\\.)*)'|\"((?:[^\"\\\n]|\\.)*)\"")
_JS_IDENT = re.compile(r"[A-Za-z_$][\w$]*")
_JS_GAP = re.compile(r"[\s,]*")
_JS_COLON = re.compile(r"\s*:\s*")


def _skip_js_string(text, i):
    """Index just past the string literal that starts at text[i]."""
    quote = text[i]
    j = i + 1
    n = len(text)
    while j < n and text[j] != quote:
        if text[j] == "\\":
            j += 1
        j += 1
    return min(j + 1, n)


def _balanced(text, start):
    """The bracketed block opening at text[start], with comments removed."""
    out = []
    depth = 0
    i = start
    n = len(text)
    while i < n:
        ch = text[i]
        pair = text[i:i + 2]
        if pair == "//":
            j = text.find("\n", i)
            i = n if j < 0 else j
            continue
        if pair == "/*":
            j = text.find("*/", i + 2)
            i = n if j < 0 else j + 2
            out.append(" ")
            continue
        if ch in "'\"`":
            j = _skip_js_string(text, i)
            out.append(text[i:j])
            i = j
            continue
        if ch in "[{(":
            depth += 1
        elif ch in "]})":
            depth -= 1
            if depth == 0:
                out.append(ch)
                return "".join(out)
        out.append(ch)
        i += 1
    raise VocabError("unbalanced brackets")


def _unescape(raw):
    return re.sub(r"\\(.)", r"\1", raw)


def _string_value(match):
    return _unescape(match.group(1) if match.group(1) is not None else match.group(2))


_JS_LIST_TOKEN = re.compile(
    r"""\s*(?:(?P<string>'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")|\.\.\.\s*(?P<spread>[A-Za-z_$][\w$]*)|[\[\],])""")
_MAX_SPREAD_DEPTH = 5


def _const_block(sources, name, opener):
    """The literal a top-level `const NAME = [` or `{` opens, comments removed; None when there is none."""
    wrap = r"(?:Object\.freeze\(\s*)?(?:new\s+Set\(\s*)?" if opener == "[" else r"(?:Object\.freeze\(\s*)?"
    pattern = re.compile(r"^(?:export\s+)?const\s+" + re.escape(name) + r"\s*=\s*" + wrap + "(?=" + re.escape(opener) + ")",
                         re.M)
    for source in sources:
        m = pattern.search(source)
        if m:
            return _balanced(source, m.end())
    return None


def _string_list(block, what, sources=(), depth=0):
    """The strings of a JS array literal.

    Besides string literals it may hold `...NAME`, where NAME is another list of
    strings declared in one of `sources` (a list shared by several diets, say).
    Anything else cannot be read by pattern and is an error rather than a guess.
    """
    values = []
    i = 0
    while i < len(block):
        m = _JS_LIST_TOKEN.match(block, i)
        if not m:
            rest = block[i:].strip()
            if not rest:
                break
            raise VocabError(f"{what} is not a plain list of strings (found: {rest[:60]!r}); "
                             f"tools/validate.py reads it by pattern")
        if m.group("string"):
            values.append(_unescape(m.group("string")[1:-1]))
        elif m.group("spread"):
            name = m.group("spread")
            inner = _const_block(sources, name, "[") if depth < _MAX_SPREAD_DEPTH else None
            if inner is None:
                raise VocabError(f"{what} takes in ...{name}, which is not a list of strings declared in the same file; "
                                 f"tools/validate.py reads it by pattern")
            values.extend(_string_list(inner, f"{name} (part of {what})", sources, depth + 1))
        i = m.end()
    return values


def _string_list_value(value, what, sources=()):
    """A property value that is a list of strings: the literal itself or the name of one."""
    if value.startswith("["):
        return _string_list(value, what, sources)
    if _JS_IDENT.fullmatch(value):
        inner = _const_block(sources, value, "[")
        if inner is not None:
            return _string_list(inner, f"{value} (used as {what})", sources, 1)
    raise VocabError(f"{what} is neither a list of strings nor the name of one (found: {value[:60]!r}); "
                     f"tools/validate.py reads it by pattern")


def _object_entries(block, sources=(), depth=0):
    """Top-level (key, value text) pairs of a comment-free JS object literal.

    `...NAME` takes in the entries of another object declared in `sources`. A
    shorthand entry (`{ key, label }`) is returned with an empty value.
    """
    if not block.startswith("{"):
        raise VocabError("expected an object literal")
    entries = []
    i = 1
    n = len(block)
    while i < n:
        i = _JS_GAP.match(block, i).end()
        if i >= n or block[i] == "}":
            break
        if block.startswith("...", i):
            m = _JS_IDENT.match(block, _JS_GAP.match(block, i + 3).end())
            inner = _const_block(sources, m.group(0), "{") if m and depth < _MAX_SPREAD_DEPTH else None
            if inner is None:
                raise VocabError(f"cannot follow the spread near {block[i:i + 30]!r}")
            entries.extend(_object_entries(inner, sources, depth + 1))
            i = m.end()
            continue
        if block[i] in "'\"":
            m = _JS_STRING.match(block, i)
            if not m:
                raise VocabError(f"unreadable key near {block[i:i + 30]!r}")
            key = _string_value(m)
        else:
            m = _JS_IDENT.match(block, i)
            if not m:
                raise VocabError(f"unreadable key near {block[i:i + 30]!r}")
            key = m.group(0)
        i = m.end()
        m = _JS_COLON.match(block, i)
        if not m:
            after = _JS_GAP.match(block, i).end()
            if block[i:after].strip() == "," or (after < n and block[after] == "}"):
                entries.append((key, ""))
                continue
            raise VocabError(f"expected ':' after key {key!r}")
        i = m.end()
        start = i
        nesting = 0     # brackets open inside this value; `depth` counts followed spreads and must survive the scan
        while i < n:
            ch = block[i]
            if ch in "'\"`":
                i = _skip_js_string(block, i)
                continue
            if ch in "[{(":
                nesting += 1
            elif ch in "]})":
                if nesting == 0:
                    break
                nesting -= 1
            elif ch == "," and nesting == 0:
                break
            i += 1
        entries.append((key, block[start:i].strip()))
    return entries


def _read(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def _declaration_end(source, name, path):
    m = re.search(r"^export\s+const\s+" + re.escape(name) + r"\s*=\s*", source, re.M)
    if not m:
        raise VocabError(f"{name} not found in {path}")
    return m.end()


def js_string_array(source, name, path, also=()):
    """`export const NAME = [ 'a', 'b' ]` (also inside new Set(...) or Object.freeze(...)).

    `also` are further source texts in which a list taken in with `...OTHER` may be declared.
    """
    i = _declaration_end(source, name, path)
    m = re.match(r"(?:Object\.freeze\(\s*)?(?:new\s+Set\(\s*)?\[", source[i:])
    if not m:
        raise VocabError(f"{name} in {path} is not a literal array")
    try:
        block = _balanced(source, i + m.end() - 1)
    except VocabError as exc:
        raise VocabError(f"{name} in {path}: {exc}") from None
    return _string_list(block, f"{name} in {path}", (source, *also))


def js_object_block(source, name, path):
    i = _declaration_end(source, name, path)
    m = re.match(r"(?:Object\.freeze\(\s*)?\{", source[i:])
    if not m:
        raise VocabError(f"{name} in {path} is not a literal object")
    try:
        return _balanced(source, i + m.end() - 1)
    except VocabError as exc:
        raise VocabError(f"{name} in {path}: {exc}") from None


@dataclass
class Vocab:
    food_groups: list
    forms: list
    tags: list
    contains_tags: list
    serving_categories: list          # keys of SERVING_GRAMS_BY_CATEGORY
    diets: dict                       # diet key -> category names it excludes
    keto_high_carb: list | None       # None: keto.js builds it from DIETS.keto itself
    stored_nutrients: list
    derived_nutrients: list
    soft_restricted_ids: list | None  # from src/core/meal-rules.js when it exists
    root: str = ROOT

    @property
    def required_ingredient_fields(self):
        return (
            "id", "name", "category", "subcategory", "food_group", "contains", "group_weights",
            "examples", *self.stored_nutrients, "notes", "tags", "serving_grams",
        )

    @property
    def known_ingredient_fields(self):
        return (*self.required_ingredient_fields, *OPTIONAL_INGREDIENT_FIELDS)


def load_vocab(root=ROOT):
    """Read the vocabularies and category tables from the app's own source files."""
    schema_path = os.path.join(root, "src", "data", "schema.js")
    restrictions_path = os.path.join(root, "src", "core", "restrictions.js")
    keto_path = os.path.join(root, "src", "core", "keto.js")
    meal_rules_path = os.path.join(root, "src", "core", "meal-rules.js")
    rel = lambda p: os.path.relpath(p, root).replace("\\", "/")

    for path in (schema_path, restrictions_path, keto_path):
        if not os.path.isfile(path):
            raise VocabError(f"{rel(path)} is missing")
    schema = _read(schema_path)
    restrictions = _read(restrictions_path)
    keto = _read(keto_path)

    nutrient_fields = js_string_array(schema, "NUTRIENT_FIELDS", rel(schema_path))
    derived = js_string_array(schema, "DERIVED_NUTRIENT_FIELDS", rel(schema_path))
    stored = [f for f in nutrient_fields if f not in derived] or list(STORED_NUTRIENTS_FALLBACK)

    try:
        serving_block = js_object_block(schema, "SERVING_GRAMS_BY_CATEGORY", rel(schema_path))
        serving_categories = [key for key, _ in _object_entries(serving_block, (schema,))]
    except VocabError as exc:
        raise VocabError(f"SERVING_GRAMS_BY_CATEGORY in {rel(schema_path)}: {exc}") from None

    diets = {}
    try:
        diet_entries = _object_entries(js_object_block(schema, "DIETS", rel(schema_path)), (schema,))
    except VocabError as exc:
        raise VocabError(f"DIETS in {rel(schema_path)}: {exc}") from None
    for key, value in diet_entries:
        excluded = []
        if value.startswith("{"):
            for sub_key, sub_value in _object_entries(value, (schema,)):
                if sub_key == "excludedCategories":
                    excluded = _string_list_value(sub_value, f"DIETS.{key}.excludedCategories in {rel(schema_path)}",
                                                  (schema,))
        diets[key] = excluded

    # keto.js may spell the set out (then it is compared with DIETS.keto) or build it from DIETS.keto itself.
    keto_set = None
    i = _declaration_end(keto, "KETO_HIGH_CARB_CATEGORIES", rel(keto_path))
    if not re.match(r"new\s+Set\(\s*(?:\[\s*\.\.\.\s*)?DIETS\.keto\.excludedCategories", keto[i:]):
        keto_set = js_string_array(keto, "KETO_HIGH_CARB_CATEGORIES", rel(keto_path), also=(schema,))

    soft = None
    if os.path.isfile(meal_rules_path):
        try:
            soft = js_string_array(_read(meal_rules_path), "SOFT_RESTRICTED_INGREDIENT_IDS", rel(meal_rules_path))
        except VocabError:
            soft = None

    return Vocab(
        food_groups=js_string_array(schema, "FOOD_GROUPS", rel(schema_path)),
        forms=js_string_array(schema, "FORMS", rel(schema_path)),
        tags=js_string_array(schema, "TAGS", rel(schema_path)),
        contains_tags=js_string_array(restrictions, "CONTAINS_TAGS", rel(restrictions_path)),
        serving_categories=serving_categories,
        diets=diets,
        keto_high_carb=keto_set,
        stored_nutrients=stored,
        derived_nutrients=derived,
        soft_restricted_ids=soft,
        root=root,
    )


# --------------------------------------------------------------------------- #
# Dataset
# --------------------------------------------------------------------------- #

class DataError(Exception):
    """A data file is missing or is not readable JSON."""


def parse_json(text, where="JSON"):
    """json.loads that refuses NaN / Infinity and reports duplicate keys.

    Returns (value, duplicate_keys). A duplicate key in a hand-written file means
    one of the two values is silently dropped, so callers treat it as an error.
    """
    duplicates = []

    def pairs(items):
        out = {}
        for key, value in items:
            if key in out and key not in duplicates:
                duplicates.append(key)
            out[key] = value
        return out

    def constant(name):
        raise ValueError(f"{name} is not a JSON number")

    if text.startswith("\ufeff"):
        text = text[1:]
    try:
        value = json.loads(text, object_pairs_hook=pairs, parse_constant=constant)
    except ValueError as exc:
        raise DataError(f"{where}: {exc}") from None
    return value, duplicates


def read_json_file(path, missing=None):
    """Parse one JSON file. `missing` is returned for an absent file unless it is None."""
    if not os.path.isfile(path):
        if missing is not None:
            return missing, []
        raise DataError(f"{path} is missing")
    with open(path, "rb") as handle:
        raw = handle.read()
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise DataError(f"{path} is not UTF-8: {exc}") from None
    return parse_json(text, os.path.basename(path))


@dataclass
class Dataset:
    ingredients: list
    meals: dict                                  # file name -> rows, for the three patchable files
    cookbook: list = field(default_factory=list)
    micronutrients: dict = field(default_factory=dict)
    duplicate_keys: dict = field(default_factory=dict)   # file name -> keys repeated inside one object
    data_dir: str = DATA_DIR

    def meal_rows(self, include_cookbook=True):
        """Yield (file name, row) for every meal record."""
        for name in MEAL_FILES:
            for row in self.meals.get(name) or []:
                yield name, row
        if include_cookbook:
            for row in self.cookbook or []:
                yield COOKBOOK_FILE, row

    def ingredient_index(self):
        return {r["id"]: r for r in self.ingredients if isinstance(r, dict) and isinstance(r.get("id"), str)}


def load_dataset(data_dir=DATA_DIR):
    duplicate_keys = {}

    def load(name, missing=None):
        value, dups = read_json_file(os.path.join(data_dir, name), missing)
        if dups:
            duplicate_keys[name] = dups
        return value

    return Dataset(
        ingredients=load(INGREDIENTS_FILE),
        meals={name: load(name) for name in MEAL_FILES},
        cookbook=load(COOKBOOK_FILE, missing=[]),
        micronutrients=load(MICRONUTRIENTS_FILE, missing={}),
        duplicate_keys=duplicate_keys,
        data_dir=data_dir,
    )


# --------------------------------------------------------------------------- #
# Shared recipe arithmetic
# --------------------------------------------------------------------------- #

def utf8_console():
    """Print UTF-8 whatever the console's code page; meal names hold accented letters."""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError, OSError):
            pass


def fold_name(name):
    """A name without case, accents or punctuation, for telling whether two names are the same."""
    plain = "".join(ch for ch in unicodedata.normalize("NFKD", name) if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]+", " ", plain.lower()).strip()


def is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def round_half_up(value):
    """Round to the nearest whole number, halves upward (what Math.round does in the app)."""
    return int(math.floor(value + 0.5))


def has_recipe(meal):
    return isinstance(meal, dict) and isinstance(meal.get("ingredients"), list) and len(meal["ingredients"]) > 0


def recipe_total_grams(meal):
    return sum(part["grams"] for part in meal["ingredients"]
               if isinstance(part, dict) and is_number(part.get("grams")))


def serving_count(meal):
    """How many servings a recipe makes; anything that is not a count of at least one reads as one, as in the app."""
    servings = meal.get("servings")
    return servings if is_number(servings) and servings >= 1 else 1


def derive_recipe_fields(meal, ingredient_by_id):
    """The fields a gram recipe carries so category filters, colour and search keep working.

    example_ingredients    the recipe's ingredient ids, in order, each once
    ingredient_categories  the categories of those ingredients, in order of first use
    serving_grams          (yield_grams, else the sum of the grams) / servings, rounded
    Ids that do not resolve are kept in example_ingredients and skipped for categories.
    """
    ids = []
    categories = []
    for part in meal.get("ingredients") or []:
        ingredient_id = part.get("ingredientId") if isinstance(part, dict) else None
        if not isinstance(ingredient_id, str):
            continue
        if ingredient_id not in ids:
            ids.append(ingredient_id)
        row = ingredient_by_id.get(ingredient_id)
        category = row.get("category") if isinstance(row, dict) else None
        if isinstance(category, str) and category not in categories:
            categories.append(category)
    servings = serving_count(meal)
    total = meal.get("yield_grams") if is_number(meal.get("yield_grams")) and meal["yield_grams"] > 0 \
        else recipe_total_grams(meal)
    return {
        "example_ingredients": ids,
        "ingredient_categories": categories,
        "serving_grams": round_half_up(total / servings),
    }


def net_carbs_per_100g(ingredient):
    """carbs - fiber - non_impact_carbs, floored at zero (deriveNutrients in schema.js)."""
    carbs = ingredient.get("carbs") or 0
    fiber = ingredient.get("fiber") or 0
    non_impact = ingredient.get("non_impact_carbs") or 0
    return max(0.0, carbs - fiber - non_impact)


def recipe_nutrition(meal, ingredient_by_id):
    """Per-serving figures for a gram recipe.

    Returns a dict with grams, kcal, net_carbs, carbs, protein, fat, fiber (all per
    serving), servings, total_grams, largest (ingredient id, grams) and missing
    (ingredient ids that do not resolve; their grams count towards weight only).
    """
    totals = {"kcal": 0.0, "net_carbs": 0.0, "carbs": 0.0, "protein": 0.0, "fat": 0.0, "fiber": 0.0}
    missing = []
    largest = (None, 0)
    for part in meal.get("ingredients") or []:
        if not isinstance(part, dict) or not is_number(part.get("grams")):
            continue
        grams = part["grams"]
        if grams > largest[1]:
            largest = (part.get("ingredientId"), grams)
        row = ingredient_by_id.get(part.get("ingredientId"))
        if not isinstance(row, dict):
            if part.get("ingredientId") not in missing:
                missing.append(part.get("ingredientId"))
            continue
        scale = grams / 100.0
        totals["kcal"] += scale * (row.get("calories") or 0)
        totals["carbs"] += scale * (row.get("carbs") or 0)
        totals["protein"] += scale * (row.get("protein") or 0)
        totals["fat"] += scale * (row.get("fat") or 0)
        totals["fiber"] += scale * (row.get("fiber") or 0)
        totals["net_carbs"] += scale * net_carbs_per_100g(row)
    servings = serving_count(meal)
    total_grams = recipe_total_grams(meal)
    weight = meal.get("yield_grams") if is_number(meal.get("yield_grams")) and meal["yield_grams"] > 0 else total_grams
    out = {key: value / servings for key, value in totals.items()}
    out.update({
        "grams": weight / servings,
        "servings": servings,
        "total_grams": total_grams,
        "largest": largest,
        "missing": missing,
    })
    return out


# --------------------------------------------------------------------------- #
# Findings
# --------------------------------------------------------------------------- #

@dataclass(frozen=True)
class Issue:
    level: str          # 'error' or 'warning'
    code: str           # stable machine name, e.g. 'ingredient.missing-field'
    where: str          # 'ingredients.json:lard', 'src/data/schema.js'
    message: str
    ids: tuple = ()     # record ids involved, so a patch tool can say which patch touched them
    key: tuple = ()     # identity used to tell a new finding from one that was already there
    subjects: tuple = ()  # what the finding is about, when many findings share a cause and are worth counting by it

    def identity(self):
        return self.key or (self.level, self.code, self.where, self.message)

    def as_dict(self):
        return {"level": self.level, "code": self.code, "where": self.where,
                "message": self.message, "ids": list(self.ids)}


class Report:
    def __init__(self):
        self.issues = []

    def error(self, code, where, message, ids=(), key=()):
        self.issues.append(Issue("error", code, where, message, tuple(ids), tuple(key)))

    def warn(self, code, where, message, ids=(), key=(), subjects=()):
        self.issues.append(Issue("warning", code, where, message, tuple(ids), tuple(key), tuple(subjects)))

    @property
    def errors(self):
        return [i for i in self.issues if i.level == "error"]

    @property
    def warnings(self):
        return [i for i in self.issues if i.level == "warning"]

    def counts(self, level):
        out = {}
        for issue in self.issues:
            if issue.level == level:
                out[issue.code] = out.get(issue.code, 0) + 1
        return out

    @property
    def ok(self):
        return not self.errors


def _where(file_name, row, index):
    rid = row.get("id") if isinstance(row, dict) else None
    return f"{file_name}:{rid}" if isinstance(rid, str) and rid else f"{file_name}[row {index + 1}]"


def _is_str_list(value):
    return isinstance(value, list) and all(isinstance(x, str) for x in value)


def _duplicates(values, fold=False):
    seen = set()
    dups = []
    for value in values:
        key = value.lower() if fold and isinstance(value, str) else value
        if key in seen and value not in dups:
            dups.append(value)
        seen.add(key)
    return dups


# --------------------------------------------------------------------------- #
# Ingredient checks
# --------------------------------------------------------------------------- #

def energy_reading(row):
    """How the stored energy compares with the macronutrients.

    Returns (kind, estimate): kind is None when they agree, 'alcohol' when the row
    is an alcoholic food (ethanol carries energy the macros do not show), 'fibre'
    when the figure is consistent once fibre and non-impact carbs are counted at
    zero instead of 4 kcal/g, and 'unexplained' otherwise.
    """
    kcal = row["calories"]
    high = 4 * row["carbs"] + 4 * row["protein"] + 9 * row["fat"]

    def off(estimate):
        diff = abs(kcal - estimate)
        return diff > ENERGY_ABS_KCAL and diff > ENERGY_REL * max(kcal, estimate)

    if not off(high):
        return None, high
    if "alcohol" in (row.get("contains") or []):
        return "alcohol", high
    non_impact = row.get("non_impact_carbs") if is_number(row.get("non_impact_carbs")) else 0
    low = 4 * max(0.0, row["carbs"] - row["fiber"] - non_impact) + 4 * row["protein"] + 9 * row["fat"]
    if low <= kcal <= high or not off(low):
        return "fibre", high
    return "unexplained", high


def check_ingredient_row(row, vocab, report, where):
    """Every check that needs only the row itself."""
    if not isinstance(row, dict):
        report.error("ingredient.not-an-object", where, "row is not an object")
        return
    rid = row.get("id") if isinstance(row.get("id"), str) else None
    ids = (rid,) if rid else ()
    err = lambda code, message: report.error("ingredient." + code, where, message, ids)
    warn = lambda code, message: report.warn("ingredient." + code, where, message, ids)

    for name in vocab.required_ingredient_fields:
        if name not in row:
            err("missing-field", f'missing required field "{name}"')

    if "id" in row:
        if not isinstance(row["id"], str) or not row["id"]:
            err("bad-id", "id must be a non-empty string")
        elif not KEBAB_RE.fullmatch(row["id"]):
            err("bad-id", f'id "{row["id"]}" is not kebab-case (lower-case letters, digits, single hyphens)')

    for name in ("name", "category", "subcategory", "food_group"):
        if name in row and (not isinstance(row[name], str) or not row[name].strip()):
            err("bad-type", f'"{name}" must be a non-empty string')
    if "notes" in row:
        if not isinstance(row["notes"], str):
            err("bad-type", '"notes" must be a string')
        elif not row["notes"].strip():
            warn("empty-notes", "notes are empty; they should say the state the values are for (raw, cooked, dry, as sold)")

    if isinstance(row.get("food_group"), str) and row["food_group"].strip() and row["food_group"] not in vocab.food_groups:
        err("unknown-food-group", f'food_group "{row["food_group"]}" is not in FOOD_GROUPS')

    for name, allowed, label in (("contains", vocab.contains_tags, "CONTAINS_TAGS"), ("tags", vocab.tags, "TAGS")):
        if name not in row:
            continue
        if not _is_str_list(row[name]):
            err("bad-type", f'"{name}" must be a list of strings')
            continue
        for value in row[name]:
            if value not in allowed:
                err(f"unknown-{name}-tag", f'{name} tag "{value}" is not in {label}')
        for value in _duplicates(row[name]):
            err("duplicate-list-entry", f'"{name}" lists "{value}" twice')

    if "group_weights" in row:
        weights = row["group_weights"]
        if not (isinstance(weights, list) and len(weights) == 3 and all(is_number(w) for w in weights)):
            err("bad-group-weights", "group_weights must be three numbers [animal, plant, dairy]")
        elif sorted(weights) != [0, 0, 1]:
            err("bad-group-weights", f"group_weights must have exactly one 1 and two 0s (got {weights})")

    if "examples" in row:
        if not _is_str_list(row["examples"]) or not all(e.strip() for e in row["examples"]):
            err("bad-type", '"examples" must be a list of non-empty strings')

    numbers_ok = True
    for name in vocab.stored_nutrients:
        if name not in row:
            numbers_ok = False
            continue
        if not is_number(row[name]):
            err("bad-number", f'"{name}" must be a number (got {json.dumps(row[name], ensure_ascii=False)})')
            numbers_ok = False
        elif row[name] < 0:
            err("bad-number", f'"{name}" must be >= 0 (got {row[name]})')
            numbers_ok = False
    for name in vocab.derived_nutrients:
        if name in row:
            err("derived-field-stored", f'"{name}" is worked out when the app loads and must not be stored')

    if "serving_grams" in row and not (is_number(row["serving_grams"]) and row["serving_grams"] > 0):
        err("bad-number", f'"serving_grams" must be a number above 0 (got {json.dumps(row["serving_grams"])})')

    if "aliases" in row:
        aliases = row["aliases"]
        if not _is_str_list(aliases) or not all(a.strip() for a in aliases):
            err("bad-type", '"aliases" must be a list of non-empty strings')
        else:
            for value in _duplicates(aliases, fold=True):
                warn("duplicate-alias", f'alias "{value}" is listed twice')
            if isinstance(row.get("name"), str):
                for value in aliases:
                    if value.strip().lower() == row["name"].strip().lower():
                        warn("alias-is-name", f'alias "{value}" repeats the name')

    if "form" in row and row["form"] not in vocab.forms:
        err("unknown-form", f'form {json.dumps(row["form"], ensure_ascii=False)} is not in FORMS')

    if "non_impact_carbs" in row:
        value = row["non_impact_carbs"]
        if not is_number(value) or value < 0:
            err("bad-number", f'"non_impact_carbs" must be a number >= 0 (got {json.dumps(value)})')
        elif is_number(row.get("carbs")) and value > row["carbs"] + 1e-9:
            err("non-impact-over-carbs",
                f'non_impact_carbs ({value}) is more than carbs ({row["carbs"]}); it is the part of carbs that does not count')

    if "source" in row:
        _check_source(row["source"], err)

    known = set(vocab.known_ingredient_fields)
    for name in row:
        if name not in known and name not in vocab.derived_nutrients:
            warn("unknown-field", f'"{name}" is not a known ingredient field')

    if not numbers_ok:
        return

    kind, estimate = energy_reading(row)
    if kind:
        detail = f'{row["calories"]} kcal stored, {estimate:.0f} from 4*carbs + 4*protein + 9*fat'
        if kind == "unexplained":
            warn("energy-mismatch", detail)
        elif kind == "fibre":
            warn("energy-mismatch-fibre", detail + " (fits once fibre and non-impact carbs are left out)")
        else:
            warn("energy-mismatch-alcohol", detail + " (alcohol carries the rest)")
    if row["fiber"] > row["carbs"] + 1e-9:
        warn("fiber-over-carbs", f'fiber {row["fiber"]} g is more than carbs {row["carbs"]} g')
    if row["sugar"] > row["carbs"] + 1e-9:
        warn("sugar-over-carbs", f'sugar {row["sugar"]} g is more than carbs {row["carbs"]} g')
    if row["saturated_fat"] > row["fat"] + 1e-9:
        warn("satfat-over-fat", f'saturated_fat {row["saturated_fat"]} g is more than fat {row["fat"]} g')
    over = [name for name in ("carbs", "protein", "fat", "fiber", "sugar", "saturated_fat") if row[name] > 100]
    if over:
        warn("macro-over-100", "more than 100 g per 100 g: " + ", ".join(f"{n} {row[n]}" for n in over))
    elif row["carbs"] + row["protein"] + row["fat"] > 101:
        warn("macros-sum-over-100",
             f'carbs + protein + fat = {row["carbs"] + row["protein"] + row["fat"]:.1f} g per 100 g')
    if row["calories"] > PURE_FAT_KCAL:
        warn("energy-over-pure-fat", f'{row["calories"]} kcal per 100 g is more than pure fat')
    if row["sodium"] > PURE_SALT_SODIUM_MG:
        warn("sodium-over-pure-salt", f'{row["sodium"]} mg sodium per 100 g is more than pure salt')
    if (row.get("category") in COOKED_GRAIN_CATEGORIES and isinstance(row.get("notes"), str)
            and COOKED_RE.search(row["notes"]) and is_number(row.get("serving_grams")) and row["serving_grams"] < 100):
        warn("cooked-grain-dry-serving",
             f'notes say cooked but serving_grams is {row["serving_grams"]} (a dry-weight portion)')


def _check_source(source, err):
    if not isinstance(source, dict):
        err("bad-source", '"source" must be an object such as {"db": "USDA FDC", "fdc_id": 173707}')
        return
    db = source.get("db")
    if db not in SOURCE_DBS:
        err("bad-source", f'source.db must be "USDA FDC" or "label" (got {json.dumps(db, ensure_ascii=False)})')
        return
    if db == "USDA FDC":
        fdc_id = source.get("fdc_id")
        if not (isinstance(fdc_id, int) and not isinstance(fdc_id, bool) and fdc_id > 0):
            err("bad-source", f'source.fdc_id must be a whole number (got {json.dumps(fdc_id, ensure_ascii=False)})')
    else:
        note = source.get("note")
        if not (isinstance(note, str) and note.strip()):
            err("bad-source", 'a "label" source needs a "note" naming the product')


def check_ingredients(dataset, vocab, report):
    rows = dataset.ingredients
    if not isinstance(rows, list):
        report.error("ingredient.not-a-list", INGREDIENTS_FILE, "the file must hold a list of rows")
        return {}
    by_id = {}
    first_index = {}
    names = {}
    for index, row in enumerate(rows):
        where = _where(INGREDIENTS_FILE, row, index)
        check_ingredient_row(row, vocab, report, where)
        if not isinstance(row, dict):
            continue
        rid = row.get("id")
        if isinstance(rid, str) and rid:
            if rid in by_id:
                report.error("ingredient.duplicate-id", where,
                             f"duplicate id (first at row {first_index[rid] + 1}, again at row {index + 1})", (rid,))
            else:
                by_id[rid] = row
                first_index[rid] = index
        if isinstance(row.get("name"), str) and isinstance(rid, str):
            names.setdefault(row["name"].strip().lower(), []).append(rid)
    for name, ids in names.items():
        if len(ids) > 1:
            report.warn("ingredient.duplicate-name", INGREDIENTS_FILE,
                        f'the name "{name}" is used by {", ".join(ids)}', ids, key=("ingredient.duplicate-name", name))
    # An alias that is another ingredient's own name sends a search for that
    # ingredient to this one too. (Several rows sharing an alias such as
    # "protein powder" is deliberate and is not reported.)
    alias_owners = {}
    for rid, row in by_id.items():
        for alias in row.get("aliases") or []:
            if isinstance(alias, str) and alias.strip():
                owners = alias_owners.setdefault(alias.strip().lower(), [])
                if rid not in owners:
                    owners.append(rid)
    for alias, owners in alias_owners.items():
        others = [rid for rid in names.get(alias, []) if rid not in owners]
        if others:
            report.warn("ingredient.alias-is-another-name", INGREDIENTS_FILE,
                        f'the alias "{alias}" of {", ".join(owners)} is the name of {", ".join(others)}',
                        owners + others, key=("ingredient.alias-is-another-name", alias))
    return by_id


# --------------------------------------------------------------------------- #
# Meal checks
# --------------------------------------------------------------------------- #

def check_meal_row(row, file_name, vocab, report, where, ingredient_by_id, categories):
    if not isinstance(row, dict):
        report.error("meal.not-an-object", where, "row is not an object")
        return
    mid = row.get("id") if isinstance(row.get("id"), str) else None
    ids = (mid,) if mid else ()
    err = lambda code, message, extra=(): report.error("meal." + code, where, message, ids + tuple(extra))
    warn = lambda code, message: report.warn("meal." + code, where, message, ids)

    for name in REQUIRED_MEAL_FIELDS:
        # a gram recipe states its own weight; the app works the serving out from it
        if name not in row and not (name == "serving_grams" and has_recipe(row)):
            err("missing-field", f'missing required field "{name}"')

    if "id" in row:
        if not isinstance(row["id"], str) or not row["id"]:
            err("bad-id", "id must be a non-empty string")
        elif not KEBAB_RE.fullmatch(row["id"]):
            warn("id-not-kebab", f'id "{row["id"]}" is not kebab-case')
    if "name" in row and (not isinstance(row["name"], str) or not row["name"].strip()):
        err("bad-type", '"name" must be a non-empty string')
    for name in ("notes", "cuisine", "serving_label"):
        if name in row and not isinstance(row[name], str):
            err("bad-type", f'"{name}" must be a string')

    if "ingredient_categories" in row:
        value = row["ingredient_categories"]
        if not _is_str_list(value) or not value:
            err("bad-type", '"ingredient_categories" must be a non-empty list of strings')
        else:
            for category in value:
                if category not in categories:
                    err("unknown-category", f'ingredient_categories names "{category}", which no ingredient uses')
    if "example_ingredients" in row:
        value = row["example_ingredients"]
        if not _is_str_list(value):
            err("bad-type", '"example_ingredients" must be a list of strings')
        else:
            if not value:
                warn("no-example-ingredients", "example_ingredients is empty")
            for ingredient_id in value:
                if ingredient_id not in ingredient_by_id:
                    err("unknown-ingredient", f'example_ingredients lists "{ingredient_id}", which is not an ingredient id',
                        (ingredient_id,))

    # A meal without gram quantities takes its numbers from the categories it
    # lists. An example ingredient whose category is not among them is in the
    # dish by name only: the figures are worked out without it. This is what an
    # ingredient moved to another category leaves behind in the meals that use it.
    if (not has_recipe(row) and _is_str_list(row.get("example_ingredients"))
            and _is_str_list(row.get("ingredient_categories"))):
        listed = set(row["ingredient_categories"])
        outside = {}
        for ingredient_id in row["example_ingredients"]:
            ingredient = ingredient_by_id.get(ingredient_id) or {}
            category = ingredient.get("category")
            serving = ingredient.get("serving_grams")
            if (isinstance(category, str) and category not in listed
                    and not (is_number(serving) and serving <= PINCH_SERVING_GRAMS)):
                outside.setdefault(ingredient_id, category)
        if outside:
            report.warn("meal.example-category-unlisted", where,
                        "example_ingredients lists " + ", ".join(f"{i} ({c})" for i, c in outside.items())
                        + (", whose category is" if len(outside) == 1 else ", whose categories are")
                        + " not in ingredient_categories", ids + tuple(outside),
                        subjects=[f"{i} ({c})" for i, c in outside.items()])

    if "serving_grams" in row and not (is_number(row["serving_grams"]) and row["serving_grams"] > 0):
        err("bad-number", f'"serving_grams" must be a number above 0 (got {json.dumps(row["serving_grams"])})')
    if "yield_grams" in row and not (is_number(row["yield_grams"]) and row["yield_grams"] > 0):
        err("bad-number", f'"yield_grams" must be a number above 0 (got {json.dumps(row["yield_grams"])})')
    if "frequency" in row and not (is_number(row["frequency"]) and row["frequency"] >= 0):
        err("bad-number", f'"frequency" must be a number >= 0 (got {json.dumps(row["frequency"])})')

    if "source" in row:
        if row["source"] not in MEAL_SOURCES:
            err("unknown-source", f'source {json.dumps(row["source"], ensure_ascii=False)} is not one of {", ".join(MEAL_SOURCES)}')
        elif row["source"] != MEAL_FILE_SOURCE.get(file_name, row["source"]):
            warn("source-not-for-file", f'source "{row["source"]}" in a file that holds "{MEAL_FILE_SOURCE[file_name]}" meals')

    for name, allowed, label in (("tags", vocab.tags, "TAGS"), ("contains", vocab.contains_tags, "CONTAINS_TAGS")):
        if name not in row:
            continue
        if not _is_str_list(row[name]):
            err("bad-type", f'"{name}" must be a list of strings')
            continue
        for value in row[name]:
            if value not in allowed:
                err(f"unknown-{name}-tag", f'{name} tag "{value}" is not in {label}')
        for value in _duplicates(row[name]):
            err("duplicate-list-entry", f'"{name}" lists "{value}" twice')
    if "diet_compatibility" in row:
        if not _is_str_list(row["diet_compatibility"]):
            err("bad-type", '"diet_compatibility" must be a list of strings')
        else:
            for value in row["diet_compatibility"]:
                if value not in vocab.diets:
                    warn("unknown-diet", f'diet_compatibility lists "{value}", which is not a key of DIETS')

    if "url" in row:
        url = row["url"]
        beside_the_app = file_name == COOKBOOK_FILE
        if not (isinstance(url, str) and (URL_RE.match(url) or (beside_the_app and RELATIVE_URL_RE.match(url)))):
            err("bad-url", '"url" must be an http or https address'
                           + (', or a relative path such as "../Book.html#card"' if beside_the_app else ""))

    if "ingredients" in row:
        _check_recipe(row, file_name, err, warn, ingredient_by_id)
    elif "servings" in row:
        warn("servings-without-recipe", '"servings" is set but the meal has no gram recipe ("ingredients")')

    known = set(REQUIRED_MEAL_FIELDS) | set(OPTIONAL_MEAL_FIELDS)
    for name in row:
        if name not in known:
            warn("unknown-field", f'"{name}" is not a known meal field')


def _check_recipe(row, file_name, err, warn, ingredient_by_id):
    parts = row["ingredients"]
    if not isinstance(parts, list) or not parts:
        err("bad-recipe", '"ingredients" must be a non-empty list of {"ingredientId", "grams"}')
        return
    sound = True
    seen = []
    for position, part in enumerate(parts, start=1):
        if not isinstance(part, dict):
            err("bad-recipe", f"ingredient {position} is not an object")
            sound = False
            continue
        ingredient_id = part.get("ingredientId")
        if not isinstance(ingredient_id, str) or not ingredient_id:
            err("bad-recipe", f'ingredient {position} has no "ingredientId"')
            sound = False
        elif ingredient_id not in ingredient_by_id:
            err("unknown-ingredient", f'recipe ingredient "{ingredient_id}" is not an ingredient id', (ingredient_id,))
            sound = False
        elif ingredient_id in seen:
            warn("recipe-repeats-ingredient", f'recipe lists "{ingredient_id}" more than once')
        else:
            seen.append(ingredient_id)
        if not (is_number(part.get("grams")) and part["grams"] > 0):
            err("bad-grams", f'ingredient {position} ({ingredient_id}): grams must be a number above 0 '
                             f'(got {json.dumps(part.get("grams"))})')
            sound = False
        for name in part:
            if name not in ("ingredientId", "grams"):
                warn("unknown-field", f'recipe ingredient {position} has an unknown field "{name}"')
    servings = row.get("servings")
    if "servings" not in row:
        err("bad-servings", 'a gram recipe needs "servings"')
        sound = False
    elif not (is_number(servings) and servings >= 1):
        err("bad-servings", f'"servings" must be a number of at least 1 (got {json.dumps(servings)})')
        sound = False
    if not sound:
        return

    # Each file has one writer, and that writer is what brings these fields back in line.
    remedy = ("build the pack again with tools/build_cookbook_pack.py" if file_name == COOKBOOK_FILE
              else "run tools/apply_patches.py, which derives it")
    derived = derive_recipe_fields(row, ingredient_by_id)
    if _is_str_list(row.get("example_ingredients")) and set(row["example_ingredients"]) != set(derived["example_ingredients"]):
        err("recipe-derived-mismatch", f"example_ingredients does not match the recipe's ingredient ids ({remedy})")
    if _is_str_list(row.get("ingredient_categories")) and set(row["ingredient_categories"]) != set(derived["ingredient_categories"]):
        err("recipe-derived-mismatch", "ingredient_categories does not match the categories of the recipe's "
                                       f"ingredients ({remedy})")
    if is_number(row.get("serving_grams")) and abs(row["serving_grams"] - derived["serving_grams"]) > 1:
        warn("recipe-serving-grams", f'serving_grams is {row["serving_grams"]} but the recipe gives '
                                     f'{derived["serving_grams"]} g per serving')

    per = recipe_nutrition(row, ingredient_by_id)
    if per["kcal"] > RECIPE_HARD_MAX_KCAL or per["grams"] > RECIPE_HARD_MAX_GRAMS:
        warn("recipe-implausible", f'one serving is {per["grams"]:.0f} g and {per["kcal"]:.0f} kcal; '
                                   f'check the gram amounts and the number of servings')


def check_meals(dataset, vocab, report, ingredient_by_id):
    categories = {row["category"] for row in ingredient_by_id.values() if isinstance(row.get("category"), str)}
    seen = {}
    for file_name in (*MEAL_FILES, COOKBOOK_FILE):
        rows = dataset.cookbook if file_name == COOKBOOK_FILE else dataset.meals.get(file_name)
        if rows is None:
            continue
        if not isinstance(rows, list):
            report.error("meal.not-a-list", file_name, "the file must hold a list of rows")
            continue
        names = {}
        for index, row in enumerate(rows):
            where = _where(file_name, row, index)
            check_meal_row(row, file_name, vocab, report, where, ingredient_by_id, categories)
            if not isinstance(row, dict):
                continue
            mid = row.get("id")
            if isinstance(mid, str) and mid:
                if mid in seen:
                    report.error("meal.duplicate-id", where, f"duplicate meal id (also in {seen[mid]})", (mid,))
                else:
                    seen[mid] = file_name
                if mid in ingredient_by_id:
                    report.warn("meal.id-also-ingredient", where, "the same id is used by an ingredient", (mid,))
                if isinstance(row.get("name"), str) and row["name"].strip():
                    names.setdefault(fold_name(row["name"]), []).append(mid)
        for folded, ids in names.items():
            if len(ids) > 1:
                report.warn("meal.name-repeated", file_name, f'the name "{folded}" is used by {", ".join(ids)}',
                            ids, key=("meal.name-repeated", file_name, folded))
    return seen


# --------------------------------------------------------------------------- #
# Micronutrients, schema sync, restriction words
# --------------------------------------------------------------------------- #

MICRONUTRIENT_FIELDS = ("potassium", "magnesium")
MICRONUTRIENT_MAX = {"potassium": 60000, "magnesium": 5000}   # potassium chloride itself is about 52,000 mg


def check_micronutrients(dataset, report, ingredient_by_id):
    table = dataset.micronutrients
    if not isinstance(table, dict):
        report.error("micronutrient.not-an-object", MICRONUTRIENTS_FILE, "the file must hold an object keyed by ingredient id")
        return
    for ingredient_id, entry in table.items():
        where = f"{MICRONUTRIENTS_FILE}:{ingredient_id}"
        ids = (ingredient_id,)
        if ingredient_id not in ingredient_by_id:
            report.error("micronutrient.unknown-ingredient", where, "the key is not an ingredient id", ids)
        if not isinstance(entry, dict):
            report.error("micronutrient.bad-entry", where, "the value must be an object", ids)
            continue
        present = [name for name in MICRONUTRIENT_FIELDS if name in entry]
        if not present:
            report.error("micronutrient.bad-entry", where, "neither potassium nor magnesium is given", ids)
        for name in present:
            value = entry[name]
            if not is_number(value) or value < 0:
                report.error("micronutrient.bad-number", where, f'"{name}" must be a number >= 0 (got {json.dumps(value)})', ids)
            elif value > MICRONUTRIENT_MAX[name]:
                report.warn("micronutrient.implausible", where, f"{name} {value} mg per 100 g", ids)
        if "fdc_id" not in entry:
            report.warn("micronutrient.no-source", where, "no fdc_id", ids)
        elif not (isinstance(entry["fdc_id"], int) and not isinstance(entry["fdc_id"], bool) and entry["fdc_id"] > 0):
            report.error("micronutrient.bad-source", where, f'fdc_id must be a whole number (got {json.dumps(entry["fdc_id"])})', ids)
        for name in entry:
            if name not in MICRONUTRIENT_FIELDS and name != "fdc_id":
                report.warn("micronutrient.unknown-field", where, f'"{name}" is not a known field', ids)


def check_schema_sync(dataset, vocab, report, ingredient_by_id):
    schema = "src/data/schema.js"
    by_category = {}
    for row in ingredient_by_id.values():
        if isinstance(row.get("category"), str) and row["category"].strip():
            by_category.setdefault(row["category"], []).append(row["id"])

    serving = set(vocab.serving_categories)
    for category in sorted(by_category):
        if category not in serving:
            members = by_category[category]
            shown = ", ".join(members[:8]) + (f" and {len(members) - 8} more" if len(members) > 8 else "")
            report.error("schema.category-without-serving", schema,
                         f'category "{category}" has no entry in SERVING_GRAMS_BY_CATEGORY (used by {shown})',
                         members, key=("schema.category-without-serving", category))
    for category in vocab.serving_categories:
        if category not in by_category:
            report.warn("schema.serving-category-unused", schema,
                        f'SERVING_GRAMS_BY_CATEGORY lists "{category}", which no ingredient uses',
                        key=("schema.serving-category-unused", category))
    for value in _duplicates(vocab.serving_categories):
        report.error("schema.duplicate-key", schema, f'SERVING_GRAMS_BY_CATEGORY lists "{value}" twice',
                     key=("schema.duplicate-key", value))

    for diet, excluded in vocab.diets.items():
        for category in excluded:
            if category not in by_category:
                report.error("schema.diet-category-missing", schema,
                             f'DIETS.{diet}.excludedCategories names "{category}", which no ingredient uses',
                             key=("schema.diet-category-missing", diet, category))

    if vocab.keto_high_carb is not None:
        if "keto" not in vocab.diets:
            report.error("schema.keto-set-mismatch", schema, "DIETS has no keto entry",
                         key=("schema.keto-set-mismatch", "no-keto"))
        else:
            in_keto_js = set(vocab.keto_high_carb)
            in_schema = set(vocab.diets["keto"])
            only_keto = sorted(in_keto_js - in_schema)
            only_schema = sorted(in_schema - in_keto_js)
            if only_keto or only_schema:
                parts = []
                if only_keto:
                    parts.append("only in keto.js: " + ", ".join(only_keto))
                if only_schema:
                    parts.append("only in schema.js: " + ", ".join(only_schema))
                report.error("schema.keto-set-mismatch", "src/core/keto.js",
                             "KETO_HIGH_CARB_CATEGORIES differs from DIETS.keto.excludedCategories (" + "; ".join(parts) + ")",
                             key=("schema.keto-set-mismatch",))


def soft_restricted_ids(vocab, ingredient_by_id):
    """Flavouring extracts: they carry the alcohol tag but do not hide a meal by themselves."""
    if vocab.soft_restricted_ids is not None:
        return set(vocab.soft_restricted_ids)
    return {rid for rid, row in ingredient_by_id.items()
            if row.get("category") == "Extracts & essences" and "alcohol" in (row.get("contains") or [])}


def listed_ingredient_ids(meal):
    """The ingredients a meal is judged by: its recipe, else its example ingredients."""
    if has_recipe(meal):
        return [p.get("ingredientId") for p in meal["ingredients"] if isinstance(p, dict)]
    value = meal.get("example_ingredients")
    return value if isinstance(value, list) else []


def check_restriction_words(dataset, vocab, report, ingredient_by_id):
    active = [WORD_LISTS[tag] for tag in ("pork", "alcohol", "gelatin") if tag in vocab.contains_tags]
    soft = soft_restricted_ids(vocab, ingredient_by_id)

    for row in ingredient_by_id.values():
        text = " ; ".join([row.get("name") or ""] + [a for a in row.get("aliases") or [] if isinstance(a, str)]) \
            if isinstance(row.get("name"), str) else ""
        contains = row.get("contains") if isinstance(row.get("contains"), list) else []
        for words in active:
            if words.tag in contains:
                continue
            hits = words.name_hits(text)
            if hits:
                report.warn(f"ingredient.{words.tag}-word-untagged", f"{INGREDIENTS_FILE}:{row['id']}",
                            f'name uses "{", ".join(hits)}" but contains has no "{words.tag}"', (row["id"],))

    for file_name, row in dataset.meal_rows():
        if not isinstance(row, dict) or not isinstance(row.get("id"), str):
            continue
        text = " ; ".join(str(row.get(name) or "") for name in ("name", "notes"))
        contains = row.get("contains") if isinstance(row.get("contains"), list) else []
        listed = [ingredient_by_id[i] for i in listed_ingredient_ids(row) if i in ingredient_by_id and i not in soft]
        for words in active:
            if words.tag in contains:
                continue
            if any(words.tag in (ing.get("contains") or []) for ing in listed):
                continue
            if any(ing.get("id") in STAND_INS.get(words.tag, ()) for ing in listed):
                continue
            hits = words.hits(text)
            if hits:
                report.warn(f"meal.{words.tag}-word-untagged", f"{file_name}:{row['id']}",
                            f'name or notes use "{", ".join(hits)}" but the meal neither carries "{words.tag}" '
                            f"nor lists an ingredient that does", (row["id"],))


# --------------------------------------------------------------------------- #
# Whole dataset
# --------------------------------------------------------------------------- #

def validate_dataset(dataset, vocab):
    report = Report()
    for file_name, keys in sorted(dataset.duplicate_keys.items()):
        report.error("file.duplicate-key", file_name,
                     "a key is written twice inside one object (only the last value is kept): " + ", ".join(keys[:10]))
    ingredient_by_id = check_ingredients(dataset, vocab, report)
    check_meals(dataset, vocab, report, ingredient_by_id)
    check_micronutrients(dataset, report, ingredient_by_id)
    check_schema_sync(dataset, vocab, report, ingredient_by_id)
    check_restriction_words(dataset, vocab, report, ingredient_by_id)
    _fold_unknown_fields(report)
    return report


def _fold_unknown_fields(report):
    """One warning per unknown field name and file instead of one per row."""
    groups = {}
    kept = []
    for issue in report.issues:
        if issue.code in ("ingredient.unknown-field", "meal.unknown-field", "micronutrient.unknown-field"):
            file_name = issue.where.split(":", 1)[0].split("[", 1)[0]
            groups.setdefault((issue.code, file_name, issue.message), []).extend(issue.ids)
        else:
            kept.append(issue)
    for (code, file_name, message), ids in groups.items():
        shown = ", ".join(ids[:5]) + (f" and {len(ids) - 5} more" if len(ids) > 5 else "")
        kept.append(Issue("warning", code, file_name, f"{message} (on {len(ids)} rows: {shown})", tuple(ids),
                          (code, file_name, message)))
    report.issues = kept


# --------------------------------------------------------------------------- #
# Command line
# --------------------------------------------------------------------------- #

# Kinds whose ids are worth listing in full even in the short report.
LIST_ALL_IDS = ("-word-untagged",)
SHORT_LIMIT = 8
TALLY_LIMIT = 15


def subject_tally(issues, limit=TALLY_LIMIT):
    """'chocolate-milk (Milk drinks) in 120, ...' for findings that name what they are about; '' when none do."""
    counts = {}
    for issue in issues:
        for subject in issue.subjects:
            counts[subject] = counts.get(subject, 0) + 1
    if not counts:
        return ""
    ranked = sorted(counts.items(), key=lambda item: (-item[1], item[0]))
    shown = ranked if limit is None else ranked[:limit]
    text = ", ".join(f"{subject} in {n}" for subject, n in shown)
    return text + (f", and {len(ranked) - len(shown)} more" if len(shown) < len(ranked) else "")


def dataset_counts(dataset):
    return {
        "ingredients": len(dataset.ingredients) if isinstance(dataset.ingredients, list) else 0,
        "meals": {name: len(dataset.meals.get(name) or []) for name in MEAL_FILES},
        "cookbook": len(dataset.cookbook or []),
        "gram_recipes": sum(1 for _, row in dataset.meal_rows() if has_recipe(row)),
        "micronutrients": len(dataset.micronutrients) if isinstance(dataset.micronutrients, dict) else 0,
    }


def format_report(report, dataset, verbose=False):
    lines = []
    counts = dataset_counts(dataset)
    meals = ", ".join(f"{n} in {name}" for name, n in counts["meals"].items())
    lines.append(f"data: {dataset.data_dir}")
    lines.append(f"  {counts['ingredients']} ingredients; meals: {meals}, {counts['cookbook']} in {COOKBOOK_FILE}; "
                 f"{counts['gram_recipes']} gram recipes; {counts['micronutrients']} micronutrient rows")
    errors = report.errors
    warnings = report.warnings
    lines.append("")
    lines.append(f"ERRORS: {len(errors)}")
    for issue in errors:
        lines.append(f"  [{issue.code}] {issue.where}: {issue.message}")
    lines.append("")
    lines.append(f"WARNINGS: {len(warnings)}" + (f" of {len(report.counts('warning'))} kinds" if warnings else ""))
    by_code = {}
    for issue in warnings:
        by_code.setdefault(issue.code, []).append(issue)
    for code in sorted(by_code):
        group = by_code[code]
        lines.append(f"  {code}: {len(group)}")
        tally = subject_tally(group, None if verbose else TALLY_LIMIT)
        if tally:
            lines.extend(textwrap.wrap("most often: " + tally, width=110, initial_indent="      ",
                                       subsequent_indent="        "))
        if verbose:
            for issue in group:
                lines.append(f"      {issue.where}: {issue.message}")
        elif code.endswith(LIST_ALL_IDS):
            ids = ", ".join(issue.where.split(":", 1)[-1] for issue in group)
            lines.extend(textwrap.wrap(ids, width=110, initial_indent="      ", subsequent_indent="      "))
        else:
            for issue in group[:SHORT_LIMIT]:
                lines.append(f"      {issue.where}: {issue.message}")
            if len(group) > SHORT_LIMIT:
                lines.append(f"      ... {len(group) - SHORT_LIMIT} more (--verbose lists them)")
    lines.append("")
    lines.append(f"RESULT: {'PASS' if not errors else 'FAIL'} ({len(errors)} errors, {len(warnings)} warnings)")
    return "\n".join(lines)


def format_word_lists():
    lines = []
    for tag, words in WORD_LISTS.items():
        lines.append(f"{tag}: " + ", ".join(words.words))
        lines.append(f"  not counted after: {words.not_after.pattern}")
        lines.append(f"  not counted before: {words.not_before.pattern}")
        for key, guard in words.word_not_after.items():
            lines.append(f"  {key}: not counted after {guard.pattern}")
        for key, guard in words.word_not_before.items():
            lines.append(f"  {key}: not counted before {guard.pattern}")
        if words.substitute is not None:
            lines.append(f"  an ingredient is not counted when its name or an alias has: {words.substitute.pattern}")
        if STAND_INS.get(tag):
            lines.append("  a meal is not counted when it lists: " + ", ".join(STAND_INS[tag]))
        lines.append("")
    return "\n".join(lines)


def main(argv=None):
    utf8_console()
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data-dir", default=DATA_DIR, help="folder holding the JSON files (default: src/data)")
    parser.add_argument("--verbose", action="store_true", help="list every warning")
    parser.add_argument("--json", action="store_true", help="print the findings as JSON")
    parser.add_argument("--word-lists", action="store_true", help="print the restriction word lists and exit")
    args = parser.parse_args(argv)

    if args.word_lists:
        print(format_word_lists())
        return 0
    try:
        vocab = load_vocab()
        dataset = load_dataset(args.data_dir)
    except (VocabError, DataError) as exc:
        print(f"cannot validate: {exc}", file=sys.stderr)
        return 2
    report = validate_dataset(dataset, vocab)
    if args.json:
        print(json.dumps({
            "data_dir": dataset.data_dir,
            "counts": dataset_counts(dataset),
            "ok": report.ok,
            "error_counts": report.counts("error"),
            "warning_counts": report.counts("warning"),
            "errors": [issue.as_dict() for issue in report.errors],
            "warnings": [issue.as_dict() for issue in report.warnings],
        }, indent=2, ensure_ascii=False))
    else:
        print(format_report(report, dataset, verbose=args.verbose))
    return 0 if report.ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
