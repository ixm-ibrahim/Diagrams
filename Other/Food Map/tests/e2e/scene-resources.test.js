import { test, assert, assertEqual, assertClose } from '../lib/harness.js';
import { withScene, importInApp, trackGpuObjects } from './scene-support.js';
import { openApp, sleep } from '../lib/app-driver.js';
import { normalizeDataset } from '../../src/core/normalize.js';

/* Two real ingredients, weighted unevenly so a centroid is distinguishable
 * from a plain midpoint. */
function gramMeal(app, id) {
  const [first, second] = app.fm.getIngredients();
  assert(first && second, 'the app has ingredients to build a meal from');
  return {
    id,
    name: 'Ring test meal',
    ingredients: [
      { ingredientId: first.id, grams: 150 },
      { ingredientId: second.id, grams: 50 },
    ],
  };
}

function nudgeAxis(app, axisIndex, by) {
  const axes = app.get('axes');
  app.set({
    axes: axes.map((axis, i) => (i === axisIndex
      ? { ...axis, constraint: { min: axis.constraint.min, max: axis.constraint.max + by } }
      : axis)),
  });
}

const liveNow = gpu => ({ buffers: gpu.buffers.live, textures: gpu.textures.live });
const liveText = rounds => rounds.map(r => `${r.buffers} buffers / ${r.textures} textures`).join(', ');

/* Every view-level switch throws the dots away and builds new ones. The
 * per-dot matrix and colour buffers belong to the mesh rather than to its
 * geometry, and three.js frees them only when the mesh itself is disposed. */
test('rebuilding the dots gives their GPU buffers and textures back', async () => {
  await withScene({}, async (view) => {
    const { app } = view;
    await view.settled();
    const gpu = trackGpuObjects(view);
    const liveAfterRound = [];
    for (let round = 0; round < 3; round++) {
      for (const viewLevel of ['category', 'individual']) {
        app.set({ viewLevel });
        await view.frames(2);
        // A pulsing dot brings in the glow and its texture; they are built
        // with the dots and have to go with them. The search preview pulses
        // a dot without opening the detail panel.
        app.set({ previewIngredientId: app.dataset()[0].id });
        await view.frames(2);
        assert(view.scene.getObjectByName('preview-glow').visible, 'the previewed dot glows');
      }
      liveAfterRound.push(liveNow(gpu));
    }
    app.set({ previewIngredientId: null });
    assert(gpu.buffers.created > 0 && gpu.buffers.deleted > 0,
      `rebuilds create and delete buffers (created ${gpu.buffers.created}, deleted ${gpu.buffers.deleted})`);
    assert(gpu.textures.created > 0 && gpu.textures.deleted > 0,
      `rebuilds create and delete textures (created ${gpu.textures.created}, deleted ${gpu.textures.deleted})`);
    assertEqual(liveAfterRound[2], liveAfterRound[0],
      `live WebGL objects after each round trip: ${liveText(liveAfterRound)}`);
    app.assertHealthy('after rebuilding');
  });
});

/* A user meal's connector lines are redrawn whenever the axes move, and the
 * axes themselves (lines, tick numbers, names) are rebuilt. */
test('moving an axis does not pile up GPU buffers or textures', async () => {
  await withScene({}, async (view) => {
    const { app } = view;
    await view.settled();
    const meal = gramMeal(app, 'w-scene-ring');
    app.set({ userMeals: [meal] });
    await view.frames(2);
    assert(view.scene.getObjectByName(`meal-ring-${meal.id}`), 'the meal has a ring in the scene');
    assert(view.scene.getObjectByName(`meal-lines-${meal.id}`), 'the meal has connector lines');

    // One warm-up change so everything the axes need exists before counting.
    nudgeAxis(app, 0, 1);
    await view.frames(2);
    const gpu = trackGpuObjects(view);
    const live = [];
    for (let i = 0; i < 4; i++) {
      nudgeAxis(app, 0, 1);
      await view.frames(2);
      live.push(liveNow(gpu));
    }
    assert(gpu.textures.created > 0, 'each axis change draws new labels');
    assertEqual(live[3], live[0], `live WebGL objects after each axis change: ${liveText(live)}`);
    app.assertHealthy('after moving the axes');
  });
});

/* three.js draws every sprite in the page with one quad it keeps for all of
 * them. Rebuilding the axes must release what the old axes owned and leave
 * that quad alone, or the renderer rebuilds it on every axis change. */
test('rebuilding the axes releases their own geometry but not the quad all sprites share', async () => {
  await withScene({}, async (view) => {
    const { app } = view;
    await view.settled();
    const axes = view.scene.getObjectByName('axes');
    assert(axes, 'the scene has an "axes" group');
    let label = null;
    axes.traverse((object) => { if (!label && object.isSprite) label = object; });
    const cube = axes.getObjectByName('unit-cube');
    assert(label && cube, 'the axes have a label sprite and the cube outline');

    const released = { quad: 0, cube: 0, labelTexture: 0 };
    label.geometry.addEventListener('dispose', () => { released.quad += 1; });
    cube.geometry.addEventListener('dispose', () => { released.cube += 1; });
    label.material.map.addEventListener('dispose', () => { released.labelTexture += 1; });

    nudgeAxis(app, 0, 1);
    await view.frames(2);
    assert(view.scene.getObjectByName('axes') !== axes, 'the axes were rebuilt');
    assert(!axes.parent, 'the old axes left the scene');
    assertEqual(released, { quad: 0, cube: 1, labelTexture: 1 }, 'what the rebuild released');
    app.assertHealthy('after rebuilding the axes');
  });
});

/* A Remix saved in Categories mode is a user meal with categories and no
 * ingredient list. The ring code used to iterate `meal.ingredients` blindly. */
test('user meals without an ingredient list get no ring and break nothing', async () => {
  await withScene({}, async (view) => {
    const { app, THREE } = view;
    const { buildMeals } = await importInApp(app, './src/scene/meals.js');
    const ingredients = app.fm.getIngredients();
    const axes = app.get('axes');
    const meal = gramMeal(app, 'w-scene-grams');
    const oddMeals = [
      { id: 'w-scene-categories', name: 'Category remix', ingredient_categories: ['Poultry'] },
      { id: 'w-scene-null-list', name: 'Null list', ingredients: null },
      { id: 'w-scene-bad-grams', name: 'Bad grams',
        ingredients: [{ ingredientId: ingredients[0].id, grams: 'lots' }, null] },
      null,
    ];

    // The module on its own, in a scene of its own.
    const handle = buildMeals(new THREE.Scene(), ingredients, axes, null);
    handle.update([...oddMeals, meal]);
    assertEqual(handle.group.children.map(child => child.name).sort(),
      [`meal-lines-${meal.id}`, `meal-ring-${meal.id}`],
      'only the meal with gram quantities is drawn');

    const { positions } = normalizeDataset(ingredients, axes);
    const at = id => positions.find(p => p.id === id);
    const [a, b] = meal.ingredients.map(entry => ({ grams: entry.grams, ...at(entry.ingredientId) }));
    const total = a.grams + b.grams;
    const ring = handle.group.children.find(child => child.name === `meal-ring-${meal.id}`);
    for (const axis of ['x', 'y', 'z']) {
      assertClose(ring.position[axis], (a.grams * a[axis] + b.grams * b[axis]) / total, 1e-6,
        `ring ${axis} is the gram-weighted centre of its ingredients`);
    }
    handle.update(undefined);
    assertEqual(handle.group.children.length, 0, 'a missing meal list clears the rings');
    handle.dispose();

    // With no ingredients at all there is nowhere to put a ring.
    const bare = buildMeals(new THREE.Scene(), [], axes, null);
    bare.update([meal]);
    bare.setAxes(axes);
    bare.setNutrientUnit('serving');
    bare.update([meal]);
    assertEqual(bare.group.children.length, 0, 'no ingredients, no rings');
    bare.dispose();

    // And inside the running app: the scene's own reaction to such a meal.
    app.set({ userMeals: [oddMeals[0], meal] });
    await view.frames(2);
    assert(view.scene.getObjectByName(`meal-ring-${meal.id}`), 'the gram meal still gets its ring');
    assert(!view.scene.getObjectByName('meal-ring-w-scene-categories'), 'the category meal gets none');
    app.assertHealthy('after adding a category-shaped meal');
  });
});

/* A level can end up with nothing to plot (every meal source switched off).
 * The dots have to cope with that rather than take the scene down. */
test('an empty dataset builds an empty cloud that draws, picks and disposes without error', async () => {
  await withScene({}, async (view) => {
    const { app, THREE } = view;
    await view.settled();
    const { buildPoints } = await importInApp(app, './src/scene/points.js');
    const axes = app.get('axes');

    // Into the live scene, so the app's own renderer draws it.
    const handle = buildPoints(view.scene, [], axes, null);
    try {
      assertEqual(handle.mesh.count, 0, 'no instances');
      handle.setColorScheme('food_group');
      handle.setScoreMap(new Map([['nothing', 0.5]]));
      handle.setHiddenSet(new Set(['nothing']));
      handle.setSelectedId('nothing');
      handle.setPreviewId('nothing');
      handle.setSizeAxis({ enabled: true, nutrient: 'calories', constraint: { min: 0, max: 100 } });
      handle.setAxes(axes);
      handle.setNutrientUnit('serving');
      handle.setHover(0);
      handle.update(app.win.performance.now());
      handle.replayFadeIn();
      handle.update(app.win.performance.now());
      await view.frames(3);

      assertEqual(handle.getInstancePosition(0), null, 'no position for a dot that does not exist');
      assertEqual(handle.isInstanceVisible(0), false);
      assertEqual(handle.getIndexById('nothing'), -1);
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(0, 0), view.camera);
      assertEqual(raycaster.intersectObject(handle.mesh, false).length, 0, 'a pick ray finds nothing');
    } finally {
      handle.dispose();
    }
    assert(!handle.mesh.parent, 'the empty cloud left the scene');
    await view.frames(2);
    app.assertHealthy('after an empty cloud came and went');
  });
});

/* The table view takes the canvas out of the layout. Drawing frames into it
 * would run every sphere through the GPU for nobody. */
test('nothing is drawn while the table view covers the 3D view, and drawing resumes after', async () => {
  await withScene({}, async (view) => {
    const { app } = view;
    await view.settled();
    const appFrames = async (count) => {
      for (let i = 0; i < count; i++) {
        await new Promise(resolve => app.win.requestAnimationFrame(resolve));
      }
    };

    /* The frame loop draws when something changes (and now and then while
     * nothing does), so the camera is nudged on every frame to give it a
     * reason to draw, and the hidden stretch outlasts the occasional redraw. */
    const nudgeCamera = () => { view.camera.position.x += 0.002; };
    const framesWithNudges = async (count) => {
      for (let i = 0; i < count; i++) {
        nudgeCamera();
        await appFrames(1);
      }
    };

    const drawnBefore = view.frameCount;
    await framesWithNudges(5);
    assert(view.frameCount > drawnBefore, 'the 3D view draws while it is on screen');

    app.set({ view: 'table' });
    assertEqual(view.canvas.clientWidth, 0, 'the table view takes the canvas out of the layout');
    await appFrames(2);
    const drawnHidden = view.frameCount;
    const hiddenSince = app.win.performance.now();
    await framesWithNudges(10);
    while (app.win.performance.now() - hiddenSince < 1200) await framesWithNudges(1);
    assertEqual(view.frameCount, drawnHidden, 'frames drawn while the canvas is hidden');

    app.set({ view: '3d' });
    await view.frames(3);
    // Coming back replays the fade-in; once it ends every dot is on screen.
    await view.settled();
    assert(view.canvas.clientWidth > 0, 'the canvas is back');
    const dots = view.dots();
    assert(dots.length > 0 && dots.every(dot => dot.drawn), 'every dot is drawn again');
    app.assertHealthy('after returning from the table');
  });
});

/* Holding Pan or Zoom on an axis changes the axes on every pointer move, and
 * each change rebuilds them. three.js deletes a shader program when the last
 * material using it is disposed and compiles it again when it is next needed,
 * which made every frame of such a drag a stutter. */
test('moving an axis compiles no shader programs', async () => {
  await withScene({}, async (view) => {
    const { app } = view;
    await view.settled();
    // Nothing selected: a selection's halo would keep the sprite program alive
    // and hide half of the problem.
    app.set({ selectedIngredientId: null });
    nudgeAxis(app, 0, 1);
    await view.frames(2);
    const gl = view.renderer.getContext();
    const counts = { created: 0, deleted: 0 };
    const create = gl.createProgram;
    const remove = gl.deleteProgram;
    gl.createProgram = function (...args) { counts.created += 1; return create.apply(this, args); };
    gl.deleteProgram = function (...args) { counts.deleted += 1; return remove.apply(this, args); };
    try {
      for (let i = 0; i < 4; i++) {
        nudgeAxis(app, i % 3, 1);
        await view.frames(2);
      }
    } finally {
      gl.createProgram = create;
      gl.deleteProgram = remove;
    }
    assertEqual(counts, { created: 0, deleted: 0 }, 'shader programs created and deleted over four axis changes');
    app.assertHealthy('after moving the axes');
  });
});

/* A browser that gives no WebGL context cannot show the 3D view, and nothing
 * the app stores is to blame. The scene has to say so in a way the start-up
 * code can tell apart from a real failure. */
test('without WebGL the scene fails with an error of its own', async () => {
  await withScene({}, async (view) => {
    const { app } = view;
    const setup = await importInApp(app, './src/scene/setup.js');
    const canvasProto = app.win.HTMLCanvasElement.prototype;
    const getContext = canvasProto.getContext;
    canvasProto.getContext = function (type, ...rest) {
      return /webgl/i.test(String(type)) ? null : getContext.call(this, type, ...rest);
    };
    const container = app.doc.createElement('div');
    container.style.cssText = 'position:absolute;width:200px;height:200px;';
    app.doc.body.appendChild(container);
    let thrown = null;
    try {
      setup.createScene(container);
    } catch (err) {
      thrown = err;
    } finally {
      canvasProto.getContext = getContext;
      container.remove();
    }
    assert(thrown, 'createScene throws when there is no WebGL');
    assert(setup.isSceneUnavailable(thrown), `the error says the 3D view is unavailable (got ${thrown && thrown.name}: ${thrown && thrown.message})`);
    assert(thrown instanceof setup.SceneUnavailableError, 'it is a SceneUnavailableError');
    assertEqual(thrown.code, setup.SCENE_UNAVAILABLE);
    assert(/3D view/.test(thrown.message) && /WebGL/.test(thrown.message), 'its message names the 3D view and WebGL');
    assert(thrown.cause, 'and it carries the browser\'s own error');
    assertEqual(container.childElementCount, 0, 'no canvas is left behind');
    app.assertHealthy('after a scene that could not start');
  });
});

/* Nothing but the 3D view needs WebGL, so a browser without it gets the rest
 * of the app, with the reason where the 3D view would be. */
test('without WebGL the app starts in the table, says why, and keeps the 3D view switched off', async () => {
  const noWebGl = (win) => {
    const proto = win.HTMLCanvasElement.prototype;
    const getContext = proto.getContext;
    proto.getContext = function (type, ...rest) {
      return /webgl/i.test(String(type)) ? null : getContext.call(this, type, ...rest);
    };
  };
  const app = await openApp({ state: { view: '3d' }, beforeBoot: noWebGl, timeout: 150000 });
  try {
    assert(app.fm.sceneUnavailable, 'the app knows the scene could not be drawn');
    assertEqual(app.get('view'), 'table', 'the table is the view');
    await app.waitFor(() => app.$$('.data-table tbody tr').length > 0, { label: 'the table to list foods' });
    const notice = app.$('#canvas-container .scene-unavailable');
    assert(notice && /WebGL/.test(notice.textContent) && /table/.test(notice.textContent),
      `the place of the 3D view says why and what still works (got "${notice && notice.textContent}")`);
    // That place is hidden with the 3D view, so the table says it too, where it can be read.
    const line = app.$('#table-container .scene-unavailable-line');
    assert(line && /WebGL/.test(line.textContent) && /table/.test(line.textContent),
      `the table says why there is no 3D view (got "${line && line.textContent}")`);
    const box = line.getBoundingClientRect();
    const rows = app.$('#table-container .table-scroll').getBoundingClientRect();
    assert(box.height > 0 && box.width > 0, 'and the line is on screen');
    assert(box.bottom <= rows.top + 1, `above the rows (line ends at ${Math.round(box.bottom)}, rows start at ${Math.round(rows.top)})`);
    const header = app.$('.app-header').getBoundingClientRect();
    assert(box.top >= header.bottom - 1, `and clear of the header (line starts at ${Math.round(box.top)}, header ends at ${Math.round(header.bottom)})`);
    const button = app.$('#view-toggle .seg-btn[data-value="3d"]');
    assert(button.disabled && /WebGL/.test(button.title), 'the 3D choice is disabled and says why');

    app.set({ view: '3d' });
    await sleep(200);
    assertEqual(app.get('view'), 'table', 'asking for the 3D view keeps the table');
    app.set({ viewLevel: 'meal' });
    await sleep(500);
    assert(app.dataset().length > 0, 'the meals load and the filter pipeline runs');
    app.assertHealthy('without WebGL');
  } finally {
    app.close();
  }
}, { timeout: 300000 });
