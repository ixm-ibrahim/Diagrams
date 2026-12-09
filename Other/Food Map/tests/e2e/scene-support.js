/* Shared helpers for the scene e2e tests: look at what three.js is really
 * drawing, and poke the canvas the way a mouse or a finger would.
 *
 * The scene's handles (renderer, camera, the dots) belong to main.js's boot
 * closure. Rather than lean on whatever its debug handle happens to expose,
 * these helpers hook the app page's own copy of three.js: every frame the
 * renderer calls scene.onBeforeRender(renderer, scene, camera), so one
 * override on Scene.prototype hands over all three. Everything else is read
 * from those objects (instance matrices, bounding sphere, sprites), which
 * makes the tests independent of what the scene modules say about themselves.
 */

import { assert } from '../lib/harness.js';
import { openApp, sleep } from '../lib/app-driver.js';

let importCount = 0;

/* Import a module inside the app page. A module script injected there shares
 * the page's import map and module map, so `three` (or a src/ module) is the
 * very instance the app runs, not a second copy loaded by the test page. */
export function importInApp(app, specifier) {
  const key = `__wSceneImport${++importCount}`;
  const script = app.doc.createElement('script');
  script.type = 'module';
  script.textContent =
    `import * as loaded from ${JSON.stringify(specifier)}; window[${JSON.stringify(key)}] = loaded;`;
  app.doc.head.appendChild(script);
  // The same allowance as for opening the app: on a busy machine the page gets
  // to a new module script no sooner than it gets through its own boot.
  return app.waitFor(() => app.win[key], { timeout: 60000, label: `"${specifier}" to load inside the app page` });
}

const MAX_RELOADS = 5;
const MAX_OPENS = 5;
// The same file going unanswered this many loads in a row is not bad luck.
const SAME_FILE_LIMIT = 3;
// How long a page that could not load is left alone before it is reloaded,
// and how much longer each further time. An unanswered request is a
// connection the server had no room to accept; the browser keeps knocking
// for about a second, and the page's other requests are still in flight.
// Reloading in the middle of that piles a second burst on top of the first
// and gets more requests dropped, the runner's own result report included.
const SETTLE_MS = 1500;
const SETTLE_STEP_MS = 1000;
// Everything, retries included, has to fit inside one test's time limit
// (120 s for this suite): a test the harness gives up on leaves its app
// frame behind to run alongside the tests that follow.
const OPEN_BUDGET_MS = 100000;
const WORTH_ANOTHER_TRY_MS = 20000;

function tellRunner(line) {
  fetch('/__log', { method: 'POST', body: line }).catch(() => {});
}

/* The requests of the app page that failed, as [{ path, status }]. A module
 * script only says that something in its graph failed; the resource timings
 * say which request it was. Status 0 with nothing transferred is a request
 * that never got an answer. */
function failedRequests(win) {
  const origin = win.location.origin;
  return win.performance.getEntriesByType('resource')
    .filter(entry => entry.name.startsWith(origin))
    .filter(entry => entry.responseStatus >= 400
      || (entry.responseStatus === 0 && entry.transferSize === 0 && entry.decodedBodySize === 0))
    .map(entry => ({ path: entry.name.slice(origin.length), status: entry.responseStatus }));
}

/* One openApp call, watched from outside.
 *
 * On a machine that is busy running many test browsers at once, a request
 * for one of the app's files now and then gets no answer at all. When that
 * file is part of the module graph the page can never boot; it says so and
 * offers a Reload button. A person would press it, and so does this, a few
 * times at most, while openApp keeps waiting on the same frame. A page
 * whose own code has started (main.js publishes __foodMapState) is left
 * alone: from then on a failure is the app's to report.
 *
 * A page that cannot load for a reason a reload will not cure (a missing
 * file, an error in a module, the same file unanswered again and again) is
 * given up on at once. The driver only looks for the app's own error
 * screen and would otherwise wait out its whole timeout on a dead page, in
 * every test of the suite; so the dead page is marked as that error screen,
 * with the reason, and the driver reports it straight away.
 *
 * Either way the error carries what the browser reported: the file that
 * failed to load, or the error thrown while the modules were linked or run.
 *
 * A boot that succeeds is not taken at its word either. The file that went
 * unanswered may be one the app can start without: a style sheet (the app
 * runs, unstyled, with a canvas of the wrong size) or a data file whose
 * loss it tolerates (fewer meals than there are). Such an app is closed and
 * reported as a lost request, for the caller to open again.
 *
 * Resolves to { app } or to { error, lostRequest, gaveUp }. */
async function openOnce(options, timeout) {
  // Only the frame this call creates is ever touched. An earlier test that
  // the harness timed out may have left its frame, and its watcher, behind.
  const before = new Set(document.querySelectorAll('iframe'));
  const stopWatchingAt = performance.now() + timeout + 5000;
  let frame = null;
  let problems = [];
  let failed = [];
  let hooked = null;
  let reloads = 0;
  let leaving = null;
  let stuckDoc = null;
  let stuckSince = 0;
  let gaveUp = false;
  const unanswered = new Map();
  const listFailed = () => failed.map(r => `${r.path} (status ${r.status})`).join(', ');
  const timer = setInterval(() => {
    if (gaveUp || performance.now() > stopWatchingAt) {
      clearInterval(timer);
      return;
    }
    if (!frame) frame = [...document.querySelectorAll('iframe')].find(f => !before.has(f)) || null;
    let win = null;
    let doc = null;
    try {
      win = frame && frame.contentWindow;
      doc = frame && frame.contentDocument;
      // The frame starts on about:blank; its real window arrives with the page.
      if (!win || !doc || win.location.href === 'about:blank') return;
    } catch {
      return; // the frame is between documents
    }
    // After a reload the old document lingers for a moment; its failure
    // message must not be taken for a second failure.
    if (doc === leaving) return;
    // Keyed on the document: the frame's window object is the same one
    // before and after a reload, but listeners do not survive it.
    if (doc !== hooked) {
      hooked = doc;
      problems = [];
      win.addEventListener('error', (ev) => {
        const el = ev.target;
        // Chatter from the browser's layout engine, not a failure.
        if (/ResizeObserver loop/i.test(ev.message || '')) return;
        problems.push(el && el.tagName
          ? `<${el.tagName.toLowerCase()}> failed to load: ${el.src || el.href}`
          : `${ev.message} (${ev.filename}:${ev.lineno})`);
      }, true);
    }
    failed = failedRequests(win);

    const overlay = doc.getElementById('boot-overlay');
    const stuck = !!overlay && overlay.classList.contains('is-stalled') && !win.__foodMapState;
    if (!stuck) return;
    if (stuckDoc !== doc) {
      stuckDoc = doc;
      stuckSince = performance.now();
    }
    if (performance.now() - stuckSince < SETTLE_MS + reloads * SETTLE_STEP_MS) return;

    let repeatOffender = null;
    for (const request of failed) {
      if (request.status !== 0) continue;
      const count = (unanswered.get(request.path) || 0) + 1;
      unanswered.set(request.path, count);
      if (count >= SAME_FILE_LIMIT) repeatOffender = request.path;
    }
    const reload = doc.getElementById('boot-reload');
    let verdict = null;
    if (failed.some(request => request.status >= 400)) {
      verdict = 'a file it needs is missing';
    } else if (!failed.length && problems.some(problem => !problem.startsWith('<'))) {
      verdict = 'a module failed with an error';
    } else if (repeatOffender) {
      verdict = `${repeatOffender} went unanswered ${SAME_FILE_LIMIT} loads in a row`;
    } else if (!reload || reloads >= MAX_RELOADS) {
      verdict = `reloading ${reloads} time(s) did not help`;
    }
    if (!verdict) {
      reloads += 1;
      tellRunner(`scene tests: the app page could not load (${listFailed() || 'no failed request seen'}); `
        + `pressing Reload (${reloads} of ${MAX_RELOADS})`);
      leaving = doc;
      reload.click();
      return;
    }
    gaveUp = true;
    const stack = doc.getElementById('boot-error-stack');
    if (stack) stack.textContent = `the page could not load: ${verdict}`;
    overlay.classList.add('has-error');
  // Short, so the listener above is in place before the first file can fail.
  }, 10);
  try {
    const app = await openApp({ ...options, timeout });
    const lost = failedRequests(app.win).filter(request => request.status === 0);
    if (lost.length === 0) return { app };
    app.close();
    return {
      lostRequest: true,
      gaveUp: false,
      error: new Error('the app booted, but without these files, whose requests went unanswered: '
        + lost.map(request => request.path).join(', ')),
    };
  } catch (err) {
    // When the request for the page itself goes unanswered the frame holds
    // the browser's own error page, which this page may not look into. The
    // driver trips over that and leaves the frame behind.
    const pageNeverArrived = !!frame && frame.isConnected && frame.contentDocument === null;
    if (frame && frame.isConnected) frame.remove();
    if (pageNeverArrived) {
      return {
        lostRequest: true,
        gaveUp,
        error: new Error(`the request for the app page itself went unanswered (${err.message})`),
      };
    }
    const lostRequest = failed.some(r => r.status === 0) && !failed.some(r => r.status >= 400);
    if (!problems.length && !failed.length && !reloads) return { error: err, lostRequest, gaveUp };
    return {
      lostRequest,
      gaveUp,
      error: new Error(`${err.message}`
        + `\n  reported by the page while loading: ${problems.join(' | ') || 'nothing'}`
        + `\n  requests that failed: ${listFailed() || 'none seen'}`
        + `\n  reloads tried: ${reloads}`),
    };
  } finally {
    clearInterval(timer);
  }
}

/* openApp that survives an unanswered request. Reload (see openOnce) covers
 * the module graph. Any other file that goes unanswered leaves an app that
 * has already started, whether it then reports a failed boot (a data file
 * it needs) or carries on without the file, so the only way forward is to
 * open it again. Anything else that stops the boot is reported at once. */
async function openAppExplained(options) {
  const deadline = performance.now() + OPEN_BUDGET_MS;
  for (let attempt = 1; ; attempt++) {
    const outcome = await openOnce(options, deadline - performance.now());
    if (outcome.app) return outcome.app;
    // Whatever comes next (another try, or the harness reporting this
    // failure to the runner) should find a server that has caught up.
    if (outcome.lostRequest) await sleep(SETTLE_MS);
    const timeLeft = deadline - performance.now();
    if (outcome.gaveUp || !outcome.lostRequest || attempt === MAX_OPENS || timeLeft < WORTH_ANOTHER_TRY_MS) {
      throw outcome.error;
    }
    tellRunner(`scene tests: ${String(outcome.error.message).split('\n')[0]}; `
      + `opening the app again (${attempt + 1} of ${MAX_OPENS})`);
  }
}

/** Open the app and return a view onto its 3D scene (see the methods below). */
export async function openScene(options = {}) {
  const app = await openAppExplained(options);
  try {
    const THREE = await importInApp(app, 'three');
    const seen = { frames: 0, renderer: null, scene: null, camera: null };
    THREE.Scene.prototype.onBeforeRender = function onBeforeRender(renderer, scene, camera) {
      seen.frames += 1;
      seen.renderer = renderer;
      seen.scene = scene;
      seen.camera = camera;
    };
    await app.waitFor(() => seen.frames > 0, { label: 'the first rendered frame' });

    const view = {
      app,
      THREE,
      get renderer() { return seen.renderer; },
      get scene() { return seen.scene; },
      /** The camera the last frame was drawn with (perspective or orthographic). */
      get camera() { return seen.camera; },
      get canvas() { return seen.renderer.domElement; },
      /** How many frames have been drawn since the scene was opened. */
      get frameCount() { return seen.frames; },

      /** Wait until `count` more frames have been drawn. */
      async frames(count = 1) {
        const goal = seen.frames + count;
        await app.waitFor(() => seen.frames >= goal,
          { interval: 20, label: `${count} more rendered frame(s)` });
      },

      /** The InstancedMesh holding one sphere per plotted item. Rebuilt on a view-level change. */
      mesh() {
        const mesh = seen.scene.getObjectByName('ingredient-points');
        assert(mesh, 'the scene has an "ingredient-points" mesh');
        return mesh;
      },

      /** Wait for the dots to stop moving (the load fade-in, a hover tween).
       *  Never settles while a dot is selected, because the selection pulses. */
      async settled() {
        let previous = null;
        await app.waitFor(async () => {
          await view.frames(1);
          const now = view.mesh().instanceMatrix.array.slice();
          const same = !!previous && previous.length === now.length
            && previous.every((value, i) => Object.is(value, now[i]));
          previous = now;
          return same;
        }, { timeout: 30000, interval: 0, label: 'the dots to stop moving' });
      },

      /** Client-pixel position of a world-space point, and how far inside the
       *  canvas it lands (`inset`, negative when it falls outside the canvas
       *  or outside the camera's depth range). */
      toClient(world) {
        const rect = view.canvas.getBoundingClientRect();
        const ndc = world.clone().project(seen.camera);
        const x = rect.left + (ndc.x + 1) / 2 * rect.width;
        const y = rect.top + (1 - ndc.y) / 2 * rect.height;
        const inDepth = Math.abs(ndc.z) <= 1;
        const inset = Math.min(x - rect.left, rect.right - x, y - rect.top, rect.bottom - y);
        return { x, y, inset: inDepth ? inset : -Infinity };
      },

      /** Every plotted item with where its sphere really is: read from the
       *  instance matrices three.js draws, projected with the live camera.
       *    drawn    — not filtered out and already faded in
       *    pickable — drawn, and far enough inside the canvas that the whole
       *               sphere can be pointed at */
      dots() {
        const mesh = view.mesh();
        const dataset = app.dataset();
        assert(mesh.count === dataset.length,
          `one sphere per plotted item (${mesh.count} spheres, ${dataset.length} items)`);
        const matrix = new THREE.Matrix4();
        const out = [];
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, matrix);
          const world = new THREE.Vector3().setFromMatrixPosition(matrix);
          const scale = matrix.getMaxScaleOnAxis();
          const client = view.toClient(world);
          out.push({
            index: i, id: dataset[i].id, name: dataset[i].name, world, scale,
            x: client.x, y: client.y, inset: client.inset,
            drawn: scale > 0,
            pickable: scale > 0 && client.inset >= 20,
          });
        }
        return out;
      },

      /** How far the pick ray through a dot's centre passes outside a bounding
       *  sphere (negative when it passes through it). Perspective camera only. */
      rayMiss(sphere, dot) {
        const origin = new THREE.Vector3().setFromMatrixPosition(seen.camera.matrixWorld);
        const ray = new THREE.Ray(origin, dot.world.clone().sub(origin).normalize());
        return Math.sqrt(ray.distanceSqToPoint(sphere.center)) - sphere.radius;
      },

      /** Dispatch one pointer event on the canvas at a client position.
       *  OrbitControls captures the first pointer of a gesture and releases
       *  the last one to lift, and the browser rejects an id it has never
       *  seen for either. Id 1 is the mouse, which always exists, so it is
       *  the default; a second finger gets another id and has to go down
       *  after, and lift before, the pointer with id 1. */
      pointer(type, x, y, { pointerType = 'mouse', buttons = 0, pointerId = 1, isPrimary = true } = {}) {
        view.canvas.dispatchEvent(new app.win.PointerEvent(type, {
          bubbles: true, cancelable: true, composed: true, view: app.win,
          clientX: x, clientY: y, pointerType, buttons, pointerId, isPrimary,
          button: type === 'pointermove' ? -1 : 0,
        }));
      },

      hover(x, y) {
        view.pointer('pointermove', x, y);
      },

      /** Press and release. `moveBy` slides the pointer sideways while it is
       *  down; with `reportMove: false` the slide shows up only in where the
       *  release lands, with no move event in between. */
      press(x, y, { pointerType = 'mouse', moveBy = 0, reportMove = true } = {}) {
        view.pointer('pointerdown', x, y, { pointerType, buttons: 1 });
        if (moveBy && reportMove) view.pointer('pointermove', x + moveBy, y, { pointerType, buttons: 1 });
        view.pointer('pointerup', x + moveBy, y, { pointerType });
      },

      close() { app.close(); },
    };
    return view;
  } catch (err) {
    app.close();
    throw err;
  }
}

/** Open the app's scene, run `body(view)`, and always close the app. */
export async function withScene(options, body) {
  const view = await openScene(options);
  try {
    return await body(view);
  } finally {
    view.close();
  }
}

/** Screen distance from a dot to the closest other drawn dot. */
export function nearestOther(dots, dot) {
  let best = Infinity;
  for (const other of dots) {
    if (other === dot || !other.drawn) continue;
    const distance = Math.hypot(other.x - dot.x, other.y - dot.y);
    if (distance < best) best = distance;
  }
  return best;
}

/* Filter out every dot drawn within `radiusPx` of `target` on screen, so a
 * click on the target can only mean the target (two dots under one pixel
 * open the disambiguation menu instead of selecting). The data is dense and
 * keeps changing; clearing the neighbourhood is steadier than hoping for a
 * lonely dot. Ingredients level only (it uses the ingredient filter).
 * Returns the target's entry from the refreshed dot list. */
export async function clearAround(view, target, radiusPx) {
  const { app } = view;
  const crowd = view.dots()
    .filter(d => d.id !== target.id && d.drawn
      && Math.hypot(d.x - target.x, d.y - target.y) < radiusPx)
    .map(d => d.id);
  if (crowd.length) {
    const excluded = (app.get('ingredientFilter') || {}).excludedIds || [];
    app.set({ ingredientFilter: { excludedIds: [...new Set([...excluded, ...crowd])] } });
    await app.waitFor(() => crowd.every(id => app.hiddenIds().has(id)),
      { label: 'the dots around the target to be filtered out' });
    await view.frames(1);
  }
  const refreshed = view.dots()[target.index];
  assert(refreshed.pickable, `"${target.name}" is still drawn after clearing its surroundings`);
  return refreshed;
}

/** The sphere three.js would cache for the dots if left to compute one lazily right now. */
export function lazyBounds(view) {
  const mesh = view.mesh();
  const probe = new view.THREE.InstancedMesh(mesh.geometry, mesh.material, mesh.count);
  probe.instanceMatrix.array.set(mesh.instanceMatrix.array);
  probe.computeBoundingSphere();
  return probe.boundingSphere;
}

/* The invariant behind picking and frustum culling: the mesh's bounding
 * sphere contains every sphere it draws. three.js tests the pick ray (and the
 * camera frustum) against it before looking at any instance. */
export function assertBoundsHoldEveryDot(view, context) {
  const mesh = view.mesh();
  const bounds = mesh.boundingSphere;
  assert(bounds && bounds.radius > 0, `${context}: the dots have a bounding sphere`);
  const radius = mesh.geometry.parameters.radius;
  let worst = null;
  for (const dot of view.dots()) {
    if (![dot.world.x, dot.world.y, dot.world.z].every(Number.isFinite)) continue;
    const overshoot = dot.world.distanceTo(bounds.center) + radius * dot.scale - bounds.radius;
    if (!worst || overshoot > worst.overshoot) worst = { dot, overshoot };
  }
  assert(worst, `${context}: there are dots to check`);
  assert(worst.overshoot <= 1e-6,
    `${context}: "${worst.dot.name}" sticks ${worst.overshoot.toFixed(3)} units out of the bounding sphere `
    + 'three.js uses for picking and culling');
}

/** Count the WebGL buffers and textures the renderer creates and deletes from
 *  now on. Returns `{ buffers, textures }`, each `{ created, deleted, live }`. */
export function trackGpuObjects(view) {
  const gl = view.renderer.getContext();
  const counter = (create, remove) => {
    const counts = { created: 0, deleted: 0, get live() { return this.created - this.deleted; } };
    const made = gl[create];
    const freed = gl[remove];
    gl[create] = function (...args) { counts.created += 1; return made.apply(this, args); };
    gl[remove] = function (...args) { counts.deleted += 1; return freed.apply(this, args); };
    return counts;
  };
  return {
    buffers: counter('createBuffer', 'deleteBuffer'),
    textures: counter('createTexture', 'deleteTexture'),
  };
}
