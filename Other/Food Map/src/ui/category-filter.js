/* Category filter section of the left rail.
 *
 * Each category has two buttons: "+" keeps only what belongs to the picked
 * categories, "−" hides the category. The filter applies at every level:
 *
 *   Ingredients — by the ingredient's own category.
 *   Categories  — by the categories a group holds: one for a category dot,
 *                 several when the view is grouped by food group.
 *   Meals       — by the categories a meal lists. "−" hides every meal that
 *                 lists the category; "+" keeps the meals that list a picked
 *                 category (OR) or all of them (AND), and "Other categories:
 *                 not allowed" drops meals that list anything else as well.
 *
 * State:
 *   state.categoryFilter       { included: string[], excluded: string[] }
 *   state.categoryFilterMatch  'any' (default, OR) | 'all' (AND)
 *   state.categoryFilterScope  'any' (default) | 'all' (no other categories)
 */

import { createRailSection } from './left-rail.js';
import { escapeHtml, escapeAttr } from '../util/dom.js';

/* Levels at which the filter pipeline reads the two switches. An ingredient
 * has exactly one category, so nothing reads them there and the row is
 * hidden. They are read at Categories level (AND with two categories marked
 * + leaves no single-category dot standing), so the row shows there too: a
 * switch set in Meals view must not keep acting out of sight. */
const SWITCH_LEVELS = ['category', 'meal'];

const SWITCH_TEXT = {
  meal: {
    scopeName: 'Meals that list other categories as well',
    scopeTitle: 'Allowed: a meal may also list categories you did not mark +. '
      + 'Not allowed: a meal is hidden when it lists a category you did not mark +.',
    matchName: 'How categories marked + combine',
    matchTitle: 'OR: a meal needs at least one category marked +. AND: it needs every category marked +.',
  },
  category: {
    scopeName: 'Dots that hold other categories as well',
    scopeTitle: 'Allowed: a dot may also hold categories you did not mark +. Not allowed: a dot '
      + 'that does is hidden. This only matters for a dot that holds several categories, '
      + 'such as a food group.',
    matchName: 'How categories marked + combine',
    matchTitle: 'OR: a dot needs at least one category marked +. AND: it needs every category '
      + 'marked +. A dot that is one category cannot hold two, so with two marked + only a dot '
      + 'that holds several categories, such as a food group, can match.',
  },
};

export function mountCategoryFilter(host, { state, ingredients }) {
  if (!host) return;

  const { root: section, body } = createRailSection({
    title: 'Filter by category',
    initiallyCollapsed: true,
    tooltip: 'Use + to keep only chosen categories (e.g. Poultry) and − to hide one. Hiding a category hides its ingredients, the category itself, and every meal that lists it.',
  });
  host.appendChild(section);

  const allCategories = Array.from(new Set(ingredients.map(i => i.category)))
    .filter(Boolean)
    .sort();

  body.classList.add('category-filter');
  body.innerHTML = `
    <p class="filter-help category-filter-help muted">
      <strong>+</strong> keeps only what belongs to the categories you pick.
      <strong>−</strong> hides a category: its ingredients, the category
      itself, and every meal that lists it.
    </p>
    <div class="category-filter-controls">
      <input class="input category-filter-search" type="search"
             placeholder="Search categories…" aria-label="Search categories">
    </div>
    <div class="category-filter-bulk-row">
      <button class="btn-link category-filter-bulk" type="button"></button>
    </div>
    <div class="filter-modes-row">
      <div class="filter-mode-pair">
        <span class="filter-mode-label muted">Other categories:</span>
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
    <p class="category-filter-summary muted" aria-live="polite"></p>
    <div class="category-filter-list meal-filter-options is-tri" role="list"></div>
  `;
  const searchEl   = body.querySelector('.category-filter-search');
  const bulkBtn    = body.querySelector('.category-filter-bulk');
  const matchGroup = body.querySelector('.filter-match-toggle');
  const scopeGroup = body.querySelector('.filter-scope-toggle');
  const modesRow   = body.querySelector('.filter-modes-row');
  const summary    = body.querySelector('.category-filter-summary');
  const listEl     = body.querySelector('.category-filter-list');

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
  applyViewLevel();

  function refreshToggles() {
    const matchCur = state.get('categoryFilterMatch') || 'any';
    matchGroup.querySelectorAll('[data-match]').forEach(btn => {
      const on = btn.dataset.match === matchCur;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    const scopeCur = state.get('categoryFilterScope') || 'any';
    scopeGroup.querySelectorAll('[data-scope]').forEach(btn => {
      const on = btn.dataset.scope === scopeCur;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }
  matchGroup.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-match]');
    if (!btn) return;
    state.set({ categoryFilterMatch: btn.dataset.match });
  });
  scopeGroup.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-scope]');
    if (!btn) return;
    state.set({ categoryFilterScope: btn.dataset.scope });
  });
  state.subscribe(s => s.categoryFilterMatch, refreshToggles);
  state.subscribe(s => s.categoryFilterScope, refreshToggles);
  refreshToggles();

  function read() {
    const f = state.get('categoryFilter') || {};
    return {
      included: new Set(Array.isArray(f.included) ? f.included : []),
      excluded: new Set(Array.isArray(f.excluded) ? f.excluded : []),
    };
  }
  function write(included, excluded) {
    state.set({
      categoryFilter: { included: [...included], excluded: [...excluded] },
    });
  }

  function rowHtml(category, included, excluded) {
    const s = included.has(category) ? 'include'
            : excluded.has(category) ? 'exclude' : 'off';
    const name = escapeAttr(category);
    return `
      <div class="meal-filter-option meal-filter-option-tri"
           data-value="${name}" data-state="${s}" role="listitem">
        <span class="meal-filter-option-label">${escapeHtml(category)}</span>
        <span class="tri-state-controls" role="group" aria-label="${name}">
          <button class="tri-state-btn" type="button" data-action="include"
                  aria-pressed="${s === 'include'}" aria-label="Keep only ${name}"
                  title="Keep only items in this category (or in another category marked +)">+</button>
          <button class="tri-state-btn" type="button" data-action="exclude"
                  aria-pressed="${s === 'exclude'}" aria-label="Hide ${name}"
                  title="Hide this category, its ingredients and every meal that lists it">−</button>
        </span>
      </div>`;
  }

  function summaryText(incN, excN) {
    const cats = (n) => `${n} ${n === 1 ? 'category' : 'categories'}`;
    if (incN && excN) return `Only ${cats(incN)} kept; ${cats(excN)} hidden.`;
    if (incN) return `Only ${cats(incN)} kept.`;
    if (excN) return `${cats(excN)} hidden.`;
    return 'No category filter active.';
  }

  function paint() {
    const { included, excluded } = read();
    const q = (searchEl.value || '').trim().toLowerCase();
    const shown = q ? allCategories.filter(c => c.toLowerCase().includes(q)) : allCategories;

    // Marked categories are repeated at the top, outside the search, so
    // the current selection is always in sight and can be undone.
    const pinned = allCategories.filter(c => included.has(c) || excluded.has(c));
    const pinnedHtml = pinned.length
      ? `<div class="compose-meals-pinned" role="group" aria-label="Active selection">
           ${pinned.map(c => rowHtml(c, included, excluded)).join('')}
         </div>
         <div class="compose-meals-divider" aria-hidden="true">all categories</div>`
      : '';
    const fullHtml = shown.length
      ? shown.map(c => rowHtml(c, included, excluded)).join('')
      : '<p class="muted" style="padding: 8px 4px 4px;">No matches</p>';

    listEl.innerHTML = pinnedHtml + fullHtml;

    const incN = included.size;
    const excN = excluded.size;
    summary.textContent = summaryText(incN, excN);

    // The bulk button only works on "+": most marked + reads "Clear all",
    // otherwise "Include all".
    const majorityIncluded = incN * 2 >= allCategories.length;
    bulkBtn.textContent = majorityIncluded ? 'Clear all' : 'Include all';
    bulkBtn.dataset.action = majorityIncluded ? 'clear' : 'include-all';
  }

  listEl.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.tri-state-btn');
    if (!btn) return;
    const row = btn.closest('.meal-filter-option-tri');
    if (!row) return;
    const value  = row.dataset.value;
    const action = btn.dataset.action;
    const current = row.dataset.state;
    const nextState = current === action ? 'off' : action;

    const wasPinned = !!row.closest('.compose-meals-pinned');

    const { included, excluded } = read();
    included.delete(value);
    excluded.delete(value);
    if (nextState === 'include') included.add(value);
    if (nextState === 'exclude') excluded.add(value);
    write(included, excluded);
    refocus(value, action, wasPinned);
  });

  /* Writing the filter repaints the list, which destroys the button that
   * was just pressed and drops keyboard focus to the page. Focus goes back
   * to the same button of the same row (the copy that was used, pinned or
   * not, when it still exists) without scrolling the list. */
  function refocus(value, action, wasPinned) {
    const rows = [...listEl.querySelectorAll('.meal-filter-option-tri')]
      .filter(r => r.dataset.value === value);
    if (rows.length === 0) return;
    const pinned = rows.find(r => r.closest('.compose-meals-pinned'));
    const listed = rows.find(r => !r.closest('.compose-meals-pinned'));
    const target = (wasPinned ? (pinned || listed) : (listed || pinned));
    const btn = target && target.querySelector(`.tri-state-btn[data-action="${action}"]`);
    if (btn) btn.focus({ preventScroll: true });
  }

  searchEl.addEventListener('input', paint);

  bulkBtn.addEventListener('click', () => {
    if (bulkBtn.dataset.action === 'clear') {
      write(new Set(), new Set());
    } else {
      write(new Set(allCategories), new Set());
    }
  });

  paint();
  state.subscribe(s => s.categoryFilter, paint);
}
