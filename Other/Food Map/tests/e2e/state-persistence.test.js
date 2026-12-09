import { test as registerTest, assert, assertEqual, loadData } from '../lib/harness.js';
import { openApp as openAppOnce, waitFor } from '../lib/app-driver.js';
import { PERSISTABLE_KEYS } from '../../src/core/persistence.js';

const BLOB_KEY = 'foodMap.state.v1';
const MEALS_KEY = 'foodMap.userMeals';

/* Several suites can be running on one machine at once. The browser is then
 * starved to the point where a frame has not even received its page after a
 * minute (seen with the driver's default of 60 s: "no boot message", while
 * the tests before and after booted in seconds). That is slowness, not the
 * kind of failure these tests are after, so a boot is given longer here than
 * the driver's default, and a test (some boot the app twice) longer than the
 * page's. A boot that works is not slowed by either. */
const BOOT_TIMEOUT = 150000;
const TEST_TIMEOUT = 480000;
// For something the app does on a timer or after an await, once it is up.
const UI_TIMEOUT = 60000;

const test = (name, fn) => registerTest(name, fn, { timeout: TEST_TIMEOUT });
const openApp = (options = {}) => openAppOnce({ timeout: BOOT_TIMEOUT, ...options });
async function withApp(options, body) {
  const app = await openApp(options);
  try {
    return await body(app);
  } finally {
    app.close();
  }
}

/* If any saved or imported text were ever written to the page as markup,
 * this would run and leave a mark on the app's window. */
const MARKUP = '<img src=x onerror="window.__wsStateInjected = true">';

let ingredientIds = null;
/* Ids that exist in the data as it is today. */
async function realIngredientIds() {
  if (!ingredientIds) {
    const all = await loadData('src/data/ingredients.json');
    ingredientIds = all.filter(item => item.serving_grams > 0).slice(0, 3).map(item => item.id);
    assert(ingredientIds.length === 3, 'the dataset has ingredients to build test meals from');
  }
  return ingredientIds;
}

function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])]));
  }
  return value;
}
const assertSame = (actual, expected, message) => assertEqual(sorted(actual), sorted(expected), message);
const plain = (value) => JSON.parse(JSON.stringify(value));

function assertNothingInjected(app, when) {
  assert(app.win.__wsStateInjected !== true, `markup from saved text ran as HTML ${when}`);
}

/* Use the app enough to reach the code that reads saved state: every view
 * level, the table, and back. */
async function exerciseApp(app, context) {
  for (const patch of [
    { viewLevel: 'meal' }, { view: 'table' }, { viewLevel: 'category' },
    { view: '3d' }, { nutrientUnit: 'serving' }, { viewLevel: 'individual', nutrientUnit: '100g' },
  ]) {
    app.set(patch);
    await app.settle(250);
    app.assertHealthy(`${context}, after ${JSON.stringify(patch)}`);
  }
  assert(app.dataset().length > 0, `${context}: the ingredient dataset is plotted`);
}

async function openMenuItem(app, action) {
  app.click('.config-menu-button');
  const item = app.$(`.config-menu-item[data-action="${action}"]`);
  assert(item, `the menu has a "${action}" item`);
  assert(!app.$('.config-menu').hidden, 'the menu is open');
  return item;
}

/* A key press on whatever has the keyboard. Returns the event, whose
 * defaultPrevented says whether the app kept the key for itself. */
function press(app, key, { shiftKey = false } = {}) {
  const event = new app.win.KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
  app.doc.activeElement.dispatchEvent(event);
  return event;
}

async function openImportDialog(app, action) {
  (await openMenuItem(app, action)).click();
  await waitFor(() => app.$('.config-modal'), { label: 'the import dialog' });
  return {
    text: app.$('.config-modal-text'),
    status: () => app.$('.config-modal-status').textContent,
    type(value) {
      this.text.value = value;
      this.text.dispatchEvent(new app.win.Event('input', { bubbles: true }));
    },
    apply: () => app.click('.config-modal-apply'),
    closed: () => waitFor(() => !app.$('.config-modal'), { timeout: UI_TIMEOUT, label: 'the import dialog to close' }),
  };
}

// ----- Corrupted saved state ----------------------------------------------------

test('saved state that is not even JSON does not stop the app', async () => {
  const raw = '{"version":1,"viewLevel":"meal","userMeals":[{"id":"x"';
  await withApp({ storage: { [BLOB_KEY]: raw } }, async (app) => {
    app.assertHealthy('after boot');
    assertEqual(app.get('viewLevel'), 'individual', 'defaults apply');
    assertEqual(localStorage.getItem('foodMap.state.unreadable'), raw, 'the unreadable text is set aside, not lost');
    await exerciseApp(app, 'unparseable saved state');
  });
});

test('saved state full of wrong types and markup boots into a working app', async () => {
  const [a, b] = await realIngredientIds();
  const hostile = {
    version: 1,
    theme: MARKUP, viewLevel: 'galaxy', view: 7, cameraMode: null, nutrientUnit: ['serving'],
    categoryGroupBy: MARKUP, colorScheme: {}, zoomAnchor: 3, remixMode: MARKUP,
    axes: null, axes100g: 'x', axesServing: [{ nutrient: MARKUP }, null, 5],
    sizeAxis: { enabled: true, nutrient: MARKUP, constraint: { min: 'a', max: null } },
    nutrientPrefs: [MARKUP], axisLabelsVisible: 'no',
    tableColumns: 7, compositeWeights: { calories: MARKUP, protein: null }, tableSort: { column: 5, direction: MARKUP },
    ingredientFilter: null, ingredientFilterMatch: 5, ingredientFilterScope: MARKUP,
    categoryFilter: 'Poultry', foodGroupFilter: { included: 5, excluded: MARKUP },
    tagFilter: { 0: 'breakfast' }, dietFilter: [], cuisineFilter: 9,
    restrictions: 'halal', ruleFilters: [MARKUP, 5, null], mealSources: [true],
    mealComposition: { added: 5, removed: MARKUP }, mealFilters: MARKUP,
    thresholds: 'abc', thresholdsServing: { calories: { min: 900, max: 1 }, carbs: null, protein: [0, 1] },
    thresholdMode: MARKUP, nutrientProfileMode: 0,
    legendHidden: { rgb: 5, food_group: MARKUP }, legendOpen: 'open', axisControlsOpen: 0, activeFiltersOpen: null,
    ketoSettings: MARKUP, ketoView: 'on', ketoViewSnapshot: [MARKUP],
    dayPlan: { entries: [null, MARKUP, { refType: 'meal' }, { refType: 'x', refId: a, servings: 1 }] },
    dayTargets: MARKUP,
    leftRailOpen: 'true', rightRailOpen: 0, mealsCuratedOpen: MARKUP, mealsUserOpen: [],
    userMeals: [
      null, 7, MARKUP, { id: 5, name: 'numeric id' }, { name: 'no id' },
      {
        id: 'ws-repaired', name: MARKUP, notes: { text: MARKUP }, tags: MARKUP, servings: -2, yield_grams: MARKUP,
        url: 'javascript:window.__wsStateInjected=true',
        ingredients: [null, MARKUP, { ingredientId: a, grams: MARKUP }, { ingredientId: b, grams: '40' },
          { ingredientId: a, grams: 120 }, { ingredientId: 9, grams: 10 }, { ingredientId: b, grams: -1 }],
      },
    ],
    somethingUnknown: MARKUP,
  };
  await withApp({ storage: { [BLOB_KEY]: JSON.stringify(hostile) } }, async (app) => {
    app.assertHealthy('after boot');
    assertEqual(app.get('viewLevel'), 'individual');
    assertEqual(app.get('view'), '3d');
    assertEqual(app.get('nutrientUnit'), '100g');
    assertEqual(app.get('restrictions'), []);
    assertEqual(app.get('ruleFilters') || [], []);
    assert(Array.isArray(app.get('axes')) && app.get('axes').length === 3, 'the default axes are in place');
    for (const key of ['thresholds', 'thresholdsServing']) {
      for (const [nutrient, range] of Object.entries(app.get(key))) {
        assert(Number.isFinite(range.min) && Number.isFinite(range.max) && range.min <= range.max, `${key}.${nutrient} is a real range`);
      }
    }
    const meals = app.get('userMeals');
    assertEqual(meals.map(meal => meal.id), ['ws-repaired'], 'only the meal that can be kept is kept');
    assertSame(meals[0].ingredients, [{ ingredientId: b, grams: 40 }, { ingredientId: a, grams: 120 }]);
    assertEqual(meals[0].name, MARKUP, 'its name is kept as text');
    for (const gone of ['notes', 'tags', 'servings', 'yield_grams', 'url']) {
      assert(!(gone in meals[0]), `its unusable ${gone} is gone`);
    }
    assertEqual((app.get('dayPlan') || { entries: [] }).entries, []);

    await exerciseApp(app, 'hostile saved state');
    app.set({ viewLevel: 'meal' });
    await app.settle();
    assert(app.dataset().some(item => item.id === 'ws-repaired'), 'the repaired meal is plotted at the Meals level');
    app.assertHealthy('with the repaired meal plotted');
    assertNothingInjected(app, 'after using the app');

    const saved = app.savedState();
    assert(saved && saved.version === 2, 'the app saved its state again');
    assertEqual(saved.userMeals.length, 1, 'and what it saved is the repaired list');
    assert(saved.userMeals[0].ingredients.every(row => typeof row.grams === 'number'), 'with numeric grams');
    assert(!JSON.stringify({ ...saved, userMeals: null }).includes('onerror'), 'no junk setting was written back');
  });
});

test('well-formed saved state that names things which do not exist still gives a working app', async () => {
  const state = {
    tableSort: { column: 'no-such-column', direction: 'desc' },
    restrictions: ['no-such-restriction'], tagFilter: ['no-such-tag'],
    categoryFilter: { included: [], excluded: ['No such category'] },
    foodGroupFilter: { included: [], excluded: ['No such group'] },
    dietFilter: { included: ['no-such-diet'] }, cuisineFilter: { included: ['Nowhere'] },
    mealComposition: { added: ['No such category'], removed: [] },
    ingredientFilter: { excludedIds: ['no-such-ingredient'] },
    legendHidden: { rgb: ['no-such-channel'], food_group: ['No such group'] },
    tableColumns: { 'no-such-column': true }, compositeWeights: { 'no-such-nutrient': 2 },
    dayPlan: { entries: [{ id: 'd1', refType: 'meal', refId: 'no-such-meal', servings: 1 },
      { id: 'd2', refType: 'ingredient', refId: 'no-such-ingredient', servings: 2 }] },
    userMeals: [
      { id: 'ws-ghost', name: 'Ghost', ingredients: [{ ingredientId: 'no-such-ingredient', grams: 100 }] },
      { id: 'ws-ghost-remix', name: 'Ghost remix', ingredient_categories: ['No such category'], ingredients: [] },
    ],
  };
  await withApp({ state }, async (app) => {
    app.assertHealthy('after boot');
    assertEqual(app.get('tableSort'), state.tableSort, 'the saved sort is loaded');
    await exerciseApp(app, 'unknown names in saved state');
  });
});

test('meals stored only under their own key load, checked', async () => {
  const [a] = await realIngredientIds();
  const meal = { id: 'ws-own-key', name: 'From the meals key', ingredients: [{ ingredientId: a, grams: 80 }] };
  await withApp({ storage: { [MEALS_KEY]: [null, meal, { name: MARKUP }, { id: 'ws-own-key', name: 'Twice' }] } }, async (app) => {
    app.assertHealthy('after boot');
    assertSame(app.get('userMeals'), [meal]);
    await exerciseApp(app, 'meals from their own key');
    assertNothingInjected(app, 'with meals from their own key');
  });
});

test('table preferences stored only under their own keys load, checked', async () => {
  const storage = {
    'foodMap.tableColumns': { category: MARKUP, subcategory: true, composite: false },
    'foodMap.compositeWeights': { calories: MARKUP, protein: 2, fat: null },
  };
  // A settings blob exists but says nothing about the table.
  await withApp({ state: { colorScheme: 'food_group' }, storage }, async (app) => {
    app.assertHealthy('after boot');
    assertSame(app.get('tableColumns'), { subcategory: true, composite: false }, 'only the usable column choices are loaded');
    assertSame(app.get('compositeWeights'), { protein: 2 }, 'and only the usable weights');
    app.set({ view: 'table' });
    await app.settle();
    app.assertHealthy('with the table showing');
    assert(app.$('th[data-column="subcategory"]'), 'the column switched on in storage is shown');
    assert(!app.$('th[data-column="composite"]'), 'the one switched off is not');
    assert(app.$('th[data-column="category"]'), 'a column whose stored choice was unusable follows its default');
    assertNothingInjected(app, 'with table preferences from their own keys');
  });
});

// ----- What is saved, and when ---------------------------------------------------

test('a meal is saved the moment it is made, and the new settings survive a reload', async () => {
  const [a, b] = await realIngredientIds();
  const meal = { id: 'ws-instant', name: 'Saved at once', ingredients: [{ ingredientId: a, grams: 60 }], servings: 1 };
  const settings = {
    tableSort: { column: 'protein', direction: 'desc' },
    ruleFilters: ['keto'],
    mealSources: { curated: true, cookbook: false, mine: true, corpus: false },
    ketoSettings: { dailyNetCarbs: 30 },
    dayTargets: { net_carbs: 25, protein: 110, calories: null, fiber: null, sodium: null, potassium: null, magnesium: null },
    dayPlan: { entries: [{ id: 'ws-d1', refType: 'ingredient', refId: b, servings: 2 }] },
  };
  await withApp({}, async (app) => {
    app.set({ userMeals: [meal] });
    // No waiting: closing the tab right now must not lose the meal.
    assertSame(app.savedState().userMeals, [meal], 'in the saved blob at once');
    assertSame(JSON.parse(localStorage.getItem(MEALS_KEY)), [meal], 'and under its own key');
    app.set(settings);
    await app.settle();
    app.assertHealthy('after setting the new keys');
  });
  const again = await openApp({ keepStorage: true });
  try {
    again.assertHealthy('after the reload');
    assertSame(again.get('userMeals'), [meal]);
    for (const [key, value] of Object.entries(settings)) assertSame(again.get(key), value, `${key} survives a reload`);
  } finally {
    again.close();
  }
});

test('a setting changed just before the page is reloaded is not lost', async () => {
  const app = await openApp({});
  try {
    app.win.__wsBeforeReload = true;
    app.set({ restrictions: ['vegan'], colorScheme: 'food_group' });
    // No waiting: the save for these is still queued when the page goes away.
    app.win.location.reload();
    const fresh = await waitFor(() => {
      const win = app.frame.contentWindow;
      return win && !win.__wsBeforeReload && win.__foodMapBooted && win.__foodMapState ? win.__foodMapState : null;
    }, { timeout: BOOT_TIMEOUT, label: 'the app to come back after the reload' });
    assertEqual(fresh.get('restrictions'), ['vegan'], 'the restriction set a moment before the reload is there');
    assertEqual(fresh.get('colorScheme'), 'food_group');
  } finally {
    app.close();
  }
});

// ----- The menu ------------------------------------------------------------------

test('the menu says what each action covers, links to the cookbook and can restart the tour', async () => {
  await withApp({}, async (app) => {
    const label = (action) => app.$(`.config-menu-item[data-action="${action}"]`).textContent.trim();
    await openMenuItem(app, 'export');
    assertEqual(label('export'), 'Export meals and settings');
    assertEqual(label('import'), 'Import (replace everything)');
    assertEqual(label('import-meals'), 'Import meals only (merge)');
    assertEqual(label('reset'), 'Reset settings (keeps your meals)');
    assertEqual(label('tutorial'), 'Show the tour again');

    const link = app.$('.config-menu a[data-action="cookbook"]');
    assert(link, 'the cookbook entry is a real link');
    assertEqual(link.textContent.trim(), 'Keto bread & pasta recipes');
    assertEqual(link.getAttribute('href'), '../The%20Keto%20Bread%20%26%20Pasta%20Book.html');
    assertEqual(link.getAttribute('target'), '_blank');
    assert(/\bnoopener\b/.test(link.getAttribute('rel') || ''), 'opened without a handle back to this page');

    // The link is the one entry that is not a button; it must not look it.
    const button = app.$('.config-menu-item[data-action="export"]');
    const style = (el) => app.win.getComputedStyle(el);
    assertEqual(style(link).textDecorationLine, 'none', 'the link is not underlined');
    for (const property of ['color', 'fontSize', 'fontFamily', 'paddingLeft', 'paddingTop']) {
      assertEqual(style(link)[property], style(button)[property], `link and buttons share ${property}`);
    }
    const box = (el) => el.getBoundingClientRect();
    assert(Math.abs(box(link).width - box(button).width) < 1, 'the link is as wide as the buttons');
    assert(Math.abs(box(link).height - box(button).height) < 1, 'and as tall');
    assert(box(button).height < 44, 'with a mouse the items stay compact');
    const dividers = app.$$('.config-menu-divider');
    assertEqual(dividers.length, 2, 'the three groups are divided');
    assert(dividers.every(d => box(d).height === 1 && box(d).width > 0), 'by a visible hairline');

    // The app was opened with the tour marked as seen, so only the menu can start it.
    const tours = () => app.$$('.tutorial:not(.is-leaving)');
    assertEqual(tours().length, 0, 'no tour is showing before it is asked for');
    app.click('.config-menu-item[data-action="tutorial"]');
    assert(app.$('.config-menu').hidden, 'choosing an item closes the menu');
    await waitFor(() => tours().length === 1, { timeout: UI_TIMEOUT, label: 'the tour to open from the menu' });
    assert(tours()[0].querySelector('.tutorial-card'), 'the tour shows its first card');
    await app.settle();
    app.assertHealthy('after starting the tour from the menu');

    (await openMenuItem(app, 'tutorial')).click();
    await app.settle(150);
    assertEqual(tours().length, 1, 'asking again while the tour is open does not start a second one');

    app.click('.tutorial:not(.is-leaving) .tutorial-skip');
    await waitFor(() => !app.$('.tutorial'), { timeout: UI_TIMEOUT, label: 'the tour to close' });
    await app.settle();
    app.assertHealthy('after closing the tour');
  });
});

test('on a phone the menu and the import dialog stay inside the screen', async () => {
  await withApp({ width: 390, height: 780 }, async (app) => {
    await openMenuItem(app, 'export');
    const inside = (el, what) => {
      const r = el.getBoundingClientRect();
      assert(r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= app.win.innerWidth && r.bottom <= app.win.innerHeight,
        `${what} is inside the screen (${Math.round(r.left)},${Math.round(r.top)} to ${Math.round(r.right)},${Math.round(r.bottom)} of ${app.win.innerWidth}x${app.win.innerHeight})`);
    };
    inside(app.$('.config-menu'), 'the menu');
    for (const item of app.$$('.config-menu-item')) {
      const label = `"${item.textContent.trim()}"`;
      inside(item, label);
      const r = item.getBoundingClientRect();
      assert(r.height >= 44, `${label} is tall enough for a finger (${r.height}px)`);
      // The label sits in the middle of the taller item, link or button alike.
      const range = app.doc.createRange();
      range.selectNodeContents(item);
      const text = range.getBoundingClientRect();
      const offset = (text.top + text.bottom) / 2 - (r.top + r.bottom) / 2;
      assert(Math.abs(offset) < 2, `${label} is centred in its item (off by ${offset.toFixed(1)}px)`);
    }
    app.click('.config-menu-item[data-action="import-meals"]');
    await waitFor(() => app.$('.config-modal'), { label: 'the import dialog' });
    inside(app.$('.config-modal-panel'), 'the import dialog');
    inside(app.$('.config-modal-apply'), 'its Apply button');
    app.click('.config-modal-cancel');
    assert(!app.$('.config-modal'), 'Cancel closes it');
    app.assertHealthy('at phone width');
  });
});

test('the menu and the import dialog work from the keyboard and keep Escape to themselves', async () => {
  await withApp({}, async (app) => {
    const selected = app.dataset()[0].id;
    app.set({ selectedIngredientId: selected });
    await app.settle(150);
    const button = app.$('.config-menu-button');
    const menu = app.$('.config-menu');
    const items = app.$$('.config-menu-item');
    const focused = () => app.doc.activeElement;

    button.click();
    assert(!menu.hidden, 'the menu opens');
    assertEqual(button.getAttribute('aria-expanded'), 'true');
    assert(focused() === items[0], 'and the keyboard is on its first item');
    assert(press(app, 'ArrowDown').defaultPrevented && focused() === items[1], 'Down moves to the next item');
    press(app, 'End');
    assert(focused() === items[items.length - 1], 'End goes to the last');
    press(app, 'ArrowDown');
    assert(focused() === items[0], 'Down from the last comes round to the first');
    press(app, 'ArrowUp');
    assert(focused() === items[items.length - 1], 'and Up from the first to the last');
    press(app, 'Home');
    assert(focused() === items[0], 'Home goes to the first');

    press(app, 'Escape');
    assert(menu.hidden, 'Escape closes the menu');
    assertEqual(button.getAttribute('aria-expanded'), 'false');
    assert(focused() === button, 'and hands the keyboard back to its button');
    assertEqual(app.get('selectedIngredientId'), selected, 'without also clearing the selection behind it');

    button.click();
    press(app, 'Tab');
    assert(menu.hidden && focused() === button, 'Tab closes the menu and moves on from its button');

    // Space on the link item follows it, as it would press a button item.
    const link = app.$('.config-menu a[data-action="cookbook"]');
    let followed = 0;
    link.addEventListener('click', (ev) => { followed += 1; ev.preventDefault(); });
    button.click();
    link.focus();
    assert(press(app, ' ').defaultPrevented, 'Space on the link is not left to scroll the page');
    assertEqual(followed, 1, 'it follows the link');
    assert(menu.hidden, 'and the menu closes as for any other item');

    button.click();
    app.click('.config-menu-item[data-action="import"]');
    const panel = await waitFor(() => app.$('.config-modal-panel'), { label: 'the import dialog' });
    assert(focused() === panel, 'the dialog takes the keyboard');
    const stops = ['.config-modal-close', '.config-modal-file', '.config-modal-text', '.config-modal-cancel', '.config-modal-apply']
      .map(selector => app.$(selector));
    const last = stops[stops.length - 1];
    last.focus();
    assert(press(app, 'Tab').defaultPrevented && focused() === stops[0], 'Tab from the last control comes round to the first');
    assert(press(app, 'Tab', { shiftKey: true }).defaultPrevented && focused() === last, 'Shift+Tab from the first goes to the last');
    stops[2].focus();
    assert(!press(app, 'Tab').defaultPrevented, 'between the two, Tab is left to the browser');
    press(app, 'Escape');
    assert(!app.$('.config-modal'), 'Escape closes the dialog');
    assert(focused() === button, 'the keyboard goes back to the menu button');
    assertEqual(app.get('selectedIngredientId'), selected, 'and the selection behind the dialog is still there');
    app.assertHealthy('after keyboard use');
  });
});

test('Export hands out one file holding the meals and the settings, and Import reads it back', async () => {
  const [a] = await realIngredientIds();
  const meal = { id: 'ws-exported', name: 'Exported', ingredients: [{ ingredientId: a, grams: 90 }], servings: 3 };
  const settings = { restrictions: ['vegan'], colorScheme: 'food_group', ruleFilters: ['keto'] };
  let exportedText = '';

  await withApp({ state: { userMeals: [meal], ...settings } }, async (app) => {
    // What the app hands to the browser as a download is caught instead of saved.
    const downloads = [];
    const blobs = [];
    const createObjectURL = app.win.URL.createObjectURL;
    app.win.URL.createObjectURL = (blob) => { blobs.push(blob); return createObjectURL.call(app.win.URL, blob); };
    app.win.HTMLAnchorElement.prototype.click = function click() { downloads.push(this.download); };

    (await openMenuItem(app, 'export')).click();
    await waitFor(() => downloads.length > 0, { timeout: UI_TIMEOUT, label: 'the export to be handed to the browser' });
    assertEqual(downloads.length, 1, 'one file');
    assert(/^food-map-meals-and-settings-\d{4}-\d{2}-\d{2}\.json$/.test(downloads[0]), `named for what it holds and dated: "${downloads[0]}"`);
    exportedText = await blobs[0].text();
    const exported = JSON.parse(exportedText);
    assertEqual(exported.version, 2);
    assertSame(exported.userMeals, [meal], 'it holds the meals');
    for (const [key, value] of Object.entries(settings)) assertSame(exported[key], value, `and the ${key} setting`);
    const unknown = Object.keys(exported).filter(key => key !== 'version' && !PERSISTABLE_KEYS.includes(key));
    assertEqual(unknown, [], 'and nothing that is not a saved key');
    app.assertHealthy('after exporting');
  });

  await withApp({}, async (app) => {
    assertEqual(app.get('userMeals'), [], 'a fresh browser has no meals');
    const dialog = await openImportDialog(app, 'import');
    dialog.type(exportedText);
    dialog.apply();
    assertSame(app.get('userMeals'), [meal], 'the exported meal arrives');
    for (const [key, value] of Object.entries(settings)) assertSame(app.get(key), value, `${key} arrives`);
    await dialog.closed();
    await app.settle();
    app.assertHealthy('after importing the export');
  });
});

test('Reset settings clears the settings and keeps the saved meals', async () => {
  const [a] = await realIngredientIds();
  const meal = { id: 'ws-keep-me', name: 'Keep me', ingredients: [{ ingredientId: a, grams: 120 }], servings: 2 };
  const plan = { entries: [{ id: 'ws-keep-day', refType: 'ingredient', refId: a, servings: 2 }] };
  const app = await openApp({
    state: {
      userMeals: [meal], dayPlan: plan,
      restrictions: ['vegan', 'kosher'], viewLevel: 'meal', colorScheme: 'food_group', nutrientUnit: 'serving',
    },
  });
  try {
    app.assertHealthy('after boot');
    assertEqual(app.get('viewLevel'), 'meal');
    assertEqual(app.get('restrictions'), ['vegan', 'kosher']);
    assertSame(app.get('userMeals'), [meal]);

    // Declining changes nothing.
    let question = '';
    app.win.confirm = (message) => { question = String(message); return false; };
    (await openMenuItem(app, 'reset')).click();
    await app.settle();
    assert(/meals/i.test(question) && /kept/i.test(question), `the question says the meals are kept: "${question}"`);
    assert(/day plan/i.test(question), 'and the day plan');
    assert(/setting/i.test(question), 'and that it is the settings that are reset');
    assert(/tour/i.test(question), 'and that the tour comes back');
    // Restrictions are safety settings: the question names each one it switches off.
    assert(question.includes('The dietary restrictions in use are switched off: Vegan and Kosher (pork and shellfish only).'),
      `and that the restrictions in use go, by name: "${question}"`);
    assertEqual(app.get('restrictions'), ['vegan', 'kosher'], 'declined: settings untouched');
    assert(app.savedState() && app.savedState().viewLevel === 'meal', 'declined: saved state untouched');
    assertEqual(localStorage.getItem('foodMap.tutorialSeen'), '1', 'declined: the tour is still marked as seen');

    // Accepting reloads the page; the same frame then holds a fresh app.
    app.win.__wsBeforeReset = true;
    app.win.confirm = () => true;
    (await openMenuItem(app, 'reset')).click();
    const fresh = await waitFor(() => {
      const win = app.frame.contentWindow;
      return win && !win.__wsBeforeReset && win.__foodMapBooted && win.__foodMapState ? win.__foodMapState : null;
    }, { timeout: BOOT_TIMEOUT, label: 'the app to come back after the reset' });

    assertSame(fresh.get('userMeals'), [meal], 'the saved meal is still there');
    assertSame(fresh.get('dayPlan'), plan, 'and so is the day plan');
    assertEqual(fresh.get('restrictions'), [], 'the restriction is gone');
    assertEqual(fresh.get('viewLevel'), 'individual');
    assertEqual(fresh.get('colorScheme'), 'rgb');
    assertEqual(fresh.get('nutrientUnit'), '100g');
    const overlay = app.frame.contentDocument.getElementById('boot-overlay');
    assert(!overlay || !overlay.classList.contains('has-error'), 'the reloaded app is not showing an error');

    // The question promised the tour: after a reset the app is on its first run again.
    assertEqual(localStorage.getItem('foodMap.tutorialSeen'), null, 'the reset forgot that the tour was seen');
    await waitFor(() => app.frame.contentDocument.querySelector('.tutorial:not(.is-leaving) .tutorial-card'),
      { timeout: UI_TIMEOUT, label: 'the tour to start by itself after the reset' });
  } finally {
    app.close();
  }
});

// ----- Import --------------------------------------------------------------------

test('Import meals only adds and updates meals and leaves every setting alone', async () => {
  const [a, b] = await realIngredientIds();
  const mine = { id: 'ws-mine', name: 'Mine', ingredients: [{ ingredientId: a, grams: 100 }] };
  const other = { id: 'ws-other', name: 'Untouched', ingredients: [{ ingredientId: b, grams: 30 }] };
  const updated = { ...mine, name: 'Mine, updated', ingredients: [{ ingredientId: a, grams: 150 }] };
  const added = { id: 'ws-added', name: 'Added', ingredients: [{ ingredientId: b, grams: 50 }] };
  const file = { version: 1, viewLevel: 'meal', restrictions: ['halal'], nutrientUnit: 'serving', userMeals: [added, updated, null, { name: MARKUP }] };

  await withApp({ state: { userMeals: [mine, other], restrictions: ['vegan'] } }, async (app) => {
    const dialog = await openImportDialog(app, 'import-meals');
    dialog.type(JSON.stringify(file));
    assert(/1 new/.test(dialog.status()), `the preview counts the new meal: "${dialog.status()}"`);
    assert(/replace/.test(dialog.status()), 'and says one of mine is replaced');
    assert(/skipped/.test(dialog.status()), 'and that unreadable entries are skipped');
    dialog.apply();
    assertSame(app.get('userMeals'), [updated, other, added], 'same id replaced in place, new meal on the end');
    assertEqual(app.get('restrictions'), ['vegan'], 'settings in the file are ignored');
    assertEqual(app.get('viewLevel'), 'individual');
    assertEqual(app.get('nutrientUnit'), '100g');
    await dialog.closed();
    await app.settle();
    app.assertHealthy('after merging meals');
    assertNothingInjected(app, 'after merging meals');
  });
});

test('Import (replace everything) applies a file, ignores its junk, and refuses what is not an export', async () => {
  const [a, b] = await realIngredientIds();
  const mine = { id: 'ws-mine', name: 'Mine', ingredients: [{ ingredientId: a, grams: 100 }] };
  const incoming = {
    id: 'ws-incoming', name: MARKUP,
    ingredients: [{ ingredientId: a, grams: 50 }, { ingredientId: b, grams: MARKUP }, null],
  };
  const file = {
    version: 1,
    restrictions: ['halal', 5], colorScheme: 'food_group',
    viewLevel: MARKUP, axes: null, thresholds: 'x', tableSort: { column: 5 }, theme: 12,
    userMeals: [null, incoming],
  };

  await withApp({ state: { userMeals: [mine], restrictions: ['vegan'] } }, async (app) => {
    const dialog = await openImportDialog(app, 'import');

    dialog.type('this is not an export');
    dialog.apply();
    assert(/Invalid JSON/.test(dialog.status()), `a parse error is shown: "${dialog.status()}"`);
    dialog.type('{"version":99,"viewLevel":"meal"}');
    dialog.apply();
    assert(/version/i.test(dialog.status()), 'so is a version mismatch');
    assert(app.$('.config-modal'), 'the dialog stays open after an error');
    assertEqual(app.get('restrictions'), ['vegan'], 'and nothing was applied');
    assertSame(app.get('userMeals'), [mine]);

    const axesBefore = plain(app.get('axes'));
    dialog.type(JSON.stringify(file));
    assert(/replaced/.test(dialog.status()), `the preview warns that the saved meal is replaced: "${dialog.status()}"`);
    assert(dialog.status().includes('Dietary restrictions: Vegan will be switched off; Halal will be switched on.'),
      `the preview names the restrictions that go off and come on: "${dialog.status()}"`);
    dialog.apply();
    assert(dialog.status().includes('Dietary restrictions: Vegan switched off; Halal switched on.'),
      `and so does the line that reports the import: "${dialog.status()}"`);
    assertEqual(app.get('restrictions'), ['halal']);
    assertEqual(app.get('colorScheme'), 'food_group');
    assertEqual(app.get('viewLevel'), 'individual', 'an unusable value leaves the setting as it was');
    assertSame(plain(app.get('axes')), axesBefore, 'the axes are untouched by the unusable ones in the file');
    assertSame(app.get('userMeals'), [{ id: 'ws-incoming', name: MARKUP, ingredients: [{ ingredientId: a, grams: 50 }] }],
      'the meal list is replaced by the usable part of the file\'s list');
    await dialog.closed();
    await exerciseApp(app, 'after a replace import');
    assertNothingInjected(app, 'after a replace import');
  });
});

test('an import that could do nothing says so and changes nothing', async () => {
  const [a] = await realIngredientIds();
  const mine = { id: 'ws-mine', name: 'Mine', ingredients: [{ ingredientId: a, grams: 100 }] };

  await withApp({ state: { userMeals: [mine], restrictions: ['vegan'] } }, async (app) => {
    const merge = await openImportDialog(app, 'import-meals');
    merge.type('{"version":1,"viewLevel":"meal"}');
    assert(/no saved meals/i.test(merge.status()), `a file without meals is named as such: "${merge.status()}"`);
    merge.type(JSON.stringify({ version: 1, userMeals: [null, { name: MARKUP }] }));
    assert(/None of the 2 meal entries/.test(merge.status()), `so is one whose meals cannot be read: "${merge.status()}"`);
    merge.apply();
    assert(app.$('.config-modal'), 'the dialog stays open');
    assert(/None of the 2 meal entries/.test(merge.status()), 'and still says why');
    assertSame(app.get('userMeals'), [mine], 'the meal list is untouched');
    app.click('.config-modal-cancel');
    assert(!app.$('.config-modal'), 'Cancel closes it');

    const replace = await openImportDialog(app, 'import');
    replace.type(JSON.stringify({ version: 1, viewLevel: MARKUP, theme: 5, somethingElse: true }));
    assert(/nothing that can be imported/i.test(replace.status()), `a file with nothing usable is named as such: "${replace.status()}"`);
    assert(/viewLevel/.test(replace.status()) && /theme/.test(replace.status()), 'along with the settings it could not use');
    replace.apply();
    assert(app.$('.config-modal'), 'the dialog stays open');
    assertEqual(app.get('restrictions'), ['vegan'], 'no setting changed');
    assertSame(app.get('userMeals'), [mine], 'nor did the meals');
    app.click('.config-modal-cancel');
    await app.settle(150);
    assertNothingInjected(app, 'after refused imports');
    app.assertHealthy('after refused imports');
  });
});

test('importing a file saved in the other unit keeps each unit\'s axes in its own slot', async () => {
  await withApp({}, async (app) => {
    assertEqual(app.get('nutrientUnit'), '100g');
    const widen = (axes, factor) => plain(axes).map(axis => ({
      ...axis, constraint: { min: axis.constraint.min, max: axis.constraint.max * factor },
    }));
    const file100 = widen(app.get('axes100g'), 0.5);
    const fileServing = widen(app.get('axesServing'), 0.25);
    const file = { version: 1, nutrientUnit: 'serving', axes: fileServing, axes100g: file100, axesServing: fileServing };

    const dialog = await openImportDialog(app, 'import');
    dialog.type(JSON.stringify(file));
    dialog.apply();
    assertEqual(app.get('nutrientUnit'), 'serving');
    assertSame(plain(app.get('axes')), fileServing, 'the axes on screen are the per-serving ones');
    assertSame(plain(app.get('axesServing')), fileServing);
    assertSame(plain(app.get('axes100g')), file100, 'the per-100 g axes from the file are filed under per 100 g');
    await dialog.closed();
    app.set({ nutrientUnit: '100g' });
    await app.settle();
    assertSame(plain(app.get('axes')), file100, 'and come back when the unit is switched');
    app.assertHealthy('after switching unit');
  });
});

// ----- Restrictions and the Keto view on import -----------------------------------

test('an import that would switch Halal off says so before Apply; one that leaves it alone says nothing', async () => {
  await withApp({ state: { restrictions: ['halal'] } }, async (app) => {
    const dialog = await openImportDialog(app, 'import');
    dialog.type(JSON.stringify({ version: 1, theme: 'dark', restrictions: [] }));
    assert(dialog.status().includes('Dietary restrictions: Halal will be switched off.'), `got "${dialog.status()}"`);
    dialog.type(JSON.stringify({ version: 1, theme: 'dark', restrictions: ['halal'] }));
    assert(!/Dietary restrictions/.test(dialog.status()), `a file that keeps them adds nothing: "${dialog.status()}"`);
    dialog.type(JSON.stringify({ version: 1, theme: 'dark' }));
    assert(!/Dietary restrictions/.test(dialog.status()), 'nor does one without them');
    app.click('.config-modal-cancel');
    assertEqual(app.get('restrictions'), ['halal'], 'Cancel leaves Halal on');
  });
});

test('a restriction name this version does not know is named in the preview and never shown as in force', async () => {
  await withApp({ state: { restrictions: ['halal'] } }, async (app) => {
    const dialog = await openImportDialog(app, 'import');
    dialog.type(JSON.stringify({ version: 1, restrictions: ['Halal', MARKUP] }));
    const preview = dialog.status();
    assert(/nothing that can be imported/.test(preview), `nothing in it can be used: "${preview}"`);
    assert(preview.includes('“Halal”') && /does not know/.test(preview), `the unknown name is named: "${preview}"`);
    dialog.apply();
    assertEqual(app.get('restrictions'), ['halal'], 'the Halal in use stays on');
    app.click('.config-modal-cancel');

    const mixed = await openImportDialog(app, 'import');
    mixed.type(JSON.stringify({ version: 1, restrictions: ['vegan', 'Gluten-free'] }));
    assert(/Gluten-free/.test(mixed.status()) && /does not know/.test(mixed.status()), `got "${mixed.status()}"`);
    mixed.apply();
    assertEqual(app.get('restrictions'), ['vegan'], 'the known one is applied, the unknown one is not');
    await mixed.closed();
    assertNothingInjected(app, 'after naming a restriction from the file');
  });
  // A stored list that names nothing known loads as no restriction, not as one shown in force.
  await withApp({ state: { restrictions: ['Halal'] } }, async (app) => {
    assertEqual(app.get('restrictions'), [], 'the unknown name is not loaded');
    app.assertHealthy('with an unknown restriction in storage');
  });
});

test('an export without the Keto view, imported while it is on, switches it off and keeps the file\'s settings', async () => {
  await withApp({}, async (app) => {
    app.click('#keto-view-slot [data-action="keto-view-toggle"]');
    await waitFor(() => app.get('ketoView') === true, { timeout: UI_TIMEOUT, label: 'the Keto view to come on' });
    assert((app.get('ruleFilters') || []).includes('keto'), 'the Keto view put its rule on');

    const axes = plain(app.get('axes100g')).map((axis, i) => ({ ...axis, nutrient: ['calories', 'carbs', 'protein'][i] }));
    const file = { version: 1, nutrientUnit: '100g', axes, axes100g: axes, compositeWeights: { protein: 2 } };
    const dialog = await openImportDialog(app, 'import');
    dialog.type(JSON.stringify(file));
    assert(/Keto view will be switched off/.test(dialog.status()), `the preview says so: "${dialog.status()}"`);
    dialog.apply();
    await dialog.closed();
    await app.settle(300);
    assertEqual(app.get('ketoView'), false, 'the Keto view is off');
    assertEqual(app.get('ketoViewSnapshot'), null, 'with nothing left to put back later');
    assert(!(app.get('ruleFilters') || []).includes('keto'), 'its keto rule went with it');
    assertEqual(app.get('nutrientUnit'), '100g');
    assertEqual(app.get('axes').map(axis => axis.nutrient), ['calories', 'carbs', 'protein'], 'the file\'s axes are in use');
    assertEqual(app.get('compositeWeights').protein, 2, 'and its weight');
    assertEqual(app.get('compositeWeights').net_carbs, 0, 'the Keto view\'s net-carbs weight is not mixed in');
    app.assertHealthy('after importing over the Keto view');
  });
});

test('when the browser refuses to store, a notice says so once', async () => {
  await withApp({}, async (app) => {
    const storage = app.win.Storage.prototype;
    const original = storage.setItem;
    storage.setItem = function refuse() { throw new app.win.DOMException('Refused.', 'QuotaExceededError'); };
    try {
      app.set({ theme: app.get('theme') === 'dark' ? 'light' : 'dark' });
      await waitFor(() => {
        const notice = app.$('#runtime-notice');
        return notice && !notice.hidden && /not keeping your changes/.test(notice.textContent);
      }, { timeout: UI_TIMEOUT, label: 'the notice about storage' });
      assert(/Export/.test(app.$('#runtime-notice').textContent), 'it points to Export');
    } finally {
      storage.setItem = original;
    }
  });
});
