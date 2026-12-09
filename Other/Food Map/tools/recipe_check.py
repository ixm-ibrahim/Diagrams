"""Per-serving figures for the gram recipes, with the unlikely ones flagged.

    python -X utf8 tools/recipe_check.py                 # every meal that has a gram recipe
    python -X utf8 tools/recipe_check.py --flagged       # only the ones worth a second look
    python -X utf8 tools/recipe_check.py --sort kcal     # also: grams, net, protein, name
    python -X utf8 tools/recipe_check.py --json          # the same rows as JSON
    python -X utf8 tools/recipe_check.py tools/data-patches/710-recipes-a.json other.json
                                                         # the recipes in these patch files, before they are applied

For each recipe it prints, per serving: grams, kcal, net carbs, carbs, protein
and fat, worked out from the ingredient rows (per 100 g) and the gram amounts.

A recipe is flagged when one serving is under 60 or over 1,500 kcal, under 30 or
over 900 g, holds more than 120 g of protein, has more than 600 g of a single
ingredient, or names an ingredient that does not exist. A flag is a prompt to
look, not a verdict: a pot of tea is under 60 kcal and that is fine.

Given patch files, the recipes are read from the patches themselves and the
ingredient values are the ones the dataset will hold once every pending patch
up to the last named one has been applied, so a recipe can use an ingredient
that an earlier patch adds. Nothing is written.
"""

from __future__ import annotations

import argparse
import json
import os
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import apply_patches as AP  # noqa: E402
import validate as V  # noqa: E402

KCAL_MIN, KCAL_MAX = 60, 1500
GRAMS_MIN, GRAMS_MAX = 30, 900
PROTEIN_MAX = 120
INGREDIENT_MAX = 600      # grams of one ingredient in one serving

THRESHOLDS = {
    "kcal_min": KCAL_MIN, "kcal_max": KCAL_MAX, "grams_min": GRAMS_MIN, "grams_max": GRAMS_MAX,
    "protein_max": PROTEIN_MAX, "ingredient_max_grams_per_serving": INGREDIENT_MAX,
}


def flags_for(per):
    flags = []
    if per["missing"]:
        flags.append("unknown ingredient: " + ", ".join(str(i) for i in per["missing"]))
    if per["kcal"] < KCAL_MIN:
        flags.append(f"under {KCAL_MIN} kcal")
    if per["kcal"] > KCAL_MAX:
        flags.append(f"over {KCAL_MAX} kcal")
    if per["grams"] < GRAMS_MIN:
        flags.append(f"under {GRAMS_MIN} g")
    if per["grams"] > GRAMS_MAX:
        flags.append(f"over {GRAMS_MAX} g")
    if per["protein"] > PROTEIN_MAX:
        flags.append(f"over {PROTEIN_MAX} g protein")
    largest_id, largest_grams = per["largest"]
    if largest_id is not None and largest_grams / per["servings"] > INGREDIENT_MAX:
        flags.append(f"{largest_grams / per['servings']:.0f} g of {largest_id} in one serving")
    return flags


def describe(meal, where, ingredient_by_id):
    """One report row for a meal-shaped record that has `ingredients` and `servings`."""
    problems = []
    parts = meal.get("ingredients")
    if not isinstance(parts, list) or not parts:
        problems.append("no ingredient list")
        parts = []
    usable = [p for p in parts if isinstance(p, dict) and V.is_number(p.get("grams")) and p["grams"] > 0]
    if len(usable) != len(parts):
        problems.append(f"{len(parts) - len(usable)} ingredient entries without a usable gram amount")
    servings = meal.get("servings")
    if not (V.is_number(servings) and servings >= 1):
        problems.append(f"servings is {json.dumps(servings)}; counted as 1")
    shaped = {"ingredients": usable, "servings": servings if V.is_number(servings) and servings >= 1 else 1}
    if V.is_number(meal.get("yield_grams")) and meal["yield_grams"] > 0:
        shaped["yield_grams"] = meal["yield_grams"]
    per = V.recipe_nutrition(shaped, ingredient_by_id)
    return {
        "id": meal.get("id"),
        "name": meal.get("name") or "",
        "where": where,
        "servings": per["servings"],
        "ingredients": len(usable),
        "grams": round(per["grams"], 1),
        "kcal": round(per["kcal"], 1),
        "net_carbs": round(per["net_carbs"], 1),
        "carbs": round(per["carbs"], 1),
        "protein": round(per["protein"], 1),
        "fat": round(per["fat"], 1),
        "fiber": round(per["fiber"], 1),
        "flags": problems + (flags_for(per) if usable else []),
    }


def rows_from_data(data_dir):
    dataset = V.load_dataset(data_dir)
    ingredient_by_id = dataset.ingredient_index()
    return [describe(row, file_name, ingredient_by_id)
            for file_name, row in dataset.meal_rows() if isinstance(row, dict) and "ingredients" in row]


def rows_from_patches(paths, data_dir, patch_dir, ledger_path):
    """Rows for the recipes written in the given patch files, valued against the dataset as it will be."""
    vocab = V.load_vocab()
    files = AP.load_data_files(data_dir)
    in_folder = [AP.load_patch(path) for path in AP.list_patch_files(patch_dir)]
    by_path = {os.path.normcase(os.path.abspath(p.path)): p for p in in_folder}
    named, missing = AP.resolve_targets(paths, patch_dir, by_path)
    if missing:
        raise SystemExit("no such patch file: " + ", ".join(missing))
    outside = [p for p in named if os.path.normcase(os.path.abspath(p.path)) not in by_path]
    everything = sorted([p for p in in_folder if p.name not in {q.name for q in outside}] + outside,
                        key=lambda p: p.name)
    AP.classify(everything, AP.read_ledger(ledger_path))
    named_ids = {p.id for p in named}
    last = max(p.name for p in named)
    # An applied patch is already in the data; a named one is replayed so its own
    # new ingredients are there even if the rest of it has problems.
    sequence = [p for p in everything
                if p.name <= last and (p.state == "pending" or (p.id in named_ids and p.state == "changed"))]
    workspace = AP.apply_sequence(files, vocab, sequence, set(), tolerant=True)

    rows = []
    for patch in named:
        recipes = patch.body.get("meals", {}).get("recipes") if isinstance(patch.body, dict) and isinstance(patch.body.get("meals"), dict) else None
        if not isinstance(recipes, dict):
            continue
        for meal_id, recipe in recipes.items():
            entry = workspace.meal.get(meal_id)
            shaped = dict(recipe) if isinstance(recipe, dict) else {}
            shaped["id"] = meal_id
            shaped["name"] = entry[1].get("name", "") if entry else ""
            row = describe(shaped, patch.name, workspace.ing)
            if not entry:
                row["flags"].insert(0, "no meal with this id")
            rows.append(row)
    return rows


SORT_KEYS = {
    "kcal": lambda r: -r["kcal"], "grams": lambda r: -r["grams"], "net": lambda r: -r["net_carbs"],
    "protein": lambda r: -r["protein"], "name": lambda r: (r["name"] or r["id"] or "").lower(),
}


def summary_of(rows):
    flagged = [r for r in rows if r["flags"]]
    out = {"recipes": len(rows), "flagged": len(flagged)}
    if rows:
        out["median_kcal"] = round(statistics.median(r["kcal"] for r in rows), 1)
        out["median_net_carbs"] = round(statistics.median(r["net_carbs"] for r in rows), 1)
        out["median_grams"] = round(statistics.median(r["grams"] for r in rows), 1)
    return out


def format_table(rows):
    width = min(46, max([len(str(r["id"])) for r in rows] + [4]))
    head = f"{'meal':<{width}} {'serv':>5} {'g':>6} {'kcal':>6} {'net':>6} {'carbs':>6} {'prot':>6} {'fat':>6}  flags"
    lines = [head, "-" * len(head)]
    for r in rows:
        meal_id = str(r["id"])
        meal_id = meal_id if len(meal_id) <= width else meal_id[:width - 1] + "~"
        servings = f"{r['servings']:g}"
        lines.append(f"{meal_id:<{width}} {servings:>5} {r['grams']:>6.0f} {r['kcal']:>6.0f} {r['net_carbs']:>6.1f} "
                     f"{r['carbs']:>6.1f} {r['protein']:>6.1f} {r['fat']:>6.1f}  " + "; ".join(r["flags"]))
    return "\n".join(lines)


def main(argv=None):
    V.utf8_console()
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("patches", nargs="*", help="patch files whose recipes to check (default: the recipes in the data)")
    parser.add_argument("--flagged", action="store_true", help="list only the flagged recipes")
    parser.add_argument("--sort", choices=sorted(SORT_KEYS), help="order of the rows (default: as stored)")
    parser.add_argument("--json", action="store_true", help="print JSON instead of a table")
    parser.add_argument("--fail-on-flags", action="store_true", help="exit with status 1 when any recipe is flagged")
    parser.add_argument("--data-dir", help="folder holding the JSON files (default: src/data)")
    parser.add_argument("--patch-dir", help="folder holding the patch files (default: tools/data-patches)")
    parser.add_argument("--ledger", help="the record of applied patches (as for apply_patches.py)")
    args = parser.parse_args(argv)

    data_dir = os.path.abspath(args.data_dir) if args.data_dir else V.DATA_DIR
    patch_dir = os.path.abspath(args.patch_dir) if args.patch_dir else AP.PATCH_DIR
    if args.ledger:
        ledger_path = os.path.abspath(args.ledger)
    else:
        ledger_path = os.path.join(data_dir if args.data_dir else patch_dir, AP.LEDGER_NAME)

    try:
        if args.patches:
            rows = rows_from_patches(args.patches, data_dir, patch_dir, ledger_path)
        else:
            rows = rows_from_data(data_dir)
    except (V.VocabError, V.DataError, AP.LedgerError) as exc:
        print(f"cannot check: {exc}", file=sys.stderr)
        return 2

    summary = summary_of(rows)
    if args.sort:
        rows.sort(key=SORT_KEYS[args.sort])
    shown = [r for r in rows if r["flags"]] if args.flagged else rows
    if args.json:
        print(json.dumps({"thresholds": THRESHOLDS, "summary": summary, "recipes": shown}, indent=2, ensure_ascii=False))
    elif not rows:
        print("no gram recipes" + (" in the named patches" if args.patches else " in the data yet"))
    else:
        if shown:
            print(format_table(shown))
            print()
        print(f"{summary['recipes']} recipes, {summary['flagged']} flagged; per serving, median "
              f"{summary['median_grams']:.0f} g, {summary['median_kcal']:.0f} kcal, {summary['median_net_carbs']:.1f} g net carbs")
        print(f"flags: under {KCAL_MIN} or over {KCAL_MAX} kcal; under {GRAMS_MIN} or over {GRAMS_MAX} g; "
              f"over {PROTEIN_MAX} g protein; over {INGREDIENT_MAX} g of one ingredient (all per serving); unknown ingredient")
    return 1 if args.fail_on_flags and summary["flagged"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
