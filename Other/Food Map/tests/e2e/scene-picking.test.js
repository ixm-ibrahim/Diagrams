import { test, assert, assertEqual } from '../lib/harness.js';
import {
  withScene, nearestOther, clearAround, lazyBounds, assertBoundsHoldEveryDot,
} from './scene-support.js';

/* Put `nutrient` on an axis with low values at the far end, sized to the
 * live data. Built by hand rather than from state.nutrientPrefs so the test
 * does not depend on how the axis picker stores its per-nutrient settings. */
function swapAxis(app, axisIndex, nutrient) {
  const values = app.dataset().map(item => item[nutrient]).filter(Number.isFinite);
  assert(values.length > 0, `the plotted items carry "${nutrient}"`);
  const axes = app.get('axes');
  app.set({
    axes: axes.map((axis, i) => (i === axisIndex
      ? { nutrient, direction: 'min', orientation: 'descending',
          constraint: { min: 0, max: Math.max(...values) } }
      : axis)),
  });
}

/* The drawn dot whose pick ray passes furthest outside `bounds`: the dot a
 * bounding sphere left over from an earlier layout is most certain to lose. */
function leastCovered(view, bounds, { minGap = 0 } = {}) {
  const dots = view.dots();
  let best = null;
  for (const dot of dots) {
    if (!dot.pickable) continue;
    if (minGap && nearestOther(dots, dot) < minGap) continue;
    const miss = view.rayMiss(bounds, dot);
    if (!best || miss > best.miss) best = { dot, miss };
  }
  assert(best, 'at least one dot is drawn on screen');
  return best;
}

function assertHoverAndClick(view, dot, context) {
  const { app } = view;
  view.hover(dot.x, dot.y);
  assertEqual(app.get('hoveredIngredientId'), dot.id, `${context}: hovering "${dot.name}"`);
  const tooltip = app.$('.ingredient-tooltip');
  assert(tooltip && !tooltip.hidden && tooltip.textContent.includes(dot.name),
    `${context}: the tooltip names "${dot.name}"`);
  view.press(dot.x, dot.y);
  assertEqual(app.get('selectedIngredientId'), dot.id, `${context}: clicking "${dot.name}"`);
}

/* Regression: three.js caches an InstancedMesh's bounding sphere on first
 * use and rejects any pick ray that misses it. The dots moved on every axis
 * change but the sphere did not, so everything that left the first layout's
 * sphere went dead to hover and click. */
test('dots stay hoverable and clickable after an axis is swapped', async () => {
  await withScene({}, async (view) => {
    const { app } = view;
    // Axis-name labels take pointer priority over a dot underneath them.
    app.set({ axisLabelsVisible: false });
    await view.settled();
    const bootBounds = lazyBounds(view);

    swapAxis(app, 2, 'fat');
    await view.frames(2);

    const { dot, miss } = leastCovered(view, bootBounds);
    assert(miss > 0.05,
      'putting fat on the Z axis should carry some dot clear of the boot-time bounds '
      + `(best is "${dot.name}", ${miss.toFixed(3)} units); without one this test proves nothing`);
    const target = await clearAround(view, dot, 30);
    assertHoverAndClick(view, target, 'fat on the Z axis');
    app.assertHealthy('after picking on the new axis');
  });
});

test('the dot bounds follow a unit switch, a zoomed axis and a rebuilt dataset', async () => {
  await withScene({}, async (view) => {
    const { app } = view;
    app.set({ axisLabelsVisible: false });
    await view.settled();
    assertBoundsHoldEveryDot(view, 'at boot');

    // Per serving: every dot moves, and the axes switch to their per-serving windows.
    let before = lazyBounds(view);
    app.set({ nutrientUnit: 'serving' });
    await view.frames(2);
    assertBoundsHoldEveryDot(view, 'per serving');
    let target = await clearAround(view, leastCovered(view, before).dot, 30);
    assertHoverAndClick(view, target, 'per serving');

    app.set({ nutrientUnit: '100g', selectedIngredientId: null, ingredientFilter: { excludedIds: [] } });
    await app.waitFor(() => app.hiddenIds().size === 0, { label: 'the filter to clear' });
    await view.settled();

    // Zoom the Y axis to the lowest fifth of its window: most dots now sit
    // far outside the unit cube, well beyond where they were at boot.
    before = lazyBounds(view);
    const axes = app.get('axes');
    const y = axes[1].constraint;
    app.set({
      axes: axes.map((axis, i) => (i === 1
        ? { ...axis, constraint: { min: y.min, max: y.min + (y.max - y.min) / 5 } }
        : axis)),
    });
    await view.frames(2);
    assertBoundsHoldEveryDot(view, 'with the Y axis zoomed in');
    const zoomed = leastCovered(view, before);
    assert(zoomed.miss > 0.05,
      `zooming an axis should push some dot clear of the previous bounds (best ${zoomed.miss.toFixed(3)})`);
    target = await clearAround(view, zoomed.dot, 30);
    assertHoverAndClick(view, target, 'Y axis zoomed in');

    // The Size axis draws dots at up to twice their size, and the dot just
    // selected pulses on top of that: the largest a dot ever gets.
    const calories = app.dataset().map(item => item.calories).filter(Number.isFinite);
    app.set({ sizeAxis: { enabled: true, nutrient: 'calories', constraint: { min: 0, max: Math.max(...calories) } } });
    for (let i = 0; i < 6; i++) {
      await view.frames(4);
      assertBoundsHoldEveryDot(view, 'with the Size axis on and a dot selected');
    }
    assert(view.dots().some(d => d.scale > 1.5), 'the Size axis has grown some dots');

    // Categories level builds a new mesh; it needs bounds of its own, and
    // they have to follow that mesh's axis changes too.
    app.set({
      selectedIngredientId: null, ingredientFilter: { excludedIds: [] }, viewLevel: 'category',
      sizeAxis: { enabled: false, nutrient: null, constraint: null },
    });
    await view.frames(2);
    assert(app.dataset().length > 0 && app.dataset().length === view.mesh().count,
      'the categories are plotted');
    assertBoundsHoldEveryDot(view, 'categories level');
    before = lazyBounds(view);
    swapAxis(app, 2, 'fat');
    await view.frames(2);
    assertBoundsHoldEveryDot(view, 'categories level with fat on the Z axis');
    // No ingredient filter to thin the crowd here; categories are few enough
    // that one with clear space around it always exists.
    const category = leastCovered(view, before, { minGap: 12 });
    assertHoverAndClick(view, category.dot, 'categories level');

    // Meals level: the largest cloud, rebuilt again. Its dots overlap too
    // much to single one out for a click, so the check is that the dot the
    // old bounds cover least still answers to the pointer at all.
    app.set({ selectedIngredientId: null, viewLevel: 'meal' });
    await view.frames(2);
    assert(app.dataset().length > 0 && app.dataset().length === view.mesh().count, 'the meals are plotted');
    assertBoundsHoldEveryDot(view, 'meals level');
    before = lazyBounds(view);
    swapAxis(app, 0, 'sodium');
    await view.frames(2);
    assertBoundsHoldEveryDot(view, 'meals level with sodium on the X axis');
    const meal = leastCovered(view, before).dot;
    assertEqual(app.get('hoveredIngredientId'), null, 'switching level drops the hover');
    view.hover(meal.x, meal.y);
    assert(app.get('hoveredIngredientId') !== null,
      `meals level: a dot is hovered where "${meal.name}" is drawn`);
    app.assertHealthy('after the rebuild');
  });
});

/* A free spot beside a dot: `offset` px from its centre, with every other
 * drawn dot at least `clearance` px away from that spot. */
function tapSpotBeside(dots, dot, rect, offset, clearance) {
  for (let step = 0; step < 8; step++) {
    const angle = step * Math.PI / 4;
    const x = dot.x + offset * Math.cos(angle);
    const y = dot.y + offset * Math.sin(angle);
    if (x < rect.left + 4 || x > rect.right - 4 || y < rect.top + 4 || y > rect.bottom - 4) continue;
    const free = dots.every(other => other === dot || !other.drawn
      || Math.hypot(other.x - x, other.y - y) >= clearance);
    if (free) return { x, y };
  }
  return null;
}

/* Keep a spread-out handful of dots and filter out the rest, so that taps
 * near one dot cannot be claimed by another. */
async function thinOut(view, gapPx) {
  const { app } = view;
  const kept = [];
  const dots = view.dots();
  for (const dot of dots) {
    if (!dot.drawn || dot.inset < gapPx) continue;
    if (kept.every(k => Math.hypot(k.x - dot.x, k.y - dot.y) >= gapPx)) kept.push(dot);
  }
  const rect = view.canvas.getBoundingClientRect();
  assert(kept.length >= 3,
    `at least a few dots can be kept ${gapPx} px apart (got ${kept.length}; `
    + `${dots.filter(d => d.drawn).length} of ${dots.length} dots are drawn on a `
    + `${Math.round(rect.width)} x ${Math.round(rect.height)} px canvas)`);
  const keep = new Set(kept.map(d => d.id));
  const excludedIds = app.dataset().map(item => item.id).filter(id => !keep.has(id));
  app.set({ ingredientFilter: { excludedIds } });
  await app.waitFor(() => app.hiddenIds().size === excludedIds.length,
    { label: 'all but the kept dots to be filtered out' });
  await view.frames(1);
  return kept.map(d => d.id);
}

test('a tap beside a dot selects it, a click there does not, and hidden dots cannot be tapped', async () => {
  await withScene({}, async (view) => {
    const { app } = view;
    app.set({ axisLabelsVisible: false });
    await view.settled();
    const keptIds = await thinOut(view, 70);
    const rect = view.canvas.getBoundingClientRect();

    // 16 px is outside the dot's silhouette (about 5 px radius, 11 px at the
    // peak of a selection pulse) and inside a fingertip's reach.
    const locate = () => {
      const dots = view.dots();
      const dot = dots.find(d => d.id === keptIds[0]);
      const spot = tapSpotBeside(dots, dot, rect, 16, 40);
      assert(dot.pickable && spot, `"${dot.name}" is drawn with free space beside it`);
      return { dot, spot };
    };
    const { dot, spot } = locate();

    view.press(spot.x, spot.y);
    assertEqual(app.get('selectedIngredientId'), null, 'a mouse click beside a dot selects nothing');

    view.press(spot.x, spot.y, { pointerType: 'touch' });
    assertEqual(app.get('selectedIngredientId'), dot.id, 'a finger tap beside a dot selects it');

    // Empty canvas, far from every dot: a tap there clears the selection.
    const drawn = view.dots().filter(d => d.drawn);
    let empty = null;
    for (let gx = 1; gx < 12 && !empty; gx++) {
      for (let gy = 1; gy < 12 && !empty; gy++) {
        const x = rect.left + rect.width * gx / 12;
        const y = rect.top + rect.height * gy / 12;
        if (drawn.every(d => Math.hypot(d.x - x, d.y - y) > 45)) empty = { x, y };
      }
    }
    assert(empty, 'the canvas has an empty patch far from every dot');
    view.press(empty.x, empty.y, { pointerType: 'touch' });
    assertEqual(app.get('selectedIngredientId'), null, 'a tap on empty canvas clears the selection');

    view.press(spot.x, spot.y, { pointerType: 'pen' });
    assertEqual(app.get('selectedIngredientId'), dot.id, 'a pen tap beside a dot selects it');

    // A dot the filters have removed is not there to be tapped.
    app.set({
      selectedIngredientId: null,
      ingredientFilter: { excludedIds: [...app.get('ingredientFilter').excludedIds, dot.id] },
    });
    await app.waitFor(() => app.hiddenIds().has(dot.id), { label: 'the dot to be filtered out' });
    await view.frames(1);
    view.press(spot.x, spot.y, { pointerType: 'touch' });
    assertEqual(app.get('selectedIngredientId'), null, 'a tap beside a filtered-out dot selects nothing');
    app.assertHealthy('after tapping');
  });
});

test('a finger may slide a few pixels during a tap; a mouse may not', async () => {
  await withScene({}, async (view) => {
    const { app } = view;
    app.set({ axisLabelsVisible: false });
    await view.settled();
    const keptIds = await thinOut(view, 70);
    // Each press below turns the camera a little (OrbitControls rotates on
    // every move while a button is down), so the dot is located afresh,
    // from the frame on screen, before each one.
    const locate = async () => {
      await view.frames(1);
      const dot = view.dots().find(d => d.id === keptIds[0]);
      assert(dot.pickable, `"${dot.name}" is drawn`);
      return dot;
    };

    let dot = await locate();
    view.press(dot.x, dot.y, { pointerType: 'touch', moveBy: 7 });
    assertEqual(app.get('selectedIngredientId'), dot.id, 'a tap that slid 7 px still selects the dot');

    app.set({ selectedIngredientId: null });
    dot = await locate();
    view.press(dot.x, dot.y, { pointerType: 'touch', moveBy: 14 });
    assertEqual(app.get('selectedIngredientId'), null, 'a touch that slid 14 px is a drag, not a tap');

    dot = await locate();
    view.press(dot.x, dot.y, { pointerType: 'mouse', moveBy: 7 });
    assertEqual(app.get('selectedIngredientId'), null, 'a mouse press that moved 7 px is a drag, not a click');

    dot = await locate();
    view.press(dot.x, dot.y, { pointerType: 'mouse', moveBy: 2 });
    assertEqual(app.get('selectedIngredientId'), dot.id, 'a mouse press that moved 2 px is still a click');

    // A browser may deliver the last stretch of movement with the release
    // itself. These presses start beside the dot and end exactly on it,
    // with no move event in between; the camera does not turn.
    app.set({ selectedIngredientId: null });
    dot = await locate();
    view.press(dot.x - 14, dot.y, { pointerType: 'touch', moveBy: 14, reportMove: false });
    assertEqual(app.get('selectedIngredientId'), null, 'a touch released 14 px from where it landed is a drag');
    view.press(dot.x - 7, dot.y, { pointerType: 'mouse', moveBy: 7, reportMove: false });
    assertEqual(app.get('selectedIngredientId'), null, 'a mouse released 7 px from where it went down is a drag');
    view.press(dot.x - 2, dot.y, { pointerType: 'mouse', moveBy: 2, reportMove: false });
    assertEqual(app.get('selectedIngredientId'), dot.id, 'a mouse released 2 px away is still a click');
    app.assertHealthy('after dragging');
  });
});

/* With a tap reaching 22 px, the end of a pinch would nearly always land
 * within reach of some dot. Two fingers down is the camera's gesture. */
test('two fingers are a pinch, not a tap, and only a press that began on the map can select', async () => {
  await withScene({}, async (view) => {
    const { app } = view;
    app.set({ axisLabelsVisible: false });
    await view.settled();
    const keptIds = await thinOut(view, 70);
    const dots = view.dots();
    const dot = dots.find(d => d.id === keptIds[0]);
    const other = dots.find(d => d.id === keptIds[1]);
    assert(dot.pickable && other.pickable, `"${dot.name}" and "${other.name}" are drawn`);
    const selected = () => app.get('selectedIngredientId');
    const finger = { pointerType: 'touch' };
    const secondFinger = { pointerType: 'touch', pointerId: 2, isPrimary: false };

    // Each finger rests on a dot and neither moves: taken one at a time,
    // both would be taps.
    view.pointer('pointerdown', dot.x, dot.y, { ...finger, buttons: 1 });
    view.pointer('pointerdown', other.x, other.y, { ...secondFinger, buttons: 1 });
    view.pointer('pointerup', other.x, other.y, secondFinger);
    view.pointer('pointerup', dot.x, dot.y, finger);
    assertEqual(selected(), null, 'lifting two fingers selects nothing');

    view.press(dot.x, dot.y, finger);
    assertEqual(selected(), dot.id, 'the next single tap selects as usual');

    // A release with no press before it: something dragged from a panel and
    // let go over the map. It neither selects nor clears the selection.
    view.pointer('pointerup', other.x, other.y);
    assertEqual(selected(), dot.id, 'a release that did not begin on the map changes nothing');
    app.set({ selectedIngredientId: null });
    view.pointer('pointerup', other.x, other.y);
    assertEqual(selected(), null, 'and selects nothing');

    // A finger whose release never arrives must not leave every later tap
    // looking like the second finger of a pinch.
    view.pointer('pointerdown', dot.x, dot.y, { ...finger, buttons: 1 });
    view.pointer('pointerdown', other.x, other.y, { ...secondFinger, buttons: 1 });
    view.pointer('pointerup', dot.x, dot.y, finger);
    assertEqual(selected(), null, 'still a pinch while the second finger is down');
    view.press(dot.x, dot.y, finger);
    assertEqual(selected(), dot.id, 'taps work again after a release went missing');
    app.assertHealthy('after pinching');
  });
});
