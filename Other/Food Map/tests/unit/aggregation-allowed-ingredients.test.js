/* opts.allowedIngredientIds: with a restriction on, category averages (and
 * every estimate built from them) are taken over the allowed members only.
 */

import { test, assert, assertEqual } from '../lib/harness.js';
import {
  aggregateByCategory, aggregateMeals, aggregateAllMeals, aggregateUserMeal,
} from '../../src/core/aggregations.js';
import {
  liveData, categoryShaped, spread, food, differences, dominantGroup,
  referenceGroups, referencePlate, referenceShippedMeal, categoryShare,
} from './aggregation-support.js';

/* Every second member of each category is left out, and the categories in
 * `emptied` lose all of theirs. Whatever the data holds, that exercises a
 * group with some members allowed, and a group with none. */
function everyOtherMember(ingredients, emptied = []) {
  const seen = new Map();
  const allowed = new Set();
  for (const ingredient of ingredients) {
    const index = seen.get(ingredient.category) || 0;
    seen.set(ingredient.category, index + 1);
    if (emptied.includes(ingredient.category)) continue;
    if (index % 2 === 0) allowed.add(ingredient.id);
  }
  return allowed;
}

/* The category most meals list, among the known ones that pass `accept`. */
function mostUsedCategory(shipped, categories, accept = () => true) {
  const use = new Map();
  for (const meal of shipped) {
    for (const name of meal.ingredient_categories || []) use.set(name, (use.get(name) || 0) + 1);
  }
  const ranked = [...use.entries()]
    .filter(([name]) => categories.has(name) && accept(categories.get(name)))
    .sort((a, b) => b[1] - a[1]);
  assert(ranked.length > 0, 'the meals list a suitable category');
  return ranked[0][0];
}

/* The member whose calories sit furthest from the group's mean. */
function calorieOutlier(row) {
  return row.everyMember
    .slice()
    .sort((a, b) => Math.abs(b.calories - row.calories) - Math.abs(a.calories - row.calories))[0];
}

function sameJson(actual, expected, message) {
  // Compared as strings so a mismatch does not print two whole datasets.
  assert(JSON.stringify(actual) === JSON.stringify(expected), message);
}

test('no option, a null list, and a list holding every id all give the unrestricted averages', async () => {
  const { ingredients } = await liveData();
  const everyId = new Set(ingredients.map(i => i.id));
  for (const groupBy of ['category', 'food_group', 'subcategory']) {
    const plain = aggregateByCategory(ingredients, groupBy);
    sameJson(aggregateByCategory(ingredients, groupBy, undefined), plain, `${groupBy}: undefined options`);
    sameJson(aggregateByCategory(ingredients, groupBy, null), plain, `${groupBy}: null options`);
    sameJson(aggregateByCategory(ingredients, groupBy, {}), plain, `${groupBy}: empty options`);
    sameJson(aggregateByCategory(ingredients, groupBy, { allowedIngredientIds: null }), plain, `${groupBy}: null list`);
    sameJson(aggregateByCategory(ingredients, groupBy, { allowedIngredientIds: everyId }), plain,
      `${groupBy}: every id allowed`);
  }
});

test('with an allowed list a group is averaged over its allowed members only, and its note says how many', async () => {
  const { ingredients, shipped } = await liveData();
  const emptied = [mostUsedCategory(shipped, referenceGroups(ingredients, 'category'))];
  const allowed = everyOtherMember(ingredients, emptied);

  for (const groupBy of ['category', 'food_group', 'subcategory']) {
    const expected = referenceGroups(ingredients, groupBy, allowed);
    const actual = aggregateByCategory(ingredients, groupBy, { allowedIngredientIds: allowed });
    assertEqual(actual.map(a => a.name), [...expected.keys()], `${groupBy}: every group is still there`);

    const label = groupBy.replace('_', ' ');
    const diff = differences();
    let narrowed = 0;
    let fellBack = 0;
    for (const agg of actual) {
      const row = expected.get(agg.name);
      const where = `${groupBy} "${agg.name}"`;
      diff.numbers(agg, row, where);
      diff.number(agg.serving_grams, row.serving_grams, `${where} serving_grams`);
      diff.value(agg.examples, row.members.slice(0, 8).map(m => m.name), `${where} examples`);
      diff.value(agg.food_group, dominantGroup(row.food_group_weights), `${where} food_group`);

      const used = row.members.length;
      const total = row.everyMember.length;
      if (row.noneAllowed) {
        fellBack += 1;
        diff.value(/^Mean across (\d+) entr(?:y|ies) in this /.exec(agg.notes)?.[1], String(total),
          `${where} note counts every member`);
        diff.value(/none (of them )?is allowed/.test(agg.notes), true, `${where} note says none is allowed`);
      } else if (used < total) {
        narrowed += 1;
        const counts = /Mean across (\d+) of (\d+) entries/.exec(agg.notes);
        diff.value(counts && [counts[1], counts[2]], [String(used), String(total)], `${where} note counts`);
        diff.value(agg.notes.includes(`in this ${label}`), true, `${where} note names the grouping`);
      } else {
        diff.value(agg.notes, `Mean across ${used} ${used === 1 ? 'entry' : 'entries'} in this ${label}.`,
          `${where} note is the unrestricted one`);
      }
    }
    diff.assertNone(`allowed list, grouping by ${groupBy}`);
    assert(narrowed > 0, `${groupBy}: some group was averaged over part of its members`);
    if (groupBy === 'category') assert(fellBack > 0, 'category: a group with no allowed member was present');
  }
});

test('a group with no allowed member falls back to all of its members', () => {
  const pantry = [
    food('a1', { category: 'A', calories: 100, protein: 10 }),
    food('a2', { category: 'A', calories: 300, protein: 30 }),
    food('a3', { category: 'A', calories: 800, protein: 2 }),
    food('b1', { category: 'B', calories: 50, carbs: 12 }),
    food('b2', { category: 'B', calories: 150, carbs: 40 }),
    food('c1', { category: 'C', calories: 20 }),
  ];
  const plain = new Map(aggregateByCategory(pantry).map(a => [a.name, a]));
  const limited = new Map(
    aggregateByCategory(pantry, 'category', { allowedIngredientIds: new Set(['a1', 'a2', 'c1']) }).map(a => [a.name, a]));

  assertEqual(limited.get('A').calories, (100 + 300) / 2, 'A is the mean of its two allowed members');
  assertEqual(limited.get('A').protein, (10 + 30) / 2);
  assertEqual(limited.get('A').examples, [pantry[0].name, pantry[1].name], 'A lists only the members used');
  assertEqual(limited.get('A').notes,
    'Mean across 2 of 3 entries in this category; 1 is left out because it is not allowed.');

  assertEqual(limited.get('B').calories, plain.get('B').calories, 'B has no allowed member and keeps its full mean');
  assertEqual(limited.get('B').carbs, (12 + 40) / 2);
  assertEqual(limited.get('B').examples, plain.get('B').examples);
  assertEqual(limited.get('B').notes,
    'Mean across 2 entries in this category; none of them is allowed, so the average could not be narrowed.');

  const onlyOne = aggregateByCategory(pantry, 'category', { allowedIngredientIds: new Set(['a1']) });
  assertEqual(onlyOne.find(a => a.name === 'A').notes,
    'Mean across 1 of 3 entries in this category; 2 are left out because they are not allowed.');
  assertEqual(onlyOne.find(a => a.name === 'C').notes,
    'Mean across 1 entry in this category; none is allowed, so the average could not be narrowed.');

  assertEqual(limited.get('C').calories, 20);
  assertEqual(limited.get('C').notes, plain.get('C').notes, 'a fully allowed group reads as before');
  assertEqual(plain.get('C').notes, 'Mean across 1 entry in this category.');
});

test('an empty allowed set leaves every average where it was', async () => {
  const { ingredients } = await liveData();
  const plain = aggregateByCategory(ingredients);
  const none = aggregateByCategory(ingredients, 'category', { allowedIngredientIds: new Set() });
  const expected = referenceGroups(ingredients, 'category');
  const diff = differences();
  none.forEach((agg, index) => {
    diff.numbers(agg, expected.get(agg.name), `"${agg.name}"`);
    diff.value(agg.examples, plain[index].examples, `"${agg.name}" examples`);
    diff.value(/none (of them )?is allowed/.test(agg.notes), true, `"${agg.name}" note`);
  });
  diff.assertNone('empty allowed set');
});

test('the allowed list may be an array as well as a Set', () => {
  const pantry = [
    food('a1', { category: 'A', calories: 100 }),
    food('a2', { category: 'A', calories: 300 }),
  ];
  assertEqual(aggregateByCategory([]), [], 'no ingredients, no groups');
  assertEqual(aggregateByCategory(null, 'category', { allowedIngredientIds: new Set(['a1']) }), []);
  assertEqual(
    aggregateByCategory(pantry, 'category', { allowedIngredientIds: new Set(['a2', 'not-in-the-data']) })[0].calories,
    300, 'ids that name no ingredient are ignored');
  const fromArray = aggregateByCategory(pantry, 'category', { allowedIngredientIds: ['a2'] });
  const fromSet = aggregateByCategory(pantry, 'category', { allowedIngredientIds: new Set(['a2']) });
  assertEqual(fromArray[0].calories, 300);
  sameJson(fromArray, fromSet, 'an array and a Set of the same ids agree');
  sameJson(aggregateByCategory(pantry, 'category', { allowedIngredientIds: 'a2' }), aggregateByCategory(pantry),
    'anything else is read as no limit');
});

test('category-shaped meals are estimated from the allowed members', async () => {
  const { ingredients, shipped } = await liveData();
  const emptied = [mostUsedCategory(shipped, referenceGroups(ingredients, 'category'))];
  const allowed = everyOtherMember(ingredients, emptied);
  const categories = referenceGroups(ingredients, 'category', allowed);
  const records = shipped.map(categoryShaped);

  const expected = records
    .map(meal => ({ meal, ref: referenceShippedMeal(meal, categories) }))
    .filter(pair => pair.ref);
  const actual = aggregateMeals(ingredients, records, null, { allowedIngredientIds: allowed });
  assertEqual(actual.map(a => a.id), expected.map(pair => pair.meal.id), 'the same meals are plotted');

  const diff = differences();
  actual.forEach((agg, index) => {
    const { meal, ref } = expected[index];
    diff.numbers(agg, ref, `"${meal.name}"`);
    diff.number(agg.serving_grams, ref.serving_grams, `"${meal.name}" serving_grams`);
    diff.value(agg.examples, ref.examples, `"${meal.name}" examples`);
    diff.value(agg.isEstimate, true, `"${meal.name}" isEstimate`);
  });
  diff.assertNone('meals under an allowed list');

  const plain = aggregateMeals(ingredients, records);
  const moved = actual.filter((agg, index) => agg.calories !== plain[index].calories).length;
  assert(moved > 0, 'the allowed list changed at least one meal');
  assertEqual(actual.map(a => a.serving_grams), plain.map(a => a.serving_grams),
    'serving sizes do not depend on which members are allowed');
});

test('leaving out one ingredient moves only the meals that list its category', async () => {
  const { ingredients, shipped } = await liveData();
  const categories = referenceGroups(ingredients, 'category');
  // A category with a member well off its mean, so that member's absence must show.
  const category = mostUsedCategory(shipped, categories,
    row => row.everyMember.length >= 2 && Math.abs(calorieOutlier(row).calories - row.calories) > 5);
  const outlier = calorieOutlier(categories.get(category));
  const allowed = new Set(ingredients.map(i => i.id));
  allowed.delete(outlier.id);

  const records = shipped.map(categoryShaped);
  const plain = new Map(aggregateMeals(ingredients, records).map(a => [a.id, a]));
  const limited = aggregateMeals(ingredients, records, null, { allowedIngredientIds: allowed });
  assertEqual(limited.length, plain.size);

  const diff = differences();
  let listing = 0;
  let moved = 0;
  for (const agg of limited) {
    const before = plain.get(agg.id);
    if (agg.examples.includes(category)) {
      listing += 1;
      if (agg.calories !== before.calories) moved += 1;
    } else {
      diff.numbers(agg, before, `"${agg.name}" (does not list ${category})`);
    }
  }
  diff.assertNone('meals outside the affected category');
  assert(listing > 0, `some meals list ${category}`);
  assertEqual(moved, listing, `every meal listing ${category} moved once ${outlier.name} was left out`);
});

test('user meals: a category remix follows the allowed list, a gram meal does not', async () => {
  const { ingredients, shipped, byId } = await liveData();
  const allowed = everyOtherMember(ingredients);
  const opts = { allowedIngredientIds: allowed };
  const categories = referenceGroups(ingredients, 'category', allowed);

  const sample = spread(shipped.filter(meal => Array.isArray(meal.ingredient_categories)), 53);
  assert(sample.length > 5, 'a spread of meals to turn into remixes');
  const diff = differences();
  for (const meal of sample) {
    const remix = { id: `usercat-${meal.id}`, name: meal.name, ingredient_categories: meal.ingredient_categories.slice(), ingredients: [] };
    const rows = remix.ingredient_categories.map(name => categories.get(name)).filter(Boolean);
    if (rows.length === 0) continue;
    const ref = referencePlate(rows, categoryShare);
    const agg = aggregateUserMeal(remix, ingredients, opts);
    diff.numbers(agg, ref, `remix of "${meal.name}"`);
    diff.number(agg.serving_grams, ref.plate, `remix of "${meal.name}" serving_grams`);
  }
  diff.assertNone('category remixes under an allowed list');

  const blocked = ingredients.filter(i => !allowed.has(i.id)).slice(0, 3);
  assert(blocked.length === 3 && blocked.every(i => byId.has(i.id)), 'three ingredients outside the allowed list');
  const gramMeal = { id: 'meal-1', name: 'Grams', ingredients: blocked.map((i, n) => ({ ingredientId: i.id, grams: 40 + 10 * n })) };
  sameJson(aggregateUserMeal(gramMeal, ingredients, opts), aggregateUserMeal(gramMeal, ingredients),
    'a gram meal is the sum of its own ingredients, allowed or not');
});

test('aggregateAllMeals applies the allowed list to shipped and user estimates alike, with the overlay', async () => {
  const { ingredients, shipped } = await liveData();
  const categoriesPlain = referenceGroups(ingredients, 'category');
  const top = mostUsedCategory(shipped, categoriesPlain);
  const allowed = everyOtherMember(ingredients);
  const opts = { allowedIngredientIds: allowed };
  const records = spread(shipped, 31).map(categoryShaped);
  const overlay = { added: [], removed: [top] };

  const withCategories = records.find(meal => (meal.ingredient_categories || []).some(name => categoriesPlain.has(name)));
  const userMeals = [
    { id: 'u-cats', name: 'Cats', ingredient_categories: withCategories.ingredient_categories.slice(), ingredients: [] },
    { id: 'u-grams', name: 'Grams', ingredients: [{ ingredientId: ingredients[0].id, grams: 80 }] },
  ];

  const all = aggregateAllMeals(ingredients, records, userMeals, overlay, opts);
  const separately = [
    ...aggregateMeals(ingredients, records, overlay, opts),
    ...userMeals.map(meal => aggregateUserMeal(meal, ingredients, opts)).filter(Boolean),
  ];
  sameJson(all, separately, 'aggregateAllMeals equals the two functions run one after the other');

  const categories = referenceGroups(ingredients, 'category', allowed);
  const expected = records
    .map(meal => ({ meal, ref: referenceShippedMeal(meal, categories, overlay) }))
    .filter(pair => pair.ref);
  const diff = differences();
  expected.forEach(({ meal, ref }, index) => {
    diff.value(all[index]?.id, meal.id, `position ${index}`);
    diff.numbers(all[index], ref, `"${meal.name}"`);
    diff.value(all[index]?.examples.includes(top), false, `"${meal.name}" lost ${top}`);
  });
  diff.assertNone('overlay and allowed list together');
  assertEqual(all.slice(expected.length).map(a => a.id), ['u-cats', 'u-grams']);
  assert(all[expected.length].examples.includes(top) === withCategories.ingredient_categories.includes(top),
    'the overlay does not edit a user meal');
});
