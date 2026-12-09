import { test, assert, assertEqual } from '../lib/harness.js';
import { state, setErrorReporter } from '../../src/state.js';

/* The observable is a singleton, so every test uses its own throwaway key,
 * removes its subscribers and puts the default error reporter back. */
let keyCounter = 0;
function freshKey() {
  keyCounter += 1;
  return `__wbootStateTest${keyCounter}`;
}

async function withSubscriptions(body) {
  const unsubscribers = [];
  const reported = [];
  setErrorReporter(err => reported.push(err));
  const subscribe = (selector, callback) => {
    const off = state.subscribe(selector, callback);
    unsubscribers.push(off);
    return off;
  };
  try {
    await body({ subscribe, reported });
  } finally {
    unsubscribers.forEach(off => off());
    setErrorReporter();
  }
}

test('state: a subscriber that throws does not stop the ones after it', async () => {
  await withSubscriptions(({ subscribe, reported }) => {
    const key = freshKey();
    const calls = [];
    const failure = new Error('first subscriber failed');
    subscribe(s => s[key], value => { calls.push(['before', value]); });
    subscribe(s => s[key], () => { throw failure; });
    subscribe(s => s[key], value => { calls.push(['after', value]); });
    subscribe(s => s[key], value => { calls.push(['last', value]); });

    state.set({ [key]: 1 }); // must not throw

    assertEqual(calls, [['before', 1], ['after', 1], ['last', 1]], 'every healthy subscriber ran, in order');
    assertEqual(reported.length, 1, 'the failure was reported exactly once');
    assert(reported[0] === failure, 'the reporter received the error that was thrown');
    assertEqual(state.get(key), 1, 'the state change itself went through');
  });
});

test('state: later changes still reach everyone after a failure', async () => {
  await withSubscriptions(({ subscribe, reported }) => {
    const key = freshKey();
    const seen = [];
    let failures = 0;
    subscribe(s => s[key], () => { failures += 1; throw new Error(`failure ${failures}`); });
    subscribe(s => s[key], value => { seen.push(value); });

    state.set({ [key]: 'a' });
    state.set({ [key]: 'b' });
    state.set({ [key]: 'b' }); // unchanged: nobody is called
    state.set({ [key]: 'c' });

    assertEqual(seen, ['a', 'b', 'c']);
    assertEqual(failures, 3, 'the failing subscriber is called once per new value, not retried for the same one');
    assertEqual(reported.map(e => e.message), ['failure 1', 'failure 2', 'failure 3']);
  });
});

test('state: a selector that throws is reported and isolated too', async () => {
  await withSubscriptions(({ subscribe, reported }) => {
    const key = freshKey();
    const seen = [];
    let armed = false;
    subscribe(s => { if (armed) throw new Error('selector failed'); return s[key]; }, () => {});
    subscribe(s => s[key], value => { seen.push(value); });

    armed = true;
    state.set({ [key]: 42 });

    assertEqual(seen, [42], 'the subscriber after the broken selector still ran');
    assertEqual(reported.length, 1);
    assertEqual(reported[0].message, 'selector failed');
  });
});

test('state: the previous value is still passed as the second argument', async () => {
  await withSubscriptions(({ subscribe }) => {
    const key = freshKey();
    const pairs = [];
    state.set({ [key]: 'old' });
    subscribe(s => s[key], (next, prev) => { pairs.push([next, prev]); });
    state.set({ [key]: 'new' });
    assertEqual(pairs, [['new', 'old']]);
  });
});

test('state: a reporter that throws cannot break notification either', async () => {
  await withSubscriptions(({ subscribe }) => {
    const key = freshKey();
    const seen = [];
    setErrorReporter(() => { throw new Error('reporter failed'); });
    subscribe(s => s[key], () => { throw new Error('subscriber failed'); });
    subscribe(s => s[key], value => { seen.push(value); });

    // Silence the console line the fallback writes for this deliberate case.
    const original = console.error;
    const logged = [];
    console.error = (...args) => { logged.push(args); };
    try {
      state.set({ [key]: 7 });
    } finally {
      console.error = original;
    }

    assertEqual(seen, [7]);
    assertEqual(logged.length, 1, 'the double failure is written to the console once');
  });
});

test('state: unsubscribing stops the calls', async () => {
  await withSubscriptions(({ subscribe }) => {
    const key = freshKey();
    const seen = [];
    const off = subscribe(s => s[key], value => { seen.push(value); });
    state.set({ [key]: 1 });
    off();
    state.set({ [key]: 2 });
    assertEqual(seen, [1]);
  });
});

/* With no reporter installed, a subscriber failure has to surface the way
 * any uncaught error does: through the window's error event, which is what
 * the app's own handlers (and the e2e driver) listen to. */
test('state: by default a subscriber failure reaches the window error handlers', async () => {
  const key = freshKey();
  const failure = new Error('default reporter test');
  const seen = [];
  setErrorReporter(); // the default
  const off1 = state.subscribe(s => s[key], () => { throw failure; });
  const off2 = state.subscribe(s => s[key], value => { seen.push(value); });

  const received = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      window.removeEventListener('error', onError);
      reject(new Error('no window error event within 2 s'));
    }, 2000);
    function onError(ev) {
      if (ev.error !== failure) return;
      ev.preventDefault(); // keep this deliberate failure out of the console
      clearTimeout(timer);
      window.removeEventListener('error', onError);
      resolve(ev);
    }
    window.addEventListener('error', onError);
  });

  try {
    state.set({ [key]: 'x' });
    assertEqual(seen, ['x'], 'the healthy subscriber ran before the error was dealt with');
    const ev = await received;
    assert(ev.error === failure, 'the error event carries the original error');
  } finally {
    off1();
    off2();
  }
});
