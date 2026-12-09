import { test, assert, assertEqual, assertClose, loadData } from '../lib/harness.js';
import { withApp, sleep } from '../lib/app-driver.js';
import { NUTRIENT_META, deriveNutrients, servingGramsFor } from '../../src/data/schema.js';
import { resolveKetoSettings, netCarbsPer100g, netCarbsPerServing, ketoTier } from '../../src/core/keto.js';
import { DIETARY_RESTRICTIONS } from '../../src/core/restrictions.js';
import { searchItems } from '../../src/core/text-match.js';
import { resolveSwaps } from '../../src/data/swaps.js';
import { listsNoSalt, BEFORE_SALTING_TITLE } from '../../src/ui/detail-panel.js';

/* Several tests here open the corpus patterns or save meals and wait for the
 * map to take them in: more than the harness default on a busy machine. */
const SLOW = { timeout: 240000 };
const LONG = { timeout: 60000, interval: 100 };

const SEED_ID = 'w-detail-safety-seed';
const SEED_NAME = 'W-DETAIL safety seed';
const ALL_SOURCES = { curated: true, cookbook: true, mine: true, corpus: true };

let ingredientCache = null;
async function liveIngredients() {
  if (!ingredientCache) {
    ingredientCache = await loadData('src/data/ingredients.json');
    ingredientCache.forEach(deriveNutrients);
  }
  return ingredientCache;
}

const halal = DIETARY_RESTRICTIONS.find(r => r.key === 'halal');
const hasTag = (food, tag) => (food.contains || []).includes(tag);
const ruledOutBy = (food, rule) => (food.contains || []).some(tag => rule.excludes.includes(tag));

/* Three plain foods from three categories that Halal does not touch. */
async function seedFoods() {
  const all = await liveIngredients();
  const picked = [];
  const categories = new Set();
  for (const food of all) {
    if (!food.category || categories.has(food.category) || ruledOutBy(food, halal)) continue;
    if (!(food.serving_grams > 0) || !(food.calories > 0)) continue;
    categories.add(food.category);
    picked.push(food);
    if (picked.length === 3) break;
  }
  assert(picked.length === 3, 'the data has three foods in three categories');
  return picked;
}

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

const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

/* The panel's title holds the name and, for a draft, a badge after it. */
async function select(app, item) {
  app.set({ selectedIngredientId: item.id });
  await app.waitFor(() => {
    const title = app.$('.detail-name');
    return !!title && title.firstChild && title.firstChild.textContent.trim() === item.name;
  }, { label: `the panel to show ${item.name}` });
}

function type(app, input, value) {
  input.value = value;
  input.dispatchEvent(new app.win.Event('input', { bubbles: true }));
}

/* Remove the first chip of the Remix list, then save the draft under `name`. */
async function remixAndSave(app, name) {
  app.click('.remix-chip .remix-chip-remove');
  await app.waitFor(() => app.$('.remix-save') && !app.$('.remix-save').disabled, { label: 'Save to become available' });
  app.click('.remix-save');
  const input = await app.waitFor(() => app.$('.remix-name-input'), { label: 'the name field' });
  type(app, input, name);
  app.click('.remix-save-confirm');
  const saved = await app.waitFor(() => (app.get('userMeals') || []).find(m => m.name === name), { label: `"${name}" in Your meals` });
  await app.waitFor(() => app.get('selectedIngredientId') === saved.id, { label: 'the selection to move to the saved meal' });
  await app.settle(150);
  return saved;
}

test('on a phone, the click that follows the tap opening the sheet does not close it again', async () => {
  await withApp({ width: 390, height: 844 }, async (app) => {
    assert(app.win.matchMedia('(max-width: 1150px)').matches, 'the window is phone-sized');
    const item = app.dataset().find(i => i.calories > 0);
    // What a tap on a dot does on pointerup, before the browser sends its click.
    app.set({ selectedIngredientId: item.id });
    const scrim = await app.waitFor(() => app.$$('.rail-scrim').find(el => !el.hidden),
      { label: 'the scrim behind the sheet' });
    assert(app.$('#rail-right').classList.contains('is-open'), 'the sheet opens');

    // The tap's compatibility click lands on the scrim that has just appeared.
    scrim.dispatchEvent(new app.win.MouseEvent('click', { bubbles: true, cancelable: true }));
    await sleep(80);
    assertEqual(app.get('selectedIngredientId'), item.id, 'the click of the opening tap leaves the selection');
    assert(app.$('#rail-right').classList.contains('is-open'), 'and the sheet open');

    // A tap that starts on the scrim still dismisses.
    scrim.dispatchEvent(new app.win.PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    scrim.dispatchEvent(new app.win.MouseEvent('click', { bubbles: true, cancelable: true }));
    await app.waitFor(() => app.get('selectedIngredientId') === null, { label: 'a tap on the scrim to clear the selection' });
    await app.waitFor(() => !app.$('#rail-right').classList.contains('is-open'), { label: 'the sheet to close' });
    app.assertHealthy('after tapping on a phone');
  });
});

test('a remix saved as a new meal keeps the meal\'s own restriction marks, in both modes', async () => {
  const seed = await seedMeal({ contains: ['gelatin'] });
  await withApp({ state: { viewLevel: 'meal', remixMode: 'ingredient', userMeals: [seed], restrictions: [] } }, async (app) => {
    await select(app, seed);
    const byIngredients = await remixAndSave(app, 'Ingredient copy');
    assertEqual(byIngredients.contains, ['gelatin'], 'the ingredient remix keeps the mark');
    assert(text(app.$('.detail-notice')).includes('gelatin'), `the save says so: ${text(app.$('.detail-notice'))}`);

    await select(app, seed);
    app.click('.remix-mode-toggle [data-mode="category"]');
    await app.waitFor(() => app.$('.remix-mode-toggle [data-mode="category"]').getAttribute('aria-pressed') === 'true',
      { label: 'Categories mode' });
    const byCategories = await remixAndSave(app, 'Category copy');
    assertEqual(byCategories.contains, ['gelatin'], 'the category remix keeps the mark');

    app.set({ restrictions: ['halal'] });
    await app.settle(300);
    const hidden = app.hiddenIds();
    assert(hidden.has(seed.id), 'Halal hides the original');
    assert(hidden.has(byIngredients.id), 'and the ingredient copy');
    assert(hidden.has(byCategories.id), 'and the category copy');
    app.assertHealthy('after saving remixes of a marked meal');
  });
}, SLOW);

/* Remove the chip of one listed food or category, then save under `name`. */
async function removeAndSave(app, value, name) {
  const chip = app.$$('.remix-chip').find(el => el.dataset.value === value);
  assert(chip, `a Remix chip for ${value}`);
  chip.querySelector('.remix-chip-remove').click();
  await app.waitFor(() => !app.$$('.remix-chip').some(el => el.dataset.value === value)
    && app.$('.remix-save') && !app.$('.remix-save').disabled, { label: `${value} to leave the Remix list` });
  app.click('.remix-save');
  const input = await app.waitFor(() => app.$('.remix-name-input'), { label: 'the name field' });
  type(app, input, name);
  app.click('.remix-save-confirm');
  const saved = await app.waitFor(() => (app.get('userMeals') || []).find(m => m.name === name), { label: `"${name}" in Your meals` });
  await app.waitFor(() => app.get('selectedIngredientId') === saved.id, { label: 'the selection to move to the saved meal' });
  await app.settle(150);
  return saved;
}

test('a remix that takes out the food a mark stands for drops that mark, and only that one', async () => {
  const all = await liveIngredients();
  const plain = await seedFoods();
  // A listed pork food, from a category none of the plain foods is in.
  const pork = all.find(f => hasTag(f, 'pork') && f.category && !plain.some(p => p.category === f.category));
  assert(pork, 'the data has a pork food');
  const seed = await seedMeal({
    contains: ['pork', 'gelatin'],
    ingredient_categories: [...plain.map(f => f.category), pork.category],
    example_ingredients: [...plain.map(f => f.id), pork.id],
  });
  await withApp({ state: { viewLevel: 'meal', remixMode: 'ingredient', userMeals: [seed], restrictions: [] } }, async (app) => {
    await select(app, seed);
    const keepsPork = await removeAndSave(app, plain[0].id, 'Pork still in');
    assertEqual(keepsPork.contains, ['pork', 'gelatin'], 'taking out another food keeps every mark');

    await select(app, seed);
    const withoutPork = await removeAndSave(app, pork.id, 'Without the pork');
    assertEqual(withoutPork.contains, ['gelatin'],
      'taking out the pork food drops the pork mark; the mark no listed food explains stays');
    assert(/no longer marked as containing pork/.test(text(app.$('.detail-notice'))),
      `the save says so: ${text(app.$('.detail-notice'))}`);

    await select(app, seed);
    app.click('.remix-mode-toggle [data-mode="category"]');
    await app.waitFor(() => app.$('.remix-mode-toggle [data-mode="category"]').getAttribute('aria-pressed') === 'true',
      { label: 'Categories mode' });
    const withoutCategory = await removeAndSave(app, pork.category, 'Without its category');
    assertEqual(withoutCategory.contains, ['gelatin'], 'in Categories mode, taking out the pork food\'s category does the same');

    app.set({ restrictions: ['halal'] });
    await app.settle(300);
    const hidden = app.hiddenIds();
    assert(hidden.has(keepsPork.id), 'Halal hides the copy that still holds pork');
    assert(hidden.has(withoutPork.id), 'and, through its gelatin mark, the copy without the pork');
    app.assertHealthy('after saving remixes that take out a marked food');
  });
}, SLOW);

test('a copy of a recipe keeps the recipe\'s own restriction marks', async () => {
  const all = await liveIngredients();
  const byId = new Map(all.map(f => [f.id, f]));
  const cookbook = await loadData('src/data/cookbook-meals.json');
  /* A recipe marked for something none of its counted ingredients carries (a
   * topping its card names), under a restriction that none of those
   * ingredients trips: only the mark can hide the recipe, or its copy. */
  let pick = null;
  for (const meal of cookbook) {
    const foods = (meal.ingredients || []).map(row => byId.get(row.ingredientId) || {});
    for (const tag of meal.contains || []) {
      const rule = DIETARY_RESTRICTIONS.find(r => r.excludes.includes(tag) && !foods.some(food => ruledOutBy(food, r)));
      if (rule) { pick = { meal, tag, rule }; break; }
    }
    if (pick) break;
  }
  assert(pick, 'the cookbook has a recipe that only its own mark hides');
  const sources = { curated: true, cookbook: true, mine: true, corpus: false };
  await withApp({ state: { viewLevel: 'meal', userMeals: [], restrictions: [], mealSources: sources } }, async (app) => {
    const recipe = app.dataset().find(m => m.id === pick.meal.id);
    assert(recipe, `${pick.meal.id} is plotted`);
    await select(app, recipe);
    app.click('.detail-copy-recipe');
    const copy = await app.waitFor(() => (app.get('userMeals') || [])[0], { label: 'the copy in Your meals' });
    assertEqual(copy.contains, pick.meal.contains, 'the copy carries the recipe\'s marks');
    await app.waitFor(() => text(app.$('.detail-notice')).includes(pick.tag.replace(/_/g, ' ')),
      { label: `the notice to name ${pick.tag}` });

    app.set({ restrictions: [pick.rule.key] });
    await app.settle(300);
    const hidden = app.hiddenIds();
    assert(hidden.has(pick.meal.id), `${pick.rule.label} hides the recipe`);
    assert(hidden.has(copy.id), 'and its copy');
    app.assertHealthy('after copying a marked recipe');
  });
}, SLOW);

test('an ingredient remix is saved as typical servings and stays an estimate until a weight is changed', async () => {
  const seed = await seedMeal();
  await withApp({ state: { viewLevel: 'meal', remixMode: 'ingredient', userMeals: [seed] } }, async (app) => {
    await select(app, seed);
    const saved = await remixAndSave(app, 'Typical copy');
    assertEqual(saved.amounts, 'typical', 'the record says nobody weighed the amounts');
    assert(!('contains' in saved), 'a meal with no marks of its own gets none');
    const byId = new Map(app.fm.getIngredients().map(f => [f.id, f]));
    assertEqual(saved.ingredients.map(row => row.grams), saved.ingredients.map(row => byId.get(row.ingredientId).serving_grams),
      'each ingredient at its typical serving');

    const agg = () => app.fm.getMealAggregate(saved.id);
    assertEqual(agg().isEstimate, true, 'the saved meal counts as an estimate');
    await app.waitFor(() => text(app.$('.detail-basis-label')) === 'Estimate from typical servings',
      { label: 'the panel to call it an estimate from typical servings' });
    assert(text(app.$('.detail-basis-note')).includes('typical serving'), text(app.$('.detail-basis-note')));
    assert(text(app.$('.detail-budget')).startsWith('About'), `the budget is approximate: ${text(app.$('.detail-budget'))}`);
    assertEqual(app.$$('.detail-recipe-row').length, saved.ingredients.length, 'the rows and their amounts are listed');

    // Your meals says the same, and a changed weight makes it the user's recipe.
    const section = app.$('#section-your-meals');
    if (section.dataset.collapsed === 'true') section.querySelector('.rail-section-toggle').click();
    const card = app.$$('#section-your-meals .meal-card').find(el => el.dataset.mealId === saved.id);
    assert(card, 'the saved meal has a card');
    assert(!card.querySelector('.meal-typical-note').hidden, 'the card says the amounts are typical servings');
    assert(card.querySelector('.meal-stats-note'), 'and marks the figures as an estimate');
    const grams = card.querySelector('.meal-ingredient-grams-input');
    grams.value = String(Number(grams.value) + 5);
    grams.dispatchEvent(new app.win.Event('change', { bubbles: true }));
    await app.waitFor(() => !('amounts' in app.get('userMeals').find(m => m.id === saved.id)),
      { label: 'the typical-servings mark to go' });
    assertEqual(agg().isEstimate, false, 'with a weight of the user\'s own the meal is a recipe');
    assert(card.querySelector('.meal-typical-note').hidden, 'the card note goes');
    await app.waitFor(() => text(app.$('.detail-basis-label')) === 'Recipe with gram quantities',
      { label: 'the panel to call it a recipe' });
    app.assertHealthy('after saving an ingredient remix');
  });
}, SLOW);

test('saving a Categories-mode remix of a corpus pattern keeps the serving the draft showed', async () => {
  await withApp({ state: { viewLevel: 'meal', remixMode: 'category', mealSources: ALL_SOURCES, nutrientUnit: 'serving' } }, async (app) => {
    const isPattern = (m) => m.source === 'corpus' || m.source === 'corpus-titled';
    await app.waitFor(() => app.dataset().some(isPattern), { ...LONG, label: 'the corpus patterns' });
    const records = new Map((app.fm.getMealRecords() || []).map(r => [r.id, r]));
    const hidden = app.hiddenIds();
    // A pattern whose own serving is far from one serving of each category.
    const pattern = app.dataset().find((m) => {
      const raw = records.get(m.id);
      return isPattern(m) && !hidden.has(m.id) && raw && raw.serving_grams > 0
        && (raw.ingredient_categories || []).length >= 3;
    });
    assert(pattern, 'the corpus has a pattern with a serving of its own');
    const raw = records.get(pattern.id);
    await select(app, pattern);
    app.click('.remix-chip .remix-chip-remove');
    await app.waitFor(() => app.get('mealDraft') && app.get('mealDraft').categories, { label: 'the draft' });
    await app.settle(200);
    const draft = app.dataset().find(m => m.id === pattern.id);
    assertClose(draft.serving_grams, raw.serving_grams, 1e-9, 'the draft is plotted at the pattern\'s own serving');

    app.click('.remix-save');
    const input = await app.waitFor(() => app.$('.remix-name-input'), { label: 'the name field' });
    type(app, input, 'Pattern copy');
    app.click('.remix-save-confirm');
    const saved = await app.waitFor(() => (app.get('userMeals') || []).find(m => m.name === 'Pattern copy'), { label: 'the saved meal' });
    assertEqual(saved.serving_grams, raw.serving_grams, 'the saved record keeps the serving');
    const after = app.fm.getMealAggregate(saved.id);
    assertClose(after.serving_grams, draft.serving_grams, 1e-6, 'the saved meal has the serving the draft had');
    assertClose(netCarbsPerServing(after), netCarbsPerServing(draft), 1e-6, 'and the same net carbs per serving');
    app.assertHealthy('after saving a category remix of a pattern');
  });
}, SLOW);

test('Lower-carb swaps, on a food and under Remix, leave out what the active restrictions exclude', async () => {
  const foods = await seedFoods();
  await withApp({}, async (app) => {
    const settings = resolveKetoSettings(app.get('ketoSettings'));
    const byId = new Map(app.fm.getIngredients().map(f => [f.id, f]));
    const swapsOf = (food) => resolveSwaps(food, byId, { netCarbs: netCarbsPer100g });
    /* A food with a substitute that a restriction rules out, and that the
     * restriction leaves alone itself. Tree-nut allergy is tried first; the
     * food is the first in the data that fits, so it follows the data. */
    const rules = [...DIETARY_RESTRICTIONS].sort((a, b) => (b.key === 'tree_nut_free') - (a.key === 'tree_nut_free'));
    let rule = null;
    let source = null;
    for (const candidate of rules) {
      source = app.dataset().find(f => ketoTier(f, settings) !== 'friendly' && !ruledOutBy(f, candidate)
        && swapsOf(f).some(c => ruledOutBy(c, candidate)));
      if (source) { rule = candidate; break; }
    }
    assert(source, 'the swap table offers some food a substitute that a restriction rules out');
    const allowedSwaps = swapsOf(source).filter(c => !ruledOutBy(c, rule)).map(c => c.id);

    app.set({ restrictions: [rule.key] });
    await app.settle(200);
    app.set({ selectedIngredientId: source.id });
    await app.waitFor(() => text(app.$('.detail-name')).includes(source.name), { label: `the panel to show ${source.name}` });
    const shown = app.$$('.detail-swaps .detail-swap').map(b => b.dataset.id);
    assert(shown.every(id => !ruledOutBy(byId.get(id), rule)), `no swap is ruled out by ${rule.label}: ${shown.join(', ')}`);
    assertEqual(shown, allowedSwaps, 'the swaps are the listed ones the restriction allows');

    // The same food listed in a meal under Remix.
    const meal = {
      id: SEED_ID, name: SEED_NAME, ingredients: [],
      ingredient_categories: [source.category, foods[0].category],
      example_ingredients: [source.id, foods[0].id],
    };
    app.set({ userMeals: [meal], viewLevel: 'meal', remixMode: 'ingredient' });
    await app.settle(300);
    await select(app, meal);
    const active = new Set(meal.example_ingredients);
    const remixSwaps = app.$$('.remix-swap').filter(b => b.dataset.from === source.id).map(b => b.dataset.to);
    assert(remixSwaps.every(id => !ruledOutBy(byId.get(id), rule)), `no Remix swap is ruled out: ${remixSwaps.join(', ')}`);
    assertEqual(remixSwaps, allowedSwaps.filter(id => !active.has(id)), 'the Remix swaps are the allowed ones');
    app.assertHealthy('after showing swaps under a restriction');
  });
}, SLOW);

test('the Remix add box keeps a restricted match the user typed, however many allowed foods match too', async () => {
  const seed = await seedMeal();
  const all = await liveIngredients();
  const inSeed = new Set(seed.example_ingredients);
  const pool = all.filter(f => !inSeed.has(f.id));
  /* A word of a pork food's name that also matches at least eight foods
   * Halal allows, with the pork food among the eight best matches. */
  let query = null;
  let porkFood = null;
  for (const food of all.filter(f => hasTag(f, 'pork') && !inSeed.has(f.id))) {
    for (const word of food.name.split(/[^A-Za-z]+/).filter(w => w.length >= 4)) {
      const hits = searchItems(pool, word, { limit: 40 });
      const firstRestricted = hits.findIndex(h => ruledOutBy(h.item, halal));
      const allowed = hits.filter(h => !ruledOutBy(h.item, halal)).length;
      if (firstRestricted >= 0 && firstRestricted < 8 && allowed >= 8 && hasTag(hits[firstRestricted].item, 'pork')) {
        query = word;
        porkFood = hits[firstRestricted].item;
        break;
      }
    }
    if (query) break;
  }
  assert(query, 'the data has a word that matches a pork food and many others');

  await withApp({ state: { viewLevel: 'meal', remixMode: 'ingredient', userMeals: [seed], restrictions: ['halal'] } }, async (app) => {
    await select(app, seed);
    type(app, app.$('.remix-add-input'), query);
    const options = () => app.$$('.remix-add-suggestions .remix-add-option');
    await app.waitFor(() => options().length > 0, { label: `the suggestions for "${query}"` });
    const greyed = options().find(o => o.dataset.value === porkFood.id);
    assert(greyed, `"${query}" lists ${porkFood.name}, greyed, among ${options().length} suggestions`);
    assertEqual(greyed.getAttribute('aria-disabled'), 'true');
    assert(text(greyed).includes(halal.label), `with the reason: ${text(greyed)}`);
    assert(options().length <= 8, 'the list keeps its length');
    assert(options().filter(o => o.getAttribute('aria-disabled') !== 'true').length >= 6, 'and is mostly foods that can be picked');
    app.assertHealthy('after searching the add box');
  });
});

test('the sodium of a recipe that lists no salt is marked "before salting"', async () => {
  const all = await liveIngredients();
  const byId = new Map(all.map(f => [f.id, f]));
  const salt = all.find(f => f.category === 'Salt & seasonings' && /\bsalt\b/i.test(f.name));
  const bouillon = all.find(f => f.category === 'Salt & seasonings' && /\bbouillon\b/i.test(f.name));
  const saltyName = all.find(f => f.category !== 'Salt & seasonings' && /salt/i.test(f.name));
  const seasoning = all.find(f => f.category === 'Salt & seasonings' && !/\b(salt|bouillon)\b/i.test(f.name));
  assert(salt && bouillon, 'the data has salt and a bouillon cube');
  assertEqual(listsNoSalt([], byId), true, 'nothing listed');
  assertEqual(listsNoSalt([{ ingredientId: salt.id, grams: 2 }], byId), false, salt.name);
  assertEqual(listsNoSalt([{ ingredientId: bouillon.id, grams: 4 }], byId), false, bouillon.name);
  if (saltyName) assertEqual(listsNoSalt([{ ingredientId: saltyName.id, grams: 30 }], byId), true, `${saltyName.name} is not added salt`);
  if (seasoning) assertEqual(listsNoSalt([{ ingredientId: seasoning.id, grams: 1 }], byId), true, `${seasoning.name} is not salt`);
  assertEqual(listsNoSalt([{ ingredientId: 'no-such-food', grams: 1 }], byId), true);

  const foods = await seedFoods();
  const unsalted = { id: 'w-detail-unsalted', name: 'W-DETAIL unsalted', ingredients: [{ ingredientId: foods[0].id, grams: 150 }, { ingredientId: foods[1].id, grams: 50 }] };
  const salted = { ...unsalted, id: 'w-detail-salted', name: 'W-DETAIL salted', ingredients: [...unsalted.ingredients, { ingredientId: salt.id, grams: 2 }] };
  const seed = await seedMeal();
  await withApp({ state: { viewLevel: 'meal', userMeals: [unsalted, salted, seed] } }, async (app) => {
    const sodiumNote = () => app.$('.detail-nutrients tr[data-nutrient="sodium"] .detail-salt-note');
    await select(app, unsalted);
    const note = sodiumNote();
    assert(note, 'a recipe without salt has the note');
    assertEqual(text(note), 'before salting');
    assertEqual(note.getAttribute('title'), BEFORE_SALTING_TITLE);
    await select(app, salted);
    assert(!sodiumNote(), 'a recipe that lists salt has none');
    await select(app, seed);
    assert(!sodiumNote(), 'an estimate has none');
    app.set({ viewLevel: 'individual' });
    await app.settle(300);
    app.set({ selectedIngredientId: foods[0].id });
    await app.waitFor(() => text(app.$('.detail-name')).includes(foods[0].name), { label: 'a single food' });
    assert(!sodiumNote(), 'a single food has none');
    app.assertHealthy('after showing sodium notes');
  });
});

test('the reason a food is hidden quotes its value per serving when the map is per serving', async () => {
  await withApp({ state: { nutrientUnit: 'serving' } }, async (app) => {
    // A food whose serving is far from 100 g, so the two values differ.
    const food = app.dataset().find(f => f.calories > 50 && servingGramsFor(f) >= 200);
    assert(food, 'the data has a food with a large serving');
    const perServing = food.calories * servingGramsFor(food) / 100;
    const current = app.get('thresholdsServing') || app.get('thresholds');
    assert(current && current.calories, 'the calorie threshold is seeded');
    const max = Math.max(current.calories.min + 1, Math.floor(perServing / 2));
    app.set({ thresholdsServing: { ...current, calories: { min: current.calories.min, max } } });
    await app.settle(300);
    assert(app.hiddenIds().has(food.id), 'the lowered maximum hides the food');
    app.set({ selectedIngredientId: food.id });
    const reasons = await app.waitFor(() => app.$('.detail-filtered-reasons'), { label: 'the reasons it is hidden' });
    const format = NUTRIENT_META.calories.format;
    const expected = `Calories ${format(perServing)} / serv above max ${format(max)}`;
    assert(text(reasons).includes(expected), `"${text(reasons)}" quotes "${expected}"`);
    app.assertHealthy('after a per-serving threshold');
  });
});
