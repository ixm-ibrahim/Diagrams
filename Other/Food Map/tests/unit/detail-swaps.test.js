import { test, assert, assertEqual, loadData } from '../lib/harness.js';
import {
  SWAPS_BY_INGREDIENT, SWAPS_BY_CATEGORY, swapCandidateIds, resolveSwaps,
} from '../../src/data/swaps.js';
import * as swapModule from '../../src/data/swaps.js';
import { netCarbsPer100g, ketoTier } from '../../src/core/keto.js';
import { deriveNutrients } from '../../src/data/schema.js';
import { aggregateMeals } from '../../src/core/aggregations.js';

let cache = null;
async function liveIngredients() {
  if (!cache) {
    const list = await loadData('src/data/ingredients.json');
    list.forEach(deriveNutrients);
    cache = { list, byId: new Map(list.map(i => [i.id, i])) };
  }
  return cache;
}

function food(id, category, carbs, fiber = 0) {
  return deriveNutrients({ id, name: id, category, carbs, fiber, serving_grams: 100 });
}

test('swap tables are well formed', () => {
  const tables = [['ingredient', SWAPS_BY_INGREDIENT], ['category', SWAPS_BY_CATEGORY]];
  for (const [kind, table] of tables) {
    const keys = Object.keys(table);
    assert(keys.length > 0, `the ${kind} table has entries`);
    for (const key of keys) {
      const ids = table[key];
      assert(Array.isArray(ids) && ids.length > 0, `${kind} "${key}" lists at least one substitute`);
      assert(ids.every(id => typeof id === 'string' && id.length > 0), `${kind} "${key}" lists ids`);
      assertEqual(new Set(ids).size, ids.length, `${kind} "${key}" repeats no id`);
      assert(!ids.includes(key), `${kind} "${key}" does not suggest itself`);
    }
  }
});

test('the tables cover the staples a carb budget asks about', () => {
  for (const id of ['white-rice', 'spaghetti', 'potato-russet', 'bread-crumbs']) {
    assert(swapCandidateIds({ id, category: 'x' }).length > 0, `${id} has substitutes`);
  }
  for (const category of ['Flours', 'Sugar & sweeteners', 'Milk']) {
    assert(swapCandidateIds({ id: 'anything', category }).length > 0, `${category} has substitutes`);
  }
});

test('bread-crumb substitutes are pork-free in the live data', async () => {
  const { byId } = await liveIngredients();
  for (const sourceId of ['bread-crumbs', 'panko']) {
    for (const id of SWAPS_BY_INGREDIENT[sourceId] || []) {
      const candidate = byId.get(id);
      if (!candidate) continue; // not in the data (yet): never shown
      assert(!(candidate.contains || []).includes('pork'), `${id} (for ${sourceId}) is not pork`);
    }
  }
});

test('swapCandidateIds: own entry first, then the category, never itself, no repeats', () => {
  assertEqual(swapCandidateIds(null), []);
  assertEqual(swapCandidateIds({ id: 'no-such-food', category: 'No such category' }), []);

  const own = swapCandidateIds({ id: 'white-rice', category: 'Refined grains' });
  assertEqual(own, [...SWAPS_BY_INGREDIENT['white-rice']]);

  const both = swapCandidateIds({ id: 'bread-crumbs', category: 'Flours' });
  const expected = [...new Set([...SWAPS_BY_INGREDIENT['bread-crumbs'], ...SWAPS_BY_CATEGORY['Flours']])];
  assertEqual(both, expected, 'ingredient entry comes first, the category adds what is new');

  const self = swapCandidateIds({ id: 'almond-flour', category: 'Flours' });
  assert(!self.includes('almond-flour'), 'a food in a listed category is not offered as its own substitute');

  // Names inherited from Object.prototype are not table entries.
  assertEqual(swapCandidateIds({ id: 'constructor', category: 'toString' }), []);
});

test('resolveSwaps skips unknown ids and keeps table order', () => {
  const rice = food('white-rice', 'Refined grains', 28, 0.4);
  const known = new Map([
    ['cauliflower', food('cauliflower', 'Cruciferous vegetables', 5, 2)],
    // konjac-rice deliberately absent
  ]);
  assertEqual(resolveSwaps(rice, known).map(f => f.id), ['cauliflower']);
  assertEqual(resolveSwaps(rice, new Map()), [], 'nothing resolves against an empty dataset');
  assertEqual(resolveSwaps(null, known), []);
  assertEqual(resolveSwaps(rice, null), []);
});

test('resolveSwaps with a net-carb measure keeps only strictly lower-carb foods', () => {
  const sugar = food('white-sugar', 'Sugar & sweeteners', 100);
  const byId = new Map([
    ['erythritol', food('erythritol', 'Sugar substitutes', 100)],   // as dense as sugar by this measure
    ['stevia', food('stevia', 'Sugar substitutes', 0)],
  ]);
  assertEqual(resolveSwaps(sugar, byId).map(f => f.id), ['erythritol', 'stevia'], 'no measure: every known id');
  assertEqual(resolveSwaps(sugar, byId, { netCarbs: netCarbsPer100g }).map(f => f.id), ['stevia']);
});

test('live data: the staples named in the table get a lower-carb suggestion', async () => {
  const { byId } = await liveIngredients();
  const checked = [];
  const empty = [];
  for (const id of Object.keys(SWAPS_BY_INGREDIENT)) {
    const item = byId.get(id);
    // A food or a substitute that is not in the data (yet) is skipped; an
    // entry with no substitute left is not judged.
    if (!item || !swapCandidateIds(item).some(candidate => byId.has(candidate))) continue;
    checked.push(id);
    const resolved = resolveSwaps(item, byId, { netCarbs: netCarbsPer100g });
    for (const swap of resolved) {
      assert(netCarbsPer100g(swap) < netCarbsPer100g(item), `${swap.id} is lower-carb than ${id}`);
      assert(swap.id !== id, `${id} is not its own substitute`);
    }
    if (resolved.length === 0) empty.push(id);
  }
  assert(checked.length > 0, 'the table names at least one food that is in the live data');
  assertEqual(empty, [], 'staples left without a lower-carb suggestion');
});

/* A category entry applies to every food in the category, the substitutes
 * themselves included (almond flour is a flour). Such a food may well have
 * nothing lower to offer, so only what IS offered is checked, plus that each
 * category helps at least one of its foods. */
test('live data: category suggestions are lower-carb, and every listed category offers some', async () => {
  const { list, byId } = await liveIngredients();
  const helped = new Set();
  for (const item of list) {
    if (!Object.prototype.hasOwnProperty.call(SWAPS_BY_CATEGORY, item.category)) continue;
    const resolved = resolveSwaps(item, byId, { netCarbs: netCarbsPer100g });
    for (const swap of resolved) {
      assert(netCarbsPer100g(swap) < netCarbsPer100g(item), `${swap.id} is lower-carb than ${item.id}`);
      assert(swap.id !== item.id, `${item.id} is not its own substitute`);
    }
    if (resolved.length > 0) helped.add(item.category);
  }
  const present = new Set(list.map(i => i.category));
  for (const name of Object.keys(SWAPS_BY_CATEGORY)) {
    if (!present.has(name)) continue; // a category the data does not have (yet)
    if (!SWAPS_BY_CATEGORY[name].some(id => byId.has(id))) continue;
    assert(helped.has(name), `"${name}" offers a substitute to at least one of its foods`);
  }
});

test('live data: a keto-friendly substitute is offered for the plainest staples', async () => {
  const { byId } = await liveIngredients();
  // Skipped where the data has neither the staple nor any of its substitutes.
  for (const id of ['white-rice', 'spaghetti', 'potato-russet']) {
    const item = byId.get(id);
    if (!item) continue;
    const resolved = resolveSwaps(item, byId, { netCarbs: netCarbsPer100g });
    if (resolved.length === 0) continue;
    assert(resolved.some(swap => ketoTier(swap) === 'friendly'),
      `${id}: at least one of ${resolved.map(s => s.id).join(', ')} is keto-friendly`);
  }
});

test('live data: the tables are not stale', async () => {
  const { list, byId } = await liveIngredients();
  const sources = Object.keys(SWAPS_BY_INGREDIENT);
  const knownSources = sources.filter(id => byId.has(id));
  assert(knownSources.length * 2 >= sources.length,
    `at least half of the listed foods exist (${knownSources.length} of ${sources.length})`);
  const categories = new Set(list.map(i => i.category));
  assert(Object.keys(SWAPS_BY_CATEGORY).some(name => categories.has(name)),
    'at least one listed category exists in the data');
  const targets = new Set([...Object.values(SWAPS_BY_INGREDIENT), ...Object.values(SWAPS_BY_CATEGORY)].flat());
  const knownTargets = [...targets].filter(id => byId.has(id));
  assert(knownTargets.length * 2 >= targets.size,
    `at least half of the suggested foods exist (${knownTargets.length} of ${targets.size})`);
});

// ---------------------------------------------------- recipes as swaps

let cookbookCache = null;
async function liveCookbook() {
  if (!cookbookCache) {
    const { list } = await liveIngredients();
    const records = await loadData('src/data/cookbook-meals.json');
    const meals = aggregateMeals(list, records);
    cookbookCache = { records, meals, byId: new Map(meals.map(m => [m.id, m])) };
  }
  return cookbookCache;
}

test('bread, wraps, buns and pizza dough point at cookbook recipes', async () => {
  const table = swapModule.MEAL_SWAPS_BY_INGREDIENT || {};
  for (const id of ['white-bread', 'whole-wheat-bread', 'white-tortilla', 'pita-white', 'naan', 'burger-bun', 'pizza-dough']) {
    assert(Array.isArray(table[id]) && table[id].length > 0, `${id} has recipes to make instead`);
  }
  const { byId } = await liveIngredients();
  const { byId: mealById } = await liveCookbook();
  for (const [id, mealIds] of Object.entries(table)) {
    assert(byId.has(id), `${id} is an ingredient in the data`);
    assertEqual(new Set(mealIds).size, mealIds.length, `${id} repeats no recipe`);
    for (const mealId of mealIds) assert(mealById.has(mealId), `${mealId} (for ${id}) is a cookbook recipe`);
  }
});

test('live data: every recipe offered is lower-carb than the bread it replaces, and none is pork', async () => {
  const { byId } = await liveIngredients();
  const { byId: mealById, records } = await liveCookbook();
  const recordById = new Map(records.map(r => [r.id, r]));
  const table = swapModule.MEAL_SWAPS_BY_INGREDIENT || {};
  const empty = [];
  for (const id of Object.keys(table)) {
    const bread = byId.get(id);
    const offered = swapModule.resolveMealSwaps(bread, mealById, { netCarbs: netCarbsPer100g });
    if (offered.length === 0) empty.push(id);
    for (const meal of offered) {
      assert(netCarbsPer100g(meal) < netCarbsPer100g(bread), `${meal.id} is lower-carb than ${id}`);
      const porky = (recordById.get(meal.id).ingredients || [])
        .filter(entry => ((byId.get(entry.ingredientId) || {}).contains || []).includes('pork'));
      assertEqual(porky.map(e => e.ingredientId), [], `${meal.id} (for ${id}) has no pork`);
    }
  }
  assertEqual(empty, [], 'breads left without a recipe');
  const white = swapModule.resolveMealSwaps(byId.get('white-bread'), mealById, { netCarbs: netCarbsPer100g });
  assertEqual(white[0] && white[0].id, 'kb-sandwich-loaf', 'white bread is first offered the sandwich loaf');
});

test('resolveMealSwaps skips recipes that are not loaded and ones that are not lower', () => {
  const bread = food('white-bread', 'Bread & rolls', 49, 2.7);
  const loaf = { id: 'kb-sandwich-loaf', name: 'Loaf', carbs: 12, fiber: 7, net_carbs: 5 };
  const rich = { id: 'kb-almond-sandwich-bread', name: 'Rich', carbs: 60, fiber: 0, net_carbs: 60 };
  const mealById = new Map([[loaf.id, loaf], [rich.id, rich]]);
  assertEqual(swapModule.resolveMealSwaps(bread, mealById).map(m => m.id), ['kb-sandwich-loaf', 'kb-almond-sandwich-bread']);
  assertEqual(swapModule.resolveMealSwaps(bread, mealById, { netCarbs: netCarbsPer100g }).map(m => m.id), ['kb-sandwich-loaf']);
  assertEqual(swapModule.resolveMealSwaps(bread, new Map()), []);
  assertEqual(swapModule.resolveMealSwaps(null, mealById), []);
  assertEqual(swapModule.resolveMealSwaps(food('egg', 'Eggs', 1), mealById), [], 'a food with no entry');
});
