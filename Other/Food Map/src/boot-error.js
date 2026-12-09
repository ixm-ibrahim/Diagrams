/* Boot failure screen and runtime error notice.
 *
 * Two surfaces for two situations:
 *
 *   - Before the app is up, a failure leaves nothing to use, so it takes
 *     over the boot overlay (#boot-overlay in index.html) with the error
 *     text and three ways out: reload, download the saved meals, clear the
 *     saved settings.
 *   - Once the app is up, an error must never take the working app away.
 *     It becomes a small notice at the bottom of the screen that can be
 *     dismissed.
 *
 * This module imports nothing and reads saved data straight from
 * localStorage, because it has to work when the rest of the app, or the
 * saved state itself, is what failed. */

const STATE_KEY = 'foodMap.state.v1';
const MEALS_KEY = 'foodMap.userMeals';
const DAY_PLAN_KEY = 'foodMap.dayPlan';
const SET_ASIDE_KEY = 'foodMap.state.unreadable';

/* What "saved settings" means on the error screen: the settings blob plus
 * the per-slice keys older versions wrote. Saved meals and the day plan
 * are not settings, and their keys are deliberately absent. */
const SETTINGS_KEYS = [
  STATE_KEY,
  'foodMap.tableColumns',
  'foodMap.compositeWeights',
  'foodMap.theme',
];

/* A version every copy of the app's Import accepts (core/persistence.js
 * reads 1 and 2; older copies only 1), so the file from "Download my meals"
 * can be loaded back into whichever is running. */
const EXPORT_VERSION = 1;

const LABEL_RELOAD = 'Reload';
const LABEL_DOWNLOAD = 'Download my meals';
const LABEL_CLEAR = 'Clear saved settings and reload (keeps your meals)';
const BOOT_ERROR_MESSAGE = 'The app failed to load.';
/* Set on <html> by the load watchdog in index.html. */
const LOAD_FAILED_ATTR = 'data-load-failed';
const PARTIAL_LOAD_MESSAGE =
  'Part of the page could not be loaded, so it may look wrong. Reload to try again.';
const BOOT_ERROR_NOTE =
  'Try Reload first. If the error comes back, clearing the saved settings resets '
  + 'filters, axes and other preferences; your saved meals stay. '
  + '“Download my meals” saves a copy of them as a file.';
/* A data file that did not arrive is not cured by clearing anything, so that
 * way out is not offered for it. Said in the load watchdog's words (index.html). */
const DATA_FILE_MESSAGE = 'Food Map could not load its data. Check your connection and reload.';
const DATA_FILE_NOTE =
  'Nothing saved in this browser was changed: your meals and settings are still here. '
  + '“Download my meals” saves a copy of the meals as a file.';

/* A browser without WebGL (scene/setup.js raises the error). Nothing saved
 * causes or cures it, so clearing is not offered; the message is the
 * error's own, which names what is missing. */
const SCENE_UNAVAILABLE_CODE = 'scene-unavailable';
const SCENE_NOTE =
  'Nothing saved in this browser was changed. Turning on graphics acceleration in the browser '
  + 'settings, or another browser, may let it draw the 3D view.';

/* Shown once when the browser refuses to keep what the app saves (storage
 * blocked for the site, or full). core/persistence.js raises the event. */
const SAVE_REFUSED_EVENT = 'food-map:save-refused';
const SAVE_REFUSED_MESSAGE =
  'This browser is not keeping your changes, so they will be gone after a reload. '
  + 'Use Export in the ⋯ menu to keep a copy of your meals.';

const MAX_LISTED_ERRORS = 5;
const NOTICE_MESSAGE_MAX = 160;
const NOTICE_REFRESH_MS = 150;
const DISMISSED_MAX = 100;
/* How long a pause must be before a dismissed message counts as a new
 * incident rather than more of the same burst. */
const QUIET_GAP_MS = 3000;

/* Browsers raise "ResizeObserver loop completed with undelivered
 * notifications" (older ones: "loop limit exceeded") as an uncaught error
 * whenever a resize callback changes layout. Nothing is broken; the
 * observer delivers the rest on the next frame. */
const BENIGN_MESSAGE = /ResizeObserver loop/i;

let booted = false;
let overlayDismissed = false;
/* The errors an overlay is showing, in arrival order, so they can be
 * re-shown as a notice if boot finishes anyway. Held per overlay element
 * because the list mirrors what that element displays. */
const overlayErrors = new WeakMap();

function errorsOn(overlay) {
  let list = overlayErrors.get(overlay);
  if (!list) {
    list = [];
    overlayErrors.set(overlay, list);
  }
  return list;
}

const notice = {
  el: null,
  entries: [],          // { key, message, detail, count }
  overflow: new Set(),  // messages of distinct errors beyond MAX_LISTED_ERRORS
  dismissed: new Map(), // message → time it was last seen
  timer: 0,
  cameFrom: null,       // what had the keyboard focus before it entered the notice
};

function isBooted() {
  return booted || window.__foodMapBooted === true;
}

// --- Describing an error -------------------------------------------------

function messageOf(err) {
  if (err == null) return 'Unknown error';
  if (typeof err === 'string') return err || 'Unknown error';
  try {
    if (typeof err.message === 'string' && err.message) return err.message;
    const text = String(err);
    return text && text !== '[object Object]' ? text : 'Unknown error';
  } catch {
    return 'Unknown error';
  }
}

function detailOf(err, depth = 0) {
  const message = messageOf(err);
  let text = message;
  if (err && typeof err === 'object') {
    let stack = '';
    try { stack = typeof err.stack === 'string' ? err.stack : ''; } catch { stack = ''; }
    if (stack) {
      // V8 starts a stack with "Name: message"; Firefox and Safari list
      // frames only, which would leave the message out.
      text = stack.includes(message) ? stack : `${err.name || 'Error'}: ${message}\n${stack}`;
    }
    let cause = null;
    try { cause = err.cause; } catch { cause = null; }
    if (cause != null && depth < 3) text += `\nCaused by: ${detailOf(cause, depth + 1)}`;
  }
  return text;
}

function isBenign(err) {
  return BENIGN_MESSAGE.test(messageOf(err));
}

/* The data file an error, or an error it was caused by, failed to load
 * (util/load.js marks them), or null. */
function dataFileOf(err, depth = 0) {
  if (!err || typeof err !== 'object' || depth > 3) return null;
  try {
    if (typeof err.dataFile === 'string' && err.dataFile) return err.dataFile;
    return dataFileOf(err.cause, depth + 1);
  } catch {
    return null;
  }
}

/* The scene-unavailable error behind `err`, or null. */
function sceneErrorOf(err, depth = 0) {
  if (!err || typeof err !== 'object' || depth > 3) return null;
  try {
    if (err.code === SCENE_UNAVAILABLE_CODE || err.name === 'SceneUnavailableError') return err;
    return sceneErrorOf(err.cause, depth + 1);
  } catch {
    return null;
  }
}

function logError(label, err) {
  // eslint-disable-next-line no-console
  try { console.error(label, err); } catch { /* no console */ }
}

// --- Saved meals, read without the app ------------------------------------

function defaultStorage() {
  try { return window.localStorage; } catch { return null; }
}

function readKey(store, key) {
  try { return store.getItem(key); } catch { return null; }
}

/**
 * Every saved meal in this browser, from both places the app keeps them:
 * `userMeals` inside the settings blob and the stand-alone meals key.
 * The blob comes first because it is what the app loads when both exist;
 * a meal present in both (same id) is listed once.
 *
 * `unreadable` holds the raw text of any of the two entries that exists
 * but cannot be parsed, so a backup can still carry it.
 */
export function collectSavedMeals(store = defaultStorage()) {
  const result = { meals: [], unreadable: {} };
  if (!store) return result;
  const seen = new Set();
  const add = (list) => {
    for (const meal of list) {
      if (!meal || typeof meal !== 'object') continue;
      let key;
      try {
        key = (typeof meal.id === 'string' || typeof meal.id === 'number')
          ? `id:${meal.id}` : `json:${JSON.stringify(meal)}`;
      } catch {
        continue;
      }
      if (seen.has(key)) continue;
      seen.add(key);
      result.meals.push(meal);
    }
  };

  const blobText = readKey(store, STATE_KEY);
  if (blobText) {
    try {
      const blob = JSON.parse(blobText);
      if (blob && typeof blob === 'object' && Array.isArray(blob.userMeals)) add(blob.userMeals);
    } catch {
      result.unreadable[STATE_KEY] = blobText;
    }
  }
  const mealsText = readKey(store, MEALS_KEY);
  if (mealsText) {
    try {
      const list = JSON.parse(mealsText);
      if (Array.isArray(list)) add(list);
      else result.unreadable[MEALS_KEY] = mealsText;
    } catch {
      result.unreadable[MEALS_KEY] = mealsText;
    }
  }
  return result;
}

function dateStamp(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The file "Download my meals" saves: `{ version, userMeals }`, the shape
 * of the app's own export, so the app's Import can read it back. Returns
 * null when there is nothing saved to put in it.
 */
export function buildMealsBackup(store = defaultStorage(), now = new Date()) {
  const saved = collectSavedMeals(store);
  const hasUnreadable = Object.keys(saved.unreadable).length > 0;
  if (!saved.meals.length && !hasUnreadable) return null;
  const payload = { version: EXPORT_VERSION, userMeals: saved.meals };
  if (hasUnreadable) payload.unreadable = saved.unreadable;
  return {
    filename: `food-map-meals-${dateStamp(now)}.json`,
    text: JSON.stringify(payload, null, 2),
    mealCount: saved.meals.length,
    hasUnreadable,
  };
}

/**
 * Remove the saved settings and keep what the user made: the saved meals
 * and the day plan.
 *
 * The meals inside the settings blob are first copied to the stand-alone
 * meals key, which the app reads at boot when there is no blob. Only then
 * is the blob removed. Returns `{ ok, keptMeals, error }`; when `ok` is
 * false nothing was removed.
 */
export function clearSettingsKeepingMeals(store = defaultStorage()) {
  if (!store) return { ok: false, keptMeals: 0, error: new Error('Browser storage is not available.') };
  const saved = collectSavedMeals(store);
  const blobText = readKey(store, STATE_KEY);

  if (saved.meals.length) {
    let text;
    try {
      text = JSON.stringify(saved.meals);
      if (readKey(store, MEALS_KEY) !== text) writeMeals(store, text, blobText);
    } catch (err) {
      return { ok: false, keptMeals: 0, error: err };
    }
  }
  if (saved.unreadable[STATE_KEY] != null) {
    // A blob that cannot be parsed may still hold meals nobody else has a
    // copy of, so it is set aside rather than deleted.
    try { store.setItem(SET_ASIDE_KEY, saved.unreadable[STATE_KEY]); } catch { /* storage full */ }
  }
  for (const key of SETTINGS_KEYS) {
    try { store.removeItem(key); } catch { /* keep going with the rest */ }
  }
  // After the removals, so that a full store has room for it.
  keepDayPlan(store, blobText);
  return { ok: true, keptMeals: saved.meals.length, error: null };
}

/* The day plan is the other thing the user makes rather than sets. Like
 * the meals it has a key of its own, which the app reads when there is no
 * settings blob and which is never removed here. The blob's copy is
 * carried over only when it has entries, so an empty plan cannot replace a
 * filled one. */
function keepDayPlan(store, blobText) {
  try {
    const blob = blobText ? JSON.parse(blobText) : null;
    const plan = blob && typeof blob === 'object' ? blob.dayPlan : null;
    if (plan && Array.isArray(plan.entries) && plan.entries.length) {
      store.setItem(DAY_PLAN_KEY, JSON.stringify(plan));
    }
  } catch {
    /* an unreadable blob has no plan to offer; the separate copy stays as it is */
  }
}

function writeMeals(store, text, blobText) {
  try {
    store.setItem(MEALS_KEY, text);
    return;
  } catch (firstErr) {
    if (blobText == null) throw firstErr;
  }
  /* Storage is full. The blob is about to go anyway and holds a copy of
   * these meals, so removing it first frees more room than the write
   * needs. If the write still fails, the blob goes back: nothing lost. */
  store.removeItem(STATE_KEY);
  try {
    store.setItem(MEALS_KEY, text);
  } catch (err) {
    try { store.setItem(STATE_KEY, blobText); } catch { /* cannot restore */ }
    throw err;
  }
}

function saveTextFile(filename, text) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  // Revoking straight away cancels the download in some browsers.
  setTimeout(() => { URL.revokeObjectURL(url); link.remove(); }, 10000);
}

// --- Boot overlay ----------------------------------------------------------

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function setBootNote(text) {
  const overlay = document.getElementById('boot-overlay');
  if (!overlay) return;
  let note = document.getElementById('boot-note');
  if (!note) {
    note = document.createElement('p');
    note.id = 'boot-note';
    note.className = 'boot-note';
    const actions = document.getElementById('boot-actions');
    const card = overlay.querySelector('.boot-card') || overlay;
    if (actions && actions.parentNode) actions.parentNode.insertBefore(note, actions.nextSibling);
    else card.appendChild(note);
  }
  note.textContent = text;
  note.hidden = !text;
}

function onReloadClick() {
  window.location.reload();
}

function onDownloadClick() {
  let backup = null;
  try {
    backup = buildMealsBackup();
    if (!backup) {
      setBootNote('There are no saved meals in this browser to download.');
      return;
    }
    saveTextFile(backup.filename, backup.text);
  } catch (err) {
    logError('[food-map] could not save the meals file', err);
    setBootNote(`The meals file could not be saved: ${messageOf(err)}`);
    return;
  }
  setBootNote(backup.hasUnreadable
    ? `Saved ${backup.filename}. Some saved data could not be read and is in the file as raw text.`
    : `Saved ${backup.filename} with ${plural(backup.mealCount, 'meal')}. `
      + 'Once the app is running again, “Import meals only” in its ⋯ menu loads the file back.');
}

function onClearClick() {
  const result = clearSettingsKeepingMeals();
  if (!result.ok) {
    logError('[food-map] could not clear the saved settings', result.error);
    setBootNote(`The saved settings could not be cleared, so nothing was removed: ${messageOf(result.error)}`);
    return;
  }
  /* This page stays alive until the reloaded one arrives. If boot got far
   * enough to start autosaving, a save still queued can fire in that time
   * and write the settings straight back, so they are cleared once more
   * at the last moment this page can act. */
  window.addEventListener('pagehide', () => { clearSettingsKeepingMeals(); });
  window.location.reload();
}

/* Assigning `onclick` rather than adding listeners keeps this safe to call
 * any number of times, and lets it take over the Reload button that the
 * load watchdog in index.html may already have wired. */
function wireActions() {
  const reload = document.getElementById('boot-reload');
  const download = document.getElementById('boot-download-meals');
  const clear = document.getElementById('boot-error-reset');
  if (reload) reload.onclick = onReloadClick;
  if (download) download.onclick = onDownloadClick;
  if (clear) clear.onclick = onClearClick;
}

/* The page ships with the Reload button only, because that is all the
 * load watchdog can offer before any module has run. The other two
 * actions are added here, when there is a real error to recover from.
 * Everything is created if missing so an older cached index.html still
 * gets the full set. */
function ensureActions(overlay, { offerClear = true } = {}) {
  const card = overlay.querySelector('.boot-card') || overlay;
  const details = document.getElementById('boot-error');
  let actions = document.getElementById('boot-actions');
  if (!actions) {
    actions = document.createElement('div');
    actions.id = 'boot-actions';
    actions.className = 'boot-actions';
    card.insertBefore(actions, details && details.parentNode === card ? details : null);
  }
  const place = (index, id, className, label) => {
    let btn = document.getElementById(id);
    if (!btn) {
      btn = document.createElement('button');
      btn.id = id;
    }
    btn.type = 'button';
    btn.className = className;
    if (btn.textContent !== label) btn.textContent = label;
    btn.hidden = false;
    /* Inserted only when out of place (which also moves a button that
     * lived elsewhere in older markup). A second error runs this again,
     * and re-inserting a button that is already there would take the
     * keyboard focus off it. */
    const current = actions.children[index] || null;
    if (current !== btn) actions.insertBefore(btn, current);
    return btn;
  };
  let mealCount = 0;
  try { mealCount = collectSavedMeals().meals.length; } catch { mealCount = 0; }
  const reload = place(0, 'boot-reload', 'btn btn-primary', LABEL_RELOAD);
  place(1, 'boot-download-meals', 'btn', mealCount ? `${LABEL_DOWNLOAD} (${mealCount})` : LABEL_DOWNLOAD);
  place(2, 'boot-error-reset', 'btn', LABEL_CLEAR).hidden = !offerClear;
  // What the note says is what a screen reader should add when the
  // keyboard lands on Reload.
  reload.setAttribute('aria-describedby', 'boot-note');
  actions.hidden = false;
  wireActions();
  return reload;
}

export function showBootError(err) {
  try {
    if (isBenign(err)) return;
    if (isBooted()) {
      showRuntimeNotice(err);
      return;
    }
    const overlay = document.getElementById('boot-overlay');
    if (!overlay) {
      logError('[food-map] boot failed', err);
      return;
    }
    const errors = errorsOn(overlay);
    const detail = detailOf(err);
    if (!errors.some(e => e.detail === detail) && errors.length < MAX_LISTED_ERRORS) {
      errors.push({ error: err, detail });
    }
    const firstError = !overlay.classList.contains('has-error');
    overlay.hidden = false;
    overlay.classList.remove('is-fading', 'is-stalled');
    overlay.classList.add('has-error');

    /* Only when every error so far is a data file that did not arrive is
     * the screen about the connection; any other error may come from the
     * saved settings, and clearing them is offered. */
    const dataOnly = errors.every(e => dataFileOf(e.error) !== null);
    const sceneOnly = !dataOnly && errors.every(e => sceneErrorOf(e.error) !== null);
    const kind = dataOnly ? 'data-file' : sceneOnly ? 'scene' : 'error';
    const kindChanged = overlay.dataset.errorKind !== kind;
    overlay.dataset.errorKind = kind;

    // The message is announced by screen readers each time it is written,
    // so it is written once, not once per error.
    const message = dataOnly ? DATA_FILE_MESSAGE
      : sceneOnly ? messageOf(sceneErrorOf(errors[0].error)) : BOOT_ERROR_MESSAGE;
    const msg = document.getElementById('boot-message');
    if (msg && msg.textContent !== message) msg.textContent = message;
    const reload = ensureActions(overlay, { offerClear: !dataOnly && !sceneOnly });
    // Left alone otherwise: it may be reporting what a button just did.
    if (firstError || kindChanged) {
      setBootNote(dataOnly ? DATA_FILE_NOTE : sceneOnly ? SCENE_NOTE : BOOT_ERROR_NOTE);
    }

    const details = document.getElementById('boot-error');
    const stack = document.getElementById('boot-error-stack');
    if (details) {
      details.hidden = false;
      // Opened once: a later error must not undo the user closing it.
      if (firstError) details.open = true;
    }
    if (stack) stack.textContent = errors.map(e => e.detail).join('\n\n');
    // The page under the overlay is not usable; put the keyboard on the
    // action most likely to help. Only once, so a second error does not
    // pull focus away from a button the user has moved to.
    if (firstError && reload) {
      try { reload.focus({ preventScroll: true }); } catch { /* not focusable yet */ }
    }
  } catch (internal) {
    // Called from global error handlers: throwing here would loop.
    logError('[food-map] could not show the boot error', internal);
    logError('[food-map] boot failed', err);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener(SAVE_REFUSED_EVENT, () => { showRuntimeNotice(SAVE_REFUSED_MESSAGE); });
}

/** Boot finished: from now on errors are notices, never the overlay. */
export function markBooted() {
  booted = true;
  window.__foodMapBooted = true;
}

export function hideBootOverlay() {
  // Hiding the overlay means the app is up, whether or not markBooted()
  // has been reached yet; nothing may put the overlay back after this.
  booted = true;
  const firstTime = !overlayDismissed;
  overlayDismissed = true;
  const overlay = document.getElementById('boot-overlay');
  if (overlay) {
    overlay.classList.remove('is-stalled');
    overlay.classList.add('is-fading');
    setTimeout(() => { overlay.hidden = true; }, 220);
    /* An error reported while boot was still running would vanish with the
     * overlay. The app came up anyway, so it was not fatal; it stays
     * visible as a notice. The overlay keeps its has-error class: that is
     * the record that boot was not clean. */
    for (const entry of errorsOn(overlay).splice(0)) showRuntimeNotice(entry.error);
  }
  /* The load watchdog in index.html marks the page when one of its files
   * failed to download. The app came up all the same, so the file was a
   * style sheet; the watchdog's message has just gone with the overlay,
   * and without this the page would look wrong with nothing saying why. */
  if (firstTime && document.documentElement.hasAttribute(LOAD_FAILED_ATTR)) {
    showRuntimeNotice(PARTIAL_LOAD_MESSAGE);
  }
}

/** Wire the overlay's buttons. Safe to call more than once. */
export function wireBootResetButton() {
  wireActions();
}

// --- Runtime notice ----------------------------------------------------------

function shorten(text) {
  const line = String(text).split('\n')[0].trim();
  return line.length > NOTICE_MESSAGE_MAX ? `${line.slice(0, NOTICE_MESSAGE_MAX - 1)}…` : line;
}

function setDetailsOpen(el, open) {
  const pre = el.querySelector('.runtime-notice-details');
  const toggle = el.querySelector('[data-action="details"]');
  if (pre) pre.hidden = !open;
  if (toggle) {
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.textContent = open ? 'Hide details' : 'Details';
  }
}

function onNoticeClick(ev) {
  const btn = ev.target && ev.target.closest ? ev.target.closest('[data-action]') : null;
  if (!btn || !notice.el) return;
  const action = btn.getAttribute('data-action');
  if (action === 'dismiss') {
    // A click made from the keyboard reports no click count. Only then is
    // the focus handed back: after a tap it could reopen a phone's
    // on-screen keyboard over a field the user had left.
    dismissRuntimeNotice({ returnFocus: ev.detail === 0 });
  } else if (action === 'reload') {
    window.location.reload();
  } else if (action === 'details') {
    const pre = notice.el.querySelector('.runtime-notice-details');
    setDetailsOpen(notice.el, !!(pre && pre.hidden));
  }
}

function ensureNoticeEl() {
  if (notice.el && notice.el.isConnected) return notice.el;
  if (!document.body) return null;
  const el = document.createElement('div');
  el.id = 'runtime-notice';
  el.className = 'runtime-notice';
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', 'Error notice');
  el.hidden = true;
  /* Static markup only; error text is added with textContent. The alert
   * role sits on the message alone, so the repeat counter and the details
   * text can change without the whole notice being read out again. */
  el.innerHTML =
    '<p class="runtime-notice-text">'
    + '<span class="runtime-notice-message" role="alert"></span> '
    + '<span class="runtime-notice-count" aria-hidden="true" hidden></span>'
    + '</p>'
    + '<div class="runtime-notice-actions">'
    + '<button type="button" class="btn btn-ghost" data-action="details" '
    + 'aria-expanded="false" aria-controls="runtime-notice-details">Details</button>'
    + '<button type="button" class="btn btn-ghost" data-action="dismiss">Dismiss</button>'
    + '<button type="button" class="btn" data-action="reload">Reload</button>'
    + '</div>'
    + '<pre class="runtime-notice-details" id="runtime-notice-details" tabindex="0" hidden></pre>';
  el.addEventListener('click', onNoticeClick);
  el.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    /* Escape is also the app's key for closing panels and clearing the
     * selection. Pressed inside the notice it is meant for the notice
     * alone, so it goes no further. */
    ev.preventDefault();
    ev.stopPropagation();
    dismissRuntimeNotice({ returnFocus: true });
  });
  el.addEventListener('focusin', (ev) => {
    const from = ev.relatedTarget;
    if (from && from.nodeType === 1 && !el.contains(from)) notice.cameFrom = from;
  });
  document.body.appendChild(el);
  notice.el = el;
  return el;
}

function renderNotice() {
  const el = ensureNoticeEl();
  if (!el || !notice.entries.length) return;
  const first = notice.entries[0];
  const others = notice.entries.length - 1 + notice.overflow.size;
  const messageEl = el.querySelector('.runtime-notice-message');
  const countEl = el.querySelector('.runtime-notice-count');
  const pre = el.querySelector('.runtime-notice-details');
  // Shown before the text goes in: assistive technology announces a
  // change inside a visible alert more reliably than one that appears
  // already filled.
  el.hidden = false;
  const text = `Something went wrong: ${shorten(first.message)}`;
  // Written only when it changes: an alert is read out on every write.
  if (messageEl && messageEl.textContent !== text) messageEl.textContent = text;
  if (countEl) {
    const parts = [];
    if (first.count > 1) parts.push(`×${first.count}`);
    if (others > 0) parts.push(`+${others} more`);
    countEl.textContent = parts.join(' · ');
    countEl.hidden = parts.length === 0;
  }
  if (pre) {
    const detail = notice.entries
      .map(e => (e.count > 1 ? `${e.detail}\n(happened ${e.count} times)` : e.detail))
      .join('\n\n');
    if (pre.textContent !== detail) pre.textContent = detail;
  }
}

/* Repeats only change a counter, and an error thrown on every frame would
 * otherwise rewrite the notice sixty times a second. */
function scheduleNoticeRender() {
  if (notice.timer) return;
  notice.timer = setTimeout(() => {
    notice.timer = 0;
    try { renderNotice(); } catch (err) { logError('[food-map] could not update the error notice', err); }
  }, NOTICE_REFRESH_MS);
}

/**
 * An error after the app is up. Shows a small notice at the bottom of the
 * screen ("Something went wrong: …") with Details, Dismiss and Reload.
 * The same message arriving again only raises a counter. Returns true
 * when the notice is showing this error, false when it was ignored.
 */
export function showRuntimeNotice(err) {
  try {
    const message = messageOf(err);
    if (BENIGN_MESSAGE.test(message)) return false;
    const now = Date.now();

    /* A dismissed message stays quiet for as long as it keeps recurring
     * without a pause; an error thrown on every frame would otherwise
     * bring the notice straight back. After a pause it is news again
     * (the same action failing a second time, say) and is shown. */
    if (notice.dismissed.has(message)) {
      if (now - notice.dismissed.get(message) < QUIET_GAP_MS) {
        notice.dismissed.set(message, now);
        return false;
      }
      notice.dismissed.delete(message);
    }

    const existing = notice.entries.find(e => e.key === message);
    if (existing) {
      existing.count += 1;
      scheduleNoticeRender();
      return true;
    }
    if (notice.overflow.has(message)) return true;
    logError('[food-map] runtime error', err);
    if (notice.entries.length >= MAX_LISTED_ERRORS) {
      // Beyond the listed few only the number of further distinct errors
      // is kept; a capped set, so a stream of ever-changing messages
      // cannot grow it without bound.
      if (notice.overflow.size < DISMISSED_MAX) notice.overflow.add(message);
      scheduleNoticeRender();
      return true;
    }
    notice.entries.push({ key: message, message, detail: detailOf(err), count: 1 });
    renderNotice();
    return true;
  } catch (internal) {
    // Called from global error handlers: throwing here would loop.
    logError('[food-map] could not show the error notice', internal);
    return false;
  }
}

/**
 * Hide the notice, as the Dismiss button does. With `{ returnFocus: true }`,
 * a keyboard focus that was inside the notice goes back to where it came
 * from instead of being dropped at the top of the page.
 */
export function dismissRuntimeNotice(options) {
  // Read by hand rather than destructured: used as an event listener this
  // receives an Event, and a caller may pass nothing or null.
  const returnFocus = !!options && options.returnFocus === true;
  const now = Date.now();
  for (const entry of notice.entries) {
    notice.dismissed.delete(entry.key);
    notice.dismissed.set(entry.key, now);
  }
  while (notice.dismissed.size > DISMISSED_MAX) {
    notice.dismissed.delete(notice.dismissed.keys().next().value);
  }
  notice.entries = [];
  notice.overflow.clear();
  const el = notice.el;
  const back = notice.cameFrom;
  notice.cameFrom = null;
  if (!el) return;
  const hadFocus = el.contains(document.activeElement);
  el.hidden = true;
  setDetailsOpen(el, false);
  // Emptied so that the same error, shown again later, is written into
  // the alert anew and therefore announced again.
  const messageEl = el.querySelector('.runtime-notice-message');
  if (messageEl) messageEl.textContent = '';
  if (returnFocus && hadFocus && back && back.isConnected) {
    try { back.focus({ preventScroll: true }); } catch { /* no longer focusable */ }
  }
}
