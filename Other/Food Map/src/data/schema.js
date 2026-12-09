/* Ingredient dataset schema and validation.
 *
 * Each ingredient entry is a flat object with:
 *   id              string, unique within the dataset (slug-like, kebab-case)
 *   name            string, human-readable
 *   category        string, mid-level grouping (e.g. "Leafy greens", "Whole grains")
 *   subcategory     string, finer label within the category
 *   food_group      string, one of FOOD_GROUPS — used as the top level of the
 *                   ingredient filter tree (food-science classification, not the
 *                   3-channel [animal, plant, dairy] used for visualization)
 *   group_weights   [animal, plant, dairy] — three numbers in [0, 1] summing to 1.
 *                   Drives the additive RGB color blending for meal centroids.
 *                   Per the single-group rule, every ingredient has one channel
 *                   = 1 and the others = 0.
 *   contains        array of strings — dietary-restriction tags (see
 *                   src/core/restrictions.js for the vocabulary).
 *   form            (optional) one of FORMS — physical state of the ingredient.
 *                   Lets fresh / canned / dried / frozen variants coexist
 *                   without exploding the category tree. Omit when ambiguous
 *                   or when the entry stands for the canonical raw form.
 *   examples        array of strings — short common preparations / dish names
 *   calories        number, kcal per 100g
 *   carbs           number, g per 100g (total carbohydrate)
 *   protein         number, g per 100g
 *   fiber           number, g per 100g
 *   fat             number, g per 100g (total fat)
 *   sodium          number, mg per 100g
 *   sugar           number, g per 100g (total sugars)
 *   saturated_fat   number, g per 100g
 *   notes           string, free-text context (1–2 sentences)
 *
 * Validators continue past the first error so a single run surfaces every
 * problem in the dataset.
 */

export const FOOD_GROUPS = [
  'Vegetables',
  'Fruits',
  'Grains',
  'Protein (animal)',
  'Protein (plant)',
  'Dairy',
  'Nuts & seeds',
  'Fats & oils',
  'Sweets',
  'Herbs & spices',
  'Condiments & sauces',
  'Beverages',
];

/* Phase 14: 12 food_groups (Beverages added). 11 hues spaced 360/11 ≈ 32.7°
 * on the HSL wheel at S=100%, L=50% so the additive A/P/D primaries and the
 * food_group palette read at the same brightness. Dairy keeps its warm
 * off-white "no hue" slot. Beverages slots between Vegetables and Herbs &
 * spices (teal/aqua — liquid-ish, sitting between produce-green and herb-
 * cyan). Stored as `[r, g, b]` floats in [0, 1].
 */
export const FOOD_GROUP_COLORS = {
  'Fruits':              [1.0,  0.0,  0.0 ], // hue 0°      — pure red
  'Protein (animal)':    [1.0,  0.55, 0.0 ], // hue 32.7°   — orange (cooked meat)
  'Grains':              [0.9,  1.0,  0.0 ], // hue 65.4°   — yellow (wheat)
  'Protein (plant)':     [0.35, 1.0,  0.0 ], // hue 98.2°   — chartreuse
  'Vegetables':          [0.0,  1.0,  0.2 ], // hue 130.9°  — leaf green
  'Beverages':           [0.0,  1.0,  0.75], // hue 163.6°  — teal/aqua
  'Herbs & spices':      [0.0,  0.75, 1.0 ], // hue 196.4°  — cyan-azure
  'Fats & oils':         [0.0,  0.2,  1.0 ], // hue 229.1°  — azure
  'Sweets':              [0.35, 0.0,  1.0 ], // hue 261.8°  — blue-violet
  'Nuts & seeds':        [0.9,  0.0,  1.0 ], // hue 294.5°  — purple
  'Condiments & sauces': [1.0,  0.0,  0.55], // hue 327.3°  — magenta
  'Dairy':               [1.0,  0.98, 0.3 ], // creamy yellow — high G with low B so the hue reads as lemon yellow, distinct from the (1.0, 0.55, 0) orange used for Protein (animal). Low enough B that Lambert lighting (max 1.25×) doesn't clip the yellow tone to plain white.
};

/* Phase 14: 12 food_groups in legend-display order. Dairy (cream, no hue)
 * leads, then the 11-hue rainbow at 32.7° spacing. The data-shape order is
 * in FOOD_GROUPS; this is only for legend rendering. */
/* Display labels for the 3-channel `group_weights` vector. Distinct from
 * FOOD_GROUPS (the 12 food-science groups) — this is the additive RGB
 * visualization scheme: Animal=R, Plant=G, Dairy=B. */
export const GROUP_WEIGHT_LABELS = ['Animal', 'Plant', 'Dairy'];

export const FOOD_GROUPS_BY_HUE = [
  'Dairy',                // cream (no hue)
  'Fruits',               // 0°
  'Protein (animal)',     // 32.7°
  'Grains',               // 65.4°
  'Protein (plant)',      // 98.2°
  'Vegetables',           // 130.9°
  'Beverages',            // 163.6°
  'Herbs & spices',       // 196.4°
  'Fats & oils',          // 229.1°
  'Sweets',               // 261.8°
  'Nuts & seeds',         // 294.5°
  'Condiments & sauces',  // 327.3°
];

/* Phase 14: optional `form` field on ingredients. Lets the same canonical
 * ingredient appear in multiple physical states (canned tomato vs. fresh
 * tomato) without doubling the category tree. Omit `form` when the entry
 * stands for the canonical raw form of the ingredient. */
export const FORMS = [
  'fresh',
  'canned',
  'frozen',
  'dried',
  'cured',
  'cooked',
  'powdered',
  'paste',
  'pickled',
];

/* Phase 26: optional cross-category `tags` array on ingredients. Each entry
 * may carry any number of tags from this vocabulary; the filter UI composes
 * them with OR semantic (any selected tag matches = ingredient is active).
 * Tags are orthogonal to food_group / category / subcategory — they describe
 * usage / nutrient profile / preparation / culinary role rather than
 * taxonomy.
 *
 * Auto-computed tags (from per-100g nutrient values):
 *   high-protein   protein supplies >= 40% of calories (and >= 5g/100g)
 *                  OR protein >= 20g/100g (whichever is met first)
 *   high-fiber     fiber    >= 6   g/100g
 *   low-cal        calories <  100 kcal/100g
 *   high-sodium    sodium   >= 600 mg/100g
 *
 * Hand-assigned tags (food identity / role):
 *   breakfast        items typically eaten at the morning meal
 *   lunch            items / meals typically eaten at midday (curated meals only — Batch 5b)
 *   dinner           items / meals typically eaten in the evening (curated meals only — Batch 5b)
 *   snack            items typically eaten between meals (chips, nuts, jerky, etc.)
 *   dessert          items typically eaten as a sweet course
 *   condiment        flavor add-ons (sauces, mustards, vinegars, etc.)
 *   garnish          finishing-style additions (fresh herbs, microgreens, zest)
 *   fermented        yogurt / kefir / kimchi / miso / sauerkraut / sourdough / etc.
 *   cured            bacon / ham / prosciutto / salami / cured fish
 *   smoked           items processed with smoke
 *   omega3-rich      salmon / mackerel / sardines / chia / flax / hemp / walnut
 *   iron-rich        worked out from the iron value; see NUTRIENT_TAG_RULES
 *
 * lunch/dinner tags are unusual in that they only apply to whole meals
 * (curated meals.json), not individual ingredients — most foods aren't
 * intrinsically "lunch" or "dinner", but a meal-as-composed is.
 * scripts/tag_meals_by_mealtime.py is the source of those tags.
 */
export const TAGS = [
  'high-protein', 'high-fiber', 'low-cal', 'high-sodium',
  'breakfast', 'lunch', 'dinner', 'snack', 'dessert', 'condiment', 'garnish',
  'fermented', 'cured', 'smoked',
  'omega3-rich', 'iron-rich',
];

/* Tags worked out from an item's own numbers rather than kept as curated
 * (stored tags drift: "high-fiber" was once found on a food with 0.9 g).
 * main.js recomputes them at load, and meals and category averages get them
 * from their own numbers.
 *
 * The "high" tags say what a serving gives, so they are judged per serving:
 * 3 g of protein in a serving of crackers is not high protein, however
 * dense the cracker, and 60 g in a dinner is. A single food (or a category
 * average) needs 20% of the US Daily Value in its serving, the "high in"
 * line of a food label; a meal serving is several times a food's, so it
 * needs about a third of a day's amount (the same figures as the
 * per-serving presets of the thresholds panel). An item without a serving
 * of its own falls back to the per-100 g figures.
 *
 * Low-cal stays per 100 g: it describes how energy-dense a food is, and per
 * serving a teaspoon of sugar would count as low in calories. */
export const NUTRIENT_TAG_SERVING_LIMITS = Object.freeze({
  'high-protein': Object.freeze({ nutrient: 'protein', food: 10,  meal: 25 }),
  'high-fiber':   Object.freeze({ nutrient: 'fiber',   food: 5,   meal: 8 }),
  'high-sodium':  Object.freeze({ nutrient: 'sodium',  food: 460, meal: 770 }),
  'iron-rich':    Object.freeze({ nutrient: 'iron',    food: 3.6, meal: 6 }),
});

/* Per 100 g: the rule for an item with no serving of its own, and the
 * only rule for low-cal. Iron 3.5 mg is the "high" line for iron per 100 g. */
const NUTRIENT_TAG_PER_100G = {
  'high-protein': (ing) => {
    const cals = +ing.calories || 0;
    const prot = +ing.protein  || 0;
    if (prot >= 20) return true;
    const protCals = prot * 4;
    return cals > 0 && (protCals / cals) >= 0.4 && prot >= 5;
  },
  'high-fiber':   (ing) => (+ing.fiber   || 0) >= 6,
  'low-cal':      (ing) => (+ing.calories || 0) < 100,
  'high-sodium':  (ing) => (+ing.sodium  || 0) >= 600,
  'iron-rich':    (ing) => (+ing.iron    || 0) >= 3.5,
};

/* The item's own serving in grams, or null when it states none. */
function ownServingGrams(item) {
  const grams = item ? item.serving_grams : null;
  return typeof grams === 'number' && Number.isFinite(grams) && grams > 0 ? grams : null;
}

/* The one rule behind every nutrient tag: per serving where the tag says
 * what a serving gives and the item has a serving, per 100 g otherwise. */
function nutrientTagRule(key) {
  const perServing = NUTRIENT_TAG_SERVING_LIMITS[key];
  const per100g = NUTRIENT_TAG_PER_100G[key];
  if (!perServing) return per100g;
  return (item) => {
    const grams = ownServingGrams(item);
    if (grams === null) return per100g(item || {});
    const limit = item.category === 'Meal' ? perServing.meal : perServing.food;
    return (+item[perServing.nutrient] || 0) * grams / 100 >= limit;
  };
}

export const NUTRIENT_TAG_RULES = Object.freeze(Object.fromEntries(
  Object.keys(NUTRIENT_TAG_PER_100G).map(key => [key, nutrientTagRule(key)]),
));

/** One sentence on how a nutrient tag is decided, for hover texts. */
export function nutrientTagRuleText(key) {
  const perServing = NUTRIENT_TAG_SERVING_LIMITS[key];
  if (!perServing) return key === 'low-cal' ? 'Under 100 kcal per 100 g.' : '';
  const meta = NUTRIENT_META[perServing.nutrient];
  const unit = meta ? meta.unit : '';
  const name = meta ? meta.label.toLowerCase() : perServing.nutrient;
  return `At least ${perServing.food} ${unit} ${name} in a serving of a single food, `
    + `${perServing.meal} ${unit} in a serving of a meal.`;
}

export const NUTRIENT_TAG_KEYS = Object.keys(NUTRIENT_TAG_RULES);

/* Returns the ingredient's effective tag list: identity tags (as curated)
 * plus recomputed nutrient tags. Stored nutrient tags are discarded so
 * stale data can't outvote the actual numbers. */
export function effectiveTags(ingredient) {
  if (!ingredient) return [];
  const stored = Array.isArray(ingredient.tags) ? ingredient.tags : [];
  const nutSet = new Set(NUTRIENT_TAG_KEYS);
  const out = stored.filter(t => !nutSet.has(t));
  for (const t of NUTRIENT_TAG_KEYS) {
    if (NUTRIENT_TAG_RULES[t](ingredient)) out.push(t);
  }
  return out;
}

/* Phase 40 round 7 / round 12: per-category serving sizes (in grams)
 * based on the USDA Reference Amount Customarily Consumed (RACC,
 * 21 CFR 101.12) where available — these are the FDA-defined "typical
 * serving" amounts used on Nutrition Facts panels.
 *
 * Categories override the broader food_group default. The override
 * map is consulted first; food_group fall-back picks up anything that
 * doesn't have a category-level entry. Meals have no entry: a meal's
 * serving is worked out with the meal (one serving of a recipe by
 * weight; for an estimate the record's own figure, else the sum of its
 * categories' servings).
 *
 * Why a per-category map instead of food_group alone: Dairy spans
 * milk (240g) and butter (14g); Beverages span tea/coffee (240g),
 * soda (360g), wine (150g), and spirits (42g); Grains span a slice of
 * bread (45g) and a cup of cooked rice (158g). One number per
 * food_group can't represent all of those honestly.
 *
 * A category's number is the weight at which the category enters an
 * estimated meal, and the serving of its dot in the Categories view.
 * It multiplies the plain average of the category's rows, so a category
 * that mixes unlike foods needs the weight of its average row, not of
 * its most familiar one. Every ingredient carries its own serving. */
export const SERVING_GRAMS_BY_CATEGORY = {
  // --- Vegetables ---
  'Leafy greens':              30,   // 1 cup raw
  'Cruciferous vegetables':    85,
  'Peppers & nightshades':     85,
  'Starchy vegetables':       125,   // medium potato, ear of corn
  'Other vegetables':          85,
  'Mushrooms':                 70,
  'Pickled vegetables':        30,
  // --- Fruits ---
  'Berries':                  140,
  'Citrus':                   130,
  'Tropical fruits':          140,
  'Temperate fruits':         140,
  'Dried fruits':              40,
  // --- Grains ---
  // Both grain categories hold cooked rows (a cup, 140-250 g) beside dry
  // pasta and bread rows (45 g). At these weights the category average
  // comes to one average member serving, about 185 and 165 kcal; the
  // dry-measure 45 g would read a bowl of rice as a third of one.
  'Whole grains':             100,
  'Refined grains':            65,
  'Bread & rolls':             55,   // 1-2 slices
  'Baked snacks & pastries':   40,
  'Flours':                    30,   // grain flours, starches, root flours
  'Nut & seed flours':         30,   // almond / coconut flour, flax meal, psyllium, oat fiber
  'Prepared mixes':            55,
  'Noodle & rice alternatives':115,  // hydrated shirataki / konjac / kelp portion
  // --- Protein (animal), all cooked weights ---
  'Red meat':                  85,   // 3 oz
  'Poultry':                   85,
  'Organ meats':               85,
  'Processed meat':            55,
  'Eggs':                      50,   // 1 large
  'White fish':                85,
  'Oily fish':                 85,
  'Freshwater fish':           85,
  'Shellfish':                 85,
  'Canned & cured fish':       55,
  // --- Protein (plant) ---
  'Legumes':                  130,   // 1/2 cup cooked
  'Soy products':              85,   // tofu / tempeh
  'Meat alternatives':         85,
  'Protein powders':           32,   // 1 scoop
  // --- Dairy ---
  'Milk':                     240,   // 1 cup (8 fl oz)
  'Concentrated & flavoured milks': 40, // condensed / evaporated / powdered; each row carries its own serving
  'Plant milks':              240,
  'Yogurt':                   170,   // 6 oz container
  'Fermented dairy':          170,
  'Aged cheese':               28,   // 1 oz
  'Fresh cheese':              55,
  'Processed cheese':          28,
  'Cream & butter':            14,   // 1 tbsp
  'Frozen dairy':              85,   // 1/2 cup ice cream
  // --- Nuts & seeds ---
  'Nuts':                      28,   // 1 oz
  'Seeds':                     28,
  'Nut butters':               32,   // 2 tbsp
  // --- Fats & oils ---
  'Oils':                      14,   // 1 tbsp
  'Margarine & shortening':    14,
  'Fatty fruits':             100,   // half an avocado
  // --- Sweets ---
  'Sugar & sweeteners':         4,   // 1 tsp added sugar
  'Sugar substitutes':          4,   // 1 tsp erythritol / allulose; a pinch of stevia
  'Jams & preserves':          20,   // 1 tbsp
  'Candy & desserts':          40,
  // --- Herbs & spices ---
  'Fresh herbs':                3,   // garnish-size
  'Dried herbs':                0.5, // pinch
  'Ground spices':              1,
  'Whole spices':               1,
  'Spice blends':               1,
  'Salt & seasonings':          1,
  'Extracts & essences':        2,
  // --- Condiments & sauces ---
  'Sauces':                    30,   // 2 tbsp
  'Dressings & dips':          30,
  'Pastes & ferments':         15,   // 1 tbsp
  'Prepared soups & broths':  245,   // 1 cup
  'Baking ingredients':        12,
  // --- Beverages ---
  'Coffee & tea':             240,   // 1 cup
  'Juices':                   240,
  'Soft drinks':              355,   // 12 fl oz can
  'Water & sugar-free drinks':355,   // 12 fl oz can or bottle
  // Wine (150 g), beer (355 g) and spirits (42 g) share this category. At
  // 80 g its average is one standard drink, about 145 kcal; at a glass of
  // wine's 150 g the spirits in the average would make every dish cooked
  // with alcohol read as nearly two drinks.
  'Alcoholic beverages':       80,
};

/* food_group fall-back, used when a category-level entry isn't set
 * (or when the item is an aggregate whose category is unknown). */
export const SERVING_GRAMS_BY_FOOD_GROUP = {
  'Vegetables':           85,
  'Fruits':              140,
  'Grains':               55,
  'Protein (animal)':     85,
  'Protein (plant)':     100,
  'Dairy':                85,
  'Nuts & seeds':         28,
  'Fats & oils':          14,
  'Sweets':               30,
  'Herbs & spices':        1,
  'Condiments & sauces':  30,
  'Beverages':           240,
};

export const SERVING_GRAMS_MEAL    = 350;   // typical mixed plate
export const SERVING_GRAMS_DEFAULT = 100;

/* Pick a sensible serving size for any ingredient / category / meal
 * aggregate. Resolution order:
 *   1. Item has its own `serving_grams` → use that. Every ingredient
 *      row has one (its own household measure where one was set, else
 *      its category's figure), and core/aggregations.js puts one on
 *      every aggregate it builds: a category's from the table above, a
 *      recipe's from its finished weight ÷ servings, an estimated
 *      meal's from the record or the sum of its categories' servings.
 *   The rest only serves a record that carries none:
 *   2. Meal-shaped record → the 350g plate (a pattern made of a single
 *      category reads at that category's serving instead)
 *   3. Category lookup → SERVING_GRAMS_BY_CATEGORY (by `.category`,
 *      then by `.name` for an aggregate named after its category)
 *   4. Dominant food_group (for aggregates that have
 *      `food_group_weights`) → SERVING_GRAMS_BY_FOOD_GROUP
 *   5. Own food_group field → SERVING_GRAMS_BY_FOOD_GROUP
 *   6. Fallback 100g */
export function servingGramsFor(item) {
  if (!item) return SERVING_GRAMS_DEFAULT;
  if (typeof item.serving_grams === 'number' && Number.isFinite(item.serving_grams)) {
    return item.serving_grams;
  }
  if (item.category === 'Meal') {
    // Single-category compositional patterns (e.g. the corpus "Red meat"
    // pattern with examples=['Red meat']) read more honestly at the
    // category's serving than the 350g mixed-plate baseline.
    if (Array.isArray(item.examples) && item.examples.length === 1
        && SERVING_GRAMS_BY_CATEGORY[item.examples[0]] != null) {
      return SERVING_GRAMS_BY_CATEGORY[item.examples[0]];
    }
    return SERVING_GRAMS_MEAL;
  }
  if (item.category && SERVING_GRAMS_BY_CATEGORY[item.category] != null) {
    return SERVING_GRAMS_BY_CATEGORY[item.category];
  }
  // Category-level aggregates use the aggregate's own name as the category.
  if (item.name && SERVING_GRAMS_BY_CATEGORY[item.name] != null) {
    return SERVING_GRAMS_BY_CATEGORY[item.name];
  }
  // Fall back to dominant food_group for aggregates, then own food_group.
  if (item.food_group_weights) {
    let bestGrp = null, bestW = -Infinity;
    for (const [grp, w] of Object.entries(item.food_group_weights)) {
      if (w > bestW) { bestW = w; bestGrp = grp; }
    }
    if (bestGrp && SERVING_GRAMS_BY_FOOD_GROUP[bestGrp] != null) {
      return SERVING_GRAMS_BY_FOOD_GROUP[bestGrp];
    }
  }
  if (item.food_group && SERVING_GRAMS_BY_FOOD_GROUP[item.food_group] != null) {
    return SERVING_GRAMS_BY_FOOD_GROUP[item.food_group];
  }
  return SERVING_GRAMS_DEFAULT;
}

/* Diet definitions.
 *
 * `computeDiets(aggregate, …)` in core/diet-compatibility.js evaluates
 * these rules at runtime against the meal as plotted. Keto is the
 * exception: it is an amount per serving and is decided in core/keto.js.
 * The `diet_compatibility` arrays stored in the meal JSON are not read.
 *
 * A meal is judged by its ingredients when its full ingredient list is
 * known (a gram recipe, a meal the user built, an ingredient remix), and
 * by its category list otherwise (an estimate). Each ingredient fails a
 * diet when
 *   - its category is in `excludedCategories`,
 *   - it `contains` one of `excludedContains` (gluten, soy, …), or
 *   - its id is in `excludedIngredients`,
 * unless its id is in `allowedIngredients`: a category such as Flours
 * holds wheat flour and cassava flour alike, and only the foods
 * themselves can tell them apart. An estimate fails when it lists an
 * excluded category, or an example ingredient that fails. A diet with
 * `needsIngredientList` cannot be judged from categories at all, so an
 * estimate never carries it. `tag` makes a diet the same test as a
 * nutrient tag (see NUTRIENT_TAG_RULES), so the two cannot disagree.
 * `ingredientSummary` names the ingredient rules in words for the hover
 * text; keep it in step with the lists.
 *
 * The category lists are deliberately broad — diets are family of rules,
 * not strict definitions. A meal that passes here is "compatible enough to
 * surface in a diet-filter"; the user can drill in for nuance.
 *
 * A category carved out of another keeps its parent's place in these
 * lists, so that a split does not make a food pass a diet it failed
 * before: 'Concentrated & flavoured milks' stands wherever 'Milk' does,
 * and 'Sugar substitutes' wherever 'Sugar & sweeteners' does. Keto is
 * the exception by design: its list guards against carbohydrate, and
 * the low-carb categories ('Sugar substitutes', 'Nut & seed flours',
 * 'Fatty fruits') were split off to get past it. 'Water & sugar-free
 * drinks' is in no list although 'Soft drinks' is in four: it holds
 * plain water, which any recipe may contain, at the price of letting
 * its one diet soft drink through. A list may only name categories some
 * ingredient uses.
 */

/* Grain-free flours and starches (cassava, plantain, arrowroot, maca) and
 * ghee, which both diets allow although their categories are excluded. */
const PALEO_ALLOWED = Object.freeze([
  'tapioca-flour', 'arrowroot-starch', 'plantain-flour', 'garri', 'fufu-flour', 'maca', 'ghee',
]);

/* Corn is a grain to both diets, though the data files it under starchy
 * vegetables and baking ingredients. */
const PALEO_EXCLUDED_INGREDIENTS = Object.freeze(['corn', 'cornstarch']);

const PALEO_SUMMARY = 'anything with gluten, soy, peanut or dairy (ghee excepted), and corn; '
  + 'cassava, plantain and arrowroot flours are allowed';

export const DIETS = {
  keto: {
    key: 'keto',
    label: 'Keto',
    /* Keto is judged per serving at runtime by isKetoMeal() in
     * src/core/keto.js: net carbs per serving at or under the user's
     * per-meal limit. These categories are an extra guard for meals whose
     * numbers are ESTIMATES from category averages, where sugar, flour and
     * grains enter at nominal portions (a teaspoon, 30 g) and the carb figure
     * alone cannot be trusted. A meal with real gram quantities is judged on
     * its numbers only. */
    excludedCategories: [
      'Whole grains', 'Refined grains', 'Bread & rolls',
      'Baked snacks & pastries', 'Flours', 'Prepared mixes', 'Legumes',
      'Starchy vegetables', 'Sugar & sweeteners', 'Candy & desserts',
      'Jams & preserves', 'Frozen dairy', 'Juices', 'Soft drinks',
      'Tropical fruits', 'Temperate fruits', 'Dried fruits',
    ],
  },
  paleo: {
    key: 'paleo',
    label: 'Paleo',
    excludedCategories: [
      'Whole grains', 'Refined grains', 'Bread & rolls',
      'Baked snacks & pastries', 'Flours', 'Legumes', 'Soy products',
      'Meat alternatives',
      'Milk', 'Concentrated & flavoured milks',
      'Yogurt', 'Aged cheese', 'Fresh cheese', 'Processed cheese',
      'Fermented dairy', 'Frozen dairy', 'Cream & butter',
      'Sugar & sweeteners', 'Sugar substitutes',
      'Candy & desserts', 'Jams & preserves',
      'Alcoholic beverages', 'Soft drinks', 'Prepared mixes',
      'Margarine & shortening',
      'Processed meat',
      'Noodle & rice alternatives',  // konjac/processed; not paleo
    ],
    excludedContains: ['gluten', 'soy', 'peanut', 'dairy'],
    excludedIngredients: PALEO_EXCLUDED_INGREDIENTS,
    allowedIngredients: PALEO_ALLOWED,
    ingredientSummary: PALEO_SUMMARY,
  },
  mediterranean: {
    key: 'mediterranean',
    label: 'Mediterranean',
    excludedCategories: [
      'Processed meat', 'Processed cheese',
      'Candy & desserts', 'Soft drinks',
      'Baked snacks & pastries', 'Margarine & shortening',
      'Prepared mixes',
    ],
  },
  whole30: {
    key: 'whole30',
    label: 'Whole30',
    excludedCategories: [
      'Whole grains', 'Refined grains', 'Bread & rolls',
      'Baked snacks & pastries', 'Flours', 'Legumes', 'Soy products',
      'Meat alternatives',
      'Milk', 'Concentrated & flavoured milks',
      'Yogurt', 'Aged cheese', 'Fresh cheese', 'Processed cheese',
      'Fermented dairy', 'Frozen dairy', 'Cream & butter',
      'Sugar & sweeteners', 'Sugar substitutes',
      'Candy & desserts', 'Jams & preserves',
      'Alcoholic beverages', 'Soft drinks', 'Juices',
      'Prepared mixes', 'Processed meat',
      'Noodle & rice alternatives',  // konjac/processed; not whole30
    ],
    excludedContains: ['gluten', 'soy', 'peanut', 'dairy'],
    excludedIngredients: PALEO_EXCLUDED_INGREDIENTS,
    allowedIngredients: PALEO_ALLOWED,
    ingredientSummary: PALEO_SUMMARY,
  },
  lowfodmap: {
    key: 'lowfodmap',
    label: 'Low FODMAP',
    /* The main FODMAP sources are single foods in mixed categories (onion
     * and garlic sit in "Other vegetables" beside carrots), so this diet is
     * judged only where the ingredients are known. */
    needsIngredientList: true,
    excludedCategories: [
      'Legumes', 'Soy products',
      'Milk', 'Concentrated & flavoured milks', 'Yogurt',
      'Sugar & sweeteners', 'Sugar substitutes', 'Jams & preserves',
      'Dried fruits',
    ],
    // Wheat, rye and barley foods are the ones marked as containing gluten.
    excludedContains: ['gluten', 'honey'],
    excludedIngredients: [
      'onion', 'onion-red', 'shallot', 'leek', 'garlic',
      'onion-powder', 'garlic-powder', 'onion-salt', 'garlic-salt', 'french-onion-soup',
      'cauliflower', 'asparagus', 'artichoke', 'snap-peas', 'snow-peas',
      'mushroom-white', 'mushroom-portobello', 'mushroom-cremini', 'mushroom-shiitake', 'mushroom-porcini',
      'apple', 'apple-granny-smith', 'apple-fuji', 'apple-gala', 'apple-honeycrisp', 'apple-pink-lady',
      'applesauce-unsweetened', 'apple-juice',
      'pear', 'pear-bartlett', 'pear-bosc', 'pear-asian',
      'mango', 'watermelon', 'watermelon-yellow', 'cherry', 'cherry-bing', 'cherry-sour',
      'peach', 'nectarine', 'plum', 'plum-damson', 'apricot-fresh', 'fig-fresh', 'blackberry',
      'cashew', 'cashew-butter', 'cashew-milk', 'pistachio', 'pistachio-paste',
    ],
    ingredientSummary: 'onion, shallot, leek and garlic (with their powders and salts), wheat, rye and barley '
      + '(anything with gluten), honey, apples, pears, mango, watermelon, cherries, stone fruit, figs, '
      + 'blackberries, cauliflower, asparagus, artichoke, snap and snow peas, most mushrooms, '
      + 'cashews and pistachios',
  },
  high_protein: {
    key: 'high_protein',
    label: 'High protein',
    // Per serving, the same test as the high-protein tag.
    tag: 'high-protein',
  },
};

export const DIET_KEYS = Object.keys(DIETS);

export const NUTRIENT_FIELDS = [
  'calories', 'carbs',
  // Derived, not stored: carbs − fiber − non_impact_carbs (see deriveNutrients
  // below). Listed here so it surfaces everywhere the stored nutrients do
  // (axis picker, table, detail panel, thresholds, score weights).
  'net_carbs',
  'protein', 'fiber', 'fat', 'sodium', 'sugar', 'saturated_fat',
  // Batch 5: iron added as a first-class nutrient field. Stored in mg per
  // 100g. Most values are category defaults, not per-food measurements.
  'iron',
];

/* Nutrients computed at load time from stored fields. Never written to the
 * JSON files and never required by the validators. */
export const DERIVED_NUTRIENT_FIELDS = ['net_carbs'];

/* Fill in the derived nutrients on one ingredient (mutates and returns it).
 *
 * net_carbs = carbs − fiber − non_impact_carbs, floored at zero.
 * `non_impact_carbs` is an optional per-100g field for carbohydrate that is
 * counted in `carbs` but, by the usual low-carb convention, not in net carbs:
 * erythritol and allulose in full, other sugar alcohols in part. "Net carbs"
 * is a convention, not a regulated term; this is the one place it is defined.
 *
 * main.js calls this for every ingredient before the dataset ranges are
 * computed. Aggregates (categories, meals) get net_carbs through the same
 * NUTRIENT_FIELDS loops as every other nutrient. */
export function deriveNutrients(ingredient) {
  if (!ingredient) return ingredient;
  const carbs = +ingredient.carbs || 0;
  const fiber = +ingredient.fiber || 0;
  const nonImpact = +ingredient.non_impact_carbs || 0;
  ingredient.net_carbs = Math.max(0, carbs - fiber - nonImpact);
  return ingredient;
}

/* Optional nutrients: known for only part of the dataset (loaded from
 * src/data/micronutrients.json, each value with its USDA record id). They are
 * shown where a total is useful (detail panel, built meals, the day plan) and
 * always with how many items the figure covers. They are NOT in
 * NUTRIENT_FIELDS: axes, sliders and scores need a value for every item. */
export const OPTIONAL_NUTRIENT_FIELDS = ['potassium', 'magnesium'];
export const OPTIONAL_NUTRIENT_META = {
  potassium: { label: 'Potassium', unit: 'mg', format: v => `${Math.round(v)} mg` },
  magnesium: { label: 'Magnesium', unit: 'mg', format: v => `${Math.round(v)} mg` },
};

/* Per-nutrient display metadata: label for UI, unit, and a tick/cell formatter.
 * Anywhere a nutrient appears in the UI (axis tick labels, axis-picker, table
 * columns, detail panel) should pull from here so the wording stays uniform.
 */
function formatGrams(value) {
  if (value < 0.05) return '0g';
  if (value < 10 && Math.round(value) !== value) return `${value.toFixed(1)}g`;
  return `${Math.round(value)}g`;
}

/* All nutrient values in ingredients.json are per-100g of the ingredient itself, so the
 * meaningful unit for UI display is "X per 100g". `unit` stays compact for
 * dense tick labels in the 3D scene; `unitLong` is for menus and range
 * inputs where space is available and the per-100g context matters.
 */
/* Iron formatter: under 1mg shows one decimal, above shows whole mg.
 * Reads cleanly across the wide range we hit (milk 0.03mg → dark
 * chocolate 12mg → dried herbs 60mg+). */
function formatIron(v) {
  if (v == null || !Number.isFinite(v)) return '0 mg';
  if (v < 0.05) return '0 mg';
  if (v < 1)    return `${v.toFixed(2)} mg`;
  if (v < 10)   return `${v.toFixed(1)} mg`;
  return `${Math.round(v)} mg`;
}

export const NUTRIENT_META = {
  calories:      { label: 'Calories', unit: 'kcal', unitLong: 'kcal per 100g', format: v => `${Math.round(v)} kcal` },
  carbs:         { label: 'Carbs',    unit: 'g',    unitLong: 'g per 100g',    format: formatGrams },
  net_carbs:     { label: 'Net carbs', unit: 'g',   unitLong: 'g per 100g',    format: formatGrams },
  protein:       { label: 'Protein',  unit: 'g',    unitLong: 'g per 100g',    format: formatGrams },
  fiber:         { label: 'Fiber',    unit: 'g',    unitLong: 'g per 100g',    format: formatGrams },
  fat:           { label: 'Fat',      unit: 'g',    unitLong: 'g per 100g',    format: formatGrams },
  sodium:        { label: 'Sodium',   unit: 'mg',   unitLong: 'mg per 100g',   format: v => `${Math.round(v)} mg` },
  sugar:         { label: 'Sugar',    unit: 'g',    unitLong: 'g per 100g',    format: formatGrams },
  saturated_fat: { label: 'Sat. fat', unit: 'g',    unitLong: 'g per 100g',    format: formatGrams },
  iron:          { label: 'Iron',     unit: 'mg',   unitLong: 'mg per 100g',   format: formatIron },
};

/* Per-nutrient defaults for direction (semantic preference) and orientation
 * (visual axis flip). Used to seed the per-nutrient prefs cache at boot.
 * "Best" is generally low for energy-dense / sodium-heavy / refined-sugar
 * nutrients, high for protein and fiber.
 */
export const NUTRIENT_DEFAULTS = {
  calories:      { direction: 'min', orientation: 'descending' },
  carbs:         { direction: 'min', orientation: 'descending' },
  net_carbs:     { direction: 'min', orientation: 'descending' },
  protein:       { direction: 'max', orientation: 'ascending'  },
  fiber:         { direction: 'max', orientation: 'ascending'  },
  fat:           { direction: 'min', orientation: 'descending' },
  sodium:        { direction: 'min', orientation: 'descending' },
  sugar:         { direction: 'min', orientation: 'descending' },
  saturated_fat: { direction: 'min', orientation: 'descending' },
  // Iron is a beneficial micronutrient — more is better up to the dietary
  // limit (45 mg/day UL for adults), which no realistic food approaches.
  iron:          { direction: 'max', orientation: 'ascending'  },
};

const REQUIRED_FIELDS = [
  'id', 'name', 'category', 'subcategory', 'food_group',
  'contains', 'group_weights', 'examples',
  ...NUTRIENT_FIELDS.filter(field => !DERIVED_NUTRIENT_FIELDS.includes(field)),
  'notes',
];

const GROUP_WEIGHT_TOLERANCE = 1e-3;

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Validate a single ingredient object.
 * Returns { ok: boolean, errors: Array<{ field, message }> }.
 */
export function validateIngredient(ingredient) {
  const errors = [];
  const push = (field, message) => errors.push({ field, message });

  if (ingredient == null || typeof ingredient !== 'object') {
    return { ok: false, errors: [{ field: '<root>', message: 'ingredient is not an object' }] };
  }

  for (const field of REQUIRED_FIELDS) {
    if (!(field in ingredient)) push(field, 'missing required field');
  }

  if ('id' in ingredient && (typeof ingredient.id !== 'string' || ingredient.id.length === 0)) {
    push('id', 'must be a non-empty string');
  }
  for (const field of ['name', 'category', 'subcategory', 'food_group', 'notes']) {
    if (field in ingredient && typeof ingredient[field] !== 'string') {
      push(field, 'must be a string');
    }
  }
  if ('food_group' in ingredient && typeof ingredient.food_group === 'string'
      && !FOOD_GROUPS.includes(ingredient.food_group)) {
    push('food_group', `must be one of FOOD_GROUPS (got ${JSON.stringify(ingredient.food_group)})`);
  }

  if ('examples' in ingredient) {
    if (!Array.isArray(ingredient.examples)) {
      push('examples', 'must be an array of strings');
    } else if (!ingredient.examples.every(e => typeof e === 'string' && e.length > 0)) {
      push('examples', 'must contain only non-empty strings');
    }
  }

  if ('contains' in ingredient) {
    if (!Array.isArray(ingredient.contains)) {
      push('contains', 'must be an array of strings');
    } else if (!ingredient.contains.every(t => typeof t === 'string')) {
      push('contains', 'must contain only strings');
    }
  }

  if ('group_weights' in ingredient) {
    const gw = ingredient.group_weights;
    if (!Array.isArray(gw) || gw.length !== 3) {
      push('group_weights', 'must be a 3-element array [animal, plant, dairy]');
    } else if (!gw.every(isFiniteNumber)) {
      push('group_weights', 'must contain only finite numbers');
    } else if (gw.some(w => w < 0 || w > 1)) {
      push('group_weights', 'each weight must be in [0, 1]');
    } else {
      const sum = gw[0] + gw[1] + gw[2];
      if (Math.abs(sum - 1) > GROUP_WEIGHT_TOLERANCE) {
        push('group_weights', `must sum to 1.0 (got ${sum.toFixed(4)})`);
      }
    }
  }

  for (const field of NUTRIENT_FIELDS) {
    if (!(field in ingredient)) continue;
    const v = ingredient[field];
    if (!isFiniteNumber(v)) {
      push(field, 'must be a finite number');
    } else if (v < 0) {
      push(field, 'must be >= 0');
    }
  }

  if ('form' in ingredient && ingredient.form !== undefined && ingredient.form !== null) {
    if (typeof ingredient.form !== 'string') {
      push('form', 'must be a string when present');
    } else if (!FORMS.includes(ingredient.form)) {
      push('form', `must be one of FORMS (got ${JSON.stringify(ingredient.form)})`);
    }
  }

  if ('tags' in ingredient && ingredient.tags !== undefined && ingredient.tags !== null) {
    if (!Array.isArray(ingredient.tags)) {
      push('tags', 'must be an array of strings when present');
    } else {
      for (const t of ingredient.tags) {
        if (typeof t !== 'string') {
          push('tags', 'each tag must be a string');
        } else if (!TAGS.includes(t)) {
          push('tags', `unknown tag ${JSON.stringify(t)}`);
        }
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Validate the whole dataset.
 * Returns { ok, errors, count } where errors[] entries carry { index, id?, field, message }.
 * Also checks that ids are unique.
 */
export function validateDataset(ingredients) {
  if (!Array.isArray(ingredients)) {
    return { ok: false, errors: [{ index: -1, field: '<root>', message: 'dataset is not an array' }], count: 0 };
  }

  const errors = [];
  const seenIds = new Map(); // id → first index

  ingredients.forEach((ingredient, index) => {
    const result = validateIngredient(ingredient);
    for (const err of result.errors) {
      errors.push({ index, id: ingredient && ingredient.id, ...err });
    }
    if (ingredient && typeof ingredient.id === 'string') {
      if (seenIds.has(ingredient.id)) {
        errors.push({
          index,
          id: ingredient.id,
          field: 'id',
          message: `duplicate id (first seen at index ${seenIds.get(ingredient.id)})`,
        });
      } else {
        seenIds.set(ingredient.id, index);
      }
    }
  });

  return { ok: errors.length === 0, errors, count: ingredients.length };
}
