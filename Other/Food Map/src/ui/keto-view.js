/* Keto view: a header button that arranges the app the way a ketogenic diet
 * reads food, and puts everything back on the second press. Beside it, a
 * caret opens the Keto settings (the four carb limits every keto rule in the
 * app is built on).
 *
 * Switching the view on changes these things and nothing else:
 *   nutrientUnit      → 'serving'  (a carb limit is an amount, not a density)
 *   axes, axesServing → net carbs (best when low), fat and protein (best when
 *                       high), each with a window sized for the current level
 *   ruleFilters       → gains 'keto'
 *   compositeWeights  → the keto Score weights
 *   legendOpen, axisControlsOpen → false (see enterKetoView)
 *   ketoView          → true
 * The values those keys had are saved first in state.ketoViewSnapshot (with
 * axes100g, so both units' axes come back). Switching off restores the
 * snapshot, whatever was changed in between.
 *
 * While the view is on, a change of view level or of the carb limits moves
 * the axis windows the view set to the ones for the new level or limits. An
 * axis the user has adjusted since is left alone.
 *
 * State read:    ketoView, ketoViewSnapshot, ketoSettings, ruleFilters,
 *                nutrientUnit, axes, axes100g, axesServing, compositeWeights,
 *                viewLevel, normalized
 * State written: all of the above except viewLevel and normalized, and
 *                legendOpen, axisControlsOpen.
 */

import { NUTRIENT_FIELDS } from '../data/schema.js';
import { KETO_DEFAULTS, resolveKetoSettings } from '../core/keto.js';
import { DEFAULT_AXES } from '../core/normalize.js';
import {
  AXIS_CONSTRAINT_DEFAULTS, AXIS_CONSTRAINT_DEFAULTS_SERVING,
  defaultConstraintFor, defaultConstraintForServing,
} from '../core/nutrient-defaults.js';
import { normalizeUnit } from '../core/unit.js';
import { escapeHtml, escapeAttr } from '../util/dom.js';

export const KETO_RULE_KEY = 'keto';

/* Score weights while the view is on. Net carbs stands in for total carbs
 * (weighting both would count carbohydrate twice) and counts double because
 * it is the number the diet is built on. Sugar, fibre and protein keep their
 * normal weight. The rest drop out: calories, fat and saturated fat are
 * "lower is better" unless the user says otherwise, which on a diet that gets
 * most of its energy from fat would rank butter and olive oil last, and
 * sodium and iron say nothing about whether a food fits. */
export const KETO_SCORE_WEIGHTS = Object.freeze({ net_carbs: 2, carbs: 0, sugar: 1, fiber: 1, protein: 1 });

export function ketoCompositeWeights(fields = NUTRIENT_FIELDS) {
  return Object.fromEntries(fields.map(nutrient => [nutrient, KETO_SCORE_WEIGHTS[nutrient] || 0]));
}

/* Fat is "best when high" here, the opposite of its default: on keto it is
 * the main fuel. Orientation is paired with direction so the Best corner
 * stays where the default view has it. */
const KETO_AXIS_SHAPE = Object.freeze([
  Object.freeze({ nutrient: 'net_carbs', direction: 'min', orientation: 'descending' }),
  Object.freeze({ nutrient: 'fat',       direction: 'max', orientation: 'ascending' }),
  Object.freeze({ nutrient: 'protein',   direction: 'max', orientation: 'ascending' }),
]);

/* Top of the fat and protein axes, in grams per serving. A single food's
 * serving rarely passes 30 g of either (a tablespoon of oil is 14 g of fat,
 * a portion of meat about 25 g of protein); a plate reaches about 80 g. The
 * app-wide per-serving defaults (100 g and 110 g) would squeeze every food
 * into the bottom third of the cube. */
const FOOD_AXIS_MAX = 30;
const MEAL_AXIS_MAX = 80;

/**
 * Per-serving axis windows for the Keto view at a view level. The net-carb
 * axis runs from zero to the user's own limit for that level, so with the
 * keto filter on everything shown falls inside the cube and the limit is the
 * far end of the axis.
 */
export function ketoAxisWindows(level, settings = KETO_DEFAULTS) {
  const meal = level === 'meal';
  const top = meal ? MEAL_AXIS_MAX : FOOD_AXIS_MAX;
  return {
    net_carbs: { min: 0, max: meal ? settings.perMealNetCarbs : settings.perItemNetCarbs },
    fat:       { min: 0, max: top },
    protein:   { min: 0, max: top },
  };
}

/** The three axes of the Keto view (per serving) for a view level. */
export function ketoAxes(level, settings = KETO_DEFAULTS) {
  const windows = ketoAxisWindows(level, settings);
  return KETO_AXIS_SHAPE.map(axis => ({ ...axis, constraint: { ...windows[axis.nutrient] } }));
}

function isWindow(c) {
  return !!c && Number.isFinite(c.min) && Number.isFinite(c.max) && c.max > c.min;
}

function sameWindow(a, b) {
  return isWindow(a) && isWindow(b)
    && Math.abs(a.min - b.min) < 1e-9 && Math.abs(a.max - b.max) < 1e-9;
}

/**
 * Move axis windows the view set for one level (or one set of limits) to the
 * windows for another. Only an axis still showing exactly the window the view
 * gave it is moved; one the user has panned, zoomed or swapped is theirs and
 * stays. Returns the same array when nothing needs to move.
 */
export function retargetKetoAxes(axes, fromWindows, toWindows) {
  if (!Array.isArray(axes)) return axes;
  let changed = false;
  const next = axes.map(axis => {
    const from = axis && fromWindows[axis.nutrient];
    const to = axis && toWindows[axis.nutrient];
    if (!from || !to || sameWindow(from, to) || !sameWindow(axis.constraint, from)) return axis;
    changed = true;
    return { ...axis, constraint: { ...to } };
  });
  return changed ? next : axes;
}

// --- Snapshot and restore ---

export const KETO_VIEW_SNAPSHOT_KEYS = Object.freeze([
  'nutrientUnit', 'axes', 'axes100g', 'axesServing', 'ruleFilters', 'compositeWeights',
]);

/** Copy of the state the view is about to change (plain data, safe to persist). */
export function takeKetoViewSnapshot(state) {
  const snapshot = {};
  for (const key of KETO_VIEW_SNAPSHOT_KEYS) {
    const value = state.get(key);
    if (value !== undefined && value !== null) snapshot[key] = JSON.parse(JSON.stringify(value));
  }
  return snapshot;
}

function defaultWindow(nutrient, unit, ranges) {
  const range = ranges && ranges[nutrient];
  if (range) {
    return unit === 'serving'
      ? defaultConstraintForServing(nutrient, ranges)
      : defaultConstraintFor(nutrient, ranges);
  }
  const preset = (unit === 'serving' ? AXIS_CONSTRAINT_DEFAULTS_SERVING : AXIS_CONSTRAINT_DEFAULTS)[nutrient];
  return preset ? { min: preset.min, max: preset.max } : { min: 0, max: 100 };
}

function defaultAxes(unit, ranges) {
  return DEFAULT_AXES.map(axis => ({ ...axis, constraint: defaultWindow(axis.nutrient, unit, ranges) }));
}

function usableAxes(axes, fields) {
  if (!Array.isArray(axes) || axes.length !== 3) return null;
  const ok = axes.every(axis => axis
    && fields.includes(axis.nutrient)
    && (axis.direction === 'min' || axis.direction === 'max')
    && (axis.orientation === 'ascending' || axis.orientation === 'descending')
    && isWindow(axis.constraint));
  return ok ? axes : null;
}

function usableWeights(weights, fields) {
  if (!weights || typeof weights !== 'object' || Array.isArray(weights)) return null;
  const out = {};
  for (const [nutrient, weight] of Object.entries(weights)) {
    if (fields.includes(nutrient) && typeof weight === 'number' && Number.isFinite(weight) && weight >= 0) {
      out[nutrient] = weight;
    }
  }
  return Object.keys(out).length ? out : null;
}

/**
 * What to put back when the view is switched off: the snapshot where it is
 * usable and the app's own defaults where it is not. A snapshot travels
 * through saved settings and import files, so nothing in it is trusted to be
 * well-formed, and with none at all the view still has somewhere to return
 * to. Pure.
 *
 * `currentRuleFilters` is the rule list as it is now. The snapshot's rules
 * come back only where they are still on: a rule the user cleared while the
 * view was on stays cleared. Without it (null) the snapshot's list is taken
 * as stored.
 *
 * Returns { nutrientUnit, axes, axes100g, axesServing, ruleFilters,
 * compositeWeights }; `axes` is the same array as the slot of `nutrientUnit`.
 */
export function ketoViewRestorePlan(snapshot, { ranges = null, currentRuleFilters = null, fields = NUTRIENT_FIELDS } = {}) {
  const snap = snapshot && typeof snapshot === 'object' ? snapshot : null;
  const nutrientUnit = snap ? normalizeUnit(snap.nutrientUnit) : '100g';

  let axes100g    = (snap && usableAxes(snap.axes100g, fields))    || defaultAxes('100g', ranges);
  let axesServing = (snap && usableAxes(snap.axesServing, fields)) || defaultAxes('serving', ranges);
  /* state.axes is the copy the user was looking at; the slot of the same
   * unit normally equals it, and where they differ the live copy wins. */
  const live = snap && usableAxes(snap.axes, fields);
  if (live) {
    if (nutrientUnit === 'serving') axesServing = live; else axes100g = live;
  }

  const current = Array.isArray(currentRuleFilters) ? currentRuleFilters : null;
  const ruleFilters = snap
    ? (Array.isArray(snap.ruleFilters)
      ? snap.ruleFilters.filter(key => typeof key === 'string' && (!current || current.includes(key)))
      : [])
    : (current ? current.filter(key => key !== KETO_RULE_KEY) : []);

  /* Same default as main.js seeds: net carbs at 0 so carbohydrate is not
   * counted twice in the ordinary Score. */
  const compositeWeights = (snap && usableWeights(snap.compositeWeights, fields))
    || Object.fromEntries(fields.map(nutrient => [nutrient, nutrient === 'net_carbs' ? 0 : 1]));

  return {
    nutrientUnit,
    axes: nutrientUnit === 'serving' ? axesServing : axes100g,
    axes100g, axesServing, ruleFilters, compositeWeights,
  };
}

function rangesOf(state, ranges) {
  if (ranges) return ranges;
  const normalized = state.get('normalized');
  return (normalized && normalized.ranges) || null;
}

/* The two corner panels over the map, and whether each was open (they are
 * open unless closed, so a missing value counts as open). */
const CORNER_PANEL_KEYS = Object.freeze(['legendOpen', 'axisControlsOpen']);

/* The Keto view's dots are low in net carbs, fat and protein, so they gather
 * in the corner of the cube that the camera shows at the bottom right of the
 * map: just where the Axes panel and the Color guide sit. With both open, at
 * 1280 x 800 nine in ten of them were hidden. The view folds the two panels
 * to their buttons and opens them again when it ends. */
function enterKetoView(state) {
  const snapshot = takeKetoViewSnapshot(state);
  for (const key of CORNER_PANEL_KEYS) snapshot[key] = state.get(key) !== false;
  const settings = resolveKetoSettings(state.get('ketoSettings'));
  const axes = ketoAxes(state.get('viewLevel'), settings);
  const ruleFilters = Array.isArray(state.get('ruleFilters')) ? state.get('ruleFilters') : [];

  /* Marked as on, with the way back saved, before anything else moves: if a
   * later step fails the button still offers the restore. */
  state.set({ ketoViewSnapshot: snapshot, ketoView: true });
  /* The unit changes first, in a step of its own. main.js files state.axes
   * under whichever unit is active when the axes change, and swaps state.axes
   * when the unit changes; set together, the keto axes would be filed under
   * the unit being left and the user's per-100g axes overwritten. */
  if (normalizeUnit(state.get('nutrientUnit')) !== 'serving') state.set({ nutrientUnit: 'serving' });
  state.set({
    axes,
    axesServing: axes,
    ruleFilters: ruleFilters.includes(KETO_RULE_KEY) ? ruleFilters : [...ruleFilters, KETO_RULE_KEY],
    compositeWeights: ketoCompositeWeights(),
    legendOpen: false,
    axisControlsOpen: false,
  });
}

function leaveKetoView(state, ranges) {
  const snapshot = state.get('ketoViewSnapshot');
  const plan = ketoViewRestorePlan(snapshot, {
    ranges: rangesOf(state, ranges),
    currentRuleFilters: Array.isArray(state.get('ruleFilters')) ? state.get('ruleFilters') : [],
  });
  // A snapshot saved by an older build does not say; the panels stay as they are.
  const panels = {};
  for (const key of CORNER_PANEL_KEYS) {
    if (snapshot && typeof snapshot[key] === 'boolean') panels[key] = snapshot[key];
  }
  // Unit first, for the same reason as on the way in.
  if (normalizeUnit(state.get('nutrientUnit')) !== plan.nutrientUnit) state.set({ nutrientUnit: plan.nutrientUnit });
  state.set({
    axes: plan.axes,
    axes100g: plan.axes100g,
    axesServing: plan.axesServing,
    ruleFilters: plan.ruleFilters,
    compositeWeights: plan.compositeWeights,
    ...panels,
    ketoView: false,
    ketoViewSnapshot: null,
  });
}

/**
 * Switch the Keto view on or off from anywhere (the header button, a guided
 * tour, a shortcut). Does nothing when the view is already in that state.
 */
export function setKetoView(state, on, { ranges = null } = {}) {
  const isOn = !!state.get('ketoView');
  if (!!on === isOn) return;
  if (on) enterKetoView(state);
  else leaveKetoView(state, ranges);
}

// --- Keto settings ---

export const KETO_SETTING_FIELDS = Object.freeze([
  { key: 'dailyNetCarbs',   label: 'Daily net carbs', help: 'for the whole day',
    title: 'Your net-carb budget for a day. The "Today" list counts down from it, unless you set a target of your own there.' },
  { key: 'perMealNetCarbs', label: 'Per meal',        help: 'one serving of a meal',
    title: 'A meal counts as keto when one serving has at most this much net carbs. Low-carb allows twice as much.' },
  { key: 'perItemNetCarbs', label: 'Per food',        help: 'one serving of a single food',
    title: 'A single food counts as keto-friendly when one serving has at most this much net carbs.' },
  { key: 'per100gNetCarbs', label: 'Per 100g guard',  help: 'denser foods are out, pinch-size seasonings aside',
    title: 'A food with more net carbs than this in 100g is not keto-friendly however small its listed serving (a teaspoon of sugar is only 4 g), unless it is used a pinch at a time.' },
]);

/** Allowed range of one setting, read off resolveKetoSettings so a field can
 *  never offer a value the rules would not use. */
export function ketoSettingLimits(key) {
  return {
    min: resolveKetoSettings({ [key]: -1e9 })[key],
    max: resolveKetoSettings({ [key]: 1e9 })[key],
  };
}

/**
 * The value to store in state.ketoSettings for a set of limits: only the ones
 * that differ from the defaults, or null when none does, so a limit the user
 * never touched keeps following the default.
 */
export function ketoSettingsOverrides(values) {
  const resolved = resolveKetoSettings(values);
  const overrides = {};
  for (const key of Object.keys(KETO_DEFAULTS)) {
    if (resolved[key] !== KETO_DEFAULTS[key]) overrides[key] = resolved[key];
  }
  return Object.keys(overrides).length ? overrides : null;
}

const KETO_NOTE = 'Net carbs here means carbs minus fiber, with erythritol and allulose not counted. '
  + 'If you take glucose-lowering or blood-pressure medicine, are pregnant, or have a kidney, liver or '
  + 'pancreatic condition, talk to a clinician before starting a ketogenic diet.';

const TITLE_OFF = 'Keto view: per serving, with net carbs, fat and protein on the axes, only keto-friendly '
  + 'items shown, and the Score weighted for keto. The Axes panel and the Color guide fold away so the dots '
  + 'are in sight. Press again to go back to the view you had.';
const TITLE_ON = 'Keto view is on. Press to go back to the view you had before.';

export function mountKetoView(slot, { state, ranges = null } = {}) {
  if (!slot || !state) return { destroy() {} };

  slot.classList.add('keto-view');
  slot.innerHTML = `
    <div class="keto-view-group seg-group" role="group" aria-label="Keto view">
      <button type="button" class="seg-btn keto-view-btn" data-action="keto-view-toggle"
              aria-pressed="false">Keto view</button>
      <button type="button" class="seg-btn keto-view-caret" data-action="keto-settings"
              aria-haspopup="dialog" aria-expanded="false" aria-controls="keto-settings-popover"
              aria-label="Keto settings" title="Keto settings: your carb limits">
        <span aria-hidden="true">▾</span>
      </button>
    </div>
  `;
  const viewBtn = slot.querySelector('.keto-view-btn');
  const caretBtn = slot.querySelector('.keto-view-caret');

  /* The popover lives on <body> and is position:fixed. Inside the header it
   * would be clipped: on a phone the header is a horizontally scrolling
   * strip with overflow hidden on the other axis. */
  const popover = document.createElement('div');
  popover.className = 'keto-settings';
  popover.id = 'keto-settings-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', 'Keto settings');
  popover.tabIndex = -1;
  popover.hidden = true;
  popover.innerHTML = `
    <div class="keto-settings-title">Keto settings</div>
    <div class="keto-settings-fields">
      ${KETO_SETTING_FIELDS.map(field => {
        const limits = ketoSettingLimits(field.key);
        const def = KETO_DEFAULTS[field.key];
        return `
        <label class="keto-settings-field" title="${escapeAttr(field.title)}">
          <span class="keto-settings-text">
            <span class="keto-settings-label">${escapeHtml(field.label)}</span>
            <span class="keto-settings-help muted">${escapeHtml(field.help)} · default ${escapeHtml(def)} g</span>
          </span>
          <span class="keto-settings-value">
            <input class="input keto-settings-input" type="number" inputmode="decimal"
                   data-setting="${escapeAttr(field.key)}"
                   min="${limits.min}" max="${limits.max}" step="${limits.min < 1 ? 0.5 : 1}"
                   aria-label="${escapeAttr(`${field.label}, grams of net carbs`)}">
            <span class="keto-settings-unit muted" aria-hidden="true">g</span>
          </span>
        </label>`;
      }).join('')}
    </div>
    <button type="button" class="btn-link keto-settings-reset">Reset to defaults</button>
    <p class="keto-settings-note muted">${escapeHtml(KETO_NOTE)}</p>
  `;
  document.body.appendChild(popover);
  const inputs = Array.from(popover.querySelectorAll('.keto-settings-input'));
  const resetBtn = popover.querySelector('.keto-settings-reset');

  const settings = () => resolveKetoSettings(state.get('ketoSettings'));

  // --- Keto view button ---

  function renderButton() {
    const on = !!state.get('ketoView');
    viewBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    viewBtn.classList.toggle('is-active', on);
    viewBtn.title = on ? TITLE_ON : TITLE_OFF;
  }
  viewBtn.addEventListener('click', () => {
    setKetoView(state, !state.get('ketoView'), { ranges });
  });

  /* Windows the view last gave the per-serving axes. Kept so that a later
   * change of view level or of the carb limits can move those windows along
   * (Meals needs wider ones than Ingredients) without overriding an axis the
   * user has adjusted since. After a reload it is rebuilt from the current
   * level: if the saved axes no longer match, they are left alone. */
  let appliedWindows = state.get('ketoView')
    ? ketoAxisWindows(state.get('viewLevel'), settings())
    : null;

  function followLevelAndLimits() {
    if (!state.get('ketoView')) return;
    const target = ketoAxisWindows(state.get('viewLevel'), settings());
    const from = appliedWindows;
    appliedWindows = target;
    if (!from) return;
    /* While the user has the unit on per 100g the per-serving axes are the
     * stored slot, not the live ones. */
    const live = normalizeUnit(state.get('nutrientUnit')) === 'serving';
    const current = live ? state.get('axes') : state.get('axesServing');
    const next = retargetKetoAxes(current, from, target);
    if (next === current) return;
    state.set(live ? { axes: next, axesServing: next } : { axesServing: next });
  }

  // --- Settings popover ---

  function renderSettings() {
    const values = settings();
    for (const input of inputs) {
      const value = String(values[input.dataset.setting]);
      if (input.value !== value) input.value = value;
    }
    resetBtn.disabled = ketoSettingsOverrides(values) === null;
  }

  function commitSetting(input) {
    const key = input.dataset.setting;
    const typed = input.value.trim() === '' ? NaN : Number(input.value);
    if (Number.isFinite(typed)) {
      state.set({ ketoSettings: ketoSettingsOverrides({ ...settings(), [key]: typed }) });
    }
    /* Always re-read: an empty box goes back to the value in force, and an
     * out-of-range entry shows the limit it was pulled back to. */
    renderSettings();
  }
  for (const input of inputs) {
    input.addEventListener('change', () => commitSetting(input));
  }
  resetBtn.addEventListener('click', () => {
    state.set({ ketoSettings: null });
    renderSettings();
  });

  function positionPopover() {
    const MARGIN = 8;
    const anchor = caretBtn.getBoundingClientRect();
    const width = popover.offsetWidth;
    const height = popover.offsetHeight;
    let left = Math.min(anchor.right - width, window.innerWidth - width - MARGIN);
    left = Math.max(MARGIN, left);
    let top = anchor.bottom + 6;
    if (top + height > window.innerHeight - MARGIN) top = Math.max(MARGIN, window.innerHeight - height - MARGIN);
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  }

  function isOpen() {
    return !popover.hidden;
  }
  function openPopover() {
    renderSettings();
    popover.hidden = false;
    caretBtn.setAttribute('aria-expanded', 'true');
    positionPopover();
    /* Focus goes to the panel, not to the first field: focusing a number
     * field on a phone would raise the keyboard before the user has read
     * anything. */
    popover.focus({ preventScroll: true });
  }
  function closePopover({ restoreFocus = false } = {}) {
    if (!isOpen()) return;
    popover.hidden = true;
    caretBtn.setAttribute('aria-expanded', 'false');
    if (restoreFocus) caretBtn.focus({ preventScroll: true });
  }
  caretBtn.addEventListener('click', () => {
    if (isOpen()) closePopover(); else openPopover();
  });

  /* The Keto view button counts as inside: the limits are tuned by switching
   * the view on and off beside them, which must not close the panel. */
  const isInside = (target) => popover.contains(target) || slot.contains(target);
  /* pointerdown closes at once for mouse and touch; click covers a control
   * activated from the keyboard, which fires no pointer event. */
  function onOutsidePress(ev) {
    if (isOpen() && !isInside(ev.target)) closePopover();
  }
  /* Capture phase, and the event stops here: Escape closes this popover and
   * nothing behind it (the selected item, the phone drawer). */
  function onKeydown(ev) {
    if (ev.key !== 'Escape' || !isOpen()) return;
    ev.stopPropagation();
    closePopover({ restoreFocus: isInside(document.activeElement) });
  }
  /* The popover's coordinates are fixed, so they go stale when the window
   * resizes or the header strip scrolls under it. It is moved, not closed:
   * on a phone the on-screen keyboard resizes the window the moment a field
   * is tapped. */
  function onViewportChange(ev) {
    if (!isOpen()) return;
    if (ev && ev.type === 'scroll' && popover.contains(ev.target)) return;
    positionPopover();
  }
  document.addEventListener('pointerdown', onOutsidePress, true);
  document.addEventListener('click', onOutsidePress, true);
  document.addEventListener('keydown', onKeydown, true);
  document.addEventListener('scroll', onViewportChange, true);
  window.addEventListener('resize', onViewportChange);

  renderButton();
  renderSettings();
  const unsubscribe = [
    state.subscribe(s => s.ketoView, () => {
      renderButton();
      appliedWindows = state.get('ketoView')
        ? ketoAxisWindows(state.get('viewLevel'), settings())
        : null;
    }),
    state.subscribe(s => s.ketoSettings, () => {
      renderSettings();
      followLevelAndLimits();
    }),
    state.subscribe(s => s.viewLevel, followLevelAndLimits),
    /* The keto rule is the view's own filter. Whatever takes it away (the
     * profile presets, an import, any other control that writes the rule
     * list) ends the view, so the button never reads "on" over a map that
     * no longer has it. */
    state.subscribe(s => s.ruleFilters, () => {
      if (state.get('ketoView') !== true) return;
      const rules = state.get('ruleFilters');
      if (Array.isArray(rules) && rules.includes(KETO_RULE_KEY)) return;
      setKetoView(state, false, { ranges });
    }),
  ];

  return {
    destroy() {
      for (const off of unsubscribe) {
        if (typeof off === 'function') off();
      }
      document.removeEventListener('pointerdown', onOutsidePress, true);
      document.removeEventListener('click', onOutsidePress, true);
      document.removeEventListener('keydown', onKeydown, true);
      document.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('resize', onViewportChange);
      popover.remove();
      slot.classList.remove('keto-view');
      slot.innerHTML = '';
    },
  };
}
