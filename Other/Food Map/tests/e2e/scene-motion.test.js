import { test, assert, assertEqual, assertClose } from '../lib/harness.js';
import { withScene, importInApp } from './scene-support.js';

/* The frame loop draws only while something changes, so the dots and the
 * camera controls have to say truthfully whether they are still moving. A
 * module that says "at rest" too early freezes an animation half-way; one
 * that never says it keeps the GPU busy for nothing. */

const FRAME_MS = 16;
const ONE_PULSE_MS = 625; // the selection pulse runs at 1.6 Hz

/* Stand-in for the system's reduced-motion setting, which a test cannot
 * switch. Every other media query still gets the real answer. */
function fakeReducedMotion(win, reduce) {
  const listeners = new Set();
  const query = {
    matches: reduce,
    media: '(prefers-reduced-motion: reduce)',
    addEventListener: (type, fn) => { if (type === 'change') listeners.add(fn); },
    removeEventListener: (type, fn) => { if (type === 'change') listeners.delete(fn); },
  };
  const real = win.matchMedia;
  win.matchMedia = (text) => (String(text).includes('prefers-reduced-motion') ? query : real.call(win, text));
  return {
    listeners,
    set(value) {
      query.matches = value;
      for (const fn of [...listeners]) fn({ matches: value, media: query.media });
    },
    restore() { win.matchMedia = real; },
  };
}

/* Call update() frame by frame until it reports rest; the number of frames
 * it took, or Infinity when it never came to rest within `limit`. */
function framesUntilRest(handle, clock, limit = 400) {
  for (let frames = 1; frames <= limit; frames++) {
    clock.now += FRAME_MS;
    if (handle.update(clock.now) === false) return frames;
  }
  return Infinity;
}

function scaleOf(handle, index, THREE) {
  const matrix = new THREE.Matrix4();
  handle.mesh.getMatrixAt(index, matrix);
  return matrix.getMaxScaleOnAxis();
}

test('the dots report whether they are moving: fade-in, hover and the selection pulse', async () => {
  await withScene({}, async (view) => {
    const { app, THREE } = view;
    const { buildPoints } = await importInApp(app, './src/scene/points.js');
    const items = app.dataset().slice(0, 20);
    assert(items.length === 20, 'the app has items to plot');
    const motion = fakeReducedMotion(app.win, false);
    const handle = buildPoints(new THREE.Scene(), items, app.get('axes'), null);
    try {
      const clock = { now: app.win.performance.now() };
      assertEqual(handle.update(clock.now + 50), true, 'the cloud is fading in');
      // The reveal is spread over two seconds, plus the last dot's own fade.
      clock.now += 5000;
      assertEqual(handle.update(clock.now), true, 'the frame that finishes the fade-in is still a change');
      assertEqual(framesUntilRest(handle, clock), 1, 'once faded in, the cloud is at rest');

      handle.setHover(0);
      const hoverFrames = framesUntilRest(handle, clock);
      assert(hoverFrames > 3 && hoverFrames < Infinity,
        `a hovered dot grows over several frames and then stops (${hoverFrames} frames)`);

      handle.setSelectedId(items[1].id);
      assertEqual(framesUntilRest(handle, clock, 120), Infinity,
        'a selected dot pulses, so the cloud never comes to rest while it is selected');

      handle.setSelectedId(null);
      assert(framesUntilRest(handle, clock) < Infinity, 'clearing the selection lets the cloud rest again');
    } finally {
      handle.dispose();
      motion.restore();
    }
    app.assertHealthy('after building a cloud of its own');
  });
});

test('under reduced motion the selected dot stands still, and the setting is followed live', async () => {
  await withScene({}, async (view) => {
    const { app, THREE } = view;
    const { buildPoints } = await importInApp(app, './src/scene/points.js');
    const items = app.dataset().slice(0, 20);
    const motion = fakeReducedMotion(app.win, true);
    const scene = new THREE.Scene();
    const handle = buildPoints(scene, items, app.get('axes'), null);
    try {
      const clock = { now: app.win.performance.now() };
      assert(handle.isInstanceVisible(0) && handle.isInstanceVisible(19),
        'the dots are drawn at once, without growing in');
      assertEqual(handle.update(clock.now), false, 'and the cloud is at rest from the start');
      handle.replayFadeIn();
      assertEqual(handle.update(clock.now), false, 'coming back from the table does not replay the fade-in');

      handle.setSelectedId(items[1].id);
      assert(framesUntilRest(handle, clock) < Infinity, 'a selected dot grows to its size and comes to rest');
      const glow = scene.getObjectByName('selection-glow');
      const overlay = scene.getObjectByName('selection-overlay');
      assert(glow.visible && overlay.visible, 'the selection keeps its halo');
      const samples = [];
      for (let t = 0; t <= ONE_PULSE_MS; t += 100) {
        clock.now += 100;
        assertEqual(handle.update(clock.now), false, `still at rest ${t + 100} ms later`);
        samples.push({ scale: scaleOf(handle, 1, THREE), halo: glow.scale.x, opacity: glow.material.opacity,
          tint: overlay.material.color.getHex() });
      }
      for (const sample of samples) assertEqual(sample, samples[0], 'the selected dot and its halo do not change');
      assertClose(samples[0].scale, 1.4, 0.01, 'the selected dot is held at the pulse\'s middle size');

      // The setting is switched off while the app is open: the pulse comes back.
      motion.set(false);
      const scales = new Set();
      for (let i = 0; i < 10; i++) {
        clock.now += 60;
        assertEqual(handle.update(clock.now), true, 'with motion allowed, the selection pulses');
        scales.add(scaleOf(handle, 1, THREE).toFixed(3));
      }
      assert(scales.size > 3, `the selected dot changes size (${[...scales].join(', ')})`);

      motion.set(true);
      assert(framesUntilRest(handle, clock) < Infinity, 'switched back on, the dot settles again');
    } finally {
      handle.dispose();
      motion.restore();
    }
    assertEqual(motion.listeners.size, 0, 'a disposed cloud stops listening for the setting');
    app.assertHealthy('after the reduced-motion checks');
  });
});

test('the camera controls report a camera move they can see', async () => {
  await withScene({}, async (view) => {
    const { app, THREE } = view;
    const { attachControls } = await importInApp(app, './src/scene/controls.js');
    const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 100);
    camera.position.set(2.4, 1.9, 2.4);
    const controls = attachControls(camera, app.doc.createElement('div'));
    try {
      assertEqual(controls.update(), false, 'a camera nobody moves is at rest');
      camera.position.set(3, 1, 2);
      assertEqual(controls.update(), true, 'a moved camera is reported once');
      assertEqual(controls.update(), false, 'and then at rest');
    } finally {
      controls.dispose();
    }
  });
});
