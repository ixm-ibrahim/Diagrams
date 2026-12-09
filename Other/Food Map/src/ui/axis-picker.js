/* Axis picker.
 *
 * Click an axis-name label ("Calories ▾") in the 3D scene to open a popover
 * next to it. The popover lets the user:
 *   - swap the nutrient bound to that axis (other axes' nutrients are
 *     disabled so each nutrient is used at most once)
 *   - flip the direction (↓ low is best  /  ↑ high is best)
 *   - set a min/max constraint range in the unit the header toggle selects
 *     (per 100g or per serving), with a reset button that pulls the range
 *     back to that unit's default window
 *
 * Changing the nutrient brings back the window that nutrient last had on an
 * axis IN THE SAME UNIT, or the unit's default window if it never had one
 * (a per-100g window on a per-serving axis is the wrong scale: fibre runs to
 * 100 g per 100g but only about 50 g per serving).
 *
 * The popover closes on Esc, click-outside, or a click on the empty canvas.
 */

import * as THREE from 'three';
import { NUTRIENT_META, NUTRIENT_FIELDS, NUTRIENT_DEFAULTS } from '../data/schema.js';
import { normalizeUnit } from '../core/unit.js';

/* state.nutrientPrefs[nutrient] keeps one window per unit. `constraint` is
 * the per-100g one: it is the field main.js seeds at boot and that saved
 * settings already carry. The per-serving window sits beside it. */
const PREF_WINDOW_KEY = { '100g': 'constraint', serving: 'constraintServing' };

function isWindow(c) {
  return !!c && Number.isFinite(c.min) && Number.isFinite(c.max) && c.max > c.min;
}

export function mountAxisPicker({ getCamera, renderer, controls, state, getAxisNameSprites, getAxisDefault }) {
  const dom = renderer.domElement;
  const raycaster = new THREE.Raycaster();
  raycaster.params.Sprite = { threshold: 0 };
  const pointer = new THREE.Vector2();

  const popover = document.createElement('div');
  popover.className = 'axis-picker';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', 'Axis configuration');
  popover.hidden = true;
  document.body.appendChild(popover);

  let openAxisIndex = -1;
  let openSprite = null;
  // When the picker is opened via a DOM anchor (Axes-panel row click)
  // rather than a 3D axis-name sprite, remember the anchor so re-renders
  // and resizes keep the popover next to the clicked button instead of
  // snapping to the 3D label.
  let openAnchorEl = null;

  function spriteToScreen(sprite) {
    const v = sprite.position.clone();
    v.project(getCamera());
    const rect = dom.getBoundingClientRect();
    return {
      x: rect.left + (v.x + 1) / 2 * rect.width,
      y: rect.top  + (1 - (v.y + 1) / 2) * rect.height,
    };
  }

  function fmtNumberInputValue(v) {
    // Show one decimal under 10, integer above. Strip trailing .0 for cleanliness.
    if (typeof v !== 'number' || !Number.isFinite(v)) return '';
    if (Math.abs(v) >= 10) return String(Math.round(v));
    return String(Math.round(v * 10) / 10);
  }

  function activeUnit() {
    return normalizeUnit(state.get('nutrientUnit'));
  }

  /* The window an axis gets when nothing better is known: the active unit's
   * default from main.js, else the dataset envelope. */
  function unitDefaultWindow(nutrient) {
    if (typeof getAxisDefault === 'function') {
      const d = getAxisDefault(nutrient);
      if (isWindow(d)) return { min: d.min, max: d.max };
    }
    const range = state.get('normalized').ranges[nutrient];
    return { min: range.min, max: range.max };
  }

  /* A selector that finds the same control in the next rendering of the
   * popover, or null for anything outside it. */
  function focusKeyOf(el) {
    if (!el || !popover.contains(el)) return null;
    if (el.matches('input[type="radio"]')) return `input[name="${el.name}"][value="${el.value}"]`;
    const cls = ['axis-picker-nutrient', 'axis-picker-range-min', 'axis-picker-range-max', 'axis-picker-reset']
      .find(c => el.classList.contains(c));
    return cls ? `.${cls}` : null;
  }

  /* Every change redraws the popover, which replaces its fields. By then the
   * user has usually moved on to the next field (a click or Tab is what
   * committed the change), so that field gets the keyboard back, with
   * anything typed into it and not yet committed. Left on the page, the
   * next digits would go to the one-key shortcuts and turn the camera. */
  function renderPopover(axisIndex) {
    const focused = document.activeElement;
    const focusKey = focusKeyOf(focused);
    const typed = focusKey && focused.dataset.typed === 'true'
      ? { value: focused.value, start: focused.selectionStart, end: focused.selectionEnd }
      : null;
    drawPopover(axisIndex);
    if (!focusKey) return;
    const next = popover.querySelector(focusKey);
    if (!next) return;
    if (typed) {
      next.value = typed.value;
      next.dataset.typed = 'true';
      try { next.setSelectionRange(typed.start, typed.end); } catch { /* number fields have no caret API */ }
    }
    next.focus({ preventScroll: true });
  }

  function drawPopover(axisIndex) {
    const axes = state.get('axes');
    const ranges = state.get('normalized').ranges;
    const current = axes[axisIndex];
    const range = ranges[current.nutrient];
    const constraint = current.constraint ?? { min: range.min, max: range.max };

    const usedByOthers = new Set(
      axes.filter((_, i) => i !== axisIndex).map(a => a.nutrient)
    );

    /* NUTRIENT_META.unitLong is fixed text ("g per 100g"); the numbers shown
     * here follow the header toggle, so the unit wording has to as well. */
    const unitPhrase = activeUnit() === 'serving' ? 'per serving' : 'per 100g';
    const unitShort = NUTRIENT_META[current.nutrient].unit;
    const unitLong = `${unitShort} ${unitPhrase}`;
    const resetTarget = unitDefaultWindow(current.nutrient);

    popover.innerHTML = `
      <div class="axis-picker-title">Axis ${axisIndex + 1}</div>
      <label class="axis-picker-field">
        <span class="axis-picker-label">Nutrient</span>
        <select class="axis-picker-nutrient input">
          ${NUTRIENT_FIELDS.map(n => {
            const meta = NUTRIENT_META[n];
            const used = usedByOthers.has(n) && n !== current.nutrient;
            const sel  = n === current.nutrient ? ' selected' : '';
            const dis  = used ? ' disabled' : '';
            const suffix = used ? ' — in use' : '';
            return `<option value="${n}"${sel}${dis}>${meta.label} (${meta.unit} ${unitPhrase})${suffix}</option>`;
          }).join('')}
        </select>
      </label>
      <div class="axis-picker-row">
        <fieldset class="axis-picker-field axis-picker-orientation">
          <legend class="axis-picker-label">Axis</legend>
          <label class="axis-picker-radio">
            <input type="radio" name="ax-ori" value="ascending"${current.orientation === 'ascending' ? ' checked' : ''}>
            <span>↗ ascending</span>
          </label>
          <label class="axis-picker-radio">
            <input type="radio" name="ax-ori" value="descending"${current.orientation === 'descending' ? ' checked' : ''}>
            <span>↘ descending</span>
          </label>
        </fieldset>
        <fieldset class="axis-picker-field axis-picker-direction">
          <legend class="axis-picker-label">Best when</legend>
          <label class="axis-picker-radio">
            <input type="radio" name="ax-dir" value="min"${current.direction === 'min' ? ' checked' : ''}>
            <span>↓ low</span>
          </label>
          <label class="axis-picker-radio">
            <input type="radio" name="ax-dir" value="max"${current.direction === 'max' ? ' checked' : ''}>
            <span>↑ high</span>
          </label>
        </fieldset>
      </div>
      <fieldset class="axis-picker-field axis-picker-range">
        <legend class="axis-picker-label">Range (${unitLong})</legend>
        <div class="axis-picker-range-row">
          <label>
            <span>Min</span>
            <input type="number" class="axis-picker-range-min input"
                   step="any" inputmode="decimal"
                   value="${fmtNumberInputValue(constraint.min)}">
            <span class="axis-picker-unit muted">${unitShort}</span>
          </label>
          <label>
            <span>Max</span>
            <input type="number" class="axis-picker-range-max input"
                   step="any" inputmode="decimal"
                   value="${fmtNumberInputValue(constraint.max)}">
            <span class="axis-picker-unit muted">${unitShort}</span>
          </label>
        </div>
        <button type="button" class="axis-picker-reset btn btn-ghost"
                title="Reset to the default range (${fmtNumberInputValue(resetTarget.min)}–${fmtNumberInputValue(resetTarget.max)} ${unitLong})">
          <span aria-hidden="true">↻</span>
          <span>Reset to full range</span>
        </button>
      </fieldset>
    `;

    popover.querySelector('.axis-picker-nutrient').addEventListener('change', e => {
      const newNutrient = e.target.value;
      // Per-nutrient settings persist across swaps: save the leaving
      // nutrient's full settings, restore the incoming nutrient's.
      const allAxes = state.get('axes');
      const oldAxis = allAxes[axisIndex];
      const oldNutrient = oldAxis.nutrient;
      const prefs = state.get('nutrientPrefs') || {};
      /* Only the active unit's window is written or read: the leaving
       * nutrient keeps the window it had in the other unit, and the
       * incoming one never inherits a window measured in the other unit. */
      const windowKey = PREF_WINDOW_KEY[activeUnit()];

      const updatedPrefs = {
        ...prefs,
        [oldNutrient]: {
          ...(prefs[oldNutrient] || {}),
          direction: oldAxis.direction,
          orientation: oldAxis.orientation,
          [windowKey]: oldAxis.constraint,
        },
      };
      const saved = updatedPrefs[newNutrient] || {};
      const defaults = NUTRIENT_DEFAULTS[newNutrient] || {};
      const savedWindow = saved[windowKey];

      const newAxes = allAxes.map((a, i) =>
        i === axisIndex ? {
          nutrient: newNutrient,
          direction: saved.direction || defaults.direction,
          orientation: saved.orientation || defaults.orientation,
          constraint: isWindow(savedWindow)
            ? { min: savedWindow.min, max: savedWindow.max }
            : unitDefaultWindow(newNutrient),
        } : a);

      state.set({ nutrientPrefs: updatedPrefs, axes: newAxes });
      reanchorPopover();
    });
    popover.querySelectorAll('input[name="ax-dir"]').forEach(input => {
      input.addEventListener('change', () => {
        if (input.checked) updateAxis(axisIndex, { direction: input.value });
      });
    });
    popover.querySelectorAll('input[name="ax-ori"]').forEach(input => {
      input.addEventListener('change', () => {
        if (input.checked) updateAxis(axisIndex, { orientation: input.value });
      });
    });

    const minInput = popover.querySelector('.axis-picker-range-min');
    const maxInput = popover.querySelector('.axis-picker-range-max');
    function commitRange() {
      const minV = Number(minInput.value);
      const maxV = Number(maxInput.value);
      if (!Number.isFinite(minV) || !Number.isFinite(maxV)) return;
      // Swap if user inverted; keeps the constraint usable instead of yelling.
      const lo = Math.min(minV, maxV);
      const hi = Math.max(minV, maxV);
      updateAxis(axisIndex, { constraint: { min: lo, max: hi } });
    }
    minInput.addEventListener('change', commitRange);
    maxInput.addEventListener('change', commitRange);
    for (const input of [minInput, maxInput]) {
      input.addEventListener('input', () => { input.dataset.typed = 'true'; });
      input.addEventListener('change', () => { delete input.dataset.typed; });
    }

    popover.querySelector('.axis-picker-reset').addEventListener('click', () => {
      // The unit's default window (calories 0–1000 per 100g), not the
      // dataset envelope: the envelope has ragged ends such as 0–902 kcal,
      // the default keeps the cube on round numbers and matches first load.
      updateAxis(axisIndex, { constraint: unitDefaultWindow(current.nutrient) });
    });
  }

  function updateAxis(axisIndex, patch) {
    const axes = state.get('axes').map((a, i) =>
      i === axisIndex ? { ...a, ...patch } : a);
    state.set({ axes });
    reanchorPopover();
  }

  // Axes rebuild drops our sprite reference. Re-anchor to the freshly-built
  // sprite on the next frame and re-render the popover so its values reflect
  // the committed state. The popover stays open until the user dismisses it
  // (Esc, click-outside, or click on empty canvas).
  //
  // One refresh per frame however many changes ask for one: a unit switch
  // changes the unit and the axes in the same tick, and a drag on an axis
  // line changes the axes on every pointer move.
  let refreshQueued = false;
  function reanchorPopover() {
    if (refreshQueued) return;
    refreshQueued = true;
    requestAnimationFrame(() => {
      refreshQueued = false;
      // It may have been closed since the refresh was asked for. If it was
      // reopened on another axis, that axis is the one to show.
      if (popover.hidden || openAxisIndex < 0) return;
      const axisIndex = openAxisIndex;
      if (openAnchorEl) {
        renderPopover(axisIndex);
        positionAtElement(openAnchorEl);
        return;
      }
      const sprites = getAxisNameSprites();
      const newSprite = sprites[axisIndex];
      if (newSprite) {
        openSprite = newSprite;
        renderPopover(axisIndex);
        positionPopover(newSprite);
      }
    });
  }

  function open(axisIndex, sprite) {
    openAxisIndex = axisIndex;
    openSprite = sprite;
    openAnchorEl = null;
    renderPopover(axisIndex);
    popover.hidden = false;
    positionPopover(sprite);
  }

  function positionPopover(sprite) {
    const screen = spriteToScreen(sprite);
    popover.style.left = '0px';
    popover.style.top  = '0px';
    const w = popover.offsetWidth;
    const h = popover.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = screen.x + 16;
    let top  = screen.y - h / 2;
    if (left + w > vw - 8) left = screen.x - w - 16;
    if (left < 8) left = 8;
    if (top  + h > vh - 8) top = vh - h - 8;
    if (top  < 8) top = 8;

    popover.style.left = `${Math.round(left)}px`;
    popover.style.top  = `${Math.round(top)}px`;
  }

  function close() {
    if (popover.hidden) return;
    popover.hidden = true;
    openAxisIndex = -1;
    openSprite = null;
    openAnchorEl = null;
  }

  function setPointer(ev) {
    const rect = dom.getBoundingClientRect();
    pointer.x =  ((ev.clientX - rect.left) / rect.width)  * 2 - 1;
    pointer.y = -((ev.clientY - rect.top)  / rect.height) * 2 + 1;
  }

  function spriteUnderPointer() {
    const sprites = getAxisNameSprites();
    if (!sprites || sprites.length === 0) return null;
    // three.js's raycaster doesn't walk ancestor visibility, so an
    // axis-name sprite under labelsGroup.visible=false would still open
    // the picker. Mirror the visibility filter from scene/picking.js so a
    // hidden label is truly inert.
    const visibleSprites = sprites.filter(s => {
      let o = s;
      while (o) {
        if (o.visible === false) return false;
        o = o.parent;
      }
      return true;
    });
    if (visibleSprites.length === 0) return null;
    /* OrbitControls turns the camera inside its own pointer handlers and
     * leaves the matrices half-updated until the next frame; a ray cast
     * before then would start from a pose the camera never had. */
    const camera = getCamera();
    camera.updateMatrixWorld();
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(visibleSprites, false);
    return hits.length ? hits[0].object : null;
  }

  /* How far a press may travel and still be a tap. A finger or a pen slides
   * more during a tap than a mouse does during a click; with the mouse's
   * allowance a tap on an axis name was read as a drag and dropped. The
   * same two allowances as scene/picking.js gives a tap on a dot. */
  const DRAG_THRESHOLD_PX = 4;
  const COARSE_DRAG_THRESHOLD_PX = 10;
  const dragThreshold = (ev) => (ev.pointerType === 'touch' || ev.pointerType === 'pen'
    ? COARSE_DRAG_THRESHOLD_PX : DRAG_THRESHOLD_PX);

  let downX = 0, downY = 0, isDrag = false;
  dom.addEventListener('pointerdown', (ev) => {
    downX = ev.clientX; downY = ev.clientY; isDrag = false;
  });
  dom.addEventListener('pointermove', (ev) => {
    const limit = dragThreshold(ev);
    if (ev.buttons !== 0 && (Math.abs(ev.clientX - downX) > limit || Math.abs(ev.clientY - downY) > limit)) {
      isDrag = true;
    }
    setPointer(ev);
    const sprite = spriteUnderPointer();
    dom.style.cursor = sprite ? 'pointer' : '';
  });
  dom.addEventListener('pointerup', (ev) => {
    if (isDrag) return;
    setPointer(ev);
    const sprite = spriteUnderPointer();
    if (sprite) {
      const axisIndex = sprite.userData?.axisIndex;
      if (typeof axisIndex === 'number') open(axisIndex, sprite);
    } else if (!popover.hidden) {
      close();
    }
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') close();
  });
  document.addEventListener('pointerdown', (ev) => {
    if (popover.hidden) return;
    if (popover.contains(ev.target)) return;
    if (dom.contains(ev.target)) return;
    close();
  });

  // Keep the popover anchored to its sprite as the camera moves. OrbitControls
  // fires 'change' on every frame while it's animating, including the damping
  // tail after a drag, so the popover tracks naturally.
  if (controls) {
    controls.addEventListener('change', () => {
      if (!popover.hidden && openSprite) positionPopover(openSprite);
    });
  }
  window.addEventListener('resize', () => {
    if (popover.hidden) return;
    if (openAnchorEl) positionAtElement(openAnchorEl);
    else if (openSprite) positionPopover(openSprite);
  });

  /* The unit and the axes can change while the popover is open without going
   * through it: the Keto view button or the unit toggle reached from the
   * keyboard, a drag on an axis line in the scene. Its unit wording and the
   * values it shows would then be stale, and it would stay anchored to an
   * axis label that no longer exists. Re-rendering waits a frame, like every
   * other refresh here, so it runs after main.js has swapped state.axes to
   * the new unit's copy. The unit is watched as well as the axes because a
   * unit switch leaves state.axes alone when both units hold the same list. */
  function refreshIfOpen() {
    if (!popover.hidden && openAxisIndex >= 0) reanchorPopover();
  }
  state.subscribe(s => s.nutrientUnit, refreshIfOpen);
  state.subscribe(s => s.axes, refreshIfOpen);

  // Open the picker programmatically for a given axis
  // index. If an anchor element is passed (the user clicked the row in
  // the Axes panel), anchor to that DOM element so the popover appears
  // next to what was clicked. Without an anchor (called from another
  // code path that didn't pass one), fall back to the 3D axis-name
  // sprite. If neither is available, do nothing.
  function openForAxis(axisIndex, anchorEl = null) {
    if (typeof axisIndex !== 'number' || axisIndex < 0 || axisIndex > 2) return;
    if (anchorEl) {
      openAxisIndex = axisIndex;
      openSprite = null;
      openAnchorEl = anchorEl;
      renderPopover(axisIndex);
      popover.hidden = false;
      positionAtElement(anchorEl);
      return;
    }
    const sprites = getAxisNameSprites();
    const sprite = sprites && sprites[axisIndex];
    if (sprite) open(axisIndex, sprite);
  }

  function positionAtElement(el) {
    /* The Axes panel rebuilds its rows whenever the axes change, which
     * detaches the button the popover was opened from. A detached element
     * measures as a zero box at the origin, so the popover would jump to the
     * corner after every change made in it; it stays where it is instead. */
    if (!el || !el.isConnected) return;
    const rect = el.getBoundingClientRect();
    popover.style.left = '0px';
    popover.style.top  = '0px';
    const w = popover.offsetWidth;
    const h = popover.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = rect.left - w - 12;
    let top  = rect.top + rect.height / 2 - h / 2;
    if (left < 8) left = rect.right + 12;
    if (left + w > vw - 8) left = vw - w - 8;
    if (top  + h > vh - 8) top = vh - h - 8;
    if (top  < 8) top = 8;
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top  = `${Math.round(top)}px`;
  }

  return { close, openForAxis };
}
