import { test, assert, assertEqual } from '../lib/harness.js';
import {
  CONTAINS_TAGS, DIETARY_RESTRICTIONS, excludedTagsFor, isRestricted,
  passingIngredientIds, groupedRestrictions, containsTagText,
} from '../../src/core/restrictions.js';
import { inactiveReasons, setInactiveReasonContext } from '../../src/core/inactive-reasons.js';
import { mealRestrictionStatus } from '../../src/core/meal-rules.js';
import { KETO_DEFAULTS, RULE_FILTERS } from '../../src/core/keto.js';

test('gelatin is a restriction tag and Halal excludes it', () => {
  assert(CONTAINS_TAGS.includes('gelatin'), 'gelatin is in the tag vocabulary');
  assertEqual([...excludedTagsFor(['halal'])].sort(), ['alcohol', 'gelatin', 'halal_disputed_animal', 'pork']);
  assert(CONTAINS_TAGS.includes('halal_disputed_animal'), 'frog and alligator have a tag Halal can hide them by');
  assert(isRestricted({ contains: ['meat', 'halal_disputed_animal'] }, excludedTagsFor(['halal'])), 'Halal hides it');
  assert(!isRestricted({ contains: ['meat', 'halal_disputed_animal'] }, excludedTagsFor(['kosher'])), 'Kosher does not');
  assert(isRestricted({ contains: ['gelatin'] }, excludedTagsFor(['halal'])), 'a gelatin item is hidden under Halal');
  assert(!isRestricted({ contains: ['gelatin'] }, excludedTagsFor(['kosher'])), 'Kosher leaves gelatin alone');
});

test('every restriction says what it checks and what it does not', () => {
  for (const restriction of DIETARY_RESTRICTIONS) {
    assert(typeof restriction.note === 'string' && restriction.note.trim().length > 20,
      `${restriction.key} has a note`);
    assert(/[.!]$/.test(restriction.note.trim()), `${restriction.key}: the note is a sentence`);
    for (const tag of restriction.excludes) {
      assert(CONTAINS_TAGS.includes(tag), `${restriction.key} excludes a known tag (${tag})`);
    }
  }
  const halal = DIETARY_RESTRICTIONS.find(r => r.key === 'halal');
  assert(/pork/i.test(halal.note) && /alcohol/i.test(halal.note) && /gelatin/i.test(halal.note),
    'the Halal note names pork, alcohol and gelatin');
  assert(/slaughter/i.test(halal.note) && /certif/i.test(halal.note),
    'the Halal note says slaughter and certification are not checked');
  // Kosher hides two tags; the kind of animal, bird or fish is what a reader most expects it to cover.
  const kosher = DIETARY_RESTRICTIONS.find(r => r.key === 'kosher');
  assert(/\bonly\b/i.test(kosher.note.split(';')[0]), 'the Kosher note says it hides pork and shellfish only');
  assert(/animals/i.test(kosher.note) && /\bfish\b/i.test(kosher.note.split(';')[1] || ''),
    'the Kosher note says which animals and fish are kosher is not checked');
  assert(/only/i.test(kosher.label), `the Kosher label says it is partial ("${kosher.label}")`);
  for (const restriction of DIETARY_RESTRICTIONS.filter(r => r.group === 'Allergy')) {
    assert(/not a guarantee/i.test(restriction.note), `${restriction.key}: the note says it is not a guarantee`);
  }
});

/* How each tag is put into words in a note. */
const TAG_WORDING = {
  meat: /\bmeat\b/i, pork: /\bpork\b/i, fish: /\bfish\b/i, shellfish: /\bshellfish\b/i,
  gelatin: /\bgelatin\b/i, animal_byproduct: /\bby-products?\b/i, dairy: /\bdairy\b/i,
  eggs: /\beggs?\b/i, honey: /\bhoney\b/i, gluten: /\bgluten\b/i, tree_nut: /\btree nuts?\b/i,
  peanut: /\bpeanuts?\b/i, soy: /\bsoy\b/i, sesame: /\bsesame\b/i, alcohol: /\balcohol\b/i,
  caffeine: /\b(caffeine|coffee)\b/i, halal_disputed_animal: /\bfrog\b.*\balligator\b/i,
};

test('a restriction note names everything the restriction hides, and nothing it does not', () => {
  for (const restriction of DIETARY_RESTRICTIONS) {
    // What the note says is hidden: its text up to the first semicolon, less
    // anything it says is kept.
    const hides = restriction.note.split(';')[0].split(/,? and keeps /)[0];
    for (const tag of restriction.excludes) {
      assert(TAG_WORDING[tag], `there is a wording for the tag ${tag}`);
      assert(TAG_WORDING[tag].test(hides), `${restriction.key}: the note says it hides ${tag} ("${hides}")`);
    }
    for (const tag of Object.keys(TAG_WORDING)) {
      if (restriction.excludes.includes(tag)) continue;
      assert(!TAG_WORDING[tag].test(hides), `${restriction.key}: the note does not claim to hide ${tag} ("${hides}")`);
    }
  }
  const pescatarian = DIETARY_RESTRICTIONS.find(r => r.key === 'pescatarian');
  assert(/keeps fish and shellfish/i.test(pescatarian.note), 'the Pescatarian note says fish and shellfish stay');
  assert(!pescatarian.excludes.includes('fish') && !pescatarian.excludes.includes('shellfish'));
});

test('Vegetarian, Vegan and Pescatarian hide what is tagged pork or gelatin and nothing else', () => {
  const lookups = (keys) => ({
    excludedTags: excludedTagsFor(keys),
    ingredientById: new Map([
      ['lardon', { id: 'lardon', name: 'Lardon', contains: ['pork'] }],
      ['jelly', { id: 'jelly', name: 'Jelly', contains: ['gelatin'] }],
      ['cod', { id: 'cod', name: 'Cod', contains: ['fish'] }],
      ['rice', { id: 'rice', name: 'Rice', contains: [] }],
    ]),
  });
  for (const key of ['vegetarian', 'vegan', 'pescatarian']) {
    const tags = excludedTagsFor([key]);
    assert(tags.has('pork') && tags.has('gelatin'), `${key} excludes pork and gelatin`);
    assert(isRestricted({ contains: ['pork'] }, tags), `${key}: a food tagged pork alone is hidden`);
    assert(isRestricted({ contains: ['gelatin'] }, tags), `${key}: a food tagged gelatin alone is hidden`);
    assert(!isRestricted({ contains: ['gluten', 'soy'] }, tags), `${key}: unrelated tags pass`);

    // A meal that says so on its own record, without meat or animal_byproduct.
    for (const tag of ['pork', 'gelatin']) {
      const marked = mealRestrictionStatus({ id: 'm', contains: [tag], example_ingredients: ['rice'] }, null, lookups([key]));
      assert(marked.hidden, `${key}: a meal marked ${tag} is hidden`);
    }
    // A meal that lists such an ingredient.
    assert(mealRestrictionStatus({ id: 'm', example_ingredients: ['rice', 'lardon'] }, null, lookups([key])).hidden,
      `${key}: a meal that lists a pork ingredient is hidden`);
    assert(mealRestrictionStatus({ id: 'm', example_ingredients: ['jelly'] }, null, lookups([key])).hidden,
      `${key}: a meal that lists a gelatin ingredient is hidden`);
    assert(!mealRestrictionStatus({ id: 'm', example_ingredients: ['rice'] }, null, lookups([key])).hidden,
      `${key}: a plain meal stays`);
  }
  // Fish stays for a pescatarian and goes for the other two.
  const fishMeal = { id: 'm', example_ingredients: ['cod', 'rice'] };
  assert(!mealRestrictionStatus(fishMeal, null, lookups(['pescatarian'])).hidden, 'pescatarian keeps a fish meal');
  assert(mealRestrictionStatus(fishMeal, null, lookups(['vegetarian'])).hidden, 'vegetarian hides it');
  // The allergy and religious restrictions are as they were.
  assertEqual([...excludedTagsFor(['kosher'])].sort(), ['pork', 'shellfish']);
  assertEqual([...excludedTagsFor(['gluten_free'])], ['gluten']);
});

test('a reason names a tag in words, never by its name in the data', () => {
  for (const tag of CONTAINS_TAGS) {
    assert(!/_/.test(containsTagText(tag)), `${tag} reads as words ("${containsTagText(tag)}")`);
  }
  assertEqual(containsTagText('tree_nut'), 'tree nut');
  assert(/schools of law/.test(containsTagText('halal_disputed_animal')), 'the disputed-animal tag gets words of its own');

  // On a hidden food ...
  setInactiveReasonContext(null);
  const frog = { id: 'frog-legs', name: 'Frog legs', contains: ['meat', 'halal_disputed_animal'] };
  assertEqual(inactiveReasons(frog, { restrictions: ['halal'] }),
    ['Restricted by: Halal (contains an animal the schools of law differ on)']);
  assertEqual(inactiveReasons({ id: 'almond', name: 'Almond', contains: ['tree_nut'] }, { restrictions: ['tree_nut_free'] }),
    ['Restricted by: Tree-nut allergy (contains tree nut)']);
  // ... and on a hidden meal, by its own mark or by a food it lists.
  const lookups = {
    excludedTags: excludedTagsFor(['halal', 'vegan']),
    ingredientById: new Map([['frog-legs', frog], ['lard', { id: 'lard', name: 'Lard', contains: ['pork', 'animal_byproduct'] }]]),
  };
  const marked = mealRestrictionStatus({ id: 'm', contains: ['halal_disputed_animal'], example_ingredients: ['lard'] }, null, lookups);
  assert(marked.hidden, 'the meal is hidden');
  assert(!/_/.test(marked.reasons.join('; ')), `no data name in: ${marked.reasons.join('; ')}`);
  assert(/schools of law/.test(marked.reasons.join('; ')), `the mark is said in words: ${marked.reasons.join('; ')}`);
});

test('restriction keys are unique and the grouping covers all of them', () => {
  const keys = DIETARY_RESTRICTIONS.map(r => r.key);
  assertEqual(new Set(keys).size, keys.length);
  const grouped = groupedRestrictions().flatMap(g => g.items.map(r => r.key));
  assertEqual(grouped.sort(), keys.slice().sort());
});

test('passingIngredientIds: null without restrictions, otherwise the unrestricted ids', () => {
  const foods = [
    { id: 'ham', contains: ['meat', 'pork'] },
    { id: 'jelly', contains: ['gelatin'] },
    { id: 'rice', contains: [] },
    { id: 'bare' },
  ];
  assertEqual(passingIngredientIds(foods, []), null);
  assertEqual([...passingIngredientIds(foods, ['halal'])], ['rice', 'bare']);
});

/* ---- inactiveReasons ---- */

const EGG = { id: 'egg', name: 'Egg', contains: ['eggs'], calories: 143, protein: 12.6, carbs: 0.7 };

test('inactiveReasons: the three ingredient-level reasons are unchanged', () => {
  setInactiveReasonContext(null);
  assertEqual(inactiveReasons(EGG, {}), []);
  assertEqual(inactiveReasons(null, {}), []);
  assertEqual(
    inactiveReasons(EGG, { ingredientFilter: { excludedIds: ['egg'] } }),
    ['Hidden by the ingredient filter'],
  );
  assertEqual(
    inactiveReasons(EGG, { restrictions: ['vegan', 'egg_free'] }),
    ['Restricted by: Vegan (contains eggs); Egg allergy (contains eggs)'],
  );
  const out = inactiveReasons(EGG, {
    thresholds: { protein: { min: 20, max: 110 }, calories: { min: 0, max: 1000 } },
    nutrientDefaults: { protein: { min: 0, max: 110 }, calories: { min: 0, max: 1000 } },
  });
  assertEqual(out.length, 1);
  assert(/^Outside threshold range: Protein .* below min/.test(out[0]), out[0]);
});

test('inactiveReasons: only a handle the user moved is given as a reason', () => {
  setInactiveReasonContext(null);
  const defaults = { calories: { min: 0, max: 100 }, protein: { min: 0, max: 10 } };
  // A slider stretched past its default by a large meal of the user's own.
  assertEqual(inactiveReasons(EGG, { thresholds: { calories: { min: 0, max: 130 } }, nutrientDefaults: defaults }), [],
    'a window wider than the default hides nothing, so it explains nothing');
  // Minimum raised; the maximum is where the slider rests and is no ceiling.
  assertEqual(inactiveReasons(EGG, { thresholds: { protein: { min: 5, max: 10 } }, nutrientDefaults: defaults }), [],
    'above an untouched maximum');
  const below = inactiveReasons(EGG, { thresholds: { protein: { min: 20, max: 10 + 30 } }, nutrientDefaults: defaults });
  assertEqual(below.length, 1);
  assert(/Protein .* below min/.test(below[0]), below[0]);
  const above = inactiveReasons(EGG, { thresholds: { calories: { min: 0, max: 90 } }, nutrientDefaults: defaults });
  assert(above.length === 1 && /Calories .* above max/.test(above[0]), JSON.stringify(above));
  // Without defaults every threshold is taken as written, as before.
  assertEqual(inactiveReasons(EGG, { thresholds: { calories: { min: 0, max: 130 } } }).length, 1);
});

test('inactiveReasons: a failed rule filter is named with its rule', () => {
  const reasons = inactiveReasons({ id: 'sugar', name: 'White sugar' }, {
    context: { level: 'individual', causes: ['rule'], failedRules: ['keto'], ketoSettings: KETO_DEFAULTS },
  });
  assertEqual(reasons.length, 1);
  assert(reasons[0].includes(RULE_FILTERS.keto.label), reasons[0]);
  assert(reasons[0].includes(RULE_FILTERS.keto.describe(KETO_DEFAULTS)), 'the reason carries the rule text');
});

test('inactiveReasons: without a context the rule filters are tested on the item itself', () => {
  setInactiveReasonContext(null);
  const sugar = { id: 'white-sugar', name: 'White sugar', category: 'Sugar & sweeteners', carbs: 100, fiber: 0, serving_grams: 4 };
  const egg = { id: 'egg', name: 'Egg', category: 'Eggs', carbs: 0.7, fiber: 0, serving_grams: 50 };
  assertEqual(inactiveReasons(egg, { ruleFilters: ['keto', 'low-carb'] }), []);
  const reasons = inactiveReasons(sugar, { ruleFilters: ['keto', 'low-carb'] });
  assertEqual(reasons.length, 2);
  assert(reasons[0].includes('Keto') && reasons[1].includes('Low-carb'), JSON.stringify(reasons));

  const pasta = { id: 'pasta', name: 'Pasta', category: 'Meal', carbs: 25, fiber: 1, serving_grams: 300, isEstimate: false };
  assertEqual(inactiveReasons(pasta, { ruleFilters: ['keto'] }).length, 1, 'a meal is judged by the meal rule');
  // 15 g net carbs per serving: over the default 10 g, inside a 20 g setting.
  const stew = { id: 'stew', name: 'Stew', category: 'Meal', carbs: 5, fiber: 0, serving_grams: 300, isEstimate: false };
  assertEqual(inactiveReasons(stew, { ruleFilters: ['keto'] }).length, 1);
  assertEqual(inactiveReasons(stew, { ruleFilters: ['keto'], ketoSettings: { perMealNetCarbs: 20 } }), []);
  assertEqual(inactiveReasons(sugar, { ruleFilters: ['no-such-rule'] }), [], 'unknown keys are ignored');
});

test('inactiveReasons: a restricted meal names the ingredient that restricts it', () => {
  const meal = { id: 'cobb', name: 'Cobb salad', category: 'Meal' };
  const reasons = inactiveReasons(meal, {
    restrictions: ['halal'],
    context: {
      level: 'meal',
      causes: ['restriction'],
      mealRestriction: { hidden: true, reasons: ['Lists Bacon (pork)'], soft: [] },
    },
  });
  assertEqual(reasons, ['Restricted: Lists Bacon (pork)']);
});

test('inactiveReasons: category exclusion and unchecked ingredients at Meals level', () => {
  const meal = { id: 'toast', name: 'Toast', category: 'Meal' };
  const reasons = inactiveReasons(meal, {
    context: {
      level: 'meal',
      causes: ['category-excluded', 'ingredient-unchecked'],
      excludedCategories: ['Bread & rolls'],
      uncheckedIngredients: ['White bread', 'Butter'],
    },
  });
  assert(reasons.some(r => r.includes('excluded category') && r.includes('Bread & rolls')), JSON.stringify(reasons));
  assert(reasons.some(r => r.includes('unchecked ingredient') && r.includes('White bread') && r.includes('Butter')), JSON.stringify(reasons));
});

test('inactiveReasons: a meal is not blamed on an ingredient that shares its id', () => {
  // Four shipped meals have the same id as an ingredient (soba-noodles, …).
  const meal = { id: 'soba-noodles', name: 'Soba noodles', category: 'Meal' };
  const reasons = inactiveReasons(meal, {
    ingredientFilter: { excludedIds: ['soba-noodles'] },
    context: { level: 'meal', causes: [] },
  });
  assertEqual(reasons, []);
});

test('inactiveReasons: every other filter family gets a plain sentence', () => {
  const item = { id: 'x', name: 'X' };
  for (const cause of ['category-filter', 'food-group-filter', 'tag-filter', 'diet-cuisine', 'legend', 'members', 'ingredient-filter']) {
    const reasons = inactiveReasons(item, { context: { level: 'category', causes: [cause] } });
    assertEqual(reasons.length, 1, cause);
    assert(reasons[0].length > 10, `${cause}: ${reasons[0]}`);
  }
  assertEqual(inactiveReasons(item, { context: { level: 'category', causes: ['threshold'] } }), [],
    'thresholds are explained by the range check, not twice');
});

test('inactiveReasons: the registered provider supplies the context when the caller passes none', () => {
  const seen = [];
  setInactiveReasonContext((item) => {
    seen.push(item.id);
    return { level: 'individual', causes: ['legend'] };
  });
  try {
    assertEqual(inactiveReasons({ id: 'kale', name: 'Kale' }, {}).length, 1);
    assertEqual(seen, ['kale']);
    // An explicit context (even null) wins over the provider.
    assertEqual(inactiveReasons({ id: 'kale', name: 'Kale' }, { context: null }), []);
  } finally {
    setInactiveReasonContext(null);
  }
});

test('inactiveReasons: a provider that throws does not break the caller', () => {
  setInactiveReasonContext(() => { throw new Error('boom'); });
  try {
    assertEqual(inactiveReasons(EGG, { ingredientFilter: { excludedIds: ['egg'] } }), ['Hidden by the ingredient filter']);
  } finally {
    setInactiveReasonContext(null);
  }
});
