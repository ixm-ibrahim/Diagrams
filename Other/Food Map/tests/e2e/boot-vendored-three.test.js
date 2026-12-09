import { test, assert, assertEqual } from '../lib/harness.js';
import { openApp } from '../lib/app-driver.js';

/* Three.js ships with the app. This runs the real page once and looks at
 * what the browser actually fetched and what the page looks like once it
 * is up. */

test('the app boots from its own files: vendored Three.js r170, nothing from another host, a clean overlay', async () => {
  const app = await openApp();
  try {
    app.assertHealthy('after boot');
    assertEqual(app.win.__foodMapBooted, true);

    // Every request the page made went to the host that served it.
    const here = app.win.location.host;
    const entries = app.win.performance.getEntriesByType('resource');
    assert(entries.length > 30, `resource timing recorded the page load (${entries.length} entries)`);
    const elsewhere = entries
      .map(entry => entry.name)
      .filter((name) => {
        let url;
        try { url = new URL(name); } catch { return true; }
        // data: and blob: URLs never leave the page.
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
        return url.host !== here;
      });
    assertEqual(elsewhere, [], 'requests that went to another host');

    const paths = new Set(entries.map(entry => new URL(entry.name).pathname));
    assert(paths.has('/src/vendor/three.module.js'), 'three.module.js was loaded from src/vendor');
    assert(paths.has('/src/vendor/addons/controls/OrbitControls.js'), 'OrbitControls.js was loaded from src/vendor');
    assert(![...paths].some(path => path.endsWith('/favicon.ico')), 'no favicon request');

    // "three" is the vendored build, and the scene is running on it.
    const three = await app.win.eval("import('three')");
    assertEqual(three.REVISION, '170');
    const { OrbitControls } = await app.win.eval("import('three/addons/controls/OrbitControls.js')");
    assertEqual(typeof OrbitControls, 'function');
    const canvas = app.$('#canvas-container canvas');
    assert(canvas, 'the 3D canvas was created');
    assert(canvas.width > 0 && canvas.height > 0, 'and has a size');
    assert(app.dataset().length > 0, 'with a dataset plotted');

    // The boot overlay is gone and nothing wrote a failure into it.
    await app.waitFor(() => app.$('#boot-overlay').hidden, { label: 'the boot overlay to be hidden' });
    const overlay = app.$('#boot-overlay');
    assert(!overlay.classList.contains('has-error'), 'no boot error');
    assertEqual(app.$('#boot-actions').hidden, true, 'the overlay actions stay hidden');
    const notice = app.$('#runtime-notice');
    assert(!notice || notice.hidden,
      `no error notice on a clean boot, got: ${notice ? notice.textContent.slice(0, 300) : ''}`);

    // An empty slot must not leave a gap in the header until its control mounts.
    const slot = app.$('#keto-view-slot');
    assert(slot, 'the Keto view slot is in the header');
    if (slot.childNodes.length === 0) {
      assertEqual(app.win.getComputedStyle(slot).display, 'none', 'an empty slot takes no space');
    }
  } finally {
    app.close();
  }
});
