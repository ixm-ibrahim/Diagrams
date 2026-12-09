/* Characterization of the category model and of the two older gram paths:
 * the numbers a meal shows must not move when the aggregation code is
 * reorganised. No options are passed anywhere in this file.
 *
 * Nothing here is a literal. Every expected value is recomputed from the
 * live data by the reference model in aggregation-support.js and compared exactly.
 */

import { test, assert, assertEqual } from '../lib/harness.js';
import {
  aggregateByCategory, aggregateMeals, aggregateAllMeals,
  aggregateUserMeal, aggregateIngredientDraft,
} from '../../src/core/aggregations.js';
import {
  liveData, categoryShaped, spread, slug, differences, dominantGroup,
  referenceGroups, referencePlate, referenceShippedMeal, referenceGramMeal,
  categoryShare, ingredientShare,
} from './aggregation-support.js';

test('category averages are the plain mean of their members, for each grouping', async () => {
  const { ingredients } = await liveData();
  for (const groupBy of ['category', 'food_group', 'subcategory']) {
    const expected = referenceGroups(ingredients, groupBy);
    const actual = groupBy === 'category'
      ? aggregateByCategory(ingredients)
      : aggregateByCategory(ingredients, groupBy);
    assert(expected.size > 0, `${groupBy}: the data has groups`);
    assertEqual(actual.map(a => a.name), [...expected.keys()], `${groupBy}: same groups in the same order`);
    const diff = differences();
    for (const agg of actual) {
      const row = expected.get(agg.name);
      const label = `${groupBy} "${agg.name}"`;
      diff.numbers(agg, row, label);
      diff.number(agg.serving_grams, row.serving_grams, `${label} serving_grams`);
      diff.value(agg.id, `cat-${slug(agg.name)}`, `${label} id`);
      diff.value(agg.category, agg.name, `${label} category`);
      diff.value(agg.subcategory, agg.name, `${label} subcategory`);
      diff.value(agg.examples, row.members.slice(0, 8).map(m => m.name), `${label} examples`);
      diff.value(agg.food_group, dominantGroup(row.food_group_weights), `${label} food_group`);
      const n = row.members.length;
      diff.value(agg.notes,
        `Mean across ${n} ${n === 1 ? 'entry' : 'entries'} in this ${groupBy.replace('_', ' ')}.`,
        `${label} notes`);
    }
    diff.assertNone(`grouping by ${groupBy}`);
  }
  assertEqual(
    aggregateByCategory(ingredients, 'no-such-field').map(a => a.id),
    aggregateByCategory(ingredients).map(a => a.id),
    'an unknown grouping falls back to category',
  );
});

test('every shipped meal read as a category-shaped record keeps its per-100 g nutrients and serving size', async () => {
  const { ingredients, shipped } = await liveData();
  const categories = referenceGroups(ingredients, 'category');
  const records = shipped.map(categoryShaped);
  const expected = records
    .map(meal => ({ meal, ref: referenceShippedMeal(meal, categories) }))
    .filter(pair => pair.ref);
  const actual = aggregateMeals(ingredients, records);

  assert(expected.length > 0, 'there are shipped meals to compare');
  assertEqual(actual.map(a => a.id), expected.map(pair => pair.meal.id),
    'one aggregate per meal with a known category, in file order');

  const overridden = expected.filter(pair => pair.ref.serving_grams !== pair.ref.plate).length;
  assert(overridden > 0, 'the comparison includes meals whose own serving_grams differs from the plate sum');

  const diff = differences();
  actual.forEach((agg, index) => {
    const { meal, ref } = expected[index];
    const label = `"${meal.name}" (${meal.id})`;
    diff.numbers(agg, ref, label);
    diff.number(agg.serving_grams, ref.serving_grams, `${label} serving_grams`);
    diff.value(agg.name, meal.name, `${label} name`);
    diff.value(agg.category, 'Meal', `${label} category`);
    diff.value(agg.subcategory, meal.name, `${label} subcategory`);
    diff.value(agg.examples, ref.examples, `${label} examples`);
    diff.value(agg.example_ingredients,
      Array.isArray(meal.example_ingredients) ? meal.example_ingredients : [], `${label} example_ingredients`);
    diff.value(agg.notes, meal.notes || `Combination of ${ref.examples.join(', ')}.`, `${label} notes`);
    diff.value(agg.source, meal.source || 'curated', `${label} source`);
    diff.value(agg.frequency, typeof meal.frequency === 'number' ? meal.frequency : 1, `${label} frequency`);
    diff.value(agg.cuisine, meal.cuisine || null, `${label} cuisine`);
    diff.value(agg.tags, Array.isArray(meal.tags) ? meal.tags : [], `${label} tags`);
    diff.value(agg.diet_compatibility,
      Array.isArray(meal.diet_compatibility) ? meal.diet_compatibility : [], `${label} diet_compatibility`);
    diff.value(agg.contains,
      Array.isArray(meal.contains) && meal.contains.length > 0 ? meal.contains : undefined, `${label} contains`);
  });
  diff.assertNone('shipped meals');
});

/* The model the comments in the app used to describe (an equal-weighted mean
 * of the category averages) is not the model it runs. This keeps the
 * comparison above honest: it would be vacuous if the two models agreed. */
test('a meal weighs its categories by serving size, not equally', async () => {
  const { ingredients, shipped } = await liveData();
  const categories = referenceGroups(ingredients, 'category');
  const records = shipped.map(categoryShaped);
  const byId = new Map(aggregateMeals(ingredients, records).map(agg => [agg.id, agg]));
  let compared = 0;
  let differ = 0;
  for (const meal of records) {
    const agg = byId.get(meal.id);
    const rows = [...new Set(meal.ingredient_categories || [])].map(name => categories.get(name)).filter(Boolean);
    if (!agg || rows.length < 2) continue;
    compared += 1;
    const equalWeighted = rows.reduce((total, row) => total + row.calories, 0) / rows.length;
    if (Math.abs(equalWeighted - agg.calories) > 1) differ += 1;
  }
  assert(compared > 0, 'there are meals with two or more categories');
  assert(differ > compared / 2,
    `most multi-category meals differ from an equal-weighted mean (${differ} of ${compared})`);
});

test('the "Modify all meals" overlay adds and removes categories before the plate is summed', async () => {
  const { ingredients, shipped } = await liveData();
  const categories = referenceGroups(ingredients, 'category');
  const records = shipped.map(categoryShaped);

  // The most and least used categories, so the overlay touches many meals
  // and also drops the ones left with nothing.
  const use = new Map();
  for (const meal of records) {
    for (const name of meal.ingredient_categories || []) use.set(name, (use.get(name) || 0) + 1);
  }
  const byUse = [...use.entries()].filter(([name]) => categories.has(name)).sort((a, b) => b[1] - a[1]);
  assert(byUse.length >= 3, 'the meals use at least three known categories');
  const overlay = {
    added: [byUse[byUse.length - 1][0], 'No such category'],
    removed: [byUse[0][0], byUse[1][0]],
  };

  const expected = records
    .map(meal => ({ meal, ref: referenceShippedMeal(meal, categories, overlay) }))
    .filter(pair => pair.ref);
  const actual = aggregateMeals(ingredients, records, overlay);
  assertEqual(actual.map(a => a.id), expected.map(pair => pair.meal.id), 'the same meals survive the overlay');

  const diff = differences();
  actual.forEach((agg, index) => {
    const { meal, ref } = expected[index];
    diff.numbers(agg, ref, `"${meal.name}"`);
    diff.number(agg.serving_grams, ref.serving_grams, `"${meal.name}" serving_grams`);
    diff.value(agg.examples, ref.examples, `"${meal.name}" examples`);
  });
  diff.assertNone('overlay');

  const untouched = aggregateMeals(ingredients, records, { added: [], removed: [] });
  const plain = aggregateMeals(ingredients, records);
  assertEqual(untouched.map(a => [a.id, a.calories, a.serving_grams]), plain.map(a => [a.id, a.calories, a.serving_grams]),
    'an empty overlay changes nothing');
});

test('category-shaped user meals use the same plate, with no serving override', async () => {
  const { ingredients, shipped } = await liveData();
  const categories = referenceGroups(ingredients, 'category');
  const sample = spread(shipped.filter(meal => Array.isArray(meal.ingredient_categories)), 41);
  assert(sample.length > 10, 'a spread of meals to turn into remixes');
  const diff = differences();
  for (const meal of sample) {
    const remix = {
      id: `usercat-${meal.id}`,
      name: `${meal.name} (remix)`,
      ingredient_categories: meal.ingredient_categories.slice(),
      ingredients: [],
    };
    const rows = remix.ingredient_categories.map(name => categories.get(name)).filter(Boolean);
    const agg = aggregateUserMeal(remix, ingredients);
    if (rows.length === 0) {
      diff.value(agg, null, `"${remix.name}" with no known category`);
      continue;
    }
    const ref = referencePlate(rows, categoryShare);
    const label = `"${remix.name}"`;
    diff.numbers(agg, ref, label);
    diff.number(agg.serving_grams, ref.plate, `${label} serving_grams`);
    diff.value(agg.examples, remix.ingredient_categories, `${label} examples`);
    diff.value(agg.example_ingredients, [], `${label} example_ingredients`);
    diff.value([agg.id, agg.name, agg.category, agg.subcategory, agg.kind, agg.source, agg.isUserMade],
      [remix.id, remix.name, 'Meal', remix.name, 'category', 'user', true], `${label} identity`);
    diff.value(agg.notes, `Your remix · ${remix.ingredient_categories.join(', ')}.`, `${label} notes`);
  }
  diff.assertNone('category-shaped user meals');
});

test('gram-based user meals are the gram-weighted mean of their ingredients', async () => {
  const { ingredients, shipped, byId } = await liveData();
  const sample = spread(shipped, 37)
    .map(meal => [...new Set((meal.example_ingredients || []).filter(id => byId.has(id)))])
    .filter(ids => ids.length >= 2);
  assert(sample.length > 10, 'a spread of ingredient lists to turn into gram meals');
  const diff = differences();
  sample.forEach((ids, index) => {
    const list = ids.map((ingredientId, i) => ({ ingredientId, grams: 20 + 15 * i + (index % 4) * 5 }));
    const meal = { id: `meal-${index}`, name: `Gram meal ${index}`, ingredients: list, tags: ['dinner'] };
    const ref = referenceGramMeal(list, byId);
    const agg = aggregateUserMeal(meal, ingredients);
    const label = `"${meal.name}"`;
    diff.numbers(agg, ref, label);
    diff.number(agg.serving_grams, ref.total, `${label} serving_grams`);
    diff.value(agg.examples, ids.map(id => byId.get(id).name), `${label} examples`);
    diff.value(agg.example_ingredients, ids, `${label} example_ingredients`);
    diff.value([agg.id, agg.name, agg.category, agg.subcategory, agg.kind, agg.source, agg.isUserMade, agg.tags],
      [meal.id, meal.name, 'Meal', meal.name, 'ingredient', 'user', true, ['dinner']], `${label} identity`);
    diff.value(agg.notes, `Your meal · ${ref.total}g across ${ids.length} ingredients.`, `${label} notes`);
  });
  diff.assertNone('gram-based user meals');

  assertEqual(aggregateUserMeal(null, ingredients), null, 'no record, no aggregate');
  assertEqual(aggregateUserMeal({ id: 'x', name: 'Empty', ingredients: [] }, ingredients), null,
    'a meal with no ingredients has no aggregate');
  assertEqual(
    aggregateUserMeal({ id: 'x', name: 'Unknown', ingredients: [{ ingredientId: 'no-such-id', grams: 50 }] }, ingredients),
    null, 'a meal whose only ingredient is unknown has no aggregate');
});

test('an ingredient-mode remix draft puts each chosen ingredient at its own serving size', async () => {
  const { ingredients, shipped, byId } = await liveData();
  const records = spread(shipped, 43).map(categoryShaped)
    .filter(meal => (meal.example_ingredients || []).some(id => byId.has(id)));
  assert(records.length > 10, 'a spread of meals to draft');
  const bases = new Map(aggregateMeals(ingredients, records).map(agg => [agg.id, agg]));
  const diff = differences();
  for (const meal of records) {
    const base = bases.get(meal.id);
    if (!base) continue;
    const ids = [...meal.example_ingredients, 'no-such-id'];
    const items = ids.map(id => byId.get(id)).filter(Boolean);
    const ref = referencePlate(items, ingredientShare);
    const draft = aggregateIngredientDraft(base, ingredients, ids);
    const label = `draft of "${meal.name}"`;
    diff.numbers(draft, ref, label);
    diff.number(draft.serving_grams, ref.plate, `${label} serving_grams`);
    diff.value(draft.examples, items.map(item => item.name), `${label} examples`);
    diff.value(draft.example_ingredients, items.map(item => item.id), `${label} example_ingredients`);
    diff.value([draft.id, draft.name, draft.category, draft.source, draft.notes, draft.tags],
      [base.id, base.name, base.category, base.source, base.notes, base.tags], `${label} identity`);
    if (aggregateIngredientDraft(base, ingredients, []) !== base
        || aggregateIngredientDraft(base, ingredients, ['no-such-id']) !== base) {
      diff.value('a new object', 'the base aggregate', `${label}: an empty draft returns the base aggregate`);
    }
  }
  diff.assertNone('remix drafts');
});

test('aggregateAllMeals lists shipped meals first, then user meals, skipping empty ones', async () => {
  const { ingredients, shipped, byId } = await liveData();
  const records = spread(shipped, 97).map(categoryShaped);
  const shippedOnly = aggregateMeals(ingredients, records);
  assert(shippedOnly.length > 0, 'the spread yields shipped aggregates');
  const plotted = records.find(meal => meal.id === shippedOnly[0].id);
  const someIds = [...byId.keys()].slice(0, 3);
  const userMeals = [
    { id: 'u-grams', name: 'Grams', ingredients: someIds.map(ingredientId => ({ ingredientId, grams: 60 })) },
    { id: 'u-empty', name: 'Empty', ingredients: [] },
    { id: 'u-cats', name: 'Cats', ingredient_categories: plotted.ingredient_categories.slice(), ingredients: [] },
  ];
  const all = aggregateAllMeals(ingredients, records, userMeals);
  assertEqual(all.map(a => a.id), [...shippedOnly.map(a => a.id), 'u-grams', 'u-cats']);
  assertEqual(all.slice(0, shippedOnly.length).map(a => [a.calories, a.net_carbs, a.serving_grams]),
    shippedOnly.map(a => [a.calories, a.net_carbs, a.serving_grams]),
    'shipped meals read the same through aggregateAllMeals');
  assertEqual(aggregateAllMeals(ingredients, null, null).length, 0, 'missing lists are treated as empty');
});
