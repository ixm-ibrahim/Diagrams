/* Active filters chip rail.
 *
 * Corner-anchored panel that summarizes everything currently shaping the
 * view. Each entry renders as a removable chip with an inline × that
 * clears it. "Clear all" removes every chip at once, so anything that gets
 * a chip here must also go away there, with one exception: the dietary
 * restrictions (Halal, Kosher, the allergies, a diet chosen under
 * Restrictions) are safety settings, not view filters. Their chips show
 * that they are on and can be removed one at a time, but "Clear all"
 * leaves them, and its hover text says so: a button pressed to drop a tag
 * must not quietly put pork or peanuts back on the map.
 *
 * The Keto view and its keto rule are one thing to the user. Removing that
 * rule, by its chip or by "Clear all", leaves the view as well, and the way
 * back from the view does not bring back a rule "Clear all" removed.
 *
 * On a phone the box covers part of the map, so with nothing in it the box
 * starts collapsed to its pill.
 *
 * State covered:
 *   - state.thresholdMode === 'score'       → "Mode: Score"
 *   - state.ruleFilters[]                   → "Keto", "Low-carb"
 *   - state.ketoSettings.perMealNetCarbs    → "Keto meal ≤ 15 g net carbs" (not the default, and a keto filter is on)
 *   - state.restrictions[]                  → "Vegan", "Caffeine-free", …
 *   - state.tagFilter[]                     → "high-protein", "fermented"
 *   - state.thresholds / thresholdsServing  → "Calories ≤ 500 kcal", "Protein ≥ 20g /serv" (a handle inside its default)
 *   - state.mealComposition.added/removed   → "+ Olive oil", "− Whole grains"
 *   - state.categoryFilter / foodGroupFilter→ "category in (2)", "food group not (1)"
 *   - state.dietFilter / cuisineFilter      → "diet: Keto", "cuisine: 3 selected"
 *   - state.mealSources (when != defaults)  → "source on: Corpus patterns (estimates)"
 *   - state.legendHidden                    → "color guide hidden (1)"
 *   - state.ingredientFilter.excludedIds    → "ingredients: 132/1362"
 *   - state.mealDraft                       → "draft: <meal name>"
 *
 * The panel is always mounted: with no chips it says so rather than
 * disappearing, so the user can see where filters will show up. The header
 * button collapses it to a "Filters (n)" pill in the same corner.
 *
 * Threshold chips compare against the slider defaults, not the dataset
 * envelope: an untouched 0–1000 kcal slider must not read as "≤ 1000 kcal"
 * merely because the largest value in the data is 902. Only a handle pulled
 * inside its default counts. A window wider than the default is what an
 * untouched slider looks like once a large meal of the user's own has
 * stretched its track, so it gets no chip either.
 */

import { NUTRIENT_FIELDS, NUTRIENT_META, DIETS } from '../data/schema.js';
import { DIETARY_RESTRICTIONS } from '../core/restrictions.js';
import { scoredNutrients } from '../core/scoring.js';
import { KETO_DEFAULTS, RULE_FILTERS, resolveKetoSettings } from '../core/keto.js';
import { MEAL_SOURCE_DEFAULTS, MEAL_SOURCE_OPTIONS, resolveMealSources } from './meal-sources.js';
import { setKetoView, KETO_RULE_KEY } from './keto-view.js';
import { compositionCanAct } from './compose-meals.js';
import { escapeHtml, escapeAttr } from '../util/dom.js';

const RESTRICTION_BY_KEY = new Map(DIETARY_RESTRICTIONS.map(r => [r.key, r]));

// The app's one layout breakpoint (src/styles/layout.css).
const NARROW_SCREEN = '(max-width: 1150px)';

const CLEAR_ALL_TITLE = 'Clears every filter listed here except the dietary restrictions '
  + '(Halal, Kosher, allergies, a diet chosen under Restrictions). Those are safety settings: '
  + 'remove one with its own ×, or untick it under Dietary restrictions.';
const CLEAR_ALL_NOTE = 'Clear all keeps your dietary restrictions; remove one with its own ×.';
const CLEAR_ALL_IDLE_TITLE ='Only dietary restrictions are on. "Clear all" leaves those: '
  + 'remove one with its own ×, or untick it under Dietary restrictions.';

/* Chip text for a multi-select: the names while they fit a chip, a count
 * once they would be cut off. */
function namedSelection(prefix, names) {
  const joined = `${prefix}: ${names.join(', ')}`;
  return joined.length <= 30 ? joined : `${prefix}: ${names.length} selected`;
}

const listOfRules = (value) => (Array.isArray(value) ? value.filter(k => typeof k === 'string') : []);

function formatGramsShort(value) {
  return `${Math.round(value * 10) / 10} g`;
}

/* Saved keto overrides minus the per-meal limit. Only that key is dropped
 * so the other keto settings the user changed stay; with nothing left the
 * slot goes back to null, which reads as "all defaults". */
function withoutPerMealLimit(saved) {
  const rest = { ...(saved && typeof saved === 'object' ? saved : {}) };
  delete rest.perMealNetCarbs;
  return Object.keys(rest).length > 0 ? rest : null;
}

/* The window a cleared threshold goes back to: its default, except that a
 * side already wider than the default stays where it is. Wider means the
 * slider track was stretched to hold a large user meal and the handle is
 * resting at its end; pulling it back to the default would move a slider
 * nobody touched and leave it looking like a limit. */
function clearedWindow(current, byDefault) {
  if (!current || !Number.isFinite(current.min) || !Number.isFinite(current.max)) {
    return { min: byDefault.min, max: byDefault.max };
  }
  return { min: Math.min(current.min, byDefault.min), max: Math.max(current.max, byDefault.max) };
}

export function mountActiveFilters(root, {
  state,
  ingredients,
  ranges,
  getRawMeal = () => null,
  // { nutrient: { min, max } } as the sliders start out per 100 g. Chips
  // compare against this map so an untouched threshold shows no chip.
  // Falls back to `ranges` (the dataset envelope) when not provided.
  defaultThresholdsMap = null,
  // The same for per-serving mode, whose defaults differ (calories top out
  // at 2000 instead of 1000). Comparing a per-serving slot against the
  // per-100 g defaults would show chips for sliders nobody moved.
  defaultThresholdsMapServing = null,
}) {
  if (!root) return;

  // The markup ships with `hidden` so nothing flashes before mount.
  root.removeAttribute('hidden');

  const knownIngredientIds = new Set(Array.isArray(ingredients) ? ingredients.map(f => f.id) : []);

  /* Where every slider rests before anyone moves it, for one unit:
   * { nutrient: { min, max } }. A nutrient the per-serving map does not hold
   * falls back to the per-100 g one, and with no map at all to the dataset
   * envelope. */
  function defaultsFor(unit) {
    const out = {};
    for (const n of NUTRIENT_FIELDS) {
      const d = (unit === 'serving' && defaultThresholdsMapServing && defaultThresholdsMapServing[n])
        || (defaultThresholdsMap && defaultThresholdsMap[n])
        || (ranges && ranges[n]);
      if (d) out[n] = d;
    }
    return out;
  }

  function buildChips() {
    const chips = [];

    /* Score mode recolours every dot and is easy to forget once it is on,
     * so it gets the first chip; its × switches back to Filter mode. */
    const mode = state.get('thresholdMode') || 'filter';
    if (mode === 'score') {
      chips.push({
        kind: 'threshold-mode',
        value: 'score',
        label: 'Mode: Score',
        clear: () => state.set({ thresholdMode: 'filter' }),
      });
    }

    // Rule filters (Keto, Low-carb). The hover text spells the rule out
    // with the numbers in force, since the name alone hides them.
    const ketoSettings = resolveKetoSettings(state.get('ketoSettings'));
    const ruleFilters = state.get('ruleFilters');
    let ketoRuleActive = false;
    for (const key of Array.isArray(ruleFilters) ? ruleFilters : []) {
      const rule = RULE_FILTERS[key];
      if (!rule) continue;
      ketoRuleActive = true;
      chips.push({
        kind: 'rule',
        value: key,
        label: rule.label,
        title: typeof rule.describe === 'function' ? rule.describe(ketoSettings) : rule.label,
        clear: () => {
          const current = state.get('ruleFilters');
          state.set({ ruleFilters: (Array.isArray(current) ? current : []).filter(k => k !== key) });
          // The Keto view without its keto rule would be a lit button over every item.
          if (key === KETO_RULE_KEY && state.get('ketoView') === true) {
            leaveKetoView(listOfRules(state.get('ruleFilters')));
          }
        },
      });
    }

    /* A keto meal limit moved off its default changes what the keto filters
     * let through, so it gets a chip while one of them is on (a rule filter,
     * or Keto in the Diet filter). On its own the limit is a setting, not a
     * filter: with nothing keto-based active it shapes nothing in view, and
     * a chip would claim otherwise. "Clear all" therefore leaves the number
     * alone; only this chip's × puts it back to the default. */
    const dietIncluded = (state.get('dietFilter') || {}).included;
    const ketoDietActive = Array.isArray(dietIncluded) && dietIncluded.includes('keto');
    if ((ketoRuleActive || ketoDietActive)
        && Math.abs(ketoSettings.perMealNetCarbs - KETO_DEFAULTS.perMealNetCarbs) > 1e-9) {
      chips.push({
        kind: 'keto-limit',
        value: 'perMealNetCarbs',
        label: `Keto meal ≤ ${formatGramsShort(ketoSettings.perMealNetCarbs)} net carbs`,
        title: `A meal counts as keto at or under ${formatGramsShort(ketoSettings.perMealNetCarbs)} net carbs per serving. `
          + `Removing this chip restores the default of ${formatGramsShort(KETO_DEFAULTS.perMealNetCarbs)}.`,
        clear: () => state.set({ ketoSettings: withoutPerMealLimit(state.get('ketoSettings')) }),
      });
    }

    // Restrictions. The hover text is the restriction's own note, so what
    // it does and does not check is one hover away wherever it is active.
    const restrictions = state.get('restrictions') || [];
    for (const key of restrictions) {
      const def = RESTRICTION_BY_KEY.get(key);
      chips.push({
        kind: 'restriction',
        value: key,
        label: def ? def.label : key,
        title: def && typeof def.note === 'string' && def.note.trim() ? def.note.trim() : undefined,
        clear: () => state.set({
          restrictions: (state.get('restrictions') || []).filter(r => r !== key),
        }),
      });
    }

    // Tag filter
    const tagFilter = state.get('tagFilter') || [];
    for (const tag of tagFilter) {
      chips.push({
        kind: 'tag',
        value: tag,
        label: tag,
        clear: () => state.set({
          tagFilter: (state.get('tagFilter') || []).filter(t => t !== tag),
        }),
      });
    }

    // Thresholds: one chip per nutrient with a handle pulled inside its
    // default. Which handles count is asked of scoredNutrients, the reading
    // Score mode ranks by, so a slider with no chip takes no part in the
    // score either; the chip names the moved handle only. Each unit has
    // its own threshold set; the chips read the set in force and clear()
    // writes back to that same set, so removing a chip never resets the
    // other unit's sliders.
    const unit       = state.get('nutrientUnit') || '100g';
    const slotKey    = unit === 'serving' ? 'thresholdsServing' : 'thresholds';
    const unitSuffix = unit === 'serving' ? ' /serv' : '';
    const defaults   = defaultsFor(unit);
    for (const moved of scoredNutrients(state.get(slotKey), defaults)) {
      const n = moved.nutrient;
      const meta = NUTRIENT_META[n];
      let label;
      if (moved.mode === 'target') {
        label = `${meta.label}: ${meta.format(moved.min)}–${meta.format(moved.max)}${unitSuffix}`;
      } else if (moved.mode === 'lower') {
        label = `${meta.label} ≤ ${meta.format(moved.max)}${unitSuffix}`;
      } else {
        label = `${meta.label} ≥ ${meta.format(moved.min)}${unitSuffix}`;
      }
      chips.push({
        kind: 'threshold',
        value: n,
        label,
        clear: () => {
          const next = { ...(state.get(slotKey) || {}) };
          next[n] = clearedWindow(next[n], defaults[n]);
          state.set({ [slotKey]: next });
        },
      });
    }

    /* "Modify all meals" overlay: one chip per added or removed category,
     * only while it acts (corpus patterns at Meals level). Elsewhere a chip
     * would claim a change that nothing on screen shows. */
    const composition = compositionCanAct(state)
      ? state.get('mealComposition') || { added: [], removed: [] }
      : { added: [], removed: [] };
    const added   = Array.isArray(composition.added)   ? composition.added   : [];
    const removed = Array.isArray(composition.removed) ? composition.removed : [];
    for (const cat of added) {
      chips.push({
        kind: 'composition-add',
        value: cat,
        label: `+ ${cat}`,
        clear: () => {
          const c = state.get('mealComposition') || { added: [], removed: [] };
          state.set({
            mealComposition: {
              added:   (c.added   || []).filter(x => x !== cat),
              removed: (c.removed || []).slice(),
            },
          });
        },
      });
    }
    for (const cat of removed) {
      chips.push({
        kind: 'composition-remove',
        value: cat,
        label: `− ${cat}`,
        clear: () => {
          const c = state.get('mealComposition') || { added: [], removed: [] };
          state.set({
            mealComposition: {
              added:   (c.added   || []).slice(),
              removed: (c.removed || []).filter(x => x !== cat),
            },
          });
        },
      });
    }

    // Category filter: one chip for the "+" side and one for the "−" side,
    // each with its count; the × empties that side.
    const cf = state.get('categoryFilter') || {};
    const cfIncluded = Array.isArray(cf.included) ? cf.included : [];
    const cfExcluded = Array.isArray(cf.excluded) ? cf.excluded : [];
    if (cfIncluded.length > 0) {
      chips.push({
        kind: 'category-included',
        value: 'included',
        label: `category in (${cfIncluded.length})`,
        clear: () => {
          const cur = state.get('categoryFilter') || {};
          state.set({ categoryFilter: { ...cur, included: [] } });
        },
      });
    }
    if (cfExcluded.length > 0) {
      chips.push({
        kind: 'category-excluded',
        value: 'excluded',
        label: `category not (${cfExcluded.length})`,
        clear: () => {
          const cur = state.get('categoryFilter') || {};
          state.set({ categoryFilter: { ...cur, excluded: [] } });
        },
      });
    }

    // Food-group filter: same two chips as the category filter.
    const gf = state.get('foodGroupFilter') || {};
    const gfIncluded = Array.isArray(gf.included) ? gf.included : [];
    const gfExcluded = Array.isArray(gf.excluded) ? gf.excluded : [];
    if (gfIncluded.length > 0) {
      chips.push({
        kind: 'food-group-included',
        value: 'included',
        label: `food group in (${gfIncluded.length})`,
        clear: () => {
          const cur = state.get('foodGroupFilter') || {};
          state.set({ foodGroupFilter: { ...cur, included: [] } });
        },
      });
    }
    if (gfExcluded.length > 0) {
      chips.push({
        kind: 'food-group-excluded',
        value: 'excluded',
        label: `food group not (${gfExcluded.length})`,
        clear: () => {
          const cur = state.get('foodGroupFilter') || {};
          state.set({ foodGroupFilter: { ...cur, excluded: [] } });
        },
      });
    }

    // Diet and cuisine (Meals view). Named, so the chip says which diet is
    // on without opening the section.
    const df = state.get('dietFilter') || {};
    const dfInc = Array.isArray(df.included) ? df.included : [];
    if (dfInc.length > 0) {
      const names = dfInc.map(k => (DIETS[k] && DIETS[k].label) || k);
      chips.push({
        kind: 'diet-included',
        value: 'diet',
        label: namedSelection('diet', names),
        title: `Diet: ${names.join(', ')} (Meals view)`,
        clear: () => state.set({ dietFilter: { included: [] } }),
      });
    }
    const cuf = state.get('cuisineFilter') || {};
    const cufInc = Array.isArray(cuf.included) ? cuf.included : [];
    if (cufInc.length > 0) {
      chips.push({
        kind: 'cuisine-included',
        value: 'cuisine',
        label: namedSelection('cuisine', cufInc),
        title: `Cuisine: ${cufInc.join(', ')} (Meals view)`,
        clear: () => state.set({ cuisineFilter: { included: [] } }),
      });
    }

    // Meal sources: one chip per source that is not at its default.
    const sources = resolveMealSources(state.get('mealSources'));
    for (const option of MEAL_SOURCE_OPTIONS) {
      if (sources[option.key] === MEAL_SOURCE_DEFAULTS[option.key]) continue;
      chips.push({
        kind: 'meal-source',
        value: option.key,
        label: `${sources[option.key] ? 'source on' : 'source off'}: ${option.label}`,
        title: `Meals view ${sources[option.key] ? 'also shows' : 'leaves out'} "${option.label}". `
          + 'Removing this chip puts the source back to its default.',
        clear: () => state.set({
          mealSources: {
            ...resolveMealSources(state.get('mealSources')),
            [option.key]: MEAL_SOURCE_DEFAULTS[option.key],
          },
        }),
      });
    }

    // Colour-guide rows unchecked for the colour scheme in use.
    const lh = state.get('legendHidden') || {};
    const scheme = state.get('colorScheme') || 'rgb';
    const lhArr = Array.isArray(lh[scheme]) ? lh[scheme] : [];
    if (lhArr.length > 0) {
      chips.push({
        kind: 'legend-hidden',
        value: scheme,
        label: `color guide hidden (${lhArr.length})`,
        clear: () => {
          const next = { ...lh };
          next[scheme] = [];
          state.set({ legendHidden: next });
        },
      });
    }

    // Ingredient tree: "ingredients: X/Y" once anything is unchecked. A saved
    // id of a food that has since left the data unchecks nothing, so it
    // does not count towards X; the chip still shows, so it can be cleared.
    const filter = state.get('ingredientFilter') || { excludedIds: [] };
    const excludedIds = Array.isArray(filter.excludedIds) ? filter.excludedIds : [];
    if (excludedIds.length > 0 && Array.isArray(ingredients)) {
      const total = ingredients.length;
      const unchecked = excludedIds.filter(id => knownIngredientIds.has(id)).length;
      const visible = Math.max(0, total - unchecked);
      chips.push({
        kind: 'ingredient-filter',
        value: 'tree',
        label: `ingredients: ${visible}/${total}`,
        clear: () => state.set({ ingredientFilter: { excludedIds: [] } }),
      });
    }

    // A Remix draft in progress, named after the meal being remixed.
    const draft = state.get('mealDraft');
    if (draft && draft.mealId) {
      const raw = getRawMeal && getRawMeal(draft.mealId);
      const mealName = raw && raw.name ? raw.name : draft.mealId;
      chips.push({
        kind: 'draft',
        value: draft.mealId,
        label: `draft: ${mealName}`,
        clear: () => state.set({ mealDraft: null }),
      });
    }

    return chips;
  }

  /* Switch the Keto view off. On the way out the view puts back the rule
   * filters that were on when it was entered; of those, only the ones in
   * `keptRules` come back, so a rule just removed (the keto rule itself, or
   * every rule under "Clear all") stays removed. */
  function leaveKetoView(keptRules) {
    const snapshot = state.get('ketoViewSnapshot');
    if (snapshot && typeof snapshot === 'object') {
      state.set({
        ketoViewSnapshot: {
          ...snapshot,
          ruleFilters: listOfRules(snapshot.ruleFilters).filter(k => keptRules.includes(k)),
        },
      });
    }
    setKetoView(state, false, { ranges });
  }

  function clearAll() {
    /* Leaving the Keto view comes first: it puts back the unit, the axes and
     * the weights the user had, which the patch below does not touch. */
    if (state.get('ketoView') === true) leaveKetoView([]);
    // One state.set for everything, so each listener runs once. Thresholds
    // go back to the slider defaults (when known), not the dataset
    // envelope, or the reset itself would read as a set of filters. Both
    // units are reset, each against its own defaults.
    const resetWindows = (slotKey, unit) => {
      const current = state.get(slotKey) || {};
      const defaults = defaultsFor(unit);
      const out = {};
      for (const n of Object.keys(defaults)) out[n] = clearedWindow(current[n], defaults[n]);
      return out;
    };
    const resetThresholds = resetWindows('thresholds', '100g');
    const resetThresholdsServing = resetWindows('thresholdsServing', 'serving');
    // state.restrictions is left as it is (see the comment at the top).
    const patch = {
      thresholdMode: 'filter',
      tagFilter: [],
      ingredientFilter: { excludedIds: [] },
      // The Combine and "other …" switches of every section go back to
      // their defaults too: left behind, they would change what the next
      // selection in that section means.
      ingredientFilterMatch: 'any',
      categoryFilterMatch: 'any',
      tagFilterMatch: 'any',
      dietCuisineFilterMatch: 'all',   // this section's default is AND
      foodGroupFilterMatch: 'any',
      ingredientFilterScope: 'any',
      categoryFilterScope:   'any',
      tagFilterScope:        'any',
      dietCuisineFilterScope:'any',
      foodGroupFilterScope:  'any',
      mealComposition: { added: [], removed: [] },
      mealDraft: null,
      thresholds: resetThresholds,
      thresholdsServing: resetThresholdsServing,
      categoryFilter: { included: [], excluded: [] },
      foodGroupFilter: { included: [], excluded: [] },
      dietFilter: { included: [] },
      cuisineFilter: { included: [] },
      // No control writes this slot any more, but a saved value from an
      // older version can still be in it; emptying it drops that too.
      mealFilters: {
        ingredientIds: [], ingredientIdsExcluded: [],
        categories: [],    categoriesExcluded: [],
        nutrients: {},
        foodGroupsExcluded: [],
      },
      legendHidden: { rgb: [], food_group: [] },
    };
    /* The newer slots are written only when they differ from their
     * defaults: writing a fresh but equal object would still notify their
     * subscribers, and the one behind mealSources reloads the meal list.
     * state.ketoSettings is not touched: it holds the user's own numbers,
     * and its chip goes away with the keto filters cleared here. */
    const ruleFilters = state.get('ruleFilters');
    if (Array.isArray(ruleFilters) && ruleFilters.length > 0) patch.ruleFilters = [];
    const sources = resolveMealSources(state.get('mealSources'));
    if (Object.keys(MEAL_SOURCE_DEFAULTS).some(k => sources[k] !== MEAL_SOURCE_DEFAULTS[k])) {
      patch.mealSources = { ...MEAL_SOURCE_DEFAULTS };
    }
    state.set(patch);
  }

  /* Building the chip list is cheap; replacing the markup and rewiring the
   * listeners is not. The slices subscribed below are broad (nutrientUnit,
   * colorScheme, …) and most of their changes leave the chips as they
   * were, so the inputs that affect the markup are fingerprinted and an
   * unchanged fingerprint skips the rebuild. */
  let _lastRenderFingerprint = null;
  function render() {
    const chips = buildChips();
    /* When the filters hide every item, the panel is forced open with a
     * warning (and the pill, if it shows, turns red): an empty view with
     * the explanation tucked away in a corner pill reads as a broken app. */
    const hideAll = state.get('filtersHideAll') === true;
    const open = hideAll ? true : (state.get('activeFiltersOpen') !== false);
    // Restriction chips are not cleared by "Clear all", so they do not enable it.
    const clearable = chips.filter(c => c.kind !== 'restriction').length;
    // A touch screen shows no hover text, so the exception is also written
    // out beside the button whenever a restriction chip is there to keep.
    const keepsRestrictions = clearable < chips.length;

    const fingerprint = `${open ? 1 : 0}|${hideAll ? 1 : 0}|${clearable}|` +
      chips.map(c => `${c.kind}:${c.value}:${c.label}:${c.title || ''}`).join('\x1f');
    if (fingerprint === _lastRenderFingerprint) return;
    _lastRenderFingerprint = fingerprint;

    if (!open) {
      root.classList.add('is-collapsed');
      root.classList.toggle('has-warning', hideAll);
      const label = `Filters${chips.length > 0 ? ` (${chips.length})` : ''}`;
      root.innerHTML = `
        <button class="active-filters-expand" type="button"
                aria-expanded="false" title="Show active filters">
          <span aria-hidden="true">▴</span>
          <span>${label}</span>
        </button>
      `;
      root.querySelector('.active-filters-expand').addEventListener('click', () => {
        state.set({ activeFiltersOpen: true });
      });
      return;
    }

    root.classList.remove('is-collapsed');
    root.classList.toggle('has-warning', hideAll);

    const warningHtml = hideAll
      ? `<p class="active-filters-warning" role="status">
           ⚠ Your filters hide every item in this view.
         </p>`
      : '';
    const bodyHtml = chips.length === 0
      ? `<p class="active-filters-empty muted">No active filters right now.</p>`
      : `<ul class="active-filters-list">${
          chips.map(c => `
            <li class="active-filter-chip"
                data-kind="${escapeAttr(c.kind)}"
                data-value="${escapeAttr(c.value)}">
              <span class="active-filter-chip-label"
                    title="${escapeAttr(c.title || c.label)}">${escapeHtml(c.label)}</span>
              <button class="active-filter-chip-x" type="button"
                      aria-label="Clear ${escapeAttr(c.label)}">×</button>
            </li>
          `).join('')
        }</ul>`;

    // For the same reason the collapse button is disabled while the
    // filters hide everything.
    const collapseDisabled = hideAll ? 'disabled' : '';
    const collapseTitle    = hideAll
      ? 'Cannot collapse while filters hide every item — clear or relax a filter first'
      : 'Collapse';
    root.innerHTML = `
      <header class="active-filters-header">
        <strong class="active-filters-title">
          Active filters
          ${chips.length > 0
            ? `<span class="muted">(${chips.length})</span>`
            : ''}
        </strong>
        <button class="active-filters-collapse" type="button"
                aria-expanded="true"
                aria-label="${collapseTitle}" title="${collapseTitle}"
                ${collapseDisabled}>▾</button>
      </header>
      ${warningHtml}
      ${bodyHtml}
      <button class="active-filters-clear btn-link" type="button"
              title="${escapeAttr(clearable === 0 && chips.length > 0 ? CLEAR_ALL_IDLE_TITLE : CLEAR_ALL_TITLE)}"
              ${keepsRestrictions ? 'aria-describedby="active-filters-clear-note"' : ''}
              ${clearable === 0 ? 'disabled' : ''}>Clear all</button>
      ${keepsRestrictions
        ? `<p class="active-filters-clear-note muted" id="active-filters-clear-note">${escapeHtml(CLEAR_ALL_NOTE)}</p>`
        : ''}
      ${hideAll ? '' : `<button class="active-filters-collapse-foot" type="button"
              aria-expanded="true"
              aria-label="Collapse active filters">▾ Hide</button>`}
    `;

    // Both the header ▾ (desktop) and the bottom "▾ Hide" bar (mobile, sits
    // where the expand pill is) collapse the panel. Neither renders while
    // filtersHideAll forces the panel open.
    const collapseEls = root.querySelectorAll('.active-filters-collapse, .active-filters-collapse-foot');
    if (!hideAll) {
      collapseEls.forEach(btn => {
        btn.addEventListener('click', () => {
          state.set({ activeFiltersOpen: false });
        });
      });
    }
    root.querySelector('.active-filters-clear').addEventListener('click', clearAll);

    // Per-chip × dispatches to the chip's own clear() closure.
    const list = root.querySelector('.active-filters-list');
    if (list) {
      list.addEventListener('click', (ev) => {
        const x = ev.target.closest('.active-filter-chip-x');
        if (!x) return;
        const li = x.closest('.active-filter-chip');
        if (!li) return;
        const kind = li.dataset.kind;
        const value = li.dataset.value;
        const chip = chips.find(c => c.kind === kind && String(c.value) === String(value));
        if (chip) chip.clear();
      });
    }
  }

  /* A phone starts with the empty box collapsed: open, it covers part of the
   * map to say that nothing is filtered. The pill still shows, and opens it. */
  const narrowScreen = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia(NARROW_SCREEN).matches;
  if (narrowScreen && state.get('activeFiltersOpen') !== false
      && state.get('filtersHideAll') !== true && buildChips().length === 0) {
    state.set({ activeFiltersOpen: false });
  }

  render();
  // Every state slice the chips read. A slice missing here is a chip that
  // goes stale, so a new chip kind adds its slice in the same change.
  const SLICES = [
    s => s.thresholdMode,
    s => s.restrictions,
    s => s.tagFilter,
    s => s.thresholds,
    s => s.thresholdsServing,
    s => s.nutrientUnit,      // decides which threshold set the chips read
    s => s.mealComposition,
    s => s.mealFilters,
    s => s.ingredientFilter,
    s => s.mealDraft,
    s => s.activeFiltersOpen,
    s => s.categoryFilter,
    s => s.foodGroupFilter,
    s => s.legendHidden,
    s => s.colorScheme,       // decides which colour-guide list counts
    s => s.filtersHideAll,
    s => s.dietFilter,
    s => s.cuisineFilter,
    s => s.ruleFilters,
    s => s.ketoSettings,      // keto-limit chip, and the numbers in the rule chips' hover text
    s => s.mealSources,
    s => s.viewLevel,         // the composition chips show at Meals level only
  ];
  for (const sel of SLICES) state.subscribe(sel, render);
}

