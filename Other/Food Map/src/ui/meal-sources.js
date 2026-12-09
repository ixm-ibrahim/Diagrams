/* "Meal sources" section of the left rail.
 *
 * The Meals view can draw on four kinds of record, and they differ in how
 * far their numbers can be trusted: a recipe with gram quantities is exact,
 * the user's own meals are whatever was entered, and the corpus patterns
 * are estimates from category averages. Plotted together with no label,
 * every dot looked equally reliable, so the choice is a visible control and
 * the estimates stay off until asked for.
 *
 * State: state.mealSources = { curated, cookbook, mine, corpus } (booleans).
 * This module only renders the control and writes that key; loading and
 * plotting the chosen sources is the app's job.
 */

import { createRailSection } from './left-rail.js';
import { INITIAL_STATE } from '../state-shape.js';
import { escapeHtml, escapeAttr } from '../util/dom.js';

/* The defaults are the ones the state starts with, so that "not at its
 * default" means the same here, in the chips and in what gets saved. The
 * literal only covers a state shape that does not declare the key. */
const FALLBACK_DEFAULTS = { curated: true, cookbook: true, mine: true, corpus: false };
const declared = (INITIAL_STATE && INITIAL_STATE.mealSources) || {};

export const MEAL_SOURCE_DEFAULTS = Object.freeze(Object.fromEntries(
  Object.keys(FALLBACK_DEFAULTS).map(key => [
    key, typeof declared[key] === 'boolean' ? declared[key] : FALLBACK_DEFAULTS[key],
  ]),
));

export const MEAL_SOURCE_OPTIONS = Object.freeze([
  { key: 'curated',  label: 'Recipes (hand-written)' },
  { key: 'cookbook', label: 'Your cookbook' },
  { key: 'mine',     label: 'Your meals' },
  { key: 'corpus',   label: 'Corpus patterns (estimates)' },
]);

/** state.mealSources with every key present and boolean, whatever was saved. */
export function resolveMealSources(saved) {
  const out = { ...MEAL_SOURCE_DEFAULTS };
  if (saved && typeof saved === 'object') {
    for (const key of Object.keys(MEAL_SOURCE_DEFAULTS)) {
      if (typeof saved[key] === 'boolean') out[key] = saved[key];
    }
  }
  return out;
}

export function mountMealSources(host, { state, getSourceCounts = null } = {}) {
  if (!host || !state) return { root: null, refresh() {}, destroy() {} };

  const { root: section, body } = createRailSection({
    title: 'Meal sources',
    id: 'section-meal-sources',
    // Open from the start: with the estimates off by default, a closed
    // section would hide the only explanation of where the other meals went.
    initiallyCollapsed: false,
    tooltip: 'Choose which kinds of meal the Meals view shows. Corpus patterns are estimates from category averages'
      + (MEAL_SOURCE_DEFAULTS.corpus ? '.' : ', so they start switched off.'),
  });
  host.appendChild(section);

  body.classList.add('meal-sources');
  body.innerHTML = `
    <ul class="meal-sources-list">
      ${MEAL_SOURCE_OPTIONS.map(o => `
        <li class="meal-source-item">
          <label class="meal-source-check">
            <input type="checkbox" data-source="${escapeAttr(o.key)}">
            <span class="meal-source-label">${escapeHtml(o.label)}</span>
            <span class="meal-source-count muted" data-count-for="${escapeAttr(o.key)}"></span>
          </label>
        </li>
      `).join('')}
    </ul>
    <p class="meal-sources-note muted">
      Corpus patterns are ingredient combinations found across a large recipe
      collection; their numbers are estimates from category averages, not
      measured recipes.
    </p>
    <p class="meal-sources-empty" role="status" hidden>
      No source is switched on, so the Meals view is empty.
    </p>
  `;

  const emptyNote = body.querySelector('.meal-sources-empty');

  function refreshChecks() {
    const sources = resolveMealSources(state.get('mealSources'));
    body.querySelectorAll('input[type="checkbox"][data-source]').forEach(cb => {
      cb.checked = sources[cb.dataset.source] === true;
    });
    emptyNote.hidden = Object.values(sources).some(Boolean);
  }

  function refreshCounts() {
    const counts = typeof getSourceCounts === 'function' ? (getSourceCounts() || {}) : {};
    const sources = resolveMealSources(state.get('mealSources'));
    body.querySelectorAll('.meal-source-count').forEach(el => {
      const key = el.dataset.countFor;
      const n = Number(counts[key]);
      // A zero beside a source that is switched off may only mean its file
      // has not been loaded yet, so it is shown for sources that are on.
      const show = Number.isFinite(n) && (n > 0 || (n === 0 && sources[key]));
      el.textContent = show ? n.toLocaleString('en-US') : '';
      el.title = show ? `${n.toLocaleString('en-US')} ${n === 1 ? 'meal' : 'meals'}` : '';
    });
  }

  /* Counts are read one microtask after the change that prompted them, so
   * that whichever subscriber swaps the meal lists has already run. */
  let countsQueued = false;
  function queueCounts() {
    if (countsQueued) return;
    countsQueued = true;
    queueMicrotask(() => {
      countsQueued = false;
      refreshCounts();
    });
  }

  function applyViewLevelVisibility() {
    section.hidden = (state.get('viewLevel') || 'individual') !== 'meal';
  }

  function onChange(ev) {
    const cb = ev.target;
    if (!(cb instanceof HTMLInputElement) || !cb.dataset.source) return;
    const next = resolveMealSources(state.get('mealSources'));
    next[cb.dataset.source] = cb.checked;
    state.set({ mealSources: next });
  }
  body.addEventListener('change', onChange);

  const unsubscribe = [
    state.subscribe(s => s.mealSources, () => { refreshChecks(); queueCounts(); }),
    state.subscribe(s => s.mealDataVersion, queueCounts),
    state.subscribe(s => s.userMeals, queueCounts),
    state.subscribe(s => s.viewLevel, applyViewLevelVisibility),
  ];

  refreshChecks();
  refreshCounts();
  applyViewLevelVisibility();

  return {
    root: section,
    refresh() { refreshChecks(); refreshCounts(); },
    destroy() {
      unsubscribe.forEach(off => off && off());
      body.removeEventListener('change', onChange);
      section.remove();
    },
  };
}
