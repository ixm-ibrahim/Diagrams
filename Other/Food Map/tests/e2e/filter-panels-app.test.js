/* The filter panels and the chip rail inside the running app: what a click
 * writes into the app's state and what the chips show back. Panel-by-panel
 * rendering checks are in filter-panels.test.js. */

import { test, assert, assertEqual } from '../lib/harness.js';
import { withApp } from '../lib/app-driver.js';
import { KETO_DEFAULTS, RULE_FILTERS, RULE_FILTER_KEYS, resolveKetoSettings } from '../../src/core/keto.js';
import { DIETARY_RESTRICTIONS } from '../../src/core/restrictions.js';
import { DIETS, TAGS, FOOD_GROUPS } from '../../src/data/schema.js';
import { MEAL_SOURCE_DEFAULTS, resolveMealSources } from '../../src/ui/meal-sources.js';

/* The Meal sources section as the app shows it. A build of the app that does
 * not mount the section gets the same module mounted into its own page
 * (imported in the app's realm, on the app's state), so the control is
 * exercised against the real state either way. */
async function mealSourcesSection(app) {
  let section = app.$('#section-meal-sources');
  if (!section) {
    const mod = await app.win.eval('import("/src/ui/meal-sources.js")');
    mod.mountMealSources(app.$('#rail-left .rail-sections'), { state: app.state });
    section = app.$('#section-meal-sources');
  }
  assert(section, 'the Meal sources section exists in the left rail');
  return section;
}

const chip = (app, kind, value) => app.$$('#active-filters .active-filter-chip')
  .find(li => li.dataset.kind === kind && (value === undefined || li.dataset.value === String(value))) || null;
const chipKinds = (app) => app.$$('#active-filters .active-filter-chip').map(li => li.dataset.kind);
const chipLabel = (li) => li.querySelector('.active-filter-chip-label').textContent.trim();

test('Meal sources: ticking a source writes state.mealSources', async () => {
  await withApp({ state: { viewLevel: 'meal' } }, async (app) => {
    const section = await mealSourcesSection(app);
    assertEqual(section.hidden, false, 'shown at Meals level');
    const box = (key) => section.querySelector(`input[data-source="${key}"]`);
    const keys = Object.keys(MEAL_SOURCE_DEFAULTS);
    for (const key of keys) assert(box(key), `there is a checkbox for "${key}"`);

    const before = resolveMealSources(app.get('mealSources'));
    assertEqual(keys.map(k => box(k).checked), keys.map(k => before[k]), 'the boxes show the state');

    box('cookbook').click();
    await app.settle();
    assertEqual(app.get('mealSources'), { ...before, cookbook: !before.cookbook }, 'one click flips one source');
    app.assertHealthy('after switching a meal source');

    app.set({ mealSources: { ...before, mine: !before.mine } });
    await app.settle();
    assertEqual(box('mine').checked, !before.mine, 'the box follows a change made elsewhere');
    assertEqual(box('cookbook').checked, before.cookbook);

    app.set({ mealSources: { ...before } });
    app.set({ viewLevel: 'individual' });
    await app.settle();
    assertEqual(section.hidden, true, 'hidden outside Meals level');
    app.assertHealthy('after leaving Meals level');
  });
});

test('Diet & cuisine: the keto limit field writes ketoSettings', async () => {
  await withApp({ state: { viewLevel: 'meal' } }, async (app) => {
    const input = app.$('.diet-keto-limit-input');
    assert(input, 'the keto limit field is in the Diet & cuisine section');
    assert(input.closest('.diet-cuisine-item').querySelector('input[data-kind="diet"][data-value="keto"]'),
      'beside the Keto checkbox');
    const inForce = () => resolveKetoSettings(app.get('ketoSettings')).perMealNetCarbs;
    assertEqual(Number(input.value), inForce(), 'the field shows the limit in force');

    const type = (text) => {
      input.value = text;
      input.dispatchEvent(new app.win.Event('change', { bubbles: true }));
    };
    // Not the default (that would be stored as "no override") and not the
    // value already in force.
    const wanted = [4, 3, 2].map(step => KETO_DEFAULTS.perMealNetCarbs + step).find(v => v !== inForce());
    type(String(wanted));
    await app.settle();
    assertEqual((app.get('ketoSettings') || {}).perMealNetCarbs, wanted, 'written to state.ketoSettings.perMealNetCarbs');
    assertEqual(inForce(), wanted);
    app.assertHealthy('after changing the keto limit');

    type('100000');
    await app.settle();
    const top = resolveKetoSettings({ perMealNetCarbs: 100000 }).perMealNetCarbs;
    assertEqual(inForce(), top, 'an out-of-range entry is clamped by the keto rules');
    assertEqual(Number(input.value), top);

    app.set({ ketoSettings: null });
    await app.settle();
    assertEqual(Number(input.value), KETO_DEFAULTS.perMealNetCarbs, 'back to the default when the override goes');
    app.assertHealthy();
  });
});

test('Segmented controls expose their state with aria-pressed', async () => {
  await withApp({}, async (app) => {
    const pressed = (selector) => app.$$(selector).filter(b => b.getAttribute('aria-pressed') === 'true');

    // Unit toggle.
    const unit = (u) => app.$(`#unit-toggle-slot [data-unit="${u}"]`);
    const current = app.get('nutrientUnit') || '100g';
    const other = current === '100g' ? 'serving' : '100g';
    assertEqual(unit(current).getAttribute('aria-pressed'), 'true');
    assertEqual(unit(other).getAttribute('aria-pressed'), 'false');
    unit(other).click();
    await app.settle();
    assertEqual(app.get('nutrientUnit'), other);
    assertEqual(unit(other).getAttribute('aria-pressed'), 'true', 'the unit just chosen is pressed');
    assertEqual(unit(current).getAttribute('aria-pressed'), 'false', 'the other one is released');
    unit(current).click();
    await app.settle();

    // 3D / Table.
    const views = pressed('#view-toggle .seg-btn');
    assertEqual(views.map(b => b.dataset.value), [app.get('view')], 'exactly the current view is pressed');

    // Camera projection.
    assertEqual(pressed('#view-3d-controls [data-group="cameraMode"]').map(b => b.dataset.value), [app.get('cameraMode')]);

    // Axis labels: one spoken name, on / off through aria-pressed.
    const labels = app.$('#view-3d-controls .axis-labels-toggle');
    const labelsOn = app.get('axisLabelsVisible') !== false;
    assertEqual(labels.getAttribute('aria-label'), 'Axis labels');
    assertEqual(labels.getAttribute('aria-pressed'), String(labelsOn));
    labels.click();
    await app.settle();
    assertEqual(labels.getAttribute('aria-pressed'), String(!labelsOn), 'pressed state follows the click');
    assertEqual(labels.getAttribute('aria-label'), 'Axis labels', 'the name does not change with the state');
    labels.click();
    await app.settle();
    for (const b of app.$$('#view-3d-controls [data-action="snap"]')) {
      assert((b.getAttribute('aria-label') || '').trim(), `snap button "${b.textContent.trim()}" has a spoken name`);
    }

    // Display level: Ingredients | Categories (menu button) | Meals.
    const level = () => ({
      individual: app.$('#view-level button[data-value="individual"]').getAttribute('aria-pressed'),
      category: app.$('#view-level .seg-btn-category').getAttribute('aria-pressed'),
      meal: app.$('#view-level button[data-value="meal"]').getAttribute('aria-pressed'),
    });
    assertEqual(level(), { individual: 'true', category: 'false', meal: 'false' });
    app.set({ viewLevel: 'category' });
    await app.settle();
    assertEqual(level(), { individual: 'false', category: 'true', meal: 'false' });
    const checked = app.$$('.seg-dropdown-item').filter(i => i.getAttribute('aria-checked') === 'true');
    assertEqual(checked.map(i => i.dataset.groupBy), [app.get('categoryGroupBy') || 'category'],
      'the grouping menu marks the grouping in use');

    // A filter section's switches (in the DOM at every level, shown in Meals view).
    const scope = (v) => app.$(`#section-ingredient .filter-scope-toggle [data-scope="${v}"]`);
    assertEqual(scope('any').getAttribute('aria-pressed'), 'true');
    scope('all').click();
    await app.settle();
    assertEqual(app.get('ingredientFilterScope'), 'all');
    assertEqual(scope('all').getAttribute('aria-pressed'), 'true');
    assertEqual(scope('any').getAttribute('aria-pressed'), 'false');
    app.assertHealthy('after using the segmented controls');
  });
});

test('Ingredient filter: the "Right now" line agrees with what the app shows', async () => {
  await withApp({ state: { viewLevel: 'meal' } }, async (app) => {
    const section = app.$('#section-ingredient');
    const reading = section.querySelector('.ingredient-filter-reading');
    const row = section.querySelector('.filter-modes-row');
    const text = () => (reading.hidden ? null : reading.textContent);
    const ingredients = app.fm.getIngredients();
    const listsIngredients = (meal) =>
      (Array.isArray(meal.ingredients) && meal.ingredients.length > 0)
      || (Array.isArray(meal.example_ingredients) && meal.example_ingredients.length > 0);

    assertEqual(row.hidden, false, 'the switches show at Meals level');
    assertEqual(text(), null, 'no line while every food is checked');

    app.set({ ingredientFilter: { excludedIds: [ingredients[0].id] } });
    await app.settle();
    assert(/meals that list the unchecked food are hidden/i.test(text()), `one food unchecked: ${text()}`);

    // "Uncheck all" is the first step of "what can I make with these".
    const bulk = section.querySelector('.ingredient-filter-bulk');
    assertEqual(bulk.textContent.trim(), 'Uncheck all');
    bulk.click();
    await app.settle();
    assertEqual(app.get('ingredientFilter').excludedIds.length, ingredients.length);
    assert(/no food is checked/i.test(text()), `nothing checked: ${text()}`);
    const judgedAndShown = () => {
      const visible = new Set(app.visibleIds());
      return app.dataset().filter(meal => visible.has(meal.id) && listsIngredients(meal)).length;
    };
    const judged = app.dataset().filter(listsIngredients).length;
    assert(judged > 0, 'the Meals view has meals that list ingredients');
    assertEqual(/no meal can match/i.test(text()), judgedAndShown() === 0,
      `with OR the line and the view agree (${text()}; ${judgedAndShown()} of ${judged} shown)`);

    section.querySelector('.filter-match-toggle [data-match="all"]').click();
    await app.settle();
    assertEqual(/every meal is shown/i.test(text()), judgedAndShown() === judged,
      `with AND the line and the view agree (${text()}; ${judgedAndShown()} of ${judged} shown)`);
    app.assertHealthy('after unchecking every food at Meals level');

    /* At Categories level, with one food unchecked the tree says "not this
     * one": AND and "not allowed" do not act there (with nearly every
     * category still holding a checked food, AND would hide every dot), and
     * the line says so. A dot goes only once all its foods are unchecked. */
    app.set({ viewLevel: 'category', categoryGroupBy: 'category', ingredientFilter: { excludedIds: [ingredients[0].id] } });
    await app.settle();
    assertEqual(row.hidden, false, 'the switches are shown at Categories level');
    assertEqual(app.get('ingredientFilterMatch'), 'all', 'Combine is still on AND');
    assert(/most foods are unchecked/i.test(text()), `Categories, AND, one food unchecked: ${text()}`);
    assert(row.classList.contains('is-idle'), 'the switches are marked idle');
    const membersLeft = (dot) => ingredients.some(f => f.category === dot.name && f.id !== ingredients[0].id);
    assertEqual(app.visibleIds().sort(), app.dataset().filter(membersLeft).map(dot => dot.id).sort(),
      'every category with a checked food is shown');
    app.set({ ingredientFilterScope: 'all' });
    await app.settle();
    assertEqual(app.visibleIds().sort(), app.dataset().filter(membersLeft).map(dot => dot.id).sort(),
      'and so with "not allowed" too');
    app.set({ ingredientFilterScope: 'any' });

    // With most foods unchecked the tree says "what I have", and AND acts:
    // a dot must hold every category that still has a checked food.
    const keep = new Set(ingredients.filter(f => f.category).slice(0, 1).map(f => f.id));
    const second = ingredients.find(f => f.category && f.category !== ingredients.find(g => keep.has(g.id)).category);
    keep.add(second.id);
    app.set({ ingredientFilter: { excludedIds: ingredients.map(f => f.id).filter(id => !keep.has(id)) } });
    await app.settle();
    assert(/AND keeps only a dot/i.test(text()), `Categories, AND, most foods unchecked: ${text()}`);
    assertEqual(app.visibleIds().length, 0, 'no single-category dot holds both categories, as the line says');
    section.querySelector('.filter-match-toggle [data-match="any"]').click();
    await app.settle();
    assertEqual(text(), null, 'nothing to say once Combine is back on OR');
    assertEqual(app.visibleIds().length, new Set([...keep].map(id => ingredients.find(f => f.id === id).category)).size,
      'and the two categories with a checked food are back');

    app.set({ viewLevel: 'individual' });
    await app.settle();
    assertEqual(row.hidden, true, 'no switches at Ingredients level');
    app.assertHealthy('after the ingredient filter walk-through');
  });
});

test('Category and food-group switches do at Categories level what their hover text says', async () => {
  await withApp({ state: { viewLevel: 'category', categoryGroupBy: 'category' } }, async (app) => {
    const ingredients = app.fm.getIngredients();
    const groupsOf = new Map();   // category name → the food groups of its foods
    for (const f of ingredients) {
      if (!f.category) continue;
      if (!groupsOf.has(f.category)) groupsOf.set(f.category, new Set());
      groupsOf.get(f.category).add(f.food_group);
    }
    const shown = () => {
      const hidden = app.hiddenIds();
      return app.dataset().filter(dot => !hidden.has(dot.id)).map(dot => dot.name).sort();
    };
    const section = (title) => app.$$('#rail-left .rail-section')
      .find(s => s.querySelector('.rail-section-title').textContent.trim().startsWith(title));

    // Category filter: two categories marked +.
    const pair = [...groupsOf.keys()].sort().slice(0, 2);
    assertEqual(pair.length, 2, 'the data has at least two categories');
    const categories = section('Filter by category');
    const categoryRow = categories.querySelector('.filter-modes-row');
    assertEqual(categoryRow.hidden, false, 'the switches are on screen at Categories level');
    app.set({ categoryFilter: { included: pair, excluded: [] } });
    await app.settle();
    assertEqual(shown(), pair, 'OR keeps the two categories');
    assert(/cannot hold two/i.test(categories.querySelector('.filter-match-toggle').title),
      'the Combine hover text warns about AND at this level');
    categories.querySelector('.filter-match-toggle [data-match="all"]').click();
    await app.settle();
    assertEqual(app.get('categoryFilterMatch'), 'all');
    assertEqual(shown(), [], 'AND: no single-category dot holds both, as the hover text says');
    app.set({ categoryFilter: { included: [], excluded: [] }, categoryFilterMatch: 'any' });
    await app.settle();

    // Food-group filter: two groups marked +, taken from a category that
    // spans two food groups when the data has one.
    const spanning = [...groupsOf.values()].find(set => set.size > 1);
    const groups = spanning ? [...spanning].slice(0, 2) : [...new Set(ingredients.map(f => f.food_group))].sort().slice(0, 2);
    const foodGroups = section('Filter by food group');
    assertEqual(foodGroups.querySelector('.filter-modes-row').hidden, false, 'its switches are on screen too');
    app.set({ foodGroupFilter: { included: groups, excluded: [] }, foodGroupFilterMatch: 'all' });
    await app.settle();
    const inBoth = [...groupsOf.entries()]
      .filter(([, set]) => groups.every(g => set.has(g))).map(([name]) => name).sort();
    assertEqual(shown(), inBoth, 'AND keeps only the dots that hold foods from both groups');
    assert(inBoth.length * 4 < groupsOf.size, `which is almost none of them (${inBoth.length} of ${groupsOf.size})`);
    assert(/almost nothing is shown/i.test(foodGroups.querySelector('.filter-match-toggle').title),
      'and that is what the Combine hover text says');
    app.assertHealthy('after using the switches at Categories level');
  });
});

test('Active filters: a rule filter gets a chip, and its × removes the rule', async () => {
  await withApp({}, async (app) => {
    assert(RULE_FILTER_KEYS.length > 0, 'there is at least one rule filter');
    app.set({ ruleFilters: RULE_FILTER_KEYS.slice() });
    await app.settle();
    for (const key of RULE_FILTER_KEYS) {
      const li = chip(app, 'rule', key);
      assert(li, `a chip for the "${key}" rule`);
      assertEqual(chipLabel(li), RULE_FILTERS[key].label, 'labelled from RULE_FILTERS');
    }
    app.assertHealthy('with every rule filter on');

    const first = RULE_FILTER_KEYS[0];
    chip(app, 'rule', first).querySelector('.active-filter-chip-x').click();
    await app.settle();
    assertEqual(app.get('ruleFilters'), RULE_FILTER_KEYS.slice(1), 'the × removes that rule and no other');
    assert(!chip(app, 'rule', first), 'and its chip is gone');
    for (const key of RULE_FILTER_KEYS.slice(1)) assert(chip(app, 'rule', key), `"${key}" keeps its chip`);

    app.set({ ruleFilters: [] });
    await app.settle();
    assert(!chip(app, 'rule'), 'no rule chips once no rule is active');
    app.assertHealthy('after clearing the rule filters');
  });
});

test('Active filters: chips for a changed keto limit and for non-default meal sources', async () => {
  await withApp({}, async (app) => {
    assert(!chip(app, 'keto-limit') && !chip(app, 'meal-source'), 'nothing to show at the defaults');

    const limit = KETO_DEFAULTS.perMealNetCarbs + 5;
    app.set({
      ketoSettings: { dailyNetCarbs: 30, perMealNetCarbs: limit },
      mealSources: { ...MEAL_SOURCE_DEFAULTS, corpus: !MEAL_SOURCE_DEFAULTS.corpus, cookbook: !MEAL_SOURCE_DEFAULTS.cookbook },
    });
    await app.settle();
    assert(!chip(app, 'keto-limit'), 'a changed limit is a setting: no chip while no keto filter is on');
    assert(chip(app, 'meal-source', 'corpus') && chip(app, 'meal-source', 'cookbook'), 'one chip per changed source');
    assert(!chip(app, 'meal-source', 'curated') && !chip(app, 'meal-source', 'mine'), 'none for sources at their default');

    // The limit gets its chip once something keto-based is filtering.
    app.set({ dietFilter: { included: ['keto'] } });
    await app.settle();
    assert(chip(app, 'keto-limit'), 'shown with Keto ticked in the Diet filter');
    app.set({ dietFilter: { included: [] }, ruleFilters: [RULE_FILTER_KEYS[0]] });
    await app.settle();
    const keto = chip(app, 'keto-limit');
    assert(keto && chipLabel(keto).includes(String(limit)), 'shown with a rule filter on, quoting the limit');

    keto.querySelector('.active-filter-chip-x').click();
    await app.settle();
    assertEqual(app.get('ketoSettings'), { dailyNetCarbs: 30 }, 'its × drops only the per-meal limit');
    assert(!chip(app, 'keto-limit'));
    assert(chip(app, 'rule', RULE_FILTER_KEYS[0]), 'the rule filter itself stays on');
    app.set({ ruleFilters: [] });

    chip(app, 'meal-source', 'corpus').querySelector('.active-filter-chip-x').click();
    await app.settle();
    assertEqual(resolveMealSources(app.get('mealSources')),
      { ...MEAL_SOURCE_DEFAULTS, cookbook: !MEAL_SOURCE_DEFAULTS.cookbook }, 'that source goes back to its default');
    assert(!chip(app, 'meal-source', 'corpus') && chip(app, 'meal-source', 'cookbook'));
    app.assertHealthy('after removing the keto and source chips');
  });
});

test('Active filters: every filter has a chip and "Clear all" removes all but the restrictions', async () => {
  await withApp({}, async (app) => {
    const ingredients = app.fm.getIngredients();
    const category = ingredients.find(i => i.category).category;
    const otherCategory = ingredients.find(i => i.category && i.category !== category).category;
    const thresholds = JSON.parse(JSON.stringify(app.get('thresholds')));
    thresholds.carbs = { min: thresholds.carbs.min, max: (thresholds.carbs.min + thresholds.carbs.max) / 2 };

    app.set({
      thresholdMode: 'score',
      thresholds,
      ruleFilters: [RULE_FILTER_KEYS[0]],
      ketoSettings: { perMealNetCarbs: KETO_DEFAULTS.perMealNetCarbs + 2 },
      restrictions: [DIETARY_RESTRICTIONS[0].key],
      tagFilter: [TAGS[0]],
      categoryFilter: { included: [category], excluded: [otherCategory] },
      foodGroupFilter: { included: [FOOD_GROUPS[0]], excluded: [FOOD_GROUPS[1]] },
      dietFilter: { included: [Object.keys(DIETS)[0]] },
      cuisineFilter: { included: ['Testland'] },
      mealSources: { ...MEAL_SOURCE_DEFAULTS, corpus: !MEAL_SOURCE_DEFAULTS.corpus },
      mealComposition: { added: [category], removed: [otherCategory] },
      legendHidden: { rgb: ['dairy'], food_group: [] },
      ingredientFilter: { excludedIds: [ingredients[0].id] },
    });
    await app.settle();
    app.assertHealthy('with one of every filter set');

    const kinds = new Set(chipKinds(app));
    const expected = [
      'threshold-mode', 'threshold', 'rule', 'keto-limit', 'restriction', 'tag',
      'category-included', 'category-excluded', 'food-group-included', 'food-group-excluded',
      'diet-included', 'cuisine-included', 'meal-source',
      'ingredient-filter',
    ];
    if ((app.get('colorScheme') || 'rgb') === 'rgb') expected.push('legend-hidden');
    for (const kind of expected) assert(kinds.has(kind), `no chip of kind "${kind}" (have: ${[...kinds].join(', ')})`);
    /* "Modify all meals" acts on the corpus patterns at Meals level only,
     * so its chips show there and nowhere else. */
    assert(!kinds.has('composition-add') && !kinds.has('composition-remove'),
      'no "Modify all meals" chip at the Ingredients level');
    app.set({ viewLevel: 'meal' });
    await app.settle();
    const mealKinds = new Set(chipKinds(app));
    for (const kind of ['composition-add', 'composition-remove']) {
      assert(mealKinds.has(kind), `at Meals level with the corpus on there is a "${kind}" chip`);
    }

    assertEqual(chipLabel(chip(app, 'diet-included')), `diet: ${Object.values(DIETS)[0].label}`, 'the diet chip names the diet');
    assertEqual(chipLabel(chip(app, 'cuisine-included')), 'cuisine: Testland');
    for (const li of app.$$('#active-filters .active-filter-chip')) {
      const x = li.querySelector('.active-filter-chip-x');
      assert((x.getAttribute('aria-label') || '').startsWith('Clear '), 'every × says what it clears');
    }

    const clearButton = app.$('#active-filters .active-filters-clear');
    assert(/except the dietary restrictions/i.test(clearButton.title), `the Clear all hover text: ${clearButton.title}`);
    // A touch screen never shows hover text, so the exception is on screen too.
    const note = app.$('#active-filters .active-filters-clear-note');
    assert(note && /keeps your dietary restrictions/i.test(note.textContent),
      'with a restriction on, a visible line says Clear all keeps it');
    assertEqual(clearButton.getAttribute('aria-describedby'), note.id, 'the button points to that line');
    app.click('#active-filters .active-filters-clear');
    await app.settle();
    /* Restrictions are safety settings: Clear all leaves them, and their
     * chips stay to show they are on. */
    assertEqual(chipKinds(app), ['restriction'], 'Clear all leaves only the restriction chip behind');
    assertEqual(app.get('restrictions'), [DIETARY_RESTRICTIONS[0].key], 'the restriction is still on');
    assertEqual(app.get('ruleFilters'), []);
    assertEqual(resolveMealSources(app.get('mealSources')), { ...MEAL_SOURCE_DEFAULTS });
    assertEqual(resolveKetoSettings(app.get('ketoSettings')).perMealNetCarbs, KETO_DEFAULTS.perMealNetCarbs + 2,
      'the keto limit is the user\'s own number: Clear all does not reset it');
    assertEqual(app.get('thresholdMode'), 'filter');
    const idleClear = app.$('#active-filters .active-filters-clear');
    assert(idleClear.disabled, 'with only restrictions left there is nothing for Clear all to do');
    assert(/only dietary restrictions/i.test(idleClear.title), `and its hover text says why: ${idleClear.title}`);
    chip(app, 'restriction').querySelector('.active-filter-chip-x').click();
    await app.settle();
    assertEqual(app.get('restrictions'), [], 'a restriction goes with its own chip');
    assertEqual(chipKinds(app), []);
    assert(!app.$('#active-filters .active-filters-clear-note'), 'no restriction left, so no line about keeping one');
    app.assertHealthy('after Clear all');
  });
});

test('Active filters: a slider stretched by a large meal of your own gets no chip', async () => {
  await withApp({}, async (app) => {
    // Per serving through the header switch, as a user gets there.
    app.click('#unit-toggle-slot [data-unit="serving"]');
    await app.settle();
    assertEqual(app.get('nutrientUnit'), 'serving');
    const before = JSON.parse(JSON.stringify(app.get('thresholdsServing')));
    assert(!chip(app, 'threshold'), 'no threshold chip while no slider has been moved');

    // One serving of this meal has half as many calories again as the top
    // of the calorie slider, so the slider has to stretch to hold it.
    const dense = app.fm.getIngredients().reduce((a, b) => ((b.calories || 0) > (a.calories || 0) ? b : a));
    const grams = Math.ceil((before.calories.max * 1.5) / dense.calories * 100);
    app.set({
      userMeals: [{
        id: 'meal-wfilterui-large', name: 'W-FILTERUI large meal', tags: [], servings: 1,
        ingredients: [{ ingredientId: dense.id, grams }],
      }],
    });
    await app.settle();
    const stretched = app.get('thresholdsServing');
    assert(stretched.calories.max > before.calories.max,
      `the untouched calorie threshold follows the stretched slider up (${before.calories.max} → ${stretched.calories.max})`);
    assertEqual(app.$$('#active-filters .active-filter-chip').filter(li => li.dataset.kind === 'threshold').map(chipLabel), [],
      'a window wider than its default is not a filter anyone set');
    app.assertHealthy('after adding a meal larger than the slider');

    // A handle pulled inside the default is still a filter, on its side only.
    // A small step, so that the view is narrowed rather than emptied.
    const raised = before.calories.min + (before.calories.max - before.calories.min) / 100;
    app.set({ thresholdsServing: { ...stretched, calories: { min: raised, max: stretched.calories.max } } });
    await app.settle();
    const li = chip(app, 'threshold', 'calories');
    assert(li, 'raising the minimum gets a chip');
    assert(chipLabel(li).includes('≥') && !chipLabel(li).includes('≤'),
      `the chip names the handle that was moved, not the stretched one: ${chipLabel(li)}`);
    li.querySelector('.active-filter-chip-x').click();
    await app.settle();
    assert(!chip(app, 'threshold'), 'its × removes the chip');
    assertEqual(app.get('thresholdsServing').calories, { min: before.calories.min, max: stretched.calories.max },
      'and puts back the minimum only: the stretched maximum stays at the end of its track');
    app.assertHealthy('after clearing the threshold chip');
  });
});

test('Narrow screen: the filter controls are 44px touch targets', async () => {
  const restriction = DIETARY_RESTRICTIONS[0].key;
  await withApp({
    width: 400, height: 800,
    state: {
      viewLevel: 'meal', restrictions: [restriction], ruleFilters: [RULE_FILTER_KEYS[0]],
      // On a phone only one corner panel is open at a time; make it this one.
      activeFiltersOpen: true, legendOpen: false, axisControlsOpen: false,
    },
  }, async (app) => {
    assert(app.win.matchMedia('(max-width: 1150px)').matches, 'the app is laid out for a narrow screen');
    const section = (title) => {
      const toggle = app.$$('#rail-left .rail-section-toggle')
        .find(t => t.querySelector('.rail-section-title').textContent.trim().startsWith(title));
      assert(toggle, `rail section "${title}"`);
      const el = toggle.closest('.rail-section');
      if (el.dataset.collapsed === 'true') toggle.click();
      return el;
    };
    const tall = (el, what) => {
      assert(el, `${what}: not found`);
      const box = el.getBoundingClientRect();
      assert(box.height >= 43.5, `${what} is ${box.height.toFixed(1)}px tall, want 44`);
    };
    const wide = (el, what) => {
      tall(el, what);
      const box = el.getBoundingClientRect();
      assert(box.width >= 43.5, `${what} is ${box.width.toFixed(1)}px wide, want 44`);
    };

    // Header controls.
    for (const b of app.$$('#unit-toggle-slot .seg-btn')) tall(b, `unit button "${b.textContent.trim()}"`);
    for (const b of app.$$('#view-toggle .seg-btn')) tall(b, `view button "${b.textContent.trim()}"`);
    for (const b of app.$$('#view-level .seg-btn')) tall(b, `level button "${b.textContent.trim()}"`);

    // Chip × (the only way to remove a chip). Measured before the drawer
    // opens: on a phone the open drawer covers the chip panel.
    await app.settle();
    wide(app.$('#active-filters .active-filter-chip-x'), 'chip ×');

    app.set({ leftRailOpen: true });
    await app.settle(200);
    const restrictions = section('Dietary restrictions');
    tall(restrictions.querySelector('.restriction-check'), 'restriction row');
    tall(restrictions.querySelector('.restrictions-bulk'), 'restrictions "Uncheck all"');

    const sources = await mealSourcesSection(app);
    if (sources.dataset.collapsed === 'true') sources.querySelector('.rail-section-toggle').click();
    tall(sources.querySelector('.meal-source-check'), 'meal source row');

    const diet = section('Filter by diet');
    tall(diet.querySelector('.diet-cuisine-check'), 'diet row');
    tall(diet.querySelector('.diet-keto-limit-input'), 'keto limit field');
    for (const b of diet.querySelectorAll('.filter-scope-toggle .seg-btn, .filter-match-toggle .seg-btn')) {
      wide(b, `diet switch "${b.textContent.trim()}"`);
    }

    const groups = section('Filter by food group');
    for (const b of groups.querySelector('.meal-filter-option-tri').querySelectorAll('.tri-state-btn')) {
      wide(b, `food-group ${b.dataset.action} button`);
    }

    const tags = section('Filter by tag');
    tall(tags.querySelector('.tag-chip'), 'tag chip');

    const tree = section('Filter by ingredient');
    const groupToggle = tree.querySelector('.filter-row-group .filter-disclose');
    wide(groupToggle, 'food-group chevron');
    groupToggle.click();
    const categoryToggle = tree.querySelector('.filter-group .filter-row-category .filter-disclose');
    wide(categoryToggle, 'category chevron');
    categoryToggle.click();
    tall(tree.querySelector('.filter-leaf:not([hidden]) .filter-check'), 'ingredient row');
    app.assertHealthy('after opening the filter sections on a narrow screen');
  });
});

test('Restrictions: the note of an active restriction is on screen in the app', async () => {
  await withApp({}, async (app) => {
    const noted = DIETARY_RESTRICTIONS.find(r => typeof r.note === 'string' && r.note.trim());
    if (!noted) return;   // the notes are added by the restriction rules; nothing to show without them
    app.set({ restrictions: [noted.key] });
    await app.settle();
    const item = app.$$('.restriction-item').find(li => li.dataset.key === noted.key);
    assert(item, 'the restriction has a row');
    const note = item.querySelector('.restriction-note');
    assert(note && !note.hidden, 'its note is shown while it is on');
    assertEqual(note.textContent.trim(), noted.note.trim());
    assertEqual(item.querySelector('input').checked, true);
    app.assertHealthy('with a restriction on');
  });
});
