import { test, assert, assertEqual, assertClose, loadData } from '../lib/harness.js';
import {
  KETO_DEFAULTS, KETO_HIGH_CARB_CATEGORIES, RULE_FILTERS,
  resolveKetoSettings, netCarbsPer100g, netCarbsPerServing, energySplit,
  ketoTier, isKetoMeal, isLowCarbMeal, ruleFilterHiddenIds,
} from '../../src/core/keto.js';
import { computeDiets, mealCategoryNames } from '../../src/core/diet-compatibility.js';
import * as dietModule from '../../src/core/diet-compatibility.js';
import {
  DIETS, NUTRIENT_FIELDS, DERIVED_NUTRIENT_FIELDS, NUTRIENT_TAG_RULES, deriveNutrients,
} from '../../src/data/schema.js';
import * as schemaModule from '../../src/data/schema.js';
import { aggregateByCategory } from '../../src/core/aggregations.js';

let cache = null;
async function ingredients() {
  if (!cache) {
    cache = await loadData('src/data/ingredients.json');
    cache.forEach(deriveNutrients);
  }
  return cache;
}
async function byName(name) {
  const hit = (await ingredients()).find(i => i.name === name);
  assert(hit, `ingredient "${name}" exists in the data`);
  return hit;
}

test('net carbs is a registered, derived nutrient', () => {
  assert(NUTRIENT_FIELDS.includes('net_carbs'), 'net_carbs is in NUTRIENT_FIELDS');
  assert(DERIVED_NUTRIENT_FIELDS.includes('net_carbs'), 'net_carbs is marked derived');
});

test('deriveNutrients: carbs minus fiber minus non-impact carbs, never negative', () => {
  assertClose(deriveNutrients({ carbs: 21.6, fiber: 12.5 }).net_carbs, 9.1, 1e-9);
  assertEqual(deriveNutrients({ carbs: 1, fiber: 2 }).net_carbs, 0);
  assertEqual(deriveNutrients({ carbs: 100, fiber: 0, non_impact_carbs: 100 }).net_carbs, 0);
  assertEqual(deriveNutrients({ carbs: 100, fiber: 0, non_impact_carbs: 50 }).net_carbs, 50);
});

test('netCarbsPer100g falls back to carbs − fiber when net_carbs is absent', () => {
  assertClose(netCarbsPer100g({ carbs: 8.5, fiber: 6.7 }), 1.8, 1e-9);
  assertEqual(netCarbsPer100g({ carbs: 3, fiber: 5 }), 0);
  assertEqual(netCarbsPer100g(null), 0);
});

test('energySplit shares sum to one and ignore serving size', () => {
  const split = energySplit({ fat: 10, protein: 10, carbs: 10, fiber: 0 });
  assertClose(split.fat + split.protein + split.carbs, 1, 1e-9);
  assertClose(split.fat, 90 / 170, 1e-9);
  assertEqual(energySplit({ fat: 0, protein: 0, carbs: 0 }), null);
});

test('resolveKetoSettings merges, clamps and ignores junk', () => {
  assertEqual(resolveKetoSettings(null), { ...KETO_DEFAULTS });
  assertEqual(resolveKetoSettings({ dailyNetCarbs: 30 }).dailyNetCarbs, 30);
  assertEqual(resolveKetoSettings({ dailyNetCarbs: 'abc' }).dailyNetCarbs, KETO_DEFAULTS.dailyNetCarbs);
  assertEqual(resolveKetoSettings({ perMealNetCarbs: 9999 }).perMealNetCarbs, 60);
  assertEqual(resolveKetoSettings({ perItemNetCarbs: -3 }).perItemNetCarbs, 0.5);
});

test('keto staples are friendly', async () => {
  const staples = [
    'Egg (whole)', 'Chicken breast', 'Salmon', 'Ground beef (80/20)', 'Spinach', 'Broccoli',
    'Cauliflower', 'Zucchini', 'Avocado', 'Olive oil', 'Butter', 'Heavy cream', 'Cheddar', 'Almond',
  ];
  for (const name of staples) {
    assertEqual(ketoTier(await byName(name)), 'friendly', name);
  }
});

test('sugars and grains are avoided even though their listed serving is tiny', async () => {
  for (const name of ['White sugar', 'All-purpose flour']) {
    assertEqual(ketoTier(await byName(name)), 'avoid', name);
  }
  // The trap this guards: 4 g of sugar is only 4 g of carbs "per serving".
  const sugar = await byName('White sugar');
  assert(netCarbsPerServing(sugar) <= KETO_DEFAULTS.perItemNetCarbs, 'sugar would pass a per-serving-only rule');
});

test('a carb-dense food from a high-carb category is avoided whatever its serving', () => {
  const candy = { category: 'Candy & desserts', carbs: 78, fiber: 0, serving_grams: 5 };
  assertEqual(ketoTier(candy), 'avoid');
});

test('seasoning-size foods are not rejected for being carb-dense', () => {
  const spice = { category: 'Ground spices', food_group: 'Herbs & spices', carbs: 44, fiber: 10, serving_grams: 1 };
  assertEqual(ketoTier(spice), 'friendly');
});

test('a moderate food lands in "limit"', () => {
  const berries = { category: 'Berries', carbs: 12, fiber: 6.5, serving_grams: 140 }; // 7.7 g net per serving
  assertEqual(ketoTier(berries), 'limit');
});

test('the Keto rule filter keeps a useful share of the ingredient list', async () => {
  const all = await ingredients();
  const friendly = all.filter(i => ketoTier(i) === 'friendly');
  assert(friendly.length > 500, `expected over 500 keto-friendly ingredients, got ${friendly.length}`);
  const sweetOrGrain = friendly.filter(i => ['Sugar & sweeteners', 'Whole grains', 'Refined grains'].includes(i.category)
    && netCarbsPer100g(i) > KETO_DEFAULTS.per100gNetCarbs);
  assertEqual(sweetOrGrain.map(i => i.name), [], 'no carb-dense sugar or grain row is friendly');
});

test('isKetoMeal: numbers decide for gram recipes, categories also count for estimates', () => {
  const lowCarbPlate = { carbs: 3, fiber: 1, serving_grams: 300 };           // 6 g net per serving
  assert(isKetoMeal({ ...lowCarbPlate, isEstimate: false }), 'gram recipe under the limit');
  assert(isKetoMeal({ ...lowCarbPlate, isEstimate: true, examples: ['Poultry', 'Leafy greens'] }), 'estimate, no high-carb category');
  assert(!isKetoMeal({ ...lowCarbPlate, isEstimate: true, examples: ['Poultry', 'Flours'] }), 'estimate listing Flours');
  assert(isKetoMeal({ ...lowCarbPlate, isEstimate: false, examples: ['Flours'] }), 'gram recipes ignore the category guard');
  assert(!isKetoMeal({ carbs: 8, fiber: 0, serving_grams: 300, isEstimate: false }), '24 g net per serving is over the limit');
  assert(isLowCarbMeal({ carbs: 6, fiber: 0, serving_grams: 300 }), '18 g net is low-carb');
  assert(!isKetoMeal(null), 'null is not a meal');
});

test('the per-meal limit is a setting', () => {
  const meal = { carbs: 5, fiber: 0, serving_grams: 300, isEstimate: false }; // 15 g net
  assert(!isKetoMeal(meal), 'over the default 10 g');
  assert(isKetoMeal(meal, resolveKetoSettings({ perMealNetCarbs: 20 })), 'within a 20 g limit');
});

test('ruleFilterHiddenIds: null when off, hides failures at each level', () => {
  const foods = [
    { id: 'egg', carbs: 0.7, fiber: 0, serving_grams: 50, category: 'Eggs' },
    { id: 'sugar', carbs: 100, fiber: 0, serving_grams: 4, category: 'Sugar & sweeteners' },
  ];
  assertEqual(ruleFilterHiddenIds([], 'individual', foods), null);
  assertEqual([...ruleFilterHiddenIds(['keto'], 'individual', foods)], ['sugar']);
  const meals = [
    { id: 'omelette', carbs: 1, fiber: 0, serving_grams: 200, isEstimate: false },
    { id: 'pasta', carbs: 25, fiber: 1, serving_grams: 300, isEstimate: false },
  ];
  assertEqual([...ruleFilterHiddenIds(['keto'], 'meal', meals)], ['pasta']);
  assertEqual([...ruleFilterHiddenIds(['nonsense'], 'meal', meals) || []], [], 'unknown keys are ignored');
});

test('the high-carb category list matches the Keto diet rule in the schema', () => {
  assertEqual([...KETO_HIGH_CARB_CATEGORIES].sort(), [...DIETS.keto.excludedCategories].sort());
  assert(RULE_FILTERS.keto && RULE_FILTERS['low-carb'], 'both rule filters exist');
});

test('computeDiets: keto follows the numbers, other diets follow categories', () => {
  const ingredientById = new Map([
    ['egg-whole', { id: 'egg-whole', category: 'Eggs' }],
    ['butter', { id: 'butter', category: 'Cream & butter' }],
    ['white-rice', { id: 'white-rice', category: 'Refined grains' }],
  ]);
  const userMeal = {
    kind: 'ingredient', isEstimate: false, carbs: 0.4, fiber: 0, protein: 7, serving_grams: 200,
    examples: ['Egg (whole)', 'Butter'], example_ingredients: ['egg-whole', 'butter'],
  };
  const diets = computeDiets(userMeal, { ingredientById });
  assert(diets.includes('keto'), 'a user-built eggs-and-butter meal is keto');
  assert(!diets.includes('paleo'), 'butter is dairy, so not paleo');
  assertEqual(mealCategoryNames(userMeal, ingredientById).sort(), ['Cream & butter', 'Eggs']);

  const riceBowl = {
    kind: 'ingredient', isEstimate: false, carbs: 28, fiber: 0.4, protein: 3, serving_grams: 250,
    examples: ['White rice'], example_ingredients: ['white-rice'],
  };
  const riceDiets = computeDiets(riceBowl, { ingredientById });
  assert(!riceDiets.includes('keto') && !riceDiets.includes('paleo'), 'rice is neither keto nor paleo');

  const estimate = { isEstimate: true, carbs: 2, fiber: 1, protein: 20, serving_grams: 250, examples: ['Poultry', 'Leafy greens'] };
  const estimateDiets = computeDiets(estimate);
  assert(estimateDiets.includes('keto') && estimateDiets.includes('paleo') && estimateDiets.includes('high_protein'),
    `chicken and greens fits keto, paleo and high protein (got ${estimateDiets.join(', ')})`);
});

// ------------------------------------------------- averages of foods

const TIER_ORDER = { friendly: 0, limit: 1, avoid: 2 };

test('an average is never friendlier for keto than every food in it, at any grouping', async () => {
  const all = await ingredients();
  const offenders = [];
  for (const groupBy of ['category', 'subcategory', 'food_group']) {
    for (const agg of aggregateByCategory(all, groupBy)) {
      const members = all.filter(food => food[groupBy] === agg.name);
      const kindest = Math.min(...members.map(food => TIER_ORDER[ketoTier(food)]));
      if (TIER_ORDER[ketoTier(agg)] < kindest) offenders.push(`${groupBy} "${agg.name}" is ${ketoTier(agg)}`);
    }
  }
  assertEqual(offenders, [], 'averages friendlier than all their foods');
});

test('a subcategory of sugar is avoided like the sugar in it', async () => {
  const all = await ingredients();
  const sugar = all.filter(food => food.category === 'Sugar & sweeteners');
  const bySub = aggregateByCategory(sugar, 'subcategory');
  assert(bySub.length > 0, 'the sugar category has subcategories');
  for (const agg of bySub) {
    assert(agg.member_categories.includes('Sugar & sweeteners'), `${agg.name} lists where its foods come from`);
    if (netCarbsPer100g(agg) > 2 * KETO_DEFAULTS.per100gNetCarbs) {
      assertEqual(ketoTier(agg), 'avoid', `${agg.name} (${netCarbsPer100g(agg).toFixed(0)} g per 100 g)`);
    }
  }
  // The same numbers named after a subcategory, as the record is built.
  const shaped = { name: 'Sugar', category: 'Sugar', carbs: 95, fiber: 0, serving_grams: 4, member_categories: ['Sugar & sweeteners'] };
  assertEqual(ketoTier(shaped), 'avoid');
  assertEqual(ketoTier({ ...shaped, member_categories: ['Ground spices'] }), 'friendly',
    'a pinch of a dense food from no high-carb category stays friendly');
});

// --------------------------------------------------------- the Low-carb rule

test('isLowCarbMeal: twice the keto limit per serving, with literal numbers', () => {
  const meal = (net) => ({ carbs: net / 3, fiber: 0, serving_grams: 300, isEstimate: false });
  assert(isLowCarbMeal(meal(18)), '18 g is low-carb');
  assert(isLowCarbMeal(meal(20)), '20 g, twice the 10 g keto limit, is low-carb');
  assert(!isLowCarbMeal(meal(25)), '25 g is not low-carb');
  assert(!isLowCarbMeal(meal(45)), '45 g is not low-carb');
  assert(!isLowCarbMeal(null), 'null is not a meal');
  assert(isLowCarbMeal(meal(25), resolveKetoSettings({ perMealNetCarbs: 15 })), 'follows the per-meal setting');
});

test('isLowCarbMeal refuses an estimate that lists a high-carb category, as Keto does', () => {
  const caramels = { carbs: 6, fiber: 0, serving_grams: 30, isEstimate: true, examples: ['Sugar & sweeteners', 'Cream & butter'] };
  assert(!isLowCarbMeal(caramels), 'an estimate listing sugar is not low-carb on its estimated 1.8 g');
  assert(!isKetoMeal(caramels), 'nor keto');
  assert(isLowCarbMeal({ ...caramels, examples: ['Cream & butter'] }), 'the numbers alone would pass');
  assert(isLowCarbMeal({ ...caramels, isEstimate: false }), 'a gram recipe is judged on its numbers');
  assert(!isLowCarbMeal({ ...caramels, examples: ['Cream & butter'] }, KETO_DEFAULTS, ['Flours']),
    'the category list passed in wins over examples');
  assert(!RULE_FILTERS['low-carb'].meal({ ...caramels, examples: [] }, KETO_DEFAULTS, ['Candy & desserts']),
    'the rule filter passes the categories on');
  assert(/high-carb category/.test(RULE_FILTERS['low-carb'].describe(KETO_DEFAULTS)), 'the rule text says so');
  assert(/high-carb category/.test(RULE_FILTERS.keto.describe(KETO_DEFAULTS)), 'so does the Keto rule text');
});

test('the Low-carb rule keeps a "limit" food that the Keto rule hides', () => {
  const berries = { id: 'berries', category: 'Berries', carbs: 12, fiber: 6.5, serving_grams: 140 }; // 7.7 g net
  assertEqual(ketoTier(berries), 'limit');
  assert(RULE_FILTERS['low-carb'].item(berries, KETO_DEFAULTS), 'Low-carb keeps it');
  assert(!RULE_FILTERS.keto.item(berries, KETO_DEFAULTS), 'Keto hides it');
  const bread = { id: 'bread', category: 'Bread & rolls', carbs: 49, fiber: 2.7, serving_grams: 28 };
  assertEqual(ketoTier(bread), 'avoid');
  assert(!RULE_FILTERS['low-carb'].item(bread, KETO_DEFAULTS), 'Low-carb hides an "avoid" food');
});

test('the Low-carb rule text explains why sugar, at a few grams a serving, is hidden', () => {
  const sugar = { id: 'sugar', category: 'Sugar & sweeteners', carbs: 99.8, fiber: 0, serving_grams: 4 };
  assert(!RULE_FILTERS['low-carb'].item(sugar, KETO_DEFAULTS), 'Low-carb hides sugar');
  const text = RULE_FILTERS['low-carb'].describe(KETO_DEFAULTS);
  const perServingLimit = +text.match(/≤ (\d+(?:\.\d+)?) g per serving for a single food/)[1];
  assert(netCarbsPerServing(sugar) <= perServingLimit, 'its serving is under the per-serving limit the text gives');
  const density = text.match(/high-carb category and holds more than (\d+(?:\.\d+)?) g per 100 g/);
  assert(density, `so the text also names the density clause that hides it: ${text}`);
  assertEqual(+density[1], 2 * KETO_DEFAULTS.per100gNetCarbs, 'with the figure ketoTier uses');
  const custom = resolveKetoSettings({ per100gNetCarbs: 8 });
  assert(RULE_FILTERS['low-carb'].describe(custom).includes('more than 16 g per 100 g'), 'and it follows the setting');
});

test('ruleFilterHiddenIds applies every active rule, not only the first', () => {
  const foods = [
    { id: 'egg', carbs: 0.7, fiber: 0, serving_grams: 50, category: 'Eggs' },
    { id: 'berries', category: 'Berries', carbs: 12, fiber: 6.5, serving_grams: 140 },
    { id: 'sugar', carbs: 100, fiber: 0, serving_grams: 4, category: 'Sugar & sweeteners' },
  ];
  assertEqual([...ruleFilterHiddenIds(['low-carb'], 'individual', foods)], ['sugar']);
  assertEqual([...ruleFilterHiddenIds(['keto'], 'individual', foods)], ['berries', 'sugar']);
  assertEqual([...ruleFilterHiddenIds(['low-carb', 'keto'], 'individual', foods)], ['berries', 'sugar'],
    'Low-carb and Keto together hide what Keto hides');
  const meals = [
    { id: 'omelette', carbs: 1, fiber: 0, serving_grams: 200, isEstimate: false },  // 2 g
    { id: 'chili', carbs: 5, fiber: 0, serving_grams: 300, isEstimate: false },     // 15 g
    { id: 'pasta', carbs: 25, fiber: 1, serving_grams: 300, isEstimate: false },    // 72 g
  ];
  assertEqual([...ruleFilterHiddenIds(['low-carb'], 'meal', meals)], ['pasta']);
  assertEqual([...ruleFilterHiddenIds(['low-carb', 'keto'], 'meal', meals)], ['chili', 'pasta']);
  assertEqual([...ruleFilterHiddenIds(['keto', 'low-carb'], 'meal', meals)], ['chili', 'pasta'], 'in either order');
  const categoriesOf = (meal) => (meal.id === 'omelette' ? ['Eggs'] : ['Sugar & sweeteners']);
  const estimates = meals.map(meal => ({ ...meal, isEstimate: true }));
  assertEqual([...ruleFilterHiddenIds(['low-carb'], 'meal', estimates, { categoriesOf })], ['chili', 'pasta'],
    'categoriesOf reaches the Low-carb rule');
});

// ------------------------------------------------------------------- diets

const DIET_PANTRY = new Map([
  ['egg-whole', { id: 'egg-whole', category: 'Eggs', contains: ['eggs'] }],
  ['chicken', { id: 'chicken', category: 'Poultry', contains: ['meat'] }],
  ['onion', { id: 'onion', category: 'Other vegetables', contains: [] }],
  ['garlic-infused-oil', { id: 'garlic-infused-oil', category: 'Oils', contains: [] }],
  ['carrot', { id: 'carrot', category: 'Starchy vegetables', contains: [] }],
  ['white-pasta', { id: 'white-pasta', category: 'Refined grains', contains: ['gluten'] }],
  ['rice-noodles', { id: 'rice-noodles', category: 'Refined grains', contains: [] }],
  ['soy-sauce', { id: 'soy-sauce', category: 'Sauces', contains: ['gluten', 'soy'] }],
  ['peanut-butter', { id: 'peanut-butter', category: 'Nut butters', contains: ['peanut'] }],
  ['vital-wheat-gluten', { id: 'vital-wheat-gluten', category: 'Meat alternatives', contains: ['gluten'] }],
  ['all-purpose-flour', { id: 'all-purpose-flour', category: 'Flours', contains: ['gluten'] }],
  ['tapioca-flour', { id: 'tapioca-flour', category: 'Flours', contains: [] }],
  ['almond-flour', { id: 'almond-flour', category: 'Nut & seed flours', contains: ['tree_nut'] }],
  ['ghee', { id: 'ghee', category: 'Cream & butter', contains: ['dairy'] }],
  ['olive-oil', { id: 'olive-oil', category: 'Oils', contains: [] }],
]);

/* A gram recipe as aggregateMeals builds it: 30 g protein in a 300 g serving. */
function recipe(...ids) {
  return {
    kind: 'exact', isEstimate: false, category: 'Meal', serving_grams: 300,
    carbs: 1, fiber: 0, protein: 10, calories: 150,
    examples: ['Poultry'], example_ingredients: ids,
  };
}
const dietsOf = (meal) => computeDiets(meal, { ingredientById: DIET_PANTRY });

test('Low FODMAP is judged by ingredient: onion, garlic and wheat rule it out', () => {
  assert(dietsOf(recipe('chicken', 'carrot', 'garlic-infused-oil', 'rice-noodles')).includes('lowfodmap'),
    'chicken, carrot, garlic oil and rice noodles are low FODMAP');
  assert(!dietsOf(recipe('chicken', 'carrot', 'onion')).includes('lowfodmap'), 'onion');
  assert(!dietsOf(recipe('chicken', 'white-pasta')).includes('lowfodmap'), 'wheat pasta');
  assert(!dietsOf(recipe('chicken', 'soy-sauce')).includes('lowfodmap'), 'a wheat-based sauce');
  const estimate = { isEstimate: true, category: 'Meal', serving_grams: 300, carbs: 1, fiber: 0, protein: 10,
    examples: ['Poultry', 'Leafy greens'], example_ingredients: [] };
  assert(!dietsOf(estimate).includes('lowfodmap'), 'an estimate cannot be judged, so it gets no badge');
  assert(!computeDiets(recipe('chicken', 'carrot')).includes('lowfodmap'), 'nor a recipe without the ingredient table');
  const draft = { ...estimate, examplesAreIngredients: true, example_ingredients: ['chicken', 'carrot'] };
  assert(dietsOf(draft).includes('lowfodmap'), 'an ingredient remix lists every ingredient, so it is judged');
  assert(/by ingredient/i.test(dietModule.describeDiet(DIETS.lowfodmap)) && /garlic/.test(dietModule.describeDiet(DIETS.lowfodmap)),
    'the hover text says how it is judged');
});

test('Paleo and Whole30 leave out gluten, soy, peanut and wheat flour, but not cassava flour or ghee', () => {
  for (const diet of ['paleo', 'whole30']) {
    assert(dietsOf(recipe('chicken', 'olive-oil')).includes(diet), `${diet}: chicken in olive oil`);
    assert(!dietsOf(recipe('chicken', 'soy-sauce')).includes(diet), `${diet}: soy sauce`);
    assert(!dietsOf(recipe('chicken', 'peanut-butter')).includes(diet), `${diet}: peanut butter`);
    assert(!dietsOf(recipe('vital-wheat-gluten', 'egg-whole')).includes(diet), `${diet}: vital wheat gluten`);
    assert(!dietsOf(recipe('all-purpose-flour', 'egg-whole')).includes(diet), `${diet}: wheat flour`);
    assert(dietsOf(recipe('tapioca-flour', 'egg-whole')).includes(diet), `${diet}: cassava flour is allowed`);
    assert(dietsOf(recipe('almond-flour', 'egg-whole', 'ghee')).includes(diet), `${diet}: almond flour and ghee`);
    const estimate = { isEstimate: true, category: 'Meal', serving_grams: 300, carbs: 1, fiber: 0, protein: 10,
      examples: ['Poultry', 'Flours'], example_ingredients: [] };
    assert(!dietsOf(estimate).includes(diet), `${diet}: an estimate that lists Flours`);
    assert(!dietsOf({ ...estimate, examples: ['Poultry'], example_ingredients: ['soy-sauce'] }).includes(diet),
      `${diet}: an estimate that names soy sauce as an example`);
    assert(/gluten, soy, peanut/.test(dietModule.describeDiet(DIETS[diet])), `${diet}: the hover text names the ingredient rule`);
  }
});

test('High protein is judged per serving, the same as the high-protein tag', () => {
  const meal = (protein, servingGrams) => ({
    isEstimate: false, kind: 'exact', category: 'Meal', protein, calories: 150, carbs: 1, fiber: 0,
    serving_grams: servingGrams, examples: [], example_ingredients: [],
  });
  assert(dietsOf(meal(15, 400)).includes('high_protein'), '60 g protein in a 400 g dinner');
  assert(!dietsOf(meal(15, 100)).includes('high_protein'), '15 g in a 100 g serving is under 25 g');
  assert(!dietsOf(meal(5, 300)).includes('high_protein'), 'a 5 g per 100 g meal (15 g a serving)');
  assert(!dietsOf(meal(1.7, 300)).includes('high_protein'), 'a 5 g protein meal');
  for (const [protein, grams] of [[15, 400], [15, 100], [30, 100], [8, 200]]) {
    assertEqual(dietsOf(meal(protein, grams)).includes('high_protein'), NUTRIENT_TAG_RULES['high-protein'](meal(protein, grams)),
      `diet and tag agree at ${protein} g per 100 g, ${grams} g serving`);
  }
  assert(/serving/.test(dietModule.describeDiet(DIETS.high_protein)), 'the hover text speaks of a serving');
});

test('nutrient tags say what a serving gives; per 100 g only without a serving', () => {
  const rules = NUTRIENT_TAG_RULES;
  const crackers = { category: 'Baked snacks & pastries', protein: 10, calories: 450, serving_grams: 30 };
  assert(!rules['high-protein'](crackers), '3 g protein in a serving of crackers');
  assert(rules['high-protein']({ category: 'Poultry', protein: 31, calories: 165, serving_grams: 85 }), 'chicken breast');
  assert(!rules['iron-rich']({ category: 'Dried herbs', iron: 124, serving_grams: 0.5 }), 'a pinch of dried thyme');
  assert(rules['iron-rich']({ category: 'Organ meats', iron: 6.2, serving_grams: 85 }), 'beef liver');
  assert(rules['high-fiber']({ category: 'Fatty fruits', fiber: 6.7, serving_grams: 200 }), 'an avocado');
  assert(!rules['high-fiber']({ category: 'Seeds', fiber: 34, serving_grams: 10 }), 'a spoon of chia');
  assert(rules['high-sodium']({ category: 'Sauces', sodium: 5500, serving_grams: 16 }), 'a spoon of soy sauce');
  assert(!rules['high-sodium']({ category: 'Aged cheese', sodium: 620, serving_grams: 28 }), 'a slice of cheese');
  const dinner = { category: 'Meal', protein: 15, iron: 1, fiber: 1, sodium: 150, serving_grams: 400 };
  assert(rules['high-protein'](dinner), 'a 60 g protein dinner');
  assert(!rules['high-protein']({ ...dinner, protein: 5 }), 'a meal with 20 g a serving is under the meal line');
  assert(rules['high-protein']({ protein: 25, calories: 200 }), 'no serving: 25 g per 100 g');
  assert(!rules['high-protein']({ protein: 10, calories: 450 }), 'no serving: 10 g per 100 g of a dense food');
  assert(rules['low-cal']({ calories: 80, serving_grams: 400 }), 'low-cal stays per 100 g');
  for (const key of Object.keys(schemaModule.NUTRIENT_TAG_SERVING_LIMITS)) {
    assert(schemaModule.nutrientTagRuleText(key).includes(String(schemaModule.NUTRIENT_TAG_SERVING_LIMITS[key].food)), `${key} has a rule text`);
  }
});

test('the High protein diet needs protein: a 5 g protein meal is not high protein', () => {
  const estimate = { isEstimate: true, category: 'Meal', carbs: 2, fiber: 1, protein: 2, calories: 60, serving_grams: 250,
    examples: ['Poultry', 'Leafy greens'] };
  assert(!computeDiets(estimate).includes('high_protein'), '5 g protein a serving');
  assert(computeDiets({ ...estimate, protein: 20 }).includes('high_protein'), '50 g protein a serving');
});
