/* Keto view logic (src/ui/keto-view.js): axes, Score weights, the snapshot
 * and its restore, and the Keto settings helpers. The module imports nothing
 * from the 3D scene, so it loads on the unit page. The state here is a small
 * stand-in for src/state.js with the same get / set / subscribe behaviour. */

import { test, assert, assertEqual } from '../lib/harness.js';
import {
  KETO_RULE_KEY, KETO_VIEW_SNAPSHOT_KEYS, KETO_SETTING_FIELDS,
  ketoAxes, ketoAxisWindows, ketoCompositeWeights, retargetKetoAxes,
  takeKetoViewSnapshot, ketoViewRestorePlan, setKetoView,
  ketoSettingLimits, ketoSettingsOverrides,
} from '../../src/ui/keto-view.js';
import { KETO_DEFAULTS, resolveKetoSettings } from '../../src/core/keto.js';
import { NUTRIENT_FIELDS } from '../../src/data/schema.js';
import { DEFAULT_AXES } from '../../src/core/normalize.js';
import { defaultConstraintFor, defaultConstraintForServing } from '../../src/core/nutrient-defaults.js';

function makeState(initial) {
  const data = { ...initial };
  const subs = [];
  return {
    get: (key) => (key === undefined ? data : data[key]),
    set(patch) {
      const prev = { ...data };
      Object.assign(data, patch);
      for (const sub of subs.slice()) {
        const next = sub.selector(data);
        if (next !== sub.last) {
          sub.last = next;
          sub.callback(next, sub.selector(prev));
        }
      }
    },
    subscribe(selector, callback) {
      const sub = { selector, callback, last: selector(data) };
      subs.push(sub);
      return () => subs.splice(subs.indexOf(sub), 1);
    },
  };
}

/* What main.js does with the axes: state.axes is the live copy, filed under
 * the unit that is active when it changes, and swapped when the unit changes.
 * The axes subscriber is registered first, as it is in main.js. */
function attachAxesMirror(state) {
  let unit = state.get('nutrientUnit') || '100g';
  state.subscribe(s => s.axes, (axes) => {
    if (!axes) return;
    const slot = unit === 'serving' ? 'axesServing' : 'axes100g';
    if (state.get(slot) !== axes) state.set({ [slot]: axes });
  });
  state.subscribe(s => s.nutrientUnit, (next) => {
    unit = next || '100g';
    const incoming = unit === 'serving' ? state.get('axesServing') : state.get('axes100g');
    if (incoming && incoming !== state.get('axes')) state.set({ axes: incoming });
  });
}

const RANGES = Object.fromEntries(NUTRIENT_FIELDS.map(n => [n, { min: 0, max: 100 }]));
const copy = (value) => JSON.parse(JSON.stringify(value));

function appState(overrides = {}) {
  const axes100g = DEFAULT_AXES.map(a => ({ ...a, constraint: defaultConstraintFor(a.nutrient, RANGES) }));
  const axesServing = DEFAULT_AXES.map(a => ({ ...a, constraint: defaultConstraintForServing(a.nutrient, RANGES) }));
  const state = makeState({
    nutrientUnit: '100g',
    viewLevel: 'individual',
    axes: axes100g,
    axes100g,
    axesServing,
    compositeWeights: Object.fromEntries(NUTRIENT_FIELDS.map(n => [n, n === 'net_carbs' ? 0 : 1])),
    normalized: { ranges: RANGES },
    ...overrides,
  });
  attachAxesMirror(state);
  return state;
}

function viewOf(state) {
  return copy({
    nutrientUnit: state.get('nutrientUnit'),
    axes: state.get('axes'),
    axes100g: state.get('axes100g'),
    axesServing: state.get('axesServing'),
    ruleFilters: state.get('ruleFilters') || [],
    compositeWeights: state.get('compositeWeights'),
  });
}

test('the Keto axes are net carbs (low is best), fat and protein (high is best)', () => {
  const axes = ketoAxes('individual');
  assertEqual(axes.map(a => a.nutrient), ['net_carbs', 'fat', 'protein']);
  assertEqual(axes.map(a => a.direction), ['min', 'max', 'max']);
  // Orientation is paired with direction so "best" is the far end of every axis.
  assertEqual(axes.map(a => a.orientation), ['descending', 'ascending', 'ascending']);
  for (const axis of axes) {
    assert(axis.constraint.min === 0 && axis.constraint.max > 0, `${axis.nutrient} has a usable window`);
  }
});

test('the net-carb axis ends at the limit for the level; meals get wider fat and protein axes', () => {
  const foods = ketoAxisWindows('individual');
  const categories = ketoAxisWindows('category');
  const meals = ketoAxisWindows('meal');
  assertEqual(foods.net_carbs, { min: 0, max: KETO_DEFAULTS.perItemNetCarbs });
  assertEqual(categories, foods, 'category averages are single-food sized');
  assertEqual(meals.net_carbs, { min: 0, max: KETO_DEFAULTS.perMealNetCarbs });
  assert(meals.fat.max > foods.fat.max && meals.protein.max > foods.protein.max, 'a plate holds more than one food serving');
  const custom = resolveKetoSettings({ perItemNetCarbs: 8, perMealNetCarbs: 15 });
  assertEqual(ketoAxisWindows('individual', custom).net_carbs.max, 8);
  assertEqual(ketoAxisWindows('meal', custom).net_carbs.max, 15);
  assertEqual(ketoAxes('meal', custom)[0].constraint, { min: 0, max: 15 });
});

test('the keto Score weights: net carbs 2, carbs 0, sugar fibre and protein 1, everything else 0', () => {
  const weights = ketoCompositeWeights();
  assertEqual(Object.keys(weights).sort(), [...NUTRIENT_FIELDS].sort(), 'one weight per nutrient');
  const expected = { net_carbs: 2, carbs: 0, sugar: 1, fiber: 1, protein: 1 };
  for (const nutrient of NUTRIENT_FIELDS) {
    assertEqual(weights[nutrient], expected[nutrient] || 0, nutrient);
  }
});

test('switching on sets unit, axes, filter and weights and leaves the per-100g axes alone', () => {
  const state = appState({ ruleFilters: ['low-carb'] });
  const before = viewOf(state);
  setKetoView(state, true);

  assertEqual(state.get('ketoView'), true);
  assertEqual(state.get('nutrientUnit'), 'serving');
  assertEqual(copy(state.get('axes')), ketoAxes('individual'));
  assert(state.get('axesServing') === state.get('axes'), 'the per-serving slot is the live axes');
  assertEqual(copy(state.get('axes100g')), before.axes100g, 'the per-100g axes were not overwritten');
  assertEqual(state.get('ruleFilters'), ['low-carb', KETO_RULE_KEY], 'keto is added, other rules stay');
  assertEqual(state.get('compositeWeights'), ketoCompositeWeights());
  const { legendOpen, axisControlsOpen, ...savedView } = copy(state.get('ketoViewSnapshot'));
  assertEqual(savedView, before, 'the snapshot is the view as it was');
  assertEqual([legendOpen, axisControlsOpen], [true, true], 'with the corner panels, open unless closed');
  assertEqual(Object.keys(state.get('ketoViewSnapshot')).sort(),
    [...KETO_VIEW_SNAPSHOT_KEYS, 'legendOpen', 'axisControlsOpen'].sort());
});

/* Its dots gather where the Axes panel and the Color guide sit. */
test('the view folds the two corner panels and puts each back as it was', () => {
  const state = appState({ legendOpen: false });
  setKetoView(state, true);
  assertEqual([state.get('legendOpen'), state.get('axisControlsOpen')], [false, false], 'both folded');
  state.set({ axisControlsOpen: true });
  setKetoView(state, false);
  assertEqual(state.get('legendOpen'), false, 'the Color guide was closed before and stays closed');
  assert(state.get('axisControlsOpen') !== false, 'the Axes panel was open before and is open again');

  // A snapshot from a build that did not record the panels leaves them alone.
  setKetoView(state, true);
  const { legendOpen, axisControlsOpen, ...older } = state.get('ketoViewSnapshot');
  state.set({ ketoViewSnapshot: older, axisControlsOpen: true });
  setKetoView(state, false);
  assertEqual([state.get('legendOpen'), state.get('axisControlsOpen')], [false, true]);
});

test('switching off restores the earlier view, whatever was changed while it was on', () => {
  const state = appState({ ruleFilters: [] });
  // A view of the user's own: one axis swapped and zoomed, a custom weight.
  const mine = state.get('axes').map((a, i) => (i === 0
    ? { nutrient: 'fiber', direction: 'max', orientation: 'ascending', constraint: { min: 0, max: 20 } }
    : a));
  state.set({ axes: mine, compositeWeights: { ...state.get('compositeWeights'), sodium: 0.5 } });
  const before = viewOf(state);

  setKetoView(state, true);
  // The user keeps working while the view is on.
  state.set({ nutrientUnit: '100g' });
  state.set({ axes: state.get('axes').map((a, i) => (i === 2 ? { ...a, constraint: { min: 5, max: 40 } } : a)) });
  state.set({ ruleFilters: ['low-carb'], compositeWeights: { ...state.get('compositeWeights'), fat: 2 } });
  state.set({ nutrientUnit: 'serving' });
  state.set({ axes: state.get('axes').map((a, i) => (i === 1 ? { ...a, constraint: { min: 0, max: 12 } } : a)) });

  setKetoView(state, false);
  assertEqual(viewOf(state), before);
  assertEqual(state.get('ketoView'), false);
  assertEqual(state.get('ketoViewSnapshot'), null);
  assert(state.get('axes') === state.get('axes100g'), 'the live axes and the active slot are one object again');
});

test('a view that started per serving returns to per serving with its own axes', () => {
  const state = appState();
  state.set({ nutrientUnit: 'serving' });
  state.set({ axes: state.get('axes').map((a, i) => (i === 1 ? { ...a, constraint: { min: 0, max: 60 } } : a)) });
  const before = viewOf(state);
  setKetoView(state, true);
  assertEqual(state.get('nutrientUnit'), 'serving');
  assertEqual(copy(state.get('axes')), ketoAxes('individual'));
  setKetoView(state, false);
  assertEqual(viewOf(state), before);
});

test('the view sized for Meals uses the meal windows and the saved limits', () => {
  const state = appState({ viewLevel: 'meal', ketoSettings: { perMealNetCarbs: 14 } });
  setKetoView(state, true);
  assertEqual(copy(state.get('axes')), ketoAxes('meal', resolveKetoSettings({ perMealNetCarbs: 14 })));
  assertEqual(state.get('axes')[0].constraint.max, 14);
});

test('pressing "on" twice keeps the first snapshot; "off" when off does nothing', () => {
  const state = appState();
  const before = viewOf(state);
  setKetoView(state, true);
  const snapshot = state.get('ketoViewSnapshot');
  setKetoView(state, true);
  assert(state.get('ketoViewSnapshot') === snapshot, 'the snapshot was not replaced by the keto view itself');
  setKetoView(state, false);
  assertEqual(viewOf(state), before);
  setKetoView(state, false);
  assertEqual(viewOf(state), before);
});

test('a snapshot that went through saved settings (JSON) still restores', () => {
  const state = appState({ ruleFilters: ['low-carb'] });
  const before = viewOf(state);
  setKetoView(state, true);
  // What a reload does: every value comes back as a fresh copy.
  state.set({
    ketoViewSnapshot: copy(state.get('ketoViewSnapshot')),
    axes: copy(state.get('axes')),
  });
  setKetoView(state, false);
  assertEqual(viewOf(state), before);
});

test('with no snapshot the view falls back to the default view and only drops the keto rule', () => {
  const state = appState({ ketoView: true, ketoViewSnapshot: null, ruleFilters: ['keto', 'low-carb'], nutrientUnit: 'serving' });
  state.set({ axes: ketoAxes('individual') });
  setKetoView(state, false);
  assertEqual(state.get('ketoView'), false);
  assertEqual(state.get('nutrientUnit'), '100g');
  assertEqual(state.get('ruleFilters'), ['low-carb']);
  assertEqual(copy(state.get('axes')).map(a => a.nutrient), DEFAULT_AXES.map(a => a.nutrient));
  assertEqual(copy(state.get('axes'))[0].constraint, defaultConstraintFor(DEFAULT_AXES[0].nutrient, RANGES));
  assertEqual(copy(state.get('axesServing'))[0].constraint, defaultConstraintForServing(DEFAULT_AXES[0].nutrient, RANGES));
  assertEqual(state.get('compositeWeights').net_carbs, 0);
  assertEqual(state.get('compositeWeights').carbs, 1);
});

test('a damaged snapshot is used where it is sound and replaced where it is not', () => {
  const good = DEFAULT_AXES.map(a => ({ ...a, constraint: { min: 0, max: 42 } }));
  const plan = ketoViewRestorePlan({
    nutrientUnit: 'serving',
    axes: 'not an array',
    axes100g: [{ nutrient: 'no-such-nutrient', direction: 'min', orientation: 'descending', constraint: { min: 0, max: 1 } }],
    axesServing: good,
    ruleFilters: ['low-carb', 7, null],
    compositeWeights: { protein: 2, fat: 'x', made_up: 9 },
  }, { ranges: RANGES });
  assertEqual(plan.nutrientUnit, 'serving');
  assertEqual(plan.axesServing, good, 'a sound slot is kept');
  assert(plan.axes === plan.axesServing, 'the live axes are the slot of the restored unit');
  assertEqual(plan.axes100g.map(a => a.nutrient), DEFAULT_AXES.map(a => a.nutrient), 'an unusable slot becomes the default axes');
  assertEqual(plan.ruleFilters, ['low-carb'], 'only strings survive');
  assertEqual(plan.compositeWeights, { protein: 2 }, 'only finite weights of real nutrients survive');

  // A window that is not a window (min above max) disqualifies the axes.
  const inverted = good.map((a, i) => (i === 0 ? { ...a, constraint: { min: 9, max: 1 } } : a));
  const fallback = ketoViewRestorePlan({ nutrientUnit: '100g', axes: inverted }, { ranges: RANGES });
  assertEqual(fallback.axes.map(a => a.constraint), DEFAULT_AXES.map(a => defaultConstraintFor(a.nutrient, RANGES)));
  // No ranges at hand (should not happen in the app) still yields usable axes.
  const bare = ketoViewRestorePlan(null, {});
  assert(bare.axes.every(a => a.constraint.max > a.constraint.min), 'default windows without dataset ranges');
});

test('leaving the view brings back only the rules that are still on', () => {
  const snapshot = { nutrientUnit: '100g', ruleFilters: ['low-carb'] };
  assertEqual(ketoViewRestorePlan(snapshot, { ranges: RANGES, currentRuleFilters: ['low-carb', 'keto'] }).ruleFilters,
    ['low-carb'], 'a rule kept through the view comes back');
  assertEqual(ketoViewRestorePlan(snapshot, { ranges: RANGES, currentRuleFilters: ['keto'] }).ruleFilters,
    [], 'a rule cleared while the view was on stays cleared');
  assertEqual(ketoViewRestorePlan({ ...snapshot, ruleFilters: ['keto', 'low-carb'] },
    { ranges: RANGES, currentRuleFilters: ['low-carb'] }).ruleFilters,
  ['low-carb'], 'the keto rule, dropped to leave the view, is not put back');
});

test('takeKetoViewSnapshot copies the values, it does not alias them', () => {
  const state = appState({ ruleFilters: ['low-carb'] });
  const snapshot = takeKetoViewSnapshot(state);
  assertEqual(snapshot.axes, copy(state.get('axes')));
  assert(snapshot.axes !== state.get('axes') && snapshot.axes[0] !== state.get('axes')[0], 'a deep copy');
  assert(snapshot.ruleFilters !== state.get('ruleFilters'), 'the filter list is copied too');
});

test('retargetKetoAxes moves only the windows the view set itself', () => {
  const from = ketoAxisWindows('individual');
  const to = ketoAxisWindows('meal');
  const axes = ketoAxes('individual');
  const moved = retargetKetoAxes(axes, from, to);
  assertEqual(copy(moved), ketoAxes('meal'));
  assert(moved !== axes, 'a new array when something moved');

  // The user zoomed the fat axis and swapped protein for fibre: both are left alone.
  const touched = axes.map((a, i) => {
    if (i === 1) return { ...a, constraint: { min: 0, max: 12 } };
    if (i === 2) return { nutrient: 'fiber', direction: 'max', orientation: 'ascending', constraint: { min: 0, max: 30 } };
    return a;
  });
  const partly = retargetKetoAxes(touched, from, to);
  assertEqual(partly[0].constraint, to.net_carbs);
  assertEqual(partly[1].constraint, { min: 0, max: 12 });
  assertEqual(partly[2], touched[2]);

  assert(retargetKetoAxes(axes, from, from) === axes, 'the same array when nothing has to move');
  assert(retargetKetoAxes(null, from, to) === null, 'no axes, nothing to do');
});

test('every Keto setting has a field, with limits read off resolveKetoSettings', () => {
  assertEqual(KETO_SETTING_FIELDS.map(f => f.key).sort(), Object.keys(KETO_DEFAULTS).sort());
  for (const field of KETO_SETTING_FIELDS) {
    const { min, max } = ketoSettingLimits(field.key);
    assert(min < max, `${field.key}: a real range`);
    assert(KETO_DEFAULTS[field.key] >= min && KETO_DEFAULTS[field.key] <= max, `${field.key}: the default is allowed`);
    assertEqual(resolveKetoSettings({ [field.key]: min - 1 })[field.key], min, `${field.key}: below the range is pulled up`);
    assertEqual(resolveKetoSettings({ [field.key]: max + 1 })[field.key], max, `${field.key}: above the range is pulled down`);
    assert(field.label && field.help, `${field.key}: has a label and a hint`);
  }
});

test('ketoSettingsOverrides stores only what differs from the defaults', () => {
  assertEqual(ketoSettingsOverrides({ ...KETO_DEFAULTS }), null, 'all defaults: nothing to store');
  assertEqual(ketoSettingsOverrides(null), null);
  const one = ketoSettingsOverrides({ ...KETO_DEFAULTS, perMealNetCarbs: KETO_DEFAULTS.perMealNetCarbs + 2 });
  assertEqual(one, { perMealNetCarbs: KETO_DEFAULTS.perMealNetCarbs + 2 });
  const clamped = ketoSettingsOverrides({ dailyNetCarbs: 1e6 });
  assertEqual(clamped, { dailyNetCarbs: ketoSettingLimits('dailyNetCarbs').max }, 'out of range values are stored as the limit');
  assertEqual(resolveKetoSettings(one).dailyNetCarbs, KETO_DEFAULTS.dailyNetCarbs, 'an untouched limit keeps following the default');
});
