/* Lower-carb substitutes for common high-carb foods.
 *
 * The detail panel lists these under "Lower-carb swaps" for a food that is not
 * keto-friendly. A suggestion is looked up by the food's own id first, then by
 * its category, and every id is checked against the loaded dataset at the
 * moment it is shown: an id that is not there (a food not added yet, or one
 * that was renamed) is skipped, so this table can run ahead of the data.
 *
 * Breads, wraps and doughs have no single-food substitute worth naming: what
 * replaces them is a recipe. Those point at the low-carb recipes of the
 * cookbook that ships with the app (src/data/cookbook-meals.json), by meal
 * id, through MEAL_SWAPS_BY_INGREDIENT and resolveMealSwaps.
 *
 * Substitutes are listed best first. The bread-crumb list is pork-free on
 * purpose: crushed pork rinds are the usual keto breading, and leaving them
 * out keeps the suggestion usable under a halal or kosher restriction.
 */

/* Foods that share one set of substitutes. Kept as groups so a new rice or
 * pasta shape is a one-word addition; SWAPS_BY_INGREDIENT below is the
 * per-id table built from them. */
const SWAP_GROUPS = [
  {
    from: [
      'white-rice', 'brown-rice', 'basmati-rice', 'jasmine-rice', 'sushi-rice',
      'arborio-rice', 'sticky-rice', 'black-rice', 'wild-rice', 'couscous',
      'grits-cooked',
    ],
    to: ['konjac-rice', 'cauliflower'],
  },
  {
    from: [
      'spaghetti', 'white-pasta', 'whole-wheat-pasta', 'fettuccine', 'linguine',
      'penne', 'macaroni', 'lasagna-noodle', 'orzo', 'egg-noodle', 'egg-noodle-cooked',
      'ramen-noodle', 'udon-noodles', 'soba-noodles', 'somen', 'rice-noodles',
      'vermicelli-rice', 'glass-noodles',
    ],
    to: ['shirataki', 'zucchini', 'hearts-of-palm-pasta', 'kelp-noodles', 'spaghetti-squash'],
  },
  {
    from: [
      'potato-russet', 'potato-red', 'potato-yukon', 'potato-new',
      'potato-fingerling', 'potato-purple', 'sweet-potato',
      'french-fries', 'mashed-potatoes', 'hash-browns',
    ],
    to: ['cauliflower', 'turnip', 'radish'],
  },
  {
    from: ['bread-crumbs', 'panko'],
    to: ['almond-flour', 'parmesan', 'flax-seed', 'coconut-flour'],
  },
];

/* Breads, wraps and doughs → cookbook recipes, best match first. The
 * crackling rolls are left out: they are made with pork rinds. */
const MEAL_SWAP_GROUPS = [
  {
    from: ['white-bread', 'whole-wheat-bread', 'multigrain-bread', 'potato-bread', 'sourdough-bread', 'brioche'],
    to: ['kb-sandwich-loaf', 'kb-almond-sandwich-bread', 'kb-sourdough-style', 'kb-cloud-bread', 'kb-egg-loaf'],
  },
  { from: ['rye-bread', 'pumpernickel-bread'], to: ['kb-deli-rye', 'kb-seeded-loaf', 'kb-nut-seed-loaf'] },
  { from: ['french-bread', 'ciabatta'], to: ['kb-baguettes', 'kb-ciabatta', 'kb-artisan-boule'] },
  { from: ['challah'], to: ['kb-challah', 'kb-enriched-dough'] },
  { from: ['focaccia'], to: ['kb-focaccia', 'kb-flax-focaccia'] },
  {
    from: ['white-tortilla', 'whole-wheat-tortilla', 'corn-tortilla', 'lavash', 'taco-shell'],
    to: ['kb-flour-tortillas', 'kb-almond-tortillas', 'kb-coconut-tortillas', 'kb-veg-tortillas',
      'kb-egg-white-wraps', 'kb-flax-wraps', 'kb-cheese-wraps'],
  },
  { from: ['pita-white'], to: ['kb-pita', 'kb-flour-tortillas', 'kb-spiced-pan-wraps'] },
  { from: ['naan', 'roti', 'paratha'], to: ['kb-naan', 'kb-spiced-pan-wraps', 'kb-flour-tortillas'] },
  {
    from: ['burger-bun', 'hot-dog-bun', 'hoagie-roll', 'kaiser-roll', 'hawaiian-roll'],
    to: ['kb-burger-buns', 'kb-psyllium-buns', 'kb-cauliflower-breadsticks'],
  },
  { from: ['dinner-roll'], to: ['kb-dinner-rolls', 'kb-psyllium-buns'] },
  { from: ['bagel-plain'], to: ['kb-bagels', 'kb-fathead-bagels'] },
  { from: ['english-muffin'], to: ['kb-english-muffins', 'kb-ninety-second-bread'] },
  { from: ['soft-pretzel', 'hard-pretzel'], to: ['kb-soft-pretzels', 'kb-fathead-pretzel-bites'] },
  {
    from: ['pizza-dough'],
    to: ['kb-pizza-crust-yeasted', 'kb-fathead-pizza', 'kb-cauliflower-pizza-crust',
      'kb-chicken-crust-pizza', 'kb-psyllium-pizza'],
  },
  { from: ['wonton-wrapper', 'dumpling-wrapper'], to: ['kb-dumpling-wrappers'] },
  { from: ['biscuit', 'buttermilk-biscuit', 'scone'], to: ['kb-biscuits', 'kb-scones'] },
  { from: ['cornbread', 'corn-muffin'], to: ['kb-skillet-cornbread'] },
  { from: ['pancake', 'waffle'], to: ['kb-almond-pancakes', 'kb-souffle-pancakes', 'kb-chaffles'] },
];

function buildIngredientTable(groups) {
  const table = {};
  for (const group of groups) {
    for (const id of group.from) table[id] = Object.freeze(group.to.slice());
  }
  return Object.freeze(table);
}

/** ingredient id → suggested ingredient ids, best first. */
export const SWAPS_BY_INGREDIENT = buildIngredientTable(SWAP_GROUPS);

/** ingredient id → suggested meal ids (cookbook recipes), best first. */
export const MEAL_SWAPS_BY_INGREDIENT = buildIngredientTable(MEAL_SWAP_GROUPS);

/** category name → suggested ingredient ids, for every food in that category
 *  that has no entry of its own. */
export const SWAPS_BY_CATEGORY = Object.freeze({
  'Flours': Object.freeze(['almond-flour', 'coconut-flour', 'lupin-flour']),
  'Sugar & sweeteners': Object.freeze(['erythritol', 'allulose', 'stevia', 'monk-fruit-sweetener']),
  'Milk': Object.freeze(['almond-milk', 'heavy-cream']),
  'Concentrated & flavoured milks': Object.freeze(['heavy-cream', 'almond-milk']),
});

function own(table, key) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key) ? table[key] : [];
}

/**
 * Suggested ids for an ingredient-shaped record (an ingredient, or a category
 * average whose `category` is the category name): its own entry first, then
 * its category's. Never includes the record itself and never repeats an id.
 * The ids are NOT checked against any dataset here; see resolveSwaps.
 */
export function swapCandidateIds(item) {
  if (!item) return [];
  const seen = new Set();
  const out = [];
  for (const id of [...own(SWAPS_BY_INGREDIENT, item.id), ...own(SWAPS_BY_CATEGORY, item.category)]) {
    if (id === item.id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * The suggestions that can actually be shown for `item`: the candidate ids
 * that exist in `ingredientById` (a Map of id → ingredient), in table order.
 *
 *   netCarbs — optional (ingredient) => g net carbs per 100 g. When given, a
 *              candidate is kept only if it is strictly lower than `item`, so
 *              the list stays true to its title whatever the data says.
 */
export function resolveSwaps(item, ingredientById, { netCarbs = null } = {}) {
  if (!item || !ingredientById) return [];
  const ceiling = typeof netCarbs === 'function' ? netCarbs(item) : null;
  const out = [];
  for (const id of swapCandidateIds(item)) {
    const candidate = ingredientById.get(id);
    if (!candidate) continue;
    if (ceiling != null && !(netCarbs(candidate) < ceiling)) continue;
    out.push(candidate);
  }
  return out;
}

/**
 * Recipes to make instead of `item`: the meal ids listed for it that exist
 * in `mealById` (a Map of id → meal aggregate), in table order. With
 * `netCarbs`, a recipe is kept only if it has strictly fewer net carbs per
 * 100 g than `item`, as in resolveSwaps.
 */
export function resolveMealSwaps(item, mealById, { netCarbs = null } = {}) {
  if (!item || !mealById) return [];
  const ceiling = typeof netCarbs === 'function' ? netCarbs(item) : null;
  const out = [];
  for (const id of own(MEAL_SWAPS_BY_INGREDIENT, item.id)) {
    const meal = mealById.get(id);
    if (!meal) continue;
    if (ceiling != null && !(netCarbs(meal) < ceiling)) continue;
    out.push(meal);
  }
  return out;
}
