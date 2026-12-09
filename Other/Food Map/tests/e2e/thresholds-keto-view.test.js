import { test, assert, assertEqual } from '../lib/harness.js';
// withApp and openApp here are the helper's versions: they load the app a second time when a load does not get through.
import {
  withAppPatiently as withApp, openAppPatiently as openApp, ONE_LOAD, TWO_LOADS,
  ensureKetoView, viewOf, sameData, fire, commitInput,
} from './thresholds-helpers.js';
import { KETO_DEFAULTS, resolveKetoSettings, netCarbsPerServing } from '../../src/core/keto.js';
import { NUTRIENT_FIELDS } from '../../src/data/schema.js';
import {
  ketoAxes, ketoAxisWindows, ketoCompositeWeights, ketoSettingLimits,
} from '../../src/ui/keto-view.js';

const TOGGLE = '[data-action="keto-view-toggle"]';
const CARET = '[data-action="keto-settings"]';
const settingInput = (key) => `#keto-settings-popover [data-setting="${key}"]`;
const currentSettings = (app) => resolveKetoSettings(app.get('ketoSettings'));

/* The view these tests start from, written into the saved state so they do
 * not depend on what a clean profile happens to default to. */
const PER_100G_INGREDIENTS = { state: { nutrientUnit: '100g', viewLevel: 'individual' } };

test('Keto view: one press sets unit, axes, filter and Score weights; the next press puts everything back', async () => {
  await withApp(PER_100G_INGREDIENTS, async (app) => {
    await ensureKetoView(app);
    const button = app.$(TOGGLE);
    assertEqual(button.getAttribute('aria-pressed'), 'false', 'starts unpressed');
    assertEqual(app.get('nutrientUnit') || '100g', '100g', 'the test starts per 100g');
    const before = viewOf(app);

    app.click(TOGGLE);
    await app.settle();
    app.assertHealthy('after switching the Keto view on');
    assertEqual(app.get('ketoView'), true);
    assertEqual(button.getAttribute('aria-pressed'), 'true', 'the button shows as pressed');
    assertEqual(app.get('nutrientUnit'), 'serving', 'the unit is per serving');
    const level = app.get('viewLevel');
    assert(sameData(app.get('axes'), ketoAxes(level, currentSettings(app))),
      `axes are net carbs / fat / protein with the windows for "${level}": ${JSON.stringify(app.get('axes'))}`);
    assert(sameData(app.get('axesServing'), app.get('axes')), 'the per-serving slot holds the same axes');
    assert(sameData(app.get('axes100g'), before.axes100g), 'the per-100g axes were left alone');
    assert((app.get('ruleFilters') || []).includes('keto'), 'the keto rule filter is on');
    assert(sameData(app.get('compositeWeights'), ketoCompositeWeights(NUTRIENT_FIELDS)), 'Score weights are the keto ones');
    // (a key the state did not have yet, such as ruleFilters on an older build, is simply absent from the snapshot)
    const { legendOpen, axisControlsOpen, ...savedView } = app.get('ketoViewSnapshot');
    assert(sameData({ ruleFilters: [], ...savedView }, before), 'the earlier view is saved in state.ketoViewSnapshot');
    assertEqual([legendOpen, axisControlsOpen], [true, true], 'with the two corner panels, which were open');
    assertEqual([app.get('legendOpen'), app.get('axisControlsOpen')], [false, false], 'and which the view folds away');

    // Where the build applies the keto rule (main.js does that), nothing that
    // is still shown may lie beyond the far end of the net-carb axis.
    const hiddenByKeto = app.hiddenIds();
    if (hiddenByKeto.size > 0) {
      const top = app.get('axes')[0].constraint.max;
      const outside = app.dataset()
        .filter(item => !hiddenByKeto.has(item.id) && netCarbsPerServing(item) > top + 1e-6)
        .map(item => item.name);
      assertEqual(outside.slice(0, 5), [], `shown items past the end of the net-carb axis (${outside.length})`);
    }

    // The user keeps changing things while the view is on.
    app.set({ nutrientUnit: '100g' });
    await app.settle();
    app.set({ axes: app.get('axes').map((a, i) => (i === 0 ? { ...a, constraint: { min: 0, max: 333 } } : a)) });
    // A rule added beside the keto one; dropping the keto rule would end the view.
    app.set({ ruleFilters: [...app.get('ruleFilters'), 'low-carb'] });
    app.set({ compositeWeights: { ...app.get('compositeWeights'), fat: 2 } });
    app.set({ nutrientUnit: 'serving' });
    await app.settle();
    app.set({ axes: app.get('axes').map((a, i) => (i === 2 ? { ...a, constraint: { min: 1, max: 9 } } : a)) });
    await app.settle();
    assertEqual(button.getAttribute('aria-pressed'), 'true', 'still on after the changes');

    app.click(TOGGLE);
    await app.settle();
    app.assertHealthy('after switching the Keto view off');
    assertEqual(app.get('ketoView'), false);
    assertEqual(button.getAttribute('aria-pressed'), 'false');
    assertEqual(app.get('ketoViewSnapshot'), null, 'the snapshot is cleared');
    const after = viewOf(app);
    assertEqual(after.nutrientUnit, before.nutrientUnit, 'unit restored');
    assert(sameData(after.axes, before.axes), `axes restored: ${JSON.stringify(after.axes)}`);
    assert(sameData(after.axes100g, before.axes100g), 'per-100g axes restored');
    assert(sameData(after.axesServing, before.axesServing), 'per-serving axes restored');
    assert(sameData(after.ruleFilters, before.ruleFilters), `rule filters restored: ${JSON.stringify(after.ruleFilters)}`);
    assert(sameData(after.compositeWeights, before.compositeWeights), 'Score weights restored');
  });
}, ONE_LOAD);

test('Keto view from a per-serving view of the user\'s own returns to exactly that view, also after a reload', async () => {
  let before;
  let persistsKetoView = false;
  await withApp(PER_100G_INGREDIENTS, async (app) => {
    await ensureKetoView(app);
    // Build a view the way a user would: switch the unit, then change an axis and add a rule.
    app.set({ nutrientUnit: 'serving' });
    await app.settle();
    app.set({ axes: app.get('axes').map((a, i) => (i === 1 ? { ...a, constraint: { min: 0, max: 77 } } : a)) });
    app.set({ ruleFilters: ['low-carb'] });
    await app.settle();
    before = viewOf(app);

    app.click(TOGGLE);
    await app.settle();
    assertEqual(app.get('nutrientUnit'), 'serving');
    assert(sameData(app.get('axes'), ketoAxes(app.get('viewLevel'), currentSettings(app))), 'keto axes are on');
    assert(sameData(app.get('ruleFilters'), ['low-carb', 'keto']), 'keto is added to the rules already on');

    const saved = app.savedState() || {};
    persistsKetoView = saved.ketoView === true && !!saved.ketoViewSnapshot;
    if (!persistsKetoView) {
      app.click(TOGGLE);
      await app.settle();
      assert(sameData(viewOf(app), before), 'the per-serving view is back');
    }
  });
  if (!persistsKetoView) return; // ketoView is not saved by this build; the reload half does not apply

  const again = await openApp({ keepStorage: true });
  try {
    again.assertHealthy('after reloading with the Keto view on');
    await ensureKetoView(again);
    assertEqual(again.get('ketoView'), true, 'the view is still on after a reload');
    assertEqual(again.$(TOGGLE).getAttribute('aria-pressed'), 'true');
    assertEqual(again.get('nutrientUnit'), 'serving', 'still per serving');
    assert(sameData(again.get('axes'), ketoAxes(again.get('viewLevel'), currentSettings(again))), 'still on the keto axes');
    assert((again.get('ruleFilters') || []).includes('keto'), 'the keto rule is still on');
    again.click(TOGGLE);
    await again.settle();
    assertEqual(again.get('ketoView'), false);
    assert(sameData(viewOf(again), before), `the saved snapshot restores the earlier view: ${JSON.stringify(viewOf(again))}`);
  } finally {
    again.close();
  }
}, TWO_LOADS);

test('Keto view sizes its axes for the view level and follows a change of level or of the limits', async () => {
  await withApp(PER_100G_INGREDIENTS, async (app) => {
    await ensureKetoView(app);
    app.click(TOGGLE);
    await app.settle();
    assert(sameData(app.get('axes'), ketoAxes('individual', currentSettings(app))), 'ingredient-sized windows');

    // The user zooms the fat axis; that window is theirs from now on.
    const mine = { min: 0, max: 12 };
    app.set({ axes: app.get('axes').map(a => (a.nutrient === 'fat' ? { ...a, constraint: mine } : a)) });
    await app.settle();

    app.set({ viewLevel: 'meal' });
    await app.settle(900);
    app.assertHealthy('after moving the Keto view to Meals');
    const mealWindows = ketoAxisWindows('meal', currentSettings(app));
    const byNutrient = Object.fromEntries(app.get('axes').map(a => [a.nutrient, a.constraint]));
    assert(sameData(byNutrient.net_carbs, mealWindows.net_carbs), `net carbs runs to the per-meal limit: ${JSON.stringify(byNutrient.net_carbs)}`);
    assert(sameData(byNutrient.protein, mealWindows.protein), 'protein gets the meal window');
    assert(sameData(byNutrient.fat, mine), 'the axis the user zoomed is not overridden');
    assert(sameData(app.get('axesServing'), app.get('axes')), 'the per-serving slot follows');

    // Raising the per-meal limit moves the far end of the net-carb axis with it.
    const raised = currentSettings(app).perMealNetCarbs + 4;
    app.set({ ketoSettings: { perMealNetCarbs: raised } });
    await app.settle();
    const netCarbs = app.get('axes').find(a => a.nutrient === 'net_carbs');
    assertEqual(netCarbs.constraint.max, raised, 'the net-carb axis ends at the new limit');

    app.click(TOGGLE);
    await app.settle();
    app.assertHealthy('after switching off at Meals level');
    assertEqual(app.get('ketoView'), false);
  });
}, ONE_LOAD);

test('Keto settings: four limits bound to state.ketoSettings, defaults shown, reset, and the health note', async () => {
  await withApp({}, async (app) => {
    await ensureKetoView(app);
    const popover = app.$('#keto-settings-popover');
    assert(popover && popover.hidden, 'the popover exists and starts closed');

    app.click(CARET);
    assert(!popover.hidden, 'the caret opens the popover');
    assertEqual(app.$(CARET).getAttribute('aria-expanded'), 'true');
    for (const key of Object.keys(KETO_DEFAULTS)) {
      const input = app.$(settingInput(key));
      assert(input, `there is a field for ${key}`);
      assertEqual(Number(input.value), currentSettings(app)[key], `${key} shows the value in force`);
      assert(popover.textContent.includes(`default ${KETO_DEFAULTS[key]} g`), `${key}: the default is shown`);
    }
    const note = popover.querySelector('.keto-settings-note').textContent;
    assert(note.startsWith('Net carbs here means carbs minus fiber, with erythritol and allulose not counted.'), 'what net carbs means');
    assert(note.includes('talk to a clinician before starting a ketogenic diet'), 'the health note');

    // Typing a new per-meal limit stores just that override.
    const perMeal = KETO_DEFAULTS.perMealNetCarbs + 3;
    commitInput(app, settingInput('perMealNetCarbs'), perMeal);
    assert(sameData(app.get('ketoSettings'), { perMealNetCarbs: perMeal }), `only the changed limit is stored: ${JSON.stringify(app.get('ketoSettings'))}`);
    assertEqual(currentSettings(app).dailyNetCarbs, KETO_DEFAULTS.dailyNetCarbs, 'the other limits keep their defaults');

    // Out of range is pulled back to the limit and the field shows it.
    const dailyMax = ketoSettingLimits('dailyNetCarbs').max;
    commitInput(app, settingInput('dailyNetCarbs'), dailyMax * 50);
    assertEqual(currentSettings(app).dailyNetCarbs, dailyMax);
    assertEqual(Number(app.$(settingInput('dailyNetCarbs')).value), dailyMax, 'the field shows the clamped value');

    // An emptied field falls back to the value in force instead of storing junk.
    commitInput(app, settingInput('perItemNetCarbs'), '');
    assertEqual(Number(app.$(settingInput('perItemNetCarbs')).value), currentSettings(app).perItemNetCarbs);

    // Setting a limit back to its default removes the override.
    commitInput(app, settingInput('dailyNetCarbs'), KETO_DEFAULTS.dailyNetCarbs);
    assert(sameData(app.get('ketoSettings'), { perMealNetCarbs: perMeal }), 'back at the default means no override');

    const reset = popover.querySelector('.keto-settings-reset');
    assert(!reset.disabled, 'Reset is available while something differs from the defaults');
    reset.click();
    assertEqual(app.get('ketoSettings'), null, 'Reset to defaults clears the saved settings');
    assertEqual(Number(app.$(settingInput('perMealNetCarbs')).value), KETO_DEFAULTS.perMealNetCarbs);
    assert(reset.disabled, 'nothing left to reset');

    // Escape closes it; so does a press anywhere else.
    fire(app, app.doc.body, 'keydown', { key: 'Escape' });
    assert(popover.hidden, 'Escape closes the popover');
    assertEqual(app.$(CARET).getAttribute('aria-expanded'), 'false');
    app.click(CARET);
    assert(!popover.hidden, 'reopens');
    fire(app, settingInput('perMealNetCarbs'), 'pointerdown');
    assert(!popover.hidden, 'a press inside keeps it open');
    fire(app, '#canvas-container', 'pointerdown');
    assert(popover.hidden, 'a press outside closes it');
    await app.settle();
    app.assertHealthy('after using the Keto settings');
  });
}, ONE_LOAD);
