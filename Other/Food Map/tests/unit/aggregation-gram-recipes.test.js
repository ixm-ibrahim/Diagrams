/* Shipped meal records that carry gram quantities are aggregated from those
 * grams (kind 'exact'); every other shipped record stays an estimate.
 */

import { test, assert, assertEqual, assertClose } from '../lib/harness.js';
import { aggregateMeals, aggregateIngredientDraft, hasGramList } from '../../src/core/aggregations.js';
import { NUTRIENT_FIELDS } from '../../src/data/schema.js';
import {
  liveData, categoryShaped, spread, food, differences, referenceGramMeal, sum,
} from './aggregation-support.js';

const PANTRY = [
  food('egg', {
    category: 'Eggs', food_group: 'Protein (animal)', group_weights: [1, 0, 0], serving_grams: 50,
    calories: 143, carbs: 0.7, protein: 12.6, fat: 9.5, sodium: 142, sugar: 0.4, saturated_fat: 3.1, iron: 1.8,
    potassium: 138, magnesium: 12,
  }),
  food('butter', {
    category: 'Cream & butter', food_group: 'Dairy', group_weights: [0, 0, 1], serving_grams: 14,
    calories: 717, carbs: 0.1, protein: 0.9, fat: 81, sodium: 11, saturated_fat: 51,
    potassium: 24, // magnesium not known for this one
  }),
  food('almond-flour', {
    category: 'Nut & seed flours', food_group: 'Nuts & seeds', group_weights: [0, 1, 0], serving_grams: 30,
    calories: 600, carbs: 20, fiber: 10, protein: 21, fat: 53, sodium: 1, sugar: 4, saturated_fat: 4, iron: 3.7,
  }),
  food('wheat-flour', {
    category: 'Flours', food_group: 'Grains', group_weights: [0, 1, 0], serving_grams: 30,
    calories: 364, carbs: 76, fiber: 2.7, protein: 10, fat: 1, sodium: 2, iron: 1.2,
  }),
  food('rye-flour', {
    category: 'Flours', food_group: 'Grains', group_weights: [0, 1, 0], serving_grams: 30,
    calories: 325, carbs: 69, fiber: 15, protein: 16, fat: 2.5, sodium: 2, iron: 5,
  }),
  food('erythritol', {
    category: 'Sugar substitutes', food_group: 'Sweets', group_weights: [0, 1, 0], serving_grams: 4,
    carbs: 100, non_impact_carbs: 100,
  }),
];
const BY_ID = new Map(PANTRY.map(f => [f.id, f]));

const LOAF = {
  id: 'almond-loaf',
  name: 'Almond loaf',
  ingredient_categories: ['Nut & seed flours', 'Eggs', 'Cream & butter', 'Eggs'],
  example_ingredients: ['wheat-flour'],
  ingredients: [
    { ingredientId: 'almond-flour', grams: 200 },
    { ingredientId: 'egg', grams: 150 },
    { ingredientId: 'butter', grams: 60 },
    { ingredientId: 'erythritol', grams: 10 },
  ],
  servings: 12,
  serving_label: 'slice',
  url: '../The Keto Bread & Pasta Book.html#almond-loaf',
  notes: 'A plain almond loaf.',
  source: 'cookbook',
  frequency: 3,
  cuisine: 'American',
  tags: ['breakfast'],
  contains: ['eggs', 'dairy', 'tree_nut'],
  diet_compatibility: ['keto'],
  serving_grams: 999,
};

function only(aggregates, id) {
  const hit = aggregates.filter(a => a.id === id);
  assertEqual(hit.length, 1, `exactly one aggregate for ${id}`);
  return hit[0];
}

/* Nutrient in one serving, worked out from the recipe rather than from the aggregate. */
function perServingFromRecipe(list, field, servings) {
  return sum(list, entry => entry.grams * BY_ID.get(entry.ingredientId)[field] / 100) / servings;
}

test('a shipped record with a gram list is summed from its grams', () => {
  const agg = only(aggregateMeals(PANTRY, [LOAF]), 'almond-loaf');
  const ref = referenceGramMeal(LOAF.ingredients, BY_ID);

  const diff = differences();
  diff.numbers(agg, ref, 'loaf');
  diff.assertNone('gram recipe numbers');

  assertEqual(agg.kind, 'exact');
  assertEqual(agg.isEstimate, false);
  assertEqual(agg.examplesAreIngredients, false);
  assertEqual(agg.servings, 12);
  assertEqual(agg.serving_grams, 420 / 12, 'serving = total grams ÷ servings, not the record\'s serving_grams');
  assertEqual(agg.serving_label, 'slice');
  assertEqual(agg.url, LOAF.url);
  assertEqual(agg.examples, ['Nut & seed flours', 'Eggs', 'Cream & butter'], 'the record\'s categories, each once');
  assertEqual(agg.example_ingredients, ['almond-flour', 'egg', 'butter', 'erythritol'],
    'the ingredients of the recipe, not the record\'s example list');
  assertEqual(agg.ingredients, LOAF.ingredients);
  assert(agg.ingredients !== LOAF.ingredients && agg.ingredients[0] !== LOAF.ingredients[0],
    'the resolved list is a copy, so editing an aggregate cannot edit the record');

  assertEqual(
    [agg.id, agg.name, agg.category, agg.subcategory, agg.notes, agg.source, agg.frequency, agg.cuisine],
    ['almond-loaf', 'Almond loaf', 'Meal', 'Almond loaf', 'A plain almond loaf.', 'cookbook', 3, 'American']);
  assertEqual(agg.tags, ['breakfast']);
  assertEqual(agg.contains, ['eggs', 'dairy', 'tree_nut']);
  assertEqual(agg.diet_compatibility, ['keto']);
  assert(agg.tags !== LOAF.tags && agg.contains !== LOAF.contains, 'tag lists are copies');

  for (const field of NUTRIENT_FIELDS) {
    assertClose(agg[field] * agg.serving_grams / 100, perServingFromRecipe(LOAF.ingredients, field, 12), 1e-9,
      `${field} per slice`);
  }
  // Erythritol is carbohydrate that does not count: 10 g of it adds nothing to net carbs.
  assertClose(agg.net_carbs * agg.serving_grams / 100,
    (200 * 10 / 100 + 150 * 0.7 / 100 + 60 * 0.1 / 100) / 12, 1e-9, 'net carbs per slice');
});

test('without a category list, examples are the categories of the recipe\'s own ingredients', () => {
  const { ingredient_categories: _dropped, ...record } = LOAF;
  const agg = only(aggregateMeals(PANTRY, [record]), 'almond-loaf');
  assertEqual(agg.examples, ['Nut & seed flours', 'Eggs', 'Cream & butter', 'Sugar substitutes']);
  assertEqual(only(aggregateMeals(PANTRY, [{ ...record, ingredient_categories: [] }]), 'almond-loaf').examples,
    agg.examples, 'an empty category list counts as none');
  assertEqual(agg.kind, 'exact');
});

test('servings default to one, and anything below one is read as one', () => {
  const total = sum(LOAF.ingredients, entry => entry.grams);
  const servingGrams = servings => only(aggregateMeals(PANTRY, [{ ...LOAF, servings }]), 'almond-loaf');

  const { servings: _dropped, ...noServings } = LOAF;
  const single = only(aggregateMeals(PANTRY, [noServings]), 'almond-loaf');
  assertEqual([single.servings, single.serving_grams], [1, total], 'no servings field');

  for (const junk of [0, -3, 0.5, NaN, Infinity, null, 'abc', '', [], {}]) {
    const agg = servingGrams(junk);
    assertEqual([agg.servings, agg.serving_grams], [1, total], `servings ${JSON.stringify(junk)} (${String(junk)})`);
  }
  assertEqual(servingGrams(4).serving_grams, total / 4);
  assertEqual(servingGrams(2.5).serving_grams, total / 2.5, 'a fractional count of one or more is kept');
  assertEqual([servingGrams('8').servings, servingGrams('8').serving_grams], [8, total / 8],
    'a count stored as text is read as a number');

  // The density does not depend on how the recipe is divided.
  assertEqual(servingGrams(4).calories, single.calories);
});

test('entries with an unknown id or without a positive weight are skipped', () => {
  const messy = {
    ...LOAF,
    ingredients: [
      { ingredientId: 'almond-flour', grams: 200 },
      { ingredientId: 'no-such-food', grams: 500 },
      { ingredientId: 'egg', grams: 0 },
      { ingredientId: 'butter', grams: -20 },
      { ingredientId: 'wheat-flour', grams: NaN },
      { ingredientId: 'rye-flour' },
      { ingredientId: 'rye-flour', grams: Infinity },
      null,
      'egg',
      { grams: 40 },
      { ingredientId: 'erythritol', grams: '10' },
    ],
    servings: 2,
  };
  const agg = only(aggregateMeals(PANTRY, [messy]), 'almond-loaf');
  const counted = [{ ingredientId: 'almond-flour', grams: 200 }, { ingredientId: 'erythritol', grams: 10 }];
  const ref = referenceGramMeal(counted, BY_ID);
  const diff = differences();
  diff.numbers(agg, ref, 'messy loaf');
  diff.assertNone('only the countable entries count');
  assertEqual(agg.ingredients, counted, 'the resolved list holds the countable entries, weights as numbers');
  assertEqual(agg.example_ingredients, ['almond-flour', 'erythritol']);
  assertEqual(agg.serving_grams, 210 / 2);
  assertEqual(agg.kind, 'exact');
});

test('a recipe none of whose ingredients can be counted is estimated from its categories', () => {
  const pantry = PANTRY;
  const twin = categoryShaped(LOAF);
  const estimate = only(aggregateMeals(pantry, [twin]), 'almond-loaf');

  const unusable = [
    [{ ingredientId: 'no-such-food', grams: 100 }, { ingredientId: 'gone-too', grams: 50 }],
    [{ ingredientId: 'egg', grams: 0 }, { ingredientId: 'butter', grams: 0 }],
    [{ ingredientId: 'egg', grams: -1 }],
    [null, 'egg', {}],
  ];
  for (const ingredients of unusable) {
    const agg = only(aggregateMeals(pantry, [{ ...LOAF, ingredients }]), 'almond-loaf');
    assertEqual(JSON.stringify(agg), JSON.stringify(estimate), `fallback for ${JSON.stringify(ingredients)}`);
  }
  assertEqual(estimate.isEstimate, true);
  assertEqual(estimate.kind, undefined);
  assertEqual(estimate.serving_grams, 999, 'an estimate keeps the record\'s own serving_grams');
  assertEqual(estimate.example_ingredients, ['wheat-flour'], 'an estimate keeps the record\'s example list');
  assertEqual([estimate.ingredients, estimate.servings, estimate.micronutrients], [undefined, undefined, undefined]);
  assertEqual([estimate.serving_label, estimate.url], ['slice', LOAF.url], 'label and link pass through either way');

  assertEqual(JSON.stringify(only(aggregateMeals(pantry, [{ ...LOAF, ingredients: [] }]), 'almond-loaf')),
    JSON.stringify(estimate), 'an empty gram list is a category-shaped record');

  const nowhere = { id: 'lost', name: 'Lost', ingredients: [{ ingredientId: 'no-such-food', grams: 100 }] };
  assertEqual(aggregateMeals(pantry, [nowhere]).length, 0, 'nothing to count and no categories: no dot');
});

test('the "Modify all meals" overlay does not touch a gram recipe', () => {
  const twin = { ...categoryShaped(LOAF), id: 'loaf-estimate' };
  const overlay = { added: ['Flours'], removed: ['Nut & seed flours', 'Eggs', 'Cream & butter'] };

  const plain = aggregateMeals(PANTRY, [LOAF, twin]);
  const modified = aggregateMeals(PANTRY, [LOAF, twin], overlay);

  assertEqual(JSON.stringify(only(modified, 'almond-loaf')), JSON.stringify(only(plain, 'almond-loaf')),
    'the recipe reads the same with and without the overlay');
  assertEqual(only(modified, 'loaf-estimate').examples, ['Flours'], 'its category-shaped twin is rewritten');
  assert(only(modified, 'loaf-estimate').carbs > only(plain, 'loaf-estimate').carbs, 'and its numbers follow');

  const stripped = aggregateMeals(PANTRY, [LOAF, twin], { added: [], removed: overlay.removed });
  assertEqual(stripped.map(a => a.id), ['almond-loaf'], 'a recipe is never dropped for losing its categories');
});

test('estimates are marked as estimates, recipes as exact', async () => {
  const { ingredients, shipped } = await liveData();
  const estimates = aggregateMeals(ingredients, shipped.map(categoryShaped));
  assert(estimates.length > 0, 'there are shipped meals');
  const wrong = estimates.filter(a => a.isEstimate !== true || a.kind !== undefined
    || a.examplesAreIngredients !== false || 'ingredients' in a || 'micronutrients' in a || 'servings' in a);
  assertEqual(wrong.map(a => a.id).slice(0, 5), [], 'category-shaped records: isEstimate true, no kind, no recipe fields');

  const recipe = only(aggregateMeals(PANTRY, [LOAF]), 'almond-loaf');
  assertEqual([recipe.isEstimate, recipe.kind], [false, 'exact']);
});

test('isCurated means hand-written or from the cookbook; source passes through', async () => {
  const flags = source => {
    const { source: _dropped, ...rest } = LOAF;
    const record = source === undefined ? rest : { ...rest, source };
    const recipe = only(aggregateMeals(PANTRY, [record]), 'almond-loaf');
    const estimate = only(aggregateMeals(PANTRY, [categoryShaped(record)]), 'almond-loaf');
    assertEqual([estimate.source, estimate.isCurated], [recipe.source, recipe.isCurated],
      `both shapes agree for source ${source}`);
    return [recipe.source, recipe.isCurated];
  };
  assertEqual(flags('curated'), ['curated', true]);
  assertEqual(flags('cookbook'), ['cookbook', true]);
  assertEqual(flags('corpus'), ['corpus', false]);
  assertEqual(flags('corpus-titled'), ['corpus-titled', false]);
  assertEqual(flags(undefined), ['curated', true], 'a record without a source is a hand-written one');

  const { ingredients, shipped } = await liveData();
  const records = new Map(shipped.map(meal => [meal.id, meal]));
  const wrong = aggregateMeals(ingredients, shipped).filter(agg => {
    const source = records.get(agg.id).source || 'curated';
    return agg.source !== source || agg.isCurated !== (source === 'curated' || source === 'cookbook');
  });
  assertEqual(wrong.map(a => a.id).slice(0, 5), [], 'every shipped aggregate');
  const sources = new Set(shipped.map(meal => meal.source));
  if (sources.has('corpus-titled')) {
    assert(aggregateMeals(ingredients, shipped).some(a => a.source === 'corpus-titled' && a.isCurated === false),
      'titled corpus patterns are not curated');
  }
});

test('micronutrients are totals for one serving, with how many ingredients they cover', () => {
  const agg = only(aggregateMeals(PANTRY, [LOAF]), 'almond-loaf');
  // Potassium is known for egg and butter, magnesium for egg only; four ingredients in all.
  assertEqual([agg.micronutrients.potassium.known, agg.micronutrients.potassium.total], [2, 4]);
  assertEqual([agg.micronutrients.magnesium.known, agg.micronutrients.magnesium.total], [1, 4]);
  assertClose(agg.micronutrients.potassium.mg, (150 * 138 / 100 + 60 * 24 / 100) / 12, 1e-9, 'potassium per slice');
  assertClose(agg.micronutrients.magnesium.mg, (150 * 12 / 100) / 12, 1e-9, 'magnesium per slice');

  const whole = only(aggregateMeals(PANTRY, [{ ...LOAF, servings: 1 }]), 'almond-loaf');
  assertClose(whole.micronutrients.potassium.mg, 12 * agg.micronutrients.potassium.mg, 1e-9,
    'the whole loaf holds twelve slices\' worth');

  const split = {
    ...LOAF,
    ingredients: [
      { ingredientId: 'egg', grams: 100 },
      { ingredientId: 'almond-flour', grams: 200 },
      { ingredientId: 'egg', grams: 50 },
    ],
  };
  const twice = only(aggregateMeals(PANTRY, [split]), 'almond-loaf');
  assertEqual([twice.micronutrients.potassium.known, twice.micronutrients.potassium.total], [1, 2],
    'an ingredient listed on two lines is one ingredient');
  assertClose(twice.micronutrients.potassium.mg, (150 * 138 / 100) / 12, 1e-9);
  assertEqual(twice.example_ingredients, ['egg', 'almond-flour'], 'and is named once');
  assertEqual(twice.ingredients, split.ingredients, 'while the resolved list keeps both lines');
  assertClose(twice.calories, (150 * 143 + 200 * 600) / 350, 1e-9, 'and both lines count');
});

test('a stated yield is the finished weight: it sets the serving and the density, not the nutrients', () => {
  // 420 g of ingredients bake down to 360 g.
  const baked = only(aggregateMeals(PANTRY, [{ ...LOAF, yield_grams: 360 }]), 'almond-loaf');
  const raw = only(aggregateMeals(PANTRY, [LOAF]), 'almond-loaf');
  assertEqual(baked.serving_grams, 360 / 12);
  for (const field of NUTRIENT_FIELDS) {
    assertClose(baked[field] * baked.serving_grams / 100, raw[field] * raw.serving_grams / 100, 1e-9,
      `${field} per slice is the same loaf either way`);
    assertClose(baked[field], raw[field] * 420 / 360, 1e-9, `${field} per 100 g is denser once water is gone`);
  }
  assertEqual(baked.group_weights, raw.group_weights, 'what the loaf is made of does not change');
  for (const junk of [0, -100, NaN, 'abc', null]) {
    assertEqual(only(aggregateMeals(PANTRY, [{ ...LOAF, yield_grams: junk }]), 'almond-loaf').serving_grams, 420 / 12,
      `yield ${String(junk)} is ignored`);
  }
});

test('a recipe without notes describes itself', () => {
  const { notes: _dropped, ...record } = LOAF;
  assertEqual(only(aggregateMeals(PANTRY, [record]), 'almond-loaf').notes,
    'Recipe · 420g across 4 ingredients · 12 servings of 35g.');
  assertEqual(only(aggregateMeals(PANTRY, [{ ...record, servings: 1, ingredients: [{ ingredientId: 'egg', grams: 52.25 }] }]), 'almond-loaf').notes,
    'Recipe · 52.3g across 1 ingredient.');
});

test('a remix draft of a recipe is an estimate and drops the recipe\'s quantities', () => {
  const recipe = only(aggregateMeals(PANTRY, [LOAF]), 'almond-loaf');
  const draft = aggregateIngredientDraft(recipe, PANTRY, ['egg', 'butter']);
  assertEqual([draft.isEstimate, draft.examplesAreIngredients, draft.kind], [true, true, undefined]);
  assertEqual(['ingredients' in draft, 'servings' in draft, 'micronutrients' in draft], [false, false, false]);
  assertEqual(draft.serving_grams, 50 + 14, 'each ingredient at its own serving size');
  assertEqual([draft.id, draft.name, draft.source, draft.url, draft.serving_label],
    [recipe.id, recipe.name, recipe.source, recipe.url, recipe.serving_label], 'identity stays');
  assertEqual(draft.examples, [BY_ID.get('egg').name, BY_ID.get('butter').name]);
  assertEqual([recipe.kind, recipe.isEstimate, recipe.ingredients.length], ['exact', false, 4], 'the base is left as it was');
  assert(aggregateIngredientDraft(recipe, PANTRY, []) === recipe, 'an empty draft is the recipe itself');

  const estimate = only(aggregateMeals(PANTRY, [categoryShaped(LOAF)]), 'almond-loaf');
  const estimateDraft = aggregateIngredientDraft(estimate, PANTRY, ['egg']);
  assertEqual([estimateDraft.isEstimate, estimateDraft.examplesAreIngredients], [true, true]);
});

test('missing or empty inputs give an empty result instead of an error', () => {
  assertEqual(aggregateMeals([], [LOAF, categoryShaped(LOAF)]), [], 'no ingredients: nothing can be plotted');
  assertEqual(aggregateMeals(null, [LOAF]), []);
  assertEqual(aggregateMeals(PANTRY, null), []);
  assertEqual(aggregateMeals(PANTRY, []), []);
  assertEqual(aggregateMeals(PANTRY, [null, undefined, LOAF]).map(a => a.id), ['almond-loaf'], 'empty slots in the list are skipped');
  assertEqual(aggregateMeals(PANTRY, [LOAF], null).length, 1, 'no overlay');
  assertEqual(aggregateMeals(PANTRY, [LOAF], { added: 'Flours', removed: null }).length, 1, 'a malformed overlay is no overlay');
  assertEqual(aggregateMeals(PANTRY, [{ id: 'bare', name: 'Bare' }]), [], 'a record with neither grams nor categories');
});

test('hasGramList: a record has a gram list when its ingredients array is not empty', () => {
  assertEqual(hasGramList(LOAF), true);
  assertEqual(hasGramList({ ingredients: [] }), false);
  assertEqual(hasGramList({ ingredient_categories: ['Eggs'] }), false);
  assertEqual(hasGramList({ ingredients: 'egg' }), false);
  assertEqual(hasGramList(null), false);
  assertEqual(hasGramList(undefined), false);
});

test('gram lists built from live ingredients sum exactly, and their category twins stay estimates', async () => {
  const { ingredients, shipped, byId } = await liveData();
  const recipes = [];
  spread(shipped, 29).forEach((meal, index) => {
    const ids = [...new Set((meal.example_ingredients || []).filter(id => byId.has(id)))];
    if (ids.length < 2) return;
    recipes.push({
      ...categoryShaped(meal),
      ingredients: ids.map((ingredientId, i) => ({ ingredientId, grams: 12.5 + 17 * i })),
      servings: 1 + (index % 4),
    });
  });
  assert(recipes.length > 10, 'a spread of meals to turn into recipes');

  const exact = aggregateMeals(ingredients, recipes);
  const estimates = aggregateMeals(ingredients, recipes.map(categoryShaped));
  assertEqual(exact.map(a => a.id), recipes.map(r => r.id), 'every recipe is plotted');

  const diff = differences();
  exact.forEach((agg, index) => {
    const recipe = recipes[index];
    const ref = referenceGramMeal(recipe.ingredients, byId);
    const label = `"${recipe.name}"`;
    diff.numbers(agg, ref, label);
    diff.number(agg.serving_grams, ref.total / recipe.servings, `${label} serving_grams`);
    diff.value([agg.kind, agg.isEstimate, agg.servings], ['exact', false, recipe.servings], `${label} flags`);
    diff.value(agg.example_ingredients, recipe.ingredients.map(entry => entry.ingredientId), `${label} example_ingredients`);
    diff.value(agg.ingredients, recipe.ingredients, `${label} ingredients`);
    const own = [...new Set(recipe.ingredient_categories || [])];
    const fromIngredients = [...new Set(
      recipe.ingredients.map(entry => byId.get(entry.ingredientId).category).filter(Boolean))];
    diff.value(agg.examples, own.length > 0 ? own : fromIngredients, `${label} examples`);
    diff.value([agg.name, agg.source, agg.cuisine, agg.tags], [recipe.name, recipe.source || 'curated', recipe.cuisine || null, recipe.tags || []],
      `${label} identity`);
    const twin = estimates.find(a => a.id === recipe.id);
    if (twin) diff.value([twin.isEstimate, twin.kind], [true, undefined], `${label} twin`);
  });
  diff.assertNone('recipes from live ingredients');
});

test('every gram recipe in the shipped data is exact and adds up', async () => {
  const { ingredients, shipped, byId } = await liveData();
  const withGrams = shipped.filter(hasGramList);
  const aggregates = new Map(aggregateMeals(ingredients, shipped).map(a => [a.id, a]));
  const diff = differences();
  for (const meal of withGrams) {
    const agg = aggregates.get(meal.id);
    const label = `"${meal.name}" (${meal.id})`;
    const ref = referenceGramMeal(
      meal.ingredients.map(entry => ({ ...entry, grams: typeof entry.grams === 'string' ? Number(entry.grams) : entry.grams })),
      byId,
      Number.isFinite(meal.yield_grams) && meal.yield_grams > 0 ? meal.yield_grams : null,
    );
    if (!ref) {
      diff.value(agg ? [agg.isEstimate, agg.kind] : null,
        Array.isArray(meal.ingredient_categories) && agg ? [true, undefined] : null, `${label} with nothing countable`);
      continue;
    }
    const servings = Number.isFinite(meal.servings) && meal.servings >= 1 ? meal.servings : 1;
    const finished = Number.isFinite(meal.yield_grams) && meal.yield_grams > 0 ? meal.yield_grams : ref.total;
    diff.numbers(agg, ref, label);
    if (!agg) continue;
    diff.value([agg.kind, agg.isEstimate], ['exact', false], `${label} flags`);
    diff.number(agg.serving_grams, finished / servings, `${label} serving_grams`);
    diff.value(agg.ingredients.length, ref.used.length, `${label} resolved entries`);
    const netPerServing = sum(ref.used, entry => entry.grams * byId.get(entry.ingredientId).net_carbs / 100) / servings;
    if (Math.abs(agg.net_carbs * agg.serving_grams / 100 - netPerServing) > 1e-6) {
      diff.value(agg.net_carbs * agg.serving_grams / 100, netPerServing, `${label} net carbs per serving`);
    }
  }
  diff.assertNone('shipped gram recipes');
});

test('water and broth count in a recipe\'s nutrients but not in its food groups', () => {
  const pantry = [
    food('chicken-broth', { category: 'Prepared soups & broths', food_group: 'Beverages', sodium: 400, protein: 1 }),
    food('water', { category: 'Water & sugar-free drinks', food_group: 'Beverages' }),
    food('chicken', { category: 'Poultry', food_group: 'Protein (animal)', protein: 30 }),
    food('carrot', { category: 'Starchy vegetables', food_group: 'Vegetables', carbs: 10 }),
  ];
  const soup = {
    id: 'soup', name: 'Chicken soup',
    ingredients: [
      { ingredientId: 'chicken-broth', grams: 500 },
      { ingredientId: 'water', grams: 200 },
      { ingredientId: 'chicken', grams: 225 },
      { ingredientId: 'carrot', grams: 75 },
    ],
  };
  const agg = only(aggregateMeals(pantry, [soup]), 'soup');
  assertClose(agg.food_group_weights['Protein (animal)'], 0.75, 1e-9, 'chicken is three quarters of the solids');
  assertClose(agg.food_group_weights.Vegetables, 0.25, 1e-9);
  assertEqual(agg.food_group_weights.Beverages, 0, 'the broth and water are cooking liquid');
  // 1000 g of soup: the broth's sodium is still in it.
  assertClose(agg.sodium, 500 * 400 / 1000, 1e-9, 'sodium per 100 g counts the broth');
  assertClose(agg.protein, (500 * 1 + 225 * 30) / 1000, 1e-9, 'protein per 100 g counts the broth');

  const broth = { id: 'broth', name: 'Broth', ingredients: [{ ingredientId: 'chicken-broth', grams: 300 }, { ingredientId: 'water', grams: 100 }] };
  assertEqual(only(aggregateMeals(pantry, [broth]), 'broth').food_group_weights.Beverages, 1,
    'a recipe of nothing but liquid keeps its food group');
});
