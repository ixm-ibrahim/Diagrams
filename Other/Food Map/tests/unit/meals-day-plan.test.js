import { test, assert, assertEqual, assertClose, loadData } from '../lib/harness.js';
import {
  DAY_NUTRIENTS, DAY_TARGET_KEYS, DAY_SERVINGS_STEP, DAY_SERVINGS_MAX,
  dayTotals, dayEntries, addToDay, setDayServings, removeFromDay, clearDay,
  normalizeServings, stepServings, resolveDayTargets, setDayTarget,
  budgetStatus, splitPercents,
} from '../../src/core/day-plan.js';
import { aggregateUserMeal } from '../../src/core/aggregations.js';
import { KETO_DEFAULTS, netCarbsPerServing, perServing, energySplit } from '../../src/core/keto.js';
import { deriveNutrients, servingGramsFor } from '../../src/data/schema.js';

/* The app's observable, reduced to what the day-plan helpers use. */
function fakeState(initial = {}) {
  const data = { ...initial };
  const patches = [];
  return {
    get: (key) => (key === undefined ? data : data[key]),
    set: (patch) => { Object.assign(data, patch); patches.push(patch); },
    patches,
  };
}

let cache = null;
async function liveIngredients() {
  if (!cache) {
    cache = await loadData('src/data/ingredients.json');
    cache.forEach(deriveNutrients);
  }
  return cache;
}

const chicken = deriveNutrients({
  id: 'chicken', calories: 200, carbs: 10, fiber: 4, protein: 20, fat: 5, sodium: 100, serving_grams: 50,
});
const sweetener = deriveNutrients({
  id: 'sweetener', calories: 0, carbs: 100, fiber: 0, non_impact_carbs: 100, protein: 0, fat: 0, sodium: 0, serving_grams: 4,
});
const byId = new Map([[chicken.id, chicken], [sweetener.id, sweetener]]);
const resolveSynthetic = (entry) => (entry.refType === 'ingredient' ? byId.get(entry.refId) || null : null);

test('dayTotals: an empty or malformed plan adds up to nothing', () => {
  for (const plan of [null, undefined, {}, { entries: 'x' }, { entries: [null, 5, 'a'] }, 'nope']) {
    const day = dayTotals(plan, resolveSynthetic);
    assertEqual(day.entries, []);
    assertEqual(day.missing, 0);
    assertEqual(day.grams, 0);
    for (const nutrient of DAY_NUTRIENTS) assertEqual(day.totals[nutrient], 0, nutrient);
    assertEqual(day.totals.potassium, 0);
    assertEqual(day.micronutrients.magnesium, { mg: 0, known: 0, total: 0 });
  }
});

test('dayTotals: one serving is the item\'s serving_grams, and servings multiply it', () => {
  const day = dayTotals({ entries: [{ id: 'e1', refType: 'ingredient', refId: 'chicken', servings: 2 }] }, resolveSynthetic);
  const entry = day.entries[0];
  assertEqual(entry.missing, false);
  assertClose(entry.grams, 100, 1e-9, 'two 50 g servings');
  assertClose(day.grams, 100, 1e-9);
  assertClose(day.totals.calories, 200, 1e-9);
  assertClose(day.totals.carbs, 10, 1e-9);
  assertClose(day.totals.net_carbs, 6, 1e-9);
  assertClose(day.totals.protein, 20, 1e-9);
  assertClose(day.totals.fat, 5, 1e-9);
  assertClose(day.totals.fiber, 4, 1e-9);
  assertClose(day.totals.sodium, 100, 1e-9);
  assertEqual(entry.amounts, {
    calories: day.totals.calories, net_carbs: day.totals.net_carbs, carbs: day.totals.carbs,
    protein: day.totals.protein, fat: day.totals.fat, fiber: day.totals.fiber, sodium: day.totals.sodium,
  }, 'with one entry, its amounts are the totals');
  assert(entry.item === chicken, 'the resolved item is passed through');
});

test('dayTotals: net carbs use the item\'s derived value, so non-impact carbs do not count', () => {
  const day = dayTotals({ entries: [{ id: 'e1', refType: 'ingredient', refId: 'sweetener', servings: 5 }] }, resolveSynthetic);
  assertClose(day.totals.carbs, 20, 1e-9, '5 × 4 g of a 100 % carbohydrate sweetener');
  assertEqual(day.totals.net_carbs, 0);
});

test('dayTotals: the totals equal the sum of the entries, on live ingredients', async () => {
  const all = await liveIngredients();
  const live = new Map(all.map(i => [i.id, i]));
  // Spread the picks over the file so several food groups take part.
  const picks = [0, 1, 2, 3, 4, 5, 6, 7].map(k => all[Math.floor(k * (all.length - 1) / 7)]);
  const servings = [1, 0.25, 2, 1.5, 3, 0.5, 1.25, 4];
  const plan = { entries: picks.map((ingredient, i) => ({ id: `e${i}`, refType: 'ingredient', refId: ingredient.id, servings: servings[i] })) };
  const day = dayTotals(plan, entry => live.get(entry.refId) || null);

  assertEqual(day.missing, 0);
  assertEqual(day.entries.length, picks.length);
  const expected = { calories: 0, net_carbs: 0, carbs: 0, protein: 0, fat: 0, fiber: 0, sodium: 0 };
  let expectedGrams = 0;
  picks.forEach((ingredient, i) => {
    const grams = servingGramsFor(ingredient) * servings[i];
    expectedGrams += grams;
    expected.calories += ingredient.calories * grams / 100;
    expected.carbs += ingredient.carbs * grams / 100;
    expected.net_carbs += Math.max(0, ingredient.carbs - ingredient.fiber - (ingredient.non_impact_carbs || 0)) * grams / 100;
    expected.protein += ingredient.protein * grams / 100;
    expected.fat += ingredient.fat * grams / 100;
    expected.fiber += ingredient.fiber * grams / 100;
    expected.sodium += ingredient.sodium * grams / 100;
  });
  for (const nutrient of DAY_NUTRIENTS) {
    assertClose(day.totals[nutrient], expected[nutrient], 1e-6, nutrient);
    const fromEntries = day.entries.reduce((sum, entry) => sum + entry.amounts[nutrient], 0);
    assertClose(day.totals[nutrient], fromEntries, 1e-6, `${nutrient} equals the sum of the entry amounts`);
  }
  assertClose(day.grams, expectedGrams, 1e-6);
});

test('dayTotals: a meal counts by its own serving, whatever it is made of', async () => {
  const all = await liveIngredients();
  const parts = all.filter(i => i.calories > 0 && i.serving_grams > 0).slice(0, 3);
  assert(parts.length === 3, 'three ingredients with energy exist');
  const userMeal = { id: 'm1', name: 'Test plate', ingredients: parts.map((p, i) => ({ ingredientId: p.id, grams: 40 + 35 * i })) };
  const agg = aggregateUserMeal(userMeal, all);
  assert(agg && agg.serving_grams > 0, 'the meal aggregates');

  const plan = { entries: [{ id: 'e1', refType: 'meal', refId: 'm1', servings: 1.5 }] };
  const day = dayTotals(plan, entry => (entry.refType === 'meal' && entry.refId === 'm1' ? agg : null));
  assertClose(day.totals.net_carbs, 1.5 * netCarbsPerServing(agg), 1e-6);
  assertClose(day.totals.calories, 1.5 * perServing(agg, 'calories'), 1e-6);
  assertClose(day.entries[0].grams, 1.5 * agg.serving_grams, 1e-6);
  // The meal has no servings field, so one serving is the whole recipe.
  const wholeKcal = userMeal.ingredients.reduce((sum, ing, i) => sum + parts[i].calories * ing.grams / 100, 0);
  assertClose(day.totals.calories, 1.5 * wholeKcal, 1e-6);
});

test('dayTotals: entries that no longer resolve are flagged and left out', () => {
  const plan = { entries: [
    { id: 'ok', refType: 'ingredient', refId: 'chicken', servings: 1 },
    { id: 'gone', refType: 'ingredient', refId: 'deleted-food', servings: 3 },
    { id: 'odd', refType: 'userMeal', refId: 'chicken', servings: 1 },
    { id: 'blank', refType: 'meal', refId: '', servings: 1 },
  ] };
  const day = dayTotals(plan, resolveSynthetic);
  assertEqual(day.entries.map(e => e.missing), [false, true, true, true]);
  assertEqual(day.missing, 3);
  assertClose(day.totals.calories, 100, 1e-9, 'only the resolved entry counts');
  assertEqual(day.entries[1].item, null);
  assertEqual(day.entries[1].amounts.calories, 0);
  assertEqual(day.entries[1].servings, 3, 'a missing entry keeps its servings for display');

  const throwing = dayTotals(plan, () => { throw new Error('stale id'); });
  assertEqual(throwing.missing, 4, 'a resolver that throws is treated as "not found"');
  assertEqual(dayTotals(plan, null).missing, 4, 'no resolver at all');
});

test('dayTotals: stored entries are read defensively', () => {
  const plan = { entries: [
    { refType: 'ingredient', refId: 'chicken', servings: '2' },
    { id: 7, refType: 'ingredient', refId: 'chicken', servings: 'abc' },
    { id: 'neg', refType: 'ingredient', refId: 'chicken', servings: -3 },
    { id: 'huge', refType: 'ingredient', refId: 'chicken', servings: 1e9 },
    { id: 'none', refType: 'ingredient', refId: 'chicken' },
  ] };
  const entries = dayEntries(plan);
  assertEqual(entries.map(e => e.servings), [2, 1, 1, DAY_SERVINGS_MAX, 1]);
  assertEqual(entries.map(e => e.id), ['entry-0', '7', 'neg', 'huge', 'none'], 'ids are strings; a missing one comes from the position');
  const day = dayTotals(plan, resolveSynthetic);
  assertClose(day.totals.calories, 100 * (2 + 1 + 1 + DAY_SERVINGS_MAX + 1), 1e-6);
});

test('dayTotals: optional nutrients come with coverage', () => {
  const avocado = deriveNutrients({ id: 'avocado', calories: 160, carbs: 9, fiber: 7, protein: 2, fat: 15, sodium: 7, serving_grams: 50, potassium: 485, magnesium: 29 });
  const oil = deriveNutrients({ id: 'oil', calories: 884, carbs: 0, fiber: 0, protein: 0, fat: 100, sodium: 0, serving_grams: 14 });
  const recipe = { id: 'recipe', category: 'Meal', calories: 150, carbs: 4, fiber: 2, net_carbs: 2, protein: 8, fat: 11, sodium: 200, serving_grams: 300,
    micronutrients: { potassium: { mg: 600, known: 3, total: 4 }, magnesium: { mg: 40, known: 2, total: 4 } } };
  const estimate = { id: 'estimate', category: 'Meal', calories: 120, carbs: 10, fiber: 2, net_carbs: 8, protein: 6, fat: 5, sodium: 300, serving_grams: 350 };
  const items = { avocado, oil, recipe, estimate };
  const plan = { entries: [
    { id: 'a', refType: 'ingredient', refId: 'avocado', servings: 2 },
    { id: 'b', refType: 'ingredient', refId: 'oil', servings: 1 },
    { id: 'c', refType: 'meal', refId: 'recipe', servings: 0.5 },
    { id: 'd', refType: 'meal', refId: 'estimate', servings: 1 },
    { id: 'e', refType: 'meal', refId: 'gone', servings: 1 },
  ] };
  const day = dayTotals(plan, entry => items[entry.refId] || null);
  assertClose(day.micronutrients.potassium.mg, 485 + 300, 1e-9, '100 g of avocado plus half a serving of the recipe');
  assertEqual([day.micronutrients.potassium.known, day.micronutrients.potassium.total], [1 + 0 + 3 + 0, 1 + 1 + 4 + 1]);
  assertClose(day.micronutrients.magnesium.mg, 29 + 20, 1e-9);
  assertEqual([day.micronutrients.magnesium.known, day.micronutrients.magnesium.total], [1 + 0 + 2 + 0, 1 + 1 + 4 + 1]);
  assertClose(day.totals.potassium, day.micronutrients.potassium.mg, 1e-12, 'totals carry the same milligrams');
  assertClose(day.totals.magnesium, day.micronutrients.magnesium.mg, 1e-12);
  assertEqual(day.entries[3].micronutrients.potassium, { mg: 0, known: 0, total: 1 }, 'an estimated meal is one food without data');
  assertEqual(day.entries[4].micronutrients.potassium, { mg: 0, known: 0, total: 0 }, 'a missing entry is not counted at all');
});

test('addToDay appends an entry with its own id and returns it', () => {
  const state = fakeState({ dayPlan: { entries: [] } });
  const first = addToDay(state, 'ingredient', 'chicken', 1.5);
  const second = addToDay(state, 'meal', 'm1');
  const entries = state.get('dayPlan').entries;
  assertEqual(entries.length, 2);
  assertEqual(entries[0], first);
  assertEqual({ refType: first.refType, refId: first.refId, servings: first.servings }, { refType: 'ingredient', refId: 'chicken', servings: 1.5 });
  assertEqual({ refType: second.refType, refId: second.refId, servings: second.servings }, { refType: 'meal', refId: 'm1', servings: 1 }, 'servings default to one');
  assert(typeof first.id === 'string' && first.id.length > 0 && first.id !== second.id, 'ids are distinct strings');
});

test('addToDay: adding the same item again raises its servings', () => {
  const state = fakeState({ dayPlan: { entries: [] } });
  const first = addToDay(state, 'ingredient', 'chicken', 1);
  addToDay(state, 'meal', 'chicken', 1);
  const again = addToDay(state, 'ingredient', 'chicken', 0.5);
  const entries = state.get('dayPlan').entries;
  assertEqual(entries.length, 2, 'an ingredient and a meal with the same id are different things');
  assertEqual(again.id, first.id);
  assertEqual(entries[0].servings, 1.5);
  addToDay(state, 'ingredient', 'chicken', 1000);
  assertEqual(state.get('dayPlan').entries[0].servings, DAY_SERVINGS_MAX, 'servings stay in range');
});

test('addToDay: unusable arguments change nothing', () => {
  const state = fakeState({ dayPlan: { entries: [] } });
  assertEqual(addToDay(state, 'recipe', 'chicken', 1), null);
  assertEqual(addToDay(state, 'ingredient', '', 1), null);
  assertEqual(addToDay(state, 'ingredient', null, 1), null);
  assertEqual(addToDay(null, 'ingredient', 'chicken', 1), null);
  assertEqual(state.patches.length, 0);
  assertEqual(addToDay(state, 'ingredient', 'chicken', 'many').servings, 1, 'an unusable amount counts as one serving');
});

test('addToDay works before the state has a dayPlan, and keeps other fields of the plan', () => {
  const fresh = fakeState();
  addToDay(fresh, 'ingredient', 'chicken', 2);
  assertEqual(fresh.get('dayPlan').entries.map(e => [e.refId, e.servings]), [['chicken', 2]]);

  const dated = fakeState({ dayPlan: { label: 'Tuesday', entries: [{ id: 'x', refType: 'meal', refId: 'm1', servings: 1 }] } });
  addToDay(dated, 'ingredient', 'chicken', 1);
  assertEqual(dated.get('dayPlan').label, 'Tuesday');
  assertEqual(dated.get('dayPlan').entries.length, 2);

  const broken = fakeState({ dayPlan: 'corrupt' });
  addToDay(broken, 'ingredient', 'chicken', 1);
  assertEqual(broken.get('dayPlan').entries.length, 1);
});

test('setDayServings, removeFromDay and clearDay edit the plan by entry id', () => {
  const state = fakeState({ dayPlan: { entries: [] } });
  const a = addToDay(state, 'ingredient', 'chicken', 1);
  const b = addToDay(state, 'ingredient', 'sweetener', 1);

  assertEqual(setDayServings(state, a.id, 2.75), true);
  assertEqual(state.get('dayPlan').entries[0].servings, 2.75);
  assertEqual(setDayServings(state, a.id, 'x'), true);
  assertEqual(state.get('dayPlan').entries[0].servings, 2.75, 'an unusable value keeps the old one');
  assertEqual(setDayServings(state, 'no-such-entry', 3), false);

  assertEqual(removeFromDay(state, 'no-such-entry'), false);
  assertEqual(removeFromDay(state, a.id), true);
  assertEqual(state.get('dayPlan').entries.map(e => e.id), [b.id]);

  clearDay(state);
  assertEqual(state.get('dayPlan').entries, []);
});

test('an entry saved without an id can still be removed', () => {
  const state = fakeState({ dayPlan: { entries: [
    { refType: 'ingredient', refId: 'chicken', servings: 1 },
    { refType: 'ingredient', refId: 'sweetener', servings: 1 },
  ] } });
  const [first] = dayEntries(state.get('dayPlan'));
  assertEqual(removeFromDay(state, first.id), true);
  assertEqual(state.get('dayPlan').entries.map(e => e.refId), ['sweetener']);
});

test('entries that share an id are told apart, so one can be changed or removed without the other', () => {
  const state = fakeState({ dayPlan: { entries: [
    { id: 'same', refType: 'ingredient', refId: 'chicken', servings: 1 },
    { id: 'same', refType: 'ingredient', refId: 'sweetener', servings: 2 },
    { id: 'entry-3', refType: 'ingredient', refId: 'chicken', servings: 3 },
    { refType: 'ingredient', refId: 'sweetener', servings: 4 },
  ] } });
  const ids = dayEntries(state.get('dayPlan')).map(e => e.id);
  assertEqual(new Set(ids).size, 4, `four different ids: ${ids.join(', ')}`);
  assertEqual(ids[0], 'same', 'the first keeps the id it was saved with');
  assertEqual(dayEntries(state.get('dayPlan')).map(e => e.id), ids, 'the ids are the same on every read');

  assertEqual(setDayServings(state, ids[1], 5), true);
  assertEqual(state.get('dayPlan').entries.map(e => e.servings), [1, 5, 3, 4], 'only the second entry changed');
  assertEqual(removeFromDay(state, ids[0]), true);
  assertEqual(state.get('dayPlan').entries.map(e => [e.refId, e.servings]),
    [['sweetener', 5], ['chicken', 3], ['sweetener', 4]], 'only the first entry went');
});

test('normalizeServings and stepServings', () => {
  assertEqual(normalizeServings(1.239), 1.24);
  assertEqual(normalizeServings('0.5'), 0.5);
  assertEqual(normalizeServings(0), 1);
  assertEqual(normalizeServings(null), 1);
  assertEqual(normalizeServings(NaN, 3), 3);
  assertEqual(normalizeServings(1e6), DAY_SERVINGS_MAX);

  assertEqual(DAY_SERVINGS_STEP, 0.25);
  assertEqual(stepServings(1, 1), 1.25);
  assertEqual(stepServings(1, -1), 0.75);
  assertEqual(stepServings(1.1, 1), 1.25, 'up from between two grid points');
  assertEqual(stepServings(1.1, -1), 1, 'down from between two grid points');
  assertEqual(stepServings(0.25, -1), 0.25, 'stepping down stops at one step');
  assertEqual(stepServings(0.1, -1), 0.1, 'and never raises a smaller typed amount');
  assertEqual(stepServings(0.1, 1), 0.25);
  assertEqual(stepServings(DAY_SERVINGS_MAX, 1), DAY_SERVINGS_MAX);
});

test('resolveDayTargets: net carbs fall back to the keto daily limit, the rest stay unset', () => {
  const none = resolveDayTargets(null, null);
  assertEqual(Object.keys(none), DAY_TARGET_KEYS);
  assertEqual(none.net_carbs, KETO_DEFAULTS.dailyNetCarbs);
  for (const key of DAY_TARGET_KEYS.filter(k => k !== 'net_carbs')) assertEqual(none[key], null, key);

  assertEqual(resolveDayTargets(null, { dailyNetCarbs: 35 }).net_carbs, 35, 'the saved keto setting is followed');
  const own = resolveDayTargets({ net_carbs: 25, protein: 110, calories: 'abc', fiber: -1, sodium: 0 }, { dailyNetCarbs: 35 });
  assertEqual(own.net_carbs, 25, 'the day\'s own target wins');
  assertEqual(own.protein, 110);
  assertEqual([own.calories, own.fiber, own.sodium], [null, null, null], 'unusable values are no target');
});

test('setDayTarget stores a value, clears it, and collapses to null when nothing is left', () => {
  const state = fakeState({ dayTargets: null });
  assertEqual(setDayTarget(state, 'protein', '120'), 120);
  assertEqual(state.get('dayTargets').protein, 120);
  assertEqual(state.get('dayTargets').net_carbs, null, 'other keys stay unset');
  assertEqual(setDayTarget(state, 'net_carbs', 30.04), 30);
  assertEqual(resolveDayTargets(state.get('dayTargets'), null).net_carbs, 30);

  assertEqual(setDayTarget(state, 'net_carbs', ''), null);
  assert(state.get('dayTargets') !== null, 'protein is still set');
  assertEqual(setDayTarget(state, 'protein', 0), null);
  assertEqual(state.get('dayTargets'), null, 'no targets left: back to following the keto setting');

  assertEqual(setDayTarget(state, 'vitamin_x', 5), null, 'unknown keys are ignored');
  assertEqual(state.get('dayTargets'), null);
});

test('budgetStatus: left or over, never both', () => {
  assertEqual(budgetStatus(12.5, 20), { total: 12.5, target: 20, left: 7.5, over: 0, fraction: 0.625 });
  const over = budgetStatus(26, 20);
  assertEqual([over.left, over.over], [0, 6]);
  assertClose(over.fraction, 1.3, 1e-12);
  const exact = budgetStatus(0.1 + 0.2 + 19.7, 20);
  assertEqual(exact.over, 0, 'float noise on an exact hit is not "over"');
  assertEqual(budgetStatus(5, null), null);
  assertEqual(budgetStatus(5, 0), null);
  assertEqual(budgetStatus('junk', 20).total, 0);
});

test('splitPercents: three whole numbers that add up to 100', () => {
  assertEqual(splitPercents({ fat: 1 / 3, protein: 1 / 3, carbs: 1 / 3 }), { fat: 34, protein: 33, carbs: 33 });
  assertEqual(splitPercents({ fat: 0.7, protein: 0.25, carbs: 0.05 }), { fat: 70, protein: 25, carbs: 5 });
  assertEqual(splitPercents({ fat: 1, protein: 0, carbs: 0 }), { fat: 100, protein: 0, carbs: 0 });
  assertEqual(splitPercents(null), null);
  assertEqual(splitPercents({ fat: 0, protein: 0, carbs: 0 }), null);
  const awkward = splitPercents(energySplit({ fat: 11.3, protein: 7.9, carbs: 6.1, fiber: 2.2 }));
  assertEqual(awkward.fat + awkward.protein + awkward.carbs, 100);
});

test('dayTotals marks an estimated meal whose carbs cannot be trusted', () => {
  const items = {
    caramels: { id: 'caramels', category: 'Meal', isEstimate: true, carbs: 6, fiber: 0, serving_grams: 30,
      examples: ['Sugar & sweeteners', 'Cream & butter'] },
    salad: { id: 'salad', category: 'Meal', isEstimate: true, carbs: 3, fiber: 1, serving_grams: 200,
      examples: ['Poultry', 'Leafy greens'] },
    loaf: { id: 'loaf', category: 'Meal', isEstimate: false, kind: 'exact', carbs: 5, fiber: 0, serving_grams: 40,
      examples: ['Flours'] },
    sugar: { id: 'sugar', category: 'Sugar & sweeteners', carbs: 100, fiber: 0, serving_grams: 4 },
  };
  const plan = { entries: [
    { id: 'a', refType: 'meal', refId: 'caramels', servings: 1 },
    { id: 'b', refType: 'meal', refId: 'salad', servings: 1 },
    { id: 'c', refType: 'meal', refId: 'loaf', servings: 1 },
    { id: 'd', refType: 'ingredient', refId: 'sugar', servings: 1 },
    { id: 'e', refType: 'meal', refId: 'gone', servings: 1 },
  ] };
  const day = dayTotals(plan, entry => items[entry.refId] || null);
  assertEqual(day.entries.map(e => e.carbsUncertain), [true, false, false, false, false],
    'only the estimate that lists sugar; a gram recipe and a single food are measured');
  assertEqual(day.uncertain, 1);
});
