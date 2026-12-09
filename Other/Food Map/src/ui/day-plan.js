/* "Today": the left-rail section that adds up a day of eating.
 *
 * The user lists foods and meals with a number of servings each; the section
 * totals them and sets the total against the day's targets, net carbs first.
 * It is independent of the view level and of every filter: what was eaten
 * does not change because the map is showing categories or hiding dairy.
 *
 * Entries only point at an ingredient or a meal (see core/day-plan.js), so
 * the numbers here are always those of the item as it is now. An entry whose
 * item can no longer be found stays listed, uncounted, until it is removed.
 *
 * Rows are updated in place while the set of entries is unchanged, so the
 * − / + buttons and the servings box keep focus while they are used.
 */

import { createRailSection } from './left-rail.js';
import { escapeHtml, escapeAttr } from '../util/dom.js';
import {
  DAY_TARGET_KEYS, DAY_SERVINGS_MIN, DAY_SERVINGS_MAX, DAY_SERVINGS_STEP,
  dayTotals, dayEntries, addToDay, setDayServings, removeFromDay, clearDay,
  stepServings, ownDayTargets, resolveDayTargets, setDayTarget, budgetStatus,
} from '../core/day-plan.js';
import { energySplit, netCarbsPerServing, resolveKetoSettings } from '../core/keto.js';
import { searchItems } from '../core/text-match.js';
import { passingIngredientIds, excludedTagsFor } from '../core/restrictions.js';
import { mealRestrictionStatus } from '../core/meal-rules.js';
import {
  NUTRIENT_META, OPTIONAL_NUTRIENT_FIELDS, OPTIONAL_NUTRIENT_META, servingGramsFor,
} from '../data/schema.js';
import {
  SUGGESTION_CAP, SUGGESTION_SCAN, attachPicker, ingredientOption, arrangeOptions,
  energySplitHtml, formatPlain, formatWeight, hasKeyboardFocus, isEstimate,
} from './meal-builder.js';

/* The totals listed under the net-carb bar, with the label each goes by here
 * ("Total carbs" so it cannot be read as the net figure above it). */
const TOTAL_ROWS = [
  ['calories', 'Calories'], ['protein', 'Protein'], ['fat', 'Fat'],
  ['carbs', 'Total carbs'], ['fiber', 'Fiber'], ['sodium', 'Sodium'],
];

/* Targets that are ceilings: going past them is flagged. The others
 * (protein, fiber, the minerals) are amounts to reach, and sodium is either
 * depending on who is asking, so passing those is not marked as a fault. */
const LIMITS = new Set(['net_carbs', 'calories']);

/* Where an add-box match sorts among others of the same score. Shipped meals
 * come last: there are hundreds of them, and ahead of the foods the ones
 * whose name starts with "Egg" would push the egg itself off the list. */
const GROUP_OWN_MEAL = 0;
const GROUP_FOOD = 1;
const GROUP_SHIPPED_MEAL = 2;

/* The meal files that are always part of the app (the corpus files are only
 * read once that source is switched on). When the caller passes no getMeals
 * the add box reads the meal names from them itself, once, on first use.
 * Only what the search reads is kept, so the rest of each record is freed. */
const SHIPPED_MEAL_FILES = ['../data/meals.json', '../data/cookbook-meals.json'];
let shippedMealNames = null;

function loadShippedMealNames() {
  if (!shippedMealNames) {
    shippedMealNames = Promise.all(SHIPPED_MEAL_FILES.map(async (path) => {
      try {
        const response = await fetch(new URL(path, import.meta.url));
        const list = response.ok ? await response.json() : [];
        return Array.isArray(list) ? list : [];
      } catch {
        // Without the file the add box still offers foods and the user's own meals.
        return [];
      }
    })).then(lists => lists.flat()
      .filter(meal => meal && typeof meal === 'object')
      .map(meal => ({ id: meal.id, name: meal.name, aliases: meal.aliases })));
  }
  return shippedMealNames;
}

const metaOf = nutrient => NUTRIENT_META[nutrient] || OPTIONAL_NUTRIENT_META[nutrient];

function barWidth(status) {
  return `${Math.min(100, Math.max(0, Math.round(status.fraction * 1000) / 10))}%`;
}

/* Where a meal comes from and how its numbers were arrived at, for the small
 * label beside its name. */
function mealKind(agg) {
  const origin = agg.isUserMade ? 'your meal' : agg.source === 'cookbook' ? 'cookbook' : 'meal';
  return isEstimate(agg) ? `${origin}, estimate` : origin;
}

function totalHtml(nutrient, label, value, target) {
  const meta = metaOf(nutrient);
  const status = budgetStatus(value, target);
  const over = !!status && LIMITS.has(nutrient) && status.over > 0;
  return `
    <div class="day-total${over ? ' is-over' : ''}" data-nutrient="${nutrient}" data-value="${escapeAttr(String(value))}">
      <dt>${escapeHtml(label)}</dt>
      <dd>
        <span class="day-total-value">${escapeHtml(meta.format(value))}</span>
        ${status ? `<span class="day-total-target muted">of ${escapeHtml(meta.format(status.target))}</span>` : ''}
      </dd>
      ${status ? `<div class="day-bar${over ? ' is-over' : ''}" aria-hidden="true"><span class="day-bar-fill" style="width: ${barWidth(status)}"></span></div>` : ''}
    </div>`;
}

/* Potassium and magnesium are known for only some foods, so the figure is
 * always shown with how many of the day's foods it covers. */
function optionalHtml(field, info, target) {
  const meta = OPTIONAL_NUTRIENT_META[field];
  const status = info.known > 0 ? budgetStatus(info.mg, target) : null;
  const coverage = info.known === 0
    ? 'no data for these foods'
    : `from ${info.known} of ${info.total} food${info.total === 1 ? '' : 's'}`;
  return `
    <div class="day-total day-total-optional" data-nutrient="${field}" data-value="${escapeAttr(String(info.mg))}"
         data-known="${escapeAttr(String(info.known))}" data-total="${escapeAttr(String(info.total))}">
      <dt>${escapeHtml(meta.label)}</dt>
      <dd>
        <span class="day-total-value">${info.known > 0 ? escapeHtml(meta.format(info.mg)) : '—'}</span>
        ${status ? `<span class="day-total-target muted">of ${escapeHtml(meta.format(status.target))}</span>` : ''}
        <span class="day-total-coverage muted">${escapeHtml(coverage)}</span>
      </dd>
      ${status ? `<div class="day-bar" aria-hidden="true"><span class="day-bar-fill" style="width: ${barWidth(status)}"></span></div>` : ''}
    </div>`;
}

function entryHtml(row) {
  const { entry, name, kind, note } = row;
  const head = `
      <div class="day-entry-head">
        <span class="day-entry-name" title="${escapeAttr(name)}">${escapeHtml(name)}</span>
        ${kind ? `<span class="day-entry-kind muted">${escapeHtml(kind)}</span>` : ''}
        <button class="day-entry-remove" type="button" aria-label="Remove ${escapeAttr(name)} from today" title="Remove">×</button>
      </div>`;
  if (entry.missing) {
    return `
    <li class="day-entry is-missing" data-entry-id="${escapeAttr(entry.id)}" data-missing="true">${head}
      <p class="day-entry-note muted">${escapeHtml(note)}</p>
    </li>`;
  }
  return `
    <li class="day-entry" data-entry-id="${escapeAttr(entry.id)}"
        data-ref-type="${escapeAttr(entry.refType)}" data-ref-id="${escapeAttr(entry.refId)}">${head}
      <div class="day-entry-amount">
        <span class="day-stepper" role="group" aria-label="Servings of ${escapeAttr(name)}">
          <button class="day-step" type="button" data-step="-1" aria-label="A quarter serving less" title="Less">−</button>
          <input class="input day-servings" type="number" min="${DAY_SERVINGS_MIN}" max="${DAY_SERVINGS_MAX}" step="any"
                 inputmode="decimal" aria-label="Servings of ${escapeAttr(name)}">
          <button class="day-step" type="button" data-step="1" aria-label="A quarter serving more" title="More">+</button>
        </span>
        <span class="day-entry-serving muted"></span>
        <span class="day-entry-figures muted"></span>
      </div>
      ${note ? `<p class="day-entry-note day-entry-uncertain">${escapeHtml(note)}</p>` : ''}
    </li>`;
}

/* An estimate counts sugar at a teaspoon and flour at 30 g whatever the dish
 * holds, so its net carbs can be far below the real ones (see dayTotals). */
const UNCERTAIN_ENTRY_NOTE = 'Estimate: lists sugar, flour or another high-carb category, so its carbs may be far higher.';

function uncertainTotalNote(count) {
  if (!(count > 0)) return '';
  return count === 1
    ? 'One meal in this total is an estimate that lists a high-carb category; the real net carbs may be far higher.'
    : `${count} meals in this total are estimates that list a high-carb category; the real net carbs may be far higher.`;
}

/**
 * Mount the "Today" section into `host`.
 *
 *   state              the app's observable
 *   ingredients        the ingredient records
 *   getMealAggregate   (id) → the aggregate of any meal (shipped, cookbook or
 *                      the user's own), or null. Entries of meals it cannot
 *                      resolve are listed as unavailable.
 *   getMeals           optional: () → the meal records the add box may offer
 *                      besides the user's own (only id, name and aliases are
 *                      read). Without it the add box reads the names of the
 *                      hand-written and cookbook meals from the data files.
 *
 * Returns { destroy }.
 */
export function mountDayPlan(host, { state, ingredients = [], getMealAggregate, getMeals } = {}) {
  if (!host || !state) return { destroy() {} };

  const { root: section, body } = createRailSection({
    title: 'Today',
    initiallyCollapsed: true,
    id: 'section-day-plan',
    tooltip: 'Add the foods and meals you eat today and see the running total against your targets. Net carbs use the daily limit from the keto settings unless you set your own.',
  });
  host.appendChild(section);

  // The running net-carb figure stays readable while the section is closed.
  const badge = document.createElement('span');
  badge.className = 'day-plan-badge';
  badge.hidden = true;
  section.querySelector('.rail-section-toggle').appendChild(badge);

  const ingredientById = new Map(ingredients.map(item => [item.id, item]));
  const ingredientsByCategory = new Map();
  for (const item of ingredients) {
    if (!item.category) continue;
    if (!ingredientsByCategory.has(item.category)) ingredientsByCategory.set(item.category, []);
    ingredientsByCategory.get(item.category).push(item);
  }

  body.classList.add('day-plan');
  body.innerHTML = `
    <div class="day-budget" data-nutrient="net_carbs">
      <div class="day-budget-head">
        <span class="day-budget-label">Net carbs</span>
        <span class="day-budget-figure"><span class="day-budget-used"></span> <span class="day-budget-target muted"></span></span>
      </div>
      <div class="day-bar day-budget-bar" role="progressbar" aria-valuemin="0"
           aria-label="Net carbs eaten against today's target"><span class="day-bar-fill"></span></div>
      <p class="day-budget-left" role="status"></p>
      <p class="day-budget-uncertain" hidden></p>
    </div>
    <div class="meal-add-wrapper day-add">
      <input class="input meal-add-input day-add-input" type="text" autocomplete="off"
             placeholder="Add a food or meal…" aria-label="Add a food or a meal to today: search by name">
      <div class="meal-add-suggestions" hidden></div>
    </div>
    <p class="day-empty muted">Nothing added yet. Search above, or use "Add to today" on a meal.</p>
    <ul class="day-entries" aria-label="Added today"></ul>
    <div class="day-totals-slot"></div>
    <details class="day-targets">
      <summary class="day-targets-summary">Targets</summary>
      <div class="day-targets-grid">
        ${DAY_TARGET_KEYS.map(key => `
        <label class="day-target">
          <span class="day-target-label">${escapeHtml(`${metaOf(key).label} (${metaOf(key).unit})`)}</span>
          <input class="input day-target-input" type="number" min="0" step="any" inputmode="decimal"
                 data-target-key="${key}">
        </label>`).join('')}
      </div>
      <p class="day-targets-note muted"></p>
    </details>
    <div class="day-actions">
      <span class="day-clear-ask"><button class="btn day-clear" type="button">Clear day</button></span>
      <span class="day-clear-confirm" hidden>
        <span class="day-clear-question"></span>
        <button class="btn day-clear-yes" type="button">Remove them</button>
        <button class="btn day-clear-no" type="button">Keep</button>
      </span>
    </div>
  `;

  const budgetEl     = body.querySelector('.day-budget');
  const budgetUsed   = body.querySelector('.day-budget-used');
  const budgetTarget = body.querySelector('.day-budget-target');
  const budgetBar    = body.querySelector('.day-budget-bar');
  const budgetFill   = budgetBar.querySelector('.day-bar-fill');
  const budgetLeft   = body.querySelector('.day-budget-left');
  const budgetNote   = body.querySelector('.day-budget-uncertain');
  const addInput     = body.querySelector('.day-add-input');
  const emptyEl      = body.querySelector('.day-empty');
  const entriesEl    = body.querySelector('.day-entries');
  const totalsEl     = body.querySelector('.day-totals-slot');
  const targetsNote  = body.querySelector('.day-targets-note');
  const targetInputs = [...body.querySelectorAll('.day-target-input')];
  const clearAsk     = body.querySelector('.day-clear-ask');
  const clearBtn     = body.querySelector('.day-clear');
  const clearConfirm = body.querySelector('.day-clear-confirm');
  const clearText    = body.querySelector('.day-clear-question');
  const clearYes     = body.querySelector('.day-clear-yes');
  const clearNo      = body.querySelector('.day-clear-no');

  let entriesKey = null;
  let confirmingClear = false;

  const userMeals = () => {
    const meals = state.get('userMeals');
    return Array.isArray(meals) ? meals.filter(meal => meal && typeof meal === 'object' && meal.id != null) : [];
  };
  const mealAggregate = id => (typeof getMealAggregate === 'function' ? getMealAggregate(id) || null : null);
  const resolveEntry = entry => (entry.refType === 'ingredient'
    ? ingredientById.get(entry.refId) || null
    : mealAggregate(entry.refId));

  /* What to call an entry, and for one that is not counted, why. */
  function describe(entry) {
    if (!entry.missing) {
      return {
        entry,
        name: entry.item.name == null ? '' : String(entry.item.name),
        kind: entry.refType === 'meal' ? mealKind(entry.item) : '',
        note: entry.carbsUncertain ? UNCERTAIN_ENTRY_NOTE : '',
      };
    }
    const own = entry.refType === 'meal'
      ? userMeals().find(meal => String(meal.id) === entry.refId) : null;
    if (own) {
      return {
        entry, kind: 'your meal',
        name: own.name == null ? 'Your meal' : String(own.name),
        note: 'This meal has no weighed ingredients yet, so it adds nothing.',
      };
    }
    return {
      entry, kind: '',
      name: 'Unavailable item',
      note: entry.refType === 'ingredient'
        ? `"${entry.refId}" is no longer in the food data. It is not counted.`
        : `"${entry.refId}" was not found: the meal may have been deleted, or its source is switched off. It is not counted.`,
    };
  }

  // --- Drawing ---

  function drawBudget(day, targets) {
    const format = NUTRIENT_META.net_carbs.format;
    const status = budgetStatus(day.totals.net_carbs, targets.net_carbs);
    const over = status.over > 0;
    const remaining = over ? `${format(status.over)} over` : `${format(status.left)} left`;

    budgetEl.classList.toggle('is-over', over);
    budgetEl.dataset.value = String(status.total);
    budgetEl.dataset.target = String(status.target);
    budgetEl.dataset.left = String(status.left);
    budgetEl.dataset.over = String(status.over);
    budgetUsed.textContent = format(status.total);
    budgetTarget.textContent = `of ${format(status.target)}`;
    budgetBar.classList.toggle('is-over', over);
    budgetBar.setAttribute('aria-valuemax', String(status.target));
    budgetBar.setAttribute('aria-valuenow', String(Math.round(Math.min(status.total, status.target) * 10) / 10));
    budgetBar.setAttribute('aria-valuetext', `${format(status.total)} of ${format(status.target)}, ${remaining}`);
    budgetFill.style.width = barWidth(status);
    if (budgetLeft.textContent !== remaining) budgetLeft.textContent = remaining;
    const uncertain = uncertainTotalNote(day.uncertain);
    budgetNote.hidden = uncertain === '';
    if (budgetNote.textContent !== uncertain) budgetNote.textContent = uncertain;
    budgetEl.dataset.uncertain = String(day.uncertain || 0);

    badge.hidden = day.entries.length === 0;
    badge.classList.toggle('is-over', over);
    badge.textContent = `${format(status.total)} / ${format(status.target)} net`;
    badge.title = `Net carbs today: ${remaining}`;
  }

  function drawTotals(day, targets) {
    const counted = day.entries.length - day.missing;
    totalsEl.hidden = counted === 0;
    if (counted === 0) { totalsEl.innerHTML = ''; return; }
    totalsEl.innerHTML = `
      <dl class="day-totals">
        ${TOTAL_ROWS.map(([nutrient, label]) => totalHtml(nutrient, label, day.totals[nutrient], targets[nutrient])).join('')}
        ${OPTIONAL_NUTRIENT_FIELDS.map(field => optionalHtml(field, day.micronutrients[field], targets[field])).join('')}
      </dl>
      ${energySplitHtml(energySplit(day.totals))}`;
  }

  /* Which control of which entry the keyboard is on, so a rebuilt list can
   * give focus back to the same control and never to a different one:
   * landing someone who was typing servings on an × would be a trap. */
  function focusedControl() {
    const active = document.activeElement;
    const row = entriesEl.contains(active) ? active.closest('.day-entry') : null;
    if (!row || !hasKeyboardFocus(active)) return null;
    const selector = active.classList.contains('day-entry-remove') ? '.day-entry-remove'
      : active.classList.contains('day-servings') ? '.day-servings'
      : active.classList.contains('day-step') ? `.day-step[data-step="${active.dataset.step === '1' ? '1' : '-1'}"]`
      : null;
    if (!selector) return null;
    return { entryId: row.dataset.entryId, index: [...entriesEl.children].indexOf(row), selector };
  }

  function drawEntries(day) {
    const rows = day.entries.map(describe);
    const key = JSON.stringify(rows.map(row => [row.entry.id, row.entry.missing, row.name, row.kind, row.note]));
    emptyEl.hidden = rows.length > 0;

    if (key !== entriesKey) {
      const focus = focusedControl();
      entriesEl.innerHTML = rows.map(entryHtml).join('');
      entriesKey = key;
      if (focus) {
        const sameRow = [...entriesEl.children].find(el => el.dataset.entryId === focus.entryId);
        const control = sameRow && sameRow.querySelector(focus.selector);
        if (control) {
          control.focus();
        } else if (focus.selector === '.day-entry-remove') {
          // The row whose × was pressed is gone: move to the row now in its
          // place, or to the add box when the list is empty.
          const buttons = entriesEl.querySelectorAll('.day-entry-remove');
          (buttons[Math.min(focus.index, buttons.length - 1)] || addInput).focus();
        }
      }
    }

    rows.forEach((row, index) => {
      const { entry } = row;
      const el = entriesEl.children[index];
      if (!el || entry.missing) return;
      const input = el.querySelector('.day-servings');
      const text = formatPlain(entry.servings);
      if (document.activeElement !== input && input.value !== text) input.value = text;
      // aria-disabled rather than disabled: a disabled button drops the
      // focus of someone stepping down with the keyboard.
      el.querySelector('.day-step[data-step="-1"]')
        .setAttribute('aria-disabled', String(entry.servings <= DAY_SERVINGS_STEP));
      el.querySelector('.day-step[data-step="1"]')
        .setAttribute('aria-disabled', String(entry.servings >= DAY_SERVINGS_MAX));
      el.querySelector('.day-entry-serving').textContent = `× ${formatWeight(entry.grams / entry.servings)}`;
      const figures = el.querySelector('.day-entry-figures');
      figures.dataset.grams = String(entry.grams);
      figures.dataset.netCarbs = String(entry.amounts.net_carbs);
      figures.dataset.calories = String(entry.amounts.calories);
      figures.textContent = `${formatWeight(entry.grams)} · ${NUTRIENT_META.net_carbs.format(entry.amounts.net_carbs)} net · ${NUTRIENT_META.calories.format(entry.amounts.calories)}`;
    });
  }

  function drawTargets() {
    const own = ownDayTargets(state.get('dayTargets'));
    const daily = resolveKetoSettings(state.get('ketoSettings')).dailyNetCarbs;
    for (const input of targetInputs) {
      const key = input.dataset.targetKey;
      const text = own[key] == null ? '' : formatPlain(own[key]);
      if (document.activeElement !== input && input.value !== text) input.value = text;
      input.placeholder = key === 'net_carbs' ? formatPlain(daily) : 'none';
    }
    targetsNote.textContent = own.net_carbs == null
      ? `Net carbs follow the daily limit in the keto settings (${NUTRIENT_META.net_carbs.format(daily)}) until you type your own. An empty box means no target.`
      : 'Empty the net carbs box to go back to the daily limit in the keto settings. An empty box elsewhere means no target.';
  }

  function drawClear(count) {
    if (count === 0) confirmingClear = false;
    clearAsk.hidden = count === 0 || confirmingClear;
    clearConfirm.hidden = !confirmingClear;
    clearText.textContent = `Remove all ${count} ${count === 1 ? 'entry' : 'entries'}?`;
  }

  function render() {
    const day = dayTotals(state.get('dayPlan'), resolveEntry);
    const targets = resolveDayTargets(state.get('dayTargets'), state.get('ketoSettings'));
    drawBudget(day, targets);
    drawEntries(day);
    drawTotals(day, targets);
    drawTargets();
    drawClear(day.entries.length);
  }

  // --- Entries: step, type, remove ---

  entriesEl.addEventListener('click', (ev) => {
    const row = ev.target.closest('.day-entry');
    if (!row) return;
    const id = row.dataset.entryId;
    const step = ev.target.closest('.day-step');
    if (step) {
      const entry = dayEntries(state.get('dayPlan')).find(candidate => candidate.id === id);
      if (entry && step.getAttribute('aria-disabled') !== 'true') {
        setDayServings(state, id, stepServings(entry.servings, Number(step.dataset.step)));
      }
      return;
    }
    if (ev.target.closest('.day-entry-remove')) removeFromDay(state, id);
  });

  entriesEl.addEventListener('change', (ev) => {
    const input = ev.target;
    const row = input.closest('.day-entry');
    if (!row || !input.classList.contains('day-servings')) return;
    setDayServings(state, row.dataset.entryId, input.value);
    // Show what was stored: the typed value in range, or the previous one
    // when the box held nothing usable.
    const entry = dayEntries(state.get('dayPlan')).find(candidate => candidate.id === row.dataset.entryId);
    if (entry) input.value = formatPlain(entry.servings);
  });

  // --- Add box ---

  let fetchedMeals = [];

  function shippedMeals() {
    if (typeof getMeals !== 'function') return fetchedMeals;
    const list = getMeals();
    return Array.isArray(list) ? list : [];
  }

  /* A meal the app cannot put numbers to is offered, greyed, only when it is
   * one of the user's own: there "add an ingredient first" is worth saying.
   * A shipped one is left out. A meal the active restrictions hide on the
   * map is listed greyed with the reason, as a restricted food is, and the
   * same rule decides it as decides the map. */
  function mealOption(meal, own, lookups) {
    const id = String(meal.id);
    const label = String(meal.name);
    const agg = mealAggregate(id);
    if (!agg) {
      return own
        ? { kind: 'meal', id, label, sub: 'nothing to count yet', disabled: true, title: 'This meal has no ingredient with a weight yet' }
        : null;
    }
    const status = lookups ? mealRestrictionStatus(meal, agg, lookups) : null;
    if (status && status.hidden) {
      return {
        kind: 'meal', id, label, disabled: true, restricted: true,
        sub: status.reasons.join('; ') || 'Excluded by your dietary restrictions',
        title: 'Hidden by your dietary restrictions',
      };
    }
    return {
      kind: 'meal', id, label, disabled: false, title: '',
      sub: `${mealKind(agg)} · ${formatWeight(servingGramsFor(agg))} serving · ${NUTRIENT_META.net_carbs.format(netCarbsPerServing(agg))} net carbs`,
    };
  }

  function addOptions(query) {
    const restrictions = state.get('restrictions') || [];
    const allowed = passingIngredientIds(ingredients, restrictions);
    const excludedTags = excludedTagsFor(restrictions);
    const lookups = excludedTags.size > 0 ? { excludedTags, ingredientById, ingredientsByCategory } : null;
    const own = userMeals();
    const ownIds = new Set(own.map(meal => String(meal.id)));
    /* Each kind is searched by itself: one list cut to its best matches
     * could lose the user's "Chicken salad" behind forty shipped meals that
     * start with the same word. */
    const found = (items, group) => searchItems(items, query, { limit: SUGGESTION_SCAN })
      .map(hit => ({ ...hit, group }));
    const hits = [
      ...found(own, GROUP_OWN_MEAL),
      ...found(ingredients, GROUP_FOOD),
      ...found(shippedMeals(), GROUP_SHIPPED_MEAL),
    ];
    /* A shipped meal whose numbers are an estimate from category averages
     * ranks after the foods and recipes of the same score: they are what
     * someone weighing a day wants first. The sort is stable, so matches of
     * one score and one kind stay alphabetical. */
    for (const hit of hits) {
      hit.estimate = hit.group === GROUP_SHIPPED_MEAL && isEstimate(mealAggregate(String(hit.item.id))) ? 1 : 0;
    }
    hits.sort((a, b) => b.score - a.score || a.estimate - b.estimate || a.group - b.group);
    /* Options are built best match first, and only until enough of them can
     * be picked to fill the list: a meal's option needs its aggregate, which
     * is not free. */
    const ranked = [];
    let pickable = 0;
    for (const hit of hits) {
      if (pickable >= SUGGESTION_CAP) break;
      let option;
      if (hit.group === GROUP_FOOD) {
        option = ingredientOption(hit.item, { via: hit.via, allowed, restrictions });
      } else if (hit.group === GROUP_OWN_MEAL) {
        option = mealOption(hit.item, true, lookups);
      } else {
        // getMeals may hand back the user's meals as well; those are listed already.
        const id = hit.item.id;
        option = id == null || id === '' || ownIds.has(String(id)) ? null : mealOption(hit.item, false, lookups);
      }
      if (!option) continue;
      ranked.push(option);
      if (!option.disabled) pickable += 1;
    }
    return arrangeOptions(ranked);
  }

  const picker = attachPicker({
    input: addInput,
    list: body.querySelector('.meal-add-suggestions'),
    emptyText: 'No food or meal matches.',
    getOptions: addOptions,
    onPick: (option) => { addToDay(state, option.kind, option.id, 1); },
  });

  if (typeof getMeals !== 'function') {
    let requested = false;
    const requestMealNames = () => {
      if (requested) return;
      requested = true;
      loadShippedMealNames().then((list) => {
        fetchedMeals = list;
        // Someone may already be typing: let the open list pick the meals up.
        if (document.activeElement === addInput) picker.refresh();
      });
    };
    addInput.addEventListener('focus', requestMealNames);
    addInput.addEventListener('input', requestMealNames);
  }

  // --- Targets ---

  body.querySelector('.day-targets-grid').addEventListener('change', (ev) => {
    const input = ev.target;
    if (!input.classList.contains('day-target-input')) return;
    const stored = setDayTarget(state, input.dataset.targetKey, input.value);
    input.value = stored == null ? '' : formatPlain(stored);
  });

  // --- Clear day ---
  //
  // Asked for in place rather than with a dialog box: one press should not
  // wipe a day's list, and a blocking prompt is out of place in a side panel.

  clearBtn.addEventListener('click', () => {
    confirmingClear = true;
    drawClear(dayEntries(state.get('dayPlan')).length);
    clearNo.focus();
  });
  clearNo.addEventListener('click', () => {
    confirmingClear = false;
    drawClear(dayEntries(state.get('dayPlan')).length);
    clearBtn.focus();
  });
  clearYes.addEventListener('click', () => {
    const keyboard = hasKeyboardFocus(clearYes);
    confirmingClear = false;
    clearDay(state);
    if (keyboard) addInput.focus();
  });

  render();
  /* Besides the plan and its targets, anything that can change what an entry
   * resolves to: the user's meals, the restrictions and the "Modify all
   * meals" overlay (both move category averages), and meal files arriving. */
  const unsubscribe = [
    'dayPlan', 'dayTargets', 'ketoSettings', 'userMeals',
    'restrictions', 'mealComposition', 'mealDataVersion',
  ].map(key => state.subscribe(s => s[key], render));

  return {
    destroy() {
      unsubscribe.forEach(off => off());
      section.remove();
    },
  };
}
