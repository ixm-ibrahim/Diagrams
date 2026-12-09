/* Saving, loading, exporting and importing the user's setup.
 *
 * Every state key that should survive a reload (PERSISTABLE_KEYS) is written
 * to localStorage as one versioned JSON blob. Export hands out that same
 * blob; import reads one back.
 *
 * Nothing read back is trusted. Stored state can be years old or half
 * written, and an imported file can hold anything, so both go through
 * sanitizeSnapshot: every key has a check, a value that fails it is repaired
 * when the repair is obvious and dropped otherwise, and a dropped key simply
 * keeps its default. The checks exist for one rule: nothing in storage or in
 * a file may be able to stop the app from starting.
 *
 * What the user MADE (saved meals, the day plan) is also written under a key
 * of its own, ahead of the blob. Those copies are what lets the meals
 * outlive "Reset settings", which removes the blob, and a blob that has
 * grown too large to store, which is then written without them.
 *
 * The app can be open in more than one tab, all sharing one storage. A save
 * therefore writes only what this page changed, on top of what storage holds
 * now; the meals and the day plan are merged entry by entry; and a page takes
 * in the lists (and the dietary restrictions) another tab has saved.
 */

import { INITIAL_STATE } from '../state-shape.js';
import { NUTRIENT_FIELDS, NUTRIENT_DEFAULTS } from '../data/schema.js';
import { KETO_DEFAULTS, RULE_FILTER_KEYS, resolveKetoSettings } from './keto.js';
import { VIEW_LEVELS } from './view-levels.js';
import { DIETARY_RESTRICTIONS } from './restrictions.js';

const LS_KEY = 'foodMap.state.v1';
/* The version written. Version 1 blobs (and exports) hold the same keys in a
 * shape this version reads, so they are still accepted. The number went up
 * because version 1 code cannot read what this version writes (a net-carbs
 * axis stops it at start-up): seeing a version it does not know, it starts
 * from its defaults and the meals under their own key instead. */
const SCHEMA_VERSION = 2;
const READABLE_VERSIONS = [1, 2];

const RESTRICTION_KEYS = new Set(DIETARY_RESTRICTIONS.map(restriction => restriction.key));

/* Table preferences are also written by main.js under keys of their own,
 * which predate the blob. They fill in when the blob has nothing usable for
 * them, and a reset removes them so that they cannot bring old settings
 * back. */
const SETTING_SIDE_KEYS = {
  'foodMap.tableColumns':     'tableColumns',
  'foodMap.compositeWeights': 'compositeWeights',
};

/* Owned by ui/theme-toggle.js and read by index.html before first paint.
 * Never read here; listed because a reset has to remove it too. */
const THEME_STORAGE_KEY = 'foodMap.theme';

/* Where a blob this version cannot read is copied before the first save
 * overwrites it (the error screen in boot-error.js uses the same key). */
const UNREADABLE_BLOB_KEY = 'foodMap.state.unreadable';

/* The user's own content, and the storage key holding its separate copy. */
const USER_DATA_STORAGE = {
  userMeals: 'foodMap.userMeals',
  dayPlan:   'foodMap.dayPlan',
};

/** State keys holding what the user made, as opposed to how the app is set up. */
export const USER_DATA_KEYS = Object.keys(USER_DATA_STORAGE);

/* The state keys that round-trip. Selection, hover and the dataset itself are
 * left out on purpose: they are derived or belong to one session. Every key
 * here needs a check in CHECKS below, or it is never read back. */
export const PERSISTABLE_KEYS = [
  // Appearance and panels
  'theme',
  'leftRailOpen', 'rightRailOpen',
  'legendOpen', 'axisControlsOpen', 'activeFiltersOpen',
  // What is plotted
  'viewLevel', 'categoryGroupBy', 'view', 'cameraMode', 'nutrientUnit',
  'colorScheme', 'legendHidden',
  // Axes
  'axes', 'axes100g', 'axesServing', 'sizeAxis', 'nutrientPrefs',
  'axisLabelsVisible', 'zoomAnchor',
  // Table
  'tableColumns', 'compositeWeights', 'tableSort',
  // Filters
  'ingredientFilter', 'ingredientFilterMatch', 'ingredientFilterScope',
  'categoryFilter', 'categoryFilterMatch', 'categoryFilterScope',
  'foodGroupFilter', 'foodGroupFilterMatch', 'foodGroupFilterScope',
  'tagFilter', 'tagFilterMatch', 'tagFilterScope',
  'dietFilter', 'cuisineFilter', 'dietCuisineFilterMatch', 'dietCuisineFilterScope',
  'restrictions', 'ruleFilters', 'mealSources', 'mealComposition',
  // Nutrient ranges
  'thresholds', 'thresholdsServing', 'thresholdMode', 'nutrientProfileMode',
  // Keto
  'ketoSettings', 'ketoView', 'ketoViewSnapshot',
  // Meals and the day plan
  'userMeals', 'remixMode', 'mealsCuratedOpen', 'mealsUserOpen',
  'dayPlan', 'dayTargets',
];

// ----- Checks ---------------------------------------------------------------

/* What a check returns to say "leave this key out, so its default applies".
 * A distinct value is needed because null is a legitimate setting for
 * several keys. */
const DROP = Symbol('drop');

const NUTRIENTS = new Set(NUTRIENT_FIELDS);
const DIRECTIONS = ['min', 'max'];
const ORIENTATIONS = ['ascending', 'descending'];

/* Far beyond any real recipe. The caps stop one corrupt number from turning
 * every total it is added to into Infinity. */
const MAX_GRAMS = 100000;
const MAX_SERVINGS = 1000;

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/* obj['__proto__'] = … replaces the object's prototype instead of adding a
 * property, so that one name is skipped wherever a key comes from the data
 * rather than from this file. */
function isOrdinaryKey(key) {
  return key !== '__proto__';
}

function oneOf(...allowed) {
  return (value) => (allowed.includes(value) ? value : DROP);
}

function flag(value) {
  return typeof value === 'boolean' ? value : DROP;
}

/* The strings of a list, in order. `otherwise` is what a non-list becomes. */
function textList(value, otherwise = DROP) {
  if (!Array.isArray(value)) return otherwise;
  return value.filter(item => typeof item === 'string' && item !== '');
}

/* { min, max } of finite numbers in order, or null. An axis cannot plot an
 * empty window (min = max divides by zero), a threshold can hold one. The
 * span is checked as well: two finite ends can lie further apart than a
 * number can express, and positions are worked out by dividing by it. */
function cleanRange(value, { allowEmpty }) {
  if (!isRecord(value)) return null;
  const { min, max } = value;
  if (typeof min !== 'number' || typeof max !== 'number') return null;
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(max - min)) return null;
  if (allowEmpty ? min > max : min >= max) return null;
  return { min, max };
}

/* A positive amount up to `max`, or null. A digits-only string is read as
 * the number it spells, because a hand-written file easily quotes one;
 * nothing else is coerced (Number() also turns true, [] and '' into numbers). */
function amount(value, max) {
  const n = typeof value === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(value) ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= max ? n : null;
}

/* A link is kept only if following it cannot run script: http(s), or a path
 * on this site. Browsers skip tabs, newlines and leading spaces when they
 * read a scheme, so those are removed before looking for one. */
function safeUrl(value) {
  if (typeof value !== 'string') return null;
  const compact = value.replace(/[\x00-\x20\x7f]+/g, '');
  if (compact === '') return null;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(compact);
  if (scheme && !/^https?$/i.test(scheme[1])) return null;
  return value.trim();
}

/* The direction, orientation and window of one nutrient, as stored on an
 * axis and in nutrientPrefs. A missing window is tolerated by every reader
 * (they fall back to the dataset range), so a bad one becomes null rather
 * than costing the whole entry. */
function axisSettings(entry, nutrient) {
  const defaults = NUTRIENT_DEFAULTS[nutrient] || { direction: 'max', orientation: 'ascending' };
  return {
    direction: DIRECTIONS.includes(entry.direction) ? entry.direction : defaults.direction,
    orientation: ORIENTATIONS.includes(entry.orientation) ? entry.orientation : defaults.orientation,
    constraint: cleanRange(entry.constraint, { allowEmpty: false }),
  };
}

/* The scene destructures exactly three axes and looks each nutrient up in
 * the dataset ranges, and the pickers assume three different nutrients. A
 * list that breaks any of that cannot be patched up entry by entry. */
function cleanAxes(value) {
  if (!Array.isArray(value) || value.length !== 3) return DROP;
  const used = new Set();
  const axes = [];
  for (const entry of value) {
    if (!isRecord(entry) || !NUTRIENTS.has(entry.nutrient) || used.has(entry.nutrient)) return DROP;
    used.add(entry.nutrient);
    axes.push({ ...entry, ...axisSettings(entry, entry.nutrient) });
  }
  return axes;
}

/* A nutrient the save does not mention is left out: readers fall back to
 * that nutrient's defaults, and an import keeps the entry already in use.
 * Beside the per-100 g window an entry can hold the per-serving one the
 * nutrient last had on an axis (ui/axis-picker.js). */
function cleanNutrientPrefs(value) {
  if (!isRecord(value)) return DROP;
  const prefs = {};
  for (const nutrient of NUTRIENT_FIELDS) {
    const entry = value[nutrient];
    if (!isRecord(entry)) continue;
    const pref = { ...entry, ...axisSettings(entry, nutrient) };
    if (hasOwn(entry, 'constraintServing')) {
      const perServing = cleanRange(entry.constraintServing, { allowEmpty: false });
      if (perServing) pref.constraintServing = perServing;
      else delete pref.constraintServing;
    }
    prefs[nutrient] = pref;
  }
  return prefs;
}

function cleanSizeAxis(value) {
  if (!isRecord(value)) return DROP;
  const nutrient = NUTRIENTS.has(value.nutrient) ? value.nutrient : null;
  const constraint = cleanRange(value.constraint, { allowEmpty: false });
  return {
    enabled: value.enabled === true && nutrient !== null && constraint !== null,
    nutrient,
    constraint,
  };
}

/* A nutrient left out here is filled in by the caller: main.js adds the
 * default range at boot, importJson keeps the range already in use. */
function cleanThresholds(value) {
  if (!isRecord(value)) return DROP;
  const thresholds = {};
  for (const nutrient of NUTRIENT_FIELDS) {
    const range = cleanRange(value[nutrient], { allowEmpty: true });
    if (range) thresholds[nutrient] = range;
  }
  return thresholds;
}

function cleanLegendHidden(value) {
  if (!isRecord(value)) return DROP;
  const hidden = { rgb: [], food_group: [] };
  for (const [scheme, rows] of Object.entries(value)) {
    const list = textList(rows, null);
    if (list && isOrdinaryKey(scheme)) hidden[scheme] = list;
  }
  return hidden;
}

function cleanFlagMap(value) {
  if (!isRecord(value)) return DROP;
  const flags = {};
  for (const [key, on] of Object.entries(value)) {
    if (typeof on === 'boolean' && isOrdinaryKey(key)) flags[key] = on;
  }
  return flags;
}

function cleanWeights(value) {
  if (!isRecord(value)) return DROP;
  const weights = {};
  for (const [key, weight] of Object.entries(value)) {
    if (typeof weight === 'number' && Number.isFinite(weight) && weight >= 0 && isOrdinaryKey(key)) {
      weights[key] = weight;
    }
  }
  return weights;
}

function cleanTableSort(value) {
  if (value === null) return null;
  if (!isRecord(value) || typeof value.column !== 'string' || value.column === '') return DROP;
  if (value.direction !== 'asc' && value.direction !== 'desc') return DROP;
  return { column: value.column, direction: value.direction };
}

function cleanIngredientFilter(value) {
  if (!isRecord(value)) return DROP;
  return { ...value, excludedIds: textList(value.excludedIds, []) };
}

function cleanIncludeExclude(value) {
  if (!isRecord(value)) return DROP;
  return { included: textList(value.included, []), excluded: textList(value.excluded, []) };
}

function cleanIncludeOnly(value) {
  if (!isRecord(value)) return DROP;
  return { included: textList(value.included, []) };
}

function cleanComposition(value) {
  if (!isRecord(value)) return DROP;
  return { added: textList(value.added, []), removed: textList(value.removed, []) };
}

function cleanRuleFilters(value) {
  if (!Array.isArray(value)) return DROP;
  return [...new Set(value.filter(key => RULE_FILTER_KEYS.includes(key)))];
}

/* The non-empty strings of a list; anything else is no list of names. */
function restrictionNames(value) {
  return Array.isArray(value) ? value.filter(item => typeof item === 'string' && item !== '') : [];
}

/* A name the filter does not know hides nothing, so it must not reach the
 * state, where the panel and the chips would show it as a restriction in
 * force. A list that names restrictions but none this version knows is
 * unusable as a whole: the restrictions in use then stay as they are, and an
 * import reports the key with the other settings it cannot use. */
function cleanRestrictions(value) {
  if (!Array.isArray(value)) return DROP;
  const named = restrictionNames(value);
  const known = [...new Set(named.filter(key => RESTRICTION_KEYS.has(key)))];
  return named.length > 0 && known.length === 0 ? DROP : known;
}

function cleanMealSources(value) {
  if (!isRecord(value)) return DROP;
  return { ...INITIAL_STATE.mealSources, ...cleanFlagMap(value) };
}

/* Stored as the user's overrides only, so that a later change to a default
 * still reaches the limits they never touched. resolveKetoSettings supplies
 * the allowed range of each number. */
function cleanKetoSettings(value) {
  if (value === null) return null;
  if (!isRecord(value)) return DROP;
  const given = {};
  for (const key of Object.keys(KETO_DEFAULTS)) {
    const n = amount(value[key], Number.MAX_VALUE);
    if (n !== null) given[key] = n;
  }
  const resolved = resolveKetoSettings(given);
  const overrides = {};
  for (const key of Object.keys(given)) overrides[key] = resolved[key];
  return Object.keys(overrides).length > 0 ? overrides : null;
}

function cleanDayTargets(value) {
  if (value === null) return null;
  if (!isRecord(value)) return DROP;
  const targets = {};
  for (const [key, target] of Object.entries(value)) {
    if (!isOrdinaryKey(key)) continue;
    targets[key] = typeof target === 'number' && Number.isFinite(target) && target >= 0 ? target : null;
  }
  return targets;
}

/* Entries are removed by id, so each one must end up with an id nothing
 * else in the list has. */
function cleanDayPlan(value) {
  if (!isRecord(value)) return DROP;
  const entries = [];
  const taken = new Set();
  let counter = 0;
  for (const raw of Array.isArray(value.entries) ? value.entries : []) {
    if (!isRecord(raw)) continue;
    if (raw.refType !== 'ingredient' && raw.refType !== 'meal') continue;
    if (typeof raw.refId !== 'string' || raw.refId === '') continue;
    const servings = amount(raw.servings, MAX_SERVINGS);
    if (servings === null) continue;
    const usable = (typeof raw.id === 'string' && raw.id !== '')
      || (typeof raw.id === 'number' && Number.isFinite(raw.id));
    let id = raw.id;
    if (!usable || taken.has(String(id))) {
      do { counter += 1; id = `entry-${counter}`; } while (taken.has(id));
    }
    taken.add(String(id));
    entries.push({ ...raw, id, servings });
  }
  return { ...value, entries };
}

/* Optional fields of a meal record, by the type their readers assume. A
 * field of the wrong type is removed, so the reader's own default applies. */
const MEAL_TEXT_FIELDS = ['notes', 'serving_label', 'cuisine'];
const MEAL_LIST_FIELDS = ['tags', 'ingredient_categories', 'example_ingredients', 'contains'];

/* One saved meal, or null when it cannot be kept: without an id it can be
 * neither selected, edited nor merged. Fields this file does not know are
 * carried through untouched; other modules may store their own. */
function cleanUserMeal(raw) {
  if (!isRecord(raw) || typeof raw.id !== 'string' || raw.id === '') return null;
  const meal = { ...raw };

  meal.name = typeof raw.name === 'string' && raw.name.trim() !== '' ? raw.name : 'Untitled meal';

  meal.ingredients = [];
  for (const row of Array.isArray(raw.ingredients) ? raw.ingredients : []) {
    if (!isRecord(row)) continue;
    // Saves from before foods were renamed ingredients call the id `foodId`.
    const { foodId, ...rest } = row;
    const ingredientId = typeof row.ingredientId === 'string' ? row.ingredientId : foodId;
    const grams = amount(row.grams, MAX_GRAMS);
    if (typeof ingredientId !== 'string' || ingredientId === '' || grams === null) continue;
    meal.ingredients.push({ ...rest, ingredientId, grams });
  }

  if (hasOwn(raw, 'servings')) {
    const servings = amount(raw.servings, MAX_SERVINGS);
    if (servings !== null && servings >= 1) meal.servings = servings;
    else delete meal.servings;
  }
  if (hasOwn(raw, 'yield_grams')) {
    const grams = amount(raw.yield_grams, MAX_GRAMS);
    if (grams !== null) meal.yield_grams = grams;
    else delete meal.yield_grams;
  }
  if (hasOwn(raw, 'url')) {
    const url = safeUrl(raw.url);
    if (url !== null) meal.url = url;
    else delete meal.url;
  }
  for (const field of MEAL_TEXT_FIELDS) {
    if (hasOwn(raw, field) && typeof raw[field] !== 'string') delete meal[field];
  }
  for (const field of MEAL_LIST_FIELDS) {
    if (!hasOwn(raw, field)) continue;
    const list = textList(raw[field], null);
    if (list) meal[field] = list;
    else delete meal[field];
  }
  return meal;
}

function cleanUserMeals(value) {
  if (!Array.isArray(value)) return DROP;
  const meals = [];
  const seen = new Set();
  for (const raw of value) {
    const meal = cleanUserMeal(raw);
    if (!meal || seen.has(meal.id)) continue;
    seen.add(meal.id);
    meals.push(meal);
  }
  return meals;
}

/* What the saved Keto-view snapshot may not carry. It is put back when the
 * view is switched off, possibly sessions later: holding the user's content
 * or the numbers they typed into settings would undo whatever they added or
 * changed in between. A snapshot inside a snapshot has no meaning. */
const SNAPSHOT_EXCLUDES = new Set([...USER_DATA_KEYS, 'ketoSettings', 'dayTargets', 'ketoViewSnapshot']);

function cleanViewSnapshot(value) {
  if (value === null) return null;
  if (!isRecord(value)) return DROP;
  const settings = {};
  for (const key of PERSISTABLE_KEYS) {
    if (!SNAPSHOT_EXCLUDES.has(key) && hasOwn(value, key)) settings[key] = value[key];
  }
  const snapshot = sanitizeKeys(settings);
  // It was taken while the view was off; anything else would switch it back on.
  if (snapshot.ketoView !== false) delete snapshot.ketoView;
  return snapshot;
}

const anyOrAll = oneOf('any', 'all');

const CHECKS = {
  theme: oneOf('light', 'dark', 'auto'),
  leftRailOpen: flag,
  rightRailOpen: flag,
  legendOpen: flag,
  axisControlsOpen: flag,
  activeFiltersOpen: flag,

  viewLevel: oneOf(...Object.values(VIEW_LEVELS)),
  categoryGroupBy: oneOf('food_group', 'category', 'subcategory'),
  view: oneOf('3d', 'table'),
  cameraMode: oneOf('perspective', 'orthographic'),
  nutrientUnit: oneOf('100g', 'serving'),
  colorScheme: oneOf('rgb', 'food_group'),
  legendHidden: cleanLegendHidden,

  axes: cleanAxes,
  axes100g: cleanAxes,
  axesServing: cleanAxes,
  sizeAxis: cleanSizeAxis,
  nutrientPrefs: cleanNutrientPrefs,
  axisLabelsVisible: flag,
  zoomAnchor: oneOf('left', 'center', 'right'),

  tableColumns: cleanFlagMap,
  compositeWeights: cleanWeights,
  tableSort: cleanTableSort,

  ingredientFilter: cleanIngredientFilter,
  ingredientFilterMatch: anyOrAll,
  ingredientFilterScope: anyOrAll,
  categoryFilter: cleanIncludeExclude,
  categoryFilterMatch: anyOrAll,
  categoryFilterScope: anyOrAll,
  foodGroupFilter: cleanIncludeExclude,
  foodGroupFilterMatch: anyOrAll,
  foodGroupFilterScope: anyOrAll,
  tagFilter: (value) => textList(value),
  tagFilterMatch: anyOrAll,
  tagFilterScope: anyOrAll,
  dietFilter: cleanIncludeOnly,
  cuisineFilter: cleanIncludeOnly,
  dietCuisineFilterMatch: anyOrAll,
  dietCuisineFilterScope: anyOrAll,
  restrictions: cleanRestrictions,
  ruleFilters: cleanRuleFilters,
  mealSources: cleanMealSources,
  mealComposition: cleanComposition,

  thresholds: cleanThresholds,
  thresholdsServing: cleanThresholds,
  // 'highlight' was a third mode once. A save that still names it must land
  // on a mode that exists, so this key falls back to a value, not to a drop.
  thresholdMode: (value) => (value === 'score' ? 'score' : 'filter'),
  nutrientProfileMode: oneOf('narrowest', 'widest'),

  ketoSettings: cleanKetoSettings,
  ketoView: flag,
  ketoViewSnapshot: cleanViewSnapshot,

  userMeals: cleanUserMeals,
  remixMode: oneOf('category', 'ingredient'),
  mealsCuratedOpen: flag,
  mealsUserOpen: flag,
  dayPlan: cleanDayPlan,
  dayTargets: cleanDayTargets,
};

/* Run the check of every saved key present in `raw`. A check that throws
 * counts as a failed check: the guarantee is that bad input costs at most
 * the keys it is in. */
function sanitizeKeys(raw) {
  const patch = {};
  for (const key of PERSISTABLE_KEYS) {
    if (!hasOwn(raw, key) || !CHECKS[key]) continue;
    let value;
    try {
      value = CHECKS[key](raw[key]);
    } catch {
      value = DROP;
    }
    if (value !== DROP) patch[key] = value;
  }
  return patch;
}

/* Saves from before the category and food-group filters became global kept
 * meal-only versions of them in `mealFilters`. Carry those picks over, but
 * only into a filter the user has not set since. `mealFilters` itself is no
 * longer saved, so the next save ends the carrying-over for good; while it
 * was kept, a filter the user had cleared came back on every load. */
function liftMealFilters(raw, patch) {
  const old = raw.mealFilters;
  if (!isRecord(old)) return;
  const included = textList(old.categories, []);
  const excluded = textList(old.categoriesExcluded, []);
  const groupsExcluded = textList(old.foodGroupsExcluded, []);
  const categories = patch.categoryFilter;
  if ((included.length > 0 || excluded.length > 0)
      && (!categories || (categories.included.length === 0 && categories.excluded.length === 0))) {
    patch.categoryFilter = { included, excluded };
  }
  const groups = patch.foodGroupFilter;
  if (groupsExcluded.length > 0 && (!groups || groups.excluded.length === 0)) {
    patch.foodGroupFilter = { included: groups ? groups.included : [], excluded: groupsExcluded };
  }
}

/* `axes` must be the very same list as the slot of the unit in use: main.js
 * copies one into the other whenever they are not the same object, so two
 * equal lists would still trigger a write, and into the wrong slot if the
 * unit changes in the same step. */
function reconcileAxes(raw, patch, unitInUse) {
  const unit = patch.nutrientUnit || unitInUse || INITIAL_STATE.nutrientUnit;
  const slot = unit === 'serving' ? 'axesServing' : 'axes100g';
  if (!patch.axes) {
    if (patch[slot]) patch.axes = patch[slot];
    return;
  }
  if (!hasOwn(raw, 'axes100g') && !hasOwn(raw, 'axesServing')) {
    // A save from before each unit had its own axes: its one list held
    // per-100 g windows, whatever unit was showing.
    patch.axes100g = patch.axes;
    return;
  }
  // A serving slot the save never had is left to its default: the only
  // list on offer would be one sized for the other unit.
  if (slot === 'axes100g' || hasOwn(raw, slot)) patch[slot] = patch.axes;
}

/**
 * Turn anything that claims to be a saved snapshot into a patch that is safe
 * to hand to state.set(): only saved keys, each one checked. `unit` is the
 * nutrient unit in use when the snapshot does not name one (an import into a
 * running app); at boot it is the default.
 */
export function sanitizeSnapshot(raw, { unit = null } = {}) {
  if (!isRecord(raw)) return {};
  const patch = sanitizeKeys(raw);
  liftMealFilters(raw, patch);
  reconcileAxes(raw, patch, unit);
  return patch;
}

// ----- Snapshots ------------------------------------------------------------

export function snapshotPersistable(state) {
  const snap = { version: SCHEMA_VERSION };
  for (const key of PERSISTABLE_KEYS) {
    const v = state.get(key);
    if (v !== undefined) snap[key] = v;
  }
  return snap;
}

/* main.js files state.axes under the unit it believes is in use, and learns
 * of a unit change only after it has handled the axes change made by the
 * same set(). A patch that switches unit and axes together would therefore
 * store the incoming axes under the outgoing unit. Switching the unit on its
 * own first keeps each list in its own slot. */
function setUnitFirst(state, patch) {
  const unit = patch.nutrientUnit;
  if (unit !== undefined && unit !== state.get('nutrientUnit')) {
    state.set({ nutrientUnit: unit });
  }
  state.set(patch);
}

/* Put a snapshot taken with snapshotPersistable() back into the state.
 * Used to restore the user's setup after something temporary changed it
 * (the guided tour). Keys absent from the snapshot are left alone, which is
 * how a caller keeps this from undoing work: a snapshot that still held
 * USER_DATA_KEYS would remove every meal added since it was taken. */
export function applySnapshot(state, snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return [];
  const patch = {};
  for (const key of PERSISTABLE_KEYS) {
    if (key in snapshot) patch[key] = snapshot[key];
  }
  setUnitFirst(state, patch);
  return Object.keys(patch);
}

// ----- Storage --------------------------------------------------------------

function readJson(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

export function loadPersisted() {
  const parsed = readJson(LS_KEY);
  if (!isRecord(parsed) || !READABLE_VERSIONS.includes(parsed.version)) return null;
  return parsed;
}

/* The values kept outside the blob, unchecked, keyed by state key. */
function readSeparateKeys(storageKeyToStateKey) {
  const found = {};
  for (const [storageKey, stateKey] of Object.entries(storageKeyToStateKey)) {
    const value = readJson(storageKey);
    if (value !== undefined) found[stateKey] = value;
  }
  return found;
}

function readUserDataCopies() {
  const byStorageKey = Object.fromEntries(
    Object.entries(USER_DATA_STORAGE).map(([stateKey, storageKey]) => [storageKey, stateKey]),
  );
  return readSeparateKeys(byStorageKey);
}

/* Everything stored outside the blob, unchecked. hydratePatch() is the
 * checked way in; this stays exported for callers that only want to look. */
export function loadLegacyPatch() {
  return { ...readSeparateKeys(SETTING_SIDE_KEYS), ...readUserDataCopies() };
}

/* false when the value could not be stored: storage is switched off (private
 * mode) or full, or the value has no JSON form. */
function writeJson(storageKey, value) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function writeUserDataCopies(source) {
  let complete = true;
  for (const [stateKey, storageKey] of Object.entries(USER_DATA_STORAGE)) {
    if (source[stateKey] === undefined) continue;
    if (!writeJson(storageKey, source[stateKey])) complete = false;
  }
  return complete;
}

function withoutUserData(snapshot) {
  const settings = { ...snapshot };
  for (const key of USER_DATA_KEYS) delete settings[key];
  return settings;
}

/* For when the whole blob cannot be stored while the lists are safe under
 * their own keys. A blob is read back in preference to those copies, so one
 * left holding older lists would undo whatever was added since. Without the
 * lists it is also smaller, which may be all it takes to fit. Returns
 * whether the current settings are stored. */
function saveBlobWithoutUserData(snap) {
  if (writeJson(LS_KEY, withoutUserData(snap))) return true;
  const stale = loadPersisted();
  if (!stale || !USER_DATA_KEYS.some(key => hasOwn(stale, key))) return false;
  if (writeJson(LS_KEY, withoutUserData(stale))) return false;
  // Settings that are out of date anyway are the cheaper thing to lose.
  try { localStorage.removeItem(LS_KEY); } catch { /* storage cannot be used at all */ }
  return false;
}

let debounceTimer = null;
/* The state whose save the timer is holding. */
let pendingState = null;
let savingPaused = false;
let savesOnPageHide = false;

function cancelPendingSave() {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = null;
  pendingState = null;
}

// ----- Several tabs ---------------------------------------------------------

/* Per state of a running page (attachAutoSave), two records of JSON text,
 * both taken whenever the page was last in step with storage (autosaving
 * began, it saved, it took in another tab's change):
 *   own    - every saved key as this page had it. A key whose value differs
 *            now is one this page has changed since.
 *   stored - the keys taken in, as storage held them, checked. A key whose
 *            stored value differs now is one another tab has saved since. */
const syncs = new WeakMap();

/* Besides the user's lists, the one setting taken in from another tab as soon
 * as it is saved there: a restriction switched on in one tab must not leave
 * the other showing what it was meant to hide. */
const TAKEN_IN_KEYS = [...USER_DATA_KEYS, 'restrictions'];

/* Set while this page puts another tab's values into its state, so that the
 * change is not mistaken for one of its own and saved straight back. */
let takingIn = false;

const textOf = (value) => (value === undefined ? undefined : JSON.stringify(value));

/* What a fresh load would read from storage for the keys taken in, checked,
 * and the blob itself. */
function storedTakenIn() {
  const stored = loadPersisted();
  const lists = {
    ...sanitizeKeys(readUserDataCopies()),
    ...(stored ? sanitizeKeys(pick(stored, USER_DATA_KEYS)) : {}),
  };
  if (stored && hasOwn(stored, 'restrictions')) {
    const restrictions = sanitizeKeys({ restrictions: stored.restrictions }).restrictions;
    if (restrictions !== undefined) lists.restrictions = restrictions;
  }
  return { stored, lists };
}

function readTakenIn() {
  try {
    return storedTakenIn();
  } catch {
    return null;
  }
}

/* The version of the blob storage holds, or null without one. */
function storedVersion(found) {
  return found && found.stored ? found.stored.version : null;
}

/* `written`: the snapshot a stand-in state just wrote for this page (see
 * savePersisted). Storage then holds the stand-in's values, not the page's,
 * and the record says so; otherwise a later save of the stand-in would take
 * a value it had written over as one storage still holds. */
function noteSync(state, written = null) {
  const found = readTakenIn();
  const own = new Map();
  for (const key of PERSISTABLE_KEYS) own.set(key, textOf(written ? written[key] : state.get(key)));
  const stored = new Map();
  for (const key of TAKEN_IN_KEYS) {
    const value = found && found.lists[key] !== undefined ? found.lists[key] : state.get(key);
    stored.set(key, textOf(value));
  }
  syncs.set(state, { own, stored, version: storedVersion(found) });
}

/* A blob of an older version, found after this page saw one of its own
 * version, was written by a tab still running the older code. That code
 * neither reads nor merges what this version writes: it saves the lists and
 * settings it loaded, however old. Taken in as the other tab's removals,
 * that would wipe the meals, the day plan and the restrictions made since;
 * so only what it adds is taken in, and this page writes its own state back
 * over it. */
function isOlderVersionWrite(sync, found) {
  const version = storedVersion(found);
  return sync.version === SCHEMA_VERSION && Number.isFinite(version) && version < SCHEMA_VERSION;
}

function entriesOf(key, list) {
  if (key === 'dayPlan') return isRecord(list) && Array.isArray(list.entries) ? list.entries : [];
  return Array.isArray(list) ? list : [];
}

function parseText(text) {
  try {
    return text === undefined ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

/* Three-way merge of one list by entry id. `mineBefore` and `theirsBefore`
 * are the page's list and storage's list when the two were last in step;
 * `mine` and `theirs` are those lists now. What either side added is kept;
 * what one side removed or edited while the other left it alone is removed
 * or edited; an entry both changed keeps this page's version. */
function mergeEntries(mineBefore, mine, theirsBefore, theirs) {
  const idOf = (entry) => String(entry && entry.id);
  const textsById = (list) => new Map(list.map(entry => [idOf(entry), JSON.stringify(entry)]));
  const mineWas = textsById(mineBefore);
  const theirsWas = textsById(theirsBefore);
  const theirsById = new Map(theirs.map(entry => [idOf(entry), entry]));
  const mineIds = new Set(mine.map(idOf));
  const merged = [];
  for (const entry of mine) {
    const id = idOf(entry);
    if (mineWas.get(id) !== JSON.stringify(entry)) {
      merged.push(entry);                    // added or edited here
    } else if (theirsById.has(id)) {
      const their = theirsById.get(id);
      merged.push(theirsWas.get(id) !== JSON.stringify(their) ? their : entry);
    } else if (!theirsWas.has(id)) {
      merged.push(entry);                    // never reached storage
    }                                        // otherwise removed there
  }
  for (const entry of theirs) {
    const id = idOf(entry);
    // Added there.
    if (!mineIds.has(id) && !mineWas.has(id) && !theirsWas.has(id)) merged.push(entry);
  }
  return merged;
}

/* Restriction keys as entries, so that they merge like the lists do: one
 * ticked in either tab is kept, one unticked in a tab while the other left it
 * alone goes. */
const asEntries = (keys) => (Array.isArray(keys) ? keys : []).map(key => ({ id: key }));

function entriesBefore(key, sync, which) {
  const text = sync[which].get(key);
  return key === 'restrictions' ? asEntries(parseText(text)) : entriesOf(key, parseText(text));
}

function mergeList(key, sync, mine, theirs) {
  if (key === 'restrictions') {
    return mergeEntries(entriesBefore(key, sync, 'own'), asEntries(mine),
      entriesBefore(key, sync, 'stored'), asEntries(theirs)).map(entry => entry.id);
  }
  const entries = mergeEntries(
    entriesBefore(key, sync, 'own'), entriesOf(key, mine),
    entriesBefore(key, sync, 'stored'), entriesOf(key, theirs),
  );
  return key === 'dayPlan' ? { ...(isRecord(mine) ? mine : theirs), entries } : entries;
}

/* From a write of older code: this page's list, plus the entries the other
 * tab has that this page has never had and storage never held when the two
 * were last in step (made there since). Nothing is removed or edited. */
function olderVersionAdditions(key, sync, mine, theirs) {
  const restrictions = key === 'restrictions';
  const listOf = (value) => (restrictions ? asEntries(value) : entriesOf(key, value));
  const idOf = (entry) => String(entry && entry.id);
  const known = new Set([
    ...listOf(mine), ...entriesBefore(key, sync, 'own'), ...entriesBefore(key, sync, 'stored'),
  ].map(idOf));
  const added = listOf(theirs).filter(entry => !known.has(idOf(entry)));
  if (added.length === 0) return undefined;
  if (restrictions) return [...listOf(mine), ...added].map(entry => entry.id);
  const entries = [...entriesOf(key, mine), ...added];
  return key === 'dayPlan' ? { ...(isRecord(mine) ? mine : {}), entries } : entries;
}

/* For each key taken in that another tab has saved since this page was last
 * in step: the value this page should now hold (storage's, or for a key this
 * page has changed as well, the merge of the two). `olderVersion`: the write
 * came from older code, and only its additions count. */
function otherTabChanges(state, sync, lists, { olderVersion = false } = {}) {
  const patch = {};
  for (const key of TAKEN_IN_KEYS) {
    const theirs = lists[key];
    const theirsText = textOf(theirs);
    if (theirs === undefined || theirsText === sync.stored.get(key)) continue;
    const mine = state.get(key);
    const mineText = textOf(mine);
    if (mineText === theirsText) continue;
    if (olderVersion) {
      const added = olderVersionAdditions(key, sync, mine, theirs);
      if (added !== undefined) patch[key] = added;
    } else if (mineText === sync.own.get(key)) {
      patch[key] = theirs;
    } else {
      patch[key] = mergeList(key, sync, mine, theirs);
    }
  }
  return patch;
}

/* Put another tab's values into this page's state without saving them back.
 * A selection or an open Remix that points at a meal the other tab removed
 * is cleared, as an import does. */
function takeIn(state, patch) {
  if (Object.keys(patch).length === 0) return;
  const extra = {};
  if (patch.userMeals) {
    const remaining = new Set(patch.userMeals.map(meal => meal.id));
    const removed = new Set((state.get('userMeals') || [])
      .map(meal => meal && meal.id)
      .filter(id => !remaining.has(id)));
    if (removed.has(state.get('selectedIngredientId'))) extra.selectedIngredientId = null;
    const draft = state.get('mealDraft');
    if (draft && removed.has(draft.mealId)) extra.mealDraft = null;
  }
  takingIn = true;
  try {
    state.set({ ...patch, ...extra });
  } finally {
    takingIn = false;
  }
}

/**
 * Take in what another tab has saved since this page last looked: the meals,
 * the day plan and the dietary restrictions. Writes nothing. Returns the
 * keys taken in.
 */
export function takeInFromStorage(state) {
  const sync = syncs.get(state);
  if (!sync || savingPaused || takingIn) return [];
  const found = readTakenIn();
  if (!found) return [];
  if (isOlderVersionWrite(sync, found)) {
    const patch = otherTabChanges(state, sync, found.lists, { olderVersion: true });
    takeIn(state, patch);
    // Storage now holds the older tab's stale copy; this page's goes back.
    debouncedSave(state);
    return Object.keys(patch);
  }
  const patch = otherTabChanges(state, sync, found.lists);
  takeIn(state, patch);
  sync.version = storedVersion(found);
  for (const key of TAKEN_IN_KEYS) {
    const theirs = found.lists[key];
    if (theirs === undefined) continue;
    sync.stored.set(key, textOf(theirs));
    // In step again, unless the page holds a change of its own that its
    // next save still has to write.
    if (textOf(state.get(key)) === textOf(theirs)) sync.own.set(key, textOf(theirs));
  }
  return Object.keys(patch);
}

/* Settings that only make sense together: state.axes is the list of the unit
 * in use, and the Keto view's snapshot restores the unit, the axes, the rule
 * filters and the score weights it was taken from (KETO_VIEW_SNAPSHOT_KEYS in
 * ui/keto-view.js). Taken key by key from two tabs they can disagree, such as
 * per-serving axes holding per-100 g windows; so a page that changed one
 * writes them all. */
export const COUPLED_SETTINGS = [
  'nutrientUnit', 'axes', 'axes100g', 'axesServing', 'ruleFilters', 'compositeWeights',
  'ketoView', 'ketoViewSnapshot',
];

/* The snapshot to write for a page that may share storage with other tabs:
 * what storage holds now, checked, with the keys this page has changed laid
 * over it. A key this page has left alone keeps the stored value, which may
 * be one another tab wrote; one storage lacks, or holds unusable, is written
 * from this page. */
function layeredOnStored(snap, sync, stored) {
  if (!stored) return snap;
  const checked = sanitizeKeys(stored);
  const layered = { version: SCHEMA_VERSION };
  const coupledChangedHere = COUPLED_SETTINGS.some(key => textOf(snap[key]) !== sync.own.get(key));
  for (const key of PERSISTABLE_KEYS) {
    const changedHere = textOf(snap[key]) !== sync.own.get(key)
      || (coupledChangedHere && COUPLED_SETTINGS.includes(key));
    if (!changedHere && hasOwn(checked, key)) layered[key] = checked[key];
    else if (snap[key] !== undefined) layered[key] = snap[key];
  }
  return layered;
}

// ----- Saving ---------------------------------------------------------------

/* The first refused save after saves have worked is reported once (the error
 * notice in boot-error.js listens), not every refused save after it. */
let lastSaveStored = true;

const SAVE_REFUSED_EVENT = 'food-map:save-refused';

function reportSaveOutcome(stored) {
  if (!stored && lastSaveStored && typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(SAVE_REFUSED_EVENT));
    } catch { /* nothing to tell it with */ }
  }
  lastSaveStored = stored;
}

/* `syncWith`: the running page's state, when `state` is a stand-in that reads
 * through to it (the guided tour saves the setup it will put back that way).
 * The stand-in is what is written; what another tab saved is taken into the
 * page's own state and weighed against the page's own record. */
export function savePersisted(state, { syncWith = state } = {}) {
  cancelPendingSave();
  if (savingPaused) return;
  let snap;
  try {
    snap = snapshotPersistable(state);
  } catch {
    return;
  }
  const sync = syncs.get(syncWith);
  if (sync) {
    /* Look before writing: another tab may have saved since, and storage
     * events can arrive late or not at all (a frozen tab). */
    const found = readTakenIn();
    if (found) {
      const olderVersion = isOlderVersionWrite(sync, found);
      const patch = otherTabChanges(syncWith, sync, found.lists, { olderVersion });
      takeIn(syncWith, patch);
      for (const key of Object.keys(patch)) snap[key] = patch[key];
      // A stale copy from older code holds nothing to keep: this page's state is written whole.
      if (!olderVersion) snap = layeredOnStored(snap, sync, found.stored);
    }
  }
  /* The copies go first and on their own: they are small, and they are the
   * part that must survive a blob that no longer fits. When nothing at all
   * can be stored the state simply stays in memory. */
  const listsStored = writeUserDataCopies(snap);
  // The whole blob holds the lists too, and is read before their copies.
  let stored = writeJson(LS_KEY, snap);
  if (!stored && listsStored) stored = saveBlobWithoutUserData(snap);
  // After a refused save the page stays out of step, so that the next save
  // tries this one's changes again.
  if (sync && stored) noteSync(syncWith, syncWith === state ? null : snap);
  reportSaveOutcome(stored);
}

export function debouncedSave(state, ms = 300) {
  cancelPendingSave();
  pendingState = state;
  debounceTimer = setTimeout(() => savePersisted(state), ms);
}

/* A timer does not outlive its page. Without this a setting changed in the
 * moment before a reload or a closed tab would never be written. */
function savePendingNow() {
  if (pendingState) savePersisted(pendingState);
}

/* Stop writing until resumeAutoSave() or a reload. A reset needs this: a
 * save that fires while the page is on its way out would write the settings
 * straight back. */
export function pauseAutoSave() {
  cancelPendingSave();
  savingPaused = true;
}

export function resumeAutoSave() {
  savingPaused = false;
}

/* `unsavedKeys`: keys whose value in the state differs from storage although
 * the user did not change them (the load re-read them). They count as changed
 * here, so the save writes them over the stored values, and one is made now. */
export function attachAutoSave(state, { unsavedKeys = [] } = {}) {
  noteSync(state);
  const sync = syncs.get(state);
  const toWrite = unsavedKeys.filter(key => PERSISTABLE_KEYS.includes(key));
  for (const key of toWrite) sync.own.set(key, undefined);
  if (toWrite.length > 0) debouncedSave(state);
  for (const key of PERSISTABLE_KEYS) {
    /* What the user made is written at once. A setting waits out a short
     * pause, which spares a dragged slider a write per step; a meal should
     * not depend on anything that can be cut short. */
    const save = USER_DATA_KEYS.includes(key)
      ? () => savePersisted(state)
      : () => debouncedSave(state);
    state.subscribe(s => s[key], () => { if (!takingIn) save(); });
  }
  if (typeof window === 'undefined') return;
  const watched = new Set([LS_KEY, ...Object.values(USER_DATA_STORAGE)]);
  window.addEventListener('storage', (ev) => {
    // A null key means another tab cleared the whole store.
    if (ev.key === null || watched.has(ev.key)) takeInFromStorage(state);
  });
  // A frozen or cached page is sent no storage events; it looks when shown again.
  window.addEventListener('pageshow', () => takeInFromStorage(state));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') takeInFromStorage(state);
  });
  if (!savesOnPageHide) {
    savesOnPageHide = true;
    window.addEventListener('pagehide', savePendingNow);
  }
}

/* A blob that does not parse, or was written by another version, is ignored
 * and then overwritten by the first save. It may hold the only copy of
 * something, so its text is kept where it can still be recovered by hand. */
function setAsideUnreadableBlob() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) localStorage.setItem(UNREADABLE_BLOB_KEY, raw);
  } catch {
    /* no room, or no storage: nothing more can be done for it */
  }
}

/**
 * The state patch held in storage, checked. The caller applies it with
 * state.set() after seeding the data-dependent defaults, so that it
 * overrides them. Never throws: unreadable storage yields an empty patch.
 */
export function hydratePatch() {
  try {
    const stored = loadPersisted();
    if (!stored) setAsideUnreadableBlob();
    const patch = sanitizeSnapshot(stored || {});
    /* What is kept outside the blob fills in whatever the blob does not
     * supply. For the user's content that is the point of the copies: there
     * is no blob after a reset, and a blob whose meal list is missing or
     * unreadable should not cost the meals. The table preferences are read
     * the same way so that a value under their older keys only ever reaches
     * the state checked: the caller's patch then replaces anything that was
     * seeded from those keys as they stood. */
    const outside = sanitizeKeys(loadLegacyPatch());
    for (const key of Object.keys(outside)) {
      if (!hasOwn(patch, key)) patch[key] = outside[key];
    }
    return patch;
  } catch (err) {
    console.warn('[ingredient-map] saved state could not be read; starting from defaults', err);
    return {};
  }
}

/* The user's content as it should survive a reset: the live lists when a
 * running app's state is passed, else what storage holds. A meal that is in
 * storage but missing from the live list is kept as well, because the caller
 * may be an error screen whose state never finished loading; keeping one
 * meal too many is the cheaper mistake. */
function userDataToKeep(state) {
  const stored = loadPersisted();
  const kept = {
    ...sanitizeKeys(readUserDataCopies()),
    ...(stored ? sanitizeKeys(pick(stored, USER_DATA_KEYS)) : {}),
  };
  if (!state) return kept;
  const live = sanitizeKeys(pick(state.get(), USER_DATA_KEYS));
  if (live.userMeals) {
    const liveIds = new Set(live.userMeals.map(meal => meal.id));
    const onlyStored = (kept.userMeals || []).filter(meal => !liveIds.has(meal.id));
    kept.userMeals = [...live.userMeals, ...onlyStored];
  }
  if (live.dayPlan && (live.dayPlan.entries.length > 0 || !kept.dayPlan)) {
    kept.dayPlan = live.dayPlan;
  }
  return kept;
}

function pick(object, keys) {
  const picked = {};
  for (const key of keys) {
    if (object[key] !== undefined) picked[key] = object[key];
  }
  return picked;
}

/**
 * "Reset settings": remove every saved setting and keep what the user made.
 * The meals and the day plan are left under their own keys, where the next
 * load finds them. Pass the state of a running app so that the latest lists
 * are the ones kept. Meant to be followed by a reload; the state in memory
 * is not touched.
 */
export function clearPersisted(state = null) {
  cancelPendingSave();
  if (!loadPersisted()) setAsideUnreadableBlob();
  const kept = userDataToKeep(state);
  const written = writeUserDataCopies(kept);
  for (const key of [LS_KEY, THEME_STORAGE_KEY, ...Object.keys(SETTING_SIDE_KEYS)]) {
    try { localStorage.removeItem(key); } catch { /* ignore */ }
  }
  // A write refused for lack of room fits now: the blob just removed held
  // these same lists and more.
  if (!written) writeUserDataCopies(kept);
}

// ----- Export and import ----------------------------------------------------

export function exportJson(state) {
  return JSON.stringify(snapshotPersistable(state), null, 2);
}

export const IMPORT_MODES = Object.freeze({
  /** Every setting in the file replaces the current one; so does the meal list. */
  REPLACE: 'replace',
  /** Only the file's meals are read, and they join the current list. */
  MERGE_MEALS: 'merge-meals',
});

/* Per-nutrient and per-column maps. A file from an older version, or one
 * with an unusable entry, can lack a key that readers expect to find; for
 * these the entries already in use fill the gaps. */
const MAPS_COMPLETED_ON_IMPORT = [
  'thresholds', 'thresholdsServing', 'nutrientPrefs', 'tableColumns', 'compositeWeights',
];

function parseImport(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`Invalid JSON: ${err.message}`);
  }
  if (!isRecord(parsed)) {
    throw new Error('Expected a JSON object at top level.');
  }
  if (!READABLE_VERSIONS.includes(parsed.version)) {
    // Only a number is echoed back: the message is shown to the user, and
    // the file decides what any other kind of value would say.
    let found = 'unreadable';
    if (parsed.version === undefined) found = 'missing';
    else if (typeof parsed.version === 'number') found = String(parsed.version);
    throw new Error(`Schema version ${found} doesn't match expected ${READABLE_VERSIONS.join(' or ')}.`);
  }
  return parsed;
}

/**
 * Read an export without applying it. Throws, like importJson, when the text
 * is not a usable export. Returns:
 *   patch        — the checked state patch
 *   settings     — the saved keys in it other than the user's content
 *   meals        — the checked meal list, or null when the file carries none
 *   mealsSkipped — meal entries in the file that could not be kept
 *   ignored      — saved keys the file carries whose value was unusable
 *   unknownRestrictions — names in the file's restriction list that no
 *                  dietary restriction of this version answers to (raw text
 *                  from the file: escape it before showing it)
 */
export function inspectImport(jsonText, { unit = null } = {}) {
  const parsed = parseImport(jsonText);
  const patch = sanitizeSnapshot(parsed, { unit });
  const meals = patch.userMeals || null;
  const listed = Array.isArray(parsed.userMeals) ? parsed.userMeals.length : 0;
  return {
    patch,
    settings: Object.keys(patch).filter(key => !USER_DATA_KEYS.includes(key)),
    meals,
    mealsSkipped: listed - (meals ? meals.length : 0),
    ignored: PERSISTABLE_KEYS.filter(key => hasOwn(parsed, key) && !hasOwn(patch, key)),
    unknownRestrictions: [...new Set(restrictionNames(parsed.restrictions)
      .filter(key => !RESTRICTION_KEYS.has(key)))],
  };
}

/**
 * Join imported meals to the existing list. A meal whose id is already in
 * the list takes that meal's place, the file being taken as the newer copy;
 * the rest go on the end. Returns { meals, added, replaced, unchanged }.
 */
export function mergeUserMeals(existing, incoming) {
  const meals = Array.isArray(existing) ? existing.slice() : [];
  const position = new Map();
  meals.forEach((meal, index) => { if (meal && typeof meal.id === 'string') position.set(meal.id, index); });
  let added = 0;
  let replaced = 0;
  let unchanged = 0;
  for (const meal of incoming || []) {
    if (!position.has(meal.id)) {
      position.set(meal.id, meals.length);
      meals.push(meal);
      added += 1;
    } else if (JSON.stringify(meals[position.get(meal.id)]) === JSON.stringify(meal)) {
      unchanged += 1;
    } else {
      meals[position.get(meal.id)] = meal;
      replaced += 1;
    }
  }
  return { meals, added, replaced, unchanged };
}

/**
 * Apply an exported JSON blob to the state. Throws on a parse error or a
 * schema mismatch so the caller can show the failure. Returns the saved keys
 * that were applied.
 *   mode 'replace' (default) — everything in the file is applied.
 *   mode 'merge-meals'       — only its meals, merged by id; settings untouched.
 */
export function importJson(state, jsonText, { mode = IMPORT_MODES.REPLACE } = {}) {
  if (mode !== IMPORT_MODES.REPLACE && mode !== IMPORT_MODES.MERGE_MEALS) {
    throw new Error(`Unknown import mode "${mode}".`);
  }
  const { patch, meals } = inspectImport(jsonText, { unit: state.get('nutrientUnit') });

  if (mode === IMPORT_MODES.MERGE_MEALS) {
    if (!meals || meals.length === 0) return [];
    state.set({ userMeals: mergeUserMeals(state.get('userMeals'), meals).meals });
    return ['userMeals'];
  }

  for (const key of MAPS_COMPLETED_ON_IMPORT) {
    const current = state.get(key);
    if (patch[key] && isRecord(current)) patch[key] = { ...current, ...patch[key] };
  }

  const applied = Object.keys(patch);
  if (meals) {
    // A selection or an open Remix that points at a meal the import removes
    // would be left describing something that no longer exists.
    const remaining = new Set(meals.map(meal => meal.id));
    const removed = new Set((state.get('userMeals') || [])
      .map(meal => meal && meal.id)
      .filter(id => !remaining.has(id)));
    const extra = {};
    if (removed.has(state.get('selectedIngredientId'))) extra.selectedIngredientId = null;
    const draft = state.get('mealDraft');
    if (draft && removed.has(draft.mealId)) extra.mealDraft = null;
    setUnitFirst(state, { ...patch, ...extra });
  } else {
    setUnitFirst(state, patch);
  }
  return applied;
}
