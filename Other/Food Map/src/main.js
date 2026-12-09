/* Entry point.
 *
 * boot() loads the data, seeds and hydrates the state, builds the 3D scene,
 * and mounts every panel with the functions it needs from here. Two things
 * live in this file because every view reads them and they must not
 * disagree: which items are plotted (activeDataset, the meal sources) and
 * which of those the filters hide (hiddenPipeline). The rules themselves are
 * in src/core; the panels are in src/ui; the scene is in src/scene.
 */

const LS_TABLE_COLUMNS = 'foodMap.tableColumns';
const LS_TABLE_WEIGHTS = 'foodMap.compositeWeights';
const LS_USER_MEALS    = 'foodMap.userMeals';

import * as THREE from 'three';

import { state } from './state.js';
/* The namespace as well: setErrorReporter is looked up at run time, so a
 * state module without it still links. */
import * as stateModule from './state.js';
import { computeRanges, DEFAULT_AXES } from './core/normalize.js';
import {
  NUTRIENT_FIELDS, NUTRIENT_DEFAULTS, effectiveTags,
  NUTRIENT_TAG_RULES, NUTRIENT_TAG_KEYS, DIETS, deriveNutrients,
} from './data/schema.js';
import { makeScaleGetter } from './core/unit.js';
import {
  aggregateByCategory, aggregateMeals, aggregateAllMeals, aggregateUserMeal, aggregateIngredientDraft,
} from './core/aggregations.js';
import { attachMicronutrients } from './core/micronutrients.js';
import { createScene, readCssColor, isSceneUnavailable } from './scene/setup.js';
import { clientProjector } from './scene/pointer-math.js';
import { attachControls } from './scene/controls.js';
import { buildAxes, disposeAxes } from './scene/axes.js';
import { buildPoints } from './scene/points.js';
import { buildMeals } from './scene/meals.js';
import { attachPicking } from './scene/picking.js';
import { attachAxisDrag } from './scene/axis-drag.js';
import { mountAxisPicker } from './ui/axis-picker.js';
import { mountAxisControls } from './ui/axis-controls.js';
import { mountLegend } from './ui/legend.js';
import { mountViewLevel, mount3DControls } from './ui/view-controls.js';
import { mountDetailPanel } from './ui/detail-panel.js';
import { mountLeftRail } from './ui/left-rail.js';
import { mountIngredientFilter } from './ui/ingredient-filter.js';
import { mountNutrientThresholds } from './ui/nutrient-thresholds.js';
import { mountMealBuilder } from './ui/meal-builder.js';
import { mountCategoryFilter } from './ui/category-filter.js';
import { mountFoodGroupFilter } from './ui/food-group-filter.js';
import { mountDietCuisineFilter } from './ui/diet-cuisine-filter.js';
import { mountMealSources, resolveMealSources } from './ui/meal-sources.js';
import { mountDayPlan } from './ui/day-plan.js';
import { mountKetoView } from './ui/keto-view.js';
import { beginLoading } from './ui/loading.js';
import { mountComposeMealsSection } from './ui/compose-meals.js';
import { mountActiveFilters } from './ui/active-filters.js';
import { mountSearch } from './ui/search.js';
import { mountUnitToggle } from './ui/unit-toggle.js';
import { attachPickMenu } from './ui/pick-menu.js';
import { mountViewToggle } from './ui/view-toggle.js';
import { mountTableView } from './ui/table-view.js';
import { mountThemeToggle } from './ui/theme-toggle.js';
import { mountShortcuts } from './ui/shortcuts.js';
import { attachRailResize } from './ui/rail-resize.js';
import { mountConfigMenu } from './ui/config-menu.js';
import { mountTutorial } from './ui/tutorial.js';
import {
  computeActiveSet, isFilterEmpty, isTagFilterEmpty, tagsPassFilter,
  ingredientFilterIntent, mealPassesIngredientFilter, mealCategoryFilterFailure,
  foodGroupsFailFilter, movedThresholds, outsideThresholds, rebaseUntouchedThresholds,
  dietCuisinePasses,
} from './core/filters.js';
import { computeScores, scoredNutrients } from './core/scoring.js';
import { hydratePatch, attachAutoSave, debouncedSave } from './core/persistence.js';
import { passingIngredientIds, excludedTagsFor, isRestricted } from './core/restrictions.js';
import {
  mealRestrictionStatus, mealIngredientIds, mealTags, mealFoodGroups, mealSourceKey, isCorpusMealId,
} from './core/meal-rules.js';
import { mealCategoryNames, computeDiets } from './core/diet-compatibility.js';
import { RULE_FILTERS, ruleFilterHiddenIds, resolveKetoSettings } from './core/keto.js';
import { setInactiveReasonContext } from './core/inactive-reasons.js';
import { mountRestrictions } from './ui/restrictions.js';
import { mountTagFilter } from './ui/tag-filter.js';
import { isAggregateView, isIndividualView } from './core/view-levels.js';
import { loadJson, loadJsonSafe, loadArraySafe } from './util/load.js';
import {
  showBootError, showRuntimeNotice, markBooted, hideBootOverlay, wireBootResetButton,
} from './boot-error.js';
import {
  defaultConstraintFor, defaultConstraintForServing,
  AXIS_CONSTRAINT_DEFAULTS, AXIS_CONSTRAINT_DEFAULTS_SERVING,
} from './core/nutrient-defaults.js';

const SNAP_POSITIONS = {
  x:    new THREE.Vector3(3.5, 0.5, 0.5),
  y:    new THREE.Vector3(0.5, 3.5, 0.5),
  z:    new THREE.Vector3(0.5, 0.5, 3.5),
  free: new THREE.Vector3(2.4, 1.9, 2.4),
};

/* Every state slice the set of hidden items depends on, besides the dataset
 * itself. The filter pipeline in boot() re-runs when one of them changes and
 * keys its cache on them, so a slice added to a filter belongs here too. */
const PIPELINE_STATE_KEYS = [
  'viewLevel', 'categoryGroupBy',
  'nutrientUnit', 'thresholds', 'thresholdsServing',
  'restrictions', 'ruleFilters', 'ketoSettings',
  'ingredientFilter', 'ingredientFilterMatch', 'ingredientFilterScope',
  'categoryFilter', 'categoryFilterMatch', 'categoryFilterScope',
  'foodGroupFilter', 'foodGroupFilterMatch', 'foodGroupFilterScope',
  'tagFilter', 'tagFilterMatch', 'tagFilterScope',
  'dietFilter', 'cuisineFilter', 'dietCuisineFilterMatch', 'dietCuisineFilterScope',
  'legendHidden', 'colorScheme',
];

// Saved or imported state can hold anything; a filter list is read as a list or as empty.
const listOf = (value) => (Array.isArray(value) ? value : []);
// A match / scope switch: 'any' or 'all'.
const switchOf = (key, fallback = 'any') => state.get(key) || fallback;
const activeRestrictions = () => listOf(state.get('restrictions'));
// Keys arrive from saved state; "constructor" must not pass for a diet or a rule.
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const isPlainRecord = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
const fileName = (path) => path.slice(path.lastIndexOf('/') + 1);

// The one layout breakpoint (see src/styles/layout.css).
const NARROW_SCREEN = '(max-width: 1150px)';

/* Where the version before this one left an untouched per-100 g slider when
 * that was not the preset: the largest value of each nutrient in its data,
 * which its guided tour reset every slider to. A save of that version holding
 * exactly these numbers holds no limit the user chose. */
const PREVIOUS_VERSION_SLIDER_RESTS = Object.freeze({
  calories: { max: 902 },
  protein:  { max: 86 },
  fiber:    { max: 80 },
  sodium:   { max: 38758 },
  iron:     { max: 66.4 },
});

/* The meal files fetched only while the corpus source is switched on.
 * Together they are most of what the app would otherwise download, and every
 * record in them is an estimate. */
const CORPUS_MEAL_FILES = ['src/data/compositional-meals.json', 'src/data/corpus-titled-meals.json'];

/* Fetch a data file the app can start without. Resolves to { value, problem }
 * and never rejects; `value` is `empty` whenever the file could not be used.
 *
 * A file that is not there at all (404) is what a copy of the app without
 * that data looks like, and is not a problem. Anything else is: a server
 * error, a file cut short, the wrong shape. The caller reports it, because
 * the app would otherwise run with less than it was given and say nothing.
 * Every problem names the file, as loadJson's errors do: "Failed to fetch"
 * alone does not say which of the data files to look at. */
async function loadOptionalData(path, empty, hasShape) {
  const unusable = (what, cause) => ({
    value: empty,
    problem: new Error(`${path} ${what}`, cause === undefined ? undefined : { cause }),
  });
  const reason = (err) => ((err && err.message) ? err.message : String(err));
  let response;
  try {
    response = await fetch(path);
  } catch (err) {
    return unusable(`fetch failed: ${reason(err)}`, err);
  }
  if (response.status === 404) return { value: empty, problem: null };
  if (!response.ok) return unusable(`fetch failed: ${response.status}`);
  let value;
  try {
    value = await response.json();
  } catch (err) {
    return unusable(`is not valid JSON: ${reason(err)}`, err);
  }
  if (!hasShape(value)) return unusable('does not hold what the app expects');
  return { value, problem: null };
}

/* A data file that could not be read does not stop the app, but the app then
 * shows less than it should, so it says what is missing. The reason goes
 * along as the cause and is shown under the notice's Details. */
function reportDataProblem(message, cause) {
  showRuntimeNotice(new Error(message, { cause }));
}

/* The corpus files, each on its own so that one failing does not cost the
 * other. Resolves to { lists, problems }: a list per file in CORPUS_MEAL_FILES
 * order (null for one that failed) and the errors of those that did. */
async function fetchCorpusMeals() {
  const problems = [];
  const lists = await Promise.all(CORPUS_MEAL_FILES.map(async (path) => {
    try {
      const list = await loadJson(path);
      if (!Array.isArray(list)) throw new Error(`${path} does not hold a list of meals`);
      return list;
    } catch (err) {
      problems.push({ path, error: err });
      return null;
    }
  }));
  return { lists, problems };
}

/* A Map that empties itself once any value it was filled under has been
 * replaced. State slices are replaced, never mutated, so comparing them by
 * reference is enough; and because the check is made when the cache is read,
 * it cannot be stale for a caller that happens to run before whichever
 * subscriber would otherwise have cleared it. */
function cacheKeyedOn(readInputs) {
  let inputs = null;
  let entries = new Map();
  return () => {
    const current = readInputs();
    if (!inputs || current.some((value, i) => value !== inputs[i])) {
      inputs = current;
      entries = new Map();
    }
    return entries;
  };
}

function buildFloorGrid(scene) {
  // Slightly larger than the unit cube + a small y-offset so the grid
  // sits clearly below the ingredient spheres.
  const grid = new THREE.GridHelper(2, 10);
  grid.position.set(0.5, -0.04, 0.5);
  scene.add(grid);

  function refreshColor() {
    const color = readCssColor('--color-axis-tick', '#888');
    const apply = (m) => {
      m.color.copy(color);
      m.transparent = true;
      m.opacity = 0.22;
      m.needsUpdate = true;
    };
    if (Array.isArray(grid.material)) grid.material.forEach(apply);
    else apply(grid.material);
  }
  refreshColor();

  return { grid, refreshColor };
}

async function boot() {
  window.__foodMapState = state;

  /* Declared at the top of boot() because updateEmptyFilterOverlay, defined
   * much further down, is first called by the pipeline pass that runs as
   * soon as the points are built; a `let` next to that function would still
   * be uninitialised then. Set by the dialog's OK button, cleared when items
   * come back. */
  let emptyOverlayAcknowledged = false;

  /* Declared up here for the same reason: the first pipeline pass reads the
   * meal records before a later declaration would have run. All three are
   * filled by indexMealRecords() once meal files have arrived. */
  let rawMealById = new Map();
  // Every shipped meal record in memory, whatever its source.
  let shippedMeals = [];
  let shippedCounts = { curated: 0, cookbook: 0, corpus: 0 };
  /* Goes up each time the set of records in memory changes, so that anything
   * worked out from the earlier set can tell it is out of date. */
  let mealRecordsVersion = 0;

  const title = document.querySelector('.app-title');
  if (title) title.textContent = 'Food Map';

  state.subscribe(s => s.theme, theme => {
    // eslint-disable-next-line no-console
    console.log(`[ingredient-map] theme → ${theme}`);
  });

  const container = document.getElementById('canvas-container');
  if (!container) {
    console.error('[ingredient-map] #canvas-container not found');
    return;
  }

  let ingredients;
  // Shipped meal records as they came from their files.
  let meals;
  let cookbookMeals = [];
  /* One list per corpus file, null until that file has arrived: at boot when
   * the corpus source was left on, otherwise when it is first asked for. */
  const corpusLists = CORPUS_MEAL_FILES.map(() => null);
  let ranges;

  function indexMealRecords() {
    shippedMeals = [...meals, ...cookbookMeals, ...corpusLists.flatMap(list => list || [])]
      .filter(meal => meal && typeof meal === 'object');
    rawMealById = new Map();
    shippedCounts = { curated: 0, cookbook: 0, corpus: 0 };
    for (const meal of shippedMeals) {
      rawMealById.set(meal.id, meal);
      const source = mealSourceKey(meal);
      if (hasOwn(shippedCounts, source)) shippedCounts[source] += 1;
    }
    mealRecordsVersion += 1;
  }

  /* Take in what a corpus fetch brought and say what it did not bring.
   * Returns whether any file arrived. */
  function adoptCorpusMeals({ lists, problems }) {
    let arrived = false;
    lists.forEach((list, i) => {
      if (!list) return;
      corpusLists[i] = list;
      arrived = true;
    });
    if (arrived) indexMealRecords();
    if (problems.length > 0) {
      reportDataProblem(
        `Corpus meal patterns could not be loaded (${problems.map(p => fileName(p.path)).join(', ')}). `
          + 'Switch that source off and on to try again.',
        problems[0].error,
      );
    }
    return arrived;
  }

  // The shipped records of the sources switched on under "Meal sources".
  function shippedMealsInUse(sources) {
    return shippedMeals.filter(meal => sources[mealSourceKey(meal)]);
  }

  /* Boot-time indexes: ingredients grouped by category and by food_group.
   * Declared here, outside the data-load `try` block, because the category
   * and food-group filter helpers further down in boot() read them. Inside
   * that block they were out of scope, so any use of "Filter by category"
   * or "Filter by food group" threw a ReferenceError. Filled once the
   * dataset has loaded; the dataset is immutable at runtime so they never
   * need rebuilding. */
  const ingredientsByCategory = new Map();
  const ingredientsByFoodGroup = new Map();
  /* The saved settings are read first: whether the corpus source was left on
   * decides which files are fetched, and reading them needs no data. They
   * are applied further down, on top of the defaults the data seeds. */
  const persistedPatch = hydratePatch();
  // Saved keys the load re-read into something other than what storage holds.
  const rewrittenAtBoot = [];
  try {
    const corpusAtBoot = resolveMealSources(persistedPatch.mealSources).corpus
      ? fetchCorpusMeals() : null;
    let cookbook;
    let micronutrients;
    [ingredients, meals, cookbook, micronutrients] = await Promise.all([
      loadJson('src/data/ingredients.json'),
      loadJson('src/data/meals.json'),
      loadOptionalData('src/data/cookbook-meals.json', [], Array.isArray),
      loadOptionalData('src/data/micronutrients.json', {}, isPlainRecord),
    ]);
    cookbookMeals = cookbook.value;
    if (cookbook.problem) {
      reportDataProblem('The cookbook recipes could not be loaded, so the Meals view is missing them.',
        cookbook.problem);
    }
    if (micronutrients.problem) {
      reportDataProblem('Potassium and magnesium values could not be loaded, so they show as having no data.',
        micronutrients.problem);
    }
    /* The nutrient tags (high-protein, low-cal, …) are worked out again from
     * each ingredient's own numbers, so a tag stored in the data file can
     * never contradict them. Tags that describe the food itself (breakfast,
     * snack, fermented, …) are kept as stored. */
    for (const ing of ingredients) {
      // Derived nutrients (net carbs) must exist before computeRanges below
      // discovers the nutrient fields.
      deriveNutrients(ing);
      ing.tags = effectiveTags(ing);
    }
    // Before anything is aggregated: a gram recipe's totals read these fields.
    attachMicronutrients(ingredients, micronutrients.value);
    /* Fill the boot-time indexes declared above the `try`. With these maps
     * the category/food-group filter helpers iterate only the categories
     * or food groups that matter instead of scanning every ingredient. */
    for (const ing of ingredients) {
      if (ing.category) {
        let list = ingredientsByCategory.get(ing.category);
        if (!list) { list = []; ingredientsByCategory.set(ing.category, list); }
        list.push(ing);
      }
      if (ing.food_group) {
        let list = ingredientsByFoodGroup.get(ing.food_group);
        if (!list) { list = []; ingredientsByFoodGroup.set(ing.food_group, list); }
        list.push(ing);
      }
    }
    /* The corpus is waited for when it was left on, so the first Meals view
     * drawn is the complete one. Its failure is reported, never fatal. */
    if (!(corpusAtBoot && adoptCorpusMeals(await corpusAtBoot))) indexMealRecords();
    ranges = computeRanges(ingredients);
    // Axis constraint defaults are module-scope (see top of file). The
    // per-call helper passes in `ranges` so we can fall back to the
    // dataset envelope for any nutrient without an explicit preset.
    const defaultConstraint = (nutrient) => defaultConstraintFor(nutrient, ranges);
    // Seed the per-nutrient prefs cache so every nutrient (not just the 3
    // on the initial axes) has saved settings the picker can restore.
    const nutrientPrefs = {};
    for (const nutrient of NUTRIENT_FIELDS) {
      const defaults = NUTRIENT_DEFAULTS[nutrient];
      nutrientPrefs[nutrient] = {
        direction: defaults.direction,
        orientation: defaults.orientation,
        constraint: defaultConstraint(nutrient),
      };
    }
    const initialAxes = DEFAULT_AXES.map(a => ({
      ...a,
      constraint: defaultConstraint(a.nutrient),
    }));
    /* Each unit has its own axes, because a window sized for 100 g is the
     * wrong size for a serving. state.axes is the list of the unit in use;
     * a pair of subscriptions further down keeps it and the two stored
     * lists in step. */
    const initialAxesServing = DEFAULT_AXES.map(a => ({
      ...a,
      constraint: defaultConstraintForServing(a.nutrient, ranges),
    }));
    // Table preferences, seeded from their own storage keys when present.
    // There is no animal / plant / dairy column: the coloured dot beside
    // each name says it, and the Color guide is its key. Subcategory starts
    // hidden; food group starts shown.
    const defaultTableColumns = Object.fromEntries([
      ['food_group',  true],
      ['category',    true],
      ['subcategory', false],
      ...NUTRIENT_FIELDS.map(n => [n, true]),
      ['composite',   true],
    ]);
    /* Net carbs starts at weight 0: it is carbs minus fiber, so weighting
     * both would count carbohydrate twice in the default Score. The Keto
     * view swaps the two (net carbs on, total carbs off). */
    const defaultCompositeWeights = Object.fromEntries(
      NUTRIENT_FIELDS.map(n => [n, n === 'net_carbs' ? 0 : 1])
    );
    const tableColumns     = loadJsonSafe(LS_TABLE_COLUMNS, defaultTableColumns);
    const compositeWeights = loadJsonSafe(LS_TABLE_WEIGHTS, defaultCompositeWeights);
    const userMeals        = loadArraySafe(LS_USER_MEALS, []);

    const defaultConstraintServing = (nutrient) => defaultConstraintForServing(nutrient, ranges);
    /* Where a slider's handles rest, per unit, IS that threshold's default.
     * A track wider than the default would start every handle part-way
     * along it, and a handle away from the end of its track reads as a
     * limit somebody set.
     *
     * defaultThresholdsMap / defaultThresholdsMapServing hold the same
     * numbers: the filter pipeline, the URL hash and the filter chips all
     * compare against them, so a slider nobody moved is not a filter.
     *
     * `var`, so that the function is visible outside this try block:
     * mountNutrientThresholds, further down, closes over it, and a function
     * declaration here would be scoped to the block. */
    var sliderBaselineFor = function (nutrient, unit) {
      if (unit === 'serving') {
        const b = defaultConstraintForServing(nutrient, ranges);
        return { min: b.min, max: b.max };
      }
      const r = ranges[nutrient];
      const a = defaultConstraintFor(nutrient, ranges);
      return { min: Math.min(r.min, a.min), max: Math.max(r.max, a.max) };
    };
    const initialThresholds = {};
    const initialThresholdsServing = {};
    var defaultThresholdsMap = {};
    var defaultThresholdsMapServing = {};
    for (const nutrient of NUTRIENT_FIELDS) {
      const b100g = sliderBaselineFor(nutrient, '100g');
      const bServ = sliderBaselineFor(nutrient, 'serving');
      initialThresholds[nutrient]         = { ...b100g };
      initialThresholdsServing[nutrient]  = { ...bServ };
      defaultThresholdsMap[nutrient]      = { ...b100g };
      defaultThresholdsMapServing[nutrient] = { ...bServ };
    }
    /* Thresholds from storage, an import or a link, re-read against today's
     * defaults (rebaseUntouchedThresholds in core/filters.js says how).
     * `fromPreviousVersion` adds the values the version before this one left
     * an untouched per-100 g slider at: its guided tour reset every slider to
     * the largest value in its own data, and those maxima have since grown.
     * `var` for the same reason as sliderBaselineFor. */
    var rebaseSavedThresholds = function (saved, unit, { fromPreviousVersion = false } = {}) {
      const serving = unit === 'serving';
      return rebaseUntouchedThresholds(
        saved,
        serving ? defaultThresholdsMapServing : defaultThresholdsMap,
        serving ? AXIS_CONSTRAINT_DEFAULTS_SERVING : AXIS_CONSTRAINT_DEFAULTS,
        fromPreviousVersion && !serving ? PREVIOUS_VERSION_SLIDER_RESTS : null,
      );
    };
    state.set({
      ingredients,
      normalized: { ranges },
      nutrientPrefs,
      axes: initialAxes,
      axes100g: initialAxes,
      axesServing: initialAxesServing,
      thresholds: initialThresholds,
      thresholdsServing: initialThresholdsServing,
      tableColumns,
      compositeWeights,
      userMeals,
    });

    /* The saved settings go on top of the defaults just seeded: what the
     * user left last time wins, and a key the save does not hold keeps its
     * default. */
    if (Object.keys(persistedPatch).length > 0) {
      /* Saved thresholds are kept as the user left them: a safety net that
       * widened every range on load undid each narrowed slider (a stale
       * narrow range that hides everything is what the empty-filter dialog
       * is for). Only a side that was resting at a default of its day is
       * moved to today's default. A nutrient the saved copy does not hold,
       * one added since it was written, starts where its slider starts, so
       * that it does not read as a filter the user set. Every save of this
       * version holds ketoView; one without it was written by the version
       * before. */
      const savedByPreviousVersion = !Object.prototype.hasOwnProperty.call(persistedPatch, 'ketoView');
      for (const slotKey of ['thresholds', 'thresholdsServing']) {
        if (!persistedPatch[slotKey]) continue;
        const savedText = JSON.stringify(persistedPatch[slotKey]);
        const next = rebaseSavedThresholds(persistedPatch[slotKey],
          slotKey === 'thresholdsServing' ? 'serving' : '100g',
          { fromPreviousVersion: savedByPreviousVersion });
        const defaults = slotKey === 'thresholdsServing'
          ? defaultThresholdsMapServing : defaultThresholdsMap;
        for (const nutrient of NUTRIENT_FIELDS) {
          if (!next[nutrient]) next[nutrient] = { ...defaults[nutrient] };
        }
        /* The first save of this version adds ketoView, after which the
         * load can no longer tell the old rests apart from limits the user
         * set. So the re-read windows are written back at once rather than
         * left for a save that only writes what the user changed. */
        if (JSON.stringify(next) !== savedText) rewrittenAtBoot.push(slotKey);
        persistedPatch[slotKey] = next;
      }
      /* Saved axis windows are kept exactly as the user left them, like
       * the thresholds: widening them to the default on load undid every
       * zoom (calories 0–300 came back as 0–1000). Only a window that is
       * missing or unusable is filled in. */
      function backfillConstraint(c, nutrient, defFn) {
        if (c && Number.isFinite(c.min) && Number.isFinite(c.max)) return c;
        return defFn(nutrient);
      }
      const fill100g    = (c, n) => backfillConstraint(c, n, defaultConstraint);
      const fillServing = (c, n) => backfillConstraint(c, n, defaultConstraintServing);
      // state.axes holds the windows of the unit in use, whichever that is.
      const savedUnit = (persistedPatch.nutrientUnit || state.get('nutrientUnit')) === 'serving'
        ? 'serving' : '100g';
      const fillInUse = savedUnit === 'serving' ? fillServing : fill100g;
      if (Array.isArray(persistedPatch.axes)) {
        persistedPatch.axes = persistedPatch.axes.map(a => a
          ? { ...a, constraint: fillInUse(a.constraint, a.nutrient) }
          : a);
      }
      if (Array.isArray(persistedPatch.axes100g)) {
        persistedPatch.axes100g = persistedPatch.axes100g.map(a => a
          ? { ...a, constraint: fill100g(a.constraint, a.nutrient) }
          : a);
      }
      if (Array.isArray(persistedPatch.axesServing)) {
        persistedPatch.axesServing = persistedPatch.axesServing.map(a => a
          ? { ...a, constraint: fillServing(a.constraint, a.nutrient) }
          : a);
      }
      if (persistedPatch.nutrientPrefs && typeof persistedPatch.nutrientPrefs === 'object') {
        const np = { ...persistedPatch.nutrientPrefs };
        for (const nutrient of NUTRIENT_FIELDS) {
          if (!np[nutrient]) continue;
          np[nutrient] = {
            ...np[nutrient],
            constraint: fill100g(np[nutrient].constraint, nutrient),
          };
        }
        persistedPatch.nutrientPrefs = np;
      }
      /* state.axes is the list of the unit in use. Every save the app writes
       * holds it; a trimmed or hand-made one that names the unit and no axes
       * would otherwise leave the per-100 g windows on screen under "per
       * serving". */
      if (!persistedPatch.axes) {
        const slot = savedUnit === 'serving' ? 'axesServing' : 'axes100g';
        persistedPatch.axes = persistedPatch[slot] || state.get(slot);
      }
      state.set(persistedPatch);
    }
    /* On a phone the Color guide and the Axes panel open on top of the map
     * and cover most of it. They start closed there until the user has
     * opened or closed one, which is what a saved value records. */
    if (matchMedia(NARROW_SCREEN).matches) {
      const closed = {};
      for (const key of ['legendOpen', 'axisControlsOpen']) {
        if (typeof state.get(key) !== 'boolean') closed[key] = false;
      }
      if (Object.keys(closed).length > 0) state.set(closed);
    }
    // eslint-disable-next-line no-console
    console.log(`[ingredient-map] loaded ${ingredients.length} ingredients and ${shippedMeals.length} meal records`);
  } catch (err) {
    // Re-throw so the outer boot overlay surfaces this to the user.
    throw new Error(`Dataset load failed: ${err.message || err}`, { cause: err });
  }

  /* A browser without WebGL cannot draw the 3D view, and nothing the app
   * stores causes or cures that; the table, the filters, the meal builder
   * and the day plan do not need it. So the app starts anyway: the scene is
   * built and never drawn (every module that reads it keeps working), the
   * place of the 3D view says why, and the table is the view and stays it. */
  let sceneUnavailable = null;
  let scn;
  try {
    scn = createScene(container);
  } catch (err) {
    if (!isSceneUnavailable(err)) throw err;
    sceneUnavailable = err;
    scn = createScene(container, { draw: false });
    showSceneUnavailable(container, err);
    if (state.get('view') !== 'table') state.set({ view: 'table' });
    state.subscribe(s => s.view, (view) => {
      if (view !== 'table') state.set({ view: 'table' });
    });
  }
  const controls = attachControls(scn.getActiveCamera(), scn.renderer.domElement);

  let axesHandle = buildAxes(scn.scene, state.get('axes'), ranges);
  /* What the axis-label fade last worked from (see updateAxisLabelOpacity).
   * Declared beside axesHandle because a rebuild has to forget it: the fade
   * skips frames whose camera has not moved, and new label sprites start
   * fully visible, so a remembered pose would leave an end-on axis's labels
   * showing until the camera next moved. */
  let _lastAxisLabelMode = null;
  function replaceAxes(axes) {
    disposeAxes(axesHandle.group);
    axesHandle = buildAxes(scn.scene, axes, ranges);
    _lastAxisLabelMode = null;
    applyAxisLabelsVisibility();
  }

  // The axis labels (tick values, axis names, the Best marker) can be
  // switched off so they do not cover the dots behind them. The axes are
  // rebuilt often, so the setting is applied again after every rebuild.
  function applyAxisLabelsVisibility() {
    if (axesHandle && axesHandle.labelsGroup) {
      axesHandle.labelsGroup.visible = state.get('axisLabelsVisible') !== false;
    }
  }
  applyAxisLabelsVisibility();
  state.subscribe(s => s.axisLabelsVisible, applyAxisLabelsVisibility);

  // A faint floor grid just below the cube gives the eye a ground plane.
  // Its colour is read from the style sheet so it follows the theme.
  const floorGrid = buildFloorGrid(scn.scene);
  state.subscribe(s => s.theme, () => floorGrid.refreshColor());

  // category → Set(food_groups) — mirrors the map built in meal-builder.js
  // so the Meals view's scene filter can resolve curated meals' categories
  // to food_groups when applying the food_group exclusion filter.
  const foodGroupsByCategory = new Map();
  for (const ing of ingredients) {
    let set = foodGroupsByCategory.get(ing.category);
    if (!set) { set = new Set(); foodGroupsByCategory.set(ing.category, set); }
    set.add(ing.food_group);
  }

  /* Lookups and caches for the filter pipeline. They sit here, ahead of the
   * first pipeline pass (run as soon as the points are built, a few lines
   * down), because a `const` declared next to the pipeline itself would
   * still be uninitialised at that moment. */
  const ingredientById = new Map(ingredients.map(f => [f.id, f]));
  const NUTRIENT_TAG_SET = new Set(NUTRIENT_TAG_KEYS);
  // Ingredients grouped by each field the Categories level can group on.
  const membersByGrouping = new Map([
    ['category', ingredientsByCategory],
    ['food_group', ingredientsByFoodGroup],
  ]);
  // Category names per meal aggregate; entries go when the dataset is rebuilt.
  const mealCategoryCache = new WeakMap();
  let hiddenCache = null;
  let applyFilterPending = false;

  /* With a restriction on, a category average, and so an estimated meal, is
   * built from the foods the restriction allows: under Halal "Processed
   * meat" is the average of what is not pork, not of all of it. */
  let aggregationMemo = null;
  function aggregationOptions() {
    // Asked once per meal by getMealAggregate; the answer only changes with the restrictions.
    const restrictions = state.get('restrictions');
    if (!aggregationMemo || aggregationMemo.restrictions !== restrictions) {
      const allowed = passingIngredientIds(ingredients, activeRestrictions());
      aggregationMemo = { restrictions, options: allowed ? { allowedIngredientIds: allowed } : undefined };
    }
    return aggregationMemo.options;
  }

  function activeDataset() {
    const level = state.get('viewLevel');
    if (level === 'category') {
      return aggregateByCategory(ingredients, state.get('categoryGroupBy'), aggregationOptions());
    }
    if (level === 'meal') {
      // The "Modify all meals" overlay: categories added to or removed from
      // every shipped meal before it is aggregated.
      const composition = state.get('mealComposition') || { added: [], removed: [] };
      const sources = resolveMealSources(state.get('mealSources'));
      let mealsForAgg = shippedMealsInUse(sources);
      let userMealsForAgg = sources.mine ? listOf(state.get('userMeals')) : [];

      /* A remix in progress replaces the meal's category list with the
       * draft's. The draft keeps the meal's id, so the selection stays on the
       * dot while it moves. A draft left with no category at all is ignored:
       * it would aggregate to nothing and take the meal off the map. */
      const draft = state.get('mealDraft');
      if (draft && draft.mealId && Array.isArray(draft.categories) && draft.categories.length > 0) {
        mealsForAgg = mealsForAgg.map(m => m.id === draft.mealId
          ? { ...m, ingredient_categories: draft.categories.slice() }
          : m);
        userMealsForAgg = userMealsForAgg.map(m => {
          if (m.id !== draft.mealId) return m;
          if (Array.isArray(m.ingredient_categories)) {
            return { ...m, ingredient_categories: draft.categories.slice() };
          }
          return m;
        });
      }

      const all = aggregateAllMeals(
        ingredients,
        mealsForAgg,
        userMealsForAgg,
        composition,
        aggregationOptions(),
      );
      /* An ingredient-mode draft names specific ingredients, so that one
       * meal is recomputed from them after the rest has been aggregated. */
      if (draft && draft.mealId && Array.isArray(draft.ingredients)) {
        for (let i = 0; i < all.length; i++) {
          if (all[i].id === draft.mealId) {
            all[i] = aggregateIngredientDraft(all[i], ingredients, draft.ingredients);
            break;
          }
        }
      }
      return all;
    }
    return ingredients;
  }

  // Cache so pointermove (which calls getIngredients on every mouse pixel) doesn't
  // recompute the aggregation each tick.
  let currentDataset = activeDataset();
  let firstPointsBuild = true;
  let pointsHandle = buildPoints(scn.scene, currentDataset, state.get('axes'), ranges,
    { animate: firstPointsBuild });
  firstPointsBuild = false;

  // A rebuilt cloud starts in the default colour scheme, so the saved one
  // is applied at the start and after every rebuild.
  function applyColorScheme() {
    if (pointsHandle && pointsHandle.setColorScheme) {
      pointsHandle.setColorScheme(state.get('colorScheme') || 'rgb');
    }
  }
  applyColorScheme();
  state.subscribe(s => s.colorScheme, applyColorScheme);

  /* Ids of the plotted items whose row in the Color guide is unchecked. An
   * item belongs to the row of its dominant channel (animal / plant / dairy
   * scheme) or its dominant food group (food-group scheme). The ids are in
   * the current dataset's id space, at every level. */
  function computeColorFilteredSet() {
    const scheme = state.get('colorScheme') || 'rgb';
    const lh = state.get('legendHidden') || {};
    const hidden = Array.isArray(lh[scheme]) ? lh[scheme] : [];
    if (hidden.length === 0) return null;
    const hiddenSet = new Set(hidden);
    const out = new Set();
    const dataset = currentDataset || [];
    for (const ing of dataset) {
      if (scheme === 'rgb') {
        const gw = ing.group_weights || [0, 0, 0];
        let idx = 0, max = -Infinity;
        for (let i = 0; i < 3; i++) if (gw[i] > max) { max = gw[i]; idx = i; }
        if (hiddenSet.has(['animal', 'plant', 'dairy'][idx])) out.add(ing.id);
      } else {
        let dom = ing.food_group;
        if (ing.food_group_weights) {
          let max = -Infinity;
          for (const [g, w] of Object.entries(ing.food_group_weights)) {
            if (w > max) { max = w; dom = g; }
          }
        }
        if (dom && hiddenSet.has(dom)) out.add(ing.id);
      }
    }
    return out;
  }
  // First pipeline pass: the points were just built with nothing hidden.
  applyFilterToScene();

  // Rings and connector lines for the user's own meals. They are drawn
  // from the positions of the meal's ingredients, which only mean something
  // while the ingredients themselves are plotted, so they show at
  // Ingredients level only.
  const mealsHandle = buildMeals(scn.scene, ingredients, state.get('axes'), ranges);
  function refreshMeals() {
    mealsHandle.update(listOf(state.get('userMeals')));
    mealsHandle.setVisible(isIndividualView(state.get('viewLevel')));
  }
  refreshMeals();

  // --- State subscriptions ---

  state.subscribe(s => s.axes, (axes) => {
    replaceAxes(axes);
    pointsHandle.setAxes(axes);
    mealsHandle.setAxes(axes);
    refreshMeals();
  });

  // --- Dataset rebuilds ---

  /* A new pointsHandle starts blank: push back what the old one was showing
   * (selection and preview pulse, size axis, unit). */
  function reapplyPointHandleState() {
    if (!pointsHandle) return;
    if (pointsHandle.setSelectedId) {
      pointsHandle.setSelectedId(state.get('selectedIngredientId'));
    }
    if (pointsHandle.setPreviewId) {
      pointsHandle.setPreviewId(state.get('previewIngredientId'));
    }
    if (pointsHandle.setSizeAxis) {
      pointsHandle.setSizeAxis(state.get('sizeAxis'));
    }
    if (pointsHandle.setNutrientUnit) {
      pointsHandle.setNutrientUnit(state.get('nutrientUnit') || '100g');
    }
  }

  function rebuildPoints() {
    pointsHandle.dispose();
    currentDataset = activeDataset();
    pointsHandle = buildPoints(scn.scene, currentDataset, state.get('axes'), ranges,
      { animate: false });
    applyColorScheme();
    // Synchronous, so a freshly built cloud is never drawn unfiltered.
    applyFilterToScene();
    reapplyPointHandleState();
  }

  // An id only means something in the dataset it was picked from.
  function clearSelection() {
    if (state.get('selectedIngredientId') !== null) state.set({ selectedIngredientId: null });
  }

  state.subscribe(s => s.viewLevel, () => {
    rebuildPoints();
    refreshMeals();
    clearSelection();
  });

  // The grouping (food group / category / subcategory) only shapes the
  // Categories level.
  state.subscribe(s => s.categoryGroupBy, () => {
    if (state.get('viewLevel') !== 'category') return;
    rebuildPoints();
    clearSelection();
  });

  function rebuildMealsPointsIfActive() {
    if (state.get('viewLevel') === 'meal') rebuildPoints();
  }

  /* The separate copy of the meals is written by core/persistence.js, after
   * it has merged what other tabs saved; written here first, it would land
   * before that merge and hide their meals from it. */
  state.subscribe(s => s.userMeals, () => {
    refreshMeals();
    rebuildMealsPointsIfActive();
  });

  /* A restriction changes the numbers, not only what is hidden: averages are
   * rebuilt from the allowed foods (aggregationOptions), at both aggregate
   * levels. */
  state.subscribe(s => s.restrictions, () => {
    if (isAggregateView(state.get('viewLevel'))) rebuildPoints();
  });
  state.subscribe(s => s.mealComposition, rebuildMealsPointsIfActive);
  state.subscribe(s => s.mealDraft, rebuildMealsPointsIfActive);
  // A remix draft belongs to the meal it was started on.
  state.subscribe(s => s.selectedIngredientId, (id) => {
    const draft = state.get('mealDraft');
    if (draft && draft.mealId !== id) state.set({ mealDraft: null });
  });

  /* ---- Meal sources ---------------------------------------------------- */

  /* The corpus files are fetched the first time they are wanted: when their
   * source is switched on, or when a meal in them is asked for by id. A
   * fetch that failed leaves a file missing, so switching the source on
   * again tries again. */
  let corpusFetch = null;
  function ensureCorpusMeals() {
    if (corpusFetch || corpusLists.every(Boolean)) return;
    const indicator = beginLoading('Loading corpus meal patterns…');
    corpusFetch = fetchCorpusMeals()
      .then((result) => {
        if (!adoptCorpusMeals(result)) return;
        rebuildMealsPointsIfActive();
        // After the rebuild: whoever hears this reads the meal list afresh.
        state.set({ mealDataVersion: mealRecordsVersion });
      })
      .finally(() => {
        corpusFetch = null;
        indicator.finish();
      });
  }

  state.subscribe(s => s.mealSources, () => {
    if (resolveMealSources(state.get('mealSources')).corpus) ensureCorpusMeals();
    rebuildMealsPointsIfActive();
  });

  // Records per source, for the counts beside the "Meal sources" switches.
  function getSourceCounts() {
    return { ...shippedCounts, mine: listOf(state.get('userMeals')).filter(Boolean).length };
  }

  /* The records of the sources that are on, the user's own included: what
   * the cuisine list is drawn from. */
  function mealRecordsInUse() {
    const sources = resolveMealSources(state.get('mealSources'));
    const records = shippedMealsInUse(sources);
    return sources.mine ? records.concat(listOf(state.get('userMeals')).filter(Boolean)) : records;
  }

  /* ---- Any meal by id -----------------------------------------------------
   *
   * getMealAggregate(id) is the aggregate of a shipped, cookbook or user meal
   * as the Meals view would plot it, whatever level is showing and whichever
   * sources are on: the day plan adds up meals that are not on the map, and
   * the detail panel can be pointed at one. A remix draft is not applied; it
   * belongs to the plotted dot. Null for an id no record answers to, and for
   * a meal with nothing in it that can be counted.
   *
   * One estimate costs a pass over the ingredient list (its category
   * averages) and the day plan asks for the same few meals on every repaint,
   * so an answer is kept for as long as what it was worked out from stands. */
  const shippedAggregates = cacheKeyedOn(() => [
    mealRecordsVersion, state.get('mealComposition'), state.get('restrictions'),
  ]);
  // The "Modify all meals" overlay leaves a user's own meal alone.
  const userAggregates = cacheKeyedOn(() => [state.get('userMeals'), state.get('restrictions')]);
  // One fetch per visit on a lookup's behalf: a fetch that failed is not
  // tried again on every repaint of whoever asked.
  let corpusFetchedOnRequest = false;

  function getMealAggregate(id) {
    if (id == null || id === '') return null;
    const key = String(id);
    // The user's own meals first, as getRawMeal reads them.
    const own = listOf(state.get('userMeals')).find(meal => meal && String(meal.id) === key);
    if (own) {
      const cache = userAggregates();
      if (!cache.has(key)) {
        cache.set(key, aggregateUserMeal(own, ingredients, aggregationOptions()) || null);
      }
      return cache.get(key);
    }
    const raw = rawMealById.get(key);
    if (!raw) {
      /* A corpus pattern can be asked for while its files are not in memory:
       * a day plan keeps its entry whether or not that source is still on,
       * and the day's total must not depend on what the map shows. The files
       * are fetched for it, once; the answer follows when mealDataVersion
       * changes, and until then the caller treats the meal as unavailable. */
      if (isCorpusMealId(key) && !corpusFetchedOnRequest) {
        corpusFetchedOnRequest = true;
        ensureCorpusMeals();
      }
      return null;
    }
    const cache = shippedAggregates();
    if (!cache.has(key)) {
      const composition = state.get('mealComposition') || { added: [], removed: [] };
      cache.set(key, aggregateMeals(ingredients, [raw], composition, aggregationOptions())[0] || null);
    }
    return cache.get(key);
  }

  /* ---- Filter pipeline ----------------------------------------------------
   *
   * hiddenPipeline() works out which items of the dataset on screen the
   * active filters hide. The 3D scene, the table, the detail panel, search
   * and "fit axes" all read that one result, so they cannot disagree.
   *
   * The result is a list of steps, { cause, ids }: the ids one filter family
   * hides. The hidden set is their union; the causes feed the "why is this
   * hidden" text (core/inactive-reasons.js).
   *
   * What a filter tests depends on the level:
   *   Ingredients — the ingredient itself.
   *   Categories  — a dot stands for its member foods, so the membership
   *                 filters (ingredient tree, restrictions, category, food
   *                 group) remove it only when every member is hidden; the
   *                 match / scope switches, tags, thresholds and rule filters
   *                 test the aggregate.
   *   Meals       — the meal itself: the ingredients it lists, its own tags,
   *                 its own numbers. Nothing is inferred from the other foods
   *                 that happen to share its categories.
   *
   * Thresholds always test an item's own values. Passing them through member
   * ingredients as well meant a per-serving minimum hid meals that met it,
   * because no single ingredient did at its own serving size.
   */

  function activeThresholds() {
    const unit = state.get('nutrientUnit') || '100g';
    if (unit === 'serving') {
      return state.get('thresholdsServing') || state.get('thresholds');
    }
    return state.get('thresholds');
  }

  function activeThresholdDefaults() {
    return thresholdDefaultsFor(state.get('nutrientUnit') || '100g');
  }

  // (item) => the factor that turns its per-100 g values into the active unit.
  function nutrientScaleGetter() {
    return makeScaleGetter(state.get('nutrientUnit') || '100g');
  }

  function currentKetoSettings() {
    return resolveKetoSettings(state.get('ketoSettings'));
  }

  function currentGrouping() {
    const groupBy = state.get('categoryGroupBy');
    return ['food_group', 'category', 'subcategory'].includes(groupBy) ? groupBy : 'category';
  }

  // Map(group value → member ingredients) for one grouping field.
  function groupMembers(groupBy) {
    let groups = membersByGrouping.get(groupBy);
    if (!groups) {
      groups = new Map();
      for (const f of ingredients) {
        const key = f[groupBy];
        if (key == null || key === '') continue;
        let list = groups.get(key);
        if (!list) { list = []; groups.set(key, list); }
        list.push(f);
      }
      membersByGrouping.set(groupBy, groups);
    }
    return groups;
  }

  /* The category names a meal is made of. For a meal defined by ingredients
   * (a gram recipe, a user-built meal) these are looked up from the
   * ingredients; reading `examples` there would treat ingredient names as
   * categories. */
  function categoriesOfMeal(meal) {
    let names = mealCategoryCache.get(meal);
    if (!names) {
      names = mealCategoryNames(meal, ingredientById);
      mealCategoryCache.set(meal, names);
    }
    return names;
  }

  function foodGroupsOfMeal(meal) {
    return mealFoodGroups(meal, { ingredientById, foodGroupsByCategory });
  }

  /* The raw record behind a meal aggregate: the user's own meals first (they
   * change at runtime), then the shipped files. */
  function getRawMeal(id) {
    const userHit = listOf(state.get('userMeals')).find(m => m && m.id === id);
    return userHit || rawMealById.get(id) || null;
  }

  /* Ids of the ingredients each membership filter hides. At Ingredients level
   * these are steps as they stand; at Categories level they decide which
   * members of a group are left. */
  function ingredientLevelSteps() {
    const steps = [];

    const filter = state.get('ingredientFilter');
    if (!isFilterEmpty(filter)) {
      // Saved ids of foods no longer in the data must not count as hidden items.
      const ids = new Set(filter.excludedIds.filter(id => ingredientById.has(id)));
      if (ids.size > 0) steps.push({ cause: 'ingredient-filter', ids });
    }

    const excludedTags = excludedTagsFor(activeRestrictions());
    if (excludedTags.size > 0) {
      const ids = new Set();
      for (const f of ingredients) if (isRestricted(f, excludedTags)) ids.add(f.id);
      steps.push({ cause: 'restriction', ids });
    }

    const categoryFilter = state.get('categoryFilter') || {};
    const includedCategories = new Set(listOf(categoryFilter.included));
    const excludedCategories = new Set(listOf(categoryFilter.excluded));
    if (includedCategories.size > 0 || excludedCategories.size > 0) {
      const ids = new Set();
      for (const f of ingredients) {
        const passes = !excludedCategories.has(f.category)
          && (includedCategories.size === 0 || includedCategories.has(f.category));
        if (!passes) ids.add(f.id);
      }
      steps.push({ cause: 'category-filter', ids });
    }

    const foodGroupFilter = state.get('foodGroupFilter') || {};
    const includedGroups = new Set(listOf(foodGroupFilter.included));
    const excludedGroups = new Set(listOf(foodGroupFilter.excluded));
    if (includedGroups.size > 0 || excludedGroups.size > 0) {
      const ids = new Set();
      for (const f of ingredients) {
        const passes = !excludedGroups.has(f.food_group)
          && (includedGroups.size === 0 || includedGroups.has(f.food_group));
        if (!passes) ids.add(f.id);
      }
      steps.push({ cause: 'food-group-filter', ids });
    }

    return steps;
  }

  function tagSwitches() {
    return { match: switchOf('tagFilterMatch'), scope: switchOf('tagFilterScope') };
  }

  function individualLevelSteps() {
    const steps = ingredientLevelSteps();
    const tagFilter = state.get('tagFilter');
    if (!isTagFilterEmpty(tagFilter)) {
      const switches = tagSwitches();
      const ids = new Set();
      for (const f of ingredients) {
        if (!tagsPassFilter(f.tags, tagFilter, switches)) ids.add(f.id);
      }
      steps.push({ cause: 'tag-filter', ids });
    }
    return steps;
  }

  /* Tags of a category aggregate: nutrient tags from its own averages, the
   * rest from its members (a category "is" fermented if it holds a fermented
   * food; there is no number to derive that from). */
  function categoryAggregateTags(agg, members) {
    const tags = [];
    for (const key of NUTRIENT_TAG_KEYS) {
      if (NUTRIENT_TAG_RULES[key](agg)) tags.push(key);
    }
    for (const member of members) {
      for (const tag of member.tags || []) {
        if (!NUTRIENT_TAG_SET.has(tag) && !tags.includes(tag)) tags.push(tag);
      }
    }
    return tags;
  }

  function categoryLevelSteps(dataset) {
    const steps = [];
    const groups = groupMembers(currentGrouping());
    const membersOf = (agg) => groups.get(agg.name) || [];
    /* What a group is made of, by member. With the default grouping that is
     * the group's own name; under the food-group or subcategory grouping it
     * is whatever its members say, which a lookup by the group's name in a
     * category-keyed table cannot answer. */
    const categoriesOf = (agg) => new Set(membersOf(agg).map(f => f.category).filter(Boolean));
    const foodGroupsOf = (agg) => new Set(membersOf(agg).map(f => f.food_group).filter(Boolean));

    const membership = ingredientLevelSteps();
    if (membership.length > 0) {
      const ids = new Set();
      for (const agg of dataset) {
        const members = membersOf(agg);
        if (members.length === 0) continue;
        if (members.every(f => membership.some(step => step.ids.has(f.id)))) ids.add(agg.id);
      }
      steps.push({ cause: 'members', ids });
    }

    /* Ingredient tree switches: "every checked food's category" / "nothing
     * else". A saved id of a food that has left the data unchecks nothing,
     * here as at the other levels, so it does not switch them on either.
     * They act only when the tree is read as "what I have" (most foods
     * unchecked), as at Meals level. With a few foods unchecked the tree says
     * "not these", and then nearly every category still has a checked food:
     * AND would ask a dot to hold all of them and hide every dot. The
     * membership step above already hides a dot whose foods are all
     * unchecked, which is what "not these" means for a group. */
    const filter = state.get('ingredientFilter');
    const unchecked = new Set(isFilterEmpty(filter) ? [] : filter.excludedIds.filter(id => ingredientById.has(id)));
    const requireAllChecked = switchOf('ingredientFilterMatch') === 'all';
    const onlyChecked = switchOf('ingredientFilterScope') === 'all';
    const readAsHave = ingredientFilterIntent(unchecked.size, ingredients.length) === 'have';
    if (unchecked.size > 0 && readAsHave && (requireAllChecked || onlyChecked)) {
      const checkedCategories = new Set();
      for (const f of ingredients) {
        if (!unchecked.has(f.id) && f.category) checkedCategories.add(f.category);
      }
      if (checkedCategories.size > 0) {
        const ids = new Set();
        for (const agg of dataset) {
          const own = categoriesOf(agg);
          const hasAll = () => [...checkedCategories].every(name => own.has(name));
          const hasOnly = () => [...own].every(name => checkedCategories.has(name));
          if ((requireAllChecked && !hasAll()) || (onlyChecked && !hasOnly())) ids.add(agg.id);
        }
        steps.push({ cause: 'ingredient-filter', ids });
      }
    }

    // Category filter switches, on the "+" list.
    const included = listOf((state.get('categoryFilter') || {}).included);
    const requireAllIncluded = switchOf('categoryFilterMatch') === 'all';
    const onlyIncluded = switchOf('categoryFilterScope') === 'all';
    if (included.length > 0 && (requireAllIncluded || onlyIncluded)) {
      const ids = new Set();
      for (const agg of dataset) {
        const own = categoriesOf(agg);
        const hasAll = () => included.every(name => own.has(name));
        const hasOnly = () => [...own].every(name => included.includes(name));
        if ((requireAllIncluded && !hasAll()) || (onlyIncluded && !hasOnly())) ids.add(agg.id);
      }
      steps.push({ cause: 'category-filter', ids });
    }

    /* Food-group filter switches, on the "+" list, like the category
     * filter's. Plain "+" and "−" are membership filters, handled in the
     * first step: a dot goes once none of its foods is left, not as soon as
     * one of them is in an excluded group. */
    const includedGroups = listOf((state.get('foodGroupFilter') || {}).included);
    const groupSwitches = { match: switchOf('foodGroupFilterMatch'), scope: switchOf('foodGroupFilterScope') };
    if (includedGroups.length > 0 && (groupSwitches.match === 'all' || groupSwitches.scope === 'all')) {
      const plusList = { included: includedGroups, excluded: [] };
      const ids = new Set();
      for (const agg of dataset) {
        if (foodGroupsFailFilter(foodGroupsOf(agg), plusList, groupSwitches)) ids.add(agg.id);
      }
      steps.push({ cause: 'food-group-filter', ids });
    }

    const tagFilter = state.get('tagFilter');
    if (!isTagFilterEmpty(tagFilter)) {
      const switches = tagSwitches();
      const ids = new Set();
      for (const agg of dataset) {
        if (!tagsPassFilter(categoryAggregateTags(agg, membersOf(agg)), tagFilter, switches)) ids.add(agg.id);
      }
      steps.push({ cause: 'tag-filter', ids });
    }

    return steps;
  }

  function mealLevelSteps(dataset) {
    const steps = [];

    const excludedTags = excludedTagsFor(activeRestrictions());
    if (excludedTags.size > 0) {
      const userMealById = new Map(listOf(state.get('userMeals')).filter(Boolean).map(m => [m.id, m]));
      const lookups = { excludedTags, ingredientById, ingredientsByCategory };
      const ids = new Set();
      for (const meal of dataset) {
        const raw = userMealById.get(meal.id) || rawMealById.get(meal.id) || null;
        if (mealRestrictionStatus(raw, meal, lookups).hidden) ids.add(meal.id);
      }
      steps.push({ cause: 'restriction', ids });
    }

    const filter = state.get('ingredientFilter');
    if (!isFilterEmpty(filter)) {
      const unchecked = new Set(filter.excludedIds.filter(id => ingredientById.has(id)));
      if (unchecked.size > 0) {
        const intent = ingredientFilterIntent(unchecked.size, ingredients.length);
        const options = {
          intent,
          unchecked,
          checked: intent === 'have' ? computeActiveSet(ingredients, filter) : null,
          match: switchOf('ingredientFilterMatch'),
          scope: switchOf('ingredientFilterScope'),
        };
        const ids = new Set();
        for (const meal of dataset) {
          if (!mealPassesIngredientFilter(mealIngredientIds(null, meal), options)) ids.add(meal.id);
        }
        steps.push({ cause: intent === 'avoid' ? 'ingredient-unchecked' : 'ingredient-filter', ids });
      }
    }

    const categoryFilter = state.get('categoryFilter') || {};
    if (listOf(categoryFilter.included).length > 0 || listOf(categoryFilter.excluded).length > 0) {
      const switches = { match: switchOf('categoryFilterMatch'), scope: switchOf('categoryFilterScope') };
      const excluded = new Set();
      const unmatched = new Set();
      for (const meal of dataset) {
        const failure = mealCategoryFilterFailure(categoriesOfMeal(meal), categoryFilter, switches);
        if (failure === 'excluded') excluded.add(meal.id);
        else if (failure === 'unmatched') unmatched.add(meal.id);
      }
      steps.push({ cause: 'category-excluded', ids: excluded });
      steps.push({ cause: 'category-filter', ids: unmatched });
    }

    const foodGroupFilter = state.get('foodGroupFilter') || {};
    if (listOf(foodGroupFilter.included).length > 0 || listOf(foodGroupFilter.excluded).length > 0) {
      const switches = { match: switchOf('foodGroupFilterMatch'), scope: switchOf('foodGroupFilterScope') };
      const ids = new Set();
      for (const meal of dataset) {
        if (foodGroupsFailFilter(foodGroupsOfMeal(meal), foodGroupFilter, switches)) ids.add(meal.id);
      }
      steps.push({ cause: 'food-group-filter', ids });
    }

    const tagFilter = state.get('tagFilter');
    if (!isTagFilterEmpty(tagFilter)) {
      const switches = tagSwitches();
      const ids = new Set();
      for (const meal of dataset) {
        if (!tagsPassFilter(mealTags(meal, ingredientById), tagFilter, switches)) ids.add(meal.id);
      }
      steps.push({ cause: 'tag-filter', ids });
    }

    steps.push({ cause: 'diet-cuisine', ids: dietCuisineHiddenIds(dataset) });
    return steps;
  }

  /* Diet & cuisine, Meals level only. The rule is dietCuisinePasses in
   * core/filters.js: the ticked cuisines are always alternatives, and the
   * switches join the diets and the cuisine group.
   *
   * A meal's diets are worked out from the aggregate as plotted, so a meal
   * the user built or remixed qualifies on what it is now. */
  function dietCuisineHiddenIds(dataset) {
    /* A key no diet answers to matches no meal: left in, it would hide all of
     * them, with no checkbox on screen to clear it. */
    const diets = listOf((state.get('dietFilter') || {}).included).filter(key => hasOwn(DIETS, key));
    const cuisines = listOf((state.get('cuisineFilter') || {}).included);
    if (diets.length === 0 && cuisines.length === 0) return null;
    const switches = {
      match: switchOf('dietCuisineFilterMatch', 'all'),
      scope: switchOf('dietCuisineFilterScope'),
    };
    const ketoSettings = currentKetoSettings();
    const ids = new Set();
    for (const meal of dataset) {
      const mealDiets = diets.length > 0 ? computeDiets(meal, { ingredientById, ketoSettings }) : [];
      if (!dietCuisinePasses(mealDiets, meal.cuisine || '', { diets, cuisines }, switches)) ids.add(meal.id);
    }
    return ids;
  }

  function thresholdHiddenIds(dataset) {
    const slots = movedThresholds(activeThresholds(), activeThresholdDefaults(), NUTRIENT_FIELDS);
    if (!slots) return null;
    const getScale = nutrientScaleGetter();
    const ids = new Set();
    for (const item of dataset) {
      if (outsideThresholds(item, slots, getScale(item) || 1)) ids.add(item.id);
    }
    return ids;
  }

  function activeRuleFilters() {
    return listOf(state.get('ruleFilters')).filter(key => hasOwn(RULE_FILTERS, key));
  }

  function hiddenPipeline() {
    const inputs = [currentDataset];
    for (const key of PIPELINE_STATE_KEYS) inputs.push(state.get(key));
    /* The scene, the table and the detail panel each ask after one change.
     * State slices are replaced, never mutated, so identical references mean
     * an identical answer. */
    if (hiddenCache && hiddenCache.inputs.every((value, i) => value === inputs[i])) {
      return hiddenCache;
    }

    const level = state.get('viewLevel');
    const dataset = currentDataset || [];
    const steps = [];
    const add = (cause, ids) => { if (ids && ids.size > 0) steps.push({ cause, ids }); };

    const levelSteps = level === 'meal' ? mealLevelSteps(dataset)
      : level === 'category' ? categoryLevelSteps(dataset)
        : individualLevelSteps();
    for (const step of levelSteps) add(step.cause, step.ids);
    add('threshold', thresholdHiddenIds(dataset));
    add('rule', ruleFilterHiddenIds(activeRuleFilters(), level, dataset, {
      settings: currentKetoSettings(),
      categoriesOf: categoriesOfMeal,
    }));
    // Rows unchecked in the Color guide.
    add('legend', computeColorFilteredSet());

    let hidden = null;
    if (steps.length > 0) {
      hidden = new Set();
      for (const step of steps) for (const id of step.ids) hidden.add(id);
    }
    hiddenCache = { inputs, level, steps, hidden };
    return hiddenCache;
  }

  /** Ids the active filters hide, in the current dataset's id space; null when nothing is hidden. */
  function computeHiddenIds() {
    return hiddenPipeline().hidden;
  }

  /* What search leaves out: only what a dietary restriction hides. The other
   * filters narrow the view; they do not make a food impossible to look up. */
  function restrictionHiddenIds() {
    const { level, steps } = hiddenPipeline();
    if (level !== 'category') {
      const step = steps.find(s => s.cause === 'restriction');
      return step ? step.ids : null;
    }
    // At Categories level restrictions are folded into the membership step.
    const excludedTags = excludedTagsFor(activeRestrictions());
    if (excludedTags.size === 0) return null;
    const groups = groupMembers(currentGrouping());
    const ids = new Set();
    for (const agg of currentDataset || []) {
      const members = groups.get(agg.name) || [];
      if (members.length > 0 && members.every(f => isRestricted(f, excludedTags))) ids.add(agg.id);
    }
    return ids;
  }

  /* What the "why is this hidden" text needs beyond the item itself: which
   * filter families hide it, and the details only the pipeline can name. */
  function hiddenReasonContext(item) {
    if (!item) return null;
    const { level, steps } = hiddenPipeline();
    const causes = [];
    for (const step of steps) {
      if (step.ids.has(item.id) && !causes.includes(step.cause)) causes.push(step.cause);
    }
    const context = { level, causes };
    if (causes.includes('rule')) {
      const settings = currentKetoSettings();
      context.ketoSettings = settings;
      context.failedRules = activeRuleFilters().filter((key) => (level === 'meal'
        ? !RULE_FILTERS[key].meal(item, settings, categoriesOfMeal(item))
        : !RULE_FILTERS[key].item(item, settings)));
    }
    if (level === 'meal') {
      if (causes.includes('restriction')) {
        context.mealRestriction = mealRestrictionStatus(getRawMeal(item.id), item, {
          excludedTags: excludedTagsFor(activeRestrictions()),
          ingredientById,
          ingredientsByCategory,
        });
      }
      if (causes.includes('category-excluded')) {
        const excluded = listOf((state.get('categoryFilter') || {}).excluded);
        context.excludedCategories = categoriesOfMeal(item).filter(name => excluded.includes(name));
      }
      if (causes.includes('ingredient-unchecked')) {
        const unchecked = new Set(listOf((state.get('ingredientFilter') || {}).excludedIds));
        context.uncheckedIngredients = mealIngredientIds(null, item)
          .filter(id => unchecked.has(id))
          .map(id => (ingredientById.get(id) || {}).name || id);
      }
    }
    return context;
  }
  setInactiveReasonContext(hiddenReasonContext);

  function applyFilterToScene() {
    const { hidden } = hiddenPipeline();

    let scoreMap = null;
    if ((state.get('thresholdMode') || 'filter') === 'score') {
      const thresholds = activeThresholds();
      const defaults = activeThresholdDefaults();
      /* Only the sliders the user moved are scored. With none moved there is
       * nothing to rank by, and every dot painted the "best fit" green would
       * say otherwise; the dots keep their own colours, as the table's rows
       * do. */
      if (scoredNutrients(thresholds, defaults).length > 0) {
        /* The gradient is spread over the dots that are visible. Spread over
         * everything, hiding the worst items squeezed the rest into green. */
        const visiblePredicate = hidden ? (item) => !hidden.has(item.id) : null;
        scoreMap = computeScores(currentDataset, thresholds, ranges, nutrientScaleGetter(),
          visiblePredicate, { defaults });
      }
    }
    pointsHandle.setScoreMap(scoreMap);
    pointsHandle.setHiddenSet(hidden);

    const dataset = currentDataset || [];
    const isEmpty = dataset.length > 0 && !!hidden && dataset.every(item => hidden.has(item.id));
    updateEmptyFilterOverlay(isEmpty);
    if (isEmpty !== state.get('filtersHideAll')) {
      state.set({ filtersHideAll: isEmpty });
    }
  }

  /* The "nothing matches" dialog is shown once per descent to zero visible
   * items and dismissed with OK; the active-filters panel keeps a standing
   * warning. `emptyOverlayAcknowledged` lives at the top of boot() because
   * the first pipeline pass runs before this point is reached. */
  function updateEmptyFilterOverlay(isEmpty) {
    const overlay = document.getElementById('empty-filter');
    if (!overlay) return;
    if (!isEmpty) {
      // Items came back: the next descent to zero gets a fresh dialog.
      emptyOverlayAcknowledged = false;
      overlay.hidden = true;
      return;
    }
    overlay.hidden = emptyOverlayAcknowledged;
  }

  /* One state.set can touch several slices, and each would run the pipeline.
   * The subscribers below go through a microtask so a tick's worth of changes
   * costs one pass. Rebuild handlers call applyFilterToScene directly. */
  function scheduleApplyFilterToScene() {
    if (applyFilterPending) return;
    applyFilterPending = true;
    queueMicrotask(() => {
      applyFilterPending = false;
      applyFilterToScene();
    });
  }
  for (const key of PIPELINE_STATE_KEYS) {
    // These two rebuild the dataset, which runs the pipeline itself.
    if (key === 'viewLevel' || key === 'categoryGroupBy') continue;
    state.subscribe(s => s[key], scheduleApplyFilterToScene);
  }
  // Not an input to the hidden set, but Score mode repaints the dots.
  state.subscribe(s => s.thresholdMode, scheduleApplyFilterToScene);

  function applyViewToggle(view, prevView) {
    const canvasEl   = document.getElementById('canvas-container');
    const tableEl    = document.getElementById('table-container');
    const camera3D   = document.getElementById('view-3d-controls');
    const axisCtrls  = document.getElementById('axis-controls');
    const is3D = view !== 'table';
    if (canvasEl)  canvasEl.hidden  = !is3D;
    if (tableEl)   tableEl.hidden   =  is3D;
    // The Axes panel belongs to the 3D view: a table has no axes to pan
    // or zoom.
    if (axisCtrls) axisCtrls.hidden = !is3D;
    // Camera/snap controls apply only to the 3D view. Level
    // (Ingredients/Categories/Meals) and 3D↔Table toggle stay visible
    // in both views. The corner legend stays visible in both, so it
    // can guide table-row color dots as well as 3D spheres.
    if (camera3D)  camera3D.hidden  = !is3D;
    // Coming back from the table, the dots fade in again, as they do when
    // the app starts.
    if (is3D && prevView === 'table' && pointsHandle && pointsHandle.replayFadeIn) {
      pointsHandle.replayFadeIn();
    }
  }
  let lastView = state.get('view');
  applyViewToggle(lastView);
  state.subscribe(s => s.view, (view) => {
    applyViewToggle(view, lastView);
    lastView = view;
  });

  state.subscribe(s => s.tableColumns, (cols) => {
    try { localStorage.setItem(LS_TABLE_COLUMNS, JSON.stringify(cols)); } catch {}
  });
  state.subscribe(s => s.compositeWeights, (w) => {
    try { localStorage.setItem(LS_TABLE_WEIGHTS, JSON.stringify(w)); } catch {}
  });

  // --- URL hash: a link that carries the threshold settings ---
  //
  // The hash is a JSON object { m, u, t, ts }: threshold mode, unit, and the
  // per-100 g and per-serving thresholds that differ from their defaults, as
  // { nutrient: [min, max] }. The app keeps it in step with its settings, so
  // the address can be copied at any moment. Nothing is written while the
  // mode and both threshold sets are at their defaults, so an untouched app
  // keeps a clean URL.
  //
  // The hash is read when the page is opened from a link, and when the user
  // pastes or edits one in the address bar, on top of the saved state: a link
  // wins over what this browser last had. A reload does not read it (see
  // arrivedByLink).
  //
  // Older links hold only { m, t }. They are applied to the per-100 g set and
  // leave the unit and the per-serving set as saved.

  function thresholdDefaultsFor(unit) {
    return unit === 'serving' ? defaultThresholdsMapServing : defaultThresholdsMap;
  }

  function copyThresholds(map) {
    const out = {};
    for (const nutrient of NUTRIENT_FIELDS) {
      if (map && map[nutrient]) out[nutrient] = { min: map[nutrient].min, max: map[nutrient].max };
    }
    return out;
  }

  /* Slider bounds for one nutrient in one unit: the per-unit baseline (where
   * the handles rest by default), widened so a meal the user built that
   * exceeds it still fits on the track. The widening uses the value in that
   * unit, so a meal with 60 g fiber per serving stretches the per-serving
   * slider and leaves the per-100 g one alone. */
  /* The largest value of each nutrient among the user's meals, per unit:
   * { '100g': { nutrient: max }, serving: { … } }. Worked out once per change
   * of the meal list. The thresholds panel asks for the bounds of every
   * slider on each step of any of them, and aggregating every saved meal on
   * each of those asks made a drag slower with every meal saved. */
  const userMealPeaks = cacheKeyedOn(() => [state.get('userMeals')]);
  function userMealPeak(nutrient, unit) {
    const cache = userMealPeaks();
    if (!cache.has('peaks')) {
      const peaks = { '100g': {}, serving: {} };
      for (const meal of listOf(state.get('userMeals'))) {
        const agg = aggregateUserMeal(meal, ingredients);
        if (!agg) continue;
        const sg = +agg.serving_grams || 100;
        for (const field of NUTRIENT_FIELDS) {
          const v100g = +agg[field];
          if (!Number.isFinite(v100g)) continue;
          const perServing = v100g * (sg / 100);
          if (!(v100g <= peaks['100g'][field])) peaks['100g'][field] = v100g;
          if (!(perServing <= peaks.serving[field])) peaks.serving[field] = perServing;
        }
      }
      cache.set('peaks', peaks);
    }
    const value = cache.get('peaks')[unit === 'serving' ? 'serving' : '100g'][nutrient];
    return Number.isFinite(value) ? value : -Infinity;
  }

  function sliderBoundsFor(nutrient, unit) {
    const base = sliderBaselineFor(nutrient, unit);
    const maxFromUserMeals = userMealPeak(nutrient, unit);
    let max = base.max;
    if (maxFromUserMeals > base.max) {
      // 5% headroom, rounded up to a tidy number so the track-fill math
      // doesn't produce odd partial-pixel positions.
      const padded = maxFromUserMeals * 1.05;
      const step = padded > 500 ? 50 : padded > 100 ? 10 : 1;
      max = Math.ceil(padded / step) * step;
    }
    return { min: base.min, max };
  }

  /* A threshold set read from a link: the defaults, overlaid with the link's
   * ranges as written. Widening them to the default window, as an earlier
   * version did, reset every narrowed slider on reload, because the app's own
   * hash was read back that way. A range is only pulled inside the slider
   * track, so a hand-edited link cannot park a handle off its end. A range
   * whose side rested at a default of an earlier day is read against today's
   * (rebaseSavedThresholds): the version before this one wrote an untouched
   * iron slider into its links as 0–100, and a bookmark of such a link would
   * otherwise set a limit on every visit. */
  function thresholdsFromHash(entries, unit, { fromPreviousVersion = false } = {}) {
    const next = copyThresholds(thresholdDefaultsFor(unit));
    for (const nutrient of NUTRIENT_FIELDS) {
      const entry = entries[nutrient];
      if (!Array.isArray(entry) || entry.length !== 2) continue;
      const [lo, hi] = entry;
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo > hi) continue;
      const bounds = sliderBoundsFor(nutrient, unit);
      const clamp = (v) => Math.min(bounds.max, Math.max(bounds.min, v));
      next[nutrient] = { min: clamp(lo), max: clamp(hi) };
    }
    return rebaseSavedThresholds(next, unit, { fromPreviousVersion });
  }

  /* The settings a hash carries, as a state patch, or null when it carries
   * none. Never throws: a hash this app did not write is simply not a link,
   * and must not get in the way of boot. */
  function patchFromHash() {
    try {
      const raw = window.location.hash.replace(/^#/, '');
      if (!raw) return null;
      const decoded = JSON.parse(decodeURIComponent(raw));
      if (!isPlainRecord(decoded)) return null;
      const patch = {};
      if (decoded.m === 'filter' || decoded.m === 'score') patch.thresholdMode = decoded.m;
      // This version always writes the unit; the one before wrote { m, t } only.
      const fromPreviousVersion = !hasOwn(decoded, 'u');
      if (isPlainRecord(decoded.t)) {
        patch.thresholds = thresholdsFromHash(decoded.t, '100g', { fromPreviousVersion });
      }
      if (isPlainRecord(decoded.ts)) patch.thresholdsServing = thresholdsFromHash(decoded.ts, 'serving');
      if (decoded.u === '100g' || decoded.u === 'serving') patch.nutrientUnit = decoded.u;
      return Object.keys(patch).length > 0 ? patch : null;
    } catch {
      return null;
    }
  }

  /* Whether the page was opened from a link, a bookmark or a typed address,
   * as opposed to a reload or a step through the tab's history. On a reload
   * the hash is only what the app last wrote there, and the saved state holds
   * the same settings. Reading it back would also undo "Reset settings",
   * which clears the saved state and reloads: the thresholds just reset would
   * return from the address bar. */
  function arrivedByLink() {
    try {
      const [entry] = performance.getEntriesByType('navigation');
      return !entry || (entry.type !== 'reload' && entry.type !== 'back_forward');
    } catch {
      return true;
    }
  }

  /* Apply the link in the address bar; true when it changed anything.
   * `axesFollowUnit` says whether the subscribers that swap state.axes to the
   * new unit's copy are wired yet. During boot they are not, so the swap is
   * made here. Once they are, an axes entry in the same patch would be filed
   * under the unit being left. */
  function applyLink({ axesFollowUnit }) {
    const patch = patchFromHash();
    if (!patch) return false;
    if (patch.nutrientUnit === (state.get('nutrientUnit') || '100g')) {
      delete patch.nutrientUnit;
    } else if (patch.nutrientUnit && !axesFollowUnit) {
      const axes = state.get(patch.nutrientUnit === 'serving' ? 'axesServing' : 'axes100g');
      if (axes) patch.axes = axes;
    }
    if (Object.keys(patch).length === 0) return false;
    state.set(patch);
    return true;
  }

  /* The ranges of one threshold set that the user narrowed, in hash form.
   * Which ones count is asked of movedThresholds, so the link carries exactly
   * the sliders that filter; each range is written as it stands, both ends. */
  function hashEntries(thresholds, unit) {
    const moved = movedThresholds(thresholds, thresholdDefaultsFor(unit), NUTRIENT_FIELDS) || {};
    const out = {};
    for (const nutrient of Object.keys(moved)) {
      const range = thresholds[nutrient];
      if (Number.isFinite(range.min) && Number.isFinite(range.max)) out[nutrient] = [range.min, range.max];
    }
    return out;
  }

  let writeHashTimer = null;
  function scheduleWriteHash() {
    if (writeHashTimer) clearTimeout(writeHashTimer);
    writeHashTimer = setTimeout(writeHashToUrl, 200);
  }
  function writeHashToUrl() {
    const mode = state.get('thresholdMode') === 'score' ? 'score' : 'filter';
    const t = hashEntries(state.get('thresholds'), '100g');
    const ts = hashEntries(state.get('thresholdsServing'), 'serving');
    let hash = '';
    if (mode !== 'filter' || Object.keys(t).length > 0 || Object.keys(ts).length > 0) {
      const unit = state.get('nutrientUnit') === 'serving' ? 'serving' : '100g';
      hash = '#' + encodeURIComponent(JSON.stringify({ m: mode, u: unit, t, ts }));
    }
    if (hash === window.location.hash) return;
    try {
      history.replaceState(history.state, '', window.location.pathname + window.location.search + hash);
    } catch {
      // A sandboxed page may refuse. The saved state does not depend on the URL.
    }
  }
  for (const key of ['thresholds', 'thresholdsServing', 'thresholdMode', 'nutrientUnit']) {
    state.subscribe(s => s[key], scheduleWriteHash);
  }
  /* A link's settings are saved like any change the user makes. Without this
   * they would be gone after a reload, which reads the saved state only. */
  if (arrivedByLink() && applyLink({ axesFollowUnit: false })) debouncedSave(state);
  // Whatever the address held on arrival, it now describes the settings in use.
  writeHashToUrl();
  // replaceState raises no hashchange, so this hears the user's edits only.
  window.addEventListener('hashchange', () => {
    applyLink({ axesFollowUnit: true });
    writeHashToUrl();
  });

  function applyCameraMode(mode) {
    const next = scn.setCameraMode(mode);
    controls.object = next;
    controls.update();
  }
  state.subscribe(s => s.cameraMode, applyCameraMode);
  /* The saved camera mode was put into the state before this subscription
   * existed, so nothing has told the scene about it yet. Without this call
   * a reload in orthographic came back in perspective. */
  applyCameraMode(state.get('cameraMode') || 'perspective');

  // --- Snap-to-axis (no state — fires camera moves directly) ---

  function snapToAxis(axis) {
    const target = SNAP_POSITIONS[axis];
    if (!target) return;
    const cam = scn.getActiveCamera();
    cam.position.copy(target);
    cam.up.set(0, 1, 0);
    cam.lookAt(scn.target);
    controls.update();
  }

  // --- UI ---

  mountViewToggle(document.getElementById('view-toggle'), {
    state,
    unavailable: sceneUnavailable
      ? { '3d': `${sceneUnavailable.message} The table, the filters, the meal builder and the day plan still work.` }
      : null,
  });

  mountViewLevel(document.getElementById('view-level'), { state });

  mount3DControls(document.getElementById('view-3d-controls'), {
    state,
    onSnap: snapToAxis,
  });

  mountTableView(document.getElementById('table-container'), {
    state,
    getCurrentIngredients: () => currentDataset,
    getHiddenSet: computeHiddenIds,
    ranges,
    // So the table's Score tint counts the same moved sliders the 3D view does.
    getThresholdDefaults: thresholdDefaultsFor,
  });
  if (sceneUnavailable) {
    showSceneUnavailableLine(document.getElementById('table-container'), sceneUnavailable);
  }

  /* Unit-aware axis default. Reset buttons (axis picker popover, Axes
   * panel row, size axis) all need to land on the unit-appropriate
   * default — per-serving mode should reset calories to 0–2000, not the
   * per-100g 0–1000. Single closure shared across all three mounts. */
  const getAxisDefaultForUnit = (nutrient) =>
    (state.get('nutrientUnit') || '100g') === 'serving'
      ? defaultConstraintForServing(nutrient, ranges)
      : defaultConstraintFor(nutrient, ranges);

  const axisPicker = mountAxisPicker({
    getCamera: () => scn.getActiveCamera(),
    renderer: scn.renderer,
    controls,
    state,
    getAxisNameSprites: () => axesHandle.axisNameSprites,
    getAxisDefault: getAxisDefaultForUnit,
  });

  // The Axes panel: pan and zoom each axis by hand, or turn the windows
  // into thresholds. A click on an axis row opens the same picker as a
  // click on that axis's name in the scene.
  mountAxisControls(document.getElementById('axis-controls'), {
    state,
    openAxisPicker: (axisIndex, anchorEl) => {
      if (axisPicker && axisPicker.openForAxis) axisPicker.openForAxis(axisIndex, anchorEl);
    },
    getAxisDefault: getAxisDefaultForUnit,
    // Size axis is unit-agnostic — its values aren't scaled by the
    // per-serving toggle — so its reset always uses per-100g defaults.
    getSizeAxisDefault: (nutrient) => defaultConstraintFor(nutrient, ranges),
    /* "Zoom the axes to what I am looking at": after filters have gathered
     * the dots into a corner, snap each axis to the visible items' envelope
     * with 5% padding. Per-serving scales each item by its own serving size,
     * matching the scene's projection. */
    onFitToVisible: () => fitAxesToVisible(),
  });
  /* The panel shows itself when it mounts. Started in the table view (a
   * reload while the table was up) it would sit over the table until the
   * view was switched once, so the view is applied again now that the panel
   * exists. */
  applyViewToggle(lastView);

  function fitAxesToVisible() {
    const dataset = currentDataset || [];
    if (dataset.length === 0) return;
    const hidden = computeHiddenIds();
    const visible = hidden ? dataset.filter(d => !hidden.has(d.id)) : dataset;
    if (visible.length === 0) return;
    const axes = state.get('axes') || [];
    const getScale = nutrientScaleGetter();
    const nextAxes = axes.map(axis => {
      if (!axis || !axis.nutrient) return axis;
      let lo = Infinity, hi = -Infinity;
      for (const item of visible) {
        const scale = getScale(item) || 1;
        const v = (item[axis.nutrient] || 0) * scale;
        if (!Number.isFinite(v)) continue;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) return axis;
      if (hi === lo) { hi = lo + 1; }
      const pad = Math.max(1e-9, (hi - lo) * 0.05);
      return { ...axis, constraint: { min: Math.max(0, lo - pad), max: hi + pad } };
    });
    state.set({ axes: nextAxes });
  }

  // When a click lands on several dots at once, this menu asks which one
  // was meant.
  const pickMenu = attachPickMenu({ state });

  attachPicking({
    renderer: scn.renderer,
    getCamera: () => scn.getActiveCamera(),
    getPoints: () => pointsHandle,
    getIngredients: () => currentDataset,
    getAxisNameSprites: () => axesHandle.axisNameSprites,
    state,
    ranges,
    onMultiHit: (candidates, anchor) => pickMenu.open(candidates, anchor),
    /* Per-unit defaults, so the hover tooltip's threshold reasons skip the
     * sliders nobody moved, as the filter pipeline does. */
    getThresholdDefaults: thresholdDefaultsFor,
  });

  // Dragging an axis line pans its window. axis-drag.js takes the pointer
  // before OrbitControls does and switches the controls off for the length
  // of the drag, so the camera does not orbit at the same time. The axes
  // are rebuilt on every change, hence a getter rather than the group.
  attachAxisDrag({
    renderer: scn.renderer,
    getCamera: () => scn.getActiveCamera(),
    controls,
    getAxesGroup: () => axesHandle.group,
    state,
  });

  /* The detail panel's Remix needs the full category vocabulary (for the
   * "Add category" autocomplete) and the raw record behind a meal aggregate:
   * the aggregate's `examples` reflect a draft in progress, the raw record
   * holds the list the meal started with. */
  const allCategoriesSorted = Array.from(new Set(ingredients.map(i => i.category))).sort();

  mountDetailPanel(document.getElementById('rail-right'), {
    state,
    getCurrentIngredients: () => currentDataset,
    ranges,
    getAllCategories: () => allCategoriesSorted,
    // For the ingredient-level Remix: add-ingredient search and chip labels.
    getAllIngredients: () => ingredients,
    getRawMeal,
    // The same hidden set the scene and the table use, for the "filtered
    // out" banner on a selected item.
    getHiddenSet: computeHiddenIds,
    /* Per-unit defaults, so the banner does not report "Fat above max 100g"
     * for a slider the user never touched. */
    getThresholdDefaults: thresholdDefaultsFor,
    /* So the panel can show a meal that is not on the map: one picked from
     * the day plan, or one whose source is switched off. */
    getMealAggregate,
  });

  // Boot the left rail open on desktop, closed (drawer) on mobile so the
  // first paint on a phone doesn't cover the canvas with a filter panel.
  if (matchMedia(NARROW_SCREEN).matches) {
    state.set({ leftRailOpen: false });
  }

  const leftRail = mountLeftRail(document.getElementById('rail-left'), { state });
  /* Left-rail order, top to bottom: what you cannot eat, then the numeric
   * dials, then which meals are in play and of what kind, then the taxonomy
   * from broad to narrow, then the tools that work with meals.
   *
   *    1. Dietary restrictions
   *    2. Nutrient thresholds
   *    3. Meal sources               (Meals view: which kinds of meal are plotted)
   *    4. Filter by diet & cuisine   (Meals view)
   *    5. Filter by food group
   *    6. Filter by category
   *    7. Filter by ingredient
   *    8. Filter by tag
   *    9. Modify all meals
   *   10. Your meals
   *   11. Today                      (the day plan: last, where things get added to)
   */
  mountRestrictions(leftRail.getContentEl(), { state });
  mountNutrientThresholds(leftRail.getContentEl(), {
    state, ranges,
    /* The per-unit slider baseline IS the default: the same numbers as
     * defaultThresholdsMap / defaultThresholdsMapServing, so a row's reset
     * lands where the filter pipeline reads "not moved". Both answer for the
     * unit in use unless the caller names one. */
    getDefaultThreshold: (nutrient, unit = state.get('nutrientUnit') || '100g') =>
      sliderBaselineFor(nutrient, unit),
    getSliderBounds: (nutrient, unit = state.get('nutrientUnit') || '100g') =>
      sliderBoundsFor(nutrient, unit),
  });
  mountMealSources(leftRail.getContentEl(), { state, getSourceCounts });
  mountDietCuisineFilter(leftRail.getContentEl(), {
    state,
    // The cuisine list offers what the meals of the sources in use have.
    getMeals: mealRecordsInUse,
  });
  mountFoodGroupFilter(leftRail.getContentEl(), { state });
  mountCategoryFilter(leftRail.getContentEl(), { state, ingredients });
  mountIngredientFilter(leftRail.getContentEl(), { state, ingredients });
  mountTagFilter(leftRail.getContentEl(), { state });
  mountComposeMealsSection(leftRail.getContentEl(), { state, ingredients });
  mountMealBuilder(leftRail.getContentEl(), { state, ingredients });
  mountDayPlan(leftRail.getContentEl(), {
    state,
    ingredients,
    getMealAggregate,
    /* The shipped records of the sources switched on under "Meal sources",
     * whatever level the map is showing. Every record in memory would make
     * the list depend on what happens to be loaded: once the corpus files
     * had been fetched for any reason, its estimates (pork dishes among
     * them) crowded the recipes and foods out of the box with the source
     * switched off, and a reload gave another list. */
    getMeals: () => shippedMealsInUse(resolveMealSources(state.get('mealSources'))),
  });

  const railToggle = document.getElementById('rail-toggle');
  if (railToggle) {
    railToggle.addEventListener('click', () => {
      state.set({ leftRailOpen: !state.get('leftRailOpen') });
    });
  }

  /* Mobile: the header is a horizontal-scroll strip with the ☰ + title
   * pinned (sticky) on the left. Flag the header while it's actively being
   * scrolled so CSS can fade the pinned cluster (revealing the controls
   * sliding underneath it). A short idle timer clears the flag. */
  const appHeader = document.querySelector('.app-header');
  if (appHeader) {
    let scrollIdle = 0;

    /* Right-edge "swipe for more" cue. The mobile header overflows into a
     * horizontal scroll with a hidden scrollbar, so off-screen clusters
     * (camera controls, theme, config, unit toggle) are otherwise
     * invisible to discover. The cue shows only while there's content to
     * the right and hides the moment the bar reaches the end. CSS keeps it
     * display:none above the mobile breakpoint, so on desktop — where the
     * header wraps and never overflows — it stays absent. */
    const scrollCue = document.createElement('div');
    scrollCue.className = 'header-scroll-cue';
    scrollCue.setAttribute('aria-hidden', 'true');
    scrollCue.hidden = true;
    document.body.appendChild(scrollCue);
    const updateScrollCue = () => {
      const more =
        appHeader.scrollWidth - appHeader.clientWidth - appHeader.scrollLeft > 4;
      scrollCue.hidden = !more;
    };

    appHeader.addEventListener('scroll', () => {
      appHeader.classList.add('is-scrolling');
      clearTimeout(scrollIdle);
      scrollIdle = setTimeout(() => appHeader.classList.remove('is-scrolling'), 320);
      updateScrollCue();
    }, { passive: true });
    window.addEventListener('resize', updateScrollCue);

    /* With a mouse the strip cannot be scrolled sideways by hand: its
     * scrollbar is hidden and a plain wheel turn scrolls up and down, where
     * it has nowhere to go. While controls are out of sight, a vertical turn
     * over the strip moves it sideways instead. A list inside the strip that
     * scrolls up and down itself (the search results) keeps the wheel. */
    const LINE_PX = 16;
    appHeader.addEventListener('wheel', (ev) => {
      if (ev.ctrlKey || ev.deltaY === 0 || Math.abs(ev.deltaX) >= Math.abs(ev.deltaY)) return;
      const room = appHeader.scrollWidth - appHeader.clientWidth;
      if (room <= 1) return;
      for (let el = ev.target; el && el !== appHeader; el = el.parentElement) {
        if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return;
      }
      const scale = ev.deltaMode === 1 ? LINE_PX : (ev.deltaMode === 2 ? appHeader.clientWidth : 1);
      const next = Math.max(0, Math.min(room, appHeader.scrollLeft + ev.deltaY * scale));
      if (Math.abs(next - appHeader.scrollLeft) < 0.5) return;
      ev.preventDefault();
      appHeader.scrollLeft = next;
    }, { passive: false });
    // Initial pass, plus one after async control mounts settle the layout.
    updateScrollCue();
    setTimeout(updateScrollCue, 400);
  }

  // The Score-mode panel names the sliders in play; it asks the same defaults the filter does.
  mountLegend(document.getElementById('legend'), { state, getThresholdDefaults: thresholdDefaultsFor });

  // The active-filters chips. A threshold chip is decided against the
  // slider defaults of the unit in use, not against the dataset's own
  // minimum and maximum, so a setup nobody touched shows no chip.
  mountActiveFilters(document.getElementById('active-filters'), {
    state,
    ingredients,
    ranges,
    getRawMeal,
    defaultThresholdsMap,
    defaultThresholdsMapServing,
  });

  /* Mobile bottom-corner accordion: the three floating corner panels —
   * active filters (bottom-left), color guide / legend and axes (bottom-
   * right) — are too big to coexist expanded on a phone. Enforce "at most
   * one expanded at a time": opening one collapses the others. Desktop
   * has room for all three docked, so this only runs at the mobile
   * breakpoint. A reentrancy guard stops the cascade of state.set calls
   * from re-triggering each other. */
  (function wireCornerAccordion() {
    // Priority order also decides which panel stays open when several are
    // open at first paint (enforceOnMobile keeps the first match): favor
    // the color guide, then axes, then the (often-empty) active filters.
    const CORNER_OPEN_KEYS = ['legendOpen', 'axisControlsOpen', 'activeFiltersOpen'];
    const mq = matchMedia(NARROW_SCREEN);
    const isOpenVal = (v) => v !== false; // these default-open slices use !== false
    let guard = false;
    /* The panels this accordion closed and the user has not touched since.
     * A window narrowed into the phone range and widened again (a laptop
     * window snapped to half the screen and back) gets them open again:
     * nothing the user did closed them. */
    const closedForRoom = new Set();

    function collapseOthers(openedKey) {
      if (guard) return;
      guard = true;
      const patch = {};
      for (const k of CORNER_OPEN_KEYS) {
        if (k !== openedKey && isOpenVal(state.get(k))) patch[k] = false;
      }
      if (Object.keys(patch).length) state.set(patch);
      for (const k of Object.keys(patch)) closedForRoom.add(k);
      guard = false;
    }

    for (const key of CORNER_OPEN_KEYS) {
      state.subscribe(s => s[key], (val) => {
        if (!guard) closedForRoom.delete(key);
        if (!mq.matches) return;
        if (!isOpenVal(val)) return; // only react to a panel OPENING
        collapseOthers(key);
      });
    }

    function reopenOnWide() {
      if (mq.matches || closedForRoom.size === 0) return;
      const patch = {};
      for (const k of closedForRoom) patch[k] = true;
      closedForRoom.clear();
      guard = true;
      state.set(patch);
      guard = false;
    }
    mq.addEventListener('change', reopenOnWide);

    /* Enforce the invariant at first paint (and whenever we cross into the
     * mobile breakpoint): if several corner panels are open at once, keep
     * the first open one in priority order and collapse the rest so the
     * canvas isn't buried under stacked panels. */
    function enforceOnMobile() {
      if (!mq.matches) return;
      const firstOpen = CORNER_OPEN_KEYS.find(k => isOpenVal(state.get(k)));
      if (firstOpen) collapseOthers(firstOpen);
    }
    enforceOnMobile();
    mq.addEventListener('change', enforceOnMobile);
  })();

  // Header search over the plotted dataset.
  const searchSlot = document.getElementById('search-slot');
  if (searchSlot) {
    mountSearch(searchSlot, {
      state,
      getCurrentIngredients: () => currentDataset,
      // So a meal can be found by an ingredient it uses ("bagel").
      getIngredientName: (id) => (ingredientById.get(id) || {}).name || '',
      // And by any other name of that ingredient ("courgette" finds the zucchini dishes).
      getIngredientAliases: (id) => listOf((ingredientById.get(id) || {}).aliases),
      /* One Set per search, not a test per row. Search leaves out what a
       * dietary restriction hides and nothing else, at every level: the user
       * can look up a food that the thresholds or a category filter have
       * taken off the map, but not one they must not eat. */
      getHiddenIds: restrictionHiddenIds,
    });
  }

  /* One unit switch for the whole app, in the header where both the 3D view
   * and the table can reach it: every surface reads state.nutrientUnit. */
  mountUnitToggle(document.getElementById('unit-toggle-slot'), { state });

  /* A page cached from before this slot existed has none for a few minutes
   * after an update; mountKetoView does nothing when handed null. */
  mountKetoView(document.getElementById('keto-view-slot'), { state, ranges });

  // The selected dot pulses; the scene draws that, this only tells it
  // which dot.
  function applySelectionToPoints() {
    if (pointsHandle && pointsHandle.setSelectedId) {
      pointsHandle.setSelectedId(state.get('selectedIngredientId'));
    }
  }
  applySelectionToPoints();
  state.subscribe(s => s.selectedIngredientId, applySelectionToPoints);

  // The dot of the search result under the pointer pulses too, alongside
  // the selection.
  function applyPreviewToPoints() {
    if (pointsHandle && pointsHandle.setPreviewId) {
      pointsHandle.setPreviewId(state.get('previewIngredientId'));
    }
  }
  applyPreviewToPoints();
  state.subscribe(s => s.previewIngredientId, applyPreviewToPoints);

  // The optional fourth axis: a nutrient shown as dot size.
  function applySizeAxisToPoints() {
    if (pointsHandle && pointsHandle.setSizeAxis) {
      pointsHandle.setSizeAxis(state.get('sizeAxis'));
    }
  }
  applySizeAxisToPoints();
  state.subscribe(s => s.sizeAxis, applySizeAxisToPoints);

  /* The unit moves the dots: per serving, each item is placed by its
   * values times its own serving size. The meal rings take the same unit so
   * they stay on the dots they connect. */
  function applyNutrientUnitToScene() {
    const unit = state.get('nutrientUnit') || '100g';
    if (pointsHandle && pointsHandle.setNutrientUnit) {
      pointsHandle.setNutrientUnit(unit);
    }
    if (mealsHandle && mealsHandle.setNutrientUnit) {
      mealsHandle.setNutrientUnit(unit);
      // Force a redraw of the centroid rings with the new per-ingredient
      // positions.
      refreshMeals();
    }
  }
  applyNutrientUnitToScene();
  state.subscribe(s => s.nutrientUnit, applyNutrientUnitToScene);

  /* The axes of each unit are kept in a slot of their own (axes100g,
   * axesServing) and state.axes is the one in use. A change to state.axes,
   * from the picker, a drag or the Axes panel, is copied into the slot of
   * the unit in use; a change of unit brings the other slot's list into
   * state.axes. Whoever changes both must change the unit first: an axes
   * list set in the same step would be filed under the unit being left. */
  let axesMirrorUnit = state.get('nutrientUnit') || '100g';
  state.subscribe(s => s.axes, (axes) => {
    if (!axes) return;
    const slotKey = axesMirrorUnit === 'serving' ? 'axesServing' : 'axes100g';
    if (state.get(slotKey) !== axes) {
      state.set({ [slotKey]: axes });
    }
  });
  state.subscribe(s => s.nutrientUnit, (unit) => {
    axesMirrorUnit = unit || '100g';
    const incoming = axesMirrorUnit === 'serving'
      ? state.get('axesServing')
      : state.get('axes100g');
    if (incoming && incoming !== state.get('axes')) {
      state.set({ axes: incoming });
    }
  });

  // The theme lives on <html data-theme>. The scene's colours are read
  // from the style sheet, so on a change the background is read again and
  // the axes are rebuilt with the new tick and label colours.
  mountThemeToggle(document.getElementById('theme-toggle-slot'), { state });

  state.subscribe(s => s.theme, () => {
    scn.scene.background = readCssColor('--color-bg', '#0e1014');
    replaceAxes(state.get('axes'));
    // Pulse glow's blending mode + halo color depend on theme — additive
    // disappears against a white background, so we switch to normal
    // blending and dial the white-mix down in light mode.
    if (pointsHandle && pointsHandle.refreshTheme) pointsHandle.refreshTheme();
  });

  mountShortcuts({
    state,
    onSnap: snapToAxis,
  });

  // On a desktop the side panels can be dragged wider or narrower; the
  // width is not saved.
  attachRailResize();

  // From attachAutoSave on, every change to a saved state key is written
  // to storage (the user's meals and day plan at once, settings after a
  // short pause).
  /* An imported file is read like the saved settings at boot: a threshold
   * side resting at a default of the day it was written is moved to today's.
   * `applied` is the list of keys the import set; every export of this
   * version holds ketoView, so a file without it is from the version before. */
  function rebaseImportedThresholds(applied) {
    const keys = Array.isArray(applied) ? applied : [];
    const fromPreviousVersion = !keys.includes('ketoView');
    const patch = {};
    for (const [slotKey, unit] of [['thresholds', '100g'], ['thresholdsServing', 'serving']]) {
      if (!keys.includes(slotKey)) continue;
      const current = state.get(slotKey);
      const next = rebaseSavedThresholds(current, unit, { fromPreviousVersion });
      if (JSON.stringify(next) !== JSON.stringify(current)) patch[slotKey] = next;
    }
    if (Object.keys(patch).length > 0) state.set(patch);
  }
  mountConfigMenu(document.getElementById('config-menu-slot'), {
    state,
    onImported: rebaseImportedThresholds,
  });
  attachAutoSave(state, { unsavedKeys: rewrittenAtBoot });

  // The guided tour: starts by itself on a first visit and again from the
  // ⋯ menu. It points at things inside the 3D scene (the axis names) by
  // projecting them to the screen each frame, so it is handed getters: the
  // camera and the axes are replaced while it runs.
  mountTutorial({
    state,
    getCamera: () => scn.getActiveCamera(),
    getCanvas: () => scn.renderer.domElement,
    getAxisNameSprites: () => axesHandle && axesHandle.axisNameSprites,
    // The guided flows start each demo from a clean scene, and the
    // held-ingredient flow needs every id to start from an empty selection.
    getAllIngredientIds: () => ingredients.map(f => f.id),
    resetScene,
  });

  /* What the guided tour clears before a demo: leftover filters, Score mode,
   * hidden Color-guide rows, the selection and a remix in progress. */
  function resetScene() {
    state.set({
      ingredientFilter: { excludedIds: [] },
      /* The slider defaults, not the dataset's own minimum and maximum: the
       * two differ for five nutrients (calories 902 against 1000), and each
       * difference showed up afterwards as a filter the user never set. */
      thresholds: copyThresholds(defaultThresholdsMap),
      thresholdsServing: copyThresholds(defaultThresholdsMapServing),
      thresholdMode: 'filter',
      legendHidden: { rgb: [], food_group: [] },
      tagFilter: [],
      selectedIngredientId: null,
      mealDraft: null,
    });
  }

  /* OK closes the "nothing matches" dialog and changes no filter. The
   * active-filters panel keeps its warning up for as long as the view stays
   * empty. */
  const emptyOkBtn = document.querySelector('#empty-filter .empty-filter-ok');
  if (emptyOkBtn) {
    emptyOkBtn.addEventListener('click', () => {
      emptyOverlayAcknowledged = true;
      const overlay = document.getElementById('empty-filter');
      if (overlay) overlay.hidden = true;
    });
  }

  /* In orthographic mode, looking straight down an axis collapses it to a
   * point, and its name and tick labels pile up on that point. They are
   * faded out by how closely the view direction lines up with the axis. The
   * band is narrow so that a label only goes when its axis really is
   * end-on and returns with the slightest turn. */
  const FADE_EDGE_LOW  = Math.cos(5 * Math.PI / 180);  // ~5° off-axis → start fading
  const FADE_EDGE_HIGH = Math.cos(1 * Math.PI / 180);  // ~1° off-axis → fully faded
  const AXIS_DIRS_WORLD = [
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, 1),
  ];
  const _viewDir = new THREE.Vector3();
  function setAxisGroupOpacity(axisIndex, opacity) {
    /* A label that has faded out must not take clicks either. Hiding the
     * sprite does that: picking skips objects that are not visible. The
     * Axes panel greys the row of the axis reported as hidden. */
    const visible = opacity > 0.005;
    const nameSprite = axesHandle.axisNameSprites[axisIndex];
    if (nameSprite) {
      nameSprite.material.opacity = opacity;
      nameSprite.visible = visible;
    }
    const ticks = axesHandle.tickLabelSprites && axesHandle.tickLabelSprites[axisIndex];
    if (ticks) for (const s of ticks) {
      s.material.opacity = opacity;
      s.visible = visible;
    }
  }

  let _lastHiddenAxisIndex = null;
  function publishHiddenAxisIndex(idx) {
    if (idx === _lastHiddenAxisIndex) return;
    _lastHiddenAxisIndex = idx;
    state.set({ hiddenAxisIndex: idx });
  }

  /* Per-frame cache: in perspective mode the opacity is always 1, and
   * in orthographic mode the dot products only change when the camera
   * moves. Skip the per-sprite material writes when neither input has
   * changed since the last frame (_lastAxisLabelMode is declared beside
   * axesHandle). */
  const _lastAxisLabelCamPos = new THREE.Vector3();
  const _lastAxisLabelCamQuat = new THREE.Quaternion();
  function updateAxisLabelOpacity() {
    const sprites = axesHandle && axesHandle.axisNameSprites;
    if (!sprites || sprites.length !== 3) return;
    /* Perspective views always carry some depth cue — the label
     * isn't visually trapped at the origin the way orthographic
     * snap views trap it — so the fade only fires in orthographic. */
    const orthoMode = state.get('cameraMode') === 'orthographic';
    if (!orthoMode) {
      if (_lastAxisLabelMode === 'perspective') return; // unchanged since last frame
      for (let i = 0; i < 3; i++) setAxisGroupOpacity(i, 1);
      publishHiddenAxisIndex(null);
      _lastAxisLabelMode = 'perspective';
      return;
    }
    const cam = scn.getActiveCamera();
    if (_lastAxisLabelMode === 'orthographic'
        && _lastAxisLabelCamPos.equals(cam.position)
        && _lastAxisLabelCamQuat.equals(cam.quaternion)) {
      return; // camera hasn't moved since last computation
    }
    _lastAxisLabelCamPos.copy(cam.position);
    _lastAxisLabelCamQuat.copy(cam.quaternion);
    _lastAxisLabelMode = 'orthographic';

    _viewDir.copy(scn.target).sub(cam.position).normalize();
    let hidden = null;
    for (let i = 0; i < 3; i++) {
      const d = Math.abs(_viewDir.dot(AXIS_DIRS_WORLD[i]));
      let opacity;
      if (d <= FADE_EDGE_LOW) {
        opacity = 1;
      } else if (d >= FADE_EDGE_HIGH) {
        opacity = 0;
      } else {
        const t = (d - FADE_EDGE_LOW) / (FADE_EDGE_HIGH - FADE_EDGE_LOW);
        const smooth = t * t * (3 - 2 * t); // smoothstep for the fade curve
        opacity = 1 - smooth;
      }
      setAxisGroupOpacity(i, opacity);
      if (opacity <= 0.005) hidden = i;
    }
    publishHiddenAxisIndex(hidden);
  }

  /* Drawing is the costly part of a frame: without a graphics card it keeps
   * many processor cores busy, and with one it keeps the chip awake on a
   * laptop. So the scene is drawn at the full frame rate only while
   * something can be changing it (the camera moving or settling, the dots
   * animating, a touch, a key, a resize or a state change in the last
   * second), and at rest at most twice a second. That slow tick is a safety
   * net: a change that reaches the scene some other way still shows within
   * half a second. The per-frame updates keep running every frame, so the
   * camera, the dots and the label fade are always current for picking and
   * for projectItem. */
  const ACTIVITY_WINDOW_MS = 1000;
  const IDLE_REDRAW_MS = 500;
  let lastActivityAt = -Infinity;
  let lastDrawAt = -Infinity;
  const markActivity = () => { lastActivityAt = performance.now(); };
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'keydown', 'keyup',
    'touchstart', 'touchmove', 'touchend', 'resize']) {
    // Capture, so a control that stops the event still counts as a touch.
    window.addEventListener(type, markActivity, { capture: true, passive: true });
  }
  /* A selector that never returns the same value is called once per
   * state.set, which makes this a listener for every change of state. */
  state.subscribe(() => ({}), markActivity);

  const _drawnCamPos = new THREE.Vector3();
  const _drawnCamQuat = new THREE.Quaternion();
  let _drawnCam = null;
  let _drawnCamZoom = NaN;
  function cameraMovedSinceLastFrame(cam) {
    const moved = cam !== _drawnCam
      || cam.zoom !== _drawnCamZoom
      || !_drawnCamPos.equals(cam.position)
      || !_drawnCamQuat.equals(cam.quaternion);
    if (moved) {
      _drawnCam = cam;
      _drawnCamZoom = cam.zoom;
      _drawnCamPos.copy(cam.position);
      _drawnCamQuat.copy(cam.quaternion);
    }
    return moved;
  }

  function animate(now) {
    requestAnimationFrame(animate);
    controls.update();
    // A points module that does not say whether it is animating is taken to be.
    const dotsAnimating = pointsHandle.update(now) !== false;
    updateAxisLabelOpacity();
    const cam = scn.getActiveCamera();
    const cameraMoved = cameraMovedSinceLastFrame(cam);
    if (cameraMoved || dotsAnimating
        || now - lastActivityAt < ACTIVITY_WINDOW_MS
        || now - lastDrawAt >= IDLE_REDRAW_MS) {
      scn.renderer.render(scn.scene, cam);
      lastDrawAt = now;
    }
  }
  // A scene that is never drawn needs no frames.
  if (!sceneUnavailable) requestAnimationFrame(animate);

  /* Where a plotted item's dot is on screen, in the page's client pixels:
   * { x, y, drawn }, or null when the id is not plotted or the camera cannot
   * show that point. `drawn` is false while the filters hide the dot. */
  function projectItem(id) {
    const index = pointsHandle.getIndexById(id);
    const position = index >= 0 ? pointsHandle.getInstancePosition(index) : null;
    if (!position) return null;
    const camera = scn.getActiveCamera();
    // OrbitControls leaves the matrices half-updated between a camera move
    // and the next frame.
    camera.updateMatrixWorld();
    const point = { x: 0, y: 0 };
    const project = clientProjector(camera, scn.renderer.domElement);
    if (!project(position.x, position.y, position.z, point)) return null;
    return { x: point.x, y: point.y, drawn: pointsHandle.isInstanceVisible(index) };
  }

  /* Handles for the automated tests under tests/e2e (and for poking at the
   * app from the console). Not used by the app itself. */
  window.__foodMap = {
    state,
    getDataset: () => currentDataset,
    getIngredients: () => ingredients,
    getHiddenIds: computeHiddenIds,
    getMealAggregate,
    getSourceCounts,
    // The shipped meal records in memory, of every source, as loaded.
    getMealRecords: () => shippedMeals,
    resetScene,
    scene: scn.scene,
    renderer: scn.renderer,
    controls,
    get camera() { return scn.getActiveCamera(); },
    get axes() { return axesHandle; },
    points: () => pointsHandle,
    projectItem,
    snapToAxis,
    // What the settings menu calls after an import (see rebaseImportedThresholds).
    rebaseImportedThresholds,
    // Null, or the error that kept the 3D view from being drawn.
    sceneUnavailable,
  };

  // eslint-disable-next-line no-console
  console.log('[ingredient-map] ready');
}

/* What the place of the 3D view says when the browser cannot draw it.
 * Written as text, so nothing in the message can become markup. */
function showSceneUnavailable(container, err) {
  const notice = document.createElement('div');
  notice.className = 'scene-unavailable';
  notice.setAttribute('role', 'status');
  const what = document.createElement('p');
  what.textContent = String((err && err.message) || err);
  const rest = document.createElement('p');
  rest.textContent = 'The table, the filters, the meal builder and the day plan still work.';
  notice.append(what, rest);
  container.appendChild(notice);
}

/* The same, where it is read. Without a scene the view is the table, and the
 * place of the 3D view is hidden along with it; this line sits between the
 * table's toolbar and its rows. */
function showSceneUnavailableLine(tableHost, err) {
  const rows = tableHost && tableHost.querySelector('.table-scroll');
  if (!rows) return;
  const line = document.createElement('p');
  line.className = 'scene-unavailable-line';
  line.setAttribute('role', 'status');
  line.textContent = `${String((err && err.message) || err)} The table, the filters, the meal builder and the day plan still work.`;
  rows.before(line);
}

// --- Boot orchestration and error routing ---
//
// The overlay (#boot-overlay) starts visible and goes away once boot() has
// finished. An error before that leaves nothing to use, so it takes the
// overlay over, with ways out (showBootError). Once the app is up an error
// must not take the working app away: it becomes a small notice that can be
// dismissed (showRuntimeNotice).

let appIsUp = false;

function showError(err) {
  if (appIsUp) showRuntimeNotice(err);
  else showBootError(err);
}

async function runBoot() {
  wireBootResetButton();
  try {
    await boot();
    /* One synchronous step: the load watchdog in index.html and the error
     * module agree on "the app is up" only because nothing can run between
     * these lines. */
    hideBootOverlay();
    markBooted();
    appIsUp = true;
  } catch (err) {
    console.error('[ingredient-map] boot failed', err);
    showBootError(err);
  }
}

window.addEventListener('error', (ev) => {
  showError(ev.error || new Error(ev.message || 'unknown error'));
});
window.addEventListener('unhandledrejection', (ev) => {
  showError(ev.reason || new Error('unhandled promise rejection'));
});

/* A state subscriber that throws is caught by the state module, one
 * subscriber at a time, and handed to this reporter. The browser's
 * reportError() logs it like any uncaught exception and raises the window
 * "error" event handled above, which is also where the automated tests look
 * for errors. Where that function does not exist the error is shown directly. */
if (typeof stateModule.setErrorReporter === 'function') {
  stateModule.setErrorReporter((err) => {
    if (typeof window.reportError === 'function') window.reportError(err);
    else showError(err);
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', runBoot, { once: true });
} else {
  runBoot();
}
