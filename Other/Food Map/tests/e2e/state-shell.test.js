/* Parts of the page shell that are not a panel of their own: the "No items
 * match" dialog and the phone's filter drawer. */
import { test as registerTest, assert, assertEqual } from '../lib/harness.js';
import { openApp as openAppOnce, waitFor, sleep } from '../lib/app-driver.js';

const BOOT_TIMEOUT = 150000;
const test = (name, fn) => registerTest(name, fn, { timeout: 480000 });
const openApp = (options = {}) => openAppOnce({ timeout: BOOT_TIMEOUT, ...options });

function press(app, key) {
  const target = app.doc.activeElement || app.doc.body;
  const event = new app.win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

test('the "No items match" dialog takes the focus, has a name, closes on Escape and gives the focus back', async () => {
  const app = await openApp({});
  try {
    await app.settle();
    const dialog = app.$('#empty-filter');
    assert(dialog && dialog.hidden, 'the dialog is there and hidden');
    const labelId = dialog.getAttribute('aria-labelledby');
    const label = labelId && app.doc.getElementById(labelId);
    assert(label && /No items match/.test(label.textContent), 'it is named by its message');

    const start = app.$('#rail-left .rail-section-toggle');
    start.focus();
    assert(app.doc.activeElement === start, 'the keyboard is on a panel header');
    app.set({ ingredientFilter: { excludedIds: app.fm.getIngredients().map(item => item.id) } });
    await waitFor(() => !dialog.hidden, { timeout: 60000, label: 'the dialog to appear' });
    await sleep(50);
    assert(app.doc.activeElement === dialog.querySelector('.empty-filter-ok'), 'the focus is on OK');

    const escape = press(app, 'Escape');
    await sleep(50);
    assert(dialog.hidden, 'Escape closes it');
    assert(escape.defaultPrevented, 'and the key goes no further');
    assert(app.doc.activeElement === start, 'the focus is back where it was');
    assertEqual(app.get('filtersHideAll'), true, 'closing it changes no filter');
    app.assertHealthy('after the dialog');
  } finally {
    app.close();
  }
});

test('phone drawer: opening the next section keeps its header in view when a long one above closes', async () => {
  const app = await openApp({ width: 390, height: 844 });
  try {
    await app.settle();
    app.set({ leftRailOpen: true });
    await app.settle(300);
    const sections = app.$$('#rail-left .rail-section');
    const openOnly = (section) => {
      // On a phone opening one section closes the others.
      if (section.dataset.collapsed === 'true') section.querySelector('.rail-section-toggle').click();
    };
    // The tallest section that has another one after it.
    let tallest = 0;
    let tallestHeight = 0;
    for (let i = 0; i < sections.length - 1; i++) {
      openOnly(sections[i]);
      const height = sections[i].getBoundingClientRect().height;
      if (height > tallestHeight) { tallest = i; tallestHeight = height; }
    }
    openOnly(sections[tallest]);
    await sleep(100);
    const open = sections[tallest];
    const next = sections[tallest + 1];
    assert(open.dataset.collapsed !== 'true' && open.getBoundingClientRect().height > 400,
      `a long section is open above the next one (${Math.round(open.getBoundingClientRect().height)} px)`);

    // Scroll the drawer until the next header sits low on the screen, then tap it.
    const toggle = next.querySelector('.rail-section-toggle');
    toggle.scrollIntoView({ block: 'end' });
    await sleep(100);
    const before = toggle.getBoundingClientRect().top;
    assert(before > 0 && before < app.win.innerHeight, 'the header is on screen before the tap');
    toggle.click();
    await sleep(100);
    assertEqual(open.dataset.collapsed, 'true', 'the section above closed');
    assertEqual(next.dataset.collapsed, 'false', 'the tapped one opened');
    const after = toggle.getBoundingClientRect().top;
    assert(after >= 0 && after < app.win.innerHeight, `the tapped header is still on screen (top ${Math.round(after)} px)`);
    assert(Math.abs(after - before) <= 2 || after < before,
      `it stays under the finger or rises to the top of the drawer (${Math.round(before)} -> ${Math.round(after)})`);
    app.assertHealthy('after the drawer tap');
  } finally {
    app.close();
  }
});
