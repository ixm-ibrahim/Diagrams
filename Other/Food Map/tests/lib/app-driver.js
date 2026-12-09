/* Drive the real app from an e2e test.
 *
 *   import { openApp } from '../lib/app-driver.js';
 *   const app = await openApp({ state: { viewLevel: 'meal' } });
 *   app.set({ restrictions: ['halal'] });
 *   await app.settle();
 *   assert(app.visibleIds().length < app.dataset().length);
 *   app.close();
 *
 * The app is loaded in a same-origin iframe, so its saved settings live in
 * this page's localStorage. openApp() wipes every `foodMap.*` key first,
 * marks the tour as seen, and writes whatever the test asks for, so each test
 * starts from a known state. Tests run one at a time; always close() the app.
 *
 * `state` is the app's own observable (window.__foodMapState) and `fm` is the
 * read-only debug handle main.js exposes (window.__foodMap).
 */

const STORAGE_PREFIX = 'foodMap.';
const STATE_KEY = 'foodMap.state.v1';

function appStorageKeys() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(STORAGE_PREFIX)) keys.push(key);
  }
  return keys;
}

function clearAppStorage() {
  appStorageKeys().forEach(key => localStorage.removeItem(key));
}

function snapshotAppStorage() {
  return appStorageKeys().map(key => [key, localStorage.getItem(key)]);
}

function restoreAppStorage(snapshot) {
  clearAppStorage();
  snapshot.forEach(([key, value]) => localStorage.setItem(key, value));
}

export const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

export async function waitFor(predicate, { timeout = 15000, interval = 50, label = 'condition' } = {}) {
  const started = performance.now();
  for (;;) {
    let value;
    try { value = await predicate(); } catch { value = false; }
    if (value) return value;
    if (performance.now() - started > timeout) throw new Error(`timed out waiting for ${label}`);
    await sleep(interval);
  }
}

/**
 * Open the app.
 *   state    — partial saved state merged into foodMap.state.v1 before load
 *              (the same keys the app persists, e.g. { viewLevel: 'meal' }).
 *   storage  — extra raw localStorage entries, e.g. { 'foodMap.tutorialSeen': null }
 *              (null removes the key).
 *   keepStorage — don't wipe foodMap.* first (to test what survives a reload).
 *   hash     — URL fragment, e.g. '#...'.
 *   expectBootError — resolve instead of throwing when the boot overlay shows an error.
 *   beforeBoot — (win) => …, called on the app page's window before its
 *              modules run, to take something away from the browser (WebGL).
 */
export async function openApp({
  state = null, storage = {}, keepStorage = false, hash = '',
  width = 1280, height = 800, timeout = 60000, expectBootError = false, beforeBoot = null,
} = {}) {
  if (!keepStorage) {
    clearAppStorage();
    localStorage.setItem('foodMap.tutorialSeen', '1');
  }
  if (state) {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(STATE_KEY) || '{}') || {}; } catch { saved = {}; }
    localStorage.setItem(STATE_KEY, JSON.stringify({ version: 1, ...saved, ...state }));
  }
  for (const [key, value] of Object.entries(storage)) {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
  }
  /* A load that is thrown away may already have saved settings of its own
   * (the app flushes a pending save when its page goes away), so the storage
   * the test asked for is put back before every further load. */
  const preparedStorage = snapshotAppStorage();

  const errors = [];
  let frame = null;

  /* The frame's document is unreadable while it navigates and if the browser
   * shows its own error page, so every look inside is guarded. */
  const peek = (read, fallback = null) => {
    try { return read(frame.contentWindow, frame.contentDocument); } catch { return fallback; }
  };
  const bootErrorText = () => peek((win, doc) => {
    const overlay = doc && doc.getElementById('boot-overlay');
    if (!overlay || !overlay.classList.contains('has-error')) return null;
    const stack = doc.getElementById('boot-error-stack');
    return (stack && stack.textContent) || 'boot overlay is in its error state';
  });
  /* A file the page asked for and never received (a refused connection on a
   * busy machine). A missing module means the page can never boot; a missing
   * style sheet means it boots with the wrong layout. Either way the load is
   * not a fair test of the app, so it is thrown away and tried again. */
  const lostRequest = () => peek((win, doc) => {
    if (doc && doc.documentElement.hasAttribute('data-load-failed')) return 'a script or style sheet';
    const overlay = doc && doc.getElementById('boot-overlay');
    if (overlay && overlay.classList.contains('is-stalled') && !win.__foodMapState) return 'the app code';
    const origin = win.location.origin;
    const lost = win.performance.getEntriesByType('resource').find(entry =>
      entry.name.startsWith(origin) && entry.responseStatus === 0
      && entry.transferSize === 0 && entry.decodedBodySize === 0);
    return lost ? lost.name.slice(origin.length) : null;
  });
  /* The page itself never arrived: the frame still holds its empty first
   * document, or the browser's own error page (which cannot be read). */
  const pageMissing = () => {
    try {
      const doc = frame.contentDocument;
      if (!doc) return true;
      return !doc.getElementById('boot-overlay') && !frame.contentWindow.__foodMapState;
    } catch { return true; }
  };

  const MAX_LOADS = 4;
  /* How long a load may show no page at all before it is tried again. Each
   * further load is given longer, since a machine that slow needs patience
   * more than it needs another request. */
  const PAGE_GRACE_MS = 10000;
  const started = performance.now();
  for (let load = 1; ; load++) {
    if (load > 1) restoreAppStorage(preparedStorage);
    const loadStarted = performance.now();
    frame = document.createElement('iframe');
    frame.style.cssText = `width:${width}px;height:${height}px;border:0;display:block;`;
    frame.src = `/index.html?e2e=${Date.now()}${hash}`;
    document.body.appendChild(frame);
    if (typeof beforeBoot === 'function') {
      /* The app's modules run once the page is parsed and they have all
       * arrived; the hook gets the page's window as soon as the page
       * exists, well before that. */
      const until = performance.now() + PAGE_GRACE_MS * load;
      while (performance.now() < until) {
        const win = peek(w => (w && w.document && w.document.URL.includes('/index.html') ? w : null));
        if (win) { beforeBoot(win); break; }
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }

    let retry = null;
    for (;;) {
      const failure = bootErrorText();
      if (failure) {
        if (expectBootError) break;
        frame.remove();
        throw new Error('app failed to boot: ' + failure);
      }
      const booted = peek(win => !!(win && win.__foodMapBooted && win.__foodMap), false);
      const lost = lostRequest()
        || (pageMissing() && performance.now() - loadStarted > PAGE_GRACE_MS * load ? 'the page itself' : null);
      if (lost && load < MAX_LOADS && !expectBootError) { retry = lost; break; }
      if (booted) break;
      if (performance.now() - started > timeout) {
        const message = peek((win, doc) => {
          const el = doc && doc.getElementById('boot-message');
          return el ? el.textContent : 'no boot message';
        }, 'page unreadable');
        frame.remove();
        throw new Error(`app did not finish booting within ${timeout} ms (${message}`
          + `${lost ? `; never received ${lost}` : ''})`);
      }
      await sleep(50);
    }
    if (!retry) break;
    frame.remove();
    await sleep(1200 * load); // let the burst of requests from the failed load drain
  }

  const win = frame.contentWindow;
  const doc = frame.contentDocument;
  win.addEventListener('error', (ev) => {
    errors.push(String((ev.error && (ev.error.stack || ev.error.message)) || ev.message));
  });
  win.addEventListener('unhandledrejection', (ev) => {
    errors.push(String((ev.reason && (ev.reason.stack || ev.reason.message)) || ev.reason));
  });

  const app = {
    frame, win, doc, errors,
    state: win.__foodMapState,
    fm: win.__foodMap,
    get: (key) => win.__foodMapState.get(key),
    set: (patch) => win.__foodMapState.set(patch),
    /** Let debounced work (microtasks, rAF-coalesced renders, 300 ms autosave) finish. */
    settle: (ms = 450) => sleep(ms),
    waitFor,
    /** The dataset currently plotted (ingredients, categories or meals). */
    dataset: () => (win.__foodMap ? win.__foodMap.getDataset() : []),
    /** Ids the active filters hide, in the current dataset's id space. */
    hiddenIds: () => (win.__foodMap && win.__foodMap.getHiddenIds()) || new Set(),
    visibleIds() {
      const hidden = this.hiddenIds();
      return this.dataset().map(item => item.id).filter(id => !hidden.has(id));
    },
    visibleNames() {
      const hidden = this.hiddenIds();
      return this.dataset().filter(item => !hidden.has(item.id)).map(item => item.name);
    },
    /** Text of the error overlay if the app is showing it, else null. */
    errorOverlay: bootErrorText,
    /** Throws if the app raised an error overlay or logged an uncaught error. */
    assertHealthy(context = '') {
      const overlay = bootErrorText();
      if (overlay) throw new Error(`${context ? context + ': ' : ''}error overlay shown: ${overlay.split('\n')[0]}`);
      if (errors.length) throw new Error(`${context ? context + ': ' : ''}uncaught error: ${errors[0].split('\n')[0]}`);
    },
    savedState() {
      try { return JSON.parse(localStorage.getItem(STATE_KEY) || 'null'); } catch { return null; }
    },
    $: (selector) => doc.querySelector(selector),
    $$: (selector) => Array.from(doc.querySelectorAll(selector)),
    click(selector) {
      const el = typeof selector === 'string' ? doc.querySelector(selector) : selector;
      if (!el) throw new Error(`nothing matches ${selector}`);
      el.click();
      return el;
    },
    close() { frame.remove(); },
  };
  return app;
}

/** Open the app, run `body(app)`, and always close it. */
export async function withApp(options, body) {
  const app = await openApp(options);
  try {
    return await body(app);
  } finally {
    app.close();
  }
}
