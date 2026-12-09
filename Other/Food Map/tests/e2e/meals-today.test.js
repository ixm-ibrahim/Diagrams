import { test, assert, assertEqual } from '../lib/harness.js';
import { withApp, sleep } from '../lib/app-driver.js';
import { aggregateUserMeal } from '../../src/core/aggregations.js';
import { netCarbsPerServing, perServing, KETO_HIGH_CARB_CATEGORIES } from '../../src/core/keto.js';
import { dayEntries } from '../../src/core/day-plan.js';
import { DIETARY_RESTRICTIONS, excludedTagsFor } from '../../src/core/restrictions.js';
import { mealRestrictionStatus, mealSourceKey } from '../../src/core/meal-rules.js';
import { NUTRIENT_META, servingGramsFor } from '../../src/data/schema.js';

const SLOW = { timeout: 240000 };
const MEAL_ID = 'e2e-today-plate';
const halal = DIETARY_RESTRICTIONS.find(r => r.key === 'halal');
const ruledOutBy = (food, rule) => (food.contains || []).some(tag => rule.excludes.includes(tag));

/* Three foods Halal leaves alone: one with net carbs, one fatty, one lean. */
function pickFoods(app) {
  const all = app.fm.getIngredients().filter(i => !ruledOutBy(i, halal));
  const carby = all.find(i => i.net_carbs > 5 && i.calories > 0 && servingGramsFor(i) >= 20);
  const fatty = all.find(i => i.fat > 20 && i.id !== carby.id);
  const lean = all.find(i => i.protein > 15 && i.id !== carby.id && i.id !== fatty.id);
  assert(carby && fatty && lean, 'the dataset has a carb-bearing, a fatty and a protein-rich food');
  return [carby, fatty, lean];
}

function plate(foods, extra = {}) {
  const [carby, fatty, lean] = foods;
  return {
    id: MEAL_ID, name: 'E2E today plate', tags: [], servings: 2,
    ingredients: [
      { ingredientId: carby.id, grams: 120 },
      { ingredientId: fatty.id, grams: 30 },
      { ingredientId: lean.id, grams: 85.5 },
    ],
    ...extra,
  };
}

function openSection(app, id) {
  const section = app.$(`#${id}`);
  assert(section, `the #${id} section is in the rail`);
  if (section.dataset.collapsed === 'true') section.querySelector('.rail-section-toggle').click();
  return section;
}

function cardFor(app, mealId) {
  const card = app.$$('#section-your-meals .meal-card').find(el => el.dataset.mealId === mealId);
  assert(card, `"${mealId}" has a card in Your meals`);
  return card;
}

function typeInto(app, el, value) {
  el.focus();
  el.value = String(value);
  el.dispatchEvent(new app.win.Event('input', { bubbles: true }));
}

const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
const optionsIn = (section) => [...section.querySelectorAll('.meal-add-option')];
const optionFor = (section, id) => optionsIn(section).find(o => o.dataset.refId === id);

/* Weights as the panels print them: whole grams from 100 g up, else one decimal. */
function weightText(grams) {
  if (grams >= 100) return `${Math.round(grams)} g`;
  return `${Math.round(grams * 10) / 10} g`;
}

test('the Today add box greys out foods and meals the restrictions hide, and a press adds nothing', async () => {
  await withApp({ state: { restrictions: ['halal'], dayPlan: { entries: [] } } }, async (app) => {
    const section = openSection(app, 'section-day-plan');
    const input = section.querySelector('.day-add-input');

    // A pork food, typed by its full name.
    const pork = app.fm.getIngredients().filter(f => (f.contains || []).includes('pork'))
      .sort((a, b) => b.name.length - a.name.length)[0];
    assert(pork, 'the data has a pork food');
    typeInto(app, input, pork.name);
    const porkOption = optionFor(section, pork.id);
    assert(porkOption, `"${pork.name}" is listed`);
    assertEqual(porkOption.getAttribute('aria-disabled'), 'true', 'a restricted food cannot be picked');
    assert(text(porkOption).includes(halal.label), `the reason is shown: ${text(porkOption)}`);
    porkOption.click();
    await sleep(50);
    assertEqual(dayEntries(app.get('dayPlan')).length, 0, 'pressing it adds nothing');

    // A shipped meal that Halal hides on the map.
    app.set({ viewLevel: 'meal' });
    await app.settle(400);
    const hidden = app.hiddenIds();
    const records = new Map((app.fm.getMealRecords() || []).map(r => [String(r.id), r]));
    const ingredients = app.fm.getIngredients();
    const lookups = {
      excludedTags: excludedTagsFor(['halal']),
      ingredientById: new Map(ingredients.map(f => [f.id, f])),
      ingredientsByCategory: ingredients.reduce((map, f) => map.set(f.category, [...(map.get(f.category) || []), f]), new Map()),
    };
    const meal = app.dataset().find(m => !m.isUserMade && hidden.has(m.id) && records.has(String(m.id))
      && m.name.length >= 6);
    assert(meal, 'Halal hides one of the shipped meals');
    const status = mealRestrictionStatus(records.get(String(meal.id)), meal, lookups);
    assert(status.hidden, 'the meal rule hides it');
    typeInto(app, input, meal.name);
    const mealOption = optionFor(section, String(meal.id));
    assert(mealOption, `"${meal.name}" is listed`);
    assertEqual(mealOption.getAttribute('aria-disabled'), 'true', 'a meal the restrictions hide cannot be picked');
    assert(mealOption.classList.contains('is-restricted'), 'and is marked as restricted');
    assertEqual(text(mealOption.querySelector('.meal-add-option-sub')), status.reasons.join('; '),
      'with the reason the map hides it for');
    mealOption.click();
    await sleep(50);
    assertEqual(dayEntries(app.get('dayPlan')).length, 0, 'pressing it adds nothing');
    app.assertHealthy('after trying restricted items in the Today add box');
  });
}, SLOW);

test('a meal name with markup in it stays text in the panel, the header search and Today', async () => {
  await withApp({ state: { viewLevel: 'meal', dayPlan: { entries: [] } } }, async (app) => {
    const foods = pickFoods(app);
    const name = 'ZZQ <i class="zz-inj">probe</i> <img class="zz-inj" src="x" onerror="window.__zzInjected=1"> plate';
    app.set({ userMeals: [plate(foods, { id: 'e2e-hostile', name })] });
    await app.settle(300);
    const injected = () => app.$$('.zz-inj').length;

    app.set({ selectedIngredientId: 'e2e-hostile' });
    await app.waitFor(() => text(app.$('.detail-name')).includes('ZZQ'), { label: 'the panel title' });
    assert(text(app.$('.detail-name')).includes('<i class="zz-inj">'), 'the title shows the name as typed');
    assertEqual(injected(), 0, 'the panel title made no element of it');

    const search = app.$('#search-slot .search-input');
    search.value = 'ZZQ';
    search.dispatchEvent(new app.win.Event('input', { bubbles: true }));
    await app.waitFor(() => app.$$('.search-dropdown .search-row').length > 0 && app.$('.search-spinner').hidden,
      { label: 'the header search results' });
    const row = app.$$('.search-dropdown .search-name').find(el => el.textContent.includes('ZZQ'));
    assert(row && row.textContent.includes('<i class="zz-inj">'), 'the search row shows it as text');
    assertEqual(injected(), 0, 'the header search made no element of it');
    search.value = '';
    search.dispatchEvent(new app.win.Event('input', { bubbles: true }));

    const section = openSection(app, 'section-day-plan');
    typeInto(app, section.querySelector('.day-add-input'), 'ZZQ');
    const option = optionFor(section, 'e2e-hostile');
    assert(option, 'the Today add box lists the meal');
    assert(text(option.querySelector('.meal-add-option-name')).includes('<i class="zz-inj">'), 'as text');
    assertEqual(injected(), 0, 'the Today add box made no element of it');
    option.click();
    await app.waitFor(() => section.querySelector('.day-entry-name'), { label: 'the Today row' });
    assert(text(section.querySelector('.day-entry-name')).includes('<i class="zz-inj">'), 'the Today row shows it as text');
    assertEqual(injected(), 0, 'the Today row made no element of it');
    await sleep(50);
    assertEqual(app.win.__zzInjected, undefined, 'and nothing in the name ran');
    app.assertHealthy('with markup in a meal name');
  });
}, SLOW);

test('the figures Today and a meal card print are the ones they count', async () => {
  await withApp({ state: { dayPlan: { entries: [] }, dayTargets: null } }, async (app) => {
    const foods = pickFoods(app);
    const meal = plate(foods);
    app.set({ userMeals: [meal] });
    const ingredients = app.fm.getIngredients();
    const mealAgg = aggregateUserMeal(meal, ingredients);

    openSection(app, 'section-your-meals');
    assertEqual(text(cardFor(app, MEAL_ID).querySelector('.meal-stats-weight')), 'Total weight 236 g · 2 servings',
      'the card states the weight of the whole recipe (120 + 30 + 85.5 g)');

    const section = openSection(app, 'section-day-plan');
    app.set({ dayPlan: { entries: [
      { id: 'e1', refType: 'ingredient', refId: foods[0].id, servings: 2 },
      { id: 'e2', refType: 'meal', refId: MEAL_ID, servings: 1.5 },
    ] } });
    await app.settle(100);
    const items = { e1: foods[0], e2: mealAgg };
    const rows = [...section.querySelectorAll('.day-entry')];
    assertEqual(rows.length, 2);
    let protein = 0;
    for (const row of rows) {
      const entry = dayEntries(app.get('dayPlan')).find(e => e.id === row.dataset.entryId);
      const item = items[entry.id];
      const serving = servingGramsFor(item);
      const net = netCarbsPerServing(item) * entry.servings;
      const kcal = perServing(item, 'calories') * entry.servings;
      protein += perServing(item, 'protein') * entry.servings;
      assertEqual(text(row.querySelector('.day-entry-serving')), `× ${weightText(serving)}`, `${entry.id}: one serving`);
      assertEqual(text(row.querySelector('.day-entry-figures')),
        `${weightText(serving * entry.servings)} · ${NUTRIENT_META.net_carbs.format(net)} net · ${NUTRIENT_META.calories.format(kcal)}`,
        `${entry.id}: the figures`);
    }

    // A goal that has been passed is not a fault; a limit that has is.
    assert(protein > 1, 'the day has protein');
    app.set({ dayTargets: { protein: 1, calories: 1 } });
    await app.settle(100);
    const row = (nutrient) => section.querySelector(`.day-total[data-nutrient="${nutrient}"]`);
    assert(!row('protein').classList.contains('is-over'), 'protein past its target is not marked as over');
    assert(row('calories').classList.contains('is-over'), 'calories past their limit are');
    app.assertHealthy('after reading the figures');
  });
});

test('"Modify all meals" is offered only where it changes something, and says what it changes', async () => {
  await withApp({ state: { viewLevel: 'meal' } }, async (app) => {
    const section = app.$('#section-modify-meals');
    assert(section, 'the section is in the rail');
    assert(section.hidden, 'with the default sources (gram recipes only) it is not shown');
    app.set({ mealSources: { curated: true, cookbook: true, mine: true, corpus: true } });
    await app.settle(100);
    assert(!section.hidden, 'with the corpus patterns on it is');
    const blurb = text(section.querySelector('.compose-meals-blurb'));
    assert(/corpus pattern/i.test(blurb) && /not changed/.test(blurb), `it says what it changes: ${blurb}`);
    app.set({ viewLevel: 'individual' });
    await app.settle(200);
    assert(section.hidden, 'at the Ingredients level it is not shown');
    app.assertHealthy('after moving between levels');
  });
});

test('the Today add box ranks a corpus estimate after a recipe of the same name', async () => {
  await withApp({ state: { viewLevel: 'meal', mealSources: { curated: true, cookbook: true, mine: true, corpus: true } } }, async (app) => {
    await app.waitFor(() => app.fm.getSourceCounts().corpus > 0, { timeout: 60000, label: 'the corpus patterns to load' });
    const records = app.fm.getMealRecords();
    const isCorpus = r => mealSourceKey(r) === 'corpus';
    const key = r => String(r.name).toLowerCase();
    const recipeNames = new Set(records.filter(r => !isCorpus(r)).map(key));
    const pattern = records.find(r => isCorpus(r) && recipeNames.has(key(r))
      && app.fm.getMealAggregate(r.id) && app.fm.getMealAggregate(r.id).isEstimate !== false);
    assert(pattern, 'a corpus pattern shares its name with a recipe');
    const recipe = records.find(r => !isCorpus(r) && key(r) === key(pattern));
    assertEqual(app.fm.getMealAggregate(recipe.id).isEstimate, false, `${recipe.name} (${recipe.id}) is a recipe in grams`);

    const section = openSection(app, 'section-day-plan');
    typeInto(app, section.querySelector('.day-add-input'), pattern.name);
    await app.waitFor(() => optionFor(section, String(pattern.id)) && optionFor(section, String(recipe.id)),
      { label: `both "${pattern.name}" meals to be offered` });
    const ids = optionsIn(section).map(o => o.dataset.refId);
    assert(ids.indexOf(String(recipe.id)) < ids.indexOf(String(pattern.id)),
      `the recipe comes before the estimate of the same name (${ids.join(', ')})`);
    app.assertHealthy('after ranking the add box');
  });
}, SLOW);

test('Today marks a meal estimate that lists a high-carb category, on its row and at the net-carb total', async () => {
  await withApp({}, async (app) => {
    const categories = new Set(app.fm.getIngredients().map(f => f.category));
    const sweet = [...KETO_HIGH_CARB_CATEGORIES].find(name => categories.has(name));
    const plain = app.fm.getIngredients().find(f => f.category && !KETO_HIGH_CARB_CATEGORIES.has(f.category)).category;
    assert(sweet && plain, 'the data has a high-carb and an ordinary category');
    app.set({
      userMeals: [
        { id: 'e2e-sweet-remix', name: 'E2E sweet remix', ingredient_categories: [plain, sweet], ingredients: [], tags: [] },
        { id: 'e2e-plain-remix', name: 'E2E plain remix', ingredient_categories: [plain], ingredients: [], tags: [] },
      ],
      dayPlan: { entries: [
        { id: 'day-a', refType: 'meal', refId: 'e2e-sweet-remix', servings: 1 },
        { id: 'day-b', refType: 'meal', refId: 'e2e-plain-remix', servings: 1 },
      ] },
    });
    const section = openSection(app, 'section-day-plan');
    await app.waitFor(() => section.querySelectorAll('.day-entry').length === 2, { label: 'the two entries' });
    const row = id => section.querySelector(`.day-entry[data-entry-id="${id}"]`);
    assert(/may be far higher/.test(text(row('day-a').querySelector('.day-entry-uncertain'))),
      'the estimate that lists a high-carb category says its carbs may be far higher');
    assert(!row('day-b').querySelector('.day-entry-uncertain'), 'the other one does not');
    const total = section.querySelector('.day-budget-uncertain');
    assert(!total.hidden && /One meal/.test(text(total)), `the net-carb total says one meal is uncertain: "${text(total)}"`);

    app.set({ dayPlan: { entries: [{ id: 'day-b', refType: 'meal', refId: 'e2e-plain-remix', servings: 1 }] } });
    await app.settle(200);
    assert(section.querySelector('.day-budget-uncertain').hidden, 'with no such meal the note goes');
    app.assertHealthy('after the uncertain-carb notes');
  });
});

test('"Modify all meals" chips show only where the change acts', async () => {
  await withApp({ state: { viewLevel: 'meal', mealSources: { curated: true, cookbook: true, mine: true, corpus: true } } }, async (app) => {
    const category = app.fm.getIngredients().find(f => f.category).category;
    app.set({ mealComposition: { added: [category], removed: [] } });
    await app.settle(200);
    const chips = () => app.$$('#active-filters .active-filter-chip').map(li => li.dataset.kind);
    assert(chips().includes('composition-add'), 'at Meals level with the corpus on, the chip shows');
    app.set({ viewLevel: 'individual' });
    await app.settle(200);
    assert(!chips().includes('composition-add'), 'at the Ingredients level it does not');
    app.set({ viewLevel: 'meal', mealSources: { curated: true, cookbook: true, mine: true, corpus: false } });
    await app.settle(200);
    assert(!chips().includes('composition-add'), 'with the corpus off it does not');
    app.assertHealthy('after the composition chips');
  });
});
