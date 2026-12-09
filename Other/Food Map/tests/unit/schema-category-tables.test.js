import { test, assert, assertEqual, loadData } from '../lib/harness.js';
import {
  DIETS, FOOD_GROUPS,
  SERVING_GRAMS_BY_CATEGORY, SERVING_GRAMS_BY_FOOD_GROUP,
  SERVING_GRAMS_MEAL, SERVING_GRAMS_DEFAULT, servingGramsFor,
} from '../../src/data/schema.js';

/* The diet rules that are category lists, as [key, names]. */
const categoryLists = () => Object.entries(DIETS)
  .filter(([, rule]) => Array.isArray(rule.excludedCategories))
  .map(([key, rule]) => [key, rule.excludedCategories]);

test('every category in the data has a serving size, and every food group a fall-back', async () => {
  const ingredients = await loadData('src/data/ingredients.json');
  const used = [...new Set(ingredients.map(i => i.category))];
  assert(used.length > 20, `the data has categories (${used.length})`);
  // A category without an entry would enter estimated meals at a silent 100 g.
  assertEqual(used.filter(name => !(SERVING_GRAMS_BY_CATEGORY[name] > 0)), [], 'categories without a serving size');
  assertEqual(FOOD_GROUPS.filter(group => !(SERVING_GRAMS_BY_FOOD_GROUP[group] > 0)), [], 'food groups without a fall-back');
});

test('serving sizes are positive finite numbers', () => {
  const entries = [...Object.entries(SERVING_GRAMS_BY_CATEGORY), ...Object.entries(SERVING_GRAMS_BY_FOOD_GROUP)];
  assertEqual(entries.filter(([, grams]) => !(Number.isFinite(grams) && grams > 0)).map(([name]) => name), []);
});

test('a diet list names each category once, and only categories that exist', () => {
  // A name with no serving size is a category no food is in: the rule it
  // stands for never applies, and nothing says so.
  for (const [key, names] of categoryLists()) {
    assertEqual(names.filter((name, i) => names.indexOf(name) !== i), [], `${key}: listed twice`);
    assertEqual(names.filter(name => SERVING_GRAMS_BY_CATEGORY[name] == null), [], `${key}: not a category`);
  }
});

test('the categories made for low-carb foods are outside the keto guard; flour, sugar and grains are inside', () => {
  const guard = new Set(DIETS.keto.excludedCategories);
  for (const name of ['Sugar substitutes', 'Nut & seed flours', 'Fatty fruits', 'Water & sugar-free drinks']) {
    assert(SERVING_GRAMS_BY_CATEGORY[name] > 0, `${name} has a serving size`);
    assert(!guard.has(name), `${name} is not a high-carb category`);
  }
  for (const name of ['Flours', 'Sugar & sweeteners', 'Whole grains', 'Refined grains', 'Starchy vegetables']) {
    assert(guard.has(name), `${name} is a high-carb category`);
  }
});

test('outside keto, a category split off from another is excluded wherever its parent is', () => {
  // Otherwise the split would let condensed milk through a diet that plain
  // milk fails, or a sugar alcohol through one that sugar fails.
  const pairs = [['Milk', 'Concentrated & flavoured milks'], ['Sugar & sweeteners', 'Sugar substitutes']];
  for (const [key, names] of categoryLists()) {
    if (key === 'keto') continue;
    for (const [parent, child] of pairs) {
      assertEqual(names.includes(child), names.includes(parent), `${key}: "${child}" goes with "${parent}"`);
    }
  }
});

test('no diet excludes the category that holds plain water', () => {
  // Any recipe may list water; a diet that excluded its category would lose all of them.
  for (const [key, names] of categoryLists()) {
    assert(!names.includes('Water & sugar-free drinks'), `${key} excludes Water & sugar-free drinks`);
  }
});

test('servingGramsFor: the record\'s own serving first, then the tables', () => {
  assertEqual(servingGramsFor({ serving_grams: 3, category: 'Milk', food_group: 'Dairy' }), 3, 'own serving');
  assertEqual(servingGramsFor({ category: 'Meal', serving_grams: 420 }), 420, 'a meal that carries its serving');
  assertEqual(servingGramsFor({ category: 'Milk' }), SERVING_GRAMS_BY_CATEGORY['Milk'], 'category table');
  assertEqual(servingGramsFor({ name: 'Whole grains' }), SERVING_GRAMS_BY_CATEGORY['Whole grains'],
    'an aggregate named after its category');
  assertEqual(servingGramsFor({ category: 'No such category', food_group: 'Dairy' }),
    SERVING_GRAMS_BY_FOOD_GROUP['Dairy'], 'food group fall-back');
  assertEqual(servingGramsFor({ food_group_weights: { Dairy: 0.2, Grains: 0.8 } }),
    SERVING_GRAMS_BY_FOOD_GROUP['Grains'], 'dominant food group');
  assertEqual(servingGramsFor({ category: 'Meal' }), SERVING_GRAMS_MEAL, 'a meal-shaped record with no serving');
  assertEqual(servingGramsFor({ category: 'Meal', examples: ['Oils'] }), SERVING_GRAMS_BY_CATEGORY['Oils'],
    'a pattern made of one category');
  assertEqual(servingGramsFor({}), SERVING_GRAMS_DEFAULT);
  assertEqual(servingGramsFor(null), SERVING_GRAMS_DEFAULT);
});
