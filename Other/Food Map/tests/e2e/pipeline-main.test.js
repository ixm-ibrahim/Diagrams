import { test, assert, assertEqual } from '../lib/harness.js';
import { openApp, waitFor, sleep } from '../lib/app-driver.js';
import { mealSourceKey } from '../../src/core/meal-rules.js';
import { AXIS_CONSTRAINT_DEFAULTS } from '../../src/core/nutrient-defaults.js';
import { NUTRIENT_FIELDS } from '../../src/data/schema.js';

/* What main.js and the chip rail do with saved settings from the version
 * before this one, how often the scene is drawn, and how the filter pipeline
 * treats the food-group filter, the day plan's add box and the Keto view
 * when filters are cleared. Expected values come from what the running app
 * holds, never from fixed counts. */

const BOOT_TIMEOUT = 150000;
const SLOW = { timeout: 400000 };
const open = (options = {}) => openApp({ ...options, timeout: BOOT_TIMEOUT });

// One app at Ingredients level, shared by the tests that only change state.
let sharedApp = null;
async function ingredientsApp() {
  if (!sharedApp) sharedApp = await open();
  sharedApp.errors.length = 0;
  return sharedApp;
}
function closeSharedApp() {
  if (sharedApp) {
    try { sharedApp.close(); } catch { /* already gone */ }
    sharedApp = null;
  }
}

const frames = (app) => app.fm.renderer.info.render.frame;
const nextFrames = (app, n = 2) => new Promise((resolve) => {
  let left = n;
  const step = () => { if (--left <= 0) resolve(); else app.win.requestAnimationFrame(step); };
  app.win.requestAnimationFrame(step);
});
const chipKinds = (app) => app.$$('#active-filters .active-filter-chip').map(li => li.dataset.kind);
const chipOf = (app, kind, value) => app.$$('#active-filters .active-filter-chip')
  .find(li => li.dataset.kind === kind && (value === undefined || li.dataset.value === String(value))) || null;

/* ---- Drawing the scene --------------------------------------------------- */

test('At rest the scene is drawn at most twice a second, and at once after a change', async () => {
  const app = await ingredientsApp();
  app.set({ selectedIngredientId: null, hoveredIngredientId: null });
  // Let the load fade-in finish and the last second of activity run out.
  await waitFor(() => app.fm.points().update(app.win.performance.now()) === false,
    { timeout: 30000, label: 'the dots to come to rest' });
  await sleep(2000);

  /* The page's own animation-frame ticks are counted beside the draws. A
   * scene drawn on every tick keeps pace with the ticks, so the ceiling of two
   * idle draws a second only tells the two apart once the page has ticked
   * clearly more often than that. On a starved machine it may tick about once
   * a second; the count then goes on (up to 20 s) until it can tell, and a
   * page that never gets there fails as too busy rather than passing. */
  let ticks = 0;
  let counting = true;
  const tick = () => { if (!counting) return; ticks += 1; app.win.requestAnimationFrame(tick); };
  app.win.requestAnimationFrame(tick);
  const atRest = frames(app);
  const startedAt = app.win.performance.now();
  const seconds = () => (app.win.performance.now() - startedAt) / 1000;
  const idleCeiling = () => Math.ceil(2 * seconds()) + 1;
  await sleep(2000);
  while (ticks <= 2 * idleCeiling() && seconds() < 20) await sleep(500);
  const drawnAtRest = frames(app) - atRest;
  const took = seconds();
  const ceiling = Math.ceil(2 * took) + 1;
  counting = false;
  assert(ticks > 2 * ceiling,
    `the page ticked only ${ticks} frames in ${took.toFixed(1)} s, too few to tell idle draws apart (machine too busy)`);
  assert(drawnAtRest <= ceiling,
    `at rest at most two frames a second are drawn (drew ${drawnAtRest} of ${ticks} frames in ${took.toFixed(1)} s)`);

  // A change of state is drawn on the next frame.
  const dot = app.dataset()[0];
  const beforeSelect = frames(app);
  app.set({ selectedIngredientId: dot.id });
  await nextFrames(app, 2);
  assert(frames(app) > beforeSelect, 'selecting a dot draws it in its selected look on the next frame');
  app.set({ selectedIngredientId: null });

  // So is a pointer moving over the canvas.
  await sleep(1500);
  const canvas = app.fm.renderer.domElement;
  const beforeMove = frames(app);
  canvas.dispatchEvent(new app.win.PointerEvent('pointermove', { bubbles: true, clientX: 10, clientY: 10 }));
  await nextFrames(app, 2);
  assert(frames(app) > beforeMove, 'a pointer move over the canvas is drawn at once');

  // And a camera move made from code, with no input event at all.
  await sleep(1500);
  const beforeCamera = frames(app);
  app.fm.camera.position.x += 0.01;
  await nextFrames(app, 2);
  assert(frames(app) > beforeCamera, 'a camera move is drawn at once');

  /* The last steps of damping move the camera by less than OrbitControls
   * reports as a move; the frame loop goes by the camera's pose, so they
   * are drawn too. */
  await sleep(1500);
  const beforeTiny = frames(app);
  const controls = app.fm.controls;
  if (controls) assertEqual(controls.update(), false, 'a step this small is one the controls do not report');
  app.fm.camera.position.x += 1e-5;
  if (controls) assertEqual(controls.update(), false, 'the controls report no move for it');
  await nextFrames(app, 2);
  assert(frames(app) > beforeTiny, 'a camera step too small for the controls to report is still drawn');
  app.assertHealthy('after the drawing checks');
}, SLOW);

test('Orthographic end-on view: rebuilt axis labels keep the fade of the ones they replace', async () => {
  const app = await ingredientsApp();
  app.set({ cameraMode: 'orthographic' });
  await nextFrames(app, 2);
  app.fm.snapToAxis('x');
  const hidden = await waitFor(() => {
    const index = app.get('hiddenAxisIndex');
    return Number.isInteger(index) ? { index } : null;
  }, { timeout: 10000, label: 'an axis to be reported as end-on' });
  const nameVisible = () => app.fm.axes.axisNameSprites[hidden.index].visible;
  assertEqual(nameVisible(), false, 'the end-on axis name is hidden');

  // Pan another axis's window: the axes are rebuilt with the camera standing still.
  const axes = app.get('axes').map(axis => ({ ...axis, constraint: { ...axis.constraint } }));
  const other = (hidden.index + 1) % axes.length;
  axes[other].constraint = { min: axes[other].constraint.min, max: axes[other].constraint.max * 0.9 };
  app.set({ axes });
  await nextFrames(app, 3);
  assertEqual(nameVisible(), false, 'after an axis change the end-on name stays hidden');
  const ticks = app.fm.axes.tickLabelSprites && app.fm.axes.tickLabelSprites[hidden.index];
  if (ticks) assert(ticks.every(sprite => !sprite.visible), 'and so do its tick numbers');

  app.set({ theme: app.get('theme') === 'light' ? 'dark' : 'light' });
  await nextFrames(app, 3);
  assertEqual(nameVisible(), false, 'and after a theme change');
  app.set({ cameraMode: 'perspective' });
  await nextFrames(app, 2);
  app.assertHealthy('after the orthographic checks');
}, SLOW);

/* ---- Slider bounds ------------------------------------------------------- */

test('A threshold step does not aggregate the saved meals again', async () => {
  const app = await ingredientsApp();
  const ingredients = app.fm.getIngredients();
  let reads = 0;
  /* Every aggregation of a saved meal reads its ingredient list once. A
   * save reads it too, through JSON.stringify; that is not counted. */
  const meals = [0, 1, 2].map((i) => {
    const rows = [{ ingredientId: ingredients[i].id, grams: 100 }];
    const meal = { id: `probe-meal-${i}`, name: `Probe meal ${i}` };
    Object.defineProperty(meal, 'ingredients', { enumerable: true, get() {
      if (!String(new Error().stack).includes('JSON.stringify')) reads += 1;
      return rows;
    } });
    return meal;
  });
  app.set({ userMeals: meals });
  await sleep(500);

  const start = app.get('thresholds');
  reads = 0;
  for (let step = 1; step <= 5; step++) {
    const next = { ...app.get('thresholds'), calories: { min: start.calories.min, max: start.calories.max - step } };
    app.set({ thresholds: next });
    await sleep(0);
  }
  await sleep(600);
  assert(reads <= 3, `five threshold steps with three saved meals read their recipes ${reads} times`);

  // The bounds still follow the meals: a new list is read once more.
  reads = 0;
  app.set({ userMeals: [...meals] });
  app.set({ thresholds: { ...app.get('thresholds'), calories: { ...start.calories } } });
  await sleep(600);
  assert(reads >= 3, `a changed meal list is aggregated again (${reads} reads)`);
  app.set({ userMeals: [], thresholds: start });
  await sleep(300);
  app.assertHealthy('after the threshold steps');
}, SLOW);

/* ---- Categories level ---------------------------------------------------- */

test('Categories level: "−" on a food group hides a category only once none of its foods is left', async () => {
  const app = await ingredientsApp();
  app.set({ viewLevel: 'category', categoryGroupBy: 'category' });
  await waitFor(() => app.dataset().length > 0 && app.dataset()[0].id !== app.fm.getIngredients()[0].id,
    { timeout: 20000, label: 'the Categories level to be plotted' });
  const ingredients = app.fm.getIngredients();
  const groupsOf = new Map();
  for (const f of ingredients) {
    if (!f.category) continue;
    if (!groupsOf.has(f.category)) groupsOf.set(f.category, new Set());
    groupsOf.get(f.category).add(f.food_group);
  }
  const mixed = [...groupsOf.entries()].find(([, groups]) => groups.size > 1);
  assert(mixed, 'the data has a category whose foods are in more than one food group');
  const [mixedCategory, mixedGroups] = mixed;
  const group = [...mixedGroups][0];
  app.set({ foodGroupFilter: { included: [], excluded: [group] } });
  await sleep(150);
  const shownNames = new Set(app.visibleNames());
  assert(shownNames.has(mixedCategory), `${mixedCategory} stays: not all of its foods are in ${group}`);
  for (const [name, groups] of groupsOf) {
    const allInGroup = groups.size === 1 && groups.has(group);
    assertEqual(shownNames.has(name), !allInGroup, `${name}: shown unless every food in it is in ${group}`);
  }

  // The switches still act on the "+" list: AND wants every ticked group.
  const pair = [...mixedGroups].slice(0, 2);
  app.set({ foodGroupFilter: { included: pair, excluded: [] }, foodGroupFilterMatch: 'all' });
  await sleep(150);
  const both = [...groupsOf.entries()].filter(([, groups]) => pair.every(g => groups.has(g))).map(([n]) => n).sort();
  assertEqual(app.visibleNames().sort(), both, 'AND keeps the categories holding foods of both groups');
  app.set({ foodGroupFilter: { included: [], excluded: [] }, foodGroupFilterMatch: 'any', viewLevel: 'individual' });
  await sleep(150);
  app.assertHealthy('after the food-group checks');
}, SLOW);

/* ---- Keto view and Clear all --------------------------------------------- */

test('Clearing the keto filter leaves the Keto view, and leaving it brings back no cleared rule', async () => {
  const app = await ingredientsApp();
  const keto = await app.win.eval('import("/src/ui/keto-view.js")');
  app.set({ ruleFilters: ['low-carb'] });
  await sleep(100);
  keto.setKetoView(app.state, true);
  await sleep(200);
  assertEqual(app.get('ketoView'), true);
  assertEqual(app.get('ruleFilters'), ['low-carb', 'keto']);

  app.click('#active-filters .active-filters-clear');
  await sleep(300);
  assertEqual(app.get('ketoView'), false, 'Clear all leaves the Keto view');
  assertEqual(app.get('ruleFilters'), [], 'with no rule filter left');
  assertEqual(app.get('nutrientUnit'), '100g', 'and the unit the user had before the view');
  const button = app.$('.keto-view-btn');
  if (button) assertEqual(button.getAttribute('aria-pressed'), 'false', 'the header button is released');

  keto.setKetoView(app.state, true);
  await sleep(200);
  keto.setKetoView(app.state, false);
  await sleep(200);
  assertEqual(app.get('ruleFilters'), [], 'leaving the view again does not bring the cleared Low-carb rule back');

  // The × on the Keto chip leaves the view too; a rule the user did not clear stays.
  app.set({ ruleFilters: ['low-carb'] });
  keto.setKetoView(app.state, true);
  await sleep(300);
  chipOf(app, 'rule', 'keto').querySelector('.active-filter-chip-x').click();
  await sleep(300);
  assertEqual(app.get('ketoView'), false, 'removing the Keto chip leaves the view');
  assertEqual(app.get('ruleFilters'), ['low-carb'], 'Low-carb, which the user kept, stays');
  app.set({ ruleFilters: [] });
  await sleep(200);
  app.assertHealthy('after the Keto view checks');
  closeSharedApp();
}, SLOW);

test('Any control that drops the keto rule leaves the Keto view, and a rule cleared in the view stays cleared', async () => {
  const app = await ingredientsApp();
  try {
    const keto = await app.win.eval('import("/src/ui/keto-view.js")');
    app.set({ ruleFilters: ['low-carb'] });
    await sleep(100);
    keto.setKetoView(app.state, true);
    await sleep(200);
    assertEqual(app.get('ruleFilters'), ['low-carb', 'keto']);

    // Low-carb is cleared while the view is on; leaving must not bring it back.
    app.set({ ruleFilters: ['keto'] });
    await sleep(100);
    keto.setKetoView(app.state, false);
    await sleep(200);
    assertEqual(app.get('ruleFilters'), [], 'Low-carb, cleared while the view was on, stays cleared');

    /* The profile presets and any other control that writes the rule list
     * without the keto rule: the view follows, with the unit put back. */
    keto.setKetoView(app.state, true);
    await sleep(200);
    assertEqual(app.get('nutrientUnit'), 'serving');
    app.set({ ruleFilters: [] });
    await sleep(300);
    assertEqual(app.get('ketoView'), false, 'the view is left when its rule goes');
    assertEqual(app.get('nutrientUnit'), '100g', 'and the unit from before the view is back');
    assertEqual(app.get('ruleFilters'), [], 'with no rule filter');
    app.assertHealthy('after dropping the keto rule');
  } finally {
    closeSharedApp();
  }
}, SLOW);

/* ---- The day plan's add box ---------------------------------------------- */

test('Today add box offers the records of the sources switched on, whatever is loaded', async () => {
  const app = await open({ state: { viewLevel: 'meal' } });
  try {
    app.set({ mealSources: { ...app.get('mealSources'), corpus: true } });
    await waitFor(() => app.fm.getSourceCounts().corpus > 0, { timeout: 60000, label: 'the corpus records to load' });
    const corpusIds = new Set(app.fm.getMealRecords().filter(r => mealSourceKey(r) === 'corpus').map(r => String(r.id)));
    const probe = app.fm.getMealRecords().find(r => mealSourceKey(r) === 'corpus' && r.name);
    app.set({ mealSources: { ...app.get('mealSources'), corpus: false } });
    await sleep(300);
    assert(corpusIds.size > 0 && app.fm.getSourceCounts().corpus > 0, 'the corpus records stay in memory');

    const toggle = app.$('#section-day-plan .rail-section-toggle');
    if (app.$('#section-day-plan').dataset.collapsed === 'true') toggle.click();
    const input = app.$('#section-day-plan .day-add-input');
    const offered = async (query) => {
      input.focus();
      input.value = '';
      input.dispatchEvent(new app.win.Event('input', { bubbles: true }));
      input.value = query;
      input.dispatchEvent(new app.win.Event('input', { bubbles: true }));
      await sleep(300);
      return app.$$('#section-day-plan .meal-add-option[data-kind="meal"]').map(el => el.dataset.refId);
    };
    const off = await offered(probe.name);
    assertEqual(off.filter(id => corpusIds.has(id)), [], `with the corpus off, "${probe.name}" offers no corpus estimate`);

    app.set({ mealSources: { ...app.get('mealSources'), corpus: true } });
    await sleep(300);
    const on = await offered(probe.name);
    assert(on.includes(String(probe.id)), `with the corpus on, "${probe.name}" is offered`);

    // Two ticked cuisines under AND are alternatives.
    const cuisines = [...new Set(app.dataset().map(m => m.cuisine).filter(Boolean))].slice(0, 2);
    assertEqual(cuisines.length, 2, 'the Meals view has two cuisines');
    app.set({ cuisineFilter: { included: cuisines }, dietCuisineFilterMatch: 'all' });
    await sleep(200);
    const expected = app.dataset().filter(m => cuisines.includes(m.cuisine)).map(m => m.id).sort();
    assert(expected.length > 0);
    assertEqual(app.visibleIds().sort(), expected, 'AND with two cuisines shows the meals of either');
    app.assertHealthy('after the add box and cuisine checks');
  } finally {
    app.close();
  }
}, SLOW);

/* ---- Phone ----------------------------------------------------------------- */

test('On a phone the empty Active filters box starts collapsed, and its pill opens it', async () => {
  const app = await open({ width: 375, height: 812 });
  try {
    const box = app.$('#active-filters');
    assertEqual(chipKinds(app), [], 'nothing is filtered');
    assert(box.classList.contains('is-collapsed'), 'the empty box starts as its pill');
    app.click('#active-filters .active-filters-expand');
    await sleep(100);
    assert(!app.$('#active-filters').classList.contains('is-collapsed'), 'the pill opens it');
    app.assertHealthy('on a phone');
  } finally {
    app.close();
  }
}, SLOW);

/* ---- Settings written by the version before this one -------------------- */

/* The slider defaults per 100 g of that version: the preset, widened to the
 * largest value in its own data. Net carbs is newer than it. */
const PREVIOUS_UNTOUCHED = Object.fromEntries(NUTRIENT_FIELDS.filter(n => n !== 'net_carbs')
  .map(n => [n, { min: 0, max: AXIS_CONSTRAINT_DEFAULTS[n].max }]));
// Where its guided tour left every slider: the largest value of each nutrient in its data.
const PREVIOUS_AFTER_TOUR = {
  ...PREVIOUS_UNTOUCHED,
  calories: { min: 0, max: 902 }, protein: { min: 0, max: 86 }, fiber: { min: 0, max: 80 },
  sodium: { min: 0, max: 38758 }, iron: { min: 0, max: 66.4 },
};

function assertNoThresholdFilter(app, context) {
  assertEqual(chipKinds(app).filter(kind => kind === 'threshold'), [], `${context}: no threshold chip`);
  assertEqual(app.hiddenIds().size, 0, `${context}: nothing is hidden`);
  assertEqual(app.win.location.hash, '', `${context}: the address carries no limit`);
}

test('A profile saved by the previous version brings no threshold filter nobody set', async () => {
  for (const [label, thresholds] of [['sliders untouched', PREVIOUS_UNTOUCHED], ['after its tour', PREVIOUS_AFTER_TOUR]]) {
    // That version saved no ketoView key.
    const app = await open({ state: { viewLevel: 'individual', thresholds, thresholdMode: 'filter' } });
    try {
      await sleep(400);
      assertNoThresholdFilter(app, label);
      const ironMax = Math.max(...app.fm.getIngredients().map(f => +f.iron || 0));
      assert(app.get('thresholds').iron.max >= ironMax, `${label}: the iron slider rests at or beyond ${ironMax}`);
      app.set({ thresholdMode: 'score' });
      await sleep(200);
      assertEqual(app.$('#active-filters .active-filter-chip[data-kind="threshold"]'), null,
        `${label}: Score mode has no slider to rank by`);
      app.assertHealthy(label);
    } finally {
      app.close();
    }
  }

  /* The first save of this version adds ketoView, after which a load reads
   * the stored windows as this version's own. So the re-read windows must
   * have reached storage by then, or the tour's rests come back as limits. */
  const toured = await open({ state: { viewLevel: 'individual', thresholds: PREVIOUS_AFTER_TOUR, thresholdMode: 'filter' } });
  try {
    await sleep(400);
    toured.set({ theme: toured.get('theme') === 'dark' ? 'light' : 'dark' });
    await sleep(800);
    const stored = JSON.parse(toured.win.localStorage.getItem('foodMap.state.v1') || '{}');
    assert('ketoView' in stored, 'the save after a setting change holds ketoView');
    assertEqual(stored.thresholds.iron, toured.get('thresholds').iron, 'the re-read iron window is what storage holds');
  } finally {
    toured.close();
  }
  const reloaded = await open({ keepStorage: true });
  try {
    await sleep(400);
    assertNoThresholdFilter(reloaded, 'after its tour, on the next load');
  } finally {
    reloaded.close();
  }

  // A limit the user did set survives: from that version, and from this one.
  const iron = { min: 0, max: 40 };
  const oldLimit = await open({ state: { viewLevel: 'individual', thresholds: { ...PREVIOUS_UNTOUCHED, iron } } });
  try {
    await sleep(400);
    assertEqual(oldLimit.get('thresholds').iron, iron, 'an iron limit saved by the previous version is kept');
    assert(chipOf(oldLimit, 'threshold', 'iron'), 'and has its chip');
  } finally {
    oldLimit.close();
  }
  const protein = { min: 0, max: 86 };
  const current = await open({ state: { viewLevel: 'individual', ketoView: false, thresholds: { protein } } });
  try {
    await sleep(400);
    assertEqual(current.get('thresholds').protein, protein,
      'a limit this version saved where the previous one used to rest is kept');
  } finally {
    current.close();
  }
}, SLOW);

test('A link written by the previous version brings no limit nobody set; a real one is kept', async () => {
  const link = (payload) => '#' + encodeURIComponent(JSON.stringify(payload));
  const untouched = await open({ hash: link({ m: 'filter', t: { iron: [0, 100] } }) });
  try {
    await sleep(500);
    assertNoThresholdFilter(untouched, 'an old link with the untouched iron range');
  } finally {
    untouched.close();
  }
  const limited = await open({ hash: link({ m: 'filter', t: { iron: [0, 40] } }) });
  try {
    await sleep(500);
    assertEqual(limited.get('thresholds').iron, { min: 0, max: 40 }, 'an old link with an iron limit keeps it');
    assert(chipOf(limited, 'threshold', 'iron'), 'and shows its chip');
  } finally {
    limited.close();
  }
}, SLOW);

test('An imported file from the previous version brings no threshold filter nobody set', async () => {
  const app = await open();
  try {
    const persistence = await app.win.eval('import("/src/core/persistence.js")');
    const file = JSON.stringify({ version: 1, thresholds: PREVIOUS_AFTER_TOUR, viewLevel: 'individual' });
    // What the settings menu does with an imported file.
    const applied = persistence.importJson(app.state, file);
    app.fm.rebaseImportedThresholds(applied);
    await sleep(500);
    assertNoThresholdFilter(app, 'after the import');

    // An export of this version is read as written.
    const own = JSON.stringify({ version: 1, ketoView: false, thresholds: { protein: { min: 0, max: 86 } } });
    app.fm.rebaseImportedThresholds(persistence.importJson(app.state, own));
    await sleep(200);
    assertEqual(app.get('thresholds').protein, { min: 0, max: 86 }, 'a limit in this version\'s export is kept');
    app.assertHealthy('after the imports');
  } finally {
    app.close();
  }
}, SLOW);

test('Import in the settings menu moves the untouched sliders of an old file to today\'s defaults', async () => {
  const app = await open();
  try {
    app.click('.config-menu-button');
    app.click('.config-menu-item[data-action="import"]');
    await waitFor(() => app.$('.config-modal'), { label: 'the import dialog' });
    const text = app.$('.config-modal-text');
    text.value = JSON.stringify({ version: 1, thresholds: PREVIOUS_AFTER_TOUR, viewLevel: 'individual' });
    text.dispatchEvent(new app.win.Event('input', { bubbles: true }));
    app.click('.config-modal-apply');
    await sleep(500);
    assertNoThresholdFilter(app, 'after Import in the menu');
    const ironMax = Math.max(...app.fm.getIngredients().map(f => +f.iron || 0));
    assert(app.get('thresholds').iron.max >= ironMax, `the iron slider rests at or beyond ${ironMax}, not at 66.4`);
    app.assertHealthy('after Import in the menu');
  } finally {
    app.close();
  }
}, SLOW);
