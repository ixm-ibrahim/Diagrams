/* Name search in the header.
 *
 * Searches whatever the current view level plots (ingredients, categories or
 * meals) and hands the chosen item to state.selectedIngredientId, so the
 * detail panel, the scene halo and the table react exactly as they do to a
 * click on a dot. Ids in getHiddenIds() are never offered; the caller uses
 * that to keep foods ruled out by a dietary restriction out of the results.
 *
 * What shapes the code:
 *   - The dropdown is appended to <body>, because the header clips its
 *     children.
 *   - getHiddenIds() runs the whole filter pipeline, so it is asked once per
 *     search, never once per item.
 *   - Typing is debounced, so a burst of keystrokes runs one search.
 *   - Every match is ranked before any row is dropped. A scan that stops
 *     early loses the best matches whenever the dataset lists them late,
 *     which at Meals level is the usual case: most matches come through an
 *     ingredient, and the few meals named after the query sit among them.
 */

import { FOOD_GROUP_COLORS } from '../data/schema.js';
import { escapeHtml } from '../util/dom.js';
import { searchItems } from '../core/text-match.js';
import { MEAL_SOURCE_OPTIONS, resolveMealSources } from './meal-sources.js';

/* The dropdown opens with INITIAL_RESULTS rows and grows by RESULT_STEP on
 * "Show more". It scrolls, so a long list stays usable once expanded. */
const INITIAL_RESULTS = 20;
const RESULT_STEP     = 20;
const VIEWPORT_MARGIN = 8;

/* The most rows "Show all" can build. The cut is made after ranking, so it
 * only drops the weakest matches; a one-letter query at Meals level matches
 * over a thousand items, far more than anyone scans. */
const MAX_LISTED      = 500;

/* Long enough to fold a burst of typing into one search, short enough to
 * feel immediate. */
const DEBOUNCE_MS     = 120;

/* Fewer matches than this at Meals level, with the corpus patterns switched
 * off, and the list ends with a line saying where more dishes may be. The
 * corpus files are not searched for it: they are a large download, fetched
 * only once that source is switched on. */
const FEW_MATCHES     = 5;
const CORPUS_LABEL    = (MEAL_SOURCE_OPTIONS.find(option => option.key === 'corpus') || {}).label
  || 'Corpus patterns';

export function mountSearch(root, {
  state,
  getCurrentIngredients,
  getHiddenIds = () => null,
  /* Ingredient id → name, and → alternate names. With these a meal is found
   * by what goes into it, under any name that ingredient goes by. */
  getIngredientName = () => '',
  getIngredientAliases = () => [],
}) {
  if (!root) return;

  root.classList.add('search-box');
  // A search field's built-in clear button is about 12 px wide; this one is
  // large enough to hit. The spinner sits just to its left.
  root.innerHTML = `
    <input class="search-input input" type="search"
           placeholder="Search…" aria-label="Search ingredients, categories, or meals"
           autocomplete="off">
    <span class="search-spinner" aria-hidden="true" hidden></span>
    <button class="search-clear" type="button" aria-label="Clear search" title="Clear" hidden>×</button>
  `;
  const inputEl   = root.querySelector('.search-input');
  const clearBtn  = root.querySelector('.search-clear');
  const spinnerEl = root.querySelector('.search-spinner');

  function syncClearVisibility() {
    clearBtn.hidden = !inputEl.value;
  }
  function showSpinner() { spinnerEl.hidden = false; }
  function hideSpinner() { spinnerEl.hidden = true; }

  clearBtn.addEventListener('click', (ev) => {
    ev.preventDefault();
    inputEl.value = '';
    syncClearVisibility();
    close();
    inputEl.focus();
  });

  const dropdown = document.createElement('div');
  dropdown.className = 'search-dropdown';
  dropdown.hidden = true;
  dropdown.setAttribute('role', 'listbox');
  document.body.appendChild(dropdown);

  let allMatches   = [];   // ranked results the dropdown may list
  let lastResults  = [];   // the rows on screen: the first displayLimit of allMatches
  let totalMatches = 0;    // how many matched before the MAX_LISTED cut
  let activeIndex  = -1;
  let displayLimit = INITIAL_RESULTS;
  let debounceTimer = null;

  function close() {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    hideSpinner();
    if (dropdown.hidden) return;
    dropdown.hidden = true;
    dropdown.innerHTML = '';
    allMatches   = [];
    lastResults  = [];
    totalMatches = 0;
    activeIndex  = -1;
    displayLimit = INITIAL_RESULTS;
    // A preview pulse left on would have no menu to dismiss it.
    if (state.get('previewIngredientId') !== null) {
      state.set({ previewIngredientId: null });
    }
    document.removeEventListener('pointerdown', onOutside, true);
  }

  function onOutside(ev) {
    if (root.contains(ev.target) || dropdown.contains(ev.target)) return;
    close();
  }

  function positionDropdown() {
    if (dropdown.hidden) return;
    const rect = inputEl.getBoundingClientRect();
    // On a phone the input sits in a narrow, horizontally scrolling header;
    // anchored to it the dropdown would be tiny and possibly off screen, so
    // it spans the viewport instead.
    if (matchMedia('(max-width: 1150px)').matches) {
      dropdown.style.left  = `${VIEWPORT_MARGIN}px`;
      dropdown.style.right = `${VIEWPORT_MARGIN}px`;
      dropdown.style.top   = `${Math.round(rect.bottom + 4)}px`;
      dropdown.style.minWidth = '0';
      return;
    }
    dropdown.style.right = '';
    dropdown.style.left = `${Math.round(Math.max(VIEWPORT_MARGIN, rect.left))}px`;
    dropdown.style.top  = `${Math.round(rect.bottom + 4)}px`;
    dropdown.style.minWidth = `${Math.round(rect.width)}px`;
  }

  /* Ids of the ingredients a meal lists: the gram recipe when it has one,
   * and the example ingredients every meal record carries. */
  function listedIngredientIds(item) {
    const ids = new Set();
    if (Array.isArray(item.ingredients)) {
      for (const part of item.ingredients) {
        if (part && part.ingredientId) ids.add(part.ingredientId);
      }
    }
    if (Array.isArray(item.example_ingredients)) {
      for (const id of item.example_ingredients) {
        if (id) ids.add(id);
      }
    }
    return ids;
  }

  function aliasesOfIngredient(id) {
    const aliases = getIngredientAliases(id);
    return Array.isArray(aliases) ? aliases.filter(alias => typeof alias === 'string' && alias) : [];
  }

  /* Searching a meal by its ingredients is what makes "bagel" list the meals
   * that use a bagel, where its category would list every refined-grain dish. */
  function ingredientTerms(item) {
    const terms = [];
    for (const id of listedIngredientIds(item)) {
      const name = getIngredientName(id);
      if (name) terms.push(name);
      terms.push(...aliasesOfIngredient(id));
    }
    return terms;
  }

  /* A row found through an alternate name or an ingredient says so; without
   * that, "Zucchini" under a search for "courgette" looks like a mistake. */
  function hintFor(result) {
    if (result.matched === 'alias') {
      return result.via.length ? `also: ${result.via[0]}` : '';
    }
    if (result.matched !== 'extra') return '';
    const labels = [];
    for (const id of listedIngredientIds(result.item)) {
      const name = getIngredientName(id);
      if (!name) continue;
      let label = '';
      if (result.via.includes(name)) {
        label = name;
      } else {
        const alias = aliasesOfIngredient(id).find(a => result.via.includes(a));
        if (alias) label = `${name} (${alias})`;
      }
      if (label && !labels.includes(label)) labels.push(label);
    }
    return labels.length ? `uses ${labels.join(', ')}` : '';
  }

  function corpusHintHtml() {
    if (totalMatches >= FEW_MATCHES || state.get('viewLevel') !== 'meal') return '';
    if (resolveMealSources(state.get('mealSources')).corpus) return '';
    return `<p class="search-empty search-corpus-hint muted">More dishes may be among the corpus patterns,
      which are switched off. To search them too, tick “${escapeHtml(CORPUS_LABEL)}” under Meal sources in the left panel.</p>`;
  }

  function render() {
    if (lastResults.length === 0) {
      dropdown.innerHTML = `<p class="search-empty muted">No matches.</p>${corpusHintHtml()}`;
      return;
    }
    const rowsHtml = lastResults.map((result, i) => `
      <button class="search-row${i === activeIndex ? ' is-active' : ''}"
              type="button" role="option" data-index="${i}">
        <span class="search-swatch" style="background: ${swatchCss(result.item)};"
              aria-hidden="true"></span>
        <span class="search-text">
          <span class="search-name">${escapeHtml(result.item.name)}</span>
          <span class="search-sub muted">${escapeHtml(hintFor(result) || subtitleFor(result.item))}</span>
        </span>
      </button>
    `).join('');

    let footerHtml = '';
    const listed = allMatches.length;
    const shown = lastResults.length;
    if (listed > shown) {
      const remaining = listed - shown;
      const stepSize = Math.min(RESULT_STEP, remaining);
      // When one more step would show everything, "Show more" and "Show all"
      // are the same button; only the second is drawn.
      const showStepBtn = remaining > stepSize;
      footerHtml = `<div class="search-footer">`;
      if (showStepBtn) {
        footerHtml += `<button class="search-more" type="button" data-action="more">
          Show ${stepSize} more
        </button>`;
      }
      footerHtml += `<button class="search-more" type="button" data-action="all">
        Show all (${remaining}${showStepBtn ? ' more total' : ' more'})
      </button>`;
      footerHtml += `</div>`;
    }

    // Above the rows, so it is read before scrolling.
    const capHtml = totalMatches > listed
      ? `<p class="search-cap-notice muted">Showing the best ${listed} of ${totalMatches} matches — keep typing to narrow.</p>`
      : '';
    /* Near misses come only when nothing matched as typed; without this line
     * a list of other spellings reads as matches. */
    const nearMissHtml = lastResults[0].nearMiss
      ? '<p class="search-cap-notice search-near-miss muted">No exact match. Close spellings:</p>'
      : '';

    dropdown.innerHTML = nearMissHtml + capHtml + rowsHtml + footerHtml + corpusHintHtml();
  }

  function open(rawQuery) {
    const query = String(rawQuery || '').trim();
    if (!query) {
      close();
      return;
    }
    const hiddenSet = getHiddenIds();
    const candidates = (getCurrentIngredients() || []).filter(item => (
      item && item.name && !(hiddenSet && hiddenSet.has(item.id))
    ));
    const ranked = searchItems(candidates, query, { getExtra: ingredientTerms, limit: 0 });
    totalMatches = ranked.length;
    allMatches   = ranked.length > MAX_LISTED ? ranked.slice(0, MAX_LISTED) : ranked;
    displayLimit = INITIAL_RESULTS;
    lastResults  = allMatches.slice(0, displayLimit);
    activeIndex  = lastResults.length > 0 ? 0 : -1;
    dropdown.hidden = false;
    render();
    positionDropdown();
    hideSpinner();
    document.addEventListener('pointerdown', onOutside, true);
  }

  function expandResults(target) {
    if (allMatches.length === 0) return;
    displayLimit = target === 'all'
      ? allMatches.length
      : Math.min(displayLimit + RESULT_STEP, allMatches.length);
    lastResults = allMatches.slice(0, displayLimit);
    render();
    positionDropdown();
  }

  function commit(idx) {
    const result = lastResults[idx];
    if (!result) return;
    state.set({ selectedIngredientId: result.item.id });
    inputEl.value = '';
    syncClearVisibility();
    close();
    inputEl.blur();
  }

  /* The dropdown shows about eight rows at a time; without this the
   * highlight leaves the visible part after a few presses of ArrowDown. */
  function moveActive(step) {
    if (lastResults.length === 0) return;
    activeIndex = (activeIndex + step + lastResults.length) % lastResults.length;
    render();
    const row = dropdown.querySelector('.search-row.is-active');
    if (row) row.scrollIntoView({ block: 'nearest' });
  }

  /* The spinner shows at once, so there is feedback while the search waits
   * for typing to pause. Emptying the field skips the wait: it should clear
   * the results immediately. */
  function scheduleOpen(value) {
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    if (!value || !value.trim()) {
      debounceTimer = null;
      open(value);
      return;
    }
    showSpinner();
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      open(inputEl.value);
    }, DEBOUNCE_MS);
  }

  inputEl.addEventListener('input', () => {
    syncClearVisibility();
    scheduleOpen(inputEl.value);
  });
  inputEl.addEventListener('focus', () => {
    // Only when the dropdown is closed: "Show more" hands focus back to the
    // input, and searching again there would undo the expansion.
    if (inputEl.value.trim() && dropdown.hidden) scheduleOpen(inputEl.value);
  });

  inputEl.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (dropdown.hidden && !inputEl.value) {
        inputEl.blur();
      } else {
        inputEl.value = '';
        syncClearVisibility();
        close();
      }
      return;
    }
    if (dropdown.hidden) return;
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      moveActive(1);
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      moveActive(-1);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      if (activeIndex >= 0) commit(activeIndex);
    }
  });

  dropdown.addEventListener('click', (ev) => {
    const more = ev.target.closest('.search-more');
    if (more) {
      expandResults(more.dataset.action);
      // Focus goes back to the input so typing can continue.
      inputEl.focus();
      return;
    }
    const row = ev.target.closest('.search-row');
    if (!row) return;
    commit(+row.dataset.index);
  });

  // Hovering a row pulses its dot in the 3D scene without opening the detail
  // panel: it answers "where would this take me?" before the click.
  dropdown.addEventListener('pointerover', (ev) => {
    const row = ev.target.closest('.search-row');
    if (!row) return;
    const result = lastResults[+row.dataset.index];
    if (!result) return;
    if (state.get('previewIngredientId') !== result.item.id) {
      state.set({ previewIngredientId: result.item.id });
    }
  });
  dropdown.addEventListener('pointerout', (ev) => {
    // Moving from row to row is handled by pointerover; only leaving the
    // dropdown altogether ends the preview.
    if (dropdown.contains(ev.relatedTarget)) return;
    if (state.get('previewIngredientId') !== null) {
      state.set({ previewIngredientId: null });
    }
  });

  window.addEventListener('resize', positionDropdown);
  window.addEventListener('scroll', positionDropdown, true);

  // The listed ids belong to the dataset that was searched. Once the view
  // level or the grouping changes they may no longer resolve, so the results
  // are dropped instead of risking a selection that points at nothing.
  function reset() {
    inputEl.value = '';
    syncClearVisibility();
    close();
  }
  state.subscribe(s => s.viewLevel, reset);
  state.subscribe(s => s.categoryGroupBy, reset);

  return { close };
}

function swatchCss(item) {
  if (item.food_group && FOOD_GROUP_COLORS[item.food_group]) {
    const c = FOOD_GROUP_COLORS[item.food_group];
    return `rgb(${Math.round(c[0]*255)}, ${Math.round(c[1]*255)}, ${Math.round(c[2]*255)})`;
  }
  const [a = 0, p = 0, d = 0] = item.group_weights || [];
  return `rgb(${Math.round(a*255)}, ${Math.round(p*255)}, ${Math.round(d*255)})`;
}

function subtitleFor(item) {
  if (item.category === 'Meal') return item.cuisine || 'Meal';
  const parts = [item.food_group, item.category].filter(Boolean);
  return parts.join(' · ');
}
