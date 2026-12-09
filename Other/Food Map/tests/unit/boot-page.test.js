import { test, assert, assertEqual } from '../lib/harness.js';

/* Static checks of index.html and the vendored library: things that must
 * hold before any app code runs. The page is fetched and parsed, never
 * executed. */

let pageCache = null;
async function page() {
  if (!pageCache) {
    const res = await fetch('/index.html', { cache: 'no-store' });
    assert(res.ok, `index.html: HTTP ${res.status}`);
    const text = await res.text();
    pageCache = { text, doc: new DOMParser().parseFromString(text, 'text/html') };
  }
  return pageCache;
}

async function exists(path) {
  const res = await fetch('/' + path.replace(/^\.?\//, ''), { cache: 'no-store' });
  return res.ok;
}

async function sha256(path) {
  const res = await fetch('/' + path, { cache: 'no-store' });
  assert(res.ok, `${path}: HTTP ${res.status}`);
  const digest = await crypto.subtle.digest('SHA-256', await res.arrayBuffer());
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

test('page: the import map sends "three" to files that ship with the app', async () => {
  const { doc } = await page();
  const mapEl = doc.querySelector('script[type="importmap"]');
  assert(mapEl, 'index.html has an import map');
  const imports = JSON.parse(mapEl.textContent).imports;
  assertEqual(imports.three, './src/vendor/three.module.js');
  assertEqual(imports['three/addons/'], './src/vendor/addons/');
  for (const target of Object.values(imports)) {
    assert(!/^[a-z][a-z0-9+.-]*:|^\/\//i.test(target), `"${target}" points at another host`);
  }
  assert(await exists('src/vendor/three.module.js'), 'three.module.js is there');
  assert(await exists('src/vendor/addons/controls/OrbitControls.js'), 'OrbitControls.js is there');
  assert(await exists('src/vendor/LICENSE-three.txt'), 'the licence travels with the library');

  const entry = doc.querySelector('script[type="module"][src]');
  assert(entry, 'index.html has a module entry script');
  assert(mapEl.compareDocumentPosition(entry) & Node.DOCUMENT_POSITION_FOLLOWING,
    'the import map comes before the module that needs it');
});

/* The vendored files are the published three@0.170.0 files, byte for byte.
 * A change here means the library was edited or replaced; if that was
 * intended (a version bump), update the hashes together with the files. */
test('page: the vendored Three.js files are the published 0.170.0 files, unmodified', async () => {
  const expected = {
    'src/vendor/three.module.js': 'ce1fa418de16a19495a9f72495580e3015d7745c296d3ce0485897f902ddedfb',
    'src/vendor/addons/controls/OrbitControls.js': '80efaadea4f8a636a65fb0bd08bfef62f3d93a0bb94e2e7500f23176c5c07f4e',
    'src/vendor/LICENSE-three.txt': '4c40a1ef62450b857c3b2aaf294936304cd552d965fbcd9d32d4c5bcf4ba4454',
  };
  for (const [path, hash] of Object.entries(expected)) {
    assertEqual(await sha256(path), hash, path);
  }
});

test('page: nothing in index.html is loaded from another host', async () => {
  const { doc } = await page();
  const urls = [];
  doc.querySelectorAll('[src], link[href]').forEach((el) => {
    urls.push(el.getAttribute('src') || el.getAttribute('href'));
  });
  assert(urls.length >= 10, `found the page's scripts and style sheets (${urls.length})`);
  const remote = urls.filter(url => /^(https?:)?\/\//i.test(url));
  assertEqual(remote, [], 'absolute URLs in src/href');
});

test('page: the ws-*.css style sheets are linked after components.css, in order, and exist', async () => {
  const { doc } = await page();
  const hrefs = [...doc.querySelectorAll('link[rel="stylesheet"]')].map(el => el.getAttribute('href'));
  const expected = [
    'src/styles/tokens.css', 'src/styles/layout.css', 'src/styles/components.css',
    'src/styles/boot.css', 'src/styles/table.css', 'src/styles/meals.css',
    'src/styles/detail.css', 'src/styles/keto.css', 'src/styles/filters.css',
    'src/styles/tour.css',
  ];
  assertEqual(hrefs, expected);
  for (const href of hrefs) assert(await exists(href), `${href} exists`);
});

test('page: the header has a slot for the Keto view next to the unit toggle', async () => {
  const { doc } = await page();
  const slot = doc.getElementById('keto-view-slot');
  assert(slot, '#keto-view-slot exists');
  assert(slot.parentElement.classList.contains('app-header-center'), 'in the header centre cluster');
  assertEqual(slot.previousElementSibling && slot.previousElementSibling.id, 'unit-toggle-slot');
  assertEqual(slot.childNodes.length, 0, 'empty, so the :empty rule can hide it until a control mounts');
});

test('page: the icon is inline, so no favicon request is made', async () => {
  const { doc } = await page();
  const icon = doc.querySelector('link[rel="icon"]');
  assert(icon, 'index.html declares an icon');
  const href = icon.getAttribute('href');
  assert(href.startsWith('data:image/svg+xml,'), 'the icon is a data: URI');
  const svgText = decodeURIComponent(href.slice('data:image/svg+xml,'.length));
  const svg = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  assertEqual(svg.querySelector('parsererror'), null, 'the SVG parses');
  assertEqual(svg.documentElement.nodeName, 'svg');
  assert(svg.querySelectorAll('circle').length >= 1, 'and draws something');
});

test('page: the boot overlay ships with what the watchdog and the error screen need', async () => {
  const { doc, text } = await page();
  for (const id of ['boot-overlay', 'boot-message', 'boot-actions', 'boot-reload', 'boot-note', 'boot-error', 'boot-error-stack']) {
    assert(doc.getElementById(id), `#${id} exists`);
  }
  assertEqual(doc.getElementById('boot-actions').hidden, true, 'the actions start hidden');
  assertEqual(doc.querySelectorAll('#boot-actions button').length, 1,
    'only Reload ships in the page; the other two need the module and are added by it');

  // The watchdog must be a classic script that is in place before the first
  // style sheet and before the module entry, or it cannot see them fail.
  const scripts = [...doc.querySelectorAll('script')];
  const watchdog = scripts.find(s => s.textContent.includes('__foodMapBooted') && s.textContent.includes('STALL_AFTER_READY_MS'));
  assert(watchdog, 'the load watchdog is in the page');
  assert(!watchdog.type || watchdog.type === 'text/javascript', 'as a classic, non-module script');
  assertEqual(watchdog.getAttribute('src'), null, 'inline, so it cannot fail to download');
  const firstSheet = doc.querySelector('link[rel="stylesheet"]');
  const entry = doc.querySelector('script[type="module"][src]');
  assert(watchdog.compareDocumentPosition(firstSheet) & Node.DOCUMENT_POSITION_FOLLOWING, 'before the style sheets');
  assert(watchdog.compareDocumentPosition(entry) & Node.DOCUMENT_POSITION_FOLLOWING, 'before the module entry');
  assert(text.includes('Food Map could not load. Check your connection and reload.'), 'with the plain message');
});

/* A live region reads out everything that changes inside it. The overlay
 * also holds the error's stack trace, so only the message may be one. */
test('page: the boot message is the live region, not the whole overlay', async () => {
  const { doc } = await page();
  const overlay = doc.getElementById('boot-overlay');
  const message = doc.getElementById('boot-message');
  assertEqual(message.getAttribute('role'), 'status');
  assertEqual(overlay.getAttribute('role'), null);
  assertEqual(overlay.getAttribute('aria-live'), null);
  for (const id of ['boot-error', 'boot-error-stack', 'boot-actions', 'boot-note']) {
    assertEqual(doc.getElementById(id).closest('[role="status"], [role="alert"], [aria-live]'), null,
      `#${id} is outside every live region`);
  }
  assertEqual(doc.getElementById('boot-reload').getAttribute('aria-describedby'), 'boot-note',
    'the note is read with the Reload button instead');
});
