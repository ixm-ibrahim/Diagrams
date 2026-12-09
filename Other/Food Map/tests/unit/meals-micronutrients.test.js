import { test, assert, assertEqual, assertClose, loadData } from '../lib/harness.js';
import {
  attachMicronutrients, micronutrientTotals, emptyMicronutrientTotals,
  scaleMicronutrientTotals, addMicronutrientTotals,
} from '../../src/core/micronutrients.js';
import { OPTIONAL_NUTRIENT_FIELDS } from '../../src/data/schema.js';

test('attachMicronutrients copies usable values and leaves the rest undefined', () => {
  const ingredients = [
    { id: 'avocado' }, { id: 'spinach' }, { id: 'olive-oil' }, { id: 'salt' }, { id: 'egg' },
  ];
  const summary = attachMicronutrients(ingredients, {
    avocado: { potassium: 485, magnesium: 29, fdc_id: 171705 },
    spinach: { potassium: 558 },
    'olive-oil': { potassium: 0, magnesium: 0 },
    salt: { potassium: 'lots', magnesium: -4 },
  });
  assertEqual(ingredients[0].potassium, 485);
  assertEqual(ingredients[0].magnesium, 29);
  assertEqual(ingredients[0].fdc_id, undefined, 'only the nutrient fields are copied');
  assertEqual(ingredients[1].potassium, 558);
  assertEqual(ingredients[1].magnesium, undefined, 'a nutrient the row lacks stays undefined');
  assertEqual(ingredients[2].potassium, 0, 'a measured zero is data');
  assertEqual(ingredients[3].potassium, undefined, 'a non-number is not data');
  assertEqual(ingredients[3].magnesium, undefined, 'a negative number is not data');
  assertEqual(ingredients[4].potassium, undefined, 'no row, no value');
  assertEqual(summary.matched, 3);
  assertEqual(summary.unmatched, []);
});

test('attachMicronutrients reports table ids that name no ingredient', () => {
  const summary = attachMicronutrients([{ id: 'kale' }], {
    kale: { potassium: 348 }, 'kale-old-id': { potassium: 348 }, _note: 'per 100 g',
  });
  assertEqual(summary.matched, 1);
  assertEqual(summary.unmatched, ['kale-old-id'], 'annotation keys are not ids');
});

test('attachMicronutrients tolerates a missing or malformed table', () => {
  const ingredients = [{ id: 'kale' }];
  for (const table of [null, undefined, 'x', 42, [], [{ potassium: 1 }]]) {
    const summary = attachMicronutrients(ingredients, table);
    assertEqual(summary, { matched: 0, unmatched: [] });
  }
  assertEqual(attachMicronutrients(null, { kale: { potassium: 1 } }), { matched: 0, unmatched: ['kale'] });
  assertEqual(ingredients[0].potassium, undefined);
});

test('micronutrientTotals sums by weight and reports coverage', () => {
  const avocado = { id: 'avocado', potassium: 485, magnesium: 29 };
  const spinach = { id: 'spinach', potassium: 558 };
  const oil = { id: 'olive-oil' };
  const totals = micronutrientTotals([
    { ingredient: avocado, grams: 150 },
    { ingredient: spinach, grams: 30 },
    { ingredient: oil, grams: 14 },
  ]);
  assertClose(totals.potassium.mg, 485 * 1.5 + 558 * 0.3, 1e-9);
  assertEqual(totals.potassium.known, 2);
  assertEqual(totals.potassium.total, 3);
  assertClose(totals.magnesium.mg, 29 * 1.5, 1e-9);
  assertEqual(totals.magnesium.known, 1);
  assertEqual(totals.magnesium.total, 3);
});

test('micronutrientTotals ignores parts that are not really there', () => {
  const avocado = { id: 'avocado', potassium: 485, magnesium: 29 };
  const totals = micronutrientTotals([
    null,
    { ingredient: null, grams: 100 },
    { ingredient: avocado, grams: 0 },
    { ingredient: avocado, grams: -5 },
    { ingredient: avocado, grams: 'abc' },
    { ingredient: avocado, grams: '100' },
  ]);
  assertEqual(totals.potassium, { mg: 485, known: 1, total: 1 }, 'only the last part counts; a numeric string is read as a number');
  for (const empty of [undefined, null, [], 'nope']) {
    assertEqual(micronutrientTotals(empty), emptyMicronutrientTotals());
  }
});

test('the result has one entry per optional nutrient', () => {
  assertEqual(Object.keys(micronutrientTotals([])).sort(), [...OPTIONAL_NUTRIENT_FIELDS].sort());
});

test('scaling changes the amount, not the coverage; adding sums both', () => {
  const whole = micronutrientTotals([
    { ingredient: { potassium: 400, magnesium: 20 }, grams: 200 },
    { ingredient: { potassium: 100 }, grams: 100 },
  ]);
  const serving = scaleMicronutrientTotals(whole, 1 / 4);
  assertClose(serving.potassium.mg, (800 + 100) / 4, 1e-9);
  assertEqual([serving.potassium.known, serving.potassium.total], [2, 2]);
  assertEqual([serving.magnesium.known, serving.magnesium.total], [1, 2]);
  assertClose(whole.potassium.mg, 900, 1e-9, 'the input is not modified');

  assertEqual(scaleMicronutrientTotals(whole, 'x').potassium.mg, 0, 'an unusable factor scales to nothing');
  assertEqual(scaleMicronutrientTotals(null, 2), emptyMicronutrientTotals());

  const day = addMicronutrientTotals(serving, serving, null, whole);
  assertClose(day.potassium.mg, 225 + 225 + 900, 1e-9);
  assertEqual([day.potassium.known, day.potassium.total], [6, 6]);
  assertEqual([day.magnesium.known, day.magnesium.total], [3, 6]);
});

test('the shipped micronutrient table attaches cleanly to the shipped ingredients', async () => {
  const [ingredients, table] = await Promise.all([
    loadData('src/data/ingredients.json'),
    loadData('src/data/micronutrients.json'),
  ]);
  assert(table && typeof table === 'object' && !Array.isArray(table), 'micronutrients.json is an object keyed by ingredient id');
  const summary = attachMicronutrients(ingredients, table);
  assertEqual(summary.unmatched, [], 'every row names an ingredient that exists');

  const byId = new Map(ingredients.map(i => [i.id, i]));
  let withData = 0;
  for (const [id, row] of Object.entries(table)) {
    if (id.startsWith('_')) continue;
    const ingredient = byId.get(id);
    let any = false;
    for (const field of OPTIONAL_NUTRIENT_FIELDS) {
      if (typeof row[field] === 'number' && Number.isFinite(row[field]) && row[field] >= 0) {
        assertEqual(ingredient[field], row[field], `${id}.${field}`);
        any = true;
      } else {
        assertEqual(ingredient[field], undefined, `${id}.${field} has no usable value in the table`);
      }
    }
    if (any) withData += 1;
  }
  assertEqual(summary.matched, withData);

  // Coverage over the whole dataset is exactly the rows that carry a value.
  const everything = micronutrientTotals(ingredients.map(ingredient => ({ ingredient, grams: 100 })));
  for (const field of OPTIONAL_NUTRIENT_FIELDS) {
    const expected = ingredients.filter(i => typeof i[field] === 'number').length;
    assertEqual(everything[field].known, expected, `${field} coverage`);
    assertEqual(everything[field].total, ingredients.length);
  }
});
