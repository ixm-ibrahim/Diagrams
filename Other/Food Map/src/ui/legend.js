/* Color guide: the corner panel that says what the dot colors mean.
 *
 * Two schemes, switched at the top of the panel: A/P/D (the animal / plant /
 * dairy mix, with its blends listed for reference) and Food group (one color
 * per group, listed in hue order). Each row is a checkbox. Unchecking one
 * hides the items of that channel or group: the row's key goes into
 * state.legendHidden, which the filter pipeline reads like any other filter.
 * In Score mode the dots are colored by how well they fit the sliders the
 * user moved, so the panel shows that gradient instead of the schemes. With
 * no slider moved there is nothing to rank by and the dots keep their scheme
 * colors; the panel then says so, because the gradient is a key to nothing.
 *
 * State: legendOpen (anything but false is open), colorScheme, legendHidden
 * ({ rgb: [...], food_group: [...] }) and, read only, thresholdMode. In Score
 * mode also, read only: nutrientUnit, thresholds, thresholdsServing and
 * normalized.ranges.
 */

import { FOOD_GROUPS_BY_HUE, FOOD_GROUP_COLORS, NUTRIENT_FIELDS } from '../data/schema.js';
import { scoredNutrients } from '../core/scoring.js';
import { defaultConstraintFor, defaultConstraintForServing } from '../core/nutrient-defaults.js';
import { normalizeUnit } from '../core/unit.js';
import { escapeHtml, escapeAttr } from '../util/dom.js';

/* The hover text of "Restore normal coloring" (here and in the thresholds
 * section). It names the colors the dots go back to by the name the scheme
 * has on its button in this panel. */
const SCHEME_NAMES = { rgb: 'A/P/D', food_group: 'Food group' };

export function restoreColoringTitle(scheme) {
  const name = SCHEME_NAMES[scheme] || SCHEME_NAMES.rgb;
  return `Back to Filter mode: the dots take their ${name} colors from the Color guide again. `
    + 'Your slider ranges stay as they are.';
}

const RGB_PRIMARIES = [
  { key: 'animal', label: 'Animal', css: 'rgb(255, 0, 0)' },
  { key: 'plant',  label: 'Plant',  css: 'rgb(0, 200, 0)' },
  { key: 'dairy',  label: 'Dairy',  css: 'rgb(40, 80, 255)' },
];

const RGB_COMBINATIONS = [
  { label: 'Animal + plant', css: 'rgb(230, 200, 0)' },
  { label: 'Plant + dairy',  css: 'rgb(0, 200, 220)' },
  { label: 'Animal + dairy', css: 'rgb(200, 0, 220)' },
  { label: 'All three (near-white)', css: null, swatchClass: 'legend-swatch-tri' },
];

export function mountLegend(root, {
  state,
  /* (unit) => { nutrient: { min, max } }: where the sliders sit before the
   * user moves them. Optional; without it the same windows are worked out
   * here from the tables the app seeds its sliders from. */
  getThresholdDefaults = null,
} = {}) {
  if (!root) return;
  root.removeAttribute('hidden');

  function thresholdDefaults(unit) {
    const given = typeof getThresholdDefaults === 'function' ? getThresholdDefaults(unit) : null;
    if (given) return given;
    const ranges = (state.get('normalized') || {}).ranges;
    if (!ranges) return null;
    const defaults = {};
    for (const nutrient of NUTRIENT_FIELDS) {
      if (!ranges[nutrient]) continue;
      defaults[nutrient] = unit === 'serving'
        ? defaultConstraintForServing(nutrient, ranges)
        : defaultConstraintFor(nutrient, ranges);
    }
    return defaults;
  }

  /* Whether Score mode has anything to rank by: only a slider the user moved
   * counts (core/scoring.js). When the defaults cannot be told, the panel
   * keeps to the general wording rather than claim that nothing is ranked. */
  function scoreRanks() {
    const unit = normalizeUnit(state.get('nutrientUnit'));
    const thresholds = (unit === 'serving' && state.get('thresholdsServing')) || state.get('thresholds');
    const defaults = thresholdDefaults(unit);
    if (!thresholds || !defaults) return true;
    return scoredNutrients(thresholds, defaults).length > 0;
  }
  /* What the Score panel on screen says about that; null while another panel
   * is showing. Lets a slider drag repaint the panel only when the answer
   * changes, not on every step of the drag. */
  let shownRanks = null;

  function open()    { state && state.set({ legendOpen: true });  }
  function close()   { state && state.set({ legendOpen: false }); }
  function isOpen()  { return state ? state.get('legendOpen') !== false : true; }
  function scheme()  { return state ? (state.get('colorScheme') || 'rgb') : 'rgb'; }
  function mode()    { return state ? (state.get('thresholdMode') || 'filter') : 'filter'; }
  function setScheme(s) { state && state.set({ colorScheme: s }); }

  function hiddenSet() {
    const lh = state ? (state.get('legendHidden') || {}) : {};
    const arr = lh[scheme()] || [];
    return new Set(arr);
  }
  function toggleHidden(key) {
    if (!state) return;
    const lh = { ...(state.get('legendHidden') || {}) };
    const sch = scheme();
    const arr = Array.isArray(lh[sch]) ? [...lh[sch]] : [];
    const idx = arr.indexOf(key);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.push(key);
    lh[sch] = arr;
    state.set({ legendHidden: lh });
  }
  /* One bulk button serves both directions: it reads "Uncheck all" while at
   * least half the rows are checked and "Check all" otherwise (see
   * bulkToggleHtml). It acts on the scheme that is showing. */
  function setAllHidden(keys, hide) {
    if (!state) return;
    const lh = { ...(state.get('legendHidden') || {}) };
    const sch = scheme();
    lh[sch] = hide ? keys.slice() : [];
    state.set({ legendHidden: lh });
  }

  function render() {
    shownRanks = null;
    if (!isOpen()) { renderCollapsed(root, open); return; }
    if (mode() === 'score') {
      shownRanks = scoreRanks();
      renderScore(root, close, state, shownRanks, scheme());
      return;
    }
    if (scheme() === 'food_group') {
      renderFoodGroups(root, close, setScheme, hiddenSet(), toggleHidden, setAllHidden);
    } else {
      renderRgb(root, close, setScheme, hiddenSet(), toggleHidden, setAllHidden);
    }
  }

  render();
  if (state) {
    /* Entering Score mode opens the panel if it was collapsed: the gradient
     * and the button that leaves Score mode are no use unseen. Only on the
     * change INTO Score mode, not on every render, so that a user who
     * collapses the panel while in Score mode is not fought. */
    let lastMode = mode();
    state.subscribe(s => s.thresholdMode, (next) => {
      if (next === 'score' && lastMode !== 'score' && !isOpen()) {
        open();
      }
      lastMode = next;
      render();
    });
    state.subscribe(s => s.colorScheme,   render);
    state.subscribe(s => s.legendOpen,    render);
    state.subscribe(s => s.legendHidden,  render);
    const onScoreInputs = () => {
      if (shownRanks !== null && scoreRanks() !== shownRanks) render();
    };
    state.subscribe(s => s.thresholds,        onScoreInputs);
    state.subscribe(s => s.thresholdsServing, onScoreInputs);
    state.subscribe(s => s.nutrientUnit,      onScoreInputs);
  }

  // The panel's rendered width is published as a CSS variable on :root. The
  // axis-controls panel reads it to park flush against this panel's left
  // edge: when this one collapses from its expanded form to the small
  // "Legend" pill, the axis-controls panel slides over instead of leaving a
  // gap.
  const ro = new ResizeObserver(() => {
    document.documentElement.style.setProperty(
      '--legend-width',
      `${Math.round(root.offsetWidth)}px`
    );
    // Mobile stacks the axis-controls panel directly above the legend
    // (they'd otherwise overlap in the same bottom-right corner), so it
    // needs the legend's live height to know how far up to sit.
    document.documentElement.style.setProperty(
      '--legend-height',
      `${Math.round(root.offsetHeight)}px`
    );
  });
  ro.observe(root);

  /* The header's height, for the corner panels' height cap (layout.css):
   * it wraps to a second row in a narrow desktop window, so no fixed number
   * fits. The Axes panel shares the corner and the cap. */
  const header = document.querySelector('.app-header');
  if (header) {
    /* Written in the next frame and only when it changes: a style written
     * from inside a resize callback that moves the layout makes the browser
     * report a ResizeObserver loop. */
    let published = '';
    const publishHeader = () => {
      const value = `${Math.ceil(header.getBoundingClientRect().bottom)}px`;
      if (value === published) return;
      published = value;
      document.documentElement.style.setProperty('--app-header-h', value);
    };
    new ResizeObserver(() => requestAnimationFrame(publishHeader)).observe(header);
    publishHeader();
  }
}

/* Mobile: a full-width collapse bar pinned at the BOTTOM of the expanded
 * panel. Because the panel is bottom-anchored, this bar sits in (almost)
 * the same spot as the collapsed "Legend" pill — so the user taps the same
 * area to expand and to collapse, instead of reaching up to the header ×
 * (which is hidden on mobile). Desktop keeps the header ×; this is
 * display:none there. */
function collapseFootHtml() {
  return `<button class="legend-collapse-foot" type="button"
                  aria-label="Collapse color guide">▾ Hide</button>`;
}
function wireCollapseFoot(root, onClose) {
  const b = root.querySelector('.legend-collapse-foot');
  if (b) b.addEventListener('click', onClose);
}

function schemeToggleHtml(current) {
  // aria-pressed: the highlight alone tells only a sighted user which scheme
  // is on.
  return `
    <div class="legend-scheme seg-group" role="group" aria-label="Color scheme">
      <button type="button" class="seg-btn ${current === 'rgb' ? 'is-active' : ''}"
              data-scheme="rgb" aria-pressed="${current === 'rgb'}"
              title="Color by animal / plant / dairy mix">A/P/D</button>
      <button type="button" class="seg-btn ${current === 'food_group' ? 'is-active' : ''}"
              data-scheme="food_group" aria-pressed="${current === 'food_group'}"
              title="Color by food group">Food group</button>
    </div>
  `;
}

function wireSchemeToggle(root, setScheme) {
  root.querySelectorAll('.legend-scheme [data-scheme]').forEach(btn => {
    btn.addEventListener('click', () => setScheme(btn.dataset.scheme));
  });
}

function checkboxItemHtml(key, label, swatchHtml, hidden) {
  return `
    <li class="legend-item${hidden ? ' is-hidden' : ''}">
      <label class="legend-check">
        <input type="checkbox" data-legend-key="${escapeAttr(key)}" ${hidden ? '' : 'checked'}>
        ${swatchHtml}
        <span class="legend-item-label">${escapeHtml(label)}</span>
      </label>
    </li>
  `;
}

function wireCheckboxes(root, toggle) {
  root.querySelectorAll('input[data-legend-key]').forEach(cb => {
    cb.addEventListener('change', () => toggle(cb.dataset.legendKey));
  });
}

function bulkToggleHtml(checkedCount, totalCount) {
  // Majority-checked → offer "Uncheck all"; otherwise → "Check all".
  const majorityChecked = checkedCount * 2 >= totalCount;
  const action = majorityChecked ? 'uncheck' : 'check';
  const label  = majorityChecked ? 'Uncheck all' : 'Check all';
  return `<button class="legend-bulk-toggle btn-link" type="button"
                  data-bulk-action="${action}">${label}</button>`;
}

function renderRgb(root, onClose, setScheme, hidden, toggleHidden, setAllHidden) {
  root.classList.remove('legend-collapsed');
  const swatch = (css, cls) =>
    `<span class="legend-swatch${cls ? ' ' + cls : ''}" style="${css ? `background: ${css};` : ''}"></span>`;
  const allKeys = RGB_PRIMARIES.map(p => p.key);
  const checkedCount = allKeys.filter(k => !hidden.has(k)).length;
  const primaryRows = RGB_PRIMARIES.map(p =>
    checkboxItemHtml(p.key, p.label, swatch(p.css), hidden.has(p.key))).join('');
  // Combinations are illustrative only — no checkbox semantics (they're
  // derived from the primaries). Render as plain rows.
  const comboRows = RGB_COMBINATIONS.map(c => `
    <li class="legend-item legend-item-static">
      <span class="legend-check-spacer" aria-hidden="true"></span>
      ${swatch(c.css, c.swatchClass)}
      <span class="legend-item-label">${escapeHtml(c.label)}</span>
    </li>`).join('');
  root.innerHTML = `
    <div class="legend-header">
      <strong class="legend-title">Color guide</strong>
      <button class="legend-close" type="button" aria-label="Hide color guide">×</button>
    </div>
    ${schemeToggleHtml('rgb')}
    <div class="legend-body">
      <div class="legend-section-row">
        <p class="legend-section-title muted">Individual</p>
        ${bulkToggleHtml(checkedCount, allKeys.length)}
      </div>
      <ul class="legend-list">${primaryRows}</ul>
      <p class="legend-section-title muted">Combinations</p>
      <ul class="legend-list">${comboRows}</ul>
    </div>
    <p class="legend-note muted">Uncheck a row to hide that group from view.</p>
    ${collapseFootHtml()}
  `;
  root.querySelector('.legend-close').addEventListener('click', onClose);
  wireSchemeToggle(root, setScheme);
  wireCheckboxes(root, toggleHidden);
  wireBulkToggle(root, allKeys, setAllHidden);
  wireCollapseFoot(root, onClose);
}

function renderFoodGroups(root, onClose, setScheme, hidden, toggleHidden, setAllHidden) {
  root.classList.remove('legend-collapsed');
  const swatch = (rgb) => {
    const css = `rgb(${Math.round(rgb[0]*255)}, ${Math.round(rgb[1]*255)}, ${Math.round(rgb[2]*255)})`;
    return `<span class="legend-swatch" style="background: ${css};"></span>`;
  };
  const allKeys = FOOD_GROUPS_BY_HUE.slice();
  const checkedCount = allKeys.filter(k => !hidden.has(k)).length;
  const items = FOOD_GROUPS_BY_HUE.map(g =>
    checkboxItemHtml(g, g, swatch(FOOD_GROUP_COLORS[g] || [0.5, 0.5, 0.5]), hidden.has(g))).join('');
  root.innerHTML = `
    <div class="legend-header">
      <strong class="legend-title">Color guide</strong>
      <button class="legend-close" type="button" aria-label="Hide color guide">×</button>
    </div>
    ${schemeToggleHtml('food_group')}
    <div class="legend-body">
      <div class="legend-section-row">
        <span class="muted legend-section-title">Food groups</span>
        ${bulkToggleHtml(checkedCount, allKeys.length)}
      </div>
      <ul class="legend-list">${items}</ul>
    </div>
    <p class="legend-note muted">Uncheck a row to hide that group from view.</p>
    ${collapseFootHtml()}
  `;
  root.querySelector('.legend-close').addEventListener('click', onClose);
  wireSchemeToggle(root, setScheme);
  wireCheckboxes(root, toggleHidden);
  wireBulkToggle(root, allKeys, setAllHidden);
  wireCollapseFoot(root, onClose);
}

function wireBulkToggle(root, allKeys, setAllHidden) {
  const btn = root.querySelector('.legend-bulk-toggle');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const hide = btn.dataset.bulkAction === 'uncheck';
    setAllHidden(allKeys, hide);
  });
}

/* What Score mode ranks by, in the words of the panel's title ("targets"):
 * each slider the user moved sets one, and the others set none. */
const SCORE_NOTE_RANKED = 'Only the sliders you moved set a target: a lowered maximum means less is '
  + 'better, a raised minimum more, both the middle of the range.';
const SCORE_NOTE_IDLE = 'Move a slider to rank. With none moved there is no target, so the dots '
  + 'keep their own colors.';

function renderScore(root, onClose, state, ranks, scheme) {
  root.classList.remove('legend-collapsed');
  root.innerHTML = `
    <div class="legend-header">
      <strong class="legend-title">Distance from targets</strong>
      <button class="legend-close" type="button" aria-label="Hide color guide">×</button>
    </div>
    <div class="legend-gradient${ranks ? '' : ' is-idle'}" aria-hidden="true"></div>
    <div class="legend-gradient-labels">
      <span>Close</span>
      <span class="muted">Far</span>
    </div>
    <p class="legend-note legend-score-note muted" data-score-ranks="${ranks ? 'true' : 'false'}">${
      escapeHtml(ranks ? SCORE_NOTE_RANKED : SCORE_NOTE_IDLE)}</p>
    <button class="threshold-restore-coloring btn-link" type="button"
            title="${escapeAttr(restoreColoringTitle(scheme))}">
      ↻ Restore normal coloring
    </button>
    ${collapseFootHtml()}
  `;
  root.querySelector('.legend-close').addEventListener('click', onClose);
  wireCollapseFoot(root, onClose);
  /* The same button as in the thresholds section: a way out of Score mode
   * from here, without scrolling the left panel to find the Filter tab. The
   * panel can be mounted without a state, hence the guard. */
  const restore = root.querySelector('.threshold-restore-coloring');
  if (restore && state) {
    restore.addEventListener('click', () => state.set({ thresholdMode: 'filter' }));
  }
}

function renderCollapsed(root, onExpand) {
  root.classList.add('legend-collapsed');
  // The pill keeps its short label (the phone layout reserves room for it
  // beside the Axes pill); the title ties it to the panel's own name.
  root.innerHTML = `<button class="legend-expand" type="button"
                            title="Show the color guide">Legend</button>`;
  root.querySelector('.legend-expand').addEventListener('click', onExpand);
}

