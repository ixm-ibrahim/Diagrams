import { test, assert, assertEqual, loadData } from '../lib/harness.js';
import {
  SOFT_RESTRICTED_INGREDIENT_IDS, MEAL_OCCASION_TAGS,
  mealIngredientIds, mealRestrictionStatus, mealTags, mealFoodGroups, mealSourceKey, isCorpusMealId,
} from '../../src/core/meal-rules.js';
import { excludedTagsFor, isRestricted } from '../../src/core/restrictions.js';
import { deriveNutrients } from '../../src/data/schema.js';

/* A small hand-made pantry, so the rule is tested on its own terms and not on
 * whatever the data files hold today. */
const PANTRY = [
  { id: 'bacon', name: 'Bacon', category: 'Processed meat', contains: ['meat', 'pork'], tags: ['cured', 'smoked', 'breakfast'] },
  { id: 'beef', name: 'Beef', category: 'Red meat', contains: ['meat'], tags: [] },
  { id: 'egg', name: 'Egg', category: 'Eggs', contains: ['eggs'], tags: ['breakfast'] },
  { id: 'flour', name: 'Flour', category: 'Flours', contains: ['gluten'], tags: [] },
  { id: 'rice', name: 'Rice', category: 'Refined grains', contains: [], tags: [] },
  { id: 'wine', name: 'Red wine', category: 'Alcoholic beverages', contains: ['alcohol'], tags: ['fermented'] },
  { id: 'beer', name: 'Beer', category: 'Alcoholic beverages', contains: ['alcohol', 'gluten'], tags: ['fermented'] },
  { id: 'vanilla-extract', name: 'Vanilla extract', category: 'Extracts & essences', contains: ['alcohol'], tags: ['dessert'] },
  { id: 'almond-extract', name: 'Almond extract', category: 'Extracts & essences', contains: ['alcohol', 'tree_nut'], tags: [] },
  { id: 'vanilla-bean', name: 'Vanilla bean', category: 'Extracts & essences', contains: [], tags: ['dessert'] },
  { id: 'kimchi', name: 'Kimchi', category: 'Pickled vegetables', contains: [], tags: ['fermented', 'condiment'] },
  { id: 'sugar', name: 'Sugar', category: 'Sugar & sweeteners', contains: [], tags: [] },
];
const ingredientById = new Map(PANTRY.map(i => [i.id, i]));
const ingredientsByCategory = new Map();
for (const i of PANTRY) {
  if (!ingredientsByCategory.has(i.category)) ingredientsByCategory.set(i.category, []);
  ingredientsByCategory.get(i.category).push(i);
}
const HALAL = excludedTagsFor(['halal']);
const lookups = { ingredientById, ingredientsByCategory };
const status = (raw, agg, excludedTags) => mealRestrictionStatus(raw, agg, { excludedTags, ...lookups });

/* The aggregate a category-shaped record turns into, as far as these rules read it. */
const estimate = (raw) => ({
  id: raw.id, name: raw.name, category: 'Meal', isEstimate: true,
  examples: raw.ingredient_categories.slice(),
  example_ingredients: (raw.example_ingredients || []).slice(),
  tags: (raw.tags || []).slice(),
  ...(raw.contains ? { contains: raw.contains.slice() } : {}),
});

test('mealIngredientIds: a gram recipe lists its own ingredients', () => {
  const raw = { id: 'omelette', ingredients: [{ ingredientId: 'egg', grams: 150 }, { ingredientId: 'bacon', grams: 30 }] };
  assertEqual(mealIngredientIds(raw, null), ['egg', 'bacon']);
  const agg = { kind: 'exact', ingredients: raw.ingredients, example_ingredients: ['egg', 'bacon'] };
  assertEqual(mealIngredientIds(raw, agg), ['egg', 'bacon']);
});

test('mealIngredientIds: an estimate lists its example ingredients, without repeats', () => {
  const raw = { id: 'bowl', ingredient_categories: ['Red meat', 'Refined grains'], example_ingredients: ['beef', 'rice', 'beef'] };
  assertEqual(mealIngredientIds(raw, null), ['beef', 'rice']);
  assertEqual(mealIngredientIds(raw, estimate(raw)), ['beef', 'rice']);
});

test('mealIngredientIds: an empty gram list falls through to the examples', () => {
  // A saved category remix carries `ingredients: []` after a reload.
  const raw = { id: 'remix', ingredient_categories: ['Eggs'], ingredients: [], example_ingredients: ['egg'] };
  assertEqual(mealIngredientIds(raw, null), ['egg']);
});

test('mealIngredientIds: a remix draft is read from the draft, not from the recipe it started as', () => {
  const raw = { id: 'omelette', ingredients: [{ ingredientId: 'egg', grams: 150 }, { ingredientId: 'bacon', grams: 30 }] };
  const draft = { kind: 'exact', examplesAreIngredients: true, ingredients: raw.ingredients, example_ingredients: ['egg', 'beef'] };
  assertEqual(mealIngredientIds(raw, draft), ['egg', 'beef']);
});

test('mealIngredientIds tolerates missing input', () => {
  assertEqual(mealIngredientIds(null, null), []);
  assertEqual(mealIngredientIds({}, {}), []);
});

test('no active restriction hides nothing', () => {
  const raw = { id: 'blt', ingredient_categories: ['Processed meat'], example_ingredients: ['bacon'], contains: ['pork'] };
  for (const tags of [null, undefined, new Set()]) {
    assertEqual(status(raw, estimate(raw), tags), { hidden: false, reasons: [], soft: [] });
  }
});

test('a meal marked as containing an excluded tag is hidden', () => {
  const raw = { id: 'carnitas', ingredient_categories: ['Red meat'], example_ingredients: ['beef'], contains: ['pork'] };
  const result = status(raw, estimate(raw), HALAL);
  assert(result.hidden, 'hidden');
  assert(result.reasons.some(r => /pork/.test(r)), `a reason names pork (got ${JSON.stringify(result.reasons)})`);
});

test('a meal that lists a restricted ingredient is hidden, and the reason names it', () => {
  const raw = { id: 'cobb', ingredient_categories: ['Processed meat', 'Eggs'], example_ingredients: ['bacon', 'egg'] };
  const result = status(raw, estimate(raw), HALAL);
  assert(result.hidden, 'hidden');
  assert(result.reasons.some(r => r.includes('Bacon') && r.includes('pork')),
    `a reason names Bacon and pork (got ${JSON.stringify(result.reasons)})`);
  assertEqual(result.soft, []);
});

test('a slot that can be filled with an allowed food does not hide the meal', () => {
  // Red meat holds pork and beef; the dish itself lists beef.
  const pork = { id: 'pork-chop', name: 'Pork chop', category: 'Red meat', contains: ['meat', 'pork'] };
  const byCategory = new Map(ingredientsByCategory);
  byCategory.set('Red meat', [...byCategory.get('Red meat'), pork]);
  const raw = { id: 'steak', ingredient_categories: ['Red meat'], example_ingredients: ['beef'] };
  const result = mealRestrictionStatus(raw, estimate(raw), { excludedTags: HALAL, ingredientById, ingredientsByCategory: byCategory });
  assertEqual(result, { hidden: false, reasons: [], soft: [] });
});

test('a category restricted in full hides the meal', () => {
  const raw = { id: 'spritz', ingredient_categories: ['Alcoholic beverages', 'Sugar & sweeteners'], example_ingredients: ['sugar'] };
  const result = status(raw, estimate(raw), HALAL);
  assert(result.hidden, 'hidden');
  assert(result.reasons.some(r => r.includes('Alcoholic beverages')),
    `a reason names the category (got ${JSON.stringify(result.reasons)})`);
});

test('a flavouring extract alone does not hide a meal and is reported as soft', () => {
  const raw = { id: 'cake', ingredient_categories: ['Flours', 'Extracts & essences'], example_ingredients: ['flour', 'vanilla-extract'] };
  const result = status(raw, estimate(raw), HALAL);
  assertEqual(result.hidden, false);
  assertEqual(result.reasons, []);
  assertEqual(result.soft, [{ ingredientId: 'vanilla-extract', tags: ['alcohol'] }]);
});

test('an extract is excused for alcohol only, never for an allergen', () => {
  const raw = { id: 'biscotti', ingredient_categories: ['Flours', 'Extracts & essences'], example_ingredients: ['flour', 'almond-extract'] };
  const halal = status(raw, estimate(raw), HALAL);
  assertEqual(halal.hidden, false, 'Halal alone keeps it');
  assertEqual(halal.soft.map(s => s.ingredientId), ['almond-extract']);

  const nutFree = status(raw, estimate(raw), excludedTagsFor(['tree_nut_free']));
  assert(nutFree.hidden, 'a tree-nut allergy hides it');
  assert(nutFree.reasons.some(r => r.includes('Almond extract') && r.includes('tree nut')),
    `the reason names the extract and the allergen (got ${JSON.stringify(nutFree.reasons)})`);
  assertEqual(nutFree.soft, []);

  const both = status(raw, estimate(raw), excludedTagsFor(['halal', 'tree_nut_free']));
  assert(both.hidden, 'both together hide it');
  assertEqual(both.soft, []);
});

test('a category of nothing but extracts is not "restricted in full"', () => {
  const byCategory = new Map(ingredientsByCategory);
  byCategory.set('Extracts & essences', [ingredientById.get('vanilla-extract'), ingredientById.get('almond-extract')]);
  const raw = { id: 'custard', ingredient_categories: ['Eggs', 'Extracts & essences'], example_ingredients: ['egg', 'vanilla-extract'] };
  const result = mealRestrictionStatus(raw, estimate(raw), { excludedTags: HALAL, ingredientById, ingredientsByCategory: byCategory });
  assertEqual(result.hidden, false);
  assertEqual(result.soft.map(s => s.ingredientId), ['vanilla-extract']);
});

test('gram recipes and user-built meals are judged by the ingredients they hold', () => {
  const recipe = {
    id: 'fried-rice', ingredients: [{ ingredientId: 'rice', grams: 200 }, { ingredientId: 'bacon', grams: 40 }],
    ingredient_categories: ['Refined grains', 'Processed meat'], example_ingredients: ['rice', 'bacon'],
  };
  const recipeAgg = {
    id: 'fried-rice', kind: 'exact', isEstimate: false, examples: ['Rice', 'Bacon'],
    example_ingredients: ['rice', 'bacon'], ingredients: recipe.ingredients,
  };
  assert(status(recipe, recipeAgg, HALAL).hidden, 'a shipped gram recipe with bacon');

  const userMeal = { id: 'user-1', name: 'Mine', ingredients: [{ ingredientId: 'egg', grams: 100 }, { ingredientId: 'beef', grams: 100 }] };
  const userAgg = { id: 'user-1', kind: 'ingredient', isUserMade: true, examples: ['Egg', 'Beef'], example_ingredients: ['egg', 'beef'] };
  assertEqual(status(userMeal, userAgg, HALAL).hidden, false, 'a user meal of egg and beef');
  assert(status(userMeal, userAgg, excludedTagsFor(['egg_free'])).hidden, 'the same meal under an egg allergy');
});

test('a remix draft that drops the restricted ingredient is no longer hidden for listing it', () => {
  const raw = { id: 'cobb', ingredient_categories: ['Processed meat', 'Eggs'], example_ingredients: ['bacon', 'egg'] };
  const draft = { ...estimate(raw), examplesAreIngredients: true, examples: ['Egg', 'Beef'], example_ingredients: ['egg', 'beef'] };
  assertEqual(status(raw, draft, HALAL).hidden, false);
});

test('ids the dataset no longer has are ignored', () => {
  const raw = { id: 'ghost', ingredient_categories: ['Eggs'], example_ingredients: ['egg', 'no-such-food'] };
  assertEqual(status(raw, estimate(raw), HALAL), { hidden: false, reasons: [], soft: [] });
});

test('mealRestrictionStatus works from the raw record alone', () => {
  const raw = { id: 'cobb', ingredient_categories: ['Processed meat', 'Eggs'], example_ingredients: ['bacon', 'egg'] };
  assert(status(raw, null, HALAL).hidden, 'no aggregate needed');
  assertEqual(status(null, null, HALAL), { hidden: false, reasons: [], soft: [] });
});

test('mealTags: occasion tags come from the meal only', () => {
  // Bacon and egg are both "breakfast" foods; the dish is tagged dinner.
  const raw = { id: 'carbonara', ingredient_categories: ['Processed meat', 'Eggs'], example_ingredients: ['bacon', 'egg'], tags: ['dinner'] };
  const tags = mealTags(estimate(raw), ingredientById);
  assert(tags.includes('dinner'), 'its own tag');
  assert(!tags.includes('breakfast'), 'not lifted from an ingredient');
  for (const tag of MEAL_OCCASION_TAGS) {
    assertEqual(tags.includes(tag), tag === 'dinner', tag);
  }
});

test('mealTags: preparation tags come from the ingredients the meal lists', () => {
  const raw = { id: 'kimchi-rice', ingredient_categories: ['Pickled vegetables', 'Refined grains', 'Processed meat'], example_ingredients: ['kimchi', 'rice'], tags: ['lunch'] };
  const tags = mealTags(estimate(raw), ingredientById);
  assert(tags.includes('fermented') && tags.includes('condiment'), 'from kimchi, which it lists');
  // Processed meat holds bacon (cured, smoked), but the dish does not list bacon.
  assert(!tags.includes('cured') && !tags.includes('smoked'), 'not from a category it merely references');
});

test('mealTags: nutrient tags follow the meal numbers, not stored tags', () => {
  const agg = {
    id: 'lean', category: 'Meal', calories: 80, protein: 12, fiber: 1, sodium: 100, iron: 0.5,
    examples: [], example_ingredients: [], tags: ['high-fiber', 'high-sodium', 'lunch'],
  };
  const tags = mealTags(agg, ingredientById);
  assert(tags.includes('low-cal'), '80 kcal per 100 g is low-cal');
  assert(tags.includes('high-protein'), '12 g protein at 80 kcal is over 40% of energy');
  assert(!tags.includes('high-fiber') && !tags.includes('high-sodium'), 'stale stored nutrient tags are dropped');
  assert(tags.includes('lunch'), 'identity tags are kept');
  assertEqual(mealTags(null, ingredientById), []);
});

test('mealFoodGroups: a meal defined by its ingredients has exactly their food groups', () => {
  // "Cream & butter" holds dairy and rendered fats alike.
  const pantry = [
    { id: 'tallow', name: 'Beef tallow', category: 'Cream & butter', food_group: 'Fats & oils' },
    { id: 'cream', name: 'Heavy cream', category: 'Cream & butter', food_group: 'Dairy' },
    { id: 'steak', name: 'Steak', category: 'Red meat', food_group: 'Protein (animal)' },
  ];
  const byId = new Map(pantry.map(f => [f.id, f]));
  const foodGroupsByCategory = new Map([
    ['Cream & butter', new Set(['Dairy', 'Fats & oils'])],
    ['Red meat', new Set(['Protein (animal)'])],
  ]);
  const options = { ingredientById: byId, foodGroupsByCategory };
  const sorted = (set) => [...set].sort();

  const userMeal = { kind: 'ingredient', examplesAreIngredients: true, examples: ['Steak', 'Beef tallow'], example_ingredients: ['steak', 'tallow'] };
  assertEqual(sorted(mealFoodGroups(userMeal, options)), ['Fats & oils', 'Protein (animal)'], 'a user-built meal');

  // A shipped recipe keeps a category list in `examples`; its ingredients still decide.
  const recipe = {
    kind: 'exact', examplesAreIngredients: false, examples: ['Red meat', 'Cream & butter'],
    example_ingredients: ['steak', 'tallow'], ingredients: [{ ingredientId: 'steak', grams: 200 }, { ingredientId: 'tallow', grams: 10 }],
  };
  assertEqual(sorted(mealFoodGroups(recipe, options)), ['Fats & oils', 'Protein (animal)'], 'a gram recipe');

  const draft = { examplesAreIngredients: true, examples: ['Steak', 'Heavy cream'], example_ingredients: ['steak', 'cream'] };
  assertEqual(sorted(mealFoodGroups(draft, options)), ['Dairy', 'Protein (animal)'], 'an ingredient-mode draft');
});

test('mealFoodGroups: an estimate takes every group its categories hold', () => {
  const byId = new Map([['tallow', { id: 'tallow', category: 'Cream & butter', food_group: 'Fats & oils' }]]);
  const foodGroupsByCategory = new Map([
    ['Cream & butter', new Set(['Dairy', 'Fats & oils'])],
    ['Red meat', new Set(['Protein (animal)'])],
  ]);
  const estimateAgg = { isEstimate: true, examples: ['Red meat', 'Cream & butter', 'No such category'], example_ingredients: ['tallow'] };
  assertEqual([...mealFoodGroups(estimateAgg, { ingredientById: byId, foodGroupsByCategory })].sort(),
    ['Dairy', 'Fats & oils', 'Protein (animal)']);
  // A meal whose ingredient ids are all gone still answers from its categories.
  const orphan = { kind: 'ingredient', examplesAreIngredients: true, examples: ['Gone'], example_ingredients: ['gone'] };
  assertEqual([...mealFoodGroups(orphan, { ingredientById: byId, foodGroupsByCategory })], []);
  assertEqual([...mealFoodGroups(null, { ingredientById: byId, foodGroupsByCategory })], []);
  assertEqual([...mealFoodGroups(estimateAgg)], [], 'no lookups, no groups');
});

/* ---- against the shipped data ---- */

let cache = null;
async function shipped() {
  if (!cache) {
    const [ingredients, meals] = await Promise.all([
      loadData('src/data/ingredients.json'),
      loadData('src/data/meals.json'),
    ]);
    ingredients.forEach(deriveNutrients);
    const byId = new Map(ingredients.map(i => [i.id, i]));
    const byCategory = new Map();
    for (const i of ingredients) {
      if (!byCategory.has(i.category)) byCategory.set(i.category, []);
      byCategory.get(i.category).push(i);
    }
    cache = { ingredients, meals, byId, byCategory };
  }
  return cache;
}

test('mealSourceKey: every record and aggregate answers to one of the four source switches', () => {
  assertEqual(mealSourceKey({ id: 'a', source: 'curated' }), 'curated');
  assertEqual(mealSourceKey({ id: 'a' }), 'curated', 'a shipped record that names no source is hand-written');
  assertEqual(mealSourceKey({ id: 'a', source: 'cookbook' }), 'cookbook');
  assertEqual(mealSourceKey({ id: 'a', source: 'corpus' }), 'corpus');
  assertEqual(mealSourceKey({ id: 'a', source: 'corpus-titled' }), 'corpus', 'both corpus files share one switch');
  assertEqual(mealSourceKey({ id: 'a', source: 'user', isUserMade: true }), 'mine', 'the aggregate of a user meal');
  assertEqual(mealSourceKey({ id: 'a', isUserMade: true }), 'mine');
  // A copied cookbook recipe is the user's own from then on, whatever it was copied from.
  assertEqual(mealSourceKey({ id: 'a', source: 'cookbook', isUserMade: true }), 'mine');
  assertEqual(mealSourceKey(null), 'curated');
});

test('mealSourceKey: the shipped files only hold sources the switches know', async () => {
  const files = ['src/data/meals.json', 'src/data/cookbook-meals.json',
    'src/data/compositional-meals.json', 'src/data/corpus-titled-meals.json'];
  const known = new Set(['curated', 'cookbook', 'corpus', 'corpus-titled']);
  for (const file of files) {
    const list = await loadData(file);
    assert(Array.isArray(list), `${file} is a list`);
    for (const meal of list) {
      assert(meal.source === undefined || known.has(meal.source), `${file}: ${meal.id} has the unknown source "${meal.source}"`);
    }
  }
});

test('isCorpusMealId tells a corpus pattern by its id, and the data files keep to the convention', async () => {
  assertEqual(isCorpusMealId('corpus-pancakes'), true);
  assertEqual(isCorpusMealId('corpus-titled-banana-bread'), true);
  for (const other of ['chicken-rice-bowl', 'kb-sandwich-loaf', 'meal-123', 'usercopy-corpus-x', '', null, undefined, 7]) {
    assertEqual(isCorpusMealId(other), false, `not a corpus id: ${JSON.stringify(other)}`);
  }
  for (const file of ['src/data/compositional-meals.json', 'src/data/corpus-titled-meals.json']) {
    for (const meal of await loadData(file)) {
      assert(isCorpusMealId(meal.id), `${file}: ${meal.id} is recognised as a corpus pattern`);
    }
  }
  for (const file of ['src/data/meals.json', 'src/data/cookbook-meals.json']) {
    for (const meal of await loadData(file)) {
      assert(!isCorpusMealId(meal.id), `${file}: ${meal.id} is not taken for a corpus pattern`);
    }
  }
});

test('every soft id is a real ingredient that carries the alcohol tag', async () => {
  const { byId } = await shipped();
  assert(SOFT_RESTRICTED_INGREDIENT_IDS.size > 0, 'the set is not empty');
  for (const id of SOFT_RESTRICTED_INGREDIENT_IDS) {
    const ingredient = byId.get(id);
    assert(ingredient, `${id} exists in ingredients.json`);
    assert((ingredient.contains || []).includes('alcohol'), `${id} is tagged alcohol`);
  }
});

test('Halal on the hand-written meals: nothing left lists pork or alcohol, extracts aside', async () => {
  const { meals, byId, byCategory } = await shipped();
  const excludedTags = excludedTagsFor(['halal']);
  const options = { excludedTags, ingredientById: byId, ingredientsByCategory: byCategory };
  let hidden = 0;
  let keptWithExtract = 0;
  for (const meal of meals) {
    const result = mealRestrictionStatus(meal, null, options);
    if (result.hidden) {
      hidden++;
      assert(result.reasons.length > 0, `${meal.id} is hidden with a reason`);
      continue;
    }
    if (result.soft.length > 0) keptWithExtract++;
    for (const id of mealIngredientIds(meal, null)) {
      const ingredient = byId.get(id);
      if (!ingredient || !isRestricted(ingredient, excludedTags)) continue;
      assert(SOFT_RESTRICTED_INGREDIENT_IDS.has(id), `${meal.id} is shown but lists ${id}`);
    }
    for (const tag of meal.contains || []) {
      assert(!excludedTags.has(tag), `${meal.id} is shown but is marked ${tag}`);
    }
  }
  assert(hidden > 0, 'some meals are hidden');
  assert(hidden < meals.length, 'some meals remain');
  assert(keptWithExtract > 0, 'a meal whose only restricted ingredient is an extract stays visible');
});

test('Gluten-free on the hand-written meals hides every meal that lists a gluten ingredient', async () => {
  const { meals, byId, byCategory } = await shipped();
  const excludedTags = excludedTagsFor(['gluten_free']);
  const options = { excludedTags, ingredientById: byId, ingredientsByCategory: byCategory };
  const fullyRestricted = new Set();
  for (const [category, members] of byCategory) {
    if (members.every(member => isRestricted(member, excludedTags))) fullyRestricted.add(category);
  }
  let listing = 0;
  for (const meal of meals) {
    const listsGluten = mealIngredientIds(meal, null)
      .some(id => byId.has(id) && isRestricted(byId.get(id), excludedTags));
    if (listsGluten) listing++;
    const expected = listsGluten
      || (meal.contains || []).includes('gluten')
      || (meal.ingredient_categories || []).some(name => fullyRestricted.has(name));
    assertEqual(mealRestrictionStatus(meal, null, options).hidden, expected, meal.id);
  }
  assert(listing > 0, 'some meals list a gluten ingredient');
});
