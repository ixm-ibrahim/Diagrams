import { test, assert, assertEqual } from '../lib/harness.js';
import { withApp, openApp } from '../lib/app-driver.js';

test('app boots with a clean profile and plots every ingredient', async () => {
  await withApp({}, async (app) => {
    app.assertHealthy('after boot');
    assertEqual(app.get('viewLevel'), 'individual');
    assert(app.dataset().length > 1300, `expected the ingredient dataset, got ${app.dataset().length} items`);
    assertEqual(app.hiddenIds().size, 0, 'nothing is hidden before any filter is set');
  });
});

/* Regression: the food-group and category filters read two lookup maps that
 * were declared inside the data-load `try` block, so the first click threw
 * "ingredientsByFoodGroup is not defined" and, because the filter had already
 * been saved, every later load failed too. */
test('hiding a food group works and survives a reload', async () => {
  await withApp({}, async (app) => {
    app.set({ foodGroupFilter: { included: [], excluded: ['Grains'] } });
    await app.settle();
    app.assertHealthy('after excluding Grains');
    const hidden = app.hiddenIds();
    const grains = app.dataset().filter(item => item.food_group === 'Grains');
    assert(grains.length > 0, 'the dataset has grain ingredients');
    assert(grains.every(item => hidden.has(item.id)), 'every grain ingredient is hidden');
    assert(app.visibleIds().length > 0, 'other ingredients stay visible');
  });
  // Same saved settings, fresh load: must boot rather than show the error overlay.
  const again = await openApp({ keepStorage: true });
  try {
    again.assertHealthy('after reloading with the saved food-group filter');
    assertEqual(again.get('foodGroupFilter').excluded, ['Grains']);
  } finally {
    again.close();
  }
});

test('requiring a category works and survives a reload', async () => {
  await withApp({}, async (app) => {
    app.set({ categoryFilter: { included: ['Poultry'], excluded: [] } });
    await app.settle();
    app.assertHealthy('after requiring Poultry');
    const visible = new Set(app.visibleIds());
    const shown = app.dataset().filter(item => visible.has(item.id));
    assert(shown.length > 0, 'some ingredients remain');
    assert(shown.every(item => item.category === 'Poultry'), 'only Poultry ingredients remain');
  });
  const again = await openApp({ keepStorage: true });
  try {
    again.assertHealthy('after reloading with the saved category filter');
  } finally {
    again.close();
  }
});
