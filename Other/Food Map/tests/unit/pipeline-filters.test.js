import { test, assert, assertEqual } from '../lib/harness.js';
import {
  computeActiveSet, isFilterEmpty, excludeIds, includeIds,
  ingredientFilterIntent, mealPassesIngredientFilter,
  mealCategoryFilterFailure, foodGroupsFailFilter,
  isTagFilterEmpty, tagsPassFilter,
  movedThresholds, outsideThresholds, rebaseUntouchedThresholds, dietCuisinePasses,
} from '../../src/core/filters.js';
import { scoredNutrients } from '../../src/core/scoring.js';
import { NUTRIENT_FIELDS } from '../../src/data/schema.js';

test('ingredient filter basics', () => {
  const foods = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert(isFilterEmpty(null) && isFilterEmpty({}) && isFilterEmpty({ excludedIds: [] }));
  assert(!isFilterEmpty({ excludedIds: ['a'] }));
  assertEqual([...computeActiveSet(foods, { excludedIds: ['b'] })], ['a', 'c']);
  const filter = excludeIds({ excludedIds: ['a'] }, ['a', 'b']);
  assertEqual(filter.excludedIds, ['a', 'b']);
  assertEqual(includeIds(filter, ['a']).excludedIds, ['b']);
});

test('ingredientFilterIntent: a few unchecked foods are avoided, a mostly unchecked tree is a pantry', () => {
  assertEqual(ingredientFilterIntent(1, 1000), 'avoid');
  assertEqual(ingredientFilterIntent(499, 1000), 'avoid');
  assertEqual(ingredientFilterIntent(500, 1000), 'have');
  assertEqual(ingredientFilterIntent(990, 1000), 'have');
});

test('mealPassesIngredientFilter: avoiding hides any meal that lists an unchecked food', () => {
  const unchecked = new Set(['white-sugar']);
  const avoid = { intent: 'avoid', unchecked };
  assertEqual(mealPassesIngredientFilter(['flour', 'white-sugar', 'egg'], avoid), false);
  assertEqual(mealPassesIngredientFilter(['flour', 'egg'], avoid), true);
  // The match and scope switches belong to the pantry reading and do not apply.
  assertEqual(mealPassesIngredientFilter(['flour', 'egg'], { ...avoid, match: 'all', scope: 'all' }), true);
  assertEqual(mealPassesIngredientFilter([], avoid), true, 'a meal that lists nothing cannot be judged');
});

test('mealPassesIngredientFilter: a pantry shows meals that use the checked foods', () => {
  const checked = new Set(['egg', 'butter']);
  const have = { intent: 'have', checked };
  assertEqual(mealPassesIngredientFilter(['egg', 'flour'], have), true, 'any: uses egg');
  assertEqual(mealPassesIngredientFilter(['flour', 'sugar'], have), false, 'any: uses neither');
  assertEqual(mealPassesIngredientFilter(['egg', 'flour'], { ...have, match: 'all' }), false, 'all: no butter');
  assertEqual(mealPassesIngredientFilter(['egg', 'butter', 'flour'], { ...have, match: 'all' }), true, 'all: both present');
  assertEqual(mealPassesIngredientFilter(['egg', 'butter', 'flour'], { ...have, scope: 'all' }), false, 'no extras: flour is an extra');
  assertEqual(mealPassesIngredientFilter(['egg', 'butter'], { ...have, match: 'all', scope: 'all' }), true);
  assertEqual(mealPassesIngredientFilter(['egg'], { ...have, match: 'all' }), false, 'a one-item meal cannot hold both');
  assertEqual(mealPassesIngredientFilter(null, have), true);
});

test('mealPassesIngredientFilter: an empty pantry makes no meal, whatever the switches say', () => {
  const nothing = { intent: 'have', checked: new Set() };
  for (const match of ['any', 'all']) {
    for (const scope of ['any', 'all']) {
      assertEqual(mealPassesIngredientFilter(['egg', 'flour'], { ...nothing, match, scope }), false, `${match} / ${scope}`);
    }
  }
  assertEqual(mealPassesIngredientFilter([], { ...nothing, match: 'all' }), true, 'a meal that lists nothing still cannot be judged');
});

test('mealCategoryFilterFailure: one excluded category is enough to hide a meal', () => {
  const cats = ['Poultry', 'Refined grains', 'Oils'];
  assertEqual(mealCategoryFilterFailure(cats, { included: [], excluded: [] }), null);
  assertEqual(mealCategoryFilterFailure(cats, { included: [], excluded: ['Refined grains'] }), 'excluded');
  assertEqual(mealCategoryFilterFailure(cats, { included: [], excluded: ['Legumes'] }), null);
  // Required and excluded together: the exclusion still wins.
  assertEqual(mealCategoryFilterFailure(cats, { included: ['Poultry'], excluded: ['Refined grains'] }), 'excluded');
});

test('mealCategoryFilterFailure: required categories follow the match and scope switches', () => {
  const cats = ['Poultry', 'Refined grains'];
  const filter = { included: ['Poultry', 'Legumes'], excluded: [] };
  assertEqual(mealCategoryFilterFailure(cats, filter), null, 'any: has Poultry');
  assertEqual(mealCategoryFilterFailure(['Oils'], filter), 'unmatched', 'any: has neither');
  assertEqual(mealCategoryFilterFailure(cats, filter, { match: 'all' }), 'unmatched', 'all: no Legumes');
  assertEqual(mealCategoryFilterFailure(['Poultry', 'Legumes', 'Oils'], filter, { match: 'all' }), null);
  assertEqual(mealCategoryFilterFailure(['Poultry', 'Legumes', 'Oils'], filter, { scope: 'all' }), 'unmatched', 'no extras: Oils');
  assertEqual(mealCategoryFilterFailure(['Poultry'], filter, { scope: 'all' }), null);
  assertEqual(mealCategoryFilterFailure([], filter), null, 'a meal with no category list is left alone');
  assertEqual(mealCategoryFilterFailure(cats, null), null);
});

test('foodGroupsFailFilter', () => {
  const groups = new Set(['Grains', 'Dairy']);
  assertEqual(foodGroupsFailFilter(groups, { included: [], excluded: [] }), false);
  assertEqual(foodGroupsFailFilter(groups, { included: [], excluded: ['Dairy'] }), true, 'any excluded group');
  assertEqual(foodGroupsFailFilter(groups, { included: ['Dairy', 'Fruits'], excluded: [] }), false, 'any: has Dairy');
  assertEqual(foodGroupsFailFilter(groups, { included: ['Fruits'], excluded: [] }), true, 'any: has none');
  assertEqual(foodGroupsFailFilter(groups, { included: ['Dairy', 'Fruits'], excluded: [] }, { match: 'all' }), true);
  assertEqual(foodGroupsFailFilter(groups, { included: ['Dairy', 'Grains'], excluded: [] }, { match: 'all' }), false);
  assertEqual(foodGroupsFailFilter(groups, { included: ['Dairy'], excluded: [] }, { scope: 'all' }), true, 'no extras: Grains');
  assertEqual(foodGroupsFailFilter(new Set(), { included: ['Dairy'], excluded: [] }), true);
  assertEqual(foodGroupsFailFilter(groups, null), false);
});

test('tagsPassFilter', () => {
  assert(isTagFilterEmpty([]) && isTagFilterEmpty(null) && !isTagFilterEmpty(['snack']));
  assertEqual(tagsPassFilter(['snack'], []), true, 'no filter');
  assertEqual(tagsPassFilter(['snack', 'fermented'], ['fermented', 'cured']), true, 'any');
  assertEqual(tagsPassFilter(['snack'], ['fermented', 'cured']), false);
  assertEqual(tagsPassFilter(['snack', 'fermented'], ['fermented', 'cured'], { match: 'all' }), false);
  assertEqual(tagsPassFilter(['cured', 'fermented'], ['fermented', 'cured'], { match: 'all' }), true);
  assertEqual(tagsPassFilter(['snack', 'fermented'], ['fermented'], { scope: 'all' }), false, 'snack is an extra');
  assertEqual(tagsPassFilter(['fermented'], ['fermented', 'cured'], { scope: 'all' }), true);
  assertEqual(tagsPassFilter(undefined, ['fermented']), false, 'an item with no tags');
  assertEqual(tagsPassFilter([], ['fermented'], { scope: 'all' }), false);
});

test('movedThresholds keeps only the sliders that left their default', () => {
  const defaults = { carbs: { min: 0, max: 100 }, protein: { min: 0, max: 110 }, fat: { min: 0, max: 100 } };
  assertEqual(movedThresholds(defaults, defaults), null, 'nothing moved');
  assertEqual(movedThresholds(null, defaults), null);
  const moved = movedThresholds({ carbs: { min: 0, max: 20 }, protein: { min: 0, max: 110 }, fat: { min: 5, max: 100 } }, defaults);
  assertEqual(Object.keys(moved).sort(), ['carbs', 'fat']);
  assertEqual(moved.carbs.max, 20, 'the lowered maximum is the limit');
  assertEqual(moved.carbs.min, -Infinity, 'the minimum nobody touched is no limit');
  assertEqual(moved.fat.min, 5);
  assertEqual(moved.fat.max, Infinity);
  // Restricting the nutrient list ignores keys outside it.
  assertEqual(Object.keys(movedThresholds({ carbs: { min: 0, max: 20 }, junk: { min: 1, max: 2 } }, defaults, ['carbs', 'protein'])),
    ['carbs']);
  // A nutrient with no known default counts as moved rather than being dropped silently.
  assertEqual(movedThresholds({ iron: { min: 1, max: 5 } }, defaults), { iron: { min: 1, max: 5 } });
  assertEqual(movedThresholds({ iron: { min: 1, max: 5 } }, null), { iron: { min: 1, max: 5 } }, 'no defaults at all');
});

test('movedThresholds: a slider at its default or wider is not moved', () => {
  const defaults = { calories: { min: 0, max: 2000 }, protein: { min: 0, max: 110 } };
  /* A meal of the user's own larger than the slider stretches the track and a
   * handle resting at its end follows it out. Nobody moved that slider. */
  const stretched = { calories: { min: 0, max: 2650 }, protein: { min: 0, max: 110 } };
  assertEqual(movedThresholds(stretched, defaults), null, 'a stretched maximum');
  assertEqual(movedThresholds({ calories: { min: -5, max: 2000 } }, defaults), null, 'a minimum below the default');
  assertEqual(movedThresholds({ calories: { min: 0, max: 2000 - 1e-9 } }, defaults), null, 'within rounding of the default');

  // One handle moved on a stretched slider: only that handle limits anything.
  const raised = movedThresholds({ calories: { min: 300, max: 2650 } }, defaults);
  assertEqual(raised.calories.min, 300);
  assertEqual(raised.calories.max, Infinity, 'the stretched end hides nothing');
  assertEqual(outsideThresholds({ calories: 3000 }, raised, 1), false, 'a value past the stretched end stays');
  assertEqual(outsideThresholds({ calories: 200 }, raised, 1), true, 'a value under the raised minimum goes');

  // The untouched end of a slider is the end of its track, not a ceiling.
  const min30 = movedThresholds({ protein: { min: 30, max: 110 } }, defaults);
  assertEqual(outsideThresholds({ protein: 120 }, min30, 1), false, 'above the default maximum, which nobody set');
  assertEqual(outsideThresholds({ protein: 29 }, min30, 1), true);
  const both = movedThresholds({ protein: { min: 30, max: 60 } }, defaults);
  assertEqual([both.protein.min, both.protein.max], [30, 60]);
  assertEqual(outsideThresholds({ protein: 61 }, both, 1), true);
});

test('movedThresholds and scoredNutrients agree on which handles are in play', () => {
  const defaults = {};
  for (const nutrient of NUTRIENT_FIELDS) defaults[nutrient] = { min: 0, max: 100 };
  const windows = [
    { min: 0, max: 100 }, { min: 0, max: 140 }, { min: -10, max: 100 },
    { min: 0, max: 100 - 5e-7 }, { min: 5e-7, max: 100 },
    { min: 10, max: 100 }, { min: 0, max: 60 }, { min: 10, max: 60 },
    { min: 10, max: 140 }, { min: -10, max: 60 },
  ];
  for (const window of windows) {
    for (const nutrient of NUTRIENT_FIELDS) {
      const thresholds = { ...defaults, [nutrient]: window };
      const moved = movedThresholds(thresholds, defaults, NUTRIENT_FIELDS);
      const scored = scoredNutrients(thresholds, defaults);
      const label = `${nutrient} ${JSON.stringify(window)}`;
      assertEqual(moved ? Object.keys(moved) : [], scored.map(s => s.nutrient), `${label}: same nutrients`);
      if (!moved) continue;
      const sides = (Number.isFinite(moved[nutrient].min) ? 'min' : '') + (Number.isFinite(moved[nutrient].max) ? 'max' : '');
      assertEqual(sides, { higher: 'min', lower: 'max', target: 'minmax' }[scored[0].mode], `${label}: same handles`);
    }
  }
});

test('outsideThresholds tests the scaled value, with room for float noise', () => {
  const slots = { protein: { min: 30, max: 110 } };
  // 12 g per 100 g at a 300 g serving is 36 g: inside per serving, outside per 100 g.
  const meal = { protein: 12 };
  assertEqual(outsideThresholds(meal, slots, 3), false);
  assertEqual(outsideThresholds(meal, slots, 1), true);
  assertEqual(outsideThresholds(meal, null, 1), false, 'no moved slider');
  // Olive oil: 100 g fat per 100 g × 0.14 = 14.000000000000002.
  const oil = { fat: 100 };
  assert(100 * 0.14 > 14, 'the product really is above 14');
  assertEqual(outsideThresholds(oil, { fat: { min: 0, max: 14 } }, 0.14), false);
  assertEqual(outsideThresholds(oil, { fat: { min: 0, max: 13.9 } }, 0.14), true);
  assertEqual(outsideThresholds({}, { fat: { min: 1, max: 10 } }, 1), true, 'a missing value counts as zero');
});

test("rebaseUntouchedThresholds: a side resting at a default of its day moves to today's", () => {
  const presets = { iron: { min: 0, max: 100 }, protein: { min: 0, max: 110 }, calories: { min: 0, max: 1000 } };
  const defaults = { iron: { min: 0, max: 124 }, protein: { min: 0, max: 110 }, calories: { min: 0, max: 1000 } };
  // What the version before this one saved for an untouched iron slider.
  assertEqual(rebaseUntouchedThresholds({ iron: { min: 0, max: 100 } }, defaults, presets),
    { iron: { min: 0, max: 124 } }, 'iron 0-100 is no limit once the default is 0-124');
  assertEqual(movedThresholds(rebaseUntouchedThresholds({ iron: { min: 0, max: 100 } }, defaults, presets), defaults, ['iron']),
    null, 'and so nothing reads as moved');
  assertEqual(rebaseUntouchedThresholds({ iron: { min: 5, max: 100 } }, defaults, presets),
    { iron: { min: 5, max: 124 } }, 'a raised minimum stays, only the resting maximum moves');
  assertEqual(rebaseUntouchedThresholds({ iron: { min: 0, max: 40 } }, defaults, presets),
    { iron: { min: 0, max: 40 } }, 'a lowered maximum is a limit and stays');
  assertEqual(rebaseUntouchedThresholds({ iron: { min: 0, max: 150 } }, defaults, presets),
    { iron: { min: 0, max: 150 } }, "a handle further out than today's default (a stretched track) stays");
  assertEqual(rebaseUntouchedThresholds({ protein: { min: 0, max: 86 } }, defaults, presets),
    { protein: { min: 0, max: 86 } }, 'without earlier rests, a maximum inside the preset is a limit');
  assertEqual(rebaseUntouchedThresholds({ protein: { min: 0, max: 86 } }, defaults, presets, { protein: { max: 86 } }),
    { protein: { min: 0, max: 110 } }, 'a maximum where an earlier version rested is moved');
  assertEqual(rebaseUntouchedThresholds({ protein: { min: 0, max: 85 } }, defaults, presets, { protein: { max: 86 } }),
    { protein: { min: 0, max: 85 } }, 'one step away from that rest is a limit');
  const odd = { sugar: { min: 0, max: 5 }, iron: { min: 'x', max: 100 } };
  assertEqual(rebaseUntouchedThresholds(odd, defaults, presets), odd, 'unknown and malformed entries are left as they are');
  assertEqual(rebaseUntouchedThresholds(null, defaults, presets), null);
});

test('dietCuisinePasses: ticked cuisines are alternatives; AND joins diets and the cuisine group', () => {
  const both = { diets: [], cuisines: ['Italian', 'Thai'] };
  for (const match of ['all', 'any']) {
    assert(dietCuisinePasses([], 'Italian', both, { match }), `${match}: an Italian meal passes with Italian and Thai ticked`);
    assert(dietCuisinePasses([], 'Thai', both, { match }), `${match}: so does a Thai meal`);
    assert(!dietCuisinePasses([], 'Greek', both, { match }), `${match}: a Greek one does not`);
    assert(!dietCuisinePasses([], '', both, { match }), `${match}: nor one with no cuisine`);
  }
  const ketoItalianThai = { diets: ['keto'], cuisines: ['Italian', 'Thai'] };
  assert(dietCuisinePasses(['keto'], 'Thai', ketoItalianThai, { match: 'all' }), 'AND: keto and one of the cuisines');
  assert(!dietCuisinePasses([], 'Thai', ketoItalianThai, { match: 'all' }), 'AND: the cuisine alone is not enough');
  assert(!dietCuisinePasses(['keto'], 'Greek', ketoItalianThai, { match: 'all' }), 'AND: the diet alone is not enough');
  assert(dietCuisinePasses([], 'Thai', ketoItalianThai, { match: 'any' }), 'OR: the cuisine alone is enough');
  assert(dietCuisinePasses(['keto'], 'Greek', ketoItalianThai, { match: 'any' }), 'OR: the diet alone is enough');
  assert(dietCuisinePasses(['keto', 'paleo'], 'Greek', { diets: ['keto', 'paleo'], cuisines: [] }, { match: 'all' }),
    'AND: every ticked diet');
  assert(!dietCuisinePasses(['keto'], 'Greek', { diets: ['keto', 'paleo'], cuisines: [] }, { match: 'all' }), 'AND: one diet missing');
  // Scope 'all': nothing outside the selection, per side that has one.
  assert(!dietCuisinePasses(['keto', 'paleo'], 'Thai', ketoItalianThai, { match: 'any', scope: 'all' }), 'an extra diet');
  assert(!dietCuisinePasses(['keto'], 'Greek', ketoItalianThai, { match: 'any', scope: 'all' }), 'an extra cuisine');
  assert(dietCuisinePasses(['keto'], '', ketoItalianThai, { match: 'any', scope: 'all' }), 'no cuisine is no extra');
  assert(dietCuisinePasses(['keto'], 'Greek', { diets: ['keto'], cuisines: [] }, { match: 'all', scope: 'all' }),
    'ticking only a diet forbids no cuisine');
  assert(dietCuisinePasses(['vegan'], 'Greek', { diets: [], cuisines: [] }, {}), 'nothing ticked passes everything');
});
