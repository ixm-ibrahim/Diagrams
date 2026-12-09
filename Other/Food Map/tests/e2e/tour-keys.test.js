import { test, assert, assertEqual } from '../lib/harness.js';
import { withApp } from '../lib/app-driver.js';
import {
  capture, assertSame, tourOpen, tourRoot, startTour, progress, tourGone, press, addElement, typingControls,
  makeSetupNonDefault, mountMissingControls,
} from './tour-helpers.js';

const LONG = { timeout: 240000 };

test('the tour leaves a key alone while it is typed into a field, a select or a slider', async () => {
  await withApp({}, async (app) => {
    await startTour(app);
    for (const [name, control] of typingControls(app)) {
      for (const key of ['Enter', 'ArrowRight', 'ArrowLeft', 'Escape']) {
        const event = press(app, control, key);
        assert(!event.defaultPrevented, `${key} in ${name} is not swallowed`);
        assert(tourOpen(app), `${key} in ${name} does not end the tour`);
        assertEqual(progress(app).index, 1, `${key} in ${name} does not change the slide`);
      }
    }

    // With the focus on nothing in particular, the keys drive the tour.
    const body = app.doc.body;
    assert(press(app, body, 'ArrowRight').defaultPrevented, 'the tour takes ArrowRight');
    assertEqual(progress(app).index, 2, 'ArrowRight goes to the next slide');
    press(app, body, 'ArrowLeft');
    assertEqual(progress(app).index, 1, 'ArrowLeft goes back');
    press(app, body, 'Enter');
    assertEqual(progress(app).index, 2, 'Enter goes to the next slide');

    // On a button, Enter is that button's own key.
    const back = app.$('.tutorial:not(.is-leaving) .tutorial-back');
    assert(!press(app, back, 'Enter').defaultPrevented, 'Enter on a button is left to the button');
    assertEqual(progress(app).index, 2, 'Enter on the Back button does not mean Next');

    // Browser combinations and a held key are not steps either.
    press(app, body, 'ArrowLeft', { altKey: true });
    assertEqual(progress(app).index, 2, 'Alt+Left is the browser\'s');
    press(app, body, 'ArrowRight', { repeat: true });
    assertEqual(progress(app).index, 2, 'a held arrow key does not run through the tour');

    /* A checkbox is pressed, not typed into, and two steps of the tour leave
     * the focus on one. The arrow keys still drive the tour from there, but
     * not from a radio, where they move within its group. */
    const box = addElement(app, '<input type="checkbox">');
    assert(press(app, box, 'ArrowRight').defaultPrevented, 'the tour takes ArrowRight pressed on a checkbox');
    assertEqual(progress(app).index, 3, 'ArrowRight on a checkbox goes to the next slide');
    assert(!press(app, box, 'Enter').defaultPrevented, 'Enter on a checkbox is not Next');
    assertEqual(progress(app).index, 3, 'Enter on a checkbox does not change the slide');
    const radio = addElement(app, '<input type="radio" name="w-tour-radio">');
    assert(!press(app, radio, 'ArrowRight').defaultPrevented, 'ArrowRight on a radio is left to the radio group');
    assertEqual(progress(app).index, 3, 'ArrowRight on a radio does not change the slide');

    // Escape on a checkbox ends the tour, as it does from anywhere else.
    assert(press(app, box, 'Escape').defaultPrevented, 'the tour takes Escape pressed on a checkbox');
    assert(!tourOpen(app), 'Escape on a checkbox ends the tour');
    app.assertHealthy('after the key checks');
  });
}, LONG);

test('Escape closes what is open before it ends the tour, and ending it puts the setup back', async () => {
  await withApp({}, async (app) => {
    await mountMissingControls(app);
    await makeSetupNonDefault(app);
    const before = capture(app);
    assert(JSON.parse(before.selectedIngredientId) != null, 'the test starts with the detail panel open');
    await startTour(app);
    const body = app.doc.body;

    // The detail panel is open, so it takes the first Escape.
    assert(!press(app, body, 'Escape').defaultPrevented, 'the tour leaves Escape to the detail panel');
    assert(tourOpen(app), 'the tour is still open after closing the detail panel');
    if (app.get('selectedIngredientId') != null) app.set({ selectedIngredientId: null });

    /* The shortcut help opens over the tour. While it is up no key reaches
     * the tour underneath, and Escape closes the help only. */
    press(app, body, '?');
    const help = app.$('.shortcut-help');
    assert(help && !help.hidden, '? opens the shortcut help');
    const layer = (el) => Number(app.win.getComputedStyle(el).zIndex);
    assert(layer(help) > layer(tourRoot(app)), 'the shortcut help sits above the tour, not under its dim layer');
    press(app, body, 'ArrowRight');
    press(app, body, 'Enter');
    assertEqual(progress(app).index, 1, 'the tour does not move behind the shortcut help');
    press(app, body, 'Escape');
    assert(help.hidden, 'Escape closes the shortcut help');
    assert(tourOpen(app), 'the tour is still open after closing the shortcut help');

    // So do the Keto settings.
    const caret = app.$('#keto-view-slot [data-action="keto-settings"]');
    const popover = app.$('#keto-settings-popover');
    assert(caret && popover, 'the Keto settings are on the page');
    caret.click();
    assert(!popover.hidden, 'the caret opens the Keto settings');
    assert(layer(popover) > layer(tourRoot(app)), 'the Keto settings sit above the tour, not under its card');
    press(app, body, 'Escape');
    assert(popover.hidden, 'Escape closes the Keto settings');
    assert(tourOpen(app), 'the tour is still open after closing the Keto settings');

    // And the presets menu of the thresholds section.
    const trigger = app.$('#section-thresholds [aria-controls="profile-dropdown-panel"]');
    const presets = app.$('#profile-dropdown-panel');
    if (trigger && presets) {
      if (app.$('#section-thresholds').dataset.collapsed === 'true') {
        app.click('#section-thresholds .rail-section-toggle');
      }
      trigger.click();
      assert(!presets.hidden && presets.getClientRects().length > 0, 'the presets menu opens');
      press(app, body, 'Escape');
      assert(presets.hidden, 'Escape closes the presets menu');
      assert(tourOpen(app), 'the tour is still open after closing the presets menu');
    }

    // An error notice takes an Escape pressed inside it.
    const bootError = await app.win.eval('import("/src/boot-error.js")');
    if (typeof bootError.showRuntimeNotice === 'function') {
      bootError.showRuntimeNotice(new Error('a test notice for the tour'));
      const notice = app.$('.runtime-notice');
      const dismiss = notice && !notice.hidden && notice.querySelector('[data-action="dismiss"]');
      if (dismiss) {
        press(app, dismiss, 'Escape');
        assert(tourOpen(app), 'Escape pressed inside the error notice does not end the tour');
        if (!notice.hidden) dismiss.click();
      }
    }

    /* With nothing else to close, Escape ends the tour. The same key press
     * must not go on to the app's own Escape handling, which would close the
     * detail panel the tour has just reopened. */
    assert(press(app, body, 'Escape').defaultPrevented, 'the tour takes the last Escape');
    assert(!tourOpen(app), 'Escape ends the tour');
    await tourGone(app);
    assertSame(before, capture(app), 'after Escape');
    app.assertHealthy('after Escape');
  });
}, LONG);

test('no shortcut fires while typing in a field', async () => {
  await withApp({}, async (app) => {
    await app.settle();
    const view = app.get('view');
    const railOpen = app.get('leftRailOpen');
    const help = app.$('.shortcut-help');
    assert(help && help.hidden, 'the shortcut help starts closed');

    for (const [name, control] of typingControls(app)) {
      for (const key of ['t', 'T', 'r', '1', '2', '3', '[', ']', '?']) press(app, control, key);
      assertEqual(app.get('view'), view, `T typed into ${name} does not switch the view`);
      assertEqual(app.get('leftRailOpen'), railOpen, `[ and ] typed into ${name} do not move the left panel`);
      assert(help.hidden, `? typed into ${name} does not open the shortcut help`);
    }

    const body = app.doc.body;
    press(app, body, 't', { ctrlKey: true });
    press(app, body, 't', { metaKey: true });
    press(app, body, 't', { repeat: true });
    assertEqual(app.get('view'), view, 'Ctrl+T, Cmd+T and a held T are not the shortcut');

    press(app, body, 't');
    assert(app.get('view') !== view, 'T pressed outside any field switches the view');
    press(app, body, 'T');
    assertEqual(app.get('view'), view, 'and T switches it back');
    press(app, body, '[');
    assertEqual(app.get('leftRailOpen'), false, '[ collapses the left panel');
    press(app, body, ']');
    assertEqual(app.get('leftRailOpen'), true, '] expands it');
    app.assertHealthy('after the shortcut checks');
  });
}, LONG);

test('the color guide tells assistive technology which scheme is on', async () => {
  await withApp({}, async (app) => {
    app.set({ thresholdMode: 'filter', legendOpen: true });
    const pressed = () => Object.fromEntries(app.$$('#legend .legend-scheme [data-scheme]')
      .map(button => [button.dataset.scheme, button.getAttribute('aria-pressed')]));
    for (const scheme of ['food_group', 'rgb']) {
      app.set({ colorScheme: scheme });
      const now = pressed();
      assertEqual(Object.keys(now).length, 2, 'the guide offers two schemes');
      for (const [key, value] of Object.entries(now)) {
        assertEqual(value, String(key === scheme), `aria-pressed on "${key}" while "${scheme}" is on`);
      }
    }
    app.assertHealthy('after switching the color scheme');
  });
}, LONG);
