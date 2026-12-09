"""Build the cookbook meal pack from The Keto Bread & Pasta Book.

    python -X utf8 tools/build_cookbook_pack.py                    # build, check against the printed numbers, write
    python -X utf8 tools/build_cookbook_pack.py --report           # every card: computed against printed
    python -X utf8 tools/build_cookbook_pack.py --explain naan     # every line of one card and what became of it
    python -X utf8 tools/build_cookbook_pack.py --check            # write nothing; exit 1 if the files on disk are stale
    python -X utf8 tools/build_cookbook_pack.py --data-dir DIR     # work on a copy of src/data (both outputs go there)

Run it again whenever the book changes, and after data patches that touch an
ingredient the book uses (tools/apply_patches.py says when).

It will not write a pack that names ingredients the table does not hold yet
(rows that only a pending patch file adds): apply the patches first. Exit
status: 0 done, 1 stale files (--check), 2 an input cannot be read, 3 the data
is not ready.

What it reads
    ../The Keto Bread & Pasta Book.html      the recipe cards (--book to point elsewhere); never written
    src/data/ingredients.json                nutrients per 100 g, plus the rows that pending 4xx patch files add
    tools/cookbook/units.json                cups, spoons, counts, cup weights
    tools/cookbook/ingredient-map.json       the book's wording -> Food Map ingredient ids
    tools/cookbook/bases.json                doughs and blends that other cards build on

What it writes
    src/data/cookbook-meals.json             one gram recipe per card that reproduces its printed numbers
    tools/cookbook/excluded.json             the cards left out, with both sets of numbers and the reason

How a card becomes a recipe
    Every ingredient line becomes an ingredient id and grams. A weight the book
    prints ("1 cup (120 g)") is used as it stands; otherwise spoons, cups and
    counts are converted with units.json. "1 batch loaf dough" is replaced by
    the ingredients of the card that makes it, with the changes the line states
    ("made with 1/4 cup less water"). Optional lines, "to serve" lines, cooking
    water and lines with no quantity are left out. Where a card describes several
    versions, the one its printed numbers name is taken ("Per za'atar manakish").
    Water counts toward the weight of the batch.

What the restrictions see
    A line left out of the numbers is still on the card. Every ingredient that
    any ingredient line names (optional lines, toppings with no quantity, the
    other half of "olive oil or melted butter", another version) and every
    allergen in the card's own "Without" list (data-avoid) go into the record's
    `contains`, less the tags its counted ingredients already carry, so that a
    restriction hides the recipe as it would a hand-written meal listing them.

The check
    Per serving, energy must be within 15 percent or 15 kcal of the card and net
    carbs within 1.0 g. A card that misses, or has a line the tables cannot
    read, goes to excluded.json instead of the pack. Nothing here adjusts a
    single recipe: a wrong conversion is fixed in the tables for every card.
"""

from __future__ import annotations

import argparse
import html
import json
import math
import os
import re
import statistics
import sys
import urllib.parse
from dataclasses import dataclass, field

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "src", "data")
TABLE_DIR = os.path.join(ROOT, "tools", "cookbook")
PATCH_DIR = os.path.join(ROOT, "tools", "data-patches")
BOOK_PATH = os.path.join(os.path.dirname(ROOT), "The Keto Bread & Pasta Book.html")

INGREDIENTS_FILE = "ingredients.json"
PACK_FILE = "cookbook-meals.json"
EXCLUDED_FILE = "excluded.json"
EXCLUDED_FILE_IN_COPY = "cookbook-excluded.json"

KCAL_RELATIVE = 0.15
KCAL_ABSOLUTE = 15.0
NET_CARBS_ABSOLUTE = 1.0

# Erythritol and allulose are carbohydrate on a label and none of it counts. A
# table whose rows do not say so yet (non_impact_carbs arrives with a data patch)
# would read every sweetened card as sugared, so the figure is assumed here and
# the build reports that it was.
NON_IMPACT_UNTIL_PATCHED = {"erythritol": 100.0, "allulose": 100.0}

MEAL_TAG_ORDER = ("breakfast", "lunch", "dinner", "snack", "dessert")

FRACTION_CHARS = {
    "½": 0.5, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 0.25, "¾": 0.75, "⅕": 0.2, "⅙": 1 / 6,
    "⅛": 0.125, "⅜": 0.375, "⅝": 0.625, "⅞": 0.875,
}
WORD_NUMBERS = {"a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "eight": 8, "ten": 10,
                "twelve": 12}

NUM = r"\d+(?:\.\d+)?(?:\s*[–-]\s*\d+(?:\.\d+)?)?"
UNIT_FORMS = {
    "cup": "cup", "cups": "cup",
    "tbsp": "tbsp", "tablespoon": "tbsp", "tablespoons": "tbsp",
    "tsp": "tsp", "teaspoon": "tsp", "teaspoons": "tsp",
    "quart": "quart", "quarts": "quart", "ml": "ml", "l": "l",
    "g": "g", "kg": "kg", "oz": "oz", "ounce": "oz", "ounces": "oz", "lb": "lb", "lbs": "lb", "pound": "lb", "pounds": "lb",
    "pinch": "pinch", "pinches": "pinch",
    "packet": "packet", "packets": "packet", "stick": "stick", "sticks": "stick", "sprig": "sprig", "sprigs": "sprig",
    "clove": "clove", "cloves": "clove", "head": "head", "heads": "head", "bunch": "bunch", "bunches": "bunch",
    "package": "package", "packages": "package", "pouch": "pouch", "pouches": "pouch", "can": "can", "cans": "can",
    "batch": "batch", "batches": "batch", "scoop": "scoop", "scoops": "scoop",
}
VOLUME_UNITS = ("cup", "tbsp", "tsp", "quart")
WEIGHT_UNITS = ("g", "kg", "oz", "lb")
SIZES = ("small", "medium", "large")
UNIT_RE = "|".join(sorted(map(re.escape, UNIT_FORMS), key=len, reverse=True))
QUANTITY_AHEAD = r"(?=(?:about\s+)?(?:\d|pinch\b))"
PART_RE = re.compile(
    rf"^(?:about\s+)?(?:(?P<num>{NUM})\s*|(?=pinch))(?:(?P<size>{'|'.join(SIZES)})\s+)?"
    rf"(?:(?P<unit>{UNIT_RE})\b\.?)?\s*(?:of\s+)?(?P<rest>.*)$", re.I | re.S)
PAREN_TOKEN = re.compile(r"⟦(\d+)⟧")
PRINTED_WEIGHT_RE = re.compile(
    r"^\s*(?:about\s+|~\s*)?(?:\d+(?:\.\d+)?\s*(?:cups?|tbsp|tsp|oz|lb)\s*[,/]\s*)?(?:about\s+)?(\d+(?:\.\d+)?)\s*(g|ml)\b", re.I)

# Words that say what part of a dish a labelled line is, not which version of it.
LABEL_GENERIC = {"filling", "fillings", "icing", "topping", "toppings", "glaze", "egg", "wash", "pan", "for", "the",
                 "your", "version"}
# Words of a nutrition strip that name a portion or a component, never a variant.
STRIP_GENERIC = {"per", "serving", "with", "of", "a", "an", "the", "and", "or", "only", "in", "all", "both", "before",
                 "each", "filling", "topping", "icing", "crust", "sauce", "plain", "iced", "slice", "piece", "batch",
                 "cup", "g", "as", "is", "sheet", "noodle"}
MEASURE_AFTER_NUMBER = r"(?:\s*(?:g|kg|oz|lb|ml|inch|inches|quart|quarts|cups?|tbsp|tsp|min|hr)\b|-|×|\s*x\s*\d)"


class BuildError(Exception):
    """The inputs cannot be read at all (a missing file, a table that does not parse)."""


# --------------------------------------------------------------------------- #
# Text
# --------------------------------------------------------------------------- #

def plain_text(fragment):
    """An HTML fragment as one line of text."""
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", fragment))).strip()


def normalize(text):
    """Numbers as decimals, plain quotes and spaces, so one set of patterns reads every line."""
    text = text.replace("\u00a0", " ").replace("\u202f", " ").replace("\u2009", " ")
    text = text.replace("’", "'").replace("‘", "'").replace("“", "").replace("”", "").replace('"', "")

    def mixed(match):
        whole = float(match.group(1)) if match.group(1) else 0.0
        return f"{whole + FRACTION_CHARS[match.group(2)]:.4f}".rstrip("0").rstrip(".")

    text = re.sub(r"(?:(\d+)\s*)?([" + "".join(FRACTION_CHARS) + "])", mixed, text)
    text = re.sub(r"(?<![\d/.])(\d+)\s+(\d)/(\d)(?![\d/])", lambda m: f"{int(m.group(1)) + int(m.group(2)) / int(m.group(3)):g}", text)
    text = re.sub(r"(?<![\d/.])(\d)/(\d)(?![\d/])", lambda m: f"{int(m.group(1)) / int(m.group(2)):.4f}".rstrip("0").rstrip("."), text)
    # An oven or water temperature is not an amount of anything.
    text = re.sub(r"(?:,\s*)?(?:about\s+)?\d+(?:\s*[–-]\s*\d+)?\s*°\s*[FC]\b", "", text)
    return re.sub(r"\s+", " ", text).strip()


def number(text):
    """'2', '0.75', or a range such as '2–4' (its midpoint)."""
    parts = [float(p) for p in re.split(r"\s*[–-]\s*", text.strip()) if p]
    return sum(parts) / len(parts)


def stem(word):
    word = word.lower().strip("'")
    if word.endswith("ies") and len(word) > 4:
        return word[:-3] + "y"
    if word.endswith("s") and not word.endswith("ss") and len(word) > 3:
        return word[:-1]
    return word


def stems(text):
    return {stem(w) for w in re.findall(r"[a-zà-ÿ][a-zà-ÿ']*", text.lower())}


def mask_parentheses(text):
    """Replace every (...) by a token, so commas and 'or' inside a remark do not split a line."""
    held = []

    def keep(match):
        held.append(match.group(1))
        return f"⟦{len(held) - 1}⟧"

    previous = None
    while previous != text:            # innermost first; the book does not nest, but a card could
        previous = text
        text = re.sub(r"\(([^()]*)\)", keep, text)
    return text, held


def unmasked(text):
    return re.sub(r"\s+", " ", PAREN_TOKEN.sub(" ", text)).strip(" ,;")


PART_SEPARATOR = re.compile(
    r"(,\s*(?:plus\s+|and\s+)?|\s+\+\s+|\s+and\s+|\s+plus\s+|\s+with\s+|\s+mixed with\s+|\s+stirred into\s+)" + QUANTITY_AHEAD, re.I)


def split_parts(text):
    """A stretch of a line as [(joiner, part)]: it is cut wherever a comma, '+', 'and', 'plus' or 'with' is
    followed by a new quantity. The joiner of a part is 'plus', 'with', 'and', 'comma', or '' for the first."""
    bits = PART_SEPARATOR.split(text)
    parts = [("", bits[0].strip())]
    for index in range(1, len(bits), 2):
        separator = bits[index].lower()
        if "plus" in separator or "+" in separator:
            joiner = "plus"
        elif re.search(r"\b(?:with|into)\b", separator):
            joiner = "with"
        else:
            joiner = "and" if "and" in separator else "comma"
        parts.append((joiner, bits[index + 1].strip()))
    return [(joiner, part) for joiner, part in parts if part]


def clean_number(value):
    """95.0 -> 95, 7.30 -> 7.3: the numbers as the book prints them."""
    value = round(float(value), 4)
    return int(value) if value == int(value) else value


# --------------------------------------------------------------------------- #
# The book
# --------------------------------------------------------------------------- #

@dataclass
class Card:
    id: str
    title: str
    line: int
    attrs: dict
    base_label: str
    makes: str
    strip_label: str
    lists: list            # [(heading, [line, ...])] from the card's first column, lists only

    @property
    def stated(self):
        a = self.attrs
        return {"kcal": float(a["data-kcal"]), "net": float(a["data-net"]), "protein": float(a["data-protein"]),
                "fat": float(a["data-fat"]), "fiber": float(a["data-fiber"])}

    @property
    def portion(self):
        """The strip's label without its leading 'Per'."""
        return re.sub(r"^per\s+", "", self.strip_label.strip(), flags=re.I)


def parse_book(text):
    """Every <details class="recipe"> card of the book, in page order."""
    cards = []
    for match in re.finditer(r'<details\b[^>]*\bclass="recipe"[^>]*>', text):
        depth, position = 1, match.end()
        while depth:
            step = re.compile(r"<(/?)details\b").search(text, position)
            if not step:
                raise BuildError(f"the card at line {text.count(chr(10), 0, match.start()) + 1} is never closed")
            depth += -1 if step.group(1) else 1
            position = step.end()
        body = text[match.end():position]
        attrs = dict(re.findall(r'([\w-]+)="([^"]*)"', match.group(0)))
        missing = [name for name in ("id", "data-kcal", "data-protein", "data-net", "data-fat", "data-fiber") if name not in attrs]
        line = text.count("\n", 0, match.start()) + 1
        if missing:
            raise BuildError(f"the card at line {line} has no {', '.join(missing)}")

        def first(pattern):
            found = re.search(pattern, body, re.S)
            return plain_text(found.group(1)) if found else ""

        columns = body[body.find('<div class="cols">'):] if '<div class="cols">' in body else ""
        lists, heading = [], None
        for piece in re.finditer(r"<h4[^>]*>(.*?)</h4>|<ul[^>]*>(.*?)</ul>", columns, re.S):
            if piece.group(1) is not None:
                heading = plain_text(piece.group(1))
            elif heading is not None:
                lists.append((heading, [plain_text(item) for item in re.findall(r"<li[^>]*>(.*?)</li>", piece.group(2), re.S)]))
        cards.append(Card(
            id=attrs["id"], title=first(r"<h3[^>]*>(.*?)</h3>"), line=line, attrs=attrs,
            base_label=first(r'<span class="tag">(.*?)</span>'),
            makes=re.sub(r"^Makes\s*", "", first(r'<div class="facts">\s*<span>(.*?)</span>')),
            strip_label=first(r'<span class="nl">(.*?)</span>'), lists=lists))
    return cards


# --------------------------------------------------------------------------- #
# Tables
# --------------------------------------------------------------------------- #

@dataclass
class MapEntry:
    pattern: re.Pattern
    id: str | None = None
    mix: dict | None = None
    skip: str | None = None
    cup_grams: float | None = None
    raw_to_cooked: float | None = None
    source: str = ""


@dataclass
class Tables:
    units: dict
    entries: list
    bases: list

    def find_ingredient(self, text):
        """The entry whose wording appears first in the text; of several at that place, the longest."""
        best = None
        for entry in self.entries:
            found = entry.pattern.search(text)
            if found and (best is None or (found.start(), -len(found.group(0))) < (best[1].start(), -len(best[1].group(0)))):
                best = (entry, found)
        return best

    def find_base(self, text):
        best = None
        for base in self.bases:
            found = base["pattern"].search(text)
            if found and (best is None or found.start() < best[1].start()):
                best = (base, found)
        return best

    def cup_grams(self, entry, text):
        if entry.cup_grams:
            return entry.cup_grams
        row = self.units.get("cup_grams", {}).get(entry.id)
        if not isinstance(row, dict):
            return None
        words = stems(text)
        for key, value in row.items():
            if key not in ("g", "from") and stem(key) in words:
                return value
        return row.get("g")

    def count_grams(self, entry, unit, size):
        row = self.units.get("count_grams", {}).get(entry.id)
        if not isinstance(row, dict):
            return None
        for key in (unit, size, "each"):
            if key and isinstance(row.get(key), (int, float)):
                return row[key]
        return None


def word_pattern(expression):
    return re.compile(r"(?<![\w-])(?:" + expression + r")(?![\w])", re.I)


def read_json(path):
    try:
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)
    except FileNotFoundError:
        raise BuildError(f"{path} is missing") from None
    except ValueError as exc:
        raise BuildError(f"{path} does not parse: {exc}") from None


def load_tables(table_dir=TABLE_DIR):
    units = read_json(os.path.join(table_dir, "units.json"))
    entries = []
    for index, raw in enumerate(read_json(os.path.join(table_dir, "ingredient-map.json")).get("ingredients", [])):
        if sum(key in raw for key in ("id", "mix", "skip")) != 1 or "match" not in raw:
            raise BuildError(f"ingredient-map.json entry {index + 1} needs a match and exactly one of id, mix, skip")
        try:
            pattern = word_pattern(raw["match"])
        except re.error as exc:
            raise BuildError(f'ingredient-map.json entry {index + 1}: "{raw["match"]}" is not a pattern ({exc})') from None
        entries.append(MapEntry(pattern=pattern, id=raw.get("id"), mix=raw.get("mix"), skip=raw.get("skip"),
                                cup_grams=raw.get("cup_grams"), raw_to_cooked=raw.get("raw_to_cooked"), source=raw["match"]))
    bases = []
    for raw in read_json(os.path.join(table_dir, "bases.json")).get("bases", []):
        base = dict(raw)
        base["pattern"] = word_pattern(raw["match"])
        base["variants"] = [dict(v, pattern=word_pattern(v["match"])) for v in raw.get("variants", [])]
        bases.append(base)
    return Tables(units=units, entries=entries, bases=bases)


def load_ingredients(data_dir=DATA_DIR, patch_dir=PATCH_DIR):
    """The ingredient table, and the rows that 4xx patch files add but the table does not hold yet."""
    table = {row["id"]: row for row in read_json(os.path.join(data_dir, INGREDIENTS_FILE))
             if isinstance(row, dict) and isinstance(row.get("id"), str)}
    pending = {}
    if patch_dir and os.path.isdir(patch_dir):
        for name in sorted(os.listdir(patch_dir)):
            if not re.fullmatch(r"4\d\d-[\w.-]+\.json", name):
                continue
            section = read_json(os.path.join(patch_dir, name)).get("ingredients")
            for row in (section.get("add") if isinstance(section, dict) else None) or []:
                if isinstance(row, dict) and isinstance(row.get("id"), str) and row["id"] not in table:
                    pending.setdefault(row["id"], dict(row, _patch=name))
    return table, pending


# --------------------------------------------------------------------------- #
# Reading a card
# --------------------------------------------------------------------------- #

@dataclass
class Amount:
    entry: MapEntry
    grams: float


@dataclass
class Trace:
    """What became of one line of a card."""
    line: str
    outcome: str                      # 'counted', 'left out' or 'problem'
    detail: str = ""
    amounts: list = field(default_factory=list)   # [(ingredient id, grams)]
    notes: list = field(default_factory=list)     # what happened to each part of a counted line


# Notes on a counted line that say a part of it did not count (as against a choice between two things).
OMISSION_NOTE = re.compile(r"^(?:no quantity|left out|free add-ins)\b")


@dataclass
class Recipe:
    card: Card
    amounts: dict = field(default_factory=dict)   # ingredient id -> grams, in order of first use
    traces: list = field(default_factory=list)
    problems: list = field(default_factory=list)
    servings: float | None = None
    serving_label: str = ""
    made_from: str = ""                           # the base, for a card that is only a way of shaping one

    def add(self, ingredient_id, grams):
        self.amounts[ingredient_id] = self.amounts.get(ingredient_id, 0.0) + grams

    @property
    def left_out(self):
        """Everything on the card that did not count, each with the reason: whole lines, and parts of lines."""
        out = []
        for trace in self.traces:
            if trace.outcome == "left out":
                reason = trace.detail if not trace.detail.startswith("no quantity") else "no quantity"
                out.append(f"{trace.line} ({reason})")
            elif trace.outcome == "counted":
                out += [note for note in trace.notes if OMISSION_NOTE.match(note)]
        return out


class Reader:
    """Turns cards into gram recipes with the three tables."""

    def __init__(self, cards, tables):
        self.cards = {card.id: card for card in cards}
        self.order = [card.id for card in cards]
        self.tables = tables
        self._done = {}

    # ---- one card -------------------------------------------------------- #

    def recipe(self, card_id, _stack=()):
        if card_id in self._done:
            return self._done[card_id]
        card = self.cards[card_id]
        recipe = Recipe(card=card)
        if card_id in _stack:
            recipe.problems.append("builds on itself: " + " > ".join((*_stack, card_id)))
            return recipe
        stack = (*_stack, card_id)
        strip = stems(card.portion) - STRIP_GENERIC
        first_line = True
        for heading, lines in card.lists:
            kind = heading.strip().lower()
            if kind == "options":
                # each line is another way to make the same thing; the strip names the one it counts
                picked = self._pick([normalize(line) for line in lines], strip)
                for index, line in enumerate(lines):
                    if index == (picked or 0):
                        self._line(recipe, line, strip, stack, first_line)
                        first_line = False
                    else:
                        recipe.traces.append(Trace(line, "left out", "another option; the printed numbers are for the first or the named one"))
            elif kind == "ingredients":
                for line in lines:
                    self._line(recipe, line, strip, stack, first_line)
                    first_line = False
        # "Makes from 1 batch pasta dough, 4 servings": a card that is only a way of cutting a base
        made_from = re.search(rf"\bfrom\s+({NUM})\s+batch(?:es)?\s+([^,;]+)", normalize(card.makes), re.I)
        if made_from and not recipe.amounts:
            self._base_line(recipe, f"{made_from.group(1)} batch {made_from.group(2)}", "Makes " + card.makes, stack)
            named = self.tables.find_base(made_from.group(2))
            recipe.made_from = named[0]["match"] if named else ""
        if not recipe.amounts and not recipe.problems:
            headings = ", ".join(sorted({h for h, _ in card.lists})) or "none"
            recipe.problems.append(f"not a recipe: the card has no ingredient list with quantities (its lists: {headings})")
        recipe.amounts = {k: v for k, v in recipe.amounts.items() if v > 1e-9}
        total = sum(recipe.amounts.values())
        if recipe.amounts:
            recipe.servings = self._servings(card, total)
            if recipe.servings is None:
                recipe.problems.append(f'the number of servings cannot be read from "Makes {card.makes}" and "{card.strip_label}"')
        recipe.serving_label = serving_label(card)
        self._done[card_id] = recipe
        return recipe

    # ---- one line -------------------------------------------------------- #

    def _line(self, recipe, raw, strip, stack, first_line):
        text = normalize(raw)
        low = text.lower()
        if re.match(r"optional\b", low) or re.search(r"\(optional\b", low):
            recipe.traces.append(Trace(raw, "left out", "optional"))
            return
        if re.search(r"\bfor the (?:boil|bath|water bath|poaching)\b", low):
            recipe.traces.append(Trace(raw, "left out", "cooking water, not eaten"))
            return
        masked, held = mask_parentheses(text)
        label = re.match(r"^([A-Za-z][^:\d⟦]{0,48}):\s*(.+)$", masked)
        if label:
            name = label.group(1).strip()
            verdict = self._label(name, strip)
            if verdict:
                recipe.traces.append(Trace(raw, "left out", verdict))
                return
            masked = label.group(2)
            if name.lower() == "pick one":
                self._choice(recipe, raw, None, [o.strip() for o in masked.split("·")], held, strip)
                return
        reference = re.match(r"^(icing|filling|topping|glaze)s? from the (.+)$", unmasked(masked), re.I)
        if reference:
            self._component(recipe, raw, reference.group(1), reference.group(2), strip, stack)
            return
        base = self.tables.find_base(unmasked(masked))
        if base and re.match(rf"^(?:about\s+)?{NUM}", masked):
            self._base_line(recipe, masked, raw, stack, held)
            return
        amounts, notes, problems = self._components(recipe, masked, held, strip, stack, first_line)
        self._record(recipe, Trace(raw, "left out", "no quantity"), amounts, notes, problems)

    def _record(self, recipe, trace, amounts, notes, problems, lead=""):
        """File the outcome of a line: its amounts into the recipe, its notes and problems into the trace."""
        trace.notes = list(notes)
        if problems:
            trace.outcome, trace.detail = "problem", "; ".join(problems)
            recipe.problems.extend(problems)
        elif amounts:
            trace.outcome, trace.detail = "counted", "; ".join(([lead] if lead else []) + notes)
        elif notes:
            trace.detail = "; ".join(notes)
        for amount in amounts:
            for ingredient_id, grams in self._spread(amount):
                recipe.add(ingredient_id, grams)
                trace.amounts.append((ingredient_id, grams))
        recipe.traces.append(trace)

    def _label(self, name, strip):
        """Why a labelled line is left out, or None when it is part of the dish as printed."""
        low = name.lower()
        if low.startswith("optional"):
            return "optional"
        if low == "to serve":
            return "to serve"
        if low == "pick one":
            return None
        head = low.split(",")[0]
        qualifiers = {stem(w) for w in re.findall(r"[a-zà-ÿ']+", head)} - LABEL_GENERIC
        if qualifiers and not (qualifiers & strip):
            return f'a variant ("{name}") the printed numbers do not name'
        return None

    def _pick(self, texts, strip):
        """Index of the one text that uses a word of the nutrition strip the others do not, else None."""
        hits = [bool((stems(unmasked(t)) - STRIP_GENERIC) & strip) for t in texts]
        return hits.index(True) if hits.count(True) == 1 else None

    def _choice(self, recipe, raw, quantity, options, held, strip):
        """'Pick one: a · b' and '1/3 cup add-in: a, b or c': the option the strip names, else nothing."""
        picked = self._pick(options, strip)
        if picked is None:
            recipe.traces.append(Trace(raw, "left out", "a free choice of add-ins; the printed numbers name none"))
            return
        text = options[picked] if quantity is None else f"{quantity} {options[picked]}"
        amounts, notes, problems = self._components(recipe, text, held, strip, (), False)
        self._record(recipe, Trace(raw, "left out", "no quantity"), amounts, notes, problems,
                     lead=f"the option the printed numbers name: {unmasked(options[picked])}")

    def _component(self, recipe, raw, label, where, strip, stack):
        """'Icing from the gluten-blend cinnamon rolls': a labelled line of another card."""
        wanted = stems(where) - {"the", "gluten-blend", "gluten", "blend", "card", "recipe"}
        wants_blend = "gluten" in where.lower()
        found = []
        for card in self.cards.values():
            if card.id == recipe.card.id or not wanted <= stems(card.title):
                continue
            for _, lines in card.lists:
                for line in lines:
                    masked, held = mask_parentheses(normalize(line))
                    head = re.match(r"^([A-Za-z][^:\d⟦]{0,48}):\s*(.+)$", masked)
                    if head and stem(head.group(1).strip()) == stem(label):
                        found.append((card, head.group(2), held))
        if wants_blend:
            found = [f for f in found if "gluten" in f[0].base_label.lower()] or found
        if len(found) != 1:
            problem = f'"{raw}": {"no" if not found else "more than one"} card has that {label.lower()}'
            recipe.problems.append(problem)
            recipe.traces.append(Trace(raw, "problem", problem))
            return
        card, body, held = found[0]
        amounts, notes, problems = self._components(recipe, body, held, strip, stack, False)
        self._record(recipe, Trace(raw, "left out", "no quantity"), amounts, notes, problems,
                     lead=f"the {label.lower()} of {card.id}")

    # ---- parts of a line ------------------------------------------------- #

    def _components(self, recipe, masked, held, strip, stack, first_line):
        """Amounts, notes and problems of a line body (label already removed, parentheses masked)."""
        amounts, notes, problems = [], [], []
        add_in = re.search(rf"(?:,?\s*plus\s+)?((?:about\s+)?{NUM}\s*(?:{UNIT_RE})?)\s+(?:cooked\s+)?add-ins?\b\s*(?::\s*(.*)|⟦(\d+)⟧)?", masked, re.I)
        if add_in:
            options = add_in.group(2) if add_in.group(2) is not None else (held[int(add_in.group(3))] if add_in.group(3) else "")
            options = [o.strip() for o in re.split(r",\s*(?:or\s+)?|\s+or\s+(?=[a-z-]+ (?:chips|zest))", options) if o.strip()]
            picked = self._pick(options, strip)
            masked = masked[:add_in.start()]
            if picked is None:
                notes.append("free add-ins left out; the printed numbers name none")
            else:
                masked = (masked + ", " if masked.strip(" ,") else "") + f"{add_in.group(1)} {options[picked]}"
        previous_text = None
        previous_amounts = []
        for piece in [p.strip() for p in masked.split(";")]:
            if not piece:
                continue
            if re.match(r"or\b", piece, re.I) and previous_text is not None:
                # "...for a savoury loaf; or ... for a sweet one"
                alternative = re.sub(r"^or\s+", "", piece, flags=re.I)
                if self._pick([previous_text, alternative], strip) == 1:
                    del amounts[len(amounts) - len(previous_amounts):]
                    got, more, bad = self._piece(recipe, alternative, held, strip, first_line)
                    amounts += got; notes += more; problems += bad
                    previous_amounts = got
                else:
                    notes.append("alternative left out: " + unmasked(alternative))
                continue
            got, more, bad = self._piece(recipe, piece, held, strip, first_line)
            amounts += got; notes += more; problems += bad
            previous_text, previous_amounts = piece, got
        return amounts, notes, problems

    def _piece(self, recipe, piece, held, strip, first_line):
        """One ';'-free stretch: parts joined by commas, '+', 'and', 'plus', 'with', and an 'or' alternative."""
        amounts, notes, problems = [], [], []
        each = re.match(rf"^((?:about\s+)?{NUM}\s*(?:{UNIT_RE})?)\s+each\s*:\s*(.+)$", piece, re.I)
        if each:                                   # "1/4 cup each: chia seeds, whole flaxseeds, ..."
            for name in [n.strip() for n in re.split(r",\s*(?:and\s+)?", unmasked(each.group(2))) if n.strip()]:
                got, more, bad = self._part(recipe, f"{each.group(1)} {name}", held, None, first_line)
                amounts += got; notes += more; problems += bad
            return amounts, notes, problems
        alternative = re.search(r"(?:,\s*or\s+|\s+or\s+)" + QUANTITY_AHEAD, piece, re.I)
        tail = None
        if alternative:
            piece, tail = piece[:alternative.start()], piece[alternative.end():]
        parsed = []
        last_entry = None
        for joiner, segment in split_parts(piece):
            got, more, bad = self._part(recipe, segment, held, last_entry, first_line and not parsed, joiner)
            parsed.append((segment, got, more, bad))
            if got:
                last_entry = got[-1].entry
        if tail is not None and parsed:
            segment, got, more, bad = parsed[-1]
            choose_tail = self._pick([segment, tail], strip) == 1
            if not choose_tail and got and not bad:
                choose_tail = self._measured_instead(segment, tail, got[-1].entry, held)
            if not choose_tail and (bad or not got):
                # the first thing offered is not in the Food Map, or has no amount: take the next
                choose_tail = True
            if choose_tail:
                inherited = got[-1].entry if got else None
                t_amounts, t_notes, t_problems = [], [], []
                for index, (joiner, seg) in enumerate(split_parts(tail)):
                    g2, m2, b2 = self._part(recipe, seg, held, inherited, False, "same" if index == 0 else joiner)
                    t_amounts += g2; t_notes += m2; t_problems += b2
                    if g2:
                        inherited = g2[-1].entry
                parsed[-1] = (tail, t_amounts, t_notes + [f"instead of: {unmasked(segment)}"], t_problems)
            else:
                parsed[-1] = (segment, got, more + [f"alternative left out: {unmasked(tail)}"], bad)
        for _, got, more, bad in parsed:
            amounts += got; notes += more; problems += bad
        return amounts, notes, problems

    def _measured_instead(self, first, tail, entry, held):
        """'1 medium head cauliflower (about 1 1/2 lb), or 4 cups riced': a whole item as bought, or a measure
        of the prepared food. The measure is what is eaten."""
        head = PART_RE.match(unmasked(first))
        other = PART_RE.match(unmasked(tail))
        if not head or not other or not other.group("num"):
            return False
        whole_item = (UNIT_FORMS.get((head.group("unit") or "").lower()) in (None, "head")
                      and not self._printed_weight(first, held))
        measured = UNIT_FORMS.get((other.group("unit") or "").lower()) in (*VOLUME_UNITS, *WEIGHT_UNITS)
        named = self.tables.find_ingredient(other.group("rest") or "")
        same_food = named is None or named[0] is entry
        return whole_item and measured and same_food

    def _printed_weight(self, segment, held):
        """('g' | 'ml', amount) when the segment prints its own weight in a parenthesis, else None.

        The weight opens the parenthesis, alone or after the same amount in another measure:
        '(120 g)', '(240 ml)', '(2.25 tsp, 7 g)', '(0.5 cup / 100 g from a carton)', '(about 1.2 g)'.
        A remark that happens to mention grams ('under 0.5 g net per slice') is not a weight.
        """
        for token in PAREN_TOKEN.finditer(segment):
            found = PRINTED_WEIGHT_RE.match(held[int(token.group(1))])
            if found:
                return found.group(2).lower(), float(found.group(1))
        return None

    def _part(self, recipe, segment, held, inherited, first_line, joiner=""):
        """One quantity of one ingredient -> ([Amount], notes, problems).

        `joiner` is how the segment was attached to the one before it (see split_parts). It decides what an
        amount with no ingredient of its own means: after 'plus' it is more of the same ('butter, melted,
        plus 1 tbsp for the skillet'), after 'with' it is a remark ('warm water, starting with 3/4 cup').
        """
        text = unmasked(segment)
        match = PART_RE.match(text)
        quantified = bool(match and (match.group("num") or re.match(r"(?:about\s+)?pinch\b", text, re.I)))
        if not quantified:
            # "Any of these roots, peeled" on a card that "Makes 1 lb roots": the Makes line has the amount
            grams = self._makes_weight(recipe.card, text) if first_line else None
            if grams:
                found = self.tables.find_ingredient(text) or self.tables.find_ingredient(normalize(recipe.card.portion))
                if found and found[0].id:
                    return [Amount(found[0], grams)], [f"{grams:g} g from the Makes line"], []
            return [], [f"no quantity: {text}"] if len(text) > 0 else [], []
        amount = number(match.group("num")) if match.group("num") else 1.0
        size = (match.group("size") or "").lower() or None
        unit = UNIT_FORMS.get((match.group("unit") or "").lower())
        rest = match.group("rest") or ""
        if unit is None and re.match(r"(?:about\s+)?pinch\b", text, re.I):
            unit, rest = "pinch", re.sub(r"^(?:about\s+)?pinch(?:es)?\s*(?:of\s+)?", "", text, flags=re.I)
        found = self.tables.find_ingredient(rest)
        if found:
            entry = found[0]
        elif joiner in ("plus", "same") and inherited is not None:
            entry = inherited
        elif joiner == "with":
            return [], [f"a remark, not an amount: {text}"], []
        else:
            return [], [], [f'no Food Map ingredient for "{text}"']
        if entry.skip:
            return [], [f"left out: {entry.skip}"], []
        tables, units = self.tables, self.tables.units
        printed = self._printed_weight(segment, held)
        note = ""
        if printed and printed[0] == "g":
            grams = printed[1]
        elif printed:
            grams = printed[1] * units.get("ml_grams", {}).get(entry.id, 1.0)
        elif unit in WEIGHT_UNITS:
            grams = amount * units["weight_g"][unit]
        elif unit == "ml" or unit == "l":
            grams = amount * units["volume_ml"][unit] * units.get("ml_grams", {}).get(entry.id, 1.0)
        elif unit in VOLUME_UNITS or unit == "pinch":
            cup = tables.cup_grams(entry, rest)
            if unit == "pinch":
                grams = amount * units.get("pinch_tsp", 0.0625) * cup / 48.0 if cup else 0.3 * amount
            elif cup is None:
                return [], [], [f'no cup weight in units.json for {entry.id or entry.source} ("{text}")']
            else:
                grams = amount * cup * units["volume_ml"][unit] / units["volume_ml"]["cup"]
        else:
            each = self._makes_weight(recipe.card, rest, unit) if first_line else None
            if each:
                grams, note = each, f"{each:g} g from the Makes line"
            else:
                each = tables.count_grams(entry, unit, size)
                if each is None:
                    what = unit or size or "one"
                    return [], [], [f'no weight in units.json for {what} {entry.id or entry.source} ("{text}")']
                grams = amount * each
        if entry.raw_to_cooked:
            grams *= entry.raw_to_cooked
            note = (note + "; " if note else "") + f"raw weight x {entry.raw_to_cooked:g} for the cooked food"
        out = [Amount(entry, grams)]
        notes = [note] if note else []
        after = rest[found[1].end():] if found else ""
        if unit == "pinch":
            # "pinch of cayenne and nutmeg": a pinch of each
            for extra in re.split(r"\s+and\s+|,\s*", after):
                more = self.tables.find_ingredient(extra)
                if more and more[0].id and more[0] is not entry:
                    cup = tables.cup_grams(more[0], extra)
                    out.append(Amount(more[0], amount * units.get("pinch_tsp", 0.0625) * cup / 48.0 if cup else 0.3 * amount))
        elif not entry.mix:
            # "1/4 tsp salt, pepper": the pepper has no amount of its own. Said in the notes, so that a card
            # that misses its printed numbers shows what was not counted. "butter, melted, or olive oil" is a
            # choice, not a second ingredient.
            for chunk in after.split(":")[0].split(",")[1:]:
                chunk = chunk.strip()
                if not chunk or re.match(r"or\b", chunk, re.I) or re.search(r"\bor\b", chunk, re.I):
                    continue
                more = self.tables.find_ingredient(chunk)
                if more and not more[0].skip and (more[0] is not entry or re.match(r"(?:plus|and)\b", chunk, re.I)):
                    notes.append(f"no quantity: {chunk}")
        return out, notes, []

    def _spread(self, amount):
        """An amount as (ingredient id, grams) pairs; a mix is divided by its shares."""
        if amount.entry.mix:
            whole = sum(amount.entry.mix.values())
            return [(ingredient_id, amount.grams * share / whole) for ingredient_id, share in amount.entry.mix.items()]
        return [(amount.entry.id, amount.grams)]

    def _makes_weight(self, card, part_text, unit=None):
        """Grams, when the Makes line opens with the weight of what this part names and the part gives none:
        'Makes 1 lb daikon' for '1 daikon radish', 'Makes 1 bunch (200 g)' for '1 bunch enoki mushrooms'."""
        text = normalize(card.makes)
        lead = re.match(rf"^(?:about\s+)?({NUM})\s*(lb|oz|g|kg)\b\s+(?!of\b)([a-z' -]+)", text, re.I)
        if lead and stems(lead.group(3)) & stems(part_text):
            return number(lead.group(1)) * self.tables.units["weight_g"][lead.group(2).lower()]
        pack = re.match(rf"^(?:about\s+)?({NUM})\s+(package|bunch|bag|can|pouch)\w*\s*\(\s*({NUM})\s*(lb|oz|g|kg)\s*\)", text, re.I)
        if pack and UNIT_FORMS.get(pack.group(2).lower()) == unit:
            return number(pack.group(1)) * number(pack.group(3)) * self.tables.units["weight_g"][pack.group(4).lower()]
        return None

    # ---- a line that names a base ---------------------------------------- #

    def _base_line(self, recipe, masked, raw, stack, held=()):
        text = unmasked(masked)
        base, found = self.tables.find_base(masked)
        before, after = masked[:found.start()], masked[found.end():]
        trace = Trace(raw, "counted", f"{base['match']} = {base['card']}")
        recipe.traces.append(trace)

        def fail(message):
            trace.outcome, trace.detail = "problem", message
            recipe.problems.append(message)

        if base["card"] not in self.cards:
            return fail(f'bases.json sends "{base["match"]}" to the card {base["card"]}, which the book does not have')
        source = self.recipe(base["card"], stack)
        if source.problems:
            return fail(f'builds on {base["card"]}, which has a problem: {source.problems[0]}')
        whole = sum(source.amounts.values())
        quantity = PART_RE.match(unmasked(before))
        printed = self._printed_weight(before, held)
        if printed and printed[0] == "g" and whole > 0:
            share = printed[1] / whole
        elif quantity and quantity.group("num") and UNIT_FORMS.get((quantity.group("unit") or "").lower()) == "batch":
            share = number(quantity.group("num"))
        else:
            return fail(f'"{text}": how much {base["match"]} is neither a number of batches nor a weight in grams')
        amounts = {ingredient_id: grams * share for ingredient_id, grams in source.amounts.items()}
        changes = self._base_changes(recipe, base, after, held, amounts)
        if changes is None:
            return fail(recipe.problems[-1])
        trace.detail += f" x {share:g}" + ("; " + "; ".join(changes) if changes else "")
        for ingredient_id, grams in amounts.items():
            if grams > 1e-9:
                recipe.add(ingredient_id, grams)
                trace.amounts.append((ingredient_id, grams))

    def _base_changes(self, recipe, base, after, held, amounts):
        """Apply what the line says after the base's name; the list of changes made, or None on a problem.

        `after` still has its parentheses masked, so that a weight printed in one ('with 1 cup (100 g)
        almond flour') is read like anywhere else."""
        done = []
        swap = re.search(rf"swapping\s+({NUM}\s*(?:{UNIT_RE})?)\s+of the\s+([a-z ]+?)\s+for\s+(.+)$", after, re.I)
        if swap:
            for sign, part in ((-1, f"{swap.group(1)} {swap.group(2)}"), (+1, swap.group(3))):
                got, _, bad = self._part(recipe, part, held, None, False)
                if bad or not got:
                    recipe.problems.append(f'base change not understood: "{swap.group(0)}"')
                    return None
                for ingredient_id, grams in self._spread(got[0]):
                    amounts[ingredient_id] = max(0.0, amounts.get(ingredient_id, 0.0) + sign * grams)
                    done.append(f"{'+' if sign > 0 else '-'}{grams:g} g {ingredient_id}")
            after = after[:swap.start()]
        mode = None
        for masked_clause in re.split(r",\s*|;\s*|\s+and\s+(?=\d)", after):
            clause = unmasked(masked_clause).strip(" .:")
            if not clause or clause.lower() == "plus":
                continue
            variant = next((v for v in base["variants"] if v["pattern"].search(clause)), None)
            if variant and not re.search(r"\d", clause):
                for ingredient_id in variant.get("leave_out", []):
                    if amounts.pop(ingredient_id, None) is not None:
                        done.append(f"without {ingredient_id}")
                for line in variant.get("add", []):
                    got, _, bad = self._part(recipe, normalize(line), held, None, False)
                    if bad or not got:
                        recipe.problems.append(f'bases.json: the "{variant["match"]}" version adds "{line}", which cannot be read')
                        return None
                    for ingredient_id, grams in self._spread(got[0]):
                        amounts[ingredient_id] = amounts.get(ingredient_id, 0.0) + grams
                        done.append(f"+{grams:g} g {ingredient_id}")
                continue
            without = re.match(r"without(?: the| any)?\s+(.+)$", clause, re.I)
            if without:
                found = self.tables.find_ingredient(without.group(1))
                targets = [found[0].id] if found and found[0].id else []
                # "without the garlic" in a dough seasoned with garlic powder
                targets += [i for i in amounts if found is None and stem(without.group(1).split()[0]) in i.split("-")]
                targets += [i for i in amounts if found and found[0].id and i.startswith(found[0].id + "-")]
                removed = [i for i in dict.fromkeys(targets) if amounts.pop(i, None) is not None]
                if not removed:
                    recipe.problems.append(f'base change not understood: "{clause}" (the base has no such ingredient)')
                    return None
                done += [f"without {i}" for i in removed]
                continue
            keyword = re.match(r"(?:made\s+)?with\b|plus\b", clause, re.I)
            body = clause[keyword.end():].strip() if keyword else clause
            if not re.match(rf"(?:about\s+)?{NUM}", body):
                continue                                  # a remark: "risen in the bowl 30 minutes"
            if re.match(rf"(?:about\s+)?{NUM}\s*(?:minutes?|min|hours?|hr|inch|inches)\b", body, re.I):
                continue
            less = bool(re.search(r"\bless\b", body, re.I))
            more = bool(re.search(r"\b(?:extra|more|added)\b", body, re.I)) or bool(keyword and keyword.group(0).lower() == "plus")
            if keyword or less or more:
                mode = "less" if less else "more" if more else "set"
            if mode is None:
                recipe.problems.append(f'base change not understood: "{clause}"')
                return None
            masked_body = re.sub(r"^\s*(?:(?:made\s+)?with\b|plus\b)\s*", "", masked_clause, flags=re.I)
            got, _, bad = self._part(recipe, re.sub(r"\b(?:extra|more|less|added)\b", " ", masked_body, flags=re.I), held, None, False)
            if bad or not got:
                recipe.problems.append(f'base change not understood: "{clause}"')
                return None
            for ingredient_id, grams in self._spread(got[0]):
                if mode == "less":
                    amounts[ingredient_id] = max(0.0, amounts.get(ingredient_id, 0.0) - grams)
                    done.append(f"-{grams:g} g {ingredient_id}")
                elif mode == "more":
                    amounts[ingredient_id] = amounts.get(ingredient_id, 0.0) + grams
                    done.append(f"+{grams:g} g {ingredient_id}")
                else:
                    amounts[ingredient_id] = grams
                    done.append(f"{ingredient_id} set to {grams:g} g")
        return done

    # ---- servings -------------------------------------------------------- #

    def _servings(self, card, total_grams):
        portion = normalize(card.portion)
        weight = re.search(r"(?<![\w.])(\d+(?:\.\d+)?)\s*g\b", portion)
        if weight and float(weight.group(1)) > 0:          # "Per 1/4 cup (30 g)", "Per 100 g serving"
            return total_grams / float(weight.group(1))
        makes = normalize(card.makes).lower()
        head = unmasked(mask_parentheses(portion)[0]).split(",")[0].split(" or ")[0].strip().lower()
        count = re.match(rf"({NUM})\s+(.*)$", head)
        per = number(count.group(1)) if count else 1.0
        words = (count.group(2) if count else head).split()
        if "batch" in words and 0 < per < 1:               # "Per 1/8 batch"
            return 1.0 / per
        # "36 one-inch slices", "8 burger buns": up to three describing words between the count and the unit,
        # never another number or an "or" ("12 sticks or 4 buns" makes 4 buns)
        counted = rf"\b((?:{NUM})|{'|'.join(WORD_NUMBERS)})\s+(?:(?!or\b|and\b)[a-z][a-z0-9'-]*\s+){{0,3}}?"
        for word in words:
            if stem(word) in STRIP_GENERIC - {"serving", "slice", "piece", "cup"} or not re.match(r"[a-z]", word):
                continue
            found = re.search(counted + re.escape(stem(word)) + r"(?:s|es)?\b", makes)
            if found:
                value = found.group(1)
                made = WORD_NUMBERS[value] if value in WORD_NUMBERS else number(value)
                return made / per if made / per >= 1 else None
        servings = re.search(rf"({NUM})\s+servings?\b", makes)
        if servings:
            return number(servings.group(1))
        numbers = [number(n) for n in re.findall(rf"(?<![\w.–-])({NUM})(?!{MEASURE_AFTER_NUMBER})(?![\d.])", makes)]
        numbers += [WORD_NUMBERS[w] for w in re.findall(r"\b(one|two|three|four|five|six|eight|ten|twelve)\b(?!-)", makes)]
        if numbers and max(numbers) / per >= 1:
            return max(numbers) / per
        return None


def serving_label(card):
    """What one serving is called, to read after "1": 'slice', 'burger bun', 'serving (5 crackers)'."""
    text = unmasked(mask_parentheses(card.portion)[0]).split(",")[0].strip()
    if re.fullmatch(r"\d+(?:\.\d+)?\s*g serving", text):
        return "serving"
    if re.match(r"[\d½⅓⅔¼¾⅛]", text):
        return f"serving ({text})"
    return text


# --------------------------------------------------------------------------- #
# Numbers, records, the build
# --------------------------------------------------------------------------- #

def net_carbs(row, assumed=None):
    non_impact = row.get("non_impact_carbs")
    if non_impact is None and row.get("id") in NON_IMPACT_UNTIL_PATCHED:
        non_impact = NON_IMPACT_UNTIL_PATCHED[row["id"]]
        if assumed is not None:
            assumed.add(row["id"])
    return max(0.0, (row.get("carbs") or 0) - (row.get("fiber") or 0) - (non_impact or 0))


def per_serving(ingredients, servings, table, assumed=None):
    """kcal, net, protein, fat, fiber and grams of one serving of [{ingredientId, grams}]."""
    totals = {"kcal": 0.0, "net": 0.0, "protein": 0.0, "fat": 0.0, "fiber": 0.0, "grams": 0.0}
    for part in ingredients:
        row = table[part["ingredientId"]]
        scale = part["grams"] / 100.0
        totals["kcal"] += scale * (row.get("calories") or 0)
        totals["protein"] += scale * (row.get("protein") or 0)
        totals["fat"] += scale * (row.get("fat") or 0)
        totals["fiber"] += scale * (row.get("fiber") or 0)
        totals["net"] += scale * net_carbs(row, assumed)
        totals["grams"] += part["grams"]
    return {key: value / servings for key, value in totals.items()}


def main_sources(ingredients, servings, table, what, limit=3):
    """The ingredients that bring most of a serving's energy ('kcal') or net carbs ('net'), largest first."""
    shares = []
    for part in ingredients:
        row = table[part["ingredientId"]]
        per_100 = (row.get("calories") or 0) if what == "kcal" else net_carbs(row)
        shares.append((part["grams"] / 100.0 * per_100 / servings, part["ingredientId"]))
    shares.sort(reverse=True)
    return {ingredient_id: round(value, 1) for value, ingredient_id in shares[:limit] if value >= 0.05}


def within_tolerance(computed, stated):
    kcal_ok = abs(computed["kcal"] - stated["kcal"]) <= max(KCAL_ABSOLUTE, KCAL_RELATIVE * stated["kcal"]) + 1e-9
    net_ok = abs(computed["net"] - stated["net"]) <= NET_CARBS_ABSOLUTE + 1e-9
    return kcal_ok, net_ok


def meal_tags(card):
    """Meal tags from the book's own filing: pasta is a main dish; bread is breakfast where the book says so,
    a main dish for pizzas and filled bakes, otherwise a snack; sweet bakes are also dessert."""
    if card.attrs.get("data-type") == "pasta":
        return ["lunch", "dinner"]
    filed = set((card.attrs.get("data-cat") or "").split())
    tags = set()
    if "breakfast" in filed:
        tags.add("breakfast")
    if filed & {"pizza", "filled"}:
        tags |= {"lunch", "dinner"}
    if not tags:
        tags.add("snack")
    if filed & {"sweet", "cakes"}:
        tags.add("dessert")
    return [tag for tag in MEAL_TAG_ORDER if tag in tags]


# The book's "Without" words that name a Food Map restriction tag. Yeast,
# psyllium and coconut have no restriction to feed.
AVOID_TAGS = {"gluten": "gluten", "nuts": "tree_nut", "eggs": "eggs", "dairy": "dairy", "meat": "meat"}
STATED_LISTS = ("ingredients", "options")


def mentioned_ids(tables, text):
    """Every ingredient id the map finds anywhere in a text. Each stretch of text is read once, by the wording that
    starts first and is longest there, so "cream of tartar" is not also read as cream."""
    found = []
    for entry in tables.entries:
        for match in entry.pattern.finditer(text):
            if match.end() > match.start():
                found.append((match.start(), match.start() - match.end(), match.end(), entry))
    found.sort(key=lambda item: item[:2])
    ids, reach = [], 0
    for start, _, end, entry in found:
        if start < reach:
            continue
        reach = end
        for ingredient_id in ([entry.id] if entry.id else list(entry.mix or {})):
            if ingredient_id not in ids:
                ids.append(ingredient_id)
    return ids


def stated_contains(card, tables, known, counted_ids):
    """The restriction tags the card states beyond those of the ingredients that were counted, sorted."""
    counted = set()
    for ingredient_id in counted_ids:
        counted.update(known.get(ingredient_id, {}).get("contains") or [])
    stated = {AVOID_TAGS[word] for word in (card.attrs.get("data-avoid") or "").split() if word in AVOID_TAGS}
    for heading, lines in card.lists:
        if heading.strip().lower() not in STATED_LISTS:
            continue
        for line in lines:
            for ingredient_id in mentioned_ids(tables, normalize(line)):
                stated.update(known.get(ingredient_id, {}).get("contains") or [])
    return sorted(stated - counted)


def display_name(card, made_from=""):
    """The card's title, made to stand on its own in a list of meals: 'The dough' on the fathead card becomes
    'Fathead dough', and 'Cut shapes', which is only a way of cutting the pasta dough, 'Cut shapes (pasta dough)'."""
    title = card.title.strip()
    if title.lower().startswith("the "):
        rest = title[4:].strip()
        title = f"{card.base_label} {rest}" if len(rest.split()) < 2 and card.base_label else rest[:1].upper() + rest[1:]
    return f"{title} ({made_from})" if made_from else title


def round_half_up(value):
    return int(math.floor(value + 0.5))


@dataclass
class Result:
    card: Card
    recipe: Recipe
    record: dict | None = None        # the pack row, when the card reads without problems
    computed: dict | None = None      # per serving, from the Food Map table
    included: bool = False
    reason: str = ""
    main_sources: dict = field(default_factory=dict)   # for a card left out: where the figure that missed comes from


@dataclass
class Build:
    results: list
    book_name: str
    pending_used: dict                # ingredient id -> patch file, for ids the table does not hold yet
    assumed_non_impact: list          # sweetener ids counted as non-impact ahead of the patch that says so

    @property
    def rows(self):
        return [r.record for r in self.results if r.included]

    @property
    def excluded(self):
        return [r for r in self.results if not r.included]

    @property
    def ready(self):
        """False while the pack would name ingredients, or rely on values, that the data does not hold yet."""
        return not self.pending_used and not self.assumed_non_impact

    def excluded_document(self):
        entries = []
        for result in self.excluded:
            entry = {"id": "kb-" + result.card.id, "card": result.card.id,
                     "name": display_name(result.card, result.recipe.made_from),
                     "reason": result.reason,
                     "stated": {key: clean_number(value) for key, value in result.card.stated.items()},
                     "computed": None}
            if result.computed:
                entry["computed"] = {key: round(result.computed[key], 1) for key in ("kcal", "net", "protein", "fat", "fiber")}
            if "kcal" in result.main_sources:
                entry["kcal_mostly_from"] = result.main_sources["kcal"]
            if "net" in result.main_sources:
                entry["net_carbs_mostly_from"] = result.main_sources["net"]
            left_out = result.recipe.left_out
            if left_out:
                entry["left_out"] = left_out
            entries.append(entry)
        return {
            "about": "Cards of the cookbook that tools/build_cookbook_pack.py leaves out of src/data/cookbook-meals.json, "
                     "with the per-serving numbers printed on the card ('stated'), the numbers the Food Map's ingredient "
                     "table gives for the same quantities ('computed'), and why. 'left_out' lists what on the card was "
                     "not counted; the 'mostly_from' entries name the ingredients behind the figure that missed, per "
                     "serving. Written by the tool; do not edit.",
            "book": self.book_name,
            "tolerance": {"kcal_percent": round(KCAL_RELATIVE * 100), "kcal": KCAL_ABSOLUTE, "net_carbs_g": NET_CARBS_ABSOLUTE},
            "cards": len(self.results),
            "included": len(self.rows),
            "excluded": entries,
        }

    def differences(self):
        """(kcal percent differences, net carb differences) of the included recipes, signed."""
        kcal, net = [], []
        for result in self.results:
            if result.included:
                stated = result.card.stated
                if stated["kcal"] > 0:
                    kcal.append((100.0 * (result.computed["kcal"] - stated["kcal"]) / stated["kcal"], result.card.id))
                net.append((result.computed["net"] - stated["net"], result.card.id))
        return kcal, net


def build(data_dir=None, book_path=None, table_dir=None, patch_dir=None, cards=None, tables=None, ingredients=None):
    """Read the book and the tables and work out every card. Writes nothing."""
    book_path = book_path or BOOK_PATH
    if cards is None:
        try:
            with open(book_path, encoding="utf-8") as handle:
                cards = parse_book(handle.read())
        except FileNotFoundError:
            raise BuildError(f"{book_path} is missing") from None
    tables = tables or load_tables(table_dir or TABLE_DIR)
    if ingredients is None:
        table, pending = load_ingredients(data_dir or DATA_DIR, PATCH_DIR if patch_dir is None else patch_dir)
    else:
        table, pending = ingredients, {}
    known = {**pending, **table}
    for entry in tables.entries:
        for ingredient_id in ([entry.id] if entry.id else list(entry.mix or {})):
            if ingredient_id not in known:
                raise BuildError(f'ingredient-map.json sends "{entry.source}" to {ingredient_id}, which is neither in '
                                 f'{INGREDIENTS_FILE} nor added by a 4xx patch file')
    reader = Reader(cards, tables)
    book_url = "../" + urllib.parse.quote(os.path.basename(book_path), safe="")
    pending_used, assumed = {}, set()
    results = []
    seen_ids = set()
    for card in cards:
        if card.id in seen_ids:
            raise BuildError(f'two cards share the id "{card.id}"')
        seen_ids.add(card.id)
        recipe = reader.recipe(card.id)
        result = Result(card=card, recipe=recipe)
        results.append(result)
        if recipe.problems:
            result.reason = "; ".join(dict.fromkeys(recipe.problems))
            continue
        ingredients_list = [{"ingredientId": i, "grams": max(0.1, round(g, 1))} for i, g in recipe.amounts.items()]
        total = sum(part["grams"] for part in ingredients_list)
        servings = recipe.servings
        servings = int(round(servings)) if abs(servings - round(servings)) < 1e-6 else round(servings, 2)
        if servings < 1:
            result.reason = f"one serving ({card.strip_label}) is more than the whole recipe as read ({total:g} g)"
            continue
        computed = per_serving(ingredients_list, servings, known, assumed)
        result.computed = computed
        stated = card.stated
        kcal_ok, net_ok = within_tolerance(computed, stated)
        categories = []
        for part in ingredients_list:
            category = known[part["ingredientId"]].get("category")
            if category not in categories:
                categories.append(category)
        filed = ", ".join((card.attrs.get("data-cat") or "").split())
        kind = card.attrs.get("data-type") or "recipe"
        portion = card.strip_label[:1].lower() + card.strip_label[1:]
        result.record = {
            "id": "kb-" + card.id,
            "name": display_name(card, recipe.made_from),
            "source": "cookbook",
            "ingredients": ingredients_list,
            "servings": servings,
            "serving_label": recipe.serving_label,
            "url": f"{book_url}#{card.id}",
            "notes": f"{card.base_label} base, {kind}" + (f" ({filed})" if filed else "") + f". Makes {card.makes}; printed {portion}.",
            "tags": meal_tags(card),
            "frequency": 1,
            "stated": {key: clean_number(value) for key, value in stated.items()},
            "ingredient_categories": categories,
            "example_ingredients": [part["ingredientId"] for part in ingredients_list],
            "serving_grams": round_half_up(total / servings),
        }
        contains = stated_contains(card, tables, known, result.record["example_ingredients"])
        if contains:
            result.record["contains"] = contains
        if kcal_ok and net_ok:
            result.included = True
            for part in ingredients_list:
                if part["ingredientId"] in pending and part["ingredientId"] not in table:
                    pending_used[part["ingredientId"]] = pending[part["ingredientId"]]["_patch"]
        else:
            reasons = []
            if not kcal_ok:
                share = f" ({100 * (computed['kcal'] - stated['kcal']) / stated['kcal']:+.0f}%)" if stated["kcal"] else ""
                reasons.append(f"energy {computed['kcal']:.0f} kcal against {stated['kcal']:g} printed{share}")
                result.main_sources["kcal"] = main_sources(ingredients_list, servings, known, "kcal")
            if not net_ok:
                reasons.append(f"net carbs {computed['net']:.1f} g against {stated['net']:g} g printed")
                result.main_sources["net"] = main_sources(ingredients_list, servings, known, "net")
            result.reason = "; ".join(reasons)
    return Build(results=results, book_name=os.path.basename(book_path), pending_used=pending_used,
                 assumed_non_impact=sorted(assumed))


# --------------------------------------------------------------------------- #
# Output
# --------------------------------------------------------------------------- #

def to_json(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def write_text(path, text):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(text)
    os.replace(tmp, path)


def read_text(path):
    try:
        with open(path, encoding="utf-8", newline="") as handle:
            return handle.read()
    except FileNotFoundError:
        return None


def summary_lines(result):
    kcal, net = result.differences()
    lines = [f"{len(result.results)} cards: {len(result.rows)} in the pack, {len(result.excluded)} left out"]
    if kcal:
        worst_kcal = max(kcal, key=lambda pair: abs(pair[0]))
        worst_net = max(net, key=lambda pair: abs(pair[0]))
        lines.append(f"  energy against the card: median difference {statistics.median(abs(d) for d, _ in kcal):.1f}%, "
                     f"largest {worst_kcal[0]:+.1f}% ({worst_kcal[1]})")
        lines.append(f"  net carbs against the card: median difference {statistics.median(abs(d) for d, _ in net):.2f} g, "
                     f"largest {worst_net[0]:+.2f} g ({worst_net[1]})")
    return lines


def report_lines(result):
    lines = [f"{'card':<26} {'srv':>5} {'kcal':>12} {'net carbs':>12} {'protein':>12} {'fat':>12} {'fiber':>11}   verdict",
             f"{'':<26} {'':>5} {'card   table':>12} {'card   table':>12} {'card   table':>12} {'card   table':>12} {'card  table':>11}"]
    for r in result.results:
        s, c = r.card.stated, r.computed
        if c is None:
            lines.append(f"{r.card.id:<26} {'':>5} {s['kcal']:>5g}        {s['net']:>5g}        {'':>25}             LEFT OUT: {r.reason}")
            continue
        lines.append(f"{r.card.id:<26} {r.record['servings']:>5g} {s['kcal']:>5g} {c['kcal']:>6.0f} {s['net']:>5g} {c['net']:>6.1f} "
                     f"{s['protein']:>5g} {c['protein']:>6.1f} {s['fat']:>5g} {c['fat']:>6.1f} {s['fiber']:>4g} {c['fiber']:>6.1f}   "
                     + ("ok" if r.included else "LEFT OUT: " + r.reason))
    return lines


def explain_lines(result, card_id):
    match = next((r for r in result.results if r.card.id == card_id or "kb-" + r.card.id == card_id), None)
    if match is None:
        return [f'no card has the id "{card_id}"']
    card, recipe = match.card, match.recipe
    lines = [f"{card.id} (line {card.line}): {card.title}", f"  Makes {card.makes} | {card.strip_label} | stated {card.stated}"]
    for trace in recipe.traces:
        lines.append(f"  [{trace.outcome}] {trace.line}")
        if trace.detail:
            lines.append(f"        {trace.detail}")
        for ingredient_id, grams in trace.amounts:
            lines.append(f"        {grams:9.2f} g  {ingredient_id}")
    if match.record:
        lines.append(f"  servings {match.record['servings']:g} ({match.record['serving_label']}), {match.record['serving_grams']} g each")
        lines.append("  per serving from the table: " + ", ".join(f"{k} {v:.1f}" for k, v in match.computed.items()))
        if match.record.get("contains"):
            lines.append("  the card also names (contains): " + ", ".join(match.record["contains"]))
    lines.append("  " + ("in the pack" if match.included else "left out: " + match.reason))
    return lines


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data-dir", help="a copy of src/data to read ingredients.json from and write both outputs into")
    parser.add_argument("--book", help="the cookbook HTML (default: the file beside the Food Map folder)")
    parser.add_argument("--excluded", help="where to write the list of cards left out (default: tools/cookbook/excluded.json)")
    parser.add_argument("--check", action="store_true", help="write nothing; exit 1 if the outputs on disk are not what would be written")
    parser.add_argument("--report", action="store_true", help="print every card with its printed and computed numbers; write nothing")
    parser.add_argument("--explain", metavar="CARD", action="append", help="print every line of a card and what became of it; write nothing")
    parser.add_argument("--allow-pending", action="store_true",
                        help="write even though the pack names ingredients that only pending patch files add")
    args = parser.parse_args(argv)
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError, OSError):
            pass
    data_dir = os.path.abspath(args.data_dir) if args.data_dir else DATA_DIR
    try:
        result = build(data_dir=data_dir, book_path=args.book)
    except BuildError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    pack_path = os.path.join(data_dir, PACK_FILE)
    excluded_path = args.excluded or (os.path.join(data_dir, EXCLUDED_FILE_IN_COPY) if args.data_dir
                                      else os.path.join(TABLE_DIR, EXCLUDED_FILE))
    if args.explain:
        for card_id in args.explain:
            print("\n".join(explain_lines(result, card_id)))
        return 0
    if args.report:
        print("\n".join(report_lines(result)))
    print("\n".join(summary_lines(result)))
    for r in result.excluded:
        print(f"  left out  {r.card.id}: {r.reason}")
    if result.pending_used:
        by_patch = {}
        for ingredient_id, patch in result.pending_used.items():
            by_patch.setdefault(patch, []).append(ingredient_id)
        print("not in the ingredient table yet (added by patch files that are still pending):")
        for patch, ids in sorted(by_patch.items()):
            print(f"  {patch}: {', '.join(ids)}")
    if result.assumed_non_impact:
        print("counted as non-impact carbohydrate ahead of the patch that says so: " + ", ".join(result.assumed_non_impact))
    if args.report:
        return 0
    pack_text, excluded_text = to_json(result.rows), to_json(result.excluded_document())
    not_ready = ("the pack would name ingredients, or rest on values, that the data does not hold yet. Apply the pending "
                 "patches first (python -X utf8 tools/apply_patches.py) and run this again")
    if args.check:
        if not result.ready:
            print(f"\nNOT CHECKED: {not_ready}.", file=sys.stderr)
            return 3
        stale = [path for path, text in ((pack_path, pack_text), (excluded_path, excluded_text)) if read_text(path) != text]
        for path in stale:
            print(f"stale: {path}")
        if stale:
            print("run: python -X utf8 tools/build_cookbook_pack.py" + (f' --data-dir "{args.data_dir}"' if args.data_dir else ""))
        return 1 if stale else 0
    if not result.ready and not args.allow_pending:
        print(f"\nNOT WRITTEN: {not_ready}, or pass --allow-pending to write it anyway.", file=sys.stderr)
        return 3
    write_text(pack_path, pack_text)
    write_text(excluded_path, excluded_text)
    print(f"wrote {pack_path} ({len(result.rows)} recipes) and {excluded_path} ({len(result.excluded)} cards)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
