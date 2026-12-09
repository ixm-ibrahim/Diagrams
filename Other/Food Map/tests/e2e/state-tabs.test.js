/* The app open in two tabs of one browser.
 *
 * Two app frames on one origin share localStorage, and each is sent the
 * other's storage events, as two tabs are. A tab left open for a day (a
 * phone keeps them for weeks) must never wipe out what was made in a newer
 * one: neither its meals and day entries, nor a dietary restriction.
 */
import { test as registerTest, assert, assertEqual, loadData } from '../lib/harness.js';
import { openApp as openAppOnce, waitFor, sleep } from '../lib/app-driver.js';

const BLOB_KEY = 'foodMap.state.v1';
const MEALS_KEY = 'foodMap.userMeals';
const PLAN_KEY = 'foodMap.dayPlan';

/* Each test boots the app three times; on a busy machine a boot alone can
 * take minutes. */
const BOOT_TIMEOUT = 150000;
const test = (name, fn) => registerTest(name, fn, { timeout: 600000 });
const openApp = (options = {}) => openAppOnce({ timeout: BOOT_TIMEOUT, ...options });

// Past the 300 ms pause after which a changed setting is saved.
const SAVED = 900;

function readKey(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function storedNow() {
  const blob = readKey(BLOB_KEY) || {};
  const ids = list => (Array.isArray(list) ? list.map(item => item && item.id) : []);
  return {
    mealsKey: ids(readKey(MEALS_KEY)),
    blobMeals: ids(blob.userMeals),
    planKey: ids((readKey(PLAN_KEY) || {}).entries),
    blobPlan: ids((blob.dayPlan || {}).entries),
    restrictions: blob.restrictions,
  };
}

async function newerTabWork() {
  const foods = (await loadData('src/data/ingredients.json')).filter(item => item.serving_grams > 0);
  const meal = { id: 'wstate-tabs-meal', name: 'Made in the newer tab', ingredients: [{ ingredientId: foods[0].id, grams: 150 }] };
  const plan = { entries: [
    { id: 'wstate-tabs-day-1', refType: 'meal', refId: meal.id, servings: 1 },
    { id: 'wstate-tabs-day-2', refType: 'ingredient', refId: foods[1].id, servings: 1 },
  ] };
  return { meal, plan };
}

/* A page that is sent no storage events, as a frozen background tab is: a
 * capturing listener on its window runs before the app's own and stops it. */
function deafToOtherTabs(app) {
  app.win.addEventListener('storage', ev => ev.stopImmediatePropagation(), true);
  app.win.addEventListener('pageshow', ev => ev.stopImmediatePropagation(), true);
  app.doc.addEventListener('visibilitychange', ev => ev.stopImmediatePropagation(), true);
}

const mealIds = app => (app.get('userMeals') || []).map(meal => meal.id);
const planIds = app => ((app.get('dayPlan') || {}).entries || []).map(entry => entry.id);

async function closeAll(...tabs) {
  for (const tab of tabs) { try { if (tab) tab.close(); } catch { /* already gone */ } }
}

test('two tabs: a setting changed in the older tab keeps the meal, the day and Halal saved in the newer one', async () => {
  const { meal, plan } = await newerTabWork();
  const older = await openApp({});
  let newer = null;
  let reopened = null;
  try {
    newer = await openApp({ keepStorage: true });
    newer.set({ userMeals: [meal] });
    newer.set({ dayPlan: plan });
    newer.set({ restrictions: ['halal'] });
    await sleep(SAVED);
    assertEqual(storedNow().restrictions, ['halal'], 'the newer tab saved');

    // The older tab hears of it and shows it.
    await waitFor(() => mealIds(older).includes(meal.id) && (older.get('restrictions') || []).includes('halal'),
      { timeout: 30000, label: 'the older tab to take in the newer tab\'s work' });
    assertEqual(planIds(older), plan.entries.map(entry => entry.id), 'the older tab shows the day too');

    // One click on a setting in the older tab.
    older.set({ legendOpen: !older.get('legendOpen') });
    await sleep(SAVED);
    const after = storedNow();
    assertEqual(after.mealsKey, [meal.id], 'the meal is still saved');
    assertEqual(after.blobMeals, [meal.id]);
    assertEqual(after.planKey, plan.entries.map(entry => entry.id), 'and the day');
    assertEqual(after.blobPlan, plan.entries.map(entry => entry.id));
    assertEqual(after.restrictions, ['halal'], 'and Halal');
    assertEqual((readKey(BLOB_KEY) || {}).legendOpen, older.get('legendOpen'), 'and the older tab\'s own change');

    newer.close();
    newer = null;
    reopened = await openApp({ keepStorage: true });
    assertEqual(mealIds(reopened), [meal.id], 'opened again: the meal is there');
    assertEqual(planIds(reopened), plan.entries.map(entry => entry.id), 'the day too');
    assertEqual(reopened.get('restrictions'), ['halal'], 'and Halal is on');
    older.assertHealthy('the older tab');
    reopened.assertHealthy('opened again');
  } finally {
    await closeAll(older, newer, reopened);
  }
});

test('two tabs: an older tab that heard nothing still keeps the newer tab\'s meal when it saves its own', async () => {
  const { meal, plan } = await newerTabWork();
  const older = await openApp({});
  let newer = null;
  try {
    deafToOtherTabs(older);
    newer = await openApp({ keepStorage: true });
    newer.set({ userMeals: [meal] });
    newer.set({ dayPlan: plan });
    await sleep(SAVED);

    // The older tab makes a meal of its own, added to the list it holds.
    // That list lacks the newer tab's meal unless a save of the older tab's
    // own has brought it in meanwhile (a save looks at storage first); the
    // merge itself is covered by the unit tests either way.
    const own = { id: 'wstate-tabs-own', name: 'Made in the older tab', ingredients: [] };
    older.set({ userMeals: [...(older.get('userMeals') || []), own] });
    await sleep(200);
    const after = storedNow();
    const both = [meal.id, own.id].sort();
    assertEqual(after.mealsKey.slice().sort(), both, 'both meals are saved');
    assertEqual(after.blobMeals.slice().sort(), both);
    assertEqual(after.planKey, plan.entries.map(entry => entry.id), 'and the newer tab\'s day');
    assertEqual(mealIds(older).slice().sort(), both, 'the older tab now shows both');

    // A meal removed in the older tab stays removed; the other stays.
    older.set({ userMeals: older.get('userMeals').filter(item => item.id !== own.id) });
    await sleep(200);
    assertEqual(storedNow().mealsKey, [meal.id]);
    older.assertHealthy('the older tab');
  } finally {
    await closeAll(older, newer);
  }
});
