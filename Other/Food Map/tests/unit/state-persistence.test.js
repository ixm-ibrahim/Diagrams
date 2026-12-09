import { test, assert, assertEqual, assertThrows } from '../lib/harness.js';
import {
  PERSISTABLE_KEYS, USER_DATA_KEYS, IMPORT_MODES,
  sanitizeSnapshot, snapshotPersistable, applySnapshot,
  hydratePatch, savePersisted, attachAutoSave, pauseAutoSave, resumeAutoSave,
  clearPersisted, exportJson, importJson, inspectImport, mergeUserMeals,
  takeInFromStorage,
} from '../../src/core/persistence.js';
import { DIETARY_RESTRICTIONS } from '../../src/core/restrictions.js';
import { INITIAL_STATE } from '../../src/state-shape.js';
import { NUTRIENT_FIELDS, NUTRIENT_DEFAULTS } from '../../src/data/schema.js';
import { KETO_DEFAULTS, RULE_FILTER_KEYS, resolveKetoSettings } from '../../src/core/keto.js';

const BLOB_KEY = 'foodMap.state.v1';
const MEALS_KEY = 'foodMap.userMeals';
const PLAN_KEY = 'foodMap.dayPlan';
const MARKUP = '<img src=x onerror="alert(1)">';

// ----- Helpers ---------------------------------------------------------------

const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/* Same key order regardless of how an object was built, so two values can be
 * compared as JSON. */
function canon(value) {
  if (Array.isArray(value)) return value.map(canon);
  if (isRecord(value)) {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canon(value[key]);
    return out;
  }
  return value;
}
function assertSame(actual, expected, message = '') {
  assertEqual(canon(actual), canon(expected), message);
}

/* A stand-in for src/state.js with the same notify-on-change behaviour. */
function makeState(initial = {}) {
  const data = { ...initial };
  const subs = [];
  return {
    setCalls: [],
    get: (key) => (key === undefined ? data : data[key]),
    set(patch) {
      this.setCalls.push(patch);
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
      subs.push(sub);
      return () => subs.splice(subs.indexOf(sub), 1);
    },
  };
}

/* main.js keeps state.axes and the slot of the unit in use in step with these
 * two subscriptions, registered in this order. */
function attachAxesMirror(state) {
  let mirrorUnit = state.get('nutrientUnit') || '100g';
  state.subscribe(s => s.axes, (axes) => {
    if (!axes) return;
    const slot = mirrorUnit === 'serving' ? 'axesServing' : 'axes100g';
    if (state.get(slot) !== axes) state.set({ [slot]: axes });
  });
  state.subscribe(s => s.nutrientUnit, (unit) => {
    mirrorUnit = unit || '100g';
    const incoming = mirrorUnit === 'serving' ? state.get('axesServing') : state.get('axes100g');
    if (incoming && incoming !== state.get('axes')) state.set({ axes: incoming });
  });
}

/* Run `body` with only the given foodMap.* entries in localStorage, then put
 * back whatever was there: every unit test file shares one page. */
async function withStorage(entries, body) {
  const appKeys = () => {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('foodMap.')) keys.push(key);
    }
    return keys;
  };
  const before = Object.fromEntries(appKeys().map(key => [key, localStorage.getItem(key)]));
  appKeys().forEach(key => localStorage.removeItem(key));
  try {
    for (const [key, value] of Object.entries(entries)) {
      localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    }
    return await body();
  } finally {
    resumeAutoSave();
    appKeys().forEach(key => localStorage.removeItem(key));
    for (const [key, value] of Object.entries(before)) localStorage.setItem(key, value);
  }
}

const stored = (key) => {
  const raw = localStorage.getItem(key);
  return raw === null ? null : JSON.parse(raw);
};

/* Run `body` with localStorage refusing, the way a full store does, any
 * value longer than limits[key] characters. Keys without a limit behave
 * normally. */
async function withStorageLimits(limits, body) {
  const original = Storage.prototype.setItem;
  Storage.prototype.setItem = function setItem(key, value) {
    if (Object.prototype.hasOwnProperty.call(limits, key) && String(value).length > limits[key]) {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    }
    return original.call(this, key, value);
  };
  try {
    return await body();
  } finally {
    Storage.prototype.setItem = original;
  }
}

const withoutLists = (snapshot) => {
  const settings = { ...snapshot };
  for (const key of USER_DATA_KEYS) delete settings[key];
  return settings;
};

function axesFor(max) {
  return NUTRIENT_FIELDS.slice(0, 3).map(nutrient => ({
    nutrient,
    direction: NUTRIENT_DEFAULTS[nutrient].direction,
    orientation: NUTRIENT_DEFAULTS[nutrient].orientation,
    constraint: { min: 0, max },
  }));
}

function nutrientMap(make) {
  return Object.fromEntries(NUTRIENT_FIELDS.map((nutrient, i) => [nutrient, make(nutrient, i)]));
}

const MEAL_A = {
  id: 'ws-meal-a', name: 'Eggs and butter',
  ingredients: [{ ingredientId: 'egg-whole', grams: 150 }, { ingredientId: 'butter', grams: 14 }],
  servings: 2, yield_grams: 150, tags: ['breakfast'], notes: 'Scrambled.',
};
const MEAL_B = { id: 'ws-meal-b', name: 'Remix', ingredient_categories: ['Poultry', 'Leafy greens'], ingredients: [] };

/* One well-formed value for every saved key. A key added to PERSISTABLE_KEYS
 * without an entry here fails the coverage test below, which is the point:
 * it forces the new key to get a check and a sample together. */
function validSnapshot() {
  const axes = axesFor(100);
  return {
    version: 1,
    theme: 'dark',
    leftRailOpen: false, rightRailOpen: true,
    legendOpen: false, axisControlsOpen: true, activeFiltersOpen: false,
    viewLevel: 'meal', categoryGroupBy: 'subcategory', view: 'table',
    cameraMode: 'orthographic', nutrientUnit: '100g',
    colorScheme: 'food_group', legendHidden: { rgb: ['dairy'], food_group: ['Grains'] },
    axes, axes100g: axes, axesServing: axesFor(200),
    sizeAxis: { enabled: true, nutrient: NUTRIENT_FIELDS[4], constraint: { min: 0, max: 10 } },
    nutrientPrefs: nutrientMap((nutrient, i) => ({
      direction: NUTRIENT_DEFAULTS[nutrient].direction,
      orientation: NUTRIENT_DEFAULTS[nutrient].orientation,
      constraint: { min: 0, max: 50 },
      // The axis picker adds a per-serving window once a nutrient has been
      // on an axis in that unit, so some entries have one and some do not.
      ...(i % 2 === 0 ? { constraintServing: { min: 0, max: 25 } } : {}),
    })),
    axisLabelsVisible: false, zoomAnchor: 'left',
    tableColumns: { category: true, subcategory: false, composite: true },
    compositeWeights: nutrientMap((_, i) => (i % 3) * 0.5),
    tableSort: { column: NUTRIENT_FIELDS[0], direction: 'desc' },
    ingredientFilter: { excludedIds: ['white-sugar'] },
    ingredientFilterMatch: 'all', ingredientFilterScope: 'all',
    categoryFilter: { included: ['Poultry'], excluded: ['Flours'] },
    categoryFilterMatch: 'all', categoryFilterScope: 'any',
    foodGroupFilter: { included: [], excluded: ['Grains'] },
    foodGroupFilterMatch: 'any', foodGroupFilterScope: 'all',
    tagFilter: ['high-protein'], tagFilterMatch: 'all', tagFilterScope: 'any',
    dietFilter: { included: ['keto'] }, cuisineFilter: { included: ['Italian'] },
    dietCuisineFilterMatch: 'any', dietCuisineFilterScope: 'all',
    restrictions: ['halal', 'gluten_free'],
    ruleFilters: [RULE_FILTER_KEYS[0]],
    mealSources: { curated: true, cookbook: false, mine: true, corpus: false },
    mealComposition: { added: ['Leafy greens'], removed: ['Bread & rolls'] },
    thresholds: nutrientMap(() => ({ min: 0, max: 40 })),
    thresholdsServing: nutrientMap(() => ({ min: 1, max: 1 })),
    thresholdMode: 'score', nutrientProfileMode: 'widest',
    ketoSettings: { dailyNetCarbs: 30 },
    ketoView: true,
    ketoViewSnapshot: { nutrientUnit: '100g', viewLevel: 'individual', ruleFilters: [], ketoView: false },
    userMeals: [MEAL_A, MEAL_B],
    remixMode: 'category', mealsCuratedOpen: true, mealsUserOpen: true,
    dayPlan: { entries: [
      { id: 'd1', refType: 'ingredient', refId: 'egg-whole', servings: 2 },
      { id: 'd2', refType: 'meal', refId: 'ws-meal-a', servings: 0.5 },
    ] },
    dayTargets: { net_carbs: 25, protein: 120, calories: null, fiber: 30, sodium: null, potassium: 3500, magnesium: 400 },
  };
}

// ----- An independent description of a clean patch ----------------------------

const ENUMS = {
  theme: ['light', 'dark', 'auto'],
  viewLevel: ['individual', 'category', 'meal'],
  categoryGroupBy: ['food_group', 'category', 'subcategory'],
  view: ['3d', 'table'],
  cameraMode: ['perspective', 'orthographic'],
  nutrientUnit: ['100g', 'serving'],
  colorScheme: ['rgb', 'food_group'],
  zoomAnchor: ['left', 'center', 'right'],
  thresholdMode: ['filter', 'score'],
  nutrientProfileMode: ['narrowest', 'widest'],
  remixMode: ['category', 'ingredient'],
};
for (const key of PERSISTABLE_KEYS) {
  if (/(Match|Scope)$/.test(key)) ENUMS[key] = ['any', 'all'];
}
const FLAGS = [
  'leftRailOpen', 'rightRailOpen', 'legendOpen', 'axisControlsOpen', 'activeFiltersOpen',
  'axisLabelsVisible', 'ketoView', 'mealsCuratedOpen', 'mealsUserOpen',
];

const isTextList = (v) => Array.isArray(v) && v.every(s => typeof s === 'string' && s !== '');
const isSpan = (v) => isRecord(v) && Number.isFinite(v.min) && Number.isFinite(v.max) && Number.isFinite(v.max - v.min);
const isWindow = (v) => isSpan(v) && v.min < v.max;
const isRange = (v) => isSpan(v) && v.min <= v.max;
const isAxisEntry = (v) => isRecord(v)
  && ['min', 'max'].includes(v.direction) && ['ascending', 'descending'].includes(v.orientation)
  && (v.constraint === null || isWindow(v.constraint));

function axesProblem(v) {
  if (!Array.isArray(v) || v.length !== 3) return 'not three axes';
  if (!v.every(a => isAxisEntry(a) && NUTRIENT_FIELDS.includes(a.nutrient))) return 'bad axis entry';
  if (new Set(v.map(a => a.nutrient)).size !== 3) return 'repeated nutrient';
  return null;
}

function mealProblem(meal) {
  if (!isRecord(meal)) return 'meal is not an object';
  if (typeof meal.id !== 'string' || meal.id === '') return 'meal without a string id';
  if (typeof meal.name !== 'string' || meal.name.trim() === '') return 'meal without a name';
  if (!Array.isArray(meal.ingredients)) return 'meal without an ingredient list';
  for (const row of meal.ingredients) {
    if (!isRecord(row) || typeof row.ingredientId !== 'string' || row.ingredientId === '') return 'row without an ingredient id';
    if (typeof row.grams !== 'number' || !Number.isFinite(row.grams) || !(row.grams > 0)) return `grams ${String(row.grams)}`;
  }
  if ('servings' in meal && !(typeof meal.servings === 'number' && Number.isFinite(meal.servings) && meal.servings >= 1)) return 'bad servings';
  if ('yield_grams' in meal && !(typeof meal.yield_grams === 'number' && Number.isFinite(meal.yield_grams) && meal.yield_grams > 0)) return 'bad yield';
  for (const field of ['tags', 'ingredient_categories', 'example_ingredients', 'contains']) {
    if (field in meal && !isTextList(meal[field])) return `bad ${field}`;
  }
  for (const field of ['notes', 'serving_label', 'cuisine', 'url']) {
    if (field in meal && typeof meal[field] !== 'string') return `bad ${field}`;
  }
  if ('url' in meal && /^\s*(javascript|data|vbscript):/i.test(meal.url.replace(/[\x00-\x20]/g, ''))) return 'script url';
  return null;
}

/* Every way `patch` falls short of "safe to hand to state.set()". */
function problems(patch, { nested = false } = {}) {
  const found = [];
  const bad = (key, why) => found.push(`${key}: ${why}`);
  if (!isRecord(patch)) return ['patch is not an object'];
  for (const [key, value] of Object.entries(patch)) {
    if (!PERSISTABLE_KEYS.includes(key)) { bad(key, 'is not a saved key'); continue; }
    if (value === undefined) { bad(key, 'is undefined'); continue; }
    if (ENUMS[key]) { if (!ENUMS[key].includes(value)) bad(key, `unexpected value ${JSON.stringify(value)}`); continue; }
    if (FLAGS.includes(key)) { if (typeof value !== 'boolean') bad(key, 'not a boolean'); continue; }
    switch (key) {
      case 'axes': case 'axes100g': case 'axesServing': {
        const why = axesProblem(value);
        if (why) bad(key, why);
        break;
      }
      case 'sizeAxis':
        if (!isRecord(value) || typeof value.enabled !== 'boolean'
            || !(value.nutrient === null || NUTRIENT_FIELDS.includes(value.nutrient))
            || !(value.constraint === null || isWindow(value.constraint))
            || (value.enabled && (value.nutrient === null || value.constraint === null))) bad(key, 'bad shape');
        break;
      case 'nutrientPrefs':
        if (!isRecord(value) || !Object.entries(value).every(([n, e]) => NUTRIENT_FIELDS.includes(n) && isAxisEntry(e)
            && (!('constraintServing' in e) || isWindow(e.constraintServing)))) bad(key, 'bad entry');
        break;
      case 'thresholds': case 'thresholdsServing':
        if (!isRecord(value) || !Object.entries(value).every(([n, r]) => NUTRIENT_FIELDS.includes(n) && isRange(r))) bad(key, 'bad range');
        break;
      case 'legendHidden':
        if (!isRecord(value) || !isTextList(value.rgb) || !isTextList(value.food_group)
            || !Object.values(value).every(isTextList)) bad(key, 'bad lists');
        break;
      case 'tableColumns':
        if (!isRecord(value) || !Object.values(value).every(v => typeof v === 'boolean')) bad(key, 'non-boolean column');
        break;
      case 'compositeWeights':
        if (!isRecord(value) || !Object.values(value).every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0)) bad(key, 'bad weight');
        break;
      case 'tableSort':
        if (!(value === null || (isRecord(value) && typeof value.column === 'string' && value.column
            && ['asc', 'desc'].includes(value.direction)))) bad(key, 'bad sort');
        break;
      case 'ingredientFilter':
        if (!isRecord(value) || !isTextList(value.excludedIds)) bad(key, 'bad list');
        break;
      case 'categoryFilter': case 'foodGroupFilter':
        if (!isRecord(value) || !isTextList(value.included) || !isTextList(value.excluded)) bad(key, 'bad lists');
        break;
      case 'dietFilter': case 'cuisineFilter':
        if (!isRecord(value) || !isTextList(value.included)) bad(key, 'bad list');
        break;
      case 'mealComposition':
        if (!isRecord(value) || !isTextList(value.added) || !isTextList(value.removed)) bad(key, 'bad lists');
        break;
      case 'tagFilter':
        if (!isTextList(value)) bad(key, 'not a list of strings');
        break;
      case 'restrictions':
        if (!Array.isArray(value) || !value.every(k => DIETARY_RESTRICTIONS.some(r => r.key === k))
            || new Set(value).size !== value.length) bad(key, 'unknown or repeated restriction');
        break;
      case 'ruleFilters':
        if (!Array.isArray(value) || !value.every(k => RULE_FILTER_KEYS.includes(k))
            || new Set(value).size !== value.length) bad(key, 'unknown or repeated rule');
        break;
      case 'mealSources':
        if (!isRecord(value) || !Object.values(value).every(v => typeof v === 'boolean')
            || !Object.keys(INITIAL_STATE.mealSources).every(k => k in value)) bad(key, 'bad flags');
        break;
      case 'ketoSettings':
        if (value !== null) {
          const resolved = isRecord(value) ? resolveKetoSettings(value) : null;
          if (!resolved || !Object.entries(value).every(([k, v]) => k in KETO_DEFAULTS && resolved[k] === v)) bad(key, 'not resolved overrides');
        }
        break;
      case 'ketoViewSnapshot':
        if (value !== null) {
          if (nested) bad(key, 'snapshot inside a snapshot');
          else {
            for (const p of problems(value, { nested: true })) bad(key, p);
            for (const excluded of ['userMeals', 'dayPlan', 'ketoSettings', 'dayTargets', 'ketoViewSnapshot']) {
              if (excluded in value) bad(key, `carries ${excluded}`);
            }
            if ('ketoView' in value && value.ketoView !== false) bad(key, 'would switch the view on');
          }
        }
        break;
      case 'userMeals':
        if (!Array.isArray(value)) { bad(key, 'not a list'); break; }
        for (const meal of value) { const why = mealProblem(meal); if (why) bad(key, why); }
        if (new Set(value.map(m => m && m.id)).size !== value.length) bad(key, 'repeated id');
        break;
      case 'dayPlan': {
        if (!isRecord(value) || !Array.isArray(value.entries)) { bad(key, 'no entries list'); break; }
        const ids = value.entries.map(e => String(e && e.id));
        if (new Set(ids).size !== ids.length) bad(key, 'repeated entry id');
        for (const e of value.entries) {
          if (!isRecord(e) || !['ingredient', 'meal'].includes(e.refType) || typeof e.refId !== 'string' || !e.refId
              || typeof e.servings !== 'number' || !Number.isFinite(e.servings) || !(e.servings > 0)
              || !(typeof e.id === 'string' ? e.id !== '' : Number.isFinite(e.id))) bad(key, `bad entry ${JSON.stringify(e)}`);
        }
        break;
      }
      case 'dayTargets':
        if (!(value === null || (isRecord(value) && Object.values(value).every(
          v => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0))))) bad(key, 'bad target');
        break;
      default:
        bad(key, 'the test has no description of this key');
    }
  }
  return found;
}

function assertClean(patch, context) {
  assertEqual(problems(patch), [], context);
}

const JUNK = [
  null, undefined, true, false, 0, -1, 5, 1e308, NaN, Infinity, -Infinity,
  '', 'x', MARKUP, '__proto__', 'javascript:alert(1)',
  [], [null], [1, 'a', {}, MARKUP], [[['deep']]],
  {}, { min: 'a', max: 2 }, { min: 5, max: 1 }, { min: -1e308, max: 1e308 },
  { entries: 'x' }, { included: 7, excluded: MARKUP },
  { a: { b: { c: [] } } }, { id: 7 }, { nutrient: MARKUP },
];

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/* Replace one value somewhere inside `value` with junk. */
function corrupt(value, random) {
  const junk = () => JUNK[Math.floor(random() * JUNK.length)];
  if (Array.isArray(value) && value.length > 0 && random() < 0.8) {
    const copy = value.slice();
    const i = Math.floor(random() * copy.length);
    copy[i] = corrupt(copy[i], random);
    return copy;
  }
  if (isRecord(value) && Object.keys(value).length > 0 && random() < 0.8) {
    const keys = Object.keys(value);
    const key = keys[Math.floor(random() * keys.length)];
    return { ...value, [key]: corrupt(value[key], random) };
  }
  return junk();
}

// ----- State shape and key list ------------------------------------------------

test('every saved key is described in the state shape', () => {
  for (const key of PERSISTABLE_KEYS) {
    assert(Object.prototype.hasOwnProperty.call(INITIAL_STATE, key), `${key} is missing from INITIAL_STATE`);
  }
  assertEqual(new Set(PERSISTABLE_KEYS).size, PERSISTABLE_KEYS.length, 'no key is listed twice');
});

test('the new keys exist with their defaults, saved or session-only as intended', () => {
  assertEqual(INITIAL_STATE.ruleFilters, []);
  assertEqual(INITIAL_STATE.ketoSettings, null);
  assertEqual(INITIAL_STATE.ketoView, false);
  assertEqual(INITIAL_STATE.ketoViewSnapshot, null);
  assertEqual(INITIAL_STATE.dayPlan, { entries: [] });
  assertEqual(INITIAL_STATE.dayTargets, null);
  assertSame(INITIAL_STATE.mealSources, { curated: true, cookbook: true, mine: true, corpus: false });
  assertEqual(INITIAL_STATE.tableSort, null);
  assertEqual(INITIAL_STATE.mealDataVersion, 0);
  for (const key of ['ruleFilters', 'ketoSettings', 'ketoView', 'ketoViewSnapshot', 'dayPlan', 'dayTargets', 'mealSources', 'tableSort']) {
    assert(PERSISTABLE_KEYS.includes(key), `${key} is saved`);
  }
  for (const key of ['mealDataVersion', 'mealDraft', 'selectedIngredientId', 'ingredients', 'mealFilters']) {
    assert(!PERSISTABLE_KEYS.includes(key), `${key} is not saved`);
  }
  assertEqual(USER_DATA_KEYS.slice().sort(), ['dayPlan', 'userMeals']);
});

test('the "Saved" notes in the state shape say exactly which keys are saved', async () => {
  const response = await fetch('/src/state-shape.js', { cache: 'no-store' });
  assert(response.ok, 'state-shape.js can be read');
  const lines = (await response.text()).split(/\r?\n/);
  const start = lines.findIndex(line => /^export const INITIAL_STATE = \{/.test(line));
  assert(start >= 0, 'INITIAL_STATE is declared at the top level');

  /* A key's note is the comment block directly above it; keys listed one
   * after another under a single block share that block. */
  const notedAsSaved = new Map();
  let comment = [];
  let afterKey = false;
  for (const line of lines.slice(start + 1)) {
    if (/^\};/.test(line)) break;
    const key = /^ {2}([A-Za-z_$][\w$]*):/.exec(line);
    if (key) {
      notedAsSaved.set(key[1], /^Saved\b/.test(comment.join(' ').trim()));
      afterKey = true;
    } else if (/^ {2}\/\//.test(line)) {
      if (afterKey) comment = [];
      afterKey = false;
      comment.push(line.replace(/^ {2}\/\/ ?/, ''));
    } else if (line.trim() === '') {
      comment = [];
      afterKey = false;
    }
  }

  assertEqual([...notedAsSaved.keys()].sort(), Object.keys(INITIAL_STATE).sort(), 'every key of INITIAL_STATE was found in the source');
  for (const [key, saved] of notedAsSaved) {
    assertEqual(saved, PERSISTABLE_KEYS.includes(key),
      `${key}: its comment ${saved ? 'says "Saved"' : 'does not say "Saved"'} and PERSISTABLE_KEYS ${PERSISTABLE_KEYS.includes(key) ? 'has it' : 'does not have it'}`);
  }
});

test('the defaults in the state shape are themselves clean', () => {
  const defaults = {};
  for (const key of PERSISTABLE_KEYS) {
    if (INITIAL_STATE[key] !== undefined && INITIAL_STATE[key] !== null) defaults[key] = INITIAL_STATE[key];
  }
  const patch = sanitizeSnapshot(defaults);
  for (const key of Object.keys(defaults)) {
    assertSame(patch[key], defaults[key], `default of ${key} survives its own check`);
  }
});

test('every saved key has a check: a well-formed snapshot comes back whole and unchanged', () => {
  const sample = validSnapshot();
  for (const key of PERSISTABLE_KEYS) {
    assert(key in sample, `the test sample has no value for ${key}`);
  }
  const { version, ...sampleState } = sample;
  assertEqual(version, 1);
  assertClean(sampleState, 'the sample itself');
  const patch = sanitizeSnapshot(sample);
  assertEqual(Object.keys(patch).sort(), PERSISTABLE_KEYS.slice().sort());
  for (const key of PERSISTABLE_KEYS) assertSame(patch[key], sample[key], key);
  assert(!('version' in patch), 'the version number is not state');
});

test('sanitizing is idempotent and does not modify its input', () => {
  const sample = validSnapshot();
  const frozenCopy = JSON.stringify(sample);
  const once = sanitizeSnapshot(sample);
  assertEqual(JSON.stringify(sample), frozenCopy, 'input untouched');
  assertSame(sanitizeSnapshot(once), once);
});

// ----- Hostile input ------------------------------------------------------------

test('things that are not snapshots give an empty patch', () => {
  for (const junk of [null, undefined, 5, 'x', MARKUP, [], [validSnapshot()], true, NaN]) {
    assertEqual(sanitizeSnapshot(junk), {}, String(junk));
  }
  assertEqual(sanitizeSnapshot({ notAKey: 1, selectedIngredientId: 'x', __proto__: { theme: 'dark' } }), {});
});

test('junk in place of any single key drops that key and nothing else', () => {
  const sample = validSnapshot();
  for (const key of PERSISTABLE_KEYS) {
    for (const junk of JUNK) {
      let patch;
      try {
        patch = sanitizeSnapshot({ ...sample, [key]: junk });
      } catch (err) {
        throw new Error(`${key} = ${String(junk)} threw: ${err.message}`);
      }
      assertClean(patch, `${key} = ${JSON.stringify(junk) || String(junk)}`);
      for (const other of PERSISTABLE_KEYS) {
        // The two axis slots and the legacy lift are tied to other keys by design.
        if (other === key || /^axes/.test(other) || /^axes/.test(key)) continue;
        assertSame(patch[other], sample[other], `${other} unaffected by junk in ${key}`);
      }
    }
  }
});

test('randomly corrupted snapshots never throw and always come out clean', () => {
  const random = seededRandom(20261111);
  const sample = validSnapshot();
  for (let round = 0; round < 400; round++) {
    const blob = { version: 1 };
    for (const key of PERSISTABLE_KEYS) {
      const roll = random();
      if (roll < 0.25) continue;
      blob[key] = roll < 0.5 ? sample[key] : corrupt(sample[key], random);
    }
    let direct;
    let viaJson;
    try {
      direct = sanitizeSnapshot(blob);
      // What storage or a file would actually deliver: NaN and undefined do
      // not survive JSON, 1e999 arrives as Infinity.
      viaJson = sanitizeSnapshot(JSON.parse(JSON.stringify(blob).replace(/1e\+?308/g, '1e999')));
    } catch (err) {
      throw new Error(`round ${round} threw: ${err.stack || err.message}`);
    }
    assertClean(direct, `round ${round}, direct`);
    assertClean(viaJson, `round ${round}, through JSON`);
    assertSame(sanitizeSnapshot(direct), direct, `round ${round} is stable`);
  }
});

test('enums and flags: anything outside the allowed values is dropped', () => {
  const patch = sanitizeSnapshot({
    theme: 'neon', viewLevel: MARKUP, view: 3, cameraMode: null, nutrientUnit: 'cup',
    colorScheme: ['rgb'], categoryGroupBy: {}, zoomAnchor: 'middle', remixMode: true,
    ingredientFilterMatch: 'ANY', tagFilterScope: 1, nutrientProfileMode: '',
    leftRailOpen: 'yes', legendOpen: 1, ketoView: 'true', axisLabelsVisible: null,
  });
  assertEqual(patch, {});
  assertEqual(sanitizeSnapshot({ thresholdMode: 'highlight' }).thresholdMode, 'filter', 'the removed mode maps to filter');
  assertEqual(sanitizeSnapshot({ thresholdMode: MARKUP }).thresholdMode, 'filter');
  assertEqual(sanitizeSnapshot({ thresholdMode: 'score' }).thresholdMode, 'score');
});

test('lists of strings stay lists of strings; restrictions keep only names the filter knows', () => {
  const patch = sanitizeSnapshot({
    restrictions: ['halal', 5, null, '', MARKUP, ['x'], { a: 1 }, 'halal'],
    tagFilter: 'high-protein',
    ingredientFilter: { excludedIds: [1, 'egg-whole', null] },
    categoryFilter: { included: 'Poultry', excluded: ['Flours', 3] },
    foodGroupFilter: {},
    dietFilter: { included: [true, 'keto'] },
    cuisineFilter: null,
    mealComposition: { added: 5 },
    legendHidden: { rgb: 5, food_group: ['Grains', 2], extra: ['kept'], bad: 'x' },
  });
  assertEqual(patch.restrictions, ['halal'], 'an unknown name would be shown as in force while hiding nothing');
  assert(!('tagFilter' in patch), 'a string is not a list');
  assertEqual(patch.ingredientFilter, { excludedIds: ['egg-whole'] });
  assertSame(patch.categoryFilter, { included: [], excluded: ['Flours'] });
  assertSame(patch.foodGroupFilter, { included: [], excluded: [] });
  assertEqual(patch.dietFilter, { included: ['keto'] });
  assert(!('cuisineFilter' in patch));
  assertSame(patch.mealComposition, { added: [], removed: [] });
  assertSame(patch.legendHidden, { rgb: [], food_group: ['Grains'], extra: ['kept'] });
});

test('thresholds keep only finite ranges with min ≤ max, for known nutrients', () => {
  const [a, b, c, d, e] = NUTRIENT_FIELDS;
  const patch = sanitizeSnapshot({
    thresholds: {
      [a]: { min: 0, max: 10 },
      [b]: { min: 10, max: 0 },
      [c]: { min: 'x', max: 5 },
      [d]: { min: 0, max: Infinity },
      [e]: { min: 3, max: 3 },
      unknown_nutrient: { min: 0, max: 1 },
    },
    thresholdsServing: [1, 2, 3],
  });
  assertSame(patch.thresholds, { [a]: { min: 0, max: 10 }, [e]: { min: 3, max: 3 } });
  assert(!('thresholdsServing' in patch));
  assertEqual(sanitizeSnapshot({ thresholds: { [a]: { min: NaN, max: 1 }, [b]: null, [c]: 7 } }).thresholds, {});
  // Both ends are finite numbers, but the distance between them is not.
  assertEqual(sanitizeSnapshot({ thresholds: { [a]: { min: -1e308, max: 1e308 } } }).thresholds, {});
  assertSame(sanitizeSnapshot({ thresholds: { [a]: { min: -5, max: 1e300 } } }).thresholds, { [a]: { min: -5, max: 1e300 } },
    'a wide range that a number can still express is kept');
});

test('axes: three different known nutrients or nothing; a bad window is cleared, a bad direction repaired', () => {
  const good = axesFor(100);
  const [x, y, z] = good;
  const cases = {
    'two axes': [x, y],
    'four axes': [x, y, z, x],
    'unknown nutrient': [x, y, { ...z, nutrient: 'potassium' }],
    'markup nutrient': [x, y, { ...z, nutrient: MARKUP }],
    'repeated nutrient': [x, y, { ...y }],
    'null entry': [x, null, z],
    'not a list': { 0: x, 1: y, 2: z },
    'null': null,
  };
  for (const [label, axes] of Object.entries(cases)) {
    assertEqual(sanitizeSnapshot({ axes }), {}, label);
    assertEqual(sanitizeSnapshot({ axes100g: axes }), {}, `${label} (per-100 g slot)`);
    assertEqual(sanitizeSnapshot({ axesServing: axes, nutrientUnit: 'serving' }), { nutrientUnit: 'serving' }, `${label} (serving slot)`);
  }
  assertSame(sanitizeSnapshot({ axes: good }).axes, good, 'the well-formed list the cases were derived from is accepted');
  const repaired = sanitizeSnapshot({
    axes100g: [
      { ...x, constraint: { min: 5, max: 5 } },
      { ...y, constraint: { min: 0, max: 'a' }, direction: 'up', orientation: MARKUP },
      { ...z, constraint: null, extra: 'kept' },
    ],
    axesServing: good,
  }).axes100g;
  assertEqual(repaired[0].constraint, null, 'an empty window cannot be plotted');
  assertEqual(repaired[1].constraint, null);
  assertEqual(repaired[1].direction, NUTRIENT_DEFAULTS[y.nutrient].direction);
  assertEqual(repaired[1].orientation, NUTRIENT_DEFAULTS[y.nutrient].orientation);
  assertEqual(repaired[2].extra, 'kept', 'fields this file does not know pass through');
});

test('axes of the unit in use and state.axes are one and the same list', () => {
  const per100 = axesFor(100);
  const perServing = axesFor(200);
  const inServing = sanitizeSnapshot({ nutrientUnit: 'serving', axes: axesFor(200), axes100g: per100, axesServing: perServing });
  assert(inServing.axes === inServing.axesServing, 'serving: axes is the serving slot');
  assert(inServing.axes100g !== inServing.axes);
  const in100 = sanitizeSnapshot({ nutrientUnit: '100g', axes: axesFor(100), axes100g: per100, axesServing: perServing });
  assert(in100.axes === in100.axes100g, 'per 100 g: axes is the 100 g slot');
  const lostLive = sanitizeSnapshot({ nutrientUnit: 'serving', axes: 'junk', axes100g: per100, axesServing: perServing });
  assert(lostLive.axes === lostLive.axesServing, 'an unusable live copy is rebuilt from its slot');
  const old = sanitizeSnapshot({ nutrientUnit: 'serving', axes: axesFor(100) });
  assert(old.axes100g === old.axes && !('axesServing' in old), 'a save from before per-unit axes held per-100 g windows');
});

test('sizeAxis, nutrientPrefs, table settings', () => {
  const n = NUTRIENT_FIELDS[0];
  assertSame(sanitizeSnapshot({ sizeAxis: { enabled: 'yes', nutrient: 'nope', constraint: { min: 1, max: 0 } } }).sizeAxis,
    { enabled: false, nutrient: null, constraint: null });
  assertSame(sanitizeSnapshot({ sizeAxis: { enabled: true, nutrient: n, constraint: { min: 0, max: 5 } } }).sizeAxis,
    { enabled: true, nutrient: n, constraint: { min: 0, max: 5 } });
  assertEqual(sanitizeSnapshot({ sizeAxis: { enabled: true, nutrient: n, constraint: null } }).sizeAxis.enabled, false,
    'cannot be on without a window');

  const prefs = sanitizeSnapshot({ nutrientPrefs: {
    [n]: { direction: 5, orientation: 'ascending', constraint: { min: 0, max: NaN } },
    [NUTRIENT_FIELDS[1]]: 'junk',
    bogus: { direction: 'min', orientation: 'ascending', constraint: { min: 0, max: 1 } },
  } }).nutrientPrefs;
  assertEqual(Object.keys(prefs), [n]);
  assertEqual(prefs[n], { direction: NUTRIENT_DEFAULTS[n].direction, orientation: 'ascending', constraint: null });

  // The per-serving window the axis picker keeps beside the per-100 g one.
  const [p, q, r, s] = NUTRIENT_FIELDS;
  const base = { direction: 'min', orientation: 'ascending', constraint: { min: 0, max: 50 } };
  const perUnit = sanitizeSnapshot({ nutrientPrefs: {
    [p]: { ...base, constraintServing: { min: 0, max: 12.5 } },
    [q]: { ...base, constraintServing: { min: 3, max: 3 } },
    [r]: { ...base, constraintServing: MARKUP },
    [s]: { ...base, constraintServing: { min: 0, max: Infinity }, note: 'kept' },
  } }).nutrientPrefs;
  assertSame(perUnit[p], { ...base, constraintServing: { min: 0, max: 12.5 } }, 'a usable per-serving window is kept');
  for (const nutrient of [q, r, s]) {
    assert(!('constraintServing' in perUnit[nutrient]), `an unusable per-serving window is removed (${nutrient})`);
    assertSame(perUnit[nutrient].constraint, base.constraint, 'without costing the per-100 g one');
  }
  assertEqual(perUnit[s].note, 'kept');

  const table = sanitizeSnapshot({
    tableColumns: { category: true, subcategory: 'no', composite: 1 },
    compositeWeights: { [n]: 1.5, a: -1, b: 'x', c: NaN, d: Infinity, e: 0 },
    tableSort: { column: 'protein', direction: 'sideways' },
  });
  assertEqual(table.tableColumns, { category: true });
  assertSame(table.compositeWeights, { [n]: 1.5, e: 0 });
  assert(!('tableSort' in table));
  assertEqual(sanitizeSnapshot({ tableSort: null }).tableSort, null);
  assertEqual(sanitizeSnapshot({ tableSort: { column: 'protein', direction: 'asc', junk: MARKUP } }).tableSort,
    { column: 'protein', direction: 'asc' });
});

test('ruleFilters keeps known rules only; ketoSettings is clamped overrides; mealSources is all booleans', () => {
  assertEqual(sanitizeSnapshot({ ruleFilters: ['keto', 'bogus', 5, 'keto', MARKUP, 'low-carb'] }).ruleFilters,
    ['keto', 'low-carb'].filter(k => RULE_FILTER_KEYS.includes(k)));
  assert(!('ruleFilters' in sanitizeSnapshot({ ruleFilters: 'keto' })));

  const keto = sanitizeSnapshot({ ketoSettings: {
    dailyNetCarbs: 9999, perMealNetCarbs: 'abc', perItemNetCarbs: null, per100gNetCarbs: '12', bogus: 3,
  } }).ketoSettings;
  assertSame(keto, {
    dailyNetCarbs: resolveKetoSettings({ dailyNetCarbs: 9999 }).dailyNetCarbs,
    per100gNetCarbs: 12,
  }, 'out-of-range is pulled in, junk and unknown keys are left out');
  assertEqual(sanitizeSnapshot({ ketoSettings: null }).ketoSettings, null);
  assertEqual(sanitizeSnapshot({ ketoSettings: { perMealNetCarbs: MARKUP } }).ketoSettings, null, 'nothing usable = no overrides');
  assert(!('ketoSettings' in sanitizeSnapshot({ ketoSettings: [20] })));
  assertSame(resolveKetoSettings(keto), { ...KETO_DEFAULTS, ...keto }, 'the result resolves to itself over the defaults');

  assertSame(sanitizeSnapshot({ mealSources: { corpus: true, cookbook: 'no', mine: 0 } }).mealSources,
    { ...INITIAL_STATE.mealSources, corpus: true });
  assert(!('mealSources' in sanitizeSnapshot({ mealSources: ['curated'] })));
});

test('dayPlan keeps well-formed entries and gives each a distinct id; dayTargets keeps numbers', () => {
  const plan = sanitizeSnapshot({ dayPlan: { note: 'kept', entries: [
    { id: 'a', refType: 'ingredient', refId: 'egg-whole', servings: 2 },
    { id: 'a', refType: 'meal', refId: 'm1', servings: '1.5' },
    { refType: 'meal', refId: 'm2', servings: 1 },
    { id: 7, refType: 'meal', refId: 'm3', servings: 1 },
    { id: 'b', refType: 'recipe', refId: 'm4', servings: 1 },
    { id: 'c', refType: 'meal', refId: 5, servings: 1 },
    { id: 'd', refType: 'meal', refId: 'm5', servings: 0 },
    { id: 'e', refType: 'meal', refId: 'm6', servings: MARKUP },
    { id: 'f', refType: 'meal', refId: 'm7', servings: 1e12 },
    null, 'x', [],
  ] } }).dayPlan;
  assertEqual(plan.note, 'kept');
  assertEqual(plan.entries.map(e => e.refId), ['egg-whole', 'm1', 'm2', 'm3']);
  assertEqual(plan.entries[1].servings, 1.5, 'a quoted number is read as the number');
  assertEqual(new Set(plan.entries.map(e => String(e.id))).size, 4, 'ids are distinct');
  assertEqual(plan.entries[0].id, 'a');
  assertEqual(plan.entries[3].id, 7);
  assertEqual(sanitizeSnapshot({ dayPlan: { entries: 'x' } }).dayPlan, { entries: [] });
  assert(!('dayPlan' in sanitizeSnapshot({ dayPlan: [] })));

  assertSame(sanitizeSnapshot({ dayTargets: { net_carbs: 20, protein: '120', calories: -5, fiber: NaN, sodium: null, fat: 0 } }).dayTargets,
    { net_carbs: 20, protein: null, calories: null, fiber: null, sodium: null, fat: 0 });
  assertEqual(sanitizeSnapshot({ dayTargets: null }).dayTargets, null);
  assert(!('dayTargets' in sanitizeSnapshot({ dayTargets: 20 })));
});

test('userMeals: bad rows and bad meals go, the rest is repaired, unknown fields stay', () => {
  const meals = sanitizeSnapshot({ userMeals: [
    null, 5, 'meal', [], { name: 'No id' }, { id: 3, name: 'Numeric id' }, { id: '', name: 'Empty id' },
    {
      id: 'm1', name: MARKUP, custom: { kept: true },
      ingredients: [
        null, 'x', 5,
        { ingredientId: 'egg-whole', grams: 150, note: 'kept' },
        { ingredientId: 'butter', grams: '14' },
        { ingredientId: 'salt', grams: MARKUP },
        { ingredientId: 'oil', grams: 0 },
        { ingredientId: 'water', grams: -5 },
        { ingredientId: 'flour', grams: NaN },
        { ingredientId: 'sugar', grams: Infinity },
        { ingredientId: 'rice', grams: 1e9 },
        { ingredientId: 7, grams: 10 },
        { grams: 10 },
        { foodId: 'old-name', grams: 20 },
        { ingredientId: 'milk', grams: true },
        { ingredientId: 'cream', grams: [30] },
      ],
      servings: 0, yield_grams: -1, tags: 'breakfast', notes: 5, url: 'javascript:alert(1)',
      ingredient_categories: ['Eggs', 4], contains: 7, serving_label: ['slice'],
    },
    { id: 'm1', name: 'Same id again', ingredients: [] },
    { id: 'm2' },
    { id: 'm3', name: '   ', ingredient_categories: ['Poultry'], servings: '4', yield_grams: 600.5,
      url: ' https://example.com/recipe ', tags: ['dinner'], notes: '' },
  ] }).userMeals;

  assertEqual(meals.map(m => m.id), ['m1', 'm2', 'm3']);
  const [m1, m2, m3] = meals;
  assertEqual(m1.name, MARKUP, 'a name is text and is kept as typed; showing it safely is the display\'s job');
  assertSame(m1.ingredients, [
    { ingredientId: 'egg-whole', grams: 150, note: 'kept' },
    { ingredientId: 'butter', grams: 14 },
    { ingredientId: 'old-name', grams: 20 },
  ]);
  assert(m1.ingredients.every(row => typeof row.grams === 'number'), 'grams are numbers, never text');
  assertSame(m1.custom, { kept: true });
  for (const field of ['servings', 'yield_grams', 'tags', 'notes', 'url', 'contains', 'serving_label']) {
    assert(!(field in m1), `unusable ${field} is removed`);
  }
  assertEqual(m1.ingredient_categories, ['Eggs']);
  assertSame(m2, { id: 'm2', name: 'Untitled meal', ingredients: [] });
  assertEqual(m3.name, 'Untitled meal');
  assertEqual(m3.servings, 4);
  assertEqual(m3.yield_grams, 600.5);
  assertEqual(m3.url, 'https://example.com/recipe');
  assertEqual(m3.ingredients, []);
  assert(!('userMeals' in sanitizeSnapshot({ userMeals: { 0: MEAL_A } })), 'not a list = dropped');
});

test('a meal link survives only if it cannot run script', () => {
  const urlOf = (url) => sanitizeSnapshot({ userMeals: [{ id: 'm', name: 'M', url }] }).userMeals[0].url;
  for (const safe of ['https://example.com/a?b=c#d', 'http://example.com', '../The%20Keto%20Bread%20%26%20Pasta%20Book.html#loaf',
    'recipes/loaf.html', '/x', '#card-3', '//example.com/x']) {
    assertEqual(urlOf(safe), safe, safe);
  }
  for (const unsafe of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', '\x01javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>', 'vbscript:x', 'file:///etc/passwd', 'blob:abc', '', '   ', 5, null, {}]) {
    assertEqual(urlOf(unsafe), undefined, String(unsafe));
  }
});

test('the saved Keto-view snapshot is reduced to checked settings', () => {
  const snapshot = sanitizeSnapshot({ ketoViewSnapshot: {
    version: 1,
    nutrientUnit: '100g', viewLevel: 'galaxy', restrictions: ['halal', 5], thresholds: 'x',
    userMeals: [MEAL_A], dayPlan: { entries: [] }, ketoSettings: { dailyNetCarbs: 30 }, dayTargets: { net_carbs: 5 },
    ketoView: true, ketoViewSnapshot: { ketoViewSnapshot: { userMeals: [MEAL_A] } },
    selectedIngredientId: 'x',
  } }).ketoViewSnapshot;
  assertSame(snapshot, { nutrientUnit: '100g', restrictions: ['halal'] });
  assertEqual(sanitizeSnapshot({ ketoViewSnapshot: null }).ketoViewSnapshot, null);
  assert(!('ketoViewSnapshot' in sanitizeSnapshot({ ketoViewSnapshot: 'x' })));
  assertEqual(sanitizeSnapshot({ ketoViewSnapshot: { ketoView: false } }).ketoViewSnapshot, { ketoView: false });

  // A snapshot nested ten thousand deep must not exhaust the stack.
  let deep = { ketoView: false };
  for (let i = 0; i < 10000; i++) deep = { ketoViewSnapshot: deep, theme: 'dark' };
  assertEqual(sanitizeSnapshot({ ketoViewSnapshot: deep }).ketoViewSnapshot, { theme: 'dark' });
});

test('filters from the old meal-only slot are carried over once and the slot is not saved again', () => {
  const lifted = sanitizeSnapshot({
    mealFilters: { categories: ['Poultry', 5], categoriesExcluded: ['Flours'], foodGroupsExcluded: ['Grains'], ingredientIds: ['x'] },
    categoryFilter: { included: [], excluded: [] },
  });
  assertSame(lifted.categoryFilter, { included: ['Poultry'], excluded: ['Flours'] });
  assertSame(lifted.foodGroupFilter, { included: [], excluded: ['Grains'] });
  assert(!('mealFilters' in lifted), 'the old slot never reaches the state');

  const kept = sanitizeSnapshot({
    mealFilters: { categories: ['Poultry'], foodGroupsExcluded: ['Grains'] },
    categoryFilter: { included: ['Eggs'], excluded: [] },
    foodGroupFilter: { included: ['Dairy'], excluded: ['Fruits'] },
  });
  assertSame(kept.categoryFilter, { included: ['Eggs'], excluded: [] }, 'a filter the user has set wins');
  assertSame(kept.foodGroupFilter, { included: ['Dairy'], excluded: ['Fruits'] });

  for (const junk of [null, 5, 'x', [], { categories: 'Poultry', foodGroupsExcluded: {} }]) {
    assertEqual(sanitizeSnapshot({ mealFilters: junk }), {});
  }
  const state = makeState({ ...INITIAL_STATE, mealFilters: { categories: ['Poultry'] } });
  assert(!('mealFilters' in snapshotPersistable(state)), 'so the next save drops it');
});

// ----- Storage -------------------------------------------------------------------

test('hydrate: unreadable storage yields an empty patch and the text is set aside', async () => {
  for (const raw of ['{"version":1,"viewLevel":', MARKUP, 'null', '[]', '"text"', '5', '{"version":3,"viewLevel":"meal"}', '{"viewLevel":"meal"}']) {
    await withStorage({ [BLOB_KEY]: raw }, () => {
      assertEqual(hydratePatch(), {}, raw);
      assertEqual(localStorage.getItem('foodMap.state.unreadable'), raw, 'kept for recovery by hand');
    });
  }
  await withStorage({}, () => {
    assertEqual(hydratePatch(), {});
    assertEqual(localStorage.getItem('foodMap.state.unreadable'), null, 'nothing to set aside on a first run');
  });
});

test('hydrate: a stored blob full of junk comes back clean', async () => {
  const hostile = {
    version: 1,
    theme: MARKUP, viewLevel: 'meal', axes: null, axes100g: 'x', axesServing: [1, 2, 3],
    nutrientPrefs: [], thresholds: 'abc', thresholdsServing: { [NUTRIENT_FIELDS[0]]: { min: 9, max: 1 } },
    tableColumns: 7, compositeWeights: [], tableSort: { column: 5 },
    ingredientFilter: null, categoryFilter: 'x', restrictions: 'halal', tagFilter: { 0: 'a' },
    legendHidden: { rgb: 5 }, sizeAxis: { enabled: true, nutrient: MARKUP, constraint: { min: 'a' } },
    mealComposition: { added: 5 }, ruleFilters: ['keto', MARKUP], ketoSettings: 'x', ketoView: 'yes',
    ketoViewSnapshot: 'x', mealSources: [], dayPlan: { entries: 'x' }, dayTargets: 'x',
    userMeals: [null, { id: 'ok', name: 'Kept', ingredients: [{ ingredientId: 'egg-whole', grams: MARKUP }, { ingredientId: 'butter', grams: 10 }] }],
    leftRailOpen: 'true', nutrientUnit: null,
  };
  await withStorage({ [BLOB_KEY]: hostile }, () => {
    const patch = hydratePatch();
    assertClean(patch, 'hydrated patch');
    assertEqual(patch.viewLevel, 'meal', 'the usable part is kept');
    assertSame(patch.userMeals, [{ id: 'ok', name: 'Kept', ingredients: [{ ingredientId: 'butter', grams: 10 }] }]);
    for (const dropped of ['theme', 'axes', 'axes100g', 'axesServing', 'nutrientPrefs', 'thresholds', 'tableColumns',
      'ingredientFilter', 'restrictions', 'ketoView', 'leftRailOpen', 'nutrientUnit', 'mealSources']) {
      assert(!(dropped in patch), `${dropped} is left to its default`);
    }
    assertEqual(localStorage.getItem('foodMap.state.unreadable'), null, 'a readable blob is not set aside');
  });
});

test('hydrate: the separate copy of the meals fills in when the blob has none', async () => {
  await withStorage({ [MEALS_KEY]: [MEAL_A, null, { name: 'no id' }], [PLAN_KEY]: { entries: [{ id: 'd', refType: 'meal', refId: 'ws-meal-a', servings: 1 }] } }, () => {
    const patch = hydratePatch();
    assertSame(patch.userMeals, [MEAL_A], 'no blob: meals come from their own key, checked');
    assertEqual(patch.dayPlan.entries.length, 1);
  });
  await withStorage({ [BLOB_KEY]: { version: 1, viewLevel: 'meal' }, [MEALS_KEY]: [MEAL_A] }, () => {
    assertSame(hydratePatch().userMeals, [MEAL_A], 'a blob without a meal list');
  });
  await withStorage({ [BLOB_KEY]: { version: 1, userMeals: 'corrupt' }, [MEALS_KEY]: [MEAL_A] }, () => {
    assertSame(hydratePatch().userMeals, [MEAL_A], 'a blob whose meal list is unreadable');
  });
  await withStorage({ [BLOB_KEY]: { version: 1, userMeals: [] }, [MEALS_KEY]: [MEAL_A] }, () => {
    assertEqual(hydratePatch().userMeals, [], 'an empty list in the blob is a real answer: deleted meals stay deleted');
  });
  await withStorage({ [MEALS_KEY]: MARKUP, 'foodMap.tableColumns': '{"category":"x","composite":false}', 'foodMap.compositeWeights': '[1]' }, () => {
    assertSame(hydratePatch(), { tableColumns: { composite: false } }, 'the older per-setting keys are checked too');
  });
});

test('hydrate: the table preferences kept under their own keys fill in what the blob lacks', async () => {
  const [n0, n1] = NUTRIENT_FIELDS;
  const side = {
    'foodMap.tableColumns': { category: false, subcategory: 'x' },
    'foodMap.compositeWeights': { [n0]: 2, [n1]: MARKUP },
  };
  await withStorage({ [BLOB_KEY]: { version: 1, viewLevel: 'meal' }, ...side }, () => {
    assertSame(hydratePatch(), { viewLevel: 'meal', tableColumns: { category: false }, compositeWeights: { [n0]: 2 } },
      'a blob that does not mention them');
  });
  await withStorage({ [BLOB_KEY]: { version: 1, tableColumns: 7, compositeWeights: MARKUP }, ...side }, () => {
    assertSame(hydratePatch(), { tableColumns: { category: false }, compositeWeights: { [n0]: 2 } },
      'a blob that holds something unusable for them');
  });
  await withStorage({ [BLOB_KEY]: { version: 1, tableColumns: { composite: false }, compositeWeights: { [n1]: 0 } }, ...side }, () => {
    assertSame(hydratePatch(), { tableColumns: { composite: false }, compositeWeights: { [n1]: 0 } },
      'a blob with its own values wins');
  });
  await withStorage({ [BLOB_KEY]: { version: 1, viewLevel: 'meal' }, 'foodMap.tableColumns': '[true]', 'foodMap.compositeWeights': '"x"' }, () => {
    assertSame(hydratePatch(), { viewLevel: 'meal' }, 'unusable values under those keys add nothing');
  });
});

test('save writes the blob and the separate copies; pausing stops every write', async () => {
  await withStorage({}, () => {
    const state = makeState({ ...INITIAL_STATE, userMeals: [MEAL_A], viewLevel: 'meal' });
    savePersisted(state);
    assertEqual(stored(BLOB_KEY).viewLevel, 'meal');
    assertEqual(stored(BLOB_KEY).version, 2);
    assertSame(stored(BLOB_KEY).userMeals, [MEAL_A]);
    assertSame(stored(MEALS_KEY), [MEAL_A]);
    assertSame(stored(PLAN_KEY), { entries: [] });

    pauseAutoSave();
    state.set({ viewLevel: 'category', userMeals: [] });
    savePersisted(state);
    assertEqual(stored(BLOB_KEY).viewLevel, 'meal', 'paused: nothing written');
    assertSame(stored(MEALS_KEY), [MEAL_A]);
    resumeAutoSave();
    savePersisted(state);
    assertEqual(stored(BLOB_KEY).viewLevel, 'category');
    assertEqual(stored(MEALS_KEY), []);
  });
});

test('auto-save: a meal is written at once, a setting after a short pause', async () => {
  await withStorage({}, async () => {
    const state = makeState({ ...INITIAL_STATE });
    attachAutoSave(state);
    state.set({ viewLevel: 'meal' });
    assertEqual(localStorage.getItem(BLOB_KEY), null, 'a setting waits for the debounce');
    state.set({ userMeals: [MEAL_A] });
    assertSame(stored(BLOB_KEY).userMeals, [MEAL_A], 'a meal does not wait');
    assertEqual(stored(BLOB_KEY).viewLevel, 'meal', 'and takes the pending settings with it');
    state.set({ dayPlan: { entries: [{ id: 'd', refType: 'meal', refId: 'ws-meal-a', servings: 1 }] } });
    assertEqual(stored(PLAN_KEY).entries.length, 1, 'nor does the day plan');
    state.set({ restrictions: ['halal'] });
    assertEqual(stored(BLOB_KEY).restrictions, [], 'not yet');
    await wait(450);
    assertEqual(stored(BLOB_KEY).restrictions, ['halal'], 'saved after the pause');
  });
});

test('auto-save: a key the load re-read is written back, over what another tab left alone', async () => {
  const old = { calories: { min: 0, max: 902 } };
  const reread = { calories: { min: 0, max: 1000 } };
  await withStorage({ [BLOB_KEY]: { version: 1, thresholds: old, viewLevel: 'meal' } }, async () => {
    const state = makeState({ ...INITIAL_STATE, viewLevel: 'meal', thresholds: reread });
    attachAutoSave(state, { unsavedKeys: ['thresholds'] });
    await wait(450);
    assertEqual(stored(BLOB_KEY).thresholds, reread, 'the re-read window reaches storage without a change by the user');
    assertEqual(stored(BLOB_KEY).ketoView, false, 'in the same save that marks it as this version\'s');
  });
  await withStorage({ [BLOB_KEY]: { version: 1, thresholds: old, viewLevel: 'meal' } }, async () => {
    const state = makeState({ ...INITIAL_STATE, viewLevel: 'meal', thresholds: reread });
    attachAutoSave(state);
    await wait(450);
    assertEqual(stored(BLOB_KEY).thresholds, old, 'a key not named stays as storage holds it');
  });
});

test('auto-save: a setting still waiting is written when the page goes away', async () => {
  await withStorage({}, async () => {
    const state = makeState({ ...INITIAL_STATE });
    attachAutoSave(state);
    state.set({ restrictions: ['halal'] });
    assertEqual(localStorage.getItem(BLOB_KEY), null, 'still waiting for the pause to end');
    window.dispatchEvent(new Event('pagehide'));
    assertEqual(stored(BLOB_KEY).restrictions, ['halal'], 'saved on the way out');

    localStorage.removeItem(BLOB_KEY);
    window.dispatchEvent(new Event('pagehide'));
    await wait(450);
    assertEqual(localStorage.getItem(BLOB_KEY), null, 'with nothing waiting, leaving writes nothing, and the timer was cancelled');

    pauseAutoSave();
    state.set({ restrictions: [] });
    window.dispatchEvent(new Event('pagehide'));
    assertEqual(localStorage.getItem(BLOB_KEY), null, 'a reset in progress is not undone by the page going away');
  });
});

test('save: when the whole blob does not fit, the lists are kept under their own keys and read back from there', async () => {
  const first = { ...INITIAL_STATE, userMeals: [MEAL_A], viewLevel: 'meal' };
  const later = { userMeals: [MEAL_A, MEAL_B], viewLevel: 'category', dayPlan: { entries: [{ id: 'd', refType: 'meal', refId: MEAL_B.id, servings: 1 }] } };
  const settingsOnlyLength = (state) => JSON.stringify(withoutLists(snapshotPersistable(state))).length;

  // Room for the settings but not for the settings and the lists together.
  await withStorage({}, async () => {
    const state = makeState(first);
    savePersisted(state);
    assertSame(stored(BLOB_KEY).userMeals, [MEAL_A], 'a blob that fits carries the lists');
    state.set(later);
    await withStorageLimits({ [BLOB_KEY]: settingsOnlyLength(state) }, () => savePersisted(state));
    assertSame(stored(MEALS_KEY), [MEAL_A, MEAL_B], 'the new meal is stored under the meals key');
    assertSame(stored(PLAN_KEY), later.dayPlan);
    const blob = stored(BLOB_KEY);
    assertEqual(blob.viewLevel, 'category', 'the settings are stored');
    assert(!('userMeals' in blob) && !('dayPlan' in blob), 'in a blob that no longer carries the older lists');
    const patch = hydratePatch();
    assertSame(patch.userMeals, [MEAL_A, MEAL_B], 'the next load has the new meal');
    assertSame(patch.dayPlan, later.dayPlan);
    assertEqual(patch.viewLevel, 'category');
  });

  // Not even the settings fit: what is stored keeps its settings and gives up its lists.
  await withStorage({}, async () => {
    const state = makeState(first);
    savePersisted(state);
    const staleLength = JSON.stringify(withoutLists(stored(BLOB_KEY))).length;
    state.set({ ...later, restrictions: ['halal', 'gluten_free', 'vegan'] });
    assert(settingsOnlyLength(state) > staleLength, 'the test needs the new settings to be the larger');
    await withStorageLimits({ [BLOB_KEY]: staleLength }, () => savePersisted(state));
    const blob = stored(BLOB_KEY);
    assertEqual(blob.viewLevel, 'meal', 'the stored settings are the earlier ones');
    assert(!('userMeals' in blob), 'without the earlier meal list');
    assertSame(hydratePatch().userMeals, [MEAL_A, MEAL_B], 'so the next load still has every meal');
  });

  // The blob cannot be written at all: an out-of-date one is removed rather than left to win.
  await withStorage({}, async () => {
    const state = makeState(first);
    savePersisted(state);
    state.set(later);
    await withStorageLimits({ [BLOB_KEY]: 0 }, () => savePersisted(state));
    assertEqual(localStorage.getItem(BLOB_KEY), null);
    assertSame(hydratePatch(), { userMeals: [MEAL_A, MEAL_B], dayPlan: later.dayPlan });
  });

  // Nothing can be written: storage is left exactly as it was.
  await withStorage({}, async () => {
    const state = makeState(first);
    savePersisted(state);
    const before = { blob: localStorage.getItem(BLOB_KEY), meals: localStorage.getItem(MEALS_KEY) };
    state.set(later);
    await withStorageLimits({ [BLOB_KEY]: 0, [MEALS_KEY]: 0, [PLAN_KEY]: 0 }, () => savePersisted(state));
    assertEqual(localStorage.getItem(BLOB_KEY), before.blob, 'the blob is untouched');
    assertEqual(localStorage.getItem(MEALS_KEY), before.meals);
    assertSame(hydratePatch().userMeals, [MEAL_A], 'and the last list that was saved is the one read back');
  });

  // Only the separate copy fails: the blob is the newer of the two, and wins.
  await withStorage({}, async () => {
    const state = makeState(first);
    savePersisted(state);
    state.set(later);
    await withStorageLimits({ [MEALS_KEY]: 0 }, () => savePersisted(state));
    assertSame(stored(MEALS_KEY), [MEAL_A], 'the copy is the earlier list');
    assertSame(hydratePatch().userMeals, [MEAL_A, MEAL_B]);
  });
});

test('reset: settings go, meals and the day plan stay, and the next load finds them', async () => {
  const plan = { entries: [{ id: 'd', refType: 'meal', refId: 'ws-meal-a', servings: 1 }] };
  await withStorage({
    'foodMap.tableColumns': { category: false }, 'foodMap.compositeWeights': { protein: 2 }, 'foodMap.theme': 'dark',
    'foodMap.tutorialSeen': '1',
  }, () => {
    const state = makeState({ ...INITIAL_STATE, userMeals: [MEAL_A, MEAL_B], dayPlan: plan, viewLevel: 'meal', restrictions: ['halal'] });
    savePersisted(state);
    assert(localStorage.getItem(BLOB_KEY), 'there is a blob to clear');

    clearPersisted(state);

    for (const gone of [BLOB_KEY, 'foodMap.tableColumns', 'foodMap.compositeWeights', 'foodMap.theme']) {
      assertEqual(localStorage.getItem(gone), null, `${gone} is removed`);
    }
    assertEqual(localStorage.getItem('foodMap.tutorialSeen'), '1', 'keys it does not own are left alone');
    const patch = hydratePatch();
    assertSame(patch, { userMeals: [MEAL_A, MEAL_B], dayPlan: plan }, 'the next load gets the meals and the plan, and no settings');
  });
});

test('reset without a running app keeps what storage holds, and never keeps less', async () => {
  await withStorage({ [BLOB_KEY]: { version: 1, viewLevel: 'meal', userMeals: [MEAL_A] } }, () => {
    clearPersisted();
    assertEqual(localStorage.getItem(BLOB_KEY), null);
    assertSame(hydratePatch(), { userMeals: [MEAL_A] }, 'meals are lifted out of the blob before it goes');
  });
  await withStorage({ [BLOB_KEY]: { version: 1, userMeals: [MEAL_A] } }, () => {
    // A state that never finished loading still has the empty starting list.
    clearPersisted(makeState({ ...INITIAL_STATE }));
    assertSame(hydratePatch().userMeals, [MEAL_A], 'an empty live list does not wipe stored meals');
  });
  await withStorage({ [BLOB_KEY]: { version: 1, userMeals: [MEAL_A] } }, () => {
    const edited = { ...MEAL_A, name: 'Edited' };
    clearPersisted(makeState({ ...INITIAL_STATE, userMeals: [edited, MEAL_B] }));
    assertSame(hydratePatch().userMeals, [edited, MEAL_B], 'the live copy of a meal wins over the stored one');
  });
  await withStorage({ [BLOB_KEY]: '{not json', [MEALS_KEY]: [MEAL_B] }, () => {
    clearPersisted();
    assertSame(hydratePatch().userMeals, [MEAL_B], 'an unreadable blob: the separate copy is kept');
  });
});

test('reset cancels a save that was already queued', async () => {
  await withStorage({}, async () => {
    const state = makeState({ ...INITIAL_STATE });
    attachAutoSave(state);
    state.set({ viewLevel: 'meal' });
    clearPersisted(state);
    await wait(450);
    assertEqual(localStorage.getItem(BLOB_KEY), null, 'the queued save did not bring the settings back');
  });
});

// ----- Snapshots ------------------------------------------------------------------

test('snapshotPersistable and applySnapshot round-trip; keys left out of a snapshot are left alone', () => {
  const source = makeState({ ...INITIAL_STATE, ...validSnapshot(), selectedIngredientId: 'x' });
  const snap = snapshotPersistable(source);
  assertEqual(snap.version, 2);
  assert(!('selectedIngredientId' in snap) && !('mealDataVersion' in snap));
  const target = makeState({ ...INITIAL_STATE });
  const applied = applySnapshot(target, snap);
  assertEqual(applied.slice().sort(), PERSISTABLE_KEYS.slice().sort());
  for (const key of PERSISTABLE_KEYS) assertSame(target.get(key), source.get(key), key);
  assertEqual(applySnapshot(target, null), []);

  const settings = { ...snap };
  for (const key of USER_DATA_KEYS) delete settings[key];
  const later = makeState({ ...INITIAL_STATE, userMeals: [MEAL_B], dayPlan: { entries: [] } });
  const restored = applySnapshot(later, settings);
  assert(!restored.includes('userMeals') && !restored.includes('dayPlan'));
  assertEqual(later.get('viewLevel'), 'meal');
  assertSame(later.get('userMeals'), [MEAL_B], 'a snapshot without the user\'s content leaves meals added since alone');
});

test('restoring a snapshot taken in the other unit keeps each unit\'s axes in its own slot', () => {
  const per100 = axesFor(100);
  const perServing = axesFor(200);
  const state = makeState({ ...INITIAL_STATE, nutrientUnit: '100g', axes: per100, axes100g: per100, axesServing: perServing });
  attachAxesMirror(state);
  const before = snapshotPersistable(state);

  const ketoAxes = axesFor(50);
  state.set({ nutrientUnit: 'serving' });
  state.set({ axes: ketoAxes });
  assert(state.get('axesServing') === ketoAxes && state.get('axes100g') === per100, 'the mirror behaves as in main.js');

  applySnapshot(state, before);
  assertEqual(state.get('nutrientUnit'), '100g');
  assertSame(state.get('axes'), per100);
  assertSame(state.get('axes100g'), per100);
  assertSame(state.get('axesServing'), perServing, 'the serving slot got its own axes back, not the per-100 g ones');
});

// ----- Import and export -----------------------------------------------------------

test('import rejects what is not an export', async () => {
  const state = makeState({ ...INITIAL_STATE });
  await assertThrows(() => importJson(state, 'not json'), 'invalid JSON');
  await assertThrows(() => importJson(state, ''), 'empty text');
  await assertThrows(() => importJson(state, '[]'), 'an array');
  await assertThrows(() => importJson(state, '"x"'), 'a string');
  await assertThrows(() => importJson(state, 'null'), 'null');
  await assertThrows(() => importJson(state, '{"viewLevel":"meal"}'), 'no version');
  await assertThrows(() => importJson(state, '{"version":3,"viewLevel":"meal"}'), 'another version');
  await assertThrows(() => importJson(state, '{"version":1}', { mode: 'sideways' }), 'unknown mode');
  await assertThrows(() => inspectImport('{'), 'inspect throws the same way');
  assertEqual(state.setCalls.length, 0, 'a rejected import changes nothing');
  let message = '';
  try { importJson(state, `{"version":{"x":"${MARKUP.replace(/"/g, '')}"}}`); } catch (err) { message = err.message; }
  assert(message && !message.includes('<img'), 'the error text never echoes markup from the file');
});

test('import (replace) applies the checked file and ignores its junk', () => {
  const current = {
    ...INITIAL_STATE,
    viewLevel: 'individual', restrictions: ['vegan'],
    thresholds: nutrientMap(() => ({ min: 0, max: 100 })),
    compositeWeights: nutrientMap(() => 1),
    userMeals: [MEAL_B],
  };
  const state = makeState(current);
  const [n0, n1] = NUTRIENT_FIELDS;
  const file = {
    version: 1,
    viewLevel: 'meal', restrictions: ['halal', 7], theme: MARKUP, cameraMode: 5, axes: 'junk',
    thresholds: { [n0]: { min: 5, max: 50 }, [n1]: { min: 'a', max: 1 } },
    compositeWeights: { [n0]: 2, [n1]: MARKUP },
    userMeals: [MEAL_A, { name: 'no id' }],
    selectedIngredientId: 'not-a-saved-key', somethingElse: true,
  };
  const applied = importJson(state, JSON.stringify(file));
  assertEqual(applied.slice().sort(), ['compositeWeights', 'restrictions', 'thresholds', 'userMeals', 'viewLevel']);
  assertEqual(state.get('viewLevel'), 'meal');
  assertEqual(state.get('restrictions'), ['halal']);
  assertEqual(state.get('theme'), INITIAL_STATE.theme, 'an unusable value leaves the setting as it was');
  assertSame(state.get('userMeals'), [MEAL_A], 'the meal list is replaced');
  assertSame(state.get('thresholds')[n0], { min: 5, max: 50 });
  assertSame(state.get('thresholds')[n1], { min: 0, max: 100 }, 'a range the file lacks keeps the one in use');
  assertEqual(Object.keys(state.get('thresholds')).length, NUTRIENT_FIELDS.length, 'the map stays complete');
  assertEqual(state.get('compositeWeights')[n0], 2);
  assertEqual(state.get('compositeWeights')[n1], 1);
  assertEqual(state.get('selectedIngredientId'), INITIAL_STATE.selectedIngredientId);
  assertClean(sanitizeSnapshot(snapshotPersistable(state)), 'state after import');
});

test('import (replace) clears a selection or draft that points at a meal it removes', () => {
  const state = makeState({ ...INITIAL_STATE, userMeals: [MEAL_A, MEAL_B], selectedIngredientId: MEAL_B.id, mealDraft: { mealId: MEAL_B.id, categories: [] } });
  importJson(state, JSON.stringify({ version: 1, userMeals: [MEAL_A] }));
  assertEqual(state.get('selectedIngredientId'), null);
  assertEqual(state.get('mealDraft'), null);

  const untouched = makeState({ ...INITIAL_STATE, userMeals: [MEAL_A, MEAL_B], selectedIngredientId: MEAL_A.id, mealDraft: { mealId: MEAL_A.id, categories: [] } });
  importJson(untouched, JSON.stringify({ version: 1, userMeals: [MEAL_A] }));
  assertEqual(untouched.get('selectedIngredientId'), MEAL_A.id, 'a meal that stays keeps its selection');
  assert(untouched.get('mealDraft') !== null);

  const noMeals = makeState({ ...INITIAL_STATE, userMeals: [MEAL_A], selectedIngredientId: MEAL_A.id });
  importJson(noMeals, JSON.stringify({ version: 1, viewLevel: 'meal' }));
  assertSame(noMeals.get('userMeals'), [MEAL_A], 'a file without a meal list leaves the meals alone');
});

test('import meals only: merged by id, new ones appended, settings untouched', () => {
  const state = makeState({ ...INITIAL_STATE, viewLevel: 'individual', restrictions: ['vegan'], userMeals: [MEAL_A, MEAL_B] });
  const changedA = { ...MEAL_A, name: 'Eggs, more butter' };
  const mealC = { id: 'ws-meal-c', name: 'New', ingredients: [{ ingredientId: 'salmon', grams: 120 }] };
  const file = { version: 1, viewLevel: 'meal', restrictions: ['halal'], theme: 'dark', userMeals: [mealC, changedA, null, { name: 'no id' }] };

  const applied = importJson(state, JSON.stringify(file), { mode: IMPORT_MODES.MERGE_MEALS });
  assertEqual(applied, ['userMeals']);
  assertSame(state.get('userMeals'), [changedA, MEAL_B, mealC], 'same id replaced in place, new id on the end');
  assertEqual(state.get('viewLevel'), 'individual');
  assertEqual(state.get('restrictions'), ['vegan']);
  assertEqual(state.get('theme'), INITIAL_STATE.theme);
  assertEqual(state.setCalls.length, 1, 'one change, to the meals only');
  assertEqual(Object.keys(state.setCalls[0]), ['userMeals']);

  const none = makeState({ ...INITIAL_STATE, userMeals: [MEAL_A] });
  assertEqual(importJson(none, '{"version":1,"viewLevel":"meal"}', { mode: IMPORT_MODES.MERGE_MEALS }), []);
  assertEqual(importJson(none, '{"version":1,"userMeals":[null]}', { mode: IMPORT_MODES.MERGE_MEALS }), []);
  assertEqual(none.setCalls.length, 0, 'a file with no usable meals changes nothing');
});

test('mergeUserMeals counts what it did', () => {
  const changedA = { ...MEAL_A, name: 'Changed' };
  const mealC = { id: 'ws-meal-c', name: 'New', ingredients: [] };
  const result = mergeUserMeals([MEAL_A, MEAL_B], [changedA, { ...MEAL_B }, mealC]);
  assertSame(result.meals, [changedA, MEAL_B, mealC]);
  assertEqual([result.added, result.replaced, result.unchanged], [1, 1, 1]);
  assertSame(mergeUserMeals(null, [MEAL_A]).meals, [MEAL_A]);
  assertSame(mergeUserMeals([MEAL_A], null).meals, [MEAL_A]);
  const input = [MEAL_A];
  mergeUserMeals(input, [mealC]);
  assertEqual(input.length, 1, 'the existing list is not modified');
});

test('inspectImport reports what a file holds without applying it', () => {
  const info = inspectImport(JSON.stringify({
    version: 1, viewLevel: 'meal', theme: MARKUP, restrictions: ['halal'],
    userMeals: [MEAL_A, null, { name: 'no id' }], dayPlan: { entries: [] }, unknownKey: 1,
  }));
  assertEqual(info.settings.slice().sort(), ['restrictions', 'viewLevel']);
  assertSame(info.meals, [MEAL_A]);
  assertEqual(info.mealsSkipped, 2);
  assertEqual(info.ignored, ['theme']);
  assertEqual(inspectImport('{"version":1,"viewLevel":"meal"}').meals, null, 'no meal list in the file');
  assertEqual(inspectImport('{"version":1,"userMeals":[]}').meals, [], 'an empty meal list in the file');
});

test('import of a file saved in the other unit files each unit\'s axes correctly', () => {
  const per100 = axesFor(100);
  const perServing = axesFor(200);
  const state = makeState({ ...INITIAL_STATE, nutrientUnit: '100g', axes: per100, axes100g: per100, axesServing: perServing });
  attachAxesMirror(state);

  const file100 = axesFor(80);
  const fileServing = axesFor(160);
  const file = { version: 1, nutrientUnit: 'serving', axes: axesFor(160), axes100g: file100, axesServing: fileServing };
  importJson(state, JSON.stringify(file));

  assertEqual(state.get('nutrientUnit'), 'serving');
  assertSame(state.get('axes'), fileServing, 'the live axes are the serving ones');
  assertSame(state.get('axesServing'), fileServing);
  assertSame(state.get('axes100g'), file100, 'the per-100 g slot holds the file\'s per-100 g axes');
  assert(state.get('axes') === state.get('axesServing'), 'and the live list is the slot itself');
});

test('export then import reproduces every saved setting', () => {
  const source = makeState({ ...INITIAL_STATE, ...validSnapshot() });
  const json = exportJson(source);
  assertEqual(JSON.parse(json).version, 2);
  const target = makeState({ ...INITIAL_STATE });
  const applied = importJson(target, json);
  assertEqual(applied.slice().sort(), PERSISTABLE_KEYS.slice().sort());
  for (const key of PERSISTABLE_KEYS) assertSame(target.get(key), source.get(key), key);
});

// ----- Versions ----------------------------------------------------------------

test('the blob and exports are written as version 2; version 1 is still read', async () => {
  await withStorage({ [BLOB_KEY]: { version: 1, viewLevel: 'meal' } }, () => {
    assertEqual(hydratePatch().viewLevel, 'meal', 'a blob from the version before');
    assertEqual(localStorage.getItem('foodMap.state.unreadable'), null, 'and it is not set aside');
  });
  const state = makeState({ ...INITIAL_STATE });
  importJson(state, '{"version":1,"viewLevel":"meal"}');
  assertEqual(state.get('viewLevel'), 'meal', 'an export from the version before');
  assertEqual(JSON.parse(exportJson(state)).version, 2,
    'a version 1 copy of the app must not be handed what it cannot read');
});

// ----- Unknown restriction names ------------------------------------------------

test('a restriction list naming nothing this version knows is dropped whole; an import names the unknown ones', () => {
  assert(!('restrictions' in sanitizeSnapshot({ restrictions: ['Halal'] })), 'the restrictions in use stay as they are');
  assertEqual(sanitizeSnapshot({ restrictions: [] }).restrictions, [], 'an empty list is a real setting');
  const mixed = inspectImport('{"version":1,"restrictions":["halal","Gluten-free","Gluten-free",5]}');
  assertEqual(mixed.patch.restrictions, ['halal']);
  assertEqual(mixed.unknownRestrictions, ['Gluten-free']);
  assertEqual(mixed.ignored, []);
  const only = inspectImport('{"version":1,"restrictions":["HALAL"]}');
  assertEqual(only.ignored, ['restrictions'], 'reported with the other settings that cannot be used');
  assertEqual(only.unknownRestrictions, ['HALAL']);
  assertEqual(inspectImport('{"version":1}').unknownRestrictions, []);
});

// ----- Several tabs ---------------------------------------------------------------

const ENTRY = { id: 'day-x', refType: 'ingredient', refId: 'egg-whole', servings: 1 };

test('two tabs: a save in the older tab keeps the meals, day entries and settings the newer one saved', async () => {
  await withStorage({}, async () => {
    const older = makeState({ ...INITIAL_STATE });
    attachAutoSave(older);
    const newer = makeState({ ...INITIAL_STATE });
    attachAutoSave(newer);
    newer.set({ userMeals: [MEAL_A] });
    newer.set({ dayPlan: { entries: [ENTRY] } });
    newer.set({ restrictions: ['halal'] });
    await wait(450);
    assertEqual(stored(BLOB_KEY).restrictions, ['halal'], 'the newer tab saved');

    // The older tab hears nothing (a frozen tab is sent no storage event)
    // and changes one setting of its own.
    older.set({ theme: 'dark' });
    await wait(450);
    const blob = stored(BLOB_KEY);
    assertSame(blob.userMeals, [MEAL_A], 'the meal is still in the blob');
    assertSame(stored(MEALS_KEY), [MEAL_A], 'and in its own copy');
    assertSame(blob.dayPlan.entries, [ENTRY], 'the day entry too');
    assertSame(stored(PLAN_KEY).entries, [ENTRY]);
    assertEqual(blob.restrictions, ['halal'], 'and Halal');
    assertEqual(blob.theme, 'dark', 'the older tab\'s own change is saved');
    assertSame(older.get('userMeals'), [MEAL_A], 'the older tab now shows the meal');
    assertSame(older.get('dayPlan').entries, [ENTRY]);
    assertEqual(older.get('restrictions'), ['halal'], 'and hides what Halal hides');
  });
});

test('two tabs: a meal list changed in both is merged by id', async () => {
  await withStorage({}, async () => {
    const MEAL_C = { id: 'ws-meal-c', name: 'Made in the newer tab', ingredients: [] };
    const older = makeState({ ...INITIAL_STATE });
    attachAutoSave(older);
    older.set({ userMeals: [MEAL_A, MEAL_B] });
    const newer = makeState({ ...INITIAL_STATE, userMeals: [MEAL_A, MEAL_B] });
    attachAutoSave(newer);
    newer.set({ userMeals: [MEAL_A, MEAL_C] });   // adds one meal, removes another

    const renamed = { ...MEAL_A, name: 'Renamed in the older tab' };
    older.set({ userMeals: [renamed, MEAL_B] });  // edits its copy of the first
    assertSame(stored(MEALS_KEY), [renamed, MEAL_C], 'the edit, the added meal, and not the removed one');
    assertSame(stored(BLOB_KEY).userMeals, [renamed, MEAL_C]);
    assertSame(older.get('userMeals'), [renamed, MEAL_C], 'the older tab shows the merge');

    newer.set({ dayPlan: { entries: [ENTRY] } });
    const own = { ...ENTRY, id: 'day-y', refId: 'avocado' };
    older.set({ dayPlan: { entries: [own] } });
    assertSame(stored(PLAN_KEY).entries, [own, ENTRY], 'day entries added in each tab are both kept');
  });
});

test('two tabs: what another tab saved is taken in and not written back', async () => {
  await withStorage({}, async () => {
    const older = makeState({ ...INITIAL_STATE, userMeals: [MEAL_A, MEAL_B], selectedIngredientId: MEAL_B.id });
    attachAutoSave(older);
    const newer = makeState({ ...INITIAL_STATE, userMeals: [MEAL_A, MEAL_B] });
    attachAutoSave(newer);
    newer.set({ userMeals: [MEAL_A], restrictions: ['halal'] });
    await wait(450);

    const original = Storage.prototype.setItem;
    let writes = 0;
    Storage.prototype.setItem = function setItem(...args) { writes += 1; return original.apply(this, args); };
    try {
      const taken = takeInFromStorage(older);
      assertEqual(taken.slice().sort(), ['restrictions', 'userMeals']);
      assertSame(older.get('userMeals'), [MEAL_A]);
      assertEqual(older.get('restrictions'), ['halal']);
      assertEqual(older.get('selectedIngredientId'), null, 'a selected meal the other tab removed is let go');
      await wait(450);
      assertEqual(writes, 0, 'taking in writes nothing, at once or after the pause');
      assertEqual(takeInFromStorage(older), [], 'looking again finds nothing new');
    } finally {
      Storage.prototype.setItem = original;
    }
  });
});

/* What a tab still running the version before this one writes: a version-1
 * blob and copies holding the lists it loaded, plus whatever it made itself. */
function writeAsOlderVersion({ userMeals, entries, restrictions }) {
  localStorage.setItem(BLOB_KEY, JSON.stringify({
    version: 1, theme: 'dark', userMeals, dayPlan: { entries }, restrictions,
  }));
  localStorage.setItem(MEALS_KEY, JSON.stringify(userMeals));
  localStorage.setItem(PLAN_KEY, JSON.stringify({ entries }));
}

test('two tabs: a save by a tab of the older version takes nothing away, and is written over', async () => {
  for (const how of ['heard', 'not heard']) {
    await withStorage({}, async () => {
      const newer = makeState({ ...INITIAL_STATE });
      attachAutoSave(newer);
      newer.set({ userMeals: [MEAL_A] });
      newer.set({ dayPlan: { entries: [ENTRY] } });
      newer.set({ restrictions: ['halal'] });
      await wait(450);
      assertEqual(stored(BLOB_KEY).version, 2, `${how}: this version wrote its own blob`);

      // The older tab loaded before any of that, and made a meal of its own.
      writeAsOlderVersion({ userMeals: [MEAL_B], entries: [], restrictions: [] });
      if (how === 'heard') takeInFromStorage(newer);
      else newer.set({ theme: 'light' });
      await wait(450);

      assertSame(newer.get('userMeals'), [MEAL_A, MEAL_B], `${how}: the meal stays, and the older tab's own is added`);
      assertSame(newer.get('dayPlan').entries, [ENTRY], `${how}: the day entry stays`);
      assertEqual(newer.get('restrictions'), ['halal'], `${how}: Halal stays on`);
      const blob = stored(BLOB_KEY);
      assertEqual(blob.version, 2, `${how}: this page wrote its state back`);
      assertSame(blob.userMeals, [MEAL_A, MEAL_B], `${how}: the blob holds both meals`);
      assertSame(stored(MEALS_KEY), [MEAL_A, MEAL_B], `${how}: and so does their copy`);
      assertSame(stored(PLAN_KEY).entries, [ENTRY], `${how}: the day plan is back in storage`);
      assertEqual(blob.restrictions, ['halal'], `${how}: and Halal`);
    });
  }
});

test('two tabs: a restriction ticked in each before either heard the other keeps both', async () => {
  await withStorage({}, async () => {
    const older = makeState({ ...INITIAL_STATE });
    const newer = makeState({ ...INITIAL_STATE });
    attachAutoSave(older);
    attachAutoSave(newer);
    newer.set({ restrictions: ['halal'] });
    await wait(450);
    older.set({ restrictions: ['vegan'] });
    await wait(450);
    assertEqual(stored(BLOB_KEY).restrictions, ['vegan', 'halal'], 'the save holds both');
    assertEqual(older.get('restrictions'), ['vegan', 'halal'], 'the saving tab shows both');
    takeInFromStorage(newer);
    assertEqual(newer.get('restrictions'), ['vegan', 'halal'], 'Halal is not switched off in the tab that ticked it');

    // One unticked in a tab while the other left it alone does go.
    newer.set({ restrictions: ['halal'] });
    await wait(450);
    takeInFromStorage(older);
    assertEqual(older.get('restrictions'), ['halal']);
  });
});

test('two tabs: the unit and its axes are written together, never split between tabs', async () => {
  const [n1, n2, n3] = NUTRIENT_FIELDS;
  const axesOf = (max) => [n1, n2, n3].map(nutrient => ({ nutrient, constraint: { min: 0, max } }));
  const maxes = (axes) => axes.map(axis => axis.constraint.max);
  await withStorage({}, async () => {
    const base = { ...INITIAL_STATE, nutrientUnit: '100g', axes: axesOf(100), axes100g: axesOf(100), axesServing: axesOf(30) };
    const older = makeState({ ...base });
    const newer = makeState({ ...base });
    savePersisted(newer);
    attachAutoSave(older);
    attachAutoSave(newer);
    newer.set({ nutrientUnit: 'serving', axes: axesOf(30) });
    await wait(450);
    // The older tab, still per 100 g, narrows an axis.
    older.set({ axes: axesOf(50), axes100g: axesOf(50) });
    await wait(450);
    const blob = stored(BLOB_KEY);
    assertEqual(blob.nutrientUnit, '100g', 'the unit of the tab that wrote the axes');
    assertEqual(maxes(blob.axes), [50, 50, 50]);
    assertEqual(maxes(blob.axesServing), [30, 30, 30], 'the per-serving windows are per-serving ones');
    const next = hydratePatch();
    assertEqual(next.nutrientUnit, '100g');
    assertEqual(maxes(next.axes), [50, 50, 50], 'the next load shows the per-100 g axes under per 100 g');
    assertEqual(maxes(next.axesServing), [30, 30, 30]);
  });
});

test('save: a stand-in state is weighed against the running page\'s record', async () => {
  await withStorage({}, async () => {
    const page = makeState({ ...INITIAL_STATE, userMeals: [MEAL_A] });
    attachAutoSave(page);
    savePersisted(page);
    const other = makeState({ ...INITIAL_STATE, userMeals: [MEAL_A] });
    attachAutoSave(other);
    other.set({ userMeals: [MEAL_A, MEAL_B] });
    // A stand-in that reads through to the page and only says viewLevel differently.
    const standIn = { get: (key) => (key === 'viewLevel' ? 'category' : (key === undefined ? { ...page.get(), viewLevel: 'category' } : page.get(key))) };
    savePersisted(standIn, { syncWith: page });
    assertSame(stored(BLOB_KEY).userMeals, [MEAL_A, MEAL_B], 'the meal saved by the other tab is kept');
    assertEqual(stored(BLOB_KEY).viewLevel, 'category', 'and the stand-in\'s setting is what is written');
    assertSame(page.get('userMeals'), [MEAL_A, MEAL_B], 'the page takes the meal in');
  });
});

// ----- A refused save ----------------------------------------------------------------

test('a save the browser refuses is reported once, and again after saving has worked', async () => {
  await withStorage({}, async () => {
    let reports = 0;
    const count = () => { reports += 1; };
    window.addEventListener('food-map:save-refused', count);
    try {
      const state = makeState({ ...INITIAL_STATE, userMeals: [MEAL_A] });
      savePersisted(state);
      assertEqual(reports, 0, 'a save that works says nothing');
      await withStorageLimits({ [BLOB_KEY]: 0, [MEALS_KEY]: 0, [PLAN_KEY]: 0 }, () => {
        savePersisted(state);
        savePersisted(state);
      });
      assertEqual(reports, 1, 'nothing could be stored: said once, not on every save');
      savePersisted(state);
      await withStorageLimits({ [BLOB_KEY]: 0 }, () => { savePersisted(state); });
      assertEqual(reports, 2, 'lists stored but settings refused counts as well');
    } finally {
      window.removeEventListener('food-map:save-refused', count);
    }
  });
});
