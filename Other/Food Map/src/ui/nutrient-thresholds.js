/* Nutrient threshold section.
 *
 * Mode selector (Filter / Score) at the top, the preset menu, then a
 * dual-handle range slider for every nutrient in NUTRIENT_FIELDS. Sliders
 * work in the unit the header toggle selects (per 100g or per serving); their
 * min/max bounds are supplied by main.js.
 *
 * Modes (the visual effect is wired in main.js → points.js):
 *   filter — items outside [min, max] on any nutrient are hidden.
 *   score  — the same items are hidden, and what is left is coloured by how
 *            well it fits the ranges. The legend swaps to a green→red
 *            gradient bar.
 *
 * State coupling: source of truth is state.thresholds (per 100g) and
 * state.thresholdsServing (per serving), plus state.thresholdMode. Sliders
 * write to the active slot on input; a state subscriber updates the sliders
 * when thresholds change elsewhere (reset, URL-hash load, a preset).
 *
 * Dual-handle implementation: two `<input type="range">` overlapped. The
 * min handle owns the lower thumb, the max handle the upper thumb. We
 * enforce min ≤ max by clamping on every input event.
 */

import { NUTRIENT_FIELDS, NUTRIENT_META } from '../data/schema.js';
import { defaultThresholds, isThresholdsAtDefaults } from '../core/scoring.js';
import { RULE_FILTERS, resolveKetoSettings } from '../core/keto.js';
import { defaultConstraintFor, defaultConstraintForServing } from '../core/nutrient-defaults.js';
import { normalizeUnit } from '../core/unit.js';
import { escapeHtml, escapeAttr } from '../util/dom.js';
import { createRailSection } from './left-rail.js';
import { restoreColoringTitle } from './legend.js';

const MODES = [
  { key: 'filter', label: 'Filter', tooltip: 'Hide anything whose value falls outside a range you set.' },
  { key: 'score',  label: 'Score',  tooltip: 'Hide anything out of range, and colour what is left from green (best fit to your ranges) to red.' },
];

/* Presets.
 *
 * Two kinds:
 *   - rule presets (Keto, Low-carb) switch a rule filter from core/keto.js on
 *     or off. Keto cannot be a slider position: it needs a per-serving test
 *     and a per-100g test at the same time, and a different limit for meals.
 *   - range presets move one slider. Each carries its own number per unit,
 *     because a number that is sensible per 100g is not sensible per serving
 *     ("fat ≥ 20 g per serving" hides olive oil, whose serving is a
 *     tablespoon). There is a second per-serving number for the Meals level
 *     because a meal serving is several times a single food's: 100 kcal is a
 *     low-calorie serving of a food and hides nearly every meal, while 400
 *     kcal is a light meal and hides almost no single food.
 *
 * Where the numbers come from:
 *   per100g        — the app's long-standing values.
 *   perServing     — single foods. Where a food label has a per-serving line
 *                    for the word, that line: "high" is 20% of the US Daily
 *                    Value (10 g protein, about 5 g fibre), "low fat" 3 g,
 *                    "low sodium" 140 mg. Calories and sugar have no such
 *                    line that suits a mixed food list; theirs are round
 *                    numbers of the same strictness.
 *   perServingMeal — a third to a half of a day's reference intake for the
 *                    "high" presets, under a third for the "low" ones.
 * They are starting points; the sliders stay editable after a preset is used.
 */
export const PRESETS = [
  { key: 'keto',     rule: 'keto' },
  { key: 'low-carb', rule: 'low-carb' },
  { key: 'low-cal',      label: 'Low-cal',
    per100g: { calories: { max: 150 } }, perServing: { calories: { max: 100 } }, perServingMeal: { calories: { max: 400 } } },
  { key: 'high-protein', label: 'High-protein',
    per100g: { protein: { min: 15 } },   perServing: { protein: { min: 10 } },   perServingMeal: { protein: { min: 25 } } },
  { key: 'low-fat',      label: 'Low-fat',
    per100g: { fat: { max: 5 } },        perServing: { fat: { max: 3 } },        perServingMeal: { fat: { max: 10 } } },
  { key: 'low-sodium',   label: 'Low-sodium',
    per100g: { sodium: { max: 140 } },   perServing: { sodium: { max: 140 } },   perServingMeal: { sodium: { max: 600 } } },
  { key: 'high-fiber',   label: 'High-fiber',
    per100g: { fiber: { min: 6 } },      perServing: { fiber: { min: 5 } },      perServingMeal: { fiber: { min: 8 } } },
  { key: 'low-sugar',    label: 'Low-sugar',
    per100g: { sugar: { max: 5 } },      perServing: { sugar: { max: 5 } },      perServingMeal: { sugar: { max: 10 } } },
];
const PRESET_BY_KEY = new Map(PRESETS.map(p => [p.key, p]));

const COMBINE_MODES = [
  { key: 'narrowest', label: 'narrowest', tooltip: 'A range preset can only tighten a slider: the stricter of its number and the slider\'s current one wins.' },
  { key: 'widest',    label: 'widest',    tooltip: 'A range preset sets a slider you have not moved, and can only loosen one you have: the looser number wins.' },
];

const EPS = 1e-6;

/** "per 100g" / "per serving", spelled the way the header toggle spells it. */
export function unitPhrase(unit) {
  return normalizeUnit(unit) === 'serving' ? 'per serving' : 'per 100g';
}

export function presetLabel(key) {
  const preset = PRESET_BY_KEY.get(key);
  if (!preset) return '';
  if (preset.rule) return (RULE_FILTERS[preset.rule] && RULE_FILTERS[preset.rule].label) || preset.rule;
  return preset.label;
}

/**
 * The { nutrient: { min?, max? } } map a range preset applies in `unit`
 * ('100g' | 'serving') at view level `level`. Null for rule presets and
 * unknown keys.
 */
export function presetConstraints(key, unit, level = 'individual') {
  const preset = PRESET_BY_KEY.get(key);
  if (!preset || preset.rule) return null;
  if (normalizeUnit(unit) !== 'serving') return preset.per100g;
  return (level === 'meal' && preset.perServingMeal) || preset.perServing;
}

function constraintText(constraints) {
  const parts = [];
  for (const [nutrient, c] of Object.entries(constraints || {})) {
    const meta = NUTRIENT_META[nutrient];
    if (!meta) continue;
    if (typeof c.min === 'number') parts.push(`${meta.label} ≥ ${meta.format(c.min)}`);
    if (typeof c.max === 'number') parts.push(`${meta.label} ≤ ${meta.format(c.max)}`);
  }
  return parts.join(', ');
}

/** Tooltip for a preset, worded for the unit and view level in use. */
export function describePreset(key, { unit = '100g', level = 'individual', ketoSettings = null } = {}) {
  const preset = PRESET_BY_KEY.get(key);
  if (!preset) return '';
  if (preset.rule) {
    const rule = RULE_FILTERS[preset.rule];
    if (!rule) return '';
    return `${rule.describe(resolveKetoSettings(ketoSettings))} Click to switch this rule on or off.`;
  }
  const active = normalizeUnit(unit);
  const other = active === 'serving' ? '100g' : 'serving';
  const mealSized = active === 'serving' && level === 'meal' && preset.perServingMeal;
  return `${constraintText(presetConstraints(key, active, level))} ${unitPhrase(active)}${mealSized ? ' (a meal-sized number)' : ''}. `
    + `Also sets ${constraintText(presetConstraints(key, other, level))} ${unitPhrase(other)}, so the preset stays on when you switch units.`;
}

/**
 * Stack a range preset onto one unit's thresholds. Pure: returns a new map.
 *   narrowest — the stricter of the current bound and the preset's wins.
 *   widest    — the looser wins, except that a bound still at its default
 *               (a slider nobody moved) takes the preset's value. Without the
 *               exception "widest" would do nothing from a clean start: the
 *               loosest of "no limit" and anything is "no limit".
 * `defaults` is that unit's { nutrient: { min, max } } untouched-slider map.
 */
export function applyPresetConstraints(current, constraints, { mode = 'narrowest', defaults = {} } = {}) {
  const usable = (t) => t && Number.isFinite(t.min) && Number.isFinite(t.max);
  const next = {};
  for (const [nutrient, t] of Object.entries(current || {})) {
    if (usable(t)) next[nutrient] = { min: t.min, max: t.max };
  }
  for (const [nutrient, c] of Object.entries(constraints || {})) {
    const def = usable(defaults[nutrient]) ? defaults[nutrient] : null;
    const slot = next[nutrient] || (def ? { min: def.min, max: def.max } : null);
    if (!slot) continue;
    if (typeof c.min === 'number') {
      const untouched = def && slot.min <= def.min + EPS;
      slot.min = mode === 'widest'
        ? (untouched ? c.min : Math.min(slot.min, c.min))
        : Math.max(slot.min, c.min);
    }
    if (typeof c.max === 'number') {
      const untouched = def && slot.max >= def.max - EPS;
      slot.max = mode === 'widest'
        ? (untouched ? c.max : Math.max(slot.max, c.max))
        : Math.min(slot.max, c.max);
    }
    if (slot.min > slot.max) slot.min = slot.max;
    next[nutrient] = slot;
  }
  return next;
}

/**
 * Bring one threshold in line with its slider's new bounds.
 *
 * A threshold resting on the slider's old maximum means "no upper limit", so
 * it follows the maximum up when the slider grows (a newly built meal that
 * exceeds the old range must stay visible). `previous` has to be the bounds
 * the SAME unit's slider had before, or null when that unit has not been
 * shown yet: measured against the other unit's slider, a deliberate
 * "≤ 1200 kcal per serving" came back as "≤ 2000" after switching to per 100g
 * and back.
 */
export function fitThresholdToBounds(threshold, previous, bounds) {
  let { min, max } = threshold;
  if (previous && bounds.max > previous.max && max >= previous.max) max = bounds.max;
  if (max > bounds.max) max = bounds.max;
  if (min < bounds.min) min = bounds.min;
  if (min > max) min = max;
  return { min, max };
}

export function mountNutrientThresholds(host, { state, ranges, getDefaultThreshold = null, getSliderBounds = null }) {
  if (!host) return;

  function currentUnit() {
    return normalizeUnit(state.get('nutrientUnit'));
  }

  /* The ends of a slider's track, from main.js, for the unit in use. A
   * preset moves a handle, never the track: the track changes only with the
   * unit and when a user meal exceeds it. Falls back to the dataset envelope
   * if no bounds function is provided. */
  function sliderBoundsFor(nutrient, unit = currentUnit()) {
    if (typeof getSliderBounds === 'function') {
      const b = getSliderBounds(nutrient, unit);
      if (b && Number.isFinite(b.min) && Number.isFinite(b.max)) return b;
    }
    if (normalizeUnit(unit) !== currentUnit()) {
      return normalizeUnit(unit) === 'serving'
        ? defaultConstraintForServing(nutrient, ranges)
        : defaultConstraintFor(nutrient, ranges);
    }
    const r = ranges[nutrient];
    return r ? { min: r.min, max: r.max } : { min: 0, max: 1 };
  }

  // Where a slider rests before anyone moves it: main.js's default for the
  // unit in use, not the dataset envelope. The two differ (calories default
  // to 0–1000, the data tops out at 902), and the filter pipeline and the
  // filter chips read "not moved" against the default, so falling back to
  // the envelope would show a "Calories ≤ 902" chip nobody asked for.
  function userDefaultFor(nutrient) {
    if (typeof getDefaultThreshold === 'function') {
      const d = getDefaultThreshold(nutrient);
      if (d) return { min: d.min, max: d.max };
    }
    const r = ranges[nutrient];
    return r ? { min: r.min, max: r.max } : { min: 0, max: 1 };
  }
  function fullUserDefaults() {
    const out = {};
    for (const nutrient of NUTRIENT_FIELDS) out[nutrient] = userDefaultFor(nutrient);
    return out;
  }
  /* Untouched-slider values for either unit. main.js only answers for the
   * unit that is active (getDefaultThreshold reads the toggle), and a preset
   * writes both units, so the other one is derived from the same per-unit
   * tables main.js seeds its defaults from. */
  function defaultsForUnit(unit) {
    if (normalizeUnit(unit) === currentUnit()) return fullUserDefaults();
    const out = {};
    for (const nutrient of NUTRIENT_FIELDS) {
      if (!ranges[nutrient]) continue;
      out[nutrient] = unit === 'serving'
        ? defaultConstraintForServing(nutrient, ranges)
        : defaultConstraintFor(nutrient, ranges);
    }
    return out;
  }
  /* Reset-all (and the per-row ↻ button) target the slider's full visible
   * range: the two ends of the bar are the only "no limit" the UI shows.
   * That is the unit's default, unless a user meal has stretched the
   * slider past it. */
  function fullSliderBounds(unit = currentUnit()) {
    const out = {};
    for (const nutrient of NUTRIENT_FIELDS) out[nutrient] = sliderBoundsFor(nutrient, unit);
    return out;
  }

  /* The section edits whichever threshold set matches the current
   * nutrient unit. State has two slots:
   *   state.thresholds        — per-100g
   *   state.thresholdsServing — per-serving
   * The two are independently editable; switching the unit toggle in
   * the header flips which one this section reads and writes. */
  function slotKeyFor(unit) {
    return normalizeUnit(unit) === 'serving' ? 'thresholdsServing' : 'thresholds';
  }
  function activeSlotKey() {
    return slotKeyFor(currentUnit());
  }
  function activeThresholds() {
    return state.get(activeSlotKey()) || fullUserDefaults();
  }
  function setActiveThresholds(next) {
    state.set({ [activeSlotKey()]: next });
  }

  const { root: section, body } = createRailSection({
    title: 'Nutrient thresholds',
    id: 'section-thresholds',
    tooltip: 'Set a minimum and maximum per nutrient. Filter hides anything out of range; Score also colours what is left by how well it fits. Presets set common ranges in one click.',
  });
  host.appendChild(section);

  /* The section title carries a "per 100g" / "per serving" suffix that
   * follows the global unit toggle, so the user knows which set of
   * ranges they are editing. */
  function refreshSectionTitle() {
    const titleEl = section.querySelector('.rail-section-title');
    if (!titleEl) return;
    titleEl.innerHTML = `Nutrient thresholds <span class="muted">(${unitPhrase(currentUnit())})</span>`;
  }
  refreshSectionTitle();
  state.subscribe(s => s.nutrientUnit, refreshSectionTitle);

  const rulePresets  = PRESETS.filter(p => p.rule);
  const rangePresets = PRESETS.filter(p => !p.rule);
  const presetButtonHtml = (p) => `
    <button class="profile-apply-btn" type="button" data-key="${escapeAttr(p.key)}"
            data-kind="${p.rule ? 'rule' : 'range'}"${p.rule ? ' aria-pressed="false"' : ''}>
      ${p.rule ? '<span class="profile-apply-check" aria-hidden="true"></span>' : ''}
      <span class="profile-apply-name">${escapeHtml(presetLabel(p.key))}</span>
    </button>`;

  body.classList.add('nutrient-thresholds');
  body.innerHTML = `
    <div class="threshold-modes seg-group" role="tablist" aria-label="Threshold mode">
      ${MODES.map(m =>
        `<button class="seg-btn" type="button" data-mode="${m.key}" role="tab" title="${escapeAttr(m.tooltip)}">${m.label}</button>`
      ).join('')}
    </div>
    <button class="threshold-restore-coloring btn-link" type="button" hidden
            title="${escapeAttr(restoreColoringTitle(state.get('colorScheme')))}">
      ↻ Restore normal coloring
    </button>
    <div class="threshold-profiles">
      <button class="profile-dropdown-trigger" type="button"
              aria-haspopup="true" aria-expanded="false" aria-controls="profile-dropdown-panel"
              title="Presets. Keto and Low-carb switch a rule on or off. The others move a slider, in both units, and stack by the Combine setting.">
        <span class="profile-dropdown-label">Profile presets</span>
        <span class="profile-dropdown-caret" aria-hidden="true">▾</span>
      </button>
      <div class="profile-dropdown-panel" id="profile-dropdown-panel" hidden role="group" aria-label="Profile presets">
        <div class="profile-dropdown-caption muted">Rules: click to switch on or off</div>
        <div class="profile-dropdown-list profile-rule-list" role="group" aria-label="Rule presets">
          ${rulePresets.map(presetButtonHtml).join('')}
        </div>
        <div class="profile-dropdown-head">
          <span class="profile-dropdown-caption muted">Ranges: each click moves a slider</span>
          <label class="threshold-profile-combine">
            <span class="muted">Combine:</span>
            <select class="threshold-profile-mode"
                    aria-label="Combine mode"
                    title="How a range preset meets a slider that already has a value. Narrowest can only tighten it; widest can only loosen it.">
              ${COMBINE_MODES.map(c => `<option value="${c.key}" title="${escapeAttr(c.tooltip)}">${c.label}</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="profile-dropdown-list profile-range-list" role="group" aria-label="Range presets">
          ${rangePresets.map(presetButtonHtml).join('')}
        </div>
      </div>
    </div>
    <div class="threshold-list"></div>
    <button class="threshold-reset-all btn btn-ghost" type="button"
            title="Put every slider back to its full range, in both units (per 100g and per serving): a range preset sets both. Rule presets are switched off in the preset menu.">↻ Reset all</button>
  `;

  const modeBtns    = body.querySelectorAll('.threshold-modes .seg-btn');
  const listEl      = body.querySelector('.threshold-list');
  const resetAll    = body.querySelector('.threshold-reset-all');

  /* Mobile: while a finger is actively dragging a threshold slider, fade
   * the drawer (and its scrim) almost out so the live filtering on the 3D
   * map behind is visible. The panel stays interactive (opacity doesn't
   * block pointer events), so the drag continues; it snaps back the moment
   * the finger lifts. */
  const sliderMq = matchMedia('(max-width: 1150px)');
  listEl.addEventListener('pointerdown', (ev) => {
    if (!sliderMq.matches) return;
    if (!ev.target.closest('input[type="range"]')) return;
    document.body.classList.add('threshold-dragging');
    const end = () => {
      document.body.classList.remove('threshold-dragging');
      document.removeEventListener('pointerup', end);
      document.removeEventListener('pointercancel', end);
    };
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
  });
  const profileTrigger   = body.querySelector('.profile-dropdown-trigger');
  const profileTriggerLabel = body.querySelector('.profile-dropdown-label');
  const profilePanel     = body.querySelector('.profile-dropdown-panel');
  const profileApplyBtns = body.querySelectorAll('.profile-apply-btn');
  const profileMode      = body.querySelector('.threshold-profile-mode');

  // One row per nutrient.
  const rows = {};
  for (const nutrient of NUTRIENT_FIELDS) {
    const meta = NUTRIENT_META[nutrient];
    const r = sliderBoundsFor(nutrient);
    const row = document.createElement('div');
    row.className = 'threshold-row';
    row.innerHTML = `
      <div class="threshold-row-head">
        <span class="threshold-row-label">${meta.label}</span>
        <span class="threshold-row-value muted"></span>
        <button class="threshold-row-reset btn-ghost" type="button"
                aria-label="Reset ${meta.label}" title="Reset">↻</button>
      </div>
      <div class="threshold-range">
        <div class="threshold-range-track" aria-hidden="true"></div>
        <input type="range" class="threshold-range-min"
               min="${r.min}" max="${r.max}" step="${stepFor(r)}" value="${r.min}">
        <input type="range" class="threshold-range-max"
               min="${r.min}" max="${r.max}" step="${stepFor(r)}" value="${r.max}">
      </div>
    `;

    const minInput = row.querySelector('.threshold-range-min');
    const maxInput = row.querySelector('.threshold-range-max');
    const valueEl  = row.querySelector('.threshold-row-value');
    const trackEl  = row.querySelector('.threshold-range-track');
    const resetEl  = row.querySelector('.threshold-row-reset');

    function commit(next) {
      const cur = activeThresholds() || defaultThresholds(ranges);
      setActiveThresholds({ ...cur, [nutrient]: next });
    }

    minInput.addEventListener('input', () => {
      let lo = +minInput.value;
      const hi = +maxInput.value;
      if (lo > hi) { lo = hi; minInput.value = String(lo); }
      commit({ min: lo, max: hi });
    });
    maxInput.addEventListener('input', () => {
      const lo = +minInput.value;
      let hi = +maxInput.value;
      if (hi < lo) { hi = lo; maxInput.value = String(hi); }
      commit({ min: lo, max: hi });
    });
    resetEl.addEventListener('click', () => {
      // Same target as Reset-all: the full visible range (fullSliderBounds).
      const d = sliderBoundsFor(nutrient);
      commit({ min: d.min, max: d.max });
    });

    listEl.appendChild(row);
    rows[nutrient] = { minInput, maxInput, valueEl, trackEl, meta, range: r };
  }

  /* The sliders are read out by name, and the name includes the unit, so it
   * has to follow the header toggle like the section title does. */
  function refreshSliderLabels() {
    const phrase = unitPhrase(currentUnit());
    for (const nutrient of NUTRIENT_FIELDS) {
      const row = rows[nutrient];
      if (!row) continue;
      row.minInput.setAttribute('aria-label', `${row.meta.label} minimum (${row.meta.unit} ${phrase})`);
      row.maxInput.setAttribute('aria-label', `${row.meta.label} maximum (${row.meta.unit} ${phrase})`);
    }
  }
  refreshSliderLabels();
  state.subscribe(s => s.nutrientUnit, refreshSliderLabels);

  /* Both units: a range preset writes both, and a limit left in the unit not
   * on screen would come back as a filter the moment the unit is switched
   * (the Keto view switches it). */
  function bothUnitsAtFullRange() {
    return ['100g', 'serving'].every(unit => {
      const current = state.get(slotKeyFor(unit));
      return !current || isThresholdsAtDefaults(current, fullSliderBounds(unit));
    });
  }
  resetAll.addEventListener('click', () => {
    state.set({
      thresholds: fullSliderBounds('100g'),
      thresholdsServing: fullSliderBounds('serving'),
    });
  });

  // --- Presets ---

  function activeRuleKeys() {
    const keys = state.get('ruleFilters');
    return Array.isArray(keys) ? keys : [];
  }

  function toggleRule(ruleKey) {
    const active = activeRuleKeys();
    state.set({
      ruleFilters: active.includes(ruleKey)
        ? active.filter(k => k !== ruleKey)
        : [...active, ruleKey],
    });
  }

  /* A range preset is written to BOTH unit slots, each with that unit's own
   * numbers, so the filter the user just asked for is still there after the
   * header toggle flips the unit. */
  function applyRangePreset(key) {
    const mode = state.get('nutrientProfileMode') || 'narrowest';
    const level = state.get('viewLevel');
    const patch = {};
    for (const unit of ['100g', 'serving']) {
      const constraints = presetConstraints(key, unit, level);
      if (!constraints) continue;
      const defaults = defaultsForUnit(unit);
      patch[slotKeyFor(unit)] = applyPresetConstraints(
        { ...defaults, ...(state.get(slotKeyFor(unit)) || {}) },
        constraints,
        { mode, defaults },
      );
    }
    if (Object.keys(patch).length) state.set(patch);
  }

  function applyPreset(key) {
    const preset = PRESET_BY_KEY.get(key);
    if (!preset) return;
    if (preset.rule) toggleRule(preset.rule);
    else applyRangePreset(key);
  }

  function refreshPresets() {
    const context = {
      unit: currentUnit(),
      level: state.get('viewLevel'),
      ketoSettings: state.get('ketoSettings'),
    };
    const activeRules = activeRuleKeys();
    const on = [];
    for (const btn of profileApplyBtns) {
      const preset = PRESET_BY_KEY.get(btn.dataset.key);
      if (!preset) continue;
      btn.title = describePreset(preset.key, context);
      if (!preset.rule) continue;
      const active = activeRules.includes(preset.rule);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.classList.toggle('is-active', active);
      /* The tick is text, not styling, so "on" never rests on colour alone. */
      const check = btn.querySelector('.profile-apply-check');
      if (check) check.textContent = active ? '✓' : '';
      if (active) on.push(presetLabel(preset.key));
    }
    /* A rule that is on keeps hiding items after the menu is closed, so the
     * closed menu has to say so. */
    profileTriggerLabel.textContent = on.length ? `Profile presets: ${on.join(', ')}` : 'Profile presets';
    profileTrigger.classList.toggle('is-active', on.length > 0);
  }
  refreshPresets();
  state.subscribe(s => s.ruleFilters,  refreshPresets);
  state.subscribe(s => s.ketoSettings, refreshPresets);
  state.subscribe(s => s.nutrientUnit, refreshPresets);
  state.subscribe(s => s.viewLevel,    refreshPresets);

  function syncCombineMode() {
    const mode = state.get('nutrientProfileMode') || 'narrowest';
    if (profileMode.value !== mode) profileMode.value = mode;
  }
  syncCombineMode();
  state.subscribe(s => s.nutrientProfileMode, syncCombineMode);

  function openPanel() {
    profilePanel.hidden = false;
    profileTrigger.setAttribute('aria-expanded', 'true');
  }
  function closePanel({ restoreFocus = false } = {}) {
    if (profilePanel.hidden) return;
    profilePanel.hidden = true;
    profileTrigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) profileTrigger.focus();
  }
  profileTrigger.addEventListener('click', () => {
    if (profilePanel.hidden) openPanel(); else closePanel();
  });
  /* pointerdown closes the menu at once for mouse and touch. click is
   * listened for as well because activating another control from the
   * keyboard (or through assistive technology) produces a click with no
   * pointer event before it. */
  for (const type of ['pointerdown', 'click']) {
    document.addEventListener(type, (ev) => {
      if (profilePanel.hidden) return;
      if (profilePanel.contains(ev.target) || profileTrigger.contains(ev.target)) return;
      closePanel();
    }, true);
  }
  /* Capture phase, and the event stops here: Escape closes the innermost
   * open thing only. Left to bubble, the same key press also closed the
   * phone drawer this menu lives in. A menu left open inside a collapsed
   * section is not on screen, so it must not swallow the key. */
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || profilePanel.hidden) return;
    const onScreen = profilePanel.getClientRects().length > 0;
    if (onScreen) ev.stopPropagation();
    closePanel({
      restoreFocus: onScreen
        && (profilePanel.contains(document.activeElement) || document.activeElement === profileTrigger),
    });
  }, true);

  for (const btn of profileApplyBtns) {
    btn.addEventListener('click', () => {
      applyPreset(btn.dataset.key);
      /* Leave the popup open so the user can chain multiple
       * applications (Keto then High-protein, etc.) without having
       * to re-open the menu each time. */
    });
  }
  profileMode.addEventListener('change', () => {
    state.set({ nutrientProfileMode: profileMode.value });
  });

  // Mode selector
  for (const btn of modeBtns) {
    btn.addEventListener('click', () => {
      state.set({ thresholdMode: btn.dataset.mode });
    });
  }
  /* A way out of Score colouring that keeps the ranges. Choosing "Filter"
   * in the mode selector does the same thing, but does not read as "stop
   * colouring" to someone who thinks of their ranges and the gradient as
   * two separate things. The button switches the mode back to Filter
   * (thresholds stay, dots get their normal colours) and is only visible
   * while Score is active. */
  const restoreBtn = body.querySelector('.threshold-restore-coloring');
  if (restoreBtn) {
    restoreBtn.addEventListener('click', () => {
      state.set({ thresholdMode: 'filter' });
    });
  }
  function applyMode(mode) {
    for (const btn of modeBtns) {
      btn.classList.toggle('is-active', btn.dataset.mode === mode);
      btn.setAttribute('aria-selected', btn.dataset.mode === mode ? 'true' : 'false');
    }
    if (restoreBtn) restoreBtn.hidden = mode !== 'score';
  }
  if (restoreBtn) {
    state.subscribe(s => s.colorScheme, (scheme) => { restoreBtn.title = restoreColoringTitle(scheme); });
  }
  applyMode(state.get('thresholdMode') || 'filter');
  state.subscribe(s => s.thresholdMode, applyMode);

  // Sync sliders + value display + track-fill when state changes.
  function refresh() {
    const t = activeThresholds() || defaultThresholds(ranges);
    for (const nutrient of NUTRIENT_FIELDS) {
      const row = rows[nutrient];
      const tn  = t[nutrient];
      if (!row || !tn) continue;
      if (row.minInput.value !== String(tn.min)) row.minInput.value = String(tn.min);
      if (row.maxInput.value !== String(tn.max)) row.maxInput.value = String(tn.max);
      row.valueEl.textContent = `${row.meta.format(tn.min)} – ${row.meta.format(tn.max)}`;
      // Paint the active span of the track so the user can see the range.
      const r = row.range;
      const span = Math.max(1e-6, r.max - r.min);
      const a = ((tn.min - r.min) / span) * 100;
      const b = ((tn.max - r.min) / span) * 100;
      row.trackEl.style.setProperty('--lo', `${a}%`);
      row.trackEl.style.setProperty('--hi', `${b}%`);
    }
    // Disabled iff every threshold of both units already equals its
    // slider's full bound: there's nothing left for Reset-all to widen.
    resetAll.disabled = bothUnitsAtFullRange();
  }

  refresh();
  state.subscribe(s => s.thresholds,        refresh);
  state.subscribe(s => s.thresholdsServing, refresh);

  /* A user meal whose nutrient values fall outside the baseline slider
   * bounds expands the slider to fit, so the meal can be filtered like
   * anything else. When the meal is deleted, the bound retracts.
   * getSliderBounds re-reads userMeals each call (data-driven), so we
   * just need to refresh DOM here in response to userMeals changes — and
   * bump any threshold value that was pinned to the old max so the user's
   * "no upper limit" intent rides the new bound.
   *
   * The slider bounds are per unit, so the bar is also rebuilt when the
   * user toggles 100g ↔ serving. That rebuild re-reads the active slot,
   * which is why the unit toggle needs no separate refresh subscription. */
  const knownBounds = { '100g': {}, serving: {} };
  applyDataDrivenBounds();
  state.subscribe(s => s.userMeals,    applyDataDrivenBounds);
  state.subscribe(s => s.nutrientUnit, applyDataDrivenBounds);

  function applyDataDrivenBounds() {
    const cur = activeThresholds() || fullUserDefaults();
    /* Bounds each unit's slider last had. The follow-the-maximum rule in
     * fitThresholdToBounds needs the previous bounds of the unit being
     * shown; the DOM only remembers the unit shown a moment ago. */
    const known = knownBounds[currentUnit()];
    const nextThresholds = {};
    let valuesChanged = false;
    for (const nutrient of NUTRIENT_FIELDS) {
      const row = rows[nutrient];
      if (!row) continue;
      const newBounds = sliderBoundsFor(nutrient);
      const previous = known[nutrient] || null;
      known[nutrient] = { min: newBounds.min, max: newBounds.max };

      if (newBounds.min !== +row.minInput.min || newBounds.max !== +row.maxInput.max) {
        const step = stepFor(newBounds);
        row.range = newBounds;
        row.minInput.min  = String(newBounds.min);
        row.minInput.max  = String(newBounds.max);
        row.minInput.step = String(step);
        row.maxInput.min  = String(newBounds.min);
        row.maxInput.max  = String(newBounds.max);
        row.maxInput.step = String(step);
      }

      const t = cur[nutrient];
      if (!t) { nextThresholds[nutrient] = { ...newBounds }; valuesChanged = true; continue; }
      const fitted = fitThresholdToBounds(t, previous, newBounds);
      if (fitted.min !== t.min || fitted.max !== t.max) valuesChanged = true;
      nextThresholds[nutrient] = fitted;
    }
    if (valuesChanged) setActiveThresholds(nextThresholds);
    else refresh();
  }
}

/** Pick a slider step that's not maddening for the nutrient's scale. */
function stepFor(range) {
  const span = range.max - range.min;
  if (span > 500) return 5;
  if (span > 100) return 1;
  if (span > 10)  return 0.5;
  return 0.1;
}
