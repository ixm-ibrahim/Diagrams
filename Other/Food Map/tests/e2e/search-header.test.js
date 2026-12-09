import { test, assert, assertEqual } from '../lib/harness.js';
import { openApp } from '../lib/app-driver.js';

/* Expected rows are worked out from the live data with this plain word test,
 * not with the matcher under test. */
function plainWords(text) {
  return String(text).normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
}
const hasWord = (text, ...forms) => plainWords(text).some(word => forms.includes(word));

/* A boot can fail for reasons that have nothing to do with the search: with
 * several suites running on one machine the test server now and then drops a
 * single stylesheet or module request, and the page then refuses to start.
 * Trying again tells that apart from an app that really does not boot. */
async function withApp(options, body) {
  let app = null;
  for (let attempt = 1; !app; attempt++) {
    try {
      app = await openApp({ timeout: 25000, ...options });
    } catch (err) {
      if (attempt === 3) throw err;
    }
  }
  try {
    return await body(app);
  } finally {
    app.close();
  }
}

const input = (app) => app.$('#search-slot .search-input');
const dropdown = (app) => app.$('.search-dropdown');
const rowEls = (app) => app.$$('.search-dropdown .search-row');
const rows = (app) => rowEls(app).map(el => ({
  el,
  name: el.querySelector('.search-name').textContent,
  sub: el.querySelector('.search-sub').textContent,
  active: el.classList.contains('is-active'),
}));
const activeIndex = (app) => rows(app).findIndex(row => row.active);

/* Type into the header search and wait for its debounced search to finish:
 * the spinner is up from the keystroke until the results are drawn. */
async function type(app, text) {
  const el = input(app);
  assert(el, 'the header has a search input');
  el.value = text;
  el.dispatchEvent(new app.win.Event('input', { bubbles: true }));
  if (!text.trim()) {
    await app.waitFor(() => dropdown(app).hidden, { label: 'the dropdown to close' });
    return;
  }
  await app.waitFor(() => !dropdown(app).hidden && app.$('.search-spinner').hidden,
    { label: `the results for "${text}"` });
}

function press(app, key) {
  input(app).dispatchEvent(new app.win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

function showAll(app) {
  const button = app.$('.search-dropdown .search-more[data-action="all"]');
  if (button) button.click();
}

const ingredient = (app, id) => {
  const hit = app.fm.getIngredients().find(item => item.id === id);
  assert(hit, `ingredient ${id} exists`);
  return hit;
};

test('header search: plurals, word order and exact names', async () => {
  await withApp({}, async (app) => {
    const egg = ingredient(app, 'egg-whole');
    await type(app, 'eggs');
    assert(rows(app).some(row => row.name === egg.name), `"eggs" lists ${egg.name}`);

    await type(app, 'whole egg');
    assert(rows(app).some(row => row.name === egg.name), `"whole egg" lists ${egg.name}`);
    if (plainWords(egg.name).sort().join(' ') === 'egg whole') {
      assertEqual(rows(app)[0].name, egg.name, 'and puts it first');
    }

    for (const [query, id] of [['almonds', 'almond'], ['tomatoes', 'tomato'], ['avocados', 'avocado']]) {
      await type(app, query);
      assertEqual(rows(app)[0].name, ingredient(app, id).name, `first row for "${query}"`);
    }

    await type(app, 'mushrooms');
    const mushrooms = app.dataset().filter(item => hasWord(item.name, 'mushroom', 'mushrooms')).map(item => item.name);
    assert(mushrooms.length > 0, 'the data has mushrooms');
    showAll(app);
    const listed = new Set(rows(app).map(row => row.name));
    assertEqual(mushrooms.filter(name => !listed.has(name)), [], '"mushrooms" misses');

    await type(app, 'zzzqqq');
    assertEqual(rows(app).length, 0);
    assert(app.$('.search-dropdown .search-empty'), 'a search with no match says so');
    app.assertHealthy('after searching');
  });
});

test('header search: "lard" lists Lard first and an alias match explains itself', async () => {
  await withApp({}, async (app) => {
    assert(app.dataset().some(item => item.name === 'Lard'), 'the data has Lard');
    await type(app, 'lard');
    const found = rows(app);
    assertEqual(found[0].name, 'Lard');
    const collard = found.findIndex(row => hasWord(row.name, 'collard'));
    if (collard !== -1) {
      const lastWithWord = found.map(row => hasWord(row.name, 'lard', 'lards')).lastIndexOf(true);
      assert(collard > lastWithWord, 'Collard greens comes after every name with the word "lard"');
    }

    const zucchini = ingredient(app, 'zucchini');
    assert((zucchini.aliases || []).some(alias => hasWord(alias, 'courgette')), 'Zucchini lists courgette as an alias');
    await type(app, 'courgette');
    const row = rows(app).find(r => r.name === zucchini.name);
    assert(row, `"courgette" lists ${zucchini.name}`);
    if (!hasWord(zucchini.name, 'courgette')) {
      assert(/^also: .*courgette/i.test(row.sub), `the row says which name matched, got "${row.sub}"`);
    }
    app.assertHealthy('after searching');
  });
});

test('header search: keyboard, selection and preview still work', async () => {
  await withApp({}, async (app) => {
    const idOf = (name) => app.dataset().find(item => item.name === name).id;

    await type(app, 'almond');
    assert(rows(app).length >= 2, 'several rows for "almond"');
    assertEqual(activeIndex(app), 0, 'the first row starts highlighted');
    press(app, 'ArrowDown');
    assertEqual(activeIndex(app), 1);
    press(app, 'ArrowUp');
    assertEqual(activeIndex(app), 0);
    press(app, 'ArrowUp');
    assertEqual(activeIndex(app), rows(app).length - 1, 'ArrowUp wraps to the last row');
    press(app, 'ArrowDown');
    press(app, 'ArrowDown');
    const chosen = rows(app)[1].name;
    press(app, 'Enter');
    assertEqual(app.get('selectedIngredientId'), idOf(chosen), 'Enter selects the highlighted row');
    assertEqual(input(app).value, '', 'the field is emptied');
    assert(dropdown(app).hidden, 'the dropdown closes');

    // Hovering a row previews it; leaving the dropdown ends the preview.
    await type(app, 'almond');
    const second = rows(app)[1];
    second.el.dispatchEvent(new app.win.PointerEvent('pointerover', { bubbles: true }));
    assertEqual(app.get('previewIngredientId'), idOf(second.name), 'hover previews the row');
    second.el.dispatchEvent(new app.win.PointerEvent('pointerout', { bubbles: true, relatedTarget: null }));
    assertEqual(app.get('previewIngredientId'), null, 'leaving ends the preview');

    // A click selects, and closing clears a preview that was left on.
    second.el.dispatchEvent(new app.win.PointerEvent('pointerover', { bubbles: true }));
    second.el.click();
    assertEqual(app.get('selectedIngredientId'), idOf(second.name), 'a click selects the row');
    assertEqual(app.get('previewIngredientId'), null, 'closing ends the preview');

    await type(app, 'tomato');
    press(app, 'Escape');
    assertEqual(input(app).value, '', 'Escape empties the field');
    assert(dropdown(app).hidden, 'and closes the dropdown');
    assert(app.$('#search-slot .search-clear').hidden, 'and hides the clear button');

    // The highlight stays in view when it moves past the rows that fit.
    await type(app, 'a');
    const count = rows(app).length;
    assert(count >= 12, `"a" lists many rows, got ${count}`);
    for (let i = 0; i < count - 1; i++) press(app, 'ArrowDown');
    assertEqual(activeIndex(app), count - 1);
    const box = dropdown(app).getBoundingClientRect();
    const last = rowEls(app)[count - 1].getBoundingClientRect();
    assert(last.top >= box.top - 1 && last.bottom <= box.bottom + 1, 'the highlighted row is scrolled into view');

    // Changing what is plotted drops results that belong to the old dataset.
    app.set({ viewLevel: 'category' });
    await app.settle();
    assertEqual(input(app).value, '', 'switching the view level empties the field');
    assert(dropdown(app).hidden, 'and closes the dropdown');
    const category = app.dataset()[0];
    await type(app, category.name);
    assertEqual(rows(app)[0].name, category.name, 'categories are searched at the Categories level');
    app.assertHealthy('after keyboard use');
  });
});

test('header search: "Show more" and "Show all" reveal the rest', async () => {
  await withApp({}, async (app) => {
    await type(app, 's');
    assertEqual(rows(app).length, 20, 'the dropdown opens with 20 rows');
    const more = app.$('.search-dropdown .search-more[data-action="more"]');
    assert(more, 'a broad search offers "Show more"');
    more.click();
    assertEqual(rows(app).length, 40, '"Show more" adds 20');
    const total = Number(/\((\d+) more/.exec(app.$('.search-dropdown .search-more[data-action="all"]').textContent)[1]) + 40;
    showAll(app);
    assertEqual(rows(app).length, total, '"Show all" lists every match');
    assert(!app.$('.search-dropdown .search-more'), 'and nothing is left to show');
    const names = rows(app).map(row => row.name);
    assertEqual(new Set(names).size, names.length, 'no ingredient is listed twice');
    app.assertHealthy('after expanding');
  });
});

test('header search: restricted ingredients are not offered', async () => {
  await withApp({}, async (app) => {
    app.set({ restrictions: ['egg_free'] });
    await app.settle();
    const hidden = app.hiddenIds();
    const hiddenEggs = app.dataset().filter(item => hidden.has(item.id) && hasWord(item.name, 'egg', 'eggs'));
    assert(hiddenEggs.length > 0, 'the egg restriction hides ingredients named with "egg"');
    await type(app, 'egg');
    showAll(app);
    const hiddenNames = new Set(app.dataset().filter(item => hidden.has(item.id)).map(item => item.name));
    assertEqual(rows(app).map(row => row.name).filter(name => hiddenNames.has(name)), [], 'restricted rows listed');
    app.assertHealthy('after searching with a restriction');
  });
});

/* Meal files can arrive after boot, so wait until the list stops growing. */
async function waitForMeals(app) {
  let size = -1;
  let since = performance.now();
  await app.waitFor(() => {
    const now = app.dataset().length;
    if (now !== size) {
      size = now;
      since = performance.now();
      return false;
    }
    return size > 0 && performance.now() - since > 1000;
  }, { timeout: 30000, interval: 200, label: 'the meal list to settle' });
}

test('header search at Meals level: name matches first, ingredient matches say what they use', async () => {
  // Every source switched on, so the search has the full list to rank.
  const mealSources = { curated: true, cookbook: true, mine: true, corpus: true };
  await withApp({ state: { viewLevel: 'meal', mealSources } }, async (app) => {
    assertEqual(app.get('viewLevel'), 'meal');
    await waitForMeals(app);

    const nameOfIngredient = new Map(app.fm.getIngredients().map(item => [item.id, item.name]));
    const hidden = app.hiddenIds();
    const meals = app.dataset().filter(meal => !hidden.has(meal.id));
    const usesWord = (meal, forms) => (meal.example_ingredients || [])
      .some(id => hasWord(nameOfIngredient.get(id) || '', ...forms));

    // A word that names some meals and is an ingredient of others.
    const probe = [['onion', 'onions'], ['egg', 'eggs'], ['chicken', 'chickens'], ['cheese', 'cheeses']]
      .find(forms => meals.some(meal => hasWord(meal.name, ...forms))
        && meals.some(meal => !hasWord(meal.name, ...forms) && usesWord(meal, forms)));
    assert(probe, 'the meal list has a word that is both in names and among ingredients');
    const [singular, plural] = probe;
    const byName = meals.filter(meal => hasWord(meal.name, singular, plural));

    // The plural is typed in full: unlike "egg", "eggs" is not also the
    // start of other words (eggplant), so the name matches are exactly the
    // meals named with the word.
    await type(app, plural);
    const first = rows(app);
    const lead = Math.min(first.length, byName.length);
    assertEqual(first.slice(0, lead).filter(row => !hasWord(row.name, singular, plural)).map(row => row.name), [],
      `rows listed ahead of the meals named with "${singular}"`);

    showAll(app);
    const all = rows(app);
    const firstByIngredient = all.findIndex(row => row.sub.startsWith('uses '));
    assert(firstByIngredient !== -1, 'meals found through an ingredient say which one');
    assert(hasWord(all[firstByIngredient].sub, singular, plural),
      `the hint names the ingredient, got "${all[firstByIngredient].sub}"`);
    const ahead = new Set(all.slice(0, firstByIngredient).map(row => row.name));
    assertEqual(byName.map(meal => meal.name).filter(name => !ahead.has(name)), [],
      `meals named with "${singular}" that are not listed ahead of the ingredient matches`);

    // The list is cut after ranking, and says so when it is.
    const notice = app.$('.search-dropdown .search-cap-notice');
    if (notice) {
      const [, listed, total] = /best (\d+) of (\d+)/.exec(notice.textContent) || [];
      assertEqual(all.length, Number(listed), 'the notice counts the rows listed');
      assert(Number(total) > Number(listed), 'and the matches there are in all');
    } else {
      assert(all.length <= 500, 'without a notice every match is listed');
    }
    assert(!app.$('.search-dropdown .search-corpus-hint'), 'with the corpus patterns on there is nothing to point to');
    app.assertHealthy('after searching meals');
  });
});

test('at Meals level, a search that finds little says the corpus patterns are switched off', async () => {
  await withApp({ state: { viewLevel: 'meal' } }, async (app) => {
    const hint = () => app.$('.search-dropdown .search-corpus-hint');
    await type(app, 'zzqx');
    assertEqual(rows(app).length, 0, 'nothing matches');
    assert(app.$('.search-dropdown .search-empty'), '"No matches." is shown');
    assert(hint(), 'with a line about the corpus patterns');
    assert(hint().textContent.includes('Corpus patterns (estimates)') && hint().textContent.includes('Meal sources'),
      `it says how to switch them on: ${hint().textContent}`);

    // A search with plenty of matches needs no pointer.
    const many = ['chicken', 'egg', 'cheese', 'rice'].find(word => app.dataset()
      .filter(meal => hasWord(meal.name, word)).length >= 5);
    assert(many, 'the meals have a common word');
    await type(app, many);
    assert(rows(app).length >= 5, `"${many}" finds several meals`);
    assert(!hint(), 'and no line about the corpus');

    // At another level the corpus has nothing to add.
    await type(app, '');
    app.set({ viewLevel: 'individual' });
    await app.settle(300);
    await type(app, 'zzqx');
    assert(!hint(), 'the Ingredients level gets no such line');
    app.assertHealthy('after searching with the corpus off');
  });
});

test('header search: a misspelling lists close spellings and says so; a real match does not', async () => {
  await withApp({}, async (app) => {
    const broccoli = app.dataset().find(food => food.name === 'Broccoli');
    assert(broccoli, 'the data has Broccoli');
    const notice = () => app.$('.search-dropdown .search-near-miss');
    await type(app, 'brocoli');
    assert(rows(app).some(row => row.name === 'Broccoli'), '"brocoli" lists Broccoli');
    assert(notice() && /No exact match/.test(notice().textContent) && /spelling/i.test(notice().textContent),
      'with a line saying these are close spellings');
    await type(app, 'broccoli');
    assert(rows(app).length > 0 && !notice(), 'a search that matches as typed has no such line');
    app.assertHealthy('after a misspelt search');
  });
});
