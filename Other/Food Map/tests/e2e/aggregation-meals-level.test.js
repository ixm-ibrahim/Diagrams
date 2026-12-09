/* The aggregates as the running app plots them: the Meals level must show
 * shipped meals and the user's own with the flags the rest of the app reads,
 * and the Categories level must still build.
 */

import { test, assert, assertEqual, assertClose } from '../lib/harness.js';
import { withApp } from '../lib/app-driver.js';

test('Meals level: shipped meals say whether they are estimates, user meals are read by shape', async () => {
  await withApp({ state: { viewLevel: 'meal' } }, async (app) => {
    app.assertHealthy('after booting at the Meals level');
    assertEqual(app.get('viewLevel'), 'meal');

    const ingredients = app.fm.getIngredients();
    const [first, second] = ingredients;
    app.set({
      userMeals: [
        {
          id: 'meal-wagg-grams', name: 'W-AGG gram meal', tags: [], servings: 2,
          ingredients: [
            { ingredientId: first.id, grams: 120 },
            { ingredientId: second.id, grams: 80 },
            { ingredientId: 'no-such-ingredient', grams: 500 },
          ],
        },
        { id: 'usercat-wagg-remix', name: 'W-AGG remix', ingredient_categories: [first.category], ingredients: [] },
        {
          id: 'meal-wagg-both', name: 'W-AGG both shapes',
          ingredients: [{ ingredientId: first.id, grams: 50 }],
          ingredient_categories: [second.category],
        },
      ],
    });
    await app.settle();
    app.assertHealthy('after adding user meals');

    const dataset = app.dataset();
    const shipped = dataset.filter(item => item.category === 'Meal' && !item.isUserMade);
    assert(shipped.length > 0, 'shipped meals are plotted');
    const unflagged = shipped.filter(item => typeof item.isEstimate !== 'boolean'
      || (item.kind === 'exact') === item.isEstimate);
    assertEqual(unflagged.map(item => item.id).slice(0, 5), [],
      'every shipped meal is either an estimate or an exact recipe');
    const miscurated = shipped.filter(item =>
      item.isCurated !== (item.source === 'curated' || item.source === 'cookbook'));
    assertEqual(miscurated.map(item => item.id).slice(0, 5), [], 'isCurated follows the source');

    const grams = dataset.find(item => item.id === 'meal-wagg-grams');
    assert(grams, 'the gram meal is plotted');
    assertEqual([grams.kind, grams.isEstimate, grams.examplesAreIngredients, grams.servings],
      ['ingredient', false, true, 2]);
    assertEqual(grams.serving_grams, 100, '200 g of known ingredients in two servings');
    assertEqual(grams.ingredients, [
      { ingredientId: first.id, grams: 120 },
      { ingredientId: second.id, grams: 80 },
    ]);
    assertClose(grams.calories, (120 * first.calories + 80 * second.calories) / 200, 1e-9, 'calories per 100 g');
    assert(grams.micronutrients && grams.micronutrients.potassium && grams.micronutrients.magnesium,
      'optional nutrients are totalled for a gram meal');

    const remix = dataset.find(item => item.id === 'usercat-wagg-remix');
    assert(remix, 'the category remix is plotted');
    assertEqual([remix.kind, remix.isEstimate, remix.examplesAreIngredients], ['category', true, false]);

    const both = dataset.find(item => item.id === 'meal-wagg-both');
    assert(both, 'the meal with both shapes is plotted');
    assertEqual([both.kind, both.isEstimate, both.serving_grams], ['ingredient', false, 50],
      'its gram list wins over its category list');

    app.set({ viewLevel: 'category' });
    await app.settle();
    app.assertHealthy('after switching to the Categories level');
    const categories = app.dataset();
    assert(categories.length > 0 && categories.every(item => typeof item.notes === 'string' && item.notes.length > 0),
      'every category is plotted with a note');
    assert(categories.every(item => Number.isFinite(item.calories) && Number.isFinite(item.serving_grams)),
      'every category has numbers');
  });
});
