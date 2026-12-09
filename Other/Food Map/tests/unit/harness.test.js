import { test, assert, assertEqual, assertClose, loadData } from '../lib/harness.js';

test('the harness can read the shipped data', async () => {
  const ingredients = await loadData('src/data/ingredients.json');
  assert(Array.isArray(ingredients) && ingredients.length > 1300, 'ingredients.json is a long array');
  const ids = new Set(ingredients.map(i => i.id));
  assertEqual(ids.size, ingredients.length, 'ingredient ids are unique');
});

test('assertClose accepts values inside the tolerance', () => {
  assertClose(0.1 + 0.2, 0.3, 1e-9);
});
