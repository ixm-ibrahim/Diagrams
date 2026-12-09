/* Meals the user built or saved: gram meals (exact) and category remixes
 * (estimates), and which of the two a record with both shapes is.
 */

import { test, assert, assertEqual, assertClose } from '../lib/harness.js';
import {
  aggregateUserMeal, aggregateAllMeals, aggregateIngredientDraft,
} from '../../src/core/aggregations.js';
import { NUTRIENT_FIELDS } from '../../src/data/schema.js';
import {
  liveData, spread, food, differences, sum,
  referenceGroups, referencePlate, referenceGramMeal, categoryShare,
} from './aggregation-support.js';

const PANTRY = [
  food('egg', {
    category: 'Eggs', food_group: 'Protein (animal)', group_weights: [1, 0, 0], serving_grams: 50,
    calories: 143, carbs: 0.7, protein: 12.6, fat: 9.5, sodium: 142, sugar: 0.4, saturated_fat: 3.1, iron: 1.8,
    potassium: 138, magnesium: 12,
  }),
  food('bacon', {
    category: 'Processed meat', food_group: 'Protein (animal)', group_weights: [1, 0, 0], serving_grams: 15,
    calories: 541, carbs: 1.4, protein: 37, fat: 42, sodium: 1717, saturated_fat: 14, iron: 1.4,
    potassium: 565,
  }),
  food('butter', {
    category: 'Cream & butter', food_group: 'Dairy', group_weights: [0, 0, 1], serving_grams: 14,
    calories: 717, carbs: 0.1, protein: 0.9, fat: 81, sodium: 11, saturated_fat: 51,
  }),
  food('white-rice', {
    category: 'Refined grains', food_group: 'Grains', group_weights: [0, 1, 0], serving_grams: 45,
    calories: 130, carbs: 28, fiber: 0.4, protein: 2.7, fat: 0.3, sodium: 1, iron: 0.2,
  }),
  food('pasta', {
    category: 'Refined grains', food_group: 'Grains', group_weights: [0, 1, 0], serving_grams: 45,
    calories: 371, carbs: 75, fiber: 3.2, protein: 13, fat: 1.5, sodium: 6, iron: 1.3,
  }),
];
const BY_ID = new Map(PANTRY.map(f => [f.id, f]));

const BREAKFAST = [
  { ingredientId: 'egg', grams: 150 },
  { ingredientId: 'bacon', grams: 60 },
  { ingredientId: 'butter', grams: 15 },
];

function perServingFromList(list, field, servings = 1) {
  return sum(list, entry => entry.grams * BY_ID.get(entry.ingredientId)[field] / 100) / servings;
}

test('a gram meal is exact, names its ingredients, and carries its resolved list', () => {
  const meal = { id: 'meal-1', name: 'Bacon and eggs', ingredients: BREAKFAST, tags: ['breakfast'] };
  const agg = aggregateUserMeal(meal, PANTRY);
  const diff = differences();
  diff.numbers(agg, referenceGramMeal(BREAKFAST, BY_ID), 'bacon and eggs');
  diff.assertNone('gram meal numbers');

  assertEqual([agg.kind, agg.isEstimate, agg.examplesAreIngredients], ['ingredient', false, true]);
  assertEqual([agg.source, agg.isUserMade, agg.isCurated], ['user', true, false]);
  assertEqual(agg.examples, BREAKFAST.map(entry => BY_ID.get(entry.ingredientId).name));
  assertEqual(agg.example_ingredients, ['egg', 'bacon', 'butter']);
  assertEqual(agg.ingredients, BREAKFAST);
  assert(agg.ingredients !== meal.ingredients && agg.ingredients[0] !== meal.ingredients[0],
    'the resolved list is a copy, so the saved meal cannot be edited through the aggregate');
  assertEqual([agg.servings, agg.serving_grams], [1, 225]);
  assertEqual(agg.notes, 'Your meal · 225g across 3 ingredients.');
  assertEqual(agg.tags, ['breakfast']);
});

test('when a record has both a gram list and categories, the grams win', () => {
  const both = {
    id: 'meal-2', name: 'Copied recipe',
    ingredients: BREAKFAST,
    ingredient_categories: ['Refined grains'],
    example_ingredients: ['pasta'],
  };
  const agg = aggregateUserMeal(both, PANTRY);
  const diff = differences();
  diff.numbers(agg, referenceGramMeal(BREAKFAST, BY_ID), 'record with both shapes');
  diff.assertNone('grams win');
  assertEqual([agg.kind, agg.isEstimate, agg.examplesAreIngredients], ['ingredient', false, true]);
  assertEqual(agg.serving_grams, 225, 'the serving is the gram total, not a sum of category servings');
  assertEqual(agg.example_ingredients, ['egg', 'bacon', 'butter'], 'the ingredients are those of the gram list');
  assert(agg.carbs < 2, `a plate of eggs and bacon is not read as pasta (${agg.carbs} g carbs per 100 g)`);

  const sameWithoutCategories = aggregateUserMeal({ id: 'meal-2', name: 'Copied recipe', ingredients: BREAKFAST }, PANTRY);
  assertEqual(JSON.stringify(agg), JSON.stringify(sameWithoutCategories), 'the category list changes nothing');
});

test('a saved category remix (empty gram list) is still an estimate from its categories', () => {
  const categories = referenceGroups(PANTRY, 'category');
  for (const ingredients of [[], undefined, null, 'none']) {
    const remix = { id: 'usercat-1', name: 'Remix', ingredient_categories: ['Eggs', 'Refined grains'], ingredients };
    const agg = aggregateUserMeal(remix, PANTRY);
    const ref = referencePlate([categories.get('Eggs'), categories.get('Refined grains')], categoryShare);
    const diff = differences();
    diff.numbers(agg, ref, `remix with ingredients = ${JSON.stringify(ingredients)}`);
    diff.number(agg.serving_grams, ref.plate, 'remix serving_grams');
    diff.assertNone('category remix');
    assertEqual([agg.kind, agg.isEstimate, agg.examplesAreIngredients], ['category', true, false]);
    assertEqual([agg.source, agg.isUserMade, agg.isCurated], ['user', true, false]);
    assertEqual(agg.examples, ['Eggs', 'Refined grains']);
    assertEqual(['ingredients' in agg, 'servings' in agg, 'micronutrients' in agg], [false, false, false]);
  }
});

test('a gram meal saved at typical servings is an estimate; weights someone chose are exact', () => {
  const typical = aggregateUserMeal({ id: 'remix-typ', name: 'Remix', ingredients: BREAKFAST, amounts: 'typical' }, PANTRY);
  assertEqual([typical.kind, typical.isEstimate], ['ingredient', true]);
  const diff = differences();
  diff.numbers(typical, referenceGramMeal(BREAKFAST, BY_ID), 'typical servings');
  diff.assertNone('the numbers are those of the listed weights');
  const chosen = aggregateUserMeal({ id: 'remix-own', name: 'Remix', ingredients: BREAKFAST }, PANTRY);
  assertEqual(chosen.isEstimate, false);
});

test('a category remix keeps a serving of its own; without one it is the plate', () => {
  const categories = referenceGroups(PANTRY, 'category');
  const ref = referencePlate([categories.get('Eggs'), categories.get('Refined grains')], categoryShare);
  const base = { id: 'usercat-2', name: 'Remix', ingredient_categories: ['Eggs', 'Refined grains'], ingredients: [] };
  assertEqual(aggregateUserMeal({ ...base, serving_grams: 280 }, PANTRY).serving_grams, 280);
  for (const serving of [undefined, 0, -5, 'x', NaN]) {
    const agg = aggregateUserMeal({ ...base, serving_grams: serving }, PANTRY);
    assertClose(agg.serving_grams, ref.plate, 1e-9, `serving_grams ${String(serving)} falls back to the plate`);
  }
  const own = aggregateUserMeal({ ...base, serving_grams: 280 }, PANTRY);
  const plain = aggregateUserMeal(base, PANTRY);
  for (const field of NUTRIENT_FIELDS) {
    assertClose(own[field], plain[field], 1e-9, `${field} per 100 g does not depend on the serving`);
  }
});

test('a gram list that cannot be counted falls back to the categories, or to nothing', () => {
  const unusable = [
    [{ ingredientId: 'no-such-food', grams: 120 }],
    [{ ingredientId: 'egg', grams: 0 }, { ingredientId: 'bacon', grams: 0 }],
    [{ ingredientId: 'egg', grams: -50 }],
    [{ ingredientId: 'egg', grams: NaN }, { ingredientId: 'egg' }, null],
  ];
  const remix = { id: 'm', name: 'M', ingredient_categories: ['Eggs'], ingredients: [] };
  const estimate = aggregateUserMeal(remix, PANTRY);
  for (const ingredients of unusable) {
    assertEqual(aggregateUserMeal({ id: 'm', name: 'M', ingredients }, PANTRY), null,
      `${JSON.stringify(ingredients)} alone gives no aggregate`);
    assertEqual(JSON.stringify(aggregateUserMeal({ ...remix, ingredients }, PANTRY)), JSON.stringify(estimate),
      `${JSON.stringify(ingredients)} with categories gives the category estimate`);
  }
  assertEqual(aggregateUserMeal({ id: 'm', name: 'M', ingredient_categories: ['No such category'] }, PANTRY), null);
  assertEqual(aggregateUserMeal({ id: 'm', name: 'M' }, PANTRY), null);
  assertEqual(aggregateUserMeal(undefined, PANTRY), null);
  assertEqual(aggregateUserMeal({ id: 'm', name: 'M', ingredients: BREAKFAST }, []), null, 'no dataset, nothing to count');
  assertEqual(aggregateUserMeal({ id: 'm', name: 'M', ingredients: BREAKFAST }, null), null);
  assertEqual(aggregateAllMeals(PANTRY, [], [null, undefined, { id: 'm', name: 'M', ingredients: BREAKFAST }]).map(a => a.id),
    ['m'], 'empty slots in the user list are skipped');
});

test('zero-gram and unknown entries drop out of an otherwise countable meal', () => {
  const meal = {
    id: 'meal-3', name: 'Half typed',
    ingredients: [
      { ingredientId: 'egg', grams: 100 },
      { ingredientId: 'bacon', grams: 0 },
      { ingredientId: 'removed-from-dataset', grams: 80 },
      { ingredientId: 'butter', grams: '10' },
      { ingredientId: 'white-rice', grams: '' },
    ],
  };
  const counted = [{ ingredientId: 'egg', grams: 100 }, { ingredientId: 'butter', grams: 10 }];
  const agg = aggregateUserMeal(meal, PANTRY);
  const diff = differences();
  diff.numbers(agg, referenceGramMeal(counted, BY_ID), 'half-typed meal');
  diff.assertNone('only the countable entries count');
  assertEqual(agg.ingredients, counted);
  assertEqual(agg.example_ingredients, ['egg', 'butter']);
  assertEqual(agg.examples, [BY_ID.get('egg').name, BY_ID.get('butter').name]);
  assertEqual(agg.serving_grams, 110);
  assertEqual(agg.notes, 'Your meal · 110g across 2 ingredients.');
});

test('servings divide the meal; anything below one is read as one', () => {
  const total = sum(BREAKFAST, entry => entry.grams);
  const withServings = servings => aggregateUserMeal({ id: 'm', name: 'M', ingredients: BREAKFAST, servings }, PANTRY);

  const whole = aggregateUserMeal({ id: 'm', name: 'M', ingredients: BREAKFAST }, PANTRY);
  assertEqual([whole.servings, whole.serving_grams], [1, total]);

  const three = withServings(3);
  assertEqual([three.servings, three.serving_grams], [3, total / 3]);
  for (const field of NUTRIENT_FIELDS) {
    assertEqual(three[field], whole[field], `${field} per 100 g does not depend on the number of servings`);
    assertClose(three[field] * three.serving_grams / 100, perServingFromList(BREAKFAST, field, 3), 1e-9,
      `${field} per serving`);
  }
  assertEqual(three.notes, 'Your meal · 225g across 3 ingredients · 3 servings of 75g.');

  for (const junk of [0, -1, -12, 0.25, NaN, Infinity, null, undefined, 'two', '', {}, []]) {
    const agg = withServings(junk);
    assertEqual([agg.servings, agg.serving_grams], [1, total], `servings ${String(junk)}`);
  }
  assertEqual(withServings(1.5).serving_grams, total / 1.5);
  assertEqual([withServings('4').servings, withServings('4').serving_grams], [4, total / 4]);
});

test('yield_grams is the finished weight: serving = yield ÷ servings, nutrients per serving unchanged', () => {
  const total = sum(BREAKFAST, entry => entry.grams);
  const raw = aggregateUserMeal({ id: 'm', name: 'M', ingredients: BREAKFAST, servings: 2 }, PANTRY);
  const cooked = aggregateUserMeal({ id: 'm', name: 'M', ingredients: BREAKFAST, servings: 2, yield_grams: 180 }, PANTRY);
  assertEqual(cooked.serving_grams, 180 / 2);
  assertEqual(raw.serving_grams, total / 2);
  for (const field of NUTRIENT_FIELDS) {
    assertClose(cooked[field] * cooked.serving_grams / 100, perServingFromList(BREAKFAST, field, 2), 1e-9,
      `${field} per serving comes from what went in the pan`);
    assertClose(cooked[field], raw[field] * total / 180, 1e-9, `${field} per 100 g of the finished dish`);
  }
  assertEqual(cooked.group_weights, raw.group_weights);
  assertEqual(cooked.food_group_weights, raw.food_group_weights);

  // A yield above the ingredient total is water that was not listed.
  const soup = aggregateUserMeal({ id: 'm', name: 'M', ingredients: BREAKFAST, yield_grams: 900 }, PANTRY);
  assertEqual(soup.serving_grams, 900);
  assertClose(soup.calories * 9, raw.calories * total / 100, 1e-9, 'the same energy spread over more weight');

  for (const junk of [0, -180, NaN, Infinity, null, 'lots', '']) {
    const agg = aggregateUserMeal({ id: 'm', name: 'M', ingredients: BREAKFAST, servings: 2, yield_grams: junk }, PANTRY);
    assertEqual(agg.serving_grams, total / 2, `yield ${String(junk)} is ignored`);
    assertEqual(agg.calories, raw.calories, `yield ${String(junk)} leaves the density alone`);
  }
});

test('micronutrients on a gram meal are for one serving; a category remix has none', () => {
  const meal = { id: 'm', name: 'M', ingredients: BREAKFAST, servings: 3 };
  const agg = aggregateUserMeal(meal, PANTRY);
  // Potassium: egg and bacon are known, butter is not. Magnesium: egg only.
  assertEqual([agg.micronutrients.potassium.known, agg.micronutrients.potassium.total], [2, 3]);
  assertEqual([agg.micronutrients.magnesium.known, agg.micronutrients.magnesium.total], [1, 3]);
  assertClose(agg.micronutrients.potassium.mg, (150 * 138 / 100 + 60 * 565 / 100) / 3, 1e-9);
  assertClose(agg.micronutrients.magnesium.mg, (150 * 12 / 100) / 3, 1e-9);

  const cooked = aggregateUserMeal({ ...meal, yield_grams: 150 }, PANTRY);
  assertClose(cooked.micronutrients.potassium.mg, agg.micronutrients.potassium.mg, 1e-9,
    'cooking off water does not remove potassium from a serving');

  const remix = aggregateUserMeal({ id: 'r', name: 'R', ingredient_categories: ['Eggs'], ingredients: [] }, PANTRY);
  assertEqual(remix.micronutrients, undefined);
});

test('an ingredient added twice counts twice but is named once', () => {
  const list = [
    { ingredientId: 'egg', grams: 100 },
    { ingredientId: 'butter', grams: 10 },
    { ingredientId: 'egg', grams: 50 },
  ];
  const agg = aggregateUserMeal({ id: 'm', name: 'M', ingredients: list }, PANTRY);
  const diff = differences();
  diff.numbers(agg, referenceGramMeal(list, BY_ID), 'meal with a repeated ingredient');
  diff.assertNone('both lines count');
  assertEqual(agg.serving_grams, 160);
  assertEqual(agg.ingredients, list, 'the resolved list keeps both lines');
  assertEqual(agg.example_ingredients, ['egg', 'butter']);
  assertEqual(agg.examples, [BY_ID.get('egg').name, BY_ID.get('butter').name]);
  assertEqual(agg.notes, 'Your meal · 160g across 2 ingredients.');
  assertEqual([agg.micronutrients.potassium.known, agg.micronutrients.potassium.total], [1, 2]);
});

test('names, notes, label and link come from the record', () => {
  const agg = aggregateUserMeal({
    id: 'm', ingredients: [{ ingredientId: 'egg', grams: 50 }],
    notes: 'Sunday eggs', serving_label: 'plate', url: 'https://example.org/eggs',
  }, PANTRY);
  assertEqual([agg.name, agg.subcategory, agg.notes], ['Untitled meal', 'Untitled meal', 'Sunday eggs']);
  assertEqual([agg.serving_label, agg.url], ['plate', 'https://example.org/eggs']);
  assertEqual(agg.tags, []);

  const plain = aggregateUserMeal({ id: 'm', name: 'One egg', ingredients: [{ ingredientId: 'egg', grams: 50 }] }, PANTRY);
  assertEqual(plain.notes, 'Your meal · 50g across 1 ingredient.');
  assertEqual(['serving_label' in plain, 'url' in plain], [false, false]);

  const remix = aggregateUserMeal({ id: 'r', name: 'R', ingredient_categories: ['Eggs'], url: 'https://example.org/r' }, PANTRY);
  assertEqual([remix.notes, remix.url], ['Your remix · Eggs.', 'https://example.org/r']);
});

test('a remix draft names ingredients and is an estimate, whatever it was drafted from', () => {
  const remix = aggregateUserMeal({ id: 'r', name: 'R', ingredient_categories: ['Eggs', 'Refined grains'], ingredients: [] }, PANTRY);
  const draft = aggregateIngredientDraft(remix, PANTRY, ['egg', 'white-rice', 'gone']);
  assertEqual([draft.examplesAreIngredients, draft.isEstimate, draft.kind], [true, true, 'category']);
  assertEqual(draft.examples, [BY_ID.get('egg').name, BY_ID.get('white-rice').name]);
  assertEqual(draft.example_ingredients, ['egg', 'white-rice']);
  assertEqual(draft.serving_grams, 50 + 45);
  assertEqual([draft.id, draft.isUserMade, draft.source], ['r', true, 'user']);
  assertEqual([remix.examplesAreIngredients, remix.examples], [false, ['Eggs', 'Refined grains']], 'the base is not changed');

  const gram = aggregateUserMeal({ id: 'g', name: 'G', ingredients: BREAKFAST, servings: 3 }, PANTRY);
  const gramDraft = aggregateIngredientDraft(gram, PANTRY, ['egg']);
  assertEqual([gramDraft.isEstimate, gramDraft.examplesAreIngredients, gramDraft.kind], [true, true, undefined],
    'nominal servings are not the meal\'s measured grams');
  assertEqual(['ingredients' in gramDraft, 'servings' in gramDraft, 'micronutrients' in gramDraft], [false, false, false]);
  assertEqual(gramDraft.serving_grams, 50);
  assert(aggregateIngredientDraft(gram, PANTRY, ['gone']) === gram, 'a draft with no known ingredient is the base itself');
  assert(aggregateIngredientDraft(gram, PANTRY, null) === gram);
});

test('aggregateAllMeals reads each user meal the way aggregateUserMeal does', async () => {
  const { ingredients, shipped, byId } = await liveData();
  const sample = spread(shipped.filter(meal => Array.isArray(meal.ingredient_categories)), 61);
  const userMeals = [];
  sample.forEach((meal, index) => {
    const ids = [...new Set((meal.example_ingredients || []).filter(id => byId.has(id)))];
    userMeals.push({ id: `usercat-${index}`, name: `Remix ${index}`, ingredient_categories: meal.ingredient_categories.slice(), ingredients: [] });
    if (ids.length > 0) {
      userMeals.push({
        id: `meal-${index}`, name: `Grams ${index}`,
        ingredients: ids.map((ingredientId, i) => ({ ingredientId, grams: 35 + 20 * i })),
        ingredient_categories: meal.ingredient_categories.slice(),
        servings: 1 + (index % 3),
      });
    }
  });
  userMeals.push({ id: 'empty', name: 'Empty', ingredients: [] });
  assert(userMeals.length > 20, 'a spread of user meals of both shapes');

  const all = aggregateAllMeals(ingredients, [], userMeals);
  const oneByOne = userMeals.map(meal => aggregateUserMeal(meal, ingredients)).filter(Boolean);
  assert(JSON.stringify(all) === JSON.stringify(oneByOne), 'same aggregates, same order');

  const diff = differences();
  for (const agg of all) {
    const meal = userMeals.find(m => m.id === agg.id);
    if (meal.ingredients.length > 0) {
      const ref = referenceGramMeal(meal.ingredients, byId);
      diff.numbers(agg, ref, `"${meal.name}"`);
      diff.number(agg.serving_grams, ref.total / meal.servings, `"${meal.name}" serving_grams`);
      diff.value([agg.kind, agg.isEstimate, agg.examplesAreIngredients], ['ingredient', false, true], `"${meal.name}" flags`);
    } else {
      diff.value([agg.kind, agg.isEstimate, agg.examplesAreIngredients], ['category', true, false], `"${meal.name}" flags`);
    }
  }
  diff.assertNone('user meals through aggregateAllMeals');
  assert(all.some(a => a.kind === 'ingredient') && all.some(a => a.kind === 'category'), 'both shapes were present');
});
