import { test, assert, assertEqual } from '../lib/harness.js';
import { openApp, waitFor, sleep } from '../lib/app-driver.js';
import { scaleForItem } from '../../src/core/unit.js';
import { mealCategoryNames, computeDiets } from '../../src/core/diet-compatibility.js';
import { mealIngredientIds, SOFT_RESTRICTED_INGREDIENT_IDS } from '../../src/core/meal-rules.js';
import { excludedTagsFor, isRestricted, DIETARY_RESTRICTIONS } from '../../src/core/restrictions.js';
import { ketoTier, resolveKetoSettings, RULE_FILTERS } from '../../src/core/keto.js';
import { NUTRIENT_TAG_RULES, DIETS } from '../../src/data/schema.js';

/* Expected values are worked out from the data the running app holds
 * (app.dataset(), app.fm.getIngredients()), never from fixed counts: the data
 * files and the default meal list change independently of these tests. */

const ALL_SOURCES = { curated: true, cookbook: true, mine: true, corpus: true };

/* Room for a slow boot on a machine that is busy with other test runs; a
 * boot that works takes a few seconds and none of this is waited out. */
const BOOT_TIMEOUT = 150000;
const SLOW = { timeout: 400000 };

const open = (options = {}) => openApp({ ...options, timeout: BOOT_TIMEOUT });

/* Meal files may arrive after boot (a source that is switched on can be
 * loaded on demand), so wait until the plotted set has held its size for the
 * better part of a second. */
async function settledDataset(app) {
  let last = -1;
  let stable = 0;
  const started = performance.now();
  while (stable < 6) {
    const size = app.dataset().length;
    stable = (size > 0 && size === last) ? stable + 1 : 0;
    last = size;
    if (performance.now() - started > 30000) throw new Error(`the dataset never settled (last size ${size})`);
    await sleep(150);
  }
  return app.dataset();
}

/* ---- One app per level, shared by the tests that only change filters -----
 *
 * Booting the Meals level with every source on takes several seconds, and
 * these tests differ only in the filters they set. They share one app per
 * level and put every slice they may have touched back before each test.
 * The tests about loading (links, reloads, saved state) come after, open
 * their own app, and close the shared ones first: an idle app in the same
 * page shares the saved-state storage with them. */

const RESET_KEYS = [
  'viewLevel', 'categoryGroupBy', 'view', 'nutrientUnit',
  'thresholds', 'thresholdsServing', 'thresholdMode',
  'restrictions', 'ruleFilters', 'ketoSettings',
  'ingredientFilter', 'ingredientFilterMatch', 'ingredientFilterScope',
  'categoryFilter', 'categoryFilterMatch', 'categoryFilterScope',
  'foodGroupFilter', 'foodGroupFilterMatch', 'foodGroupFilterScope',
  'tagFilter', 'tagFilterMatch', 'tagFilterScope',
  'dietFilter', 'cuisineFilter', 'dietCuisineFilterMatch', 'dietCuisineFilterScope',
  'legendHidden', 'colorScheme', 'mealSources', 'mealComposition',
  'userMeals', 'selectedIngredientId', 'mealDraft',
];

const shared = { meal: null, individual: null };

function isAlive(app) {
  try {
    return !!(app.frame.isConnected && app.frame.contentWindow && app.frame.contentWindow.__foodMapBooted);
  } catch {
    return false;
  }
}

async function sharedApp(level) {
  let entry = shared[level];
  if (entry && !isAlive(entry.app)) {
    try { entry.app.close(); } catch { /* already gone */ }
    entry = shared[level] = null;
  }
  if (!entry) {
    /* The other shared app saves its state a moment after each change, into
     * the storage the new app is about to read. Let that write land before
     * openApp wipes the storage, or the new app would boot with it. */
    if (Object.values(shared).some(Boolean)) await sleep(500);
    const app = await open({ state: level === 'meal' ? { viewLevel: 'meal', mealSources: ALL_SOURCES } : null });
    if (level === 'meal') await settledDataset(app);
    const pristine = {};
    for (const key of RESET_KEYS) pristine[key] = app.get(key);
    entry = shared[level] = { app, pristine };
    return app;
  }
  entry.app.errors.length = 0;
  // The unit goes back first so the app swaps the axes itself, as it does
  // when the user presses the unit toggle.
  entry.app.set({ nutrientUnit: entry.pristine.nutrientUnit });
  entry.app.set({ ...entry.pristine });
  await sleep(120);
  return entry.app;
}

function closeShared() {
  for (const level of Object.keys(shared)) {
    if (shared[level]) {
      try { shared[level].app.close(); } catch { /* already gone */ }
      shared[level] = null;
    }
  }
}

const withMeals = async (body) => {
  const app = await sharedApp('meal');
  return body(app, lookups(app));
};

const withIngredients = async (body) => {
  const app = await sharedApp('individual');
  return body(app, lookups(app));
};

/* Enough for the pass that updates the 3D view (a microtask) and for an
 * error thrown in it to reach the page's error handler. The hidden set
 * itself is computed on demand and needs no wait. */
const tick = () => sleep(80);

function lookups(app) {
  const ingredients = app.fm.getIngredients();
  const ingredientById = new Map(ingredients.map(f => [f.id, f]));
  return {
    ingredients,
    ingredientById,
    categoriesOf: (meal) => mealCategoryNames(meal, ingredientById),
    listedBy: (meal) => mealIngredientIds(null, meal).filter(id => ingredientById.has(id)),
    /* The lowest- or highest-net-carb food of a category: a way to name
     * "an egg" or "a sugar" without depending on an id. */
    lowestCarb: (category) => ingredients.filter(f => f.category === category)
      .sort((a, b) => a.net_carbs - b.net_carbs)[0],
    highestCarb: (category) => ingredients.filter(f => f.category === category)
      .sort((a, b) => b.net_carbs - a.net_carbs)[0],
  };
}

function assertSameIds(actual, expected, what) {
  const a = new Set(actual);
  const e = new Set(expected);
  const extra = [...a].filter(id => !e.has(id));
  const missing = [...e].filter(id => !a.has(id));
  if (extra.length || missing.length) {
    throw new Error(`${what}: expected ${e.size}, got ${a.size}; `
      + `${extra.length} unexpected (${extra.slice(0, 5).join(', ')}), `
      + `${missing.length} missing (${missing.slice(0, 5).join(', ')})`);
  }
}

const detailText = (app) => ((app.$('#rail-right') || {}).textContent || '');

/* ---- Meals level ---------------------------------------------------------- */

test('Meals: a per-serving protein minimum shows exactly the meals whose own value qualifies', async () => {
  await withMeals(async (app) => {
    const defaults = app.get('thresholdsServing');
    const min = 30;
    const max = defaults.protein.max;
    app.set({
      nutrientUnit: 'serving',
      thresholdsServing: { ...defaults, protein: { min, max } },
    });
    await tick();
    app.assertHealthy('after setting the protein minimum');

    // Only the minimum was moved; the maximum is where the slider rests and
    // is no ceiling.
    const perServing = (meal) => (meal.protein || 0) * scaleForItem(meal, 'serving');
    const expected = app.dataset()
      .filter(meal => perServing(meal) >= min - 1e-9)
      .map(meal => meal.id);
    assert(expected.length > 0, 'some meals reach 30 g protein per serving');
    assert(expected.length < app.dataset().length, 'and some do not');
    assertSameIds(app.visibleIds(), expected, 'meals shown for protein ≥ 30 g per serving');
  });
}, SLOW);

test('Meals: the breakfast tag shows only meals tagged breakfast', async () => {
  await withMeals(async (app) => {
    app.set({ tagFilter: ['breakfast'] });
    await tick();
    const expected = app.dataset().filter(meal => (meal.tags || []).includes('breakfast')).map(meal => meal.id);
    assert(expected.length > 0, 'some meals are tagged breakfast');
    assert(expected.length < app.dataset().length, 'most meals are not');
    assertSameIds(app.visibleIds(), expected, 'meals shown for the breakfast tag');
  });
}, SLOW);

test('Meals: a preparation tag follows the ingredients a meal lists', async () => {
  await withMeals(async (app, { ingredientById, listedBy }) => {
    app.set({ tagFilter: ['fermented'] });
    await tick();
    const expected = app.dataset().filter(meal =>
      (meal.tags || []).includes('fermented')
      || listedBy(meal).some(id => (ingredientById.get(id).tags || []).includes('fermented')))
      .map(meal => meal.id);
    assert(expected.length > 0 && expected.length < app.dataset().length, 'the tag splits the meals');
    assertSameIds(app.visibleIds(), expected, 'meals shown for the fermented tag');
  });
}, SLOW);

test('Meals: a nutrient tag follows the numbers of the meal itself', async () => {
  await withMeals(async (app) => {
    for (const tag of ['high-protein', 'low-cal']) {
      app.set({ tagFilter: [tag] });
      await tick();
      const expected = app.dataset().filter(meal => NUTRIENT_TAG_RULES[tag](meal)).map(meal => meal.id);
      assert(expected.length > 0 && expected.length < app.dataset().length, `${tag} splits the meals`);
      assertSameIds(app.visibleIds(), expected, `meals shown for the ${tag} tag`);
    }
    app.assertHealthy('after filtering meals by nutrient tags');
  });
}, SLOW);

test('Meals: excluding a category hides every meal that lists it', async () => {
  await withMeals(async (app, { categoriesOf, highestCarb }) => {
    // A meal the user built from grams must be caught too: its category comes
    // from its ingredient, not from a category list.
    const grain = highestCarb('Refined grains');
    assert(grain, 'the data has a refined grain');
    app.set({ userMeals: [{ id: 'user-m1-grain-bowl', name: 'M1 grain bowl', ingredients: [{ ingredientId: grain.id, grams: 250 }] }] });
    await tick();

    const dataset = app.dataset();
    const counts = new Map();
    for (const meal of dataset) for (const name of categoriesOf(meal)) counts.set(name, (counts.get(name) || 0) + 1);
    assert(counts.get('Refined grains') > 1, 'meals other than the user meal list Refined grains');
    assert(counts.get('Refined grains') < dataset.length, 'and some meals do not');

    app.set({ categoryFilter: { included: [], excluded: ['Refined grains'] } });
    await tick();
    app.assertHealthy('after excluding Refined grains');
    const expected = app.dataset().filter(meal => categoriesOf(meal).includes('Refined grains')).map(meal => meal.id);
    assertSameIds([...app.hiddenIds()], expected, 'meals hidden by excluding Refined grains');
    assert(app.hiddenIds().has('user-m1-grain-bowl'), 'the user-built grain bowl is hidden');
  });
}, SLOW);

test('Meals: requiring one category and excluding another applies both', async () => {
  await withMeals(async (app, { categoriesOf }) => {
    app.set({ categoryFilter: { included: ['Poultry'], excluded: ['Refined grains'] } });
    await tick();
    const expected = app.dataset().filter((meal) => {
      const names = categoriesOf(meal);
      return names.includes('Poultry') && !names.includes('Refined grains');
    }).map(meal => meal.id);
    assert(expected.length > 0, 'some poultry meals have no refined grain');
    assertSameIds(app.visibleIds(), expected, 'meals with Poultry and without Refined grains');
  });
}, SLOW);

test('Meals: a food-group exclusion judges a user-built meal by its own ingredients', async () => {
  await withMeals(async (app, { ingredients }) => {
    // A category whose foods sit in more than one food group ("Cream &
    // butter" holds dairy and rendered fats). Nothing to check without one.
    const groupsOf = new Map();
    for (const f of ingredients) {
      if (!groupsOf.has(f.category)) groupsOf.set(f.category, new Set());
      groupsOf.get(f.category).add(f.food_group);
    }
    const food = ingredients.find(f => groupsOf.get(f.category).size > 1);
    if (!food) return;
    const otherGroup = [...groupsOf.get(food.category)].find(group => group !== food.food_group);

    app.set({ userMeals: [{ id: 'user-m1-one-food', name: 'M1 one food', ingredients: [{ ingredientId: food.id, grams: 100 }] }] });
    app.set({ foodGroupFilter: { included: [], excluded: [otherGroup] } });
    await tick();
    assert(!app.hiddenIds().has('user-m1-one-food'),
      `a meal of ${food.name} (${food.food_group}) stays when ${otherGroup} is excluded, though ${food.category} also holds ${otherGroup}`);

    app.set({ foodGroupFilter: { included: [], excluded: [food.food_group] } });
    await tick();
    assert(app.hiddenIds().has('user-m1-one-food'), `and goes when ${food.food_group} is excluded`);
    app.assertHealthy('after excluding food groups at Meals level');
  });
}, SLOW);

test('Meals: unchecking one ingredient hides exactly the meals that list it', async () => {
  await withMeals(async (app, { listedBy }) => {
    const counts = new Map();
    for (const meal of app.dataset()) for (const id of listedBy(meal)) counts.set(id, (counts.get(id) || 0) + 1);
    const [id, count] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    assert(count > 1 && count < app.dataset().length, `${id} is listed by some meals, not all`);

    app.set({ ingredientFilter: { excludedIds: [id] } });
    await tick();
    const expected = app.dataset().filter(meal => listedBy(meal).includes(id)).map(meal => meal.id);
    assertSameIds([...app.hiddenIds()], expected, `meals hidden by unchecking ${id}`);
  });
}, SLOW);

test('Meals: with most of the tree unchecked, the checked foods are what a meal must use', async () => {
  await withMeals(async (app, { ingredients, listedBy }) => {
    const counts = new Map();
    for (const meal of app.dataset()) for (const id of listedBy(meal)) counts.set(id, (counts.get(id) || 0) + 1);
    const kept = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([id]) => id);
    const excludedIds = ingredients.map(f => f.id).filter(id => !kept.includes(id));

    app.set({ ingredientFilter: { excludedIds } });
    await tick();
    const usesOne = app.dataset().filter((meal) => {
      const listed = listedBy(meal);
      return listed.length === 0 || listed.some(id => kept.includes(id));
    }).map(meal => meal.id);
    assertSameIds(app.visibleIds(), usesOne, 'meals using at least one checked food');

    app.set({ ingredientFilterMatch: 'all' });
    await tick();
    const usesBoth = app.dataset().filter((meal) => {
      const listed = listedBy(meal);
      return listed.length === 0 || kept.every(id => listed.includes(id));
    }).map(meal => meal.id);
    assertSameIds(app.visibleIds(), usesBoth, 'meals using every checked food');
  });
}, SLOW);

test('Meals: Halal leaves no visible meal that lists pork, alcohol or gelatin, extracts aside', async () => {
  await withMeals(async (app, { ingredientById, listedBy }) => {
    const total = app.dataset().length;
    app.set({ restrictions: ['halal'] });
    await tick();
    app.assertHealthy('after switching Halal on');
    assertEqual(app.dataset().length, total, 'restricted meals are hidden, not dropped from the dataset');

    const excludedTags = excludedTagsFor(['halal']);
    const hidden = app.hiddenIds();
    assert(hidden.size > 0, 'Halal hides some meals');
    assert(hidden.size < total, 'and keeps some');

    let visibleWithExtract = 0;
    let anyWithExtract = 0;
    for (const meal of app.dataset()) {
      const listed = listedBy(meal);
      if (listed.some(id => SOFT_RESTRICTED_INGREDIENT_IDS.has(id))) anyWithExtract++;
      if (hidden.has(meal.id)) continue;
      const offenders = listed.filter(id => isRestricted(ingredientById.get(id), excludedTags)
        && !SOFT_RESTRICTED_INGREDIENT_IDS.has(id));
      assertEqual(offenders, [], `${meal.id} (${meal.name}) is shown but lists a restricted ingredient`);
      assert(!(meal.contains || []).some(tag => excludedTags.has(tag)),
        `${meal.id} (${meal.name}) is shown but is marked ${(meal.contains || []).join(', ')}`);
      if (listed.some(id => SOFT_RESTRICTED_INGREDIENT_IDS.has(id))) visibleWithExtract++;
    }
    if (anyWithExtract > 0) {
      assert(visibleWithExtract > 0, 'a meal whose only restricted ingredient is a flavouring extract stays visible');
    }
  });
}, SLOW);

test('Meals: Gluten-free hides the meals that list a gluten ingredient', async () => {
  await withMeals(async (app, { ingredientById, listedBy }) => {
    app.set({ restrictions: ['gluten_free'] });
    await tick();
    const excludedTags = excludedTagsFor(['gluten_free']);
    const hidden = app.hiddenIds();
    const listing = app.dataset().filter(meal =>
      listedBy(meal).some(id => isRestricted(ingredientById.get(id), excludedTags)));
    assert(listing.length > 0, 'some meals list a gluten ingredient');
    const leaked = listing.filter(meal => !hidden.has(meal.id)).map(meal => meal.id);
    assertEqual(leaked, [], 'meals that list a gluten ingredient and are still shown');
    assert(hidden.size < app.dataset().length, 'meals without gluten remain');
  });
}, SLOW);

test('Meals: a meal the user built qualifies for the Keto diet on its numbers', async () => {
  await withMeals(async (app, { ingredientById, lowestCarb, highestCarb }) => {
    const egg = lowestCarb('Eggs');
    const butter = lowestCarb('Cream & butter');
    const grain = highestCarb('Refined grains');
    assert(egg && butter && grain, 'the data has an egg, a butter and a refined grain');
    app.set({
      userMeals: [
        { id: 'user-m1-keto', name: 'M1 eggs in butter', ingredients: [{ ingredientId: egg.id, grams: 150 }, { ingredientId: butter.id, grams: 15 }] },
        { id: 'user-m1-carbs', name: 'M1 grain bowl', ingredients: [{ ingredientId: grain.id, grams: 300 }] },
      ],
    });
    app.set({ dietFilter: { included: ['keto'] } });
    await tick();
    app.assertHealthy('after selecting the Keto diet');

    const visible = new Set(app.visibleIds());
    assert(visible.has('user-m1-keto'), 'the low-carb user meal is shown under Keto');
    assert(!visible.has('user-m1-carbs'), 'the grain bowl is not');

    const ketoSettings = resolveKetoSettings(app.get('ketoSettings'));
    const expected = app.dataset()
      .filter(meal => computeDiets(meal, { ingredientById, ketoSettings }).includes('keto'))
      .map(meal => meal.id);
    assertSameIds([...visible], expected, 'meals shown under the Keto diet');

    // A looser per-meal limit lets more meals in, without a reload.
    app.set({ ketoSettings: { perMealNetCarbs: 25 } });
    await tick();
    const looser = resolveKetoSettings(app.get('ketoSettings'));
    const expectedLooser = app.dataset()
      .filter(meal => computeDiets(meal, { ingredientById, ketoSettings: looser }).includes('keto'))
      .map(meal => meal.id);
    assert(expectedLooser.length > expected.length, 'a 25 g limit admits more meals than the default');
    assertSameIds(app.visibleIds(), expectedLooser, 'meals shown under Keto with a 25 g per-meal limit');

    // A diet key the app does not know is not a filter.
    app.set({ ketoSettings: null, dietFilter: { included: ['no-such-diet'] } });
    await tick();
    assertEqual(app.hiddenIds().size, 0, 'an unknown diet key hides nothing');
  });
}, SLOW);

test('Meals: the rule filters keep exactly the meals each rule passes', async () => {
  await withMeals(async (app, { categoriesOf }) => {
    const settings = resolveKetoSettings(app.get('ketoSettings'));
    for (const key of ['keto', 'low-carb']) {
      app.set({ ruleFilters: [key] });
      await tick();
      const expected = app.dataset()
        .filter(meal => RULE_FILTERS[key].meal(meal, settings, categoriesOf(meal)))
        .map(meal => meal.id);
      assert(expected.length > 0 && expected.length < app.dataset().length, `the ${key} rule splits the meals`);
      assertSameIds(app.visibleIds(), expected, `meals shown under the ${key} rule`);
    }
    // A key that is not a rule is ignored rather than taking the pass down.
    app.set({ ruleFilters: ['constructor', 'no-such-rule'] });
    await tick();
    app.assertHealthy('with unknown rule keys');
    assertEqual(app.hiddenIds().size, 0, 'unknown rule keys hide nothing');
  });
}, SLOW);

test('Meals: several filters together hide exactly what each hides alone', async () => {
  await withMeals(async (app) => {
    // The restriction stays on throughout: it changes the numbers of the
    // estimated meals, which the threshold and the rule then read.
    app.set({ restrictions: ['halal'], nutrientUnit: 'serving' });
    await tick();
    const serving = app.get('thresholdsServing');
    const filters = {
      category: { categoryFilter: { included: [], excluded: ['Refined grains'] } },
      tag: { tagFilter: ['dinner'] },
      threshold: { thresholdsServing: { ...serving, protein: { min: 20, max: serving.protein.max } } },
      rule: { ruleFilters: ['low-carb'] },
      diet: { dietFilter: { included: [Object.keys(DIETS).find(key => key !== 'keto')] } },
    };
    const off = {
      categoryFilter: app.get('categoryFilter'), tagFilter: app.get('tagFilter'), thresholdsServing: serving,
      ruleFilters: app.get('ruleFilters'), dietFilter: app.get('dietFilter'),
    };

    const base = new Set(app.hiddenIds());
    assert(base.size > 0, 'the restriction alone hides some meals');
    const union = new Set(base);
    for (const [name, patch] of Object.entries(filters)) {
      app.set({ ...off, ...patch });
      const alone = app.hiddenIds();
      assert(alone.size > base.size, `the ${name} filter hides meals of its own`);
      for (const id of alone) union.add(id);
    }

    app.set(Object.assign({}, off, ...Object.values(filters)));
    await tick();
    app.assertHealthy('with five filters on');
    assertSameIds([...app.hiddenIds()], [...union], 'meals hidden by the five filters together');

    app.set(off);
    assertSameIds([...app.hiddenIds()], [...base], 'meals hidden once the five are off again');
  });
}, SLOW);

test('A hidden meal says which ingredient restricts it', async () => {
  await withMeals(async (app, { ingredientById, listedBy }) => {
    /* Halal while the data still has a meal it hides through a listed food
     * alone, otherwise the first restriction that does: the tag sweeps keep
     * marking such meals themselves, so no single restriction is safe to name. */
    let subject = null;
    for (const key of ['halal', ...DIETARY_RESTRICTIONS.map(r => r.key)]) {
      const excludedTags = excludedTagsFor([key]);
      const culprit = (meal) => listedBy(meal).find(id => isRestricted(ingredientById.get(id), excludedTags)
        && !SOFT_RESTRICTED_INGREDIENT_IDS.has(id));
      const meal = app.dataset().find(m => culprit(m) && !(m.contains || []).length);
      if (meal) {
        subject = { key, meal, name: ingredientById.get(culprit(meal)).name };
        break;
      }
    }
    assert(subject, 'a meal lists a restricted ingredient without being marked itself');
    const { key, meal, name } = subject;

    app.set({ selectedIngredientId: meal.id });
    app.set({ restrictions: [key] });
    await tick();
    assert(app.hiddenIds().has(meal.id), `${meal.name} is hidden under ${key}`);
    // The ingredient chips name it too; the reason line is the one that says "Lists".
    await app.waitFor(() => detailText(app).includes(`Lists ${name} (`),
      { label: `the detail panel to say that ${meal.name} lists ${name}` });
    app.assertHealthy('after selecting a restricted meal');
  });
}, SLOW);

test('A hidden meal says which rule, excluded category or unchecked ingredient hides it', async () => {
  await withMeals(async (app, { ingredientById, categoriesOf, listedBy }) => {
    const settings = resolveKetoSettings(app.get('ketoSettings'));
    const meal = app.dataset().find(m => !RULE_FILTERS.keto.meal(m, settings, categoriesOf(m))
      && categoriesOf(m).length > 0 && listedBy(m).length > 0);
    assert(meal, 'a meal fails the keto rule');
    app.set({ selectedIngredientId: meal.id });

    app.set({ ruleFilters: ['keto'] });
    await app.waitFor(() => detailText(app).includes(`Fails the ${RULE_FILTERS.keto.label} rule`),
      { label: 'the detail panel to name the rule filter' });

    const category = categoriesOf(meal)[0];
    app.set({ ruleFilters: [], categoryFilter: { included: [], excluded: [category] } });
    await app.waitFor(() => detailText(app).includes('Lists an excluded category') && detailText(app).includes(category),
      { label: `the detail panel to name the excluded category ${category}` });

    const listed = listedBy(meal)[0];
    app.set({ categoryFilter: { included: [], excluded: [] }, ingredientFilter: { excludedIds: [listed] } });
    await app.waitFor(() => detailText(app).includes(`Lists an unchecked ingredient: ${ingredientById.get(listed).name}`),
      { label: 'the detail panel to name the unchecked ingredient' });
    app.assertHealthy('after reading the reasons for a hidden meal');
  });
}, SLOW);

/* ---- Ingredients and Categories level --------------------------------------- */

test('Categories: a per-serving threshold tests the category average, not its members', async () => {
  await withIngredients(async (app) => {
    app.set({ nutrientUnit: 'serving' });
    app.set({ viewLevel: 'category' });
    const defaults = app.get('thresholdsServing');
    const min = 15;
    app.set({ thresholdsServing: { ...defaults, protein: { min, max: defaults.protein.max } } });
    await tick();
    const perServing = (agg) => (agg.protein || 0) * scaleForItem(agg, 'serving');
    const expected = app.dataset()
      .filter(agg => perServing(agg) >= min - 1e-9)
      .map(agg => agg.id);
    assert(expected.length > 0 && expected.length < app.dataset().length, 'the threshold splits the categories');
    assertSameIds(app.visibleIds(), expected, 'categories shown for protein ≥ 15 g per serving');
  });
}, SLOW);

/* The group filters used to look a group up by its own name in a table keyed
 * by category, which only answers under the default grouping: grouped by food
 * group, requiring any food group hid every dot. */
test('Categories grouped by food group: requiring a food group keeps exactly that group', async () => {
  await withIngredients(async (app, { ingredients }) => {
    app.set({ viewLevel: 'category', categoryGroupBy: 'food_group' });
    await tick();
    const group = 'Dairy';
    assert(app.dataset().some(agg => agg.name === group), 'the dataset is grouped by food group');
    app.set({ foodGroupFilter: { included: [group], excluded: [] } });
    await tick();
    const visible = new Set(app.visibleIds());
    assertEqual(app.dataset().filter(agg => visible.has(agg.id)).map(agg => agg.name), [group]);

    // A required category keeps the food group that holds it.
    const category = ingredients.find(f => f.food_group === group).category;
    app.set({ foodGroupFilter: { included: [], excluded: [] }, categoryFilter: { included: [category], excluded: [] }, categoryFilterMatch: 'all' });
    await tick();
    const kept = new Set(app.visibleIds());
    const names = app.dataset().filter(agg => kept.has(agg.id)).map(agg => agg.name);
    assert(names.includes(group), `${group} is shown when its category ${category} is required (shown: ${names.join(', ')})`);
    app.assertHealthy('after filtering food-group aggregates');
  });
}, SLOW);

test('Categories: a restriction rebuilds the averages from the allowed foods', async () => {
  await withIngredients(async (app, { ingredients }) => {
    app.set({ viewLevel: 'category' });
    await tick();
    const excludedTags = excludedTagsFor(['halal']);
    // A category with both restricted and allowed members.
    const byCategory = new Map();
    for (const f of ingredients) {
      if (!byCategory.has(f.category)) byCategory.set(f.category, []);
      byCategory.get(f.category).push(f);
    }
    const mean = (list) => list.reduce((sum, f) => sum + f.calories, 0) / list.length;
    let mixed = null;
    let full = null;
    for (const [name, members] of byCategory) {
      const allowed = members.filter(f => !isRestricted(f, excludedTags));
      if (allowed.length === 0) full = full || name;
      else if (allowed.length < members.length && Math.abs(mean(allowed) - mean(members)) > 1) mixed = mixed || name;
    }
    assert(mixed, 'a category has both pork/alcohol and other foods');

    const before = app.dataset().find(agg => agg.name === mixed);
    app.set({ restrictions: ['halal'] });
    await tick();
    app.assertHealthy('after switching Halal on at Categories level');
    const after = app.dataset().find(agg => agg.name === mixed);
    const allowed = byCategory.get(mixed).filter(f => !isRestricted(f, excludedTags));
    assert(Math.abs(after.calories - mean(allowed)) < 1e-6,
      `${mixed}: average is over the allowed foods (${after.calories} vs ${mean(allowed)}, was ${before.calories})`);
    assert(!app.hiddenIds().has(after.id), `${mixed} stays on the map`);
    if (full) {
      const gone = app.dataset().find(agg => agg.name === full);
      assert(gone && app.hiddenIds().has(gone.id), `${full}, restricted in full, is hidden`);
    }

    app.set({ restrictions: [] });
    await tick();
    const restored = app.dataset().find(agg => agg.name === mixed);
    assert(Math.abs(restored.calories - before.calories) < 1e-9, 'switching the restriction off restores the average');
  });
}, SLOW);

test('Ingredients: the Keto rule filter hides sugar and keeps eggs', async () => {
  await withIngredients(async (app, { ingredients, lowestCarb, highestCarb }) => {
    const sugar = ingredients.find(f => f.name === 'White sugar') || highestCarb('Sugar & sweeteners');
    const egg = ingredients.find(f => f.name === 'Egg (whole)') || lowestCarb('Eggs');
    assert(sugar && egg, 'the data has a sugar and an egg');
    assertEqual(app.hiddenIds().size, 0, 'nothing hidden before the rule is on');

    app.set({ ruleFilters: ['keto'] });
    await tick();
    app.assertHealthy('after switching the Keto rule on');
    const hidden = app.hiddenIds();
    assert(hidden.has(sugar.id), `${sugar.name} is hidden`);
    assert(!hidden.has(egg.id), `${egg.name} is kept`);

    const settings = resolveKetoSettings(app.get('ketoSettings'));
    const expected = ingredients.filter(f => ketoTier(f, settings) !== 'friendly').map(f => f.id);
    assertSameIds([...hidden], expected, 'ingredients hidden by the Keto rule');

    app.set({ ruleFilters: [] });
    await tick();
    assertEqual(app.hiddenIds().size, 0, 'switching the rule off shows everything again');
  });
}, SLOW);

test('The 3D view and the table follow the rule filters and the keto settings', async () => {
  await withIngredients(async (app, { ingredients }) => {
    const strict = resolveKetoSettings(null);
    const loose = resolveKetoSettings({ perItemNetCarbs: 30, per100gNetCarbs: 50, perMealNetCarbs: 60 });
    // A category that the default limits reject in full and the loose ones let back in.
    const byCategory = new Map();
    for (const f of ingredients) {
      if (!byCategory.has(f.category)) byCategory.set(f.category, []);
      byCategory.get(f.category).push(f);
    }
    const category = [...byCategory.keys()].find((name) => {
      const members = byCategory.get(name);
      return members.every(f => ketoTier(f, strict) !== 'friendly')
        && members.some(f => ketoTier(f, loose) === 'friendly');
    });
    assert(category, 'a category is all non-keto by default and partly keto under looser limits');

    app.set({ categoryFilter: { included: [category], excluded: [] } });
    await app.waitFor(() => app.get('filtersHideAll') === false && app.hiddenIds().size > 0,
      { label: `the ${category} filter to be applied` });

    // filtersHideAll is written by the pass that updates the 3D view.
    app.set({ ruleFilters: ['keto'] });
    await app.waitFor(() => app.get('filtersHideAll') === true, { label: 'the 3D view to react to the rule filter' });
    assertEqual(app.visibleIds().length, 0);

    app.set({ ketoSettings: { perItemNetCarbs: 30, per100gNetCarbs: 50, perMealNetCarbs: 60 } });
    await app.waitFor(() => app.get('filtersHideAll') === false, { label: 'the 3D view to react to the keto settings' });
    const visible = app.visibleIds().length;
    assert(visible > 0, 'looser limits bring some foods back');

    app.set({ view: 'table' });
    const rowCount = () => (app.$('.table-rowcount') || {}).textContent || '';
    await app.waitFor(() => rowCount().startsWith(`${visible} of `), { label: `the table to show ${visible} rows (it says "${rowCount()}")` });
    app.set({ ruleFilters: [] });
    const all = byCategory.get(category).length;
    await app.waitFor(() => rowCount().startsWith(`${all} of `), { label: `the table to show ${all} rows after the rule is off (it says "${rowCount()}")` });
    app.assertHealthy('after toggling rule filters in the table view');
  });
}, SLOW);

/* The dots' colours as the scene holds them: three floats per dot. */
function dotColours(app) {
  const mesh = app.fm.points().mesh;
  return mesh.instanceColor ? Array.from(mesh.instanceColor.array) : [];
}

test('Score mode colours the dots only once a slider has been moved', async () => {
  await withIngredients(async (app) => {
    await tick();
    const plain = dotColours(app);
    assert(plain.length >= app.dataset().length * 3, 'the scene exposes a colour per dot');

    // Nothing moved: nothing to rank by, so the dots keep their own colours.
    app.set({ thresholdMode: 'score' });
    await tick();
    assertEqual(dotColours(app), plain, 'Score mode with every slider at its default');

    const defaults = app.get('thresholds');
    app.set({ thresholds: { ...defaults, protein: { min: 10, max: defaults.protein.max } } });
    await tick();
    const scored = dotColours(app);
    let changed = 0;
    for (let i = 0; i < plain.length; i += 3) {
      if (Math.abs(scored[i] - plain[i]) + Math.abs(scored[i + 1] - plain[i + 1]) + Math.abs(scored[i + 2] - plain[i + 2]) > 1e-3) changed++;
    }
    assert(changed > app.dataset().length / 2, `a moved slider recolours the dots (${changed} of ${app.dataset().length} changed)`);

    // Back at the default the gradient goes again, without leaving Score mode.
    app.set({ thresholds: defaults });
    await tick();
    assertEqual(dotColours(app), plain, 'Score mode after the slider is back at its default');
    app.assertHealthy('after switching Score mode on and off');
  });
}, SLOW);

test('The scene reset used by the tour leaves no threshold filter behind', async () => {
  await withIngredients(async (app) => {
    // A clean profile starts with every slider at its default.
    const pristine = { thresholds: app.get('thresholds'), thresholdsServing: app.get('thresholdsServing') };
    app.set({
      thresholds: { ...pristine.thresholds, carbs: { min: 0, max: 5 } },
      thresholdsServing: { ...pristine.thresholdsServing, fat: { min: 10, max: pristine.thresholdsServing.fat.max } },
      thresholdMode: 'score',
      tagFilter: ['snack'],
    });
    await app.settle(500);
    assert(app.hiddenIds().size > 0, 'filters are on before the reset');
    assert(app.win.location.hash.length > 1, 'and the URL carries them');

    app.fm.resetScene();
    await app.settle(500);
    app.assertHealthy('after the scene reset');
    assertEqual(app.get('thresholds'), pristine.thresholds, 'per-100 g thresholds are back at the slider defaults');
    assertEqual(app.get('thresholdsServing'), pristine.thresholdsServing, 'per-serving thresholds are back at the slider defaults');
    assertEqual(app.hiddenIds().size, 0, 'nothing is hidden');
    assertEqual(app.win.location.hash, '', 'no threshold is left in the URL');
  });
}, SLOW);

/* ---- Links, reloads and saved state: each test opens its own app ------------ */

const linkOf = (payload) => '#' + encodeURIComponent(JSON.stringify(payload));

/* True when the page in the frame never received its code: the load watchdog
 * has put up its message and the app's entry module has not run. */
function couldNotLoad(frame) {
  try {
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    return !!(win && doc && !win.__foodMapState && doc.querySelector('#boot-overlay.is-stalled'));
  } catch {
    return false;
  }
}

/* Reload the page inside its frame, as F5 does, and wait for the new app.
 * openApp cannot do this for the test (it only opens fresh frames), so a
 * reload that lost a file is reloaded once more here, which is still a
 * reload. */
async function reload(app) {
  for (let attempt = 1; ; attempt++) {
    app.frame.contentWindow.__m1BeforeReload = true;
    app.frame.contentWindow.location.reload();
    const page = await bootedAfter(app, '__m1BeforeReload');
    if (page) return page;
    if (attempt >= 3) throw new Error(`the app did not boot again after a reload (${attempt} attempts)`);
    await sleep(1500 * attempt);
  }
}

/* The app in the frame once the page marked with `flag` has been replaced
 * and the new one has booted; null when the new page could not load its
 * files. */
async function bootedAfter(app, flag) {
  let outcome = 'failed';
  try {
    outcome = await waitFor(() => {
      const win = app.frame.contentWindow;
      const doc = app.frame.contentDocument;
      if (!win || !doc || win[flag]) return false; // still the page being left
      if (win.__foodMapBooted && win.__foodMap) return 'booted';
      if (doc.querySelector('#boot-overlay.has-error')) return 'failed';
      return couldNotLoad(app.frame) ? 'failed' : false;
    }, { timeout: BOOT_TIMEOUT, label: 'the reloaded app' });
  } catch { /* counts as failed */ }
  if (outcome !== 'booted') return null;
  const win = app.frame.contentWindow;
  return { win, doc: app.frame.contentDocument, get: (key) => win.__foodMapState.get(key), fm: win.__foodMap };
}

test('A narrowed threshold survives a reload, by saved state and by the link', async () => {
  closeShared();
  let hash = '';
  const first = await open({});
  try {
    assertEqual(first.win.location.hash, '', 'a clean profile has no hash');
    const defaults = first.get('thresholds');
    assert(defaults.carbs.max > 20, 'the default carbs maximum is above 20');
    first.set({ thresholds: { ...defaults, carbs: { min: defaults.carbs.min, max: 20 } } });
    await first.settle(700);   // the hash is written 200 ms after a change, the state 300 ms after
    hash = first.win.location.hash;
    assert(hash.length > 1, 'a narrowed threshold is written to the URL');
    assert(first.hiddenIds().size > 0, 'carbs ≤ 20 hides some ingredients');
  } finally {
    first.close();
  }

  // The same URL in a new tab: saved state and hash agree, nothing is widened.
  const again = await open({ keepStorage: true, hash });
  try {
    again.assertHealthy('after reopening with the narrowed threshold');
    assertEqual(again.get('thresholds').carbs.max, 20, 'carbs maximum after reopening');
    assert(again.hiddenIds().size > 0, 'the filter is still applied');
  } finally {
    again.close();
  }

  // The saved state alone: the address is brought in line with it.
  const bare = await open({ keepStorage: true });
  try {
    assertEqual(bare.get('thresholds').carbs.max, 20, 'the saved state carries the threshold');
    assertEqual(bare.win.location.hash, hash, 'and the address describes it from the start');
  } finally {
    bare.close();
  }

  // The link alone, in a browser that has never opened the app.
  const fresh = await open({ hash });
  try {
    assertEqual(fresh.get('thresholds').carbs.max, 20, 'the link carries the threshold');
  } finally {
    fresh.close();
  }
}, SLOW);

test('The link carries the unit and the per-serving thresholds, and is absent at the defaults', async () => {
  closeShared();
  let hash = '';
  const app = await open({});
  try {
    // Nothing moved: touching a slice must not leave a hash behind.
    app.set({ thresholdMode: 'score' });
    await app.settle(400);
    assert(app.win.location.hash.length > 1, 'Score mode is written to the URL');
    app.set({ thresholdMode: 'filter' });
    await app.settle(400);
    assertEqual(app.win.location.hash, '', 'no hash while everything is at its default');

    const serving = app.get('thresholdsServing');
    app.set({ nutrientUnit: 'serving' });
    await app.settle(400);
    assertEqual(app.win.location.hash, '', 'the unit alone does not write a hash');
    app.set({ thresholdsServing: { ...serving, protein: { min: 12, max: serving.protein.max } } });
    await app.settle(400);
    hash = app.win.location.hash;
    assert(hash.length > 1, 'a per-serving threshold is written to the URL');
  } finally {
    app.close();
  }

  const fresh = await open({ hash });
  try {
    fresh.assertHealthy('after opening the per-serving link');
    assertEqual(fresh.get('nutrientUnit'), 'serving', 'the link switches the unit');
    assertEqual(fresh.get('thresholdsServing').protein.min, 12, 'and carries the per-serving threshold');
    assert(fresh.get('axes') === fresh.get('axesServing'), 'the axes shown are the per-serving ones');
  } finally {
    fresh.close();
  }
}, SLOW);

test('Older and hand-edited links are applied as far as they make sense', async () => {
  closeShared();
  // The format before the unit was added: mode and per-100 g ranges only.
  const app = await open({ hash: linkOf({ m: 'filter', t: { carbs: [0, 20], calories: [-50, 999999] } }) });
  try {
    app.assertHealthy('after opening an old-format link');
    const t = app.get('thresholds');
    assertEqual(t.carbs, { min: 0, max: 20 }, 'the narrowed range is applied as written');
    assert(t.calories.min >= 0 && t.calories.max < 999999, `an out-of-range value is pulled inside the slider (${JSON.stringify(t.calories)})`);
    assertEqual(app.get('nutrientUnit'), '100g', 'the unit is left alone');
    assert(t.protein && t.fat, 'nutrients the link does not mention keep a range');
  } finally {
    app.close();
  }

  for (const junk of ['#not-json', '#%7B%22t%22%3A%22x%22%7D', '#%5B1%2C2%5D', linkOf({ t: { carbs: ['a', 'b'], fat: [30, 10] } })]) {
    const broken = await open({ hash: junk });
    try {
      broken.assertHealthy(`after opening the link ${junk}`);
      assertEqual(broken.hiddenIds().size, 0, `a link that cannot be read filters nothing (${junk})`);
      assertEqual(broken.win.location.hash, '', `and is not left in the address (${junk})`);
    } finally {
      broken.close();
    }
  }
}, SLOW);

test('A link opened once is kept across a reload', async () => {
  closeShared();
  const app = await open({ hash: linkOf({ m: 'filter', u: 'serving', t: { carbs: [0, 20] }, ts: {} }) });
  try {
    assertEqual(app.get('thresholds').carbs.max, 20, 'the link is applied');
    assertEqual(app.get('nutrientUnit'), 'serving');
    // Nothing else has been touched; the link's settings must reach the saved copy by themselves.
    await app.waitFor(() => {
      const saved = app.savedState();
      return !!(saved && saved.thresholds && saved.thresholds.carbs && saved.thresholds.carbs.max === 20
        && saved.nutrientUnit === 'serving');
    }, { label: "the link's settings to be saved" });

    const page = await reload(app);
    assertEqual(page.get('thresholds').carbs.max, 20, 'the threshold after a reload');
    assertEqual(page.get('nutrientUnit'), 'serving', 'the unit after a reload');
    assertEqual(page.get('axes'), page.get('axesServing'), 'the axes shown are the per-serving ones');
  } finally {
    app.close();
  }
}, SLOW);

test('A reload keeps the saved settings, and "Reset settings" is not undone by the address bar', async () => {
  closeShared();
  const app = await open({});
  try {
    const defaults = { thresholds: app.get('thresholds'), thresholdsServing: app.get('thresholdsServing') };
    app.set({ nutrientUnit: 'serving' });
    app.set({
      thresholds: { ...defaults.thresholds, carbs: { min: defaults.thresholds.carbs.min, max: 20 } },
      thresholdsServing: { ...defaults.thresholdsServing, protein: { min: 12, max: defaults.thresholdsServing.protein.max } },
      thresholdMode: 'score',
    });
    await app.settle(700);
    const hash = app.win.location.hash;
    assert(hash.length > 1, 'the settings are in the address');

    let page = await reload(app);
    assertEqual(page.get('thresholds').carbs.max, 20, 'the per-100 g threshold after a reload');
    assertEqual(page.get('thresholdsServing').protein.min, 12, 'the per-serving threshold after a reload');
    assertEqual(page.get('thresholdMode'), 'score', 'the mode after a reload');
    assertEqual(page.get('nutrientUnit'), 'serving', 'the unit after a reload');
    assertEqual(page.win.location.hash, hash, 'the address still describes the settings');

    /* "Reset settings" clears the saved copy and reloads the page, with the
     * old thresholds still in the address bar. Through the menu itself where
     * this build has it; otherwise by the two calls the menu makes. */
    page.win.__m1BeforeReset = true;
    const menuButton = page.doc.querySelector('.config-menu-button');
    if (menuButton) menuButton.click();
    const resetItem = page.doc.querySelector('.config-menu-item[data-action="reset"]');
    if (resetItem) {
      page.win.confirm = () => true;
      resetItem.click();
    } else {
      const persistence = await page.win.eval('import("/src/core/persistence.js")');
      if (typeof persistence.pauseAutoSave === 'function') persistence.pauseAutoSave();
      persistence.clearPersisted(page.win.__foodMapState);
      page.win.location.reload();
    }
    // The reset also forgets that the tour was seen; this test is not about the tour.
    localStorage.setItem('foodMap.tutorialSeen', '1');
    page = await bootedAfter(app, '__m1BeforeReset') || await reload(app);

    assertEqual(page.get('thresholds'), defaults.thresholds, 'per-100 g thresholds after the reset');
    assertEqual(page.get('thresholdsServing'), defaults.thresholdsServing, 'per-serving thresholds after the reset');
    assertEqual(page.get('thresholdMode'), 'filter', 'the mode after the reset');
    assertEqual(page.get('nutrientUnit'), '100g', 'the unit after the reset');
    assertEqual(page.fm.getHiddenIds(), null, 'nothing is filtered after the reset');
    assertEqual(page.win.location.hash, '', 'and the address is clean again');
  } finally {
    app.close();
  }
}, SLOW);

test('A link pasted into the address bar of the running app is applied', async () => {
  closeShared();
  const app = await open({});
  try {
    const serving = app.get('thresholdsServing');
    const axes100g = app.get('axes100g');
    // What pasting a link over the app's own address does: the hash changes, the page does not reload.
    app.win.location.hash = linkOf({ m: 'filter', u: 'serving', t: { carbs: [0, 20] }, ts: { protein: [12, serving.protein.max] } });
    await app.waitFor(() => app.get('nutrientUnit') === 'serving', { label: 'the pasted link to be applied' });
    assertEqual(app.get('thresholds').carbs, { min: 0, max: 20 }, 'the per-100 g threshold of the link');
    assertEqual(app.get('thresholdsServing').protein.min, 12, 'the per-serving threshold of the link');
    assert(app.get('axes') === app.get('axesServing'), 'the axes shown are the per-serving ones');
    assert(app.get('axes100g') === axes100g, 'the per-100 g axes are left as they were');
    await app.settle(400);
    app.assertHealthy('after pasting a link');

    // Something that is not a link changes nothing and does not stay in the address.
    const before = JSON.stringify([app.get('thresholds'), app.get('thresholdsServing'), app.get('nutrientUnit'), app.get('thresholdMode')]);
    const address = app.win.location.hash;
    app.win.location.hash = '#not-a-link';
    await app.waitFor(() => app.win.location.hash === address, { label: 'the address to describe the settings again' });
    assertEqual(JSON.stringify([app.get('thresholds'), app.get('thresholdsServing'), app.get('nutrientUnit'), app.get('thresholdMode')]), before,
      'the settings after a hash that is not a link');
    app.assertHealthy('after a hash that is not a link');
  } finally {
    app.close();
  }
}, SLOW);

test('(the shared apps are closed)', () => {
  closeShared();
});
