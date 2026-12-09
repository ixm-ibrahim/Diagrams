/* Tag filter section of the left rail.
 *
 * One chip per entry of the TAGS vocabulary. Ticking tags keeps the items
 * that carry them; what "carries" means depends on the level being viewed,
 * which is the one thing a tag list cannot say for itself, so the help text
 * under the heading changes with the level:
 *
 *   Ingredients — the food's own tags.
 *   Categories  — number-based tags from the category's average, any other
 *                 tag when a food in the category carries it.
 *   Meals       — meal-time tags from the meal itself, food-property tags
 *                 from the meal or the ingredients it lists, number-based
 *                 tags from the meal's own numbers.
 *
 * State:
 *   state.tagFilter       string[] of tag slugs (empty = no filter)
 *   state.tagFilterMatch  'any' (default, OR) | 'all' (AND)
 *   state.tagFilterScope  'any' (default) | 'all' (no other tags allowed)
 */

/* Read through the module namespace: the list of meal-time tags is only
 * used to word the help text, and a missing export must not keep the app
 * from starting. */
import * as mealRules from '../core/meal-rules.js';
import { createRailSection } from './left-rail.js';
import { TAGS, NUTRIENT_TAG_KEYS, nutrientTagRuleText } from '../data/schema.js';
import { escapeHtml, escapeAttr } from '../util/dom.js';

const TAG_LABELS = {
  'high-protein': 'High protein',
  'high-fiber':   'High fiber',
  'low-cal':      'Low calorie',
  'high-sodium':  'High sodium',
  'breakfast':    'Breakfast',
  'lunch':        'Lunch',
  'dinner':       'Dinner',
  'snack':        'Snack',
  'dessert':      'Dessert',
  'condiment':    'Condiment',
  'garnish':      'Garnish',
  'fermented':    'Fermented',
  'cured':        'Cured',
  'smoked':       'Smoked',
  'omega3-rich':  'Omega-3 rich',
  'iron-rich':    'Iron rich',
};

const labelOf = (tag) => TAG_LABELS[tag] || tag;

/* The three kinds of tag, taken from the lists the filter itself uses, so a
 * tag added to the vocabulary lands in the right sentence of the help text
 * without anyone remembering to move it. */
const OCCASION_TAGS = Array.isArray(mealRules.MEAL_OCCASION_TAGS)
  ? mealRules.MEAL_OCCASION_TAGS
  : ['breakfast', 'lunch', 'dinner', 'snack', 'dessert'];
const NUMBER_TAGS = TAGS.filter(t => NUTRIENT_TAG_KEYS.includes(t));
const MEAL_TIME_TAGS = TAGS.filter(t => OCCASION_TAGS.includes(t));
const PROPERTY_TAGS = TAGS.filter(t => !NUMBER_TAGS.includes(t) && !MEAL_TIME_TAGS.includes(t));

/* "Breakfast, lunch and dinner": the first name keeps its capital only when
 * it opens the sentence. */
function nameList(tags, { capital = false } = {}) {
  const names = tags.map(t => labelOf(t).toLowerCase());
  if (names.length === 0) return '';
  if (capital) names[0] = names[0].charAt(0).toUpperCase() + names[0].slice(1);
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const plural = (tags) => tags.length !== 1;

function mealHelp() {
  const parts = [];
  if (MEAL_TIME_TAGS.length > 0) {
    parts.push(`${nameList(MEAL_TIME_TAGS, { capital: true })} ${plural(MEAL_TIME_TAGS) ? 'are' : 'is'} `
      + `the meal's own ${plural(MEAL_TIME_TAGS) ? 'tags' : 'tag'}.`);
  }
  if (PROPERTY_TAGS.length > 0) {
    parts.push(`${nameList(PROPERTY_TAGS, { capital: true })} ${plural(PROPERTY_TAGS) ? 'match' : 'matches'} `
      + 'when the meal itself or a listed ingredient carries the tag.');
  }
  if (NUMBER_TAGS.length > 0) {
    parts.push(`${nameList(NUMBER_TAGS, { capital: true })} ${plural(NUMBER_TAGS) ? 'are' : 'is'} `
      + "worked out from the meal's numbers.");
  }
  return parts.join(' ');
}

const HELP_BY_LEVEL = {
  individual: 'An ingredient is kept when it carries a ticked tag.',
  category: (NUMBER_TAGS.length > 0
    ? `At this level a dot has a number-based tag (${nameList(NUMBER_TAGS)}) when its average qualifies, and any other tag `
    : 'At this level a dot has a tag ')
    + 'when one of its foods carries it.',
  meal: mealHelp(),
};

export function mountTagFilter(host, { state }) {
  if (!host) return;

  const { root: section, body } = createRailSection({
    title: 'Filter by tag',
    initiallyCollapsed: true,
    tooltip: 'Keep items that carry a tag, such as high protein, breakfast or fermented. OR keeps an item with any ticked tag; AND needs every ticked tag. What counts as carrying a tag depends on the level; the section explains it.',
  });
  host.appendChild(section);
  body.classList.add('tag-filter');

  body.innerHTML = `
    <p class="tag-filter-help muted">
      <span class="tag-filter-help-level"></span>
      With <strong>OR</strong> one ticked tag is enough; with
      <strong>AND</strong> every ticked tag is needed.
    </p>
    <div class="tag-filter-bulk-row">
      <button class="btn-link tag-filter-bulk" type="button"></button>
    </div>
    <div class="filter-modes-row">
      <div class="filter-mode-pair">
        <span class="filter-mode-label muted">Other tags:</span>
        <div class="filter-scope-toggle seg-group" role="group"
             aria-label="Items that carry other tags as well"
             title="Allowed: an item may carry other tags as well. Not allowed: an item is hidden when it carries a tag you did not tick, or no tag at all.">
          <button type="button" class="seg-btn seg-btn-sm" data-scope="any">allowed</button>
          <button type="button" class="seg-btn seg-btn-sm" data-scope="all">not allowed</button>
        </div>
      </div>
      <div class="filter-mode-pair">
        <span class="filter-mode-label muted">Combine:</span>
        <div class="filter-match-toggle seg-group" role="group"
             aria-label="How ticked tags combine"
             title="OR: an item needs at least one ticked tag. AND: it needs every ticked tag.">
          <button type="button" class="seg-btn seg-btn-sm" data-match="any">OR</button>
          <button type="button" class="seg-btn seg-btn-sm" data-match="all">AND</button>
        </div>
      </div>
    </div>
    <p class="tag-filter-summary muted" aria-live="polite"></p>
    <ul class="tag-filter-list">
      ${TAGS.map(t => `
        <li class="tag-filter-item">
          <label class="tag-chip" data-tag="${escapeAttr(t)}">
            <input type="checkbox" data-tag="${escapeAttr(t)}">
            <span>${escapeHtml(labelOf(t))}</span>
          </label>
        </li>
      `).join('')}
    </ul>
  `;

  const helpLevel  = body.querySelector('.tag-filter-help-level');
  const summary    = body.querySelector('.tag-filter-summary');
  const bulkBtn    = body.querySelector('.tag-filter-bulk');
  const matchGroup = body.querySelector('.filter-match-toggle');
  const scopeGroup = body.querySelector('.filter-scope-toggle');

  /* Tags that no ingredient carries (the meal-time tags lunch and dinner
   * today). Ticking one outside the Meals view hides everything, so those
   * chips are marked there. Worked out from the loaded data, not listed by
   * hand, and skipped when the data is not in the state yet. */
  function tagsNoIngredientCarries() {
    const ingredients = state.get('ingredients');
    if (!Array.isArray(ingredients) || ingredients.length === 0) return new Set();
    const carried = new Set();
    for (const ingredient of ingredients) {
      for (const tag of (ingredient && ingredient.tags) || []) carried.add(tag);
    }
    return new Set(TAGS.filter(t => !carried.has(t)));
  }
  const mealOnlyTags = tagsNoIngredientCarries();

  function applyViewLevel() {
    const level = state.get('viewLevel') || 'individual';
    helpLevel.textContent = HELP_BY_LEVEL[level] || HELP_BY_LEVEL.individual;
    const inMeals = level === 'meal';
    body.querySelectorAll('.tag-chip[data-tag]').forEach(chip => {
      const inert = !inMeals && mealOnlyTags.has(chip.dataset.tag);
      chip.classList.toggle('is-meal-only', inert);
      // A number-based tag says how it is judged: per serving, or per 100 g.
      chip.title = inert
        ? 'Only meals carry this tag. At this level it matches nothing; switch to Meals to use it.'
        : nutrientTagRuleText(chip.dataset.tag);
    });
  }
  state.subscribe(s => s.viewLevel, applyViewLevel);
  applyViewLevel();

  function refreshToggles() {
    const matchCur = state.get('tagFilterMatch') || 'any';
    matchGroup.querySelectorAll('[data-match]').forEach(btn => {
      const on = btn.dataset.match === matchCur;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    const scopeCur = state.get('tagFilterScope') || 'any';
    scopeGroup.querySelectorAll('[data-scope]').forEach(btn => {
      const on = btn.dataset.scope === scopeCur;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }
  matchGroup.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-match]');
    if (!btn) return;
    state.set({ tagFilterMatch: btn.dataset.match });
  });
  scopeGroup.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-scope]');
    if (!btn) return;
    state.set({ tagFilterScope: btn.dataset.scope });
  });
  state.subscribe(s => s.tagFilterMatch, refreshToggles);
  state.subscribe(s => s.tagFilterScope, refreshToggles);
  refreshToggles();

  function refresh() {
    const active = new Set(state.get('tagFilter') || []);
    body.querySelectorAll('input[type="checkbox"][data-tag]').forEach(cb => {
      cb.checked = active.has(cb.dataset.tag);
    });
    summary.textContent = active.size === 0
      ? 'No tag filter active.'
      : `${active.size} tag${active.size === 1 ? '' : 's'} active.`;
    const majorityChecked = active.size * 2 >= TAGS.length;
    bulkBtn.textContent = majorityChecked ? 'Uncheck all' : 'Check all';
    bulkBtn.dataset.action = majorityChecked ? 'uncheck' : 'check';
  }

  body.addEventListener('change', (ev) => {
    const cb = ev.target;
    if (!(cb instanceof HTMLInputElement) || !cb.dataset.tag) return;
    const t = cb.dataset.tag;
    const next = new Set(state.get('tagFilter') || []);
    if (cb.checked) next.add(t); else next.delete(t);
    state.set({ tagFilter: [...next] });
  });

  bulkBtn.addEventListener('click', () => {
    const action = bulkBtn.dataset.action;
    state.set({ tagFilter: action === 'check' ? TAGS.slice() : [] });
  });

  refresh();
  state.subscribe(s => s.tagFilter, refresh);
}
