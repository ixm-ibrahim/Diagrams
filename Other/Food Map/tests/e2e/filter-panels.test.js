/* Filter panels mounted on their own, in this page, against a small local
 * state. No app boot and no 3D: these check what each panel renders and
 * which state key it writes. The whole-app checks are in
 * filter-panels-app.test.js. */

import { test, assert, assertEqual } from '../lib/harness.js';
import { DIETARY_RESTRICTIONS } from '../../src/core/restrictions.js';
import {
  DIETS, TAGS, FOOD_GROUPS, NUTRIENT_TAG_KEYS, NUTRIENT_FIELDS, NUTRIENT_META, nutrientTagRuleText,
} from '../../src/data/schema.js';
import { describeDiet } from '../../src/core/diet-compatibility.js';
import { KETO_DEFAULTS, resolveKetoSettings } from '../../src/core/keto.js';
import { ingredientFilterIntent, mealPassesIngredientFilter } from '../../src/core/filters.js';
import { mountRestrictions } from '../../src/ui/restrictions.js';
import { mountDietCuisineFilter } from '../../src/ui/diet-cuisine-filter.js';
import { mountTagFilter } from '../../src/ui/tag-filter.js';
import { mountCategoryFilter } from '../../src/ui/category-filter.js';
import { mountFoodGroupFilter } from '../../src/ui/food-group-filter.js';
import { mountIngredientFilter } from '../../src/ui/ingredient-filter.js';
import {
  mountMealSources, resolveMealSources, MEAL_SOURCE_DEFAULTS, MEAL_SOURCE_OPTIONS,
} from '../../src/ui/meal-sources.js';
import { mountActiveFilters } from '../../src/ui/active-filters.js';

/* Same contract as src/state.js (get / set / subscribe with a selector),
 * kept local so a panel under test never shares state with another test. */
function makeState(initial = {}) {
  const data = { ...initial };
  const subs = new Set();
  return {
    get: (key) => (key === undefined ? data : data[key]),
    set(patch) {
      const prev = { ...data };
      Object.assign(data, patch);
      for (const sub of subs) {
        const next = sub.selector(data);
        if (next !== sub.last) {
          sub.last = next;
          sub.callback(next, sub.selector(prev));
        }
      }
    },
    subscribe(selector, callback) {
      const sub = { selector, callback, last: selector(data) };
      subs.add(sub);
      return () => subs.delete(sub);
    },
  };
}

async function withHost(body) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  try {
    return await body(host);
  } finally {
    host.remove();
  }
}

const microtask = () => new Promise(resolve => queueMicrotask(resolve));
const texts = (nodes) => Array.from(nodes).map(n => n.textContent.trim());

function pressedValues(group, attribute) {
  return Array.from(group.querySelectorAll(`[${attribute}]`))
    .filter(b => b.getAttribute('aria-pressed') === 'true')
    .map(b => b.getAttribute(attribute));
}

/* Every segmented pair in the filter sections: exactly one button pressed,
 * the one the state names, and a click writes the other value. */
async function checkModeToggles(host, state, { matchKey, scopeKey, matchDefault = 'any' }) {
  const match = host.querySelector('.filter-match-toggle');
  const scope = host.querySelector('.filter-scope-toggle');
  assert(match && scope, 'the section has a Combine switch and an "other …" switch');
  assertEqual(pressedValues(match, 'data-match'), [state.get(matchKey) || matchDefault], `${matchKey}: pressed button`);
  assertEqual(pressedValues(scope, 'data-scope'), [state.get(scopeKey) || 'any'], `${scopeKey}: pressed button`);
  for (const b of [...match.querySelectorAll('button'), ...scope.querySelectorAll('button')]) {
    assert(b.hasAttribute('aria-pressed'), `"${b.textContent.trim()}" exposes aria-pressed`);
  }

  // The scope buttons say what they do; "all" is the one that forbids extras.
  assertEqual(scope.querySelector('[data-scope="any"]').textContent.trim(), 'allowed');
  assertEqual(scope.querySelector('[data-scope="all"]').textContent.trim(), 'not allowed');

  scope.querySelector('[data-scope="all"]').click();
  assertEqual(state.get(scopeKey), 'all', `${scopeKey} keeps its stored value "all"`);
  assertEqual(pressedValues(scope, 'data-scope'), ['all']);
  scope.querySelector('[data-scope="any"]').click();
  assertEqual(state.get(scopeKey), 'any');

  const other = (state.get(matchKey) || matchDefault) === 'any' ? 'all' : 'any';
  match.querySelector(`[data-match="${other}"]`).click();
  assertEqual(state.get(matchKey), other);
  assertEqual(pressedValues(match, 'data-match'), [other]);
}

function checkboxesAreNamed(host, selector) {
  const boxes = Array.from(host.querySelectorAll(selector));
  assert(boxes.length > 0, `found checkboxes for ${selector}`);
  for (const cb of boxes) {
    const label = cb.closest('label');
    const name = (cb.getAttribute('aria-label') || (label && label.textContent) || '').trim();
    assert(name.length > 0, `a checkbox in ${selector} has no accessible name`);
  }
}

// --- Meal sources -----------------------------------------------------

test('Meal sources: four checkboxes bound to state.mealSources, with counts', async () => {
  await withHost(async (host) => {
    const state = makeState({ viewLevel: 'meal' });
    const counts = { curated: 607, cookbook: 104, mine: 0, corpus: 0 };
    const handle = mountMealSources(host, { state, getSourceCounts: () => counts });
    const section = host.querySelector('#section-meal-sources');
    assert(section, 'the section is mounted');
    assertEqual(section.hidden, false, 'visible at Meals level');
    assertEqual(section.querySelector('.rail-section-title').textContent, 'Meal sources');

    const box = (key) => section.querySelector(`input[data-source="${key}"]`);
    assertEqual(MEAL_SOURCE_OPTIONS.map(o => o.key), ['curated', 'cookbook', 'mine', 'corpus']);
    assertEqual(texts(section.querySelectorAll('.meal-source-label')), [
      'Recipes (hand-written)', 'Your cookbook', 'Your meals', 'Corpus patterns (estimates)',
    ]);
    checkboxesAreNamed(section, 'input[data-source]');
    // No saved value yet: the defaults are shown (estimates off).
    for (const key of Object.keys(MEAL_SOURCE_DEFAULTS)) {
      assertEqual(box(key).checked, MEAL_SOURCE_DEFAULTS[key], `${key} starts at its default`);
    }
    assert(/estimate/i.test(section.querySelector('.meal-sources-note').textContent)
      && /category averages/i.test(section.querySelector('.meal-sources-note').textContent),
      'one sentence says corpus patterns are estimates from category averages');

    const count = (key) => section.querySelector(`[data-count-for="${key}"]`).textContent;
    assertEqual(count('curated'), '607');
    assertEqual(count('cookbook'), '104');
    assertEqual(count('mine'), '0', 'a source that is on shows a zero count');
    assertEqual(count('corpus'), '', 'a source that is off and reports zero shows no count');

    box('corpus').click();
    assertEqual(state.get('mealSources'), { ...MEAL_SOURCE_DEFAULTS, corpus: true }, 'ticking writes the whole object');
    counts.corpus = 3067;
    state.set({ mealDataVersion: 1 });
    await microtask();
    assertEqual(count('corpus'), '3,067', 'counts are re-read when the meal data changes');

    state.set({ mealSources: { curated: false, cookbook: false, mine: false, corpus: false } });
    assertEqual(['curated', 'cookbook', 'mine', 'corpus'].map(k => box(k).checked), [false, false, false, false]);
    assertEqual(section.querySelector('.meal-sources-empty').hidden, false, 'says the Meals view is empty');
    box('curated').click();
    assertEqual(state.get('mealSources').curated, true);
    assertEqual(section.querySelector('.meal-sources-empty').hidden, true);

    state.set({ viewLevel: 'individual' });
    assertEqual(section.hidden, true, 'hidden outside Meals level');

    handle.destroy();
    assert(!host.querySelector('#section-meal-sources'), 'destroy removes the section');
    state.set({ mealSources: { ...MEAL_SOURCE_DEFAULTS } });   // must not throw after destroy
  });
});

test('Meal sources: works without getSourceCounts and tolerates a partial saved value', async () => {
  await withHost(async (host) => {
    const state = makeState({ viewLevel: 'meal', mealSources: { corpus: true, mine: 'yes' } });
    mountMealSources(host, { state });
    const section = host.querySelector('#section-meal-sources');
    assertEqual(resolveMealSources(state.get('mealSources')), { ...MEAL_SOURCE_DEFAULTS, corpus: true });
    assertEqual(section.querySelector('input[data-source="corpus"]').checked, true);
    assertEqual(section.querySelector('input[data-source="mine"]').checked, true, 'a non-boolean falls back to the default');
    assertEqual(texts(section.querySelectorAll('.meal-source-count')), ['', '', '', '']);
    section.querySelector('input[data-source="cookbook"]').click();
    assertEqual(state.get('mealSources'), { curated: true, cookbook: false, mine: true, corpus: true },
      'a write repairs the saved value to four booleans');
  });
});

// --- Diet & cuisine ---------------------------------------------------

test('Diet & cuisine: the keto limit field edits ketoSettings.perMealNetCarbs only', async () => {
  await withHost(async (host) => {
    const state = makeState({ viewLevel: 'meal', ketoSettings: { dailyNetCarbs: 30 } });
    mountDietCuisineFilter(host, { state, meals: [] });
    const input = host.querySelector('.diet-keto-limit-input');
    assert(input, 'a number field sits in the Keto row');
    assert(input.closest('.diet-cuisine-item').querySelector('input[data-kind="diet"][data-value="keto"]'),
      'it is in the same row as the Keto checkbox');
    assert(/max net carbs per serving/i.test(input.closest('label').textContent), 'labelled "max net carbs per serving"');
    assert((input.getAttribute('aria-label') || '').length > 0, 'the field has an accessible name');
    assertEqual(Number(input.value), KETO_DEFAULTS.perMealNetCarbs, 'shows the limit in force');

    const type = (text) => {
      input.value = text;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    type('15');
    assertEqual(state.get('ketoSettings'), { dailyNetCarbs: 30, perMealNetCarbs: 15 }, 'other keto settings are kept');

    const max = resolveKetoSettings({ perMealNetCarbs: 1e9 }).perMealNetCarbs;
    const min = resolveKetoSettings({ perMealNetCarbs: -1e9 }).perMealNetCarbs;
    type('100000');
    assertEqual(state.get('ketoSettings').perMealNetCarbs, max, 'an entry above the range is pulled back to its top');
    assertEqual(Number(input.value), max, 'and the field shows the value actually in force');
    type('-4');
    assertEqual(state.get('ketoSettings').perMealNetCarbs, min);
    type('');
    assertEqual(state.get('ketoSettings').perMealNetCarbs, min, 'an empty field changes nothing');
    assertEqual(Number(input.value), min, 'and is filled back in');

    state.set({ ketoSettings: null });
    assertEqual(Number(input.value), KETO_DEFAULTS.perMealNetCarbs, 'follows the state when it changes elsewhere');
    type('12');
    assertEqual(state.get('ketoSettings'), { perMealNetCarbs: 12 }, 'works from a null saved value');
    assert(host.querySelector('.diet-cuisine-check[data-diet="keto"]').title.includes('12'),
      'the Keto hover text quotes the limit in force');

    // The slot stores overrides only: typing the default back removes it.
    type(String(KETO_DEFAULTS.perMealNetCarbs));
    assertEqual(state.get('ketoSettings'), null, 'the default typed back leaves no override');
    state.set({ ketoSettings: { dailyNetCarbs: 30, perMealNetCarbs: 12 } });
    type(String(KETO_DEFAULTS.perMealNetCarbs));
    assertEqual(state.get('ketoSettings'), { dailyNetCarbs: 30 }, 'and keeps the other overrides');
  });
});

test('Diet & cuisine: diet boxes, switches and the cuisine list rebuilt from getMeals', async () => {
  await withHost(async (host) => {
    let meals = [{ cuisine: 'Italian' }, { cuisine: 'Thai' }, { cuisine: ' Thai ' }, { cuisine: '' }, {}];
    const state = makeState({ viewLevel: 'meal' });
    mountDietCuisineFilter(host, { state, getMeals: () => meals });
    const section = host.querySelector('.rail-section');
    assertEqual(section.hidden, false);
    assert(/as plotted/i.test(section.querySelector('.rail-section-toggle').title)
      && /your own meals/i.test(section.querySelector('.rail-section-toggle').title),
      'the tooltip says diets are evaluated on each meal as plotted, including your own');

    assertEqual(Array.from(host.querySelectorAll('input[data-kind="diet"]')).map(cb => cb.dataset.value), Object.keys(DIETS));
    checkboxesAreNamed(host, 'input[data-kind="diet"]');
    const cuisines = () => Array.from(host.querySelectorAll('input[data-kind="cuisine"]')).map(cb => cb.dataset.value);
    assertEqual(cuisines(), ['Italian', 'Thai'], 'one row per distinct cuisine, sorted');
    checkboxesAreNamed(host, 'input[data-kind="cuisine"]');

    host.querySelector('input[data-kind="diet"][data-value="keto"]').click();
    assertEqual(state.get('dietFilter'), { included: ['keto'] });
    host.querySelector('input[data-kind="cuisine"][data-value="Italian"]').click();
    assertEqual(state.get('cuisineFilter'), { included: ['Italian'] });

    // The meal list changes (a source switched, a file arrived): rebuilt on
    // the next microtask, and a ticked cuisine keeps its row.
    meals = [{ cuisine: 'Thai' }, { cuisine: 'Mexican' }];
    state.set({ mealDataVersion: 1 });
    assertEqual(cuisines(), ['Italian', 'Thai'], 'not rebuilt inside the notification itself');
    await microtask();
    assertEqual(cuisines(), ['Italian', 'Mexican', 'Thai']);
    assertEqual(host.querySelector('input[data-kind="cuisine"][data-value="Italian"]').checked, true);

    meals = [{ cuisine: 'Greek' }];
    state.set({ mealSources: { curated: true, cookbook: false, mine: true, corpus: false } });
    await microtask();
    assertEqual(cuisines(), ['Greek', 'Italian'], 'also rebuilt when the sources change');

    state.set({ cuisineFilter: { included: ['Nowhere'] } });
    assertEqual(cuisines(), ['Greek', 'Nowhere'], 'a cuisine ticked from outside gets a row to untick it from');
    assertEqual(host.querySelector('input[data-kind="cuisine"][data-value="Nowhere"]').checked, true);

    await checkModeToggles(host, state, {
      matchKey: 'dietCuisineFilterMatch', scopeKey: 'dietCuisineFilterScope', matchDefault: 'all',
    });

    state.set({ viewLevel: 'category' });
    assertEqual(section.hidden, true, 'the section is for the Meals view only');
  });
});

test('Diet & cuisine: the wording says ticked cuisines are alternatives', async () => {
  await withHost(async (host) => {
    const state = makeState({ viewLevel: 'meal' });
    mountDietCuisineFilter(host, { state, meals: [{ cuisine: 'Italian' }, { cuisine: 'Thai' }] });
    const tick = (cuisine) => host.querySelector(`input[data-kind="cuisine"][data-value="${cuisine}"]`).click();
    tick('Italian');
    tick('Thai');
    assertEqual(state.get('cuisineFilter'), { included: ['Italian', 'Thai'] });
    assertEqual(host.querySelector('.diet-cuisine-hint'), null,
      'no warning that two cuisines match nothing: under AND they are alternatives');
    const combine = host.querySelector('.filter-match-toggle').title;
    assert(/one of the ticked cuisines/i.test(combine) && /always alternatives/i.test(combine), `Combine: ${combine}`);
    assert(!/match nothing/i.test(combine), 'the hover text no longer says two cuisines match nothing');
    assert(/always alternatives/i.test(host.querySelector('.diet-cuisine-help').textContent), 'the help line says it too');
  });
});

test('Diet & cuisine: a static meals array still works, and an empty one says so', async () => {
  await withHost(async (host) => {
    const state = makeState({ viewLevel: 'meal' });
    mountDietCuisineFilter(host, { state, meals: [{ cuisine: 'Korean' }, { cuisine: 'French' }] });
    assertEqual(Array.from(host.querySelectorAll('input[data-kind="cuisine"]')).map(cb => cb.dataset.value), ['French', 'Korean']);
  });
  await withHost(async (host) => {
    const state = makeState({ viewLevel: 'meal' });
    mountDietCuisineFilter(host, { state });
    assertEqual(host.querySelectorAll('input[data-kind="cuisine"]').length, 0);
    assertEqual(host.querySelector('.diet-cuisine-empty').hidden, false);
  });
});

// --- Restrictions -----------------------------------------------------

test('Restrictions: each note is tied to its checkbox and shown once the restriction is on', async () => {
  await withHost(async (host) => {
    const state = makeState({ restrictions: [] });
    mountRestrictions(host, { state });
    checkboxesAreNamed(host, 'input[data-key]');
    assertEqual(host.querySelectorAll('input[data-key]').length, DIETARY_RESTRICTIONS.length);

    const withNote = DIETARY_RESTRICTIONS.filter(r => typeof r.note === 'string' && r.note.trim());
    for (const r of DIETARY_RESTRICTIONS) {
      const item = host.querySelector(`.restriction-item[data-key="${r.key}"]`);
      const cb = item.querySelector('input[data-key]');
      const note = item.querySelector('.restriction-note');
      if (withNote.includes(r)) {
        assert(note, `${r.key}: its note is rendered`);
        assertEqual(note.textContent.trim(), r.note.trim());
        assertEqual(cb.getAttribute('aria-describedby'), note.id, `${r.key}: the checkbox is described by its note`);
        assertEqual(item.querySelector('label').title, r.note.trim(), `${r.key}: the note is also the hover text`);
        assertEqual(note.hidden, true, `${r.key}: tucked away while the restriction is off`);
      } else {
        assert(!note, `${r.key}: no note, so no empty paragraph`);
        assert(!cb.hasAttribute('aria-describedby'));
      }
    }

    if (withNote.length > 0) {
      const first = withNote[0];
      const item = host.querySelector(`.restriction-item[data-key="${first.key}"]`);
      item.querySelector('input[data-key]').click();
      assertEqual(state.get('restrictions'), [first.key]);
      assertEqual(item.querySelector('.restriction-note').hidden, false, 'the note shows while the restriction is on');

      const toggle = host.querySelector('.restrictions-notes-toggle');
      assert(toggle, 'one button reveals every note');
      assertEqual(toggle.getAttribute('aria-expanded'), 'false');
      toggle.click();
      assertEqual(toggle.getAttribute('aria-expanded'), 'true');
      assert(Array.from(host.querySelectorAll('.restriction-note')).every(n => !n.hidden), 'all notes shown');
      toggle.click();
      const shown = Array.from(host.querySelectorAll('.restriction-note')).filter(n => !n.hidden);
      assertEqual(shown.length, 1, 'back to the notes of active restrictions only');
    }

    // Line breaks in the markup are not part of the wording.
    const help = texts(host.querySelectorAll('.restrictions-help')).join(' ').replace(/\s+/g, ' ');
    assert(/tagged itself/i.test(help) && /lists a restricted ingredient/i.test(help) && /restricted in full/i.test(help),
      'the help text states the meal rule: its own tag, listed ingredients, whole categories');
    assert(/alcohol in a flavouring extract/i.test(help) && /does not hide a meal by itself/i.test(help),
      'it says an extract is excused for its alcohol only');
    assert(/allowed foods only/i.test(help), 'it says averages are rebuilt from the allowed foods');
    assert(/not a guarantee/i.test(help) && /check labels yourself/i.test(help), 'and that the result is a guide');
  });
});

test('Restrictions: a restriction without a note falls back to no note', async () => {
  const target = DIETARY_RESTRICTIONS[0];
  const hadNote = Object.prototype.hasOwnProperty.call(target, 'note');
  const saved = target.note;
  delete target.note;
  try {
    await withHost(async (host) => {
      const state = makeState({ restrictions: [target.key] });
      mountRestrictions(host, { state });
      const item = host.querySelector(`.restriction-item[data-key="${target.key}"]`);
      assert(item, 'the row is still rendered');
      assert(!item.querySelector('.restriction-note'), 'no note element');
      assert(!item.querySelector('input').hasAttribute('aria-describedby'));
      assertEqual(item.querySelector('input').checked, true);
    });
  } finally {
    if (hadNote) target.note = saved;
  }
});

// --- Tag filter -------------------------------------------------------

test('Tag filter: help text follows the level; meal-only tags are marked outside Meals', async () => {
  await withHost(async (host) => {
    const carried = TAGS.filter(t => t !== 'lunch' && t !== 'dinner');
    const state = makeState({
      viewLevel: 'individual',
      ingredients: [{ id: 'a', tags: carried.slice(0, 5) }, { id: 'b', tags: carried.slice(5) }],
    });
    mountTagFilter(host, { state });
    checkboxesAreNamed(host, 'input[data-tag]');
    assertEqual(host.querySelectorAll('input[data-tag]').length, TAGS.length);

    const help = () => host.querySelector('.tag-filter-help').textContent;
    const marked = () => Array.from(host.querySelectorAll('.tag-chip.is-meal-only')).map(c => c.dataset.tag).sort();
    assert(/ingredient/i.test(help()), 'Ingredients wording');
    assertEqual(marked(), ['dinner', 'lunch'], 'tags no ingredient carries are marked at Ingredients level');

    state.set({ viewLevel: 'meal' });
    assert(/meal's own tags/i.test(help()) && /listed ingredient/i.test(help()) && /numbers/i.test(help()),
      'Meals wording names the three kinds of tag');
    assert(/the meal itself or a listed ingredient/i.test(help()),
      'a food-property tag also matches when the meal itself carries it');
    // The sentences are built from the tag lists, so every tag is in one of
    // them and the number-based ones are in the sentence about numbers.
    const mealHelp = help().toLowerCase();
    const label = (tag) => host.querySelector(`.tag-chip[data-tag="${tag}"] span`).textContent.trim().toLowerCase();
    for (const tag of TAGS) assert(mealHelp.includes(label(tag)), `the Meals help names "${tag}"`);
    const aboutNumbers = mealHelp.split('.').find(s => s.includes("meal's numbers")) || '';
    const aboutOwnTags = mealHelp.split('.').find(s => s.includes("meal's own tag")) || '';
    for (const tag of TAGS.filter(t => NUTRIENT_TAG_KEYS.includes(t))) {
      assert(aboutNumbers.includes(label(tag)), `"${tag}" is listed among the tags worked out from numbers`);
    }
    for (const tag of ['lunch', 'dinner']) {
      assert(aboutOwnTags.includes(label(tag)), `"${tag}" is listed among the meal's own tags`);
    }
    assertEqual(marked(), [], 'nothing is marked in Meals view');

    state.set({ viewLevel: 'category' });
    assert(/average/i.test(help()), 'Categories wording');
    assertEqual(marked(), ['dinner', 'lunch']);

    host.querySelector('input[data-tag="fermented"]').click();
    assertEqual(state.get('tagFilter'), ['fermented']);
    await checkModeToggles(host, state, { matchKey: 'tagFilterMatch', scopeKey: 'tagFilterScope' });
  });
});

test('Diet and tag hovers say how each one is judged, ingredient rules and per-serving limits included', async () => {
  await withHost(async (host) => {
    const state = makeState({ viewLevel: 'meal', ketoSettings: null });
    mountDietCuisineFilter(host, { state, meals: [] });
    const dietTitle = key => host.querySelector(`.diet-cuisine-check[data-diet="${key}"]`).title;
    for (const diet of Object.values(DIETS)) {
      assertEqual(dietTitle(diet.key), describeDiet(diet, resolveKetoSettings(null)), `${diet.label}: the hover is the rule`);
      assert(dietTitle(diet.key).length > 20, `${diet.label}: the hover is not empty`);
    }
    assert(/per serving|serving of a meal/i.test(dietTitle('high_protein')), 'High protein says it is judged per serving');
    for (const diet of Object.values(DIETS).filter(d => d.ingredientSummary)) {
      assert(dietTitle(diet.key).includes(diet.ingredientSummary), `${diet.label}: the hover names its ingredient rules`);
    }
  });
  await withHost(async (host) => {
    const state = makeState({ viewLevel: 'meal' });
    mountTagFilter(host, { state });
    for (const tag of TAGS) {
      const chip = host.querySelector(`.tag-chip[data-tag="${tag}"]`);
      if (NUTRIENT_TAG_KEYS.includes(tag)) {
        assertEqual(chip.title, nutrientTagRuleText(tag), `${tag}: the hover says how it is judged`);
        assert(chip.title.length > 0, `${tag}: the hover is not empty`);
      } else {
        assertEqual(chip.title, '', `${tag}: no hover`);
      }
    }
    assert(/per 100 g/.test(host.querySelector('.tag-chip[data-tag="low-cal"]').title), 'Low calorie is per 100 g');
  });
});

test('Tag filter: with no ingredient data in the state nothing is marked meal-only', async () => {
  await withHost(async (host) => {
    const state = makeState({ viewLevel: 'individual' });
    mountTagFilter(host, { state });
    assertEqual(host.querySelectorAll('.tag-chip.is-meal-only').length, 0);
  });
});

// --- Category, food group, ingredient ---------------------------------

const SAMPLE_INGREDIENTS = [
  { id: 'chicken-breast', name: 'Chicken breast', food_group: FOOD_GROUPS[0], category: 'Alpha' },
  { id: 'chicken-thigh',  name: 'Chicken thigh',  food_group: FOOD_GROUPS[0], category: 'Alpha',
    aliases: ['boneless thigh fillet'] },
  { id: 'white-rice',     name: 'White rice',     food_group: FOOD_GROUPS[1], category: 'Beta',
    aliases: ['jasmine rice'] },
  { id: 'brown-rice',     name: 'Brown rice',     food_group: FOOD_GROUPS[1], category: 'Beta & more <b>' },
];

test('Category filter: + and − write the filter, expose aria-pressed and keep focus', async () => {
  await withHost(async (host) => {
    const state = makeState({ viewLevel: 'meal', categoryFilter: { included: [], excluded: [] } });
    mountCategoryFilter(host, { state, ingredients: SAMPLE_INGREDIENTS });
    const row = (name) => Array.from(host.querySelectorAll('.category-filter-list > .meal-filter-option-tri'))
      .find(r => r.dataset.value === name);
    assert(row('Alpha') && row('Beta') && row('Beta & more <b>'), 'one row per category, names escaped not parsed');
    assert(!host.querySelector('.category-filter-list b'), 'a category name is never parsed as markup');

    const plus = row('Alpha').querySelector('[data-action="include"]');
    const minus = row('Alpha').querySelector('[data-action="exclude"]');
    assertEqual(plus.getAttribute('aria-pressed'), 'false');
    assert(/Alpha/.test(plus.getAttribute('aria-label')) && /Alpha/.test(minus.getAttribute('aria-label')),
      'the + and − buttons are named after their category');
    assert(/every meal that lists it/i.test(minus.title), 'the − hover text says meals that list the category go too');

    minus.focus();
    minus.click();
    assertEqual(state.get('categoryFilter'), { included: [], excluded: ['Alpha'] });
    const repainted = row('Alpha').querySelector('[data-action="exclude"]');
    assertEqual(repainted.getAttribute('aria-pressed'), 'true');
    assertEqual(document.activeElement, repainted, 'focus returns to the same button after the list repaints');
    assert(/1 category hidden/i.test(host.querySelector('.category-filter-summary').textContent));

    row('Beta').querySelector('[data-action="include"]').click();
    assertEqual(state.get('categoryFilter'), { included: ['Beta'], excluded: ['Alpha'] });
    assert(/every meal that lists it/i.test(host.querySelector('.category-filter-help').textContent));

    const modes = host.querySelector('.filter-modes-row');
    const titles = () => `${host.querySelector('.filter-scope-toggle').title} ${host.querySelector('.filter-match-toggle').title}`;
    assertEqual(modes.hidden, false, 'the switches show at Meals level');
    assert(/a meal/i.test(titles()), 'worded for meals there');
    await checkModeToggles(host, state, { matchKey: 'categoryFilterMatch', scopeKey: 'categoryFilterScope' });
    state.set({ viewLevel: 'category' });
    assertEqual(modes.hidden, false, 'they also act at Categories level, so they stay on screen');
    assert(/a dot/i.test(titles()) && !/a meal/i.test(titles()), 'worded for dots there');
    state.set({ viewLevel: 'individual' });
    assertEqual(modes.hidden, true, 'and are hidden at Ingredients level, where nothing reads them');
  });
});

test('Food-group filter: + and − write the filter and expose aria-pressed', async () => {
  await withHost(async (host) => {
    const state = makeState({ viewLevel: 'meal', foodGroupFilter: { included: [], excluded: [] } });
    mountFoodGroupFilter(host, { state });
    const group = FOOD_GROUPS[0];
    const row = () => Array.from(host.querySelectorAll('.meal-filter-option-tri')).find(r => r.dataset.value === group);
    assertEqual(host.querySelectorAll('.meal-filter-option-tri').length, FOOD_GROUPS.length);
    const minus = row().querySelector('[data-action="exclude"]');
    minus.focus();
    minus.click();
    assertEqual(state.get('foodGroupFilter'), { included: [], excluded: [group] });
    assertEqual(row().querySelector('[data-action="exclude"]').getAttribute('aria-pressed'), 'true');
    assertEqual(document.activeElement, row().querySelector('[data-action="exclude"]'), 'focus survives the repaint');
    row().querySelector('[data-action="exclude"]').click();
    assertEqual(state.get('foodGroupFilter'), { included: [], excluded: [] }, 'pressing again clears it');
    await checkModeToggles(host, state, { matchKey: 'foodGroupFilterMatch', scopeKey: 'foodGroupFilterScope' });

    const modes = host.querySelector('.filter-modes-row');
    const titles = () => `${host.querySelector('.filter-scope-toggle').title} ${host.querySelector('.filter-match-toggle').title}`;
    assertEqual(modes.hidden, false, 'the switches show at Meals level');
    assert(/a meal/i.test(titles()), 'worded for meals there');
    state.set({ viewLevel: 'category' });
    assertEqual(modes.hidden, false, 'and at Categories level, where they still act');
    assert(/a dot/i.test(titles()) && !/a meal/i.test(titles()), 'worded for dots there');
    state.set({ viewLevel: 'individual' });
    assertEqual(modes.hidden, true, 'hidden at Ingredients level');
    assert(/every meal that lists it/i.test(host.querySelector('.food-group-filter-help').textContent),
      'the help text says meals that list the group go too');
  });
});

test('Ingredient filter: wording follows the level, the count says how many are checked', async () => {
  await withHost(async (host) => {
    const state = makeState({ viewLevel: 'individual', ingredientFilter: { excludedIds: [] } });
    mountIngredientFilter(host, { state, ingredients: SAMPLE_INGREDIENTS });
    const section = host.querySelector('#section-ingredient');
    assert(section, 'keeps its id (the tour points at it)');
    const tooltip = section.querySelector('.rail-section-toggle').title;
    assert(/every meal that lists it/i.test(tooltip) && /other way round/i.test(tooltip),
      'the tooltip covers both readings at Meals level');
    checkboxesAreNamed(host, 'input.filter-checkbox');
    for (const b of host.querySelectorAll('.filter-disclose')) {
      assert((b.getAttribute('aria-label') || '').trim(), 'every expand button has an accessible name');
    }

    const help = () => host.querySelector('.ingredient-filter-help').textContent;
    const count = () => host.querySelector('.ingredient-filter-count').textContent;
    assert(/hide it/i.test(help()));
    assertEqual(count(), `${SAMPLE_INGREDIENTS.length} of ${SAMPLE_INGREDIENTS.length} checked`);
    assertEqual(host.querySelector('.filter-modes-row').hidden, true, 'no switches at Ingredients level');

    host.querySelector('input[data-level="leaf"][data-id="white-rice"]').click();
    assertEqual(state.get('ingredientFilter').excludedIds, ['white-rice']);
    assertEqual(count(), `${SAMPLE_INGREDIENTS.length - 1} of ${SAMPLE_INGREDIENTS.length} checked`);

    const scopeTitle = () => host.querySelector('.filter-scope-toggle').title;
    const matchTitle = () => host.querySelector('.filter-match-toggle').title;

    state.set({ viewLevel: 'category' });
    assert(/hidden once every food in it is unchecked/i.test(help()), 'Categories wording');
    assertEqual(host.querySelector('.filter-modes-row').hidden, false,
      'the switches act at Categories level, so they are on screen there');
    assert(/a dot/i.test(scopeTitle()) && !/a meal/i.test(scopeTitle()), 'the "other foods" hover text is about dots here');
    assert(/a dot/i.test(matchTitle()) && !/a meal/i.test(matchTitle()), 'and so is the Combine hover text');

    state.set({ viewLevel: 'meal' });
    assert(/every meal that lists it/i.test(help()) && /other way round/i.test(help()), 'Meals wording');
    assertEqual(host.querySelector('.filter-modes-row').hidden, false);
    assert(/a meal/i.test(scopeTitle()) && /a meal/i.test(matchTitle()), 'at Meals level the hover text is about meals');
    for (const group of host.querySelectorAll('.filter-scope-toggle, .filter-match-toggle')) {
      assert((group.getAttribute('aria-label') || '').trim(), 'each switch group has a spoken name');
    }
    await checkModeToggles(host, state, { matchKey: 'ingredientFilterMatch', scopeKey: 'ingredientFilterScope' });

    const search = host.querySelector('.ingredient-filter-search');
    search.value = 'chicken';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    assertEqual(count(), '2 found', 'while searching, the count reports what the search found');
  });
});

test('Ingredient filter: the search finds a food by its other names, as the header search does', async () => {
  await withHost(async (host) => {
    const state = makeState({ viewLevel: 'individual', ingredientFilter: { excludedIds: [] } });
    mountIngredientFilter(host, { state, ingredients: SAMPLE_INGREDIENTS });
    const search = host.querySelector('.ingredient-filter-search');
    const shownLeaves = () => Array.from(host.querySelectorAll('.filter-leaf'))
      .filter(li => !li.hidden && !li.closest('[hidden]')).map(li => li.dataset.id).sort();
    const type = (text) => {
      search.value = text;
      search.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const count = () => host.querySelector('.ingredient-filter-count').textContent;

    type('jasmine');
    assertEqual(shownLeaves(), ['white-rice'], 'an alias finds its food');
    assertEqual(count(), '1 found');
    type('boneless thigh fillet');
    assertEqual(shownLeaves(), ['chicken-thigh'], 'so does a longer one');
    type('thigh boneless');
    assertEqual(shownLeaves(), ['chicken-thigh'], 'in any word order');
    type('cken');
    assertEqual(shownLeaves(), ['chicken-breast', 'chicken-thigh'], 'part of a longer word still finds the food');
    type('Beta');
    assertEqual(shownLeaves(), ['brown-rice', 'white-rice'], 'a category name shows the foods under it');
    type('nothing like this');
    assertEqual(count(), '0 found');
    type('');
    assertEqual(count(), `${SAMPLE_INGREDIENTS.length} of ${SAMPLE_INGREDIENTS.length} checked`, 'a cleared box counts the checked foods');
  });
});

test('Ingredient filter: a "Right now" line says what the tree means at Meals level', async () => {
  await withHost(async (host) => {
    const ids = SAMPLE_INGREDIENTS.map(f => f.id);
    const state = makeState({ viewLevel: 'meal', ingredientFilter: { excludedIds: [] } });
    mountIngredientFilter(host, { state, ingredients: SAMPLE_INGREDIENTS });
    const reading = host.querySelector('.ingredient-filter-reading');
    const row = host.querySelector('.filter-modes-row');
    const text = () => (reading.hidden ? null : reading.textContent);
    const uncheck = (excludedIds) => state.set({ ingredientFilter: { excludedIds } });

    assertEqual(text(), null, 'nothing to say while every food is checked');
    assert(row.classList.contains('is-idle'), 'the switches are marked idle while they have nothing to act on');

    // One of four unchecked: the rule reads it as "not this one".
    assertEqual(ingredientFilterIntent(1, ids.length), 'avoid');
    uncheck(['white-rice']);
    assert(/meals that list the unchecked food are hidden/i.test(text()), `one unchecked food: ${text()}`);
    assert(row.classList.contains('is-idle'), 'the switches do not apply to this reading');

    // An id that is no longer in the data unchecks nothing.
    uncheck(['no-longer-a-food']);
    assertEqual(text(), null, 'an unknown id is not counted');

    // Most unchecked: the tree is read as "what I have".
    assertEqual(ingredientFilterIntent(3, ids.length), 'have');
    uncheck(ids.filter(id => id !== 'chicken-breast'));
    assert(/shown when it uses the checked food\./i.test(text()), `one checked food: ${text()}`);
    assert(!row.classList.contains('is-idle'), 'now the switches are in force');

    uncheck(ids.slice(2));   // two foods still checked
    assert(/at least one of the 2 checked foods/i.test(text()), `OR: ${text()}`);
    state.set({ ingredientFilterMatch: 'all' });
    assert(/all 2 checked foods\./i.test(text()), `AND: ${text()}`);
    state.set({ ingredientFilterScope: 'all' });
    assert(/all 2 checked foods and nothing else/i.test(text()), `AND, no others: ${text()}`);
    state.set({ ingredientFilterMatch: 'any' });
    assert(/nothing but checked foods/i.test(text()), `OR, no others: ${text()}`);

    // Nothing checked at all: the sentence follows what the rule does then.
    state.set({ ingredientFilterScope: 'any' });
    uncheck(ids);
    for (const match of ['any', 'all']) {
      state.set({ ingredientFilterMatch: match });
      const shown = mealPassesIngredientFilter(['some-food'], {
        intent: 'have', checked: new Set(), unchecked: new Set(['some-food']), match, scope: 'any',
      });
      assert(/no food is checked/i.test(text()), `nothing checked, ${match}: ${text()}`);
      assertEqual(/every meal is shown/i.test(text()), shown === true,
        `nothing checked, Combine ${match}: the line agrees with the rule (${text()})`);
    }

    state.set({ viewLevel: 'individual' });
    assertEqual(text(), null, 'no reading line at Ingredients level');
  });
});

test('Ingredient filter: at Categories level the line names a switch that is in force', async () => {
  await withHost(async (host) => {
    const ids = SAMPLE_INGREDIENTS.map(f => f.id);
    const categories = new Set(SAMPLE_INGREDIENTS.map(f => f.category));
    const state = makeState({ viewLevel: 'category', ingredientFilter: { excludedIds: [] } });
    mountIngredientFilter(host, { state, ingredients: SAMPLE_INGREDIENTS });
    const reading = host.querySelector('.ingredient-filter-reading');
    const text = () => (reading.hidden ? null : reading.textContent);

    const row = host.querySelector('.filter-modes-row');
    state.set({ ingredientFilterMatch: 'all' });
    assertEqual(text(), null, 'with nothing unchecked the switches do nothing');

    // A few foods unchecked read as "not these": the switches do not act at
    // this level then, and the line says so.
    assertEqual(ingredientFilterIntent(1, ids.length), 'avoid');
    state.set({ ingredientFilter: { excludedIds: ['chicken-thigh'] } });
    assert(/hidden once every food in it is unchecked/i.test(text()) && /most foods are unchecked/i.test(text()),
      `AND with one food unchecked: ${text()}`);
    assert(row.classList.contains('is-idle'), 'the switches are marked idle');
    assert(/most foods are unchecked/i.test(host.querySelector('.filter-match-toggle').title),
      'the Combine hover text says when it acts');
    assert(/most foods/i.test(host.querySelector('.ingredient-filter-help').textContent), 'and so does the help line');

    // Half or more unchecked read as "what I have": the switches act. Two
    // categories keep a checked food.
    assertEqual(ingredientFilterIntent(2, ids.length), 'have');
    state.set({ ingredientFilter: { excludedIds: ['chicken-thigh', 'white-rice'] } });
    assert(/all 2 categories with a checked food/.test(text()), `AND: ${text()}`);
    assert(!row.classList.contains('is-idle'), 'the switches are in force');
    assert(categories.size > 2, 'the sample has more categories than are left checked');
    state.set({ ingredientFilterMatch: 'any' });
    assertEqual(text(), null, 'the default switches add nothing to say');

    state.set({ ingredientFilterScope: 'all' });
    assert(/hidden when one of its categories has no checked food/i.test(text()), `not allowed: ${text()}`);

    // Only one category keeps a checked food.
    state.set({ ingredientFilterMatch: 'all', ingredientFilter: { excludedIds: ids.filter(id => !id.startsWith('chicken')) } });
    assert(/the one category with a checked food/i.test(text()), `AND, one category left: ${text()}`);

    state.set({ ingredientFilter: { excludedIds: ids } });
    assert(/every dot is hidden/i.test(text()), `nothing checked: ${text()}`);
  });
});

// --- Active filters ---------------------------------------------------

test('Active filters: a threshold gets a chip only for a handle pulled inside its default', async () => {
  await withHost(async (host) => {
    const [first, second] = NUTRIENT_FIELDS;
    const every = (min, max) => Object.fromEntries(NUTRIENT_FIELDS.map(n => [n, { min, max }]));
    const state = makeState({ nutrientUnit: 'serving', thresholds: every(0, 100), thresholdsServing: every(0, 40) });
    mountActiveFilters(host, {
      state, ingredients: [], ranges: every(0, 90),
      defaultThresholdsMap: every(0, 100), defaultThresholdsMapServing: every(0, 40),
    });
    const labels = () => texts(host.querySelectorAll('.active-filter-chip[data-kind="threshold"] .active-filter-chip-label'));
    const remove = (nutrient) => host
      .querySelector(`.active-filter-chip[data-kind="threshold"][data-value="${nutrient}"] .active-filter-chip-x`).click();
    const setServing = (nutrient, window) =>
      state.set({ thresholdsServing: { ...state.get('thresholdsServing'), [nutrient]: window } });
    const meta = NUTRIENT_META[first];

    assertEqual(labels(), [], 'no chip while every slider rests at its default');
    assert(host.querySelector('.active-filters-empty'), 'and the panel says nothing is filtering');

    // What a large user meal leaves behind: the track is stretched and the
    // untouched upper handle rests past the default.
    setServing(first, { min: 0, max: 55 });
    assertEqual(labels(), [], 'a window wider than the default is not a filter');
    setServing(first, { min: 0, max: 40 - 1e-9 });
    assertEqual(labels(), [], 'neither is a handle within rounding of its default');

    setServing(first, { min: 5, max: 55 });
    assertEqual(labels(), [`${meta.label} ≥ ${meta.format(5)} /serv`], 'the chip names the raised minimum only');
    remove(first);
    assertEqual(state.get('thresholdsServing')[first], { min: 0, max: 55 },
      'its × puts the minimum back and leaves the stretched maximum where it rests');
    assertEqual(labels(), []);

    setServing(first, { min: 0, max: 30 });
    assertEqual(labels(), [`${meta.label} ≤ ${meta.format(30)} /serv`], 'a lowered maximum');
    setServing(first, { min: 5, max: 30 });
    assertEqual(labels(), [`${meta.label}: ${meta.format(5)}–${meta.format(30)} /serv`], 'both handles moved');
    remove(first);
    assertEqual(state.get('thresholdsServing')[first], { min: 0, max: 40 }, 'both handles go back to the default');

    // Each unit has its own set of thresholds; the chips show the one in use.
    const other = NUTRIENT_META[second];
    state.set({ thresholds: { ...state.get('thresholds'), [second]: { min: 10, max: 100 } } });
    assertEqual(labels(), [], 'a per-100 g threshold has no chip while the unit is per serving');
    state.set({ nutrientUnit: '100g' });
    assertEqual(labels(), [`${other.label} ≥ ${other.format(10)}`], 'it shows, without the per-serving suffix, in its own unit');

    // "Clear all" resets both units: moved handles go back, a stretched one stays.
    setServing(first, { min: 5, max: 55 });
    host.querySelector('.active-filters-clear').click();
    assertEqual(state.get('thresholds')[second], { min: 0, max: 100 });
    assertEqual(state.get('thresholdsServing')[first], { min: 0, max: 55 });
    assertEqual(labels(), []);
    state.set({ nutrientUnit: 'serving' });
    assertEqual(labels(), [], 'no threshold chip in either unit after Clear all');
  });
});
