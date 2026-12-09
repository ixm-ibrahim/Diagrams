import { test, assert, assertEqual, assertClose } from '../lib/harness.js';
import { withScene } from './scene-support.js';

const CUBE_CENTRE = [0.5, 0.5, 0.5];

/* Directions to look at the cube from: along each axis (the snap views, and
 * their opposites) and along every diagonal (the default view is close to
 * one). Between them they put each axis name at its most sideways. */
const VIEW_DIRECTIONS = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  [1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1],
  [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1],
];

function isShown(object) {
  for (let o = object; o; o = o.parent) if (o.visible === false) return false;
  return true;
}

/* Everything drawn around the cube that must stay on the canvas: the eight
 * corners, and the full rectangle of every label sprite (axis names, tick
 * numbers, Best / Worst). A sprite is a camera-facing quad, so its corners
 * are its centre plus or minus half its size along the camera's own axes. */
function overflowOf(view) {
  const { THREE, camera } = view;
  const rect = view.canvas.getBoundingClientRect();
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  const points = [];
  for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) {
    points.push({ what: `cube corner (${x},${y},${z})`, at: new THREE.Vector3(x, y, z) });
  }
  const axes = view.scene.getObjectByName('axes');
  assert(axes, 'the scene has an "axes" group');
  let sprites = 0;
  axes.traverse((object) => {
    if (!object.isSprite || !isShown(object)) return;
    sprites += 1;
    const centre = object.getWorldPosition(new THREE.Vector3());
    for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) {
      points.push({
        what: `label at (${centre.toArray().map(v => v.toFixed(2)).join(',')})`,
        at: centre.clone().addScaledVector(right, sx * object.scale.x).addScaledVector(up, sy * object.scale.y),
      });
    }
  });
  assert(sprites >= 3, `the axes carry label sprites (found ${sprites})`);

  let worst = { what: 'nothing', px: -Infinity };
  for (const point of points) {
    const client = view.toClient(point.at);
    const px = Math.max(rect.left - client.x, client.x - rect.right, rect.top - client.y, client.y - rect.bottom);
    if (px > worst.px) worst = { what: point.what, px };
  }
  return worst;
}

/* Look at the cube from `direction`, `distance` away, the way the snap
 * buttons do: place the camera and let OrbitControls pick it up next frame. */
async function lookFrom(view, direction, distance) {
  const length = Math.hypot(...direction);
  view.camera.position.set(
    CUBE_CENTRE[0] + direction[0] / length * distance,
    CUBE_CENTRE[1] + direction[1] / length * distance,
    CUBE_CENTRE[2] + direction[2] / length * distance,
  );
  view.camera.lookAt(...CUBE_CENTRE);
  await view.frames(2);
}

// How far the snap views sit from the cube's centre; the opening view is a
// touch further out, so this is the tighter of the two.
const SNAP_DISTANCE = 3.0;

async function assertFramedFromEverySide(view, context, distances) {
  for (const from of distances) {
    for (const direction of VIEW_DIRECTIONS) {
      await lookFrom(view, direction, from);
      const overflow = overflowOf(view);
      assert(overflow.px <= 0,
        `${context}, looking from (${direction}) at ${from.toFixed(2)}: ${overflow.what} is `
        + `${overflow.px.toFixed(1)} px off the canvas`);
    }
  }
}

/* The opening view first, exactly as the app set it up, then every side
 * from the snap distance and from the opening distance. */
async function assertFramedAsOpenedAndFromEverySide(view, context) {
  const start = view.camera.position.toArray();
  const distance = Math.hypot(...start.map((v, i) => v - CUBE_CENTRE[i]));
  const first = overflowOf(view);
  assert(first.px <= 0,
    `${context}, opening view: ${first.what} is ${first.px.toFixed(1)} px off the canvas`);
  await assertFramedFromEverySide(view, context, [SNAP_DISTANCE, distance]);
}

/* Put the given nutrients on the three axes, each over its full range in
 * the plotted data. */
function putOnAxes(app, nutrients) {
  const axes = app.get('axes');
  app.set({
    axes: axes.map((axis, i) => {
      const values = app.dataset().map(item => item[nutrients[i]]).filter(Number.isFinite);
      assert(values.length > 0, `the plotted items carry "${nutrients[i]}"`);
      return { ...axis, nutrient: nutrients[i], constraint: { min: 0, max: Math.max(...values) } };
    }),
  });
}

/* On a canvas taller than wide the cube used to fill the width edge to edge
 * and the axis names at its tips fell off the sides. */
test('on an upright phone the cube and its labels fit the canvas from every side', async () => {
  await withScene({ width: 390, height: 780 }, async (view) => {
    const { app } = view;
    const rect = view.canvas.getBoundingClientRect();
    assert(rect.height > rect.width, `the canvas is upright (${rect.width} x ${rect.height})`);
    assert(view.camera.isPerspectiveCamera, 'the app opens with the perspective camera');
    assertClose(view.camera.aspect, rect.width / rect.height, 0.01, 'camera aspect follows the canvas');
    await assertFramedAsOpenedAndFromEverySide(view, 'perspective');

    app.set({ cameraMode: 'orthographic' });
    await view.frames(2);
    assert(view.camera.isOrthographicCamera, 'the orthographic camera is active');
    await assertFramedAsOpenedAndFromEverySide(view, 'orthographic');

    // The widest labels the axes can carry: the two longest nutrient names
    // (the Keto view puts "Net carbs" on an axis) and sodium's five-digit
    // tick numbers.
    putOnAxes(app, ['net_carbs', 'saturated_fat', 'sodium']);
    await view.frames(2);
    for (const cameraMode of ['orthographic', 'perspective']) {
      app.set({ cameraMode });
      await view.frames(2);
      await assertFramedFromEverySide(view, `${cameraMode}, widest labels`, [SNAP_DISTANCE]);
    }
    app.assertHealthy('after looking around');
  });
});

/* The stock numbers a landscape canvas has always been framed with: a 50°
 * vertical field of view, and an orthographic frustum 2.4 units tall. */
async function assertStockFraming(view, aspect, context) {
  const { app } = view;
  app.set({ cameraMode: 'perspective' });
  await view.frames(2);
  assertEqual(view.camera.fov, 50, `${context}: perspective field of view`);
  assertClose(view.camera.aspect, aspect, 0.01, `${context}: perspective aspect follows the canvas`);
  app.set({ cameraMode: 'orthographic' });
  await view.frames(2);
  assertClose(view.camera.top, 1.2, 1e-9, `${context}: orthographic half-height`);
  assertClose(view.camera.right, 1.2 * aspect, 0.02, `${context}: orthographic half-width follows the canvas`);
}

test('a wide canvas keeps the stock framing, and the view re-frames when the window changes shape', async () => {
  // Wide enough to stay clearly landscape with both rails open.
  await withScene({ width: 1700, height: 620 }, async (view) => {
    const { app } = view;
    const aspectOf = () => {
      const rect = view.canvas.getBoundingClientRect();
      return rect.width / rect.height;
    };
    assert(aspectOf() > 1.3, `the canvas is landscape (aspect ${aspectOf().toFixed(2)})`);
    await assertStockFraming(view, aspectOf(), 'wide window');
    assert(overflowOf(view).px <= 0, 'everything fits a wide canvas');

    // Shrink the window to an upright phone while the app is running.
    app.frame.style.width = '390px';
    app.frame.style.height = '780px';
    await app.waitFor(() => aspectOf() < 0.8, { label: 'the canvas to become upright' });
    for (const cameraMode of ['orthographic', 'perspective']) {
      app.set({ cameraMode });
      await view.frames(2);
      const overflow = overflowOf(view);
      assert(overflow.px <= 0,
        `after shrinking the window, ${cameraMode}: ${overflow.what} is ${overflow.px.toFixed(1)} px off the canvas`);
    }

    // And back: exactly the stock numbers again.
    app.frame.style.width = '1700px';
    app.frame.style.height = '620px';
    await app.waitFor(() => aspectOf() > 1.3, { label: 'the canvas to become landscape again' });
    await assertStockFraming(view, aspectOf(), 'wide window again');
    app.assertHealthy('after resizing');
  });
});
