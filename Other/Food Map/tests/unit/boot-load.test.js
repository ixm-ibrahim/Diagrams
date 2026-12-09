import { test, assert, assertEqual } from '../lib/harness.js';
import { loadJson, loadJsonSafe, loadArraySafe } from '../../src/util/load.js';
import { clearSettingsKeepingMeals } from '../../src/boot-error.js';

/* loadJson is what turns a data file that did not arrive, or arrived
 * broken, into the text on the boot error screen. fetch is replaced for the
 * length of each test, so the answers are exact and nothing depends on the
 * test server. */
async function withFetch(fake, body) {
  const original = globalThis.fetch;
  const asked = [];
  globalThis.fetch = (...args) => {
    asked.push(args[0]);
    return fake(...args);
  };
  try {
    return await body(asked);
  } finally {
    globalThis.fetch = original;
  }
}

async function failureOf(promise) {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('expected the load to fail');
}

test('load: a data file that arrives is parsed and returned', async () => {
  await withFetch(async () => new Response('{"items":[1,2,3]}', { status: 200 }), async (asked) => {
    assertEqual(await loadJson('src/data/example.json'), { items: [1, 2, 3] });
    assertEqual(asked, ['src/data/example.json'], 'one request, for the path as given');
  });
});

test('load: a missing data file is reported with its name and the status', async () => {
  await withFetch(async () => new Response('Not found', { status: 404 }), async () => {
    const err = await failureOf(loadJson('src/data/ingredients.json'));
    assertEqual(err.message, 'src/data/ingredients.json fetch failed: 404');
  });
});

test('load: a request that never gets an answer is reported with the file name and the reason', async () => {
  const refused = new TypeError('Failed to fetch');
  await withFetch(() => Promise.reject(refused), async () => {
    const err = await failureOf(loadJson('src/data/meals.json'));
    assertEqual(err.message, 'src/data/meals.json fetch failed: Failed to fetch');
    assert(err.cause === refused, 'the original error travels along as the cause');
  });
});

test('load: a file that is not JSON is reported as such, with its name', async () => {
  await withFetch(async () => new Response('<!DOCTYPE html><title>Not the data</title>', { status: 200 }), async () => {
    const err = await failureOf(loadJson('src/data/meals.json'));
    assert(err.message.startsWith('src/data/meals.json is not valid JSON: '), `got "${err.message}"`);
    assert(err.cause instanceof SyntaxError, 'the parser\'s own error is the cause');
  });
});

// --- Saved values read at boot ------------------------------------------------

const KEY = 'foodMap.__wbootLoadTest';

function withKey(value, body) {
  const before = localStorage.getItem(KEY);
  try {
    if (value === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, value);
    return body();
  } finally {
    if (before === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, before);
  }
}

test('load: a saved object fills in over its fallback; anything unusable gives the fallback', () => {
  const fallback = { fat: true, carbs: true };
  withKey(null, () => assertEqual(loadJsonSafe(KEY, fallback), fallback, 'nothing saved'));
  withKey('{"carbs":false,"fiber":true}', () => {
    assertEqual(loadJsonSafe(KEY, fallback), { fat: true, carbs: false, fiber: true }, 'saved values win, missing ones keep the fallback');
  });
  withKey('{"carbs":fal', () => assertEqual(loadJsonSafe(KEY, fallback), fallback, 'cut-off text'));
  withKey('7', () => assertEqual(loadJsonSafe(KEY, fallback), fallback, 'not an object'));
  withKey('null', () => assertEqual(loadJsonSafe(KEY, fallback), fallback, 'null'));
});

test('load: a saved list is returned only when it is a list', () => {
  const fallback = [];
  withKey(null, () => assert(loadArraySafe(KEY, fallback) === fallback, 'nothing saved'));
  withKey('[{"id":"a"},{"id":"b"}]', () => assertEqual(loadArraySafe(KEY, fallback), [{ id: 'a' }, { id: 'b' }]));
  withKey('{"id":"a"}', () => assert(loadArraySafe(KEY, fallback) === fallback, 'an object is not a list'));
  withKey('[{"id":"a"', () => assert(loadArraySafe(KEY, fallback) === fallback, 'cut-off text'));
});

/* "Clear saved settings (keeps your meals)" on the error screen leaves the
 * meals under the key main.js seeds its meal list from at boot, with this
 * reader. This is that half of the promise, on the real localStorage. */
test('load: the meals kept by "Clear saved settings" are what the boot-time reader returns', () => {
  const STATE_KEY = 'foodMap.state.v1';
  const MEALS_KEY = 'foodMap.userMeals';
  const touched = [STATE_KEY, MEALS_KEY, 'foodMap.dayPlan', 'foodMap.tableColumns', 'foodMap.compositeWeights',
    'foodMap.theme', 'foodMap.state.unreadable'];
  const before = Object.fromEntries(touched.map(key => [key, localStorage.getItem(key)]));
  const mealA = { id: 'wboot-load-a', name: 'Meal A', ingredients: [{ ingredientId: 'egg-whole', grams: 100 }], tags: [] };
  const mealB = { id: 'wboot-load-b', name: 'Meal B', ingredients: [{ ingredientId: 'butter', grams: 10 }], tags: [] };
  try {
    touched.forEach(key => localStorage.removeItem(key));
    localStorage.setItem(STATE_KEY, JSON.stringify({ version: 1, viewLevel: 'meal', userMeals: [mealA, mealB] }));

    assertEqual(loadArraySafe(MEALS_KEY, []), [], 'before: the meals are only inside the settings');
    assertEqual(clearSettingsKeepingMeals(localStorage).ok, true);
    assertEqual(localStorage.getItem(STATE_KEY), null, 'the settings are gone');
    assertEqual(loadArraySafe(MEALS_KEY, []), [mealA, mealB], 'after: the reader finds both meals');
  } finally {
    for (const [key, value] of Object.entries(before)) {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
  }
});

test('load: every failure carries the file it was about, so the error screen can tell it from a saved-state fault', async () => {
  const cases = [
    () => new Response('Not found', { status: 404 }),
    () => Promise.reject(new TypeError('Failed to fetch')),
    () => new Response('<!DOCTYPE html>', { status: 200 }),
  ];
  for (const answer of cases) {
    await withFetch(async () => answer(), async () => {
      const err = await failureOf(loadJson('src/data/ingredients.json'));
      assertEqual(err.dataFile, 'src/data/ingredients.json', err.message);
    });
  }
});
