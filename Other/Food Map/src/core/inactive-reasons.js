/* Explain why an item is hidden right now.
 *
 * Returns short sentences, one per filter the item fails. An empty array
 * means nothing here hides it.
 *
 * Three reasons can be worked out from the item and the options alone:
 *   1. the ingredient filter (its checkbox is unchecked),
 *   2. dietary restrictions (its own `contains` tags),
 *   3. nutrient thresholds (a value outside a slider the user moved).
 *
 * The rest depend on things only the filter pipeline in main.js knows: which
 * view level is plotted, what a meal lists, which rule filters are on. That
 * arrives as a `context` object, either passed by the caller or supplied by
 * the provider main.js registers with setInactiveReasonContext():
 *
 *   {
 *     level:  'individual' | 'category' | 'meal',
 *     causes: string[],              // filter families hiding the item, see CAUSE_TEXT
 *     failedRules: string[],         // keys of RULE_FILTERS the item fails
 *     ketoSettings: object,          // resolved settings, for the rule wording
 *     mealRestriction: object,       // mealRestrictionStatus() of a meal
 *     excludedCategories: string[],  // categories a meal lists that the category filter excludes
 *     uncheckedIngredients: string[] // names of listed ingredients unchecked in the ingredient filter
 *   }
 *
 * The provider exists because the detail panel and the hover tooltip call
 * inactiveReasons() with a fixed set of options; registering the context once
 * keeps their banners in step with the pipeline without each caller having to
 * rebuild it.
 */

import { NUTRIENT_FIELDS, NUTRIENT_META } from '../data/schema.js';
import { DIETARY_RESTRICTIONS, containsTagText } from './restrictions.js';
import { RULE_FILTERS, resolveKetoSettings } from './keto.js';
import { movedThresholds } from './filters.js';

let contextProvider = null;

/** Register `(item) => context | null`, or pass null to remove it. */
export function setInactiveReasonContext(provider) {
  contextProvider = typeof provider === 'function' ? provider : null;
}

/* One sentence per filter family that needs no detail. Families with their
 * own wording (restrictions, thresholds, rule filters, excluded categories,
 * unchecked ingredients) are handled where they are built. */
const CAUSE_TEXT = {
  'category-filter':   'Does not match "Filter by category"',
  'food-group-filter': 'Does not match "Filter by food group"',
  'tag-filter':        'Does not match "Filter by tag"',
  'diet-cuisine':      'Does not match "Filter by diet & cuisine"',
  'legend':            'Unchecked in the Color guide',
  'members':           'Every food in this group is hidden by the active filters',
};

function resolveContext(item, context) {
  if (context !== undefined) return context;
  if (!contextProvider) return null;
  try {
    return contextProvider(item) || null;
  } catch {
    // A banner is not worth an error overlay; fall back to the basic reasons.
    return null;
  }
}

export function inactiveReasons(ingredient, {
  ingredientFilter,
  thresholds,
  thresholdMode = 'filter',
  restrictions = [],
  ranges = null,
  // Per-serving display: values are multiplied by this before the range
  // check so the message matches the numbers on screen.
  nutrientScale = 1,
  nutrientUnit = '100g',
  // Per-unit default thresholds. A nutrient still at its default is not
  // filtering, so it is not reported.
  nutrientDefaults = null,
  // Active rule-filter keys and the saved keto settings. Only consulted when
  // no context says which rules the item fails.
  ruleFilters = null,
  ketoSettings = null,
  context = undefined,
} = {}) {
  if (!ingredient) return [];
  const reasons = [];
  const ctx = resolveContext(ingredient, context);
  const causes = new Set((ctx && Array.isArray(ctx.causes)) ? ctx.causes : []);
  /* Without a context the item is taken to be an ingredient, as it always
   * was. With one, an aggregate is never matched against ingredient ids: a
   * few meals share an id with an ingredient. */
  const isIngredient = !ctx || !ctx.level || ctx.level === 'individual';

  // 1. Ingredient filter.
  if (isIngredient) {
    if (ingredientFilter && Array.isArray(ingredientFilter.excludedIds)
        && ingredientFilter.excludedIds.includes(ingredient.id)) {
      reasons.push('Hidden by the ingredient filter');
    }
  } else if (causes.has('ingredient-unchecked')) {
    const names = Array.isArray(ctx.uncheckedIngredients) ? ctx.uncheckedIngredients : [];
    reasons.push(names.length > 0
      ? `Lists an unchecked ingredient: ${names.join(', ')}`
      : 'Lists an unchecked ingredient');
  } else if (causes.has('ingredient-filter')) {
    reasons.push(ctx.level === 'meal'
      ? 'Does not use the ingredients checked in "Filter by ingredient"'
      : 'Hidden by the ingredient filter');
  }

  // 2. Dietary restrictions.
  const mealRestriction = ctx && ctx.mealRestriction;
  if (mealRestriction) {
    if (mealRestriction.hidden) {
      const details = Array.isArray(mealRestriction.reasons) ? mealRestriction.reasons : [];
      reasons.push(details.length > 0 ? `Restricted: ${details.join('; ')}` : 'Restricted');
    }
  } else if (Array.isArray(restrictions) && restrictions.length > 0) {
    const contains = new Set(ingredient.contains || []);
    const triggered = [];
    for (const key of restrictions) {
      const r = DIETARY_RESTRICTIONS.find(d => d.key === key);
      if (!r) continue;
      const matched = r.excludes.filter(t => contains.has(t));
      if (matched.length > 0) {
        triggered.push(`${r.label} (contains ${matched.map(containsTagText).join(', ')})`);
      }
    }
    if (triggered.length > 0) {
      reasons.push(`Restricted by: ${triggered.join('; ')}`);
    }
  }

  // 3. Nutrient thresholds. Filter and Score mode both hide out-of-range items.
  if ((thresholdMode === 'filter' || thresholdMode === 'score') && thresholds) {
    const outside = [];
    const unitNote = nutrientUnit === 'serving' ? ' / serv' : '';
    /* The same reading of "which handles limit anything" as the filter
     * itself, so a slider that hides nothing is never given as the reason. */
    const limits = movedThresholds(thresholds, nutrientDefaults, NUTRIENT_FIELDS) || {};
    for (const n of NUTRIENT_FIELDS) {
      const t = limits[n];
      if (!t) continue;
      const rawV = ingredient[n];
      if (typeof rawV !== 'number') continue;
      const v = rawV * nutrientScale;
      if (v < t.min - 1e-9) {
        outside.push(`${NUTRIENT_META[n].label} ${fmt(v, n)}${unitNote} below min ${fmt(t.min, n)}`);
      } else if (v > t.max + 1e-9) {
        outside.push(`${NUTRIENT_META[n].label} ${fmt(v, n)}${unitNote} above max ${fmt(t.max, n)}`);
      }
    }
    if (outside.length > 0) {
      reasons.push(`Outside threshold range: ${outside.join('; ')}`);
    }
  }

  // 4. Rule filters (Keto, Low-carb).
  const settings = resolveKetoSettings((ctx && ctx.ketoSettings) || ketoSettings);
  let failedRules = [];
  if (ctx) {
    if (Array.isArray(ctx.failedRules)) failedRules = ctx.failedRules;
  } else if (Array.isArray(ruleFilters)) {
    const isMeal = ingredient.category === 'Meal';
    failedRules = ruleFilters.filter((key) => {
      const rule = RULE_FILTERS[key];
      if (!rule) return false;
      return isMeal ? !rule.meal(ingredient, settings, null) : !rule.item(ingredient, settings);
    });
  }
  let ruleReasons = 0;
  for (const key of failedRules) {
    const rule = RULE_FILTERS[key];
    if (!rule) continue;
    reasons.push(`Fails the ${rule.label} rule: ${rule.describe(settings)}`);
    ruleReasons++;
  }
  if (ruleReasons === 0 && causes.has('rule')) reasons.push('Fails an active rule filter');

  if (!ctx) return reasons;

  // 5. Category exclusion at Meals level.
  if (causes.has('category-excluded')) {
    const names = Array.isArray(ctx.excludedCategories) ? ctx.excludedCategories : [];
    reasons.push(names.length > 0
      ? `Lists an excluded category: ${names.join(', ')}`
      : 'Lists an excluded category');
  }

  // 6. Everything else, in a fixed order.
  for (const cause of Object.keys(CAUSE_TEXT)) {
    if (causes.has(cause)) reasons.push(CAUSE_TEXT[cause]);
  }

  return reasons;
}

function fmt(v, nutrient) {
  if (v == null || !Number.isFinite(v)) return '—';
  const meta = NUTRIENT_META[nutrient];
  return meta ? meta.format(v) : String(v);
}
