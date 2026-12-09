/* Optional nutrients (potassium, magnesium): known for part of the dataset.
 *
 * The values live in a sidecar table (src/data/micronutrients.json), one row
 * per ingredient id, per 100 g. They are copied onto the ingredient records
 * at boot and summed wherever a total is useful. Because only some foods have
 * a value, every total travels with its coverage — how many of the foods it
 * was summed from actually had data — so a low figure can be told apart from
 * a figure with holes in it.
 */

import { OPTIONAL_NUTRIENT_FIELDS } from '../data/schema.js';

function usable(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * Copy the optional nutrients from the sidecar table onto the ingredient
 * records (mutates them). An ingredient with no row, or a row without a usable
 * number, keeps the field undefined: "no data" must stay distinguishable from
 * zero.
 *
 * Returns { matched, unmatched } — how many ingredients received at least one
 * value, and the table ids that name no ingredient (a renamed or removed id).
 * Keys starting with "_" are treated as annotations, not ids.
 */
export function attachMicronutrients(ingredients, table) {
  const summary = { matched: 0, unmatched: [] };
  if (!table || typeof table !== 'object' || Array.isArray(table)) return summary;
  const seen = new Set();
  for (const ingredient of Array.isArray(ingredients) ? ingredients : []) {
    if (!ingredient || ingredient.id == null) continue;
    seen.add(String(ingredient.id));
    const row = table[ingredient.id];
    if (!row || typeof row !== 'object') continue;
    let any = false;
    for (const field of OPTIONAL_NUTRIENT_FIELDS) {
      if (usable(row[field])) {
        ingredient[field] = row[field];
        any = true;
      }
    }
    if (any) summary.matched += 1;
  }
  for (const id of Object.keys(table)) {
    if (!id.startsWith('_') && !seen.has(id)) summary.unmatched.push(id);
  }
  return summary;
}

/** A zeroed result in the shape micronutrientTotals returns. */
export function emptyMicronutrientTotals() {
  const out = {};
  for (const field of OPTIONAL_NUTRIENT_FIELDS) out[field] = { mg: 0, known: 0, total: 0 };
  return out;
}

/**
 * Totals for a list of { ingredient, grams }.
 * Returns { potassium: { mg, known, total }, magnesium: { mg, known, total } }:
 * `mg` is summed over the parts that have a value, and `known` of `total`
 * parts had one. Parts without an ingredient or without a positive weight are
 * not counted at all, matching how a meal's other nutrients are aggregated.
 */
export function micronutrientTotals(parts) {
  const out = emptyMicronutrientTotals();
  for (const part of Array.isArray(parts) ? parts : []) {
    if (!part || !part.ingredient) continue;
    const grams = Number(part.grams);
    if (!(Number.isFinite(grams) && grams > 0)) continue;
    for (const field of OPTIONAL_NUTRIENT_FIELDS) {
      out[field].total += 1;
      const value = part.ingredient[field];
      if (usable(value)) {
        out[field].known += 1;
        out[field].mg += value * grams / 100;
      }
    }
  }
  return out;
}

/**
 * The same totals for `factor` times the amount (one serving of a recipe that
 * makes four: factor 1/4). Coverage counts foods, so it does not scale.
 */
export function scaleMicronutrientTotals(totals, factor) {
  const out = emptyMicronutrientTotals();
  const k = Number(factor);
  const scale = Number.isFinite(k) && k >= 0 ? k : 0;
  for (const field of OPTIONAL_NUTRIENT_FIELDS) {
    const src = totals && totals[field];
    if (!src) continue;
    out[field] = {
      mg: (Number(src.mg) || 0) * scale,
      known: Number(src.known) || 0,
      total: Number(src.total) || 0,
    };
  }
  return out;
}

/** Sum several totals (a day made of meals and single foods); coverage adds up. */
export function addMicronutrientTotals(...list) {
  const out = emptyMicronutrientTotals();
  for (const totals of list) {
    if (!totals) continue;
    for (const field of OPTIONAL_NUTRIENT_FIELDS) {
      const src = totals[field];
      if (!src) continue;
      out[field].mg += Number(src.mg) || 0;
      out[field].known += Number(src.known) || 0;
      out[field].total += Number(src.total) || 0;
    }
  }
  return out;
}
