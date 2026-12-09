/* The ⋯ menu in the header.
 *
 * Besides the tour and the cookbook link it holds everything that moves the
 * user's saved state in or out of this browser. Each label says what the
 * action covers, because the differences are the kind that lose work when
 * misread: an export carries meals and settings, one import replaces both,
 * the other only adds meals, and a reset clears settings but keeps meals.
 */

import {
  exportJson, importJson, inspectImport, mergeUserMeals,
  clearPersisted, pauseAutoSave, IMPORT_MODES, PERSISTABLE_KEYS,
} from '../core/persistence.js';
import { DIETARY_RESTRICTIONS } from '../core/restrictions.js';
import { setKetoView } from './keto-view.js';
/* A namespace import: startTutorial is looked up when the item is chosen, so
 * a tour module without that export still loads, and the item falls back to
 * the event the tour listens for. A named import of a missing export would
 * stop the whole page from loading. */
import * as tutorial from './tutorial.js';

/* The cookbook is one page that sits beside the Food Map folder on the
 * published site, hence one level up. */
const COOKBOOK_URL = '../The%20Keto%20Bread%20%26%20Pasta%20Book.html';

/* Written by ui/tutorial.js once the tour has been seen. */
const TOUR_SEEN_KEY = 'foodMap.tutorialSeen';

/* The app's one breakpoint: at or below it the menu is used with a finger,
 * and its items grow to the size a finger needs. */
const PHONE_QUERY = '(max-width: 1150px)';
const TOUCH_TARGET = '44px';

/* This module has no stylesheet of its own, so what the shared menu styles
 * do not cover is set inline. A link inside the menu would otherwise be
 * underlined and, in a finger-sized item, sit at the top of its box rather
 * than the middle; the divider would have no size. */
const LINK_STYLE = 'display: flex; align-items: center; text-decoration: none;';
const DIVIDER_STYLE = 'height: 1px; margin: var(--space-1) 0; background: var(--color-border);';

const IMPORT_TEXT = {
  [IMPORT_MODES.REPLACE]: {
    title: 'Import (replace everything)',
    help: 'Choose a Food Map export file, or paste its contents. Every setting '
      + 'in the file replaces the one in use now, and the saved meals and day '
      + 'plan in the file replace yours. To add meals without losing any, use '
      + '“Import meals only (merge)” instead.',
    apply: 'Replace everything',
  },
  [IMPORT_MODES.MERGE_MEALS]: {
    title: 'Import meals only (merge)',
    help: 'Choose a Food Map export file, or paste its contents. The meals in '
      + 'the file are added to yours. A meal you already have (same id) is '
      + 'replaced by the copy in the file. Settings are not touched.',
    apply: 'Add these meals',
  },
};

function plural(count, one, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

/* Raised on document after "Import (replace everything)" has changed the
 * settings, with the state keys it changed in `detail.keys`. The tour, which
 * puts its own changes back when it ends, takes these as the user's. */
export const SETTINGS_REPLACED_EVENT = 'food-map:settings-replaced';

/* Slices an import can clear besides the saved ones (a selection or a Remix
 * of a meal the import removes). */
const CLEARED_BY_IMPORT = ['selectedIngredientId', 'mealDraft'];

const NAME_MAX = 40;
const NAMES_LISTED = 5;

function restrictionLabel(key) {
  const def = DIETARY_RESTRICTIONS.find(restriction => restriction.key === key);
  return def ? def.label : key;
}

/* "Halal", "Halal and Vegan", "Halal, Vegan and Kosher". */
function listWords(words) {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/* The restrictions an import would switch off and on, as labels. Nothing
 * when the file leaves them alone or carries none. */
function restrictionChange(patch, state) {
  if (!patch || !Array.isArray(patch.restrictions)) return { off: [], on: [] };
  const now = Array.isArray(state.get('restrictions')) ? state.get('restrictions') : [];
  const next = patch.restrictions;
  return {
    off: now.filter(key => !next.includes(key)).map(restrictionLabel),
    on: next.filter(key => !now.includes(key)).map(restrictionLabel),
  };
}

/* One sentence naming the change, worded for before (`will be switched`)
 * or after (`switched`) Apply; '' when there is none. */
function restrictionSentence({ off, on }, before) {
  const verb = before ? 'will be switched' : 'switched';
  const parts = [];
  if (off.length) parts.push(`${listWords(off)} ${verb} off`);
  if (on.length) parts.push(`${listWords(on)} ${verb} on`);
  return parts.length ? `Dietary restrictions: ${parts.join('; ')}.` : '';
}

/* Names from the file are shown as plain text (textContent), shortened so
 * a long one cannot flood the dialog. */
function unknownRestrictionSentence(names) {
  if (!names || names.length === 0) return '';
  const shown = names.slice(0, NAMES_LISTED)
    .map(name => `“${name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1)}…` : name}”`);
  if (names.length > NAMES_LISTED) shown.push(`${names.length - NAMES_LISTED} more`);
  const one = names.length === 1;
  return `The file names ${plural(names.length, 'dietary restriction')} this version does not know `
    + `(${shown.join(', ')}); ${one ? 'it hides' : 'they hide'} nothing and ${one ? 'is' : 'are'} not applied.`;
}

/* The date keeps one backup from replacing, or being numbered after, the
 * one before it. */
function exportFilename(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `food-map-meals-and-settings-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

export function mountConfigMenu(root, { state, onImported = null }) {
  if (!root) return;

  root.innerHTML = `
    <button class="config-menu-button" type="button"
            aria-haspopup="true" aria-expanded="false"
            aria-label="More: tour, recipes, export, import, reset"
            title="Tour, recipes, export, import, reset">⋯</button>
    <div class="config-menu" hidden role="menu">
      <button class="config-menu-item" data-action="tutorial" type="button" role="menuitem">
        Show the tour again
      </button>
      <a class="config-menu-item" data-action="cookbook" role="menuitem"
         href="${COOKBOOK_URL}" target="_blank" rel="noopener" style="${LINK_STYLE}">
        Keto bread &amp; pasta recipes
      </a>
      <div class="config-menu-divider" role="separator" style="${DIVIDER_STYLE}"></div>
      <button class="config-menu-item" data-action="export" type="button" role="menuitem">
        Export meals and settings
      </button>
      <button class="config-menu-item" data-action="import" type="button" role="menuitem">
        Import (replace everything)
      </button>
      <button class="config-menu-item" data-action="import-meals" type="button" role="menuitem">
        Import meals only (merge)
      </button>
      <div class="config-menu-divider" role="separator" style="${DIVIDER_STYLE}"></div>
      <button class="config-menu-item" data-action="reset" type="button" role="menuitem">
        Reset settings (keeps your meals)
      </button>
    </div>
  `;

  const btn  = root.querySelector('.config-menu-button');
  const menu = root.querySelector('.config-menu');

  /* Portal the menu to <body> so it isn't a fixed descendant of the
   * mobile header's overflow-scroll container — WebKit clips / paints
   * such elements behind the WebGL canvas otherwise. */
  document.body.appendChild(menu);

  const items = () => Array.from(menu.querySelectorAll('.config-menu-item'));

  /* The menu is position:fixed (so it isn't clipped by the mobile
   * header's horizontal-scroll overflow). Anchor its right edge under the
   * button and clamp to the viewport so it never spills off an edge. */
  function positionMenu() {
    const MARGIN = 8;
    menu.hidden = false; // unhide first so offset dimensions are measurable
    // Sized before measuring: the item height decides where the menu fits.
    const minHeight = window.matchMedia(PHONE_QUERY).matches ? TOUCH_TARGET : '';
    for (const item of items()) item.style.minHeight = minHeight;
    const r = btn.getBoundingClientRect();
    const w = menu.offsetWidth  || 200;
    const h = menu.offsetHeight || 0;
    let left = Math.min(r.right - w, window.innerWidth - w - MARGIN);
    left = Math.max(MARGIN, left);
    let top = r.bottom + 4;
    if (top + h > window.innerHeight - MARGIN) {
      top = Math.max(MARGIN, r.top - h - 4); // flip above if no room below
    }
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top  = `${Math.round(top)}px`;
  }

  function closeMenu({ returnFocus = false } = {}) {
    if (menu.hidden) return;
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    if (returnFocus) btn.focus();
  }

  btn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (menu.hidden) {
      positionMenu();
      btn.setAttribute('aria-expanded', 'true');
      // The menu lives at the end of <body>, far from the button in tab
      // order; without this a keyboard user would have to tab through the
      // whole page to reach it.
      const first = items()[0];
      if (first) first.focus();
    } else {
      closeMenu();
    }
  });
  // Fixed coords go stale once the viewport changes (e.g. the mobile
  // header scrolls or the device rotates), so just dismiss on resize.
  window.addEventListener('resize', () => closeMenu());
  // pointerdown (capture) so the containment check sees the original
  // target before any in-menu re-render detaches it.
  document.addEventListener('pointerdown', (ev) => {
    // The menu is portaled to <body>, so a click on it is no longer inside
    // `root` — exempt it explicitly or selecting an item would dismiss
    // the menu before its own handler runs.
    if (!root.contains(ev.target) && !menu.contains(ev.target)) closeMenu();
  }, true);
  /* Capture phase, and the event stops here: Escape closes the menu and
   * nothing behind it (the selected item, the phone drawer). */
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || menu.hidden) return;
    ev.stopPropagation();
    closeMenu({ returnFocus: menu.contains(document.activeElement) });
  }, true);

  menu.addEventListener('keydown', (ev) => {
    if (ev.key === 'Tab') {
      /* The menu sits at the end of <body>, nowhere near its button in tab
       * order, so tabbing on from an item would land somewhere arbitrary.
       * Closing first puts the focus back on the button, and the browser
       * moves on from there. */
      closeMenu({ returnFocus: true });
      return;
    }
    if (ev.key === ' ' && ev.target.matches('a.config-menu-item')) {
      // A menu item answers to Space; a link on its own only to Enter.
      ev.preventDefault();
      ev.target.click();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
    if (!step && ev.key !== 'Home' && ev.key !== 'End') return;
    ev.preventDefault();
    const list = items();
    const at = list.indexOf(document.activeElement);
    let next;
    if (ev.key === 'Home') next = 0;
    else if (ev.key === 'End') next = list.length - 1;
    else next = (at + step + list.length) % list.length;
    list[next].focus();
  });

  menu.addEventListener('click', (ev) => {
    const item = ev.target.closest('.config-menu-item');
    if (!item) return;
    closeMenu();
    const action = item.dataset.action;
    // 'cookbook' is a plain link: the browser opens it, nothing to do here.
    if (action === 'tutorial')     handleStartTutorial();
    if (action === 'export')       handleExport(state);
    if (action === 'import')       openImportModal(state, IMPORT_MODES.REPLACE, btn, onImported);
    if (action === 'import-meals') openImportModal(state, IMPORT_MODES.MERGE_MEALS, btn);
    if (action === 'reset')        handleReset(state);
  });
}

/* Starts the tour whether or not it has been seen before. A tour that is
 * already on screen stays as it is. */
function handleStartTutorial() {
  if (typeof tutorial.startTutorial === 'function') {
    tutorial.startTutorial();
    return;
  }
  // The tour has always answered this event as well, so a tour module from
  // before startTutorial existed still starts.
  document.dispatchEvent(new CustomEvent('food-map:start-tutorial'));
}

async function handleExport(state) {
  const json = exportJson(state);
  // Best-effort clipboard write (requires secure context). Failure is
  // non-blocking — the download still works.
  try { await navigator.clipboard.writeText(json); } catch { /* ignore */ }
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = exportFilename();
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 0);
}

/* What the confirmation says is what happens: clearPersisted removes the
 * settings and leaves the meals and the day plan. Keep the two in step. */
function resetConfirmationText(state) {
  const meals = (state.get('userMeals') || []).length;
  const restrictions = Array.isArray(state.get('restrictions')) ? state.get('restrictions') : [];
  return [
    'Reset every setting to its default?',
    '',
    'Filters, axes, nutrient ranges, table layout, theme, keto limits and '
      + 'daily targets all go back to how they started.'
      + (restrictions.length
        ? ` The dietary restrictions in use are switched off: ${listWords(restrictions.map(restrictionLabel))}.`
        : ''),
    '',
    `Your saved meals${meals > 0 ? ` (${meals})` : ''} and your day plan are kept.`,
    '',
    'The page then reloads and the tour starts again.',
  ].join('\n');
}

function handleReset(state) {
  if (!window.confirm(resetConfirmationText(state))) return;
  // From here until the reload nothing may be written: a save queued a
  // moment ago, or one triggered while the page unloads, would put the
  // settings straight back.
  pauseAutoSave();
  clearPersisted(state);
  // Without the "seen" mark the next load is a first run, tour included.
  try { localStorage.removeItem(TOUR_SEEN_KEY); } catch { /* ignore */ }
  window.location.reload();
}

/* What Apply would do, in one sentence per thing the user should know
 * before pressing it. `isProblem` means there is nothing Apply could do. */
function describeImport(mode, info, state) {
  const current = state.get('userMeals') || [];
  const notes = [];
  const skipped = info.mealsSkipped > 0
    ? `${plural(info.mealsSkipped, 'meal entry', 'meal entries')} in the file cannot be read and will be skipped.`
    : '';

  if (mode === IMPORT_MODES.MERGE_MEALS) {
    if (!info.meals || info.meals.length === 0) {
      let text = 'This file has no saved meals to add.';
      if (info.mealsSkipped === 1) text = 'The one meal entry in this file cannot be read.';
      if (info.mealsSkipped > 1) text = `None of the ${info.mealsSkipped} meal entries in this file can be read.`;
      return { text, isProblem: true };
    }
    const merge = mergeUserMeals(current, info.meals);
    const parts = [`${merge.added} new`];
    if (merge.replaced > 0) parts.push(`${merge.replaced} will replace ${merge.replaced === 1 ? 'a meal' : 'meals'} you already have`);
    if (merge.unchanged > 0) parts.push(`${merge.unchanged} identical to yours`);
    notes.push(`This file has ${plural(info.meals.length, 'meal')}: ${parts.join(', ')}.`);
    notes.push('Settings are not touched.');
    if (skipped) notes.push(skipped);
    return { text: notes.join(' '), isProblem: false };
  }

  const unusable = info.ignored.length > 0
    ? `${plural(info.ignored.length, 'setting')} in it cannot be used and will be left alone (${info.ignored.join(', ')}).`
    : '';
  const unknown = unknownRestrictionSentence(info.unknownRestrictions);
  if (Object.keys(info.patch).length === 0) {
    return { text: ['This file has nothing that can be imported.', unusable, unknown].filter(Boolean).join(' '), isProblem: true };
  }
  const what = [plural(info.settings.length, 'setting')];
  if (info.meals) what.push(plural(info.meals.length, 'meal'));
  notes.push(`This file has ${what.join(' and ')}.`);
  if (!info.meals) {
    notes.push('It carries no meal list, so your saved meals stay as they are.');
  } else if (current.length > 0) {
    notes.push(`Your ${plural(current.length, 'saved meal')} will be replaced by ${
      info.meals.length === 0 ? 'an empty list' : 'the ones in the file'}.`);
  }
  if (info.patch.dayPlan) notes.push('Its day plan replaces yours.');
  const restrictions = restrictionSentence(restrictionChange(info.patch, state), true);
  if (restrictions) notes.push(restrictions);
  if (unknown) notes.push(unknown);
  if (leavesKetoView(info, state)) notes.push('The Keto view will be switched off.');
  if (unusable) notes.push(unusable);
  if (skipped) notes.push(skipped);
  return { text: notes.join(' '), isProblem: false };
}

/* A file that does not have the Keto view on (every export from before the
 * view existed among them) leaves it off. */
function leavesKetoView(info, state) {
  return !!state.get('ketoView') && info.patch.ketoView !== true;
}

function settingsTexts(state) {
  const texts = {};
  for (const key of [...PERSISTABLE_KEYS, ...CLEARED_BY_IMPORT]) texts[key] = JSON.stringify(state.get(key));
  return texts;
}

/* Everything the file sets, and nothing kept from the Keto view's own
 * changes. Left on underneath a file that does not mention it, the view
 * would keep its keto filter and Score weights mixed into the file's, and
 * switching it off later would put back the settings from before it, over
 * the ones just imported. So it is switched off first, the way its own
 * button does.
 *
 * `onImported(keys)` gets the keys the file set, before anyone is told what
 * changed: main.js moves the sliders an older file left untouched to today's
 * defaults, and that is part of the import. */
function replaceEverything(state, info, jsonText, onImported = null) {
  const before = settingsTexts(state);
  if (info.patch.ketoView === undefined && state.get('ketoView')) setKetoView(state, false);
  const applied = importJson(state, jsonText, { mode: IMPORT_MODES.REPLACE });
  if (typeof onImported === 'function') onImported(applied);
  const after = settingsTexts(state);
  /* Every key the file set counts, also one whose value happens to equal
   * what was there: the tour, open at the time, would otherwise put back
   * its own record of that key over the file's value. */
  const changed = Object.keys(after).filter(key => after[key] !== before[key]);
  const keys = [...new Set([...(Array.isArray(applied) ? applied : []), ...changed])];
  if (keys.length > 0) {
    document.dispatchEvent(new CustomEvent(SETTINGS_REPLACED_EVENT, { detail: { keys } }));
  }
}

function openImportModal(state, mode, opener = null, onImported = null) {
  const copy = IMPORT_TEXT[mode];
  const modal = document.createElement('div');
  modal.className = 'config-modal';
  modal.dataset.mode = mode;
  // Static text only; anything derived from the file is written with
  // textContent further down.
  modal.innerHTML = `
    <div class="config-modal-backdrop"></div>
    <div class="config-modal-panel" role="dialog" aria-modal="true"
         aria-labelledby="config-modal-title" tabindex="-1">
      <header class="config-modal-head">
        <h2 id="config-modal-title">${copy.title}</h2>
        <button class="config-modal-close" type="button" aria-label="Close">×</button>
      </header>
      <p class="muted config-modal-help">${copy.help}</p>
      <input type="file" accept=".json,application/json" class="config-modal-file"
             aria-label="Export file to import">
      <textarea class="config-modal-text input" rows="10"
                placeholder='{ "version": 2, ... }'
                aria-label="Contents of the export file"></textarea>
      <p class="config-modal-status muted" aria-live="polite"></p>
      <footer class="config-modal-actions">
        <button class="btn config-modal-cancel" type="button">Cancel</button>
        <button class="btn btn-primary config-modal-apply" type="button">${copy.apply}</button>
      </footer>
    </div>
  `;
  document.body.appendChild(modal);

  const panel      = modal.querySelector('.config-modal-panel');
  const closeBtn   = modal.querySelector('.config-modal-close');
  const cancelBtn  = modal.querySelector('.config-modal-cancel');
  const applyBtn   = modal.querySelector('.config-modal-apply');
  const text       = modal.querySelector('.config-modal-text');
  const file       = modal.querySelector('.config-modal-file');
  const status     = modal.querySelector('.config-modal-status');
  const backdrop   = modal.querySelector('.config-modal-backdrop');

  /* A modal dialog keeps the keyboard: tabbing past its last control comes
   * round to the first instead of reaching the page it covers. */
  function keepFocusInside(ev) {
    const stops = Array.from(panel.querySelectorAll('button, input, textarea'))
      .filter(el => !el.disabled);
    if (stops.length === 0) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    const active = document.activeElement;
    let next = null;
    if (!panel.contains(active)) next = first;
    else if (ev.shiftKey && (active === first || active === panel)) next = last;
    else if (!ev.shiftKey && active === last) next = first;
    if (next) {
      ev.preventDefault();
      next.focus();
    }
  }

  /* Capture phase, and Escape stops here: it closes this dialog and nothing
   * behind it (the selected item, the phone drawer). */
  function onKeydown(ev) {
    if (ev.key === 'Escape') {
      ev.stopPropagation();
      close();
    } else if (ev.key === 'Tab') {
      keepFocusInside(ev);
    }
  }

  let closed = false;
  // Called a second time by the timer that follows a successful import if
  // the user has closed the dialog in the meantime.
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeydown, true);
    modal.remove();
    if (opener && opener.isConnected) opener.focus();
  }

  function setStatus(message, isProblem = false) {
    status.textContent = message;
    status.style.color = isProblem ? 'var(--color-danger)' : '';
  }

  /* Show what Apply would do as soon as there is something to read, so
   * the choice is made knowing how many meals are about to be replaced. */
  function preview() {
    if (text.value.trim() === '') { setStatus(''); return; }
    try {
      const info = inspectImport(text.value, { unit: state.get('nutrientUnit') });
      const { text: message, isProblem } = describeImport(mode, info, state);
      setStatus(message, isProblem);
    } catch (err) {
      setStatus(String(err.message || err), true);
    }
  }

  closeBtn.addEventListener('click', close);
  cancelBtn.addEventListener('click', close);
  backdrop.addEventListener('click', close);
  document.addEventListener('keydown', onKeydown, true);
  text.addEventListener('input', preview);

  file.addEventListener('change', () => {
    const f = file.files[0];
    if (!f) return;
    f.text().then(
      (contents) => { text.value = contents; preview(); },
      (err) => setStatus(`The file could not be read: ${err.message || err}`, true),
    );
  });

  applyBtn.addEventListener('click', () => {
    try {
      const info = inspectImport(text.value, { unit: state.get('nutrientUnit') });
      const plan = describeImport(mode, info, state);
      if (plan.isProblem) throw new Error(plan.text);
      let done;
      if (mode === IMPORT_MODES.MERGE_MEALS) {
        const merge = mergeUserMeals(state.get('userMeals'), info.meals);
        importJson(state, text.value, { mode });
        done = `Added ${plural(merge.added, 'meal')}, replaced ${merge.replaced}. `
          + `You now have ${plural(merge.meals.length, 'saved meal')}. Settings unchanged.`;
      } else {
        const restrictions = restrictionSentence(restrictionChange(info.patch, state), false);
        replaceEverything(state, info, text.value, onImported);
        done = `Imported ${plural(info.settings.length, 'setting')}`
          + (info.meals ? ` and ${plural(info.meals.length, 'meal')}.` : '; your meals were left as they are.')
          + (restrictions ? ` ${restrictions}` : '');
      }
      setStatus(done);
      applyBtn.disabled = true;
      setTimeout(close, 1500);
    } catch (err) {
      setStatus(String(err.message || err), true);
    }
  });

  panel.focus();
}
