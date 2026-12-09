/* Day plan arithmetic (pure): what the foods and meals listed for today add
 * up to, and how that compares with the day's targets.
 *
 * state.dayPlan is { entries: [{ id, refType: 'ingredient' | 'meal', refId,
 * servings }] }. An entry never stores numbers of its own: it points at an
 * ingredient or a meal and says how many servings of it were eaten, so a
 * corrected ingredient or an edited meal changes the day's total with it.
 * One serving is the item's own serving_grams (for a meal, the weight of one
 * portion of the recipe).
 *
 * The functions that take `state` only need get(key) and set(patch), so they
 * work with the app's observable and with a plain stand-in in tests.
 */

import { OPTIONAL_NUTRIENT_FIELDS } from '../data/schema.js';
import {
  netCarbsPerServing, perServing, servingScale, resolveKetoSettings, estimateListsHighCarbCategory,
} from './keto.js';
import {
  emptyMicronutrientTotals, micronutrientTotals,
  scaleMicronutrientTotals, addMicronutrientTotals,
} from './micronutrients.js';

/** Nutrients summed for the day, besides the optional ones. */
export const DAY_NUTRIENTS = ['calories', 'net_carbs', 'carbs', 'protein', 'fat', 'fiber', 'sodium'];

/** Keys of state.dayTargets, in display order. */
export const DAY_TARGET_KEYS = ['net_carbs', 'protein', 'calories', 'fiber', 'sodium', 'potassium', 'magnesium'];

export const DAY_REF_TYPES = ['ingredient', 'meal'];

export const DAY_SERVINGS_STEP = 0.25;
export const DAY_SERVINGS_MIN = 0.01;
export const DAY_SERVINGS_MAX = 99;

/* Ceiling for each target, so a typo (or an imported blob) cannot produce a
 * budget that makes every bar read as empty. */
const TARGET_MAX = {
  net_carbs: 1000, protein: 1000, calories: 20000, fiber: 500,
  sodium: 100000, potassium: 100000, magnesium: 10000,
};

/** A usable servings count: a number in range, two decimals at most; anything else becomes `fallback`. */
export function normalizeServings(value, fallback = 1) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  const rounded = Math.round(n * 100) / 100;
  return Math.min(DAY_SERVINGS_MAX, Math.max(DAY_SERVINGS_MIN, rounded));
}

/**
 * The next value up or down on the quarter-serving grid. A value typed
 * between two grid points moves to the nearest grid point in that direction
 * rather than keeping its offset. Stepping down stops at one step, and never
 * raises a smaller amount that was typed in.
 */
export function stepServings(current, direction) {
  const value = normalizeServings(current);
  const cells = value / DAY_SERVINGS_STEP;
  const eps = 1e-9;
  if (direction > 0) {
    return normalizeServings((Math.floor(cells + eps) + 1) * DAY_SERVINGS_STEP);
  }
  const down = Math.max(DAY_SERVINGS_STEP, (Math.ceil(cells - eps) - 1) * DAY_SERVINGS_STEP);
  return normalizeServings(Math.min(value, down));
}

/**
 * The plan's entries in a shape the rest of the code can trust: objects only,
 * string ids that differ from one another, servings a finite number in
 * range. Stored state can come from an older version or an imported file, so
 * nothing downstream reads state.dayPlan directly. An entry saved without an
 * id, or with one another entry already has, gets one from its position:
 * entries are changed and removed by id, so two that shared one would be
 * changed and removed together.
 */
export function dayEntries(dayPlan) {
  const raw = dayPlan && Array.isArray(dayPlan.entries) ? dayPlan.entries : [];
  const out = [];
  const taken = new Set();
  raw.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    let id = entry.id != null && entry.id !== '' ? String(entry.id) : `entry-${index}`;
    while (taken.has(id)) id = `${id}-${index}`;
    taken.add(id);
    out.push({
      ...entry,
      id,
      refType: String(entry.refType == null ? '' : entry.refType),
      refId: String(entry.refId == null ? '' : entry.refId),
      servings: normalizeServings(entry.servings),
    });
  });
  return out;
}

function zeroAmounts() {
  const out = {};
  for (const nutrient of DAY_NUTRIENTS) out[nutrient] = 0;
  return out;
}

/* Optional nutrients of one resolved entry. A meal aggregate built from real
 * ingredients carries `micronutrients` for one serving; a meal without it is
 * an estimate from category averages and counts as one food with no data. */
function entryMicronutrients(entry, item, grams) {
  if (item.micronutrients && typeof item.micronutrients === 'object') {
    return scaleMicronutrientTotals(item.micronutrients, entry.servings);
  }
  if (entry.refType === 'meal') {
    const out = emptyMicronutrientTotals();
    for (const field of OPTIONAL_NUTRIENT_FIELDS) out[field].total = 1;
    return out;
  }
  return micronutrientTotals([{ ingredient: item, grams }]);
}

/**
 * Totals for state.dayPlan.
 *
 *   resolve(entry) → the ingredient record or meal aggregate the entry points
 *   at (per-100 g nutrients plus serving_grams), or null when it is gone.
 *
 * Returns
 *   entries        every entry, in order, as { id, refType, refId, servings,
 *                  item, missing, grams, amounts: { nutrient: amount },
 *                  micronutrients, carbsUncertain }. A missing entry has item
 *                  null and zeros. carbsUncertain marks a meal whose carbs
 *                  are an estimate that lists a high-carb category: sugar
 *                  and flour enter such an estimate at a teaspoon and 30 g,
 *                  so its net carbs can be far below the dish's.
 *   totals         { calories, net_carbs, carbs, protein, fat, fiber, sodium,
 *                  potassium, magnesium } — the last two are mg from the foods
 *                  that have data (see micronutrients for how many did).
 *   micronutrients { potassium: { mg, known, total }, magnesium: { … } }
 *   grams          total weight of the resolved entries
 *   missing        how many entries could not be resolved
 *   uncertain      how many entries have carbsUncertain set
 */
export function dayTotals(dayPlan, resolve) {
  const totals = zeroAmounts();
  let micronutrients = emptyMicronutrientTotals();
  let grams = 0;
  let missing = 0;
  let uncertain = 0;

  const entries = dayEntries(dayPlan).map((entry) => {
    let item = null;
    if (DAY_REF_TYPES.includes(entry.refType) && entry.refId !== '' && typeof resolve === 'function') {
      // A resolver that throws on a stale id must not take the whole day down.
      try { item = resolve(entry) || null; } catch { item = null; }
    }
    if (!item || typeof item !== 'object') {
      missing += 1;
      return {
        ...entry, item: null, missing: true, grams: 0,
        amounts: zeroAmounts(), micronutrients: emptyMicronutrientTotals(), carbsUncertain: false,
      };
    }

    const entryGrams = servingScale(item) * 100 * entry.servings;
    const amounts = {};
    for (const nutrient of DAY_NUTRIENTS) {
      const oneServing = nutrient === 'net_carbs' ? netCarbsPerServing(item) : perServing(item, nutrient);
      amounts[nutrient] = oneServing * entry.servings;
      totals[nutrient] += amounts[nutrient];
    }
    const entryMicros = entryMicronutrients(entry, item, entryGrams);
    micronutrients = addMicronutrientTotals(micronutrients, entryMicros);
    grams += entryGrams;
    const carbsUncertain = entry.refType === 'meal' && estimateListsHighCarbCategory(item);
    if (carbsUncertain) uncertain += 1;
    return {
      ...entry, item, missing: false, grams: entryGrams, amounts, micronutrients: entryMicros, carbsUncertain,
    };
  });

  for (const field of OPTIONAL_NUTRIENT_FIELDS) totals[field] = micronutrients[field].mg;
  return { entries, totals, micronutrients, grams, missing, uncertain };
}

/* Keep whatever else the plan object carries (a later version may add
 * fields) and replace only the entries. */
function writeEntries(state, entries) {
  const plan = state.get('dayPlan');
  const base = plan && typeof plan === 'object' && !Array.isArray(plan) ? plan : {};
  state.set({ dayPlan: { ...base, entries } });
}

function newEntryId() {
  return `day-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

/**
 * Add `servings` of an ingredient or a meal to today. Adding something that
 * is already listed raises its servings instead of creating a second row,
 * so "Add to today" pressed twice reads as two servings.
 * Returns the entry as stored, or null when the arguments are unusable.
 */
export function addToDay(state, refType, refId, servings = 1) {
  if (!state || !DAY_REF_TYPES.includes(refType) || refId == null || refId === '') return null;
  const id = String(refId);
  const amount = normalizeServings(servings);
  const entries = dayEntries(state.get('dayPlan'));
  const existing = entries.find(entry => entry.refType === refType && entry.refId === id);
  let stored;
  let next;
  if (existing) {
    stored = { ...existing, servings: normalizeServings(existing.servings + amount) };
    next = entries.map(entry => (entry === existing ? stored : entry));
  } else {
    stored = { id: newEntryId(), refType, refId: id, servings: amount };
    next = [...entries, stored];
  }
  writeEntries(state, next);
  return stored;
}

/** Set one entry's servings. Returns true when the entry exists. */
export function setDayServings(state, entryId, servings) {
  const entries = dayEntries(state.get('dayPlan'));
  const target = entries.find(entry => entry.id === String(entryId));
  if (!target) return false;
  const value = normalizeServings(servings, target.servings);
  writeEntries(state, entries.map(entry => (entry === target ? { ...entry, servings: value } : entry)));
  return true;
}

/** Remove one entry. Returns true when something was removed. */
export function removeFromDay(state, entryId) {
  const entries = dayEntries(state.get('dayPlan'));
  const next = entries.filter(entry => entry.id !== String(entryId));
  if (next.length === entries.length) return false;
  writeEntries(state, next);
  return true;
}

export function clearDay(state) {
  writeEntries(state, []);
}

function cleanTarget(key, value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.min(TARGET_MAX[key] || Infinity, Math.round(n * 10) / 10);
  return rounded > 0 ? rounded : null;
}

/**
 * The targets the user set for the day: every key of DAY_TARGET_KEYS, each a
 * positive number or null (not set). Reads state.dayTargets defensively.
 */
export function ownDayTargets(dayTargets) {
  const out = {};
  for (const key of DAY_TARGET_KEYS) out[key] = cleanTarget(key, dayTargets && dayTargets[key]);
  return out;
}

/**
 * The targets in force: the user's own, except that net carbs always has
 * one — the daily limit in the keto settings when the day has none of its
 * own.
 */
export function resolveDayTargets(dayTargets, ketoSettings) {
  const out = ownDayTargets(dayTargets);
  if (out.net_carbs == null) out.net_carbs = resolveKetoSettings(ketoSettings).dailyNetCarbs;
  return out;
}

/**
 * Store one target (null, '' or a non-positive number clears it). When no
 * target is left the key goes back to null, so the keto daily limit applies
 * again and a later change to that setting is followed.
 * Returns the stored value.
 */
export function setDayTarget(state, key, value) {
  if (!DAY_TARGET_KEYS.includes(key)) return null;
  const next = ownDayTargets(state.get('dayTargets'));
  next[key] = cleanTarget(key, value);
  const any = DAY_TARGET_KEYS.some(k => next[k] != null);
  state.set({ dayTargets: any ? next : null });
  return next[key];
}

/**
 * Where a total stands against its target: { total, target, left, over,
 * fraction }. `left` and `over` are never both positive. Null without a
 * usable target.
 */
export function budgetStatus(total, target) {
  const t = Number(target);
  if (!Number.isFinite(t) || t <= 0) return null;
  const used = Math.max(0, Number(total) || 0);
  // Sums of per-serving amounts carry float noise; a day that lands on the
  // target must not read as a hair over it.
  const eps = 1e-9;
  const over = used > t + eps ? used - t : 0;
  return { total: used, target: t, left: over > 0 ? 0 : Math.max(0, t - used), over, fraction: used / t };
}

/**
 * Whole-number percentages for an energy split ({ fat, protein, carbs }
 * shares from energySplit in keto.js) that add up to exactly 100, so the
 * three figures printed side by side never read as 99 % or 101 %.
 * Null for a null or empty split.
 */
export function splitPercents(split) {
  if (!split) return null;
  const keys = ['fat', 'protein', 'carbs'];
  const raw = keys.map(key => Math.max(0, Number(split[key]) || 0));
  const sum = raw[0] + raw[1] + raw[2];
  if (!(sum > 0)) return null;
  const scaled = raw.map(value => value * 100 / sum);
  const whole = scaled.map(value => Math.floor(value + 1e-9));
  let spare = 100 - (whole[0] + whole[1] + whole[2]);
  const byRemainder = [0, 1, 2].sort((a, b) => (scaled[b] - whole[b]) - (scaled[a] - whole[a]));
  for (let i = 0; spare > 0; i += 1, spare -= 1) whole[byRemainder[i % 3]] += 1;
  return { fat: whole[0], protein: whole[1], carbs: whole[2] };
}
