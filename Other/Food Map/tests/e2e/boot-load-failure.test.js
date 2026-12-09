import { test, assert, assertEqual, loadData } from '../lib/harness.js';
import { openApp, waitFor, sleep } from '../lib/app-driver.js';

/* What the page does when it cannot start.
 *
 * Each test loads the real index.html (same head, same watchdog script,
 * same overlay markup, same style sheets) with only its module entry
 * swapped for a small stand-in that fails, stalls or boots on purpose.
 * Nothing here starts the 3D app, except the last test, which checks that
 * the app picks up what the error screen left behind. */

const LOAD_FAILURE = 'Food Map could not load. Check your connection and reload.';
const LOADING = 'Loading food data…';
const ENTRY_TAG = /<script type="module" src="src\/main\.js"><\/script>/;
const TIME_LIMIT = 'var STALL_AFTER_READY_MS = 25000;';

/* Records every file of the page that fails to load, from before anything
 * else in the page runs. A scenario lists the failures it causes on
 * purpose; anything else means the test server did not deliver a file
 * (a busy machine can refuse a connection), which sets off the watchdog
 * for a reason the test did not arrange. */
const LOAD_PROBE = `<script>
  window.__wbootLoadErrors = [];
  window.addEventListener('error', function (ev) {
    var el = ev.target;
    if (el && el !== window && el.tagName) window.__wbootLoadErrors.push(el.src || el.href || 'inline ' + el.tagName);
  }, true);
</script>`;

/* Fetched once and shared by every scenario. A refused connection (fetch
 * rejects with a TypeError) is asked again a few times; an HTTP error
 * status is an answer, and fails at once. */
let sourceCache = null;
async function pageSource() {
  for (let attempt = 1; sourceCache === null; attempt++) {
    try {
      const res = await fetch('/index.html', { cache: 'no-store' });
      assert(res.ok, `index.html: HTTP ${res.status}`);
      sourceCache = await res.text();
    } catch (err) {
      if (attempt >= 4 || !(err instanceof TypeError)) throw err;
      await sleep(300 * attempt);
    }
  }
  return sourceCache;
}

/**
 * Open index.html with its entry module replaced.
 *   entry     — HTML that takes the place of the <script type="module" src="src/main.js"> tag
 *   limitMs   — shorten the watchdog's time limit (the real one is 25 s)
 *   headExtra — HTML appended to <head>
 */
async function openPage({ entry, limitMs = null, headExtra = '' }) {
  let html = await pageSource();
  assert(ENTRY_TAG.test(html), 'index.html has the module entry tag these tests replace');
  html = html.replace(ENTRY_TAG, () => entry);
  if (limitMs !== null) {
    assert(html.includes(TIME_LIMIT), 'index.html has the watchdog time limit these tests shorten');
    html = html.replace(TIME_LIMIT, `var STALL_AFTER_READY_MS = ${limitMs};`);
  }
  // A srcdoc page has no address of its own; relative URLs need a base.
  html = html.replace('<head>', () => `<head><base href="${location.origin}/">${LOAD_PROBE}`);
  if (headExtra) html = html.replace('</head>', () => `${headExtra}</head>`);

  const frame = document.createElement('iframe');
  frame.style.cssText = 'width:1000px;height:700px;border:0;display:block;';
  frame.srcdoc = html;
  document.body.appendChild(frame);
  const page = {
    frame,
    get win() { return frame.contentWindow; },
    get doc() { return frame.contentDocument; },
    $: (selector) => frame.contentDocument.querySelector(selector),
    $$: (selector) => Array.from(frame.contentDocument.querySelectorAll(selector)),
    message: () => {
      const el = frame.contentDocument && frame.contentDocument.getElementById('boot-message');
      return el ? el.textContent : null;
    },
    isVisible(el) {
      if (!el) return false;
      const style = frame.contentWindow.getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
    },
    visibleButtons() {
      return page.$$('#boot-overlay button').filter(b => page.isVisible(b)).map(b => b.textContent.trim());
    },
    loadErrors() {
      const list = frame.contentWindow && frame.contentWindow.__wbootLoadErrors;
      return list ? Array.from(list, String) : [];
    },
    close() { frame.remove(); },
  };
  try {
    await waitFor(() => page.message() !== null, { label: 'the page to parse', timeout: 30000 });
  } catch (err) {
    page.close();
    throw err;
  }
  return page;
}

/**
 * Run `body(page)` against a freshly opened page.
 *   breaks — parts of the URLs this scenario makes fail on purpose
 *   before — runs before each attempt (to put saved data in place)
 * If the body fails and a file the scenario did not break failed to load,
 * the scenario was not the one the test set up, so it is set up again, a
 * few times at most and a little later each time.
 */
async function withPage({ breaks = [], before = null, ...options }, body) {
  const attempts = 5;
  for (let attempt = 1; ; attempt++) {
    if (before) before();
    const page = await openPage(options);
    try {
      return await body(page);
    } catch (err) {
      const stray = page.loadErrors().filter(url => !breaks.some(part => url.includes(part)));
      if (!stray.length) throw err;
      if (attempt === attempts) {
        throw new Error(`${err.message} [after ${attempts} attempts; files that failed to load on their own: ${stray.join(', ')}]`);
      }
      fetch('/__log', { method: 'POST', body: `boot tests: setting the page up again, these files failed to load on their own: ${stray.join(', ')}` })
        .catch(() => {});
    } finally {
      // A page closed in mid-download leaves the test server with requests
      // cut off half-way, which it reports as errors of its own.
      await waitFor(() => page.doc && page.doc.readyState === 'complete', { timeout: 5000, label: 'the page to finish loading' })
        .catch(() => {});
      page.close();
    }
    await sleep(400 * attempt);
  }
}

/* What the watchdog leaves on <html> when a file of the page failed to
 * download: "script", "style", or null when every file arrived. */
const failedFileMark = (page) => page.doc.documentElement.getAttribute('data-load-failed');

function assertLoadFailureScreen(page, context) {
  const overlay = page.$('#boot-overlay');
  assert(page.isVisible(overlay), `${context}: the overlay is on screen`);
  assertEqual(page.message(), LOAD_FAILURE, `${context}: message`);
  // The class the e2e driver reads to tell a page that never got going
  // from one that is merely slow.
  assert(overlay.classList.contains('is-stalled'), `${context}: the overlay is marked as stalled`);
  assert(!overlay.classList.contains('has-error'), `${context}: this is not the app's own error screen`);
  assert(!page.isVisible(page.$('.boot-spinner')), `${context}: the spinner is gone`);
  assertEqual(page.visibleButtons(), ['Reload'], `${context}: the only action is Reload`);
}

const STAND_IN = {
  missingEntry: '<script type="module" src="src/__wboot_no_such_entry__.js"></script>',
  missingImport: '<script type="module">import "/src/__wboot_no_such_module__.js"; window.__wbootEntryRan = true;</script>',
  brokenImport: '<script type="module">import { noSuchExport } from "/src/util/dom.js"; window.__wbootEntryRan = true;</script>',
  neverBoots: '<script type="module">window.__wbootEntryRan = true;</script>',
  boots: `<script type="module">
    import { hideBootOverlay, markBooted } from "/src/boot-error.js";
    hideBootOverlay();
    markBooted();
    window.__wbootEntryRan = true;
  </script>`,
  // Comes up only once the watchdog has seen a file fail, as an app does
  // whose style sheet was refused while its data was still loading.
  bootsAfterFileFailure: `<script type="module">
    import { hideBootOverlay, markBooted } from "/src/boot-error.js";
    const pause = () => new Promise(resolve => setTimeout(resolve, 50));
    while (!document.documentElement.hasAttribute("data-load-failed")) await pause();
    hideBootOverlay();
    markBooted();
    window.__wbootEntryRan = true;
  </script>`,
  bootFails: `<script type="module">
    import { showBootError, wireBootResetButton } from "/src/boot-error.js";
    wireBootResetButton();
    showBootError(new Error("W-BOOT simulated boot failure"));
    window.__wbootEntryRan = true;
  </script>`,
  // The app's own way of reporting a data file it could not fetch.
  dataFileMissing: `<script type="module">
    import { showBootError, wireBootResetButton } from "/src/boot-error.js";
    import { loadJson } from "/src/util/load.js";
    wireBootResetButton();
    try {
      await loadJson("src/data/__wboot_no_such_data__.json");
    } catch (err) {
      showBootError(new Error("Dataset load failed: " + err.message, { cause: err }));
    }
    window.__wbootEntryRan = true;
  </script>`,
  bootFailsLater: `<script type="module">
    import { showBootError, wireBootResetButton } from "/src/boot-error.js";
    wireBootResetButton();
    window.__wbootFailNow = () => showBootError(new Error("W-BOOT late boot failure"));
    window.__wbootEntryRan = true;
  </script>`,
};

const entryRan = (page) => waitFor(() => page.win && page.win.__wbootEntryRan === true,
  { label: 'the stand-in entry module to run', timeout: 30000 });
const loadFailureShown = (page) => waitFor(() => page.message() === LOAD_FAILURE,
  { label: 'the load-failure message', timeout: 15000 });

// --- The watchdog ---------------------------------------------------------------

test('watchdog: an entry module that cannot be downloaded gives a plain message and a working Reload', async () => {
  await withPage({ entry: STAND_IN.missingEntry, breaks: ['__wboot_no_such_entry__'] }, async (page) => {
    // The real 25 s limit is in force, so only the failed download can explain a prompt message.
    await loadFailureShown(page);
    assertLoadFailureScreen(page, 'missing entry module');
    assertEqual(page.loadErrors().length, 1, 'exactly the one file failed');
    assertEqual(failedFileMark(page), 'script', 'the page is marked: a script did not arrive');

    // Reload reloads: the window is replaced, and the page ends up in the same state.
    page.win.__wbootMarker = true;
    page.$('#boot-reload').click();
    await waitFor(() => page.win && page.win.__wbootMarker === undefined && page.message() !== null,
      { label: 'the page to reload', timeout: 15000 });
    await loadFailureShown(page);
  });
});

test('watchdog: a module the entry imports is missing', async () => {
  await withPage({ entry: STAND_IN.missingImport, breaks: ['inline SCRIPT'] }, async (page) => {
    await loadFailureShown(page);
    assertLoadFailureScreen(page, 'missing imported module');
    assertEqual(page.win.__wbootEntryRan, undefined, 'the entry module never ran');
    assertEqual(failedFileMark(page), 'script');
  });
});

test('watchdog: a script that fails to link before the app starts is reported with its error', async () => {
  await withPage({ entry: STAND_IN.brokenImport }, async (page) => {
    await loadFailureShown(page);
    assertLoadFailureScreen(page, 'broken import');
    const note = page.$('#boot-note');
    assert(page.isVisible(note), 'the error text is shown under the message');
    assert(note.textContent.includes('noSuchExport'), `it names what went wrong, got "${note.textContent}"`);
    assertEqual(page.loadErrors(), [], 'every file loaded; the failure was in the code');
    assertEqual(failedFileMark(page), null, 'so the page is not marked as missing a file');
  });
});

test('watchdog: a style sheet that fails to load is reported', async () => {
  await withPage({
    entry: STAND_IN.neverBoots,
    headExtra: '<link rel="stylesheet" href="src/styles/__wboot_no_such_sheet__.css">',
    breaks: ['__wboot_no_such_sheet__'],
  }, async (page) => {
    await loadFailureShown(page);
    assertLoadFailureScreen(page, 'missing style sheet');
    assertEqual(failedFileMark(page), 'style', 'the page is marked: a style sheet did not arrive');
  });
});

test('watchdog: an explanation that arrives after the plain message is added to it', async () => {
  await withPage({
    entry: STAND_IN.neverBoots,
    headExtra: '<link rel="stylesheet" href="src/styles/__wboot_no_such_sheet__.css">',
    breaks: ['__wboot_no_such_sheet__'],
  }, async (page) => {
    await loadFailureShown(page);
    assert(!page.isVisible(page.$('#boot-note')), 'a failed download comes without an explanation');

    // An uncaught error before the app has started, as a script that fails to link raises.
    page.win.dispatchEvent(new page.win.ErrorEvent('error', { message: 'W-BOOT late explanation' }));
    await waitFor(() => page.isVisible(page.$('#boot-note')), { label: 'the explanation to be shown', timeout: 5000 });
    assertEqual(page.$('#boot-note').textContent, 'W-BOOT late explanation');
    assertLoadFailureScreen(page, 'with a late explanation');

    page.win.dispatchEvent(new page.win.ErrorEvent('error', { message: 'W-BOOT another one' }));
    await sleep(150);
    assertEqual(page.$('#boot-note').textContent, 'W-BOOT late explanation', 'the first explanation stays');
  });
});

test('watchdog: a page that has not booted by the time limit says so', async () => {
  await withPage({ entry: STAND_IN.neverBoots, limitMs: 1500 }, async (page) => {
    await entryRan(page);
    assertEqual(page.message(), LOADING, 'still loading before the limit');
    assertEqual(page.visibleButtons(), [], 'no buttons while loading');
    await loadFailureShown(page);
    assertLoadFailureScreen(page, 'time limit');
    assertEqual(page.loadErrors(), [], 'every file loaded; only the time ran out');
    assertEqual(failedFileMark(page), null, 'so the page is not marked as missing a file');
  });
});

test('watchdog: stays quiet once the app has booted', async () => {
  await withPage({ entry: STAND_IN.boots, limitMs: 300, breaks: ['__wboot_no_such_file__'] }, async (page) => {
    await entryRan(page);
    await waitFor(() => page.$('#boot-overlay').hidden, { label: 'the overlay to be hidden after boot' });
    assertEqual(page.message(), LOADING, 'nothing rewrote the message on the way to booting');
    await sleep(900); // well past the shortened limit

    // A file failing to load after boot is not a boot failure either.
    const script = page.doc.createElement('script');
    const failed = new Promise(resolve => script.addEventListener('error', resolve, { once: true }));
    script.src = `${location.origin}/__wboot_no_such_file__.js`;
    page.doc.head.appendChild(script);
    await failed;
    await sleep(100);

    assertEqual(page.$('#boot-overlay').hidden, true, 'the overlay stays hidden');
    assertEqual(page.message(), LOADING, 'and its message was never rewritten');
    assertEqual(page.$('#boot-actions').hidden, true);
    assert(!page.$('#boot-overlay').classList.contains('is-stalled'));
    assertEqual(page.win.__foodMapBooted, true);
    assertEqual(page.doc.documentElement.hasAttribute('data-load-failed'), false, 'the page is not marked as partly loaded');
    const notice = page.$('#runtime-notice');
    assert(!notice || notice.hidden, 'and no notice was raised for it');
  });
});

test('watchdog: a style sheet that fails while the app still comes up leaves a notice behind', async () => {
  await withPage({
    entry: STAND_IN.bootsAfterFileFailure,
    headExtra: '<link rel="stylesheet" href="src/styles/__wboot_no_such_sheet__.css">',
    breaks: ['__wboot_no_such_sheet__'],
  }, async (page) => {
    await entryRan(page);
    assertEqual(failedFileMark(page), 'style', 'the watchdog marked the page');
    await waitFor(() => page.$('#boot-overlay').hidden, { label: 'the overlay to be hidden after boot' });
    assertEqual(page.visibleButtons(), [], 'the load-failure message and its Reload button went with the overlay');
    assert(!page.$('#boot-overlay').classList.contains('is-stalled'), 'the overlay is no longer marked as stalled');
    assertEqual(failedFileMark(page), 'style', 'the mark on the page stays: the file is still missing');

    const notice = page.$('#runtime-notice');
    assert(page.isVisible(notice), 'a notice stays on screen');
    const text = notice.querySelector('.runtime-notice-message').textContent;
    assert(text.includes('Part of the page could not be loaded'), `it says why the page may look wrong, got "${text}"`);
    assert(page.isVisible(notice.querySelector('[data-action="reload"]')), 'and offers Reload');
  });
});

test('watchdog: leaves a real boot error alone', async () => {
  await withPage({ entry: STAND_IN.bootFails, limitMs: 300 }, async (page) => {
    await entryRan(page);
    await sleep(900); // well past the shortened limit
    const overlay = page.$('#boot-overlay');
    assert(overlay.classList.contains('has-error'), 'the error screen is still up');
    assert(!overlay.classList.contains('is-stalled'), 'the watchdog did not mark it as a load failure');
    assertEqual(page.message(), 'The app failed to load.');
    assert(page.$('#boot-error-stack').textContent.includes('W-BOOT simulated boot failure'), 'with the real error');
  });
});

test('watchdog: a boot error that arrives after the load-failure message replaces it', async () => {
  await withPage({ entry: STAND_IN.bootFailsLater, limitMs: 200 }, async (page) => {
    await entryRan(page);
    await loadFailureShown(page);
    page.win.__wbootFailNow();
    const overlay = page.$('#boot-overlay');
    assert(overlay.classList.contains('has-error') && !overlay.classList.contains('is-stalled'));
    assertEqual(page.message(), 'The app failed to load.');
    assertEqual(page.visibleButtons().length, 3, 'the error screen has its three actions');
    assert(page.$('#boot-error-stack').textContent.includes('W-BOOT late boot failure'));
  });
});

// --- The boot error screen ------------------------------------------------------

function clearSavedData() {
  const doomed = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith('foodMap.')) doomed.push(key);
  }
  doomed.forEach(key => localStorage.removeItem(key));
}

test('boot error screen: Reload, Download my meals, and Clear saved settings that keeps the meals', async () => {
  const ingredients = await loadData('src/data/ingredients.json');
  assert(ingredients.length >= 2, 'the ingredient data is available');
  const mealA = { id: 'wboot-e2e-a', name: 'W-BOOT meal A', ingredients: [{ ingredientId: ingredients[0].id, grams: 120 }], tags: [] };
  const mealB = { id: 'wboot-e2e-b', name: 'W-BOOT meal B', ingredients: [{ ingredientId: ingredients[1].id, grams: 80 }], tags: [] };

  // Meal A is in both places the app keeps meals, meal B only in the meals
  // key; the settings carry a view level that is not the default.
  const saveSomething = () => {
    clearSavedData();
    localStorage.setItem('foodMap.state.v1', JSON.stringify({ version: 1, viewLevel: 'category', userMeals: [mealA] }));
    localStorage.setItem('foodMap.userMeals', JSON.stringify([mealA, mealB]));
    localStorage.setItem('foodMap.theme', 'dark');
    localStorage.setItem('foodMap.tutorialSeen', '1');
  };

  try {
    await withPage({ entry: STAND_IN.bootFails, before: saveSomething }, async (page) => {
      await entryRan(page);
      const overlay = page.$('#boot-overlay');
      assert(page.isVisible(overlay) && overlay.classList.contains('has-error'), 'the error screen is up');
      assertEqual(page.message(), 'The app failed to load.');
      assert(page.isVisible(page.$('#boot-error-stack')), 'the error text is visible');

      const buttons = page.$$('#boot-actions button').filter(b => page.isVisible(b));
      assertEqual(buttons.map(b => b.id), ['boot-reload', 'boot-download-meals', 'boot-error-reset']);
      assertEqual(buttons[0].textContent, 'Reload');
      assertEqual(buttons[1].textContent, 'Download my meals (2)');
      assert(/keeps your meals/i.test(buttons[2].textContent), `the clear action says the meals are kept: "${buttons[2].textContent}"`);
      for (const button of buttons) {
        const rect = button.getBoundingClientRect();
        assert(rect.width > 0 && rect.height >= 32 && rect.bottom <= page.win.innerHeight, `"${button.textContent}" is on screen`);
      }

      // Download: capture the file instead of letting the browser save it.
      const blobs = [];
      const saves = [];
      page.win.URL.createObjectURL = (blob) => { blobs.push(blob); return 'blob:wboot-captured'; };
      page.win.URL.revokeObjectURL = () => {};
      page.win.HTMLAnchorElement.prototype.click = function click() { saves.push(this.download); };
      buttons[1].click();
      assertEqual(saves.length, 1, 'one file was offered');
      assert(/^food-map-meals-\d{4}-\d{2}-\d{2}\.json$/.test(saves[0]), `file name "${saves[0]}"`);
      const file = JSON.parse(await blobs[0].text());
      assertEqual(file.version, 1);
      assertEqual(file.userMeals.map(m => m.id), ['wboot-e2e-a', 'wboot-e2e-b'], 'both saved meals, each once');
      assert(page.$('#boot-note').textContent.includes(saves[0]), 'the screen says which file was saved');
      assertEqual(JSON.parse(localStorage.getItem('foodMap.state.v1')).viewLevel, 'category', 'downloading changes nothing');

      // Clear: settings go, meals stay, and the page reloads.
      page.win.__wbootMarker = true;
      buttons[2].click();
      assertEqual(localStorage.getItem('foodMap.state.v1'), null, 'the settings blob is gone');
      assertEqual(localStorage.getItem('foodMap.theme'), null, 'and so is the saved theme');
      assertEqual(JSON.parse(localStorage.getItem('foodMap.userMeals')).map(m => m.id), ['wboot-e2e-a', 'wboot-e2e-b'],
        'every saved meal is still in storage');
      assertEqual(localStorage.getItem('foodMap.tutorialSeen'), '1', 'the tour is not shown again');

      // The page being replaced can still have a save queued. One that
      // lands after the click must not bring the old settings back.
      localStorage.setItem('foodMap.state.v1', JSON.stringify({ version: 1, viewLevel: 'category', userMeals: [mealA] }));
      await waitFor(() => page.win && page.win.__wbootMarker === undefined, { label: 'the page to reload after clearing', timeout: 15000 });
      assertEqual(localStorage.getItem('foodMap.state.v1'), null, 'settings written while the page was on its way out are gone too');
      assertEqual(JSON.parse(localStorage.getItem('foodMap.userMeals')).map(m => m.id), ['wboot-e2e-a', 'wboot-e2e-b'],
        'and the meals are still there');
    });

    // The real app, started on what the error screen left behind.
    const app = await openApp({ keepStorage: true });
    try {
      app.assertHealthy('booting after "Clear saved settings"');
      const kept = (app.get('userMeals') || []).map(m => m.id);
      assert(kept.includes('wboot-e2e-a') && kept.includes('wboot-e2e-b'),
        `the app loads the kept meals, got ${JSON.stringify(kept)}`);
      assertEqual(app.get('viewLevel'), 'individual', 'the cleared settings are back at their defaults');
    } finally {
      app.close();
    }
  } finally {
    clearSavedData();
  }
});

test('boot error screen: a data file that could not be fetched is a connection problem, with no clearing offered', async () => {
  await withPage({ entry: STAND_IN.dataFileMissing, breaks: ['__wboot_no_such_data__'] }, async (page) => {
    await entryRan(page);
    const overlay = page.$('#boot-overlay');
    assert(page.isVisible(overlay) && overlay.classList.contains('has-error'), 'the error screen is up');
    assert(/could not load its data/.test(page.message()) && /connection/.test(page.message()),
      `the message is about the connection: "${page.message()}"`);
    assert(page.$('#boot-error-stack').textContent.includes('__wboot_no_such_data__.json'), 'the details name the file');
    const buttons = page.visibleButtons();
    assert(buttons.length === 2 && buttons[0] === 'Reload' && buttons[1].startsWith('Download my meals'),
      `clearing the saved settings cannot bring a file back, so it is not offered: ${JSON.stringify(buttons)}`);
    assert(!/clearing/i.test(page.$('#boot-note').textContent), 'nor suggested in the note');
  });
});
