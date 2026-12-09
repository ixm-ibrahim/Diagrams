import { test, assert, assertEqual } from '../lib/harness.js';
// withApp here is the helper's version: it loads the app a second time when a load does not get through.
import { withAppPatiently as withApp, ONE_LOAD, fire } from './thresholds-helpers.js';
import { NUTRIENT_FIELDS, servingGramsFor } from '../../src/data/schema.js';
import { RULE_FILTERS } from '../../src/core/keto.js';
import { presetConstraints } from '../../src/ui/nutrient-thresholds.js';

const preset = (key) => `.profile-apply-btn[data-key="${key}"]`;
const TRIGGER = '.profile-dropdown-trigger';
const PANEL = '.profile-dropdown-panel';

/* The view these tests start from, written into the saved state so they do
 * not depend on what a clean profile happens to default to. */
const PER_100G_INGREDIENTS = { state: { nutrientUnit: '100g', viewLevel: 'individual' } };

/* The slider row of one nutrient: rows are built in NUTRIENT_FIELDS order. */
function sliderRow(app, nutrient) {
  const row = app.$$('#section-thresholds .threshold-row')[NUTRIENT_FIELDS.indexOf(nutrient)];
  assert(row, `there is a slider row for ${nutrient}`);
  return row;
}

/* Ids a "nutrient at least `min`" threshold must hide and must keep, worked
 * out from the plotted data. Items within a hair of the limit are left out of
 * both lists so float noise cannot decide the test. */
function expectedSplit(app, nutrient, min, unit) {
  const mustHide = [];
  const mustKeep = [];
  for (const item of app.dataset()) {
    const scale = unit === 'serving' ? servingGramsFor(item) / 100 : 1;
    const value = (item[nutrient] || 0) * scale;
    if (value < min - 1e-6) mustHide.push(item.id);
    else if (value > min + 1e-6) mustKeep.push(item.id);
  }
  return { mustHide, mustKeep };
}

function assertSplit(app, nutrient, min, unit) {
  const hidden = app.hiddenIds();
  const { mustHide, mustKeep } = expectedSplit(app, nutrient, min, unit);
  assert(mustHide.length > 0 && mustKeep.length > 0, `the ${unit} limit splits the dataset (${mustHide.length} / ${mustKeep.length})`);
  const shown = mustHide.filter(id => !hidden.has(id));
  const lost = mustKeep.filter(id => hidden.has(id));
  assertEqual(shown.slice(0, 5), [], `${unit}: items under the limit that are still shown (${shown.length})`);
  assertEqual(lost.slice(0, 5), [], `${unit}: items over the limit that are hidden (${lost.length})`);
}

test('a range preset applied per 100g is still on, with per-serving numbers, after switching to per serving', async () => {
  await withApp(PER_100G_INGREDIENTS, async (app) => {
    assertEqual(app.get('nutrientUnit') || '100g', '100g');
    assertEqual(app.get('viewLevel'), 'individual');
    const per100g = presetConstraints('high-protein', '100g', 'individual').protein.min;
    const perServing = presetConstraints('high-protein', 'serving', 'individual').protein.min;
    assert(per100g !== perServing, 'the two units have their own number');
    const untouchedServing = app.get('thresholdsServing').protein.min;

    app.click(preset('high-protein'));
    await app.settle();
    app.assertHealthy('after applying High-protein');
    assertEqual(app.get('thresholds').protein.min, per100g, 'per-100g slot');
    assertEqual(app.get('thresholdsServing').protein.min, perServing, 'per-serving slot is set by the same click');
    assert(untouchedServing < perServing, 'the per-serving slot really changed');
    assertSplit(app, 'protein', per100g, '100g');

    app.set({ nutrientUnit: 'serving' });
    await app.settle();
    app.assertHealthy('after switching to per serving');
    assertEqual(app.get('thresholdsServing').protein.min, perServing, 'the unit switch left the per-serving preset alone');
    assertSplit(app, 'protein', perServing, 'serving');
    assert(app.$('#section-thresholds .rail-section-title').textContent.includes('per serving'), 'the section names the unit');

    app.set({ nutrientUnit: '100g' });
    await app.settle();
    assertEqual(app.get('thresholds').protein.min, per100g, 'and it is still there per 100g');
    assertSplit(app, 'protein', per100g, '100g');
  });
}, ONE_LOAD);

test('switching the unit and back does not move a threshold; a meal past the slider still stretches it', async () => {
  await withApp(PER_100G_INGREDIENTS, async (app) => {
    app.set({ nutrientUnit: 'serving' });
    await app.settle();
    const nutrient = 'calories';
    const maxInput = sliderRow(app, nutrient).querySelector('.threshold-range-max');
    const servingTop = Number(maxInput.max);
    assertEqual(app.get('thresholdsServing')[nutrient].max, servingTop, 'the calorie slider starts at its maximum');

    // A deliberate limit above the per-100g slider's maximum but below the per-serving one.
    app.set({ nutrientUnit: '100g' });
    await app.settle();
    const per100gTop = Number(maxInput.max);
    assert(servingTop > per100gTop, 'the per-serving calorie slider runs further than the per-100g one');
    const limit = Math.round((servingTop + per100gTop) / 2);
    app.set({ nutrientUnit: 'serving' });
    await app.settle();
    app.set({ thresholdsServing: { ...app.get('thresholdsServing'), [nutrient]: { min: 0, max: limit } } });
    await app.settle();

    app.set({ nutrientUnit: '100g' });
    await app.settle();
    app.set({ nutrientUnit: 'serving' });
    await app.settle();
    assertEqual(app.get('thresholdsServing')[nutrient].max, limit, 'the limit is where the user put it after a unit round trip');
    assertEqual(Number(maxInput.max), servingTop, 'the slider has its per-serving range again');

    // Back at "no upper limit", a user meal beyond the slider must stay visible:
    // the slider grows and the threshold rides its maximum.
    app.set({ thresholdsServing: { ...app.get('thresholdsServing'), [nutrient]: { min: 0, max: servingTop } } });
    await app.settle();
    const richest = app.fm.getIngredients().reduce((a, b) => ((b[nutrient] || 0) > (a[nutrient] || 0) ? b : a));
    const grams = Math.ceil((servingTop * 1.5) / richest[nutrient] * 100);
    app.set({ userMeals: [{ id: 'w-thresh-big-meal', name: 'W-THRESH big meal', ingredients: [{ ingredientId: richest.id, grams }] }] });
    await app.settle();
    app.assertHealthy('after adding a very large user meal');
    const grownTop = Number(maxInput.max);
    assert(grownTop > servingTop, `the slider grew to hold the meal (${servingTop} -> ${grownTop})`);
    assertEqual(app.get('thresholdsServing')[nutrient].max, grownTop, 'a threshold at the old maximum followed it up');
  });
}, ONE_LOAD);

test('Reset all clears what a range preset set in both units, and stays pressable while the other unit has a limit', async () => {
  await withApp(PER_100G_INGREDIENTS, async (app) => {
    const reset = () => app.$('#section-thresholds .threshold-reset-all');
    const untouched = { per100g: app.get('thresholds').calories, serving: app.get('thresholdsServing').calories };
    assert(reset().disabled, 'nothing to reset at the start');

    app.click(preset('low-cal'));
    await app.settle();
    assertEqual(app.get('thresholds').calories.max, presetConstraints('low-cal', '100g', 'individual').calories.max);
    assertEqual(app.get('thresholdsServing').calories.max, presetConstraints('low-cal', 'serving', 'individual').calories.max);
    assert(!reset().disabled, 'Reset all is offered');

    app.click('#section-thresholds .threshold-reset-all');
    await app.settle();
    assertEqual(app.get('thresholds').calories, untouched.per100g, 'per 100g is back to the full range');
    assertEqual(app.get('thresholdsServing').calories, untouched.serving, 'per serving is back to its full range too');
    assert(reset().disabled, 'nothing is left to reset');

    // A limit set only in the unit not on screen keeps the button pressable.
    app.set({ thresholdsServing: { ...app.get('thresholdsServing'), calories: { min: 0, max: 100 } } });
    await app.settle();
    assert(!reset().disabled, 'a per-serving limit, seen from per 100g, can still be reset');
    app.click('#section-thresholds .threshold-reset-all');
    await app.settle();
    assertEqual(app.get('thresholdsServing').calories, untouched.serving);

    app.set({ nutrientUnit: 'serving' });
    await app.settle();
    assertEqual(app.get('thresholdsServing').calories, untouched.serving, 'per serving shows no leftover limit');
    assert(/both units/i.test(reset().title), `the button says it covers both units: ${reset().title}`);
    app.assertHealthy('after Reset all');
  });
}, ONE_LOAD);

test('Keto and Low-carb presets switch the rule filters and show as pressed; range presets describe the active unit', async () => {
  await withApp({ state: { ...PER_100G_INGREDIENTS.state, ruleFilters: [] } }, async (app) => {
    for (const key of ['keto', 'low-carb']) {
      const button = app.$(preset(key));
      assert(button, `there is a ${key} preset`);
      assert(button.textContent.includes(RULE_FILTERS[key].label), `${key}: labelled from the rule`);
      assertEqual(button.getAttribute('aria-pressed'), 'false', `${key}: starts off`);
    }
    const before = { thresholds: JSON.stringify(app.get('thresholds')), serving: JSON.stringify(app.get('thresholdsServing')) };

    app.click(preset('keto'));
    await app.settle();
    app.assertHealthy('after switching the Keto preset on');
    assertEqual(app.get('ruleFilters'), ['keto']);
    assertEqual(app.$(preset('keto')).getAttribute('aria-pressed'), 'true');
    assertEqual(app.$(preset('low-carb')).getAttribute('aria-pressed'), 'false');
    assert(app.$(TRIGGER).textContent.includes(RULE_FILTERS.keto.label), 'the closed menu names the rule that is on');
    assertEqual(JSON.stringify(app.get('thresholds')), before.thresholds, 'a rule preset moves no slider');
    assertEqual(JSON.stringify(app.get('thresholdsServing')), before.serving);

    app.click(preset('low-carb'));
    assertEqual(app.get('ruleFilters'), ['keto', 'low-carb']);
    assertEqual(app.$(preset('low-carb')).getAttribute('aria-pressed'), 'true');

    app.click(preset('keto'));
    assertEqual(app.get('ruleFilters'), ['low-carb'], 'a second click switches the rule off');
    assertEqual(app.$(preset('keto')).getAttribute('aria-pressed'), 'false');

    // Switched off from elsewhere (a chip, the Keto view): the button follows.
    app.set({ ruleFilters: [] });
    assertEqual(app.$(preset('low-carb')).getAttribute('aria-pressed'), 'false');
    assert(!app.$(TRIGGER).textContent.includes(RULE_FILTERS['low-carb'].label), 'the menu label is plain again');

    // The rule tooltip quotes the limits in force.
    const perMeal = 17;
    app.set({ ketoSettings: { perMealNetCarbs: perMeal } });
    assert(app.$(preset('keto')).title.includes(`${perMeal} g`), `the Keto tooltip follows the settings: ${app.$(preset('keto')).title}`);
    app.set({ ketoSettings: null });

    // Range presets: the tooltip leads with the unit in use.
    const title = () => app.$(preset('low-fat')).title;
    assert(title().indexOf('per 100g') < title().indexOf('per serving') && title().includes('per 100g'), `per 100g first: ${title()}`);
    app.set({ nutrientUnit: 'serving' });
    await app.settle();
    assert(title().indexOf('per serving') < title().indexOf('per 100g'), `per serving first: ${title()}`);
    app.assertHealthy('after the preset checks');
  });
}, ONE_LOAD);

test('the preset menu closes on a press outside, on a click outside and on Escape, and stays open while presets are applied', async () => {
  await withApp({}, async (app) => {
    const section = app.$('#section-thresholds');
    if (section.dataset.collapsed === 'true') app.click('#section-thresholds .rail-section-toggle');
    const panel = app.$(PANEL);
    const trigger = app.$(TRIGGER);
    const open = () => { if (panel.hidden) trigger.click(); assert(!panel.hidden, 'the menu opens'); };

    assert(panel.hidden, 'starts closed');
    open();
    assertEqual(trigger.getAttribute('aria-expanded'), 'true');

    app.click(preset('low-sugar'));
    app.click(preset('keto'));
    assert(!panel.hidden, 'applying presets leaves the menu open');
    fire(app, PANEL, 'pointerdown');
    assert(!panel.hidden, 'a press inside leaves it open');

    fire(app, '#canvas-container', 'pointerdown');
    assert(panel.hidden, 'a press outside closes it');
    assertEqual(trigger.getAttribute('aria-expanded'), 'false');

    open();
    // A control activated from the keyboard produces a click with no pointer event.
    app.click('#canvas-container');
    assert(panel.hidden, 'a click outside closes it');

    // Escape closes the menu and nothing behind it; with the menu closed the key passes through.
    let seen = 0;
    const listener = () => { seen += 1; };
    app.doc.addEventListener('keydown', listener);
    try {
      open();
      fire(app, PANEL, 'keydown', { key: 'Escape' });
      assert(panel.hidden, 'Escape closes it');
      assertEqual(trigger.getAttribute('aria-expanded'), 'false');
      assertEqual(seen, 0, 'the Escape that closed the menu went no further');
      fire(app, app.doc.body, 'keydown', { key: 'Escape' });
      assertEqual(seen, 1, 'a closed menu lets Escape through');
    } finally {
      app.doc.removeEventListener('keydown', listener);
    }
    await app.settle();
    app.assertHealthy('after opening and closing the preset menu');
  });
}, ONE_LOAD);
