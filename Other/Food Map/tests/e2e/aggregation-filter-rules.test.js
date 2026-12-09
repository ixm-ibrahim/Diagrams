/* Filter rules of the running app that only show with real meals and
 * categories: the diet filter's "only these" switch, and which categories
 * the header search leaves out under a restriction. The expectations are
 * written out by hand, not worked out with the functions under test.
 */

import { test, assert, assertEqual } from '../lib/harness.js';
import { withApp } from '../lib/app-driver.js';

const SLOW = { timeout: 180000 };

test('Diet filter: "only these" hides a meal that also fits other diets', async () => {
  await withApp({ state: { viewLevel: 'meal' } }, async (app) => {
    app.set({
      userMeals: [
        {
          // Wheat pasta in tomato sauce: Mediterranean, and no other diet.
          id: 'meal-wagg-pasta', name: 'W-AGG pasta', tags: [],
          ingredients: [
            { ingredientId: 'white-pasta', grams: 150 },
            { ingredientId: 'marinara-sauce', grams: 100 },
            { ingredientId: 'olive-oil', grams: 10 },
          ],
        },
        {
          // Chicken, spinach and olive oil: Mediterranean, and keto, paleo,
          // Whole30, low FODMAP and high protein besides.
          id: 'meal-wagg-chicken', name: 'W-AGG chicken', tags: [],
          ingredients: [
            { ingredientId: 'chicken-breast', grams: 200 },
            { ingredientId: 'spinach', grams: 50 },
            { ingredientId: 'olive-oil', grams: 10 },
          ],
        },
      ],
      dietFilter: { included: ['mediterranean'] },
      dietCuisineFilterMatch: 'all',
      dietCuisineFilterScope: 'any',
    });
    await app.settle();
    app.assertHealthy('after adding the meals');
    const ids = ['meal-wagg-pasta', 'meal-wagg-chicken'];
    assertEqual(ids.filter(id => app.dataset().some(item => item.id === id)), ids, 'both meals are plotted');
    const shown = () => ids.filter(id => !app.hiddenIds().has(id));

    assertEqual(shown(), ids, 'any meal that fits Mediterranean is shown');

    app.set({ dietCuisineFilterScope: 'all' });
    await app.settle();
    assertEqual(shown(), ['meal-wagg-pasta'], '"only these" keeps the meal that fits nothing else');
  });
}, SLOW);

const input = (app) => app.$('#search-slot .search-input');
const dropdown = (app) => app.$('.search-dropdown');
const rowNames = (app) => app.$$('.search-dropdown .search-row .search-name').map(el => el.textContent);

async function type(app, text) {
  const el = input(app);
  assert(el, 'the header has a search input');
  el.value = text;
  el.dispatchEvent(new app.win.Event('input', { bubbles: true }));
  await app.waitFor(() => !dropdown(app).hidden && app.$('.search-spinner').hidden,
    { label: `the results for "${text}"` });
}

test('Categories level under Halal: search finds a category with some allowed foods, not one with none', async () => {
  await withApp({ state: { viewLevel: 'category' } }, async (app) => {
    app.set({ restrictions: ['halal'] });
    await app.settle();
    app.assertHealthy('after switching Halal on at the Categories level');
    const byName = (name) => app.dataset().find(item => item.name === name);
    // Red meat holds pork and also beef and lamb; every alcoholic beverage contains alcohol.
    const redMeat = byName('Red meat');
    const alcohol = byName('Alcoholic beverages');
    assert(redMeat && alcohol, 'both categories are plotted at this grouping');
    assert(!app.hiddenIds().has(redMeat.id), 'Red meat stays on the map, averaged over its allowed foods');

    await type(app, 'red meat');
    assert(rowNames(app).includes('Red meat'), `"red meat" lists Red meat (got ${rowNames(app).join(', ')})`);

    await type(app, 'alcoholic beverages');
    assert(!rowNames(app).includes('Alcoholic beverages'), 'a category with no allowed food is not offered');
  });
}, SLOW);
