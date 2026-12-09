/* "Modify all meals": the left-rail section that adds categories to, or
 * removes them from, the category list of every corpus pattern at once.
 * Each row has a tri-state +/− control:
 *   + → category added to every pattern     (state.mealComposition.added)
 *   − → category taken out of every pattern (state.mealComposition.removed)
 * Empty arrays mean no overlay.
 *
 * Only an estimate's numbers come from its category list. A gram recipe is
 * worked out from its weights and the user's own meals are edited where they
 * were built, so the overlay leaves both alone (see aggregateMeals). The
 * shipped estimates are the corpus patterns, so the section is shown only at
 * the Meals level while that source is switched on: anywhere else it would
 * offer a control that changes nothing.
 */

import { createRailSection } from './left-rail.js';
import { escapeHtml, escapeAttr } from '../util/dom.js';
import { resolveMealSources } from './meal-sources.js';

/** Whether the overlay has anything to act on: a view with corpus patterns in it. */
export function compositionCanAct(state) {
  return state.get('viewLevel') === 'meal' && resolveMealSources(state.get('mealSources')).corpus === true;
}

export function mountComposeMealsSection(host, { state, ingredients }) {
  if (!host) return () => {};
  const { root: section, body } = createRailSection({
    title: 'Modify all meals',
    initiallyCollapsed: true,
    id: 'section-modify-meals',
    tooltip: 'Add or remove a category in every corpus pattern at once: + adds it, − takes it out. '
      + 'Patterns are estimates from their categories; recipes with gram amounts and your own meals are not changed.',
  });
  host.appendChild(section);
  const showWhenUseful = () => { section.hidden = !compositionCanAct(state); };
  showWhenUseful();
  const offLevel = state.subscribe(s => s.viewLevel, showWhenUseful);
  const offSources = state.subscribe(s => s.mealSources, showWhenUseful);
  const offBody = mountComposeMeals(body, { state, ingredients });
  return () => {
    offLevel();
    offSources();
    offBody();
  };
}

export function mountComposeMeals(host, { state, ingredients }) {
  if (!host) return () => {};

  host.classList.add('compose-meals');
  host.innerHTML = `
    <p class="compose-meals-blurb muted">
      Add or remove a category in every corpus pattern (estimate). Recipes with
      gram amounts and your own meals are not changed. Dots reposition live.
    </p>
    <div class="compose-meals-head">
      <input class="compose-meals-search input" type="search"
             placeholder="Search categories…" aria-label="Search categories">
      <button class="compose-meals-reset" type="button">Reset</button>
    </div>
    <div class="compose-meals-summary muted"></div>
    <div class="compose-meals-list meal-filter-options is-tri" role="list"></div>
  `;

  const searchEl  = host.querySelector('.compose-meals-search');
  const resetEl   = host.querySelector('.compose-meals-reset');
  const summaryEl = host.querySelector('.compose-meals-summary');
  const listEl    = host.querySelector('.compose-meals-list');

  const allCategories = Array.from(new Set(ingredients.map(i => i.category))).sort();

  function readComposition() {
    const c = state.get('mealComposition') || {};
    return {
      added:   new Set(Array.isArray(c.added)   ? c.added   : []),
      removed: new Set(Array.isArray(c.removed) ? c.removed : []),
    };
  }

  function writeComposition(added, removed) {
    state.set({
      mealComposition: { added: [...added], removed: [...removed] },
    });
  }

  function rowHtml(category, added, removed, pinned = false) {
    const s = added.has(category) ? 'include'
            : removed.has(category) ? 'exclude'
            : 'off';
    return `
      <div class="meal-filter-option meal-filter-option-tri${pinned ? ' is-pinned' : ''}"
           data-value="${escapeAttr(category)}" data-state="${s}" role="listitem">
        <span class="meal-filter-option-label">${escapeHtml(category)}</span>
        <span class="tri-state-controls" role="group" aria-label="${escapeAttr(category)} include or exclude">
          <button class="tri-state-btn" type="button" data-action="include"
                  aria-pressed="${s === 'include'}" title="Add this category to every corpus pattern">+</button>
          <button class="tri-state-btn" type="button" data-action="exclude"
                  aria-pressed="${s === 'exclude'}" title="Take this category out of every corpus pattern">−</button>
        </span>
      </div>`;
  }

  function paint() {
    const { added, removed } = readComposition();
    const q = (searchEl.value || '').trim().toLowerCase();
    const shown = q ? allCategories.filter(c => c.toLowerCase().includes(q)) : allCategories;

    // Every category in the overlay is COPIED (not moved) to a pinned group
    // at the top, so the overlay in force is seen without scrolling. The
    // pinned group ignores the search on purpose: a search must not hide a
    // choice that is in force. The click handler works by value, so either
    // copy of a category toggles it.
    const pinned = allCategories.filter(c => added.has(c) || removed.has(c));
    const pinnedHtml = pinned.length
      ? `<div class="compose-meals-pinned" role="group" aria-label="Active overlay">
           ${pinned.map(c => rowHtml(c, added, removed, true)).join('')}
         </div>
         <div class="compose-meals-divider" aria-hidden="true">all categories</div>`
      : '';
    const fullHtml = shown.length
      ? shown.map(c => rowHtml(c, added, removed)).join('')
      : '<p class="muted" style="padding: 8px 4px 4px;">No matches</p>';

    listEl.innerHTML = pinnedHtml + fullHtml;

    const summary = [];
    if (added.size > 0)   summary.push(`+${added.size}`);
    if (removed.size > 0) summary.push(`−${removed.size}`);
    summaryEl.textContent = summary.length ? `Overlay: ${summary.join(' / ')}` : '';
  }
  paint();

  listEl.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.tri-state-btn');
    if (!btn) return;
    const row = btn.closest('.meal-filter-option-tri');
    if (!row) return;
    const value  = row.dataset.value;
    const action = btn.dataset.action;
    const current = row.dataset.state;
    const nextState = current === action ? 'off' : action;

    const { added, removed } = readComposition();
    added.delete(value);
    removed.delete(value);
    if (nextState === 'include') added.add(value);
    if (nextState === 'exclude') removed.add(value);
    writeComposition(added, removed);
    // Paint will refresh from state via the subscribe below; the optimistic
    // dataset update keeps the button feedback instant in the same frame.
    row.dataset.state = nextState;
    row.querySelector('.tri-state-btn[data-action="include"]').setAttribute('aria-pressed', String(nextState === 'include'));
    row.querySelector('.tri-state-btn[data-action="exclude"]').setAttribute('aria-pressed', String(nextState === 'exclude'));
  });

  searchEl.addEventListener('input', paint);

  resetEl.addEventListener('click', () => {
    writeComposition(new Set(), new Set());
  });

  const unsubscribe = state.subscribe(s => s.mealComposition, paint);
  return unsubscribe;
}

