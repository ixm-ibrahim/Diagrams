import { test, assert, assertEqual } from '../lib/harness.js';
import { openApp } from '../lib/app-driver.js';

/* Errors after boot: a small notice, never the full-screen overlay. The
 * module is imported inside the app's own window, so these calls reach the
 * same instance main.js uses. One app is opened and used for the whole
 * sequence, because opening it is the slow part. */

const bootErrorModule = (app) => app.win.eval("import('/src/boot-error.js')");

function isVisible(app, el) {
  if (!el) return false;
  const style = app.win.getComputedStyle(el);
  return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
}

/* What a click at the centre of `el` would land on. */
function hitTarget(app, el) {
  const rect = el.getBoundingClientRect();
  return app.doc.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
}

function assertOverlayUntouched(app, context) {
  const overlay = app.$('#boot-overlay');
  assert(!overlay.classList.contains('has-error'), `${context}: the boot overlay is not in its error state`);
  assert(overlay.hidden, `${context}: the boot overlay is not covering the app`);
}

const noticeMessage = (app) => {
  const el = app.$('#runtime-notice .runtime-notice-message');
  return el ? el.textContent : '';
};

test('errors after boot show a small dismissible notice and the app stays usable', async () => {
  const app = await openApp();
  try {
    await app.waitFor(() => app.$('#boot-overlay').hidden, { label: 'the boot overlay to be hidden' });
    const { showRuntimeNotice, showBootError } = await bootErrorModule(app);
    const itemsBefore = app.dataset().length;

    // Where a click on each header control and on the 3D view lands before
    // the notice exists, to compare with afterwards.
    const canvas = app.$('#canvas-container canvas');
    assert(canvas, 'the 3D canvas exists');
    const probes = [...app.$$('.app-header button').filter(b => isVisible(app, b)), canvas]
      .map(el => ({ el, before: hitTarget(app, el) }))
      .filter(probe => probe.before && (probe.before === probe.el || probe.el.contains(probe.before)));
    assert(probes.length >= 4, `found clickable controls to check (${probes.length})`);

    // --- 1. A reported error becomes a notice ---
    assertEqual(showRuntimeNotice(new Error('W-BOOT simulated runtime failure')), true);
    const notice = app.$('#runtime-notice');
    assert(isVisible(app, notice), 'the notice is on screen');
    assertEqual(noticeMessage(app), 'Something went wrong: W-BOOT simulated runtime failure');
    const labels = [...notice.querySelectorAll('button')].filter(b => isVisible(app, b)).map(b => b.textContent);
    assertEqual(labels, ['Details', 'Dismiss', 'Reload']);
    assertOverlayUntouched(app, 'after a runtime error');

    // Small, and at the bottom: it does not take the screen over.
    const rect = notice.getBoundingClientRect();
    const viewW = app.win.innerWidth;
    const viewH = app.win.innerHeight;
    assert(rect.height < viewH * 0.25, `the notice is short (${Math.round(rect.height)} of ${viewH} px)`);
    assert(rect.left >= 0 && rect.right <= viewW, 'and fits the width of the screen');
    assert(rect.bottom <= viewH && rect.bottom > viewH - 80, 'it sits at the bottom edge');
    assert(rect.top > viewH / 2, 'in the lower half of the screen');

    // The app under it still takes clicks: every header control and the
    // middle of the 3D view receive them exactly as before.
    for (const probe of probes) {
      const name = probe.el === canvas
        ? 'the 3D view'
        : `"${probe.el.textContent.trim() || probe.el.getAttribute('aria-label') || probe.el.className}"`;
      assert(hitTarget(app, probe.el) === probe.before, `${name} is still clickable with the notice showing`);
    }

    // And it still works: change the view level and the dataset follows.
    app.set({ viewLevel: 'category' });
    await app.settle();
    assert(app.dataset().length > 0 && app.dataset().length < itemsBefore,
      `switching to categories re-plots (${itemsBefore} items before, ${app.dataset().length} after)`);
    app.set({ viewLevel: 'individual' });
    await app.settle();
    assertEqual(app.dataset().length, itemsBefore);

    // Details opens the stack without taking the screen over.
    const details = notice.querySelector('.runtime-notice-details');
    assert(!isVisible(app, details), 'details start closed');
    notice.querySelector('[data-action="details"]').click();
    assert(isVisible(app, details), 'details open');
    assert(details.textContent.includes('W-BOOT simulated runtime failure'), 'and hold the error text');
    assert(notice.getBoundingClientRect().height < viewH * 0.65, 'even opened, most of the screen stays free');

    // --- 2. Repeats raise a counter; the benign message is ignored ---
    for (let i = 0; i < 3; i++) showRuntimeNotice(new Error('W-BOOT simulated runtime failure'));
    assertEqual(app.$$('#runtime-notice').length, 1, 'one notice, however often the error repeats');
    await app.waitFor(() => app.$('.runtime-notice-count').textContent === '×4', { label: 'the repeat counter', timeout: 5000 });
    assertEqual(showRuntimeNotice(new Error('ResizeObserver loop completed with undelivered notifications.')), false,
      'the benign ResizeObserver message is ignored');

    // --- 3. The overlay path, used after boot, is a notice as well ---
    showBootError(new Error('W-BOOT reported through showBootError'));
    assertOverlayUntouched(app, 'showBootError after boot');
    await app.waitFor(() => app.$('.runtime-notice-count').textContent.includes('+1 more'),
      { label: 'the second error to be counted', timeout: 5000 });
    assert(details.textContent.includes('W-BOOT reported through showBootError'), 'the second error is listed in the details');

    // Dismiss takes the notice away.
    notice.querySelector('[data-action="dismiss"]').click();
    assert(!isVisible(app, notice), 'dismissed');
    assertOverlayUntouched(app, 'after dismissing');

    // --- 4. A state subscriber that throws: reported, and nobody else is stopped ---
    let seen = null;
    const offBad = app.state.subscribe(s => s.__wbootProbe, () => { throw new Error('W-BOOT subscriber failure'); });
    const offGood = app.state.subscribe(s => s.__wbootProbe, (value) => { seen = value; });
    try {
      app.set({ __wbootProbe: 'ping' }); // must not throw
      assertEqual(seen, 'ping', 'the subscriber after the failing one was still called');
      await app.waitFor(() => noticeMessage(app).includes('W-BOOT subscriber failure'),
        { label: 'a notice for the subscriber failure', timeout: 5000 });
      assert(isVisible(app, app.$('#runtime-notice')), 'the notice is on screen again');
      assertOverlayUntouched(app, 'after a subscriber failure');
    } finally {
      offBad();
      offGood();
    }
    app.set({ viewLevel: 'category' });
    await app.settle();
    assert(app.dataset().length > 0 && app.dataset().length < itemsBefore, 'the app still reacts to state changes');
  } finally {
    app.close();
  }
});
