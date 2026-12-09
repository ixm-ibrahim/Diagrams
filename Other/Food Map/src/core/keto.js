/* Keto rules — the single place "keto" is defined.
 *
 * Everything that says "keto" in the app goes through this module: the Keto
 * and Low-carb rule filters, the Keto diet checkbox at Meals level, the
 * keto-friendly / limit / avoid tags, the badges in the detail panel and the
 * day plan's carb budget. Change a number here (or in the user's saved
 * ketoSettings) and every surface follows.
 *
 * Two ideas carry the design:
 *
 * 1. A carb limit is an AMOUNT, so foods are judged per serving. Judging by
 *    density alone (per 100 g) rejects eggs and spinach for not being fatty
 *    and lets nothing sensible through.
 *
 * 2. Amount alone is not enough. Sugar is listed at a 4 g serving and flour
 *    at 30 g, so "≤ 5 g net carbs per serving" would pass table sugar. A
 *    density guard (per 100 g) and a list of inherently high-carb categories
 *    close that door, while seasoning-size foods (a gram of cumin) stay in.
 *
 * "Net carbs" = carbs − fiber − non-impact carbs (see deriveNutrients in
 * data/schema.js). It is a low-carb convention, not a regulated term.
 */

import { servingGramsFor } from '../data/schema.js';

export const KETO_DEFAULTS = Object.freeze({
  dailyNetCarbs: 20,    // g net carbs per day — the budget shown in the day plan
  perMealNetCarbs: 10,  // g net carbs per serving for a meal to count as keto
  perItemNetCarbs: 5,   // g net carbs per serving for a single food to be "friendly"
  per100gNetCarbs: 10,  // density guard: g net carbs per 100 g
});

/* Allowed range for each setting; values outside are pulled back in so a
 * hand-edited or imported settings blob cannot switch the rule off. */
const SETTING_LIMITS = {
  dailyNetCarbs:   [5, 150],
  perMealNetCarbs: [1, 60],
  perItemNetCarbs: [0.5, 30],
  per100gNetCarbs: [1, 50],
};

/** Merge saved settings over the defaults, ignoring anything unusable. */
export function resolveKetoSettings(saved) {
  const out = { ...KETO_DEFAULTS };
  if (saved && typeof saved === 'object') {
    for (const key of Object.keys(KETO_DEFAULTS)) {
      const value = Number(saved[key]);
      if (!Number.isFinite(value)) continue;
      const [lo, hi] = SETTING_LIMITS[key];
      out[key] = Math.min(hi, Math.max(lo, value));
    }
  }
  return out;
}

/* Categories that are carbohydrate by nature. Two uses:
 *   - a single food in one of them is never "friendly" on a small nominal
 *     serving unless its own numbers are low (carrots, peanuts);
 *   - a meal whose numbers are ESTIMATED from category averages is not keto
 *     if it lists one, because those averages enter at nominal portions.
 * Kept in step with DIETS.keto.excludedCategories in data/schema.js (a unit
 * test checks the two lists match). */
export const KETO_HIGH_CARB_CATEGORIES = new Set([
  'Whole grains', 'Refined grains', 'Bread & rolls',
  'Baked snacks & pastries', 'Flours', 'Prepared mixes', 'Legumes',
  'Starchy vegetables', 'Sugar & sweeteners', 'Candy & desserts',
  'Jams & preserves', 'Frozen dairy', 'Juices', 'Soft drinks',
  'Tropical fruits', 'Temperate fruits', 'Dried fruits',
]);

/* Foods used a pinch or a teaspoon at a time (spices, dried herbs, garlic).
 * Their density is high but the amount eaten is tiny, so the density guard
 * does not apply to them — unless they are in a high-carb category (sugar is
 * also "a teaspoon"). */
const PINCH_GRAMS = 15;

const EPS = 1e-9;

/* True when a food, or any member of an average, belongs to a high-carb
 * category. An average grouped by subcategory or food group is named after
 * that group ("Sugar", "Sweets"), so its own `category` says nothing about
 * what it holds; aggregateByCategory lists its members' categories in
 * `member_categories` for this test. */
function isHighCarbRecord(item) {
  if (!item) return false;
  if (KETO_HIGH_CARB_CATEGORIES.has(item.category)) return true;
  return Array.isArray(item.member_categories)
    && item.member_categories.some(name => KETO_HIGH_CARB_CATEGORIES.has(name));
}

/** Net carbs per 100 g for any ingredient-shaped record (ingredient, category or meal aggregate). */
export function netCarbsPer100g(item) {
  if (!item) return 0;
  if (Number.isFinite(item.net_carbs)) return Math.max(0, item.net_carbs);
  return Math.max(0, (+item.carbs || 0) - (+item.fiber || 0) - (+item.non_impact_carbs || 0));
}

/** Serving weight / 100, i.e. the factor that turns a per-100 g value into a per-serving one. */
export function servingScale(item) {
  const grams = servingGramsFor(item);
  return Number.isFinite(grams) && grams > 0 ? grams / 100 : 1;
}

/** Net carbs in one serving. */
export function netCarbsPerServing(item) {
  return netCarbsPer100g(item) * servingScale(item);
}

/** Any stored or derived nutrient, per serving. */
export function perServing(item, nutrient) {
  return (+((item || {})[nutrient]) || 0) * servingScale(item);
}

/**
 * Share of energy from fat, protein and net carbs (each 0..1, summing to 1),
 * using 9 / 4 / 4 kcal per gram. Returns null for an item with no energy
 * from macronutrients (water, salt). Independent of serving size.
 */
export function energySplit(item) {
  if (!item) return null;
  const fatKcal = 9 * Math.max(0, +item.fat || 0);
  const proteinKcal = 4 * Math.max(0, +item.protein || 0);
  const carbKcal = 4 * netCarbsPer100g(item);
  const total = fatKcal + proteinKcal + carbKcal;
  if (!(total > 0)) return null;
  return { fat: fatKcal / total, protein: proteinKcal / total, carbs: carbKcal / total };
}

/**
 * How a single food (or a category average) fits a ketogenic diet:
 *   'friendly' — eat freely within reason: at or under the per-item limit per
 *                serving, and not carb-dense (or used a pinch at a time);
 *   'limit'    — fits in a measured amount: at or under the per-meal limit
 *                per serving;
 *   'avoid'    — everything else, and any carb-dense food from a high-carb
 *                category whatever its nominal serving.
 */
export function ketoTier(item, settings = KETO_DEFAULTS) {
  const per100 = netCarbsPer100g(item);
  const grams = servingGramsFor(item);
  const perServ = per100 * (Number.isFinite(grams) && grams > 0 ? grams / 100 : 1);
  const highCarbCategory = isHighCarbRecord(item);
  const dense = per100 > settings.per100gNetCarbs + EPS;
  const veryDense = per100 > 2 * settings.per100gNetCarbs + EPS;
  const pinch = Number.isFinite(grams) && grams > 0 && grams <= PINCH_GRAMS && !highCarbCategory;

  if (perServ <= settings.perItemNetCarbs + EPS && (!dense || pinch)) return 'friendly';
  if (perServ <= settings.perMealNetCarbs + EPS && !(highCarbCategory && veryDense)) return 'limit';
  return 'avoid';
}

export const KETO_TIER_LABELS = {
  friendly: 'Keto-friendly',
  limit: 'Keto: small amounts',
  avoid: 'Keto: avoid',
};

/* An estimate's carb figure counts each category at one nominal serving:
 * sugar enters a plate at a teaspoon and flour at 30 g, whatever the dish
 * really holds. Its numbers cannot clear a meal that lists such a category,
 * so both meal rules refuse it. A gram recipe is judged on its numbers. */
export function estimateListsHighCarbCategory(agg, categories = null) {
  if (!agg || agg.isEstimate === false) return false;
  const names = categories || (Array.isArray(agg.examples) ? agg.examples : []);
  return names.some(name => KETO_HIGH_CARB_CATEGORIES.has(name));
}

/**
 * Is this meal keto? `agg` is a meal aggregate (per-100 g nutrients plus
 * serving_grams). `categories` is the list of category names the meal is
 * made of; pass it when the caller has a better list than `agg.examples`
 * (see mealCategoryNames in diet-compatibility.js).
 *
 * A meal built from real gram quantities (agg.isEstimate === false) is
 * judged on its numbers alone. An estimate is also rejected when it lists a
 * high-carb category.
 */
export function isKetoMeal(agg, settings = KETO_DEFAULTS, categories = null) {
  if (!agg) return false;
  if (!(netCarbsPerServing(agg) <= settings.perMealNetCarbs + EPS)) return false;
  return !estimateListsHighCarbCategory(agg, categories);
}

/** Low-carb, the looser sibling: up to twice the keto per-meal limit, with
 *  the same refusal of an estimate that lists a high-carb category. */
export function isLowCarbMeal(agg, settings = KETO_DEFAULTS, categories = null) {
  if (!agg) return false;
  if (!(netCarbsPerServing(agg) <= 2 * settings.perMealNetCarbs + EPS)) return false;
  return !estimateListsHighCarbCategory(agg, categories);
}

const ESTIMATE_GUARD_TEXT = 'A meal whose numbers are estimates is also left out when it lists a high-carb category '
  + '(such as grains, bread, flour, sugar, sweets, starchy vegetables, legumes, fruit or juice).';

/* Rule filters: named filters that are a RULE rather than a slider position,
 * because they need per-serving and per-100 g tests at once. state.ruleFilters
 * holds the active keys; an item must satisfy every active rule. */
export const RULE_FILTERS = {
  keto: {
    key: 'keto',
    label: 'Keto',
    item: (item, settings) => ketoTier(item, settings) === 'friendly',
    meal: (agg, settings, categories) => isKetoMeal(agg, settings, categories),
    describe: (s) => `Net carbs ≤ ${s.perItemNetCarbs} g per serving and ≤ ${s.per100gNetCarbs} g per 100 g; `
      + `meals ≤ ${s.perMealNetCarbs} g net carbs per serving. ${ESTIMATE_GUARD_TEXT}`,
  },
  'low-carb': {
    key: 'low-carb',
    label: 'Low-carb',
    item: (item, settings) => ketoTier(item, settings) !== 'avoid',
    meal: (agg, settings, categories) => isLowCarbMeal(agg, settings, categories),
    /* The second clause is ketoTier's high-carb density guard: without it the
     * text cannot explain why sugar, at a few grams a serving, is hidden. */
    describe: (s) => `Net carbs ≤ ${s.perMealNetCarbs} g per serving for a single food, `
      + `unless it is from a high-carb category and holds more than ${2 * s.per100gNetCarbs} g per 100 g; `
      + `meals ≤ ${2 * s.perMealNetCarbs} g net carbs per serving. ${ESTIMATE_GUARD_TEXT}`,
  },
};

export const RULE_FILTER_KEYS = Object.keys(RULE_FILTERS);

/**
 * Ids in `dataset` that the active rule filters hide, or null when no rule is
 * active.
 *   activeKeys   — state.ruleFilters
 *   level        — 'individual' | 'category' | 'meal'
 *   dataset      — the records currently plotted at that level
 *   settings     — resolveKetoSettings(state.ketoSettings)
 *   categoriesOf — optional (mealAggregate) => string[] for meals
 */
export function ruleFilterHiddenIds(activeKeys, level, dataset, { settings = KETO_DEFAULTS, categoriesOf = null } = {}) {
  const rules = (activeKeys || []).map(key => RULE_FILTERS[key]).filter(Boolean);
  if (rules.length === 0) return null;
  const hidden = new Set();
  for (const item of dataset || []) {
    let pass = true;
    for (const rule of rules) {
      const ok = level === 'meal'
        ? rule.meal(item, settings, categoriesOf ? categoriesOf(item) : null)
        : rule.item(item, settings);
      if (!ok) { pass = false; break; }
    }
    if (!pass) hidden.add(item.id);
  }
  return hidden;
}
