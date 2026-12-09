import { test, assert, assertEqual } from '../lib/harness.js';
// withApp here is the helper's version: it loads the app a second time when a load does not get through.
import { withAppPatiently as withApp, ONE_LOAD } from './thresholds-helpers.js';

/* The header's switches and the Color guide's, pressed the way a user
 * presses them. Other tests set these state keys directly, so without this
 * file a click handler could do nothing and every suite would still pass. */

const pressed = (app, selector) => app.$(selector).getAttribute('aria-pressed');

/* Which way the camera looks from its target, as a unit vector. */
function viewDirection(app) {
  const camera = app.fm.camera;
  const target = app.fm.controls.target;
  const d = camera.position.clone().sub(target);
  const length = d.length() || 1;
  return [d.x / length, d.y / length, d.z / length];
}

test('the level, view, camera and snap buttons in the header do what they say', async () => {
  await withApp({ state: { viewLevel: 'individual', view: '3d', cameraMode: 'perspective' } }, async (app) => {
    await app.settle();
    const level = (value) => `#view-level .seg-btn[data-value="${value}"]`;

    app.click(level('meal'));
    await app.settle();
    assertEqual(app.get('viewLevel'), 'meal', 'Meals switches the level');
    assertEqual(pressed(app, level('meal')), 'true', 'and shows as pressed');
    assertEqual(pressed(app, level('individual')), 'false');

    // Categories opens a menu; an item in it sets the level and the grouping.
    app.click('#view-level .seg-btn-category');
    const menu = app.doc.querySelector('.seg-dropdown');
    assert(menu && !menu.hidden, 'Categories opens its menu');
    assertEqual(app.$('#view-level .seg-btn-category').getAttribute('aria-expanded'), 'true');
    app.click('.seg-dropdown-item[data-group-by="food_group"]');
    await app.settle();
    assertEqual(app.get('viewLevel'), 'category', 'a menu item switches to the Categories level');
    assertEqual(app.get('categoryGroupBy'), 'food_group', 'grouped the way the item says');
    assert(menu.hidden, 'and the menu closes');
    assertEqual(app.$('#view-level .seg-btn-category').getAttribute('aria-pressed'), 'true');

    app.click(level('individual'));
    await app.settle();
    assertEqual(app.get('viewLevel'), 'individual', 'Ingredients switches back');
    assertEqual(pressed(app, level('individual')), 'true');

    // 3D / Table.
    app.click('#view-toggle .seg-btn[data-value="table"]');
    await app.settle();
    assertEqual(app.get('view'), 'table', 'Table switches the view');
    assertEqual(pressed(app, '#view-toggle .seg-btn[data-value="table"]'), 'true');
    assert(!app.$('#table-container').hidden && app.$('#canvas-container').hidden, 'the table is shown instead of the map');
    app.click('#view-toggle .seg-btn[data-value="3d"]');
    await app.settle();
    assertEqual(app.get('view'), '3d', '3D switches back');
    assertEqual(pressed(app, '#view-toggle .seg-btn[data-value="3d"]'), 'true');

    // Perspective / Orthographic.
    const camera = (value) => `#view-3d-controls .seg-btn[data-group="cameraMode"][data-value="${value}"]`;
    app.click(camera('orthographic'));
    await app.settle();
    assertEqual(app.get('cameraMode'), 'orthographic', 'Orthographic switches the camera');
    assertEqual(pressed(app, camera('orthographic')), 'true');
    assert(app.fm.camera.isOrthographicCamera, 'the scene draws through an orthographic camera');
    app.click(camera('perspective'));
    await app.settle();
    assertEqual(app.get('cameraMode'), 'perspective', 'Perspective switches back');
    assert(app.fm.camera.isPerspectiveCamera, 'the scene draws through a perspective camera again');

    // X, Y, Z: the camera ends up looking along that axis; the last button
    // goes back to the slanted default view.
    const snap = (value) => `#view-3d-controls [data-action="snap"][data-value="${value}"]`;
    for (const [value, index] of [['x', 0], ['y', 1], ['z', 2]]) {
      app.click(snap(value));
      await app.waitFor(() => Math.abs(viewDirection(app)[index]) > 0.97, { timeout: 10000, label: `the camera to look along ${value}` });
    }
    app.click(snap('free'));
    await app.waitFor(() => viewDirection(app).every(c => Math.abs(c) > 0.3), { timeout: 10000, label: 'the camera to go back to the slanted view' });
    app.assertHealthy('after pressing the header buttons');
  });
}, ONE_LOAD);

test('the theme button and the Color guide\'s scheme buttons and ticks do what they say', async () => {
  await withApp({ state: { viewLevel: 'individual', colorScheme: 'rgb', legendOpen: true, legendHidden: {} } }, async (app) => {
    await app.settle();
    const html = app.doc.documentElement;
    const before = app.get('theme');
    app.click('.theme-toggle');
    await app.settle(200);
    const after = before === 'dark' ? 'light' : 'dark';
    assertEqual(app.get('theme'), after, 'the theme button switches the theme');
    assertEqual(html.dataset.theme, after, 'and the page follows');
    app.click('.theme-toggle');
    await app.settle(200);
    assertEqual(app.get('theme'), before, 'a second press switches it back');

    const scheme = (value) => `#legend .legend-scheme [data-scheme="${value}"]`;
    app.click(scheme('food_group'));
    await app.settle();
    assertEqual(app.get('colorScheme'), 'food_group', 'Food group switches the scheme');
    assertEqual(pressed(app, scheme('food_group')), 'true');
    assertEqual(pressed(app, scheme('rgb')), 'false');

    // Unticking a group hides its items; ticking it again brings them back.
    const shownBefore = app.visibleIds().length;
    const box = app.$('#legend input[data-legend-key]');
    const key = box.dataset.legendKey;
    box.click();
    await app.settle();
    assert((app.get('legendHidden').food_group || []).includes(key), `unticking ${key} records it`);
    assert(app.visibleIds().length < shownBefore, `unticking ${key} hides its items`);
    assertEqual(app.$(`#legend input[data-legend-key="${key}"]`).checked, false, 'the box shows as unticked');
    app.$(`#legend input[data-legend-key="${key}"]`).click();
    await app.settle();
    assert(!(app.get('legendHidden').food_group || []).includes(key), `ticking ${key} again clears it`);
    assertEqual(app.visibleIds().length, shownBefore, 'and its items come back');

    // The bulk button: Uncheck all, then Check all.
    app.click('#legend .legend-bulk-toggle');
    await app.settle();
    assert(app.$$('#legend input[data-legend-key]').every(el => !el.checked), 'Uncheck all unticks every group');
    assertEqual(app.$('#legend .legend-bulk-toggle').textContent.trim(), 'Check all');
    app.click('#legend .legend-bulk-toggle');
    await app.settle();
    assert(app.$$('#legend input[data-legend-key]').every(el => el.checked), 'Check all ticks them again');

    app.click(scheme('rgb'));
    await app.settle();
    assertEqual(app.get('colorScheme'), 'rgb', 'A/P/D switches back');
    assertEqual(pressed(app, scheme('rgb')), 'true');
    app.assertHealthy('after pressing the theme and Color guide buttons');
  });
}, ONE_LOAD);
