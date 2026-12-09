/* Header-mounted view controls — split into two halves so the layout
 * can place them on opposite sides of the canvas/table area.
 *
 *   mountViewLevel   — Ingredients | Categories | Meals (applies in 3D AND table)
 *   mount3DControls  — Perspective | Orthographic + X | Y | Z | ⟲ (3D only)
 *
 * Both subscribe to their respective state slices and stay in sync. The
 * snap buttons fire `onSnap('x'|'y'|'z'|'free')` so the caller can move
 * the camera; nothing about scene/camera lives in this module.
 */

const LEVEL_OPTIONS = [
  { value: 'individual', label: 'Ingredients' },
  { value: 'category',   label: 'Categories' },
  { value: 'meal',       label: 'Meals' },
];

// "Categories" can group by any of three identity fields; the Categories
// segment opens a menu of these instead of switching straight away.
const CATEGORY_GROUP_OPTIONS = [
  { value: 'food_group',  label: 'By food group' },
  { value: 'category',    label: 'By category' },
  { value: 'subcategory', label: 'By subcategory' },
];

const CAMERA_OPTIONS = [
  { value: 'perspective',  label: 'Perspective' },
  { value: 'orthographic', label: 'Orthographic' },
];

// `name` is the spoken label: a bare "X" or an arrow glyph says nothing
// about what the button does when it is read out of context.
const SNAP_OPTIONS = [
  { value: 'x',    label: 'X', name: 'Look along the X axis' },
  { value: 'y',    label: 'Y', name: 'Look along the Y axis' },
  { value: 'z',    label: 'Z', name: 'Look along the Z axis' },
  { value: 'free', label: '⟲', name: 'Default isometric view', title: 'Default isometric view' },
];

export function mountViewLevel(root, { state }) {
  if (!root) return;
  // Ingredients and Meals are plain segments. Categories is a menu button:
  // picking an item sets viewLevel='category' and categoryGroupBy together.
  root.innerHTML = `
    <div class="seg-group" role="group" aria-label="Display level">
      <button type="button" class="seg-btn" data-group="viewLevel" data-value="individual">Ingredients</button>
      <div class="seg-btn-dropdown" data-group="viewLevel" data-value="category">
        <button type="button" class="seg-btn seg-btn-category" aria-haspopup="menu" aria-expanded="false">
          <span class="seg-btn-label">Categories</span>
          <span class="seg-btn-chev" aria-hidden="true">▾</span>
        </button>
        <div class="seg-dropdown" role="menu" aria-label="Group categories by" hidden>
          ${CATEGORY_GROUP_OPTIONS.map(o => `
            <button type="button" class="seg-dropdown-item" role="menuitemradio"
                    aria-checked="false" data-group-by="${o.value}">
              ${o.label}
            </button>`).join('')}
        </div>
      </div>
      <button type="button" class="seg-btn" data-group="viewLevel" data-value="meal">Meals</button>
    </div>
  `;

  const dropdown    = root.querySelector('.seg-btn-dropdown');
  const dropdownBtn = root.querySelector('.seg-btn-category');
  const menu        = root.querySelector('.seg-dropdown');
  const labelEl     = root.querySelector('.seg-btn-label');

  /* Portal the menu to <body>. Nested inside the header it would be a
   * fixed descendant of the mobile header's overflow-scroll container,
   * which WebKit clips / mis-composites behind the WebGL canvas (the dot
   * map). As a body child at --z-overlay it paints above everything,
   * matching the search dropdown's proven pattern. */
  document.body.appendChild(menu);

  function openMenu() {
    // Position the fixed menu just below the Categories button. Done at
    // open-time because window resize / camera changes don't trigger a
    // re-layout for fixed elements.
    const rect = dropdownBtn.getBoundingClientRect();
    menu.hidden = false; // unhide first so offsetWidth is measurable
    // Clamp within the viewport so the menu never runs off the right edge
    // on a narrow screen (the header scrolls horizontally on mobile, so
    // the button can sit anywhere).
    const MARGIN = 8;
    const menuW = menu.offsetWidth || 160;
    const left = Math.max(MARGIN, Math.min(rect.left, window.innerWidth - menuW - MARGIN));
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top  = `${Math.round(rect.bottom + 4)}px`;
    dropdownBtn.setAttribute('aria-expanded', 'true');
  }
  function closeMenu() {
    menu.hidden = true;
    dropdownBtn.setAttribute('aria-expanded', 'false');
  }

  function categoryLabel() {
    const groupBy = state.get('categoryGroupBy') || 'category';
    const opt = CATEGORY_GROUP_OPTIONS.find(o => o.value === groupBy);
    // Strip the "By " prefix for the button itself; only the menu uses
    // the full "By X" phrasing.
    return opt ? opt.label.replace(/^By\s+/i, '').replace(/^./, c => c.toUpperCase()) : 'Categories';
  }

  function syncActive() {
    const viewLevel = state.get('viewLevel');
    root.querySelectorAll('[data-group="viewLevel"]').forEach(el => {
      const on = el.dataset.value === viewLevel;
      el.classList.toggle('is-active', on);
      // The Categories segment is a wrapper around its menu button; the
      // pressed state belongs on the button a screen reader lands on.
      const btn = el.matches('button') ? el : el.querySelector('.seg-btn-category');
      if (btn) btn.setAttribute('aria-pressed', String(on));
    });
    if (labelEl) {
      labelEl.textContent = viewLevel === 'category' ? categoryLabel() : 'Categories';
    }
    const groupBy = state.get('categoryGroupBy') || 'category';
    menu.querySelectorAll('.seg-dropdown-item').forEach(item => {
      const on = item.dataset.groupBy === groupBy;
      item.classList.toggle('is-active', on);
      item.setAttribute('aria-checked', String(on));
    });
  }

  // Flat buttons (Ingredients, Meals) just set viewLevel.
  root.addEventListener('click', (ev) => {
    const flatBtn = ev.target.closest('.seg-btn[data-group="viewLevel"]:not(.seg-btn-category)');
    if (flatBtn) {
      const value = flatBtn.dataset.value;
      if (value && state.get('viewLevel') !== value) state.set({ viewLevel: value });
      closeMenu();
      return;
    }
    // Categories button toggles the dropdown.
    if (ev.target.closest('.seg-btn-category')) {
      if (menu.hidden) openMenu(); else closeMenu();
      return;
    }
  });

  // The menu lives on <body> now, so its item clicks no longer bubble to
  // `root` — handle them on the menu itself. Picking an item commits both
  // viewLevel and categoryGroupBy.
  menu.addEventListener('click', (ev) => {
    const item = ev.target.closest('.seg-dropdown-item');
    if (!item) return;
    state.set({ viewLevel: 'category', categoryGroupBy: item.dataset.groupBy });
    closeMenu();
  });

  // Dismiss on outside click / Escape / viewport resize (the fixed
  // coords go stale once the button moves). The listener is on
  // pointerdown in the capture phase so that a re-render inside the menu
  // cannot detach ev.target before the containment check.
  document.addEventListener('pointerdown', (ev) => {
    if (!dropdown.contains(ev.target) && !menu.contains(ev.target)) closeMenu();
  }, true);
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') closeMenu();
  });
  window.addEventListener('resize', closeMenu);

  state.subscribe(s => s.viewLevel,         syncActive);
  state.subscribe(s => s.categoryGroupBy,   syncActive);
  syncActive();
}

export function mount3DControls(root, { state, onSnap }) {
  if (!root) return;
  root.innerHTML = `
    <div class="seg-group" role="group" aria-label="Camera projection">
      ${CAMERA_OPTIONS.map(o =>
        `<button type="button" class="seg-btn" data-group="cameraMode" data-value="${o.value}">${o.label}</button>`).join('')}
    </div>
    <div class="seg-group seg-group-snap" role="group" aria-label="Snap camera to axis">
      ${SNAP_OPTIONS.map(o =>
        `<button type="button" class="seg-btn seg-btn-snap" data-action="snap" data-value="${o.value}" aria-label="${o.name}"${o.title ? ` title="${o.title}"` : ''}>${o.label}</button>`).join('')}
    </div>
    <button type="button" class="seg-btn axis-labels-toggle" data-action="toggle-axis-labels"
            aria-label="Axis labels" aria-pressed="true"
            title="Hide axis labels (so they don't block dots)">
      <span aria-hidden="true">Aa</span>
    </button>
  `;
  /* The toggle keeps one spoken name ("Axis labels") and reports on / off
   * through aria-pressed. Its hover text says what a press will do, which
   * flips with the state and would make a confusing name ("Hide axis
   * labels, pressed"). */
  // "Filter by axis ranges" is not here on purpose: it lives in the Axes
  // panel, beside the per-axis pan/zoom controls it belongs with.

  function syncActive() {
    const cameraMode = state.get('cameraMode');
    root.querySelectorAll('.seg-btn[data-group="cameraMode"]').forEach(btn => {
      const on = btn.dataset.value === cameraMode;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    const labelsBtn = root.querySelector('.axis-labels-toggle');
    if (labelsBtn) {
      const visible = state.get('axisLabelsVisible') !== false;
      labelsBtn.classList.toggle('is-active', visible);
      labelsBtn.setAttribute('aria-pressed', String(visible));
      labelsBtn.title = visible
        ? 'Hide axis labels (so they don’t block dots)'
        : 'Show axis labels';
    }
  }

  root.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.seg-btn, .axis-labels-toggle');
    if (!btn) return;
    if (btn.dataset.action === 'snap') {
      onSnap?.(btn.dataset.value);
      return;
    }
    if (btn.dataset.action === 'toggle-axis-labels') {
      state.set({ axisLabelsVisible: !(state.get('axisLabelsVisible') !== false) });
      return;
    }
    const value = btn.dataset.value;
    if (value && state.get('cameraMode') !== value) state.set({ cameraMode: value });
  });

  state.subscribe(s => s.cameraMode,        syncActive);
  state.subscribe(s => s.axisLabelsVisible, syncActive);
  syncActive();
}
