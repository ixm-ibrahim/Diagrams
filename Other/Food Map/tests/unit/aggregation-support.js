/* Shared by the W-AGG test files: the live data, a small fixture builder,
 * and a reference model that restates the aggregation arithmetic.
 *
 * The reference model is deliberately separate code. It keeps the same
 * order of floating-point operations as the app, so results can be compared
 * bit for bit rather than within a tolerance:
 *
 *   category  = plain mean of its member ingredients
 *   estimate  = one nominal serving of each listed category, so a meal's
 *               per-100 g value is the gram-weighted mean of the category
 *               densities; a record's own serving_grams only rescales the
 *               serving, never the density
 *   gram meal = sum of its ingredients over the finished weight
 *   draft     = each chosen ingredient at its own serving size
 */

import { loadData } from '../lib/harness.js';
import {
  NUTRIENT_FIELDS, FOOD_GROUPS, deriveNutrients,
  SERVING_GRAMS_BY_CATEGORY, SERVING_GRAMS_BY_FOOD_GROUP, SERVING_GRAMS_DEFAULT,
} from '../../src/data/schema.js';

/* The test server answers one request per connection, and on a busy machine
 * a request is now and then refused outright ("Failed to fetch"). That says
 * nothing about the data, so a refused request is tried again. An HTTP error
 * (a file that is not there) is a real answer and is not retried. */
async function loadJson(path, attempts = 4) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await loadData(path);
    } catch (err) {
      const refused = !/HTTP \d+/.test(String(err && err.message));
      if (!refused || attempt >= attempts) throw err;
      await new Promise(resolve => setTimeout(resolve, 150 * attempt));
    }
  }
}

let cache = null;

/** { ingredients, shipped, byId } from the JSON files the app loads. */
export function liveData() {
  if (!cache) {
    cache = (async () => {
      // One file at a time: five connections opened at once is what gets refused.
      const ingredients = await loadJson('src/data/ingredients.json');
      const files = [
        await loadJson('src/data/meals.json'),
        await loadJson('src/data/compositional-meals.json'),
        await loadJson('src/data/corpus-titled-meals.json'),
        await loadJson('src/data/cookbook-meals.json').catch(() => []),
      ];
      ingredients.forEach(deriveNutrients);
      const shipped = files
        .filter(Array.isArray)
        .flat()
        .filter(meal => meal && typeof meal === 'object');
      return { ingredients, shipped, byId: new Map(ingredients.map(i => [i.id, i])) };
    })();
    // A failed load must not be remembered: the next test should try again.
    cache.catch(() => { cache = null; });
  }
  return cache;
}

/** A record read as category-shaped: its gram list, if any, is set aside. */
export function categoryShaped(meal) {
  const { ingredients: _gramList, servings: _servings, yield_grams: _yield, ...rest } = meal;
  return rest;
}

/** Every `step`-th item: a spread across the whole list rather than its head. */
export function spread(items, step) {
  return items.filter((_, index) => index % step === 0);
}

/** A valid synthetic ingredient; nutrients not given are zero. */
export function food(id, fields = {}) {
  return deriveNutrients({
    id,
    name: `${id} (test)`,
    category: 'Test category',
    subcategory: 'Test subcategory',
    food_group: 'Vegetables',
    group_weights: [0, 1, 0],
    serving_grams: 100,
    contains: [],
    calories: 0, carbs: 0, protein: 0, fiber: 0, fat: 0,
    sodium: 0, sugar: 0, saturated_fat: 0, iron: 0,
    ...fields,
  });
}

// ---------- reference model ----------

export function sum(items, pick) {
  let total = 0;
  for (const item of items) total += pick(item);
  return total;
}

export function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/**
 * Map(group name → row) with the plain mean of each group's members.
 * `allowed` (a Set of ids) limits the members averaged; a group with no
 * allowed member keeps all of them. Each row records `members` (those
 * averaged) and `everyMember`.
 */
export function referenceGroups(ingredients, groupBy = 'category', allowed = null) {
  const membersOf = new Map();
  for (const ingredient of ingredients) {
    const key = ingredient[groupBy];
    if (key == null || key === '') continue;
    if (!membersOf.has(key)) membersOf.set(key, []);
    membersOf.get(key).push(ingredient);
  }
  const rows = new Map();
  for (const [name, everyMember] of membersOf) {
    const permitted = allowed ? everyMember.filter(m => allowed.has(m.id)) : everyMember;
    const members = permitted.length > 0 ? permitted : everyMember;
    const n = members.length;
    const row = { name, members, everyMember, noneAllowed: permitted.length === 0 };
    for (const field of NUTRIENT_FIELDS) row[field] = sum(members, m => m[field]) / n;
    row.group_weights = [0, 1, 2].map(i => sum(members, m => m.group_weights[i]) / n);
    row.food_group_weights = {};
    for (const group of FOOD_GROUPS) {
      row.food_group_weights[group] = members.filter(m => m.food_group === group).length / n;
    }
    if (groupBy === 'category') {
      row.serving_grams = SERVING_GRAMS_BY_CATEGORY[name] ?? SERVING_GRAMS_DEFAULT;
    } else if (groupBy === 'food_group') {
      row.serving_grams = SERVING_GRAMS_BY_FOOD_GROUP[name] ?? SERVING_GRAMS_DEFAULT;
    } else {
      const known = members.filter(m => Number.isFinite(m.serving_grams));
      row.serving_grams = known.length > 0
        ? sum(known, m => m.serving_grams) / known.length
        : SERVING_GRAMS_DEFAULT;
    }
    rows.set(name, row);
  }
  return rows;
}

export function dominantGroup(weights) {
  let best = null;
  let bestWeight = -Infinity;
  for (const group of FOOD_GROUPS) {
    if (weights[group] > bestWeight) { bestWeight = weights[group]; best = group; }
  }
  return best;
}

export const categoryShare = (row, group) => row.food_group_weights[group];
export const ingredientShare = (ingredient, group) => (ingredient.food_group === group ? 1 : 0);

/**
 * One nominal serving of each part. `parts` are category rows or ingredient
 * records; both carry per-100 g nutrients, serving_grams and group_weights.
 * `plate` in the result is the summed weight.
 */
export function referencePlate(parts, foodGroupShare) {
  const grams = part => part.serving_grams || SERVING_GRAMS_DEFAULT;
  let plate = sum(parts, grams);
  if (!(plate > 0)) plate = parts.length * SERVING_GRAMS_DEFAULT;
  const out = { plate };
  for (const field of NUTRIENT_FIELDS) {
    out[field] = sum(parts, part => (part[field] || 0) * (grams(part) / 100)) / plate * 100;
  }
  out.group_weights = [0, 1, 2].map(i => sum(parts, part => grams(part) * part.group_weights[i]) / plate);
  out.food_group_weights = {};
  for (const group of FOOD_GROUPS) {
    out.food_group_weights[group] = sum(parts, part => grams(part) * foodGroupShare(part, group)) / plate;
  }
  return out;
}

/** A shipped record aggregated from its category list, or null when none of its categories is known. */
export function referenceShippedMeal(meal, categories, overlay = { added: [], removed: [] }) {
  const removed = new Set(overlay.removed);
  const added = overlay.added.filter(name => categories.has(name));
  const names = [];
  for (const name of [...(meal.ingredient_categories || []), ...added]) {
    if (!removed.has(name) && !names.includes(name)) names.push(name);
  }
  const rows = names.map(name => categories.get(name)).filter(Boolean);
  if (rows.length === 0) return null;
  const plate = referencePlate(rows, categoryShare);
  return {
    ...plate,
    examples: names,
    serving_grams: Number.isFinite(meal.serving_grams) && meal.serving_grams > 0
      ? meal.serving_grams
      : plate.plate,
  };
}

/**
 * A gram list summed. Entries with an unknown id or without a positive
 * weight do not count. `finishedGrams` is the weight of the dish as served
 * (default: the sum of the ingredient weights). Returns null when nothing
 * counts; otherwise per-100 g nutrients, weights, `total` (ingredient
 * grams) and `used` (the entries counted).
 */
/* Written out here rather than imported, so the reference does not move
 * when the list under test does. */
export const REFERENCE_COOKING_LIQUIDS = new Set([
  'water', 'sparkling-water', 'club-soda', 'chicken-broth', 'beef-broth', 'vegetable-broth',
  'bone-broth-chicken', 'mushroom-broth', 'miso-broth', 'dashi',
]);

export function referenceGramMeal(list, byId, finishedGrams = null) {
  const used = list.filter(entry => entry && byId.has(entry.ingredientId)
    && Number.isFinite(entry.grams) && entry.grams > 0);
  const total = sum(used, entry => entry.grams);
  if (!(total > 0)) return null;
  const finished = finishedGrams || total;
  const out = { total, used };
  for (const field of NUTRIENT_FIELDS) {
    out[field] = sum(used, entry => entry.grams * byId.get(entry.ingredientId)[field]) / finished;
  }
  out.group_weights = [0, 1, 2].map(
    i => sum(used, entry => entry.grams * byId.get(entry.ingredientId).group_weights[i]) / total);
  // Water and broth are left out of what the dish is made of, unless the
  // recipe is nothing else.
  const withGroup = used.filter(entry => byId.get(entry.ingredientId).food_group);
  const solid = withGroup.filter(entry => !REFERENCE_COOKING_LIQUIDS.has(entry.ingredientId));
  const grouped = solid.length > 0 ? solid : withGroup;
  const groupedTotal = sum(grouped, entry => entry.grams);
  out.food_group_weights = {};
  for (const group of FOOD_GROUPS) {
    out.food_group_weights[group] = sum(
      grouped.filter(entry => byId.get(entry.ingredientId).food_group === group),
      entry => entry.grams,
    ) / groupedTotal;
  }
  return out;
}

// ---------- comparison ----------

/**
 * Collects differences instead of stopping at the first, so one run shows
 * whether a change moved one number or all of them. Numbers are compared
 * exactly.
 */
export function differences() {
  const found = [];
  return {
    number(actual, expected, label) {
      if (!(actual === expected || (Number.isNaN(actual) && Number.isNaN(expected)))) {
        found.push(`${label}: expected ${expected}, got ${actual}`);
      }
    },
    value(actual, expected, label) {
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        found.push(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
      }
    },
    /** Nutrients, colour weights and food-group weights of an aggregate against a reference row. */
    numbers(actual, expected, label) {
      if (!actual || !expected) {
        found.push(`${label}: expected ${expected ? 'an aggregate' : 'nothing'}, got ${actual ? 'an aggregate' : actual}`);
        return;
      }
      for (const field of NUTRIENT_FIELDS) this.number(actual[field], expected[field], `${label} ${field}`);
      for (const i of [0, 1, 2]) {
        this.number(actual.group_weights[i], expected.group_weights[i], `${label} group_weights[${i}]`);
      }
      for (const group of FOOD_GROUPS) {
        this.number(actual.food_group_weights[group], expected.food_group_weights[group],
          `${label} food_group_weights[${group}]`);
      }
    },
    count: () => found.length,
    assertNone(context) {
      if (found.length > 0) {
        throw new Error(`${context}: ${found.length} difference(s). First: ${found.slice(0, 5).join(' | ')}`);
      }
    },
  };
}
