/* Observable global state.
 *
 * One shallow object. Views subscribe via a selector function and receive the
 * selected slice on change; they only re-render when their selected value
 * differs from last time (referentially or by ===). No framework, no proxy
 * magic — just a Set of subscribers and a setter that does shallow merge.
 *
 * The initial state shape lives in `state-shape.js` (split out so the field
 * list stays scannable and this file remains small).
 *
 * Usage:
 *   import { state } from './state.js';
 *   state.subscribe(s => s.selectedIngredientId, id => render(id));
 *   state.set({ selectedIngredientId: 'egg-white' });
 *   const all = state.get();
 */

import { INITIAL_STATE } from './state-shape.js';

const _state = { ...INITIAL_STATE };
const _subs = new Set();

/* A subscriber that throws must not take the others down with it: every
 * view hangs off this one observable, so an exception that escaped
 * `_notify` used to leave every later subscriber (autosave included)
 * un-notified for that change. Failures are caught per subscriber and
 * handed to a reporter instead.
 *
 * The default reporter passes the error to the page's uncaught-error
 * handling, so it is logged and reaches the same `window` error listeners
 * as any other runtime error. Throwing from a timer is the fallback for
 * browsers without reportError(); it has the same effect one task later. */
function defaultReporter(err) {
  if (typeof globalThis.reportError === 'function') {
    globalThis.reportError(err);
  } else {
    setTimeout(() => { throw err; }, 0);
  }
}

let _reporter = defaultReporter;

/** Replace what happens to an error thrown by a subscriber. Pass nothing
 *  (or a non-function) to restore the default. */
export function setErrorReporter(fn) {
  _reporter = typeof fn === 'function' ? fn : defaultReporter;
}

function _report(err) {
  try {
    _reporter(err);
  } catch (reporterErr) {
    // A broken reporter must not undo the isolation it exists to provide.
    // eslint-disable-next-line no-console
    console.error('[food-map] state subscriber failed, and so did the error reporter', err, reporterErr);
  }
}

function _notify(prev) {
  for (const sub of _subs) {
    try {
      const next = sub.selector(_state);
      if (next !== sub.last) {
        // Recorded before the callback runs so a subscriber that throws is
        // not called again for the same value on every later change.
        sub.last = next;
        sub.callback(next, sub.selector(prev));
      }
    } catch (err) {
      _report(err);
    }
  }
}

export const state = {
  get(key) {
    return key === undefined ? _state : _state[key];
  },

  set(patch) {
    const prev = { ..._state };
    Object.assign(_state, patch);
    _notify(prev);
  },

  subscribe(selector, callback) {
    const sub = { selector, callback, last: selector(_state) };
    _subs.add(sub);
    return () => _subs.delete(sub);
  },
};
