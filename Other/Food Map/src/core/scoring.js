/* Nutrient thresholds: the range filter, Score mode's fit score, and the
 * table's Score column.
 *
 * `thresholds` is { nutrient: { min, max } } in whatever unit the caller is
 * showing: per 100 g, or per serving when the caller passes a per-item scale.
 * A nutrient missing from the map is unconstrained.
 *
 * Two different things are called "score" in the app and both live here so
 * neither drifts from the other's conventions:
 *   - Score mode (computeScores): how well an item fits the sliders the user
 *     moved. 0 is the best fit among the items in view, 1 the worst.
 *   - The table's Score column (compositeScorer): a weighted sum over every
 *     nutrient, each counted in its "Best when low / high" direction.
 */

import { NUTRIENT_FIELDS, NUTRIENT_DEFAULTS } from '../data/schema.js';

/* Slider steps and per-serving scaling leave float noise on values that sit
 * exactly on a bound (14 g of oil at 100 g fat per 100 g comes out as
 * 14.000000000000002), so a bound must not reject a value that displays as
 * equal to it. */
const BOUND_TOLERANCE = 1e-9;

/* A handle counts as moved when it is further than this from its default.
 * Same tolerance as movedThresholds in core/filters.js, which decides the
 * filter chips, so a handle near enough to its default to get no chip takes
 * no part in the score either. */
const MOVED_TOLERANCE = 1e-6;

const MIN_WIDTH = 1e-6;

/* `scale` multiplies the per-100 g values before comparing; the per-serving
 * unit passes servingGrams / 100 so the test reads "calories per serving". */
export function isWithinThresholds(ingredient, thresholds, scale = 1) {
  if (!thresholds) return true;
  for (const nutrient of NUTRIENT_FIELDS) {
    const t = thresholds[nutrient];
    if (!t) continue;
    const v = (ingredient[nutrient] || 0) * scale;
    if (typeof t.min === 'number' && v < t.min - BOUND_TOLERANCE) return false;
    if (typeof t.max === 'number' && v > t.max + BOUND_TOLERANCE) return false;
  }
  return true;
}

/* `getScale(ingredient) => number` gives each item its own scale (every
 * ingredient has its own serving size). Defaults to 1 for all. */
export function thresholdActiveSet(ingredients, thresholds, getScale = null) {
  const active = new Set();
  if (!thresholds) {
    for (const f of ingredients) active.add(f.id);
    return active;
  }
  for (const f of ingredients) {
    const scale = getScale ? (getScale(f) || 1) : 1;
    if (isWithinThresholds(f, thresholds, scale)) active.add(f.id);
  }
  return active;
}

function isWindow(t) {
  return !!t && Number.isFinite(t.min) && Number.isFinite(t.max);
}

/**
 * The nutrients that take part in Score mode, and how each is read.
 *
 * `defaults` is { nutrient: { min, max } }: where the sliders sit before the
 * user touches them, for the unit in use. Only a handle the user pulled
 * inward says something about what they want:
 *   max lowered only  → 'lower'  (the less of it the better)
 *   min raised only   → 'higher' (the more of it the better)
 *   both              → 'target' (aim for the middle of the window)
 * A window at its default, or wider than it (the sliders stretch to fit a
 * user meal), states no preference and is left out.
 *
 * Returns [{ nutrient, mode, min, max }] in NUTRIENT_FIELDS order; empty when
 * nothing was moved or when either argument is missing.
 */
export function scoredNutrients(thresholds, defaults) {
  const out = [];
  if (!thresholds || !defaults) return out;
  for (const nutrient of NUTRIENT_FIELDS) {
    const t = thresholds[nutrient];
    const d = defaults[nutrient];
    if (!isWindow(t) || !isWindow(d)) continue;
    const maxLowered = t.max < d.max - MOVED_TOLERANCE;
    const minRaised = t.min > d.min + MOVED_TOLERANCE;
    if (!maxLowered && !minRaised) continue;
    const mode = maxLowered && minRaised ? 'target' : (maxLowered ? 'lower' : 'higher');
    out.push({ nutrient, mode, min: t.min, max: t.max });
  }
  return out;
}

/* Distance of one value from what its slider asks for, in window widths:
 * 0 is ideal, 1 is the far edge of the window. Measured against the window
 * rather than the dataset range so that one outlier in the data (table salt
 * for sodium, dried herbs for iron) cannot flatten every other item's
 * distance to nearly the same number. */
function slotDistance(value, slot) {
  const width = Math.max(MIN_WIDTH, slot.max - slot.min);
  if (slot.mode === 'lower') return Math.max(0, (value - slot.min) / width);
  if (slot.mode === 'higher') return Math.max(0, (slot.max - value) / width);
  return Math.abs(value - (slot.min + slot.max) / 2) / (width / 2);
}

function fitDistance(item, slots, scale) {
  if (slots.length === 0) return 0;
  let sumSq = 0;
  for (const slot of slots) {
    const d = slotDistance((item[slot.nutrient] || 0) * scale, slot);
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / slots.length);
}

/**
 * How far an item is from what the thresholds ask for; 0 is a perfect fit.
 *
 * With `options.defaults` (see scoredNutrients) only the sliders the user
 * moved count, each measured within its own window, and the result is the
 * root mean square over those nutrients: 0 when nothing was moved.
 *
 * Without it, the older reading applies: every nutrient in `thresholds`
 * counts, the target is the midpoint of its window, and distances are
 * normalised by the dataset range in `ranges`.
 */
export function distanceFromTargets(ingredient, thresholds, ranges, scale = 1, options = null) {
  const defaults = options && options.defaults;
  if (defaults) return fitDistance(ingredient, scoredNutrients(thresholds, defaults), scale);

  let sumSq = 0;
  let count = 0;
  for (const nutrient of NUTRIENT_FIELDS) {
    const t = thresholds && thresholds[nutrient];
    const r = ranges && ranges[nutrient];
    if (!t || !r) continue;
    const target = (t.min + t.max) / 2;
    const datasetWidth = Math.max(MIN_WIDTH, r.max - r.min);
    const v = (ingredient[nutrient] || 0) * scale;
    const d = (v - target) / datasetWidth;
    sumSq += d * d;
    count++;
  }
  return count > 0 ? Math.sqrt(sumSq / count) : 0;
}

/**
 * Map every item to a score in [0, 1]: 0 for the best fit among the items in
 * view, 1 for the worst. The 3D scene and the table both colour from this.
 *
 * `visiblePredicate(item) => bool` limits the items that set the two ends of
 * the scale to those the user can see. Hidden items still get a score, but
 * clamped, so a filter that hides the worst items does not squeeze every
 * visible one into the green end.
 *
 * `options.defaults` selects the scoring described at distanceFromTargets.
 * With it, and no slider moved, every score is 0: there is nothing to rank
 * by, and callers should show a neutral colour rather than a gradient.
 */
export function computeScores(ingredients, thresholds, ranges, getScale = null, visiblePredicate = null, options = null) {
  const defaults = options && options.defaults;
  const slots = defaults ? scoredNutrients(thresholds, defaults) : null;
  const distances = ingredients.map(f => {
    const scale = getScale ? (getScale(f) || 1) : 1;
    return slots ? fitDistance(f, slots, scale) : distanceFromTargets(f, thresholds, ranges, scale);
  });
  let minD = Infinity, maxD = -Infinity;
  if (typeof visiblePredicate === 'function') {
    for (let i = 0; i < ingredients.length; i++) {
      if (!visiblePredicate(ingredients[i])) continue;
      const d = distances[i];
      if (d < minD) minD = d;
      if (d > maxD) maxD = d;
    }
  }
  // The predicate matched nothing (or was not supplied): span the whole
  // dataset so there is still a usable gradient.
  if (!Number.isFinite(minD) || !Number.isFinite(maxD)) {
    minD = Infinity; maxD = -Infinity;
    for (const d of distances) { if (d < minD) minD = d; if (d > maxD) maxD = d; }
  }
  const spread = Math.max(MIN_WIDTH, maxD - minD);
  const scores = new Map();
  for (let i = 0; i < ingredients.length; i++) {
    const t = (distances[i] - minD) / spread;
    // Hidden items can lie outside the visible span; an unclamped 1.3 would
    // render past the red end of the gradient.
    scores.set(ingredients[i].id, t < 0 ? 0 : t > 1 ? 1 : t);
  }
  return scores;
}

/** Default thresholds = dataset envelope for every nutrient (no filter). */
export function defaultThresholds(ranges) {
  const t = {};
  for (const nutrient of NUTRIENT_FIELDS) {
    t[nutrient] = { min: ranges[nutrient].min, max: ranges[nutrient].max };
  }
  return t;
}

/* One nutrient's window equals another, give or take float noise. */
function sameWindow(t, d) {
  return Math.abs(t.min - d.min) <= MOVED_TOLERANCE && Math.abs(t.max - d.max) <= MOVED_TOLERANCE;
}

/** True iff the thresholds match the dataset envelope on every nutrient. */
export function isThresholdsBaseline(thresholds, ranges) {
  if (!thresholds) return true;
  for (const nutrient of NUTRIENT_FIELDS) {
    const t = thresholds[nutrient];
    if (!t) continue;
    if (!sameWindow(t, ranges[nutrient])) return false;
  }
  return true;
}

/* True iff the thresholds match the boot-initial defaults (defaultsMap is
 * { nutrient: { min, max } }). The defaults are round numbers wider than the
 * data (calories 0–1000 against a dataset maximum of 902), so comparing with
 * the dataset envelope instead would report an untouched setup as filtered. */
export function isThresholdsAtDefaults(thresholds, defaultsMap) {
  if (!thresholds || !defaultsMap) return true;
  for (const nutrient of NUTRIENT_FIELDS) {
    const t = thresholds[nutrient];
    const d = defaultsMap[nutrient];
    if (!t || !d) continue;
    if (!sameWindow(t, d)) return false;
  }
  return true;
}

// --- The table's Score column -------------------------------------------

export const COMPOSITE_WEIGHT_MAX = 2;

/* Net carbs is carbs minus fiber, so counting both by default would weigh
 * carbohydrate twice. */
export function defaultCompositeWeight(nutrient) {
  return nutrient === 'net_carbs' ? 0 : 1;
}

/**
 * The weight of one nutrient in the Score column, read from the saved
 * `weights` map. A nutrient the map does not hold (a nutrient added after the
 * weights were saved) or holds as something that is not a number gets its
 * default; values are kept inside the range the weight slider can show.
 * The Columns menu and the calculation both go through here, which is what
 * keeps the slider and the number it produces in agreement.
 */
export function compositeWeight(weights, nutrient) {
  const w = weights ? weights[nutrient] : undefined;
  if (typeof w !== 'number' || !Number.isFinite(w)) return defaultCompositeWeight(nutrient);
  return Math.min(COMPOSITE_WEIGHT_MAX, Math.max(0, w));
}

function isDirection(value) {
  return value === 'min' || value === 'max';
}

/**
 * Each nutrient's "Best when" setting: 'min' (low is best) or 'max'.
 *
 * A nutrient that is on an axis keeps its live setting on that axis; the
 * axis picker copies it into `nutrientPrefs` only when the nutrient is
 * swapped off the axis. So the axis wins, then the saved preference, then
 * the built-in default.
 */
export function nutrientDirections({ axes = null, nutrientPrefs = null } = {}) {
  const out = {};
  for (const nutrient of NUTRIENT_FIELDS) {
    const pref = nutrientPrefs ? nutrientPrefs[nutrient] : null;
    out[nutrient] = pref && isDirection(pref.direction)
      ? pref.direction
      : NUTRIENT_DEFAULTS[nutrient].direction;
  }
  for (const axis of Array.isArray(axes) ? axes : []) {
    if (axis && NUTRIENT_FIELDS.includes(axis.nutrient) && isDirection(axis.direction)) {
      out[axis.nutrient] = axis.direction;
    }
  }
  return out;
}

/**
 * { nutrient: { min, max } } over `items`, each value multiplied by
 * getScale(item). This is what the Score column normalises against: the
 * spread of the values as displayed (per 100 g or per serving) among the
 * items at the current level, so a weight of 1 means "this nutrient's full
 * spread in this list" whatever the unit or level.
 */
export function valueEnvelope(items, getScale = null) {
  const envelope = {};
  for (const nutrient of NUTRIENT_FIELDS) envelope[nutrient] = { min: Infinity, max: -Infinity };
  for (const item of items || []) {
    const scale = getScale ? (getScale(item) || 1) : 1;
    for (const nutrient of NUTRIENT_FIELDS) {
      const v = (+item[nutrient] || 0) * scale;
      if (!Number.isFinite(v)) continue;
      const e = envelope[nutrient];
      if (v < e.min) e.min = v;
      if (v > e.max) e.max = v;
    }
  }
  for (const nutrient of NUTRIENT_FIELDS) {
    const e = envelope[nutrient];
    if (!Number.isFinite(e.min) || !Number.isFinite(e.max)) envelope[nutrient] = { min: 0, max: 1 };
    else if (e.max === e.min) e.max = e.min + 1;
  }
  return envelope;
}

/**
 * Build the Score-column function for one render: (item, scale = 1) => raw
 * score, higher is better. Each nutrient with a non-zero weight contributes
 * weight × its position in the envelope (0..1), flipped when low is best.
 * The table rescales the raw scores of the rows it shows to 0–100.
 */
export function compositeScorer({ weights = null, directions = null, envelope = null } = {}) {
  const terms = [];
  for (const nutrient of NUTRIENT_FIELDS) {
    const weight = compositeWeight(weights, nutrient);
    const range = envelope ? envelope[nutrient] : null;
    if (!weight || !range) continue;
    const direction = directions && isDirection(directions[nutrient])
      ? directions[nutrient]
      : NUTRIENT_DEFAULTS[nutrient].direction;
    terms.push({
      nutrient,
      weight,
      min: range.min,
      span: Math.max(MIN_WIDTH, range.max - range.min),
      highIsBest: direction === 'max',
    });
  }
  return (item, scale = 1) => {
    let total = 0;
    for (const term of terms) {
      const position = ((+item[term.nutrient] || 0) * scale - term.min) / term.span;
      total += term.weight * (term.highIsBest ? position : 1 - position);
    }
    return total;
  };
}

/** One item's raw Score; see compositeScorer. `options.scale` defaults to 1. */
export function compositeScore(item, options = {}) {
  return compositeScorer(options)(item, options.scale == null ? 1 : options.scale);
}
