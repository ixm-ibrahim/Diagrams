/* Filter rules, as pure functions.
 *
 * main.js owns the pipeline (which filters are on, which dataset is plotted,
 * the lookups); the decisions themselves live here so they can be tested
 * without the app: does this item's tag list pass, does this meal pass the
 * ingredient tree, is this value inside the sliders the user moved.
 *
 * Ingredient filter shape: { excludedIds: string[] }. An ingredient is
 * "checked" iff its id is NOT in excludedIds; an empty list means no filter.
 */

/** The set of checked ingredient ids. */
export function computeActiveSet(ingredients, ingredientFilter) {
  const excluded = new Set(ingredientFilter?.excludedIds || []);
  const active = new Set();
  for (const f of ingredients) {
    if (!excluded.has(f.id)) active.add(f.id);
  }
  return active;
}

/** True when nothing is unchecked, so callers can skip the work. */
export function isFilterEmpty(ingredientFilter) {
  return !ingredientFilter
      || !Array.isArray(ingredientFilter.excludedIds)
      || ingredientFilter.excludedIds.length === 0;
}

/**
 * Add the given ids to the excluded set (no-op for ids already excluded).
 * Returns a new filter object so subscribers see a fresh reference.
 */
export function excludeIds(ingredientFilter, ids) {
  const excluded = new Set(ingredientFilter?.excludedIds || []);
  for (const id of ids) excluded.add(id);
  return { ...(ingredientFilter || {}), excludedIds: [...excluded] };
}

/** Remove the given ids from the excluded set (no-op for ids not present). */
export function includeIds(ingredientFilter, ids) {
  const removeSet = new Set(ids);
  const next = (ingredientFilter?.excludedIds || []).filter(id => !removeSet.has(id));
  return { ...(ingredientFilter || {}), excludedIds: next };
}

/* What the ingredient tree means at Meals level.
 *
 * Unchecking a handful of foods says "not these": hide the meals that list
 * one. Unchecking most of the tree says "this is what I have": show the meals
 * that use the checked foods. The tree cannot tell the two apart except by
 * how much of it is unchecked, so half is the dividing line. */
export function ingredientFilterIntent(uncheckedCount, totalCount) {
  return uncheckedCount * 2 < totalCount ? 'avoid' : 'have';
}

/**
 * Does a meal pass the ingredient filter?
 *   listedIds — the ingredients the meal lists (mealIngredientIds)
 *   intent    — ingredientFilterIntent(...)
 *   unchecked — Set of unchecked ids      (used when intent is 'avoid')
 *   checked   — Set of checked ids        (used when intent is 'have')
 *   match     — 'any': uses at least one checked food; 'all': uses every one
 *   scope     — 'all': uses nothing but checked foods
 * A meal that lists no ingredients cannot be judged and passes.
 */
export function mealPassesIngredientFilter(listedIds, {
  intent = 'have', unchecked = null, checked = null, match = 'any', scope = 'any',
} = {}) {
  if (!Array.isArray(listedIds) || listedIds.length === 0) return true;
  if (intent === 'avoid') {
    return !(unchecked && listedIds.some(id => unchecked.has(id)));
  }
  if (!checked) return true;
  /* Nothing checked means nothing on hand. Left to the tests below, "uses
   * every checked food" would hold for every meal while "uses at least one"
   * held for none, and the two switches would disagree about an empty list. */
  if (checked.size === 0) return false;
  let pass;
  if (match === 'all') {
    // Every checked food must be in the meal: impossible once the selection
    // outnumbers the meal's short list.
    pass = checked.size <= listedIds.length;
    if (pass) {
      for (const id of checked) {
        if (!listedIds.includes(id)) { pass = false; break; }
      }
    }
  } else {
    pass = listedIds.some(id => checked.has(id));
  }
  if (pass && scope === 'all') pass = listedIds.every(id => checked.has(id));
  return pass;
}

/**
 * Why a meal fails the category filter, or null when it passes.
 *   categories — the category names the meal is made of (mealCategoryNames)
 *   filter     — { included, excluded }
 * Returns 'excluded' when the meal lists a category marked "−" (one is
 * enough: "no Bread & rolls" means no meal with bread in it), 'unmatched'
 * when it fails the "+" list under the given match / scope switches.
 */
export function mealCategoryFilterFailure(categories, filter, { match = 'any', scope = 'any' } = {}) {
  const listed = Array.isArray(categories) ? categories : [];
  const included = (filter && Array.isArray(filter.included)) ? filter.included : [];
  const excluded = (filter && Array.isArray(filter.excluded)) ? filter.excluded : [];
  if (excluded.length > 0 && listed.some(name => excluded.includes(name))) return 'excluded';
  if (included.length === 0 || listed.length === 0) return null;
  const matched = match === 'all'
    ? included.every(name => listed.includes(name))
    : included.some(name => listed.includes(name));
  if (!matched) return 'unmatched';
  if (scope === 'all' && !listed.every(name => included.includes(name))) return 'unmatched';
  return null;
}

/**
 * Does a set of food groups (those an aggregate is made of) fail the
 * food-group filter? Any excluded group fails it; the "+" list follows the
 * match ('any' / 'all') and scope ('all' = nothing outside the list) switches.
 */
export function foodGroupsFailFilter(groups, filter, { match = 'any', scope = 'any' } = {}) {
  const included = (filter && Array.isArray(filter.included)) ? filter.included : [];
  const excluded = (filter && Array.isArray(filter.excluded)) ? filter.excluded : [];
  for (const group of excluded) if (groups.has(group)) return true;
  if (included.length === 0) return false;
  const matched = match === 'all'
    ? included.every(group => groups.has(group))
    : included.some(group => groups.has(group));
  if (!matched) return true;
  if (scope === 'all') {
    for (const group of groups) if (!included.includes(group)) return true;
  }
  return false;
}

/**
 * Does a meal pass the Diet & cuisine filter?
 *   mealDiets   — the diets the meal qualifies for
 *   mealCuisine — its one cuisine ('' when it claims none)
 *   selection   — { diets, cuisines }: the ticked keys
 *   match — 'all' (AND): every ticked diet, and one of the ticked cuisines;
 *           'any' (OR):  at least one ticked diet, or one of the ticked cuisines
 *   scope — 'all': nothing outside the selection, per side that has one
 *           (ticking only a diet must not forbid every cuisine)
 * A meal has one cuisine, so ticked cuisines are always alternatives: under
 * AND two of them would otherwise match nothing. AND joins the diets with
 * each other and with the cuisine group. Nothing ticked passes everything.
 */
export function dietCuisinePasses(mealDiets, mealCuisine, { diets = [], cuisines = [] } = {},
  { match = 'all', scope = 'any' } = {}) {
  const has = Array.isArray(mealDiets) ? mealDiets : [];
  const cuisine = typeof mealCuisine === 'string' ? mealCuisine : '';
  if (diets.length === 0 && cuisines.length === 0) return true;
  const cuisineMatches = cuisines.includes(cuisine);
  let pass = match === 'all'
    ? diets.every(d => has.includes(d)) && (cuisines.length === 0 || cuisineMatches)
    : diets.some(d => has.includes(d)) || cuisineMatches;
  if (pass && scope === 'all') {
    if (diets.length > 0 && !has.every(d => diets.includes(d))) pass = false;
    // A meal that claims no cuisine has no extra to object to.
    if (cuisines.length > 0 && cuisine && !cuisineMatches) pass = false;
  }
  return pass;
}

/* ---- Tag filter -----------------------------------------------------------
 * Shape: a string[] of selected tags; empty (or not an array) = no filter. */

export function isTagFilterEmpty(tagFilter) {
  return !Array.isArray(tagFilter) || tagFilter.length === 0;
}

/**
 * Does an item with these tags pass the tag filter?
 *   match — 'any': carries at least one selected tag; 'all': carries every one
 *   scope — 'all': carries nothing but selected tags (and at least one)
 * The same test serves ingredients (their own tags), categories and meals
 * (their effective tags); only where the tag list comes from differs.
 */
export function tagsPassFilter(itemTags, tagFilter, { match = 'any', scope = 'any' } = {}) {
  if (isTagFilterEmpty(tagFilter)) return true;
  const tags = Array.isArray(itemTags) ? itemTags : [];
  const matched = match === 'all'
    ? tagFilter.every(tag => tags.includes(tag))
    : tagFilter.some(tag => tags.includes(tag));
  if (!matched) return false;
  if (scope === 'all') return tags.length > 0 && tags.every(tag => tagFilter.includes(tag));
  return true;
}

/* ---- Nutrient thresholds --------------------------------------------------
 * Shape: { nutrient: { min, max } }, in the active unit. */

/* How far inside its default a handle has to sit to count as moved. The same
 * tolerance as scoredNutrients in core/scoring.js, so the filter, the chips
 * and Score mode agree on which sliders are in play. */
const MOVED_EPS = 1e-6;
/* Per-serving values are products (per-100 g value × grams / 100) and carry
 * float noise: olive oil's fat per 14 g serving is 14.000000000000002. Without
 * a tolerance "fat ≤ 14 g" hid a food the table prints as 14 g. */
const VALUE_EPS = 1e-9;

/**
 * The limits the user has set: for each nutrient, the side or sides of its
 * threshold that were pulled inside the default window, or null when no
 * handle was.
 *
 * A handle resting at its default is not a limit, whatever range the slider
 * spans, and neither is one that lies beyond it: the track stretches to hold
 * a large meal of the user's own and a handle at its end follows it out, so
 * "wider than the default" is what an untouched slider looks like after that.
 * A side that is not a limit comes back as -Infinity or Infinity, which
 * leaves the moved handle as the only one that can hide anything.
 *
 * A nutrient with no known default is taken as written.
 */
export function movedThresholds(thresholds, defaults, nutrients) {
  if (!thresholds) return null;
  const out = {};
  let any = false;
  for (const nutrient of nutrients || Object.keys(thresholds)) {
    const t = thresholds[nutrient];
    if (!t) continue;
    const d = defaults && defaults[nutrient];
    if (!d) {
      out[nutrient] = t;
      any = true;
      continue;
    }
    const minRaised = t.min > d.min + MOVED_EPS;
    const maxLowered = t.max < d.max - MOVED_EPS;
    if (!minRaised && !maxLowered) continue;
    out[nutrient] = { min: minRaised ? t.min : -Infinity, max: maxLowered ? t.max : Infinity };
    any = true;
  }
  return any ? out : null;
}

/**
 * Thresholds that were saved, linked or imported, read against the slider
 * defaults in force now.
 *
 * A threshold is stored as the two numbers its handles stood at, so a slider
 * nobody touched is stored at its default of the day. A default can move
 * since: it is the fixed preset widened to the largest value in the data, and
 * a data update that adds a food beyond the preset widens it. Taken as
 * written, the old default would then sit inside the new one and read as a
 * limit nobody set (iron 0–100 hiding dried thyme at 124 mg).
 *
 * So a side at or beyond its preset is put back at today's default: a
 * default is never narrower than its preset, so such a side was either
 * resting at a default or is no limit anyway. A side further out than
 * today's default stays where it is (the track stretched for a large meal
 * of the user's own). `previousRests` names, per nutrient, other values a
 * slider was left at by default in an earlier version ({ min?, max? }); a
 * side equal to one of those is treated the same way. Nutrients without a
 * preset, and malformed entries, are returned as they were.
 *
 *   saved    — { nutrient: { min, max } }
 *   defaults — { nutrient: { min, max } } where each slider rests now
 *   presets  — { nutrient: { min, max } } the fixed window for this unit
 */
export function rebaseUntouchedThresholds(saved, defaults, presets, previousRests = null) {
  if (!saved || typeof saved !== 'object') return saved;
  const out = { ...saved };
  for (const nutrient of Object.keys(saved)) {
    const t = saved[nutrient];
    const d = defaults && defaults[nutrient];
    const p = presets && presets[nutrient];
    if (!t || !d || !p || !Number.isFinite(t.min) || !Number.isFinite(t.max)) continue;
    const earlier = (previousRests && previousRests[nutrient]) || {};
    const restsAt = (value, rest) => Number.isFinite(rest) && Math.abs(value - rest) <= MOVED_EPS;
    const minUntouched = t.min <= p.min + MOVED_EPS || restsAt(t.min, earlier.min);
    const maxUntouched = t.max >= p.max - MOVED_EPS || restsAt(t.max, earlier.max);
    if (!minUntouched && !maxUntouched) continue;
    out[nutrient] = {
      min: minUntouched ? Math.min(t.min, d.min) : t.min,
      max: maxUntouched ? Math.max(t.max, d.max) : t.max,
    };
  }
  return out;
}

/**
 * Is any of the item's values outside the limits the user set? `slots` is
 * what movedThresholds returned; `scale` turns per-100 g values into the
 * active unit (serving grams / 100, or 1).
 */
export function outsideThresholds(item, slots, scale = 1) {
  if (!slots) return false;
  for (const nutrient of Object.keys(slots)) {
    const t = slots[nutrient];
    if (!t) continue;
    const v = (item[nutrient] || 0) * scale;
    if (!Number.isFinite(v)) continue;
    if (v < t.min - VALUE_EPS || v > t.max + VALUE_EPS) return true;
  }
  return false;
}
