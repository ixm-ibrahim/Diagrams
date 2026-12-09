/* Presets and slider-bound helpers of the Nutrient thresholds section.
 *
 * These are pure functions exported by src/ui/nutrient-thresholds.js. That
 * module (and what it imports) never touches Three.js, so it loads on the
 * unit page like the src/core modules do. */

import { test, assert, assertEqual, loadData } from '../lib/harness.js';
import {
  PRESETS, presetConstraints, presetLabel, describePreset, unitPhrase,
  applyPresetConstraints, fitThresholdToBounds,
} from '../../src/ui/nutrient-thresholds.js';
import { RULE_FILTERS, RULE_FILTER_KEYS, KETO_DEFAULTS, resolveKetoSettings } from '../../src/core/keto.js';
import { NUTRIENT_FIELDS, NUTRIENT_META, deriveNutrients, servingGramsFor } from '../../src/data/schema.js';

const rangePresets = PRESETS.filter(p => !p.rule);
const rulePresets = PRESETS.filter(p => p.rule);

/* One constraint of a preset as { nutrient, side, value }; every range preset
 * constrains a single nutrient on a single side. */
function single(constraints) {
  const entries = Object.entries(constraints);
  assertEqual(entries.length, 1, 'one nutrient per preset');
  const [nutrient, c] = entries[0];
  const sides = Object.keys(c);
  assertEqual(sides.length, 1, `${nutrient}: one side`);
  return { nutrient, side: sides[0], value: c[sides[0]] };
}

test('Keto and Low-carb are rule presets, one for each rule filter', () => {
  assertEqual(rulePresets.map(p => p.rule).sort(), [...RULE_FILTER_KEYS].sort());
  for (const preset of rulePresets) {
    assert(RULE_FILTERS[preset.rule], `${preset.key} names an existing rule`);
    assertEqual(presetLabel(preset.key), RULE_FILTERS[preset.rule].label);
    for (const unit of ['100g', 'serving']) {
      assertEqual(presetConstraints(preset.key, unit), null, `${preset.key} moves no slider (${unit})`);
    }
  }
  assertEqual(presetConstraints('no-such-preset', '100g'), null);
});

test('every range preset has its own number per 100g, per serving and per meal serving', () => {
  assert(rangePresets.length >= 6, 'the six range presets are still there');
  for (const preset of rangePresets) {
    const sets = [preset.per100g, preset.perServing, preset.perServingMeal].map(single);
    for (const s of sets) {
      assert(NUTRIENT_FIELDS.includes(s.nutrient), `${preset.key}: ${s.nutrient} is a slider nutrient`);
      assert(s.side === 'min' || s.side === 'max', `${preset.key}: min or max`);
      assert(Number.isFinite(s.value) && s.value > 0, `${preset.key}: a positive number`);
      assertEqual(s.nutrient, sets[0].nutrient, `${preset.key}: same nutrient in every unit`);
      assertEqual(s.side, sets[0].side, `${preset.key}: same side in every unit`);
    }
    // A meal serving is several times a single food's, so its number is larger.
    assert(sets[2].value > sets[1].value, `${preset.key}: the meal number is above the single-food number`);
  }
});

test('presetConstraints selects by unit, and by view level only per serving', () => {
  for (const preset of rangePresets) {
    for (const level of ['individual', 'category', 'meal']) {
      assertEqual(presetConstraints(preset.key, '100g', level), preset.per100g, `${preset.key} per 100g at ${level}`);
    }
    assertEqual(presetConstraints(preset.key, 'serving', 'individual'), preset.perServing);
    assertEqual(presetConstraints(preset.key, 'serving', 'category'), preset.perServing);
    assertEqual(presetConstraints(preset.key, 'serving', 'meal'), preset.perServingMeal);
    assertEqual(presetConstraints(preset.key, 'serving'), preset.perServing, 'level defaults to single foods');
    assertEqual(presetConstraints(preset.key, undefined), preset.per100g, 'an unknown unit means per 100g');
  }
});

test('each range preset is a real filter in both units on the live ingredient list', async () => {
  const ingredients = await loadData('src/data/ingredients.json');
  ingredients.forEach(deriveNutrients);
  const passes = (value, c) => (c.min === undefined || value >= c.min) && (c.max === undefined || value <= c.max);
  for (const preset of rangePresets) {
    for (const unit of ['100g', 'serving']) {
      const { nutrient } = single(presetConstraints(preset.key, unit, 'individual'));
      const c = presetConstraints(preset.key, unit, 'individual')[nutrient];
      const kept = ingredients.filter(item => {
        const scale = unit === 'serving' ? servingGramsFor(item) / 100 : 1;
        return passes((item[nutrient] || 0) * scale, c);
      }).length;
      const share = kept / ingredients.length;
      // Neither "hides nearly everything" nor "hides nearly nothing".
      assert(share > 0.02 && share < 0.98,
        `${preset.key} ${unitPhrase(unit)} keeps ${kept} of ${ingredients.length} ingredients`);
    }
  }
});

test('the tooltip is worded for the unit and level in use and names the other unit too', () => {
  for (const preset of rangePresets) {
    const { nutrient } = single(preset.per100g);
    const label = NUTRIENT_META[nutrient].label;
    const per100g = describePreset(preset.key, { unit: '100g', level: 'individual' });
    const perServing = describePreset(preset.key, { unit: 'serving', level: 'individual' });
    const perMeal = describePreset(preset.key, { unit: 'serving', level: 'meal' });
    for (const text of [per100g, perServing, perMeal]) {
      assert(text.startsWith(label), `${preset.key}: starts with the nutrient ("${text}")`);
      assert(text.includes('per 100g') && text.includes('per serving'), `${preset.key}: names both units`);
    }
    assert(per100g.indexOf('per 100g') < per100g.indexOf('per serving'), `${preset.key}: per 100g first when that is the unit`);
    assert(perServing.indexOf('per serving') < perServing.indexOf('per 100g'), `${preset.key}: per serving first when that is the unit`);
    const format = NUTRIENT_META[nutrient].format;
    assert(per100g.includes(format(single(preset.per100g).value)), `${preset.key}: shows the per-100g number`);
    assert(perServing.includes(format(single(preset.perServing).value)), `${preset.key}: shows the per-serving number`);
    assert(perMeal.includes(format(single(preset.perServingMeal).value)), `${preset.key}: shows the meal number at Meals level`);
  }
  assertEqual(unitPhrase('serving'), 'per serving');
  assertEqual(unitPhrase('100g'), 'per 100g');
  assertEqual(unitPhrase(undefined), 'per 100g');
});

test('a rule preset is described by the rule itself, with the saved keto settings', () => {
  for (const preset of rulePresets) {
    const rule = RULE_FILTERS[preset.rule];
    const defaults = describePreset(preset.key, { unit: 'serving' });
    assert(defaults.startsWith(rule.describe(KETO_DEFAULTS)), `${preset.key}: default limits`);
    const saved = { perMealNetCarbs: KETO_DEFAULTS.perMealNetCarbs + 7, perItemNetCarbs: KETO_DEFAULTS.perItemNetCarbs + 2 };
    const custom = describePreset(preset.key, { unit: '100g', ketoSettings: saved });
    assert(custom.startsWith(rule.describe(resolveKetoSettings(saved))), `${preset.key}: saved limits`);
    assert(custom !== defaults, `${preset.key}: the text follows the settings`);
  }
  assertEqual(describePreset('no-such-preset'), '');
});

test('narrowest: a preset can only tighten a slider', () => {
  const defaults = { protein: { min: 0, max: 110 }, calories: { min: 0, max: 1000 } };
  const start = { protein: { min: 0, max: 110 }, calories: { min: 0, max: 1000 } };
  const high = applyPresetConstraints(start, { protein: { min: 15 } }, { mode: 'narrowest', defaults });
  assertEqual(high, { protein: { min: 15, max: 110 }, calories: { min: 0, max: 1000 } });
  assertEqual(start.protein.min, 0, 'the input is not modified');
  // A stricter value already set by the user survives a looser preset.
  const strict = applyPresetConstraints({ ...start, protein: { min: 30, max: 110 } }, { protein: { min: 15 } }, { defaults });
  assertEqual(strict.protein, { min: 30, max: 110 });
  const low = applyPresetConstraints({ ...start, calories: { min: 0, max: 90 } }, { calories: { max: 150 } }, { defaults });
  assertEqual(low.calories, { min: 0, max: 90 });
});

test('widest: sets an untouched slider, and only loosens one that was moved', () => {
  const defaults = { calories: { min: 0, max: 1000 }, protein: { min: 0, max: 110 } };
  const untouched = { calories: { min: 0, max: 1000 }, protein: { min: 0, max: 110 } };
  const first = applyPresetConstraints(untouched, { calories: { max: 150 } }, { mode: 'widest', defaults });
  assertEqual(first.calories, { min: 0, max: 150 }, 'from a clean start the preset takes effect');
  const looser = applyPresetConstraints(first, { calories: { max: 400 } }, { mode: 'widest', defaults });
  assertEqual(looser.calories, { min: 0, max: 400 }, 'a second, looser preset loosens');
  const kept = applyPresetConstraints(looser, { calories: { max: 150 } }, { mode: 'widest', defaults });
  assertEqual(kept.calories, { min: 0, max: 400 }, 'a stricter preset does not tighten in widest mode');
  const minSide = applyPresetConstraints({ ...untouched, protein: { min: 25, max: 110 } }, { protein: { min: 10 } }, { mode: 'widest', defaults });
  assertEqual(minSide.protein, { min: 10, max: 110 });
  // A maximum the slider was stretched past (a user meal) still counts as untouched.
  const stretched = applyPresetConstraints({ ...untouched, calories: { min: 0, max: 1300 } }, { calories: { max: 150 } }, { mode: 'widest', defaults });
  assertEqual(stretched.calories, { min: 0, max: 150 });
});

test('applyPresetConstraints copes with a contradiction and with a missing or damaged slot', () => {
  const defaults = { protein: { min: 0, max: 110 }, fat: { min: 0, max: 100 } };
  const clash = applyPresetConstraints({ protein: { min: 0, max: 10 } }, { protein: { min: 15 } }, { defaults });
  assert(clash.protein.min <= clash.protein.max, 'min never ends above max');
  const missing = applyPresetConstraints({}, { fat: { max: 3 } }, { defaults });
  assertEqual(missing.fat, { min: 0, max: 3 }, 'a nutrient with no slot starts from its default');
  const damaged = applyPresetConstraints({ fat: { min: 'x', max: null } }, { fat: { max: 3 } }, { defaults });
  assertEqual(damaged.fat, { min: 0, max: 3 });
  const unknown = applyPresetConstraints({}, { fat: { max: 3 } }, { defaults: {} });
  assertEqual(unknown, {}, 'nothing to stack on and no default: the preset is skipped');
  assertEqual(applyPresetConstraints(null, null), {});
});

test('a threshold at the old slider maximum follows the maximum up, but only for the same unit', () => {
  // Same unit, the slider grew because a user meal exceeds the old range.
  assertEqual(fitThresholdToBounds({ min: 0, max: 2000 }, { min: 0, max: 2000 }, { min: 0, max: 2650 }), { min: 0, max: 2650 });
  // A deliberate limit below the old maximum stays where it is.
  assertEqual(fitThresholdToBounds({ min: 0, max: 1200 }, { min: 0, max: 2000 }, { min: 0, max: 2650 }), { min: 0, max: 1200 });
  // Unit round trip: the per-serving slider has the bounds it had before.
  assertEqual(fitThresholdToBounds({ min: 0, max: 1200 }, { min: 0, max: 2000 }, { min: 0, max: 2000 }), { min: 0, max: 1200 });
  // First time a unit is shown there is nothing to compare with.
  assertEqual(fitThresholdToBounds({ min: 0, max: 1200 }, null, { min: 0, max: 2000 }), { min: 0, max: 1200 });
  assertEqual(fitThresholdToBounds({ min: 0, max: 2000 }, null, { min: 0, max: 2650 }), { min: 0, max: 2000 });
});

test('a threshold is pulled back inside a slider that shrank', () => {
  assertEqual(fitThresholdToBounds({ min: 0, max: 2650 }, { min: 0, max: 2650 }, { min: 0, max: 2000 }), { min: 0, max: 2000 });
  assertEqual(fitThresholdToBounds({ min: -5, max: 50 }, null, { min: 0, max: 100 }), { min: 0, max: 50 });
  assertEqual(fitThresholdToBounds({ min: 300, max: 400 }, null, { min: 0, max: 100 }), { min: 100, max: 100 });
});
