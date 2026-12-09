/* "Your meals": the left-rail section where the user builds meals by weight.
 *
 * Two shapes of user meal are listed:
 *   - gram meals  { ingredients: [{ ingredientId, grams }], servings, yield_grams }
 *     — weights, servings and finished weight are edited here;
 *   - category meals (a Remix saved from the detail panel)
 *     { ingredient_categories: [...] } — the category list is read-only.
 * Both carry a name, a description (`notes`) and free-form tags.
 *
 * A card is created once per meal and then updated in place. Rebuilding the
 * list on every state change replaced the gram slider under the pointer on
 * its first `input` event, which ended the drag, and dropped keyboard focus
 * after every edit. So a weight is previewed on the card while its control
 * is moving and written to the state only when the control reports `change`.
 *
 * Every figure on a card comes from aggregateUserMeal — the function behind
 * the map and the detail panel — so the three cannot disagree.
 */

import { createRailSection } from './left-rail.js';
import { escapeHtml, escapeAttr } from '../util/dom.js';
import { aggregateUserMeal } from '../core/aggregations.js';
import { energySplit, netCarbsPer100g, netCarbsPerServing, perServing } from '../core/keto.js';
import { searchItems } from '../core/text-match.js';
import { passingIngredientIds, DIETARY_RESTRICTIONS, containsTagText } from '../core/restrictions.js';
import { addToDay, dayEntries, splitPercents } from '../core/day-plan.js';
import {
  NUTRIENT_META, OPTIONAL_NUTRIENT_FIELDS, OPTIONAL_NUTRIENT_META, servingGramsFor,
} from '../data/schema.js';

const GRAMS_MIN = 0.1;
const GRAMS_MAX = 5000;
const SERVINGS_MAX = 100;
const YIELD_MAX = 50000;
export const SUGGESTION_CAP = 8;
/* Matches are ranked first and the ones that cannot be picked set aside
 * after, so more than the visible number has to be asked for. */
export const SUGGESTION_SCAN = 40;
/* How many options that cannot be picked keep a place in a full list. */
const GREYED_KEPT = 2;
const SLIDER_STOPS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, GRAMS_MAX];

/* Which cards are collapsed. Session-only: saving it with the meals would
 * write the whole meal list to storage on every toggle. */
const collapsedMeals = new Set();

let pickerCount = 0;

// --- Reading stored values ---
//
// Meals come from localStorage or an imported file, so a field may hold
// anything. Stored numbers are read as they are (no rounding: the card must
// total exactly what the map plots); a value the user types is clamped.

function toNumber(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return NaN;
}

function readGrams(value) {
  const n = toNumber(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function readServings(value) {
  const n = toNumber(value);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

function readYield(value) {
  const n = toNumber(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function clampGrams(value) {
  const n = toNumber(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(GRAMS_MAX, Math.max(GRAMS_MIN, Math.round(n * 10) / 10));
}

function clampServings(value) {
  const n = toNumber(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(SERVINGS_MAX, Math.max(1, Math.round(n * 100) / 100));
}

function clampYield(value) {
  const n = toNumber(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(YIELD_MAX, Math.max(GRAMS_MIN, Math.round(n * 10) / 10));
}

function readMeals(state) {
  const meals = state.get('userMeals');
  return Array.isArray(meals)
    ? meals.filter(meal => meal && typeof meal === 'object' && meal.id != null && meal.id !== '')
    : [];
}

function cleanIngredients(list) {
  return Array.isArray(list)
    ? list.filter(entry => entry && typeof entry === 'object').map(entry => ({
        ...entry,
        ingredientId: String(entry.ingredientId == null ? '' : entry.ingredientId),
        grams: readGrams(entry.grams),
      }))
    : [];
}

/* Which card a record gets. A gram list wins over a category list when a
 * record carries both, as it does in aggregateUserMeal: the weights are what
 * the user stated. (A saved category remix has `ingredients: []`.) */
function isCategoryShape(meal) {
  const hasGrams = Array.isArray(meal.ingredients) && meal.ingredients.length > 0;
  return !hasGrams && Array.isArray(meal.ingredient_categories) && meal.ingredient_categories.length > 0;
}

/** True unless the aggregate says its numbers come from weighed ingredients. */
export function isEstimate(agg) {
  return !agg || agg.isEstimate !== false;
}

/* `amounts` on a gram meal whose weights nobody chose: an ingredient remix
 * saved from the detail panel, each food at its typical serving. Such a meal
 * counts as an estimate until the user changes one of its weights here. */
export const TYPICAL_AMOUNTS = 'typical';

function hasTypicalAmounts(meal) {
  return !!meal && meal.amounts === TYPICAL_AMOUNTS;
}

/* What the "estimate" mark on a card stands for, which depends on how the
 * numbers were reached. */
function estimateTitle(agg) {
  return agg && (agg.kind === 'ingredient' || Array.isArray(agg.ingredients) && agg.ingredients.length > 0)
    ? 'Each ingredient is counted at its typical serving: nobody weighed these amounts'
    : 'Worked out from the average of each category, not from weighed ingredients';
}

function viewOf(meal) {
  const category = isCategoryShape(meal);
  return {
    name: meal.name == null ? '' : String(meal.name),
    notes: typeof meal.notes === 'string' ? meal.notes : '',
    tags: Array.isArray(meal.tags) ? meal.tags.filter(tag => typeof tag === 'string' && tag !== '') : [],
    categories: category ? meal.ingredient_categories.filter(name => typeof name === 'string') : [],
    ingredients: category ? [] : cleanIngredients(meal.ingredients),
    servings: readServings(meal.servings),
    yieldGrams: readYield(meal.yield_grams),
  };
}

// --- Formatting ---

/** A number as the user would type it: at most two decimals, no trailing zeros. */
export function formatPlain(value) {
  return String(Math.round(value * 100) / 100);
}

export function formatWeight(grams) {
  return `${grams >= 100 ? Math.round(grams) : formatPlain(Math.round(grams * 10) / 10)} g`;
}

function formatNutrient(nutrient, value) {
  return NUTRIENT_META[nutrient].format(value);
}

/**
 * The share-of-energy line: a three-part bar and the percentages in words.
 * `split` is energySplit()'s result; returns '' when there is no energy.
 */
export function energySplitHtml(split) {
  const pct = splitPercents(split);
  if (!pct) return '';
  const parts = [['fat', 'fat', pct.fat], ['protein', 'protein', pct.protein], ['carbs', 'net carbs', pct.carbs]];
  const label = parts.map(([, word, value]) => `${word} ${value}%`).join(', ');
  return `
    <div class="energy-split" data-fat="${pct.fat}" data-protein="${pct.protein}" data-carbs="${pct.carbs}">
      <div class="energy-split-bar" role="img" aria-label="Share of energy: ${escapeAttr(label)}">
        ${parts.map(([key, , value]) => `<span class="energy-split-seg is-${key}" style="flex-grow: ${value}"></span>`).join('')}
      </div>
      <p class="energy-split-text">
        <span class="energy-split-lead">Energy</span>
        ${parts.map(([key, word, value]) => `<span class="energy-split-part"><span class="energy-split-key is-${key}" aria-hidden="true"></span>${escapeHtml(word)} ${value}%</span>`).join('')}
      </p>
    </div>`;
}

/** The per-serving block of a card, or `emptyText` when there is nothing to total. */
function statsHtml(agg, emptyText) {
  if (!agg) return `<p class="meal-stats-empty muted">${escapeHtml(emptyText)}</p>`;
  const servingGrams = servingGramsFor(agg);
  const servings = readServings(agg.servings);
  const stats = [
    ['calories', perServing(agg, 'calories')],
    ['net_carbs', netCarbsPerServing(agg)],
    ['fat', perServing(agg, 'fat')],
    ['protein', perServing(agg, 'protein')],
  ];
  const cells = stats.map(([nutrient, value]) => `
      <div class="meal-stat" data-stat="${nutrient}" data-value="${escapeAttr(String(value))}">
        <dt>${escapeHtml(NUTRIENT_META[nutrient].label)}</dt>
        <dd>${escapeHtml(formatNutrient(nutrient, value))}</dd>
      </div>`).join('');

  const micro = agg.micronutrients && typeof agg.micronutrients === 'object'
    ? OPTIONAL_NUTRIENT_FIELDS
        .filter(field => agg.micronutrients[field] && agg.micronutrients[field].known > 0)
        .map((field) => {
          const { mg, known, total } = agg.micronutrients[field];
          const meta = OPTIONAL_NUTRIENT_META[field];
          return `<span class="meal-stat-micro" data-stat="${field}" data-value="${escapeAttr(String(mg))}">${escapeHtml(meta.label)} ${escapeHtml(meta.format(mg))} <span class="muted">(from ${escapeHtml(String(known))} of ${escapeHtml(String(total))} ingredients)</span></span>`;
        })
    : [];

  const weight = `Total weight ${formatWeight(servingGrams * servings)}`
    + (servings > 1 ? ` · ${formatPlain(servings)} servings` : '');
  // A copied recipe says what a serving is ("slice"); the detail panel words it the same way.
  const servingName = typeof agg.serving_label === 'string' ? agg.serving_label.trim() : '';
  const servingText = servingName ? `1 ${servingName}, ${formatWeight(servingGrams)}` : formatWeight(servingGrams);

  return `
    <p class="meal-stats-head">
      <span class="meal-stats-title">Per serving</span>
      <span class="meal-stats-serving muted" data-serving-grams="${escapeAttr(String(servingGrams))}">${escapeHtml(servingText)}</span>
      ${isEstimate(agg) ? `<span class="meal-stats-note" title="${escapeAttr(estimateTitle(agg))}">estimate</span>` : ''}
    </p>
    <dl class="meal-stats-grid">${cells}</dl>
    ${energySplitHtml(energySplit(agg))}
    ${micro.length > 0 ? `<p class="meal-stats-micros">${micro.join(' ')}</p>` : ''}
    <p class="meal-stats-weight muted" data-total-grams="${escapeAttr(String(servingGrams * servings))}">${escapeHtml(weight)}</p>`;
}

// --- Dietary restrictions, as they bear on a single ingredient ---

/** One line per active restriction this ingredient breaks, e.g. "Halal (contains pork)". */
export function restrictionReasons(ingredient, activeKeys) {
  const contains = new Set(ingredient && Array.isArray(ingredient.contains) ? ingredient.contains : []);
  const out = [];
  for (const key of Array.isArray(activeKeys) ? activeKeys : []) {
    const rule = DIETARY_RESTRICTIONS.find(r => r.key === key);
    if (!rule) continue;
    const hit = rule.excludes.filter(tag => contains.has(tag));
    if (hit.length > 0) out.push(`${rule.label} (contains ${hit.map(containsTagText).join(', ')})`);
  }
  return out;
}

function restrictionNote(ingredient, activeKeys) {
  const reasons = restrictionReasons(ingredient, activeKeys);
  return reasons.length > 0 ? reasons.join('; ') : 'Excluded by your dietary restrictions';
}

// --- Suggestion lists: the add-ingredient box, the day plan, the detail panel's Remix ---

/**
 * A suggestion for one ingredient. `via` is what searchItems reports for the
 * match: the other names of the food that the typed words were found in.
 * With restrictions active, `allowed` is the set from passingIngredientIds;
 * an ingredient outside it is listed but cannot be picked, with the
 * restriction that rules it out as its sub-line.
 */
export function ingredientOption(ingredient, { via = [], allowed = null, restrictions = [] } = {}) {
  const restricted = !!allowed && !allowed.has(ingredient.id);
  const details = [];
  // Say which other name matched, so "zoodles" listing Zucchini explains itself.
  const otherNames = (Array.isArray(via) ? via : []).filter(name => typeof name === 'string' && name !== '');
  if (otherNames.length > 0) details.push(`also: ${otherNames.join(', ')}`);
  if (restricted) {
    details.push(restrictionNote(ingredient, restrictions));
  } else {
    details.push(`${formatWeight(servingGramsFor(ingredient))} serving`);
    details.push(`${formatNutrient('net_carbs', netCarbsPerServing(ingredient))} net carbs`);
  }
  return {
    kind: 'ingredient',
    id: ingredient.id,
    label: ingredient.name,
    sub: details.join(' · '),
    disabled: restricted,
    restricted,
    title: restricted ? 'Hidden by your dietary restrictions' : '',
  };
}

/**
 * The options a suggestion list shows, from options in ranking order (best
 * match first). What can be picked comes first. An option that cannot be
 * picked keeps a place when it would have been in view anyway: with Vegan
 * on, typing "butter" must still list Butter, greyed, with the reason, or
 * the food simply looks absent from the data. A full list holds at most
 * GREYED_KEPT of them.
 */
export function arrangeOptions(ranked) {
  const pickable = ranked.filter(option => !option.disabled);
  const greyed = ranked.filter(option => option.disabled);
  const inView = ranked.slice(0, SUGGESTION_CAP).filter(option => option.disabled).length;
  const shown = pickable.slice(0, SUGGESTION_CAP - Math.min(inView, GREYED_KEPT));
  return [...shown, ...greyed.slice(0, SUGGESTION_CAP - shown.length)];
}

function ingredientOptions(query, ingredients, restrictions) {
  const allowed = passingIngredientIds(ingredients, restrictions);
  return arrangeOptions(searchItems(ingredients, query, { limit: SUGGESTION_SCAN })
    .map(hit => ingredientOption(hit.item, { via: hit.via, allowed, restrictions })));
}

function optionHtml(option, id, index) {
  const flags = `${option.disabled ? ' is-disabled' : ''}${option.restricted ? ' is-restricted' : ''}`;
  return `
    <button type="button" class="meal-add-option${flags}" role="option"
            id="${escapeAttr(id)}" data-index="${index}" tabindex="-1" aria-selected="false"
            data-kind="${escapeAttr(option.kind || '')}" data-ref-id="${escapeAttr(option.id == null ? '' : option.id)}"
            ${option.disabled ? 'aria-disabled="true"' : ''}
            ${option.title ? `title="${escapeAttr(option.title)}"` : ''}>
      <span class="meal-add-option-name">${escapeHtml(option.label)}</span>
      ${option.sub ? `<span class="meal-add-option-sub">${escapeHtml(option.sub)}</span>` : ''}
    </button>`;
}

/**
 * Turn a text box and the element after it into a combobox.
 *   input, list          siblings inside one wrapper element
 *   getOptions(query)    → [{ id, label, sub, disabled, restricted, title }]
 *                        (`disabled`: listed but cannot be picked;
 *                        `restricted`: the reason is a dietary restriction)
 *   onPick(option)       called for an option that is not disabled
 * Arrow keys move through the options, Enter picks, Escape closes; focus
 * stays in the text box throughout, so several items can be added in a row.
 */
export function attachPicker({ input, list, getOptions, onPick, emptyText = 'No matches.' }) {
  const wrapper = input.parentElement;
  pickerCount += 1;
  const listId = `meal-picker-${pickerCount}`;
  list.id = listId;
  list.setAttribute('role', 'listbox');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', listId);
  input.setAttribute('aria-expanded', 'false');

  let options = [];
  let active = -1;

  function close() {
    options = [];
    active = -1;
    list.hidden = true;
    list.innerHTML = '';
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function paintActive() {
    input.removeAttribute('aria-activedescendant');
    list.querySelectorAll('.meal-add-option').forEach((el, index) => {
      const on = index === active;
      el.classList.toggle('is-active', on);
      el.setAttribute('aria-selected', String(on));
      if (on) {
        input.setAttribute('aria-activedescendant', el.id);
        el.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  function refresh() {
    const query = input.value.trim();
    if (!query) { close(); return; }
    options = getOptions(query) || [];
    active = options.findIndex(option => !option.disabled);
    list.innerHTML = options.length === 0
      ? `<p class="meal-add-empty muted">${escapeHtml(emptyText)}</p>`
      : options.map((option, index) => optionHtml(option, `${listId}-${index}`, index)).join('');
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    // The list hangs below the box and can fall outside the rail's scroll area.
    list.scrollIntoView({ block: 'nearest' });
    paintActive();
  }

  function move(delta) {
    const count = options.length;
    const from = active < 0 ? (delta > 0 ? -1 : 0) : active;
    for (let step = 1; step <= count; step += 1) {
      const index = (((from + delta * step) % count) + count) % count;
      if (!options[index].disabled) {
        active = index;
        paintActive();
        return;
      }
    }
  }

  function pick(index) {
    const option = options[index];
    if (!option || option.disabled) return;
    input.value = '';
    close();
    onPick(option);
    input.focus();
  }

  input.addEventListener('input', refresh);
  input.addEventListener('focus', () => {
    if (list.hidden && input.value.trim()) refresh();
  });
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      // Swallowed only when there is a list to close: on a phone the same
      // key also closes the drawer this box sits in.
      if (!list.hidden) { ev.stopPropagation(); close(); }
      return;
    }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      if (list.hidden) { refresh(); return; }
      ev.preventDefault();
      move(ev.key === 'ArrowDown' ? 1 : -1);
    } else if (ev.key === 'Enter' && !list.hidden) {
      ev.preventDefault();
      if (active >= 0) pick(active);
    }
  });

  // Pressing an option must not take focus out of the text box: the list
  // would close under the pointer before the click arrives.
  list.addEventListener('mousedown', ev => ev.preventDefault());
  list.addEventListener('click', (ev) => {
    const el = ev.target.closest('.meal-add-option');
    if (el && list.contains(el)) pick(Number(el.dataset.index));
  });
  wrapper.addEventListener('focusout', () => {
    // Touch browsers do move focus to the tapped option; wait for that click
    // before deciding the user has left.
    setTimeout(() => {
      if (!wrapper.contains(document.activeElement)) close();
    }, 150);
  });

  return { close, refresh };
}

// --- Cards ---

/* A slider that suits the ingredient: room for about four servings (5 g for
 * salt, 500 g for chicken), in steps fine enough to land on its serving. A
 * larger amount typed into the number box widens it. */
function sliderRange(ingredient, grams) {
  const want = Math.max(4 * servingGramsFor(ingredient), grams);
  const max = SLIDER_STOPS.find(stop => stop >= want) || GRAMS_MAX;
  const step = max <= 10 ? 0.1 : max <= 100 ? 0.5 : max <= 1000 ? 1 : 5;
  return { min: step, max, step };
}

/* A new ingredient starts at one typical serving of it — 14 g of butter, 1 g
 * of salt — rather than a flat 100 g that is wrong for most foods. */
function startingGrams(ingredient) {
  return clampGrams(servingGramsFor(ingredient)) || 100;
}

function setIfIdle(input, text) {
  if (document.activeElement !== input && input.value !== text) input.value = text;
}

/* True when the element holds focus because of the keyboard. After a control
 * removes itself (a tag's ×, a row's ×) focus is handed on only in that
 * case: doing it after a tap would put the caret in a text box and raise the
 * on-screen keyboard. */
export function hasKeyboardFocus(el) {
  if (!el || el !== document.activeElement) return false;
  try { return el.matches(':focus-visible'); } catch { return false; }
}

function cardHtml(isGram, collapsed) {
  const gramZones = isGram ? `
        <p class="meal-typical-note muted" hidden>These amounts are one typical serving of each
          ingredient, not weights you chose. Change a weight and the meal counts as your own recipe.</p>
        <ul class="meal-ingredients"></ul>
        <div class="meal-add-wrapper">
          <input class="input meal-add-input" type="text" autocomplete="off"
                 placeholder="Add ingredient…" aria-label="Add an ingredient: search by name">
          <div class="meal-add-suggestions" hidden></div>
        </div>
        <div class="meal-portions">
          <label class="meal-portion">
            <span class="meal-portion-label">Servings</span>
            <input class="input meal-servings" type="number" min="1" max="${SERVINGS_MAX}" step="any" inputmode="decimal">
          </label>
          <label class="meal-portion" title="What the finished dish weighs, if cooking changed it. Leave empty to use the sum of the ingredients.">
            <span class="meal-portion-label">Finished weight (g)</span>
            <input class="input meal-yield" type="number" min="${GRAMS_MIN}" max="${YIELD_MAX}" step="any" inputmode="decimal">
          </label>
        </div>` : `
        <ul class="meal-static-list"></ul>`;
  return `
    <header class="meal-card-head">
      <button class="meal-card-collapse" type="button" aria-expanded="${collapsed ? 'false' : 'true'}"
              aria-label="Show or hide this meal" title="${collapsed ? 'Expand' : 'Collapse'}">
        <span class="meal-card-chevron" aria-hidden="true">${collapsed ? '▸' : '▾'}</span>
      </button>
      <input class="input meal-name" type="text" maxlength="120" aria-label="Meal name">
      ${isGram ? '' : '<span class="meal-badge muted" title="Saved remix">remix</span>'}
      <button class="meal-delete" type="button" aria-label="Delete meal" title="Delete">×</button>
    </header>
    <div class="meal-delete-confirm" role="group" aria-label="Confirm deleting this meal" hidden>
      <span class="meal-delete-question">Delete this meal?</span>
      <button class="btn meal-delete-yes" type="button">Delete</button>
      <button class="btn meal-delete-no" type="button">Keep</button>
    </div>
    <div class="meal-card-body">
      <textarea class="input meal-description" rows="2" placeholder="Short description (optional)"
                aria-label="Meal description"></textarea>
      <div class="meal-tags">
        <div class="meal-tag-chips"></div>
        <input class="input meal-tag-input" type="text" maxlength="40"
               placeholder="Add tag (press Enter)…" aria-label="Add a tag: press Enter to confirm">
      </div>
      ${gramZones}
      <footer class="meal-stats"></footer>
      <div class="meal-card-actions">
        <button class="btn meal-add-today" type="button" title="Add one serving of this meal to Today">Add to today</button>
        <span class="meal-today-status muted" role="status"></span>
      </div>
    </div>`;
}

function rowHtml(entry, index, ingredient, restrictedNote) {
  if (!ingredient) {
    return `
      <li class="meal-ingredient is-missing" data-index="${index}">
        <div class="meal-ingredient-head">
          <span class="meal-ingredient-name muted">Ingredient no longer in the data</span>
          <button class="meal-ingredient-remove" type="button" aria-label="Remove this ingredient" title="Remove">×</button>
        </div>
      </li>`;
  }
  const name = ingredient.name;
  const range = sliderRange(ingredient, entry.grams);
  const grams = formatPlain(entry.grams);
  return `
    <li class="meal-ingredient" data-index="${index}">
      <div class="meal-ingredient-head">
        <span class="meal-ingredient-name" title="${escapeAttr(name)}">${escapeHtml(name)}</span>
        ${restrictedNote ? `<span class="meal-ingredient-flag" title="${escapeAttr(restrictedNote)}">restricted</span>` : ''}
        <span class="meal-ingredient-net muted" title="Net carbs from this ingredient"></span>
        <button class="meal-ingredient-remove" type="button" aria-label="Remove ${escapeAttr(name)}" title="Remove">×</button>
      </div>
      <div class="meal-ingredient-amount">
        <input type="range" class="meal-ingredient-slider"
               min="${range.min}" max="${range.max}" step="${range.step}" value="${escapeAttr(grams)}"
               aria-label="${escapeAttr(name)}: weight in grams, slider">
        <input type="number" class="input meal-ingredient-grams-input"
               min="${GRAMS_MIN}" max="${GRAMS_MAX}" step="0.1" inputmode="decimal" value="${escapeAttr(grams)}"
               aria-label="${escapeAttr(name)}: weight in grams">
        <span class="meal-ingredient-unit muted" aria-hidden="true">g</span>
      </div>
    </li>`;
}

function createMealCard(mealId, kind, { state, ingredients, ingredientById, afterDelete }) {
  const isGram = kind === 'ingredient';
  const el = document.createElement('article');
  el.className = isGram ? 'meal-card' : 'meal-card meal-card-user-category';
  el.dataset.mealId = mealId;
  el.dataset.collapsed = String(collapsedMeals.has(mealId));
  el.innerHTML = cardHtml(isGram, collapsedMeals.has(mealId));

  const head          = el.querySelector('.meal-card-head');
  const collapseBtn   = el.querySelector('.meal-card-collapse');
  const chevron       = el.querySelector('.meal-card-chevron');
  const nameInput     = el.querySelector('.meal-name');
  const deleteBtn     = el.querySelector('.meal-delete');
  const deleteConfirm = el.querySelector('.meal-delete-confirm');
  const deleteYes     = el.querySelector('.meal-delete-yes');
  const deleteQuestion = el.querySelector('.meal-delete-question');
  const deleteNo      = el.querySelector('.meal-delete-no');
  const descInput     = el.querySelector('.meal-description');
  const tagChips      = el.querySelector('.meal-tag-chips');
  const tagInput      = el.querySelector('.meal-tag-input');
  const rowsEl        = el.querySelector('.meal-ingredients');
  const typicalNote   = el.querySelector('.meal-typical-note');
  const addInput      = el.querySelector('.meal-add-input');
  const servingsInput = el.querySelector('.meal-servings');
  const yieldInput    = el.querySelector('.meal-yield');
  const categoriesEl  = el.querySelector('.meal-static-list');
  const statsEl       = el.querySelector('.meal-stats');
  const addTodayBtn   = el.querySelector('.meal-add-today');
  const todayStatus   = el.querySelector('.meal-today-status');

  let drawn = null;      // the stored record the card last drew
  let rowsKey = null;    // what the ingredient rows were built from
  let tagsKey = null;
  let categoriesKey = null;

  const stored = () => readMeals(state).find(meal => String(meal.id) === mealId) || null;
  const restrictions = () => state.get('restrictions') || [];

  /* Replace this meal in the state. Handlers read the record at the time of
   * the event: the card outlives many versions of it. */
  function write(change) {
    const meals = readMeals(state);
    if (!meals.some(meal => String(meal.id) === mealId)) return;
    state.set({ userMeals: meals.map(meal => (String(meal.id) === mealId ? change(meal) : meal)) });
  }

  // --- Drawing ---

  function drawTags(tags) {
    const key = JSON.stringify(tags);
    if (key === tagsKey) return;
    const hadFocus = tagChips.contains(document.activeElement) && hasKeyboardFocus(document.activeElement);
    tagChips.innerHTML = tags.map(tag => `
      <span class="meal-tag-chip" data-tag="${escapeAttr(tag)}">
        <span class="meal-tag-label">${escapeHtml(tag)}</span>
        <button class="meal-tag-remove" type="button" aria-label="Remove tag ${escapeAttr(tag)}" title="Remove">×</button>
      </span>`).join('');
    tagsKey = key;
    // The chip whose × was pressed is gone; keep the keyboard in this card.
    if (hadFocus) tagInput.focus();
  }

  function drawCategories(categories) {
    const key = JSON.stringify(categories);
    if (key === categoriesKey) return;
    categoriesEl.innerHTML = categories
      .map(name => `<li class="meal-static-cat">${escapeHtml(name)}</li>`).join('');
    categoriesKey = key;
  }

  function drawRows(view) {
    const activeKeys = restrictions();
    const allowed = passingIngredientIds(ingredients, activeKeys);
    const notes = view.ingredients.map((entry) => {
      const ingredient = ingredientById.get(entry.ingredientId);
      return ingredient && allowed && !allowed.has(ingredient.id) ? restrictionNote(ingredient, activeKeys) : '';
    });
    const key = JSON.stringify(view.ingredients.map((entry, index) => [entry.ingredientId, notes[index]]));

    if (key !== rowsKey) {
      const focused = document.activeElement;
      const removing = rowsEl.contains(focused) && focused.classList.contains('meal-ingredient-remove')
        && hasKeyboardFocus(focused);
      const removedIndex = removing ? Number(focused.closest('.meal-ingredient').dataset.index) : -1;
      rowsEl.innerHTML = view.ingredients
        .map((entry, index) => rowHtml(entry, index, ingredientById.get(entry.ingredientId), notes[index]))
        .join('');
      rowsKey = key;
      if (removing) {
        // The row whose × was pressed is gone: move to the row now in its
        // place, or to the add box when none is left.
        const buttons = rowsEl.querySelectorAll('.meal-ingredient-remove');
        (buttons[Math.min(removedIndex, buttons.length - 1)] || addInput).focus();
      }
      return;
    }

    view.ingredients.forEach((entry, index) => {
      const ingredient = ingredientById.get(entry.ingredientId);
      const row = rowsEl.children[index];
      if (!ingredient || !row) return;
      const slider = row.querySelector('.meal-ingredient-slider');
      const range = sliderRange(ingredient, entry.grams);
      slider.min = String(range.min);
      slider.max = String(range.max);
      slider.step = String(range.step);
      slider.value = formatPlain(entry.grams);
      setIfIdle(row.querySelector('.meal-ingredient-grams-input'), formatPlain(entry.grams));
    });
  }

  /* The numbers on the card. `preview` overrides one stored value with the
   * one a control is showing right now (a slider mid-drag, a number being
   * typed), so the totals follow the control without touching the state. */
  function drawFigures(meal, preview = {}) {
    const view = viewOf(meal);
    if (preview.gramsAt && view.ingredients[preview.gramsAt.index]) {
      const { index, grams } = preview.gramsAt;
      view.ingredients[index] = { ...view.ingredients[index], grams };
    }
    if ('servings' in preview) view.servings = preview.servings;
    if ('yieldGrams' in preview) view.yieldGrams = preview.yieldGrams;

    const record = isGram
      ? { ...meal, ingredients: view.ingredients, servings: view.servings, yield_grams: view.yieldGrams == null ? undefined : view.yieldGrams }
      : meal;
    /* Category averages follow the active restrictions wherever meals are
     * aggregated; a gram meal is unaffected by the option. */
    const agg = aggregateUserMeal(record, ingredients, {
      allowedIngredientIds: passingIngredientIds(ingredients, restrictions()),
    }) || null;

    if (isGram) {
      let sum = 0;
      view.ingredients.forEach((entry, index) => {
        const ingredient = ingredientById.get(entry.ingredientId);
        if (!ingredient) return;
        sum += entry.grams;
        const label = rowsEl.children[index] && rowsEl.children[index].querySelector('.meal-ingredient-net');
        if (label) label.textContent = `${formatNutrient('net_carbs', netCarbsPer100g(ingredient) * entry.grams / 100)} net`;
      });
      yieldInput.placeholder = sum > 0 ? `${formatPlain(Math.round(sum * 10) / 10)} (sum)` : 'sum';
    }
    statsEl.innerHTML = statsHtml(agg, isGram
      ? 'Add an ingredient to see what one serving comes to.'
      : 'None of these categories is in the data, so there is nothing to total.');
    addTodayBtn.disabled = !agg;
  }

  function drawToday() {
    const entry = dayEntries(state.get('dayPlan'))
      .find(candidate => candidate.refType === 'meal' && candidate.refId === mealId);
    todayStatus.textContent = entry
      ? `In today: ${formatPlain(entry.servings)} serving${entry.servings === 1 ? '' : 's'}`
      : '';
  }

  function draw(meal) {
    const view = viewOf(meal);
    setIfIdle(nameInput, view.name);
    setIfIdle(descInput, view.notes);
    drawTags(view.tags);
    if (isGram) {
      typicalNote.hidden = !hasTypicalAmounts(meal);
      drawRows(view);
      setIfIdle(servingsInput, formatPlain(view.servings));
      setIfIdle(yieldInput, view.yieldGrams == null ? '' : formatPlain(view.yieldGrams));
    } else {
      drawCategories(view.categories);
    }
    drawFigures(meal);
    drawToday();
  }

  // --- Header: collapse, name, delete ---

  function toggleCollapsed() {
    const collapsed = !collapsedMeals.has(mealId);
    if (collapsed) collapsedMeals.add(mealId); else collapsedMeals.delete(mealId);
    el.dataset.collapsed = String(collapsed);
    collapseBtn.setAttribute('aria-expanded', String(!collapsed));
    collapseBtn.title = collapsed ? 'Expand' : 'Collapse';
    chevron.textContent = collapsed ? '▸' : '▾';
  }
  collapseBtn.addEventListener('click', (ev) => { ev.stopPropagation(); toggleCollapsed(); });
  head.addEventListener('click', (ev) => {
    if (!ev.target.closest('input, button, textarea, select, a')) toggleCollapsed();
  });

  nameInput.addEventListener('change', () => {
    const current = stored();
    if (!current) return;
    const name = nameInput.value.trim();
    // A meal keeps its old name rather than going nameless.
    if (!name) { nameInput.value = viewOf(current).name; return; }
    nameInput.value = name;
    write(meal => ({ ...meal, name }));
  });

  descInput.addEventListener('change', () => {
    const text = descInput.value.trim();
    write((meal) => {
      const next = { ...meal };
      if (text) next.notes = text; else delete next.notes;
      return next;
    });
  });

  /* Deleting asks in place. A dialog box blocks the whole page, and a
   * browser that has been told to stop showing this page's dialogs answers
   * "no" from then on, which would leave meals impossible to delete. */
  deleteBtn.addEventListener('click', () => {
    deleteConfirm.hidden = !deleteConfirm.hidden;
    if (deleteConfirm.hidden) return;
    /* Today points at the meal by id: once it is gone, its servings stop
     * counting there and the row can no longer say what it was. */
    const planned = dayEntries(state.get('dayPlan'))
      .filter(entry => entry.refType === 'meal' && entry.refId === mealId)
      .reduce((sum, entry) => sum + (Number(entry.servings) || 0), 0);
    deleteQuestion.textContent = planned > 0
      ? `This meal is on today's plan (${formatPlain(planned)} serving${planned === 1 ? '' : 's'}) and would stop counting there. Delete it anyway?`
      : 'Delete this meal?';
    deleteNo.focus();
  });
  deleteNo.addEventListener('click', () => {
    deleteConfirm.hidden = true;
    deleteBtn.focus();
  });
  deleteYes.addEventListener('click', () => {
    const byKeyboard = hasKeyboardFocus(deleteYes);
    collapsedMeals.delete(mealId);
    state.set({ userMeals: readMeals(state).filter(meal => String(meal.id) !== mealId) });
    // The card went with the meal, and the button that held focus with it.
    if (byKeyboard) afterDelete();
  });

  // --- Tags ---

  tagInput.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ',') return;
    ev.preventDefault();
    const value = tagInput.value.trim().replace(/^#/, '');
    tagInput.value = '';
    const current = stored();
    if (!value || !current) return;
    const tags = viewOf(current).tags;
    if (!tags.includes(value)) write(meal => ({ ...meal, tags: [...tags, value] }));
  });

  tagChips.addEventListener('click', (ev) => {
    const button = ev.target.closest('.meal-tag-remove');
    const chip = button && button.closest('.meal-tag-chip');
    const current = stored();
    if (!chip || !current) return;
    const tags = viewOf(current).tags.filter(tag => tag !== chip.dataset.tag);
    write(meal => ({ ...meal, tags }));
  });

  // --- Ingredients, servings, finished weight (gram meals only) ---

  if (isGram) {
    const rowOf = (target) => {
      const row = target.closest('.meal-ingredient');
      return row && rowsEl.contains(row) ? row : null;
    };

    rowsEl.addEventListener('input', (ev) => {
      const row = rowOf(ev.target);
      const current = stored();
      if (!row || !current) return;
      const grams = clampGrams(ev.target.value);
      if (grams == null) return; // a number half typed: nothing to preview yet
      const fromSlider = ev.target.classList.contains('meal-ingredient-slider');
      const twin = row.querySelector(fromSlider ? '.meal-ingredient-grams-input' : '.meal-ingredient-slider');
      if (twin) twin.value = formatPlain(grams);
      drawFigures(current, { gramsAt: { index: Number(row.dataset.index), grams } });
    });

    rowsEl.addEventListener('change', (ev) => {
      const row = rowOf(ev.target);
      const current = stored();
      if (!row || !current) return;
      const index = Number(row.dataset.index);
      const list = cleanIngredients(current.ingredients);
      if (!list[index]) return;
      const grams = clampGrams(ev.target.value);
      if (grams == null || grams === list[index].grams) {
        // Nothing to save (unusable, or the weight it already has): put the
        // stored weight back in the box and undo the preview.
        ev.target.value = formatPlain(list[index].grams);
        draw(current);
        return;
      }
      if (ev.target.type === 'number') ev.target.value = formatPlain(grams);
      write((meal) => {
        const next = { ...meal, ingredients: list.map((entry, i) => (i === index ? { ...entry, grams } : entry)) };
        // A weight the user set: the amounts are theirs now, not typical servings.
        delete next.amounts;
        return next;
      });
    });

    rowsEl.addEventListener('click', (ev) => {
      const button = ev.target.closest('.meal-ingredient-remove');
      const row = button && rowOf(button);
      if (!row) return;
      const index = Number(row.dataset.index);
      write(meal => ({ ...meal, ingredients: cleanIngredients(meal.ingredients).filter((_, i) => i !== index) }));
    });

    attachPicker({
      input: addInput,
      list: el.querySelector('.meal-add-suggestions'),
      emptyText: 'No ingredient matches.',
      getOptions: query => ingredientOptions(query, ingredients, restrictions()),
      onPick: (option) => {
        const ingredient = ingredientById.get(option.id);
        if (!ingredient) return;
        write(meal => ({
          ...meal,
          ingredients: [...cleanIngredients(meal.ingredients), { ingredientId: ingredient.id, grams: startingGrams(ingredient) }],
        }));
      },
    });

    servingsInput.addEventListener('input', () => {
      const current = stored();
      const servings = clampServings(servingsInput.value);
      if (current && servings != null) drawFigures(current, { servings });
    });
    servingsInput.addEventListener('change', () => {
      const current = stored();
      if (!current) return;
      const typed = clampServings(servingsInput.value);
      const servings = typed == null ? readServings(current.servings) : typed;
      servingsInput.value = formatPlain(servings);
      write(meal => ({ ...meal, servings }));
    });

    yieldInput.addEventListener('input', () => {
      const current = stored();
      if (current) drawFigures(current, { yieldGrams: clampYield(yieldInput.value) });
    });
    yieldInput.addEventListener('change', () => {
      // Emptying the box goes back to the sum of the ingredients.
      const grams = clampYield(yieldInput.value);
      yieldInput.value = grams == null ? '' : formatPlain(grams);
      write((meal) => {
        const next = { ...meal };
        if (grams == null) delete next.yield_grams; else next.yield_grams = grams;
        return next;
      });
    });
  }

  addTodayBtn.addEventListener('click', () => {
    addToDay(state, 'meal', mealId, 1);
  });

  return {
    el,
    kind,
    /* Redraw when the stored record is a new object, or when something the
     * card shows besides the record changed (the active restrictions). */
    sync(meal, contextChanged = false) {
      if (meal === drawn && !contextChanged) return;
      drawn = meal;
      draw(meal);
    },
    drawToday,
    focusName() {
      el.scrollIntoView({ block: 'nearest' });
      nameInput.focus();
      nameInput.select();
    },
  };
}

export function mountMealBuilder(host, { state, ingredients }) {
  if (!host) return;

  const { root: section, body } = createRailSection({
    title: 'Your meals',
    initiallyCollapsed: true,
    id: 'section-your-meals',
    tooltip: 'Build your own meals from ingredients by weight and see what one serving comes to. Remixes saved from a meal\'s detail panel are listed here too.',
  });
  host.appendChild(section);

  const context = {
    state,
    ingredients,
    ingredientById: new Map(ingredients.map(item => [item.id, item])),
    afterDelete: () => addBtn.focus(),
  };

  body.classList.add('meal-builder');
  body.innerHTML = `
    <p class="meal-builder-blurb muted">
      Build a meal from ingredients by weight. Each card shows what one serving comes to.
    </p>
    <p class="meal-builder-empty muted">No meals yet. Use "+ New meal" to start one.</p>
    <div class="meal-builder-list"></div>
    <button class="btn meal-builder-add" type="button">+ New meal</button>
  `;

  const emptyEl = body.querySelector('.meal-builder-empty');
  const listEl  = body.querySelector('.meal-builder-list');
  const addBtn  = body.querySelector('.meal-builder-add');
  const cards = new Map(); // meal id → card

  function render(contextChanged = false) {
    const meals = readMeals(state);
    emptyEl.hidden = meals.length > 0;
    const seen = new Set();
    let previous = null;
    for (const meal of meals) {
      const id = String(meal.id);
      if (seen.has(id)) continue; // cards are keyed by id: a second record with the same id has no card of its own
      seen.add(id);
      const kind = isCategoryShape(meal) ? 'category' : 'ingredient';
      let card = cards.get(id);
      if (card && card.kind !== kind) {
        card.el.remove();
        card = null;
      }
      if (!card) {
        card = createMealCard(id, kind, context);
        cards.set(id, card);
      }
      const expected = previous ? previous.nextSibling : listEl.firstChild;
      if (card.el !== expected) listEl.insertBefore(card.el, expected);
      previous = card.el;
      card.sync(meal, contextChanged);
    }
    for (const [id, card] of cards) {
      if (seen.has(id)) continue;
      card.el.remove();
      cards.delete(id);
    }
  }

  addBtn.addEventListener('click', () => {
    const meals = readMeals(state);
    const id = `meal-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
    state.set({
      userMeals: [...meals, { id, name: `Meal ${meals.length + 1}`, ingredients: [], tags: [], servings: 1 }],
    });
    const card = cards.get(id);
    if (card) card.focusName();
  });

  render();
  state.subscribe(s => s.userMeals, () => render());
  state.subscribe(s => s.restrictions, () => render(true));
  state.subscribe(s => s.dayPlan, () => {
    for (const card of cards.values()) card.drawToday();
  });
}

/* main.js asks this before running the legacy per-meal filter pass. The
 * controls that filled state.mealFilters are gone (the left-rail filters
 * replaced them), so there is never anything to apply; the slot itself is
 * kept only so older saved settings still load. */
export function isMealFiltersEmpty(_filters) {
  return true;
}
