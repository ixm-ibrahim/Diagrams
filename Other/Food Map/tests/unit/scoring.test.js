import { test, assert, assertEqual, assertClose, loadData } from '../lib/harness.js';
import {
  isWithinThresholds, thresholdActiveSet,
  scoredNutrients, distanceFromTargets, computeScores,
  COMPOSITE_WEIGHT_MAX, defaultCompositeWeight, compositeWeight,
  nutrientDirections, valueEnvelope, compositeScorer, compositeScore,
} from '../../src/core/scoring.js';
import * as scoringModule from '../../src/core/scoring.js';
import { movedThresholds } from '../../src/core/filters.js';
import { computeRanges } from '../../src/core/normalize.js';
import { scaleForItem } from '../../src/core/unit.js';
import { NUTRIENT_FIELDS, NUTRIENT_DEFAULTS, deriveNutrients } from '../../src/data/schema.js';

/* Slider defaults used by the synthetic cases: every nutrient 0–100. */
function flatDefaults(max = 100) {
  return Object.fromEntries(NUTRIENT_FIELDS.map(n => [n, { min: 0, max }]));
}
/* A copy of `defaults` with some windows replaced. */
function moved(defaults, changes) {
  const out = {};
  for (const n of NUTRIENT_FIELDS) out[n] = { ...defaults[n] };
  for (const [n, window] of Object.entries(changes)) out[n] = { ...out[n], ...window };
  return out;
}
/* An item with every nutrient at `fill`, then the given overrides. */
function item(id, overrides = {}, fill = 0) {
  return { id, ...Object.fromEntries(NUTRIENT_FIELDS.map(n => [n, fill])), ...overrides };
}

let cache = null;
async function ingredients() {
  if (!cache) {
    const list = await loadData('src/data/ingredients.json');
    list.forEach(deriveNutrients);
    cache = list;
  }
  return cache;
}

// --- Score mode ---------------------------------------------------------

test('scoredNutrients: an untouched setup scores nothing', () => {
  const defaults = flatDefaults();
  assertEqual(scoredNutrients(moved(defaults, {}), defaults), []);
  assertEqual(scoredNutrients(null, defaults), []);
  assertEqual(scoredNutrients(moved(defaults, {}), null), []);
});

test('scoredNutrients: reads each moved slider as lower, higher or target', () => {
  const defaults = flatDefaults();
  const thresholds = moved(defaults, {
    carbs: { max: 20 },
    protein: { min: 15 },
    calories: { min: 30, max: 60 },
  });
  const slots = scoredNutrients(thresholds, defaults);
  const byNutrient = Object.fromEntries(slots.map(s => [s.nutrient, s]));
  assertEqual(slots.map(s => s.nutrient).sort(), ['calories', 'carbs', 'protein']);
  assertEqual(byNutrient.carbs, { nutrient: 'carbs', mode: 'lower', min: 0, max: 20 });
  assertEqual(byNutrient.protein, { nutrient: 'protein', mode: 'higher', min: 15, max: 100 });
  assertEqual(byNutrient.calories, { nutrient: 'calories', mode: 'target', min: 30, max: 60 });
});

test('scoredNutrients: a window wider than its default states no preference', () => {
  const defaults = flatDefaults();
  // The sliders stretch when a user meal exceeds the default bound.
  assertEqual(scoredNutrients(moved(defaults, { sodium: { max: 250 } }), defaults), []);
  assertEqual(scoredNutrients(moved(defaults, { sodium: { min: -5 } }), defaults), []);
  // Wider on one side, pulled in on the other: only the pulled-in side counts.
  assertEqual(scoredNutrients(moved(defaults, { sodium: { min: 10, max: 250 } }), defaults)[0].mode, 'higher');
});

test('scoredNutrients: float noise on a handle is not a move, and junk windows are skipped', () => {
  const defaults = flatDefaults();
  assertEqual(scoredNutrients(moved(defaults, { fat: { max: 100 - 1e-9 } }), defaults), []);
  const junk = moved(defaults, {});
  junk.fat = { min: 'a', max: null };
  junk.sugar = null;
  assertEqual(scoredNutrients(junk, defaults), []);
});

test('with defaults and nothing moved, every distance and every score is 0', () => {
  const defaults = flatDefaults();
  const thresholds = moved(defaults, {});
  const items = [item('a', {}, 3), item('b', {}, 97), item('c', { sodium: 99999, iron: 0 }, 50)];
  for (const it of items) {
    assertEqual(distanceFromTargets(it, thresholds, null, 1, { defaults }), 0, it.id);
  }
  const scores = computeScores(items, thresholds, null, null, null, { defaults });
  assertEqual([...scores.values()], [0, 0, 0]);
  assertEqual([...scores.keys()], ['a', 'b', 'c']);
});

test('only the max lowered: lower is better, measured within the window', () => {
  const defaults = flatDefaults();
  const thresholds = moved(defaults, { carbs: { max: 20 } });
  const d = (carbs) => distanceFromTargets(item('x', { carbs }), thresholds, null, 1, { defaults });
  assertEqual(d(0), 0);
  assertClose(d(5), 0.25, 1e-12);
  assertClose(d(20), 1, 1e-12);
  assertClose(d(40), 2, 1e-12, 'outside the window the distance keeps growing');
});

test('only the min raised: higher is better, measured within the window', () => {
  const defaults = flatDefaults();
  const thresholds = moved(defaults, { protein: { min: 20 } });
  const d = (protein) => distanceFromTargets(item('x', { protein }), thresholds, null, 1, { defaults });
  assertEqual(d(100), 0);
  assertClose(d(60), 0.5, 1e-12);
  assertClose(d(20), 1, 1e-12);
  assertEqual(d(140), 0, 'above the window is still as good as it gets');
});

test('both handles moved: distance from the midpoint in half-widths', () => {
  const defaults = flatDefaults();
  const thresholds = moved(defaults, { calories: { min: 30, max: 60 } });
  const d = (calories) => distanceFromTargets(item('x', { calories }), thresholds, null, 1, { defaults });
  assertEqual(d(45), 0);
  assertClose(d(30), 1, 1e-12);
  assertClose(d(60), 1, 1e-12);
  assertClose(d(52.5), 0.5, 1e-12);
});

test('several moved sliders combine as a root mean square; untouched nutrients do not count', () => {
  const defaults = flatDefaults();
  const thresholds = moved(defaults, { carbs: { max: 20 }, protein: { min: 20 } });
  const quiet = item('quiet', { carbs: 10, protein: 60 });
  const loud = item('loud', { carbs: 10, protein: 60, sodium: 100, sugar: 100, calories: 100, iron: 100 });
  const expected = Math.sqrt((0.5 * 0.5 + 0.5 * 0.5) / 2);
  assertClose(distanceFromTargets(quiet, thresholds, null, 1, { defaults }), expected, 1e-12);
  assertClose(distanceFromTargets(loud, thresholds, null, 1, { defaults }), expected, 1e-12);
});

test('the window, not the dataset range, sets the scale', () => {
  const defaults = flatDefaults();
  const thresholds = moved(defaults, { carbs: { max: 20 } });
  const it = item('x', { carbs: 5 });
  const narrow = Object.fromEntries(NUTRIENT_FIELDS.map(n => [n, { min: 0, max: 10 }]));
  const wide = Object.fromEntries(NUTRIENT_FIELDS.map(n => [n, { min: 0, max: 1e6 }]));
  const a = distanceFromTargets(it, thresholds, narrow, 1, { defaults });
  const b = distanceFromTargets(it, thresholds, wide, 1, { defaults });
  assertClose(a, 0.25, 1e-12);
  assertEqual(a, b);
});

test('the per-item scale is applied before measuring', () => {
  const defaults = flatDefaults();
  const thresholds = moved(defaults, { carbs: { max: 20 } });
  // 50 g carbs per 100 g at a 20 g serving is 10 g per serving.
  assertClose(distanceFromTargets(item('x', { carbs: 50 }), thresholds, null, 0.2, { defaults }), 0.5, 1e-12);
});

test('computeScores with defaults: best visible item is 0, worst is 1, order follows the nutrient', () => {
  const defaults = flatDefaults();
  const thresholds = moved(defaults, { carbs: { max: 20 } });
  const items = [item('mid', { carbs: 10 }), item('best', { carbs: 2 }), item('worst', { carbs: 18 })];
  const scores = computeScores(items, thresholds, null, null, null, { defaults });
  assertEqual(scores.get('best'), 0);
  assertEqual(scores.get('worst'), 1);
  assertClose(scores.get('mid'), 0.5, 1e-12);
});

test('computeScores with defaults: hidden items do not set the scale and are clamped', () => {
  const defaults = flatDefaults();
  const thresholds = moved(defaults, { carbs: { max: 20 } });
  const items = [item('a', { carbs: 4 }), item('b', { carbs: 8 }), item('hidden-far', { carbs: 90 }), item('hidden-near', { carbs: 0 })];
  const visible = (it) => !it.id.startsWith('hidden');
  const scores = computeScores(items, thresholds, null, null, visible, { defaults });
  assertEqual(scores.get('a'), 0);
  assertEqual(scores.get('b'), 1);
  assertEqual(scores.get('hidden-far'), 1);
  assertEqual(scores.get('hidden-near'), 0);
});

test('computeScores with defaults uses the per-item scale getter', () => {
  const defaults = flatDefaults();
  const thresholds = moved(defaults, { carbs: { max: 20 } });
  // Denser in carbs per 100 g, but the smaller serving makes it the better fit.
  const items = [
    { ...item('dense-small', { carbs: 60 }), serving_grams: 10 },   // 6 g per serving
    { ...item('light-large', { carbs: 8 }), serving_grams: 200 },   // 16 g per serving
  ];
  const scores = computeScores(items, thresholds, null, it => it.serving_grams / 100, null, { defaults });
  assertEqual(scores.get('dense-small'), 0);
  assertEqual(scores.get('light-large'), 1);
});

test('live data, nothing moved: no ingredient is singled out', async () => {
  const all = await ingredients();
  const ranges = computeRanges(all);
  const defaults = Object.fromEntries(NUTRIENT_FIELDS.map(n => [n, { min: ranges[n].min, max: ranges[n].max }]));
  const scores = computeScores(all, moved(defaults, {}), ranges, null, null, { defaults });
  assertEqual(scores.size, all.length);
  assert([...scores.values()].every(v => v === 0), 'every score is 0 when no slider was moved');
});

test('live data, carbs max lowered: the score ranks by carbs and nothing else', async () => {
  const all = await ingredients();
  const ranges = computeRanges(all);
  const defaults = Object.fromEntries(NUTRIENT_FIELDS.map(n => [n, { min: ranges[n].min, max: ranges[n].max }]));
  const limit = 20;
  const thresholds = moved(defaults, { carbs: { max: limit } });
  const inRange = all.filter(i => i.carbs <= limit);
  assert(inRange.length > 100, `expected plenty of ingredients at or under ${limit} g carbs, got ${inRange.length}`);
  const visible = (it) => it.carbs <= limit;
  const scores = computeScores(all, thresholds, ranges, null, visible, { defaults });
  const byCarbs = [...inRange].sort((a, b) => a.carbs - b.carbs);
  for (let i = 1; i < byCarbs.length; i++) {
    assert(scores.get(byCarbs[i].id) >= scores.get(byCarbs[i - 1].id) - 1e-12,
      `${byCarbs[i].name} (${byCarbs[i].carbs} g) scores below ${byCarbs[i - 1].name} (${byCarbs[i - 1].carbs} g)`);
  }
  assertEqual(scores.get(byCarbs[0].id), 0, 'the lowest-carb ingredient is the best fit');
  assertEqual(scores.get(byCarbs[byCarbs.length - 1].id), 1, 'the highest-carb visible ingredient is the worst fit');
});

test('live data, per serving: a raised protein minimum ranks by protein per serving', async () => {
  const all = await ingredients();
  const getScale = (it) => scaleForItem(it, 'serving');
  const perServing = (it) => it.protein * getScale(it);
  const defaults = flatDefaults(200);
  const floor = 10;
  const thresholds = moved(defaults, { protein: { min: floor } });
  const visible = (it) => perServing(it) >= floor;
  const shown = all.filter(visible);
  assert(shown.length > 20, `expected a useful number of ingredients with ${floor} g protein per serving, got ${shown.length}`);
  const scores = computeScores(all, thresholds, null, getScale, visible, { defaults });
  const byProtein = [...shown].sort((a, b) => perServing(b) - perServing(a));
  for (let i = 1; i < byProtein.length; i++) {
    assert(scores.get(byProtein[i].id) >= scores.get(byProtein[i - 1].id) - 1e-12,
      `${byProtein[i].name} scores better than ${byProtein[i - 1].name} with less protein per serving`);
  }
  assertEqual(scores.get(byProtein[0].id), 0);
});

/* The scoring before `options.defaults` existed, kept here as the reference
 * for "no defaults passed means nothing changed". */
function legacyDistance(ingredient, thresholds, ranges, scale = 1) {
  let sumSq = 0;
  let count = 0;
  for (const nutrient of NUTRIENT_FIELDS) {
    const t = thresholds && thresholds[nutrient];
    if (!t) continue;
    const target = (t.min + t.max) / 2;
    const width = Math.max(1e-6, ranges[nutrient].max - ranges[nutrient].min);
    const d = ((ingredient[nutrient] || 0) * scale - target) / width;
    sumSq += d * d;
    count++;
  }
  return count > 0 ? Math.sqrt(sumSq / count) : 0;
}
function legacyScores(items, thresholds, ranges, getScale, visiblePredicate) {
  const distances = items.map(f => legacyDistance(f, thresholds, ranges, getScale ? (getScale(f) || 1) : 1));
  let lo = Infinity, hi = -Infinity;
  if (visiblePredicate) {
    items.forEach((f, i) => { if (visiblePredicate(f)) { lo = Math.min(lo, distances[i]); hi = Math.max(hi, distances[i]); } });
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = Math.min(...distances); hi = Math.max(...distances);
  }
  const spread = Math.max(1e-6, hi - lo);
  return new Map(items.map((f, i) => {
    const t = (distances[i] - lo) / spread;
    return [f.id, t < 0 ? 0 : t > 1 ? 1 : t];
  }));
}

test('without defaults the scoring is what it was: midpoint targets over the dataset range', async () => {
  const all = await ingredients();
  const ranges = computeRanges(all);
  const thresholds = Object.fromEntries(NUTRIENT_FIELDS.map(n => [n, { min: ranges[n].min, max: ranges[n].max }]));
  thresholds.carbs = { min: 0, max: 20 };
  thresholds.fat = { min: 20, max: ranges.fat.max };
  const getScale = (it) => scaleForItem(it, 'serving');
  const visible = (it) => it.carbs <= 20;

  const sample = all.filter((_, i) => i % 7 === 0);
  for (const it of sample) {
    assertEqual(distanceFromTargets(it, thresholds, ranges), legacyDistance(it, thresholds, ranges), it.name);
    assertEqual(distanceFromTargets(it, thresholds, ranges, 0.3, {}), legacyDistance(it, thresholds, ranges, 0.3), it.name);
  }
  for (const [label, args] of [
    ['plain', [null, null]],
    ['scaled', [getScale, null]],
    ['visible subset', [null, visible]],
    ['options without defaults', [getScale, visible, {}]],
    ['options with null defaults', [null, visible, { defaults: null }]],
  ]) {
    const now = computeScores(all, thresholds, ranges, ...args);
    const then = legacyScores(all, thresholds, ranges, args[0], args[1]);
    assertEqual(now.size, then.size, label);
    for (const [id, value] of then) assertEqual(now.get(id), value, `${label}: ${id}`);
  }
});

test('a value that sits on a bound, give or take float noise, is inside it', () => {
  // 100 g fat per 100 g at a 14 g serving.
  const noisy = 100 * (14 / 100);
  const oil = { id: 'oil', fat: 100 };
  assert(isWithinThresholds(oil, { fat: { min: 0, max: 14 } }, 14 / 100), `${noisy} g passes "fat ≤ 14 g"`);
  assert(isWithinThresholds({ id: 'x', fat: 0.1 + 0.2 }, { fat: { min: 0.3, max: 1 } }), '0.1 + 0.2 passes "fat ≥ 0.3"');
  assert(!isWithinThresholds(oil, { fat: { min: 0, max: 13.9 } }, 14 / 100), 'a value clearly over the max fails');
  assert(!isWithinThresholds({ id: 'x', fat: 0.29 }, { fat: { min: 0.3, max: 1 } }), 'a value clearly under the min fails');
  assertEqual([...thresholdActiveSet([oil], { fat: { min: 0, max: 14 } }, () => 14 / 100)], ['oil']);
});

// --- The table's Score column -------------------------------------------

test('compositeWeight: a missing weight is 0 for net carbs and 1 for everything else', () => {
  for (const n of NUTRIENT_FIELDS) {
    const expected = n === 'net_carbs' ? 0 : 1;
    assertEqual(defaultCompositeWeight(n), expected, n);
    assertEqual(compositeWeight({}, n), expected, `${n}, empty map`);
    assertEqual(compositeWeight(null, n), expected, `${n}, no map`);
    assertEqual(compositeWeight({ [n]: null }, n), expected, `${n}, null`);
    assertEqual(compositeWeight({ [n]: NaN }, n), expected, `${n}, NaN`);
    assertEqual(compositeWeight({ [n]: '1.5' }, n), expected, `${n}, a string`);
  }
});

test('compositeWeight: saved numbers are used, kept inside what the slider can show', () => {
  assertEqual(compositeWeight({ fat: 0 }, 'fat'), 0);
  assertEqual(compositeWeight({ fat: 0.7 }, 'fat'), 0.7);
  assertEqual(compositeWeight({ net_carbs: 2 }, 'net_carbs'), 2);
  assertEqual(compositeWeight({ fat: 9 }, 'fat'), COMPOSITE_WEIGHT_MAX);
  assertEqual(compositeWeight({ fat: -1 }, 'fat'), 0);
});

test('nutrientDirections: built-in default, then the saved preference, then the live axis', () => {
  const defaults = nutrientDirections();
  for (const n of NUTRIENT_FIELDS) assertEqual(defaults[n], NUTRIENT_DEFAULTS[n].direction, n);

  const prefs = { fat: { direction: 'max' }, protein: { direction: 'min' }, sugar: { direction: 'sideways' }, iron: null };
  const fromPrefs = nutrientDirections({ nutrientPrefs: prefs });
  assertEqual(fromPrefs.fat, 'max');
  assertEqual(fromPrefs.protein, 'min');
  assertEqual(fromPrefs.sugar, NUTRIENT_DEFAULTS.sugar.direction, 'a junk direction falls back');
  assertEqual(fromPrefs.iron, NUTRIENT_DEFAULTS.iron.direction);

  const axes = [
    { nutrient: 'fat', direction: 'min' },          // on an axis: the axis is the live setting
    { nutrient: 'calories', direction: 'max' },
    { nutrient: 'not-a-nutrient', direction: 'max' },
    null,
  ];
  const withAxes = nutrientDirections({ axes, nutrientPrefs: prefs });
  assertEqual(withAxes.fat, 'min');
  assertEqual(withAxes.calories, 'max');
  assertEqual(withAxes.protein, 'min');
  assertEqual(Object.keys(withAxes).sort(), [...NUTRIENT_FIELDS].sort());
});

test('valueEnvelope: spread of the scaled values, never zero-width', () => {
  const items = [
    { ...item('a', { carbs: 10, fat: 5 }), serving_grams: 200 },
    { ...item('b', { carbs: 40, fat: 5 }), serving_grams: 50 },
  ];
  const per100 = valueEnvelope(items);
  assertEqual(per100.carbs, { min: 10, max: 40 });
  const perServing = valueEnvelope(items, it => it.serving_grams / 100);
  assertEqual(perServing.carbs, { min: 20, max: 20 + 1 }, 'both are 20 g per serving; the window is widened so it can be divided by');
  assertEqual(perServing.fat, { min: 2.5, max: 10 });
  assertEqual(valueEnvelope([]).carbs, { min: 0, max: 1 });
});

test('compositeScorer: flipping a nutrient to "best when high" reverses what it rewards', () => {
  const lean = item('lean', { fat: 2 });
  const fatty = item('fatty', { fat: 80 });
  const envelope = valueEnvelope([lean, fatty]);
  const weights = Object.fromEntries(NUTRIENT_FIELDS.map(n => [n, n === 'fat' ? 1 : 0]));

  const lowIsBest = compositeScorer({ weights, directions: { fat: 'min' }, envelope });
  assert(lowIsBest(lean) > lowIsBest(fatty), 'with "best when low" the lean item scores higher');
  const highIsBest = compositeScorer({ weights, directions: { fat: 'max' }, envelope });
  assert(highIsBest(fatty) > highIsBest(lean), 'with "best when high" the fatty item scores higher');
  assertClose(lowIsBest(lean), 1, 1e-12);
  assertClose(highIsBest(lean), 0, 1e-12);
  assertEqual(compositeScore(lean, { weights, directions: { fat: 'max' }, envelope }), highIsBest(lean));
});

test('compositeScorer: per-serving scores come from per-serving values', () => {
  // Per 100 g the oil is the most caloric; per serving the pasta is.
  const oil = { ...item('oil', { calories: 880 }), serving_grams: 14 };      // 123 kcal per serving
  const pasta = { ...item('pasta', { calories: 160 }), serving_grams: 200 }; // 320 kcal per serving
  const items = [oil, pasta];
  const weights = Object.fromEntries(NUTRIENT_FIELDS.map(n => [n, n === 'calories' ? 1 : 0]));
  const directions = { calories: 'min' };

  const per100 = compositeScorer({ weights, directions, envelope: valueEnvelope(items) });
  assert(per100(pasta) > per100(oil), 'per 100 g the pasta is the lower-calorie item');

  const getScale = (it) => scaleForItem(it, 'serving');
  const perServing = compositeScorer({ weights, directions, envelope: valueEnvelope(items, getScale) });
  assert(perServing(oil, getScale(oil)) > perServing(pasta, getScale(pasta)), 'per serving the oil is');
});

test('compositeScorer: a zero weight removes the nutrient, a missing one uses the default', () => {
  const a = item('a', { net_carbs: 0, carbs: 0, sugar: 90 });
  const b = item('b', { net_carbs: 90, carbs: 0, sugar: 0 });
  const envelope = valueEnvelope([a, b]);
  // Nothing saved: net carbs is ignored, sugar counts (low is best), so b wins.
  const fresh = compositeScorer({ weights: {}, envelope });
  assert(fresh(b) > fresh(a), 'default weights ignore net carbs');
  // Net carbs switched on and sugar off: a wins.
  const keto = compositeScorer({ weights: { net_carbs: 2, sugar: 0 }, envelope });
  assert(keto(a) > keto(b), 'weights from the saved map are applied');
});

test('live data, per 100 g, default settings: the Score is the same number as before', async () => {
  const all = await ingredients();
  const ranges = computeRanges(all);
  // What the column computed before it followed the unit and the user's directions.
  const before = (it) => {
    let total = 0;
    for (const n of NUTRIENT_FIELDS) {
      const w = n === 'net_carbs' ? 0 : 1;
      if (!w) continue;
      const norm = (it[n] - ranges[n].min) / Math.max(1e-6, ranges[n].max - ranges[n].min);
      total += w * (NUTRIENT_DEFAULTS[n].direction === 'max' ? norm : 1 - norm);
    }
    return total;
  };
  const score = compositeScorer({ weights: null, directions: nutrientDirections(), envelope: valueEnvelope(all) });
  for (const it of all) assertClose(score(it), before(it), 1e-9, it.name);
});

test('live data: counting fat as good moves fat sources up the ranking', async () => {
  const all = await ingredients();
  const envelope = valueEnvelope(all);
  const rankOf = (score) => {
    const sorted = [...all].sort((a, b) => score(b) - score(a));
    return new Map(sorted.map((it, i) => [it.id, i + 1]));
  };
  const fattiest = [...all].sort((a, b) => b.fat - a.fat)[0];
  const standard = rankOf(compositeScorer({ directions: nutrientDirections(), envelope }));
  const fatIsGood = rankOf(compositeScorer({
    directions: nutrientDirections({ nutrientPrefs: { fat: { direction: 'max' }, saturated_fat: { direction: 'max' } } }),
    envelope,
  }));
  assert(fatIsGood.get(fattiest.id) < standard.get(fattiest.id),
    `${fattiest.name} ranks ${standard.get(fattiest.id)} with fat as bad and ${fatIsGood.get(fattiest.id)} with fat as good`);
});

test('a handle the chips count as moved is the handle Score counts, and only that one', () => {
  assert(!('isNutrientThresholdAtDefault' in scoringModule), 'the per-nutrient helper with no caller is gone');
  const defaults = {};
  for (const n of NUTRIENT_FIELDS) defaults[n] = { min: 0, max: 100 };
  const nudged = { ...defaults, protein: { min: 5e-7, max: 100 }, fat: { min: 0, max: 100 - 2e-6 } };
  const moved = movedThresholds(nudged, defaults, NUTRIENT_FIELDS) || {};
  const scored = scoredNutrients(nudged, defaults).map(s => s.nutrient);
  assertEqual(Object.keys(moved).sort(), ['fat'], 'the chips see the fat handle only');
  assertEqual(scored, ['fat'], 'Score sees the same handle');
  assert(scoringModule.isThresholdsAtDefaults(defaults, defaults), 'the defaults are at the defaults');
  assert(scoringModule.isThresholdsAtDefaults({ ...defaults, protein: { min: 5e-7, max: 100 } }, defaults),
    'float noise is still the default');
  assert(!scoringModule.isThresholdsAtDefaults(nudged, defaults), 'a moved handle is not');
});
