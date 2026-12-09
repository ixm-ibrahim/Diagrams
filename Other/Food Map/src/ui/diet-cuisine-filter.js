/* Diet and cuisine filter section of the left rail (Meals view only).
 *
 * Different from "Dietary restrictions": that section hides what you avoid,
 * tag by tag, at every level; this one keeps the meals that FIT a named
 * diet (keto, paleo, ...) or belong to a cuisine.
 *
 * Diets are not read from the meal files. They are worked out for each meal
 * as it is plotted (core/diet-compatibility.js), which is why the user's own
 * meals and remixed meals can match, and why the keto limit sits beside the
 * Keto box: it is the number that rule uses.
 *
 * State:
 *   state.dietFilter.included     string[] of DIETS keys
 *   state.cuisineFilter.included  string[] of cuisine labels
 *   state.dietCuisineFilterMatch  'all' (default, AND) | 'any' (OR), between the
 *                                 ticked diets and the cuisine group; ticked
 *                                 cuisines are always alternatives
 *   state.dietCuisineFilterScope  'any' (default) | 'all' (nothing else allowed)
 *   state.ketoSettings            saved overrides; perMealNetCarbs is edited here
 */

import { createRailSection } from './left-rail.js';
import { DIETS } from '../data/schema.js';
import { describeDiet } from '../core/diet-compatibility.js';
import { KETO_DEFAULTS, resolveKetoSettings } from '../core/keto.js';
import { escapeHtml, escapeAttr } from '../util/dom.js';

/* The allowed range for the keto limit is defined with the rule in
 * core/keto.js. Asking it to clamp an absurd value is how this panel learns
 * the range without keeping a second copy of it. */
const KETO_LIMIT_MIN = resolveKetoSettings({ perMealNetCarbs: -1e9 }).perMealNetCarbs;
const KETO_LIMIT_MAX = resolveKetoSettings({ perMealNetCarbs: 1e9 }).perMealNetCarbs;

function formatLimit(value) {
  return String(Math.round(value * 10) / 10);
}

export function mountDietCuisineFilter(host, { state, meals = [], getMeals = null }) {
  if (!host) return;

  const { root: section, body } = createRailSection({
    title: 'Filter by diet & cuisine',
    initiallyCollapsed: true,
    tooltip: 'Show only meals that fit a diet (keto, paleo, …) or belong to a cuisine. Diets are evaluated on each meal as plotted, including your own meals. Meals view only.',
  });
  host.appendChild(section);

  const dietOptions = Object.values(DIETS).map(d => ({ value: d.key, label: d.label, diet: d }));

  body.classList.add('diet-cuisine-filter');
  body.innerHTML = `
    <p class="diet-cuisine-help muted">
      Meals view only. A diet is worked out for each meal as it is plotted,
      so your own meals and remixed meals are judged like the built-in ones.
      Ticked cuisines are always alternatives (a meal has one cuisine); the
      switches below join the ticked diets and the cuisines.
    </p>
    <div class="filter-modes-row">
      <div class="filter-mode-pair">
        <span class="filter-mode-label muted">Other diets:</span>
        <div class="filter-scope-toggle seg-group" role="group"
             aria-label="Meals that also fit other diets"
             title="Allowed: a meal may also fit diets you did not tick. Not allowed: a meal is hidden when it also fits a diet you did not tick or, if cuisines are ticked, belongs to another cuisine.">
          <button type="button" class="seg-btn seg-btn-sm" data-scope="any">allowed</button>
          <button type="button" class="seg-btn seg-btn-sm" data-scope="all">not allowed</button>
        </div>
      </div>
      <div class="filter-mode-pair">
        <span class="filter-mode-label muted">Combine:</span>
        <div class="filter-match-toggle seg-group" role="group"
             aria-label="How ticked diets and cuisines combine"
             title="OR: a meal needs at least one ticked diet or one of the ticked cuisines. AND: it needs every ticked diet, and its cuisine must be one of the ticked cuisines. A meal has one cuisine, so ticked cuisines are always alternatives.">
          <button type="button" class="seg-btn seg-btn-sm" data-match="any">OR</button>
          <button type="button" class="seg-btn seg-btn-sm" data-match="all">AND</button>
        </div>
      </div>
    </div>

    <div class="diet-cuisine-block" data-block="diet">
      <header class="diet-cuisine-block-head">
        <strong class="diet-cuisine-block-title">Diet</strong>
        <button class="btn-link diet-cuisine-bulk" type="button" data-block="diet"></button>
      </header>
      <ul class="diet-cuisine-list">
        ${dietOptions.map(o => `
          <li class="diet-cuisine-item${o.value === 'keto' ? ' diet-cuisine-item-keto' : ''}">
            <label class="diet-cuisine-check" data-diet="${escapeAttr(o.value)}">
              <input type="checkbox" data-kind="diet" data-value="${escapeAttr(o.value)}">
              <span>${escapeHtml(o.label)}</span>
            </label>
            ${o.value === 'keto' ? `
              <label class="diet-keto-limit">
                <span class="diet-keto-limit-text">max net carbs per serving</span>
                <input class="input diet-keto-limit-input" type="number" inputmode="decimal"
                       min="${KETO_LIMIT_MIN}" max="${KETO_LIMIT_MAX}" step="any"
                       aria-label="Keto: maximum net carbs per serving, in grams">
                <span class="diet-keto-limit-unit" aria-hidden="true">g</span>
              </label>` : ''}
          </li>
        `).join('')}
      </ul>
    </div>

    <div class="diet-cuisine-block" data-block="cuisine">
      <header class="diet-cuisine-block-head">
        <strong class="diet-cuisine-block-title">Cuisine</strong>
        <button class="btn-link diet-cuisine-bulk" type="button" data-block="cuisine"></button>
      </header>
      <input class="input diet-cuisine-search" type="search"
             placeholder="Search cuisines…" aria-label="Search cuisines">
      <ul class="diet-cuisine-list diet-cuisine-list-cuisine"></ul>
      <p class="diet-cuisine-empty muted" hidden>None of the meals shown has a cuisine.</p>
    </div>
  `;

  const searchEl       = body.querySelector('.diet-cuisine-search');
  const cuisineListEl  = body.querySelector('.diet-cuisine-list-cuisine');
  const cuisineEmptyEl = body.querySelector('.diet-cuisine-empty');
  const cuisineBulkBtn = body.querySelector('.diet-cuisine-bulk[data-block="cuisine"]');
  const matchGroup     = body.querySelector('.filter-match-toggle');
  const scopeGroup     = body.querySelector('.filter-scope-toggle');
  const ketoInput      = body.querySelector('.diet-keto-limit-input');

  /* Ingredients carry no diet or cuisine and categories are built from
   * ingredients, so at those levels the section could only sit there doing
   * nothing. It is hidden rather than shown inert. */
  function applyViewLevelVisibility() {
    const level = state.get('viewLevel') || 'individual';
    section.hidden = level !== 'meal';
  }
  state.subscribe(s => s.viewLevel, applyViewLevelVisibility);
  applyViewLevelVisibility();

  function refreshToggles() {
    const matchCur = state.get('dietCuisineFilterMatch') || 'all';
    matchGroup.querySelectorAll('[data-match]').forEach(btn => {
      const on = btn.dataset.match === matchCur;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    const scopeCur = state.get('dietCuisineFilterScope') || 'any';
    scopeGroup.querySelectorAll('[data-scope]').forEach(btn => {
      const on = btn.dataset.scope === scopeCur;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }
  matchGroup.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-match]');
    if (!btn) return;
    state.set({ dietCuisineFilterMatch: btn.dataset.match });
  });
  scopeGroup.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-scope]');
    if (!btn) return;
    state.set({ dietCuisineFilterScope: btn.dataset.scope });
  });
  state.subscribe(s => s.dietCuisineFilterMatch, refreshToggles);
  state.subscribe(s => s.dietCuisineFilterScope, refreshToggles);
  refreshToggles();

  // --- Keto limit -----------------------------------------------------

  function refreshKeto() {
    const settings = resolveKetoSettings(state.get('ketoSettings'));
    if (ketoInput) ketoInput.value = formatLimit(settings.perMealNetCarbs);
    for (const o of dietOptions) {
      const label = body.querySelector(`.diet-cuisine-check[data-diet="${o.value}"]`);
      if (label) label.title = describeDiet(o.diet, settings);
    }
  }
  if (ketoInput) {
    // Committed on `change`, not on every keystroke: typing "15" would
    // otherwise filter the whole meal list at a limit of 1 on the way.
    ketoInput.addEventListener('change', () => {
      const raw = ketoInput.value.trim();
      const typed = raw === '' ? NaN : Number(raw);
      if (Number.isFinite(typed)) {
        const perMealNetCarbs = resolveKetoSettings({ perMealNetCarbs: typed }).perMealNetCarbs;
        const current = resolveKetoSettings(state.get('ketoSettings')).perMealNetCarbs;
        if (perMealNetCarbs !== current) {
          const saved = state.get('ketoSettings');
          const next = { ...(saved && typeof saved === 'object' ? saved : {}), perMealNetCarbs };
          // The slot holds overrides only (null = all defaults), so a
          // value typed back to the default removes the override rather
          // than pinning today's default into the saved settings.
          if (perMealNetCarbs === KETO_DEFAULTS.perMealNetCarbs) delete next.perMealNetCarbs;
          state.set({ ketoSettings: Object.keys(next).length > 0 ? next : null });
          return;
        }
      }
      // Nothing usable or nothing new: put the value in force back in the
      // box (this is also what shows an out-of-range entry being clamped).
      refreshKeto();
    });
  }
  state.subscribe(s => s.ketoSettings, refreshKeto);
  refreshKeto();

  // --- Cuisine list ---------------------------------------------------

  let allCuisines = [];
  let cuisinesRendered = false;

  // Strings only: the names are sorted and compared as text, and a saved or
  // imported selection is not guaranteed to hold nothing else.
  function selectedCuisines() {
    const included = (state.get('cuisineFilter') || {}).included;
    return Array.isArray(included) ? included.filter(c => typeof c === 'string' && c) : [];
  }

  function cuisineNames() {
    const source = typeof getMeals === 'function' ? (getMeals() || []) : meals;
    const names = new Set();
    for (const m of source) {
      if (m && typeof m.cuisine === 'string' && m.cuisine.trim()) names.add(m.cuisine.trim());
    }
    // A ticked cuisine stays listed even when no loaded meal has it (its
    // source may be switched off); otherwise it could not be unticked here.
    for (const c of selectedCuisines()) names.add(c);
    return [...names].sort((a, b) => a.localeCompare(b));
  }

  function applyCuisineSearch() {
    const q = searchEl.value.trim().toLowerCase();
    cuisineListEl.querySelectorAll('.diet-cuisine-item[data-cuisine]').forEach(li => {
      const c = li.dataset.cuisine || '';
      li.hidden = q ? !c.toLowerCase().includes(q) : false;
    });
  }

  /* Rebuilds the cuisine rows when the set of names changed; returns
   * whether it did. Skipping an identical rebuild keeps focus and scroll
   * position in the list across unrelated meal changes. */
  function renderCuisines() {
    const next = cuisineNames();
    const same = next.length === allCuisines.length && next.every((c, i) => c === allCuisines[i]);
    if (cuisinesRendered && same) return false;
    cuisinesRendered = true;
    allCuisines = next;
    cuisineListEl.innerHTML = next.map(c => `
      <li class="diet-cuisine-item" data-cuisine="${escapeAttr(c)}">
        <label class="diet-cuisine-check">
          <input type="checkbox" data-kind="cuisine" data-value="${escapeAttr(c)}">
          <span>${escapeHtml(c)}</span>
        </label>
      </li>
    `).join('');
    const none = next.length === 0;
    cuisineEmptyEl.hidden = !none;
    cuisineListEl.hidden = none;
    searchEl.hidden = none;
    cuisineBulkBtn.hidden = none;
    applyCuisineSearch();
    return true;
  }

  function refresh() {
    const dietIncluded    = new Set((state.get('dietFilter') || {}).included || []);
    const cuisineIncluded = new Set(selectedCuisines());
    // A selection can arrive from outside this panel (saved state, an
    // imported file); every ticked cuisine needs a row to be unticked from.
    if ([...cuisineIncluded].some(c => !allCuisines.includes(c))) renderCuisines();
    body.querySelectorAll('input[type="checkbox"][data-kind]').forEach(cb => {
      const set = cb.dataset.kind === 'diet' ? dietIncluded : cuisineIncluded;
      cb.checked = set.has(cb.dataset.value);
    });
    body.querySelectorAll('.diet-cuisine-bulk').forEach(btn => {
      const block = btn.dataset.block;
      const total = block === 'diet' ? dietOptions.length : allCuisines.length;
      const checked = block === 'diet' ? dietIncluded.size : cuisineIncluded.size;
      const majority = checked * 2 >= total;
      btn.textContent = majority ? 'Uncheck all' : 'Check all';
      btn.dataset.action = majority ? 'uncheck' : 'check';
    });
  }

  /* The meal list changes when a source is switched or a meal file arrives.
   * The rebuild waits one microtask so it reads the list after whichever
   * subscriber of the same change swaps it. */
  let rebuildQueued = false;
  function queueCuisineRebuild() {
    if (rebuildQueued) return;
    rebuildQueued = true;
    queueMicrotask(() => {
      rebuildQueued = false;
      if (renderCuisines()) refresh();
    });
  }
  state.subscribe(s => s.mealDataVersion, queueCuisineRebuild);
  state.subscribe(s => s.mealSources, queueCuisineRebuild);
  state.subscribe(s => s.userMeals, queueCuisineRebuild);
  // getMeals may only have meals to give once the Meals view is up.
  state.subscribe(s => s.viewLevel, queueCuisineRebuild);

  body.addEventListener('change', (ev) => {
    const cb = ev.target;
    if (!(cb instanceof HTMLInputElement) || !cb.dataset.kind) return;
    const kind = cb.dataset.kind;
    const value = cb.dataset.value;
    const slotKey = kind === 'diet' ? 'dietFilter' : 'cuisineFilter';
    const cur = new Set(((state.get(slotKey) || {}).included) || []);
    if (cb.checked) cur.add(value); else cur.delete(value);
    state.set({ [slotKey]: { included: [...cur] } });
  });

  body.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.diet-cuisine-bulk');
    if (!btn) return;
    const block = btn.dataset.block;
    const action = btn.dataset.action;
    if (block === 'diet') {
      state.set({
        dietFilter: { included: action === 'check' ? dietOptions.map(o => o.value) : [] },
      });
    } else {
      state.set({
        cuisineFilter: { included: action === 'check' ? allCuisines.slice() : [] },
      });
    }
  });

  searchEl.addEventListener('input', applyCuisineSearch);

  renderCuisines();
  refresh();
  state.subscribe(s => s.dietFilter,    refresh);
  state.subscribe(s => s.cuisineFilter, refresh);
}
