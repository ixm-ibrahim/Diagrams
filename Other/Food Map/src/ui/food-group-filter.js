/* Food-group filter section of the left rail.
 *
 * Each food group has two buttons: "+" keeps only what belongs to the picked
 * groups, "−" hides the group. The filter applies at every level:
 *
 *   Ingredients — by the ingredient's own food group.
 *   Categories  — by the food groups of the foods a dot holds (nearly
 *                 always one).
 *   Meals       — by the food groups of the categories a meal lists. "−"
 *                 hides every meal that lists the group; "+" keeps the meals
 *                 that list a picked group (OR) or all of them (AND), and
 *                 "Other food groups: not allowed" drops meals that list
 *                 anything else as well.
 *
 * State:
 *   state.foodGroupFilter       { included: string[], excluded: string[] }
 *   state.foodGroupFilterMatch  'any' (default, OR) | 'all' (AND)
 *   state.foodGroupFilterScope  'any' (default) | 'all' (no other groups)
 */

import { createRailSection } from './left-rail.js';
import { FOOD_GROUPS } from '../data/schema.js';
import { escapeHtml, escapeAttr } from '../util/dom.js';

/* Levels at which the filter pipeline reads the two switches. Nothing reads
 * them for a single ingredient, so the row is hidden there. They are read
 * at Categories level, where nearly every dot sits in one food group and
 * AND with two groups marked + therefore hides nearly every dot; the row
 * shows there so that a switch set in Meals view is not left acting out of
 * sight. */
const SWITCH_LEVELS = ['category', 'meal'];

const SWITCH_TEXT = {
  meal: {
    scopeName: 'Meals that list other food groups as well',
    scopeTitle: 'Allowed: a meal may also list food groups you did not mark +. '
      + 'Not allowed: a meal is hidden when it lists a food group you did not mark +.',
    matchName: 'How food groups marked + combine',
    matchTitle: 'OR: a meal needs at least one food group marked +. AND: it needs every food group marked +.',
  },
  category: {
    scopeName: 'Dots that hold foods from other food groups as well',
    scopeTitle: 'Allowed: a dot may also hold foods from food groups you did not mark +. '
      + 'Not allowed: a dot that does is hidden. Nearly every dot sits in one food group, '
      + 'so this seldom changes anything.',
    matchName: 'How food groups marked + combine',
    matchTitle: 'OR: a dot needs foods from at least one food group marked +. AND: it needs foods '
      + 'from every one of them. Nearly every dot sits in one food group, so with two marked + '
      + 'almost nothing is shown.',
  },
};

export function mountFoodGroupFilter(host, { state }) {
  if (!host) return;

  const { root: section, body } = createRailSection({
    title: 'Filter by food group',
    initiallyCollapsed: true,
    tooltip: 'Use + to keep only chosen food groups (e.g. Vegetables) and − to hide one. Hiding a group hides its ingredients, its categories, and every meal that lists it.',
  });
  host.appendChild(section);

  const allGroups = [...FOOD_GROUPS].sort((a, b) => a.localeCompare(b));

  body.classList.add('food-group-filter');
  body.innerHTML = `
    <p class="food-group-filter-help muted">
      <strong>+</strong> keeps only what belongs to the groups you pick.
      <strong>−</strong> hides a group: its ingredients, its categories,
      and every meal that lists it.
    </p>
    <div class="food-group-filter-bulk-row">
      <button class="btn-link food-group-filter-bulk" type="button"></button>
      <span class="food-group-filter-summary muted" aria-live="polite"></span>
    </div>
    <div class="filter-modes-row">
      <div class="filter-mode-pair">
        <span class="filter-mode-label muted">Other food groups:</span>
        <div class="filter-scope-toggle seg-group" role="group">
          <button type="button" class="seg-btn seg-btn-sm" data-scope="any">allowed</button>
          <button type="button" class="seg-btn seg-btn-sm" data-scope="all">not allowed</button>
        </div>
      </div>
      <div class="filter-mode-pair">
        <span class="filter-mode-label muted">Combine:</span>
        <div class="filter-match-toggle seg-group" role="group">
          <button type="button" class="seg-btn seg-btn-sm" data-match="any">OR</button>
          <button type="button" class="seg-btn seg-btn-sm" data-match="all">AND</button>
        </div>
      </div>
    </div>
    <div class="food-group-filter-list meal-filter-options is-tri" role="list">
      ${allGroups.map(g => rowHtml(g, new Set(), new Set())).join('')}
    </div>
  `;
  const bulkBtn    = body.querySelector('.food-group-filter-bulk');
  const summary    = body.querySelector('.food-group-filter-summary');
  const matchGroup = body.querySelector('.filter-match-toggle');
  const scopeGroup = body.querySelector('.filter-scope-toggle');
  const modesRow   = body.querySelector('.filter-modes-row');
  const listEl     = body.querySelector('.food-group-filter-list');

  function read() {
    const f = state.get('foodGroupFilter') || {};
    return {
      included: new Set(Array.isArray(f.included) ? f.included : []),
      excluded: new Set(Array.isArray(f.excluded) ? f.excluded : []),
    };
  }
  function write(included, excluded) {
    state.set({
      foodGroupFilter: { included: [...included], excluded: [...excluded] },
    });
  }

  function rowHtml(group, included, excluded) {
    const s = included.has(group) ? 'include'
            : excluded.has(group) ? 'exclude' : 'off';
    const name = escapeAttr(group);
    return `
      <div class="meal-filter-option meal-filter-option-tri"
           data-value="${name}" data-state="${s}" role="listitem">
        <span class="meal-filter-option-label">${escapeHtml(group)}</span>
        <span class="tri-state-controls" role="group" aria-label="${name}">
          <button class="tri-state-btn" type="button" data-action="include"
                  aria-pressed="${s === 'include'}" aria-label="Keep only ${name}"
                  title="Keep only items in this food group (or in another group marked +)">+</button>
          <button class="tri-state-btn" type="button" data-action="exclude"
                  aria-pressed="${s === 'exclude'}" aria-label="Hide ${name}"
                  title="Hide this food group, its ingredients, its categories and every meal that lists it">−</button>
        </span>
      </div>`;
  }

  function summaryText(incN, excN) {
    const groups = (n) => `${n} ${n === 1 ? 'group' : 'groups'}`;
    if (incN && excN) return `Only ${groups(incN)} kept; ${groups(excN)} hidden.`;
    if (incN) return `Only ${groups(incN)} kept.`;
    if (excN) return `${groups(excN)} hidden.`;
    return 'No food-group filter active.';
  }

  function paint() {
    const { included, excluded } = read();
    listEl.innerHTML = allGroups.map(g => rowHtml(g, included, excluded)).join('');
    const incN = included.size;
    const excN = excluded.size;
    summary.textContent = summaryText(incN, excN);
    // The bulk button only works on "+": most marked + reads "Clear all",
    // otherwise "Include all". Groups marked − do not count towards it.
    const majorityIncluded = incN * 2 >= allGroups.length;
    bulkBtn.textContent = majorityIncluded ? 'Clear all' : 'Include all';
    bulkBtn.dataset.action = majorityIncluded ? 'clear' : 'include-all';
  }

  function refreshToggles() {
    const matchCur = state.get('foodGroupFilterMatch') || 'any';
    matchGroup.querySelectorAll('[data-match]').forEach(btn => {
      const on = btn.dataset.match === matchCur;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    const scopeCur = state.get('foodGroupFilterScope') || 'any';
    scopeGroup.querySelectorAll('[data-scope]').forEach(btn => {
      const on = btn.dataset.scope === scopeCur;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }
  matchGroup.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-match]');
    if (!btn) return;
    state.set({ foodGroupFilterMatch: btn.dataset.match });
  });
  scopeGroup.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-scope]');
    if (!btn) return;
    state.set({ foodGroupFilterScope: btn.dataset.scope });
  });
  state.subscribe(s => s.foodGroupFilterMatch, refreshToggles);
  state.subscribe(s => s.foodGroupFilterScope, refreshToggles);

  // The + / − buttons themselves work at every level; only the row of
  // switches comes and goes.
  function applyViewLevel() {
    const level = state.get('viewLevel') || 'individual';
    modesRow.hidden = !SWITCH_LEVELS.includes(level);
    const text = SWITCH_TEXT[level] || SWITCH_TEXT.meal;
    scopeGroup.setAttribute('aria-label', text.scopeName);
    scopeGroup.title = text.scopeTitle;
    matchGroup.setAttribute('aria-label', text.matchName);
    matchGroup.title = text.matchTitle;
  }
  state.subscribe(s => s.viewLevel, applyViewLevel);

  listEl.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.tri-state-btn');
    if (!btn) return;
    const row = btn.closest('.meal-filter-option-tri');
    if (!row) return;
    const value  = row.dataset.value;
    const action = btn.dataset.action;
    const current = row.dataset.state;
    const nextState = current === action ? 'off' : action;

    const { included, excluded } = read();
    included.delete(value);
    excluded.delete(value);
    if (nextState === 'include') included.add(value);
    if (nextState === 'exclude') excluded.add(value);
    write(included, excluded);

    // Writing the filter repaints the list and destroys the pressed button;
    // give keyboard focus back to its replacement.
    const again = [...listEl.querySelectorAll('.meal-filter-option-tri')]
      .find(r => r.dataset.value === value);
    const againBtn = again && again.querySelector(`.tri-state-btn[data-action="${action}"]`);
    if (againBtn) againBtn.focus({ preventScroll: true });
  });

  bulkBtn.addEventListener('click', () => {
    if (bulkBtn.dataset.action === 'clear') {
      write(new Set(), new Set());
    } else {
      write(new Set(allGroups), new Set());
    }
  });

  paint();
  refreshToggles();
  applyViewLevel();
  state.subscribe(s => s.foodGroupFilter, paint);
}
