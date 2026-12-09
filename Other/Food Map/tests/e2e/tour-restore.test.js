import { test, assert, assertEqual } from '../lib/harness.js';
import { openApp, withApp, waitFor, sleep } from '../lib/app-driver.js';
import {
  SAVED_KEYS, capture, without, assertSame, tourOpen, tourCard, startTour, progress, clickNext, tourGone,
  everyIngredientUnchecked, goToUncheckedSlide, typeIngredientSearch, makeSetupNonDefault, mountMissingControls,
} from './tour-helpers.js';

const LONG = { timeout: 240000 };

/* Longer than the app's debounced save plus the tour's own save that follows
 * it, so whatever the page would persist has been written. */
const SAVED = 1000;

/* Reload the app inside its frame and return the new window once it has
 * booted. Only the first reload leaves the page under test; a reload that
 * stalls (a file that never arrived) is simply done again, which changes
 * nothing that is saved. */
async function reloadFrame(app) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    app.frame.contentWindow.__beforeReload = true;
    app.frame.contentWindow.location.reload();
    let outcome = 'stalled';
    try {
      outcome = await waitFor(() => {
        const win = app.frame.contentWindow;
        const doc = app.frame.contentDocument;
        if (!win || win.__beforeReload) return false; // still the page being left
        if (win.__foodMapBooted && win.__foodMap) return 'booted';
        return doc && doc.querySelector('#boot-overlay.is-stalled') ? 'stalled' : false;
      }, { timeout: 45000, label: 'the reloaded app' });
    } catch { /* counts as stalled */ }
    if (outcome === 'booted') return app.frame.contentWindow;
  }
  throw new Error('the app did not boot again after a reload (2 attempts)');
}

/* What a user does on the way through: switch the unit and the level, zoom
 * an axis, change the color scheme and the camera, search the ingredient
 * list, try the Keto view (in a build that has it), sort the table. */
async function actLikeAUser(app, done) {
  if (!done.unit) {
    done.unit = true;
    app.set({ nutrientUnit: app.get('nutrientUnit') === 'serving' ? '100g' : 'serving' });
    const axes = app.get('axes');
    app.set({
      axes: axes.map((axis, i) => (i === 0
        ? { ...axis, constraint: { min: axis.constraint.min, max: (axis.constraint.min + axis.constraint.max) / 2 } }
        : axis)),
    });
    app.set({ viewLevel: 'meal' });
    app.set({ colorScheme: 'food_group', cameraMode: 'orthographic' });
    typeIngredientSearch(app, 'egg');
    return;
  }
  if (!done.keto) {
    done.keto = true;
    const ketoView = app.$('#keto-view-slot [data-action="keto-view-toggle"]');
    if (ketoView) ketoView.click();
    return;
  }
  if (!done.sort && app.get('view') === 'table') {
    done.sort = true;
    try {
      const header = await waitFor(() => app.$('.data-table thead .data-th-btn'), { timeout: 5000, label: 'a table header' });
      header.click();
    } catch { /* no sortable header in this build; the rest of the test still applies */ }
  }
}

test('stepping through every slide to the end puts the setup back exactly', async () => {
  await withApp({}, async (app) => {
    await makeSetupNonDefault(app);
    const before = capture(app);
    assert(JSON.parse(before.restrictions).length === 1 && JSON.parse(before.tagFilter).length === 1,
      'the test starts from a setup with a restriction and a tag filter');
    const searchBox = app.$('#section-ingredient .ingredient-filter-search');
    const sectionsBefore = app.$$('.left-rail .rail-section').map(section => section.dataset.collapsed);

    await startTour(app);
    const { total } = progress(app);
    assert(total >= 5 && total <= 10, `the tour is short (${total} slides)`);

    const done = {};
    let filtersWereChanged = false;
    for (let slide = 1; slide <= total; slide++) {
      assertEqual(progress(app).index, slide, 'Next moves on by one slide');
      await actLikeAUser(app, done);
      if (everyIngredientUnchecked(app)) filtersWereChanged = true;
      await clickNext(app);
    }
    assert(filtersWereChanged, 'the tour did change the filters on the way (otherwise this test proves nothing)');
    assert(!tourOpen(app), 'the last Next ("Got it") closes the tour');
    await tourGone(app);

    assertSame(before, capture(app), 'after the last slide');
    assertEqual(localStorage.getItem('foodMap.tutorialSeen'), '1', 'the tour is marked as seen');
    const note = app.$('.tutorial-toast-after');
    assert(note && /back/i.test(note.textContent), 'a note says the setup was put back');

    // What is not app state but was changed on the way goes back as well.
    if (searchBox) assertEqual(searchBox.value, '', 'the ingredient search box is empty again');
    assertEqual(app.$$('.left-rail .rail-section').map(section => section.dataset.collapsed), sectionsBefore,
      'the sections of the left panel are open or closed as they were');
    assert(!app.doc.body.classList.contains('tutorial-target-in-header'), 'nothing of the tour is left on the page');

    // What a reload would bring back is the same setup.
    await sleep(SAVED);
    const saved = app.savedState() || {};
    const savedNow = Object.fromEntries(SAVED_KEYS.map(key => [key, JSON.stringify(saved[key])]));
    assertSame(Object.fromEntries(SAVED_KEYS.map(key => [key, before[key]])), savedNow, 'saved copy after the tour');
    app.assertHealthy('after the tour');
  });
}, LONG);

test('on a phone the × only tucks the tour away, and finishing it puts the setup back', async () => {
  await withApp({ width: 390, height: 780 }, async (app) => {
    await makeSetupNonDefault(app);
    const before = capture(app);

    await startTour(app);
    const { total } = progress(app);
    await clickNext(app);
    await clickNext(app);

    // The × collapses the card to a bar; the tour goes on from there.
    app.click('.tutorial:not(.is-leaving) .tutorial-skip-x');
    assert(tourOpen(app), 'the × does not end the tour on a phone');
    assert(app.$('.tutorial.is-collapsed') !== null, 'the card is collapsed to a bar');
    app.click('.tutorial .tutorial-collapsed-expand');
    assert(app.$('.tutorial.is-collapsed') === null, 'the bar expands back into the card');
    assertEqual(progress(app).index, 3, 'collapsing and expanding keeps the slide');

    while (progress(app).index < total) await clickNext(app);
    await clickNext(app);
    assert(!tourOpen(app), '"Got it" closes the tour');
    await tourGone(app);
    assertSame(before, capture(app), 'after the tour on a phone');
    app.assertHealthy('after the tour on a phone');
  });
}, LONG);

test('skipping part-way puts the setup back, and the tour can be started again', async () => {
  await withApp({}, async (app) => {
    await makeSetupNonDefault(app);
    // A left panel the user has collapsed; some slides send them into it.
    app.set({ leftRailOpen: false });
    await app.settle();
    const before = capture(app);

    const tour = await app.win.eval('import("/src/ui/tutorial.js")');
    assertEqual(typeof tour.startTutorial, 'function', 'startTutorial is exported');
    assertEqual(tour.isTutorialOpen(), false);
    assertEqual(tour.startTutorial(), true, 'startTutorial opens the tour');
    assertEqual(tour.startTutorial(), false, 'a second start while it is open does nothing');
    assert(tourOpen(app) && tour.isTutorialOpen(), 'the tour is on screen');

    assertEqual(app.get('leftRailOpen'), false, 'the first slide leaves the collapsed left panel alone');
    await goToStepAbout(app, 'slider');
    assertEqual(app.get('leftRailOpen'), true, 'the slide about the filters opens the left panel');

    // Go on until the slide that unchecks every ingredient: the furthest the
    // tour gets from the user's own filters.
    const { total } = progress(app);
    await goToUncheckedSlide(app);
    assert(progress(app).index < total, 'that slide is not the last one');
    assert(capture(app).ingredientFilter !== before.ingredientFilter, 'the filters differ from the setup mid-tour');

    app.click('.tutorial:not(.is-leaving) .tutorial-skip');
    assert(!tourOpen(app), 'Skip closes the tour');
    await tourGone(app);
    assertSame(before, capture(app), 'after Skip');
    assertEqual(tour.isTutorialOpen(), false);

    // Again, from the first slide, and closed with the × this time.
    assertEqual(tour.startTutorial(), true, 'the tour starts a second time');
    assertEqual(progress(app).index, 1, 'a restarted tour begins at the first slide');
    await clickNext(app);
    await clickNext(app);
    app.click('.tutorial:not(.is-leaving) .tutorial-skip-x');
    await tourGone(app);
    assertSame(before, capture(app), 'after closing the second run');
    app.assertHealthy('after two runs of the tour');
  });
}, LONG);

/* Click Next until the card's checklist has a step that mentions `text`. */
async function goToStepAbout(app, text) {
  const mentions = () => Array.from(tourCard(app).querySelectorAll('.tutorial-task-label'))
    .some(label => label.textContent.includes(text));
  const { total } = progress(app);
  while (!mentions() && progress(app).index < total) await clickNext(app);
  assert(mentions(), `a step of the tour is about ${text}`);
}

test('with the Keto view, Meal sources and Today on the page, the tour still puts everything back', async () => {
  await withApp({}, async (app) => {
    await mountMissingControls(app);
    const ketoButton = app.$('#keto-view-slot [data-action="keto-view-toggle"]');
    assert(ketoButton, 'the Keto view button is on the page');
    await makeSetupNonDefault(app);
    const before = capture(app);
    assert(app.get('ketoView') !== true, 'the Keto view starts switched off');

    /* Switched on during the tour and left on, with a meal source ticked as
     * well: the view and the sources are part of the setup, so both go back. */
    await startTour(app);
    const { total } = progress(app);
    await goToStepAbout(app, 'Keto view');
    ketoButton.click();
    assertEqual(app.get('ketoView'), true, 'the button switches the Keto view on during the tour');
    assert(capture(app).axes !== before.axes, 'the Keto view put its own axes up');
    app.set({ viewLevel: 'meal' });
    const corpus = app.$('#section-meal-sources input[data-source="corpus"]');
    assert(corpus, 'the Meal sources section lists the corpus patterns');
    corpus.click();
    assert(capture(app).mealSources !== before.mealSources, 'ticking a source changes the meal sources');
    while (progress(app).index < total) await clickNext(app);
    await clickNext(app);
    await tourGone(app);
    assertSame(before, capture(app), 'after a tour in which the Keto view was switched on');
    assertEqual(ketoButton.getAttribute('aria-pressed'), 'false', 'the button shows the Keto view as off again');

    /* The other way round: on before the tour, switched off during it. */
    ketoButton.click();
    await app.settle();
    const withKetoView = capture(app);
    assertEqual(app.get('ketoView'), true, 'the Keto view is on before the second tour');
    await startTour(app);
    await goToStepAbout(app, 'Keto view');
    ketoButton.click();
    assertEqual(app.get('ketoView'), false, 'the button switches the Keto view off during the tour');
    await goToUncheckedSlide(app);
    app.click('.tutorial:not(.is-leaving) .tutorial-skip');
    await tourGone(app);
    assertSame(withKetoView, capture(app), 'after a tour in which the Keto view was switched off');
    assertEqual(ketoButton.getAttribute('aria-pressed'), 'true', 'the button shows the Keto view as on again');
    app.assertHealthy('after two tours around the Keto view');
  });
}, LONG);

test('a page closed or reloaded mid-tour comes back with the setup, not the tour\'s filters', async () => {
  const app = await openApp({});
  try {
    await makeSetupNonDefault(app);
    await sleep(SAVED);
    const before = capture(app);
    const hashBefore = app.win.location.hash;

    await startTour(app);
    await goToUncheckedSlide(app);
    // A slider dragged during the tour is what makes the app rewrite the hash.
    const thresholds = app.get('thresholds');
    const nutrient = Object.keys(thresholds)[0];
    app.set({ thresholds: { ...thresholds, [nutrient]: { min: thresholds[nutrient].min, max: (thresholds[nutrient].min + thresholds[nutrient].max) / 4 } } });
    await sleep(SAVED);

    // Still open, and already the saved copy and the URL are the user's own.
    assert(tourOpen(app), 'the tour is still open');
    const saved = app.savedState() || {};
    const savedNow = Object.fromEntries(SAVED_KEYS.map(key => [key, JSON.stringify(saved[key])]));
    assertSame(Object.fromEntries(SAVED_KEYS.map(key => [key, before[key]])), savedNow, 'saved copy while the tour is open');
    assertEqual(app.win.location.hash, hashBefore, 'the URL hash is held at what it was');

    /* Reload without ending the tour, straight after a change: the app's own
     * save of it is still waiting, and is written as the page leaves. The
     * tour's copy of the setup has to be the one that is left in storage. */
    app.set({ tagFilter: ['changed-as-the-page-leaves'] });
    const win = await reloadFrame(app);
    await sleep(500);
    assert(app.frame.contentDocument.querySelector('.tutorial') === null, 'the tour does not come back by itself');
    const expected = {};
    const actual = {};
    for (const key of ['restrictions', 'tagFilter', 'ingredientFilter', 'thresholds', 'thresholdsServing',
      'thresholdMode', 'legendHidden', 'nutrientUnit', 'viewLevel', 'view', 'colorScheme', 'mealComposition']) {
      expected[key] = before[key];
      actual[key] = JSON.stringify(win.__foodMapState.get(key));
    }
    assertSame(expected, actual, 'after the reload');
  } finally {
    app.close();
  }
}, LONG);

test('what the user made during the tour is kept when the rest is put back', async () => {
  await withApp({}, async (app) => {
    await makeSetupNonDefault(app);
    const before = capture(app);
    const mealId = 'w-tour-test-meal';
    const KEPT = ['userMeals', 'dayPlan', 'dayTargets', 'ketoSettings', 'theme'];

    await startTour(app);
    await clickNext(app);
    const ingredient = app.fm.getIngredients()[0];
    const made = {
      userMeals: [...(app.get('userMeals') || []), {
        id: mealId, name: 'Saved during the tour', ingredients: [{ ingredientId: ingredient.id, grams: 100 }],
      }],
      dayPlan: { entries: [{ id: 'w-tour-entry', refType: 'ingredient', refId: ingredient.id, servings: 2 }] },
      dayTargets: { net_carbs: 25 },
      ketoSettings: { dailyNetCarbs: 30 },
      theme: app.get('theme') === 'dark' ? 'light' : 'dark',
    };
    app.set(made);
    const during = capture(app, KEPT);
    await clickNext(app);
    await sleep(SAVED);
    const midTour = app.savedState() || {};
    assert((midTour.userMeals || []).some(meal => meal.id === mealId),
      'the new meal is in the saved copy while the tour is still open');
    assertEqual(JSON.stringify(midTour.dayPlan), during.dayPlan, 'so is the day plan');

    app.click('.tutorial:not(.is-leaving) .tutorial-skip');
    await tourGone(app);
    assertSame(during, capture(app, KEPT), 'the meal, the day plan, the targets, the carb limits and the theme after the tour');
    assertEqual(app.doc.documentElement.getAttribute('data-theme'), made.theme, 'the page still shows the theme chosen during the tour');
    assertSame(without(before, ...KEPT), without(capture(app), ...KEPT), 'everything else');
    app.assertHealthy('after making things during the tour');
  });
}, LONG);

test('the tour answers the "nothing matches" dialog that its own unchecking raises, and no other', async () => {
  await withApp({}, async (app) => {
    await app.settle();
    const dialog = app.$('#empty-filter');
    assert(dialog, 'the app has a "nothing matches" dialog');
    await startTour(app);
    await goToUncheckedSlide(app);
    await sleep(100);
    assertEqual(app.get('viewLevel'), 'individual', 'the slide is reached at the Ingredients level');
    assertEqual(app.get('filtersHideAll'), true, 'with every ingredient unchecked nothing is left on the map');
    assert(dialog.hidden, 'the dialog raised by the tour\'s own unchecking is answered');

    /* Once something is checked the list is the user's. A view they then
     * empty by other means raises the dialog as it would outside the tour. */
    const ingredients = app.fm.getIngredients();
    const kept = ingredients[0];
    app.set({ ingredientFilter: { excludedIds: ingredients.slice(1).map(item => item.id) } });
    await sleep(100);
    assertEqual(app.get('filtersHideAll'), false, 'one checked ingredient is back on the map');
    app.set({ categoryFilter: { included: [], excluded: [kept.category] } });
    await sleep(100);
    if (app.get('filtersHideAll')) {
      assert(!dialog.hidden, 'a view the user emptied still raises the dialog');
    }

    app.click('.tutorial:not(.is-leaving) .tutorial-skip');
    await tourGone(app);
    await sleep(100);
    assertEqual(app.get('filtersHideAll'), false, 'the map is populated again after the tour');
    assert(dialog.hidden, 'no dialog is left behind');
    app.assertHealthy('after the dialog checks');
  });
}, LONG);

test('first visit: the tour starts by itself, says what the app is for, and leaves the defaults as they were', async () => {
  // What a first visit looks like without the tour.
  const reference = await withApp({}, async (app) => {
    await app.settle();
    return capture(app, SAVED_KEYS);
  });

  await withApp({ storage: { 'foodMap.tutorialSeen': null } }, async (app) => {
    await waitFor(() => tourOpen(app), { timeout: 20000, label: 'the tour to start by itself' });
    assertEqual(progress(app).index, 1);
    const welcome = tourCard(app).querySelector('.tutorial-body').textContent;
    assert(/net carbs/i.test(welcome) && /meals/i.test(welcome) && /nutrients/i.test(welcome),
      `the first slide says what the app is for (got: ${welcome})`);

    await clickNext(app);
    await clickNext(app);
    app.click('.tutorial:not(.is-leaving) .tutorial-skip');
    await tourGone(app);
    await app.settle();
    assertSame(reference, capture(app, SAVED_KEYS), 'first visit, after skipping the tour');
    assertEqual(localStorage.getItem('foodMap.tutorialSeen'), '1', 'the tour is marked as seen');
    app.assertHealthy('first visit');
  });
}, LONG);

test('a dietary restriction switched on during the tour stays on when the tour ends', async () => {
  await withApp({}, async (app) => {
    await makeSetupNonDefault(app);
    const before = capture(app);
    assertEqual(app.get('restrictions'), ['vegetarian']);

    await startTour(app);
    await clickNext(app);
    // As a user does on the Filters slide: tick Halal in Dietary restrictions.
    const box = app.$('#rail-left input[type="checkbox"][data-key="halal"]');
    assert(box, 'the Halal box is in the left panel');
    box.click();
    await waitFor(() => (app.get('restrictions') || []).includes('halal'), { label: 'Halal to be on' });
    const chosen = app.get('restrictions').slice();

    app.click('.tutorial:not(.is-leaving) .tutorial-skip');
    await tourGone(app);
    assertEqual(app.get('restrictions'), chosen, 'Halal is still on after the tour');
    assertSame(without(before, 'restrictions'), without(capture(app), 'restrictions'), 'everything else is put back');
    const note = app.$('.tutorial-toast-after');
    assert(note && /dietary restrictions you set/.test(note.textContent),
      `the closing note says the restriction stays: "${note && note.textContent}"`);
    await sleep(SAVED);
    assertEqual((app.savedState() || {}).restrictions, chosen, 'and it is saved');
    app.assertHealthy('after a restriction set during the tour');
  });
}, LONG);

test('an import made while the tour is open stays when the tour ends', async () => {
  await withApp({}, async (app) => {
    await app.settle();
    await startTour(app);
    await clickNext(app);
    app.click('.config-menu-button');
    // Both open above the tour: under its dim layer they could be neither read nor clicked.
    const layer = (el) => Number(app.win.getComputedStyle(el).zIndex);
    const tour = app.$('.tutorial:not(.is-leaving)');
    assert(layer(app.$('.config-menu')) > layer(tour), 'the ⋯ menu opens above the tour');
    app.$('.config-menu-item[data-action="import"]').click();
    await waitFor(() => app.$('.config-modal'), { label: 'the import dialog' });
    assert(layer(app.$('.config-modal')) > layer(tour), 'the import dialog opens above the tour');
    const panel = app.$('.config-modal-panel').getBoundingClientRect();
    const middle = app.doc.elementFromPoint(panel.left + panel.width / 2, panel.top + panel.height / 2);
    assert(middle && middle.closest('.config-modal'), 'and nothing of the tour lies over the middle of the dialog');
    const box = app.$('.config-modal-text');
    box.value = JSON.stringify({ version: 1, colorScheme: 'food_group', restrictions: ['vegan'], thresholdMode: 'score' });
    box.dispatchEvent(new app.win.Event('input', { bubbles: true }));
    app.click('.config-modal-apply');
    await waitFor(() => !app.$('.config-modal'), { label: 'the import dialog to close' });
    assert(tourOpen(app), 'the tour is still open');

    app.click('.tutorial:not(.is-leaving) .tutorial-skip');
    await tourGone(app);
    assertEqual(app.get('colorScheme'), 'food_group', 'the imported color scheme stays');
    assertEqual(app.get('thresholdMode'), 'score', 'so does the imported mode');
    assertEqual(app.get('restrictions'), ['vegan'], 'and the imported restriction');
    const note = app.$('.tutorial-toast-after');
    assert(!note || /what you imported/.test(note.textContent), `the closing note does not claim it was undone: "${note && note.textContent}"`);
    await sleep(SAVED);
    const saved = app.savedState() || {};
    assertEqual(saved.colorScheme, 'food_group', 'and it is what is saved');
    assertEqual(saved.thresholdMode, 'score');
    app.assertHealthy('after an import during the tour');
  });
}, LONG);

test('an imported value that equals what the tour had set also stays when the tour ends', async () => {
  await withApp({ state: { view: 'table' } }, async (app) => {
    await app.settle();
    await startTour(app);
    // Walk on until a slide has switched the view to the 3D map.
    for (let i = 0; i < 10 && app.get('view') !== '3d'; i++) {
      await clickNext(app);
      await sleep(200);
    }
    assertEqual(app.get('view'), '3d', 'a slide of the tour shows the 3D map');
    app.click('.config-menu-button');
    app.$('.config-menu-item[data-action="import"]').click();
    await waitFor(() => app.$('.config-modal'), { label: 'the import dialog' });
    const box = app.$('.config-modal-text');
    box.value = JSON.stringify({ version: 2, view: '3d', colorScheme: 'food_group' });
    box.dispatchEvent(new app.win.Event('input', { bubbles: true }));
    app.click('.config-modal-apply');
    await waitFor(() => !app.$('.config-modal'), { timeout: 60000, label: 'the import dialog to close' });

    app.click('.tutorial:not(.is-leaving) .tutorial-skip');
    await tourGone(app);
    assertEqual(app.get('view'), '3d', 'the file\'s view stays, although the tour had set the same one');
    assertEqual(app.get('colorScheme'), 'food_group', 'and so does its color scheme');
    const note = app.$('.tutorial-toast-after');
    assert(note && /what you imported stays\./.test(note.textContent), `the closing note: "${note && note.textContent}"`);
    await sleep(SAVED);
    assertEqual((app.savedState() || {}).view, '3d', 'and the file\'s view is what is saved');
    app.assertHealthy('after importing a value the tour had set');
  });
}, LONG);
