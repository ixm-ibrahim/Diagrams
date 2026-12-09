/* Right-rail / mobile bottom-sheet detail panel for the selected item: an
 * ingredient, a category average or a meal.
 *
 * Owns the right-rail chrome: a corner collapse arrow that hides the rail
 * (driven by `rightRailOpen`), an inline expand handle on desktop when
 * collapsed, plus the selection contents inside the body.
 *
 * Visibility model:
 *   - Desktop: rightRailOpen drives the rail's expanded/collapsed state via
 *     the `data-right-open` attribute on `.app-main` (the grid CSS shrinks
 *     the right column to a thin handle when collapsed).
 *   - Mobile: the bottom sheet's `.is-open` follows selectedIngredientId,
 *     since a selection is the only natural trigger for the sheet to pop up.
 *     Clearing the selection slides it back down.
 *
 * The × button on desktop clears the selection without collapsing the rail;
 * on mobile it both clears the selection and slides the sheet down, since the
 * two are equivalent when selection drives visibility.
 *
 * Painting model: every state slice the panel depends on schedules ONE
 * refresh per tick (a microtask). The refresh therefore runs after every
 * other subscriber of the same state change, so it reads the rebuilt dataset
 * and hidden set whatever order the modules were mounted in, and a change
 * that touches several slices paints once. Controls are wired by delegation
 * on the body, so a repaint never has to re-bind anything.
 *
 * Meals: a category-shaped meal (nutrients estimated from category averages)
 * gets a Remix section that edits state.mealDraft, which main.js feeds back
 * into the plotted dataset so the dot moves live; "Save as new meal" lifts
 * the draft into userMeals. A gram recipe is exact, so instead of Remix it
 * offers a copy into "Your meals", where its amounts can be edited.
 *
 * Off the map: an item can be selected without being in the plotted set (a
 * substitute picked while another level is showing, a meal whose source is
 * switched off). It is shown with a note saying so and without Remix, because
 * a draft only ever changes the plotted set.
 */

import {
  NUTRIENT_FIELDS, NUTRIENT_META,
  OPTIONAL_NUTRIENT_FIELDS, OPTIONAL_NUTRIENT_META,
  DIETS,
  FOOD_GROUPS_BY_HUE, FOOD_GROUP_COLORS,
  GROUP_WEIGHT_LABELS,
  servingGramsFor,
} from '../data/schema.js';
import { inactiveReasons } from '../core/inactive-reasons.js';
import { scaleForItem } from '../core/unit.js';
import {
  resolveKetoSettings, netCarbsPer100g, netCarbsPerServing, energySplit,
  ketoTier, KETO_TIER_LABELS,
} from '../core/keto.js';
import { computeDiets } from '../core/diet-compatibility.js';
import { DIETARY_RESTRICTIONS, excludedTagsFor, isRestricted, containsTagText } from '../core/restrictions.js';
import { searchItems, matchesQuery } from '../core/text-match.js';
import * as dayPlanCore from '../core/day-plan.js';
import { resolveSwaps, resolveMealSwaps } from '../data/swaps.js';
import { mealRestrictionStatus } from '../core/meal-rules.js';
import { escapeHtml, escapeAttr } from '../util/dom.js';
import { TYPICAL_AMOUNTS, arrangeOptions } from './meal-builder.js';

const GROUP_VARS = ['--color-animal', '--color-plant', '--color-dairy'];
const DRAG_DISMISS_PX = 80;
/* Matches requested from the matcher before the list is arranged (see
 * arrangeOptions): enough that allowed foods are not crowded out by
 * restricted ones that happen to rank higher. */
const REMIX_SEARCH_POOL = 40;
// The day plan's own ceiling where it states one, so the two cannot drift apart.
const DAY_SERVINGS_MAX = Number.isFinite(dayPlanCore.DAY_SERVINGS_MAX) ? dayPlanCore.DAY_SERVINGS_MAX : 99;
const DEFAULT_DRAFT_GRAMS = 100;

/* Colours are the axis tokens rather than the animal / plant / dairy ones:
 * the colour-group bar sits right above this one and uses those. */
const ENERGY_PARTS = [
  { key: 'fat',     label: 'Fat',       css: 'var(--detail-energy-fat, var(--color-axis-x))' },
  { key: 'protein', label: 'Protein',   css: 'var(--detail-energy-protein, var(--color-axis-z))' },
  { key: 'carbs',   label: 'Net carbs', css: 'var(--detail-energy-carbs, var(--color-accent))' },
];

const ESTIMATE_NOTE = 'Each category below counts as one typical serving of its average food, '
  + 'not the amounts in a real recipe, so the true figures can be far off '
  + '(a splash of milk is counted as a full glass).';
const TYPICAL_NOTE = 'The amounts below are one typical serving of each ingredient, not weights '
  + 'anyone measured. Change a weight under Your meals, in the left panel, and the meal counts '
  + 'as a recipe of your own.';
const DRAFT_NOTE = 'These numbers are now computed from the ingredients listed here, each at its '
  + 'typical serving size, instead of from category averages. That is a different way of '
  + 'counting, so calories and carbs can change by more than your edit.';

/* Flavouring extracts do not hide a meal by themselves under a restriction
 * (an alcohol-free vanilla is a straight swap); the meal carries a note
 * instead. Which foods those are, and for which restrictions, is decided in
 * core/meal-rules.js. A copy of the app without that module simply has no
 * such foods, so this is a dynamic import that settles to an empty list,
 * where a static one would stop every module from loading. */
function loadExtractRule() {
  return import('../core/meal-rules.js')
    .then((mod) => {
      const ids = mod && mod.SOFT_RESTRICTED_INGREDIENT_IDS;
      const standIns = mod && mod.ALCOHOL_FREE_STAND_INS;
      return {
        ids: ids instanceof Set || Array.isArray(ids) ? new Set(ids) : new Set(),
        status: mod && typeof mod.mealRestrictionStatus === 'function' ? mod.mealRestrictionStatus : null,
        // extract id → id of its alcohol-free counterpart, where the data has one.
        standIns: standIns && typeof standIns === 'object' ? standIns : {},
      };
    })
    .catch(() => ({ ids: new Set(), status: null, standIns: {} }));
}

/* The day plan's own module decides how an entry is added. Where it does not
 * export addToDay, the entry is appended in the shape state.dayPlan documents,
 * so the button works either way. */
const addToDay = typeof dayPlanCore.addToDay === 'function'
  ? dayPlanCore.addToDay
  : (state, refType, refId, servings) => {
    const plan = state.get('dayPlan');
    const entries = plan && Array.isArray(plan.entries) ? plan.entries : [];
    const entry = { id: uniqueId('day', refId), refType, refId, servings };
    state.set({ dayPlan: { ...(plan || {}), entries: [...entries, entry] } });
  };

function uniqueId(prefix, baseId) {
  // The random tail keeps two ids made in the same millisecond apart.
  const tail = Math.floor(Math.random() * 46656).toString(36);
  return `${prefix}-${baseId}-${Date.now().toString(36)}${tail}`;
}

function colorBlockEntries(item, scheme) {
  if (scheme === 'food_group') {
    const fgw = item.food_group_weights;
    let entries;
    if (fgw) {
      entries = FOOD_GROUPS_BY_HUE.map(name => ({
        name,
        weight: fgw[name] || 0,
        css: cssFromRgb(FOOD_GROUP_COLORS[name]),
      }));
    } else if (item.food_group && FOOD_GROUP_COLORS[item.food_group]) {
      entries = [{
        name: item.food_group,
        weight: 1,
        css: cssFromRgb(FOOD_GROUP_COLORS[item.food_group]),
      }];
    } else {
      entries = [];
    }
    return {
      title: 'Food group',
      entries: entries.filter(e => e.weight > 0.001).sort((a, b) => b.weight - a.weight),
    };
  }
  const gw = item.group_weights || [0, 0, 0];
  return {
    title: 'Color group',
    entries: GROUP_WEIGHT_LABELS.map((name, i) => ({
      name,
      weight: gw[i] || 0,
      css: `var(${GROUP_VARS[i]})`,
    })).filter(e => e.weight > 0.001).sort((a, b) => b.weight - a.weight),
  };
}

function cssFromRgb(rgb) {
  if (!rgb) return 'rgb(128, 128, 128)';
  return `rgb(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)})`;
}

function pct(weight) {
  return `${Math.round(weight * 100)}%`;
}

/** "0 g", "3.4 g", "12 g": one decimal only where it carries information. */
function formatGramAmount(value) {
  if (!Number.isFinite(value) || value < 0.05) return '0 g';
  const rounded = Math.round(value * 10) / 10;
  return rounded < 10 && !Number.isInteger(rounded) ? `${rounded.toFixed(1)} g` : `${Math.round(rounded)} g`;
}

function formatCount(value) {
  return String(Math.round(value * 100) / 100);
}

function countOf(value, noun) {
  return `${formatCount(value)} ${noun}${value === 1 ? '' : 's'}`;
}

/* A limit is a number somebody chose, so it is printed as chosen ("22.5 g")
 * rather than rounded the way a measured amount is. */
function formatLimitGrams(value) {
  return `${formatCount(value)} g`;
}

function formatShareOfDay(fraction) {
  const percent = fraction * 100;
  if (percent > 0 && percent < 1) return 'under 1%';
  return `${Math.round(percent)}%`;
}

/* Whole percentages that add up to exactly 100 (largest-remainder rounding);
 * rounding each share on its own can print 33 / 33 / 33. */
function roundedShares(fractions) {
  const exact = fractions.map(f => Math.max(0, f) * 100);
  const whole = exact.map(Math.floor);
  let missing = 100 - whole.reduce((sum, v) => sum + v, 0);
  const byRemainder = exact.map((v, i) => ({ i, rest: v - whole[i] })).sort((a, b) => b.rest - a.rest);
  for (const { i } of byRemainder) {
    if (missing <= 0) break;
    whole[i] += 1;
    missing -= 1;
  }
  return whole;
}

/* Only http(s) addresses (absolute, or relative to this page) become links.
 * A recipe link can arrive in an imported meal, and a `javascript:` address
 * in an href would run when clicked. */
function safeLinkHref(url) {
  if (typeof url !== 'string' || url.trim() === '') return null;
  try {
    const parsed = new URL(url.trim(), document.baseURI);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function isRecipeMeal(item) {
  return item.kind === 'exact' || item.kind === 'ingredient';
}

/* Remix edits a meal's category list or its example ingredients, which only
 * means something for a meal whose numbers are estimated from those. A gram
 * recipe is copied to "Your meals" and edited there instead. */
function isRemixable(item) {
  return !!item && item.category === 'Meal' && !isRecipeMeal(item);
}

/* Where a meal's numbers come from:
 *   'recipe'   — real gram quantities;
 *   'typical'  — a gram list nobody weighed (an ingredient remix saved as it
 *                was drafted, each food at its typical serving); the
 *                aggregate says so by staying an estimate;
 *   'draft'    — an ingredient-mode Remix draft (listed ingredients at their
 *                typical servings, a different model from the estimate);
 *   'estimate' — category averages. Aggregates that predate the isEstimate
 *                flag carry neither marker and are estimates too. */
function mealBasis(item, remix) {
  if (isRecipeMeal(item)) return item.isEstimate === true ? 'typical' : 'recipe';
  if ((remix && remix.mode === 'ingredient' && remix.hasDraft) || item.examplesAreIngredients === true) return 'draft';
  return item.isEstimate === false ? null : 'estimate';
}

const SALT_CATEGORY = 'Salt & seasonings';
const SALT_NAME = /\b(salt|bouillon)\b/i;
export const BEFORE_SALTING_TITLE = 'This recipe lists no added salt; the figure is the sodium of its ingredients.';

/**
 * True when a recipe's rows ([{ ingredientId }]) hold no added salt: no salt
 * and no bouillon cube from the salt shelf. Most hand-written recipes leave
 * the cook's salt out, so their sodium is that of the ingredients alone and
 * reads low next to the dish as eaten.
 */
export function listsNoSalt(rows, ingredientById) {
  for (const row of Array.isArray(rows) ? rows : []) {
    const food = row && ingredientById ? ingredientById.get(row.ingredientId) : null;
    if (food && food.category === SALT_CATEGORY && SALT_NAME.test(String(food.name || ''))) return false;
  }
  return true;
}

/* Whether the meal is shown with its ingredient rows and their grams. */
function listsGrams(basis) {
  return basis === 'recipe' || basis === 'typical';
}

/* The pre-draft category list of a meal, read from the raw record: the
 * aggregate's `examples` reflects the CURRENT (possibly drafted) list. */
function originalCategoriesFor(item, getRawMeal) {
  const raw = getRawMeal && getRawMeal(item.id);
  if (raw && Array.isArray(raw.ingredient_categories)) return raw.ingredient_categories.slice();
  return Array.isArray(item.examples) ? item.examples.slice() : [];
}

/* The pre-draft specific ingredient ids of a meal, for the same reason. */
function originalIngredientsFor(item, getRawMeal) {
  const raw = getRawMeal && getRawMeal(item.id);
  if (raw && Array.isArray(raw.example_ingredients)) return raw.example_ingredients.slice();
  if (raw && Array.isArray(raw.ingredients)) {
    return raw.ingredients.map(i => i && i.ingredientId).filter(Boolean);
  }
  return Array.isArray(item.example_ingredients) ? item.example_ingredients.slice() : [];
}

function sameMembers(a, b) {
  if (a.length !== b.length) return false;
  const seen = new Set(a);
  for (const x of b) if (!seen.has(x)) return false;
  return true;
}

/* One Remix section, two axes: the meal's broad `ingredient_categories`
 * (category mode) or its specific `example_ingredients` (ingredient mode).
 * The draft carries a `categories` or an `ingredients` (id) list to match. */
function buildRemixView(item, state, getRawMeal) {
  const mode = state.get('remixMode') === 'category' ? 'category' : 'ingredient';
  const draft = state.get('mealDraft');
  const drafted = draft && draft.mealId === item.id
    ? (mode === 'ingredient' ? draft.ingredients : draft.categories)
    : null;
  const original = mode === 'ingredient'
    ? originalIngredientsFor(item, getRawMeal)
    : originalCategoriesFor(item, getRawMeal);
  const hasDraft = Array.isArray(drafted);
  const active = hasDraft ? drafted.slice() : original.slice();
  return { mode, active, original, hasDraft, isDirty: hasDraft && !sameMembers(active, original), mealId: item.id };
}

function restrictionHits(ingredient, restrictionKeys) {
  const contains = new Set((ingredient && ingredient.contains) || []);
  const hits = [];
  for (const key of restrictionKeys || []) {
    const rule = DIETARY_RESTRICTIONS.find(r => r.key === key);
    if (!rule) continue;
    const tags = rule.excludes.filter(tag => contains.has(tag));
    if (tags.length > 0) hits.push({ label: rule.label, tags });
  }
  return hits;
}

function tagText(tag) {
  return containsTagText(tag);
}

/* The meal's own `contains` tags (not those of its ingredients), from the
 * raw record where there is one: that is what the restriction filter reads. */
function ownContains(item, raw) {
  const list = raw && Array.isArray(raw.contains) ? raw.contains
    : (item && Array.isArray(item.contains) ? item.contains : []);
  return [...new Set(list.filter(tag => typeof tag === 'string' && tag !== ''))];
}

/* Which of the meal's own marks a saved Remix keeps. A mark that one of the
 * meal's listed foods explains (bacon for pork) stands for those foods: once
 * the Remix has taken out every one of them (or, in category mode, their
 * categories) and nothing it keeps carries the tag, the copy no longer holds
 * what the mark was about, and keeping it would hide the copy under Halal
 * with no way to take it off. A mark no listed food explains stands for the
 * dish itself and is always kept. */
function marksForRemixCopy(marks, remix, item, raw, ingredientById) {
  const tagsOf = (id) => {
    const food = ingredientById.get(id);
    return food && Array.isArray(food.contains) ? food.contains : [];
  };
  const listed = originalIngredientsFor(item, () => raw);
  const kept = new Set(remix.active);
  const keep = [];
  const dropped = [];
  for (const tag of marks) {
    const carriers = listed.filter(id => tagsOf(id).includes(tag));
    const stillThere = remix.mode === 'ingredient'
      ? remix.active.some(id => tagsOf(id).includes(tag))
      : carriers.some(id => kept.has((ingredientById.get(id) || {}).category));
    if (carriers.length === 0 || stillThere) keep.push(tag);
    else dropped.push(tag);
  }
  return { keep, dropped };
}

function restrictionReason(hits) {
  return hits.map(h => `${h.label} (contains ${h.tags.map(tagText).join(', ')})`).join('; ');
}

function softAdvice(hits) {
  const tags = [...new Set(hits.flatMap(h => h.tags))];
  const what = tags.map(tagText).join(' and ');
  return {
    what,
    advice: tags.length === 1 && tags[0] === 'alcohol' ? 'choose an alcohol-free one' : 'choose one without it',
  };
}

function freshUi() {
  return {
    saveOpen: false,     // the inline "name your remix" form is showing
    saveName: '',
    addText: '',         // what is typed in the Remix add box, kept across repaints
    dayServings: '1',
    dayInvalid: false,
    dayNotice: '',
    notice: '',
  };
}

export function mountDetailPanel(root, {
  state,
  getCurrentIngredients,
  ranges = null,
  getAllCategories = () => [],
  /* Full ingredient list: names for chips and recipe rows, the add-ingredient
   * search, restriction tags and the swap suggestions. */
  getAllIngredients = () => [],
  getRawMeal = () => null,
  /* Ids the active filters hide, in the current dataset's id space. A selected
   * item that is in it stays on screen as a dimmed ghost (scene/points.js)
   * and the panel says why. Without the getter the banner never shows. */
  getHiddenSet = () => null,
  /* Per-unit threshold defaults, so the "why hidden" list skips nutrients
   * whose slider the user never moved. */
  getThresholdDefaults = () => null,
  /* Optional: (id) => the aggregate of any meal, whatever the view level or
   * source filter. Lets the panel show a meal that is selected from outside
   * the plotted set (the day plan, a meal saved while its source is off). */
  getMealAggregate = null,
}) {
  if (!root) return;

  root.classList.add('right-rail', 'detail-panel');
  root.removeAttribute('hidden');
  root.innerHTML = `
    <header class="rail-chrome">
      <button class="rail-collapse" type="button"
              aria-label="Hide details" title="Hide details">
        <span aria-hidden="true">→</span>
      </button>
      <button class="detail-close" type="button" aria-label="Clear selection" hidden>×</button>
    </header>
    <div class="detail-grab" aria-hidden="true"></div>
    <div class="detail-body"></div>
    <div class="sr-only detail-live" role="status" aria-live="polite"></div>
    <button class="rail-expand" type="button"
            aria-label="Show details" title="Show details">
      <span aria-hidden="true">←</span>
    </button>
    <div class="rail-resize" data-rail="right" role="separator"
         aria-orientation="vertical" aria-label="Resize details panel"></div>
  `;

  const body = root.querySelector('.detail-body');
  const liveEl = root.querySelector('.detail-live');
  const closeBtn = root.querySelector('.detail-close');
  const grab = root.querySelector('.detail-grab');
  const chrome = root.querySelector('.rail-chrome');
  const collapseBtn = root.querySelector('.rail-collapse');
  const expandBtn   = root.querySelector('.rail-expand');

  const mobileMq = matchMedia('(max-width: 1150px)');
  const isMobile = () => mobileMq.matches;

  // The ingredient dataset is immutable at runtime, so these are built once.
  const allIngredientsList = getAllIngredients() || [];
  const ingredientById = new Map(allIngredientsList.map(f => [f.id, f]));
  const nameOf = (id) => (ingredientById.get(id) || {}).name || id;
  const membersByCategory = new Map();
  for (const food of allIngredientsList) {
    if (!food.category) continue;
    let list = membersByCategory.get(food.category);
    if (!list) { list = []; membersByCategory.set(food.category, list); }
    list.push(food);
  }

  let extractRule = { ids: new Set(), status: null, standIns: {} };
  loadExtractRule().then((rule) => {
    extractRule = rule;
    if (rule.ids.size > 0) scheduleRefresh();
  });

  /* Is this food an extract that the active restrictions excuse? The list of
   * extracts says which foods can be; the meal rule, asked about a meal of
   * just this food, says whether they are for these restrictions (almond
   * extract is excused for its alcohol, not for being a tree nut). Asking the
   * rule keeps the panel and the filter from ever disagreeing. */
  function isExcusedExtract(id, excludedTags) {
    if (!extractRule.ids.has(id)) return false;
    if (!extractRule.status) return true;
    const status = extractRule.status({ example_ingredients: [id] }, null, { excludedTags, ingredientById });
    return !!status && !status.hidden;
  }

  let current = null;           // the view last painted; null while the panel is empty
  let ui = freshUi();           // per-item panel state that is not app state
  let queuedNotice = null;      // { id, text }: shown once, when that item is painted
  let pendingFocusKey = null;   // control to focus after the next repaint
  let pendingSelectAll = false;
  let activeOption = -1;        // highlighted row of the add-box suggestion list

  function clearSelection() {
    if (state.get('selectedIngredientId') !== null) state.set({ selectedIngredientId: null });
  }
  closeBtn.addEventListener('click', clearSelection);

  /* Body-level scrim behind the mobile bottom sheet. Tapping the exposed area
   * above the sheet dismisses the selection, so closing does not depend on
   * hitting the small × or dragging the grab bar. */
  const scrim = document.createElement('div');
  scrim.className = 'rail-scrim';
  scrim.hidden = true;
  scrim.setAttribute('aria-hidden', 'true');
  document.body.appendChild(scrim);
  /* A tap on a dot selects on pointerup, which opens the sheet and shows the
   * scrim before the browser sends that same tap's compatibility click; the
   * click then lands on the scrim and would close the sheet at once. Only a
   * press that began on the scrim dismisses. */
  let scrimPressed = false;
  scrim.addEventListener('pointerdown', () => { scrimPressed = true; });
  scrim.addEventListener('click', () => {
    const pressed = scrimPressed;
    scrimPressed = false;
    if (pressed) clearSelection();
  });
  function syncScrim() {
    const hidden = !(isMobile() && root.classList.contains('is-open'));
    if (hidden !== scrim.hidden) scrimPressed = false;
    scrim.hidden = hidden;
  }
  mobileMq.addEventListener('change', syncScrim);
  collapseBtn.addEventListener('click', () => state.set({ rightRailOpen: false }));
  expandBtn.addEventListener('click',   () => state.set({ rightRailOpen: true }));

  const appMain = document.querySelector('.app-main');
  function applyRailOpen(open) {
    root.classList.toggle('is-collapsed', !open);
    if (appMain) appMain.setAttribute('data-right-open', open ? 'true' : 'false');
  }
  applyRailOpen(state.get('rightRailOpen'));
  state.subscribe(s => s.rightRailOpen, applyRailOpen);

  let dragStartY = 0;
  let dragOffset = 0;
  let dragging = false;
  function onDragMove(ev) {
    if (!dragging) return;
    dragOffset = Math.max(0, ev.clientY - dragStartY);
    root.style.transform = `translateY(${dragOffset}px)`;
  }
  function onDragEnd() {
    if (!dragging) return;
    dragging = false;
    document.removeEventListener('pointermove', onDragMove);
    document.removeEventListener('pointerup', onDragEnd);
    document.removeEventListener('pointercancel', onDragEnd);
    const dismiss = dragOffset > DRAG_DISMISS_PX;
    root.style.transition = 'transform var(--duration-base) var(--ease-out)';
    root.style.transform = '';
    // Drop the temporary transition once the snap-back settles so it
    // doesn't lag the next open/close.
    setTimeout(() => { root.style.transition = ''; }, 220);
    if (dismiss) clearSelection();
  }
  function startDrag(ev) {
    if (!isMobile()) return;
    // Let the × / collapse buttons take their own taps.
    if (ev.target.closest('button')) return;
    dragging = true;
    dragStartY = ev.clientY;
    dragOffset = 0;
    // Kill the rail's transform transition so the sheet tracks the finger
    // 1:1 instead of easing toward each pointer position.
    root.style.transition = 'none';
    document.addEventListener('pointermove', onDragMove);
    document.addEventListener('pointerup', onDragEnd);
    document.addEventListener('pointercancel', onDragEnd);
    ev.preventDefault();
  }
  // Both the grab pill and the chrome row initiate the drag, so the whole
  // top strip of the sheet is a drag target rather than a thin handle.
  grab.addEventListener('pointerdown', startDrag);
  chrome.addEventListener('pointerdown', startDrag);

  // --- What is selected, and what the panel needs to know about it ---

  /* The record behind an id, and whether it is one of the dots (or table rows)
   * of the current view. It is not when it was reached another way: a
   * substitute picked while another level is showing, a meal whose source is
   * switched off. Returns { item, plotted } or null. */
  function findSelected(id) {
    if (!id) return null;
    const dot = (getCurrentIngredients() || []).find(f => f.id === id);
    if (dot) return { item: dot, plotted: true };
    if (ingredientById.has(id)) return { item: ingredientById.get(id), plotted: false };
    const meal = typeof getMealAggregate === 'function' ? getMealAggregate(id) : null;
    return meal ? { item: meal, plotted: false } : null;
  }

  function itemKind(item) {
    if (item.category === 'Meal') return 'meal';
    // A category average carries food_group_weights; a single food does not.
    return ingredientById.has(item.id) && !item.food_group_weights ? 'ingredient' : 'category';
  }

  function currentReasons(item, unit, settings) {
    const thresholds = unit === 'serving'
      ? (state.get('thresholdsServing') || state.get('thresholds'))
      : state.get('thresholds');
    return inactiveReasons(item, {
      ingredientFilter: state.get('ingredientFilter'),
      thresholds,
      thresholdMode:    state.get('thresholdMode'),
      restrictions:     state.get('restrictions') || [],
      ranges,
      nutrientScale: scaleForItem(item, unit),
      nutrientUnit:  unit,
      nutrientDefaults: getThresholdDefaults ? getThresholdDefaults(unit) : null,
      ruleFilters: state.get('ruleFilters') || [],
      ketoSettings: settings,
    });
  }

  function isFilteredOut(item) {
    const hidden = typeof getHiddenSet === 'function' ? getHiddenSet() : null;
    return !!(hidden && hidden.has(item.id));
  }

  /* The day's net-carb budget: the user's own target for the day when they
   * set one, otherwise the keto daily limit (see dayTargets in state-shape).
   * The day plan's module is asked first, so this line and the day plan
   * always quote the same budget. */
  function dailyNetCarbTarget(settings) {
    const dayTargets = state.get('dayTargets');
    if (typeof dayPlanCore.resolveDayTargets === 'function') {
      const resolved = dayPlanCore.resolveDayTargets(dayTargets, settings);
      const budget = resolved ? Number(resolved.net_carbs) : NaN;
      if (Number.isFinite(budget) && budget > 0) return budget;
    }
    const own = dayTargets ? Number(dayTargets.net_carbs) : NaN;
    return Number.isFinite(own) && own > 0 ? own : settings.dailyNetCarbs;
  }

  function recipeRows(item, raw) {
    const source = Array.isArray(item.ingredients) ? item.ingredients
      : (raw && Array.isArray(raw.ingredients) ? raw.ingredients : []);
    return source
      .filter(row => row && typeof row.ingredientId === 'string')
      .map(row => ({
        ingredientId: row.ingredientId,
        grams: Number(row.grams) || 0,
        ingredient: ingredientById.get(row.ingredientId) || null,
      }));
  }

  function servingsOf(item, raw) {
    for (const source of [item, raw]) {
      const n = source ? Number(source.servings) : NaN;
      if (Number.isFinite(n) && n >= 1) return n;
    }
    return 1;
  }

  function chipFor(value, mode, restrictionKeys, excludedTags) {
    if (mode === 'category') {
      const members = membersByCategory.get(value) || [];
      // An excused extract still counts as usable, as it does for the filter.
      const blocked = excludedTags.size > 0 && members.length > 0
        && members.every(food => isRestricted(food, excludedTags) && !isExcusedExtract(food.id, excludedTags));
      return {
        value, label: value, blocked, soft: false,
        reason: blocked ? 'Every food in this category is excluded by your restrictions' : '',
      };
    }
    const food = ingredientById.get(value);
    const hits = food ? restrictionHits(food, restrictionKeys) : [];
    if (hits.length === 0) return { value, label: nameOf(value), blocked: false, soft: false, reason: '' };
    if (isExcusedExtract(value, excludedTags)) {
      const { what, advice } = softAdvice(hits);
      return { value, label: nameOf(value), blocked: false, soft: true, reason: `Contains ${what}: ${advice}` };
    }
    return { value, label: nameOf(value), blocked: true, soft: false, reason: `Excluded by ${restrictionReason(hits)}` };
  }

  /* Recipes to make instead of a high-carb food (keto breads for bread),
   * from every loaded meal source. One the active restrictions hide is not
   * offered, by the same rule that hides it on the map. */
  function mealSwapsFor(item, excludedTags) {
    if (typeof getMealAggregate !== 'function') return [];
    const mealById = { get: id => getMealAggregate(id) || undefined };
    const lookups = excludedTags.size > 0
      ? { excludedTags, ingredientById, ingredientsByCategory: membersByCategory }
      : null;
    return resolveMealSwaps(item, mealById, { netCarbs: netCarbsPer100g })
      .filter(meal => !lookups || !mealRestrictionStatus(getRawMeal(meal.id) || null, meal, lookups).hidden);
  }

  function buildView(item, plotted) {
    const kind = itemKind(item);
    const unit = state.get('nutrientUnit') === 'serving' ? 'serving' : '100g';
    const settings = resolveKetoSettings(state.get('ketoSettings'));
    const restrictionKeys = state.get('restrictions') || [];
    const excludedTags = excludedTagsFor(restrictionKeys);
    const raw = kind === 'meal' ? (getRawMeal(item.id) || null) : null;
    /* A draft is applied to the plotted set and nowhere else, so Remix is
     * offered only for a plotted meal: on any other its chips would change
     * while its numbers stood still. */
    const remix = plotted && isRemixable(item) ? buildRemixView(item, state, getRawMeal) : null;
    const basis = kind === 'meal' ? mealBasis(item, remix) : null;
    const recipe = listsGrams(basis)
      ? recipeRows(item, raw).map(row => ({
        ...row,
        flag: chipFor(row.ingredientId, 'ingredient', restrictionKeys, excludedTags),
      }))
      : [];
    // The hidden set speaks about plotted items only (its ids are theirs).
    const filteredOut = plotted && isFilteredOut(item);
    const tier = kind === 'meal' ? null : ketoTier(item, settings);

    if (remix) {
      remix.chips = remix.active.map(value => chipFor(value, remix.mode, restrictionKeys, excludedTags));
      /* Lower-carb substitutes for the listed ingredients, one click away:
       * the point of remixing a meal on a carb budget. */
      remix.swaps = [];
      if (remix.mode === 'ingredient') {
        const active = new Set(remix.active);
        for (const id of remix.active) {
          const food = ingredientById.get(id);
          if (!food || ketoTier(food, settings) === 'friendly') continue;
          const to = resolveSwaps(food, ingredientById, { netCarbs: netCarbsPer100g })
            .filter(c => !active.has(c.id) && !isRestricted(c, excludedTags));
          if (to.length > 0) remix.swaps.push({ from: id, fromName: food.name, to });
        }
      }
    }

    /* The foods a meal is made of, for the restriction notes: the recipe's
     * own rows, else the list Remix shows, else the stored examples. */
    let listedIds = [];
    if (kind === 'meal') {
      if (listsGrams(basis)) listedIds = recipe.map(row => row.ingredientId);
      else if (remix && remix.mode === 'ingredient') listedIds = remix.active;
      else listedIds = Array.isArray(item.example_ingredients) ? item.example_ingredients : originalIngredientsFor(item, getRawMeal);
    }
    const softNotes = [];
    for (const id of new Set(listedIds)) {
      const hits = restrictionHits(ingredientById.get(id), restrictionKeys);
      if (hits.length === 0 || !isExcusedExtract(id, excludedTags)) continue;
      const { what, advice } = softAdvice(hits);
      /* Name the alcohol-free counterpart when the data has one that the
       * active restrictions allow; "an alcohol-free one" alone leaves the
       * user to find out what that would be. */
      const standInId = Object.prototype.hasOwnProperty.call(extractRule.standIns, id) ? extractRule.standIns[id] : null;
      const standIn = standInId ? ingredientById.get(standInId) : null;
      const named = standIn && restrictionHits(standIn, restrictionKeys).length === 0 ? `, such as ${standIn.name}` : '';
      softNotes.push(`${nameOf(id)} contains ${what}: ${advice}${named}.`);
    }

    const plan = state.get('dayPlan');
    const refType = kind === 'meal' ? 'meal' : 'ingredient';
    let dayCount = 0;
    for (const entry of (plan && Array.isArray(plan.entries) ? plan.entries : [])) {
      if (entry && entry.refId === item.id && entry.refType === refType) dayCount += Number(entry.servings) || 0;
    }

    return {
      item, kind, unit, settings, raw, plotted, remix, basis, recipe, tier, filteredOut,
      restrictionKeys, excludedTags, softNotes, dayCount, refType, ui, nameOf,
      // Only a measured recipe: an estimate's sodium is an average, not a sum of rows.
      beforeSalting: basis === 'recipe' && listsNoSalt(recipe, ingredientById),
      scheme: state.get('colorScheme') || 'rgb',
      servings: servingsOf(item, raw),
      dailyTarget: dailyNetCarbTarget(settings),
      reasons: filteredOut ? currentReasons(item, unit, settings) : [],
      diets: kind === 'meal' ? computeDiets(item, { ingredientById, ketoSettings: settings }) : [],
      swaps: (kind !== 'meal' && tier !== 'friendly')
        ? resolveSwaps(item, ingredientById, { netCarbs: netCarbsPer100g }).filter(c => !isRestricted(c, excludedTags))
        : [],
      mealSwaps: (kind === 'ingredient' && tier !== 'friendly') ? mealSwapsFor(item, excludedTags) : [],
      // A category average is not something one eats a serving of.
      canAddToDay: kind !== 'category',
    };
  }

  // --- Painting ---

  function focusedKey() {
    const el = document.activeElement;
    return el && body.contains(el) && el.dataset ? (el.dataset.focusKey || null) : null;
  }

  function restoreFocus(key) {
    if (!key) return;
    const el = Array.from(body.querySelectorAll('[data-focus-key]')).find(node => node.dataset.focusKey === key);
    if (!el || el.disabled) return;
    // preventScroll: the scroll position was just put back where the user left it.
    el.focus({ preventScroll: true });
    if (el.matches('input[type="text"]')) {
      if (pendingSelectAll) el.select();
      else el.setSelectionRange(el.value.length, el.value.length);
    }
  }

  function announce(text) {
    liveEl.textContent = '';
    if (text) liveEl.textContent = text;
  }

  function showItem(item, plotted) {
    const sameItem = !!current && current.item.id === item.id;
    if (!sameItem) {
      ui = freshUi();
      if (queuedNotice && queuedNotice.id === item.id) ui.notice = queuedNotice.text;
      queuedNotice = null;
    }
    /* A repaint for the same item (a chip edit, a filter change, a unit
     * switch) must not throw the reader back to the top. */
    const scroll = sameItem ? { body: body.scrollTop, root: root.scrollTop } : { body: 0, root: 0 };
    const focusKey = pendingFocusKey || (sameItem ? focusedKey() : null);

    const view = buildView(item, plotted);
    body.innerHTML = renderItemHtml(view);
    current = view;
    activeOption = -1;
    body.scrollTop = scroll.body;
    root.scrollTop = scroll.root;
    restoreFocus(focusKey);
    pendingFocusKey = null;
    pendingSelectAll = false;
    /* A repaint that arrives while the add box is in use (meal data still
     * loading, a filter changed elsewhere) gives the list back with the text. */
    const addInput = body.querySelector('.remix-add-input');
    if (addInput && addInput.value && document.activeElement === addInput) updateSuggestions();

    closeBtn.hidden = false;
    root.classList.add('is-open');
    syncScrim();
    /* Only a NEW selection reopens a collapsed rail: reopening on every
     * repaint would undo the user's collapse each time a filter moved. */
    if (!sameItem && state.get('rightRailOpen') === false) state.set({ rightRailOpen: true });
  }

  function showEmpty() {
    current = null;
    queuedNotice = null;
    pendingFocusKey = null;
    body.innerHTML = renderEmptyHtml();
    closeBtn.hidden = true;
    root.classList.remove('is-open');
    syncScrim();
  }

  function refresh() {
    const id = state.get('selectedIngredientId');
    const found = findSelected(id);
    if (!found) { showEmpty(); return; }
    const { item, plotted } = found;
    try {
      showItem(item, plotted);
    } catch (err) {
      /* A record the panel cannot draw must not take the app down with it:
       * say so here and leave the map and the rest of the rails working. */
      console.error('[food-map] detail panel could not show', id, err);
      current = null;
      pendingFocusKey = null;
      body.innerHTML = `<div class="detail-empty"><p>The details for ${escapeHtml(item.name || id)} could not be shown.</p></div>`;
      // Still a selection: the sheet opens to say so, and × can clear it.
      closeBtn.hidden = false;
      root.classList.add('is-open');
      syncScrim();
    }
  }

  let refreshQueued = false;
  function scheduleRefresh() {
    if (refreshQueued) return;
    refreshQueued = true;
    queueMicrotask(() => {
      refreshQueued = false;
      refresh();
    });
  }

  /* Everything that can change what the panel shows: the selection, anything
   * that can move the selected item in or out of the hidden set (the banner),
   * and anything its numbers, badges or controls are computed from. */
  const REFRESH_KEYS = [
    'selectedIngredientId',
    'ingredientFilter', 'ingredientFilterMatch', 'ingredientFilterScope',
    'thresholds', 'thresholdsServing', 'thresholdMode',
    'restrictions', 'ruleFilters', 'mealSources', 'legendHidden',
    'tagFilter', 'tagFilterMatch', 'tagFilterScope',
    'categoryFilter', 'categoryFilterMatch', 'categoryFilterScope',
    'foodGroupFilter', 'foodGroupFilterMatch', 'foodGroupFilterScope',
    'dietFilter', 'cuisineFilter', 'dietCuisineFilterMatch', 'dietCuisineFilterScope',
    'colorScheme', 'nutrientUnit',
    'ketoSettings', 'dayTargets', 'dayPlan',
    'mealDraft', 'remixMode', 'mealComposition', 'userMeals', 'mealDataVersion',
  ];
  for (const key of REFRESH_KEYS) state.subscribe(s => s[key], scheduleRefresh);

  // --- Remix, copy, day plan ---

  function setDraft(members) {
    if (!current || !current.remix) return;
    const { remix } = current;
    /* A list that is back to what the meal started with is not a draft any
     * more. Dropping it returns the meal to its own numbers; kept, an
     * ingredient draft would go on counting the same foods a different way. */
    if (sameMembers(members, remix.original)) {
      ui.saveOpen = false;
      if (state.get('mealDraft') != null) state.set({ mealDraft: null });
      else scheduleRefresh();
      return;
    }
    const key = remix.mode === 'ingredient' ? 'ingredients' : 'categories';
    state.set({ mealDraft: { mealId: current.item.id, [key]: members.slice() } });
  }

  function defaultRemixName(item) {
    return `${item.name} (remix)`;
  }

  /* Add a meal to "Your meals" and move the selection onto it when it can be
   * shown, so the save is visible as a new dot. The list is written first:
   * the plotted set has to contain the new meal before it can be selected. */
  function addUserMeal(entry, notice) {
    state.set({ userMeals: [...(state.get('userMeals') || []), entry] });
    ui.saveOpen = false;
    const patch = { mealDraft: null };
    if (findSelected(entry.id)) {
      patch.selectedIngredientId = entry.id;
      queuedNotice = { id: entry.id, text: notice };
    } else {
      ui.notice = notice;
    }
    state.set(patch);
    announce(notice);
    scheduleRefresh();
  }

  function saveRemix() {
    if (!current || !current.remix) return;
    const { item, raw, remix } = current;
    if (!remix.isDirty || remix.active.length === 0) return;
    const name = (ui.saveName || '').trim() || defaultRemixName(item);
    let entry;
    if (remix.mode === 'ingredient') {
      /* Each ingredient at the weight the live draft is plotted with, so
       * saving does not move the dot. Nobody weighed those amounts, so the
       * record says they are typical servings and the meal stays an
       * estimate until a weight is changed under Your meals. */
      const ingredients = remix.active
        .filter(id => ingredientById.has(id))
        .map((id) => {
          const grams = ingredientById.get(id).serving_grams;
          return { ingredientId: id, grams: Number.isFinite(grams) && grams > 0 ? grams : DEFAULT_DRAFT_GRAMS };
        });
      if (ingredients.length === 0) return;
      entry = { id: uniqueId('usering', item.id), name, ingredients, amounts: TYPICAL_AMOUNTS };
    } else {
      /* `ingredients` stays on a category-shaped record as an empty list:
       * the ring layer for user meals walks that array on every meal. */
      entry = { id: uniqueId('usercat', item.id), name, ingredient_categories: remix.active.slice(), ingredients: [] };
      /* The draft is plotted at the meal's own serving where it states one;
       * without it the saved meal would fall back to the sum of one serving
       * per category, and every per-serving figure would jump on Save. */
      const serving = Number(raw && raw.serving_grams);
      if (Number.isFinite(serving) && serving > 0) entry.serving_grams = serving;
    }
    /* A dish can be marked as containing pork or gelatin on the record
     * itself, with no listed ingredient that says so. The copy keeps that
     * mark, or it would show under the very restriction that hides the
     * original, unless the user took out what the mark stood for. */
    const { keep: marks, dropped } = marksForRemixCopy(ownContains(item, raw), remix, item, raw, ingredientById);
    let notice = `Saved “${name}” to Your meals.`;
    if (marks.length > 0) {
      entry.contains = marks;
      notice += ` Like the original, it is marked as containing ${marks.map(tagText).join(', ')}.`;
    }
    if (dropped.length > 0) {
      notice += ` It is no longer marked as containing ${dropped.map(tagText).join(', ')}: `
        + 'you took out what that mark stood for.';
    }
    addUserMeal(entry, notice);
  }

  function copyRecipe() {
    if (!current || current.item.kind !== 'exact') return;
    const { item, raw, recipe, servings } = current;
    const ingredients = recipe
      .filter(row => row.grams > 0)
      .map(row => ({ ingredientId: row.ingredientId, grams: row.grams }));
    if (ingredients.length === 0) return;
    const entry = { id: uniqueId('usercopy', item.id), name: `${item.name} (copy)`, ingredients, servings };
    /* A recipe whose finished weight differs from the sum of its ingredients
     * (water cooked off) keeps that weight, or the copy's per-serving numbers
     * would not match the recipe it was copied from. */
    const listedGrams = ingredients.reduce((sum, row) => sum + row.grams, 0);
    const finishedGrams = servingGramsFor(item) * servings;
    const statedYield = raw ? Number(raw.yield_grams) : NaN;
    if (Number.isFinite(statedYield) && statedYield > 0) {
      entry.yield_grams = statedYield;
    } else if (Number.isFinite(finishedGrams) && Math.abs(finishedGrams - listedGrams) > 0.05) {
      entry.yield_grams = Math.round(finishedGrams * 100) / 100;
    }
    if (item.serving_label) entry.serving_label = String(item.serving_label);
    if (item.url) entry.url = String(item.url);
    if (raw && typeof raw.notes === 'string' && raw.notes) entry.notes = raw.notes;
    if (Array.isArray(item.tags) && item.tags.length > 0) entry.tags = item.tags.slice();
    /* The recipe's own marks go with it: sesame on a topping the card names
     * but the numbers leave out is on the record, not on any ingredient. A
     * copy lists the same foods as the recipe, so nothing a mark stands for
     * has gone, and without the marks the copy would show under the very
     * restriction that hides the recipe. */
    const marks = ownContains(item, raw);
    let notice = 'Copied to Your meals. Change its ingredients and amounts there, in the left panel.';
    if (marks.length > 0) {
      entry.contains = marks;
      notice += ` Like the recipe, it is marked as containing ${marks.map(tagText).join(', ')}.`;
    }
    addUserMeal(entry, notice);
  }

  function parseServings(text) {
    const value = Number(String(text).trim().replace(',', '.'));
    return Number.isFinite(value) && value > 0 && value <= DAY_SERVINGS_MAX ? value : null;
  }

  function addSelectedToDay() {
    if (!current || !current.canAddToDay) return;
    if (current.remix && current.remix.hasDraft) return;
    const servings = parseServings(ui.dayServings);
    if (servings == null) {
      ui.dayInvalid = true;
      ui.dayNotice = '';
      pendingFocusKey = 'day-servings';
      scheduleRefresh();
      return;
    }
    addToDay(state, current.refType, current.item.id, servings);
    ui.dayInvalid = false;
    ui.dayNotice = `Added ${countOf(servings, 'serving')} to today.`;
    announce(ui.dayNotice);
    scheduleRefresh();
  }

  // --- Add box (ingredient or category search) ---

  function suggestionsFor(view, text) {
    const query = String(text || '').trim();
    if (!query) return [];
    const active = new Set(view.remix.active);
    if (view.remix.mode === 'category') {
      const pool = (getAllCategories() || []).filter(name => !active.has(name));
      const options = searchItems(pool, query, { getName: name => name, getAliases: () => [], limit: 0 })
        .map(({ item: name }) => {
          /* A category with no food left to use would hide the meal it is
           * added to, so it is greyed like a restricted ingredient. */
          const chip = chipFor(name, 'category', view.restrictionKeys, view.excludedTags);
          return {
            value: name,
            label: name,
            blocked: chip.blocked,
            disabled: chip.blocked,
            hint: chip.blocked ? 'every food in it is excluded by your restrictions' : '',
          };
        });
      return arrangeOptions(options);
    }
    const pool = allIngredientsList.filter(food => !active.has(food.id));
    const hits = searchItems(pool, query, {
      getName: food => food.name,
      getAliases: food => food.aliases || [],
      limit: REMIX_SEARCH_POOL,
    });
    /* In ranking order: a restricted food the user typed the name of keeps
     * its place, greyed with the reason, however many allowed foods match. */
    const options = [];
    for (const { item: food, matched, via } of hits) {
      const chip = chipFor(food.id, 'ingredient', view.restrictionKeys, view.excludedTags);
      const option = { value: food.id, label: food.name, hint: '', blocked: chip.blocked, disabled: chip.blocked };
      options.push(option);
      if (chip.blocked) {
        option.hint = chip.reason.replace(/^Excluded/, 'excluded');
        continue;
      }
      if (chip.soft) {
        option.hint = chip.reason.replace(/^Contains/, 'contains');
      } else if (matched === 'alias') {
        // Say why a food whose name does not contain the typed words is listed.
        const alias = (Array.isArray(via) && via[0]) || (food.aliases || []).find(a => matchesQuery(a, query));
        if (alias) option.hint = `also called ${alias}`;
      }
    }
    return arrangeOptions(options);
  }

  function suggestionEls() {
    return {
      input: body.querySelector('.remix-add-input'),
      list: body.querySelector('.remix-add-suggestions'),
    };
  }

  function closeSuggestions() {
    const { input, list } = suggestionEls();
    activeOption = -1;
    if (list) { list.hidden = true; list.innerHTML = ''; }
    if (input) {
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
    }
  }

  function updateSuggestions() {
    const { input, list } = suggestionEls();
    if (!input || !list || !current || !current.remix) return;
    const options = suggestionsFor(current, input.value);
    if (options.length === 0) { closeSuggestions(); return; }
    list.innerHTML = options.map((option, index) => `
      <button class="remix-add-option${option.blocked ? ' is-restricted' : ''}" type="button" role="option"
              id="remix-add-option-${index}" tabindex="-1" data-action="remix-add-option"
              data-value="${escapeAttr(option.value)}"${option.blocked ? ' aria-disabled="true"' : ''}>
        <span class="remix-add-option-name">${escapeHtml(option.label)}</span>
        ${option.hint ? `<span class="remix-add-option-hint muted">${escapeHtml(option.hint)}</span>` : ''}
      </button>`).join('');
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    highlightOption(-1);
  }

  function highlightOption(index) {
    const { input, list } = suggestionEls();
    if (!input || !list) return;
    activeOption = index;
    const options = Array.from(list.querySelectorAll('.remix-add-option'));
    options.forEach((el, i) => el.classList.toggle('is-active', i === index));
    if (index >= 0 && options[index]) {
      input.setAttribute('aria-activedescendant', options[index].id);
      options[index].scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  /* Arrow keys skip the greyed (restricted) rows: they cannot be chosen. */
  function moveOption(step) {
    const { list } = suggestionEls();
    if (!list || list.hidden) return;
    const options = Array.from(list.querySelectorAll('.remix-add-option'));
    const usable = options.map((el, i) => (el.getAttribute('aria-disabled') === 'true' ? -1 : i)).filter(i => i >= 0);
    if (usable.length === 0) return;
    const at = usable.indexOf(activeOption);
    const next = at === -1
      ? (step > 0 ? usable[0] : usable[usable.length - 1])
      : usable[(at + step + usable.length) % usable.length];
    highlightOption(next);
  }

  function chooseOption(optionEl) {
    if (!optionEl || optionEl.getAttribute('aria-disabled') === 'true' || !current || !current.remix) return;
    const value = optionEl.dataset.value;
    if (!value || current.remix.active.includes(value)) return;
    ui.addText = '';
    pendingFocusKey = 'remix-add';
    setDraft([...current.remix.active, value]);
  }

  // --- Delegated events ---

  body.addEventListener('click', (ev) => {
    if (!current || !(ev.target instanceof Element)) return;
    const el = ev.target.closest('[data-action]');
    if (!el || !body.contains(el) || el.disabled) return;
    const { remix } = current;
    switch (el.dataset.action) {
      case 'remix-mode':
        // Switching the axis drops any draft: the two lists are not interchangeable.
        if (remix && el.dataset.mode !== remix.mode) {
          ui.saveOpen = false;
          ui.addText = '';
          pendingFocusKey = `remix-mode:${el.dataset.mode}`;
          state.set({ remixMode: el.dataset.mode, mealDraft: null });
        }
        break;
      case 'remix-remove': {
        const value = el.closest('.remix-chip')?.dataset.value;
        if (!remix || !value) break;
        // A meal left without any category could not be plotted.
        if (remix.mode === 'category' && remix.active.length <= 1) break;
        const at = remix.active.indexOf(value);
        const neighbour = remix.active[at + 1] ?? remix.active[at - 1];
        pendingFocusKey = neighbour ? `chip:${neighbour}` : 'remix-add';
        setDraft(remix.active.filter(member => member !== value));
        break;
      }
      case 'remix-add-option':
        chooseOption(el);
        break;
      case 'remix-drop-restricted':
        if (remix) {
          const blocked = new Set(remix.chips.filter(chip => chip.blocked).map(chip => chip.value));
          const kept = remix.active.filter(member => !blocked.has(member));
          if (remix.mode === 'category' && kept.length === 0) break;
          pendingFocusKey = 'remix-add';
          setDraft(kept);
        }
        break;
      case 'remix-swap':
        if (remix && el.dataset.from && el.dataset.to) {
          const { from, to } = el.dataset;
          pendingFocusKey = `chip:${to}`;
          setDraft([...new Set(remix.active.map(member => (member === from ? to : member)))]);
        }
        break;
      case 'remix-reset':
        ui.saveOpen = false;
        state.set({ mealDraft: null });
        break;
      case 'remix-save-open':
        ui.saveOpen = true;
        ui.saveName = defaultRemixName(current.item);
        pendingFocusKey = 'remix-name';
        pendingSelectAll = true;
        scheduleRefresh();
        break;
      case 'remix-save-cancel':
        ui.saveOpen = false;
        pendingFocusKey = 'remix-save';
        scheduleRefresh();
        break;
      case 'remix-save-confirm':
        saveRemix();
        break;
      case 'copy-recipe':
        copyRecipe();
        break;
      case 'add-day':
        addSelectedToDay();
        break;
      case 'select-item':
        if (el.dataset.id) state.set({ selectedIngredientId: el.dataset.id });
        break;
      case 'select-meal':
        if (el.dataset.id) {
          // A change of level clears the selection, so the level goes first.
          if (state.get('viewLevel') !== 'meal') state.set({ viewLevel: 'meal' });
          state.set({ selectedIngredientId: el.dataset.id });
        }
        break;
      default:
        break;
    }
  });

  body.addEventListener('input', (ev) => {
    const el = ev.target;
    if (!(el instanceof HTMLInputElement)) return;
    if (el.classList.contains('remix-add-input')) {
      ui.addText = el.value;
      updateSuggestions();
    } else if (el.classList.contains('remix-name-input')) ui.saveName = el.value;
    else if (el.classList.contains('detail-day-servings')) {
      ui.dayServings = el.value;
      ui.dayInvalid = false;
      el.removeAttribute('aria-invalid');
    }
  });

  /* Escape is also the app-wide "clear the selection" key (scene/picking.js
   * listens on the document). Inside a field it should only back out of that
   * field, so those cases stop the event here. */
  body.addEventListener('keydown', (ev) => {
    const el = ev.target;
    if (!(el instanceof HTMLInputElement)) return;
    if (el.classList.contains('remix-name-input')) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        saveRemix();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        ui.saveOpen = false;
        pendingFocusKey = 'remix-save';
        scheduleRefresh();
      }
    } else if (el.classList.contains('remix-add-input')) {
      const { list } = suggestionEls();
      const open = !!list && !list.hidden;
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        if (!open) updateSuggestions();
        moveOption(ev.key === 'ArrowDown' ? 1 : -1);
      } else if (ev.key === 'Enter' && open) {
        ev.preventDefault();
        const options = Array.from(list.querySelectorAll('.remix-add-option'));
        chooseOption(options[activeOption] || options.find(o => o.getAttribute('aria-disabled') !== 'true'));
      } else if (ev.key === 'Escape' && open) {
        ev.preventDefault();
        ev.stopPropagation();
        closeSuggestions();
      }
    } else if (el.classList.contains('detail-day-servings') && ev.key === 'Enter') {
      ev.preventDefault();
      addSelectedToDay();
    }
  });

  /* Keep focus in the text box while a suggestion is pressed: otherwise the
   * box blurs first, the list closes, and the click lands on nothing. */
  body.addEventListener('mousedown', (ev) => {
    if (ev.target instanceof Element && ev.target.closest('.remix-add-suggestions')) ev.preventDefault();
  });

  body.addEventListener('focusout', (ev) => {
    const wrapper = ev.target instanceof Element ? ev.target.closest('.remix-add-wrapper') : null;
    if (!wrapper) return;
    setTimeout(() => {
      if (!wrapper.isConnected || wrapper.contains(document.activeElement)) return;
      closeSuggestions();
    }, 150);
  });

  showEmpty();
  if (state.get('selectedIngredientId')) scheduleRefresh();
}

// --- Markup ---

function renderEmptyHtml() {
  return `
    <div class="detail-empty">
      <p>Select a dot on the map or a row in the table to see its numbers.</p>
    </div>
  `;
}

function servingText(view) {
  const grams = formatGramAmount(servingGramsFor(view.item));
  const label = view.kind === 'meal' && view.item.serving_label ? String(view.item.serving_label) : '';
  return label ? `1 ${label}, ${grams}` : grams;
}

function tierHint(tier, settings) {
  if (tier === 'friendly') {
    return `Fits a keto day in a normal serving: at most ${settings.perItemNetCarbs} g net carbs per serving and not carb-dense.`;
  }
  if (tier === 'limit') {
    return `Fits in a measured amount: at most ${settings.perMealNetCarbs} g net carbs per serving.`;
  }
  return `Over ${settings.perMealNetCarbs} g net carbs per serving, or a carb-dense food from a high-carb category.`;
}

function mealOrigin(item) {
  if (item.isUserMade || item.source === 'user') return 'Your meal';
  if (item.source === 'cookbook') return 'Cookbook recipe';
  if (item.source === 'corpus' || item.source === 'corpus-titled') return 'Meal pattern from a recipe collection';
  return 'Meal';
}

function renderHeader(view) {
  const { item, kind, remix } = view;
  const formChip = item.form
    ? `<span class="detail-form-chip">${escapeHtml(item.form)}</span>`
    : '';
  const draftBadge = remix && remix.isDirty
    ? `<span class="detail-draft-badge" title="Unsaved remix">draft</span>`
    : '';

  let subtitleParts;
  if (kind === 'meal') {
    subtitleParts = [mealOrigin(item), item.cuisine];
  } else {
    subtitleParts = [item.food_group, item.category];
    if (item.subcategory && item.subcategory !== item.category) subtitleParts.push(item.subcategory);
  }
  const subtitle = subtitleParts.filter(Boolean).map(escapeHtml).join(' · ');

  // A meal's notes are its description, so they sit under the name where an
  // unfamiliar dish gets recognised; other items keep theirs for the end.
  const blurb = kind === 'meal' && item.notes
    ? `<p class="detail-blurb">${escapeHtml(item.notes)}</p>`
    : '';

  let badges = '';
  if (kind === 'meal') {
    if (view.diets.length > 0) {
      const chips = view.diets.map((key) => {
        const label = DIETS[key] ? DIETS[key].label : key;
        const title = key === 'keto'
          ? `At most ${view.settings.perMealNetCarbs} g net carbs per serving`
          : `Fits the ${label} rules as this meal is counted here`;
        return `<li class="detail-tag-chip detail-badge${key === 'keto' ? ' is-friendly' : ''}"
                    data-diet="${escapeAttr(key)}" title="${escapeAttr(title)}">${escapeHtml(label)}</li>`;
      }).join('');
      badges = `<ul class="detail-tags detail-badges" aria-label="Diets this meal fits">${chips}</ul>`;
    }
  } else {
    const label = KETO_TIER_LABELS[view.tier] || view.tier;
    badges = `
      <ul class="detail-tags detail-badges" aria-label="Keto fit">
        <li class="detail-tag-chip detail-badge is-${escapeAttr(view.tier)}" data-keto-tier="${escapeAttr(view.tier)}"
            title="${escapeAttr(tierHint(view.tier, view.settings))}">${escapeHtml(label)}</li>
      </ul>`;
  }

  const tags = Array.isArray(item.tags) ? item.tags : [];
  const tagChips = tags.length > 0
    ? `<ul class="detail-tags">${tags.map(t =>
        `<li class="detail-tag-chip">${escapeHtml(t)}</li>`).join('')}</ul>`
    : '';

  return `
    <header class="detail-header">
      <h2 class="detail-name">${escapeHtml(item.name)}${formChip}${draftBadge}</h2>
      <p class="detail-subtitle muted">${subtitle}</p>
      ${blurb}
      ${badges}
      ${tagChips}
    </header>`;
}

/* The selected item stays on screen as a dimmed ghost when a filter hides
 * it, so the first thing under the name says that it is hidden and why. */
function renderFilteredBanner(view) {
  if (!view.filteredOut) return '';
  const reasons = view.reasons.length > 0
    ? `<ul class="detail-filtered-reasons">${view.reasons.map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ul>`
    : '';
  return `
    <section class="detail-section detail-filtered-out">
      <header class="detail-filtered-head">
        <span class="detail-filtered-icon" aria-hidden="true">⚠</span>
        <strong>Filtered out of the current view</strong>
      </header>
      <p class="detail-filtered-blurb muted">
        This item doesn't pass your active filters or thresholds.
        Adjust them — or clear your selection — to remove the ghost dot.
      </p>
      ${reasons}
    </section>`;
}

function offMapText(view) {
  if (view.kind !== 'meal') return 'This food is not in the current view, which shows another level.';
  const where = 'This meal is not in the current view: another level is showing, or its source is switched off.';
  return isRemixable(view.item) ? `${where} Bring it into view to remix it.` : where;
}

function renderNotices(view) {
  const notice = view.ui.notice
    ? `<p class="detail-notice">${escapeHtml(view.ui.notice)}</p>`
    : '';
  const offMap = view.plotted
    ? ''
    : `<p class="detail-note detail-offmap-note" role="note">${escapeHtml(offMapText(view))}</p>`;
  const soft = view.softNotes
    .map(text => `<p class="detail-note detail-soft-note" role="note">${escapeHtml(text)}</p>`)
    .join('');
  return notice + offMap + soft;
}

function renderBasis(view) {
  const { basis, item } = view;
  if (!basis) return '';
  let label;
  let note;
  if (basis === 'recipe') {
    label = 'Recipe with gram quantities';
    note = view.servings > 1
      ? `Worked out from the ingredient weights below, divided into ${formatCount(view.servings)} servings.`
      : 'Worked out from the ingredient weights below.';
  } else if (basis === 'typical') {
    label = 'Estimate from typical servings';
    note = TYPICAL_NOTE;
  } else if (basis === 'draft') {
    label = 'Draft from the listed ingredients';
    note = 'Each ingredient under Remix counts at its typical serving size.';
  } else {
    label = 'Estimate from category averages';
    note = ESTIMATE_NOTE;
  }
  const href = safeLinkHref(item.url);
  const link = href
    ? `<p class="detail-basis-link"><a class="detail-recipe-link" href="${escapeAttr(href)}" target="_blank" rel="noopener">Open recipe</a></p>`
    : '';
  return `
    <section class="detail-section detail-basis" data-basis="${escapeAttr(basis)}">
      <p class="detail-basis-label"><strong>${escapeHtml(label)}</strong></p>
      <p class="detail-basis-note muted">${escapeHtml(note)}</p>
      ${link}
    </section>`;
}

function renderColorGroup(view) {
  const block = colorBlockEntries(view.item, view.scheme);
  const segments = block.entries.map(e => `
    <span class="detail-group-seg"
          style="flex: ${e.weight}; background: ${e.css};"
          title="${escapeAttr(e.name)} ${pct(e.weight)}"></span>`).join('');
  const legend = block.entries.map(e => `
    <li>
      <span class="detail-group-swatch" style="background: ${e.css};"></span>
      ${escapeHtml(e.name)} <span class="muted">${pct(e.weight)}</span>
    </li>`).join('');
  const ariaLabel = block.entries.map(e => `${e.name} ${pct(e.weight)}`).join(', ');
  return `
    <section class="detail-section">
      <h3 class="detail-section-title">${escapeHtml(block.title)}</h3>
      <div class="detail-group-bar" role="img" aria-label="${escapeAttr(ariaLabel)}">${segments}</div>
      <ul class="detail-group-legend">${legend}</ul>
    </section>`;
}

function renderNutrientRows(view) {
  const { item, unit } = view;
  const scale = scaleForItem(item, unit);
  const rows = NUTRIENT_FIELDS.map((field) => {
    const meta = NUTRIENT_META[field];
    if (!meta) return '';
    if (field === 'net_carbs') {
      /* The carb limit of a low-carb day is counted in net carbs, so this is
       * the row the eye should land on. */
      return `
      <tr class="detail-nutrient-primary" data-nutrient="net_carbs">
        <th scope="row" title="Carbs minus fiber and carbohydrate that is not absorbed (erythritol, allulose)">${escapeHtml(meta.label)}</th>
        <td><strong>${escapeHtml(meta.format(netCarbsPer100g(item) * scale))}</strong></td>
      </tr>`;
    }
    const saltNote = field === 'sodium' && view.beforeSalting
      ? ` <span class="detail-salt-note muted" title="${escapeAttr(BEFORE_SALTING_TITLE)}">before salting</span>`
      : '';
    return `
      <tr data-nutrient="${escapeAttr(field)}">
        <th scope="row">${escapeHtml(meta.label)}</th>
        <td>${escapeHtml(meta.format((+item[field] || 0) * scale))}${saltNote}</td>
      </tr>`;
  }).join('');

  /* Potassium and magnesium are known for part of the food list only. A
   * single food shows its own value; a gram recipe shows a total with how
   * many of its ingredients it covers; an estimate shows nothing, because a
   * category average of a partly known value is not a number worth printing. */
  let optionalRows = '';
  if (view.kind === 'ingredient') {
    optionalRows = OPTIONAL_NUTRIENT_FIELDS.map((field) => {
      const meta = OPTIONAL_NUTRIENT_META[field];
      if (!meta || !Number.isFinite(item[field])) return '';
      return `
      <tr class="detail-nutrient-optional" data-nutrient="${escapeAttr(field)}">
        <th scope="row">${escapeHtml(meta.label)}</th>
        <td>${escapeHtml(meta.format(item[field] * scale))}</td>
      </tr>`;
    }).join('');
  } else if (view.basis === 'recipe' && item.micronutrients && item.isEstimate !== true) {
    const servingGrams = servingGramsFor(item);
    optionalRows = OPTIONAL_NUTRIENT_FIELDS.map((field) => {
      const meta = OPTIONAL_NUTRIENT_META[field];
      const total = item.micronutrients[field];
      if (!meta || !total || !(total.known > 0) || !Number.isFinite(total.mg)) return '';
      // The stored total is for one serving.
      const value = unit === 'serving' ? total.mg : (servingGrams > 0 ? total.mg * 100 / servingGrams : 0);
      return `
      <tr class="detail-nutrient-optional" data-nutrient="${escapeAttr(field)}">
        <th scope="row">${escapeHtml(meta.label)}</th>
        <td>${escapeHtml(meta.format(value))}
          <span class="detail-coverage muted">from ${formatCount(total.known)} of ${countOf(total.total, 'ingredient')}</span></td>
      </tr>`;
    }).join('');
  }

  /* What is left of 100 g after protein, fat and carbs: mostly water. Skipped
   * for drinks, where it would just restate that they are water. */
  let remainderRow = '';
  if (item.food_group !== 'Beverages') {
    const remainder = 100 - (+item.protein || 0) - (+item.fat || 0) - (+item.carbs || 0);
    if (remainder > 1) {
      const basis = unit === 'serving' ? 'per serving' : 'per 100 g';
      remainderRow = `
      <tr class="detail-nutrient-remainder">
        <th scope="row" title="Water plus anything not in protein/fat/carbs">Water / other</th>
        <td>~${Math.round(remainder * scale)}g <span class="muted">${basis}</span></td>
      </tr>`;
    }
  }
  return rows + optionalRows + remainderRow;
}

function renderEnergy(view) {
  const { item } = view;
  const split = energySplit(item);
  const macroKcal = 9 * (+item.fat || 0) + 4 * (+item.protein || 0) + 4 * netCarbsPer100g(item);
  const kcal = +item.calories || 0;
  /* Alcohol carries energy that is in none of the three shares; without
   * this line a glass of wine would read as "100% net carbs". */
  const alcoholNote = (item.contains || []).includes('alcohol') && kcal > 0 && macroKcal < 0.5 * kcal
    ? `<p class="detail-energy-note muted">Most of the calories here come from alcohol, which is not one of these shares.</p>`
    : '';
  if (!split) return alcoholNote ? `<div class="detail-energy">${alcoholNote}</div>` : '';

  const shares = roundedShares(ENERGY_PARTS.map(part => split[part.key]));
  const summary = ENERGY_PARTS.map((part, i) => `${part.label.toLowerCase()} ${shares[i]}%`).join(', ');
  const segments = ENERGY_PARTS.map((part, i) => (split[part.key] > 0 ? `
      <span class="detail-group-seg detail-energy-seg" data-part="${part.key}"
            style="flex: ${split[part.key]}; background: ${part.css};"
            title="${part.label} ${shares[i]}%"></span>` : '')).join('');
  const legend = ENERGY_PARTS.map((part, i) => `
      <li data-part="${part.key}">
        <span class="detail-group-swatch" style="background: ${part.css};"></span>
        ${part.label} <span class="muted">${shares[i]}%</span>
      </li>`).join('');
  return `
    <div class="detail-energy" title="Fat is counted at 9 kcal per gram, protein and net carbs at 4.">
      <h4 class="detail-section-title detail-energy-title">Share of energy</h4>
      <div class="detail-group-bar detail-energy-bar" role="img" aria-label="Share of energy: ${escapeAttr(summary)}">${segments}</div>
      <ul class="detail-group-legend detail-energy-legend">${legend}</ul>
      ${alcoholNote}
    </div>`;
}

function renderBudget(view) {
  const net = netCarbsPerServing(view.item);
  /* An estimate, a draft and the average of a whole category are not precise
   * to a tenth of a gram, and should not read as if they were. */
  const rough = view.basis === 'estimate' || view.basis === 'draft' || view.basis === 'typical'
    || view.kind === 'category';
  return `
    <p class="detail-budget">${rough ? 'About ' : ''}<strong>${formatGramAmount(net)}</strong> net carbs per serving
      <span class="muted">(${escapeHtml(servingText(view))})</span>
      = <strong>${formatShareOfDay(net / view.dailyTarget)}</strong> of ${formatLimitGrams(view.dailyTarget)} a day</p>`;
}

function renderAddToDay(view) {
  if (!view.canAddToDay) return '';
  const { ui, remix } = view;
  /* The day plan refers to a meal by id, and a draft has no id of its own:
   * adding now would put the unedited meal on the plan, with other numbers
   * than the ones on screen. */
  const draftBlocks = !!(remix && remix.hasDraft);
  let status = '';
  if (draftBlocks) status = 'Save or reset your remix first: an unsaved draft cannot be added to a day.';
  else if (ui.dayInvalid) status = `Enter a number of servings above 0, up to ${DAY_SERVINGS_MAX}.`;
  else if (ui.dayNotice) status = ui.dayNotice;
  const total = view.dayCount > 0
    ? `<p class="detail-day-total muted">On today's plan: ${countOf(view.dayCount, 'serving')}.</p>`
    : '';
  return `
    <div class="detail-day">
      <label class="detail-day-label">
        <span>Servings</span>
        <input class="input detail-day-servings" type="number" inputmode="decimal"
               min="0.25" max="${DAY_SERVINGS_MAX}" step="0.25" value="${escapeAttr(ui.dayServings)}"
               data-focus-key="day-servings"${ui.dayInvalid ? ' aria-invalid="true"' : ''}>
      </label>
      <button class="btn detail-day-add" type="button" data-action="add-day" data-focus-key="day-add"
              ${draftBlocks ? 'disabled' : ''}>Add to today</button>
      ${status ? `<p class="detail-day-status${ui.dayInvalid ? ' is-error' : ''}">${escapeHtml(status)}</p>` : ''}
      ${total}
    </div>`;
}

function renderNutrients(view) {
  const title = view.unit === 'serving' ? `Per serving (${servingText(view)})` : 'Per 100 g';
  return `
    <section class="detail-section detail-nutrition">
      <h3 class="detail-section-title">${escapeHtml(title)}</h3>
      <table class="detail-nutrients">
        <tbody>${renderNutrientRows(view)}</tbody>
      </table>
      ${renderEnergy(view)}
      ${renderBudget(view)}
      ${renderAddToDay(view)}
    </section>`;
}

function renderSwaps(view) {
  const mealSwaps = view.mealSwaps || [];
  if (view.swaps.length === 0 && mealSwaps.length === 0) return '';
  const scale = (food) => scaleForItem(food, view.unit);
  const basis = view.unit === 'serving' ? 'per serving' : 'per 100 g';
  /* A recipe is quoted per serving whatever the unit: per 100 g of a loaf
   * says little about a slice. */
  const recipes = mealSwaps.map(meal => `
      <li>
        <button class="detail-swap-meal" type="button" data-action="select-meal" data-id="${escapeAttr(meal.id)}"
                data-focus-key="swap-meal:${escapeAttr(meal.id)}" title="Open the recipe ${escapeAttr(meal.name)}">
          <span class="detail-swap-name">${escapeHtml(meal.name)} <span class="detail-swap-kind muted">recipe</span></span>
          <span class="detail-swap-carbs muted">${formatGramAmount(netCarbsPerServing(meal))} net carbs per serving</span>
        </button>
      </li>`).join('');
  const rows = view.swaps.map(food => `
      <li>
        <button class="detail-swap" type="button" data-action="select-item" data-id="${escapeAttr(food.id)}"
                data-focus-key="swap:${escapeAttr(food.id)}" title="Show ${escapeAttr(food.name)}">
          <span class="detail-swap-name">${escapeHtml(food.name)}</span>
          <span class="detail-swap-carbs muted">${formatGramAmount(netCarbsPer100g(food) * scale(food))} net carbs ${basis}</span>
        </button>
      </li>`).join('');
  return `
    <section class="detail-section detail-swaps">
      <h3 class="detail-section-title">Lower-carb swaps</h3>
      ${rows ? `<ul class="detail-swap-list">${rows}</ul>` : ''}
      ${recipes ? `<p class="detail-swap-heading muted">Recipes to make instead</p><ul class="detail-swap-list detail-swap-meals">${recipes}</ul>` : ''}
    </section>`;
}

function renderRecipe(view) {
  if (!listsGrams(view.basis)) return '';
  const { item, recipe, servings } = view;
  const rows = recipe.map((row) => {
    const { blocked, soft, reason } = row.flag;
    const flagged = blocked || soft;
    const name = row.ingredient
      ? escapeHtml(row.ingredient.name)
      : `${escapeHtml(row.ingredientId)} <span class="muted">(not in the food list)</span>`;
    return `
      <li class="detail-recipe-row${blocked ? ' is-restricted' : ''}${soft ? ' is-soft' : ''}"${flagged ? ` title="${escapeAttr(reason)}"` : ''}>
        <span class="detail-recipe-name">${flagged ? '<span class="detail-flag" aria-hidden="true">⚠</span> ' : ''}${name}${
          flagged ? `<span class="sr-only"> (${escapeHtml(reason)})</span>` : ''}</span>
        <span class="detail-recipe-grams">${formatGramAmount(row.grams)}</span>
      </li>`;
  }).join('');

  const each = servingText(view);
  const yieldLine = servings > 1
    ? `Whole recipe; makes ${formatCount(servings)} servings (${each} each).`
    : `Whole recipe; one serving (${each}).`;

  let action = '';
  if (item.kind === 'exact') {
    action = `
      <div class="detail-recipe-actions">
        <button class="btn detail-copy-recipe" type="button" data-action="copy-recipe" data-focus-key="copy-recipe"
                ${recipe.some(row => row.grams > 0) ? '' : 'disabled'}>Copy to Your meals</button>
        <p class="detail-recipe-hint muted">A copy can be changed: swap ingredients or adjust amounts under Your meals.</p>
      </div>`;
  } else if (item.isUserMade || item.source === 'user') {
    action = `<p class="detail-recipe-hint muted">Change its ingredients and amounts under Your meals, in the left panel.</p>`;
  }

  return `
    <section class="detail-section detail-recipe">
      <h3 class="detail-section-title">Ingredients</h3>
      <p class="detail-recipe-yield muted">${escapeHtml(yieldLine)}</p>
      ${rows ? `<ul class="detail-recipe-list">${rows}</ul>` : '<p class="muted">No ingredients listed.</p>'}
      ${action}
    </section>`;
}

function renderRemix(view) {
  const { remix, ui } = view;
  if (!remix) return '';
  const isIng = remix.mode === 'ingredient';
  const noun = isIng ? 'ingredient' : 'category';
  const nounPlural = isIng ? 'ingredients' : 'categories';

  /* A meal with no category at all cannot be plotted, so its dot (and with it
   * this panel) would vanish under the user's hands: the last category stays
   * until another one is added. An emptied ingredient list is harmless, the
   * meal just keeps its own numbers. */
  const lastCategory = !isIng && remix.chips.length === 1;
  const chips = remix.chips.map((chip) => {
    const flagged = chip.blocked || chip.soft;
    return `
    <span class="remix-chip${chip.blocked ? ' is-restricted' : ''}${chip.soft ? ' is-soft' : ''}" role="listitem"
          data-value="${escapeAttr(chip.value)}"${flagged ? ` title="${escapeAttr(chip.reason)}"` : ''}>
      ${flagged ? '<span class="detail-flag" aria-hidden="true">⚠</span>' : ''}
      <span class="remix-chip-label">${escapeHtml(chip.label)}</span>
      ${flagged ? `<span class="sr-only"> (${escapeHtml(chip.reason)})</span>` : ''}
      <button class="remix-chip-remove" type="button" data-action="remix-remove"
              data-focus-key="chip:${escapeAttr(chip.value)}" aria-label="Remove ${escapeAttr(chip.label)}"
              ${lastCategory ? 'disabled title="A meal needs at least one category: add another one first"' : 'title="Remove"'}>×</button>
    </span>`;
  }).join('');

  /* A meal saved from Categories mode, and some shipped patterns, name no
   * specific ingredient: say so, where an empty list would look broken. */
  let emptyText = `No ${nounPlural} left: add one below.`;
  if (isIng && remix.original.length === 0 && !remix.hasDraft) {
    emptyText = 'This meal lists no specific ingredients. Add one below, or switch to Categories.';
  }
  const chipList = chips
    ? `<div class="remix-chips" role="list">${chips}</div>`
    : `<p class="remix-chips remix-chips-empty muted">${emptyText}</p>`;

  const modeButton = (mode, label) => `
      <button type="button" class="seg-btn seg-btn-sm${remix.mode === mode ? ' is-active' : ''}"
              data-action="remix-mode" data-mode="${mode}" data-focus-key="remix-mode:${mode}"
              aria-pressed="${remix.mode === mode ? 'true' : 'false'}">${label}</button>`;

  const blockedCount = remix.chips.filter(chip => chip.blocked).length;
  // Not offered where it would take the last category away (see above).
  const canDropBlocked = isIng || blockedCount < remix.chips.length;
  const restrictedLine = blockedCount > 0 ? `
      <p class="remix-restricted-note">
        ${blockedCount === 1 ? `One ${noun} is` : `${blockedCount} ${nounPlural} are`} excluded by your dietary restrictions.
        ${canDropBlocked
          ? `<button class="btn-link" type="button" data-action="remix-drop-restricted">Remove ${blockedCount === 1 ? 'it' : 'them'}</button>`
          : ''}
      </p>` : '';

  /* The first ingredient edit switches the meal from category averages to
   * the listed ingredients at their own serving sizes, which moves calories
   * and carbs for reasons that have nothing to do with the edit. */
  const draftNote = isIng && remix.hasDraft
    ? `<p class="detail-note remix-draft-note" role="note">${escapeHtml(DRAFT_NOTE)}</p>`
    : '';

  const swaps = remix.swaps.map(swap => `
      <li>
        <span class="muted">Instead of ${escapeHtml(swap.fromName)}:</span>
        ${swap.to.map(food => `
        <button class="btn-link remix-swap" type="button" data-action="remix-swap"
                data-from="${escapeAttr(swap.from)}" data-to="${escapeAttr(food.id)}">${escapeHtml(food.name)}</button>`).join(' ')}
      </li>`).join('');
  const swapBlock = swaps
    ? `<div class="remix-swaps"><h4 class="detail-section-title">Lower-carb swaps</h4><ul class="remix-swap-list">${swaps}</ul></div>`
    : '';

  const canSave = remix.isDirty && remix.active.length > 0;
  let saveTitle = 'Save this version as a new meal of your own';
  if (remix.active.length === 0) saveTitle = `A meal needs at least one ${noun}`;
  else if (!remix.isDirty) saveTitle = `Change the ${nounPlural} above to enable`;
  const actions = ui.saveOpen && canSave ? `
      <div class="remix-save-form">
        <label class="remix-name-label">
          <span>Name for your meal</span>
          <input class="input remix-name-input" type="text" autocomplete="off" maxlength="120"
                 value="${escapeAttr(ui.saveName)}" data-focus-key="remix-name">
        </label>
        <div class="remix-save-buttons">
          <button class="btn btn-primary remix-save-confirm" type="button" data-action="remix-save-confirm">Save</button>
          <button class="btn remix-save-cancel" type="button" data-action="remix-save-cancel">Cancel</button>
        </div>
      </div>` : `
      <button class="btn remix-save" type="button" data-action="remix-save-open" data-focus-key="remix-save"
              ${canSave ? '' : 'disabled'} title="${escapeAttr(saveTitle)}">Save as new meal</button>`;

  return `
    <section class="detail-section detail-remix">
      <header class="remix-header">
        <h3 class="detail-section-title">Remix</h3>
        ${remix.hasDraft
          ? `<button class="remix-reset btn-link" type="button" data-action="remix-reset" title="Revert to the original">Reset</button>`
          : ''}
      </header>
      <div class="remix-mode-toggle seg-group" role="group" aria-label="Remix by ingredient or category">
        ${modeButton('ingredient', 'Ingredients')}
        ${modeButton('category', 'Categories')}
      </div>
      <p class="remix-blurb muted">
        ${isIng
          ? 'Swap the specific ingredients this meal uses. The dot shifts live; save your version to keep it.'
          : "Swap this meal's broad category set. The dot shifts live; save your version to keep it."}
      </p>
      ${draftNote}
      ${chipList}
      ${restrictedLine}
      ${swapBlock}
      <div class="remix-add-wrapper">
        <input class="input remix-add-input" type="text" role="combobox" autocomplete="off"
               aria-autocomplete="list" aria-expanded="false" aria-controls="remix-add-suggestions"
               placeholder="Add ${isIng ? 'an ingredient' : 'a category'}…" value="${escapeAttr(ui.addText)}"
               aria-label="Add ${isIng ? 'an ingredient' : 'a category'}" data-focus-key="remix-add">
        <div class="remix-add-suggestions" id="remix-add-suggestions" hidden role="listbox"></div>
      </div>
      <div class="remix-actions">${actions}</div>
    </section>`;
}

function renderExamples(view) {
  const { item, kind, basis } = view;
  if (!Array.isArray(item.examples) || item.examples.length === 0) return '';
  // A recipe or an ingredient draft already lists its foods by name above.
  if (listsGrams(basis) || basis === 'draft') return '';
  const title = kind === 'meal' ? 'Categories counted' : 'Examples';
  const list = item.examples.slice(0, 12).map(e => `<li>${escapeHtml(e)}</li>`).join('');
  return `
    <section class="detail-section">
      <h3 class="detail-section-title">${title}</h3>
      <ul class="detail-examples">${list}</ul>
    </section>`;
}

function renderItemHtml(view) {
  const { item, kind } = view;
  const notes = item.notes && kind !== 'meal' ? `
    <section class="detail-section">
      <h3 class="detail-section-title">Notes</h3>
      <p class="detail-notes">${escapeHtml(item.notes)}</p>
    </section>` : '';
  return [
    renderHeader(view),
    renderFilteredBanner(view),
    renderNotices(view),
    renderBasis(view),
    renderColorGroup(view),
    renderNutrients(view),
    renderSwaps(view),
    renderRecipe(view),
    renderRemix(view),
    renderExamples(view),
    notes,
  ].join('\n');
}
