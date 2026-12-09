/* Aggregates: categories and meals as ingredient-shaped records.
 *
 * Every function here returns records with the shape of an ingredient
 * (per-100 g nutrients, group_weights, serving_grams, …) so a category or a
 * meal flows through normalisation, the scene and the table like any food.
 *
 * A meal gets its numbers in one of two ways, and its aggregate says which:
 *
 *   estimate (isEstimate: true) — the record only lists categories. Each
 *     category enters at one nominal serving and at the plain mean of its
 *     member ingredients. That describes a kind of dish rather than a dish,
 *     and is far off wherever one ingredient dominates or a category mixes
 *     unlike foods.
 *
 *   exact (isEstimate: false) — the record lists ingredients with gram
 *     amounts (a shipped recipe, or a meal the user built). The numbers are
 *     the sum of those ingredients and nothing else.
 *
 * Per-100 g values always describe 100 g of the dish as served, so the
 * per-100 g and per-serving readings are the same food at two scales:
 * per-serving = per-100 g × serving_grams ÷ 100, for every aggregate.
 */

import {
  NUTRIENT_FIELDS, FOOD_GROUPS,
  SERVING_GRAMS_BY_CATEGORY, SERVING_GRAMS_BY_FOOD_GROUP,
  SERVING_GRAMS_DEFAULT,
} from '../data/schema.js';
import { micronutrientTotals } from './micronutrients.js';

function categoryServingGrams(category, fallback = SERVING_GRAMS_DEFAULT) {
  if (category && SERVING_GRAMS_BY_CATEGORY[category] != null) {
    return SERVING_GRAMS_BY_CATEGORY[category];
  }
  return fallback;
}

/* Food-group weights: one-hot for a single ingredient, a blend for an
 * aggregate. The food-group colour scheme reads them, so a meal that spans
 * several groups gets a mixed colour instead of an arbitrary pick. */
function emptyFoodGroupWeights() {
  const w = {};
  for (const g of FOOD_GROUPS) w[g] = 0;
  return w;
}
function foodGroupWeightsFor(ingredient) {
  if (ingredient.food_group_weights) return ingredient.food_group_weights;
  const w = emptyFoodGroupWeights();
  if (ingredient.food_group && (ingredient.food_group in w)) w[ingredient.food_group] = 1;
  return w;
}
function averageFoodGroupWeights(items, weight = () => 1, recordOf = (item) => item) {
  const out = emptyFoodGroupWeights();
  let total = 0;
  for (const item of items) {
    const w = weight(item);
    if (!(w > 0)) continue;
    const fgw = foodGroupWeightsFor(recordOf(item));
    for (const g of FOOD_GROUPS) out[g] += w * fgw[g];
    total += w;
  }
  if (total > 0) for (const g of FOOD_GROUPS) out[g] /= total;
  return out;
}

function slugify(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/* Highest-weight food group. Ties go to the first in FOOD_GROUPS order so
 * the result is the same on every run. */
function dominantFoodGroup(weights, members) {
  if (!weights) return members?.[0]?.food_group || null;
  let best = null;
  let bestW = -Infinity;
  for (const g of FOOD_GROUPS) {
    const w = weights[g];
    if (typeof w === 'number' && w > bestW) { bestW = w; best = g; }
  }
  return best || members?.[0]?.food_group || null;
}

/* opts.allowedIngredientIds as a Set, or null when the caller set no limit. */
function allowedIdsFrom(opts) {
  const allowed = opts ? opts.allowedIngredientIds : null;
  if (!allowed) return null;
  if (typeof allowed.has === 'function') return allowed;
  return Array.isArray(allowed) ? new Set(allowed) : null;
}

function groupNote(used, total, noneAllowed, label) {
  const whole = `Mean across ${total} ${total === 1 ? 'entry' : 'entries'} in this ${label}`;
  if (noneAllowed) {
    return `${whole}; none ${total === 1 ? '' : 'of them '}is allowed, so the average could not be narrowed.`;
  }
  if (used === total) return `${whole}.`;
  const left = total - used;
  return `Mean across ${used} of ${total} entries in this ${label}; ${left} `
    + `${left === 1 ? 'is left out because it is' : 'are left out because they are'} not allowed.`;
}

/**
 * One record per group of ingredients: the plain mean of the members'
 * per-100 g nutrients. `groupBy` is 'category' (default), 'food_group' or
 * 'subcategory'; each row's `category` is the grouped value so lookups by
 * category name work at every grouping.
 *
 * opts.allowedIngredientIds (Set | null): when set, a group is averaged over
 * its allowed members only, and its note says how many entries were used.
 */
export function aggregateByCategory(ingredients, groupBy = 'category', opts = null) {
  const validGroupBy = ['food_group', 'category', 'subcategory'].includes(groupBy)
    ? groupBy : 'category';
  const allowed = allowedIdsFrom(opts);
  const groups = new Map();
  for (const f of ingredients || []) {
    const key = f[validGroupBy];
    if (key == null || key === '') continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }

  const label = validGroupBy.replace('_', ' ');
  const result = [];
  for (const [category, everyMember] of groups) {
    /* A group with no allowed member keeps all of them. Its profile is still
     * read by meals that list it (whether such a meal is shown is decided
     * elsewhere), and a mean over nothing would be a row of NaN. */
    let members = everyMember;
    let noneAllowed = false;
    if (allowed) {
      const permitted = everyMember.filter(f => allowed.has(f.id));
      if (permitted.length > 0) members = permitted;
      else noneAllowed = true;
    }
    const n = members.length;
    const agg = {
      id: `cat-${slugify(category)}`,
      name: category,
      category,
      subcategory: category,
      examples: members.map(f => f.name).slice(0, 8),
      /* The categories the averaged foods come from. At subcategory or food
       * group grouping `category` is the group's own name, which tells the
       * keto rules nothing about whether the group is sugar or flour. */
      member_categories: [...new Set(members.map(f => f.category).filter(Boolean))],
      group_weights: [0, 0, 0],
      notes: groupNote(n, everyMember.length, noneAllowed, label),
    };

    for (const field of NUTRIENT_FIELDS) {
      let sum = 0;
      for (const f of members) sum += f[field];
      agg[field] = sum / n;
    }

    for (const f of members) {
      agg.group_weights[0] += f.group_weights[0];
      agg.group_weights[1] += f.group_weights[1];
      agg.group_weights[2] += f.group_weights[2];
    }
    agg.group_weights = agg.group_weights.map(w => w / n);
    agg.food_group_weights = averageFoodGroupWeights(members);
    agg.food_group = dominantFoodGroup(agg.food_group_weights, members);

    /* Every aggregate carries its own serving_grams so servingGramsFor()
     * reads it from the record instead of guessing. There is no serving
     * table for subcategories, so those take the mean of their members'
     * own serving sizes. */
    if (validGroupBy === 'category') {
      agg.serving_grams = categoryServingGrams(category);
    } else if (validGroupBy === 'food_group') {
      agg.serving_grams = SERVING_GRAMS_BY_FOOD_GROUP[category] ?? SERVING_GRAMS_DEFAULT;
    } else {
      let sgSum = 0, sgCount = 0;
      for (const f of members) {
        if (Number.isFinite(f.serving_grams)) { sgSum += f.serving_grams; sgCount++; }
      }
      agg.serving_grams = sgCount > 0 ? sgSum / sgCount : SERVING_GRAMS_DEFAULT;
    }

    result.push(agg);
  }
  return result;
}

/* Lookups shared by one aggregation pass. Both are built on first use: a
 * pass over gram meals never needs the category averages, and a pass over
 * category-shaped meals never needs the id index. */
function createLookups(ingredients, opts) {
  let categoryByName = null;
  let ingredientById = null;
  return {
    category(name) {
      if (!categoryByName) {
        categoryByName = new Map();
        for (const cat of aggregateByCategory(ingredients, 'category', opts)) {
          categoryByName.set(cat.name, cat);
        }
      }
      return categoryByName.get(name);
    },
    ingredient(id) {
      if (!ingredientById) ingredientById = new Map((ingredients || []).map(f => [f.id, f]));
      return ingredientById.get(id);
    },
  };
}

function nominalGrams(part) {
  return part.serving_grams || SERVING_GRAMS_DEFAULT;
}

/* The estimate model: one nominal serving of each part (category averages,
 * or single ingredients for a remix draft).
 *
 * Parts are weighted by their serving size, not equally, because they are
 * eaten in very different amounts: an equal-weighted mean lets a tablespoon
 * of oil (884 kcal per 100 g) count as much as the vegetables it dresses.
 * Summing servings keeps the per-100 g figure equal to total nutrient over
 * total weight of the plate. */
function nominalPlate(parts) {
  let grams = 0;
  for (const part of parts) grams += nominalGrams(part);
  if (!(grams > 0)) grams = parts.length * SERVING_GRAMS_DEFAULT;

  const nutrients = {};
  for (const field of NUTRIENT_FIELDS) {
    let totalNutrient = 0;
    for (const part of parts) totalNutrient += (part[field] || 0) * (nominalGrams(part) / 100);
    nutrients[field] = totalNutrient / grams * 100;
  }
  const groupWeights = [0, 0, 0];
  for (const part of parts) {
    const sg = nominalGrams(part);
    groupWeights[0] += sg * part.group_weights[0];
    groupWeights[1] += sg * part.group_weights[1];
    groupWeights[2] += sg * part.group_weights[2];
  }
  return {
    grams,
    nutrients,
    group_weights: groupWeights.map(w => w / grams),
    food_group_weights: averageFoodGroupWeights(parts, nominalGrams),
  };
}

function positiveNumber(value) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}

/* A record's serving count. Anything below one (zero, negative, junk from an
 * imported file) is not a count of servings, so the recipe is read as one. */
function servingCount(value) {
  const n = positiveNumber(value);
  return n !== null && n >= 1 ? n : 1;
}

/**
 * True when a meal record carries gram quantities. Such a list takes
 * precedence over the record's category list. The test is on length, not on
 * the field being an array: a saved category remix carries `ingredients: []`.
 */
export function hasGramList(record) {
  return !!record && Array.isArray(record.ingredients) && record.ingredients.length > 0;
}

/* The countable part of a gram list: entries naming a known ingredient with a
 * positive weight. An id that left the dataset, or a row still at zero while
 * the user types, drops out without taking the rest of the meal with it.
 * Returns null when nothing is left. */
function resolveGramList(list, lookups) {
  const entries = [];
  let totalGrams = 0;
  for (const entry of Array.isArray(list) ? list : []) {
    if (!entry || typeof entry !== 'object') continue;
    const ingredient = lookups.ingredient(entry.ingredientId);
    const grams = positiveNumber(entry.grams);
    if (!ingredient || grams === null) continue;
    entries.push({ ingredientId: entry.ingredientId, grams, ingredient });
    totalGrams += grams;
  }
  return totalGrams > 0 ? { entries, totalGrams } : null;
}

/* Ingredients of a resolved list, each once, in order of first appearance. */
function distinctIngredients(entries) {
  return [...new Map(entries.map(e => [e.ingredientId, e.ingredient])).values()];
}

/* Water, and broth or stock used as the cooking liquid. They are part of a
 * recipe's weight and nutrients, but not of what the dish is made of: a soup
 * of 600 g broth and 300 g chicken is a chicken dish, not a beverage. */
export const COOKING_LIQUID_IDS = Object.freeze(new Set([
  'water', 'sparkling-water', 'club-soda',
  'chicken-broth', 'beef-broth', 'vegetable-broth', 'bone-broth-chicken',
  'mushroom-broth', 'miso-broth', 'dashi',
]));

/* Entries whose food group says what the dish is made of. A recipe of
 * nothing but liquid keeps its liquids, or it would have no food group. */
function foodGroupEntries(entries) {
  const grouped = entries.filter(e => e.ingredient.food_group);
  const solid = grouped.filter(e => !COOKING_LIQUID_IDS.has(e.ingredientId));
  return solid.length > 0 ? solid : grouped;
}

/* The exact model, shared by shipped recipes and user-built meals.
 *
 * `finishedGrams` is the weight of the dish as served. It equals the sum of
 * the ingredient weights unless the record states a yield (water cooked off,
 * or water added that is not listed). Density is taken against it so that
 * density × serving weight returns exactly the nutrients that went in.
 * Colour weights describe what the dish is made of, so they stay shares of
 * the ingredient weight, and the food-group blend leaves the cooking liquid
 * out. */
function gramMixture(resolved, finishedGrams) {
  const { entries, totalGrams } = resolved;
  const nutrients = {};
  for (const field of NUTRIENT_FIELDS) {
    let sum = 0;
    for (const e of entries) sum += e.grams * e.ingredient[field];
    nutrients[field] = sum / finishedGrams;
  }
  const groupWeights = [0, 0, 0];
  for (const e of entries) {
    groupWeights[0] += e.grams * e.ingredient.group_weights[0];
    groupWeights[1] += e.grams * e.ingredient.group_weights[1];
    groupWeights[2] += e.grams * e.ingredient.group_weights[2];
  }
  return {
    nutrients,
    group_weights: groupWeights.map(w => w / totalGrams),
    food_group_weights: averageFoodGroupWeights(foodGroupEntries(entries), e => e.grams, e => e.ingredient),
  };
}

/* Fields every aggregate built from a gram list carries, whoever wrote the
 * list. `examples` differs between shipped recipes and user meals, so the
 * callers set it. */
function gramMealFields(record, lookups) {
  const resolved = resolveGramList(record.ingredients, lookups);
  if (!resolved) return null;
  const servings = servingCount(record.servings);
  const finishedGrams = positiveNumber(record.yield_grams) || resolved.totalGrams;
  const mixture = gramMixture(resolved, finishedGrams);
  const distinct = distinctIngredients(resolved.entries);

  /* One part per distinct ingredient, so the "known of total" coverage
   * counts ingredients rather than lines of the recipe. */
  const perServing = new Map();
  for (const e of resolved.entries) {
    const part = perServing.get(e.ingredientId);
    if (part) part.grams += e.grams / servings;
    else perServing.set(e.ingredientId, { ingredient: e.ingredient, grams: e.grams / servings });
  }

  return {
    distinct,
    totalGrams: resolved.totalGrams,
    fields: {
      example_ingredients: distinct.map(f => f.id),
      isEstimate: false,
      ingredients: resolved.entries.map(e => ({ ingredientId: e.ingredientId, grams: e.grams })),
      servings,
      serving_grams: finishedGrams / servings,
      micronutrients: micronutrientTotals([...perServing.values()]),
      ...mixture.nutrients,
      group_weights: mixture.group_weights,
      food_group_weights: mixture.food_group_weights,
    },
  };
}

function oneDecimal(value) {
  return String(Math.round(value * 10) / 10);
}

function quantityNote(lead, gramMeal) {
  const count = gramMeal.distinct.length;
  const { servings, serving_grams: servingGrams } = gramMeal.fields;
  const split = servings > 1
    ? ` · ${oneDecimal(servings)} servings of ${oneDecimal(servingGrams)}g`
    : '';
  return `${lead} · ${oneDecimal(gramMeal.totalGrams)}g across ${count} ingredient${count === 1 ? '' : 's'}${split}.`;
}

/* What a serving is called and where the recipe lives. Neither depends on
 * how the numbers were worked out, so every shape of a meal carries them. */
function linkFields(record) {
  const out = {};
  if (typeof record.serving_label === 'string' && record.serving_label) out.serving_label = record.serving_label;
  if (typeof record.url === 'string' && record.url) out.url = record.url;
  return out;
}

function shippedIdentity(meal) {
  const source = meal.source || 'curated';
  const identity = {
    id: meal.id,
    name: meal.name,
    category: 'Meal',
    subcategory: meal.name,
    source,
    /* Hand-written meals and the cookbook. The two corpus sources are
     * patterns counted or titled by a script and must not read as curated. */
    isCurated: source === 'curated' || source === 'cookbook',
    frequency: typeof meal.frequency === 'number' ? meal.frequency : 1,
    diet_compatibility: Array.isArray(meal.diet_compatibility) ? meal.diet_compatibility : [],
    cuisine: meal.cuisine || null,
    /* A meal's own tags (breakfast, dinner, …) are a fact about the dish as
     * composed; tags lifted from its ingredients are not. */
    tags: Array.isArray(meal.tags) ? meal.tags.slice() : [],
    ...linkFields(meal),
  };
  /* The meal's own contains tags: "Red meat" cannot tell pork from beef, so
   * a dish that is pork by definition says so on the record. */
  if (Array.isArray(meal.contains) && meal.contains.length > 0) {
    identity.contains = meal.contains.slice();
  }
  return identity;
}

const NO_NAMES = new Set();

/* A meal's category list after the "Modify all meals" overlay, in the
 * record's order, each name once. */
function effectiveCategoryList(baseCategories, added, removed) {
  const seen = new Set();
  const out = [];
  for (const c of baseCategories) {
    if (removed.has(c)) continue;
    if (seen.has(c)) continue;
    seen.add(c);
    out.push(c);
  }
  for (const c of added) {
    if (removed.has(c)) continue;
    if (seen.has(c)) continue;
    seen.add(c);
    out.push(c);
  }
  return out;
}

function categoriesOf(record) {
  return Array.isArray(record.ingredient_categories) ? record.ingredient_categories : [];
}

/* A shipped gram recipe. Returns null when no ingredient resolves, so the
 * caller can fall back to the record's category list. */
function aggregateShippedRecipe(meal, lookups) {
  const gramMeal = gramMealFields(meal, lookups);
  if (!gramMeal) return null;

  /* `examples` stays a category list, as on every shipped meal, because the
   * category and food-group filters read it as one. The record's own list is
   * preferred: it is what the category-shaped fallback would show. */
  const own = effectiveCategoryList(categoriesOf(meal), [], NO_NAMES);
  const examples = own.length > 0
    ? own
    : [...new Set(gramMeal.distinct.map(f => f.category).filter(Boolean))];

  return {
    ...shippedIdentity(meal),
    examples,
    examplesAreIngredients: false,
    notes: meal.notes || quantityNote('Recipe', gramMeal),
    kind: 'exact',
    ...gramMeal.fields,
  };
}

function aggregateShippedEstimate(meal, lookups, added, removed) {
  const effectiveNames = effectiveCategoryList(categoriesOf(meal), added, removed);
  const cats = effectiveNames.map(name => lookups.category(name)).filter(Boolean);
  if (cats.length === 0) return null;
  const plate = nominalPlate(cats);
  return {
    ...shippedIdentity(meal),
    examples: effectiveNames,
    examplesAreIngredients: false,
    /* The specific ingredients the dish uses, so the ingredient filter and
     * search match "bagel" to the meals that hold one rather than to every
     * meal with a grain category. */
    example_ingredients: Array.isArray(meal.example_ingredients)
      ? meal.example_ingredients.slice() : [],
    notes: meal.notes || `Combination of ${effectiveNames.join(', ')}.`,
    isEstimate: true,
    /* A record's own serving_grams replaces the plate sum as the serving
     * (five categories at one serving each make a 750 g "bowl" of soup). It
     * rescales the serving only: density and colour come from the plate's
     * proportions, so the plotted position is the same either way. */
    serving_grams: Number.isFinite(meal.serving_grams) && meal.serving_grams > 0
      ? meal.serving_grams
      : plate.grams,
    ...plate.nutrients,
    group_weights: plate.group_weights,
    food_group_weights: plate.food_group_weights,
  };
}

function aggregateShippedMeals(lookups, meals, composition) {
  const added   = (composition && Array.isArray(composition.added))   ? composition.added   : [];
  const removed = (composition && Array.isArray(composition.removed)) ? new Set(composition.removed) : NO_NAMES;
  const addedKnown = added.filter(name => lookups.category(name));

  const result = [];
  for (const meal of Array.isArray(meals) ? meals : []) {
    if (!meal) continue;
    /* The overlay edits category lists. A gram recipe's numbers do not come
     * from its category list, so the overlay has nothing to act on there. */
    const agg = (hasGramList(meal) && aggregateShippedRecipe(meal, lookups))
      || aggregateShippedEstimate(meal, lookups, addedKnown, removed);
    if (agg) result.push(agg);
  }
  return result;
}

/**
 * Shipped meal records (hand-written, cookbook, corpus) as ingredient-shaped
 * records ready to plot.
 *
 * A record with a non-empty `ingredients: [{ ingredientId, grams }]` is a
 * gram recipe: kind 'exact', isEstimate false, numbers from those grams,
 * serving_grams = finished weight ÷ servings. Any other record is an
 * estimate from its `ingredient_categories` (isEstimate true, no kind), as is
 * a gram recipe none of whose ingredients is in the dataset.
 *
 * `composition` is the "Modify all meals" overlay, { added, removed }: every
 * estimate's category list becomes (own ∪ added) \ removed, and an estimate
 * left with no category is dropped. Gram recipes are not touched by it.
 *
 * opts.allowedIngredientIds (Set | null) limits the members the category
 * averages are taken over; see aggregateByCategory.
 */
export function aggregateMeals(ingredients, meals, composition, opts = null) {
  return aggregateShippedMeals(createLookups(ingredients, opts), meals, composition);
}

function userIdentity(userMeal) {
  const name = userMeal.name || 'Untitled meal';
  return {
    id: userMeal.id,
    name,
    category: 'Meal',
    subcategory: name,
    tags: Array.isArray(userMeal.tags) ? userMeal.tags.slice() : [],
    isUserMade: true,
    isCurated: false,
    source: 'user',
    ...linkFields(userMeal),
  };
}

function aggregateUserGramMeal(userMeal, lookups) {
  const gramMeal = gramMealFields(userMeal, lookups);
  if (!gramMeal) return null;
  return {
    ...userIdentity(userMeal),
    examples: gramMeal.distinct.map(f => f.name),
    examplesAreIngredients: true,
    notes: userMeal.notes || quantityNote('Your meal', gramMeal),
    kind: 'ingredient',
    ...gramMeal.fields,
    /* Weights nobody chose (an ingredient remix saved at typical servings)
     * are not measured quantities: the meal stays an estimate until the user
     * changes one of them. */
    ...(userMeal.amounts === 'typical' ? { isEstimate: true } : {}),
  };
}

function aggregateUserCategoryMeal(userMeal, lookups) {
  const names = categoriesOf(userMeal);
  if (names.length === 0) return null;
  const cats = names.map(name => lookups.category(name)).filter(Boolean);
  if (cats.length === 0) return null;
  const plate = nominalPlate(cats);
  return {
    ...userIdentity(userMeal),
    examples: names.slice(),
    examplesAreIngredients: false,
    /* A saved category remix names no specific ingredient unless the record
     * brought some along; an empty list keeps the ingredient filter from
     * matching it by accident. */
    example_ingredients: Array.isArray(userMeal.example_ingredients)
      ? userMeal.example_ingredients.slice() : [],
    notes: userMeal.notes || `Your remix · ${names.join(', ')}.`,
    kind: 'category',
    isEstimate: true,
    /* A remix saved from a pattern with a serving of its own keeps that
     * serving, as aggregateShippedEstimate plots the pattern and its draft. */
    serving_grams: Number.isFinite(userMeal.serving_grams) && userMeal.serving_grams > 0
      ? userMeal.serving_grams : plate.grams,
    ...plate.nutrients,
    group_weights: plate.group_weights,
    food_group_weights: plate.food_group_weights,
  };
}

function aggregateUserMealWith(lookups, userMeal) {
  if (!userMeal) return null;
  /* Grams win over categories when a record has both: the user (or a copied
   * recipe) stated quantities, and reading the category list instead would
   * silently discard them. */
  return (hasGramList(userMeal) && aggregateUserGramMeal(userMeal, lookups))
    || aggregateUserCategoryMeal(userMeal, lookups);
}

/**
 * One user meal as an ingredient-shaped record, or null when nothing in it
 * can be counted (so callers can leave it off the map).
 *
 * `{ ingredients: [{ ingredientId, grams }], servings?, yield_grams? }` is a
 * gram meal: kind 'ingredient', isEstimate false, the gram-weighted mean of
 * its ingredients, serving_grams = (yield_grams or the ingredient total) ÷
 * servings. Entries with an unknown id or no positive weight are skipped.
 *
 * `{ ingredient_categories: [...] }` (a saved category remix; its
 * `ingredients` is empty) is an estimate: kind 'category', isEstimate true.
 * A record with both a non-empty gram list and categories is a gram meal,
 * unless none of its ingredients can be counted.
 *
 * opts.allowedIngredientIds applies to the category averages of an estimate.
 */
export function aggregateUserMeal(userMeal, ingredients, opts = null) {
  return aggregateUserMealWith(createLookups(ingredients, opts), userMeal);
}

/**
 * The ingredient-mode remix draft: `baseAgg` recomputed from an explicit list
 * of ingredient ids, each at its own nominal serving. The meal's identity
 * (id, name, notes, source, tags, …) is kept so selection and labels stay put
 * while the dot moves.
 *
 * The result is an estimate whatever the base was: nominal servings are not
 * measured quantities. Fields that describe the base's measured recipe
 * (ingredients, servings, micronutrients, kind 'exact' / 'ingredient') are
 * therefore not carried over.
 *
 * Returns the base aggregate itself when no id resolves, so an emptied draft
 * never blanks the dot.
 */
export function aggregateIngredientDraft(baseAgg, ingredients, ingredientIds) {
  const byId = new Map((ingredients || []).map(f => [f.id, f]));
  const items = (ingredientIds || []).map(id => byId.get(id)).filter(Boolean);
  if (items.length === 0) return baseAgg;

  const plate = nominalPlate(items);
  const { ingredients: _recipe, servings: _servings, micronutrients: _micro, ...identity } = baseAgg || {};
  const agg = {
    ...identity,
    examples: items.map(f => f.name),
    examplesAreIngredients: true,
    example_ingredients: items.map(f => f.id),
    isEstimate: true,
    serving_grams: plate.grams,
    ...plate.nutrients,
    group_weights: plate.group_weights,
    food_group_weights: plate.food_group_weights,
  };
  if (agg.kind === 'exact' || agg.kind === 'ingredient') delete agg.kind;
  return agg;
}

/**
 * Shipped meals followed by the user's own, as one dataset for the Meals
 * level. The overlay applies to shipped estimates only: a user meal is the
 * user's own composition and is edited where it was built.
 */
export function aggregateAllMeals(ingredients, curatedMeals, userMeals, composition, opts = null) {
  const lookups = createLookups(ingredients, opts);
  const all = aggregateShippedMeals(lookups, curatedMeals, composition);
  for (const meal of Array.isArray(userMeals) ? userMeals : []) {
    const agg = aggregateUserMealWith(lookups, meal);
    if (agg) all.push(agg);
  }
  return all;
}
