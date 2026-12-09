/* Global keyboard shortcuts and the ? help overlay.
 *
 *   R       reset the camera to the default angle (same as the ⟲ button)
 *   T       switch between the 3D map and the table
 *   1 2 3   look along the X / Y / Z axis (same as the X / Y / Z buttons)
 *   [  ]    collapse / expand the left panel
 *   ?       show or hide the help overlay (Esc or a click outside closes it)
 *
 * Esc is otherwise left to the components that own it (axis picker, detail
 * panel, menus): each closes itself, and taking the key here would break
 * that.
 *
 * A shortcut is a bare key, so it must never fire while that key press is
 * meant for something else: text being typed, a select that jumps to an
 * option by letter, a slider being moved, or a browser combination such as
 * Ctrl+R.
 */

const TYPING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/* Custom controls that take typed keys the way the native ones above do. */
const TYPING_ROLES =
  '[role="textbox"], [role="searchbox"], [role="combobox"], [role="spinbutton"], [role="slider"]';

/* True when a key pressed on `target` belongs to that control: a text field,
 * a select, a slider, or anything editable. Every <input> counts, whatever
 * its type; leaving a checkbox out would save one click and risk a camera
 * jump while someone tabs through a form.
 *
 * Shared with the guided tour, which also listens for bare keys on the whole
 * document. Checked by node type and tag name, not `instanceof`, so that it
 * also holds for an element from another frame. */
export function isTypingTarget(target) {
  if (!target || target.nodeType !== 1) return false;
  if (target.isContentEditable) return true;
  if (TYPING_TAGS.has(target.tagName)) return true;
  return typeof target.closest === 'function' && target.closest(TYPING_ROLES) !== null;
}

export function mountShortcuts({ state, onSnap }) {
  const overlay = buildHelpOverlay();
  document.body.appendChild(overlay.root);

  document.addEventListener('keydown', (ev) => {
    // Something earlier in the chain already used this key press.
    if (ev.defaultPrevented) return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    // A key press that is part of composing a character (IME) is text.
    if (ev.isComposing || isTypingTarget(ev.target)) return;
    // A held key repeats; none of these actions is meant to run in a burst.
    if (ev.repeat) return;

    switch (ev.key) {
      case 'r': case 'R':
        onSnap?.('free');
        break;
      case 't': case 'T':
        state.set({ view: state.get('view') === 'table' ? '3d' : 'table' });
        break;
      case '1': onSnap?.('x'); break;
      case '2': onSnap?.('y'); break;
      case '3': onSnap?.('z'); break;
      case '[':
        if (state.get('leftRailOpen')) state.set({ leftRailOpen: false });
        break;
      case ']':
        if (!state.get('leftRailOpen')) state.set({ leftRailOpen: true });
        break;
      case '?':
        overlay.toggle();
        break;
      case 'Escape':
        if (overlay.isOpen()) { overlay.close(); ev.stopPropagation(); }
        break;
      default:
        return;
    }
  });

  wireEmptyViewDialog();
}

/* The keyboard side of the "No items match" dialog (#empty-filter in
 * index.html; main.js shows it when the filters hide everything and its OK
 * hides it). An alert dialog takes the focus when it appears, so that it is
 * read out and OK is one key away; Escape answers it as OK does; and the
 * focus goes back to where it was, not to the top of the page. */
function wireEmptyViewDialog() {
  const dialog = document.getElementById('empty-filter');
  const ok = dialog && dialog.querySelector('.empty-filter-ok');
  if (!dialog || !ok || typeof MutationObserver !== 'function') return;
  let cameFrom = null;

  const sync = () => {
    if (!dialog.hidden) {
      if (dialog.contains(document.activeElement)) return;
      cameFrom = document.activeElement;
      try { ok.focus({ preventScroll: true }); } catch { /* not focusable */ }
      return;
    }
    const back = cameFrom;
    cameFrom = null;
    const active = document.activeElement;
    const focusLost = !active || active === document.body || dialog.contains(active);
    if (focusLost && back && back !== document.body && back.isConnected) {
      try { back.focus({ preventScroll: true }); } catch { /* no longer focusable */ }
    }
  };
  new MutationObserver(sync).observe(dialog, { attributes: true, attributeFilter: ['hidden'] });

  /* Capture phase, and the key stops here: it answers the dialog alone, not
   * the selection or the phone drawer behind it. */
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || dialog.hidden || ev.defaultPrevented) return;
    ev.preventDefault();
    ev.stopPropagation();
    ok.click();
  }, true);
}

function buildHelpOverlay() {
  const root = document.createElement('div');
  root.className = 'shortcut-help';
  root.hidden = true;
  root.innerHTML = `
    <div class="shortcut-help-backdrop"></div>
    <div class="shortcut-help-panel" role="dialog" aria-label="Keyboard shortcuts">
      <header class="shortcut-help-head">
        <h2>Keyboard shortcuts</h2>
        <button class="shortcut-help-close" type="button" aria-label="Close">×</button>
      </header>
      <dl class="shortcut-list">
        <dt><kbd>R</kbd></dt><dd>Reset camera to default isometric view</dd>
        <dt><kbd>T</kbd></dt><dd>Toggle between 3D and Table view</dd>
        <dt><kbd>1</kbd> / <kbd>2</kbd> / <kbd>3</kbd></dt><dd>Snap camera to X / Y / Z axis</dd>
        <dt><kbd>[</kbd> / <kbd>]</kbd></dt><dd>Collapse / expand the left panel</dd>
        <dt><kbd>?</kbd></dt><dd>Show / hide this overlay</dd>
        <dt><kbd>Esc</kbd></dt><dd>Close the open panel or overlay</dd>
      </dl>
    </div>
  `;

  function open()  { root.hidden = false; }
  function close() { root.hidden = true;  }
  function isOpen() { return !root.hidden; }
  function toggle() { isOpen() ? close() : open(); }

  root.querySelector('.shortcut-help-close').addEventListener('click', close);
  root.querySelector('.shortcut-help-backdrop').addEventListener('click', close);

  return { root, open, close, isOpen, toggle };
}
