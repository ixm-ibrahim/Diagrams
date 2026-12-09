import { test, assert, assertEqual, assertClose, loadData } from '../lib/harness.js';
import { withApp } from '../lib/app-driver.js';
import { aggregateUserMeal } from '../../src/core/aggregations.js';
import { netCarbsPerServing, perServing, resolveKetoSettings } from '../../src/core/keto.js';
import { addToDay, dayEntries, DAY_NUTRIENTS } from '../../src/core/day-plan.js';
import { matchesQuery, searchItems } from '../../src/core/text-match.js';
import { passingIngredientIds } from '../../src/core/restrictions.js';
import { NUTRIENT_META, servingGramsFor } from '../../src/data/schema.js';

const MEAL_ID = 'e2e-plate';

/* Three different foods from whatever the dataset holds today: one with a
 * real amount of net carbs, one fatty, one protein-rich. */
function pickFoods(app) {
  const all = app.fm.getIngredients();
  const carby = all.find(i => i.net_carbs > 5 && i.calories > 0 && servingGramsFor(i) >= 20);
  const fatty = all.find(i => i.fat > 20 && i.id !== carby.id);
  const lean = all.find(i => i.protein > 15 && i.id !== carby.id && i.id !== fatty.id);
  assert(carby && fatty && lean, 'the dataset has a carb-bearing, a fatty and a protein-rich food');
  return [carby, fatty, lean];
}

function plate(foods, servings = 2) {
  const [carby, fatty, lean] = foods;
  return {
    id: MEAL_ID, name: 'E2E plate', tags: [], servings,
    ingredients: [
      { ingredientId: carby.id, grams: 120 },
      { ingredientId: fatty.id, grams: 30 },
      { ingredientId: lean.id, grams: 85.5 },
    ],
  };
}

function openSection(app, id) {
  const section = app.$(`#${id}`);
  assert(section, `the #${id} section is in the rail`);
  if (section.dataset.collapsed === 'true') section.querySelector('.rail-section-toggle').click();
  assertEqual(section.dataset.collapsed, 'false', `#${id} opens`);
  return section;
}

function cardFor(app, mealId) {
  const card = app.$$('#section-your-meals .meal-card').find(el => el.dataset.mealId === mealId);
  assert(card, `"${mealId}" has a card in Your meals`);
  return card;
}

const statOf = (card, name) => Number(card.querySelector(`.meal-stat[data-stat="${name}"]`).dataset.value);

/* Put a value in a field the way typing does: `input` while it changes,
 * `change` when it is committed. */
function fire(app, el, type) {
  el.dispatchEvent(new app.win.Event(type, { bubbles: true }));
}
function typeInto(app, el, value, { commit = true } = {}) {
  el.focus();
  el.value = String(value);
  fire(app, el, 'input');
  if (commit) fire(app, el, 'change');
}

/* The "Today" section: the app's own when main.js mounts one, otherwise the
 * same module mounted here with the same dependencies, so the section is
 * tested either way. */
async function dayPlanSection(app) {
  if (!app.$('#section-day-plan')) {
    const ui = await app.win.eval("import('/src/ui/day-plan.js')");
    const core = await app.win.eval("import('/src/core/aggregations.js')");
    const ingredients = app.fm.getIngredients();
    const getMealAggregate = typeof app.fm.getMealAggregate === 'function'
      ? app.fm.getMealAggregate
      : (id) => {
          const meal = (app.get('userMeals') || []).find(m => m.id === id);
          return meal ? core.aggregateUserMeal(meal, ingredients) : null;
        };
    ui.mountDayPlan(app.$('.rail-sections'), { state: app.state, ingredients, getMealAggregate });
  }
  return openSection(app, 'section-day-plan');
}

/* The meals the app plots that are not the user's own, as the aggregates on
 * the map. */
async function shippedMealAggregates(app) {
  app.set({ viewLevel: 'meal' });
  await app.settle();
  const meals = app.dataset().filter(item => item && item.id != null && !item.isUserMade);
  app.set({ viewLevel: 'individual' });
  await app.settle(250);
  return meals;
}

/* A "Today" section of the test's own, in a host of its own, so the way it
 * finds meals can be chosen. Queries must stay inside the returned section:
 * the app may have one too. */
async function ownDayPlanSection(app, deps) {
  const ui = await app.win.eval("import('/src/ui/day-plan.js')");
  const host = app.doc.createElement('div');
  app.$('.rail-sections').appendChild(host);
  ui.mountDayPlan(host, { state: app.state, ingredients: app.fm.getIngredients(), ...deps });
  const section = host.querySelector('.rail-section');
  assert(section, 'the section is mounted');
  section.querySelector('.rail-section-toggle').click();
  assertEqual(section.dataset.collapsed, 'false');
  return section;
}

/* A meal that typing its own name puts at the top of an add box: no other
 * meal and no food matches that name as well. */
function mealFoundByName(meals, ingredients) {
  return meals.find((meal) => {
    if (typeof meal.name !== 'string' || meal.name.trim().length < 4) return false;
    const [first, second] = searchItems(meals, meal.name, { limit: 2 });
    if (!first || first.item.id !== meal.id || (second && second.score >= first.score)) return false;
    const [food] = searchItems(ingredients, meal.name, { limit: 1 });
    return !food || food.score < first.score;
  });
}

function expectedDay(app, entries, mealAgg) {
  const byId = new Map(app.fm.getIngredients().map(i => [i.id, i]));
  const totals = Object.fromEntries(DAY_NUTRIENTS.map(n => [n, 0]));
  for (const entry of entries) {
    const item = entry.refType === 'meal'
      ? (entry.refId === MEAL_ID ? mealAgg : null)
      : byId.get(entry.refId);
    if (!item) continue;
    for (const nutrient of DAY_NUTRIENTS) {
      const oneServing = nutrient === 'net_carbs' ? netCarbsPerServing(item) : perServing(item, nutrient);
      totals[nutrient] += oneServing * entry.servings;
    }
  }
  return totals;
}

function shownDay(section) {
  const totals = { net_carbs: Number(section.querySelector('.day-budget').dataset.value) };
  section.querySelectorAll('.day-total[data-nutrient]').forEach((el) => {
    totals[el.dataset.nutrient] = Number(el.dataset.value);
  });
  return totals;
}

test('a meal built through the state shows per-serving figures equal to its aggregate', async () => {
  await withApp({}, async (app) => {
    const foods = pickFoods(app);
    const meal = plate(foods, 2);
    openSection(app, 'section-your-meals');
    app.set({ userMeals: [meal] });
    const card = cardFor(app, MEAL_ID);
    const ingredients = app.fm.getIngredients();

    const agg = aggregateUserMeal(app.get('userMeals')[0], ingredients);
    assert(agg, 'the meal aggregates');
    assertClose(statOf(card, 'net_carbs'), netCarbsPerServing(agg), 1e-9, 'net carbs per serving');
    assertClose(statOf(card, 'calories'), perServing(agg, 'calories'), 1e-9, 'calories per serving');
    assertClose(statOf(card, 'fat'), perServing(agg, 'fat'), 1e-9, 'fat per serving');
    assertClose(statOf(card, 'protein'), perServing(agg, 'protein'), 1e-9, 'protein per serving');
    assertEqual(card.querySelector('.meal-stat[data-stat="net_carbs"] dd').textContent,
      NUTRIENT_META.net_carbs.format(netCarbsPerServing(agg)), 'the figure is printed the way the rest of the app prints it');

    // Worked by hand from the raw ingredient rows: the whole recipe, split in two.
    const byId = new Map(ingredients.map(i => [i.id, i]));
    const wholeNet = meal.ingredients.reduce((sum, ing) => sum + byId.get(ing.ingredientId).net_carbs * ing.grams / 100, 0);
    const wholeKcal = meal.ingredients.reduce((sum, ing) => sum + byId.get(ing.ingredientId).calories * ing.grams / 100, 0);
    assertClose(statOf(card, 'net_carbs'), wholeNet / 2, 1e-6, 'two servings halve the recipe\'s net carbs');
    assertClose(statOf(card, 'calories'), wholeKcal / 2, 1e-6, 'and its calories');
    const totalGrams = meal.ingredients.reduce((sum, ing) => sum + ing.grams, 0);
    assertClose(Number(card.querySelector('.meal-stats-weight').dataset.totalGrams), totalGrams, 1e-6, 'total weight');
    assertClose(Number(card.querySelector('.meal-stats-serving').dataset.servingGrams), totalGrams / 2, 1e-6, 'weight of one serving');

    const split = card.querySelector('.energy-split');
    assert(split, 'the share of energy is shown');
    assertEqual(Number(split.dataset.fat) + Number(split.dataset.protein) + Number(split.dataset.carbs), 100);

    // A finished weight changes the serving weight, not what is in a serving.
    typeInto(app, card.querySelector('.meal-yield'), totalGrams - 40);
    assertEqual(app.get('userMeals')[0].yield_grams, totalGrams - 40);
    assertClose(Number(card.querySelector('.meal-stats-serving').dataset.servingGrams), (totalGrams - 40) / 2, 1e-6);
    assertClose(statOf(card, 'net_carbs'), wholeNet / 2, 1e-6, 'net carbs per serving are unchanged by the finished weight');
    typeInto(app, card.querySelector('.meal-yield'), '');
    assert(!('yield_grams' in app.get('userMeals')[0]), 'emptying the box removes the finished weight');

    // One serving instead of two doubles what a serving holds.
    typeInto(app, card.querySelector('.meal-servings'), 1);
    assertEqual(app.get('userMeals')[0].servings, 1);
    assertClose(statOf(card, 'net_carbs'), wholeNet, 1e-6);
    typeInto(app, card.querySelector('.meal-servings'), 2);

    // A recipe that names its serving (a copied cookbook recipe does) says so.
    const servingLine = () => card.querySelector('.meal-stats-serving').textContent;
    assert(/^[\d.]+ g$/.test(servingLine()), `a plain meal shows the weight only: ${servingLine()}`);
    app.set({ userMeals: [{ ...app.get('userMeals')[0], serving_label: '<b>slice</b>' }] });
    assert(servingLine().startsWith('1 <b>slice</b>, '), `the serving is named, as text: ${servingLine()}`);
    assertEqual(card.querySelectorAll('.meal-stats b').length, 0);
    app.set({ userMeals: [meal] });

    // What the map plots (and the detail panel reads) is the same aggregate.
    if (typeof app.fm.getMealAggregate === 'function') {
      const live = app.fm.getMealAggregate(MEAL_ID);
      assert(live, 'getMealAggregate resolves the user meal');
      assertClose(statOf(card, 'net_carbs'), netCarbsPerServing(live), 1e-9, 'the card agrees with getMealAggregate');
    }
    app.set({ viewLevel: 'meal' });
    await app.settle();
    const plotted = app.dataset().find(item => item.id === MEAL_ID);
    assert(plotted, 'the meal is plotted at Meals level');
    assertClose(statOf(cardFor(app, MEAL_ID), 'net_carbs'), netCarbsPerServing(plotted), 1e-9, 'the card agrees with the plotted meal');
    assertClose(statOf(cardFor(app, MEAL_ID), 'calories'), perServing(plotted, 'calories'), 1e-9);
    app.assertHealthy('after building a meal');
  });
});

test('a gram slider previews on the card while it moves and saves when released', async () => {
  await withApp({}, async (app) => {
    const foods = pickFoods(app);
    const meal = plate(foods, 1);
    openSection(app, 'section-your-meals');
    app.set({ userMeals: [meal] });
    const card = cardFor(app, MEAL_ID);
    const ingredients = app.fm.getIngredients();
    const row = card.querySelector('.meal-ingredient');
    const slider = row.querySelector('.meal-ingredient-slider');
    const number = row.querySelector('.meal-ingredient-grams-input');
    assertEqual(Number(number.value), 120, 'the typed field starts at the stored weight');
    assert(Number(slider.max) >= 120, 'the slider reaches the stored weight');

    const saved = app.get('userMeals');
    slider.focus();
    for (const grams of [130, 150, 175, 200]) {
      slider.value = String(grams);
      fire(app, slider, 'input');
      assert(slider.isConnected && row.isConnected, `the slider is still in the page at ${grams} g`);
      assert(card.querySelector('.meal-ingredient-slider') === slider, 'and is the same element, not a rebuilt one');
      assert(app.get('userMeals') === saved, 'nothing is saved while the slider moves');
      assertEqual(Number(number.value), grams, 'the typed field follows the slider');
      const draft = { ...meal, ingredients: meal.ingredients.map((ing, i) => (i === 0 ? { ...ing, grams } : ing)) };
      assertClose(statOf(card, 'net_carbs'), netCarbsPerServing(aggregateUserMeal(draft, ingredients)), 1e-9,
        `the card totals follow the slider at ${grams} g`);
      const rowNet = foods[0].net_carbs * grams / 100;
      assertEqual(row.querySelector('.meal-ingredient-net').textContent, `${NUTRIENT_META.net_carbs.format(rowNet)} net`);
    }
    assert(app.doc.activeElement === slider, 'the slider keeps focus through the drag');

    fire(app, slider, 'change');
    assertEqual(app.get('userMeals')[0].ingredients[0].grams, 200, 'the weight is saved on release');
    assert(card.querySelector('.meal-ingredient-slider') === slider, 'saving does not rebuild the row');
    assert(app.doc.activeElement === slider, 'and does not take focus away');
    assertClose(statOf(card, 'net_carbs'), netCarbsPerServing(aggregateUserMeal(app.get('userMeals')[0], ingredients)), 1e-9);

    // Typed weights: decimals are kept to 0.1 g and the range is 0.1–5000 g.
    typeInto(app, number, '14.25');
    assertEqual(app.get('userMeals')[0].ingredients[0].grams, 14.3);
    assertEqual(number.value, '14.3');
    typeInto(app, number, '99999');
    assertEqual(app.get('userMeals')[0].ingredients[0].grams, 5000);
    assertEqual(number.value, '5000');
    typeInto(app, number, '0.04');
    assertEqual(app.get('userMeals')[0].ingredients[0].grams, 0.1);
    typeInto(app, number, '');
    assertEqual(app.get('userMeals')[0].ingredients[0].grams, 0.1, 'an empty box keeps the stored weight');
    assertEqual(number.value, '0.1', 'and shows it again');
    assert(card.querySelector('.meal-ingredient-grams-input') === number, 'typing never rebuilt the field');

    // Removing a row drops that ingredient and nothing else.
    card.querySelectorAll('.meal-ingredient-remove')[1].click();
    assertEqual(app.get('userMeals')[0].ingredients.map(i => i.ingredientId), [foods[0].id, foods[2].id]);
    assertEqual(card.querySelectorAll('.meal-ingredient').length, 2);
    app.assertHealthy('after editing weights');
  });
});

test('the add-ingredient box starts a food at its serving size, finds other names and greys out restricted foods', async () => {
  await withApp({}, async (app) => {
    const ingredients = app.fm.getIngredients();
    const nameCount = new Map();
    for (const i of ingredients) nameCount.set(i.name, (nameCount.get(i.name) || 0) + 1);
    const unique = i => nameCount.get(i.name) === 1;

    openSection(app, 'section-your-meals');
    app.set({ userMeals: [] });
    app.click('#section-your-meals .meal-builder-add');
    const created = app.get('userMeals');
    assertEqual(created.length, 1, '"+ New meal" adds one meal');
    const card = cardFor(app, created[0].id);
    const addInput = card.querySelector('.meal-add-input');
    const options = () => [...card.querySelectorAll('.meal-add-option')];
    const optionNamed = name => options().find(o => o.querySelector('.meal-add-option-name').textContent === name);

    // A food whose serving is not 100 g, so a flat 100 g default would show.
    const small = ingredients.find(i => unique(i) && servingGramsFor(i) > 0.1 && servingGramsFor(i) < 60 && Number.isInteger(servingGramsFor(i)));
    assert(small, 'the dataset has a food with a small serving');
    typeInto(app, addInput, small.name, { commit: false });
    assert(optionNamed(small.name), `"${small.name}" is offered for its own name`);
    assertEqual(optionNamed(small.name).getAttribute('aria-disabled'), null, 'and can be picked');
    optionNamed(small.name).click();
    let list = app.get('userMeals')[0].ingredients;
    assertEqual(list.length, 1);
    assertEqual(list[0], { ingredientId: small.id, grams: servingGramsFor(small) }, 'it starts at its own serving size');
    assertEqual(addInput.value, '', 'the box is cleared for the next ingredient');
    assertEqual(options().length, 0, 'and the list closes');

    // Another name for a food finds it, and the row says which name matched.
    // The alias is one no ingredient goes by as its own name, and one that
    // few enough foods share for this food to be among the matches in view.
    const namedLike = text => ingredients.some(i => matchesQuery(i.name, text));
    const inViewFor = (food, text) => searchItems(ingredients, text, { limit: 8 })
      .some(hit => hit.item.id === food.id && hit.via.length > 0);
    const usableAlias = food => (Array.isArray(food.aliases) ? food.aliases : [])
      .find(a => typeof a === 'string' && a.trim() && !namedLike(a) && inViewFor(food, a));
    const aliased = ingredients.find(i => unique(i) && usableAlias(i));
    assert(aliased, 'some ingredient is found by an alias that no ingredient name matches');
    const alias = usableAlias(aliased);
    typeInto(app, addInput, alias, { commit: false });
    const viaAlias = optionNamed(aliased.name);
    assert(viaAlias, `typing "${alias}" offers "${aliased.name}"`);
    assert(viaAlias.querySelector('.meal-add-option-sub').textContent.includes('also:'), 'the option names the alias that matched');

    // The keyboard works the list: Enter takes the highlighted option.
    typeInto(app, addInput, small.name, { commit: false });
    assert(options().some(o => o.getAttribute('aria-selected') === 'true'), 'an option is highlighted');
    assertEqual(addInput.getAttribute('aria-expanded'), 'true');
    addInput.dispatchEvent(new app.win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    list = app.get('userMeals')[0].ingredients;
    assertEqual(list.length, 2, 'Enter adds the highlighted ingredient');
    typeInto(app, addInput, small.name, { commit: false });
    addInput.dispatchEvent(new app.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assertEqual(options().length, 0, 'Escape closes the list');
    assertEqual(addInput.getAttribute('aria-expanded'), 'false');

    // With a restriction on, a food it rules out is listed greyed with the reason.
    const vegan = passingIngredientIds(ingredients, ['vegan']);
    const meat = ingredients.find(i => unique(i) && (i.contains || []).includes('meat')
      && searchItems(ingredients, i.name, { limit: 40 }).filter(hit => vegan.has(hit.item.id)).length < 4);
    const plant = ingredients.find(i => unique(i) && vegan.has(i.id) && i.food_group === 'Vegetables');
    assert(meat && plant, 'the dataset has a meat and a vegetable a vegan can eat');
    app.set({ restrictions: ['vegan'] });
    typeInto(app, addInput, meat.name, { commit: false });
    const barred = optionNamed(meat.name);
    assert(barred, 'the restricted food is still listed');
    assertEqual(barred.getAttribute('aria-disabled'), 'true');
    assert(barred.classList.contains('is-restricted'), 'it is marked as restricted');
    assert(/Vegan/.test(barred.querySelector('.meal-add-option-sub').textContent), 'the reason names the restriction');
    const before = app.get('userMeals');
    barred.click();
    assert(app.get('userMeals') === before, 'pressing it adds nothing');
    typeInto(app, addInput, plant.name, { commit: false });
    assertEqual(optionNamed(plant.name).getAttribute('aria-disabled'), null, 'an allowed food is offered as usual');
    optionNamed(plant.name).click();
    assertEqual(app.get('userMeals')[0].ingredients.at(-1).ingredientId, plant.id);

    // A restricted food stays listed even when enough allowed foods match to
    // fill the list by themselves: it is what was typed, so leaving it out
    // would read as "not in the data". What can be picked still comes first.
    const crowded = ingredients.find((i) => {
      if (!unique(i) || vegan.has(i.id)) return false;
      const hits = searchItems(ingredients, i.name, { limit: 40 });
      return hits.length > 0 && hits[0].item.id === i.id
        && hits.filter(hit => vegan.has(hit.item.id)).length >= 8;
    });
    assert(crowded, 'some food a vegan cannot eat shares its name with eight or more they can');
    typeInto(app, addInput, crowded.name, { commit: false });
    const shown = options();
    assertEqual(shown.length, 8, 'the list is full');
    const kept = optionNamed(crowded.name);
    assert(kept, `"${crowded.name}" is still listed although eight allowed foods match`);
    assertEqual(kept.getAttribute('aria-disabled'), 'true');
    assert(/Vegan/.test(kept.querySelector('.meal-add-option-sub').textContent), 'with the reason');
    const greyedFrom = shown.findIndex(o => o.getAttribute('aria-disabled') === 'true');
    assert(greyedFrom >= 6, 'at least six of the eight places go to foods that can be picked');
    assert(shown.slice(greyedFrom).every(o => o.getAttribute('aria-disabled') === 'true'),
      'everything that can be picked is listed before what cannot');
    assert(shown.find(o => o.getAttribute('aria-selected') === 'true') === shown[0], 'the first option is the highlighted one');
    typeInto(app, addInput, '', { commit: false });

    // A restricted food already in a meal is flagged on its row.
    app.set({ restrictions: [] });
    typeInto(app, addInput, meat.name, { commit: false });
    optionNamed(meat.name).click();
    assertEqual(card.querySelectorAll('.meal-ingredient-flag').length, 0, 'no flag without a restriction');
    app.set({ restrictions: ['vegan'] });
    const rows = [...card.querySelectorAll('.meal-ingredient')];
    const stored = app.get('userMeals')[0].ingredients;
    assertEqual(rows.length, stored.length);
    rows.forEach((row, index) => {
      const flag = row.querySelector('.meal-ingredient-flag');
      assertEqual(!!flag, !vegan.has(stored[index].ingredientId), `row ${index} is flagged exactly when Vegan rules it out`);
      if (flag) assert(/Vegan/.test(flag.title), 'the flag says why');
    });
    assertEqual(stored.at(-1).ingredientId, meat.id);
    assert(rows.at(-1).querySelector('.meal-ingredient-flag'), 'the meat row is flagged');
    app.set({ restrictions: [] });
    assertEqual(card.querySelectorAll('.meal-ingredient-flag').length, 0);
    app.assertHealthy('after using the add-ingredient box');
  });
});

test('a card\'s name, description and tags are edited in place, and it collapses', async () => {
  await withApp({}, async (app) => {
    openSection(app, 'section-your-meals');
    app.set({ userMeals: [] });
    assert(!app.$('#section-your-meals .meal-builder-empty').hidden, 'the empty note shows with no meals');
    app.click('#section-your-meals .meal-builder-add');
    const id = app.get('userMeals')[0].id;
    const card = cardFor(app, id);
    assert(app.$('#section-your-meals .meal-builder-empty').hidden, 'and goes once there is a meal');
    const meal = () => app.get('userMeals')[0];
    const nameInput = card.querySelector('.meal-name');
    assert(app.doc.activeElement === nameInput, 'a new meal is ready to be named');

    typeInto(app, nameInput, '  Lunch bowl  ');
    assertEqual(meal().name, 'Lunch bowl', 'the name is saved trimmed');
    typeInto(app, nameInput, '   ');
    assertEqual(meal().name, 'Lunch bowl', 'an empty name is refused');
    assertEqual(nameInput.value, 'Lunch bowl', 'and the old one is shown again');

    const notes = card.querySelector('.meal-description');
    typeInto(app, notes, 'Quick weekday lunch');
    assertEqual(meal().notes, 'Quick weekday lunch');
    typeInto(app, notes, '');
    assert(!('notes' in meal()), 'clearing the description removes it');

    const tagInput = card.querySelector('.meal-tag-input');
    const pressKey = key => tagInput.dispatchEvent(new app.win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    tagInput.value = '#keto';
    pressKey('Enter');
    tagInput.value = 'keto';
    pressKey('Enter');
    tagInput.value = 'quick';
    pressKey(',');
    assertEqual(meal().tags, ['keto', 'quick'], 'tags are added once each, without the #');
    assertEqual([...card.querySelectorAll('.meal-tag-label')].map(el => el.textContent), ['keto', 'quick']);
    card.querySelector('.meal-tag-remove').click();
    assertEqual(meal().tags, ['quick']);

    assert(cardFor(app, id) === card && card.querySelector('.meal-name') === nameInput, 'none of this rebuilt the card');

    const toggle = card.querySelector('.meal-card-collapse');
    toggle.click();
    assertEqual(card.dataset.collapsed, 'true');
    assertEqual(toggle.getAttribute('aria-expanded'), 'false');
    assertEqual(app.win.getComputedStyle(card.querySelector('.meal-card-body')).display, 'none', 'a collapsed card hides its body');
    toggle.click();
    assertEqual(card.dataset.collapsed, 'false');
    app.assertHealthy('after editing a card');
  });
});

test('markup in stored meals is shown as text and unusable numbers are read as nothing', async () => {
  await withApp({}, async (app) => {
    const foods = pickFoods(app);
    const evil = '<img src=x onerror="window.__mealsPwned=1"><b>bold</b>';
    openSection(app, 'section-your-meals');
    app.set({ userMeals: [
      {
        id: 'e2e-evil', name: evil, notes: evil, tags: [evil], servings: '<b>2</b>', yield_grams: evil,
        ingredients: [
          { ingredientId: foods[0].id, grams: evil },
          { ingredientId: evil, grams: 50 },
          { ingredientId: foods[1].id, grams: 40 },
        ],
      },
      { id: 'e2e-evil-remix', name: evil, tags: [evil], ingredients: [], ingredient_categories: [evil, foods[2].category] },
    ] });
    await app.settle(100);
    const section = app.$('#section-your-meals');
    assertEqual(section.querySelectorAll('img, b, script').length, 0, 'no element was created from stored text');
    assertEqual(app.win.__mealsPwned, undefined, 'and nothing in it ran');

    const card = cardFor(app, 'e2e-evil');
    assertEqual(card.querySelector('.meal-name').value, evil, 'the name is shown as typed');
    assertEqual(card.querySelector('.meal-tag-label').textContent, evil);
    assertEqual(card.querySelectorAll('.meal-ingredient').length, 3);
    assert(card.querySelectorAll('.meal-ingredient')[1].classList.contains('is-missing'), 'an unknown ingredient id is a removable row');
    assertEqual(card.querySelector('.meal-ingredient-grams-input').value, '0', 'a weight that is not a number reads as zero');
    assertEqual(card.querySelector('.meal-servings').value, '1', 'servings that are not a number read as one');
    assertEqual(card.querySelector('.meal-yield').value, '', 'a finished weight that is not a number is ignored');
    // Only the 40 g of the second food counts.
    assertClose(statOf(card, 'net_carbs'), foods[1].net_carbs * 0.4, 1e-6);
    assertClose(statOf(card, 'calories'), foods[1].calories * 0.4, 1e-6);

    const remix = cardFor(app, 'e2e-evil-remix');
    assertEqual(remix.querySelectorAll('.meal-static-cat').length, 2);
    assertEqual(remix.querySelector('.meal-static-cat').textContent, evil);
    assert(remix.querySelector('.meal-stats-note'), 'a category remix is labelled as an estimate');
    assert(remix.querySelector('.meal-stat[data-stat="net_carbs"]'), 'and still shows per-serving figures');
    app.assertHealthy('with markup in stored meals');
  });
});

test('the day plan adds up its entries, tracks the net-carb target and survives missing items', async () => {
  await withApp({}, async (app) => {
    const foods = pickFoods(app);
    const meal = plate(foods, 2);
    const ingredients = app.fm.getIngredients();
    app.set({ userMeals: [meal], dayPlan: { entries: [] }, dayTargets: null });
    const section = await dayPlanSection(app);
    const badge = section.querySelector('.day-plan-badge');
    assert(badge.hidden, 'no badge on an empty day');
    assert(!section.querySelector('.day-empty').hidden, 'the empty note shows');

    addToDay(app.state, 'ingredient', foods[0].id, 1.5);
    addToDay(app.state, 'ingredient', foods[1].id, 2);
    addToDay(app.state, 'meal', MEAL_ID, 1);
    const mealAgg = () => aggregateUserMeal(app.get('userMeals')[0], ingredients);

    const check = (label) => {
      const expected = expectedDay(app, dayEntries(app.get('dayPlan')), (app.get('userMeals') || []).length ? mealAgg() : null);
      const shown = shownDay(section);
      for (const nutrient of DAY_NUTRIENTS) {
        assertClose(shown[nutrient], expected[nutrient], 1e-6, `${label}: ${nutrient}`);
      }
      const rows = [...section.querySelectorAll('.day-entry-figures')];
      const fromRows = rows.reduce((sum, el) => sum + Number(el.dataset.netCarbs), 0);
      assertClose(shown.net_carbs, fromRows, 1e-6, `${label}: net carbs equal the sum of the rows`);
      const kcalFromRows = rows.reduce((sum, el) => sum + Number(el.dataset.calories), 0);
      assertClose(shown.calories, kcalFromRows, 1e-6, `${label}: calories equal the sum of the rows`);
      return expected;
    };

    let expected = check('three entries');
    assertEqual(section.querySelectorAll('.day-entry').length, 3);
    assert(expected.net_carbs > 1, 'the day has net carbs to budget');
    assert(!badge.hidden, 'the header shows the running net carbs');

    // Against the keto daily limit while the day has no target of its own.
    // The amount left or over is checked as a number against an independent
    // sum, and the sentence against that number, so a difference in the last
    // binary digit cannot flip a rounded figure.
    const budget = section.querySelector('.day-budget');
    const format = NUTRIENT_META.net_carbs.format;
    const checkBudget = (target, label) => {
      assertEqual(Number(budget.dataset.target), target, `${label}: target`);
      const over = expected.net_carbs > target;
      assertClose(Number(budget.dataset.left), over ? 0 : target - expected.net_carbs, 1e-6, `${label}: left`);
      assertClose(Number(budget.dataset.over), over ? expected.net_carbs - target : 0, 1e-6, `${label}: over`);
      assertEqual(section.querySelector('.day-budget-left').textContent,
        over ? `${format(Number(budget.dataset.over))} over` : `${format(Number(budget.dataset.left))} left`, `${label}: wording`);
      assertEqual(budget.classList.contains('is-over'), over, `${label}: marked when over`);
      assertEqual(badge.classList.contains('is-over'), over, `${label}: badge marked when over`);
    };
    const daily = resolveKetoSettings(app.get('ketoSettings')).dailyNetCarbs;
    checkBudget(daily, 'keto daily limit');

    // A target of the day's own: first one the day is over, then one it is under.
    const targetInput = section.querySelector('.day-target-input[data-target-key="net_carbs"]');
    typeInto(app, targetInput, expected.net_carbs / 2);
    let own = app.get('dayTargets').net_carbs;
    assert(own > 0 && own < expected.net_carbs, 'the typed target is stored');
    checkBudget(own, 'own target, over');
    typeInto(app, targetInput, expected.net_carbs * 2);
    own = app.get('dayTargets').net_carbs;
    assert(own > expected.net_carbs, 'the larger target is stored');
    checkBudget(own, 'own target, under');
    typeInto(app, targetInput, '');
    assertEqual(app.get('dayTargets'), null, 'emptying the only target goes back to the keto limit');
    assertEqual(Number(budget.dataset.target), daily);

    // An optional target shows against its total.
    typeInto(app, section.querySelector('.day-target-input[data-target-key="protein"]'), 150);
    assertEqual(app.get('dayTargets').protein, 150);
    assert(/150/.test(section.querySelector('.day-total[data-nutrient="protein"] .day-total-target').textContent));

    // Stepping and typing servings updates in place.
    const firstRow = section.querySelector('.day-entry');
    const plus = firstRow.querySelector('.day-step[data-step="1"]');
    plus.focus();
    plus.click();
    assertEqual(dayEntries(app.get('dayPlan'))[0].servings, 1.75, '+ adds a quarter serving');
    assert(section.querySelector('.day-entry') === firstRow && app.doc.activeElement === plus, 'the row is not rebuilt and + keeps focus');
    assertEqual(firstRow.querySelector('.day-servings').value, '1.75');
    firstRow.querySelector('.day-step[data-step="-1"]').click();
    firstRow.querySelector('.day-step[data-step="-1"]').click();
    assertEqual(dayEntries(app.get('dayPlan'))[0].servings, 1.25);
    typeInto(app, firstRow.querySelector('.day-servings'), '0.5');
    assertEqual(dayEntries(app.get('dayPlan'))[0].servings, 0.5);
    typeInto(app, firstRow.querySelector('.day-servings'), 'abc');
    assertEqual(dayEntries(app.get('dayPlan'))[0].servings, 0.5, 'junk keeps the previous amount');
    expected = check('after changing servings');

    // Editing the meal changes the day with it.
    app.set({ userMeals: [{ ...meal, servings: 1 }] });
    const doubled = check('after the meal became one serving');
    assert(doubled.net_carbs > expected.net_carbs, 'a bigger serving of the meal raises the day');

    // The same totals whatever the map is showing.
    for (const level of ['category', 'meal', 'individual']) {
      app.set({ viewLevel: level });
      await app.settle(250);
      check(`at the ${level} level`);
    }

    // An entry that points at nothing is listed, not counted, and removable.
    const ghostId = 'ghost"><i>x</i>';
    app.set({ dayPlan: { entries: [...app.get('dayPlan').entries,
      { id: ghostId, refType: 'meal', refId: '<i>no such meal</i>', servings: 3 }] } });
    assertEqual(section.querySelectorAll('i').length, 0, 'ids are shown as text');
    const ghost = [...section.querySelectorAll('.day-entry')].find(el => el.dataset.entryId === ghostId);
    assert(ghost && ghost.classList.contains('is-missing'), 'the entry is listed as unavailable');
    assert(ghost.querySelector('.day-entry-note').textContent.includes('<i>no such meal</i>'));
    check('with an unavailable entry');
    ghost.querySelector('.day-entry-remove').click();
    assertEqual(dayEntries(app.get('dayPlan')).length, 3);

    // The same for a food that has left the data; the note says which it is.
    app.set({ dayPlan: { entries: [...app.get('dayPlan').entries,
      { id: 'ghost-food', refType: 'ingredient', refId: 'no-such-food', servings: 2 }] } });
    const ghostFood = [...section.querySelectorAll('.day-entry')].find(el => el.dataset.entryId === 'ghost-food');
    assert(ghostFood && ghostFood.classList.contains('is-missing'), 'a food that no longer exists is listed as unavailable');
    assert(ghostFood.querySelector('.day-entry-note').textContent.includes('no longer in the food data'),
      ghostFood.querySelector('.day-entry-note').textContent);
    assert(!ghostFood.querySelector('.day-servings'), 'an unavailable entry has no servings to change');
    check('with an unavailable food');
    ghostFood.querySelector('.day-entry-remove').click();
    assertEqual(dayEntries(app.get('dayPlan')).length, 3);

    // Deleting the meal leaves its entry behind as unavailable.
    app.set({ userMeals: [] });
    assertEqual(section.querySelectorAll('.day-entry.is-missing').length, 1);
    check('after the meal was deleted');

    // The add box finds foods and the user's meals.
    app.set({ userMeals: [meal] });
    const addInput = section.querySelector('.day-add-input');
    const optionNamed = name => [...section.querySelectorAll('.meal-add-option')]
      .find(o => o.querySelector('.meal-add-option-name').textContent === name);
    typeInto(app, addInput, meal.name, { commit: false });
    assert(optionNamed(meal.name), 'the user\'s meal is offered by name');
    typeInto(app, addInput, foods[2].name, { commit: false });
    assert(optionNamed(foods[2].name), 'a food is offered by name');
    optionNamed(foods[2].name).click();
    const added = dayEntries(app.get('dayPlan')).at(-1);
    assertEqual([added.refType, added.servings], ['ingredient', 1], 'picking adds one serving');
    check('after adding from the search box');

    // Clear day asks first.
    const count = dayEntries(app.get('dayPlan')).length;
    section.querySelector('.day-clear').click();
    assertEqual(dayEntries(app.get('dayPlan')).length, count, 'the first press only asks');
    assert(!section.querySelector('.day-clear-confirm').hidden, 'the question is shown');
    section.querySelector('.day-clear-no').click();
    assertEqual(dayEntries(app.get('dayPlan')).length, count, '"Keep" keeps the day');
    section.querySelector('.day-clear').click();
    section.querySelector('.day-clear-yes').click();
    assertEqual(dayEntries(app.get('dayPlan')), [], 'confirming empties the day');
    assert(!section.querySelector('.day-empty').hidden && badge.hidden, 'and the section is back to empty');
    assertEqual(Number(budget.dataset.value), 0);
    app.assertHealthy('after a day of edits');
  });
});

test('potassium and magnesium are shown with how many foods the figure covers', async () => {
  await withApp({}, async (app) => {
    const foods = pickFoods(app);
    // Known for two of the three foods, in the form attachMicronutrients
    // leaves them at boot (a field that is absent means "no data").
    foods[0].potassium = 400; foods[0].magnesium = 30;
    foods[1].potassium = 100; delete foods[1].magnesium;
    delete foods[2].potassium; delete foods[2].magnesium;

    openSection(app, 'section-your-meals');
    app.set({ userMeals: [plate(foods, 2)], dayPlan: { entries: [] }, dayTargets: null });
    const card = cardFor(app, MEAL_ID);
    const micro = name => card.querySelector(`.meal-stat-micro[data-stat="${name}"]`);
    // Per serving: half of 120 g of the first food and 30 g of the second.
    assert(micro('potassium') && micro('magnesium'), 'the card lists both');
    assertClose(Number(micro('potassium').dataset.value), (400 * 1.2 + 100 * 0.3) / 2, 1e-6);
    assert(micro('potassium').textContent.includes('from 2 of 3 ingredients'), micro('potassium').textContent);
    assertClose(Number(micro('magnesium').dataset.value), (30 * 1.2) / 2, 1e-6);
    assert(micro('magnesium').textContent.includes('from 1 of 3 ingredients'), micro('magnesium').textContent);

    const section = await dayPlanSection(app);
    addToDay(app.state, 'meal', MEAL_ID, 2); // two servings: the whole recipe
    addToDay(app.state, 'ingredient', foods[2].id, 1); // a food with no data
    const total = name => section.querySelector(`.day-total[data-nutrient="${name}"]`);
    assertClose(Number(total('potassium').dataset.value), 400 * 1.2 + 100 * 0.3, 1e-6);
    assertEqual([total('potassium').dataset.known, total('potassium').dataset.total], ['2', '4']);
    assert(total('potassium').textContent.includes('from 2 of 4 foods'), total('potassium').textContent);
    assertClose(Number(total('magnesium').dataset.value), 30 * 1.2, 1e-6);
    assertEqual([total('magnesium').dataset.known, total('magnesium').dataset.total], ['1', '4']);

    // With no data at all the day says so instead of printing a zero.
    app.set({ dayPlan: { entries: [] } });
    addToDay(app.state, 'ingredient', foods[2].id, 1);
    assertEqual(total('potassium').dataset.known, '0');
    assert(total('potassium').textContent.includes('no data'), total('potassium').textContent);
    assertEqual(total('potassium').querySelector('.day-total-value').textContent, '—');
    app.assertHealthy('with optional nutrients');
  });
});

test('"Add to today" on a meal card puts one serving in the day plan', async () => {
  await withApp({}, async (app) => {
    const foods = pickFoods(app);
    openSection(app, 'section-your-meals');
    app.set({ userMeals: [plate(foods, 2), { id: 'e2e-empty', name: 'Empty', ingredients: [], tags: [] }], dayPlan: { entries: [] } });
    const card = cardFor(app, MEAL_ID);
    const button = card.querySelector('.meal-add-today');
    assertEqual(card.querySelector('.meal-today-status').textContent, '');
    button.click();
    button.click();
    const entries = dayEntries(app.get('dayPlan'));
    assertEqual(entries.map(e => [e.refType, e.refId, e.servings]), [['meal', MEAL_ID, 2]], 'two presses are two servings of one entry');
    assertEqual(card.querySelector('.meal-today-status').textContent, 'In today: 2 servings');
    assert(cardFor(app, 'e2e-empty').querySelector('.meal-add-today').disabled, 'a meal with nothing in it cannot be added');

    // Deleting a meal asks first, on the card itself.
    const question = card.querySelector('.meal-delete-confirm');
    assert(question.hidden, 'no question until × is pressed');
    card.querySelector('.meal-delete').click();
    assert(!question.hidden, 'the first press only asks');
    assertEqual(app.get('userMeals').length, 2);
    // The meal is on today's plan, and deleting it would take it off the day's total.
    const asked = question.querySelector('.meal-delete-question').textContent;
    assert(asked.includes("on today's plan (2 servings)") && asked.includes('stop counting'), `the question says so: ${asked}`);
    const other = cardFor(app, 'e2e-empty');
    other.querySelector('.meal-delete').click();
    assertEqual(other.querySelector('.meal-delete-question').textContent, 'Delete this meal?', 'a meal not on the plan is simply asked about');
    other.querySelector('.meal-delete-no').click();
    card.querySelector('.meal-delete-no').click();
    assert(question.hidden, '"Keep" puts the question away');
    assertEqual(app.get('userMeals').length, 2);
    card.querySelector('.meal-delete').click();
    card.querySelector('.meal-delete-yes').focus();
    card.querySelector('.meal-delete-yes').click();
    assertEqual(app.get('userMeals').map(m => m.id), ['e2e-empty'], 'confirming deletes that meal only');
    assert(!card.isConnected, 'and its card is gone');
    assert(app.doc.activeElement === app.$('#section-your-meals .meal-builder-add'),
      'the keyboard is left on "+ New meal", not on a button that no longer exists');
    assertEqual(dayEntries(app.get('dayPlan')).length, 1, 'the day keeps its entry for the deleted meal');
    app.assertHealthy('after adding a meal to today and deleting it');
  });
});

test('the add box of the day plan offers the app\'s meals, after the foods that match as well', async () => {
  await withApp({}, async (app) => {
    const ingredients = app.fm.getIngredients();
    const shipped = await shippedMealAggregates(app);
    assert(shipped.length > 0, 'the app plots meals of its own');
    const byId = new Map(shipped.map(meal => [String(meal.id), meal]));
    app.set({ userMeals: [], dayPlan: { entries: [] }, dayTargets: null, restrictions: [] });
    const ownAggregate = (id) => {
      const own = (app.get('userMeals') || []).find(candidate => String(candidate.id) === String(id));
      return own ? aggregateUserMeal(own, ingredients) : null;
    };
    const section = await ownDayPlanSection(app, {
      getMealAggregate: id => byId.get(String(id)) || ownAggregate(id),
      getMeals: () => shipped,
    });
    const addInput = section.querySelector('.day-add-input');
    const options = () => [...section.querySelectorAll('.meal-add-option')];
    const refOf = option => `${option.dataset.kind}:${option.dataset.refId}`;

    // A meal typed by its own name is the first option; picking it adds one serving.
    const meal = mealFoundByName(shipped, ingredients);
    assert(meal, 'some meal is the best match for its own name');
    typeInto(app, addInput, meal.name, { commit: false });
    assert(options().length > 0, `typing "${meal.name}" lists something`);
    assertEqual(refOf(options()[0]), `meal:${meal.id}`, 'the meal leads the list');
    const sub = options()[0].querySelector('.meal-add-option-sub').textContent;
    assert(sub.includes('serving') && sub.includes('net carbs'), sub);
    assertEqual(sub.includes('estimate'), meal.isEstimate !== false, 'an estimated meal is labelled as one');
    options()[0].click();
    assertEqual(dayEntries(app.get('dayPlan')).map(e => [e.refType, e.refId, e.servings]), [['meal', String(meal.id), 1]]);
    assertClose(Number(section.querySelector('.day-budget').dataset.value), netCarbsPerServing(meal), 1e-6,
      'the day counts one serving of the meal as the map shows it');
    const row = section.querySelector('.day-entry');
    assertEqual(row.querySelector('.day-entry-name').textContent, meal.name);
    assertEqual(row.querySelector('.day-entry-kind').textContent.includes('estimate'), meal.isEstimate !== false);
    app.set({ dayPlan: { entries: [] } });

    // A word that starts the names of foods and of meals alike: every option
    // is at least as good a match as the one after it, and on an equal match
    // the foods come before the app's meals, so "egg" still offers the egg.
    const scoresFor = candidate => ({
      ingredient: new Map(searchItems(ingredients, candidate, { limit: 0 }).map(hit => [String(hit.item.id), hit.score])),
      meal: new Map(searchItems(shipped, candidate, { limit: 0 }).map(hit => [String(hit.item.id), hit.score])),
    });
    const firstWords = [...new Set(ingredients
      .map(i => String(i.name).split(/[^A-Za-z]+/)[0].toLowerCase())
      .filter(candidate => candidate.length >= 3))].slice(0, 400);
    let word = null;
    let scores = null;
    for (const candidate of firstWords) {
      const found = scoresFor(candidate);
      const best = Math.max(0, ...found.ingredient.values());
      const foodsAtBest = [...found.ingredient.values()].filter(score => score === best).length;
      const mealsAtBest = [...found.meal.values()].filter(score => score === best).length;
      const mealsAbove = [...found.meal.values()].filter(score => score > best).length;
      if (best > 0 && foodsAtBest >= 1 && foodsAtBest <= 5 && mealsAtBest >= 1 && mealsAbove === 0) {
        word = candidate;
        scores = found;
        break;
      }
    }
    assert(word, 'some word starts the names of a few foods and of at least one meal');
    typeInto(app, addInput, word, { commit: false });
    const listed = options().map(option => ({
      kind: option.dataset.kind,
      score: scores[option.dataset.kind].get(option.dataset.refId),
      ref: refOf(option),
    }));
    assert(listed.length > 0 && listed.every(o => o.score > 0), `every option for "${word}" is a match: ${JSON.stringify(listed)}`);
    assert(listed.some(o => o.kind === 'ingredient') && listed.some(o => o.kind === 'meal'),
      `"${word}" lists foods and meals: ${JSON.stringify(listed)}`);
    for (let i = 1; i < listed.length; i++) {
      const prev = listed[i - 1];
      const here = listed[i];
      assert(prev.score >= here.score, `"${word}": ${prev.ref} is listed above the better match ${here.ref}`);
      assert(!(prev.score === here.score && prev.kind === 'meal' && here.kind === 'ingredient'),
        `"${word}": the meal ${prev.ref} is listed above the food ${here.ref}, which matches as well`);
    }
    assertEqual(listed[0].kind, 'ingredient', 'a food leads when it matches as well as any meal');

    // The user's own meal goes ahead of both on an equal match.
    // Named as the best food is, so the two match the word exactly as well.
    const foods = pickFoods(app);
    const bestFood = ingredients.find(i => `ingredient:${i.id}` === listed[0].ref);
    const ownName = bestFood.name;
    const aliases = Array.isArray(bestFood.aliases) ? bestFood.aliases : [];
    app.set({ userMeals: [{ ...plate(foods, 1), name: ownName, aliases }] });
    const ownScore = (searchItems([{ id: MEAL_ID, name: ownName, aliases }], word, { limit: 1 })[0] || {}).score;
    assertEqual(ownScore, listed[0].score, 'the test meal matches the word as well as the best food');
    typeInto(app, addInput, word, { commit: false });
    assertEqual(refOf(options()[0]), `meal:${MEAL_ID}`, 'the user\'s own meal leads');
    assert(options()[0].querySelector('.meal-add-option-sub').textContent.includes('your meal'));
    app.assertHealthy('after adding meals from the search box');
  });
});

test('without a meal list from the app, the add box of the day plan finds the hand-written meals itself', async () => {
  await withApp({}, async (app) => {
    const ingredients = app.fm.getIngredients();
    const shipped = await shippedMealAggregates(app);
    const byId = new Map(shipped.map(meal => [String(meal.id), meal]));
    const written = (await loadData('src/data/meals.json')).filter(meal => meal && byId.has(String(meal.id)));
    const meal = mealFoundByName(written, ingredients);
    assert(meal, 'some hand-written meal is plotted and is the best match for its own name');

    app.set({ userMeals: [], dayPlan: { entries: [] }, restrictions: [] });
    const section = await ownDayPlanSection(app, { getMealAggregate: id => byId.get(String(id)) || null });
    const addInput = section.querySelector('.day-add-input');
    const optionFor = id => [...section.querySelectorAll('.meal-add-option')]
      .find(option => option.dataset.kind === 'meal' && option.dataset.refId === String(id));

    typeInto(app, addInput, meal.name, { commit: false });
    assert(!optionFor(meal.id), 'the meal names are not read before the box is first used');
    await app.waitFor(() => optionFor(meal.id), { label: `"${meal.name}" to be offered once the meal names have been read` });
    assertEqual(addInput.value, meal.name, 'what was typed is left alone while the list fills in');
    optionFor(meal.id).click();
    assertEqual(dayEntries(app.get('dayPlan')).map(e => [e.refType, e.refId, e.servings]), [['meal', String(meal.id), 1]]);
    assertClose(Number(section.querySelector('.day-budget').dataset.value), netCarbsPerServing(byId.get(String(meal.id))), 1e-6);

    // A meal the app cannot put numbers to is not offered at all.
    const unknown = written.find(other => other.id !== meal.id);
    if (unknown) {
      byId.delete(String(unknown.id));
      typeInto(app, addInput, unknown.name, { commit: false });
      assert(!optionFor(unknown.id), 'a meal without an aggregate is left out');
    }
    app.assertHealthy('after finding a shipped meal without a meal list');
  });
});
