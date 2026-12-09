import { test, assert, assertEqual, loadData } from '../lib/harness.js';
import { withApp, sleep } from '../lib/app-driver.js';
import { NUTRIENT_META, OPTIONAL_NUTRIENT_META, DIETS, deriveNutrients } from '../../src/data/schema.js';
import {
  resolveKetoSettings, netCarbsPer100g, netCarbsPerServing, energySplit, ketoTier, KETO_TIER_LABELS,
} from '../../src/core/keto.js';
import { computeDiets } from '../../src/core/diet-compatibility.js';
import { DIETARY_RESTRICTIONS } from '../../src/core/restrictions.js';
import { matchesQuery } from '../../src/core/text-match.js';
import { resolveSwaps, resolveMealSwaps } from '../../src/data/swaps.js';

const SEED_ID = 'w-detail-seed';
const SEED_NAME = 'W-DETAIL seed meal';
const GRAM_ID = 'w-detail-gram';
const GRAM_NAME = 'W-DETAIL gram meal';

let ingredientCache = null;
async function liveIngredients() {
  if (!ingredientCache) {
    ingredientCache = await loadData('src/data/ingredients.json');
    ingredientCache.forEach(deriveNutrients);
  }
  return ingredientCache;
}

const hasTag = (food, tag) => (food.contains || []).includes(tag);

/* Three plain foods from three different categories, none of them touched by
 * the Halal restriction, taken from whatever the data holds today. */
async function seedFoods() {
  const all = await liveIngredients();
  const picked = [];
  const categories = new Set();
  for (const food of all) {
    if (!food.category || categories.has(food.category)) continue;
    if (hasTag(food, 'pork') || hasTag(food, 'alcohol') || hasTag(food, 'gelatin')) continue;
    if (!(food.serving_grams > 0) || !(food.calories > 0)) continue;
    categories.add(food.category);
    picked.push(food);
    if (picked.length === 3) break;
  }
  assert(picked.length === 3, 'the data has three foods in three categories');
  return picked;
}

/* A category-shaped meal of the user's own: it can be remixed in both modes
 * whatever the shipped meal files contain. */
async function seedMeal(extra = {}) {
  const foods = await seedFoods();
  return {
    id: SEED_ID,
    name: SEED_NAME,
    ingredient_categories: foods.map(f => f.category),
    example_ingredients: foods.map(f => f.id),
    ingredients: [],
    ...extra,
  };
}

function dailyTarget(app) {
  const targets = app.get('dayTargets');
  const own = targets ? Number(targets.net_carbs) : NaN;
  return Number.isFinite(own) && own > 0 ? own : resolveKetoSettings(app.get('ketoSettings')).dailyNetCarbs;
}

const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

async function select(app, item) {
  app.set({ selectedIngredientId: item.id });
  await app.waitFor(() => text(app.$('.detail-name')).includes(item.name), { label: `the panel to show ${item.name}` });
}

function type(app, input, value) {
  input.value = value;
  input.dispatchEvent(new app.win.Event('input', { bubbles: true }));
}

function press(app, el, key) {
  el.dispatchEvent(new app.win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

/** Count calls to the blocking dialogs; the panel must never open one. */
function watchDialogs(app) {
  const calls = { prompt: 0, alert: 0 };
  app.win.prompt = () => { calls.prompt += 1; return null; };
  app.win.alert = () => { calls.alert += 1; };
  return calls;
}

test('an ingredient shows net carbs, share of energy, the day-budget line and its keto tier', async () => {
  await withApp({}, async (app) => {
    const daily = dailyTarget(app);
    const settings = resolveKetoSettings(app.get('ketoSettings'));
    const item = app.dataset().find(i => i.fat > 0 && i.protein > 0 && netCarbsPer100g(i) > 0
      && netCarbsPerServing(i) / daily >= 0.05);
    assert(item, 'the data has a food with fat, protein and net carbs');
    await select(app, item);

    const order = app.$$('.detail-nutrients tr[data-nutrient]').map(tr => tr.dataset.nutrient);
    assertEqual(order.indexOf('net_carbs'), order.indexOf('carbs') + 1, 'net carbs sits right after carbs');
    const netRow = app.$('.detail-nutrients tr[data-nutrient="net_carbs"]');
    assert(netRow.classList.contains('detail-nutrient-primary'), 'the net-carb row is the emphasised one');
    assertEqual(text(netRow.querySelector('td')), NUTRIENT_META.net_carbs.format(netCarbsPer100g(item)));

    const split = energySplit(item);
    const shares = app.$$('.detail-energy-legend li').map(li => ({
      part: li.dataset.part,
      percent: parseInt(text(li.querySelector('.muted')), 10),
    }));
    assertEqual(shares.map(s => s.part), ['fat', 'protein', 'carbs']);
    assertEqual(shares.reduce((sum, s) => sum + s.percent, 0), 100, 'the three shares add up to 100%');
    for (const share of shares) {
      assert(Math.abs(share.percent - split[share.part] * 100) <= 1,
        `${share.part} share ${share.percent}% matches ${(split[share.part] * 100).toFixed(1)}%`);
    }
    assertEqual(app.$$('.detail-energy-bar .detail-energy-seg').length, 3, 'one bar segment per share');
    assert(/fat \d+%, protein \d+%, net carbs \d+%/.test(app.$('.detail-energy-bar').getAttribute('aria-label')),
      'the bar is described in words');

    const budget = text(app.$('.detail-budget'));
    assert(budget.includes('net carbs per serving'), `budget line: ${budget}`);
    assert(budget.includes(`${Math.round(100 * netCarbsPerServing(item) / daily)}%`), `share of the day in: ${budget}`);
    assert(budget.includes(`of ${daily} g a day`), `daily limit in: ${budget}`);

    const badge = app.$('.detail-badge[data-keto-tier]');
    assertEqual(text(badge), KETO_TIER_LABELS[ketoTier(item, settings)]);

    // The same numbers per serving.
    app.set({ nutrientUnit: 'serving' });
    await app.waitFor(() => text(app.$('.detail-nutrition .detail-section-title')).startsWith('Per serving'),
      { label: 'the per-serving table' });
    assertEqual(text(app.$('.detail-nutrients tr[data-nutrient="net_carbs"] td')),
      NUTRIENT_META.net_carbs.format(netCarbsPerServing(item)));

    // A changed daily limit shows up in the budget line, as it was entered.
    app.set({ ketoSettings: { ...(app.get('ketoSettings') || {}), dailyNetCarbs: 35 }, dayTargets: null });
    await app.waitFor(() => text(app.$('.detail-budget')).includes('of 35 g a day'), { label: 'the new daily limit' });
    app.set({ ketoSettings: { ...(app.get('ketoSettings') || {}), dailyNetCarbs: 22.5 } });
    await app.waitFor(() => text(app.$('.detail-budget')).includes('of 22.5 g a day'), { label: 'a limit with a decimal' });
    assert(text(app.$('.detail-budget')).includes(`${Math.round(100 * netCarbsPerServing(item) / 22.5)}%`),
      'the share follows the limit');

    // The day's own net-carb target, once set, is the budget.
    app.set({ dayTargets: { net_carbs: 30 } });
    await app.waitFor(() => text(app.$('.detail-budget')).includes('of 30 g a day'), { label: "the day's own target" });
    app.assertHealthy('after selecting an ingredient');
  });
});

test('a repaint for the same item keeps the scroll position and a collapsed rail', async () => {
  await withApp({ height: 420 }, async (app) => {
    const [first, second] = app.dataset().filter(i => i.fat > 0 && i.protein > 0);
    await select(app, first);
    const scroller = [app.$('.detail-body'), app.$('#rail-right')].find(el => el.scrollHeight > el.clientHeight + 150);
    assert(scroller, 'the panel is taller than the window, so it scrolls');
    scroller.scrollTop = 120;
    app.set({ colorScheme: app.get('colorScheme') === 'food_group' ? 'rgb' : 'food_group' });
    await sleep(120);
    assert(Math.abs(scroller.scrollTop - 120) <= 2, `scroll position kept (now ${scroller.scrollTop})`);

    await select(app, second);
    assertEqual(scroller.scrollTop, 0, 'a different item starts at the top');

    app.set({ rightRailOpen: false });
    app.set({ nutrientUnit: 'serving' });
    await sleep(120);
    assertEqual(app.get('rightRailOpen'), false, 'a repaint does not reopen a rail the user collapsed');

    await select(app, first);
    assertEqual(app.get('rightRailOpen'), true, 'a new selection opens the rail');
    app.assertHealthy('after repainting');
  });
});

test('a Categories-mode remix saves without an error and gets an ingredients array', async () => {
  const seed = await seedMeal();
  await withApp({ state: { viewLevel: 'meal', remixMode: 'category', userMeals: [seed] } }, async (app) => {
    const dialogs = watchDialogs(app);
    await select(app, seed);
    assert(app.$('.detail-remix'), 'a category-shaped meal has a Remix section');
    assertEqual(app.$('.remix-mode-toggle [data-mode="category"]').getAttribute('aria-pressed'), 'true');
    assertEqual(app.$$('.remix-chip').map(chip => chip.dataset.value), seed.ingredient_categories);
    assertEqual(text(app.$('.detail-basis-label')), 'Estimate from category averages');
    assert(app.$('.remix-save').disabled, 'nothing to save before an edit');

    app.click('.remix-chip .remix-chip-remove');
    await app.waitFor(() => app.$('.remix-save') && !app.$('.remix-save').disabled, { label: 'Save to become available' });
    const remaining = seed.ingredient_categories.slice(1);
    assertEqual(app.get('mealDraft').categories, remaining);

    app.click('.remix-save');
    const nameInput = await app.waitFor(() => app.$('.remix-name-input'), { label: 'the name field' });
    assertEqual(nameInput.value, `${SEED_NAME} (remix)`, 'the field starts with a suggested name');
    type(app, nameInput, 'Saved in Categories mode');
    app.click('.remix-save-confirm');
    await app.settle();

    app.assertHealthy('after saving a Categories-mode remix');
    assertEqual(dialogs, { prompt: 0, alert: 0 }, 'no blocking dialog was opened');
    const saved = app.get('userMeals').find(m => m.name === 'Saved in Categories mode');
    assert(saved, 'the remix is in userMeals');
    assert(Array.isArray(saved.ingredients) && saved.ingredients.length === 0, 'it carries an empty ingredients array');
    assertEqual(saved.ingredient_categories, remaining);
    assertEqual(app.get('mealDraft'), null, 'the draft is cleared');
    assert(app.dataset().some(m => m.id === saved.id), 'the saved meal is plotted');
    assertEqual(app.get('selectedIngredientId'), saved.id, 'the selection moves to the saved meal');
    assert(text(app.$('.detail-name')).includes('Saved in Categories mode'), 'the panel shows the saved meal');
    assert(text(app.$('.detail-notice')).includes('Saved'), 'the save is confirmed in the panel');
    assert((app.savedState().userMeals || []).some(m => m.id === saved.id), 'the saved meal reached storage');
  });
});

test('Save as new meal uses an inline name field: cancel, Escape and Enter', async () => {
  const seed = await seedMeal();
  await withApp({ state: { viewLevel: 'meal', remixMode: 'ingredient', userMeals: [seed] } }, async (app) => {
    const dialogs = watchDialogs(app);
    await select(app, seed);
    assertEqual(app.$$('.remix-chip').map(chip => chip.dataset.value), seed.example_ingredients);
    assert(!app.$('.remix-draft-note'), 'no draft note before an edit');

    app.click('.remix-chip .remix-chip-remove');
    const note = await app.waitFor(() => app.$('.remix-draft-note'), { label: 'the draft note' });
    assert(text(note).includes('typical serving size'), 'the note says how the numbers are now computed');
    assertEqual(text(app.$('.detail-basis-label')), 'Draft from the listed ingredients');
    assert(app.$('.detail-day-add').disabled, 'an unsaved draft cannot be added to the day');

    const open = async () => {
      app.click('.remix-save');
      return app.waitFor(() => app.$('.remix-name-input'), { label: 'the name field' });
    };

    let input = await open();
    assert(app.doc.activeElement === input, 'the name field takes focus');
    app.click('.remix-save-cancel');
    await app.waitFor(() => !app.$('.remix-name-input') && app.$('.remix-save'), { label: 'the form to close on Cancel' });

    input = await open();
    press(app, input, 'Escape');
    await app.waitFor(() => !app.$('.remix-name-input'), { label: 'the form to close on Escape' });
    assertEqual(app.get('selectedIngredientId'), seed.id, 'Escape in the field does not drop the selection');
    assertEqual(app.get('userMeals').length, 1, 'nothing was saved by cancelling');

    input = await open();
    type(app, input, 'Saved with Enter');
    press(app, input, 'Enter');
    await app.settle();

    app.assertHealthy('after saving an Ingredients-mode remix');
    assertEqual(dialogs, { prompt: 0, alert: 0 }, 'no blocking dialog was opened');
    const saved = app.get('userMeals').find(m => m.name === 'Saved with Enter');
    assert(saved, 'the remix is in userMeals');
    assertEqual(saved.ingredients.map(i => i.ingredientId), seed.example_ingredients.slice(1));
    assert(saved.ingredients.every(i => i.grams > 0), 'each ingredient has a weight');
    assert(!('ingredient_categories' in saved), 'an ingredient remix is a gram meal, not a category one');
    assertEqual(app.get('selectedIngredientId'), saved.id);
    // Nobody weighed the amounts: each ingredient is at its typical serving.
    assertEqual(saved.amounts, 'typical');
    assertEqual(text(app.$('.detail-basis-label')), 'Estimate from typical servings');
  });
});

test('the add box finds foods by alias and greys out restricted ones; restricted chips are marked', async () => {
  const seed = await seedMeal();
  const all = await liveIngredients();
  const halal = DIETARY_RESTRICTIONS.find(r => r.key === 'halal');
  const inSeed = new Set(seed.example_ingredients);
  const longestFirst = (a, b) => b.length - a.length;
  // The most specific name and alias in the data, so the search has one obvious answer.
  const pork = all.filter(f => hasTag(f, 'pork')).sort((a, b) => longestFirst(a.name, b.name))[0];
  assert(pork, 'the data has a pork ingredient');
  const aliased = all
    .filter(f => !inSeed.has(f.id) && !(f.contains || []).some(tag => halal.excludes.includes(tag)))
    .flatMap(f => (f.aliases || []).filter(alias => !matchesQuery(f.name, alias)).map(alias => ({ food: f, alias })))
    .sort((a, b) => longestFirst(a.alias, b.alias))[0] || null;

  await withApp({ state: { viewLevel: 'meal', remixMode: 'ingredient', userMeals: [seed], restrictions: ['halal'] } }, async (app) => {
    await select(app, seed);
    const input = app.$('.remix-add-input');
    const options = () => app.$$('.remix-add-suggestions .remix-add-option');

    type(app, input, pork.name);
    const blocked = await app.waitFor(() => options().find(o => o.dataset.value === pork.id), { label: 'the pork suggestion' });
    assertEqual(blocked.getAttribute('aria-disabled'), 'true', 'a restricted food cannot be chosen');
    assert(text(blocked).includes(halal.label), `the reason is shown: ${text(blocked)}`);
    blocked.click();
    await sleep(80);
    assertEqual(app.get('mealDraft'), null, 'clicking a greyed suggestion adds nothing');

    if (aliased) {
      const { food, alias } = aliased;
      type(app, app.$('.remix-add-input'), alias);
      const hit = await app.waitFor(() => options().find(o => o.dataset.value === food.id),
        { label: `"${alias}" to find ${food.name}` });
      assert(hit.getAttribute('aria-disabled') !== 'true', 'an allowed food can be chosen');
      hit.click();
      await app.waitFor(() => (app.get('mealDraft') || {}).ingredients, { label: 'the draft' });
      assertEqual(app.get('mealDraft').ingredients, [...seed.example_ingredients, food.id]);
      await app.waitFor(() => app.$$('.remix-chip').some(chip => chip.dataset.value === food.id), { label: 'the new chip' });
    }

    // A restricted food that is already in the list (the restriction was
    // switched on later, or the meal came from a file) is marked, not hidden.
    const kept = seed.example_ingredients.slice(1);
    app.set({ mealDraft: { mealId: seed.id, ingredients: [...kept, pork.id] } });
    const chip = await app.waitFor(() => app.$$('.remix-chip').find(c => c.dataset.value === pork.id), { label: 'the pork chip' });
    assert(chip.classList.contains('is-restricted'), 'the chip is marked as restricted');
    assert((chip.getAttribute('title') || '').includes(halal.label), 'and says which restriction excludes it');
    assert(app.$('.remix-restricted-note'), 'a line under the chips offers to remove it');
    app.click('.remix-restricted-note [data-action="remix-drop-restricted"]');
    await app.waitFor(() => !app.$$('.remix-chip').some(c => c.dataset.value === pork.id), { label: 'the pork chip to go' });
    assertEqual(app.get('mealDraft').ingredients, kept);
    assert(!app.$('.remix-restricted-note'), 'nothing restricted is left to remove');
    app.assertHealthy('after using the add box');
  });
});

test('Add to today records the item and the servings', async () => {
  await withApp({}, async (app) => {
    const item = app.dataset().find(i => i.calories > 0 && i.serving_grams > 0);
    await select(app, item);
    const before = ((app.get('dayPlan') || {}).entries || []).length;

    type(app, app.$('.detail-day-servings'), '0');
    app.click('.detail-day-add');
    await app.waitFor(() => app.$('.detail-day-servings').getAttribute('aria-invalid') === 'true', { label: 'the invalid marker' });
    assertEqual(((app.get('dayPlan') || {}).entries || []).length, before, 'zero servings adds nothing');

    type(app, app.$('.detail-day-servings'), '2.5');
    app.click('.detail-day-add');
    await app.waitFor(() => ((app.get('dayPlan') || {}).entries || []).length === before + 1, { label: 'the day-plan entry' });
    const entry = app.get('dayPlan').entries.find(e => e.refId === item.id);
    assert(entry, 'the entry refers to the selected food');
    assertEqual(entry.refType, 'ingredient');
    assertEqual(entry.servings, 2.5);
    await app.waitFor(() => text(app.$('.detail-day-total')).includes('2.5'), { label: "today's running count" });
    assert(text(app.$('.detail-day-status')).includes('Added'), 'the add is confirmed next to the button');

    // Enter in the servings field adds too; the day then holds both amounts.
    const field = app.$('.detail-day-servings');
    type(app, field, '1');
    press(app, field, 'Enter');
    const planned = () => app.get('dayPlan').entries
      .filter(e => e.refId === item.id && e.refType === 'ingredient')
      .reduce((sum, e) => sum + e.servings, 0);
    await app.waitFor(() => planned() === 3.5, { label: 'the second amount' });
    await app.waitFor(() => text(app.$('.detail-day-total')).includes('3.5'), { label: "today's new count" });

    // A category average is not something to eat a serving of.
    app.set({ viewLevel: 'category' });
    await app.settle(200);
    const category = app.dataset()[0];
    await select(app, category);
    assert(!app.$('.detail-day'), 'no Add to today on a category average');
    assert(app.$('.detail-badge[data-keto-tier]'), 'a category average still shows its keto tier');
    app.assertHealthy('after adding to the day');
  });
});

test('Lower-carb swaps are offered on a food that is not keto-friendly and can be selected', async () => {
  await withApp({}, async (app) => {
    const settings = resolveKetoSettings(app.get('ketoSettings'));
    const byId = new Map(app.fm.getIngredients().map(f => [f.id, f]));
    const swapsOf = (food) => resolveSwaps(food, byId, { netCarbs: netCarbsPer100g });
    const source = app.dataset().find(f => ketoTier(f, settings) !== 'friendly' && swapsOf(f).length > 0);
    assert(source, 'the data has a non-friendly food with a listed substitute');
    await select(app, source);
    assertEqual(app.$$('.detail-swaps .detail-swap').map(b => b.dataset.id), swapsOf(source).map(f => f.id));

    const target = swapsOf(source)[0];
    app.click('.detail-swaps .detail-swap');
    await app.waitFor(() => text(app.$('.detail-name')).includes(target.name), { label: 'the substitute to be shown' });
    assertEqual(app.get('selectedIngredientId'), target.id);

    const friendly = app.dataset().find(f => ketoTier(f, settings) === 'friendly');
    await select(app, friendly);
    assert(!app.$('.detail-swaps'), 'a keto-friendly food gets no swap list');
    app.assertHealthy('after following a swap');
  });
});

test('a high-carb food offers recipes to make instead, the restrictions respected, and one opens the meal', async () => {
  await withApp({}, async (app) => {
    const settings = resolveKetoSettings(app.get('ketoSettings'));
    const meals = { get: id => app.fm.getMealAggregate(id) || undefined };
    const recipesOf = (food) => resolveMealSwaps(food, meals, { netCarbs: netCarbsPer100g });
    const source = app.dataset().find(f => ketoTier(f, settings) !== 'friendly' && recipesOf(f).length > 1);
    assert(source, 'the data has a non-friendly food with listed recipes to make instead');
    await select(app, source);
    const offered = () => app.$$('.detail-swaps .detail-swap-meal').map(b => b.dataset.id);
    assertEqual(offered(), recipesOf(source).map(m => m.id));
    const first = recipesOf(source)[0];
    const row = text(app.$('.detail-swaps .detail-swap-meal'));
    assert(/recipe/i.test(row) && /per serving/.test(row), `the row says it is a recipe and gives its serving ("${row}")`);

    /* A restriction that hides one of them takes it off the list. Not one
     * that excuses flavouring extracts: those leave a meal on the map. */
    const byId = new Map(app.fm.getIngredients().map(f => [f.id, f]));
    const restriction = DIETARY_RESTRICTIONS.filter(r => !r.excludes.includes('alcohol')).find(r => recipesOf(source).some(m => (m.ingredients || [])
      .some(part => (byId.get(part.ingredientId)?.contains || []).some(tag => r.excludes.includes(tag)))));
    if (restriction) {
      app.set({ restrictions: [restriction.key] });
      await app.waitFor(() => offered().length < recipesOf(source).length, { label: `${restriction.label} to drop a recipe` });
      for (const id of offered()) {
        const parts = app.fm.getMealAggregate(id).ingredients || [];
        assert(!parts.some(part => (byId.get(part.ingredientId)?.contains || []).some(tag => restriction.excludes.includes(tag))),
          `${id} is offered under ${restriction.label} only without a restricted ingredient`);
      }
      app.set({ restrictions: [] });
      await app.waitFor(() => offered().length === recipesOf(source).length, { label: 'the list to come back' });
    }

    app.click('.detail-swaps .detail-swap-meal');
    await app.waitFor(() => text(app.$('.detail-name')).includes(first.name), { label: 'the recipe to be shown' });
    assertEqual([app.get('viewLevel'), app.get('selectedIngredientId')], ['meal', first.id], 'the meal is open at Meals level');
    app.assertHealthy('after opening a recipe swap');
  });
});

test('a substitute picked while another level is showing is shown, with a note that it is off the map', async () => {
  await withApp({ state: { viewLevel: 'category' } }, async (app) => {
    const settings = resolveKetoSettings(app.get('ketoSettings'));
    const byId = new Map(app.fm.getIngredients().map(f => [f.id, f]));
    const swapsOf = (item) => resolveSwaps(item, byId, { netCarbs: netCarbsPer100g });
    const category = app.dataset().find(c => ketoTier(c, settings) !== 'friendly' && swapsOf(c).length > 0);
    if (!category) return; // no category entry of the swap table applies to the data as it stands
    await select(app, category);
    assert(text(app.$('.detail-budget')).startsWith('About'), 'the average of a category is quoted as approximate');
    assert(!app.$('.detail-offmap-note'), 'a plotted item carries no off-map note');
    assertEqual(app.$$('.detail-swaps .detail-swap').map(b => b.dataset.id), swapsOf(category).map(f => f.id));

    const target = swapsOf(category)[0];
    app.click('.detail-swaps .detail-swap');
    await app.waitFor(() => text(app.$('.detail-name')).includes(target.name), { label: 'the substitute to be shown' });
    assertEqual(app.get('selectedIngredientId'), target.id);
    assert(app.$('.detail-offmap-note'), 'the panel says the food is not in the current view');
    assertEqual(text(app.$('.detail-badge[data-keto-tier]')), KETO_TIER_LABELS[ketoTier(target, settings)]);
    assert(!app.$('.detail-filtered-out'), 'a food that is not plotted is never reported as filtered out');
    assert(app.$('.detail-day-add'), 'it can still be added to the day');
    app.assertHealthy('after selecting a food that is off the map');
  });
});

test('a remix list that is back to the original stops being a draft', async () => {
  const seed = await seedMeal();
  await withApp({ state: { viewLevel: 'meal', remixMode: 'ingredient', userMeals: [seed] } }, async (app) => {
    await select(app, seed);
    const removed = seed.example_ingredients[0];
    const removedName = app.fm.getIngredients().find(f => f.id === removed).name;
    app.click('.remix-chip .remix-chip-remove');
    await app.waitFor(() => app.$('.remix-draft-note'), { label: 'the draft note' });
    assert(app.$('.detail-draft-badge'), 'the header marks the draft');
    assertEqual(app.get('mealDraft').ingredients, seed.example_ingredients.slice(1));

    type(app, app.$('.remix-add-input'), removedName);
    const option = await app.waitFor(() => app.$$('.remix-add-option').find(o => o.dataset.value === removed),
      { label: 'the removed ingredient among the suggestions' });
    option.click();
    await app.waitFor(() => app.get('mealDraft') === null, { label: 'the draft to be dropped' });
    await app.waitFor(() => !app.$('.remix-draft-note'), { label: 'the draft note to go' });
    assertEqual(text(app.$('.detail-basis-label')), 'Estimate from category averages');
    assert(!app.$('.detail-draft-badge'), 'the header no longer says draft');
    assert(!app.$('.remix-reset'), 'there is nothing to reset');
    assert(!app.$('.detail-day-add').disabled, 'the meal can be added to the day again');
    assertEqual(app.$$('.remix-chip').map(c => c.dataset.value), seed.example_ingredients);
    assertEqual(app.$('.remix-add-input').value, '', 'the add box is cleared after a pick');
    app.assertHealthy('after undoing a remix edit');
  });
});

test('the add box works from the keyboard: Escape closes the list only, arrows and Enter pick', async () => {
  const seed = await seedMeal();
  const all = await liveIngredients();
  const inSeed = new Set(seed.example_ingredients);
  // A plain one-word name, so typing it lists that food.
  const extra = all.find(f => !inSeed.has(f.id) && /^[A-Za-z]{5,}$/.test(f.name));
  assert(extra, 'the data has a food with a one-word name');
  await withApp({ state: { viewLevel: 'meal', remixMode: 'ingredient', userMeals: [seed] } }, async (app) => {
    await select(app, seed);
    const input = app.$('.remix-add-input');
    const list = app.$('.remix-add-suggestions');
    input.focus();
    type(app, input, extra.name);
    await app.waitFor(() => !list.hidden && app.$$('.remix-add-option').length > 0, { label: 'the suggestions' });
    assertEqual(input.getAttribute('aria-expanded'), 'true');

    press(app, input, 'Escape');
    assert(list.hidden, 'Escape closes the list');
    assertEqual(input.getAttribute('aria-expanded'), 'false');
    assertEqual(app.get('selectedIngredientId'), seed.id, 'and does not clear the selection');
    assertEqual(input.value, extra.name, 'the typed text stays');

    press(app, input, 'ArrowDown');
    const active = app.$('.remix-add-option.is-active');
    assert(active, 'ArrowDown reopens the list and highlights a suggestion');
    assertEqual(input.getAttribute('aria-activedescendant'), active.id);
    const chosen = active.dataset.value;
    press(app, input, 'Enter');
    await app.waitFor(() => (app.get('mealDraft') || {}).ingredients, { label: 'the draft' });
    assertEqual(app.get('mealDraft').ingredients, [...seed.example_ingredients, chosen]);
    await app.waitFor(() => app.$$('.remix-chip').some(chip => chip.dataset.value === chosen), { label: 'the new chip' });
    assert(app.doc.activeElement === app.$('.remix-add-input'), 'the add box keeps the focus for the next one');
    app.assertHealthy('after using the add box from the keyboard');
  });
});

test('the last category of a remix cannot be removed, so the meal never drops off the map', async () => {
  const foods = await seedFoods();
  const seed = await seedMeal({ ingredient_categories: [foods[0].category, foods[1].category] });
  await withApp({ state: { viewLevel: 'meal', remixMode: 'category', userMeals: [seed] } }, async (app) => {
    await select(app, seed);
    assertEqual(app.$$('.remix-chip-remove').filter(b => b.disabled).length, 0, 'with two categories both can go');

    app.click('.remix-chip .remix-chip-remove');
    await app.waitFor(() => app.$$('.remix-chip').length === 1, { label: 'one category to be left' });
    const last = app.$('.remix-chip .remix-chip-remove');
    assert(last.disabled, 'the last category cannot be removed');
    last.click();
    await sleep(120);
    assertEqual(app.get('mealDraft').categories, [foods[1].category], 'the draft keeps its one category');
    assert(app.dataset().some(m => m.id === seed.id), 'the meal is still plotted');
    assert(text(app.$('.detail-name')).includes(SEED_NAME), 'and still shown');
    app.assertHealthy('after trying to empty a category remix');
  });
});

test('the add box keeps its text through a repaint and greys a category with nothing left to use', async () => {
  const seed = await seedMeal();
  const all = await liveIngredients();
  const vegan = DIETARY_RESTRICTIONS.find(r => r.key === 'vegan');
  const byCategory = new Map();
  for (const food of all) {
    if (!food.category) continue;
    if (!byCategory.has(food.category)) byCategory.set(food.category, []);
    byCategory.get(food.category).push(food);
  }
  const excluded = (food) => (food.contains || []).some(tag => vegan.excludes.includes(tag));
  const outside = [...byCategory.keys()].filter(name => !seed.ingredient_categories.includes(name));
  // A category the restriction leaves nothing of, and one it does not touch.
  const emptied = outside.find(name => byCategory.get(name).every(excluded)) || null;
  const untouched = outside.find(name => !byCategory.get(name).some(excluded));
  assert(untouched, 'the data has a category without animal products');

  await withApp({ state: { viewLevel: 'meal', remixMode: 'category', userMeals: [seed], restrictions: ['vegan'] } }, async (app) => {
    await select(app, seed);
    const options = () => app.$$('.remix-add-suggestions .remix-add-option');

    if (emptied) {
      type(app, app.$('.remix-add-input'), emptied);
      const greyed = await app.waitFor(() => options().find(o => o.dataset.value === emptied), { label: `"${emptied}" among the suggestions` });
      assertEqual(greyed.getAttribute('aria-disabled'), 'true', 'a category with nothing left to use cannot be chosen');
      assert(text(greyed).includes('excluded by your restrictions'), `the reason is shown: ${text(greyed)}`);
      greyed.click();
      await sleep(80);
      assertEqual(app.get('mealDraft'), null, 'clicking it adds nothing');
    }

    const input = app.$('.remix-add-input');
    input.focus();
    type(app, input, untouched);
    await app.waitFor(() => options().some(o => o.dataset.value === untouched), { label: `"${untouched}" among the suggestions` });
    // Anything that repaints the panel: the list and the text must survive it.
    app.set({ colorScheme: app.get('colorScheme') === 'food_group' ? 'rgb' : 'food_group' });
    await sleep(150);
    const repainted = app.$('.remix-add-input');
    assert(repainted !== input, 'the panel was repainted');
    assertEqual(repainted.value, untouched, 'the typed text is kept');
    assert(app.doc.activeElement === repainted, 'the add box still has the focus');
    const again = await app.waitFor(() => options().find(o => o.dataset.value === untouched), { label: 'the suggestions to come back' });
    assert(again.getAttribute('aria-disabled') !== 'true', 'an untouched category can be chosen');
    again.click();
    await app.waitFor(() => (app.get('mealDraft') || {}).categories, { label: 'the draft' });
    assertEqual(app.get('mealDraft').categories, [...seed.ingredient_categories, untouched]);
    app.assertHealthy('after using the category add box');
  });
});

test('a gram meal is labelled as a recipe and lists its ingredients with grams', async () => {
  const foods = await seedFoods();
  const gramMeal = {
    id: GRAM_ID,
    name: GRAM_NAME,
    ingredients: [{ ingredientId: foods[0].id, grams: 120 }, { ingredientId: foods[1].id, grams: 30 }],
    servings: 2,
  };
  const seed = await seedMeal();
  await withApp({ state: { viewLevel: 'meal', userMeals: [gramMeal, seed] } }, async (app) => {
    await select(app, gramMeal);
    assertEqual(text(app.$('.detail-basis-label')), 'Recipe with gram quantities');
    assertEqual(app.$$('.detail-recipe-row').map(row => text(row.querySelector('.detail-recipe-name'))),
      [foods[0].name, foods[1].name]);
    assertEqual(app.$$('.detail-recipe-row').map(row => text(row.querySelector('.detail-recipe-grams'))), ['120 g', '30 g']);
    assert(!app.$('.detail-remix'), 'a gram meal is edited under Your meals, not remixed');
    assert(!app.$('.detail-copy-recipe'), 'it is already one of the user\'s meals');

    // An estimate says so, and shows the diets worked out from what is plotted.
    await select(app, seed);
    assertEqual(text(app.$('.detail-basis-label')), 'Estimate from category averages');
    assert(text(app.$('.detail-basis-note')).length > 40, 'with a sentence on why it can be off');
    const plotted = app.dataset().find(m => m.id === seed.id);
    const byId = new Map(app.fm.getIngredients().map(f => [f.id, f]));
    const diets = computeDiets(plotted, { ingredientById: byId, ketoSettings: resolveKetoSettings(app.get('ketoSettings')) });
    assertEqual(app.$$('.detail-badge[data-diet]').map(b => b.dataset.diet), diets);
    assertEqual(app.$$('.detail-badge[data-diet]').map(text), diets.map(key => DIETS[key].label));
    app.assertHealthy('after showing two meals');
  });
});

/* Shipped gram recipes (kind "exact") reach the panel through the plotted
 * dataset. Until the meal files carry some, a record of that shape is put
 * into the dataset by hand so the panel's handling of it is still checked. */
test('a shipped gram recipe: recipe link, coverage of optional nutrients, Copy to Your meals', async () => {
  const foods = await seedFoods();
  const template = {
    id: GRAM_ID,
    name: GRAM_NAME,
    ingredients: [{ ingredientId: foods[0].id, grams: 120 }, { ingredientId: foods[1].id, grams: 30 }],
  };
  await withApp({ state: { viewLevel: 'meal', userMeals: [template] } }, async (app) => {
    const base = app.dataset().find(m => m.id === GRAM_ID);
    assert(base, 'the template meal is plotted');
    const recipe = [{ ingredientId: foods[0].id, grams: 300 }, { ingredientId: foods[2].id, grams: 60 }];
    const exact = {
      ...base,
      id: 'w-detail-exact',
      name: 'W-DETAIL shipped recipe',
      kind: 'exact',
      isUserMade: false,
      isEstimate: false,
      source: 'cookbook',
      ingredients: recipe,
      servings: 3,
      serving_label: 'slice',
      serving_grams: 120,
      url: 'https://example.com/recipes#loaf',
      micronutrients: { potassium: { mg: 420, known: 1, total: 2 }, magnesium: { mg: 0, known: 0, total: 2 } },
    };
    const unsafe = { ...exact, id: 'w-detail-unsafe', name: 'W-DETAIL unsafe link', url: 'javascript:alert(1)' };
    app.dataset().push(exact, unsafe);
    if (!app.dataset().includes(exact)) return; // the debug handle hands out a copy: nothing to drive

    await select(app, exact);
    assertEqual(text(app.$('.detail-basis-label')), 'Recipe with gram quantities');
    const link = app.$('.detail-recipe-link');
    assert(link, 'a recipe with a url shows a link');
    assertEqual(text(link), 'Open recipe');
    assertEqual(link.getAttribute('href'), exact.url);
    assertEqual(link.getAttribute('rel'), 'noopener');
    assertEqual(app.$$('.detail-recipe-row').map(row => text(row.querySelector('.detail-recipe-grams'))), ['300 g', '60 g']);
    assert(text(app.$('.detail-recipe-yield')).includes('3 servings'), 'the yield is stated');
    assert(text(app.$('.detail-budget')).includes('1 slice'), 'the serving is named by its label');

    const potassium = app.$('.detail-nutrients tr[data-nutrient="potassium"]');
    assert(potassium, 'potassium is shown for a gram recipe');
    assert(text(potassium).includes(OPTIONAL_NUTRIENT_META.potassium.format(420 * 100 / 120)), `per 100 g value in: ${text(potassium)}`);
    assert(text(potassium).includes('from 1 of 2 ingredients'), `coverage in: ${text(potassium)}`);
    assert(!app.$('.detail-nutrients tr[data-nutrient="magnesium"]'), 'a nutrient no ingredient has data for is not shown');

    assert(!app.$('.detail-remix'), 'a gram recipe has no Remix');
    app.click('.detail-copy-recipe');
    await app.waitFor(() => app.get('userMeals').length === 2, { label: 'the copy' });
    const copy = app.get('userMeals')[1];
    assertEqual(copy.ingredients, recipe);
    assertEqual(copy.servings, 3);
    assertEqual(copy.serving_label, 'slice');
    assert(!('ingredient_categories' in copy), 'the copy is a gram meal');
    assert(copy.id !== exact.id && copy.name.includes(exact.name), 'it is a new meal named after the recipe');
    await app.settle(200);
    app.assertHealthy('after copying a recipe');

    // A link that is not http(s) is never rendered.
    app.dataset().push(unsafe);
    await select(app, unsafe);
    assert(!app.$('.detail-recipe-link'), 'a javascript: address does not become a link');

    // Real shipped recipes, once the data has them.
    const shipped = app.dataset().find(m => m.kind === 'exact' && !m.id.startsWith('w-detail-'));
    if (shipped) {
      await select(app, shipped);
      assertEqual(text(app.$('.detail-basis-label')), 'Recipe with gram quantities');
      assertEqual(app.$$('.detail-recipe-row').length, (shipped.ingredients || []).length);
      assert(app.$('.detail-copy-recipe'), 'a shipped recipe can be copied');
      assert(!app.$('.detail-remix'), 'and is not remixed');
    }
    app.assertHealthy('after showing gram recipes');
  });
});

test('optional nutrients: shown for a food that has a value, never for an estimate', async () => {
  const seed = await seedMeal();
  await withApp({ state: { userMeals: [seed] } }, async (app) => {
    const food = app.dataset().find(i => i.calories > 0);
    const hadMagnesium = Number.isFinite(food.magnesium);
    food.potassium = 312; // per 100 g, as the data file would supply it
    await select(app, food);
    assertEqual(text(app.$('.detail-nutrients tr[data-nutrient="potassium"] td')), OPTIONAL_NUTRIENT_META.potassium.format(312));
    assertEqual(!!app.$('.detail-nutrients tr[data-nutrient="magnesium"]'), hadMagnesium, 'no row without a value');

    app.set({ viewLevel: 'meal' });
    await app.settle(300);
    const estimate = app.dataset().find(m => m.id === seed.id);
    assert(estimate, 'the seeded meal is plotted');
    estimate.micronutrients = { potassium: { mg: 500, known: 2, total: 3 }, magnesium: { mg: 40, known: 2, total: 3 } };
    await select(app, estimate);
    assertEqual(text(app.$('.detail-basis-label')), 'Estimate from category averages');
    assert(!app.$('.detail-nutrients tr[data-nutrient="potassium"]'), 'an estimate shows no potassium figure');
    assert(!app.$('.detail-nutrients tr[data-nutrient="magnesium"]'), 'nor a magnesium one');
    app.assertHealthy('after showing optional nutrients');
  });
});

/* The list of flavouring extracts lives in a module another part of the app
 * provides. Where it is absent the panel treats the list as empty, and there
 * is nothing to check. */
test('a meal kept only because its restricted ingredient is a flavouring extract carries a note', async () => {
  let rules = null;
  try { rules = await import('/src/core/meal-rules.js'); } catch { rules = null; }
  const softIds = rules ? [...(rules.SOFT_RESTRICTED_INGREDIENT_IDS || [])] : [];
  const all = await liveIngredients();
  const byId = new Map(all.map(f => [f.id, f]));
  // An extract and a restriction the rule excuses it for (alcohol, not a nut allergy).
  let extract = null;
  let restriction = null;
  for (const id of softIds) {
    const food = byId.get(id);
    if (!food) continue;
    const rule = DIETARY_RESTRICTIONS.find((r) => {
      if (!r.excludes.some(tag => hasTag(food, tag))) return false;
      if (typeof rules.mealRestrictionStatus !== 'function') return true;
      const status = rules.mealRestrictionStatus({ example_ingredients: [id] }, null,
        { excludedTags: new Set(r.excludes), ingredientById: byId });
      return !status.hidden;
    });
    if (rule) { extract = food; restriction = rule; break; }
  }
  if (!extract) return;

  const foods = await seedFoods();
  const seed = await seedMeal({ example_ingredients: [foods[0].id, extract.id] });
  await withApp({ state: { viewLevel: 'meal', remixMode: 'ingredient', userMeals: [seed], restrictions: [restriction.key] } }, async (app) => {
    await select(app, seed);
    const note = await app.waitFor(() => app.$('.detail-soft-note'), { label: 'the extract note' });
    assert(text(note).includes(extract.name), `the note names the extract: ${text(note)}`);
    const chip = app.$$('.remix-chip').find(c => c.dataset.value === extract.id);
    assert(chip && chip.classList.contains('is-soft') && !chip.classList.contains('is-restricted'),
      'the extract chip is flagged, not marked as excluded');
    app.assertHealthy('after showing a meal with a flavouring extract');
  });
});
