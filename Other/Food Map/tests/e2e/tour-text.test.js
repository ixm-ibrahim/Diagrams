import { test, assert, assertEqual } from '../lib/harness.js';
import { withApp, sleep, waitFor } from '../lib/app-driver.js';
import {
  startTour, progress, clickNext, tourRoot, tourGone, capture, assertSame, mountMissingControls,
} from './tour-helpers.js';

const LONG = { timeout: 240000 };

const squeeze = (text) => text.replace(/\s+/g, ' ');

/* What the page says outside the tour. Hidden panels count: a label the tour
 * quotes may belong to a menu that is closed at that moment. */
const pageText = (app) => squeeze(Array.from(app.doc.body.children)
  .filter(el => !el.classList.contains('tutorial') && !el.classList.contains('tutorial-toast'))
  .map(el => el.textContent)
  .join(' '));

/* The pulsing dots showing on a slide, each with what lies under its middle
 * (the dots themselves let the pointer through). */
function dotsShowing(app, card) {
  return Array.from(tourRoot(app).querySelectorAll('.tutorial-callout'))
    .filter(dot => !dot.hidden)
    .map((dot) => {
      const box = dot.getBoundingClientRect();
      const under = app.doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return { onCard: !!under && card.contains(under), onCanvas: !!under && under.tagName === 'CANVAS' };
    });
}

/* Walk the whole tour, collecting what each card says and what the page
 * around it says, then close it. */
async function readTour(app) {
  await startTour(app);
  const { total } = progress(app);
  const slides = [];
  for (let i = 1; i <= total; i++) {
    // The dots are placed once per frame.
    await sleep(150);
    const card = tourRoot(app).querySelector('.tutorial-card');
    slides.push({
      title: card.querySelector('.tutorial-title').textContent,
      body: card.querySelector('.tutorial-body').textContent,
      text: squeeze(card.textContent),
      tasks: Array.from(card.querySelectorAll('.tutorial-task-label')).map(el => el.textContent),
      next: card.querySelector('.tutorial-next').textContent,
      fits: card.scrollHeight <= card.clientHeight + 1,
      page: pageText(app),
      dots: dotsShowing(app, card),
      // The ring is drawn only around a target that is on the page.
      ring: !tourRoot(app).querySelector('.tutorial-ring').hidden,
    });
    if (i < total) await clickNext(app);
  }
  tourRoot(app).querySelector('.tutorial-skip-x').click();
  await tourGone(app);
  return slides;
}

const NAMES = ['Keto view', 'Meal sources', '"Today"', 'add up a day'];

test('the tour only describes controls that are on the page', async () => {
  await withApp({}, async (app) => {
    await app.settle();
    const before = capture(app);
    const sectionsTitled = (pattern) => app.$$('.left-rail .rail-section').filter(section => {
      const title = section.querySelector('.rail-section-title');
      return pattern.test(((title && title.textContent) || '').trim());
    });
    let slot = app.$('#keto-view-slot');
    if (!slot) {
      slot = app.doc.createElement('div');
      slot.id = 'keto-view-slot';
      app.$('.app-header-center').appendChild(slot);
    }

    // A build without the Keto view button, the Meal sources section or Today.
    slot.replaceChildren();
    [...sectionsTitled(/^meal sources\b/i), ...sectionsTitled(/^today\b/i)].forEach(section => section.remove());
    const bare = await readTour(app);
    const bareText = bare.map(slide => slide.text).join('\n');
    for (const name of NAMES) {
      assert(!bareText.includes(name), `"${name}" is not mentioned while that control is absent`);
    }

    // The same build with all three.
    slot.innerHTML = '<button type="button">Keto view</button>';
    for (const title of ['Meal sources', 'Today']) {
      const section = app.doc.createElement('section');
      section.className = 'rail-section';
      section.dataset.collapsed = 'true';
      section.innerHTML = '<button class="rail-section-toggle" type="button" aria-expanded="false">'
        + '<span class="rail-section-chevron">▸</span><span class="rail-section-title"></span></button>';
      section.querySelector('.rail-section-title').textContent = title;
      app.$('.left-rail .rail-sections').appendChild(section);
    }
    const full = await readTour(app);
    const fullText = full.map(slide => slide.text).join('\n');
    for (const name of NAMES) {
      assert(fullText.includes(name), `"${name}" is mentioned once that control is on the page`);
    }
    assert(full.some(slide => slide.tasks.some(task => task.includes('Keto view'))),
      'a step asks the user to try the Keto view');
    assertEqual(full.length, bare.length, 'the extra controls add text, not slides');

    // Either way: every slide says something and fits the window without
    // scrolling, the first says what the app is for, the last closes the tour.
    for (const slide of [...bare, ...full]) {
      assert(slide.title.trim().length > 0 && slide.body.trim().length > 0, `slide "${slide.title}" has a title and a body`);
      assert(slide.fits, `the card of slide "${slide.title}" fits the window without scrolling`);
      if (slide.tasks.length > 0) {
        assert(slide.ring, `slide "${slide.title}" frames the control its first step is about`);
      }
    }
    assert(/net carbs/i.test(full[0].body), 'the first slide names net carbs');
    assertEqual(full[full.length - 1].next, 'Got it');
    assertSame(before, capture(app), 'after reading the tour twice');
    app.assertHealthy('after reading the tour twice');
  });
}, LONG);

/* Labels the tour puts in quotes that are not text on the page: the corner
 * marker drawn inside the 3D scene, and the tour's own button. */
const NOT_PAGE_TEXT = new Set(['Best', 'Got it']);

/* The markers the table puts on meal rows. They are on the page only while
 * the table lists meals, which it does not during the walk, so they are
 * checked against the table itself. */
const ROW_MARKERS = new Set(['recipe', 'est.']);

/* The markers on the rows of the table, once it has finished listing them
 * (a long table arrives in batches). */
async function rowMarkers(app) {
  let seen = -1;
  await waitFor(() => {
    const count = app.$$('.data-table tbody tr').length;
    const settled = count > 0 && count === seen;
    seen = count;
    return settled;
  }, { interval: 300, label: 'the table to finish listing the meals' });
  return new Set(app.$$('.data-table tbody .row-flag').map(el => el.textContent.trim()));
}

test('every label the tour quotes exists in the app', async () => {
  await withApp({}, async (app) => {
    await app.settle();
    // With all three on the page the tour quotes their names as well.
    await mountMissingControls(app);
    const slides = await readTour(app);
    const page = slides.map(slide => slide.page).join(' ');
    const categories = new Set(app.fm.getIngredients().map(item => item.category));

    let checked = 0;
    const quoted = new Set();
    for (const slide of slides) {
      for (const [, label] of slide.text.matchAll(/"([^"]+)"/g)) {
        quoted.add(label);
        if (NOT_PAGE_TEXT.has(label) || ROW_MARKERS.has(label)) continue;
        checked += 1;
        assert(page.includes(label) || categories.has(label),
          `slide "${slide.title}" quotes "${label}", which is neither a label on the page nor a category`);
      }
    }
    assert(checked >= 5, `the tour quotes the app's own labels (${checked} checked)`);
    for (const name of ['Meal sources', 'Today', 'Your meals']) {
      assert(quoted.has(name), `the tour names "${name}" as the app does`);
    }

    /* A pulsing dot marks where to click. One that sits on the card, or on a
     * panel lying over the axis name it stands for, would point at the wrong
     * thing, so it is not shown there. */
    assert(slides.some(slide => slide.dots.length > 0), 'some slides point a dot at a control');
    for (const slide of slides) {
      assert(slide.dots.every(dot => !dot.onCard), `no dot of slide "${slide.title}" sits on the card`);
    }
    const axes = slides.find(slide => slide.tasks.some(task => /axis name/i.test(task)));
    assert(axes, 'one slide asks for a click on an axis name');
    assert(axes.dots.length > 0, 'at least one axis name is left uncovered and gets a dot');
    assert(axes.dots.every(dot => dot.onCanvas), 'each axis-name dot is over the map, where the name can be clicked');

    // The way back into the tour that the last slide promises.
    assert(/tour/i.test(slides[slides.length - 1].text), 'the last slide says the tour can be started again');
    assert(app.$$('.config-menu .config-menu-item').some(item => /tour|tutorial/i.test(item.textContent)),
      'the ⋯ menu has an item that starts the tour');

    /* The tour names the markers of the table's meal rows. Whatever marker
     * the table shows on a meal has to be one of those. */
    for (const marker of ROW_MARKERS) {
      assert(quoted.has(marker), `the tour explains the "${marker}" marker`);
    }
    app.set({ viewLevel: 'meal', view: 'table' });
    const markers = await rowMarkers(app);
    if (app.dataset().some(item => item.isEstimate === true || item.kind === 'exact')) {
      assert(markers.size > 0, 'the table marks the meals that are estimates or recipes');
    }
    for (const marker of markers) {
      assert(quoted.has(marker), `the table marks meal rows "${marker}", which the tour does not explain`);
    }
    app.assertHealthy('after checking the quoted labels');
  });
}, LONG);

/* The map slide, read from a tour started in the window as it is. */
async function mapSlide(app) {
  await startTour(app);
  await clickNext(app);
  await sleep(150);
  const card = tourRoot(app).querySelector('.tutorial-card');
  const slide = {
    text: squeeze(card.textContent),
    tasks: Array.from(card.querySelectorAll('.tutorial-task-label')).map(el => el.textContent),
  };
  // In the phone layout the × only tucks the tour away; "Skip tour" ends it.
  tourRoot(app).querySelector('.tutorial-skip').click();
  await tourGone(app);
  return slide;
}

test('the tour words its gestures for the pointer, and its panels for the layout', async () => {
  // A laptop window narrow enough for the phone layout, with a mouse.
  await withApp({ width: 1024, height: 768 }, async (app) => {
    await app.settle();
    assert(!app.win.matchMedia('(pointer: coarse)').matches, 'the test browser has a mouse');
    const mouse = await mapSlide(app);
    assert(/scroll to zoom/i.test(mouse.text) && !/pinch/i.test(mouse.text), `mouse words: ${mouse.text}`);
    assert(/slides up from the bottom/.test(mouse.text), 'and the panel of the phone layout');
    assert(mouse.tasks.some(task => /scroll to zoom/i.test(task)), `with the scroll task: ${mouse.tasks.join(' | ')}`);

    // The same window on a touch screen.
    const real = app.win.matchMedia.bind(app.win);
    app.win.matchMedia = (query) => (/pointer:\s*coarse/.test(query)
      ? { matches: true, media: query, addEventListener() {}, removeEventListener() {} }
      : real(query));
    const touch = await mapSlide(app);
    app.win.matchMedia = real;
    assert(/pinch to zoom/i.test(touch.text) && /Tap a dot/.test(touch.text), `touch words: ${touch.text}`);
    app.assertHealthy('after reading the map slide both ways');
  });
}, LONG);
