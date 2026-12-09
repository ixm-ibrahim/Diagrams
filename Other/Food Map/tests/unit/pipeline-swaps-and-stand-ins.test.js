import { test, assert, assertEqual, loadData } from '../lib/harness.js';
import { swapCandidateIds, resolveSwaps, SWAPS_BY_INGREDIENT } from '../../src/data/swaps.js';
import { SOFT_RESTRICTED_INGREDIENT_IDS, ALCOHOL_FREE_STAND_INS } from '../../src/core/meal-rules.js';
import { excludedTagsFor, isRestricted } from '../../src/core/restrictions.js';
import { netCarbsPer100g, ketoTier } from '../../src/core/keto.js';
import { deriveNutrients } from '../../src/data/schema.js';

let cache = null;
async function liveIngredients() {
  if (!cache) {
    const list = await loadData('src/data/ingredients.json');
    list.forEach(deriveNutrients);
    cache = new Map(list.map(item => [item.id, item]));
  }
  return cache;
}

/* Prepared potato, pasta and grain rows: each shares the substitutes of the
 * plain food it is made from. */
const PREPARED = {
  'french-fries': 'potato-russet',
  'mashed-potatoes': 'potato-russet',
  'hash-browns': 'potato-russet',
  'egg-noodle-cooked': 'egg-noodle',
  'grits-cooked': 'white-rice',
};

test('prepared potato, pasta and grain dishes are offered the swaps of the plain food', () => {
  for (const [prepared, plain] of Object.entries(PREPARED)) {
    assert(SWAPS_BY_INGREDIENT[plain], `${plain} has an entry to share`);
    assertEqual(swapCandidateIds({ id: prepared, category: 'x' }), [...SWAPS_BY_INGREDIENT[plain]],
      `${prepared} gets the substitutes of ${plain}`);
  }
});

test('live data: each prepared dish that exists gets a lower-carb, keto-friendly suggestion', async () => {
  const byId = await liveIngredients();
  for (const id of Object.keys(PREPARED)) {
    const item = byId.get(id);
    // A row the data does not have, or none of whose substitutes it has, is never shown a list.
    if (!item || !swapCandidateIds(item).some(candidate => byId.has(candidate))) continue;
    const swaps = resolveSwaps(item, byId, { netCarbs: netCarbsPer100g });
    assert(swaps.length > 0, `${id} is offered a substitute`);
    for (const swap of swaps) {
      assert(netCarbsPer100g(swap) < netCarbsPer100g(item), `${swap.id} is lower-carb than ${id}`);
    }
    assert(swaps.some(swap => ketoTier(swap) === 'friendly'), `${id}: one of ${swaps.map(s => s.id).join(', ')} is keto-friendly`);
  }
});

test('every alcohol-free stand-in belongs to an extract that is excused for its alcohol', () => {
  const entries = Object.entries(ALCOHOL_FREE_STAND_INS);
  assert(entries.length > 0, 'at least one extract has a stand-in');
  for (const [extract, standIn] of entries) {
    assert(SOFT_RESTRICTED_INGREDIENT_IDS.has(extract), `${extract} is one of the excused extracts`);
    assert(typeof standIn === 'string' && standIn !== '' && standIn !== extract, `${extract} names another food`);
    assert(!SOFT_RESTRICTED_INGREDIENT_IDS.has(standIn), `${standIn} is not itself an extract that needs excusing`);
  }
});

test('live data: a stand-in that exists carries no alcohol and passes Halal', async () => {
  const byId = await liveIngredients();
  const halal = excludedTagsFor(['halal']);
  for (const [extractId, standInId] of Object.entries(ALCOHOL_FREE_STAND_INS)) {
    const standIn = byId.get(standInId);
    if (!standIn) continue;   // not in the data (yet): the note then names nothing
    assert(!(standIn.contains || []).includes('alcohol'), `${standInId} is alcohol-free`);
    assert(!isRestricted(standIn, halal), `${standInId} is allowed under Halal`);
    const extract = byId.get(extractId);
    if (extract) assert((extract.contains || []).includes('alcohol'), `${extractId} is the one with the alcohol`);
  }
});
