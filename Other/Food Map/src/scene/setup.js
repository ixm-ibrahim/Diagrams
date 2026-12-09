/* Three.js scene scaffolding — renderer, both cameras (perspective +
 * orthographic), and a ResizeObserver that keeps the canvas matched to its
 * container as rails open and close.
 *
 * Both cameras coexist from boot. `setCameraMode(mode)` swaps which one is
 * active while preserving position and look-at. Callers should re-read the
 * active camera (via `getActiveCamera()`) each frame and pass it to
 * `renderer.render` and to OrbitControls — which is why we expose getters
 * rather than a bare reference.
 *
 * Theme-reactive in spirit: every color value is read from a CSS custom
 * property via getComputedStyle so Phase 11's theme toggle can rerun the
 * read and the scene will pick up the new palette without code changes.
 */

import * as THREE from 'three';

export function readCssColor(name, fallback = '#000000') {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!value) return new THREE.Color(fallback);
  try {
    return new THREE.Color(value);
  } catch {
    return new THREE.Color(fallback);
  }
}

export function readCssString(name, fallback = '') {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/* Thrown by createScene when the browser gives no WebGL context: graphics
 * acceleration switched off or blocked, some remote-desktop and virtual
 * machine sessions, a graphics process that keeps crashing. Nothing the app
 * stores can cause or cure this, and only the 3D view needs WebGL; the table,
 * the filters, the meal builder and the day plan do not. So the start-up code
 * can tell it apart (`code`, or `isSceneUnavailable(err)`) and carry on
 * without the 3D view, showing `message` where the view would be. */
export const SCENE_UNAVAILABLE = 'scene-unavailable';
export class SceneUnavailableError extends Error {
  constructor(cause) {
    super('This browser cannot draw the 3D view, because WebGL is not available here.', { cause });
    this.name = 'SceneUnavailableError';
    this.code = SCENE_UNAVAILABLE;
  }
}
export function isSceneUnavailable(err) {
  return !!err && err.code === SCENE_UNAVAILABLE;
}

const TARGET = new THREE.Vector3(0.5, 0.5, 0.5);
const DEFAULT_POSITION = new THREE.Vector3(2.4, 1.9, 2.4);
const ORTHO_FRUSTUM_HEIGHT = 2.4; // world units shown vertically at zoom=1
const PERSPECTIVE_FOV = 50;       // vertical, degrees

/* Framing on a canvas that is taller than it is wide.
 *
 * Both cameras size their view from the canvas height, which suits a
 * landscape canvas: the width is then the generous side. On a phone held
 * upright — or a desktop window with both rails open — the width is the
 * short side, and the cube's far corners and the axis names at its tips
 * run off the left and right edges.
 *
 * Everything drawn around the cube (corners, tick numbers, axis names, the
 * Best / Worst markers) lies within FRAMED_RADIUS of the cube's centre.
 * Whenever the canvas is too narrow to show a sphere of that radius from
 * the default distance, the view is widened until it does: the perspective
 * camera gets a larger vertical field of view (the horizontal one stops
 * shrinking), the orthographic camera a taller frustum. Wide canvases
 * never reach that point, so landscape framing is untouched.
 *
 * Widening the lens rather than moving the camera keeps this independent
 * of where the camera is: orbiting, zooming and the snap views all place
 * the camera themselves and would undo a position change. */
const FRAMED_RADIUS = 1.1;
const FRAMED_TAN = FRAMED_RADIUS
  / Math.sqrt(DEFAULT_POSITION.distanceToSquared(TARGET) - FRAMED_RADIUS * FRAMED_RADIUS);
const PERSPECTIVE_TAN = Math.tan(THREE.MathUtils.degToRad(PERSPECTIVE_FOV / 2));
// A sliver of a canvas (mid-transition, or squeezed by an open drawer) would
// otherwise ask for a fisheye.
const MAX_PERSPECTIVE_FOV = 120;

function frameCameras(persp, ortho, aspect) {
  persp.aspect = aspect;
  persp.fov = PERSPECTIVE_TAN * aspect >= FRAMED_TAN
    ? PERSPECTIVE_FOV
    : Math.min(MAX_PERSPECTIVE_FOV, THREE.MathUtils.radToDeg(2 * Math.atan(FRAMED_TAN / aspect)));
  persp.updateProjectionMatrix();

  let halfHeight = ORTHO_FRUSTUM_HEIGHT / 2;
  let halfWidth = halfHeight * aspect;
  if (halfWidth < FRAMED_RADIUS) {
    halfWidth = FRAMED_RADIUS;
    halfHeight = halfWidth / aspect;
  }
  ortho.left   = -halfWidth;
  ortho.right  =  halfWidth;
  ortho.top    =  halfHeight;
  ortho.bottom = -halfHeight;
  ortho.updateProjectionMatrix();
}

/* Stands in for the WebGL renderer where there is none. The scene, the
 * cameras and everything built into them are plain data until something is
 * drawn, so the modules that read them keep working; nothing is drawn. The
 * canvas is never put in the page, so no pointer reaches the scene. */
function undrawnRenderer() {
  return {
    domElement: document.createElement('canvas'),
    info: { render: { frame: 0, calls: 0, triangles: 0, points: 0, lines: 0 }, programs: [] },
    outputColorSpace: THREE.SRGBColorSpace,
    setPixelRatio() {},
    setSize() {},
    render() {},
    dispose() {},
  };
}

/**
 * Mount a renderer, both cameras, lighting, and a resize hook.
 * Returns getters so callers always read the *currently active* camera.
 *
 * With `{ draw: false }` no WebGL is asked for: the scene is built as usual
 * and never drawn (`drawn: false` on the result). The start-up code uses it
 * after a SceneUnavailableError, so the rest of the app still starts.
 */
export function createScene(container, { draw = true } = {}) {
  if (!(container instanceof HTMLElement)) {
    throw new Error('createScene: container must be an HTMLElement');
  }

  const scene = new THREE.Scene();
  scene.background = readCssColor('--color-bg', '#0e1014');

  const initialWidth  = Math.max(container.clientWidth, 1);
  const initialHeight = Math.max(container.clientHeight, 1);
  const aspect = initialWidth / initialHeight;

  // Perspective camera (default).
  const persp = new THREE.PerspectiveCamera(PERSPECTIVE_FOV, aspect, 0.05, 100);
  persp.position.copy(DEFAULT_POSITION);
  persp.lookAt(TARGET);

  // Orthographic camera, framed to roughly match what the perspective camera
  // shows at the default distance. Switching modes preserves position/target.
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 100);
  ortho.position.copy(DEFAULT_POSITION);
  ortho.lookAt(TARGET);

  frameCameras(persp, ortho, aspect);

  let activeCamera = persp;

  // Lighting tuned so sphere materials (Phase 4 InstancedMesh) shade in 3D
  // without their per-instance colors getting dimmed too far. Sprites and
  // lines are unlit and unaffected.
  scene.add(new THREE.AmbientLight(0xffffff, 0.95));
  const dirLight = new THREE.DirectionalLight(0xffffff, 0.3);
  dirLight.position.set(1.5, 2.0, 1.5);
  scene.add(dirLight);

  let renderer;
  if (!draw) {
    renderer = undrawnRenderer();
  } else {
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch (err) {
      throw new SceneUnavailableError(err);
    }
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(initialWidth, initialHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  if (draw) container.appendChild(renderer.domElement);

  /* The table view takes the canvas out of the layout, and a frame nobody
   * can see still sends every sphere through the GPU. The frame loop lives
   * with the caller and draws unconditionally, so the check is made here:
   * with no box to draw into, the frame is skipped. The layout is asked on
   * every frame rather than remembered from the last resize, so a resize
   * notification that never arrives cannot leave the view frozen. */
  const drawFrame = renderer.render;
  renderer.render = function render(sceneToDraw, camera) {
    const canvas = renderer.domElement;
    if (canvas.clientWidth === 0 || canvas.clientHeight === 0) return;
    drawFrame.call(renderer, sceneToDraw, camera);
  };

  function resize() {
    const w = Math.max(container.clientWidth, 1);
    const h = Math.max(container.clientHeight, 1);
    frameCameras(persp, ortho, w / h);
    renderer.setSize(w, h, false);
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  window.addEventListener('resize', resize);

  function getActiveCamera() { return activeCamera; }

  /**
   * Swap the active camera. Position and look-at are preserved across modes.
   * Callers are responsible for re-pointing OrbitControls afterward.
   */
  function setCameraMode(mode) {
    const next = mode === 'orthographic' ? ortho : persp;
    if (next === activeCamera) return next;
    next.position.copy(activeCamera.position);
    next.up.copy(activeCamera.up);
    next.lookAt(TARGET);
    activeCamera = next;
    return next;
  }

  function dispose() {
    resizeObserver.disconnect();
    window.removeEventListener('resize', resize);
    renderer.dispose();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  }

  return {
    scene,
    renderer,
    drawn: draw,
    persp,
    ortho,
    getActiveCamera,
    setCameraMode,
    resize,
    dispose,
    target: TARGET,
    defaultPosition: DEFAULT_POSITION,
  };
}
