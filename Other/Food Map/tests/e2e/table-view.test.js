import { test, assert, assertEqual } from '../lib/harness.js';
import { withApp, sleep } from '../lib/app-driver.js';
import { scaleForItem } from '../../src/core/unit.js';
import { matchesQuery } from '../../src/core/text-match.js';
import { NUTRIENT_FIELDS, NUTRIENT_META } from '../../src/data/schema.js';
import {
  compositeScorer, compositeWeight, nutrientDirections, valueEnvelope,
} from '../../src/core/scoring.js';
import { MEAL_SOURCE_OPTIONS } from '../../src/ui/meal-sources.js';
import { mealSourceKey } from '../../src/core/meal-rules.js';

/* Waits poll a table that can hold a few thousand rows; a slower tick than
 * the driver's default keeps the polling out of the way of the render it is
 * waiting for. */
const LONG = { timeout: 45000, interval: 100 };

/* Per test. The harness default suits a test that opens the app and reads a
 * value; these open it and then build tables of a few thousand rows, some of
 * them several times over. */
const SLOW = { timeout: 240000 };

/* The body of a long table streams in over several frames. It is complete
 * when it holds as many rows as the toolbar says are shown. */
function tableIsComplete(app) {
  const count = app.$('.table-rowcount');
  const m = count && /^(\d+) of (\d+) shown$/.exec(count.textContent.trim());
  return !!m && app.$$('.data-table tbody tr').length === Number(m[1]);
}
async function tableReady(app) {
  await app.waitFor(() => tableIsComplete(app), { ...LONG, label: 'the table to finish rendering' });
}

/* Make a change and wait for the rebuild it causes.
 *
 * Every rebuild replaces all the rows. So once a row that was in the table
 * before the change is detached and the table is complete again, a rebuild
 * that saw the change has started and finished, and what the table shows
 * can be checked once, straight away, instead of polling until it matches
 * (which would turn a wrong value into a long wait). The row is taken in the
 * same tick as the change so that no earlier rebuild can be mistaken for it. */
async function afterRebuild(app, change, label = 'the table to be rebuilt') {
  const marker = app.$('.data-table tbody tr');
  assert(marker, `${label}: the table has a row to watch`);
  change();
  await app.waitFor(() => !marker.isConnected && tableIsComplete(app), { ...LONG, label });
}

const rowIds = (app) => app.$$('.data-table tbody tr').map(tr => tr.dataset.id).join('|');
const headerButton = (app, column) => app.$(`.data-table thead th[data-column="${column}"] .data-th-btn`);

/* What the table shows: column ids in order, and per row its id and the text of each cell. */
function readTable(app) {
  const columns = app.$$('.data-table thead th[data-column]').map(th => th.dataset.column);
  const rows = app.$$('.data-table tbody tr').map(tr => {
    const cells = {};
    columns.forEach((id, i) => { cells[id] = tr.children[i].textContent.trim(); });
    return { id: tr.dataset.id, el: tr, cells };
  });
  return { columns, rows };
}

const unitOf = (app) => (app.get('nutrientUnit') === 'serving' ? 'serving' : '100g');

/* Rows the table should hold, in dataset order (nothing is selected in these tests). */
function shownItems(app) {
  const hidden = app.hiddenIds();
  return app.dataset().filter(item => !hidden.has(item.id));
}

/* The Score each shown row should display, from the app's live state. */
function expectedScores(app) {
  const unit = unitOf(app);
  const scaleOf = (item) => scaleForItem(item, unit);
  const rows = shownItems(app);
  const score = compositeScorer({
    weights: app.get('compositeWeights'),
    directions: nutrientDirections({ axes: app.get('axes'), nutrientPrefs: app.get('nutrientPrefs') }),
    envelope: valueEnvelope(app.dataset(), scaleOf),
  });
  const raw = rows.map(item => score(item, scaleOf(item)));
  let lo = Infinity, hi = -Infinity;
  for (const s of raw) { if (s < lo) lo = s; if (s > hi) hi = s; }
  const spread = Math.max(1e-6, hi - lo);
  return new Map(rows.map((item, i) => [item.id, (((raw[i] - lo) / spread) * 100).toFixed(0)]));
}
function displayedScores(app) {
  const shown = new Map();
  for (const tr of app.$$('.data-table tbody tr')) {
    const value = tr.querySelector('.composite-value');
    shown.set(tr.dataset.id, value ? value.textContent.trim() : null);
  }
  return shown;
}
/* Throws unless the Score column shows what the app's state says it should. */
function assertScores(app, context) {
  const expected = expectedScores(app);
  const shown = displayedScores(app);
  assertEqual(shown.size, expected.size, `${context}: rows with a Score`);
  for (const [id, value] of expected) {
    assertEqual(shown.get(id), value, `${context}: Score of ${id}`);
  }
  return shown;
}

function press(app, el, key) {
  el.dispatchEvent(new app.win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}
const flip = (direction) => (direction === 'max' ? 'min' : 'max');

test('per serving at the Meals level, sorting by Carbs orders the rows by the carbs they show', async () => {
  await withApp({ state: { viewLevel: 'meal', nutrientUnit: 'serving', view: 'table' } }, async (app) => {
    await tableReady(app);
    app.assertHealthy('after opening the meal table');
    assertEqual(app.get('viewLevel'), 'meal');
    assertEqual(unitOf(app), 'serving');
    assert(shownItems(app).length > 20, `expected a meal list, got ${shownItems(app).length} rows`);

    await afterRebuild(app, () => headerButton(app, 'carbs').click(), 'the sort by Carbs');
    assertEqual(app.get('tableSort'), { column: 'carbs', direction: 'asc' });
    assertEqual(app.$('.data-table thead th[data-column="carbs"]').getAttribute('aria-sort'), 'ascending');

    const perServing = (item) => (+item.carbs || 0) * scaleForItem(item, 'serving');
    const byId = new Map(app.dataset().map(item => [item.id, item]));
    const { rows } = readTable(app);
    assertEqual(rows.length, shownItems(app).length, 'every shown meal has a row');

    let previous = -Infinity;
    for (const row of rows) {
      const item = byId.get(row.id);
      assert(item, `row ${row.id} is a meal in the dataset`);
      const value = perServing(item);
      assertEqual(row.cells.carbs, NUTRIENT_META.carbs.format(value), `${item.name}: the cell shows carbs per serving`);
      const shown = parseFloat(row.cells.carbs);
      assert(shown >= previous, `${item.name} shows ${row.cells.carbs} after a row showing ${previous}g`);
      previous = shown;
    }

    // The exact order: by the per-serving value, ties left in dataset order.
    const expectedOrder = shownItems(app)
      .map((item, index) => ({ id: item.id, value: perServing(item), index }))
      .sort((a, b) => (a.value - b.value) || (a.index - b.index))
      .map(entry => entry.id);
    assertEqual(rows.map(row => row.id).join('|'), expectedOrder.join('|'), 'row order');

    // A second click reverses the rule.
    await afterRebuild(app, () => headerButton(app, 'carbs').click(), 'the descending sort');
    assertEqual(app.$('.data-table thead th[data-column="carbs"]').getAttribute('aria-sort'), 'descending');
    const descending = readTable(app).rows.map(row => parseFloat(row.cells.carbs));
    for (let i = 1; i < descending.length; i++) {
      assert(descending[i] <= descending[i - 1], `descending: row ${i} shows ${descending[i]}g after ${descending[i - 1]}g`);
    }
    app.assertHealthy('after sorting');
  });
}, SLOW);

test('at the Meals level per serving, the Score column is computed in that unit and says so', async () => {
  await withApp({ state: { viewLevel: 'meal', nutrientUnit: 'serving', view: 'table' } }, async (app) => {
    await tableReady(app);
    const perServing = assertScores(app, 'per serving');
    assert(/per serving/.test(headerButton(app, 'composite').title),
      `the Score header tooltip names the unit (got "${headerButton(app, 'composite').title}")`);
    assert(/per serving/.test(headerButton(app, 'carbs').title),
      `the Carbs header tooltip names the unit (got "${headerButton(app, 'carbs').title}")`);

    await afterRebuild(app, () => app.set({ nutrientUnit: '100g' }), 'the switch to per 100g');
    const per100g = assertScores(app, 'per 100g');
    assert(/per 100g/.test(headerButton(app, 'composite').title),
      `the Score header tooltip follows the unit (got "${headerButton(app, 'composite').title}")`);
    const changed = [...per100g].filter(([id, value]) => perServing.get(id) !== value).length;
    assert(changed > 0, 'switching the unit changes the Score of at least one meal');

    /* Under a filter each nutrient is still scaled across the whole level,
     * and 100 is still the best row shown: hiding the high-carb half must not
     * stretch what is left over the full scale of carbs. */
    const resting = app.get('thresholds');
    const carbs = app.dataset().map(item => +item.carbs || 0).sort((a, b) => a - b);
    const carbsMax = carbs[Math.floor(carbs.length / 2)];
    await afterRebuild(app, () => app.set({ thresholds: { ...resting, carbs: { min: resting.carbs.min, max: carbsMax } } }),
      'the lowered Carbs maximum');
    const shown = app.$$('.data-table tbody tr').length;
    assert(shown > 10 && shown < app.dataset().length, `the filter hides some meals (${shown} of ${app.dataset().length} shown)`);
    assertScores(app, 'under a filter');
    app.assertHealthy('after switching the unit');
  });
}, SLOW);

test('the Score column follows a flipped "Best when" direction', async () => {
  await withApp({ state: { view: 'table' } }, async (app) => {
    await tableReady(app);
    const before = assertScores(app, 'before any change');

    const weights = app.get('compositeWeights');
    const onAxis = new Set((app.get('axes') || []).map(axis => axis.nutrient));
    const counted = NUTRIENT_FIELDS.filter(n => compositeWeight(weights, n) > 0);

    // A nutrient that is not on an axis keeps its direction in nutrientPrefs.
    const offAxis = counted.find(n => !onAxis.has(n));
    assert(offAxis, 'some weighted nutrient is not on an axis');
    const prefs = app.get('nutrientPrefs') || {};
    const direction = nutrientDirections({ axes: app.get('axes'), nutrientPrefs: prefs })[offAxis];
    await afterRebuild(app, () => app.set({
      nutrientPrefs: { ...prefs, [offAxis]: { ...(prefs[offAxis] || {}), direction: flip(direction) } },
    }), `the flip of ${offAxis}`);
    const afterPrefs = assertScores(app, `after flipping ${offAxis} in nutrientPrefs`);
    assert([...afterPrefs].some(([id, value]) => before.get(id) !== value),
      `flipping ${offAxis} changes the Score of at least one row`);
    assertEqual(app.$(`.table-columns-menu [data-direction-for="${offAxis}"]`).textContent,
      flip(direction) === 'max' ? '↑' : '↓', 'the Columns menu shows the new direction');

    // A nutrient on an axis keeps its live direction on the axis itself.
    const axes = app.get('axes');
    const index = axes.findIndex(axis => counted.includes(axis.nutrient));
    assert(index >= 0, 'some weighted nutrient is on an axis');
    await afterRebuild(app, () => app.set({
      axes: axes.map((axis, i) => (i === index ? { ...axis, direction: flip(axis.direction) } : axis)),
    }), `the flip of ${axes[index].nutrient}`);
    const afterAxis = assertScores(app, `after flipping ${axes[index].nutrient} on its axis`);
    assert([...afterAxis].some(([id, value]) => afterPrefs.get(id) !== value),
      `flipping ${axes[index].nutrient} on its axis changes the Score of at least one row`);
    app.assertHealthy('after flipping directions');
  });
}, SLOW);

test('a weight missing from the saved weights reads the same in the menu and in the Score', async () => {
  // An older save: it predates net carbs and, here, also lacks fat.
  const saved = Object.fromEntries(NUTRIENT_FIELDS.filter(n => n !== 'net_carbs' && n !== 'fat').map(n => [n, 1]));
  saved.sugar = 0.5;
  await withApp({ state: { view: 'table', compositeWeights: saved } }, async (app) => {
    await tableReady(app);
    const live = app.get('compositeWeights');
    for (const n of NUTRIENT_FIELDS) {
      const slider = app.$(`.table-columns-menu input[data-weight="${n}"]`);
      assert(slider, `the Columns menu has a weight slider for ${n}`);
      assertEqual(Number(slider.value), compositeWeight(live, n), `${n}: slider position`);
    }
    assertScores(app, 'with weights missing from the save');

    // Changing the weights from outside the menu moves the sliders too.
    await afterRebuild(app, () => app.set({ compositeWeights: { ...live, protein: 2, calories: 0 } }), 'the new weights');
    assertScores(app, 'after the weights were replaced');
    assertEqual(Number(app.$('.table-columns-menu input[data-weight="protein"]').value), 2);
    assertEqual(Number(app.$('.table-columns-menu input[data-weight="calories"]').value), 0);
    app.assertHealthy('after changing weights');
  });
}, SLOW);

test('rows can be reached and selected from the keyboard', async () => {
  await withApp({ state: { view: 'table' } }, async (app) => {
    await tableReady(app);
    const stops = app.$$('.data-table tbody tr[tabindex="0"]');
    const first = app.$('.data-table tbody tr');
    assertEqual(stops.length, 1, 'exactly one row is a tab stop');
    assert(stops[0] === first, 'with nothing selected, the tab stop is the first row');
    assertEqual(app.$$('.data-table tbody tr:not([tabindex])').length, 0, 'every row is focusable');

    first.focus();
    assert(app.doc.activeElement === first, 'the first row takes focus');
    press(app, first, 'ArrowDown');
    const second = first.nextElementSibling;
    assert(app.doc.activeElement === second, 'ArrowDown moves focus to the next row');
    assertEqual([first.tabIndex, second.tabIndex], [-1, 0], 'the tab stop moves with the focus');

    press(app, second, ' ');
    assertEqual(app.get('selectedIngredientId'), second.dataset.id, 'Space selects the focused row');
    assert(second.isConnected && second.classList.contains('is-selected'), 'the row is marked selected');
    assertEqual(second.getAttribute('aria-current'), 'true');

    press(app, second, 'End');
    const last = app.$('.data-table tbody tr:last-child');
    assert(app.doc.activeElement === last, 'End moves focus to the last row');
    press(app, last, 'Enter');
    assertEqual(app.get('selectedIngredientId'), last.dataset.id, 'Enter selects the focused row');
    press(app, last, 'Home');
    assert(app.doc.activeElement === app.$('.data-table tbody tr'), 'Home moves focus to the first row');
    assertEqual(app.$$('.data-table tbody tr[tabindex="0"]').length, 1, 'still exactly one tab stop');
    assertEqual(app.$$('.data-table tbody tr[aria-current="true"]').length, 1, 'exactly one row is marked current');

    // Sorting from the keyboard: Enter on a header button presses it, and the
    // header is rebuilt. The focus has to end up on the same column's button.
    const pressed = headerButton(app, 'carbs');
    pressed.focus();
    await afterRebuild(app, () => pressed.click(), 'the sort started from the header');
    assert(!pressed.isConnected, 'sorting rebuilt the header');
    assert(app.doc.activeElement === headerButton(app, 'carbs'), 'the Carbs header button has the focus after sorting');
    app.assertHealthy('after keyboard use');
  });
}, SLOW);

test('a row reached with the keyboard or by a selection is not left under the column headers', async () => {
  await withApp({ state: { view: 'table' } }, async (app) => {
    await tableReady(app);
    const scrollBox = app.$('.table-scroll');
    // The header cells are the sticky part; the <thead> itself scrolls away.
    const headerCell = app.$('.data-table thead th');
    const inSight = (row) => {
      const box = row.getBoundingClientRect();
      return box.top >= headerCell.getBoundingClientRect().bottom - 0.5
        && box.bottom <= scrollBox.getBoundingClientRect().bottom + 0.5;
    };
    const focused = () => app.doc.activeElement;
    const rows = app.$$('.data-table tbody tr');
    const rowHeight = rows[0].offsetHeight;
    const perView = Math.ceil(scrollBox.clientHeight / rowHeight);
    assert(rows.length > perView * 4, `the table (${rows.length} rows) is several views tall`);

    rows[0].focus();
    for (let i = 1; i <= perView + 5; i++) {
      press(app, focused(), 'ArrowDown');
      assert(focused() === rows[i], `ArrowDown ${i} moves to row ${i}`);
      assert(inSight(focused()), `ArrowDown ${i}: the focused row is fully in view`);
    }
    assert(scrollBox.scrollTop > 0, 'the view followed the focus past its bottom edge');
    for (let i = perView + 4; i >= 0; i--) {
      press(app, focused(), 'ArrowUp');
      assert(focused() === rows[i], `ArrowUp back to row ${i}`);
      assert(inSight(focused()), `ArrowUp to row ${i}: the focused row is below the column headers`);
    }

    press(app, focused(), 'PageDown');
    const paged = rows.indexOf(focused());
    assert(paged > 1 && paged < perView, `PageDown moves most of a view down (went to row ${paged} of ${perView} per view)`);
    press(app, focused(), 'PageDown');
    assert(inSight(focused()), 'after two PageDowns the focused row is in view');
    assert(inSight(rows[paged]), 'and the row the first PageDown reached is still in sight');
    press(app, focused(), 'End');
    assert(focused() === rows[rows.length - 1] && inSight(focused()), 'End: the last row is focused and in view');
    press(app, focused(), 'Home');
    assert(focused() === rows[0] && inSight(focused()), 'Home: the first row is focused and in view');

    // A row picked somewhere else (3D view, header search) while it is off screen.
    const far = rows[perView * 3];
    assert(!inSight(far), 'the row about to be selected is off screen');
    app.set({ selectedIngredientId: far.dataset.id });
    await app.waitFor(() => inSight(far), { ...LONG, label: 'the selected row to scroll into view' });
    assert(far.classList.contains('is-selected'), 'the row scrolled into view is the selected one');
    app.assertHealthy('after keyboard scrolling');
  });
}, SLOW);

test('the search box matches names and aliases through the shared matcher', async () => {
  await withApp({ state: { view: 'table' } }, async (app) => {
    await tableReady(app);
    const all = shownItems(app);
    assertEqual(rowIds(app), all.map(item => item.id).join('|'), 'rows before any search');

    // The box is a filter over what the header search would list: a query
    // word may start a word of the name or sit inside a longer one.
    const inside = { insideWords: true };
    const matches = (item, query) => matchesQuery(item.name, query, inside)
      || (Array.isArray(item.aliases) && item.aliases.some(alias => matchesQuery(alias, query, inside)));
    const search = async (query) => {
      await afterRebuild(app, () => {
        const box = app.$('.table-search');
        box.value = query;
        box.dispatchEvent(new app.win.Event('input', { bubbles: true }));
      }, `the search for "${query}"`);
      const expected = all.filter(item => matches(item, query)).map(item => item.id);
      assertEqual(rowIds(app), expected.join('|'), `rows for "${query}"`);
      return expected;
    };

    // An alias that the name itself would not match.
    let aliasCase = null;
    for (const item of all) {
      const alias = (item.aliases || []).find(a => a && !matchesQuery(item.name, a, inside));
      if (alias) { aliasCase = { item, alias }; break; }
    }
    assert(aliasCase, 'some ingredient has an alias that differs from its name');
    const byAlias = await search(aliasCase.alias);
    assert(byAlias.includes(aliasCase.item.id), `"${aliasCase.alias}" finds ${aliasCase.item.name}`);

    // A plural the name does not contain letter for letter.
    const singular = all.find(item => /^[A-Za-z]{4,}$/.test(item.name)
      && !/[sxzhyoi]$/i.test(item.name) && matchesQuery(item.name, `${item.name}s`));
    assert(singular, 'some ingredient has a one-word name with a regular plural');
    const byPlural = await search(`${singular.name.toLowerCase()}s`);
    assert(byPlural.includes(singular.id), `"${singular.name.toLowerCase()}s" finds ${singular.name}`);

    // A word that only occurs inside a longer word of the name ("nut" in
    // "Walnut"): the old substring filter listed these, and so must this one.
    const wholeWords = new Set();
    for (const item of all) {
      for (const word of item.name.toLowerCase().split(/[^a-z]+/)) {
        if (word.length >= 4) wholeWords.add(word);
      }
    }
    let compound = null;
    for (const item of all) {
      const name = item.name.toLowerCase();
      for (const word of wholeWords) {
        if (name.indexOf(word, 3) === -1) continue;
        if (!matchesQuery(item.name, word) && matchesQuery(item.name, word, inside)) {
          compound = { item, word };
          break;
        }
      }
      if (compound) break;
    }
    assert(compound, 'some name holds another name\'s word inside one of its own');
    const byPart = await search(compound.word);
    assert(byPart.includes(compound.item.id), `"${compound.word}" finds ${compound.item.name}`);

    // The same for the two words people type most this way: the kind of food
    // that ends a compound name, singular or plural (Strawberries, Swordfish).
    for (const [kind, compoundName] of [
      ['berry', /[a-z]{3,}berr(?:y|ies)\b/i],
      ['fish', /[a-z]{3,}fish(?:es)?\b/i],
    ]) {
      const compounds = all.filter(item => compoundName.test(item.name));
      if (compounds.length === 0) continue;
      const listed = new Set(await search(kind));
      for (const item of compounds) assert(listed.has(item.id), `"${kind}" finds ${item.name}`);
    }

    // Clearing the box brings every row back; a plain name search works too.
    const everything = await search('');
    assertEqual(everything.length, all.length);
    const word = all[0].name.split(/\s+/)[0];
    const byName = await search(word);
    assert(byName.includes(all[0].id), `"${word}" finds ${all[0].name}`);
    app.assertHealthy('after searching');
  });
}, SLOW);

test('the table is not rebuilt while the 3D view is showing, and catches up when shown', async () => {
  await withApp({}, async (app) => {
    assertEqual(app.get('view'), '3d');
    assertEqual(app.$$('.data-table tbody tr').length, 0, 'no rows are built before the table is first shown');

    app.set({ view: 'table' });
    await tableReady(app);
    assertEqual(app.$$('.data-table tbody tr').length, app.dataset().length);
    const marker = app.$('.data-table tbody tr');

    app.set({ view: '3d' });
    const group = app.dataset().find(item => item.food_group).food_group;
    app.set({ foodGroupFilter: { included: [], excluded: [group] } });
    await app.settle();
    assert(app.hiddenIds().size > 0, `excluding ${group} hides something`);
    assert(app.$('.data-table tbody tr') === marker, 'the rows were left alone while the table was hidden');

    await afterRebuild(app, () => app.set({ view: 'table' }), 'the table to catch up when shown');
    assertEqual(rowIds(app), shownItems(app).map(item => item.id).join('|'), 'rows after the filter');
    app.assertHealthy('after switching views');
  });
}, SLOW);

test('the toolbar and the Columns menu start below the header, however many rows it wraps to', async () => {
  // A narrow desktop window with both side panels open leaves the header
  // little room, so it is likely to need a second row. Whether it does is
  // the header's business: the checks hold either way, and further down a
  // second row is forced.
  await withApp({ state: { view: 'table' }, width: 1200 }, async (app) => {
    await tableReady(app);
    const header = app.$('.app-header');
    const headerBottom = () => header.getBoundingClientRect().bottom;
    const top = (selector) => app.$(selector).getBoundingClientRect().top;
    const startsAtHeader = () => Math.abs(top('.table-toolbar') - headerBottom()) <= 1.5;

    const check = async (context) => {
      await app.waitFor(startsAtHeader, { ...LONG, label: `${context}: the toolbar to sit right under the header` });
      for (const selector of ['.table-columns-btn', '.table-search', '.table-rowcount']) {
        assert(top(selector) >= headerBottom() - 0.5,
          `${context}: ${selector} starts at ${top(selector)}px, under a header that ends at ${headerBottom()}px`);
      }
    };
    await check('narrow window');

    app.click('.table-columns-btn');
    const menu = app.$('.table-columns-menu');
    const menuTop = () => menu.getBoundingClientRect().top;
    assert(!menu.hidden, 'the Columns menu opens');
    assert(menuTop() >= headerBottom(),
      `the Columns menu starts at ${menuTop()}px, under a header that ends at ${headerBottom()}px`);
    const narrow = { header: headerBottom(), menu: menuTop() };

    // Room for one row again: the space set aside shrinks back with the header.
    app.frame.style.width = '2200px';
    await check('wide window');
    assert(menuTop() >= headerBottom(),
      `wide window: the Columns menu starts at ${menuTop()}px, under a header that ends at ${headerBottom()}px`);
    const gap = { narrow: narrow.menu - narrow.header, wide: menuTop() - headerBottom() };
    assert(Math.abs(gap.wide - gap.narrow) <= 1.5,
      `the Columns menu keeps its distance from the header (${gap.narrow}px when narrow, ${gap.wide}px when wide)`);

    // The header made taller by its own content rather than by the window: a
    // control mounted later, a label that grew. The block added is taller
    // than the header itself, so it adds height whether the header puts it
    // on a row of its own or beside the others.
    const before = headerBottom();
    const block = app.doc.createElement('div');
    block.style.cssText = `flex: 0 0 100%; height: ${Math.ceil(before) + 40}px;`;
    header.appendChild(block);
    assert(headerBottom() >= before + 40, `the header grew (it ended at ${before}px and now ends at ${headerBottom()}px)`);
    await check('header made taller');
    assert(menuTop() >= headerBottom(),
      `header made taller: the Columns menu starts at ${menuTop()}px, under a header that ends at ${headerBottom()}px`);

    // The header changes while the table is not on screen, in both directions.
    // Two frames give the page time to notice before the table comes back.
    const twoFrames = () => new Promise(resolve => {
      app.win.requestAnimationFrame(() => app.win.requestAnimationFrame(resolve));
    });
    app.set({ view: '3d' });
    block.remove();
    await twoFrames();
    app.set({ view: 'table' });
    await check('header that shrank behind the 3D view');

    app.set({ view: '3d' });
    header.appendChild(block);
    await twoFrames();
    app.set({ view: 'table' });
    await check('header that grew behind the 3D view');
    block.remove();

    // Narrow once more: what was set aside for a wide header is not kept.
    app.frame.style.width = '1200px';
    await check('narrow window again');
    assert(menuTop() >= headerBottom(),
      `narrow window again: the Columns menu starts at ${menuTop()}px, under a header that ends at ${headerBottom()}px`);
    app.assertHealthy('after resizing');
  });
}, SLOW);

test('in Score mode rows are tinted by the sliders that were moved, and not at all when none was', async () => {
  await withApp({ state: { view: 'table', nutrientUnit: '100g' } }, async (app) => {
    await tableReady(app);
    await afterRebuild(app, () => app.set({ thresholdMode: 'score' }), 'Score mode');
    const tinted = () => app.$$('.data-table tbody tr.is-scored');
    assertEqual(tinted().length, 0, 'with every slider where it rests, no row is tinted');

    const resting = app.get('thresholds');
    assert(resting && resting.carbs && resting.protein, 'the thresholds are seeded');
    // The tint runs from green to red, so its red channel alone orders the rows.
    const redOf = (tr) => Number(/^rgba?\((\d+)/.exec(tr.style.backgroundColor)[1]);
    // A value with a good share of the dataset on either side of it.
    const percentile = (nutrient, share) => {
      const values = app.dataset().map(item => +item[nutrient] || 0).sort((a, b) => a - b);
      return values[Math.floor(values.length * share)];
    };
    const tintedRows = (context) => {
      const rows = app.$$('.data-table tbody tr');
      assertEqual(rows.length, shownItems(app).length, `${context}: every shown item has a row`);
      assert(rows.length > 10 && rows.length < app.dataset().length,
        `${context}: the slider hides some rows and leaves a list (${rows.length} of ${app.dataset().length})`);
      assertEqual(tinted().length, rows.length, `${context}: every row is tinted`);
      return rows.map(redOf);
    };

    // Only the Carbs maximum lowered: the less carbohydrate, the greener.
    const carbsMax = percentile('carbs', 0.7);
    assert(carbsMax > resting.carbs.min && carbsMax < resting.carbs.max, `a Carbs maximum inside the slider (${carbsMax})`);
    await afterRebuild(app, () => app.set({ tableSort: { column: 'carbs', direction: 'asc' } }), 'the sort by Carbs');
    await afterRebuild(app, () => app.set({
      thresholds: { ...resting, carbs: { min: resting.carbs.min, max: carbsMax } },
    }), 'the lowered Carbs maximum');
    const byCarbs = tintedRows('Carbs maximum lowered');
    for (let i = 1; i < byCarbs.length; i++) {
      assert(byCarbs[i] >= byCarbs[i - 1], `row ${i} has more carbs than row ${i - 1} and is not greener`);
    }
    assert(byCarbs[byCarbs.length - 1] > byCarbs[0], 'the row with the least carbs is greener than the one with the most');

    // Only the Protein minimum raised: the more protein, the greener.
    const proteinMin = percentile('protein', 0.6);
    assert(proteinMin > resting.protein.min && proteinMin < resting.protein.max, `a Protein minimum inside the slider (${proteinMin})`);
    await afterRebuild(app, () => app.set({ tableSort: { column: 'protein', direction: 'asc' } }), 'the sort by Protein');
    await afterRebuild(app, () => app.set({
      thresholds: { ...resting, protein: { min: proteinMin, max: resting.protein.max } },
    }), 'the raised Protein minimum');
    const byProtein = tintedRows('Protein minimum raised');
    for (let i = 1; i < byProtein.length; i++) {
      assert(byProtein[i] <= byProtein[i - 1], `row ${i} has more protein than row ${i - 1} and is not redder`);
    }
    assert(byProtein[0] > byProtein[byProtein.length - 1], 'the row with the most protein is greener than the one with the least');

    // Sliders back where they rest: nothing left to rank by.
    await afterRebuild(app, () => app.set({ thresholds: resting }), 'the sliders back at rest');
    assertEqual(tinted().length, 0, 'with the sliders back at rest, the tint is gone');
    assertEqual(app.$$('.data-table tbody tr').length, shownItems(app).length, 'and the rows the slider hid are back');
    app.assertHealthy('after Score mode');
  });
}, SLOW);

function assertSortedByProteinDescending(app, context) {
  assertEqual(app.get('tableSort'), { column: 'protein', direction: 'desc' }, `${context}: the sort in the state`);
  assertEqual(app.$('.data-table thead th[data-column="protein"]').getAttribute('aria-sort'), 'descending',
    `${context}: the Protein header`);
  const protein = readTable(app).rows.map(row => parseFloat(row.cells.protein));
  assert(protein.length > 1, `${context}: the table has rows`);
  for (let i = 1; i < protein.length; i++) {
    assert(protein[i] <= protein[i - 1], `${context}: row ${i} shows ${protein[i]}g protein after ${protein[i - 1]}g`);
  }
}

test('the sort order survives a reload', async () => {
  const sorted = { column: 'protein', direction: 'desc' };
  await withApp({ state: { view: 'table' } }, async (app) => {
    await tableReady(app);
    await afterRebuild(app, () => headerButton(app, 'protein').click(), 'the ascending sort');
    await afterRebuild(app, () => headerButton(app, 'protein').click(), 'the descending sort');
    assertSortedByProteinDescending(app, 'after two clicks on Protein');
    await app.waitFor(() => JSON.stringify((app.savedState() || {}).tableSort) === JSON.stringify(sorted),
      { timeout: 15000, label: 'the sort to be written to the saved settings' });
  });
  // The same saved settings, loaded afresh.
  await withApp({ keepStorage: true }, async (app) => {
    assertEqual(app.get('view'), 'table', 'the reload comes back to the table');
    await tableReady(app);
    assertSortedByProteinDescending(app, 'after the reload');
    app.assertHealthy('after reloading with a saved sort');
  });
}, SLOW);

test('a sort the table cannot show is ignored', async () => {
  await withApp({ state: { view: 'table' } }, async (app) => {
    await tableReady(app);
    const datasetOrder = rowIds(app);
    await afterRebuild(app, () => app.set({ tableSort: { column: 'protein', direction: 'desc' } }), 'the sort');
    assertSortedByProteinDescending(app, 'with the sort set in the state');

    // Hiding the sorted column drops the sort from view without forgetting it.
    await afterRebuild(app, () => app.set({ tableColumns: { ...app.get('tableColumns'), protein: false } }),
      'the Protein column to go');
    assert(!app.$('.data-table thead th[data-column="protein"]'), 'the Protein column is gone');
    assertEqual(rowIds(app), datasetOrder, 'rows are back in dataset order');
    assertEqual(app.$$('.data-table thead th[aria-sort]').length, 0, 'no header claims a sort');
    assertEqual(app.get('tableSort'), { column: 'protein', direction: 'desc' });

    // Values a hand-edited or older save could hold.
    for (const junk of [{ column: 'no-such-column', direction: 'asc' }, { column: 'carbs', direction: 'up' }, 'carbs', 7]) {
      await afterRebuild(app, () => app.set({ tableSort: junk }), `sort ${JSON.stringify(junk)}`);
      assertEqual(rowIds(app), datasetOrder, `sort ${JSON.stringify(junk)} is ignored`);
    }
    app.assertHealthy('after odd sort values');
  });
}, SLOW);

test('meal rows carry an estimate or recipe marker, and the Source column is opt-in', async () => {
  await withApp({ state: { viewLevel: 'meal', view: 'table' } }, async (app) => {
    await tableReady(app);
    const byId = new Map(app.dataset().map(item => [item.id, item]));
    const rows = app.$$('.data-table tbody tr');
    assert(rows.length > 0, 'the meal table has rows');
    for (const tr of rows) {
      const item = byId.get(tr.dataset.id);
      assertEqual(!!tr.querySelector('.row-flag-estimate'), item.isEstimate === true, `${item.name}: "est." marker`);
      assertEqual(!!tr.querySelector('.row-flag-recipe'), item.kind === 'exact', `${item.name}: recipe marker`);
    }

    assert(!app.$('.data-table thead th[data-column="source"]'), 'the Source column is off by default');
    const toggle = app.$('.table-columns-menu input[data-column="source"]');
    assert(toggle && !toggle.checked, 'the Columns menu offers Source, unticked');
    await afterRebuild(app, () => toggle.click(), 'the Source column to appear');
    assert(app.$('.data-table thead th[data-column="source"]'), 'the Source column is shown');
    assertEqual(app.get('tableColumns').source, true);
    // In the words of the Meal sources section, where the user picks among them.
    const labels = new Map(MEAL_SOURCE_OPTIONS.map(option => [option.key, option.label]));
    for (const row of readTable(app).rows) {
      const item = byId.get(row.id);
      if (item.source || item.isUserMade) {
        assertEqual(row.cells.source, labels.get(mealSourceKey(item)), `${item.name}: the Source cell`);
      }
    }

    // The column only exists for meals.
    await afterRebuild(app, () => app.set({ viewLevel: 'individual' }), 'the ingredient table');
    assertEqual(app.$$('.data-table tbody tr').length, shownItems(app).length);
    assert(!app.$('.data-table thead th[data-column="source"]'), 'no Source column at the Ingredients level');
    assert(!app.$('.table-columns-menu input[data-column="source"]'), 'and no Source toggle in the menu');
    app.assertHealthy('after toggling the Source column');
  });
}, SLOW);

/* Where the reader is: the scroll position, once the box has stopped moving
 * (a selection scrolls its row into view smoothly). */
async function steadyScroll(app, box) {
  let last = -1;
  await app.waitFor(() => {
    const now = box.scrollTop;
    const still = now === last;
    last = now;
    return still;
  }, { ...LONG, interval: 150, label: 'the table to stop scrolling' });
  return box.scrollTop;
}

test('a rebuild that keeps the order keeps the reader\'s place, in a long table and a short one', async () => {
  await withApp({ state: { view: 'table', nutrientUnit: '100g' } }, async (app) => {
    await tableReady(app);
    const box = app.$('.table-scroll');
    const rows = app.$$('.data-table tbody tr');
    assert(rows.length >= 800, `the Ingredients table is long enough to arrive in chunks (${rows.length} rows)`);
    const place = Math.min(12000, Math.floor((box.scrollHeight - box.clientHeight) * 0.6));
    const at = (label) => assert(Math.abs(box.scrollTop - place) <= 2, `${label}: the table stays at ${place} (now ${box.scrollTop})`);

    box.scrollTop = place;
    await afterRebuild(app, () => app.set({ nutrientUnit: 'serving' }), 'the switch to per serving');
    at('after switching the unit');
    await afterRebuild(app, () => app.set({ tableColumns: { ...app.get('tableColumns'), subcategory: true } }), 'a column ticked');
    at('after ticking a column');

    // A selected row far from where the reader is does not pull the view to it.
    /* The selection scrolls its row into view smoothly; on a busy machine the
     * animation can pause long enough to look settled, so the wait is for
     * the row to be reached. */
    const pickedId = rows[3].dataset.id;
    app.set({ selectedIngredientId: pickedId });
    await app.waitFor(() => {
      const row = app.$(`.data-table tbody tr[data-id="${pickedId}"]`);
      return !!row && box.scrollTop <= row.offsetTop;
    }, { ...LONG, label: 'the selected row to be scrolled to' });
    await steadyScroll(app, box);
    box.scrollTop = place;
    await steadyScroll(app, box);
    await afterRebuild(app, () => app.set({ nutrientUnit: '100g' }), 'the switch back to per 100 g');
    at('with a row selected elsewhere');

    // A new order does go to the selected row.
    await afterRebuild(app, () => app.set({ tableSort: { column: 'name', direction: 'desc' } }), 'the sort by name');
    await steadyScroll(app, box);
    const selected = app.$('.data-table tbody tr.is-selected');
    const boxRect = box.getBoundingClientRect();
    const rowRect = selected.getBoundingClientRect();
    assert(rowRect.bottom > boxRect.top && rowRect.top < boxRect.bottom, 'after a new sort the selected row is in view');

    // A table short enough to be built in one go.
    await afterRebuild(app, () => app.set({ viewLevel: 'meal', selectedIngredientId: null, tableSort: null }), 'the meal table');
    assert(app.$$('.data-table tbody tr').length < 800, 'the meal table is built in one go');
    const short = Math.floor((box.scrollHeight - box.clientHeight) * 0.6);
    box.scrollTop = short;
    await afterRebuild(app, () => app.set({ nutrientUnit: 'serving' }), 'the meal table per serving');
    assert(Math.abs(box.scrollTop - short) <= 2, `the meal table stays at ${short} (now ${box.scrollTop})`);
    app.assertHealthy('after rebuilding a scrolled table');
  });
}, SLOW);

test('on a phone the names stay in view while the table is swiped, and the Keto view puts its numbers first', async () => {
  await withApp({ width: 390, height: 844, state: { view: 'table', viewLevel: 'meal' } }, async (app) => {
    await tableReady(app);
    const columns = () => app.$$('.data-table thead th[data-column]').map(th => th.dataset.column);
    const plain = columns();
    assertEqual(plain[0], 'name');

    await afterRebuild(app, () => app.set({ ketoView: true }), 'the Keto view');
    const keto = columns();
    assertEqual(keto.slice(0, 4), ['name', 'net_carbs', 'fat', 'protein'], 'net carbs, fat and protein come right after the name');
    assertEqual([...keto].sort(), [...plain].sort(), 'no column is added or lost');

    const box = app.$('.table-scroll');
    assert(box.scrollWidth > box.clientWidth + 200, 'the columns run past the right edge');
    box.scrollLeft = 300;
    await sleep(100);
    const left = box.getBoundingClientRect().left;
    const nameCell = app.$('.data-table tbody td.cell-name');
    const nameHead = app.$('.data-table thead th.col-name');
    assert(Math.abs(nameCell.getBoundingClientRect().left - left) <= 1, 'a name cell stays at the left edge');
    assert(Math.abs(nameHead.getBoundingClientRect().left - left) <= 1, 'and so does the Name header');
    const under = app.doc.elementFromPoint(left + 20, nameCell.getBoundingClientRect().top + 5);
    assert(under && nameCell.contains(under), 'the name is on top of the cells scrolling under it');
    app.assertHealthy('after swiping the table');
  });
}, SLOW);
