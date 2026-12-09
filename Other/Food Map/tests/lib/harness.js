/* Minimal test harness for the Food Map suites.
 *
 * A test file is an ES module under tests/unit/ or tests/e2e/ whose name
 * ends in `.test.js`. It registers tests at import time:
 *
 *   import { test, assert, assertEqual, assertClose } from '../lib/harness.js';
 *   test('net carbs never go below zero', () => { ... });
 *   test('async is fine', async () => { ... });
 *
 * tests/unit.html and tests/e2e.html call runSuite(), which asks the test
 * server (tools/run_tests.py) for the list of test files, imports each one,
 * runs the tests in order and POSTs the results back. Test files are found
 * by listing the folder, so adding a file needs no registration anywhere.
 */

const registered = [];
let currentFile = '(unknown)';

export function test(name, fn, { timeout } = {}) {
  registered.push({ file: currentFile, name, fn, timeout });
}

export function assert(condition, message = 'assertion failed') {
  if (!condition) throw new Error(message);
}

function show(value) {
  try {
    const s = JSON.stringify(value);
    return s === undefined ? String(value) : (s.length > 400 ? s.slice(0, 400) + '…' : s);
  } catch {
    return String(value);
  }
}

export function assertEqual(actual, expected, message = '') {
  const same = (actual === expected)
    || (typeof actual === 'object' && typeof expected === 'object'
        && JSON.stringify(actual) === JSON.stringify(expected));
  if (!same) {
    throw new Error(`${message ? message + ': ' : ''}expected ${show(expected)}, got ${show(actual)}`);
  }
}

export function assertClose(actual, expected, tolerance = 1e-6, message = '') {
  if (!(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance)) {
    throw new Error(`${message ? message + ': ' : ''}expected ${expected} ± ${tolerance}, got ${show(actual)}`);
  }
}

export async function assertThrows(fn, message = 'expected the function to throw') {
  let threw = false;
  try { await fn(); } catch { threw = true; }
  if (!threw) throw new Error(message);
}

const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/** Fetch and parse a JSON file from the served project (path from the project root). */
export async function loadData(path) {
  const url = '/' + String(path).replace(/^\//, '');
  let lastError = null;
  // A refused connection on a busy machine is not a test failure: try again.
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      lastError = err;
      if (!(err instanceof TypeError)) throw err; // an HTTP status or bad JSON will not improve
      await pause(300 * (attempt + 1));
    }
  }
  throw lastError;
}

/* `attempts` > 1 for the one message that must arrive: without the final
 * results the runner waits out its whole timeout and reports nothing. */
async function post(path, payload, attempts = 1) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const res = await fetch(path, { method: 'POST', body });
      if (res.ok) return;
    } catch { /* refused or the runner is gone; retry if allowed */ }
    if (attempt + 1 < attempts) await pause(500 * (attempt + 1));
  }
}

function withTimeout(promise, ms, label) {
  let timer;
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms: ${label}`)), ms);
  });
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer));
}

export async function runSuite(suite, { defaultTimeout = 30000 } = {}) {
  const out = document.getElementById('log');
  const say = (line) => { if (out) out.textContent += line + '\n'; };
  const results = [];
  let fatal = null;

  try {
    const files = await (await fetch(`/__tests?dir=${encodeURIComponent(suite)}`)).json();
    for (const file of files) {
      currentFile = file;
      try {
        await import(`/tests/${suite}/${file}?t=${Date.now()}`);
      } catch (err) {
        results.push({
          file, name: '(module failed to load)', ok: false, ms: 0,
          error: String((err && (err.stack || err.message)) || err),
        });
      }
    }
    currentFile = '(unknown)';

    for (const t of registered) {
      const started = performance.now();
      let ok = true;
      let error = '';
      try {
        await withTimeout(Promise.resolve().then(() => t.fn()), t.timeout || defaultTimeout, t.name);
      } catch (err) {
        ok = false;
        error = String((err && (err.stack || err.message)) || err);
      }
      const ms = Math.round(performance.now() - started);
      results.push({ file: t.file, name: t.name, ok, error, ms });
      const line = `${ok ? 'ok  ' : 'FAIL'} ${t.file} › ${t.name} (${ms} ms)`;
      say(line + (ok ? '' : '\n     ' + error.split('\n')[0]));
      post('/__log', line);
    }
  } catch (err) {
    fatal = String((err && (err.stack || err.message)) || err);
    say('FATAL ' + fatal);
  }

  const failed = results.filter(r => !r.ok).length;
  document.title = `${suite}: ${results.length - failed} passed, ${failed} failed`;
  await post('/__results', { suite, results, fatal }, 8);
}
