/* Which diets a meal fits, worked out at runtime from the meal as it is
 * plotted right now.
 *
 * The rules are the DIETS table in data/schema.js; the `diet_compatibility`
 * arrays in the meal JSON files are not read. Any meal aggregate can be
 * judged — shipped, user-built, remix draft, or changed by "Modify all
 * meals" — so the Diet filter and the diet badges describe what is on
 * screen.
 *
 * A meal whose full ingredient list is known is judged ingredient by
 * ingredient; an estimate is judged by the categories it lists and the
 * example ingredients it names. Keto is an amount per serving and is
 * decided in core/keto.js; High protein is the high-protein nutrient tag.
 */

import { DIETS, NUTRIENT_META, NUTRIENT_TAG_RULES, nutrientTagRuleText } from '../data/schema.js';
import { isKetoMeal, KETO_DEFAULTS } from './keto.js';

/* True when the aggregate's `example_ingredients` is its whole ingredient
 * list rather than a few examples: a shipped gram recipe (kind 'exact'), a
 * user-built gram meal (kind 'ingredient'), or an ingredient-mode remix
 * draft (examplesAreIngredients). */
function listsEveryIngredient(agg) {
  return agg.kind === 'exact' || agg.kind === 'ingredient' || agg.examplesAreIngredients === true;
}

/**
 * The category names a meal aggregate is made of.
 *
 * For a category-shaped meal (the shipped estimates, category remixes)
 * `agg.examples` IS the category list. For a meal defined by real
 * ingredients `agg.examples` holds ingredient NAMES, so the categories are
 * looked up from `agg.example_ingredients`.
 */
export function mealCategoryNames(agg, ingredientById = null) {
  if (!agg) return [];
  if (listsEveryIngredient(agg) && ingredientById && Array.isArray(agg.example_ingredients)) {
    const names = new Set();
    for (const id of agg.example_ingredients) {
      const ingredient = ingredientById.get(id);
      if (ingredient && ingredient.category) names.add(ingredient.category);
    }
    return [...names];
  }
  return Array.isArray(agg.examples) ? agg.examples : [];
}

const has = (list, value) => Array.isArray(list) && list.includes(value);

/** True when one ingredient rules a meal out of the diet `rule`. */
export function ingredientFailsDiet(rule, ingredient) {
  if (!rule || !ingredient) return false;
  if (has(rule.allowedIngredients, ingredient.id)) return false;
  if (has(rule.excludedCategories, ingredient.category)) return true;
  if (has(rule.excludedIngredients, ingredient.id)) return true;
  const contains = Array.isArray(ingredient.contains) ? ingredient.contains : [];
  return contains.some(tag => has(rule.excludedContains, tag));
}

function knownIngredients(agg, ingredientById) {
  if (!ingredientById || !Array.isArray(agg.example_ingredients)) return [];
  return agg.example_ingredients.map(id => ingredientById.get(id)).filter(Boolean);
}

function fitsByComposition(rule, agg, categories, ingredientById) {
  const judgedByIngredient = listsEveryIngredient(agg) && ingredientById && Array.isArray(agg.example_ingredients);
  if (!judgedByIngredient) {
    if (rule.needsIngredientList) return false;
    if (categories.some(name => has(rule.excludedCategories, name))) return false;
  }
  return !knownIngredients(agg, ingredientById).some(ingredient => ingredientFailsDiet(rule, ingredient));
}

function fitsNutrientBounds(rule, agg) {
  if (rule.tag && !(NUTRIENT_TAG_RULES[rule.tag] && NUTRIENT_TAG_RULES[rule.tag](agg))) return false;
  if (rule.nutrientMin && !Object.entries(rule.nutrientMin)
    .every(([nutrient, min]) => Number.isFinite(agg[nutrient]) && agg[nutrient] >= min)) return false;
  if (rule.nutrientMax && !Object.entries(rule.nutrientMax)
    .every(([nutrient, max]) => Number.isFinite(agg[nutrient]) && agg[nutrient] <= max)) return false;
  return true;
}

/**
 * Diet keys (in DIETS order) the meal aggregate is compatible with.
 *   ingredientById — Map(id → ingredient); needed to judge a meal by its
 *                    ingredients. Without it every meal is judged by its
 *                    categories, and a diet that needs the ingredient list
 *                    is never given.
 *   ketoSettings   — resolveKetoSettings(state.ketoSettings)
 */
export function computeDiets(agg, { ingredientById = null, ketoSettings = KETO_DEFAULTS } = {}) {
  if (!agg) return [];
  const categories = mealCategoryNames(agg, ingredientById);
  const out = [];
  for (const key of Object.keys(DIETS)) {
    const rule = DIETS[key];
    if (key === 'keto') {
      if (isKetoMeal(agg, ketoSettings, categories)) out.push(key);
      continue;
    }
    if (!fitsByComposition(rule, agg, categories, ingredientById)) continue;
    if (!fitsNutrientBounds(rule, agg)) continue;
    out.push(key);
  }
  return out;
}

function formatLimit(value) {
  return String(Math.round(value * 10) / 10);
}

/**
 * How a diet is judged, in plain sentences for its hover text. Built from
 * the same rule data computeDiets reads, so the two cannot drift apart.
 */
export function describeDiet(diet, ketoSettings = KETO_DEFAULTS) {
  if (!diet) return '';
  if (diet.key === 'keto') {
    return `At most ${formatLimit(ketoSettings.perMealNetCarbs)} g net carbs per serving. `
      + 'A meal whose numbers are estimates is also left out when it lists a high-carb category.';
  }
  const parts = [];
  if (diet.needsIngredientList) {
    parts.push('Judged by ingredient, so only meals whose ingredients are all known can qualify; '
      + 'an estimate never carries it.');
  }
  if (diet.ingredientSummary) parts.push(`Leaves out meals with ${diet.ingredientSummary}.`);
  if (Array.isArray(diet.excludedCategories) && diet.excludedCategories.length > 0) {
    parts.push(`${diet.ingredientSummary ? 'Also leaves out' : 'Leaves out'} meals that list: `
      + `${diet.excludedCategories.join(', ')}.`);
  }
  if (diet.tag) parts.push(nutrientTagRuleText(diet.tag));
  const bound = (nutrient, amount, word) => {
    const meta = NUTRIENT_META[nutrient];
    const name = meta ? meta.label.toLowerCase() : nutrient;
    const unit = meta ? meta.unit : '';
    parts.push(`${word} ${amount} ${unit} ${name} per 100 g.`.replace(/\s+/g, ' '));
  };
  for (const [nutrient, min] of Object.entries(diet.nutrientMin || {})) bound(nutrient, min, 'At least');
  for (const [nutrient, max] of Object.entries(diet.nutrientMax || {})) bound(nutrient, max, 'At most');
  return parts.join(' ');
}
