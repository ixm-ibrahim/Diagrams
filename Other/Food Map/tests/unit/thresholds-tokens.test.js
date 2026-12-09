/* The colour tokens (src/styles/tokens.css) and the one layout breakpoint.
 *
 * The style sheets are read as text: what is checked is what they say, in
 * both ways of getting the dark theme (the system setting and the theme
 * button), without depending on which one the test browser happens to use. */

import { test, assert, assertEqual } from '../lib/harness.js';

async function source(path) {
  const res = await fetch('/' + path, { cache: 'no-store' });
  assert(res.ok, `${path} can be read`);
  return res.text();
}

/* The custom properties declared in the first rule whose selector matches. */
function block(css, selectorPattern) {
  const at = css.search(selectorPattern);
  assert(at >= 0, `tokens.css has a rule for ${selectorPattern}`);
  const open = css.indexOf('{', at);
  const close = css.indexOf('}', open);
  const props = {};
  for (const m of css.slice(open + 1, close).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    props[m[1]] = m[2].trim().toLowerCase();
  }
  return props;
}

async function themes() {
  const css = (await source('src/styles/tokens.css')).replace(/\/\*[\s\S]*?\*\//g, '');
  const light = block(css, /:root\s*\{\s*--/);
  const systemDark = block(css, /:root\[data-theme="auto"\],\s*:root:not\(\[data-theme\]\)\s*\{/);
  const manualDark = block(css, /:root\[data-theme="dark"\]\s*\{\s*--/);
  return { light, systemDark, manualDark };
}

function rgb(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  assert(m, `${hex} is a six-digit colour`);
  return m.slice(1).map(h => parseInt(h, 16));
}
function luminance(hex) {
  const f = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = rgb(hex).map(f);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('the theme button\'s dark theme sets every colour the system dark theme sets, to the same value', async () => {
  const { systemDark, manualDark } = await themes();
  assert(Object.keys(systemDark).length > 10, 'the system dark theme was read');
  for (const [name, value] of Object.entries(systemDark)) {
    assertEqual(manualDark[name], value, `${name} in the dark theme chosen with the button`);
  }
  for (const name of Object.keys(manualDark)) {
    assert(name in systemDark, `${name} is set in both dark themes`);
  }
});

test('text on the panels in the accent and danger colours, and text on the accent, reach 4.5:1; field outlines 3:1', async () => {
  const all = await themes();
  for (const [themeName, own] of Object.entries(all)) {
    const t = { ...all.light, ...own };
    const surfaces = ['--color-surface', '--color-bg', '--color-surface-2'];
    for (const surface of surfaces) {
      for (const fg of ['--color-accent', '--color-danger']) {
        const value = contrast(t[fg], t[surface]);
        assert(value >= 4.5, `${themeName}: ${fg} ${t[fg]} on ${surface} ${t[surface]} is ${value.toFixed(2)}:1`);
      }
    }
    const onAccent = contrast(t['--color-text-inverse'], t['--color-accent']);
    assert(onAccent >= 4.5, `${themeName}: text on the accent is ${onAccent.toFixed(2)}:1`);
    const outline = contrast(t['--color-border-input'], t['--color-surface']);
    assert(outline >= 3, `${themeName}: a field's outline is ${outline.toFixed(2)}:1 on the panel`);
  }
});

/* The width up to which the app uses its phone layout. Below about 1150 px
 * two 320 px side panels leave the map too little room and the header wraps
 * to four rows or more. */
const PHONE_MAX = 1150;

const FILES_WITH_THE_BREAKPOINT = [
  'src/styles/layout.css', 'src/styles/components.css', 'src/styles/keto.css',
  'src/styles/boot.css', 'src/styles/detail.css', 'src/styles/filters.css',
  'src/styles/meals.css', 'src/styles/table.css', 'src/styles/tour.css',
  'src/main.js', 'src/ui/left-rail.js', 'src/ui/detail-panel.js', 'src/ui/rail-resize.js',
  'src/ui/search.js', 'src/ui/config-menu.js', 'src/ui/tutorial.js', 'src/ui/nutrient-thresholds.js',
  'src/ui/active-filters.js',
];

test('every style sheet and module switches between the phone and the desktop layout at the same width', async () => {
  const wrong = [];
  for (const path of FILES_WITH_THE_BREAKPOINT) {
    const text = await source(path);
    for (const m of text.matchAll(/\((max|min)-width:\s*\$?\{?(\w+)\}?px\)/g)) {
      const value = /^\d+$/.test(m[2]) ? Number(m[2]) : null;
      const expected = m[1] === 'max' ? PHONE_MAX : PHONE_MAX + 1;
      // A named width is checked where it is defined; widths of other things
      // (a menu, a card) are not the layout breakpoint.
      if (value === null || value < 600) continue;
      if (value !== expected) wrong.push(`${path}: (${m[1]}-width: ${m[2]}px)`);
    }
    for (const m of text.matchAll(/MOBILE_BP\s*=\s*(\d+)/g)) {
      if (Number(m[1]) !== PHONE_MAX) wrong.push(`${path}: MOBILE_BP = ${m[1]}`);
    }
  }
  assertEqual(wrong, [], 'queries that still use another width');
});
