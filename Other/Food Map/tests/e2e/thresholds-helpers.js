/* Shared by the W-THRESH e2e tests (not a test file itself). */

import { openApp, sleep } from '../lib/app-driver.js';

/* Time allowed for one test, by how many times it loads the app. A load that
 * does not get through is made again (see openAppPatiently), and each try
 * can take the driver's full 60 s wait, which is half the harness's default
 * allowance for a whole test. */
export const ONE_LOAD = { timeout: 240000 };
export const TWO_LOADS = { timeout: 420000 };

const LOADS_TRIED = 3;
/* Before a load is made again, what the failed one was still downloading is
 * left to finish. Taking its frame away mid-download aborts those transfers,
 * and the next load would start while the server is still busy with them. */
const PAUSE_BEFORE_NEXT_LOAD_MS = 4000;

/* The page in `frame` shows its "could not load" screen and its code never
 * started: a file of the app did not arrive, so this load cannot finish. A
 * boot that is only slow has started its code (main.js publishes
 * __foodMapState first thing) and is left to finish. Returns what the page
 * says about it, or null. */
function loadFailure(frame) {
  try {
    const doc = frame.contentDocument;
    const win = frame.contentWindow;
    const overlay = doc && doc.getElementById('boot-overlay');
    if (!overlay || !overlay.classList.contains('is-stalled') || !win || win.__foodMapState) return null;
    const note = doc.getElementById('boot-note');
    return (note && !note.hidden && note.textContent.trim()) || 'a file of the app did not load';
  } catch {
    return null;
  }
}

/* One load. Resolves to { app }, or to { failure: text } when the load did
 * not get through. Rejects when the app raised an error while booting. */
async function loadOnce(options) {
  const attempt = openApp(options);
  // The driver has added its frame to the page by the time it first waits.
  const frame = Array.from(document.querySelectorAll('iframe')).pop();
  let over = false;
  const finished = attempt
    .then((app) => ({ app }), (error) => ({ error }))
    .finally(() => { over = true; });
  const stuck = (async () => {
    while (!over) {
      const failure = frame && loadFailure(frame);
      if (failure) return { failure };
      await sleep(100);
    }
    return finished;
  })();

  const result = await Promise.race([finished, stuck]);
  if (result.app) return result;
  let failure = result.failure;
  if (!failure) {
    const text = String((result.error && result.error.message) || result.error);
    /* When the page itself is refused the frame holds the browser's own
     * error page, and the driver's first look inside it is blocked. */
    const pageRefused = (result.error && result.error.name === 'SecurityError') || /cross-origin/i.test(text);
    if (!pageRefused && !/did not finish booting/.test(text)) throw result.error;
    failure = pageRefused ? 'the page itself did not load' : text;
  }
  await sleep(PAUSE_BEFORE_NEXT_LOAD_MS);
  /* After a failure spotted here the driver goes on polling this frame until
   * its own wait runs out and then rejects; `finished` has taken that
   * rejection already. */
  if (frame) frame.remove();
  return { failure };
}

/**
 * openApp, made again when a load does not get through.
 *
 * The app asks for about sixty files at once. On a busy machine the test
 * server now and then refuses one of those connections, and a module that
 * fails to download leaves the app on its "could not load" screen with
 * nothing wrong in the code under test. The next load gets through. A load
 * that fails because of the code fails every time, and an error raised
 * while booting ("app failed to boot") is not retried at all.
 *
 * A load that cannot finish is given up on as soon as the page says so; a
 * slow one gets the driver's full wait, because on a machine busy enough to
 * refuse connections a healthy boot is slow too.
 */
export async function openAppPatiently(options = {}) {
  const failures = [];
  while (failures.length < LOADS_TRIED) {
    const result = await loadOnce(options);
    if (result.app) return result.app;
    failures.push(result.failure);
  }
  throw new Error(`the app did not load in ${failures.length} tries: ${failures.join(' | ')}`);
}

/** Open the app (see openAppPatiently), run `body(app)`, and always close it. */
export async function withAppPatiently(options, body) {
  const app = await openAppPatiently(options);
  try {
    return await body(app);
  } finally {
    app.close();
  }
}

/**
 * Make sure the Keto view button exists in the running app and return how it
 * got there: 'app' when main.js mounted it into the header slot, 'test' when
 * this helper had to. The helper mounts the real module the same way main.js
 * does (mountKetoView(slot, { state, ranges })), so the tests exercise the
 * same code either way and keep working while the header slot or the call in
 * main.js is not there.
 */
export async function ensureKetoView(app) {
  if (app.$('[data-action="keto-view-toggle"]')) return 'app';
  let slot = app.doc.getElementById('keto-view-slot');
  if (!slot) {
    slot = app.doc.createElement('div');
    slot.id = 'keto-view-slot';
    (app.$('.app-header-center') || app.doc.body).appendChild(slot);
  }
  const script = app.doc.createElement('script');
  script.type = 'module';
  script.textContent = `
    import { mountKetoView } from '/src/ui/keto-view.js';
    const state = window.__foodMapState;
    const normalized = state.get('normalized');
    mountKetoView(document.getElementById('keto-view-slot'), { state, ranges: normalized && normalized.ranges });
    window.__wThreshKetoViewMounted = true;
  `;
  app.doc.head.appendChild(script);
  await app.waitFor(() => app.win.__wThreshKetoViewMounted === true, { label: 'the Keto view to mount' });
  return 'test';
}

/** The parts of the state the Keto view changes, as plain data. */
export function viewOf(app) {
  return JSON.parse(JSON.stringify({
    nutrientUnit: app.get('nutrientUnit') || '100g',
    axes: app.get('axes'),
    axes100g: app.get('axes100g'),
    axesServing: app.get('axesServing'),
    ruleFilters: app.get('ruleFilters') || [],
    compositeWeights: app.get('compositeWeights'),
  }));
}

/** Compare two objects whatever the order of their keys. */
export function sameData(a, b) {
  const order = (value) => {
    if (Array.isArray(value)) return value.map(order);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.keys(value).sort().map(key => [key, order(value[key])]));
    }
    return value;
  };
  return JSON.stringify(order(a)) === JSON.stringify(order(b));
}

/** Fire a DOM event built in the app's own window (events from the test page's realm are not trusted by instanceof checks). */
export function fire(app, target, type, init = {}) {
  const el = typeof target === 'string' ? app.$(target) : target;
  if (!el) throw new Error(`nothing matches ${target}`);
  const win = app.win;
  let event;
  if (type === 'keydown' || type === 'keyup') event = new win.KeyboardEvent(type, { bubbles: true, cancelable: true, ...init });
  else if (type.startsWith('pointer')) event = new win.PointerEvent(type, { bubbles: true, cancelable: true, ...init });
  else event = new win.Event(type, { bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(event);
  return event;
}

/** Type a value into an input the way a user commits it (value, then change). */
export function commitInput(app, input, value) {
  const el = typeof input === 'string' ? app.$(input) : input;
  if (!el) throw new Error(`nothing matches ${input}`);
  el.value = String(value);
  fire(app, el, 'input');
  fire(app, el, 'change');
}

/** Wait for the next animation frame of the app, twice (rAF-deferred renders). */
export function nextFrame(app) {
  return new Promise(resolve => {
    app.win.requestAnimationFrame(() => app.win.requestAnimationFrame(() => resolve()));
  });
}
