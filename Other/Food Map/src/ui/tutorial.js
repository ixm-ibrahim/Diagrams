/* Guided tour.
 *
 * A short walk through the app: what it is for, the 3D map, the level and
 * unit switches, the filters, the axes, the color guide, the table and two
 * "try it" flows. A step can carry a checklist of things to try; Next, Back
 * and Skip work whether or not the checklist is done.
 *
 * The tour is a sandbox. Its slides switch views, clear filters and open
 * panels so that each demonstration starts from a known scene, and they ask
 * the user to change things as well. None of that may outlive the tour:
 *   - start() records the user's setup: the saved state (core/persistence.js)
 *     plus the few unsaved slices the slides overwrite;
 *   - end() puts it back, whichever way the tour ends;
 *   - while the tour is open, the copy saved in the browser and the URL hash
 *     are held at that setup, so a page closed, reloaded or discarded
 *     mid-tour comes back the way the user left it, not the way the tour did.
 * What the user made during the tour (meals, the day plan, typed targets and
 * carb limits) is not rolled back, and neither are the theme, the dietary
 * restrictions or what an import replaced: no slide touches those.
 *
 * When it runs:
 *   - localStorage `foodMap.tutorialSeen` = "1" means the tour was finished
 *     or dismissed; maybeAutoStart() then does nothing.
 *   - A browser that already holds saved settings (`foodMap.state.v1`)
 *     belongs to a returning user, who is not ambushed: the tour marks itself
 *     seen instead of starting.
 *   - "Reset settings" in the ⋯ menu clears both, so the tour runs again on
 *     the next load.
 *   - startTutorial(), or a `food-map:start-tutorial` event on document,
 *     starts it at any time, seen or not.
 *
 * Spotlight: four dim panels surround the target's rectangle and leave the
 * target itself visible and clickable; a pulsing ring traces it; the card
 * sits beside it, or in a corner when it would cover what the step needs.
 * A checklist step can point a pulsing dot at a DOM element or at one of
 * the 3D axis names, which is re-projected every frame so the dot follows
 * the camera.
 */

import { worldToClient } from '../scene/pointer-math.js';
/* A namespace import because savePersisted and USER_DATA_KEYS are not among
 * the names the other modules are promised: looked up when they are needed,
 * a missing one costs a safeguard instead of failing the whole page at load. */
import * as persistence from '../core/persistence.js';
import { isTypingTarget } from './shortcuts.js';

const { PERSISTABLE_KEYS, snapshotPersistable, applySnapshot } = persistence;

const LS_KEY = 'foodMap.tutorialSeen';

const RING_PADDING = 6;
const CARD_GAP     = 14;
const VIEWPORT_PAD = 12;
const MOBILE_BP    = 1150;

/* What the user made or typed in, rather than how the app is set up: the
 * meals and the day plan, and the numbers entered as targets and carb
 * limits. The tour never writes these, so whatever changes in them while it
 * is open is the user's own work and is not rolled back with the rest.
 * The theme and the dietary restrictions are kept for the same reason: no
 * slide touches them, so a change made during the tour can only be the
 * user's own. A restriction switched off again behind their back would
 * bring back exactly the foods they meant to hide. */
const KEPT_KEYS = [
  ...(persistence.USER_DATA_KEYS || ['userMeals', 'dayPlan']),
  'dayTargets', 'ketoSettings', 'theme', 'restrictions',
];

/* Raised by the ⋯ menu's "Import (replace everything)" (ui/config-menu.js)
 * with the keys it changed. Named here rather than imported: the menu
 * imports this module. */
const SETTINGS_REPLACED_EVENT = 'food-map:settings-replaced';

/* Slices the slides overwrite that are not, or have not always been, among
 * the saved keys: the flows clear the selection and any remix draft, and the
 * table step asks for a sort. They go back with the saved ones. */
const SESSION_KEYS = ['selectedIngredientId', 'mealDraft', 'tableSort'];

/* A subscriber may answer one restored slice by moving another (a unit
 * switch swaps the axes, a level change clears the selection, entering Score
 * mode opens the color guide), so one pass is not always enough. The cap only
 * stops two such reactions from fighting forever. */
const RESTORE_PASSES = 4;

/* Has to land after the app's own debounced save (300 ms after a change),
 * which would otherwise leave the tour's state as the saved copy. */
const GUARD_SAVE_MS = 400;

/* Things that close themselves on Escape. While one is showing, the key is
 * theirs and must not also end the tour. */
const ESCAPE_LAYERS = [
  '[role="menu"]', '[role="dialog"]', '[role="alertdialog"]', '[aria-modal="true"]',
  '.axis-picker', '.pick-menu', '.zoom-anchor-menu', '.config-modal', '.shortcut-help',
  '.profile-dropdown-panel',
].join(', ');

/* The ones among them that cover the whole page while they are open. */
const APP_MODALS = '[aria-modal="true"], .config-modal, .shortcut-help';

/* Where a key belongs to whatever it was pressed inside. Besides the layers
 * above this takes in the error notice, which answers Escape only while the
 * focus is in it: an Escape pressed anywhere else does not close it, so it
 * is no reason for that Escape to spare the tour. */
const KEY_OWNERS = `${ESCAPE_LAYERS}, .runtime-notice`;

/* Widgets that move through their own items with the arrow keys. */
const ARROW_KEY_WIDGETS =
  '[role="tablist"], [role="menu"], [role="menubar"], [role="listbox"], ' +
  '[role="radiogroup"], [role="tree"], [role="grid"], [role="toolbar"]';

/* Inputs that are pressed, not typed into. Ticking a row of the color guide
 * or of the ingredient list (both are steps of the tour) leaves the focus on
 * a checkbox, and the tour's keys should go on working from there. A radio is
 * left out on purpose: the arrow keys move between the radios of its group. */
const PRESS_ONLY_INPUTS = new Set(['checkbox', 'button', 'submit', 'reset', 'image']);

/* True when a key pressed on `target` is input for that control and must be
 * left to it. */
function takesTypedKeys(target) {
  if (!isTypingTarget(target)) return false;
  return !(target.tagName === 'INPUT' && PRESS_ONLY_INPUTS.has(target.type));
}

/* Where a checklist step points for a control inside a collapsible corner
 * panel (color guide, axes). While the panel is open the control exists, so
 * the dot sits on it; collapsed to a pill, the control is gone from the DOM,
 * so the dot sits on the pill and tells the user to open the panel first.
 * Read again every frame, so the dot hops as the panel opens or closes. */
function cornerTaskPoint(panelSel, expandSel, innerSel) {
  return () => {
    if (document.querySelector(innerSel)) return { dom: innerSel };
    if (document.querySelector(expandSel)) return { dom: expandSel };
    return { dom: panelSel };
  };
}

/* The same idea for a control inside a collapsible section of the left rail:
 * the section's header until the section is open, then the control. */
function railSectionPoint(sectionSel, innerSel) {
  return () => (document.querySelector(sectionSel)?.dataset.collapsed === 'true'
    ? { dom: `${sectionSel} .rail-section-toggle` }
    : { dom: innerSel });
}

/* One tour per page. mountTutorial() registers it here so that a caller with
 * no reference to it (a menu item, a help link) can still start it. */
let mountedTour = null;

/** Start the tour. Returns false when it is not mounted yet or is already open. */
export function startTutorial() {
  return mountedTour ? mountedTour.start() : false;
}

/** True while the tour is on screen. */
export function isTutorialOpen() {
  return mountedTour ? mountedTour.isOpen() : false;
}

export function mountTutorial({
  state,
  /* Getters rather than handles: the scene replaces its camera and its axis
   * sprites when it rebuilds. */
  getCamera = null,
  getCanvas = null,
  getAxisNameSprites = null,
  /* Supplied by the app for the "try it" flows, which need a scene with no
   * leftover filter in the way and, for one of them, an ingredient list with
   * nothing checked. */
  getAllIngredientIds = () => [],
  resetScene = () => {},
} = {}) {
  let root = null;
  let stepIdx = 0;
  let steps = [];
  let reposRAF = 0;      // persistent per-frame loop (ring + card + callouts)
  let calloutEls = [];   // reusable pool of indicator-dot DOM nodes
  let currentPoint = null; // active indicator source (spec | fn | array), resolved per frame
  let onResize = null;
  /* Mobile: the × collapses the tour to a slim bar (header + the current
   * step's instruction) instead of ending it — the full card eats most of
   * a phone screen, so the user needs a way to tuck it aside and actually
   * touch the controls behind it. Only "Skip tour" (in the expanded card)
   * ends the tour. The bar auto-advances its step text as checklist tasks
   * complete and surfaces a Next button once the slide is done. */
  let collapsed = false;
  /* Per-slide checklist. A slide may declare `tasks` (1–3 actions). They
   * gate sequentially — only the first not-yet-done task is "active" and
   * shows an on-screen indicator; later ones stay locked (greyed) until the
   * ones before them complete. Completion is detected two ways: a state-slice
   * predicate (`watch`+`equals`) / change (`changed`), or a DOM event (`dom`)
   * on a control, for actions whose state change is not one a task can watch
   * (Zoom to fit, turning and zooming the map, the table's Columns menu, the
   * AND / OR switch of the ingredient filter). */
  let taskDone = [];          // bool per task on the current slide
  let taskBaselines = [];     // snapshot for `changed` tasks (slide-entry value)
  let taskStateUnsubs = [];   // global state subscriptions (set up in start)
  let taskDomCleanup = [];    // per-slide DOM listener removers
  /* The user's setup while a tour is open (see recordSetup); null otherwise. */
  let setup = null;
  let guardUnsubs = [];
  let guardTimer = 0;
  /* True only on the slide where the tour itself has unchecked every
   * ingredient (see watchEmptyViewDialog). */
  let tourEmptiedView = false;
  let emptyDialogWatch = null;

  function maybeAutoStart() {
    const seen = safeRead(LS_KEY) === '1';
    if (seen) return;
    /* If the user already has a persisted config blob, treat them as
     * an existing user and silently mark the tour seen. The tour is
     * for first-timers; surprising returning users would be rude. */
    if (safeRead('foodMap.state.v1')) {
      markSeen();
      return;
    }
    // Wait for the boot overlay to actually be gone — it has a ~220 ms
    // fade-out and sits at z-index 10000, well above the tutorial. Poll
    // briefly with a hard timeout so we never block forever.
    const t0 = performance.now();
    function tryStart() {
      const overlay = document.getElementById('boot-overlay');
      const cleared = !overlay || overlay.hidden ||
        getComputedStyle(overlay).display === 'none';
      if (cleared || performance.now() - t0 > 2000) { start(); return; }
      setTimeout(tryStart, 60);
    }
    setTimeout(tryStart, 240);
  }

  function start() {
    if (root) return false; // already open
    stepIdx = 0;
    collapsed = false;
    // Before the first slide: rendering it already closes panels.
    recordSetup();
    watchEmptyViewDialog();
    steps = buildSteps();
    buildDom();
    wireTaskStateWatchers();
    renderStep();
    /* A persistent rAF loop keeps the spotlight ring, dim panels, card, and
     * indicator dots aligned with their targets EVERY frame. The bottom-right
     * Axes / Color-guide panels reflow when one collapses, the left rail and
     * table appear/disappear, the camera orbits — a one-shot measurement goes
     * stale immediately. Re-measuring per frame is cheap while a modal tour
     * is up and self-corrects against any layout. */
    startLiveLoop();
    onResize = () => scheduleReposition();
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    /* On window, capture phase: ahead of every other key listener on the
     * page. onKey decides whether a key belongs to something else by looking
     * at what is open, so it has to look before that something closes itself
     * on the same key press. */
    window.addEventListener('keydown', onKey, true);
    // Mobile: fade the card whenever the user reaches past it to touch the
    // app (orbit/pinch the map, drag a slider, etc.) so the live result is
    // visible under the instructions. See onGlobalPointerDown.
    document.addEventListener('pointerdown', onGlobalPointerDown, true);
    return true;
  }

  /* While the expanded card is up on a phone, the moment the user starts a
   * gesture anywhere that ISN'T the card or the collapsed bar, fade the
   * card out (it covers most of the screen) so they can watch the map /
   * rail react. It snaps back when the finger lifts. The card's dim panels
   * are already pointer-events:none on task slides, so the gesture itself
   * lands on the app underneath regardless. */
  function onGlobalPointerDown(ev) {
    if (!root || collapsed || !isMobile()) return;
    const card = root.querySelector('.tutorial-card');
    const bar  = root.querySelector('.tutorial-collapsed');
    if (card && card.contains(ev.target)) return;
    if (bar && bar.contains(ev.target)) return;
    root.classList.add('is-interacting');
    const clear = () => {
      if (root) root.classList.remove('is-interacting');
      document.removeEventListener('pointerup', clear, true);
      document.removeEventListener('pointercancel', clear, true);
    };
    document.addEventListener('pointerup', clear, true);
    document.addEventListener('pointercancel', clear, true);
  }

  function end({ markAsSeen = true } = {}) {
    if (!root) return;
    if (markAsSeen) markSeen();
    if (onResize) {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
      onResize = null;
    }
    window.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onGlobalPointerDown, true);
    document.body.classList.remove('tutorial-target-in-header');
    stopLiveLoop();
    calloutEls = [];
    currentPoint = null;
    for (const un of taskStateUnsubs) { try { un(); } catch {} }
    taskStateUnsubs = [];
    teardownTaskDom();
    taskDone = [];
    taskBaselines = [];
    tourEmptiedView = false;
    if (emptyDialogWatch) {
      emptyDialogWatch.disconnect();
      emptyDialogWatch = null;
    }
    root.classList.add('is-leaving');
    const node = root;
    root = null;
    setTimeout(() => { try { node.remove(); } catch {} }, 180);
    // Last, with the checklist watchers already gone: putting the setup back
    // changes most of the slices they listen to.
    const restrictionsAtStart = setup ? setup.restrictions : undefined;
    const imported = setup ? setup.imported : false;
    if (putSetupBack()) {
      const restrictionsKept = state && restrictionsAtStart !== undefined
        && JSON.stringify(state.get('restrictions')) !== restrictionsAtStart;
      announceRestored({ restrictionsKept, imported });
    }
  }

  /* The app answers a view that its filters have emptied with a "nothing
   * matches" dialog that waits for an OK. On the slide where the tour itself
   * unchecks every ingredient, and says so on its card, that dialog would sit
   * in the middle of the map asking the user to confirm something they did
   * not do. It is answered for them, but only while the list is still the way
   * the tour left it: once they have checked something, an empty view is
   * their own result and the dialog is theirs to read. */
  function watchEmptyViewDialog() {
    const dialog = document.getElementById('empty-filter');
    if (!dialog || !state || typeof MutationObserver !== 'function') return;
    emptyDialogWatch = new MutationObserver(() => {
      if (!tourEmptiedView || dialog.hidden) return;
      const unchecked = ((state.get('ingredientFilter') || {}).excludedIds || []).length;
      if (unchecked < getAllIngredientIds().length) return;
      const ok = dialog.querySelector('.empty-filter-ok');
      if (ok) ok.click();
    });
    emptyDialogWatch.observe(dialog, { attributes: true, attributeFilter: ['hidden'] });
  }

  /* ---- The user's setup: recorded at start, put back at end ---- */

  function recordSetup() {
    if (!state) return;
    const snapshot = snapshotPersistable(state) || {};
    const keys = PERSISTABLE_KEYS.filter(key => !KEPT_KEYS.includes(key));
    for (const key of SESSION_KEYS) {
      if (!keys.includes(key)) keys.push(key);
    }
    const values = {};
    const json = {};
    for (const key of keys) {
      // The snapshot leaves an unset slice out. It is recorded as unset, so
      // that it is cleared again if something sets it during the tour.
      values[key] = key in snapshot ? snapshot[key] : state.get(key);
      json[key] = JSON.stringify(values[key]);
    }
    const header = document.querySelector('.app-header');
    const search = ingredientSearchBox();
    setup = {
      keys, values, json,
      version: snapshot.version,
      hash: window.location.hash,
      headerScroll: header ? header.scrollLeft : 0,
      railSections: Array.from(document.querySelectorAll('.left-rail .rail-section'))
        .map(section => ({ section, collapsed: section.dataset.collapsed === 'true' })),
      ingredientSearch: search ? search.value : '',
      restrictions: JSON.stringify(state.get('restrictions')),
      imported: false,
    };
    for (const key of PERSISTABLE_KEYS) {
      guardUnsubs.push(state.subscribe(s => s[key], scheduleGuardSave));
    }
    window.addEventListener('pagehide', saveSetup);
    document.addEventListener(SETTINGS_REPLACED_EVENT, adoptReplacedSettings);
  }

  /* An import made while the tour is open is the user's own act: what it
   * changed becomes part of the setup the tour puts back, instead of being
   * undone with the tour's changes. */
  function adoptReplacedSettings(ev) {
    if (!setup || !state) return;
    const keys = ev && ev.detail && Array.isArray(ev.detail.keys) ? ev.detail.keys : [];
    for (const key of keys) {
      if (!setup.keys.includes(key)) continue;
      setup.values[key] = state.get(key);
      setup.json[key] = JSON.stringify(setup.values[key]);
    }
    setup.imported = true;
    scheduleGuardSave();
  }

  /* The recorded value of one slice. State slices are replaced, not edited
   * in place, so the recorded object is normally still intact; the JSON copy
   * stands in for one that was edited after all. */
  function recorded(key) {
    const value = setup.values[key];
    const json = setup.json[key];
    if (JSON.stringify(value) === json) return value;
    return json === undefined ? undefined : JSON.parse(json);
  }

  function driftedSlices() {
    const patch = {};
    for (const key of setup.keys) {
      if (JSON.stringify(state.get(key)) !== setup.json[key]) patch[key] = recorded(key);
    }
    return patch;
  }

  /* Returns true when anything had to be put back. */
  function restoreSetup() {
    let restored = false;
    for (let pass = 0; pass < RESTORE_PASSES; pass++) {
      const patch = driftedSlices();
      if (Object.keys(patch).length === 0) return restored;
      restored = true;
      // applySnapshot carries the saved slices. Whatever still differs after
      // it (the unsaved slices, and anything a subscriber moved while it
      // reacted) is set directly on the passes that follow.
      if (pass === 0) applySnapshot(state, { version: setup.version, ...patch });
      else state.set(patch);
    }
    const left = Object.keys(driftedSlices());
    if (left.length > 0) {
      // eslint-disable-next-line no-console
      console.warn('[food-map] tour: could not put back ' + left.join(', '));
    }
    return restored;
  }

  function putSetupBack() {
    if (!setup) return false;
    clearTimeout(guardTimer);
    guardTimer = 0;
    for (const off of guardUnsubs) off();
    guardUnsubs = [];
    window.removeEventListener('pagehide', saveSetup);
    document.removeEventListener(SETTINGS_REPLACED_EVENT, adoptReplacedSettings);
    try {
      const restored = restoreSetup();
      for (const { section, collapsed: was } of setup.railSections) {
        if (section.isConnected) setSectionCollapsed(section, was);
      }
      const header = document.querySelector('.app-header');
      if (header && header.scrollLeft !== setup.headerScroll) header.scrollLeft = setup.headerScroll;
      /* One flow points at the ingredient list's search box. Whatever was
       * typed there would go on narrowing that list after the tour; the list
       * follows the box through its input event. */
      const search = ingredientSearchBox();
      if (search && search.value !== setup.ingredientSearch) {
        search.value = setup.ingredientSearch;
        search.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return restored;
    } finally {
      setup = null;
    }
  }

  function ingredientSearchBox() {
    return document.querySelector('#section-ingredient .ingredient-filter-search');
  }

  /* The state as it will be once the tour has ended: the recorded setup laid
   * over whatever else is live, so the user's meals and plan are read as they
   * are now. */
  function setupView() {
    return {
      get(key) {
        if (key === undefined) {
          const all = { ...state.get() };
          for (const k of setup.keys) all[k] = recorded(k);
          return all;
        }
        return Object.prototype.hasOwnProperty.call(setup.json, key) ? recorded(key) : state.get(key);
      },
    };
  }

  /* The app saves on every change, and while the tour is open what it saves
   * is the tour's cleared filters and switched views. Writing the recorded
   * setup over that keeps the saved copy the user's own, so a page closed,
   * reloaded or discarded mid-tour reopens as they left it. */
  function saveSetup() {
    if (!setup) return;
    keepHash();
    if (typeof persistence.savePersisted !== 'function') return;
    try {
      // Weighed against the page's own record, so that a list or a restriction
      // another tab saved a moment ago is merged in rather than written over.
      persistence.savePersisted(setupView(), { syncWith: state });
    } catch {
      /* Only a safeguard: end() puts the setup back without it. */
    }
  }

  function scheduleGuardSave() {
    clearTimeout(guardTimer);
    guardTimer = setTimeout(saveSetup, GUARD_SAVE_MS);
  }

  /* The app mirrors the nutrient ranges, the mode and the unit into the URL
   * hash, and reads a hash back over the saved copy when the page is opened
   * from a link, a bookmark or a typed address (not on a plain reload). Left
   * alone, the address would describe the tour's ranges for as long as the
   * tour is open: copied or bookmarked then, or the tab closed and its
   * address opened again, it would bring the tour's ranges back. */
  function keepHash() {
    if (!setup || window.location.hash === setup.hash) return;
    try {
      history.replaceState(history.state, '',
        window.location.pathname + window.location.search + setup.hash);
    } catch {
      /* A sandboxed page may refuse; the saved copy is still guarded. */
    }
  }

  /* A rail section's open or closed state lives on its data-collapsed
   * attribute (the rail's own "Collapse all" writes it the same way); the
   * toggle's aria-expanded and chevron follow whoever writes it. */
  function setSectionCollapsed(section, isCollapsed) {
    if ((section.dataset.collapsed === 'true') === isCollapsed) return;
    section.dataset.collapsed = String(isCollapsed);
    const toggle  = section.querySelector('.rail-section-toggle');
    const chevron = section.querySelector('.rail-section-chevron');
    if (toggle)  toggle.setAttribute('aria-expanded', String(!isCollapsed));
    if (chevron) chevron.textContent = isCollapsed ? '▸' : '▾';
  }

  /* ---- Keys ---- */

  function onKey(ev) {
    if (!root || ev.defaultPrevented) return;
    // Combinations are the browser's: Alt+Left is "back", not "previous step".
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const target = ev.target;
    /* The listener hears every key press on the page so that the keys work
     * wherever the focus is, which also puts it in front of every control. A
     * key meant for a text field, a select or a slider is left to it. */
    if (takesTypedKeys(target)) return;
    const within = (selector) => !!(target && typeof target.closest === 'function' && target.closest(selector));
    // So is a key pressed inside an open menu, dialog or popup of the app's.
    if (within(KEY_OWNERS) && !root.contains(target)) return;
    /* A modal of the app's opens over the tour (the shortcut help, which the
     * last step suggests, and the import dialog). Until it has closed, no key
     * is meant for the tour underneath it. */
    if (showing(APP_MODALS)) return;
    switch (ev.key) {
      case 'Escape':
        if (escapeBelongsElsewhere()) return;
        ev.preventDefault();
        /* The key press stops here. Listeners further along clear the
         * selection and close the phone's filter drawer on Escape, and by the
         * time they ran, those would be the selection and the drawer that
         * end() has just put back. */
        ev.stopPropagation();
        end();
        break;
      case 'ArrowRight':
      case 'ArrowLeft':
        // A held key repeats, and would run through the whole tour.
        if (ev.repeat || within(ARROW_KEY_WIDGETS)) return;
        ev.preventDefault();
        if (ev.key === 'ArrowRight') next(); else back();
        break;
      case 'Enter':
        // Enter presses whatever has the focus, the tour's own Back and Skip
        // included. It only means "next" while nothing has.
        if (ev.repeat || (target !== document.body && target !== document.documentElement)) return;
        ev.preventDefault();
        next();
        break;
      default:
    }
  }

  /* Escape closes the topmost thing first. While the detail panel, the phone's
   * filter drawer or a popup is open, the app closes that with the same key
   * press, and the tour stays; only an Escape with nothing else to close ends
   * it. */
  function escapeBelongsElsewhere() {
    if (state) {
      if (state.get('selectedIngredientId') != null) return true;
      if (isMobile() && state.get('leftRailOpen')) return true;
    }
    return showing(ESCAPE_LAYERS);
  }

  /* True while something that matches `selector`, other than the tour's own
   * card, is on screen. A closed menu or dialog stays in the page, hidden, so
   * being in the document is not enough. */
  function showing(selector) {
    for (const el of document.querySelectorAll(selector)) {
      if (!root.contains(el) && el.getClientRects().length > 0) return true;
    }
    return false;
  }

  function next() {
    if (stepIdx >= steps.length - 1) { end(); return; }
    stepIdx += 1;
    renderStep();
  }
  function back() {
    if (stepIdx <= 0) return;
    stepIdx -= 1;
    renderStep();
  }

  /* --- Mobile collapse/expand --- */

  function collapse() {
    if (!root || collapsed) return;
    collapsed = true;
    root.classList.add('is-collapsed');
    updateCollapsedBar();
    // Only the card is hidden (CSS). The dim panels + ring stay so the
    // highlight remains, but the dims go pointer-events:none (CSS) so the
    // app behind is fully touchable; the live loop keeps everything tracking.
    scheduleReposition();
  }

  function expand() {
    if (!root || !collapsed) return;
    collapsed = false;
    root.classList.remove('is-collapsed');
    /* Not renderStep(): that would run the slide's beforeShow again (which
     * resets the scene and the filters) and start its checklist over, so
     * tucking the card away and bringing it back would cost the user their
     * progress on the slide. The card still holds the slide (it was only
     * hidden by CSS); the checklist, the dot and the spotlight are refreshed. */
    renderTasksUI();
    updateTaskIndicator();
    scheduleReposition();
  }

  /* The collapsed bar's Next opens the next slide as a full card, because a
   * new slide has to be read before it can be acted on. On the last slide it
   * finishes the tour. */
  function collapsedNext() {
    if (stepIdx >= steps.length - 1) { end(); return; }
    collapsed = false;
    root.classList.remove('is-collapsed');
    next();
  }

  // Whether the current slide is "done" — every checklist task complete,
  // or the slide has no tasks at all (welcome / wrap-up / pure-info).
  function slideComplete() {
    const tasks = (steps[stepIdx] && steps[stepIdx].tasks) || [];
    if (tasks.length === 0) return true;
    return firstIncompleteIndex() >= tasks.length;
  }

  function updateCollapsedBar() {
    if (!root) return;
    const bar = root.querySelector('.tutorial-collapsed');
    if (!bar) return;
    const step = steps[stepIdx];
    const tasks = (step && step.tasks) || [];
    const progEl = bar.querySelector('.tutorial-collapsed-progress');
    const stepEl = bar.querySelector('.tutorial-collapsed-step');
    const nextBtn = bar.querySelector('.tutorial-collapsed-next');

    if (progEl) progEl.textContent = `${stepIdx + 1}/${steps.length}`;

    let stepText;
    if (tasks.length === 0) {
      // No checklist — show the slide title as the "current step".
      stepText = step ? step.title : '';
    } else {
      const idx = firstIncompleteIndex();
      stepText = idx < tasks.length
        ? tasks[idx].label
        : 'Step complete';
    }
    if (stepEl) stepEl.textContent = stepText;

    if (nextBtn) {
      const done = slideComplete();
      nextBtn.hidden = !done;
      nextBtn.textContent = (step && step.isLast) ? 'Finish' : 'Next →';
    }
  }

  /* Mobile only. When a slide spotlights a control in the (horizontally-
   * scrolling) header, the sticky "Food Map" + ☰ cluster can sit on top of
   * the very button the slide wants tapped — so hide that cluster for the
   * duration of those slides (body class → CSS). Also bring the target into
   * view ONCE if it's currently scrolled off-screen, without pinning the
   * strip (the user can still swipe it afterwards; the ring re-measures and
   * follows). Called from renderStep after beforeShow. */
  function updateHeaderForStep(step) {
    const headerEl = document.querySelector('.app-header');
    if (!isMobile() || !headerEl) {
      document.body.classList.remove('tutorial-target-in-header');
      return;
    }
    const tgt = effectiveTarget(step);
    const selectors = tgt ? (Array.isArray(tgt) ? tgt : [tgt]) : [];
    const inHeader = selectors
      .map(s => document.querySelector(s))
      .filter(el => el && headerEl.contains(el));
    document.body.classList.toggle('tutorial-target-in-header', inHeader.length > 0);
    if (!inHeader.length) {
      /* No header control spotlighted on this slide. Return the strip to
       * its start so controls that an earlier header slide scrolled away
       * come back — most importantly the 3D / Table toggle, which the table
       * slide tells the user to use and which would otherwise sit under the
       * sticky ☰ + title cluster. */
      if (headerEl.scrollLeft !== 0) headerEl.scrollLeft = 0;
      return;
    }
    // Measure AFTER toggling the class so the hidden cluster's reflow is
    // accounted for, then scroll into view only if currently clipped.
    const hRect = headerEl.getBoundingClientRect();
    let minL = Infinity, maxR = -Infinity;
    for (const el of inHeader) {
      const rc = el.getBoundingClientRect();
      minL = Math.min(minL, rc.left  - hRect.left + headerEl.scrollLeft);
      maxR = Math.max(maxR, rc.right - hRect.left + headerEl.scrollLeft);
    }
    const viewL = headerEl.scrollLeft;
    const viewR = headerEl.scrollLeft + headerEl.clientWidth;
    if (minL < viewL || maxR > viewR) {
      headerEl.scrollLeft = Math.max(0, (minL + maxR) / 2 - headerEl.clientWidth / 2);
    }
  }

  function buildSteps() {
    /* `sectionStates` names the collapsible corner panels a slide wants open
     * or closed; panels it does not name are left alone. The axes panel and
     * the color guide stay closed until the slide that explains them, so
     * they do not compete with the card. */
    const SECTIONS_DEFAULT = { axisControlsOpen: false, legendOpen: false };

    /* The narrow layout has a ☰ drawer and a bottom sheet where the wide one
     * has docked side panels; that follows the width. The gestures follow the
     * pointer instead: a laptop window narrow enough for the drawer still has
     * a mouse, and a tablet wide enough for the side panels has none. Both
     * are read once, when the steps are built. */
    const mob = isMobile();
    const touch = hasTouchPointer();
    const panel = mob ? 'the ☰ panel' : 'the left panel';

    /* Controls mounted by other parts of the app. A step only describes one
     * that is on the page, so the text cannot run ahead of the build. */
    const ketoSlot = document.getElementById('keto-view-slot');
    const hasKetoView    = !!(ketoSlot && ketoSlot.childElementCount > 0);
    const hasMealSources = !!railSectionTitled(/^meal sources\b/i);
    const hasToday       = !!railSectionTitled(/^(today|day plan)\b/i);

    const show3d = () => {
      if (state && state.get('view') !== '3d') state.set({ view: '3d' });
    };
    /* For the slides that send the user to the left panel. A phone keeps it
     * in a drawer that every slide starts by closing; on a desktop the user
     * may have collapsed it before starting the tour again. */
    const showLeftPanel = () => {
      if (state && !state.get('leftRailOpen')) state.set({ leftRailOpen: true });
    };
    /* A flow starts from a scene with nothing left over from an earlier
     * slide, with every rail section closed so the dot can point at the one
     * section the flow uses, and with the rail itself on screen. */
    const startFlow = () => {
      resetScene();
      collapseLeftRailSections();
      show3d();
      showLeftPanel();
    };

    return [
      {
        target: null,
        title: 'Welcome to Food Map',
        body:
          'Food Map helps you find foods and meals by their nutrients, see the ' +
          'net carbs in a serving and whether a food fits the way you eat, and ' +
          (hasToday ? 'build meals and add up a day.' : 'build your own meals.'),
        bullets: [
          'Each food is a dot in a 3D space. Where it sits shows three ' +
            'nutrients you choose, and the corner marked "Best" is where all ' +
            'three are at their best.',
        ],
        tip: (touch ? 'Next' : 'Next, or the → key,') + ' walks through the ' +
             'basics. The tour switches a few views and filters as it goes; ' +
             'when it ends, however it ends, your own setup comes back.',
        sectionStates: SECTIONS_DEFAULT,
      },
      {
        target: '#canvas-container',
        title: 'The 3D map',
        body:
          'Each dot is one food, category or meal, and its color shows the ' +
          'kind of food. ' +
          (touch
            ? 'Drag with one finger to turn the map and pinch to zoom. Tap a dot'
            : 'Drag to turn the map and scroll to zoom. Click a dot') +
          ' to open its details in ' +
          (mob ? 'the panel that slides up from the bottom' : 'the right panel') +
          ': every nutrient, net carbs included.',
        tip: (touch ? 'Tap' : 'Click') + ' an axis name to put a different nutrient on that axis.',
        prefer: 'center',
        // Card pinned out of the way so the whole map stays clickable.
        cardCorner: 'bottom-left',
        // Highlight only the 3D view, not the header bar above it (the canvas
        // sits behind the fixed header).
        clampBelowHeader: true,
        sectionStates: SECTIONS_DEFAULT,
        // The whole map is the target, so these gestures need no point dot —
        // the spotlight ring already frames where to act.
        // A touch screen zooms with a pinch (no 'wheel' event fires), so the separate
        // scroll-to-zoom task can't settle there — fold it into the orbit
        // task and use touch verbs.
        tasks: touch ? [
          { label: 'Drag to turn the map; pinch to zoom', dom: { event: 'pointerdown', sel: '#canvas-container' } },
          { label: 'Tap a dot to open its details', changed: s => s.selectedIngredientId },
        ] : [
          { label: 'Drag to turn the map', dom: { event: 'pointerdown', sel: '#canvas-container' } },
          { label: 'Scroll to zoom in and out', dom: { event: 'wheel', sel: '#canvas-container' } },
          { label: 'Click a dot to open its details', changed: s => s.selectedIngredientId },
        ],
        beforeShow: show3d,
      },
      {
        /* One spotlight over neighbouring controls: together they answer
         * "what am I plotting, and in which unit?". The Keto view slot sits
         * beside them and is skipped while it is empty. */
        target: ['#view-level', '#unit-toggle-slot', '#keto-view-slot'],
        title: 'Ingredients, categories, meals',
        body:
          'Plot single ingredients, the average of a whole category such as ' +
          '"Poultry", or meals. The switch beside it shows every number per ' +
          '100g or per serving.',
        bullets: [
          'A meal is either a recipe with gram quantities or an estimate ' +
            'from category averages.' +
            (hasMealSources
              ? ` At the Meals level, "Meal sources" in ${panel} picks which ` +
                'kinds are shown; the corpus patterns, which are estimates, ' +
                'start switched off.'
              : ''),
          hasKetoView &&
            'Keto view shows everything per serving, puts net carbs, fat and ' +
            'protein on the axes and keeps only what fits your carb limits ' +
            '(the ▾ beside it sets them). Press it again to get your own ' +
            'view back.',
        ].filter(Boolean),
        prefer: 'bottom',
        // The dim panels let clicks through, so the dots can be tried while
        // the spotlight is on the level switch.
        canvasInteractive: true,
        sectionStates: SECTIONS_DEFAULT,
        tasks: [
          { label: 'Switch to the Meals level', point: { dom: '#view-level' },
            watch: s => s.viewLevel, equals: 'meal' },
          { label: 'Switch between per 100g and per serving', point: { dom: '#unit-toggle-slot' },
            changed: s => s.nutrientUnit },
          hasKetoView &&
            { label: 'Press Keto view, then press it again to come back', point: { dom: '#keto-view-slot' },
              changed: s => s.ketoView },
        ].filter(Boolean),
      },
      {
        target: '#rail-left',
        title: 'Filters',
        body:
          (mob ? 'This panel (the ☰ button, top left)' : 'The left panel') +
          ' holds the filters, and they all combine. Dietary restrictions ' +
          'hides what you do not eat. Nutrient thresholds has a slider for ' +
          'each nutrient: drag its ends to keep only what falls inside your ' +
          'range.',
        bullets: [
          '"Profile presets" in that section are shortcuts: Keto and Low-carb ' +
            'switch on a rule, the others set a slider.',
          'Filter hides what is out of range. Score also colors what is left ' +
            'from green to red by how well it fits the sliders you moved.',
          'Every active filter shows as a chip at the bottom left; the × on ' +
            'a chip switches it off.',
        ],
        // Worded for after the tour: what is set during it is put back at
        // the end, so "saved" would not hold for the slider just dragged.
        // A restriction is the exception (KEPT_KEYS), and says so.
        tip: 'A dietary restriction you switch on here stays on. The rest is ' +
             'put back when the tour ends; after the tour, whatever you set ' +
             'is saved in this browser and survives a reload.',
        prefer: 'right',
        sectionStates: SECTIONS_DEFAULT,
        tasks: [
          { label: 'Drag a nutrient slider to narrow its range',
            point: railSectionPoint('#section-thresholds', '#section-thresholds .threshold-row'),
            changed: s => (s.nutrientUnit === 'serving' ? s.thresholdsServing : s.thresholds) },
          { label: 'Switch the mode between Filter and Score',
            point: railSectionPoint('#section-thresholds', '#section-thresholds .threshold-modes'),
            changed: s => s.thresholdMode },
        ],
        beforeShow: () => {
          showLeftPanel();
          show3d();
        },
      },
      {
        target: '#axis-controls',
        title: 'Axes and Zoom to fit',
        body:
          'The Axes panel, bottom right, pans and zooms each axis. When ' +
          'filters leave the dots bunched in one corner, "Zoom to fit" ' +
          'stretches the axes around what is still visible.',
        tip: '"Filter by axis ranges" turns the current axis windows into ' +
             'nutrient thresholds. The X / Y / Z buttons in the header look ' +
             'straight down one axis.',
        prefer: 'left',
        // The color guide stays closed here; it has its own slide.
        sectionStates: { axisControlsOpen: true, legendOpen: false },
        tasks: [
          // The dot sits on the three axis names; once one is clicked and the
          // picker opens it hops to the Nutrient dropdown, and back if the
          // picker is closed without a choice.
          // Watches only WHICH nutrients are on the axes: "Zoom to fit"
          // changes each axis's window, so keying off the whole axes object
          // would let the second step complete this one.
          { label: 'Click any axis name, then pick a different nutrient',
            point: () => (document.querySelector('.axis-picker:not([hidden])')
              ? { dom: '.axis-picker .axis-picker-nutrient' }
              : [{ axisIndex: 0 }, { axisIndex: 1 }, { axisIndex: 2 }]),
            changed: s => (s.axes || []).map(a => a && a.nutrient).join('|') },
          { label: 'Click "Zoom to fit" to frame the visible dots',
            point: cornerTaskPoint('#axis-controls', '#axis-controls .axis-controls-expand',
              '#axis-controls [data-action="fit-visible"]'),
            dom: { event: 'click', sel: '#axis-controls [data-action="fit-visible"]' } },
        ],
        beforeShow: show3d,
      },
      {
        target: '#legend',
        title: 'Color guide',
        body:
          'The Color guide (the "Legend" button, bottom right) is the key to ' +
          'the dot colors and can hide groups. It has two schemes:',
        bullets: [
          'A/P/D mixes red for animal, green for plant and blue for dairy, so ' +
            'a meal with meat and cheese comes out magenta.',
          'Food group gives each food group one color, which makes a single ' +
            'group easy to spot.',
          'Uncheck a row to hide that group on the map and in the table.',
        ],
        prefer: 'left',
        // The axes panel closes again so the two do not share the corner.
        sectionStates: { axisControlsOpen: false, legendOpen: true },
        // This slide has the user hide groups, so the reset of hidden groups
        // that every other slide does must not run here.
        keepLegend: true,
        tasks: [
          { label: 'Switch the color scheme (A/P/D or Food group)',
            point: cornerTaskPoint('#legend', '#legend .legend-expand', '#legend .legend-scheme'),
            changed: s => s.colorScheme },
          { label: 'Hide a group by unchecking its row',
            point: cornerTaskPoint('#legend', '#legend .legend-expand', '#legend .legend-item'),
            changed: s => s.legendHidden },
        ],
        beforeShow: () => {
          show3d();
          // Score mode tints the dots by score and replaces the color guide
          // with its own scale, so the guide would have nothing to show.
          if (state && state.get('thresholdMode') === 'score') {
            state.set({ thresholdMode: 'filter' });
            showToast('Switched off Score mode so the color guide shows.');
          }
        },
      },
      {
        target: '#table-container',
        title: 'Or as a table',
        body:
          'The same items as a table. Click a column heading to sort by it. ' +
          '"Columns" shows or hides columns and sets how much each nutrient ' +
          'counts towards the Score column. Every filter still applies.',
        bullets: [
          'On meal rows, "recipe" marks a recipe with gram quantities and ' +
            '"est." an estimate.',
        ],
        tip: 'The 3D / Table switch in the header brings the map back.',
        // Card bottom-right so it never covers the Columns button or the
        // sortable headers (both along the top of the table).
        cardCorner: 'bottom-right',
        sectionStates: SECTIONS_DEFAULT,
        tasks: [
          { label: 'Sort by a column (for example Protein)',
            point: { dom: '.data-table thead .data-th-btn' },
            changed: s => s.tableSort },
          { label: 'Open the Columns menu', point: { dom: '.table-columns-btn' },
            dom: { event: 'click', sel: '.table-columns-btn' } },
        ],
        // Put the user in the table so the steps act on what's highlighted.
        beforeShow: () => {
          if (state && state.get('view') !== 'table') state.set({ view: 'table' });
        },
      },
      /* Two guided flows: checklists the user works through, each step
       * unlocking the next. */
      {
        target: null,
        title: 'Try it: meals that fit your nutrients',
        body:
          'The most common use: find meals that match a nutrient target. Do ' +
          'the steps in order; each one unlocks the next, and the pulsing dot ' +
          'shows where to click.',
        tasks: [
          { label: 'Switch to the Meals level', point: { dom: '#view-level' },
            watch: s => s.viewLevel, equals: 'meal' },
          { label: "Raise a nutrient's minimum on a slider",
            point: railSectionPoint('#section-thresholds', '#section-thresholds .threshold-row'),
            changed: s => (s.nutrientUnit === 'serving' ? s.thresholdsServing : s.thresholds) },
          { label: 'Switch the mode to Score to rank the meals by fit',
            point: railSectionPoint('#section-thresholds', '#section-thresholds .threshold-modes'),
            watch: s => s.thresholdMode, equals: 'score' },
        ],
        tip: 'The meals that remain are colored from green to red by how well ' +
             'they fit the sliders you moved. Open one to see what is in it.',
        // Bottom-right keeps the header level toggle and the left rail clear.
        cardCorner: 'bottom-right',
        sectionStates: SECTIONS_DEFAULT,
        beforeShow: startFlow,
      },
      {
        target: null,
        title: 'Try it: meals from ingredients you have',
        body:
          'Have a few ingredients and want ideas? The tour has unchecked ' +
          'every ingredient for now. Check the ones you have in "Filter by ' +
          'ingredient" and the map narrows to the meals that use them.',
        tasks: [
          { label: 'Switch to the Meals level', point: { dom: '#view-level' },
            watch: s => s.viewLevel, equals: 'meal' },
          // The dot sits on the search box once the section is open: searching
          // is the quick way to find an ingredient in the long tree.
          { label: 'Check the ingredients you have',
            point: railSectionPoint('#section-ingredient', '#section-ingredient .ingredient-filter-search'),
            changed: s => s.ingredientFilter },
          { label: 'Choose AND (uses all of them) or OR (uses any)',
            point: { dom: '#section-ingredient .filter-match-toggle' },
            dom: { event: 'click', sel: '.filter-match-toggle' } },
        ],
        tip: 'The switches above the list decide whether a meal needs every ' +
             'checked ingredient or just one, and whether it may contain others.',
        // Bottom-right keeps the header level toggle and the left rail clear.
        cardCorner: 'bottom-right',
        sectionStates: SECTIONS_DEFAULT,
        beforeShow: () => {
          startFlow();
          // Nothing checked to begin with, so that checking what you have is
          // the only step it takes.
          if (state) {
            tourEmptiedView = true;
            state.set({ ingredientFilter: { excludedIds: getAllIngredientIds() } });
          }
        },
      },
      {
        // Centered, no spotlight: there are no steps here, so nothing to
        // point at.
        target: null,
        title: "You're set",
        body: 'A few more things worth knowing:',
        bullets: [
          'The search box in the header looks through the level you are on: ' +
            'foods, categories or meals.',
          `Build your own meals under "Your meals" in ${panel}` +
            (hasToday
              ? ', and add foods and meals to "Today" to total a day against your targets.'
              : '.'),
          'Open a meal to see what is in it. A recipe can be copied to "Your ' +
            'meals" and changed there; an estimate has Remix, which swaps ' +
            'its parts.',
          'The ⋯ menu exports and imports your meals and settings, resets the ' +
            'settings, and starts this tour again.',
          !touch && 'Press ? for the keyboard shortcuts.',
        ].filter(Boolean),
        tip: '"Got it" closes the tour and puts your own filters and view back.',
        isLast: true,
        sectionStates: SECTIONS_DEFAULT,
        beforeShow: () => {
          // The last flow leaves every ingredient unchecked, which empties
          // the map behind this card.
          resetScene();
          show3d();
        },
      },
    ];
  }

  function buildDom() {
    root = document.createElement('div');
    root.className = 'tutorial';
    root.innerHTML = `
      <div class="tutorial-dim tutorial-dim-top"    data-tutorial-advance="0"></div>
      <div class="tutorial-dim tutorial-dim-right"  data-tutorial-advance="0"></div>
      <div class="tutorial-dim tutorial-dim-bottom" data-tutorial-advance="0"></div>
      <div class="tutorial-dim tutorial-dim-left"   data-tutorial-advance="0"></div>
      <div class="tutorial-ring" aria-hidden="true"></div>
      <div class="tutorial-card" role="dialog" aria-live="polite" aria-labelledby="tutorial-title">
        <div class="tutorial-meta">
          <span class="tutorial-progress"></span>
          <button class="tutorial-skip-x" type="button" aria-label="End tour">×</button>
        </div>
        <h3 class="tutorial-title" id="tutorial-title"></h3>
        <p class="tutorial-body"></p>
        <ul class="tutorial-bullets" hidden></ul>
        <ol class="tutorial-tasks" hidden></ol>
        <p class="tutorial-tip" hidden></p>
        <div class="tutorial-dots" aria-hidden="true"></div>
        <div class="tutorial-actions">
          <button class="btn tutorial-skip"  type="button">Skip tour</button>
          <span class="tutorial-actions-spacer"></span>
          <button class="btn tutorial-back"  type="button">Back</button>
          <button class="btn btn-primary tutorial-next" type="button">Next →</button>
        </div>
      </div>
      <div class="tutorial-collapsed" role="region" aria-label="Guided tour (collapsed)">
        <div class="tutorial-collapsed-text">
          <span class="tutorial-collapsed-title">
            Guided tour <span class="tutorial-collapsed-progress muted"></span>
          </span>
          <span class="tutorial-collapsed-step"></span>
        </div>
        <button class="btn btn-primary tutorial-collapsed-next" type="button" hidden>Next →</button>
        <button class="tutorial-collapsed-expand" type="button"
                aria-label="Expand the tour" title="Expand the tour">⤢</button>
      </div>
    `;
    document.body.appendChild(root);

    root.querySelector('.tutorial-next').addEventListener('click', next);
    root.querySelector('.tutorial-back').addEventListener('click', back);
    root.querySelector('.tutorial-skip').addEventListener('click', () => end());
    // Mobile: × tucks the tour into the collapsed bar instead of ending it.
    // Desktop keeps the original dismiss behavior.
    root.querySelector('.tutorial-skip-x').addEventListener('click', () => {
      if (isMobile()) collapse(); else end();
    });
    root.querySelector('.tutorial-collapsed-expand').addEventListener('click', expand);
    root.querySelector('.tutorial-collapsed-next').addEventListener('click', collapsedNext);

    // Dim panels swallow clicks so the user can't accidentally interact
    // with the app outside the highlighted target. They don't advance —
    // Next / Back / Skip are the only controls.
    root.querySelectorAll('.tutorial-dim').forEach(panel => {
      panel.addEventListener('click', (ev) => ev.stopPropagation());
    });
  }

  function renderStep() {
    if (!root) return;
    const step = steps[stepIdx];
    const card  = root.querySelector('.tutorial-card');
    const title = root.querySelector('.tutorial-title');
    const body  = root.querySelector('.tutorial-body');
    const tip   = root.querySelector('.tutorial-tip');
    const prog  = root.querySelector('.tutorial-progress');
    const back  = root.querySelector('.tutorial-back');
    const nextB = root.querySelector('.tutorial-next');
    const skip  = root.querySelector('.tutorial-skip');
    const dots  = root.querySelector('.tutorial-dots');

    /* Per-slide section states (axes panel + color guide) are applied
     * BEFORE beforeShow so the slide's own beforeShow can still override
     * them. */
    if (state && step.sectionStates) {
      for (const [key, want] of Object.entries(step.sectionStates)) {
        if (state.get(key) !== want) state.set({ [key]: want });
      }
    }

    /* Mobile: start every slide with the floating corner panels (color
     * guide, axes, active filters) AND the left filter drawer collapsed.
     * They eat the small screen, and the per-slide auto-open from
     * sectionStates above is disorienting on a phone — instead the
     * checklist's smart callout dot points at the relevant pill/section so
     * the user opens it themselves. This also gives each slide a clean
     * slate (nothing left open from the previous slide). Slides that
     * genuinely need the drawer (thresholds, the use-case flows) reopen it
     * in their beforeShow below, which runs AFTER this. */
    if (state && isMobile()) {
      const patch = {};
      for (const k of ['legendOpen', 'axisControlsOpen', 'activeFiltersOpen', 'leftRailOpen']) {
        if (state.get(k) !== false) patch[k] = false;
      }
      if (Object.keys(patch).length) state.set(patch);
    }

    /* Mobile: the × isn't a dismiss — it tucks the tour into the top bar.
     * Label it so the user knows where it's going. Desktop keeps the plain
     * close ×. (Set every render since the breakpoint can change on resize.) */
    const skipX = root.querySelector('.tutorial-skip-x');
    if (skipX) {
      if (isMobile()) {
        skipX.innerHTML = 'Hide <span aria-hidden="true">▴</span>';
        skipX.setAttribute('aria-label', 'Hide the tour (collapses to the top)');
        skipX.classList.add('is-hide');
      } else {
        skipX.textContent = '×';
        skipX.setAttribute('aria-label', 'End tour');
        skipX.classList.remove('is-hide');
      }
    }

    /* Unless this slide is the color guide (which has the user hide groups),
     * clear any hidden legend rows so the scene isn't mysteriously empty on
     * a later slide. */
    if (state && !step.keepLegend) {
      const lh = state.get('legendHidden') || {};
      if ((lh.rgb && lh.rgb.length) || (lh.food_group && lh.food_group.length)) {
        state.set({ legendHidden: { rgb: [], food_group: [] } });
      }
    }

    // Only the slide that empties the view sets it again, in its beforeShow.
    tourEmptiedView = false;
    if (step.beforeShow) {
      try { step.beforeShow(); } catch {}
    }

    /* Slides that want clicks to pass through to the app (e.g. "click a
     * dot", or any slide with a checklist) get pointer-events: none on the
     * dim panels via this root-level class. */
    const hasTasks = Array.isArray(step.tasks) && step.tasks.length > 0;
    root.classList.toggle('is-canvas-interactive', !!step.canvasInteractive || hasTasks);

    /* (Re)initialise this slide's checklist. initTasksForStep also
     * (re)builds the on-screen indicator — pointing at the active task, or
     * the slide's static callouts when it has none. */
    initTasksForStep(step);

    title.textContent = step.title;
    body.textContent  = step.body;
    const bullets = root.querySelector('.tutorial-bullets');
    bullets.innerHTML = '';
    if (Array.isArray(step.bullets) && step.bullets.length > 0) {
      bullets.hidden = false;
      for (const b of step.bullets) {
        const li = document.createElement('li');
        li.textContent = b;
        bullets.appendChild(li);
      }
    } else {
      bullets.hidden = true;
    }
    if (step.tip) {
      tip.hidden = false;
      tip.textContent = step.tip;
    } else {
      tip.hidden = true;
      tip.textContent = '';
    }
    prog.textContent  = `${stepIdx + 1} of ${steps.length}`;
    back.disabled     = stepIdx === 0;
    nextB.textContent = step.isLast ? 'Got it' : 'Next →';
    skip.hidden       = !!step.isLast;

    // Dot indicator
    dots.innerHTML = '';
    for (let i = 0; i < steps.length; i++) {
      const d = document.createElement('span');
      d.className = 'tutorial-dot' + (i === stepIdx ? ' is-active' : '');
      dots.appendChild(d);
    }

    card.classList.remove('is-centered');
    root.classList.toggle('is-centered', !step.target);

    updateHeaderForStep(step);
    updateCollapsedBar();
    scheduleReposition();
  }

  function startLiveLoop() {
    stopLiveLoop();
    const tick = () => {
      if (!root) return;
      reposition();
      positionCallouts();
      // Checked per frame rather than on a timer: the app rewrites the hash
      // on its own delay, and this must win whatever that delay is.
      keepHash();
      reposRAF = requestAnimationFrame(tick);
    };
    reposRAF = requestAnimationFrame(tick);
  }
  function stopLiveLoop() {
    if (reposRAF) { cancelAnimationFrame(reposRAF); reposRAF = 0; }
  }
  // Immediate one-shot (render / resize / scroll) — the live loop keeps it
  // aligned thereafter.
  function scheduleReposition() {
    if (root) reposition();
  }

  function reposition() {
    if (!root) return;

    /* The collapse affordance is a mobile convenience; if the viewport grew
     * back to desktop while collapsed, re-expand. */
    if (collapsed && !isMobile()) { expand(); return; }

    /* When collapsed we keep the spotlight (dim panels + ring) so the
     * highlighted region stays highlighted and the user can still see —
     * and, on interactive task slides, touch — what the step is about. Only
     * the big card is hidden (via CSS), replaced by the slim top bar. So
     * the positioning below runs in BOTH states; the card just isn't
     * visible while collapsed. */
    const step = steps[stepIdx];
    const ring = root.querySelector('.tutorial-ring');
    const card = root.querySelector('.tutorial-card');
    const dimTop    = root.querySelector('.tutorial-dim-top');
    const dimRight  = root.querySelector('.tutorial-dim-right');
    const dimBottom = root.querySelector('.tutorial-dim-bottom');
    const dimLeft   = root.querySelector('.tutorial-dim-left');

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const tgt = effectiveTarget(step);

    if (!tgt) {
      // No spotlight — single full-screen dim. A cardCorner keeps the card
      // out of the way of the controls the slide's tasks point at; otherwise
      // center it.
      ring.hidden = true;
      Object.assign(dimTop.style,    fullPanel());
      Object.assign(dimRight.style,  hiddenPanel());
      Object.assign(dimBottom.style, hiddenPanel());
      Object.assign(dimLeft.style,   hiddenPanel());
      if (step.cardCorner) {
        card.classList.remove('is-centered');
        pinCardToCorner(card, step.cardCorner, vw, vh);
      } else {
        card.classList.add('is-centered');
        centerCard(card, vw, vh);
      }
      return;
    }

    /* `target` may be a string OR an array of strings. Array form
     * unions the bounding rects so a single
     * spotlight can span two adjacent header controls (the
     * Ingredients/Categories/Meals toggle and the per-100g/serving
     * toggle, in particular). Missing selectors are skipped; if none
     * resolve, fall back to centered. */
    const selectors = Array.isArray(tgt) ? tgt : [tgt];
    const els = selectors.map(sel => document.querySelector(sel)).filter(Boolean);
    /* The header is a horizontal-scroll strip on mobile; we bring a
     * spotlighted header control into view ONCE per slide (updateHeaderForStep,
     * called from renderStep) rather than re-centering every frame here —
     * the latter pinned scrollLeft and made the strip impossible to swipe.
     * The ring/dims below re-measure each frame, so they still follow the
     * target as the user scrolls it around. */
    const rects = [];
    for (const el of els) {
      const rc = el.getBoundingClientRect();
      if (rc.width === 0 && rc.height === 0) continue;
      rects.push(rc);
    }
    if (rects.length === 0) {
      // Target missing (e.g. element conditionally rendered). Fall back
      // to full-screen dim; keep the card in its corner if pinned, else
      // center it.
      ring.hidden = true;
      Object.assign(dimTop.style,    fullPanel());
      Object.assign(dimRight.style,  hiddenPanel());
      Object.assign(dimBottom.style, hiddenPanel());
      Object.assign(dimLeft.style,   hiddenPanel());
      if (step.cardCorner) {
        card.classList.remove('is-centered');
        pinCardToCorner(card, step.cardCorner, vw, vh);
        return;
      }
      card.classList.add('is-centered');
      centerCard(card, vw, vh);
      return;
    }
    // Union the rects into a single DOMRect-ish struct.
    let uTop    = Infinity, uLeft   = Infinity;
    let uBottom = -Infinity, uRight = -Infinity;
    for (const rc of rects) {
      if (rc.top    < uTop)    uTop    = rc.top;
      if (rc.left   < uLeft)   uLeft   = rc.left;
      if (rc.bottom > uBottom) uBottom = rc.bottom;
      if (rc.right  > uRight)  uRight  = rc.right;
    }
    const r = { top: uTop, left: uLeft, bottom: uBottom, right: uRight };
    /* Clamp the rect to the viewport. An off-screen rail or a rect
     * that's wider than the viewport produces a useless cutout
     * otherwise. */
    let   t = Math.max(0, Math.min(vh, r.top    - RING_PADDING));
    const b = Math.max(0, Math.min(vh, r.bottom + RING_PADDING));
    /* The canvas spans the full viewport BEHIND the fixed header (.app-main is
     * inset:0), so a raw #canvas-container rect would put the header inside the
     * spotlight. clampBelowHeader pushes the cutout's top below the header so
     * only the 3D view is highlighted. */
    if (step.clampBelowHeader) {
      const header = document.querySelector('.app-header');
      if (header) t = Math.min(b, Math.max(t, header.getBoundingClientRect().bottom));
    }
    const l = Math.max(0, Math.min(vw, r.left   - RING_PADDING));
    const ri= Math.max(0, Math.min(vw, r.right  + RING_PADDING));

    Object.assign(dimTop.style, {
      display: 'block', left: '0px', top: '0px',
      width:  vw + 'px', height: t + 'px',
    });
    Object.assign(dimBottom.style, {
      display: 'block', left: '0px', top: b + 'px',
      width:  vw + 'px', height: Math.max(0, vh - b) + 'px',
    });
    Object.assign(dimLeft.style, {
      display: 'block', left: '0px', top: t + 'px',
      width:  l + 'px', height: Math.max(0, b - t) + 'px',
    });
    Object.assign(dimRight.style, {
      display: 'block', left: ri + 'px', top: t + 'px',
      width:  Math.max(0, vw - ri) + 'px', height: Math.max(0, b - t) + 'px',
    });

    ring.hidden = false;
    Object.assign(ring.style, {
      left:   l + 'px',
      top:    t + 'px',
      width:  Math.max(0, ri - l) + 'px',
      height: Math.max(0, b - t) + 'px',
    });

    card.classList.remove('is-centered');
    if (step.cardCorner) {
      // Pin to a fixed corner regardless of the target — used where the
      // target-relative card would cover another control the slide needs.
      pinCardToCorner(card, step.cardCorner, vw, vh);
    } else {
      placeCard(card, { l, t, r: ri, b }, step.prefer || 'bottom', vw, vh);
    }
  }

  /* Center the card in the viewport. The card is position:absolute inside a
   * full-screen fixed overlay that does NOT itself center, and the entrance
   * animation uses `transform`, so CSS transform-centering would fight it —
   * hence explicit left/top like pinCardToCorner (matches the "Layout JS still
   * sets left/top" note on the .is-centered CSS rule). Used by the welcome and
   * wrap-up slides (target null, no cardCorner). */
  function centerCard(card, vw, vh) {
    card.style.right = '';
    card.style.bottom = '';
    const cw = Math.min(360, vw - VIEWPORT_PAD * 2);
    card.style.width = cw + 'px';
    const ch = card.offsetHeight || 200;
    card.style.left = Math.max(VIEWPORT_PAD, (vw - cw) / 2) + 'px';
    card.style.top  = Math.max(VIEWPORT_PAD, (vh - ch) / 2) + 'px';
  }

  /* Pin the card to a screen corner: '{top|bottom}-{left|center|right}'. */
  function pinCardToCorner(card, corner, vw, vh) {
    card.style.left = '';
    card.style.top = '';
    card.style.right = '';
    card.style.bottom = '';
    const cw = Math.min(360, vw - VIEWPORT_PAD * 2);
    card.style.width = cw + 'px';
    const ch = card.offsetHeight || 200;
    const isTop = corner.startsWith('top');
    card.style.top = (isTop ? VIEWPORT_PAD : Math.max(VIEWPORT_PAD, vh - ch - VIEWPORT_PAD)) + 'px';
    if (corner.endsWith('center')) {
      card.style.left = Math.max(VIEWPORT_PAD, (vw - cw) / 2) + 'px';
    } else if (corner.endsWith('right')) {
      card.style.left = Math.max(VIEWPORT_PAD, vw - cw - VIEWPORT_PAD) + 'px';
    } else {
      card.style.left = VIEWPORT_PAD + 'px';
    }
  }

  /* ---- Checklist ---- */

  /* The slices a checklist step can key off. state.subscribe reports a
   * change only in what its selector returns, so there is no "anything
   * changed" subscription to lean on: a step that watches a slice not listed
   * here would never notice it change. */
  const TASK_WATCH_SLICES = [
    s => s.viewLevel, s => s.nutrientUnit,
    s => s.thresholds, s => s.thresholdsServing, s => s.thresholdMode,
    s => s.colorScheme, s => s.legendHidden,
    s => s.tableSort, s => s.selectedIngredientId, s => s.axes,
    s => s.ingredientFilter, s => s.ketoView,
  ];
  function wireTaskStateWatchers() {
    if (!state) return;
    for (const sel of TASK_WATCH_SLICES) {
      taskStateUnsubs.push(state.subscribe(sel, () => checkTasks()));
    }
  }

  function firstIncompleteIndex() {
    const idx = taskDone.findIndex(d => !d);
    return idx === -1 ? taskDone.length : idx;
  }

  /* The element the spotlight ring frames. Slides with an explicit `target`
   * keep framing it. Checklist slides with no target (the "try it" flows)
   * ring the ACTIVE step's DOM point instead, so the blue
   * border wraps the left rail / right panel / header control for the step
   * you're on — and moves to the next as you complete each. Axis-anchored
   * points (3D sprites) have no DOM rect, so those fall back to no ring. */
  function effectiveTarget(step) {
    if (step && step.target) return step.target;
    const tasks = (step && step.tasks) || [];
    if (tasks.length > 0) {
      const idx = firstIncompleteIndex();
      const active = idx < tasks.length ? tasks[idx] : null;
      // Ring the first DOM-anchored point of the active step (axis-only
      // points have no DOM rect, so they get a dot but no ring).
      for (const s of resolvePoints(active && active.point)) {
        if (s && s.dom) return s.dom;
      }
    }
    return null;
  }

  function teardownTaskDom() {
    for (const c of taskDomCleanup) { try { c(); } catch {} }
    taskDomCleanup = [];
  }

  function initTasksForStep(step) {
    teardownTaskDom();
    const tasks = (step && step.tasks) || [];
    taskDone = tasks.map(() => false);
    const st = state ? state.get() : null;
    taskBaselines = tasks.map(t => (typeof t.changed === 'function' && st) ? t.changed(st) : undefined);

    // DOM-event tasks: delegated on document (capture) so they fire even for
    // controls created after the slide opens (e.g. the table Columns button).
    tasks.forEach((t, i) => {
      if (!t.dom) return;
      const handler = (ev) => {
        if (firstIncompleteIndex() !== i) return;      // gated: not its turn
        if (!(ev.target && ev.target.closest && ev.target.closest(t.dom.sel))) return;
        taskDone[i] = true;
        renderTasksUI(); updateTaskIndicator(); checkTasks();
      };
      document.addEventListener(t.dom.event, handler, true);
      taskDomCleanup.push(() => document.removeEventListener(t.dom.event, handler, true));
    });

    renderTasksUI();
    updateTaskIndicator();
    // A watch/equals task can be satisfied the moment the slide opens — settle.
    checkTasks();
  }

  function checkTasks() {
    if (!root) return;
    const step = steps[stepIdx];
    const tasks = (step && step.tasks) || [];
    // Guard: beforeShow can mutate state (firing this) before initTasksForStep
    // has reset taskDone to the new slide's length. Skip until they match.
    if (tasks.length === 0 || taskDone.length !== tasks.length) return;
    const st = state ? state.get() : null;
    let changed = false;
    for (let i = 0; i < tasks.length; i++) {
      if (taskDone[i]) continue;
      const t = tasks[i];
      let done = false;
      if (st) {
        if (typeof t.watch === 'function') done = t.watch(st) === t.equals;
        else if (typeof t.changed === 'function') done = t.changed(st) !== taskBaselines[i];
      }
      if (done) { taskDone[i] = true; changed = true; continue; }
      break; // first not-done active task (DOM tasks settle via their handler)
    }
    if (changed) { renderTasksUI(); updateTaskIndicator(); }
  }

  function renderTasksUI() {
    if (!root) return;
    const wrap = root.querySelector('.tutorial-tasks');
    if (!wrap) return;
    const tasks = (steps[stepIdx] && steps[stepIdx].tasks) || [];
    if (tasks.length === 0) { wrap.hidden = true; wrap.innerHTML = ''; return; }
    wrap.hidden = false;
    const active = firstIncompleteIndex();
    wrap.innerHTML = '';
    tasks.forEach((t, i) => {
      const li = document.createElement('li');
      li.className = 'tutorial-task ' +
        (taskDone[i] ? 'is-done' : i === active ? 'is-active' : 'is-locked');
      const mark = document.createElement('span');
      mark.className = 'tutorial-task-mark';
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = taskDone[i] ? '✓' : String(i + 1);
      const label = document.createElement('span');
      label.className = 'tutorial-task-label';
      label.textContent = t.label;
      li.appendChild(mark);
      li.appendChild(label);
      wrap.appendChild(li);
    });
    wrap.classList.toggle('is-complete', active >= tasks.length);
  }

  // The on-screen indicator follows the active task; with no tasks it falls
  // back to the slide's static callouts.
  function updateTaskIndicator() {
    const step = steps[stepIdx];
    const tasks = (step && step.tasks) || [];
    if (tasks.length > 0) {
      // Show the ACTIVE step's indicator. Its `point` may resolve to several
      // dots (e.g. one per axis) and move/change as the UI changes.
      const idx = firstIncompleteIndex();
      const active = idx < tasks.length ? tasks[idx] : null;
      currentPoint = active ? active.point : null;
    } else {
      currentPoint = (step && step.callouts) || null;
    }
    // Keep the collapsed bar's step text + Next button in sync as tasks
    // complete (this runs on every task-state change).
    updateCollapsedBar();
    /* Re-sync the header for the now-active task: on the use-case flows the
     * focus moves from a header control (e.g. "Switch to the Meals level"
     * → #view-level) onto the left rail, so the ☰/title cluster should
     * reappear and the strip reset once the header step is done. */
    updateHeaderForStep(step);
    positionCallouts();
  }

  /* Resolve an indicator source into a flat array of specs. A source can be:
   *   - a spec object: { dom: '<selector>' } | { axisIndex: 0|1|2 }
   *   - a function returning a spec OR an array of specs (re-run each frame,
   *     so a "smart" dot tracks moving targets AND the count can change —
   *     e.g. 3 axis labels collapsing to 1 picker dropdown, or a section
   *     header that becomes a slider once expanded)
   *   - an array of any of the above */
  function resolvePoints(src) {
    if (!src) return [];
    let p = src;
    if (typeof p === 'function') { try { p = p(); } catch { return []; } }
    if (!p) return [];
    const arr = Array.isArray(p) ? p : [p];
    const out = [];
    for (let el of arr) {
      if (typeof el === 'function') { try { el = el(); } catch { el = null; } }
      if (el) out.push(el);
    }
    return out;
  }

  /* Position the indicator dots every frame (driven by the live loop). The
   * current point source is resolved fresh so dots track moving DOM targets /
   * orbiting axis sprites and a changing dot count; the node pool grows as
   * needed and unused nodes are hidden. */
  function positionCallouts() {
    if (!root) return;
    const specs = resolvePoints(currentPoint);
    while (calloutEls.length < specs.length) {
      const node = document.createElement('div');
      node.className = 'tutorial-callout';
      root.appendChild(node);
      calloutEls.push(node);
    }
    const camera = typeof getCamera === 'function' ? getCamera() : null;
    const canvas = typeof getCanvas === 'function' ? getCanvas() : null;
    const sprites = typeof getAxisNameSprites === 'function'
      ? getAxisNameSprites() : null;
    /* A dot whose target lies under the card would sit on the card's own
     * text and point at something that cannot be reached there. It comes
     * back once the card is out of the way: collapsed to its bar, or faded
     * while the user reaches past it. */
    const cardInTheWay = !collapsed && !root.classList.contains('is-interacting');
    const cover = cardInTheWay ? root.querySelector('.tutorial-card').getBoundingClientRect() : null;
    const underCard = (x, y) => !!cover && cover.width > 0
      && x >= cover.left && x <= cover.right && y >= cover.top && y <= cover.bottom;
    for (let i = 0; i < calloutEls.length; i++) {
      const node = calloutEls[i];
      const spec = i < specs.length ? specs[i] : null;
      if (!spec) { node.hidden = true; continue; }
      // Where the middle of the dot goes: the target's top right corner, or
      // the axis name itself.
      let x;
      let y;
      if (spec.dom) {
        const el = document.querySelector(spec.dom);
        if (!el) { node.hidden = true; continue; }
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) { node.hidden = true; continue; }
        x = rect.right + 1;
        y = rect.top + 1;
      } else if (typeof spec.axisIndex === 'number') {
        if (!camera || !canvas || !sprites || !sprites[spec.axisIndex]) {
          node.hidden = true; continue;
        }
        ({ x, y } = worldToClient(sprites[spec.axisIndex].position, camera, canvas));
        /* An axis name is clicked on the canvas. From most angles a panel
         * lies over one of the three (the Axes panel, which the slide that
         * points at the names opens itself), and a dot there would point at
         * the panel's own buttons. */
        if (Number.isFinite(x) && Number.isFinite(y) && document.elementFromPoint(x, y) !== canvas) {
          node.hidden = true; continue;
        }
      }
      if (!Number.isFinite(x) || !Number.isFinite(y) || underCard(x, y)) {
        node.hidden = true; continue;
      }
      node.hidden = false;
      node.style.left = `${Math.round(x - 9)}px`;
      node.style.top  = `${Math.round(y - 9)}px`;
    }
  }

  function placeCard(card, rect, prefer, vw, vh) {
    // Reset
    card.style.left = '';
    card.style.top  = '';
    card.style.right = '';
    card.style.bottom = '';

    const cw = Math.min(360, vw - VIEWPORT_PAD * 2);
    card.style.width = cw + 'px';
    const ch = card.offsetHeight || 200;

    const spaceBelow = vh - rect.b - CARD_GAP;
    const spaceAbove = rect.t - CARD_GAP;
    const spaceRight = vw - rect.r - CARD_GAP;
    const spaceLeft  = rect.l - CARD_GAP;

    let placement = prefer;
    // Auto-fallback: if preferred placement doesn't fit, pick whatever does.
    if (placement === 'center') {
      // Use centered placement.
      card.style.left = Math.max(VIEWPORT_PAD, (vw - cw) / 2) + 'px';
      card.style.top  = Math.max(VIEWPORT_PAD, (vh - ch) / 2) + 'px';
      return;
    }
    if (placement === 'bottom' && spaceBelow < ch + VIEWPORT_PAD) {
      placement = spaceAbove >= ch + VIEWPORT_PAD ? 'top'
        : spaceRight >= cw + VIEWPORT_PAD ? 'right'
        : spaceLeft  >= cw + VIEWPORT_PAD ? 'left'
        : 'center';
    }
    if (placement === 'top' && spaceAbove < ch + VIEWPORT_PAD) {
      placement = spaceBelow >= ch + VIEWPORT_PAD ? 'bottom'
        : spaceRight >= cw + VIEWPORT_PAD ? 'right'
        : spaceLeft  >= cw + VIEWPORT_PAD ? 'left'
        : 'center';
    }
    if (placement === 'right' && spaceRight < cw + VIEWPORT_PAD) {
      placement = spaceLeft  >= cw + VIEWPORT_PAD ? 'left'
        : spaceBelow >= ch + VIEWPORT_PAD ? 'bottom'
        : spaceAbove >= ch + VIEWPORT_PAD ? 'top'
        : 'center';
    }
    if (placement === 'left' && spaceLeft < cw + VIEWPORT_PAD) {
      placement = spaceRight >= cw + VIEWPORT_PAD ? 'right'
        : spaceBelow >= ch + VIEWPORT_PAD ? 'bottom'
        : spaceAbove >= ch + VIEWPORT_PAD ? 'top'
        : 'center';
    }
    if (placement === 'bottom-left') {
      // Card anchored under a top-right element (e.g. config menu).
      placement = 'bottom';
      if (spaceBelow < ch + VIEWPORT_PAD) placement = 'top';
      const right = Math.max(VIEWPORT_PAD, vw - rect.r);
      card.style.right = right + 'px';
      card.style.top   = (placement === 'bottom' ? rect.b + CARD_GAP : Math.max(VIEWPORT_PAD, rect.t - ch - CARD_GAP)) + 'px';
      return;
    }

    if (placement === 'center') {
      card.style.left = Math.max(VIEWPORT_PAD, (vw - cw) / 2) + 'px';
      card.style.top  = Math.max(VIEWPORT_PAD, (vh - ch) / 2) + 'px';
      return;
    }

    if (placement === 'bottom') {
      const left = clamp(rect.l, VIEWPORT_PAD, vw - cw - VIEWPORT_PAD);
      card.style.left = left + 'px';
      card.style.top  = (rect.b + CARD_GAP) + 'px';
    } else if (placement === 'top') {
      const left = clamp(rect.l, VIEWPORT_PAD, vw - cw - VIEWPORT_PAD);
      card.style.left = left + 'px';
      card.style.top  = Math.max(VIEWPORT_PAD, rect.t - ch - CARD_GAP) + 'px';
    } else if (placement === 'right') {
      const top = clamp(rect.t, VIEWPORT_PAD, vh - ch - VIEWPORT_PAD);
      card.style.left = (rect.r + CARD_GAP) + 'px';
      card.style.top  = top + 'px';
    } else if (placement === 'left') {
      const top = clamp(rect.t, VIEWPORT_PAD, vh - ch - VIEWPORT_PAD);
      card.style.left = Math.max(VIEWPORT_PAD, rect.l - cw - CARD_GAP) + 'px';
      card.style.top  = top + 'px';
    }
  }

  function fullPanel()   { return { display: 'block', left: '0px', top: '0px', width: '100vw', height: '100vh' }; }
  function hiddenPanel() { return { display: 'none' }; }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function isMobile() { return matchMedia(`(max-width: ${MOBILE_BP}px)`).matches; }
  function hasTouchPointer() { return matchMedia('(pointer: coarse)').matches; }

  /* Each flow sends the user to one section of the left rail, so it starts
   * with all of them closed and the dot on the header of the one to open. */
  function collapseLeftRailSections() {
    document.querySelectorAll('.left-rail .rail-section[data-collapsed="false"]')
      .forEach(section => setSectionCollapsed(section, true));
  }

  /* A section of the left rail, found by its title: the sections mounted by
   * other modules are only known here by the name the user sees. */
  function railSectionTitled(pattern) {
    for (const title of document.querySelectorAll('.left-rail .rail-section-title')) {
      if (pattern.test((title.textContent || '').trim())) return title.closest('.rail-section');
    }
    return null;
  }

  /* A short notice for when a slide changes something by itself (the color
   * guide step switching Score mode off so that the colors show). */
  function showToast(msg) {
    if (!root) return;
    const toast = document.createElement('div');
    toast.className = 'tutorial-toast';
    toast.textContent = msg;
    root.appendChild(toast);
    setTimeout(() => { try { toast.classList.add('is-leaving'); } catch {} }, 2600);
    setTimeout(() => { try { toast.remove(); } catch {} }, 3000);
  }

  /* Said once the tour is gone, so that filters the user watched being
   * cleared a moment ago do not come back unexplained. It hangs off <body>
   * because the tour's own node is already on its way out. */
  function announceRestored({ restrictionsKept = false, imported = false } = {}) {
    document.querySelectorAll('.tutorial-toast-after').forEach(old => old.remove());
    const note = document.createElement('div');
    note.className = 'tutorial-toast tutorial-toast-after';
    note.setAttribute('role', 'status');
    // What stayed is named, so that "back as they were" is not read as
    // covering it too.
    const kept = [];
    if (imported) kept.push('what you imported');
    if (restrictionsKept) kept.push('the dietary restrictions you set');
    note.textContent = kept.length
      ? `Tour closed. The tour's changes to your filters and view are undone; ${kept.join(' and ')} ${kept.length === 1 && imported ? 'stays' : 'stay'}.`
      : 'Tour closed. Your filters and view are back as they were.';
    document.body.appendChild(note);
    setTimeout(() => note.classList.add('is-leaving'), 3600);
    setTimeout(() => note.remove(), 4000);
  }

  function markSeen() { try { localStorage.setItem(LS_KEY, '1'); } catch {} }

  /* The ⋯ menu's "Show the tour again" calls startTutorial(); this event is
   * the way in for code that cannot import this module, and the menu's
   * fallback when startTutorial is missing. */
  document.addEventListener('food-map:start-tutorial', () => { start(); });

  maybeAutoStart();

  mountedTour = { start, end, isOpen: () => root !== null };
  return mountedTour;
}

function safeRead(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
