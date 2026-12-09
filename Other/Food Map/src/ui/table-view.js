/* Sortable, filterable table of the current dataset.
 *
 * Columns: identity (name, food group, category, subcategory and, for meals,
 * the source), every nutrient in NUTRIENT_FIELDS in the unit the app is
 * showing (per 100 g or per serving), and a derived Score.
 *
 * Composition with the rest of the app:
 *   - getCurrentIngredients() is the current dataset: ingredients, category
 *     aggregates or meal aggregates, depending on viewLevel.
 *   - getHiddenSet() is the set of ids the filters hide. Hidden rows are
 *     dropped, not faded; the selected row alone stays, as a dimmed ghost,
 *     so the detail panel has something to point at.
 *   - Selecting a row (click, Enter or Space) sets selectedIngredientId, the
 *     slice a pick in the 3D view sets, so the selection carries across views.
 *   - The body is only rebuilt while state.view is 'table'; changes made
 *     while the 3D view is showing are caught up with when the table is shown.
 *   - The view sits under the fixed app header (.app-header) and pads itself
 *     by the height the header really has.
 *
 * State read:
 *   tableColumns      column id → visible. A column the saved map does not
 *                     mention falls back to the column's own default.
 *   compositeWeights  nutrient → weight for the Score column.
 *   tableSort         { column, direction: 'asc' | 'desc' } | null. Applied
 *                     only while its column is on screen, so the row order
 *                     always has a visible cause.
 *   nutrientUnit, thresholds, thresholdsServing, thresholdMode,
 *   axes and nutrientPrefs (each nutrient's "Best when" direction).
 *
 * Score column: Σ weight × position, where position is the nutrient's value
 * in the unit shown, scaled 0–1 across the dataset at this level and flipped
 * when low is best. Rescaled across the rows shown so the best one reads 100.
 */

import {
  NUTRIENT_FIELDS, NUTRIENT_META, FOOD_GROUPS, FOOD_GROUP_COLORS,
} from '../data/schema.js';
import { scaleForItem } from '../core/unit.js';
import {
  computeScores, scoredNutrients,
  compositeWeight, compositeScorer, nutrientDirections, valueEnvelope,
  COMPOSITE_WEIGHT_MAX,
} from '../core/scoring.js';
import { defaultConstraintFor, defaultConstraintForServing } from '../core/nutrient-defaults.js';
import { matchesQuery } from '../core/text-match.js';
import { beginLoading } from './loading.js';
import { MEAL_SOURCE_OPTIONS } from './meal-sources.js';
import { mealSourceKey } from '../core/meal-rules.js';
import { escapeHtml, escapeAttr, cssEscape } from '../util/dom.js';


/* Identity columns run broadest → most refined. Each column carries a
 * `defaultWidth` because the table is fixed-layout: without one every column
 * would get an equal share. The user can drag any edge to override.
 *   always          cannot be switched off
 *   defaultVisible  false = off until the user ticks it in the Columns menu
 *   levels          the view levels the column exists at (default: all) */
const COLUMN_DEFS = [
  { id: 'name',          label: 'Name',        type: 'text',    align: 'left',  defaultWidth: 220, always: true },
  { id: 'food_group',    label: 'Food group',  type: 'text',    align: 'left',  defaultWidth: 130 },
  { id: 'category',      label: 'Category',    type: 'text',    align: 'left',  defaultWidth: 140 },
  { id: 'subcategory',   label: 'Subcategory', type: 'text',    align: 'left',  defaultWidth: 140 },
  { id: 'source',        label: 'Source',      type: 'text',    align: 'left',  defaultWidth: 130,
    defaultVisible: false, levels: ['meal'] },
  ...NUTRIENT_FIELDS.map(n => ({
    id: n, label: NUTRIENT_META[n].label, type: 'nutrient', align: 'right', defaultWidth: 84,
  })),
  { id: 'composite',     label: 'Score',       type: 'composite', align: 'right', defaultWidth: 110 },
];
const COLUMN_BY_ID = new Map(COLUMN_DEFS.map(c => [c.id, c]));
// The columns the Keto view puts first among the numbers, in this order.
const KETO_LEAD_COLUMNS = ['net_carbs', 'fat', 'protein'];

/* What the Source column prints: the name the Meal sources control gives
 * the source, read from the control itself, since that is where the user
 * chooses among them. Both kinds of corpus record are one choice there. */
const SOURCE_LABELS = new Map(MEAL_SOURCE_OPTIONS.map(option => [option.key, option.label]));

/* Markers after a meal's name. A meal whose numbers are category averages
 * and one worked out from gram amounts sit in the same list, and the
 * difference in how far to trust them is not visible in the numbers. */
const ESTIMATE_FLAG = '<abbr class="row-flag row-flag-estimate" title="'
  + escapeAttr('Estimate: the nutrients come from category averages, not from a recipe with gram amounts.')
  + '">est.</abbr>';
// A gram list nobody weighed: an ingredient remix saved at typical servings.
const TYPICAL_FLAG = '<abbr class="row-flag row-flag-estimate" title="'
  + escapeAttr('Estimate: each ingredient is counted at its typical serving, not at amounts anyone weighed.')
  + '">est.</abbr>';
const RECIPE_FLAG = '<span class="row-flag row-flag-recipe" title="'
  + escapeAttr('Recipe: the nutrients are worked out from the gram amounts of its ingredients.')
  + '">recipe</span>';

const DIRECTION_ARROW = { min: '↓', max: '↑' };
const DIRECTION_WORDS = { min: 'best when low', max: 'best when high' };

const collator = new Intl.Collator();

function unitWords(unit) {
  return unit === 'serving' ? 'per serving' : 'per 100g';
}

function sourceLabel(item) {
  if (!item.isUserMade && !item.source) return '';
  return SOURCE_LABELS.get(mealSourceKey(item)) || String(item.source);
}

function isColumnOn(saved, column) {
  if (column.always) return true;
  const value = saved[column.id];
  if (value == null) return column.defaultVisible !== false;
  return value !== false;
}

export function mountTableView(host, {
  state, getCurrentIngredients, getActiveSet = () => null, getHiddenSet = () => null,
  ranges, getThresholdDefaults = null,
}) {
  if (!host) return null;

  host.classList.add('table-view');
  host.innerHTML = `
    <div class="table-toolbar">
      <div class="table-toolbar-left">
        <button class="btn btn-ghost table-columns-btn" type="button"
                aria-haspopup="true" aria-expanded="false">
          <span>Columns</span>
          <span aria-hidden="true">▾</span>
        </button>
        <input class="input table-search" type="search"
               placeholder="Search…"
               aria-label="Search by name">
        <span class="table-rowcount muted" aria-live="polite"></span>
      </div>
    </div>
    <div class="table-columns-menu" hidden role="menu"></div>
    <div class="table-scroll">
      <table class="data-table">
        <thead></thead>
        <tbody></tbody>
      </table>
    </div>
  `;

  const columnsBtn  = host.querySelector('.table-columns-btn');
  const columnsMenu = host.querySelector('.table-columns-menu');
  const searchEl    = host.querySelector('.table-search');
  const rowcountEl  = host.querySelector('.table-rowcount');
  const scrollEl    = host.querySelector('.table-scroll');
  const tableEl     = host.querySelector('.data-table');
  const theadEl     = host.querySelector('.data-table thead');
  const tbodyEl     = host.querySelector('.data-table tbody');

  const currentUnit = () => (state.get('nutrientUnit') === 'serving' ? 'serving' : '100g');
  const isShown = () => state.get('view') === 'table';

  // --- Keeping clear of the app header ---

  /* The app header is fixed over the top of this view, and it wraps onto a
   * second row when its controls do not fit between the side panels. The
   * layout sets aside one row's height for it, so a wrapped header covered
   * most of the toolbar: the Columns button, the search box, the row count.
   * How far the header really reaches down over this view is measured here
   * and handed to the style sheet, which pads the view and places the
   * Columns menu by it. */
  const headerEl = document.querySelector('.app-header');
  function clearHeader() {
    // While the view is hidden it measures as an empty box at the origin,
    // which is where its top edge sits when shown.
    const overlap = headerEl.getBoundingClientRect().bottom - host.getBoundingClientRect().top;
    const covered = overlap > 0;
    host.classList.toggle('clears-header', covered);
    if (covered) host.style.setProperty('--table-header-clearance', `${Math.ceil(overlap)}px`);
    else host.style.removeProperty('--table-header-clearance');
  }
  if (headerEl && typeof ResizeObserver === 'function') {
    new ResizeObserver(clearHeader).observe(headerEl);
    clearHeader();
  }

  /* Where the threshold sliders sit before the user moves them, for one
   * unit. Score mode needs it to tell a moved slider from an untouched one.
   * main.js owns the real map and can hand it in; the fallback derives the
   * same windows from the dataset ranges. */
  const fallbackDefaults = new Map();
  function thresholdDefaults(unit) {
    if (typeof getThresholdDefaults === 'function') {
      const given = getThresholdDefaults(unit);
      if (given && typeof given === 'object') return given;
    }
    if (!fallbackDefaults.has(unit)) {
      const map = {};
      for (const n of NUTRIENT_FIELDS) {
        if (!ranges || !ranges[n]) continue;
        map[n] = unit === 'serving'
          ? defaultConstraintForServing(n, ranges)
          : defaultConstraintFor(n, ranges);
      }
      fallbackDefaults.set(unit, map);
    }
    return fallbackDefaults.get(unit);
  }

  function directions() {
    return nutrientDirections({
      axes: state.get('axes'),
      nutrientPrefs: state.get('nutrientPrefs'),
    });
  }

  // --- Search box ---

  /* Matches on the name and the aliases, word by word, through the matcher
   * the header search uses, so "eggs" finds "Egg (whole)" in both places.
   * A query word may also sit inside a longer word: this box used to be a
   * plain substring filter, and "berry" has to keep listing Strawberry and
   * "nut" Walnut, as the header search does. The matcher only looks three
   * letters in or deeper, which is what stops "ice" from listing every rice.
   * Not persisted: a stale search after a reload would hide rows for no
   * reason the user can see. */
  const SEARCH_OPTIONS = { insideWords: true };
  let searchQuery = '';
  searchEl.addEventListener('input', () => {
    searchQuery = searchEl.value.trim();
    scheduleBodyRender(SLIDER_DEBOUNCE_MS);
  });
  function matchesSearch(item) {
    if (matchesQuery(item.name, searchQuery, SEARCH_OPTIONS)) return true;
    return Array.isArray(item.aliases)
      && item.aliases.some(alias => matchesQuery(alias, searchQuery, SEARCH_OPTIONS));
  }
  /* The placeholder names what the box is about to search, which changes
   * with the view level. */
  function syncSearchPlaceholder() {
    const level = state.get('viewLevel') || 'individual';
    const noun = level === 'meal' ? 'meals'
      : level === 'category'
        ? (state.get('categoryGroupBy') === 'subcategory' ? 'subcategories'
          : state.get('categoryGroupBy') === 'food_group' ? 'food groups'
          : 'categories')
        : 'ingredients';
    searchEl.placeholder = `Search ${noun}…`;
    searchEl.setAttribute('aria-label', `Search ${noun} by name`);
  }
  syncSearchPlaceholder();
  state.subscribe(s => s.viewLevel,       syncSearchPlaceholder);
  state.subscribe(s => s.categoryGroupBy, syncSearchPlaceholder);

  // --- Columns menu (column visibility + Score weights) ---

  function renderColumnsMenu() {
    const cols = state.get('tableColumns') || {};
    const weights = state.get('compositeWeights') || {};
    const level = state.get('viewLevel');
    const dirs = directions();

    // Columns the current view level never shows are left out, so the menu
    // does not offer toggles that have no effect.
    const colItems = COLUMN_DEFS
      .filter(c => !c.always && !viewLevelHidesColumn(level, c))
      .map(c => `
          <label class="table-columns-item">
            <input type="checkbox" data-column="${c.id}" ${isColumnOn(cols, c) ? 'checked' : ''}>
            <span>${escapeHtml(c.label)}</span>
          </label>`).join('');

    const weightItems = NUTRIENT_FIELDS.map(n => {
      const w = compositeWeight(weights, n);
      const label = NUTRIENT_META[n].label;
      return `
        <label class="table-weight-item">
          <span class="table-weight-label">${escapeHtml(label)}<span class="table-weight-dir" data-direction-for="${n}"
                title="Counted as ${DIRECTION_WORDS[dirs[n]]}.">${DIRECTION_ARROW[dirs[n]]}</span></span>
          <input type="range" min="0" max="${COMPOSITE_WEIGHT_MAX}" step="0.1" value="${w}"
                 data-weight="${n}" aria-label="${escapeAttr(label)} weight, ${DIRECTION_WORDS[dirs[n]]}">
          <span class="table-weight-value muted">${w.toFixed(1)}×</span>
        </label>`;
    }).join('');

    columnsMenu.innerHTML = `
      <div class="table-columns-section">
        <div class="table-columns-title">Visible columns</div>
        ${colItems}
      </div>
      <div class="table-columns-section">
        <div class="table-columns-title">Composite-score weights</div>
        <div class="table-columns-hint muted">↓ counts as better when low, ↑ when high.
          Change it under “Best when” in the axis picker.</div>
        ${weightItems}
      </div>
    `;

    columnsMenu.querySelectorAll('input[data-column]').forEach(cb => {
      cb.addEventListener('change', () => {
        const id = cb.dataset.column;
        const next = { ...state.get('tableColumns'), [id]: cb.checked };
        state.set({ tableColumns: next });
      });
    });
    columnsMenu.querySelectorAll('input[data-weight]').forEach(slider => {
      slider.addEventListener('input', () => {
        const id = slider.dataset.weight;
        const v = Number(slider.value);
        const next = { ...state.get('compositeWeights'), [id]: v };
        state.set({ compositeWeights: next });
      });
    });
  }

  /* The menu is built once per view level, but its inputs must follow the
   * state when something else changes it (the Keto view sets weights; an
   * import or a reset replaces both maps). Updating the inputs in place,
   * rather than rebuilding the menu, leaves a slider that is being dragged
   * alone: it already holds the value the state has. */
  function syncColumnsMenu() {
    const cols = state.get('tableColumns') || {};
    const weights = state.get('compositeWeights') || {};
    const dirs = directions();
    columnsMenu.querySelectorAll('input[data-column]').forEach(cb => {
      const def = COLUMN_BY_ID.get(cb.dataset.column);
      if (def) cb.checked = isColumnOn(cols, def);
    });
    columnsMenu.querySelectorAll('input[data-weight]').forEach(slider => {
      const n = slider.dataset.weight;
      const w = compositeWeight(weights, n);
      if (Number(slider.value) !== w) slider.value = String(w);
      const valueEl = slider.parentElement.querySelector('.table-weight-value');
      if (valueEl) valueEl.textContent = `${w.toFixed(1)}×`;
      slider.setAttribute('aria-label', `${NUTRIENT_META[n].label} weight, ${DIRECTION_WORDS[dirs[n]]}`);
    });
    columnsMenu.querySelectorAll('[data-direction-for]').forEach(el => {
      const dir = dirs[el.dataset.directionFor];
      el.textContent = DIRECTION_ARROW[dir];
      el.title = `Counted as ${DIRECTION_WORDS[dir]}.`;
    });
  }

  columnsBtn.addEventListener('click', () => {
    const open = !columnsMenu.hidden;
    columnsMenu.hidden = open;
    columnsBtn.setAttribute('aria-expanded', String(!open));
  });
  // pointerdown in the capture phase, so the containment check sees the
  // original target before a change inside the menu can detach it.
  document.addEventListener('pointerdown', (ev) => {
    if (columnsMenu.hidden) return;
    if (columnsMenu.contains(ev.target) || columnsBtn.contains(ev.target)) return;
    columnsMenu.hidden = true;
    columnsBtn.setAttribute('aria-expanded', 'false');
  }, true);
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && !columnsMenu.hidden) {
      columnsMenu.hidden = true;
      columnsBtn.setAttribute('aria-expanded', 'false');
    }
  });

  // --- Header ---

  /* Category aggregates have category === name, and meal aggregates carry
   * the placeholder category 'Meal', so those identity columns would only
   * repeat themselves at those levels. */
  function viewLevelHidesColumn(level, column) {
    if (column.levels && !column.levels.includes(level)) return true;
    if (level === 'category') {
      return column.id === 'category' || column.id === 'subcategory';
    }
    if (level === 'meal') {
      return column.id === 'food_group'
          || column.id === 'category'
          || column.id === 'subcategory';
    }
    return false;
  }

  function visibleColumns() {
    const cols = state.get('tableColumns') || {};
    const level = state.get('viewLevel');
    const shown = COLUMN_DEFS.filter(c => !viewLevelHidesColumn(level, c) && isColumnOn(cols, c));
    if (state.get('ketoView') !== true) return shown;
    /* The Keto view is about net carbs, fat and protein, so those come
     * straight after the name: on a phone the first number columns are the
     * only ones in view beside it. */
    const lead = KETO_LEAD_COLUMNS.map(id => shown.find(c => c.id === id)).filter(Boolean);
    const rest = shown.filter(c => !lead.includes(c));
    const at = rest.findIndex(c => c.type !== 'text');
    return at < 0 ? [...rest, ...lead] : [...rest.slice(0, at), ...lead, ...rest.slice(at)];
  }

  /* The saved sort can name a column that is switched off, that does not
   * exist at this view level, or (from an older or hand-edited save) that
   * does not exist at all. Sorting by something the header cannot show
   * would leave the order unexplained. */
  function activeSort(cols) {
    const sort = state.get('tableSort');
    if (!sort || typeof sort !== 'object') return null;
    if (sort.direction !== 'asc' && sort.direction !== 'desc') return null;
    return cols.some(c => c.id === sort.column) ? sort : null;
  }

  function headerTitle(column, unit) {
    if (column.type === 'nutrient') {
      return `${column.label}, ${NUTRIENT_META[column.id].unit} ${unitWords(unit)}`;
    }
    if (column.type === 'composite') {
      return `Score, from ${unitWords(unit)} values. Each nutrient is scaled 0–1 across this list, `
        + 'counted as better when low or high (its “Best when” setting), multiplied by its weight '
        + 'and added up. 100 is the best of the rows shown. Weights are in the Columns menu.';
    }
    if (column.id === 'source') return 'Where the meal comes from, named as in the Meal sources section';
    return '';
  }

  function dotColorCss(item) {
    // The dot follows the active legend scheme, like the spheres in 3D.
    if ((state.get('colorScheme') || 'rgb') === 'food_group') {
      let r = 0, g = 0, b = 0, total = 0;
      const fgw = item.food_group_weights;
      if (fgw) {
        for (const grp of FOOD_GROUPS) {
          const w = fgw[grp]; if (!(w > 0)) continue;
          const c = FOOD_GROUP_COLORS[grp]; if (!c) continue;
          r += w * c[0]; g += w * c[1]; b += w * c[2]; total += w;
        }
      } else if (item.food_group && FOOD_GROUP_COLORS[item.food_group]) {
        const c = FOOD_GROUP_COLORS[item.food_group];
        r = c[0]; g = c[1]; b = c[2]; total = 1;
      }
      if (total > 0) {
        return `rgb(${Math.round(r/total*255)}, ${Math.round(g/total*255)}, ${Math.round(b/total*255)})`;
      }
      return 'rgb(128, 128, 128)';
    }
    const [a = 0, p = 0, d = 0] = item.group_weights || [];
    return `rgb(${Math.round(a * 255)}, ${Math.round(p * 255)}, ${Math.round(d * 255)})`;
  }

  // Widths the user dragged, by column id. Session-only.
  const columnWidths = new Map();

  function renderHeader() {
    const cols = visibleColumns();
    const sort = activeSort(cols);
    const unit = currentUnit();
    /* Sorting replaces the header it was started from. Without handing the
     * focus on to the new button, a keyboard user who pressed Enter on
     * "Carbs" would have to tab back to it to reverse the order. */
    const focusedTh = theadEl.contains(document.activeElement)
      ? document.activeElement.closest('th[data-column]') : null;
    const focusedColumn = focusedTh ? focusedTh.dataset.column : null;
    theadEl.innerHTML = `
      <tr>
        ${cols.map(c => {
          const isSort = !!sort && sort.column === c.id;
          const arrow = isSort ? (sort.direction === 'asc' ? '▲' : '▼') : '';
          const sortAttr = isSort
            ? ` aria-sort="${sort.direction === 'asc' ? 'ascending' : 'descending'}"` : '';
          const styleParts = [];
          if (c.align === 'right') styleParts.push('text-align: right');
          // A width the user dragged wins; otherwise the column's default.
          const w = columnWidths.get(c.id) || c.defaultWidth;
          if (w) styleParts.push(`width: ${w}px`);
          const styleAttr = styleParts.length ? ` style="${styleParts.join('; ')}"` : '';
          const alignAttr = c.align ? ` data-align="${c.align}"` : '';
          const title = headerTitle(c, unit);
          const titleAttr = title ? ` title="${escapeAttr(title)}"` : '';
          return `<th class="col-${c.id}" data-column="${c.id}"${alignAttr}${sortAttr}${styleAttr}>
                    <button class="data-th-btn" type="button"${titleAttr}>
                      <span>${escapeHtml(c.label)}</span>
                      <span class="data-th-arrow" aria-hidden="true">${arrow}</span>
                    </button>
                    <div class="th-resize" data-column-resize="${c.id}" aria-hidden="true"></div>
                  </th>`;
        }).join('')}
      </tr>
    `;
    theadEl.querySelectorAll('th[data-column]').forEach(th => {
      // The handler sits on the button, not the whole th, so a press on the
      // resize handle does not also sort.
      const sortBtn = th.querySelector('.data-th-btn');
      if (sortBtn) sortBtn.addEventListener('click', () => {
        const id = th.dataset.column;
        const current = activeSort(visibleColumns());
        let next;
        if (!current || current.column !== id) {
          next = { column: id, direction: 'asc' };
        } else if (current.direction === 'asc') {
          next = { column: id, direction: 'desc' };
        } else {
          next = null;
        }
        state.set({ tableSort: next });
      });
    });
    theadEl.querySelectorAll('.th-resize').forEach(handle => {
      handle.addEventListener('pointerdown', (ev) => startResize(ev, handle));
    });
    if (focusedColumn) {
      const again = theadEl.querySelector(`th[data-column="${cssEscape(focusedColumn)}"] .data-th-btn`);
      if (again) again.focus({ preventScroll: true });
    }
  }

  function startResize(ev, handle) {
    const th = handle.closest('th');
    if (!th) return;
    ev.preventDefault();
    ev.stopPropagation();
    const startX = ev.clientX;
    const startW = th.getBoundingClientRect().width;
    const column = handle.dataset.columnResize;
    handle.setPointerCapture(ev.pointerId);
    handle.classList.add('is-dragging');
    tableEl.classList.add('is-resizing');

    function onMove(mv) {
      const dx = mv.clientX - startX;
      const next = Math.max(48, Math.round(startW + dx));
      th.style.width = `${next}px`;
      columnWidths.set(column, next);
    }
    function onUp() {
      handle.releasePointerCapture(ev.pointerId);
      handle.classList.remove('is-dragging');
      tableEl.classList.remove('is-resizing');
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
    }
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  }

  // --- Rows ---

  /* A single .join over a few thousand rows takes long enough to be felt, so
   * a large body is streamed in chunks across animation frames with a
   * progress indicator (whose delayed fade keeps it out of sight for short
   * renders). `renderToken` lets a newer render cancel one still streaming:
   * the older one checks the token between chunks and stops. */
  const CHUNK_ROW_THRESHOLD = 800;
  const CHUNK_SIZE = 500;
  let renderToken = 0;
  let activeLoadingHandle = null;

  // Score mode tints each row on the green→red ramp the 3D dots use. A soft
  // alpha keeps the row text readable in both themes.
  const SCORE_GOOD_RGB = [0.30, 0.78, 0.45];
  const SCORE_BAD_RGB  = [0.92, 0.36, 0.32];
  function scoreTintCss(t) {
    const r = SCORE_GOOD_RGB[0] + (SCORE_BAD_RGB[0] - SCORE_GOOD_RGB[0]) * t;
    const g = SCORE_GOOD_RGB[1] + (SCORE_BAD_RGB[1] - SCORE_GOOD_RGB[1]) * t;
    const b = SCORE_GOOD_RGB[2] + (SCORE_BAD_RGB[2] - SCORE_GOOD_RGB[2]) * t;
    return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, 0.20)`;
  }

  function sortKeyText(item, columnId) {
    if (columnId === 'source') return sourceLabel(item);
    return item[columnId] == null ? '' : String(item[columnId]);
  }

  function textCell(value, align) {
    return `<td${align} title="${escapeAttr(value)}">${escapeHtml(value)}</td>`;
  }

  function nameCell(item, align) {
    const dot = `<span class="ingredient-color-dot" style="background: ${dotColorCss(item)}" aria-hidden="true"></span>`;
    const text = `<span class="cell-name-text">${escapeHtml(item.name)}</span>`;
    const estimateFlag = item.kind === 'ingredient' ? TYPICAL_FLAG : ESTIMATE_FLAG;
    const flags = (item.isEstimate === true ? ` ${estimateFlag}` : '')
      + (item.kind === 'exact' ? ` ${RECIPE_FLAG}` : '');
    /* The cell itself must stay a table cell (a flex cell loses its
     * fixed-layout width), so the row that has a marker gets an inner flex
     * box: the name gives way with an ellipsis and the marker stays in view.
     * The space before a marker is not laid out there; it keeps the name and
     * the marker apart as text ("Mapo tofu est."), for copying and for
     * screen readers. */
    const inner = flags ? `<div class="cell-name-wrap">${dot}${text}${flags}</div>` : dot + text;
    return `<td class="cell-name"${align} title="${escapeAttr(item.name)}">${inner}</td>`;
  }

  /* `ctx` holds what is the same for every row of one render; `scorePct` is
   * this row's Score (0–100), or null when the Score column is off. */
  function buildRowHtml(item, scorePct, ctx) {
    const scale = scaleForItem(item, ctx.unit);
    const cells = ctx.cols.map(c => {
      const align = c.align === 'right' ? ' style="text-align: right"' : '';
      if (c.id === 'name') return nameCell(item, align);
      if (c.type === 'composite') {
        return `<td${align} title="${scorePct.toFixed(0)} / 100">
          <div class="composite-cell">
            <div class="composite-bar" style="--pct: ${scorePct.toFixed(1)}%"></div>
            <span class="composite-value">${scorePct.toFixed(0)}</span>
          </div>
        </td>`;
      }
      if (c.type === 'nutrient') {
        return textCell(NUTRIENT_META[c.id].format((+item[c.id] || 0) * scale), align);
      }
      return textCell(sortKeyText(item, c.id), align);
    }).join('');

    const isSelected = item.id === ctx.selectedId;
    const classes = [];
    if (isSelected) classes.push('is-selected');
    let styleAttr = '';
    if (ctx.tints) {
      classes.push('is-scored');
      // The pinned Name cell has a background of its own, so it is handed the tint.
      const tint = scoreTintCss(ctx.tints.get(item.id) || 0);
      styleAttr = ` style="background: ${tint}; --row-tint: ${tint}"`;
    }
    // Only the selected row can be both hidden and present (see renderBody);
    // the class dims it so the user can tell the selection is filtered out.
    if (ctx.hiddenSet && ctx.hiddenSet.has(item.id)) classes.push('is-filtered-out');
    const classAttr = classes.length ? ` class="${classes.join(' ')}"` : '';
    const currentAttr = isSelected ? ' aria-current="true"' : '';
    const tabindex = item.id === ctx.tabStopId ? 0 : -1;
    return `<tr data-id="${escapeAttr(item.id)}" tabindex="${tabindex}"${classAttr}${currentAttr}${styleAttr}>${cells}</tr>`;
  }

  function rowFor(id) {
    return id == null ? null : tbodyEl.querySelector(`tr[data-id="${cssEscape(id)}"]`);
  }

  /* The column headers are sticky, so the top of the scroll box is not free:
   * a row scrolled "into view" at its very top would sit under them. Their
   * height depends on which labels wrap, and so on the widths the user has
   * dragged, which is why it is read before each scroll rather than written
   * into the style sheet. */
  function scrollRowIntoView(row, options) {
    if (!row || typeof row.scrollIntoView !== 'function') return;
    const headerHeight = theadEl.offsetHeight;
    if (headerHeight > 0) scrollEl.style.scrollPaddingTop = `${headerHeight}px`;
    row.scrollIntoView(options);
  }

  /* After a re-render that can reorder rows, keep the row the user is on in
   * view. block:'nearest' does nothing when the row is already fully
   * visible, so the view only moves when the reorder pushed the row out.
   * Instant, not smooth: a stream of updates during a slider drag must not
   * pile up competing scroll animations. */
  function keepInView(id) {
    scrollRowIntoView(rowFor(id), { block: 'nearest' });
  }

  /* Whether any of the row shows between the column headers and the bottom
   * of the scroll box. */
  function rowInView(row) {
    if (!row) return false;
    const box = row.getBoundingClientRect();
    const view = scrollEl.getBoundingClientRect();
    return box.bottom > view.top + theadEl.offsetHeight && box.top < view.bottom;
  }

  // What the rows were last ordered by; see renderBody.
  let lastPlaceKey = null;

  // --- Keyboard ---

  /* Only one row is in the tab order (a "roving" tab stop): with every row a
   * stop, Tab could not get past a table of a thousand rows. Tab lands on
   * that row, the arrow keys walk from it, Enter or Space selects.
   * `tabStopId` is the row the user last put there (by focusing or selecting
   * it); until there is one, renderBody falls back to the first row. */
  let tabStopId = null;
  function setTabStop(row) {
    if (!row) return;
    const previous = tbodyEl.querySelector('tr[tabindex="0"]');
    if (previous && previous !== row) previous.tabIndex = -1;
    row.tabIndex = 0;
    tabStopId = row.dataset.id;
  }
  /* The browser's own scroll on focus centres a row that was out of sight
   * and knows nothing of the sticky headers; scrolling by the nearest edge
   * instead moves the view one row at a time under the arrow keys. */
  function focusRow(row) {
    if (!row) return;
    setTabStop(row);
    row.focus({ preventScroll: true });
    scrollRowIntoView(row, { block: 'nearest' });
  }
  function stepRows(row, count) {
    let target = row;
    for (let i = 0; i < Math.abs(count); i++) {
      const next = count > 0 ? target.nextElementSibling : target.previousElementSibling;
      if (!next) break;
      target = next;
    }
    return target;
  }
  // One row less than fits under the headers, so a page step keeps a row of
  // the previous page in sight.
  function rowsPerPage(row) {
    const rowHeight = row.offsetHeight || 37;
    const room = scrollEl.clientHeight - theadEl.offsetHeight;
    return Math.max(1, Math.floor(room / rowHeight) - 1);
  }

  tbodyEl.addEventListener('keydown', (ev) => {
    const row = ev.target;
    // Keys pressed inside something a row contains are not for the row.
    if (!(row instanceof Element) || !row.matches('tr[data-id]')) return;
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    let target = null;
    switch (ev.key) {
      case 'Enter':
      case ' ':
      case 'Spacebar':
        ev.preventDefault();   // Space would otherwise scroll the table
        state.set({ selectedIngredientId: row.dataset.id });
        return;
      case 'ArrowDown': target = stepRows(row, 1); break;
      case 'ArrowUp':   target = stepRows(row, -1); break;
      case 'PageDown':  target = stepRows(row, rowsPerPage(row)); break;
      case 'PageUp':    target = stepRows(row, -rowsPerPage(row)); break;
      case 'Home':      target = tbodyEl.firstElementChild; break;
      case 'End':       target = tbodyEl.lastElementChild; break;
      default: return;
    }
    ev.preventDefault();
    if (target && target !== row) focusRow(target);
  });
  // A row focused by a click or by Tab becomes the tab stop, so leaving the
  // table and tabbing back returns to it.
  tbodyEl.addEventListener('focusin', (ev) => {
    const row = ev.target instanceof Element ? ev.target.closest('tr[data-id]') : null;
    if (!row) return;
    setTabStop(row);
    // Tab can land on a row that lies half under the column headers; the
    // browser counts that as in view and leaves it there. A click needs no
    // help: it selects the row, and the selection scrolls it into view.
    if (row.matches(':focus-visible')) scrollRowIntoView(row, { block: 'nearest' });
  });

  /* A re-render replaces every row, which drops keyboard focus if a row had
   * it. The id is remembered so focus can go back to the same row once it
   * exists again; a large body arrives in chunks, so that can be several
   * frames later. Focusing anything outside the rows withdraws the request. */
  let focusToRestore = null;
  function focusedRowId() {
    const active = document.activeElement;
    if (!active || !tbodyEl.contains(active)) return null;
    const row = active.closest('tr[data-id]');
    return row ? row.dataset.id : null;
  }
  function restoreFocus() {
    if (focusToRestore == null) return false;
    const row = rowFor(focusToRestore);
    if (!row) return false;
    focusToRestore = null;
    setTabStop(row);
    row.focus({ preventScroll: true });
    scrollRowIntoView(row, { block: 'nearest' });
    return true;
  }
  document.addEventListener('focusin', (ev) => {
    if (!tbodyEl.contains(ev.target)) focusToRestore = null;
  });

  // --- Body ---

  /* The body depends on some thirty state slices, and the meal level can
   * hold several thousand rows. Three things keep that affordable:
   *   - scheduleBodyRender() coalesces a burst of changes (clearing a
   *     filter touches several slices at once) into one rebuild per frame;
   *   - scheduleBodyRender(ms) is a trailing debounce for the sources that
   *     fire on every drag tick (weight and threshold sliders, typing in the
   *     search box). Without it each tick restarted the chunked render and
   *     the table sat half-built for the whole drag;
   *   - while the table is not the view on screen nothing is rebuilt at
   *     all: the body is marked stale and rebuilt once when it is shown.
   * renderBody() cancels anything pending, so a direct render and a queued
   * one never both run. */
  let bodyRaf = 0;
  let bodyDebounce = 0;
  let bodyStale = true;
  const SLIDER_DEBOUNCE_MS = 90;
  function scheduleBodyRender(debounceMs = 0) {
    if (!isShown()) { bodyStale = true; return; }
    // Also used directly as a state subscriber, where the first argument is
    // the slice value: only a positive number selects the debounce.
    if (typeof debounceMs === 'number' && debounceMs > 0) {
      clearTimeout(bodyDebounce);
      bodyDebounce = setTimeout(() => { bodyDebounce = 0; renderBody(); }, debounceMs);
      return;
    }
    if (bodyRaf) return;
    bodyRaf = requestAnimationFrame(() => { bodyRaf = 0; renderBody(); });
  }

  function renderBody() {
    if (bodyRaf) { cancelAnimationFrame(bodyRaf); bodyRaf = 0; }
    if (bodyDebounce) { clearTimeout(bodyDebounce); bodyDebounce = 0; }
    if (!isShown()) { bodyStale = true; return; }
    bodyStale = false;

    const focused = focusedRowId();
    if (focused != null) focusToRestore = focused;

    const all = getCurrentIngredients() || [];
    const activeSet = getActiveSet();
    const hiddenSet = getHiddenSet();
    const selectedId = state.get('selectedIngredientId') || null;
    const unit = currentUnit();
    const scaleOf = (item) => scaleForItem(item, unit);

    /* A selected row that a filter now hides stays, dimmed, so the detail
     * panel's "filtered out" banner has something to point at (the 3D view
     * keeps a ghost dot for the same reason). Every other hidden row goes. */
    let rows = activeSet ? all.filter(f => activeSet.has(f.id)) : all.slice();
    if (hiddenSet && hiddenSet.size > 0) {
      rows = rows.filter(f => !hiddenSet.has(f.id) || f.id === selectedId);
    }
    if (searchQuery) rows = rows.filter(matchesSearch);

    const cols = visibleColumns();

    // Raw Score per row, parallel to `rows`. Skipped when the column is off.
    let rawScores = null;
    if (cols.some(c => c.type === 'composite')) {
      const score = compositeScorer({
        weights: state.get('compositeWeights'),
        directions: directions(),
        envelope: valueEnvelope(all, scaleOf),
      });
      rawScores = rows.map(f => score(f, scaleOf(f)));
    }

    /* Sort on what the cells display: a nutrient column compares the scaled
     * value, so in per-serving mode the rows are in per-serving order. Keys
     * are worked out once per row rather than inside the comparison. */
    const sort = activeSort(cols);
    if (sort) {
      const column = COLUMN_BY_ID.get(sort.column);
      const numeric = column.type !== 'text';
      const keys = column.type === 'nutrient' ? rows.map(f => (+f[column.id] || 0) * scaleOf(f))
        : column.type === 'composite' ? rawScores
        : rows.map(f => sortKeyText(f, column.id));
      const sign = sort.direction === 'desc' ? -1 : 1;
      const order = rows.map((_, i) => i);
      order.sort((i, j) => sign * (numeric ? keys[i] - keys[j] : collator.compare(keys[i], keys[j])));
      rows = order.map(i => rows[i]);
      if (rawScores) rawScores = order.map(i => rawScores[i]);
    }

    let minScore = Infinity;
    let maxScore = -Infinity;
    if (rawScores) {
      for (const s of rawScores) {
        if (s < minScore) minScore = s;
        if (s > maxScore) maxScore = s;
      }
    }
    const scoreSpread = Math.max(1e-6, maxScore - minScore);
    const scorePctAt = (i) => (rawScores ? ((rawScores[i] - minScore) / scoreSpread) * 100 : null);

    /* Score mode tint. Scored over the whole dataset with the hidden items
     * left out of the scale, exactly as the 3D view does it, so a row and
     * its dot always get the same colour whatever the search box holds.
     * With no slider moved there is nothing to rank by: rows stay untinted. */
    let tints = null;
    if ((state.get('thresholdMode') || 'filter') === 'score') {
      const thresholds = unit === 'serving'
        ? (state.get('thresholdsServing') || state.get('thresholds'))
        : state.get('thresholds');
      const defaults = thresholdDefaults(unit);
      if (thresholds && scoredNutrients(thresholds, defaults).length > 0) {
        const visible = hiddenSet && hiddenSet.size > 0 ? (item) => !hiddenSet.has(item.id) : null;
        tints = computeScores(all, thresholds, ranges, scaleOf, visible, { defaults });
      }
    }

    // Tab stop: the row the keyboard was last on, else the selected row,
    // else the first row.
    const present = (id) => id != null && rows.some(f => f.id === id);
    const stopId = present(focusToRestore) ? focusToRestore
      : present(tabStopId) ? tabStopId
      : present(selectedId) ? selectedId
      : (rows.length ? rows[0].id : null);

    const ctx = { cols, unit, selectedId, hiddenSet, tints, tabStopId: stopId };
    const total = rows.length;

    /* A rebuild that keeps the order (a unit switch, a column ticked, a Score
     * weight, the colour scheme, a meal saved) keeps the reader's place. Only
     * a new order (a sort, a search, another level) goes looking for the
     * selected row, and so does a rebuild that had the selected row in view. */
    const placeKey = JSON.stringify([state.get('viewLevel'), state.get('categoryGroupBy'), sort, searchQuery]);
    const keepPlace = placeKey === lastPlaceKey;
    lastPlaceKey = placeKey;
    const savedTop = scrollEl.scrollTop;
    const followSelection = !keepPlace || rowInView(rowFor(selectedId));

    // The count is updated first so the toolbar is right even while a large
    // body is still streaming in.
    rowcountEl.textContent = `${total} of ${all.length} shown`;

    // This render supersedes any chunked one still in flight.
    renderToken++;
    if (activeLoadingHandle) {
      activeLoadingHandle.finish();
      activeLoadingHandle = null;
    }

    if (total < CHUNK_ROW_THRESHOLD) {
      tbodyEl.innerHTML = rows.map((f, i) => buildRowHtml(f, scorePctAt(i), ctx)).join('');
      if (keepPlace) scrollEl.scrollTop = savedTop;
      if (!restoreFocus()) {
        focusToRestore = null;   // the row is gone; do not grab focus if it comes back later
        if (followSelection) keepInView(selectedId);
      }
      return;
    }

    const myToken = renderToken;
    const handle = beginLoading(`Loading ${total.toLocaleString()} rows…`, total);
    activeLoadingHandle = handle;

    let i = 0;
    let focusRestored = false;
    let placeRestored = !keepPlace;
    /* The first chunk replaces the old rows in the same task, so the body is
     * never empty in between: an empty body would throw the scroll position
     * back to the top before the rows to hold it came in. */
    function addChunk(first) {
      // A row can be selected or focused while later chunks are still on
      // their way; those chunks must not bring the earlier marks back.
      ctx.selectedId = state.get('selectedIngredientId') || null;
      if (!first && tbodyEl.querySelector('tr[tabindex="0"]')) ctx.tabStopId = null;
      const end = Math.min(total, i + CHUNK_SIZE);
      let html = '';
      for (let k = i; k < end; k++) html += buildRowHtml(rows[k], scorePctAt(k), ctx);
      if (first) tbodyEl.innerHTML = html;
      else tbodyEl.insertAdjacentHTML('beforeend', html);
      i = end;
      handle.update(i);
      // Put the place back as soon as the body is tall enough to hold it.
      if (!placeRestored && (i >= total || scrollEl.scrollHeight - scrollEl.clientHeight >= savedTop)) {
        scrollEl.scrollTop = savedTop;
        placeRestored = true;
      }
      if (!focusRestored) focusRestored = restoreFocus();
    }
    function finish() {
      handle.finish();
      if (activeLoadingHandle === handle) activeLoadingHandle = null;
      if (!focusRestored) {
        focusToRestore = null;
        // The selected row may have streamed in far down the list.
        if (followSelection) keepInView(ctx.selectedId);
      }
    }
    function step() {
      if (myToken !== renderToken) {
        handle.finish();
        return;
      }
      addChunk(false);
      if (i < total) requestAnimationFrame(step);
      else finish();
    }
    addChunk(true);
    if (i < total) requestAnimationFrame(step);
    else finish();
  }

  tbodyEl.addEventListener('click', (ev) => {
    const row = ev.target.closest('tr[data-id]');
    if (!row) return;
    state.set({ selectedIngredientId: row.dataset.id });
  });

  function renderAll() {
    renderColumnsMenu();
    renderHeader();
    renderBody();
  }

  renderAll();

  // --- State → view ---

  /* A column toggle changes which columns render; the menu is not rebuilt
   * (that would reset its scroll and focus on every click), only brought in
   * line. The menu is rebuilt when the set of columns on offer changes
   * (viewLevel / categoryGroupBy, below). */
  state.subscribe(s => s.tableColumns, () => { syncColumnsMenu(); renderHeader(); renderBody(); });
  // Weights are dragged, so the body waits for the drag to settle.
  state.subscribe(s => s.compositeWeights, () => { syncColumnsMenu(); scheduleBodyRender(SLIDER_DEBOUNCE_MS); });
  state.subscribe(s => s.tableSort, () => { renderHeader(); renderBody(); });
  // The header tooltips name the unit.
  state.subscribe(s => s.nutrientUnit, () => { renderHeader(); scheduleBodyRender(); });
  state.subscribe(s => s.thresholds,        () => scheduleBodyRender(SLIDER_DEBOUNCE_MS));
  state.subscribe(s => s.thresholdsServing, () => scheduleBodyRender(SLIDER_DEBOUNCE_MS));

  /* "Best when" directions feed the Score column. state.axes changes on
   * every axis pan and zoom, so the subscription is on the directions
   * themselves, recomputed only when one of the two slices is replaced. */
  let directionAxes, directionPrefs, directionKey = '';
  state.subscribe((s) => {
    if (s.axes !== directionAxes || s.nutrientPrefs !== directionPrefs) {
      directionAxes = s.axes;
      directionPrefs = s.nutrientPrefs;
      const dirs = nutrientDirections({ axes: s.axes, nutrientPrefs: s.nutrientPrefs });
      directionKey = NUTRIENT_FIELDS.map(n => dirs[n]).join(',');
    }
    return directionKey;
  }, () => { syncColumnsMenu(); scheduleBodyRender(); });

  /* Every other slice that can change which rows are hidden, what a row
   * holds or how it is tinted. The hidden set itself is computed by main.js
   * from these; a slice missing here leaves the table showing rows the 3D
   * view has already dropped. Keys this build of the state does not have
   * yet simply never fire. */
  for (const key of [
    'thresholdMode', 'restrictions', 'legendHidden', 'colorScheme',
    'ingredientFilter', 'ingredientFilterMatch', 'ingredientFilterScope',
    'categoryFilter', 'categoryFilterMatch', 'categoryFilterScope',
    'foodGroupFilter', 'foodGroupFilterMatch', 'foodGroupFilterScope',
    'tagFilter', 'tagFilterMatch', 'tagFilterScope',
    'dietFilter', 'cuisineFilter', 'dietCuisineFilterMatch', 'dietCuisineFilterScope',
    'ruleFilters', 'ketoSettings',
    'mealSources', 'mealDataVersion', 'mealFilters',
    'mealComposition', 'userMeals', 'mealDraft',
  ]) {
    state.subscribe(s => s[key], () => scheduleBodyRender());
  }

  state.subscribe(s => s.ketoView, () => { renderHeader(); renderBody(); });
  state.subscribe(s => s.viewLevel,       renderAll);
  state.subscribe(s => s.categoryGroupBy, renderAll);

  state.subscribe(s => s.selectedIngredientId, (id) => {
    // Tab should land on the selection unless the keyboard is already on a row.
    const keyboardOnRow = focusedRowId() != null;
    if (id != null && !keyboardOnRow) tabStopId = id;
    // Nothing on screen to update; the rebuild on show marks the selection.
    if (!isShown()) { bodyStale = true; return; }
    /* The selected row is the one exception to "hidden rows are dropped",
     * so a selection change can add a row (the new selection is hidden) or
     * remove one (the old selection was a ghost). Those two cases need the
     * row set rebuilt; any other change is a class swap that keeps the
     * scroll position. */
    const previous = tbodyEl.querySelectorAll('tr.is-selected');
    const hiddenSet = getHiddenSet();
    const wasGhost = Array.from(previous).some(tr => tr.classList.contains('is-filtered-out'));
    const willBeGhost = id != null && !!hiddenSet && hiddenSet.has(id);
    if (wasGhost || willBeGhost) {
      renderBody();
    } else {
      previous.forEach(tr => {
        tr.classList.remove('is-selected');
        tr.removeAttribute('aria-current');
      });
    }
    const tr = rowFor(id);
    if (!tr) return;
    tr.classList.add('is-selected');
    tr.setAttribute('aria-current', 'true');
    if (!keyboardOnRow) setTabStop(tr);
    // A pick made elsewhere (3D view, header search) may be off screen here.
    scrollRowIntoView(tr, { block: 'nearest', behavior: 'smooth' });
  });

  state.subscribe(s => s.view, (view) => {
    if (view !== 'table') return;
    if (bodyStale) renderBody();
    const id = state.get('selectedIngredientId');
    if (!id) return;
    // One frame later, once the table is laid out again and can be measured.
    requestAnimationFrame(() => scrollRowIntoView(rowFor(id), { block: 'center' }));
  });

  return {
    /** Rebuild the rows on the next frame (or when the table is next shown). */
    refresh: () => scheduleBodyRender(),
  };
}
