import { test, assert, assertEqual } from '../lib/harness.js';
import {
  collectSavedMeals, buildMealsBackup, clearSettingsKeepingMeals,
  showBootError, showRuntimeNotice, dismissRuntimeNotice,
  hideBootOverlay, markBooted, wireBootResetButton,
} from '../../src/boot-error.js';
import { hydratePatch, importJson } from '../../src/core/persistence.js';

const STATE_KEY = 'foodMap.state.v1';
const MEALS_KEY = 'foodMap.userMeals';

const mealA = { id: 'wboot-a', name: 'Meal A', ingredients: [{ ingredientId: 'egg-whole', grams: 100 }], tags: [] };
const mealB = { id: 'wboot-b', name: 'Meal B', ingredients: [{ ingredientId: 'butter', grams: 10 }], tags: [] };
const mealC = { id: 'wboot-c', name: 'Meal C', ingredients: [], tags: [] };

/* A stand-in for localStorage. `canWrite(key, value, data)` lets a test
 * make writes fail the way a full browser store does. */
function fakeStorage(initial = {}, canWrite = () => true) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem(key, value) {
      if (!canWrite(key, String(value), data)) {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      }
      data.set(key, String(value));
    },
    removeItem: (key) => { data.delete(key); },
    has: (key) => data.has(key),
    raw: (key) => data.get(key),
    json: (key) => JSON.parse(data.get(key)),
    keys: () => [...data.keys()].sort(),
  };
}

const blob = (extra = {}) => JSON.stringify({ version: 1, viewLevel: 'meal', ...extra });
const ids = (meals) => meals.map(m => m.id);

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate, label, timeout = 3000) {
  const started = performance.now();
  while (!predicate()) {
    if (performance.now() - started > timeout) throw new Error(`timed out waiting for ${label}`);
    await sleep(25);
  }
}

// --- Saved meals, read without the app --------------------------------------

test('boot-error: saved meals are collected from the settings blob and the meals key, each once', () => {
  const store = fakeStorage({
    [STATE_KEY]: blob({ userMeals: [mealA, mealB] }),
    [MEALS_KEY]: JSON.stringify([{ ...mealA, name: 'stale copy of A' }, mealC]),
  });
  const saved = collectSavedMeals(store);
  assertEqual(ids(saved.meals), ['wboot-a', 'wboot-b', 'wboot-c']);
  assertEqual(saved.meals[0].name, 'Meal A', 'the copy in the settings blob wins: it is the one the app loads');
  assertEqual(saved.unreadable, {});
});

test('boot-error: collecting saved meals survives empty, odd and broken storage', () => {
  assertEqual(collectSavedMeals(fakeStorage()).meals, []);
  assertEqual(collectSavedMeals(null).meals, []);

  const odd = collectSavedMeals(fakeStorage({
    [STATE_KEY]: blob({ userMeals: [null, 'text', 7, mealA, { name: 'no id' }, { name: 'no id' }] }),
    [MEALS_KEY]: JSON.stringify({ not: 'a list' }),
  }));
  assertEqual(odd.meals.length, 2, 'junk entries are dropped and identical id-less meals are listed once');
  assertEqual(Object.keys(odd.unreadable), [MEALS_KEY], 'a meals entry that is not a list is kept as raw text');

  const broken = collectSavedMeals(fakeStorage({
    [STATE_KEY]: '{"version":1,"userMeals":[{"id":"cut-off"',
    [MEALS_KEY]: JSON.stringify([mealB]),
  }));
  assertEqual(ids(broken.meals), ['wboot-b']);
  assertEqual(broken.unreadable[STATE_KEY], '{"version":1,"userMeals":[{"id":"cut-off"');

  const throwing = { getItem() { throw new Error('storage is blocked'); } };
  assertEqual(collectSavedMeals(throwing).meals, [], 'a store that throws on read is treated as empty');
});

test('boot-error: the meals backup is the app\'s own export shape and names the day', () => {
  assertEqual(buildMealsBackup(fakeStorage()), null, 'nothing saved, nothing to download');
  assertEqual(buildMealsBackup(fakeStorage({ [STATE_KEY]: blob({ userMeals: [] }) })), null);

  const store = fakeStorage({
    [STATE_KEY]: blob({ userMeals: [mealA] }),
    [MEALS_KEY]: JSON.stringify([mealA, mealB]),
  });
  const backup = buildMealsBackup(store, new Date(2026, 0, 5, 9, 30));
  assertEqual(backup.filename, 'food-map-meals-2026-01-05.json');
  assertEqual(backup.mealCount, 2);
  assertEqual(backup.hasUnreadable, false);
  const parsed = JSON.parse(backup.text);
  assertEqual(Object.keys(parsed), ['version', 'userMeals'], 'no settings travel with the meals');
  assertEqual(parsed.version, 1);
  assertEqual(parsed.userMeals, [mealA, mealB]);
});

test('boot-error: saved data that cannot be parsed still goes into the backup as raw text', () => {
  const store = fakeStorage({ [MEALS_KEY]: '[{"id":"half a meal"' });
  const backup = buildMealsBackup(store, new Date(2026, 10, 11));
  assert(backup, 'a backup is still produced');
  assertEqual(backup.mealCount, 0);
  assertEqual(backup.hasUnreadable, true);
  assertEqual(JSON.parse(backup.text).unreadable[MEALS_KEY], '[{"id":"half a meal"');
});

/* The file is only a safety net if the app can read it back. This goes
 * through the same importJson the Config menu's Import uses. */
test('boot-error: the meals backup can be imported back through the Config import', () => {
  const store = fakeStorage({
    [STATE_KEY]: blob({ userMeals: [mealA] }),
    [MEALS_KEY]: JSON.stringify([mealB]),
  });
  const backup = buildMealsBackup(store);
  const values = { userMeals: [] };
  const fakeState = {
    get: (key) => (key === undefined ? values : values[key]),
    set: (patch) => { Object.assign(values, patch); },
    subscribe: () => () => {},
  };
  importJson(fakeState, backup.text);
  const imported = ids(values.userMeals || []);
  assert(imported.includes('wboot-a') && imported.includes('wboot-b'),
    `both meals come back after import, got ${JSON.stringify(imported)}`);
});

// --- Clear saved settings, keep the meals -------------------------------------

test('boot-error: clearing settings moves the meals to their own key and removes the rest', () => {
  const store = fakeStorage({
    [STATE_KEY]: blob({ userMeals: [mealA, mealB], thresholdMode: 'score' }),
    [MEALS_KEY]: JSON.stringify([mealA]),
    'foodMap.tableColumns': '{"fat":false}',
    'foodMap.compositeWeights': '{"fat":2}',
    'foodMap.theme': 'dark',
    'foodMap.tutorialSeen': '1',
    'someOtherApp.key': 'untouched',
  });
  const result = clearSettingsKeepingMeals(store);
  assertEqual(result.ok, true);
  assertEqual(result.keptMeals, 2);
  assertEqual(store.json(MEALS_KEY), [mealA, mealB], 'every saved meal is under the meals key');
  assertEqual(store.keys(), ['foodMap.tutorialSeen', MEALS_KEY, 'someOtherApp.key'].sort(),
    'settings are gone; meals, the tour flag and other apps\' data stay');
});

test('boot-error: clearing settings keeps the day plan as well', () => {
  const DAY_PLAN_KEY = 'foodMap.dayPlan';
  const filled = { entries: [{ id: 'e1', refType: 'ingredient', refId: 'egg-whole', servings: 2 }] };
  const older = { entries: [{ id: 'e0', refType: 'ingredient', refId: 'butter', servings: 1 }] };

  // The plan in the settings blob is the one the app was showing; it is carried over.
  let store = fakeStorage({ [STATE_KEY]: blob({ userMeals: [mealA], dayPlan: filled }), [DAY_PLAN_KEY]: JSON.stringify(older) });
  assertEqual(clearSettingsKeepingMeals(store).ok, true);
  assertEqual(store.json(DAY_PLAN_KEY), filled);
  assertEqual(store.has(STATE_KEY), false);

  // An empty plan in the blob never replaces a filled one stored on its own.
  store = fakeStorage({ [STATE_KEY]: blob({ dayPlan: { entries: [] } }), [DAY_PLAN_KEY]: JSON.stringify(older) });
  assertEqual(clearSettingsKeepingMeals(store).ok, true);
  assertEqual(store.json(DAY_PLAN_KEY), older);

  // No blob at all: the plan's own key is simply left alone.
  store = fakeStorage({ [DAY_PLAN_KEY]: JSON.stringify(older), 'foodMap.theme': 'dark' });
  assertEqual(clearSettingsKeepingMeals(store).ok, true);
  assertEqual(store.keys(), [DAY_PLAN_KEY]);
});

test('boot-error: clearing settings with no saved meals does not invent a meals entry', () => {
  const store = fakeStorage({ [STATE_KEY]: blob({ userMeals: [] }), 'foodMap.theme': 'light' });
  const result = clearSettingsKeepingMeals(store);
  assertEqual(result.ok, true);
  assertEqual(result.keptMeals, 0);
  assertEqual(store.keys(), []);
});

test('boot-error: clearing settings keeps the meals even when storage is full', () => {
  // Writes to the meals key fail for as long as the settings blob is taking
  // up the room, as they would in a browser store that is at its quota.
  const store = fakeStorage(
    { [STATE_KEY]: blob({ userMeals: [mealA, mealB] }), [MEALS_KEY]: JSON.stringify([mealC]) },
    (key, value, data) => !(key === MEALS_KEY && data.has(STATE_KEY)),
  );
  const result = clearSettingsKeepingMeals(store);
  assertEqual(result.ok, true);
  assertEqual(ids(store.json(MEALS_KEY)), ['wboot-a', 'wboot-b', 'wboot-c']);
  assertEqual(store.has(STATE_KEY), false);
});

test('boot-error: if the meals cannot be written at all, nothing is removed', () => {
  const original = blob({ userMeals: [mealA, mealB] });
  const store = fakeStorage(
    { [STATE_KEY]: original, [MEALS_KEY]: JSON.stringify([mealC]), 'foodMap.theme': 'dark' },
    (key) => key !== MEALS_KEY,
  );
  const result = clearSettingsKeepingMeals(store);
  assertEqual(result.ok, false);
  assert(result.error, 'the reason is reported');
  assertEqual(store.raw(STATE_KEY), original, 'the settings blob, which holds the meals, is still there');
  assertEqual(store.json(MEALS_KEY), [mealC]);
  assertEqual(store.raw('foodMap.theme'), 'dark');
});

test('boot-error: an unreadable settings blob is set aside, not deleted', () => {
  const brokenText = '{"version":1,"userMeals":[{"id":"only copy"';
  const store = fakeStorage({ [STATE_KEY]: brokenText, [MEALS_KEY]: JSON.stringify([mealA]) });
  const result = clearSettingsKeepingMeals(store);
  assertEqual(result.ok, true);
  assertEqual(store.has(STATE_KEY), false);
  assertEqual(store.raw('foodMap.state.unreadable'), brokenText);
  assertEqual(store.json(MEALS_KEY), [mealA]);
});

/* The promise in the button's label rests on the app reading the meals key
 * when there is no settings blob. This checks that half against the real
 * loader, using the real localStorage of the test page. */
test('boot-error: after clearing, the app\'s own loader finds the kept meals', () => {
  const touched = [STATE_KEY, MEALS_KEY, 'foodMap.tableColumns', 'foodMap.compositeWeights', 'foodMap.theme',
    'foodMap.state.unreadable'];
  const before = Object.fromEntries(touched.map(key => [key, localStorage.getItem(key)]));
  try {
    touched.forEach(key => localStorage.removeItem(key));
    localStorage.setItem(STATE_KEY, blob({ userMeals: [mealA, mealB], thresholdMode: 'score' }));
    localStorage.setItem(MEALS_KEY, JSON.stringify([mealA]));

    const result = clearSettingsKeepingMeals(localStorage);
    assertEqual(result.ok, true);
    assertEqual(localStorage.getItem(STATE_KEY), null);

    const patch = hydratePatch();
    assertEqual(ids(patch.userMeals || []), ['wboot-a', 'wboot-b'], 'the meals come back from the meals key');
    assert(!('thresholdMode' in patch), 'the cleared settings do not come back');
  } finally {
    for (const [key, value] of Object.entries(before)) {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
  }
});

// --- Runtime notice -----------------------------------------------------------

const noticeEl = () => document.getElementById('runtime-notice');
const noticeShown = () => { const el = noticeEl(); return !!el && !el.hidden; };
const noticeText = () => noticeEl().querySelector('.runtime-notice-message').textContent;
const noticeCount = () => noticeEl().querySelector('.runtime-notice-count');
const noticeButton = (action) => noticeEl().querySelector(`[data-action="${action}"]`);

/* The module logs each new error to the console; these are deliberate. */
async function quietly(body) {
  const original = console.error;
  console.error = () => {};
  try {
    return await body();
  } finally {
    console.error = original;
    dismissRuntimeNotice();
    const el = noticeEl();
    if (el) el.remove();
  }
}

test('notice: an error is shown as "Something went wrong: …" with three actions', async () => {
  await quietly(() => {
    const shown = showRuntimeNotice(new Error('notice test one'));
    assertEqual(shown, true);
    assert(noticeShown(), 'the notice is visible');
    assertEqual(noticeText(), 'Something went wrong: notice test one');
    assertEqual(['details', 'dismiss', 'reload'].map(a => noticeButton(a).textContent),
      ['Details', 'Dismiss', 'Reload']);
    assertEqual(document.querySelectorAll('#runtime-notice').length, 1);
  });
});

test('notice: the benign ResizeObserver message is ignored', async () => {
  await quietly(() => {
    assertEqual(showRuntimeNotice(new Error('ResizeObserver loop completed with undelivered notifications.')), false);
    assertEqual(showRuntimeNotice('ResizeObserver loop limit exceeded'), false);
    assert(!noticeShown(), 'no notice for it');
  });
});

test('notice: strings, odd values and markup are shown as plain text', async () => {
  await quietly(() => {
    showRuntimeNotice('Could not save the meal');
    assertEqual(noticeText(), 'Something went wrong: Could not save the meal');
    dismissRuntimeNotice();

    showRuntimeNotice(null);
    assertEqual(noticeText(), 'Something went wrong: Unknown error');
    dismissRuntimeNotice();

    showRuntimeNotice(new Error('<img src=x onerror="window.__wbootInjected = true"> & <b>bold</b>'));
    assertEqual(noticeEl().querySelectorAll('img, b').length, 0, 'no element is created from the message');
    assert(noticeText().includes('<img src=x'), 'the markup is shown as text');
    assertEqual(window.__wbootInjected, undefined);
  });
});

test('notice: a long message is cut to one short line; the details keep all of it', async () => {
  await quietly(() => {
    const long = `first line ${'x'.repeat(400)}\nsecond line`;
    showRuntimeNotice(new Error(long));
    const text = noticeText();
    assert(text.length < 200, `the visible message is short, got ${text.length} characters`);
    assert(text.endsWith('…'), 'and says it was cut');
    assert(noticeEl().querySelector('.runtime-notice-details').textContent.includes('second line'),
      'the full text is in the details');
  });
});

test('notice: the same error again raises a counter instead of a second notice', async () => {
  await quietly(async () => {
    for (let i = 0; i < 3; i++) showRuntimeNotice(new Error('notice repeat test'));
    assertEqual(document.querySelectorAll('#runtime-notice').length, 1);
    await until(() => noticeCount().textContent === '×3', 'the repeat counter to read ×3');
    assertEqual(noticeCount().hidden, false);
    assertEqual(noticeText(), 'Something went wrong: notice repeat test');
  });
});

test('notice: a different error is counted and listed in the details', async () => {
  await quietly(async () => {
    showRuntimeNotice(new Error('notice first cause'));
    showRuntimeNotice(new Error('notice second effect'));
    assertEqual(noticeText(), 'Something went wrong: notice first cause', 'the first error stays on top');
    await until(() => noticeCount().textContent === '+1 more', 'the "+1 more" marker');

    const details = noticeEl().querySelector('.runtime-notice-details');
    const toggle = noticeButton('details');
    assertEqual(details.hidden, true, 'details start closed');
    assertEqual(toggle.getAttribute('aria-expanded'), 'false');
    toggle.click();
    assertEqual(details.hidden, false);
    assertEqual(toggle.getAttribute('aria-expanded'), 'true');
    assert(details.textContent.includes('notice first cause') && details.textContent.includes('notice second effect'),
      'both errors are in the details');
    assert(details.textContent.includes('boot-error.test.js'), 'with the stack that says where they came from');
    toggle.click();
    assertEqual(details.hidden, true);
  });
});

test('notice: a cause chain is spelled out in the details', async () => {
  await quietly(() => {
    const inner = new Error('notice inner cause');
    showRuntimeNotice(new Error('notice outer failure', { cause: inner }));
    const text = noticeEl().querySelector('.runtime-notice-details').textContent;
    assert(text.includes('notice outer failure') && text.includes('Caused by:') && text.includes('notice inner cause'),
      `details name the cause, got: ${text.slice(0, 200)}`);
  });
});

test('notice: Dismiss hides it, a burst stays quiet, and the error is shown again after a pause', async () => {
  const realNow = Date.now;
  let clock = realNow.call(Date);
  Date.now = () => clock;
  try {
    await quietly(() => {
      const err = new Error('notice dismiss test');
      assertEqual(showRuntimeNotice(err), true);
      noticeButton('dismiss').click();
      assert(!noticeShown(), 'dismissed');
      assertEqual(noticeText(), '', 'the alert is emptied, so the same error is announced afresh if it returns');

      // Still firing every few hundred milliseconds: stays quiet throughout,
      // however long the burst lasts.
      for (let i = 0; i < 20; i++) {
        clock += 500;
        assertEqual(showRuntimeNotice(err), false, `repeat ${i + 1} inside the burst is ignored`);
      }
      assert(!noticeShown(), 'the notice did not come back during the burst');

      // A different error is not silenced by that.
      assertEqual(showRuntimeNotice(new Error('notice dismiss test, another one')), true);
      assertEqual(noticeText(), 'Something went wrong: notice dismiss test, another one');
      noticeButton('dismiss').click();

      // After a pause the same message is news again.
      clock += 10000;
      assertEqual(showRuntimeNotice(err), true);
      assert(noticeShown(), 'shown again after a pause');
      assertEqual(noticeText(), 'Something went wrong: notice dismiss test');
    });
  } finally {
    Date.now = realNow;
  }
});

/* Escape is also the app's key for closing panels and clearing the
 * selection, through listeners on the document. */
test('notice: Escape inside the notice dismisses it and goes no further', async () => {
  const heard = [];
  const onDocumentKey = (ev) => { heard.push(ev.key); };
  document.addEventListener('keydown', onDocumentKey);
  try {
    await quietly(() => {
      showRuntimeNotice(new Error('notice escape test'));
      const other = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
      noticeButton('details').dispatchEvent(other);
      assert(noticeShown(), 'another key leaves the notice alone');
      assertEqual(other.defaultPrevented, false);

      const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      noticeButton('details').dispatchEvent(escape);
      assert(!noticeShown(), 'dismissed by Escape');
      assertEqual(escape.defaultPrevented, true, 'the key press is marked as used');
      assertEqual(heard, ['a'], 'the Escape did not reach the listeners on the document');
    });
  } finally {
    document.removeEventListener('keydown', onDocumentKey);
  }
});

test('notice: dismissing from the keyboard hands the focus back; a pointer click does not', async () => {
  const field = document.createElement('input');
  field.type = 'text';
  document.body.appendChild(field);
  try {
    await quietly(() => {
      // Keyboard: Enter or Space on the button arrives as a click with no click count.
      showRuntimeNotice(new Error('notice focus test one'));
      field.focus();
      assert(document.activeElement === field, 'the field has the focus to begin with');
      noticeButton('dismiss').focus();
      assert(document.activeElement === noticeButton('dismiss'), 'the focus moved into the notice');
      noticeButton('dismiss').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
      assert(!noticeShown(), 'dismissed');
      assert(document.activeElement === field, 'the focus is back where it came from');

      // Escape does the same.
      showRuntimeNotice(new Error('notice focus test two'));
      noticeButton('details').focus();
      noticeButton('details').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      assert(!noticeShown(), 'dismissed by Escape');
      assert(document.activeElement === field, 'and the focus is back in the field again');

      // Pointer: a real click carries a click count, and the focus is left alone.
      showRuntimeNotice(new Error('notice focus test three'));
      noticeButton('dismiss').focus();
      noticeButton('dismiss').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      assert(!noticeShown(), 'dismissed');
      assert(document.activeElement !== field, 'a pointer click does not move the focus into the field');

      // A focus that was never inside the notice is not moved either.
      showRuntimeNotice(new Error('notice focus test four'));
      field.focus();
      dismissRuntimeNotice({ returnFocus: true });
      assert(document.activeElement === field, 'the focus stays where the user has it');
    });
  } finally {
    field.remove();
  }
});

test('notice: dismissing works whatever it is handed, as when it is used as an event listener', async () => {
  await quietly(() => {
    showRuntimeNotice(new Error('notice argument test one'));
    dismissRuntimeNotice(null);
    assert(!noticeShown(), 'dismissed when handed null');

    showRuntimeNotice(new Error('notice argument test two'));
    dismissRuntimeNotice(new Event('click'));
    assert(!noticeShown(), 'dismissed when handed an event');
  });
});

// --- Boot overlay -------------------------------------------------------------
//
// These run against a stand-in for the overlay markup. It is deliberately
// the OLDER markup (one reset button inside the details), which is what a
// browser holding a cached index.html would pair with this module.

function mountOldOverlay() {
  const overlay = document.createElement('div');
  overlay.className = 'boot-overlay';
  overlay.id = 'boot-overlay';
  overlay.innerHTML = `
    <div class="boot-card">
      <div class="boot-spinner"></div>
      <p class="boot-message" id="boot-message">Loading food data…</p>
      <details class="boot-error" id="boot-error" hidden>
        <summary>Show error</summary>
        <pre id="boot-error-stack"></pre>
        <button class="btn boot-error-reset" id="boot-error-reset" type="button">Clear saved settings and reload</button>
      </details>
    </div>`;
  document.body.appendChild(overlay);
  return overlay;
}

async function withOverlay(body) {
  const hadFlag = Object.prototype.hasOwnProperty.call(window, '__foodMapBooted');
  const flag = window.__foodMapBooted;
  delete window.__foodMapBooted;
  const overlay = mountOldOverlay();
  try {
    return await quietly(() => body(overlay));
  } finally {
    overlay.remove();
    if (hadFlag) window.__foodMapBooted = flag;
    else delete window.__foodMapBooted;
  }
}

test('overlay: a boot error shows the error and three actions, the last one promising to keep meals', async () => {
  await withOverlay((overlay) => {
    wireBootResetButton();
    showBootError(new Error('overlay test failure', { cause: new Error('overlay root cause') }));

    assert(overlay.classList.contains('has-error'), 'overlay is in its error state');
    assertEqual(document.getElementById('boot-message').textContent, 'The app failed to load.');
    const stack = document.getElementById('boot-error-stack').textContent;
    assert(stack.includes('overlay test failure') && stack.includes('overlay root cause'),
      'the error and its cause are both in the details');
    assertEqual(document.getElementById('boot-error').hidden, false);
    assertEqual(document.getElementById('boot-error').open, true);

    const buttons = [...document.querySelectorAll('#boot-actions button')];
    assertEqual(buttons.map(b => b.id), ['boot-reload', 'boot-download-meals', 'boot-error-reset']);
    assertEqual(buttons[0].textContent, 'Reload');
    assert(buttons[1].textContent.startsWith('Download my meals'), 'second action downloads the meals');
    assert(/Clear saved settings/.test(buttons[2].textContent) && /keeps your meals/.test(buttons[2].textContent),
      `the clear action says the meals are kept, got "${buttons[2].textContent}"`);
    assertEqual(document.querySelectorAll('#boot-error-reset').length, 1, 'the old button was moved, not duplicated');
    assertEqual(document.getElementById('boot-actions').hidden, false);
    assert(document.getElementById('boot-note').textContent.includes('your saved meals stay'), 'a plain note explains the actions');
    assert(document.activeElement === buttons[0], 'the keyboard starts on Reload');
    assertEqual(buttons[0].getAttribute('aria-describedby'), 'boot-note', 'and a screen reader adds the note to it');
  });
});

test('overlay: a later error leaves the focus, the closed details and the message alone', async () => {
  await withOverlay(() => {
    showBootError(new Error('overlay focus first'));
    const download = document.getElementById('boot-download-meals');
    const details = document.getElementById('boot-error');
    const message = document.getElementById('boot-message');
    download.focus();
    details.open = false;
    const messageNode = message.firstChild;

    showBootError(new Error('overlay focus second'));

    assert(document.activeElement === download, 'the button the user moved to still has the focus');
    assertEqual(details.open, false, 'the details the user closed stay closed');
    assert(message.firstChild === messageNode, 'the message was not written a second time');
    assert(document.getElementById('boot-error-stack').textContent.includes('overlay focus second'),
      'the new error is in the details all the same');
    assertEqual([...document.querySelectorAll('#boot-actions button')].map(b => b.id),
      ['boot-reload', 'boot-download-meals', 'boot-error-reset'], 'the three actions keep their order');
  });
});

test('overlay: the benign ResizeObserver message never becomes a boot error', async () => {
  await withOverlay((overlay) => {
    showBootError(new Error('ResizeObserver loop completed with undelivered notifications.'));
    assert(!overlay.classList.contains('has-error'), 'overlay untouched');
    assertEqual(document.getElementById('boot-message').textContent, 'Loading food data…');
  });
});

test('overlay: further boot errors are added below the first, repeats once', async () => {
  await withOverlay(() => {
    const first = new Error('overlay first error');
    showBootError(first);
    showBootError(first);
    showBootError(new Error('overlay second error'));
    const stack = document.getElementById('boot-error-stack').textContent;
    assertEqual(stack.split('overlay first error').length - 1, 1, 'the repeated error is listed once');
    assert(stack.indexOf('overlay first error') < stack.indexOf('overlay second error'), 'in the order they happened');
  });
});

test('overlay: "Download my meals" with nothing saved says so instead of saving an empty file', async () => {
  const touched = [STATE_KEY, MEALS_KEY];
  const before = Object.fromEntries(touched.map(key => [key, localStorage.getItem(key)]));
  touched.forEach(key => localStorage.removeItem(key));
  const realClick = HTMLAnchorElement.prototype.click;
  const clicked = [];
  HTMLAnchorElement.prototype.click = function click() { clicked.push(this.download); };
  try {
    await withOverlay(() => {
      showBootError(new Error('overlay download test'));
      document.getElementById('boot-download-meals').click();
      assertEqual(clicked, [], 'no file was offered');
      assert(/no saved meals/i.test(document.getElementById('boot-note').textContent), 'the note says there is nothing to download');
    });
  } finally {
    HTMLAnchorElement.prototype.click = realClick;
    for (const [key, value] of Object.entries(before)) {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
  }
});

/* The load watchdog in index.html marks <html> when a file of the page
 * failed to download. If the app still comes up, the file was a style
 * sheet. Each part below uses a module instance of its own, because
 * hiding the overlay switches an instance to its after-boot mode for good. */
test('overlay: an app that comes up although a page file was missing says so in a notice', async () => {
  const freshModule = () => import(`../../src/boot-error.js?wboot-instance=${Math.random().toString(36).slice(2)}`);
  const root = document.documentElement;
  const original = console.error;
  console.error = () => {};
  const instances = [];
  try {
    // Nothing was marked: a clean start shows no notice.
    let overlay = mountOldOverlay();
    let fresh = await freshModule();
    instances.push(fresh);
    fresh.hideBootOverlay();
    assert(!noticeShown(), 'no notice after a clean start');
    overlay.remove();

    // A file was marked as failed before the app came up.
    root.setAttribute('data-load-failed', 'style');
    overlay = mountOldOverlay();
    fresh = await freshModule();
    instances.push(fresh);
    fresh.hideBootOverlay();
    assert(overlay.classList.contains('is-fading'), 'the overlay goes away as usual');
    assert(noticeShown(), 'a notice is shown');
    assert(/^Something went wrong: Part of the page could not be loaded/.test(noticeText()), `it says what happened, got "${noticeText()}"`);
    assert(/Reload/.test(noticeText()), 'and what to do');

    // Dismissed, it does not come back when the overlay is hidden a second time.
    noticeButton('dismiss').click();
    const realNow = Date.now;
    Date.now = () => realNow.call(Date) + 60000;
    try {
      fresh.hideBootOverlay();
    } finally {
      Date.now = realNow;
    }
    assert(!noticeShown(), 'shown once');
    overlay.remove();
  } finally {
    console.error = original;
    root.removeAttribute('data-load-failed');
    instances.forEach(instance => instance.dismissRuntimeNotice());
    document.querySelectorAll('#runtime-notice, #boot-overlay').forEach(el => el.remove());
  }
});

test('overlay: a data file that did not arrive says so, and offers no clearing of saved settings', async () => {
  await withOverlay((overlay) => {
    wireBootResetButton();
    const missing = new Error('src/data/ingredients.json fetch failed: 404');
    missing.dataFile = 'src/data/ingredients.json';
    // As the app reports it: wrapped, with the file's error as the cause.
    showBootError(new Error(`Dataset load failed: ${missing.message}`, { cause: missing }));

    assert(overlay.classList.contains('has-error'), 'overlay is in its error state');
    assert(/could not load its data/.test(document.getElementById('boot-message').textContent)
      && /connection/.test(document.getElementById('boot-message').textContent),
    `the message is about the connection, got "${document.getElementById('boot-message').textContent}"`);
    assert(document.getElementById('boot-error-stack').textContent.includes('src/data/ingredients.json'),
      'the details name the file');
    const shown = [...document.querySelectorAll('#boot-actions button')].filter(b => !b.hidden).map(b => b.id);
    assertEqual(shown, ['boot-reload', 'boot-download-meals'], 'Reload and Download my meals, no clearing');
    const note = document.getElementById('boot-note').textContent;
    assert(!/clearing/i.test(note) && /meals and settings are still here/.test(note), `got "${note}"`);

    // Any other error may come from saved state: the way out comes back.
    showBootError(new Error('a fault of another kind'));
    assertEqual(document.getElementById('boot-error-reset').hidden, false, 'clearing is offered again');
    assertEqual(document.getElementById('boot-message').textContent, 'The app failed to load.');
    assert(document.getElementById('boot-note').textContent.includes('your saved meals stay'));
  });
});

test('overlay: a browser without WebGL is told so, with no advice to clear saved settings', async () => {
  await withOverlay((overlay) => {
    wireBootResetButton();
    // As scene/setup.js raises it (it imports Three.js, so it is copied here).
    const noWebGl = new Error('This browser cannot draw the 3D view, because WebGL is not available here.',
      { cause: new Error('Error creating WebGL context.') });
    noWebGl.name = 'SceneUnavailableError';
    noWebGl.code = 'scene-unavailable';
    showBootError(noWebGl);

    assert(overlay.classList.contains('has-error'), 'overlay is in its error state');
    assertEqual(document.getElementById('boot-message').textContent, noWebGl.message, 'the message says what is missing');
    const shown = [...document.querySelectorAll('#boot-actions button')].filter(b => !b.hidden).map(b => b.id);
    assert(!shown.includes('boot-error-reset'), `no clearing of saved settings is offered (shown: ${shown.join(', ')})`);
    assert(shown.includes('boot-reload'), 'Reload stays');
    const note = document.getElementById('boot-note').textContent;
    assert(!/clear/i.test(note), `the note gives no advice to clear anything, got "${note}"`);
    assert(/WebGL|graphics/i.test(note), `the note says what may help, got "${note}"`);

    // Any other error may come from saved state: the way out comes back.
    showBootError(new Error('a fault of another kind'));
    assertEqual(document.getElementById('boot-error-reset').hidden, false, 'clearing is offered again');
    assertEqual(document.getElementById('boot-message').textContent, 'The app failed to load.');
  });
});

/* From here on the module is in its after-boot mode for the rest of the
 * page's life, so these two stay last. */
test('overlay: an error shown while booting becomes a notice when boot finishes anyway', async () => {
  await withOverlay(async (overlay) => {
    showBootError(new Error('overlay error during boot'));
    assert(overlay.classList.contains('has-error'));
    hideBootOverlay();
    assert(overlay.classList.contains('is-fading'), 'the overlay goes away');
    assert(noticeShown(), 'the error is kept as a notice');
    assertEqual(noticeText(), 'Something went wrong: overlay error during boot');
    await until(() => overlay.hidden, 'the overlay to be hidden');
    assert(overlay.classList.contains('has-error'), 'the overlay still records that boot was not clean');
  });
});

test('overlay: after boot, showBootError never covers the app; it shows a notice', async () => {
  await withOverlay((overlay) => {
    markBooted();
    assertEqual(window.__foodMapBooted, true, 'markBooted sets the flag the watchdog and the tests read');
    overlay.hidden = true;
    showBootError(new Error('overlay error after boot'));
    assertEqual(overlay.hidden, true, 'the overlay stays hidden');
    assert(!overlay.classList.contains('has-error'), 'and is not put into its error state');
    assert(noticeShown(), 'a notice is shown instead');
    assertEqual(noticeText(), 'Something went wrong: overlay error after boot');
  });
});
