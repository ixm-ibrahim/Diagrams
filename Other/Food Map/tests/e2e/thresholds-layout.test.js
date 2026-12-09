import { test, assert, assertEqual } from '../lib/harness.js';
// withApp here is the helper's version: it loads the app a second time when a load does not get through.
import { withAppPatiently as withApp, ONE_LOAD, nextFrame } from './thresholds-helpers.js';

/* Several loads per test, one per window size. */
const MANY_LOADS = { timeout: 900000 };

const KETO_TOGGLE = '[data-action="keto-view-toggle"]';

function box(el) {
  return el.getBoundingClientRect();
}

function overlapArea(a, b) {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

function intersect(a, b) {
  const left = Math.max(a.left, b.left);
  const right = Math.min(a.right, b.right);
  const top = Math.max(a.top, b.top);
  const bottom = Math.min(a.bottom, b.bottom);
  return right > left && bottom > top ? { left, right, top, bottom } : null;
}

function isShown(app, el) {
  if (!el || el.hidden) return false;
  const style = app.win.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = box(el);
  return rect.width > 0 && rect.height > 0;
}

function viewport(app) {
  return { left: 0, top: 0, right: app.win.innerWidth, bottom: app.win.innerHeight };
}

/* The side panels that cover part of the screen right now: a closed phone
 * drawer or bottom sheet sits off the screen and does not count. */
function panelsOnScreen(app) {
  return ['#rail-left', '#rail-right']
    .map(sel => app.$(sel))
    .filter(el => isShown(app, el))
    .map(el => ({ el, rect: intersect(box(el), viewport(app)) }))
    .filter(p => p.rect && (p.rect.right - p.rect.left) > 1 && (p.rect.bottom - p.rect.top) > 1);
}

function describe(rect) {
  return `${Math.round(rect.left)},${Math.round(rect.top)} to ${Math.round(rect.right)},${Math.round(rect.bottom)}`;
}

/* How much of the map's width no side panel covers, along the map's middle row. */
function freeMapWidth(app) {
  const canvas = box(app.$('#canvas-container'));
  const y = (canvas.top + canvas.bottom) / 2;
  let spans = [[Math.max(0, canvas.left), Math.min(app.win.innerWidth, canvas.right)]];
  for (const { rect } of panelsOnScreen(app)) {
    if (rect.top > y || rect.bottom < y) continue;
    spans = spans.flatMap(([l, r]) => {
      const out = [];
      if (rect.left > l) out.push([l, Math.min(r, rect.left)]);
      if (rect.right < r) out.push([Math.max(l, rect.right), r]);
      return out.filter(([a, b]) => b > a);
    });
  }
  return spans.reduce((sum, [a, b]) => sum + (b - a), 0);
}

/* The window sizes the desktop layout used to be squeezed into: a tablet
 * held upright, a phone on its side, a window snapped to half of a 1920 px
 * screen, a small laptop, and a window a little narrower than a laptop. */
const NARROW_SIZES = [[820, 1180], [844, 390], [960, 800], [1024, 768], [1100, 800]];
const LAPTOP_SIZES = [[1280, 800], [1440, 900]];

function assertLayoutFits(app, size) {
  const vh = app.win.innerHeight;
  const header = box(app.$('.app-header'));
  assert(header.height <= 112 && header.height <= vh * 0.25,
    `${size}: the header takes ${Math.round(header.height)} px of a ${vh} px window`);

  const panels = panelsOnScreen(app);
  // What of each header control can be seen: a header that scrolls clips its controls.
  const headerStyle = app.win.getComputedStyle(app.$('.app-header'));
  const clip = headerStyle.overflowX === 'visible' ? viewport(app) : header;
  for (const control of app.$$('.app-header button, .app-header input')) {
    if (!isShown(app, control)) continue;
    const seen = intersect(box(control), clip);
    if (!seen) continue;
    for (const { el, rect } of panels) {
      assert(overlapArea(seen, rect) === 0,
        `${size}: "${(control.textContent || control.getAttribute('aria-label') || control.className).trim()}" `
        + `(${describe(seen)}) lies on #${el.id} (${describe(rect)})`);
    }
  }
  for (const sel of ['#axis-controls', '#legend', '#active-filters']) {
    const corner = app.$(sel);
    if (!isShown(app, corner)) continue;
    for (const { el, rect } of panels) {
      assert(overlapArea(box(corner), rect) === 0,
        `${size}: ${sel} (${describe(box(corner))}) lies on #${el.id} (${describe(rect)})`);
    }
    const inside = intersect(box(corner), viewport(app));
    assert(inside && Math.abs((inside.right - inside.left) - box(corner).width) < 1,
      `${size}: ${sel} is not cut off at the side of the window (${describe(box(corner))})`);
  }
  const free = freeMapWidth(app);
  assert(free >= 400, `${size}: ${Math.round(free)} px of the map's width is free of side panels`);
}

test('from a tablet to a small laptop the panels and the header leave the map room and lie on nothing', async () => {
  for (const [width, height] of [...NARROW_SIZES, ...LAPTOP_SIZES]) {
    await withApp({ width, height }, async (app) => {
      await app.settle(600);
      const size = `${width}x${height}`;
      assertLayoutFits(app, size);
      if (width >= 1280) {
        const main = app.$('.app-main');
        assertEqual([main.dataset.leftOpen, main.dataset.rightOpen], ['true', 'true'], `${size}: a laptop keeps both side panels open`);
        assert(box(app.$('#rail-left')).left >= 0 && box(app.$('#rail-left')).width > 200, `${size}: the left panel is docked`);
      }
      app.assertHealthy(`at ${size}`);
    });
  }
}, MANY_LOADS);

test('a laptop window in the phone layout: a mouse wheel reaches the header controls, and widening reopens the panels', async () => {
  await withApp({ width: 1024, height: 768 }, async (app) => {
    await app.settle(600);
    const header = app.$('.app-header');
    assert(header.scrollWidth > header.clientWidth + 1, 'at 1024 px the header strip has controls out of sight');
    assertEqual(header.scrollLeft, 0);
    const wheel = new app.win.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 300, deltaMode: 0 });
    header.dispatchEvent(wheel);
    assert(wheel.defaultPrevented, 'the wheel turn is taken by the strip');
    assert(header.scrollLeft > 0, `a plain wheel turn scrolls the strip sideways (scrollLeft ${header.scrollLeft})`);
    header.scrollLeft = 0;
    app.assertHealthy('after scrolling the header with the wheel');
  });

  // Snapped to half the screen and back: the corner panels the phone layout closed come back.
  await withApp({ width: 1280, height: 800 }, async (app) => {
    await app.settle(600);
    const keys = ['legendOpen', 'axisControlsOpen', 'activeFiltersOpen'];
    const open = () => keys.filter(key => app.get(key) !== false);
    const before = open();
    assert(before.length >= 2, `on a laptop several corner panels start open (${before.join(', ')})`);
    // The layout follows the window when the page next renders, which a busy machine can delay.
    app.frame.style.width = '900px';
    await app.waitFor(() => app.win.matchMedia('(max-width: 1150px)').matches && open().length <= 1,
      { timeout: 30000, label: 'the phone layout to close all but one corner panel' });
    app.frame.style.width = '1280px';
    await app.waitFor(() => !app.win.matchMedia('(max-width: 1150px)').matches && open().length === before.length,
      { timeout: 30000, label: 'the panels to open again once the window is wide' }).catch(() => null);
    assertEqual(open(), before, 'widened again, the panels the narrow layout closed are open again');
    app.assertHealthy('after narrowing and widening the window');
  });
}, MANY_LOADS);

/* The share of the dots on screen whose centre lies under one of the
 * floating boxes over the map. */
function coveredShare(app) {
  const boxes = ['#axis-controls', '#legend', '#active-filters']
    .map(sel => app.$(sel)).filter(el => isShown(app, el)).map(box);
  const canvas = box(app.$('#canvas-container'));
  let drawn = 0;
  let covered = 0;
  for (const id of app.visibleIds()) {
    const p = app.fm.projectItem(id);
    if (!p || !p.drawn) continue;
    if (p.x < canvas.left || p.x > canvas.right || p.y < canvas.top || p.y > canvas.bottom) continue;
    drawn += 1;
    if (boxes.some(b => p.x >= b.left && p.x <= b.right && p.y >= b.top && p.y <= b.bottom)) covered += 1;
  }
  return { drawn, covered };
}

test('on a laptop the Keto view leaves its dots in sight, and puts the corner panels back when it ends', async () => {
  await withApp({ width: 1280, height: 800, state: { viewLevel: 'meal' } }, async (app) => {
    await app.settle(600);
    assert(app.get('axisControlsOpen') !== false && app.get('legendOpen') !== false, 'both corner panels start open');
    app.click(KETO_TOGGLE);
    await app.settle(800);
    await nextFrame(app);
    assertEqual(app.get('ketoView'), true);
    const { drawn, covered } = coveredShare(app);
    assert(drawn > 20, `the Keto view draws dots (${drawn})`);
    assert(covered <= drawn * 0.1, `${covered} of ${drawn} keto dots lie under the corner panels`);

    // Opened again by hand, a panel stays open while the view is on.
    app.click('#axis-controls .axis-controls-expand');
    await app.settle();
    assertEqual(app.get('axisControlsOpen'), true, 'the Axes panel opens from its button');
    app.set({ viewLevel: 'individual' });
    await app.settle();
    assertEqual(app.get('axisControlsOpen'), true, 'and stays open');

    app.click(KETO_TOGGLE);
    await app.settle();
    assertEqual(app.get('ketoView'), false);
    assert(app.get('axisControlsOpen') !== false && app.get('legendOpen') !== false,
      'switching the view off opens the panels the way they were before');
    app.assertHealthy('after the Keto view on a laptop');
  });
}, ONE_LOAD);

/* The controls that close a corner panel and can be seen and pressed: a
 * press at the middle of one lands on the control itself. */
function reachableClosers(app, panel) {
  return Array.from(panel.querySelectorAll('.legend-close, .legend-collapse-foot, [data-action="close"]'))
    .filter(el => isShown(app, el))
    .filter(el => {
      const r = box(el);
      const x = (r.left + r.right) / 2;
      const y = (r.top + r.bottom) / 2;
      if (x < 0 || y < 0 || x > app.win.innerWidth || y > app.win.innerHeight) return false;
      const hit = app.doc.elementFromPoint(x, y);
      return hit === el || el.contains(hit);
    });
}

const SHORT_SIZES = [[1093, 520], [960, 480], [1280, 560], [1280, 585], [911, 420], [844, 390]];

test('in a short window each corner panel fits under the header and can be closed', async () => {
  for (const [width, height] of SHORT_SIZES) {
    await withApp({ width, height, state: { colorScheme: 'food_group' } }, async (app) => {
      await app.settle(600);
      const size = `${width}x${height}`;
      for (const [sel, key, expand] of [
        ['#axis-controls', 'axisControlsOpen', '.axis-controls-expand'],
        ['#legend', 'legendOpen', '.legend-expand'],
      ]) {
        app.set({ legendOpen: false, axisControlsOpen: false });
        await app.settle(300);
        // Opened the way a user opens it: from its button in the corner.
        app.click(`${sel} ${expand}`);
        await app.settle(400);
        assertEqual(app.get(key), true, `${size}: ${sel} opens from its button`);
        if (sel === '#axis-controls' && app.$('#axis-controls [data-action="size-enable"]')) {
          app.click('#axis-controls [data-action="size-enable"]');
          await app.settle(400);
        }
        const panel = app.$(sel);
        const headerBottom = box(app.$('.app-header')).bottom;
        assert(box(panel).top >= headerBottom - 0.5,
          `${size}: ${sel} (${describe(box(panel))}) starts below the header (bottom ${Math.round(headerBottom)})`);
        assert(box(panel).bottom <= app.win.innerHeight + 0.5, `${size}: ${sel} ends inside the window`);
        const closers = reachableClosers(app, panel);
        assert(closers.length > 0, `${size}: ${sel} has a close control that can be pressed`);
        closers[0].click();
        await app.settle(300);
        assertEqual(app.get(key), false, `${size}: ${sel} closes`);
      }
      app.assertHealthy(`in a ${size} window`);
    });
  }
}, MANY_LOADS);

/* Touch targets on a phone: every control named here is at least 44 px in
 * both directions (a label counts for the box it holds). */
function assertTouchSize(app, selector, context) {
  const els = app.$$(selector).filter(el => isShown(app, el));
  assert(els.length > 0, `${context}: ${selector} is on screen`);
  for (const el of els) {
    const r = box(el);
    assert(r.height >= 43.5 && r.width >= 43.5,
      `${context}: ${selector} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}" is ${Math.round(r.width)}x${Math.round(r.height)} px`);
  }
}

test('on a phone the controls of the corner panels, the menus and the header buttons are 44 px', async () => {
  await withApp({ width: 375, height: 812 }, async (app) => {
    await app.settle(600);
    const phone = 'phone';
    for (const sel of ['.legend-expand', '.axis-controls-expand', '.theme-toggle', '.config-menu-button']) {
      assertTouchSize(app, sel, phone);
    }
    app.click('#axis-controls .axis-controls-expand');
    await app.settle(400);
    for (const sel of ['#axis-controls .axis-row-pan', '#axis-controls .axis-row-zoom', '#axis-controls .axis-row-reset',
      '#axis-controls .axis-row-name', '#axis-controls .axis-controls-reset-all', '#axis-controls .axis-controls-collapse-foot']) {
      assertTouchSize(app, sel, `${phone}, Axes panel`);
    }
    app.click('#legend .legend-expand');
    await app.settle(400);
    for (const sel of ['#legend .legend-check', '#legend .legend-bulk-toggle', '#legend .legend-scheme .seg-btn',
      '#legend .legend-collapse-foot']) {
      assertTouchSize(app, sel, `${phone}, Color guide`);
    }
    // The Categories menu.
    app.click('#view-level .seg-btn-category');
    await app.settle(200);
    assertTouchSize(app, '.seg-dropdown-item', `${phone}, Categories menu`);
    app.click('#view-level .seg-btn-category');
    // The search box's clear button.
    const search = app.$('#search-slot .search-input');
    search.value = 'egg';
    search.dispatchEvent(new app.win.Event('input', { bubbles: true }));
    await app.settle(300);
    assertTouchSize(app, '#search-slot .search-clear', `${phone}, search`);
    app.click('#search-slot .search-clear');
    // The table's Columns menu.
    app.set({ view: 'table' });
    await app.settle(600);
    assertTouchSize(app, '.table-columns-btn', `${phone}, table`);
    app.click('.table-columns-btn');
    await app.settle(200);
    assertTouchSize(app, '.table-columns-item', `${phone}, Columns menu`);
    app.assertHealthy('after the touch-size checks');
  });
}, ONE_LOAD);

// --- Contrast ---

function parseColor(text) {
  const m = /rgba?\(([^)]+)\)/.exec(text);
  if (!m) throw new Error(`not a colour: ${text}`);
  const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
}
function over(top, bottom) {
  const a = top.a;
  return { r: top.r * a + bottom.r * (1 - a), g: top.g * a + bottom.g * (1 - a), b: top.b * a + bottom.b * (1 - a), a: 1 };
}
function luminance({ r, g, b }) {
  const f = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/* The colour an element's text is drawn on: its own background over its
 * ancestors' backgrounds. */
function backdrop(app, el) {
  const layers = [];
  for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
    const c = parseColor(app.win.getComputedStyle(node).backgroundColor);
    if (c.a > 0) layers.push(c);
    if (c.a >= 1) break;
  }
  let color = { r: 255, g: 255, b: 255, a: 1 };
  for (let i = layers.length - 1; i >= 0; i--) color = over(layers[i], color);
  return color;
}
function textContrast(app, el) {
  const bg = backdrop(app, el);
  return ratio(over(parseColor(app.win.getComputedStyle(el).color), bg), bg);
}

test('text on the accent colour, links, the axis tags and the field hints reach 4.5:1 in both themes', async () => {
  await withApp({ state: { viewLevel: 'individual', axisControlsOpen: true, legendOpen: true } }, async (app) => {
    for (const theme of ['light', 'dark']) {
      app.set({ theme });
      await app.settle(300);
      assertEqual(app.doc.documentElement.dataset.theme, theme);
      const checks = [
        ['#view-level .seg-btn.is-active', 'the pressed level button'],
        ['#legend .legend-bulk-toggle', 'a link-style button'],
        ['#axis-controls .axis-row-tag[data-axis-color="x"]', 'the X tag'],
        ['#axis-controls .axis-row-tag[data-axis-color="y"]', 'the Y tag'],
        ['#axis-controls .axis-row-tag[data-axis-color="z"]', 'the Z tag'],
        ['#axis-controls .axis-row-size-tag', 'the Size tag'],
      ];
      for (const [sel, name] of checks) {
        const el = app.$(sel);
        assert(el && isShown(app, el), `${theme}: ${name} is on screen`);
        const value = textContrast(app, el);
        assert(value >= 4.5, `${theme}: ${name} has text contrast ${value.toFixed(2)}:1`);
      }
      const search = app.$('#search-slot .search-input');
      const placeholder = parseColor(app.win.getComputedStyle(search, '::placeholder').color);
      const bg = backdrop(app, search);
      const value = ratio(over(placeholder, bg), bg);
      assert(value >= 4.5, `${theme}: the search box's hint has contrast ${value.toFixed(2)}:1`);
      const danger = parseColor(app.win.getComputedStyle(app.doc.documentElement).getPropertyValue('--color-danger').trim()
        .replace(/^#(..)(..)(..)$/, (_, r, g, b) => `rgb(${parseInt(r, 16)}, ${parseInt(g, 16)}, ${parseInt(b, 16)})`));
      const surface = backdrop(app, app.$('#legend'));
      assert(ratio(danger, surface) >= 4.5, `${theme}: the danger colour on a panel has contrast ${ratio(danger, surface).toFixed(2)}:1`);
    }
    app.assertHealthy('after the contrast checks');
  });
}, ONE_LOAD);
