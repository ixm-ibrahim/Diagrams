/* Hover + click picking for the ingredient InstancedMesh.
 *
 * The raycaster runs on every pointermove and resolves to an instance id;
 * the matching ingredient's id flows into state.hoveredIngredientId, and points.js does
 * the visual hover scale via setHover(index). Click (no drag, no axis sprite
 * under pointer) commits the hovered ingredient into state.selectedIngredientId. Click
 * on empty canvas clears the selection — mirrors the axis-picker's
 * empty-canvas dismiss so both panels feel consistent.
 *
 * Sprite hits take priority. The axis-picker registers its handlers first,
 * so on a sprite click we skip ingredient updates and let the picker open. Cursor
 * over a ingredient sphere is also "pointer", layered on top of the sprite cursor
 * write — last move wins, and both intents map to the same cursor.
 *
 * Tooltip: floating pill near the cursor on mouse/pen, anchored above the
 * sphere's projected screen position on touch (where the finger occludes the
 * sphere). Hover state is cleared on pointerleave / pointercancel and on
 * touch release so a tap doesn't leave a phantom hover behind.
 *
 * Touch and pen: a mouse click has to land on a dot, but a tap that lands
 * on none selects the nearest drawn dot within COARSE_REACH_PX, and a tap
 * may move further than a click before it turns into a camera drag. Hover
 * stays exact for every pointer, so starting to rotate the view next to a
 * dot does not flash its tooltip. A gesture with two fingers down is a
 * pinch from start to finish and never selects.
 *
 * Phase 40.5: a click that resolves to MULTIPLE candidate dots along the
 * ray opens a disambiguation menu instead of selecting the front hit
 * blindly. The menu is rendered by ui/pick-menu.js — picking.js just
 * gathers the candidate list and hands it off via `onMultiHit`.
 *
 * A raycast hit means the cursor is inside that dot's on-screen silhouette,
 * so EVERY hit is "under the cursor" — including dots occluded behind a
 * nearer one. An earlier revision kept only hits within a fixed ray-distance
 * window of the front hit, which silently dropped occluded dots and made
 * them unselectable from certain camera angles (the dropped dot changed as
 * the view rotated). We now offer the full set of dots the ray passes
 * through; the menu pages long lists, so density stays manageable.
 */

import * as THREE from 'three';
import { inactiveReasons } from '../core/inactive-reasons.js';
import { scaleForItem } from '../core/unit.js';
import { escapeHtml } from '../util/dom.js';
import { pointerNDC, worldToClient, clientProjector } from './pointer-math.js';

// Every dot the ray passes through is offered for disambiguation (see the
// file header). ui/pick-menu.js pages the list, so this is just a defensive
// ceiling — a single ray realistically intersects only a handful of dots.
const PICK_HARD_CAP = 200;

// A press that travels further than this before release is a camera drag,
// not a click.
const DRAG_THRESHOLD_PX = 4;

/* Fingers and pens are coarse: a dot is roughly 9 CSS px across at the
 * default zoom, far below the 44 px a touch target needs, and a fingertip
 * rolls several pixels between landing and lifting. So a tap that lands on
 * no dot takes the nearest drawn dot within reach (half of a 44 px target),
 * and a tap may wander further than a click before it counts as a drag. */
const COARSE_REACH_PX = 22;
const COARSE_DRAG_THRESHOLD_PX = 10;

function isCoarsePointer(pointerType) {
  return pointerType === 'touch' || pointerType === 'pen';
}

/* Popups that close on Escape. The guided tour's card is a dialog too, but
 * it stays up while the user works, and the tour itself leaves an Escape
 * pressed with a selection to clear that selection. */
const ESCAPE_LAYERS =
  '[role="menu"], [role="dialog"], [role="alertdialog"], [aria-modal="true"], ' +
  '.axis-picker, .pick-menu, .zoom-anchor-menu';
const NOT_A_LAYER = '.tutorial';

function escapeLayerShowing() {
  for (const el of document.querySelectorAll(ESCAPE_LAYERS)) {
    // A closed popup stays in the page, hidden; only one taking up room counts.
    if (!el.closest(NOT_A_LAYER) && el.getClientRects().length > 0) return true;
  }
  return false;
}

// Inputs that are pressed rather than typed into have no use for Escape.
const PRESSED_INPUT_TYPES = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'range', 'color']);

function isFieldTarget(target) {
  if (!target || target.nodeType !== 1) return false;
  if (target.isContentEditable) return true;
  if (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  return target.tagName === 'INPUT' && !PRESSED_INPUT_TYPES.has(target.type);
}

export function attachPicking({
  renderer,
  getCamera,
  getPoints,
  getIngredients,
  getAxisNameSprites,
  state,
  ranges = null,
  onMultiHit = null,
  /* Batch 14: per-unit defaults so tooltip's "out of threshold range"
   * reason matches the filter pipeline — at-default nutrients are
   * skipped instead of triggering a misleading message. */
  getThresholdDefaults = null,
}) {
  const dom = renderer.domElement;
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  const tooltip = document.createElement('div');
  tooltip.className = 'ingredient-tooltip';
  tooltip.setAttribute('role', 'tooltip');
  tooltip.hidden = true;
  document.body.appendChild(tooltip);

  let hoveredIndex = -1;
  let lastPointerType = 'mouse';
  let lastClientX = 0;
  let lastClientY = 0;

  function setPointer(ev) {
    pointerNDC(ev, dom, pointer);
    lastClientX = ev.clientX;
    lastClientY = ev.clientY;
    if (ev.pointerType) lastPointerType = ev.pointerType;
    /* OrbitControls turns the camera inside its own pointer handlers and
     * leaves the camera's matrices half-updated until the next frame: new
     * position, previous orientation. A pick made in that window would aim
     * from a pose that never existed — most likely on the release that ends
     * a tap which slid a little — so settle the matrices before anything
     * casts a ray or projects a dot. */
    getCamera().updateMatrixWorld();
  }

  function pickFood() {
    const points = getPoints();
    if (!points || !points.mesh) return -1;
    raycaster.setFromCamera(pointer, getCamera());
    const hits = raycaster.intersectObject(points.mesh, false);
    if (hits.length === 0) return -1;
    // Filtered-out dots never show up here: they are scaled to zero, which
    // leaves the ray nothing to hit.
    for (const hit of hits) {
      const id = hit.instanceId;
      if (typeof id !== 'number') continue;
      const ingredient = getIngredients()?.[id];
      if (!ingredient) continue;
      return id;
    }
    return -1;
  }

  /* Collect every instance the ray passes through, deduped by instanceId
   * and kept in three.js's front-to-back distance order. No depth window:
   * each hit is a dot whose silhouette is under the cursor, so an occluded
   * dot behind a nearer one is still a legitimate target and must remain
   * reachable. ui/pick-menu.js pages the list; PICK_HARD_CAP is a defensive
   * ceiling that real rays never approach. */
  function pickAllAtPointer() {
    const points = getPoints();
    if (!points || !points.mesh) return [];
    raycaster.setFromCamera(pointer, getCamera());
    const hits = raycaster.intersectObject(points.mesh, false);
    if (hits.length === 0) return [];
    const ingredients = getIngredients() || [];
    const seen = new Set();
    const out = [];
    for (const hit of hits) {
      const id = hit.instanceId;
      if (typeof id !== 'number') continue;
      if (seen.has(id)) continue;
      const ingredient = ingredients[id];
      if (!ingredient) continue;
      seen.add(id);
      out.push({ index: id, ingredient, distance: hit.distance });
      if (out.length >= PICK_HARD_CAP) break;
    }
    return out;
  }

  /* The drawn dot whose centre is closest on screen to a client point, or
   * null when none lies within `reachPx`. The distance is measured on
   * screen because that is where a finger misses; depth plays no part.
   * Only dots that are actually drawn count, so a tap can never land on
   * something the filters have hidden. */
  const reachCentre = new THREE.Vector3();
  const reachClient = { x: 0, y: 0 };
  function nearestDotWithin(clientX, clientY, reachPx) {
    const points = getPoints();
    const ingredients = getIngredients() || [];
    if (!points || !points.mesh) return null;
    const project = clientProjector(getCamera(), dom);
    let best = -1;
    let bestSq = reachPx * reachPx;
    for (let i = 0; i < ingredients.length; i++) {
      if (!points.isInstanceVisible(i)) continue;
      const p = points.getInstancePosition(i, reachCentre);
      if (!p || !project(p.x, p.y, p.z, reachClient)) continue;
      const dx = reachClient.x - clientX;
      const dy = reachClient.y - clientY;
      const distSq = dx * dx + dy * dy;
      if (distSq <= bestSq) { bestSq = distSq; best = i; }
    }
    return best >= 0 ? { index: best, ingredient: ingredients[best] } : null;
  }

  function pickSprite() {
    const sprites = getAxisNameSprites ? getAxisNameSprites() : null;
    if (!sprites || sprites.length === 0) return null;
    // Phase 13.5 round 6: three.js's raycaster doesn't walk parent
    // visibility — when axisLabelsVisible=false, the sprites render
    // hidden but they'd still intercept clicks. Filter them out by
    // walking the parent chain.
    const visibleSprites = sprites.filter(s => {
      let o = s;
      while (o) {
        if (o.visible === false) return false;
        o = o.parent;
      }
      return true;
    });
    if (visibleSprites.length === 0) return null;
    raycaster.setFromCamera(pointer, getCamera());
    const hits = raycaster.intersectObjects(visibleSprites, false);
    return hits.length ? hits[0].object : null;
  }

  function positionTooltipAtCursor() {
    tooltip.style.left = `${Math.round(lastClientX + 14)}px`;
    tooltip.style.top  = `${Math.round(lastClientY + 14)}px`;
  }

  function positionTooltipAtSphere() {
    const points = getPoints();
    const worldPos = points && points.getInstancePosition(hoveredIndex);
    if (!worldPos) return positionTooltipAtCursor();
    const { x, y } = worldToClient(worldPos, getCamera(), dom);
    tooltip.style.left = `${Math.round(x)}px`;
    tooltip.style.top  = `${Math.round(y - 28)}px`;
  }

  /* The tooltip CONTENT (name + inactive reasons) only changes when the
   * hovered ingredient changes, not when the cursor moves within the
   * same sphere. Cache the last-rendered ingredient id so pointermove
   * over a stable hover skips the inactiveReasons scan and the
   * innerHTML rebuild entirely — only the position is updated. */
  let _lastTooltipIngredientId = null;
  function showTooltip(ingredient) {
    if (ingredient.id !== _lastTooltipIngredientId) {
      _lastTooltipIngredientId = ingredient.id;
      // Phase 13.5 round 2: if the sphere is currently inactive (greyed
      // by any active filter), surface the actual reason below the name
      // so the user doesn't have to guess.
      // Phase 40 round 11: read the active threshold set + apply the
      // per-serving scale so the tooltip's "outside threshold" reason
      // matches what the table/detail panel show.
      const unit = state.get('nutrientUnit') || '100g';
      const thresholds = unit === 'serving'
        ? (state.get('thresholdsServing') || state.get('thresholds'))
        : state.get('thresholds');
      const scale = scaleForItem(ingredient, unit);
      const reasons = inactiveReasons(ingredient, {
        ingredientFilter: state.get('ingredientFilter'),
        thresholds,
        thresholdMode:    state.get('thresholdMode'),
        restrictions:     state.get('restrictions') || [],
        ranges,
        nutrientScale: scale,
        nutrientUnit:  unit,
        nutrientDefaults: getThresholdDefaults
          ? getThresholdDefaults(unit)
          : null,
      });

      if (reasons.length === 0) {
        tooltip.textContent = ingredient.name;
      } else {
        tooltip.innerHTML = `
          <div class="ingredient-tooltip-name">${escapeHtml(ingredient.name)}</div>
          <ul class="ingredient-tooltip-reasons">
            ${reasons.map(r => `<li>${escapeHtml(r)}</li>`).join('')}
          </ul>
        `;
      }
    }
    tooltip.hidden = false;
    if (lastPointerType === 'touch') positionTooltipAtSphere();
    else positionTooltipAtCursor();
  }

  function clearHover() {
    const hadHover = hoveredIndex !== -1;
    hoveredIndex = -1;
    const points = getPoints();
    if (points) points.setHover(-1);
    tooltip.hidden = true;
    _lastTooltipIngredientId = null;
    if (hadHover && state.get('hoveredIngredientId') !== null) {
      state.set({ hoveredIngredientId: null });
    }
  }

  function updateHover(_ev) {
    if (pickSprite()) {
      if (hoveredIndex !== -1) clearHover();
      return false;
    }
    const idx = pickFood();
    const ingredients = getIngredients();
    if (idx >= 0 && ingredients && ingredients[idx]) {
      const points = getPoints();
      if (idx !== hoveredIndex) {
        hoveredIndex = idx;
        if (points) points.setHover(idx);
        state.set({ hoveredIngredientId: ingredients[idx].id });
      }
      showTooltip(ingredients[idx]);
      return true;
    }
    if (hoveredIndex !== -1) clearHover();
    return false;
  }

  /* A press on the canvas ends either as a tap (select a dot, or clear the
   * selection) or as a drag, which belongs to the camera. `pressed` holds
   * the pointers that are down right now: a second finger turns the gesture
   * into a pinch, and from then on lifting either finger selects nothing.
   * Without that, the wide reach a tap gets would pick up a dot at the end
   * of nearly every pinch. */
  const pressed = new Set();
  let downX = 0, downY = 0, isDrag = false;

  function leftTapZone(ev) {
    const limit = isCoarsePointer(ev.pointerType)
      ? COARSE_DRAG_THRESHOLD_PX
      : DRAG_THRESHOLD_PX;
    return Math.abs(ev.clientX - downX) > limit || Math.abs(ev.clientY - downY) > limit;
  }

  dom.addEventListener('pointerdown', (ev) => {
    // A primary pointer is the first of its kind to go down, so anything
    // still listed is a release that never reached the canvas. Dropping it
    // here keeps one lost event from disabling taps for good.
    if (ev.isPrimary) pressed.clear();
    pressed.add(ev.pointerId);
    if (pressed.size > 1) {
      isDrag = true;
      if (hoveredIndex !== -1) clearHover();
      return;
    }
    downX = ev.clientX; downY = ev.clientY; isDrag = false;
    setPointer(ev);
    updateHover(ev);
  });

  dom.addEventListener('pointermove', (ev) => {
    // Once a press has become a drag it stays one until release, even if
    // the pointer wanders back to where it went down.
    if (ev.buttons !== 0 && (isDrag || leftTapZone(ev))) {
      isDrag = true;
      // A drag is camera-rotate territory; suppress hover/tooltip so the
      // scene isn't flickering names as the user spins around.
      if (hoveredIndex !== -1) clearHover();
      return;
    }
    setPointer(ev);
    const hovering = updateHover(ev);
    if (hovering) dom.style.cursor = 'pointer';
  });

  dom.addEventListener('pointerup', (ev) => {
    // Only a press that began on the canvas can end as a tap on it: a drag
    // that started on a panel and was let go over the map is not a click.
    if (!pressed.delete(ev.pointerId)) return;
    // Browsers may fold the last stretch of movement into the release, so
    // the release is checked against the tap zone as well.
    if (isDrag || leftTapZone(ev)) return;
    setPointer(ev);
    // Sprite clicks are owned by the axis-picker; leave them alone.
    if (pickSprite()) return;
    let candidates = pickAllAtPointer();
    if (candidates.length === 0 && isCoarsePointer(ev.pointerType)) {
      const near = nearestDotWithin(ev.clientX, ev.clientY, COARSE_REACH_PX);
      if (near) candidates = [near];
    }
    if (candidates.length === 0) {
      if (state.get('selectedIngredientId') !== null) {
        state.set({ selectedIngredientId: null });
      }
    } else if (candidates.length === 1 || !onMultiHit) {
      state.set({ selectedIngredientId: candidates[0].ingredient.id });
    } else {
      // Phase 40.5: more than one dot under the click — defer to the
      // pick-menu so the user can disambiguate. Hide the hover tooltip
      // while the menu is open; pick-menu will drive hoveredIngredientId
      // for preview.
      tooltip.hidden = true;
      onMultiHit(candidates, { clientX: ev.clientX, clientY: ev.clientY });
    }
    if (ev.pointerType === 'touch') clearHover();
  });

  dom.addEventListener('pointerleave', clearHover);
  dom.addEventListener('pointercancel', (ev) => {
    // The browser took the gesture over; no release will follow.
    pressed.delete(ev.pointerId);
    clearHover();
  });

  /* Escape clears the selection only when nothing else wanted the key. A
   * popup in front (a menu, the axis picker, a dialog) closes on the same key
   * press, often without stopping it, and clearing the selection with it
   * would also empty the detail panel and throw away a Remix draft. Inside a
   * text field Escape backs out of that field. Whether a popup was showing is
   * read before any handler runs (window, capture phase), because by the
   * time the key reaches the end of its path the popup has already closed;
   * the selection is cleared at that end (window, bubble phase), so a
   * handler that stopped or claimed the key keeps it. */
  let escapeTakenElsewhere = false;
  window.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    escapeTakenElsewhere = isFieldTarget(ev.target) || escapeLayerShowing();
  }, true);
  window.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || ev.defaultPrevented || escapeTakenElsewhere) return;
    if (state.get('selectedIngredientId') !== null) {
      state.set({ selectedIngredientId: null });
    }
  });

  // The instance id is only meaningful against the current dataset. When
  // the view level changes, points.js rebuilds, and the previous index
  // points at the wrong (or no) ingredient — clear and let pointermove rebuild.
  state.subscribe(s => s.viewLevel, () => clearHover());

  return { clearHover };
}
