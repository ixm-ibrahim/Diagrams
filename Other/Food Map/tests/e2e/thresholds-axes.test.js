import { test, assert, assertEqual } from '../lib/harness.js';
// withApp here is the helper's version: it loads the app a second time when a load does not get through.
import {
  withAppPatiently as withApp, ONE_LOAD, ensureKetoView, sameData, fire, commitInput, nextFrame,
} from './thresholds-helpers.js';
import { NUTRIENT_FIELDS, NUTRIENT_META } from '../../src/data/schema.js';
import { resolveKetoSettings } from '../../src/core/keto.js';
import { defaultConstraintFor, defaultConstraintForServing } from '../../src/core/nutrient-defaults.js';
import { ketoAxisWindows } from '../../src/ui/keto-view.js';

const PICKER = '.axis-picker';
const KETO_TOGGLE = '[data-action="keto-view-toggle"]';
const rowName = (axis) => `#axis-controls .axis-row[data-axis="${axis}"] [data-action="open-picker"]`;

/* The view these tests start from, written into the saved state so they do
 * not depend on what a clean profile happens to default to. */
const INGREDIENTS = { viewLevel: 'individual' };

function rangesOf(app) {
  return app.get('normalized').ranges;
}

/* A nutrient that is on no axis, whose default window differs between the two
 * units, so a window carried over from the wrong unit would show. */
function spareNutrient(app, exclude = []) {
  const used = new Set((app.get('axes') || []).map(a => a.nutrient));
  const ranges = rangesOf(app);
  const hit = NUTRIENT_FIELDS.find(n => !used.has(n) && !exclude.includes(n)
    && !sameData(defaultConstraintFor(n, ranges), defaultConstraintForServing(n, ranges)));
  assert(hit, 'a nutrient with different per-100g and per-serving windows is free');
  return hit;
}

async function openPicker(app, axis) {
  app.click(rowName(axis));
  await nextFrame(app);
  const picker = app.$(PICKER);
  assert(picker && !picker.hidden, 'the axis picker is open');
  return picker;
}

async function swapNutrient(app, nutrient) {
  const select = app.$(`${PICKER} .axis-picker-nutrient`);
  select.value = nutrient;
  fire(app, select, 'change');
  await nextFrame(app);
}

const rangeLegend = (app) => app.$(`${PICKER} .axis-picker-range legend`).textContent;

test('the axis picker names the active unit and gives a swapped-in nutrient a window in that unit', async () => {
  await withApp({ state: { ...INGREDIENTS, nutrientUnit: '100g' } }, async (app) => {
    app.set({ axisControlsOpen: true });
    await app.settle();
    const ranges = rangesOf(app);
    assertEqual(app.get('nutrientUnit') || '100g', '100g');

    await openPicker(app, 0);
    assert(rangeLegend(app).includes('per 100g'), `per 100g in the range label: ${rangeLegend(app)}`);
    const firstOption = app.$(`${PICKER} .axis-picker-nutrient option`).textContent;
    assert(firstOption.includes('per 100g'), `the nutrient list names the unit: ${firstOption}`);

    // Per 100g: a nutrient that was never on an axis arrives with the per-100g default window.
    const nutrient = spareNutrient(app);
    await swapNutrient(app, nutrient);
    assertEqual(app.get('axes')[0].nutrient, nutrient);
    assert(sameData(app.get('axes')[0].constraint, defaultConstraintFor(nutrient, ranges)),
      `per-100g window for ${nutrient}: ${JSON.stringify(app.get('axes')[0].constraint)}`);

    // Unit switched while the picker is open: the wording follows.
    app.set({ nutrientUnit: 'serving' });
    await app.settle();
    await nextFrame(app);
    assert(!app.$(PICKER).hidden, 'the picker stays open across the unit switch');
    assert(rangeLegend(app).includes('per serving') && !rangeLegend(app).includes('per 100g'),
      `per serving in the range label: ${rangeLegend(app)}`);
    const unitShort = NUTRIENT_META[app.get('axes')[0].nutrient].unit;
    assert(rangeLegend(app).includes(`${unitShort} per serving`), 'with the nutrient\'s own unit');

    // Per serving: a nutrient must not bring a per-100g window along. (A
    // different nutrient from the one above, so it is still off the per-100g
    // axes for the last check.)
    const servingNutrient = spareNutrient(app, [nutrient]);
    await swapNutrient(app, servingNutrient);
    assertEqual(app.get('axes')[0].nutrient, servingNutrient);
    assert(sameData(app.get('axes')[0].constraint, defaultConstraintForServing(servingNutrient, ranges)),
      `per-serving window for ${servingNutrient}: ${JSON.stringify(app.get('axes')[0].constraint)}`);

    // A window set per serving is remembered per serving...
    const mine = { min: 0, max: 7 };
    commitInput(app, `${PICKER} .axis-picker-range-max`, mine.max);
    await nextFrame(app);
    assert(sameData(app.get('axes')[0].constraint, mine), 'the typed range is applied');
    const other = spareNutrient(app, [nutrient, servingNutrient]);
    await swapNutrient(app, other);
    assertEqual(app.get('axes')[0].nutrient, other);
    await swapNutrient(app, servingNutrient);
    assert(sameData(app.get('axes')[0].constraint, mine),
      `the per-serving window comes back with the nutrient: ${JSON.stringify(app.get('axes')[0].constraint)}`);

    // ...and does not leak into per 100g: there the nutrient gets its per-100g window.
    app.set({ nutrientUnit: '100g' });
    await app.settle();
    await nextFrame(app);
    assert(sameData(app.get('axes')[0], { ...app.get('axes')[0], nutrient, constraint: defaultConstraintFor(nutrient, ranges) }),
      'the per-100g axes are as they were left');
    assert(!app.get('axes').some(a => a.nutrient === servingNutrient), `${servingNutrient} is not on a per-100g axis yet`);
    await swapNutrient(app, servingNutrient);
    assert(sameData(app.get('axes')[0].constraint, defaultConstraintFor(servingNutrient, ranges)),
      `per 100g, ${servingNutrient} gets the per-100g window: ${JSON.stringify(app.get('axes')[0].constraint)}`);

    // Reset goes to the default window of the unit in use.
    app.set({ nutrientUnit: 'serving' });
    await app.settle();
    await nextFrame(app);
    const current = app.get('axes')[0].nutrient;
    app.click(`${PICKER} .axis-picker-reset`);
    await nextFrame(app);
    assert(sameData(app.get('axes')[0].constraint, defaultConstraintForServing(current, ranges)), 'reset uses the per-serving default');
    app.assertHealthy('after using the axis picker in both units');
  });
}, ONE_LOAD);

test('the open axis picker shows the axis as it is now when the axes are changed from outside it', async () => {
  await withApp({ state: { ...INGREDIENTS, nutrientUnit: '100g' } }, async (app) => {
    await ensureKetoView(app);
    // Per serving before the picker opens, so that the Keto view below
    // changes the axes without changing the unit: the case a refresh on
    // unit changes alone would miss.
    app.set({ nutrientUnit: 'serving', axisControlsOpen: true });
    await app.settle();
    assertEqual(app.get('nutrientUnit'), 'serving');
    await openPicker(app, 0);
    const nutrientShown = () => app.$(`${PICKER} .axis-picker-nutrient`).value;
    const maxShown = () => Number(app.$(`${PICKER} .axis-picker-range-max`).value);
    const before = app.get('axes')[0];
    assertEqual(nutrientShown(), before.nutrient);

    // What a drag on the axis line or "Zoom to fit" does: new axes in the
    // state, nothing passed through the picker.
    const half = Math.max(10, Math.round(before.constraint.max / 2));
    assert(half !== maxShown(), 'the new window differs from the one on show');
    app.set({ axes: app.get('axes').map((a, i) => (i === 0 ? { ...a, constraint: { min: 0, max: half } } : a)) });
    await nextFrame(app);
    assert(!app.$(PICKER).hidden, 'the picker stays open');
    assertEqual(maxShown(), half, 'the range field shows the window the axis has now');

    // The Keto view puts net carbs on this axis. (A click from the keyboard:
    // no pointer press, so nothing closes the picker first.)
    app.click(KETO_TOGGLE);
    await nextFrame(app);
    assertEqual(app.get('nutrientUnit'), 'serving', 'the unit did not change');
    assert(!app.$(PICKER).hidden, 'the picker is still open');
    assertEqual(nutrientShown(), 'net_carbs', 'the picker shows the nutrient now on the axis');
    const windows = ketoAxisWindows(app.get('viewLevel'), resolveKetoSettings(app.get('ketoSettings')));
    assertEqual(maxShown(), windows.net_carbs.max, 'with the window the Keto view gave it');
    assert(rangeLegend(app).includes(`${NUTRIENT_META.net_carbs.unit} per serving`), `unit in the range label: ${rangeLegend(app)}`);

    // Switching the view off puts the earlier axis back, in the picker too.
    app.click(KETO_TOGGLE);
    await nextFrame(app);
    assertEqual(nutrientShown(), before.nutrient);
    assertEqual(maxShown(), half);
    await app.settle();
    app.assertHealthy('after changing the axes with the picker open');
  });
}, ONE_LOAD);

/* After a change the picker draws itself again. The field the user moved to
 * in the meantime has to be the one that has the keyboard afterwards, or what
 * they type next goes to the page (where a digit turns the camera). */
test('the axis picker keeps the keyboard in the field the user is in while it updates', async () => {
  await withApp({ state: { ...INGREDIENTS, nutrientUnit: '100g' } }, async (app) => {
    app.set({ axisControlsOpen: true });
    await app.settle();
    await openPicker(app, 0);
    const field = (cls) => app.$(`${PICKER} .${cls}`);
    const active = () => app.doc.activeElement;
    const cameraBefore = app.fm.camera.position.toArray().map(v => v.toFixed(3)).join(',');

    // Min is typed and left for Max, as a click or Tab does.
    const min = field('axis-picker-range-min');
    min.focus();
    min.value = '5';
    fire(app, min, 'input');
    fire(app, min, 'change');
    field('axis-picker-range-max').focus();
    await nextFrame(app);
    await nextFrame(app);
    assertEqual(app.get('axes')[0].constraint.min, 5, 'Min is applied');
    assert(active() === field('axis-picker-range-max'), `the Max field still has the keyboard (focus on ${active().tagName}.${active().className})`);

    // What is typed now lands in Max, and no key reaches the page's shortcuts.
    fire(app, active(), 'keydown', { key: '2' });
    commitInput(app, active(), 250);
    await nextFrame(app);
    await nextFrame(app);
    assertEqual(app.get('axes')[0].constraint, { min: 5, max: 250 }, 'Max takes the typed value');
    assert(active() === field('axis-picker-range-max'), 'and keeps the keyboard');

    // A number typed but not yet committed survives a refresh from outside.
    active().value = '240';
    fire(app, active(), 'input');
    app.set({ axes: app.get('axes').map((a, i) => (i === 1 ? { ...a, constraint: { ...a.constraint } } : a)) });
    await nextFrame(app);
    await nextFrame(app);
    assertEqual(field('axis-picker-range-max').value, '240', 'the half-typed number is still in the field');
    assert(active() === field('axis-picker-range-max'), 'and the field still has the keyboard');
    commitInput(app, active(), 250);
    await nextFrame(app);

    // One arrow key on the nutrient list changes the nutrient; the list keeps the keyboard for the next.
    const select = field('axis-picker-nutrient');
    select.focus();
    const options = Array.from(select.options).filter(o => !o.disabled && o.value !== select.value);
    select.value = options[0].value;
    fire(app, select, 'change');
    await nextFrame(app);
    await nextFrame(app);
    assertEqual(app.get('axes')[0].nutrient, options[0].value, 'the nutrient changed');
    assert(active() === field('axis-picker-nutrient'), 'the nutrient list still has the keyboard');

    // The same for the radio buttons.
    const radio = app.$(`${PICKER} input[name="ax-dir"]:not(:checked)`);
    const value = radio.value;
    radio.focus();
    radio.checked = true;
    fire(app, radio, 'change');
    await nextFrame(app);
    await nextFrame(app);
    assertEqual(app.get('axes')[0].direction, value);
    assert(active() === app.$(`${PICKER} input[name="ax-dir"][value="${value}"]`), 'the chosen radio button still has the keyboard');

    assertEqual(app.fm.camera.position.toArray().map(v => v.toFixed(3)).join(','), cameraBefore, 'the camera did not move');
    app.assertHealthy('after typing in the axis picker');
  });
}, ONE_LOAD);

test('the Axes panel says which unit its ranges are in, and that the size axis is always per 100g', async () => {
  await withApp({ state: { ...INGREDIENTS, nutrientUnit: '100g' } }, async (app) => {
    app.set({ axisControlsOpen: true });
    await app.settle();
    const title = () => app.$('#axis-controls .axis-controls-title').textContent;
    assert(title().includes('per 100g'), `per 100g in the panel title: ${title()}`);

    app.click('#axis-controls [data-action="size-enable"]');
    await app.settle();
    const sizeRange = () => app.$('#axis-controls .axis-row[data-axis="size"] .axis-row-range').textContent;
    assert(app.get('sizeAxis').enabled, 'the size axis is on');
    assert(sizeRange().includes('per 100g'), `size range labelled per 100g: ${sizeRange()}`);

    app.set({ nutrientUnit: 'serving' });
    await app.settle();
    assert(title().includes('per serving') && !title().includes('per 100g'), `per serving in the panel title: ${title()}`);
    assert(sizeRange().includes('per 100g'), `the size axis still reads per-100g values: ${sizeRange()}`);
    const size = app.get('sizeAxis');
    assert(sameData(size.constraint, defaultConstraintFor(size.nutrient, rangesOf(app))), 'and keeps its per-100g window');
    assert(app.$('#axis-controls .axis-row-size-blurb').textContent.includes('per 100g'), 'the blurb says so too');
    app.assertHealthy('after the Axes panel checks');
  });
}, ONE_LOAD);
