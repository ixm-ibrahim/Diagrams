import { test, assert, assertEqual, assertClose, loadData } from '../lib/harness.js';
import { withApp, waitFor, sleep } from '../lib/app-driver.js';
import { mealSourceKey } from '../../src/core/meal-rules.js';
import { excludedTagsFor, isRestricted } from '../../src/core/restrictions.js';
import { defaultConstraintFor, defaultConstraintForServing } from '../../src/core/nutrient-defaults.js';
import { scaleForItem } from '../../src/core/unit.js';
import { NUTRIENT_FIELDS, OPTIONAL_NUTRIENT_FIELDS } from '../../src/data/schema.js';

/* What main.js wires together: which meal records are loaded and plotted,
 * the lookup of any meal by id, where the newer panels sit, and where an
 * error goes once the app is up.
 *
 * Expected values come from what the running app holds (its dataset, its
 * ingredient list, the meal records it loaded), never from fixed counts. */

const ALL_ON = { curated: true, cookbook: true, mine: true, corpus: true };
const CORPUS_FILES = ['compositional-meals.json', 'corpus-titled-meals.json'];

const countBy = (list, keyOf) => list.reduce((acc, item) => {
  const key = keyOf(item);
  acc[key] = (acc[key] || 0) + 1;
  return acc;
}, {});

/* Whether the app can put numbers to a shipped record at all: it lists a
 * known ingredient with a weight, or at least one category that exists. */
function plottableTest(app) {
  const ingredients = app.fm.getIngredients();
  const ids = new Set(ingredients.map(item => item.id));
  const categories = new Set(ingredients.map(item => item.category));
  return (record) => (Array.isArray(record.ingredients)
      && record.ingredients.some(row => row && ids.has(row.ingredientId) && Number(row.grams) > 0))
    || (record.ingredient_categories || []).some(name => categories.has(name));
}

const sourceBox = (app, key) => app.$(`#section-meal-sources input[data-source="${key}"]`);
const plottedOf = (app, key) => app.dataset().filter(meal => mealSourceKey(meal) === key);
const fetched = (app, fileName) => app.win.performance.getEntriesByType('resource')
  .filter(entry => entry.name.includes(fileName)).length;

const noticeEl = (app) => app.$('#runtime-notice');
const noticeShowing = (app) => {
  const el = noticeEl(app);
  return !!el && !el.hidden;
};
/* Everything the notice holds: its headline and, under Details, every error
 * it has collected. */
const noticeText = (app) => (noticeShowing(app) ? noticeEl(app).textContent : '');
const dismissNotice = (app) => {
  if (noticeShowing(app)) noticeEl(app).querySelector('[data-action="dismiss"]').click();
};
function assertNoBootError(app, context) {
  const overlay = app.$('#boot-overlay');
  assert(!overlay.classList.contains('has-error'), `${context}: the boot error screen is not showing`);
}

const sameNumbers = (a, b) => NUTRIENT_FIELDS.every(n => a[n] === b[n]) && a.serving_grams === b.serving_grams;

/* ---- Meal sources ---------------------------------------------------------- */

test('Meals view: only the sources switched on are plotted, and the corpus is fetched when asked for', async () => {
  await withApp({ state: { viewLevel: 'meal' } }, async (app) => {
    app.assertHealthy('after boot');
    const plottable = plottableTest(app);
    const sources = app.get('mealSources');
    assertEqual(sources.corpus, false, 'the corpus source starts switched off');

    // Nothing of the corpus is plotted, loaded, or even downloaded.
    assert(app.dataset().length > 0, 'the default Meals view has meals');
    assertEqual(plottedOf(app, 'corpus').length, 0, 'no corpus pattern in the default Meals view');
    for (const file of CORPUS_FILES) assertEqual(fetched(app, file), 0, `${file} is not downloaded`);
    assertEqual(app.fm.getSourceCounts().corpus, 0, 'no corpus record is in memory');
    assert(fetched(app, 'cookbook-meals.json') > 0, 'the cookbook pack is asked for at boot');
    assert(fetched(app, 'micronutrients.json') > 0, 'so are the potassium and magnesium values');

    // What is plotted is every record of the sources that are on.
    const expectedIds = (onSources) => app.fm.getMealRecords()
      .filter(record => onSources[mealSourceKey(record)] && plottable(record))
      .map(record => record.id).sort();
    assertEqual(app.dataset().map(meal => meal.id).sort(), expectedIds(sources), 'the plotted meals');
    const counts = app.fm.getSourceCounts();
    const loaded = countBy(app.fm.getMealRecords(), mealSourceKey);
    assertEqual([counts.curated, counts.cookbook], [loaded.curated || 0, loaded.cookbook || 0], 'counts per source');
    assert(counts.curated > 0, 'the hand-written meals are loaded');

    // Switch the corpus on with its checkbox.
    const versionBefore = app.get('mealDataVersion') || 0;
    assert(sourceBox(app, 'corpus'), 'the Meal sources section has a corpus checkbox');
    sourceBox(app, 'corpus').click();
    assertEqual(app.get('mealSources').corpus, true);
    await waitFor(() => plottedOf(app, 'corpus').length > 0, { timeout: 60000, label: 'corpus patterns to be plotted' });
    app.assertHealthy('after the corpus arrived');
    assert(app.get('mealDataVersion') > versionBefore, 'mealDataVersion goes up when meal files arrive');
    for (const file of CORPUS_FILES) assertEqual(fetched(app, file), 1, `${file} was downloaded once`);
    assertEqual(app.dataset().map(meal => meal.id).sort(), expectedIds(app.get('mealSources')),
      'every source that is on is plotted');
    const corpusRecords = app.fm.getMealRecords().filter(record => mealSourceKey(record) === 'corpus');
    assertEqual(app.fm.getSourceCounts().corpus, corpusRecords.length, 'the corpus count is the number of records loaded');
    assert(plottedOf(app, 'corpus').every(meal => meal.isEstimate === true), 'corpus patterns are estimates');
    // The count beside the checkbox follows.
    await waitFor(() => app.$('#section-meal-sources [data-count-for="corpus"]').textContent.replace(/\D/g, '')
      === String(corpusRecords.length), { timeout: 5000, label: 'the corpus count beside its checkbox' });

    // Off again: gone from the map, still in memory, nothing fetched twice.
    sourceBox(app, 'corpus').click();
    await app.settle();
    assertEqual(plottedOf(app, 'corpus').length, 0, 'switching the source off takes its meals off the map');
    assertEqual(app.fm.getSourceCounts().corpus, corpusRecords.length, 'the records stay in memory');
    sourceBox(app, 'corpus').click();
    await app.settle();
    assertEqual(plottedOf(app, 'corpus').length > 0, true, 'and on again brings them back at once');
    for (const file of CORPUS_FILES) assertEqual(fetched(app, file), 1, `${file} is not downloaded a second time`);

    // One source at a time.
    for (const only of ['curated', 'cookbook', 'corpus']) {
      const one = { curated: false, cookbook: false, mine: false, corpus: false, [only]: true };
      app.set({ mealSources: one });
      await app.settle(200);
      assertEqual(app.dataset().map(meal => meal.id).sort(), expectedIds(one), `only "${only}" switched on`);
    }
    app.assertHealthy('after switching sources');
  });
});

test('a corpus source that was left on is plotted when the app comes up', async () => {
  await withApp({ state: { viewLevel: 'meal', mealSources: ALL_ON } }, async (app) => {
    // No waiting: the files were fetched during boot.
    assert(plottedOf(app, 'corpus').length > 0, 'corpus patterns are in the first Meals view');
    assert(app.fm.getSourceCounts().corpus > 0);
    assertEqual(sourceBox(app, 'corpus').checked, true);
    app.assertHealthy('after booting with the corpus on');
    assert(!noticeShowing(app), `no notice on a clean boot: ${noticeText(app)}`);
  });
});

test('with every source off the Meals view is empty, says so, and comes back', async () => {
  const none = { curated: false, cookbook: false, mine: false, corpus: false };
  await withApp({ state: { viewLevel: 'meal', mealSources: none } }, async (app) => {
    app.assertHealthy('after booting into an empty Meals view');
    assertEqual(app.dataset().length, 0);
    assertEqual(app.get('filtersHideAll') === true, false, 'an empty source list is not "the filters hide everything"');
    assertEqual(app.$('#empty-filter').hidden, true, 'and raises no "nothing matches" dialog');
    assertEqual(app.$('#section-meal-sources .meal-sources-empty').hidden, false, 'the Meal sources section says why');

    // The user's own meals are a source too.
    const food = app.fm.getIngredients().find(item => item.serving_grams > 0);
    const own = { id: 'meal-m1-wiring-own', name: 'M1 wiring meal', tags: [], ingredients: [{ ingredientId: food.id, grams: 120 }] };
    app.set({ userMeals: [own] });
    await app.settle(200);
    assertEqual(app.dataset().length, 0, 'not plotted while "Your meals" is off');
    assertEqual(app.fm.getSourceCounts().mine, 1, 'but counted');
    const agg = app.fm.getMealAggregate(own.id);
    assert(agg && agg.isUserMade === true, 'and still answered for by getMealAggregate');

    sourceBox(app, 'mine').click();
    await app.settle(200);
    assertEqual(app.dataset().map(meal => meal.id), [own.id], 'switching "Your meals" on plots it');
    assert(sameNumbers(app.dataset()[0], agg), 'with the numbers getMealAggregate gave');

    sourceBox(app, 'curated').click();
    await app.settle(200);
    assert(plottedOf(app, 'curated').length > 0, 'the hand-written meals come back');
    app.assertHealthy('after switching sources back on');
  });
});

test('a corpus file that cannot be fetched is reported, and switching the source on again retries', async () => {
  await withApp({ state: { viewLevel: 'meal' } }, async (app) => {
    const realFetch = app.win.fetch;
    let blocked = [...CORPUS_FILES];
    let delay = 0;
    app.win.fetch = (input, ...rest) => {
      const url = String(input && input.url ? input.url : input);
      if (blocked.some(name => url.includes(name))) return Promise.reject(new TypeError('Failed to fetch'));
      if (delay > 0 && CORPUS_FILES.some(name => url.includes(name))) {
        return sleep(delay).then(() => realFetch.call(app.win, input, ...rest));
      }
      return realFetch.call(app.win, input, ...rest);
    };
    try {
      const before = app.dataset().map(meal => meal.id);

      // Both files fail.
      sourceBox(app, 'corpus').click();
      await waitFor(() => noticeText(app).includes('Corpus meal patterns could not be loaded'),
        { timeout: 15000, label: 'a notice about the corpus files' });
      for (const file of CORPUS_FILES) assert(noticeText(app).includes(file), `the notice names ${file}`);
      assertNoBootError(app, 'after a failed corpus fetch');
      assertEqual(app.errors, [], 'reported as a notice, not thrown');
      assertEqual(app.dataset().map(meal => meal.id), before, 'the map keeps what it had');
      assertEqual(app.fm.getSourceCounts().corpus, 0);
      assertEqual(app.$('#loading-indicator').classList.contains('is-loading'), false, 'the loading indicator is put away');
      dismissNotice(app);

      // One file gets through: its meals are plotted, the other is named.
      blocked = [CORPUS_FILES[1]];
      sourceBox(app, 'corpus').click();   // off
      sourceBox(app, 'corpus').click();   // on: tries again
      await waitFor(() => plottedOf(app, 'corpus').length > 0, { timeout: 60000, label: 'the corpus file that loads' });
      await waitFor(() => noticeText(app).includes(CORPUS_FILES[1]), { timeout: 15000, label: 'a notice naming the file that failed' });
      assert(!noticeEl(app).querySelector('.runtime-notice-message').textContent.includes(CORPUS_FILES[0]),
        'the file that loaded is not blamed');
      const partial = app.fm.getSourceCounts().corpus;
      assert(partial > 0, 'the records of the file that loaded are counted');
      dismissNotice(app);

      // Everything gets through, slowly enough to see the indicator.
      blocked = [];
      delay = 400;
      sourceBox(app, 'corpus').click();
      sourceBox(app, 'corpus').click();
      assertEqual(app.$('#loading-indicator').classList.contains('is-loading'), true, 'the loading indicator is up while fetching');
      await waitFor(() => app.fm.getSourceCounts().corpus > partial, { timeout: 60000, label: 'the rest of the corpus' });
      await waitFor(() => !app.$('#loading-indicator').classList.contains('is-loading'), { timeout: 5000, label: 'the indicator to go' });
      assertEqual(plottedOf(app, 'corpus').length > partial, true, 'both files are plotted now');
      assert(!noticeShowing(app), `no notice once the files arrive: ${noticeText(app)}`);
      app.assertHealthy('after the corpus finally loaded');
    } finally {
      app.win.fetch = realFetch;
    }
  });
});

test('a corpus pattern in the day plan is counted although its source is switched off', async () => {
  const patterns = await loadData('src/data/compositional-meals.json');
  assert(patterns.length > 0, 'the corpus has patterns');
  const pattern = patterns[0];
  await withApp({
    state: { viewLevel: 'meal', dayPlan: { entries: [{ id: 'm1-wiring-entry', refType: 'meal', refId: pattern.id, servings: 2 }] } },
  }, async (app) => {
    assertEqual(app.get('mealSources').corpus, false, 'the corpus source is off');
    // The entry asks for its meal, which sets the fetch off; the total follows.
    const row = () => app.$(`#section-day-plan .day-entry[data-entry-id="m1-wiring-entry"]`);
    await waitFor(() => row() && !row().classList.contains('is-missing'),
      { timeout: 60000, label: 'the day plan entry to be counted' });
    const agg = app.fm.getMealAggregate(pattern.id);
    assert(agg && agg.id === pattern.id, 'the pattern is answered for');
    const figures = row().querySelector('.day-entry-figures');
    assertClose(Number(figures.dataset.calories), 2 * agg.calories * scaleForItem(agg, 'serving'), 1e-6, 'two servings of it');
    assertEqual(plottedOf(app, 'corpus').length, 0, 'the map still shows no corpus pattern');
    assertEqual(sourceBox(app, 'corpus').checked, false, 'and the switch is as the user left it');
    for (const file of CORPUS_FILES) assertEqual(fetched(app, file), 1, `${file} was fetched once`);
    assert(!noticeShowing(app), `nothing went wrong: ${noticeText(app)}`);
    app.assertHealthy('after resolving a corpus pattern for the day plan');
  });
});

/* ---- Any meal by id --------------------------------------------------------- */

test('getMealAggregate answers for any meal at any level and follows what changes it', async () => {
  await withApp({}, async (app) => {
    assertEqual(app.get('viewLevel'), 'individual', 'the app starts at Ingredients level');
    const plottable = plottableTest(app);
    const curated = app.fm.getMealRecords().filter(record => mealSourceKey(record) === 'curated' && plottable(record));
    assert(curated.length > 0, 'there are hand-written meals to ask for');
    const record = curated[0];

    const agg = app.fm.getMealAggregate(record.id);
    assert(agg, 'a curated meal id is answered at Ingredients level');
    assertEqual([agg.id, agg.name, agg.category], [record.id, record.name, 'Meal']);
    for (const nutrient of NUTRIENT_FIELDS) assert(Number.isFinite(agg[nutrient]), `${nutrient} is a number`);
    assert(agg.serving_grams > 0, 'it has a serving size');
    assert(app.fm.getMealAggregate(record.id) === agg, 'asked again, the same answer is handed back');
    for (const nothing of ['no-such-meal', '', null, undefined]) {
      assertEqual(app.fm.getMealAggregate(nothing), null, `nothing answers to ${JSON.stringify(nothing)}`);
    }

    // A corpus pattern is not in memory until its source has been switched on.
    assertEqual(app.fm.getSourceCounts().corpus, 0);

    /* It is the meal the Meals view plots, number for number. The sample
     * takes records of every source: which of them are gram recipes and
     * which are estimates is the data's business and changes over time. */
    app.set({ viewLevel: 'meal', mealSources: ALL_ON });
    await waitFor(() => plottedOf(app, 'corpus').length > 0, { timeout: 60000, label: 'corpus patterns to be plotted' });
    const sample = ['curated', 'cookbook', 'corpus'].flatMap(source => app.fm.getMealRecords()
      .filter(one => mealSourceKey(one) === source && plottable(one)).slice(0, 20));
    const assertMatchesPlot = (context) => {
      const plotted = new Map(app.dataset().map(meal => [meal.id, meal]));
      for (const one of sample) {
        const mine = app.fm.getMealAggregate(one.id);
        const theirs = plotted.get(one.id);
        assert(!!mine === !!theirs, `${context}: ${one.id} is ${theirs ? 'plotted' : 'not plotted'} and ${mine ? 'answered' : 'not answered'}`);
        if (mine) assert(sameNumbers(mine, theirs), `${context}: ${one.id} has the plotted numbers`);
      }
    };
    assertMatchesPlot('no filter');
    const snapshot = new Map(sample.map(one => [one.id, app.fm.getMealAggregate(one.id)]));
    const changedSince = () => sample.filter((one) => {
      const now = app.fm.getMealAggregate(one.id);
      const then = snapshot.get(one.id);
      return !!now !== !!then || (now && !sameNumbers(now, then));
    }).length;

    /* A restriction narrows the category averages an estimate is built from:
     * the numbers of an estimate move when one of its categories holds both
     * foods the restriction rules out and foods it allows. */
    const estimates = sample.filter(one => snapshot.get(one.id) && snapshot.get(one.id).isEstimate === true);
    assert(estimates.length > 0, 'the sample holds estimated meals (the corpus patterns are)');
    const ruledOut = excludedTagsFor(['vegan']);
    const membersOf = new Map();
    for (const item of app.fm.getIngredients()) {
      if (!membersOf.has(item.category)) membersOf.set(item.category, []);
      membersOf.get(item.category).push(item);
    }
    const narrowed = (name) => {
      const members = membersOf.get(name) || [];
      const out = members.filter(item => isRestricted(item, ruledOut)).length;
      return out > 0 && out < members.length;
    };
    const affected = estimates.filter(one => (one.ingredient_categories || []).some(narrowed));
    app.set({ restrictions: ['vegan'] });
    await app.settle(300);
    assertMatchesPlot('under a restriction');
    if (affected.length > 0) assert(changedSince() > 0, 'a restriction changes the numbers of the estimates it narrows');
    app.set({ restrictions: [] });
    await app.settle(300);
    assertEqual(changedSince(), 0, 'and they are back once it is lifted');

    // "Modify all meals" rewrites the category list of every estimate.
    const category = app.fm.getIngredients().map(item => item.category)
      .find(name => estimates.some(one => !(one.ingredient_categories || []).includes(name)));
    if (category) {
      app.set({ mealComposition: { added: [category], removed: [] } });
      await app.settle(300);
      assertMatchesPlot('with a category added to every meal');
      assert(changedSince() > 0, 'the overlay changes the numbers of some estimated meal');
      app.set({ mealComposition: { added: [], removed: [] } });
      await app.settle(300);
      assertEqual(changedSince(), 0);
    }

    // The user's own meal, and an edit to it.
    const foods = app.fm.getIngredients().filter(item => item.calories > 0).slice(0, 2);
    const own = (grams) => ({
      id: 'meal-m1-wiring-any', name: 'M1 wiring any-level meal', tags: [],
      ingredients: [{ ingredientId: foods[0].id, grams }, { ingredientId: foods[1].id, grams: 50 }],
    });
    const shippedBefore = app.fm.getMealAggregate(record.id);
    app.set({ userMeals: [own(100)] });
    await app.settle(300);
    const first = app.fm.getMealAggregate('meal-m1-wiring-any');
    assert(first && first.isUserMade === true, 'a user meal is answered');
    assertClose(first.serving_grams, 150, 1e-9, 'with its own weight');
    assert(sameNumbers(first, app.dataset().find(meal => meal.id === 'meal-m1-wiring-any')), 'and the plotted numbers');
    assert(app.fm.getMealAggregate(record.id) === shippedBefore,
      'a shipped meal is not worked out again because the user edited one of their own');
    app.set({ userMeals: [own(300)] });
    await app.settle(200);
    const second = app.fm.getMealAggregate('meal-m1-wiring-any');
    assertClose(second.serving_grams, 350, 1e-9, 'an edit is picked up');

    // Whatever the level and whichever sources are on.
    app.set({ viewLevel: 'category', mealSources: { curated: false, cookbook: false, mine: false, corpus: false } });
    await app.settle(200);
    assert(sameNumbers(app.fm.getMealAggregate(record.id), agg), 'a shipped meal at Categories level with its source off');
    assert(app.fm.getMealAggregate('meal-m1-wiring-any'), 'a user meal at Categories level with its source off');
    app.assertHealthy('after asking for meals in every state');
  });
});

/* ---- The newer panels --------------------------------------------------------- */

test('the Keto view button, Meal sources and Today are on the page, where the plan puts them', async () => {
  await withApp({ state: { viewLevel: 'meal' } }, async (app) => {
    // Keto view: in the header, beside the unit toggle, and it works.
    const ketoButton = app.$('#keto-view-slot [data-action="keto-view-toggle"]');
    assert(ketoButton, 'the Keto view button is in the header');
    assert(app.$('#keto-view-slot [data-action="keto-settings"]'), 'with its settings caret');
    assertEqual(!!app.get('ketoView'), false);
    ketoButton.click();
    await app.settle(200);
    assertEqual(app.get('ketoView'), true, 'pressing it switches the Keto view on');
    assertEqual(ketoButton.getAttribute('aria-pressed'), 'true');
    assert((app.get('ruleFilters') || []).includes('keto'), 'with the keto rule filter');
    ketoButton.click();
    await app.settle(200);
    assertEqual(app.get('ketoView'), false, 'and off again');
    app.assertHealthy('after the Keto view round trip');

    // Left rail order.
    const sections = app.$$('#rail-left .rail-section');
    const titles = sections.map(section => section.querySelector('.rail-section-title').textContent.trim());
    const indexOfSection = (id) => sections.findIndex(section => section.id === id);
    const indexOfTitle = (start) => titles.findIndex(title => title.toLowerCase().startsWith(start));
    assert(indexOfSection('section-meal-sources') >= 0, 'the Meal sources section exists');
    assert(indexOfTitle('filter by diet') >= 0, `the diet & cuisine section exists (${titles.join(' | ')})`);
    assert(indexOfSection('section-meal-sources') < indexOfTitle('filter by diet'), 'Meal sources comes before Filter by diet & cuisine');
    assert(indexOfSection('section-thresholds') < indexOfSection('section-meal-sources'), 'and after the thresholds');
    assertEqual(indexOfSection('section-day-plan'), sections.length - 1, 'Today is the last section');
    assertEqual(titles[sections.length - 1], 'Today');

    // On a desktop the corner panels start open.
    assert(app.get('legendOpen') !== false && app.get('axisControlsOpen') !== false, 'the Color guide and the Axes panel start open');

    // The cuisine list is drawn from the sources that are on.
    const cuisinesListed = () => app.$$('.diet-cuisine-item[data-cuisine]').map(li => li.dataset.cuisine).sort();
    const cuisinesOf = (sources) => [...new Set(app.fm.getMealRecords()
      .filter(record => sources[mealSourceKey(record)] && typeof record.cuisine === 'string' && record.cuisine.trim())
      .map(record => record.cuisine.trim()))].sort((a, b) => a.localeCompare(b));
    assertEqual(cuisinesListed(), cuisinesOf(app.get('mealSources')), 'the cuisines offered');
    app.set({ mealSources: { curated: false, cookbook: true, mine: true, corpus: false } });
    await app.settle(200);
    assertEqual(cuisinesListed(), cuisinesOf(app.get('mealSources')), 'the cuisines offered with the hand-written meals off');
    app.set({ mealSources: { curated: true, cookbook: true, mine: true, corpus: false } });
    await app.settle(200);

    // Today finds a shipped meal by name and adds it up through getMealAggregate.
    // A meal whose name nothing else answers to, so it is sure to be listed.
    const namesInUse = countBy([...app.dataset(), ...app.fm.getIngredients()], item => String(item.name).toLowerCase());
    const meal = app.dataset().find(item => mealSourceKey(item) === 'curated' && namesInUse[String(item.name).toLowerCase()] === 1);
    assert(meal, 'a hand-written meal with a name of its own');
    const dayToggle = app.$('#section-day-plan .rail-section-toggle');
    if (app.$('#section-day-plan').dataset.collapsed === 'true') dayToggle.click();
    const before = fetched(app, '/src/data/meals.json');
    const addInput = app.$('#section-day-plan .day-add-input');
    addInput.focus();
    addInput.value = meal.name;
    addInput.dispatchEvent(new app.win.Event('input', { bubbles: true }));
    const option = await waitFor(
      () => app.$$('#section-day-plan .meal-add-option[data-kind="meal"]').find(el => el.dataset.refId === meal.id),
      { timeout: 10000, label: `"${meal.name}" in the Today add box` },
    );
    assertEqual(fetched(app, '/src/data/meals.json'), before, 'the add box uses the records the app already has');
    option.click();
    await waitFor(() => ((app.get('dayPlan') || {}).entries || []).some(entry => entry.refId === meal.id),
      { timeout: 5000, label: 'the meal to be added to today' });
    const row = await waitFor(() => app.$(`#section-day-plan .day-entry[data-ref-id="${meal.id}"]`),
      { timeout: 5000, label: 'the entry row' });
    assert(!row.classList.contains('is-missing'), 'the entry is counted, not listed as unavailable');
    const figures = row.querySelector('.day-entry-figures');
    assertClose(Number(figures.dataset.calories), meal.calories * scaleForItem(meal, 'serving'), 1e-6,
      'one serving of the meal, as plotted');

    // The detail panel can show a meal that is not on the map.
    app.set({ viewLevel: 'individual' });
    await app.settle(200);
    assert(!app.dataset().some(item => item.id === meal.id) || app.fm.getIngredients().some(item => item.id === meal.id),
      'the meal is not a dot at Ingredients level');
    if (!app.fm.getIngredients().some(item => item.id === meal.id)) {
      app.set({ selectedIngredientId: meal.id });
      await waitFor(() => (app.$('#rail-right .detail-body').textContent || '').includes(meal.name),
        { timeout: 5000, label: 'the detail panel to show the meal' });
      assert(app.$('#rail-right .detail-offmap-note'), 'with a note that it is not on the map');
    }
    app.assertHealthy('after using the panels');
  });
});

test('potassium and magnesium from the data file reach the ingredients', async () => {
  await withApp({}, async (app) => {
    const table = await loadData('src/data/micronutrients.json');
    const ingredients = app.fm.getIngredients();
    const byId = new Map(ingredients.map(item => [item.id, item]));
    let checked = 0;
    for (const [id, row] of Object.entries(table)) {
      if (id.startsWith('_') || !byId.has(id) || !row || typeof row !== 'object') continue;
      for (const field of OPTIONAL_NUTRIENT_FIELDS) {
        if (typeof row[field] === 'number' && Number.isFinite(row[field]) && row[field] >= 0) {
          assertEqual(byId.get(id)[field], row[field], `${id} ${field}`);
          checked += 1;
        }
      }
    }
    // An ingredient the table does not hold has no value, which is not zero.
    const absent = ingredients.find(item => !Object.prototype.hasOwnProperty.call(table, item.id));
    if (absent) for (const field of OPTIONAL_NUTRIENT_FIELDS) assertEqual(absent[field], undefined, `${absent.id} ${field}`);
    assert(checked > 0 || Object.keys(table).length === 0, 'values in the table were compared');
    app.assertHealthy('after attaching the optional nutrients');
  });
});

/* ---- Errors -------------------------------------------------------------------- */

test('after boot an error is a notice, never the boot error screen, and the app keeps working', async () => {
  await withApp({}, async (app) => {
    assertEqual(app.win.__foodMapBooted, true, 'the app marked itself as booted');
    await waitFor(() => app.$('#boot-overlay').hidden, { timeout: 5000, label: 'the boot overlay to go' });
    assert(!noticeShowing(app), `no notice on a clean boot: ${noticeText(app)}`);
    const itemsBefore = app.dataset().length;

    // A state subscriber that throws.
    let reached = 0;
    const offBad = app.state.subscribe(s => s.selectedIngredientId, () => { throw new Error('M1 wiring: subscriber failure'); });
    const offGood = app.state.subscribe(s => s.selectedIngredientId, () => { reached += 1; });
    const id = app.dataset()[0].id;
    try {
      app.set({ selectedIngredientId: id });   // must not throw
    } finally {
      offBad();
      offGood();
    }
    assertEqual(reached, 1, 'the subscriber after the failing one still ran');
    await waitFor(() => noticeText(app).includes('M1 wiring: subscriber failure'), { timeout: 5000, label: 'a notice for the subscriber' });
    assertNoBootError(app, 'after a subscriber threw');
    assertEqual(app.$('#boot-overlay').hidden, true, 'the overlay does not come back');
    assert(app.errors.some(text => text.includes('M1 wiring: subscriber failure')), 'the error also reached the page\'s error event');

    // The app is still there to use.
    assertEqual(app.get('selectedIngredientId'), id, 'the change that set it off went through');
    await waitFor(() => (app.$('#rail-right .detail-body').textContent || '').includes(app.dataset()[0].name),
      { timeout: 5000, label: 'the detail panel to show the selection' });
    app.set({ viewLevel: 'category' });
    await app.settle(200);
    assert(app.dataset().length > 0 && app.dataset().length < itemsBefore, 'switching level still re-plots');
    app.set({ viewLevel: 'individual' });
    await app.settle(200);
    assertEqual(app.dataset().length, itemsBefore);
    dismissNotice(app);
    assert(!noticeShowing(app), 'the notice can be dismissed');

    // An uncaught error in a timer, and a rejected promise nobody handles.
    app.win.eval("setTimeout(() => { throw new Error('M1 wiring: timer failure'); }, 0)");
    await waitFor(() => noticeText(app).includes('M1 wiring: timer failure'), { timeout: 5000, label: 'a notice for the timer error' });
    app.win.eval("Promise.reject(new Error('M1 wiring: rejected promise'))");
    await waitFor(() => noticeText(app).includes('M1 wiring: rejected promise'), { timeout: 5000, label: 'a notice for the rejection' });
    assertNoBootError(app, 'after uncaught errors');
    assertEqual(app.$('#boot-overlay').hidden, true);
    assertEqual(app.$$('#runtime-notice').length, 1, 'one notice holds them all');
    app.set({ viewLevel: 'meal' });
    await app.settle(200);
    assert(app.dataset().length > 0 && app.dataset()[0].category === 'Meal', 'and the app still follows its controls');
  });
});

/* ---- First paint ---------------------------------------------------------------- */

test('on a phone the Color guide and the Axes panel start closed until the user has opened one', async () => {
  await withApp({ width: 390, height: 780 }, async (app) => {
    assert(app.win.matchMedia('(max-width: 1150px)').matches, 'the app is laid out for a narrow screen');
    assertEqual([app.get('legendOpen'), app.get('axisControlsOpen')], [false, false]);
    assert(app.$('#legend.legend-collapsed .legend-expand'), 'the Color guide is a pill');
    assert(app.$('#axis-controls.is-collapsed .axis-controls-expand'), 'the Axes panel is a pill');
    // What is left on top of the map is small.
    const canvas = app.$('#canvas-container').getBoundingClientRect();
    const covered = ['#legend', '#axis-controls'].map(selector => app.$(selector).getBoundingClientRect())
      .reduce((sum, box) => sum + box.width * box.height, 0);
    assert(covered < canvas.width * canvas.height * 0.1, `the two pills cover little of the map (${Math.round(covered)} px²)`);
    // Opening one is the user's choice from then on.
    app.$('#legend .legend-expand').click();
    await app.settle();
    assertEqual(app.get('legendOpen'), true);
    assertEqual((app.savedState() || {}).legendOpen, true, 'and it is saved');
    app.assertHealthy('on a phone');
  });
  await withApp({ width: 390, height: 780, keepStorage: true }, async (app) => {
    assertEqual(app.get('legendOpen'), true, 'a Color guide the user opened stays open on the next visit');
    assertEqual(app.get('axisControlsOpen'), false);
    app.assertHealthy('on a phone, second visit');
  });
});

test('started in the table view, the Axes panel stays off the table', async () => {
  await withApp({ state: { view: 'table' } }, async (app) => {
    assertEqual(app.get('view'), 'table');
    assertEqual(app.$('#table-container').hidden, false, 'the table is showing');
    assertEqual(app.$('#axis-controls').hidden, true, 'the Axes panel is hidden');
    assertEqual(app.$('#view-3d-controls').hidden, true, 'like the camera controls');
    app.set({ view: '3d' });
    await app.settle(200);
    assertEqual(app.$('#axis-controls').hidden, false, 'it shows with the 3D view');
    app.set({ view: 'table' });
    await app.settle(200);
    assertEqual(app.$('#axis-controls').hidden, true);
    app.assertHealthy('after switching views');
  });
});

test('a saved unit without saved axes boots with that unit\'s axes', async () => {
  await withApp({ state: { nutrientUnit: 'serving' } }, async (app) => {
    assertEqual(app.get('nutrientUnit'), 'serving');
    const ranges = app.get('normalized').ranges;
    const axes = app.get('axes');
    assertEqual(axes, app.get('axesServing'), 'state.axes is the per-serving list');
    assertEqual(axes.map(axis => axis.constraint),
      axes.map(axis => defaultConstraintForServing(axis.nutrient, ranges)), 'with the per-serving windows');
    assertEqual(app.get('axes100g').map(axis => axis.constraint),
      app.get('axes100g').map(axis => defaultConstraintFor(axis.nutrient, ranges)), 'the per-100 g list keeps its own');
    // Flipping the unit swaps the lists, as it does after any other start.
    app.click('#unit-toggle-slot [data-unit="100g"]');
    await app.settle(200);
    assertEqual(app.get('axes'), app.get('axes100g'));
    app.assertHealthy('after flipping the unit');
  });
});

/* ---- A slider nobody moved ---------------------------------------------------- */

const thresholdChips = (app) => app.$$('#active-filters .active-filter-chip')
  .filter(li => li.dataset.kind === 'threshold')
  .map(li => li.querySelector('.active-filter-chip-label').textContent.trim());

function hashPayload(app) {
  const raw = app.win.location.hash.replace(/^#/, '');
  return raw ? JSON.parse(decodeURIComponent(raw)) : null;
}

test('a slider stretched by a large meal of the user\'s own is not a filter: no hidden item, no link entry, no chip', async () => {
  await withApp({}, async (app) => {
    app.click('#unit-toggle-slot [data-unit="serving"]');
    await app.settle();
    const before = JSON.parse(JSON.stringify(app.get('thresholdsServing')));
    assertEqual(hashPayload(app), null, 'a clean address to start with');

    // One serving of this meal has half as many calories again as the top of
    // the calorie slider, so the slider stretches and its threshold follows.
    const dense = app.fm.getIngredients().reduce((a, b) => ((b.calories || 0) > (a.calories || 0) ? b : a));
    const grams = Math.ceil((before.calories.max * 1.5) / dense.calories * 100);
    app.set({
      userMeals: [{ id: 'meal-m1-wiring-large', name: 'M1 wiring large meal', tags: [], servings: 1, ingredients: [{ ingredientId: dense.id, grams }] }],
    });
    await app.settle(700);
    const stretched = app.get('thresholdsServing');
    assert(stretched.calories.max > before.calories.max,
      `the untouched calorie threshold follows the stretched slider (${before.calories.max} → ${stretched.calories.max})`);
    assertEqual(app.hiddenIds().size, 0, 'nothing is hidden');
    assertEqual(hashPayload(app), null, 'the address stays clean');
    assertEqual(thresholdChips(app), [], 'and there is no chip');

    // A handle the user did move is a filter, on its side only.
    const perServing = (item) => (item.calories || 0) * scaleForItem(item, 'serving');
    const sorted = app.dataset().map(perServing).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    app.set({ thresholdsServing: { ...stretched, calories: { min: median + 1e-3, max: stretched.calories.max } } });
    await app.settle(700);
    const raised = app.get('thresholdsServing').calories;
    assert(raised.min > before.calories.min && raised.max > before.calories.max, 'minimum raised, maximum still stretched');
    const expectedHidden = app.dataset().filter(item => perServing(item) < raised.min - 1e-9).map(item => item.id).sort();
    assert(expectedHidden.length > 0 && expectedHidden.length < app.dataset().length, 'the raised minimum hides some ingredients');
    assertEqual([...app.hiddenIds()].sort(), expectedHidden, 'exactly the items under the raised minimum');
    const payload = hashPayload(app);
    assert(payload && payload.ts && payload.ts.calories, 'the link carries the calorie range');
    assertEqual(payload.ts.calories, [raised.min, raised.max], 'as it stands, both ends');
    assertEqual(Object.keys(payload.ts), ['calories'], 'and only that one');
    assertEqual(Object.keys(payload.t || {}), [], 'the per-100 g set has nothing to say');
    const chips = thresholdChips(app);
    assertEqual(chips.length, 1);
    assert(chips[0].includes('≥') && !chips[0].includes('≤'), `the chip names the moved handle: ${chips[0]}`);

    // Back to the default minimum: no filter again, with the maximum still stretched.
    app.set({ thresholdsServing: { ...stretched } });
    await app.settle(700);
    assertEqual(app.hiddenIds().size, 0);
    assertEqual(hashPayload(app), null);
    assertEqual(thresholdChips(app), []);
    app.assertHealthy('after moving a stretched slider');
  });
});

test('the resting place of a handle nobody moved is not a ceiling', async () => {
  await withApp({ state: { viewLevel: 'meal', nutrientUnit: 'serving' } }, async (app) => {
    const defaults = JSON.parse(JSON.stringify(app.get('thresholdsServing')));
    const perServing = (item) => (item.calories || 0) * scaleForItem(item, 'serving');

    // A meal of the user's own with more calories in a serving than the
    // calorie slider's default maximum.
    const dense = app.fm.getIngredients().reduce((a, b) => ((b.calories || 0) > (a.calories || 0) ? b : a));
    const grams = Math.ceil((defaults.calories.max * 1.5) / dense.calories * 100);
    app.set({
      userMeals: [{ id: 'meal-m1-wiring-over', name: 'M1 wiring over-the-top meal', tags: [], servings: 1, ingredients: [{ ingredientId: dense.id, grams }] }],
    });
    await app.settle(400);
    const big = app.dataset().find(meal => meal.id === 'meal-m1-wiring-over');
    assert(big && perServing(big) > defaults.calories.max, 'the meal lies beyond the default maximum');
    assertEqual(app.hiddenIds().size, 0, 'and nothing is hidden while no slider has been moved');

    /* The minimum raised a little; the maximum where an untouched slider
     * rests, which on the stretched track is short of its end. Only the
     * minimum is a limit, so the large meal stays. */
    const values = app.dataset().map(perServing).sort((a, b) => a - b);
    const min = values[Math.floor(values.length / 4)] + 1e-3;
    app.set({ thresholdsServing: { ...app.get('thresholdsServing'), calories: { min, max: defaults.calories.max } } });
    await app.settle(400);
    const inForce = app.get('thresholdsServing').calories;
    assertClose(inForce.max, defaults.calories.max, 1e-6, 'the maximum is at its default');
    const visible = app.visibleIds();
    assert(visible.includes(big.id), 'the meal above the untouched maximum is still shown');
    const expected = app.dataset().filter(meal => perServing(meal) >= inForce.min - 1e-9).map(meal => meal.id).sort();
    assert(expected.length < app.dataset().length, 'the raised minimum hides some meals');
    assertEqual(visible.slice().sort(), expected, 'exactly the meals at or above the raised minimum');
    const chips = thresholdChips(app);
    assert(chips.length === 1 && chips[0].includes('≥') && !chips[0].includes('≤'), `the chip says the same: ${chips.join(', ')}`);

    // The same holds for any shipped meal that exceeds a slider's default.
    app.set({ thresholdsServing: defaults, userMeals: [], mealSources: ALL_ON });
    await waitFor(() => plottedOf(app, 'corpus').length > 0, { timeout: 60000, label: 'corpus patterns to be plotted' });
    const valueOf = (item, nutrient) => (item[nutrient] || 0) * scaleForItem(item, 'serving');
    const nutrient = NUTRIENT_FIELDS.find(n => app.dataset().some(item => valueOf(item, n) > defaults[n].max + 1e-6));
    if (nutrient) {
      const sorted = app.dataset().map(item => valueOf(item, nutrient)).sort((a, b) => a - b);
      const raised = Math.max(sorted[Math.floor(sorted.length / 2)], defaults[nutrient].min + 1e-3);
      app.set({ thresholdsServing: { ...defaults, [nutrient]: { min: raised, max: defaults[nutrient].max } } });
      await app.settle(400);
      const shown = new Set(app.visibleIds());
      const above = app.dataset().filter(item => valueOf(item, nutrient) > defaults[nutrient].max + 1e-6);
      assert(above.every(item => shown.has(item.id)), `meals above the default ${nutrient} maximum stay when only its minimum was raised`);
    }
    app.assertHealthy('after raising one minimum');
  });
});

/* ---- Debug handle ---------------------------------------------------------------- */

test('projectItem gives the screen position three.js draws the dot at', async () => {
  await withApp({}, async (app) => {
    await app.settle(800);   // the dots fade in
    const three = await app.win.eval("import('three')");
    const canvas = app.fm.renderer.domElement;
    assert(canvas === app.$('#canvas-container canvas'), 'the handle exposes the renderer of the canvas on the page');
    const rect = canvas.getBoundingClientRect();
    const points = app.fm.points();
    let compared = 0;
    for (const item of app.dataset().slice(0, 60)) {
      const got = app.fm.projectItem(item.id);
      const index = points.getIndexById(item.id);
      const ndc = points.getInstancePosition(index, new three.Vector3()).project(app.fm.camera);
      const expected = { x: rect.left + (ndc.x + 1) / 2 * rect.width, y: rect.top + (1 - (ndc.y + 1) / 2) * rect.height };
      if (!got) {
        assert(ndc.z < -1 || ndc.z > 1, `${item.id}: null only for a point the camera cannot show`);
        continue;
      }
      assertClose(got.x, expected.x, 0.01, `${item.id} x`);
      assertClose(got.y, expected.y, 0.01, `${item.id} y`);
      assertEqual(got.drawn, points.isInstanceVisible(index), `${item.id} drawn`);
      compared += 1;
    }
    assert(compared > 0, 'some dots were compared');
    assertEqual(app.fm.projectItem('no-such-item'), null);

    // A filtered-out dot is still located, and reported as not drawn.
    const id = app.dataset()[0].id;
    app.set({ ingredientFilter: { excludedIds: [id] } });
    await app.settle(900);
    const hidden = app.fm.projectItem(id);
    if (hidden) assertEqual(hidden.drawn, false, 'a hidden dot is not drawn');
    app.assertHealthy('after projecting');
  });
});

/* ---- Header -------------------------------------------------------------------- */

// A window of 1150 px or less gets the phone layout, with the side panels as overlays.
const LAPTOP_SIZES = [[1440, 900], [1280, 800], [1180, 820]];

function isShown(app, el) {
  const style = app.win.getComputedStyle(el);
  return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
}

const describeBox = (box) => `${Math.round(box.left)}–${Math.round(box.right)} × ${Math.round(box.top)}–${Math.round(box.bottom)}`;
const boxesOverlap = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

/* Every control of the header is inside the header's box (so not on a side
 * panel), shows all of itself, and has nothing else lying on it. */
function assertHeaderFits(app, context) {
  const header = app.$('.app-header');
  const headerBox = header.getBoundingClientRect();
  const leftPanel = app.$('#rail-left').getBoundingClientRect();
  const rightPanel = app.$('#rail-right').getBoundingClientRect();
  const centre = Array.from(app.$('.app-header-center').children).filter(el => isShown(app, el));
  assertEqual(centre.map(el => el.id).sort(),
    ['keto-view-slot', 'search-slot', 'unit-toggle-slot', 'view-level', 'view-toggle'], `${context}: the centre controls on screen`);
  const actions = Array.from(app.$('.app-header-actions').children).filter(el => isShown(app, el));
  const clusters = [...centre, ...actions];

  for (const el of clusters) {
    const box = el.getBoundingClientRect();
    const inside = box.left >= headerBox.left - 0.5 && box.right <= headerBox.right + 0.5
      && box.top >= headerBox.top - 0.5 && box.bottom <= headerBox.bottom + 0.5;
    assert(inside, `${context}: #${el.id} (${describeBox(box)}) lies inside the header (${describeBox(headerBox)})`);
    assert(box.left >= leftPanel.right - 0.5 && box.right <= rightPanel.left + 0.5,
      `${context}: #${el.id} (${describeBox(box)}) keeps off the side panels`);
    assert(el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1,
      `${context}: #${el.id} shows all of its content (${el.scrollWidth} in ${el.clientWidth} px)`);
  }
  for (let i = 0; i < clusters.length; i++) {
    for (let j = i + 1; j < clusters.length; j++) {
      assert(!boxesOverlap(clusters[i].getBoundingClientRect(), clusters[j].getBoundingClientRect()),
        `${context}: #${clusters[i].id} and #${clusters[j].id} do not overlap`);
    }
  }
  // Control by control: what a click at its middle would land on is the control itself.
  for (const control of header.querySelectorAll('button, input')) {
    if (!isShown(app, control)) continue;
    const box = control.getBoundingClientRect();
    const hit = app.doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    const name = (control.textContent || '').trim() || control.getAttribute('aria-label') || control.className;
    assert(hit === control || control.contains(hit), `${context}: nothing lies on top of "${name}"`);
  }
  const search = app.$('#search-slot .search-input').getBoundingClientRect();
  assert(search.width >= 100, `${context}: the search box keeps a usable width (${Math.round(search.width)} px)`);
  return headerBox;
}

test('the header fits between two open side panels at laptop sizes', async () => {
  for (const [width, height] of LAPTOP_SIZES) {
    await withApp({ width, height }, async (app) => {
      const size = `${width}×${height}`;
      const main = app.$('.app-main');
      assertEqual([main.dataset.leftOpen, main.dataset.rightOpen], ['true', 'true'], `${size}: both side panels are open`);
      assert(app.$('#keto-view-slot [data-action="keto-view-toggle"]'), `${size}: the Keto view control is mounted`);
      const heights = new Set();
      for (const level of ['individual', 'category', 'meal']) {
        app.set({ viewLevel: level, view: '3d' });
        await app.settle(150);
        heights.add(Math.round(assertHeaderFits(app, `${size}, ${level}, 3D`).height));

        // The table starts below the header however many rows it takes.
        app.set({ view: 'table' });
        await app.settle(250);
        const headerBox = assertHeaderFits(app, `${size}, ${level}, table`);
        const toolbar = app.$('#table-container .table-toolbar').getBoundingClientRect();
        assert(toolbar.top >= headerBox.bottom - 0.5,
          `${size}, ${level}: the table toolbar (top ${Math.round(toolbar.top)}) starts below the header (bottom ${Math.round(headerBox.bottom)})`);
      }
      assertEqual(heights.size, 1, `${size}: the header keeps one height across the view levels (${[...heights].join(', ')} px)`);

      // With the Keto view on (its button changes look, and the unit with it).
      app.set({ viewLevel: 'individual', view: '3d' });
      app.click('#keto-view-slot [data-action="keto-view-toggle"]');
      await app.settle(300);
      assertEqual(app.get('ketoView'), true);
      assertHeaderFits(app, `${size}, Keto view on`);
      app.assertHealthy(`at ${size}`);
    });
  }
});

test('the phone header is still one strip that scrolls sideways', async () => {
  await withApp({ width: 375, height: 700 }, async (app) => {
    const header = app.$('.app-header');
    const centre = app.$('.app-header-center');
    assertEqual(app.win.getComputedStyle(centre).display, 'flex', 'the centre cluster is a cluster of its own on a phone');
    const tops = Array.from(centre.children).filter(el => isShown(app, el)).map(el => {
      const box = el.getBoundingClientRect();
      return box.top + box.height / 2;
    });
    assert(tops.length >= 5, 'its controls are on screen');
    assert(Math.max(...tops) - Math.min(...tops) < 6, 'in a single row');
    assert(header.scrollWidth > header.clientWidth, 'and the strip scrolls sideways to reach them');
    const tokenHeight = parseFloat(app.win.getComputedStyle(app.doc.documentElement).getPropertyValue('--header-height'));
    assert(header.getBoundingClientRect().height <= tokenHeight + 1, 'the header is one row high');
    const search = app.$('#search-slot .search-input').getBoundingClientRect();
    assert(search.width >= 199, `the search box keeps its phone width (${Math.round(search.width)} px)`);
    app.assertHealthy('on a phone');
  });
});

/* ---- A saved filter that outlived its food ------------------------------------- */

test('an unchecked id of a food that has left the data filters nothing at any level', async () => {
  const gone = 'm1-wiring-food-that-left-the-data';
  await withApp({
    state: {
      viewLevel: 'category', categoryGroupBy: 'category',
      ingredientFilter: { excludedIds: [gone] }, ingredientFilterMatch: 'all', ingredientFilterScope: 'all',
    },
  }, async (app) => {
    assertEqual(app.get('ingredientFilter').excludedIds, [gone], 'the saved filter is loaded as it was');
    assertEqual([app.get('ingredientFilterMatch'), app.get('ingredientFilterScope')], ['all', 'all']);
    const reading = app.$('#section-ingredient .ingredient-filter-reading');
    const claims = () => (reading.hidden ? '' : reading.textContent.trim());

    assertEqual(app.hiddenIds().size, 0, 'Categories: nothing is hidden');
    assertEqual(claims(), '', 'and the panel does not say a switch is acting');
    for (const level of ['meal', 'individual']) {
      app.set({ viewLevel: level });
      await app.settle(200);
      assertEqual(app.hiddenIds().size, 0, `${level}: nothing is hidden`);
    }

    /* Foods that do exist still switch the conditions on at Categories
     * level, once most of them are unchecked (with a few unchecked the tree
     * reads "not these" and the switches wait). */
    const ingredients = app.fm.getIngredients();
    const food = ingredients[0];
    app.set({ viewLevel: 'category', ingredientFilter: { excludedIds: [gone, food.id] } });
    await app.settle(200);
    assert(/most foods are unchecked/i.test(claims()), `one real food unchecked: ${claims()}`);
    app.set({ ingredientFilter: { excludedIds: [gone, ...ingredients.filter(f => f.id !== food.id).map(f => f.id)] } });
    await app.settle(200);
    assert(app.hiddenIds().size > 0, 'with most real foods unchecked, AND takes effect');
    assert(/AND keeps only a dot/i.test(claims()), `and the panel says so: ${claims()}`);
    app.assertHealthy('with a stale id in the ingredient filter');
  });
});

/* ---- The extract note ----------------------------------------------------------- */

test('the note on a meal with a flavouring extract names the alcohol-free stand-in', async () => {
  const rules = await import('../../src/core/meal-rules.js');
  await withApp({ state: { viewLevel: 'meal', restrictions: ['halal'] } }, async (app) => {
    const byId = new Map(app.fm.getIngredients().map(item => [item.id, item]));
    const pair = Object.entries(rules.ALCOHOL_FREE_STAND_INS).find(([extract, standIn]) => byId.has(extract) && byId.has(standIn));
    if (!pair) return;   // the data has no extract with a stand-in: the note names nothing
    const [extract, standIn] = pair.map(id => byId.get(id));
    const plain = app.fm.getIngredients().find(item => item.category && (item.contains || []).length === 0 && item.serving_grams > 0);
    const meal = {
      id: 'meal-m1-wiring-extract', name: 'M1 wiring extract meal',
      ingredient_categories: [plain.category], example_ingredients: [plain.id, extract.id], ingredients: [],
    };
    app.set({ userMeals: [meal] });
    await app.settle(300);
    assert(app.visibleIds().includes(meal.id), 'the meal is shown: an extract alone does not hide it under Halal');
    app.set({ selectedIngredientId: meal.id });
    const note = await waitFor(() => app.$('#rail-right .detail-soft-note'), { timeout: 5000, label: 'the extract note' });
    const said = note.textContent.replace(/\s+/g, ' ').trim();
    assert(said.includes(extract.name), `the note names the extract: ${said}`);
    assert(said.includes(standIn.name), `and the alcohol-free stand-in: ${said}`);

    // With no restriction on there is nothing to advise.
    app.set({ restrictions: [] });
    await app.settle(300);
    assertEqual(app.$('#rail-right .detail-soft-note'), null, 'no note without a restriction');
    app.assertHealthy('after showing the extract note');
  });
});

/* ---- Tapping an axis name ------------------------------------------------------- */

test('a finger tap on an axis name opens the axis picker even when the finger slides a little', async () => {
  await withApp({}, async (app) => {
    await app.settle(600);
    const three = await app.win.eval("import('three')");
    const canvas = app.fm.renderer.domElement;
    const picker = () => app.$('.axis-picker');
    const isOpen = () => !!picker() && !picker().hidden;
    const closePicker = () => app.doc.dispatchEvent(new app.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    // The camera must hold still while the tap is judged, or the slide would
    // orbit it and carry the label out from under the pointer.
    app.fm.controls.enabled = false;

    /* Where an axis-name label is drawn by a camera in a given pose. The
     * real camera is never asked directly: projecting with it would need its
     * matrices brought up to date, which is the very thing under test. */
    const labelAt = (sprite, pose = app.fm.camera) => {
      const camera = pose.clone();
      camera.updateMatrixWorld(true);
      const ndc = sprite.getWorldPosition(new three.Vector3()).project(camera);
      const rect = canvas.getBoundingClientRect();
      return { x: rect.left + (ndc.x + 1) / 2 * rect.width, y: rect.top + (1 - (ndc.y + 1) / 2) * rect.height };
    };
    const fire = (type, x, y, pointerType, buttons) => canvas.dispatchEvent(new app.win.PointerEvent(type, {
      clientX: x, clientY: y, pointerType, pointerId: 1, isPrimary: true, button: 0, buttons, bubbles: true, cancelable: true,
    }));
    const tap = (at, slide, pointerType) => {
      fire('pointerdown', at.x, at.y, pointerType, 1);
      if (slide) fire('pointermove', at.x + slide, at.y, pointerType, 1);
      fire('pointerup', at.x + slide, at.y, pointerType, 0);
    };

    const sprite = app.fm.axes.axisNameSprites.find(s => s.visible !== false);
    assert(sprite, 'there is an axis name in the scene');
    const at = labelAt(sprite);

    tap(at, 0, 'mouse');
    assert(isOpen(), 'a plain click on the axis name opens the picker');
    closePicker();
    assert(!isOpen(), 'Escape closes it');

    tap(at, 7, 'mouse');
    assert(!isOpen(), 'a mouse press that travels 7 px is a drag');

    tap(at, 7, 'touch');
    assert(isOpen(), 'a finger that slides 7 px during a tap still opens the picker');
    closePicker();
    tap(at, 7, 'pen');
    assert(isOpen(), 'and so does a pen');
    closePicker();

    tap(at, 14, 'touch');
    assert(!isOpen(), 'a finger that travels 14 px is a drag');

    /* The camera turns between the press and the release and no frame is
     * drawn in between, which is how OrbitControls leaves it inside its own
     * pointer handler: position and rotation set, matrices still those of
     * the last frame. The pick on release has to aim from the new pose. */
    const camera = app.fm.camera;
    const target = app.fm.controls.target;
    const turned = camera.clone();
    turned.position.set(camera.position.x - 1.4, camera.position.y + 0.7, camera.position.z + 0.9);
    turned.lookAt(target);
    const moved = labelAt(sprite, turned);
    assert(Math.hypot(moved.x - at.x, moved.y - at.y) > 30, 'the label is somewhere else on screen after the turn');
    fire('pointerdown', moved.x, moved.y, 'mouse', 1);
    camera.position.copy(turned.position);
    camera.lookAt(target);
    fire('pointerup', moved.x, moved.y, 'mouse', 0);
    assert(isOpen(), 'a release where the label is now opens the picker');
    closePicker();
    app.fm.controls.enabled = true;
    app.assertHealthy('after tapping axis names');
  });
});

/* ---- Data files that fail while the app starts --------------------------------- *
 *
 * The real page with the real app, except that chosen data requests are made
 * to fail before any of the app's code runs. The page is loaded from its own
 * source through srcdoc so that a small script can be put ahead of everything
 * else in <head>; a <base> keeps its relative addresses pointing at the
 * server. */

/* Runs inside the page. `faults` maps a part of a URL to what a fetch of it
 * does: 'reject' (the network fails), 'cut-short' (a 200 with half a JSON
 * document), 'wrong-shape' (valid JSON that is not what the file should
 * hold), a number (that HTTP status), or { uncaught, delay }: the request is
 * answered properly after `delay` ms, and an error with the message
 * `uncaught` is thrown from a timer while it is still on its way. */
function installFetchFaults(faults) {
  var realFetch = window.fetch;
  window.fetch = function (input) {
    var url = String(input && input.url ? input.url : input);
    for (var part in faults) {
      if (url.indexOf(part) === -1) continue;
      var kind = faults[part];
      if (kind && typeof kind === 'object') {
        var self = this;
        var args = arguments;
        setTimeout(function () { throw new Error(kind.uncaught); }, 0);
        return new Promise(function (resolve) { setTimeout(resolve, kind.delay); })
          .then(function () { return realFetch.apply(self, args); });
      }
      if (kind === 'reject') return Promise.reject(new TypeError('Failed to fetch'));
      if (kind === 'cut-short') return Promise.resolve(new Response('{ "cut": ', { status: 200 }));
      if (kind === 'wrong-shape') return Promise.resolve(new Response('"not what this file holds"', { status: 200 }));
      return Promise.resolve(new Response('', { status: kind }));
    }
    return realFetch.apply(this, arguments);
  };
}

async function withFaultyData({ faults, state = null }, body) {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key && key.startsWith('foodMap.')) localStorage.removeItem(key);
  }
  localStorage.setItem('foodMap.tutorialSeen', '1');
  if (state) localStorage.setItem('foodMap.state.v1', JSON.stringify({ version: 1, ...state }));

  const response = await fetch('/index.html', { cache: 'no-store' });
  assert(response.ok, `index.html: HTTP ${response.status}`);
  const source = await response.text();
  assert(source.includes('<head>'), 'index.html has a <head> to put the fault script in');
  const closeTag = '</' + 'script>';
  const html = source.replace('<head>', () => `<head><base href="${location.origin}/">`
    + `<script>(${installFetchFaults.toString()})(${JSON.stringify(faults)});${closeTag}`);

  const frame = document.createElement('iframe');
  frame.style.cssText = 'width:1280px;height:800px;border:0;display:block;';
  frame.srcdoc = html;
  document.body.appendChild(frame);
  try {
    const outcome = await waitFor(() => {
      const win = frame.contentWindow;
      const doc = frame.contentDocument;
      if (!win || !doc || !doc.getElementById('boot-overlay')) return false;
      if (doc.querySelector('#boot-overlay.has-error')) return 'boot-error';
      return win.__foodMapBooted && win.__foodMap ? 'booted' : false;
    }, { timeout: 60000, label: 'the page with failing data files to boot or to report a boot error' });
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    const page = {
      outcome, win, doc,
      fm: win.__foodMap,
      get: (key) => win.__foodMapState.get(key),
      $: (selector) => doc.querySelector(selector),
      notice: () => {
        const el = doc.getElementById('runtime-notice');
        return el && !el.hidden ? el.textContent.replace(/\s+/g, ' ') : '';
      },
      bootErrorText: () => (doc.getElementById('boot-error-stack') || {}).textContent || '',
    };
    return await body(page);
  } finally {
    frame.remove();
  }
}

test('a missing optional data file is not an error; an unreadable one is reported and the app still starts', async () => {
  // Not there at all: the app runs without it and has nothing to say.
  await withFaultyData({ faults: { 'cookbook-meals.json': 404, 'micronutrients.json': 404 } }, async (page) => {
    assertEqual(page.outcome, 'booted', page.bootErrorText());
    assertEqual(page.notice(), '', 'no notice for files that are simply absent');
    assertEqual(page.fm.getSourceCounts().cookbook, 0);
    assert(page.fm.getSourceCounts().curated > 0, 'the hand-written meals are there');
    assert(page.fm.getIngredients().every(item => OPTIONAL_NUTRIENT_FIELDS.every(field => item[field] === undefined)),
      'no ingredient has a potassium or magnesium value');
    assert(!page.$('#boot-overlay').classList.contains('has-error'));
  });

  // There, but cut short, the wrong shape, or refused by the server.
  const broken = [
    [{ 'cookbook-meals.json': 'cut-short' }, /cookbook recipes could not be loaded/i],
    [{ 'cookbook-meals.json': 'wrong-shape' }, /cookbook recipes could not be loaded/i],
    [{ 'micronutrients.json': 500 }, /potassium and magnesium values could not be loaded/i],
    [{ 'micronutrients.json': 'reject' }, /potassium and magnesium values could not be loaded/i],
  ];
  for (const [faults, message] of broken) {
    const what = JSON.stringify(faults);
    await withFaultyData({ faults, state: { viewLevel: 'meal' } }, async (page) => {
      assertEqual(page.outcome, 'booted', `${what}: ${page.bootErrorText()}`);
      assert(message.test(page.notice()), `${what}: the notice says what is missing (${page.notice() || 'no notice'})`);
      assert(page.notice().includes(Object.keys(faults)[0]), `${what}: and its details name the file`);
      assert(!page.$('#boot-overlay').classList.contains('has-error'), `${what}: it is not a boot error`);
      assert(page.fm.getDataset().length > 0, `${what}: the Meals view still has the other meals`);
    });
  }
});

test('corpus files that fail at boot are reported and the rest of the Meals view comes up', async () => {
  const faults = { 'compositional-meals.json': 'reject', 'corpus-titled-meals.json': 503 };
  await withFaultyData({ faults, state: { viewLevel: 'meal', mealSources: ALL_ON } }, async (page) => {
    assertEqual(page.outcome, 'booted', page.bootErrorText());
    assert(/corpus meal patterns could not be loaded/i.test(page.notice()), `the notice: ${page.notice() || 'none'}`);
    for (const file of CORPUS_FILES) assert(page.notice().includes(file), `the notice names ${file}`);
    assertEqual(page.fm.getSourceCounts().corpus, 0);
    assert(page.fm.getDataset().length > 0 && page.fm.getDataset().every(meal => mealSourceKey(meal) !== 'corpus'),
      'the other sources are plotted');
    assertEqual(page.get('mealSources').corpus, true, 'the switch stays as the user left it');
  });
});

test('a required data file that fails is still a boot error, with the file named', async () => {
  await withFaultyData({ faults: { 'src/data/meals.json': 500 } }, async (page) => {
    assertEqual(page.outcome, 'boot-error');
    assert(page.bootErrorText().includes('src/data/meals.json'), `the error names the file: ${page.bootErrorText().slice(0, 200)}`);
    assert(page.win.__foodMapBooted !== true, 'the app does not claim to be up');
    assertEqual(page.notice(), '', 'a boot failure is shown on the overlay, not as a notice');
    assert(page.$('#boot-reload') && !page.$('#boot-actions').hidden, 'with the way out offered');
  });
});

test('an uncaught error while the app is still starting goes to the boot screen, not to a notice under it', async () => {
  const message = 'M1 wiring: error during boot';
  const faults = { 'src/data/ingredients.json': { uncaught: message, delay: 1500 } };
  await withFaultyData({ faults }, async (page) => {
    // Seen while the data is still on its way: the overlay holds the error.
    assertEqual(page.outcome, 'boot-error', 'the error is reported before boot has finished');
    assert(page.win.__foodMapBooted !== true, 'boot has not finished at that point');
    assert(page.bootErrorText().includes(message), `the overlay shows it: ${page.bootErrorText().slice(0, 200)}`);
    assertEqual(page.notice(), '', 'and it is not a notice hidden under the overlay');

    // The error did not stop the start. Once the app is up the overlay goes
    // and the error stays in view as a notice.
    await waitFor(() => page.win.__foodMapBooted === true && page.win.__foodMap, { timeout: 60000, label: 'boot to finish all the same' });
    await waitFor(() => page.$('#boot-overlay').hidden, { timeout: 5000, label: 'the overlay to go' });
    assert(page.notice().includes(message), `the error is kept as a notice: ${page.notice() || 'none'}`);
    assert(page.win.__foodMap.getDataset().length > 0, 'and the app is running');
  });
});
