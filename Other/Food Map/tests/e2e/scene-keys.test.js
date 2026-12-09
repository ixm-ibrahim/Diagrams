import { test, assert, assertEqual } from '../lib/harness.js';
import { withScene } from './scene-support.js';

/* Escape is the app's key for clearing the selection, and also the key that
 * closes whatever popup is in front. One key press must do one of the two:
 * losing the selection empties the detail panel and drops a Remix draft. */

function pressEscape(app, el) {
  const ev = new app.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  el.dispatchEvent(ev);
  return ev;
}

test('Escape that closes a popup or leaves a text field keeps the selection; the next one clears it', async () => {
  await withScene({}, async (view) => {
    const { app } = view;
    const id = app.dataset()[0].id;
    app.set({ selectedIngredientId: id });
    const body = app.doc.body;

    // The Categories menu in the header.
    const menuButton = app.$('.seg-btn-category');
    assert(menuButton, 'the header has the Categories menu');
    menuButton.click();
    const menu = app.$('.seg-dropdown');
    assert(menu && !menu.hidden, 'the Categories menu is open');
    pressEscape(app, body);
    assert(menu.hidden, 'Escape closes the Categories menu');
    assertEqual(app.get('selectedIngredientId'), id, 'and the selection stays');

    // A popup the key never reaches first: one that does not stop it either.
    const popup = app.doc.createElement('div');
    popup.setAttribute('role', 'menu');
    popup.textContent = 'stand-in menu';
    body.appendChild(popup);
    const closeOnEscape = (ev) => { if (ev.key === 'Escape') popup.remove(); };
    app.doc.addEventListener('keydown', closeOnEscape);
    try {
      pressEscape(app, body);
    } finally {
      app.doc.removeEventListener('keydown', closeOnEscape);
    }
    assert(!popup.isConnected, 'the stand-in menu closed on Escape');
    assertEqual(app.get('selectedIngredientId'), id, 'the selection stays when a menu closes');

    // The header search: Escape there empties the field.
    const input = app.$('.search-input');
    assert(input, 'the header has a search field');
    input.focus();
    input.value = 'chicken';
    input.dispatchEvent(new app.win.Event('input', { bubbles: true }));
    pressEscape(app, input);
    assertEqual(input.value, '', 'Escape empties the search field');
    assertEqual(app.get('selectedIngredientId'), id, 'and the selection stays');
    input.blur();

    // With nothing in front, Escape clears the selection as before.
    pressEscape(app, body);
    assertEqual(app.get('selectedIngredientId'), null, 'with nothing else open, Escape clears the selection');

    // A handler that claims the key keeps it.
    app.set({ selectedIngredientId: id });
    const claim = (ev) => { if (ev.key === 'Escape') ev.preventDefault(); };
    app.doc.addEventListener('keydown', claim);
    try {
      pressEscape(app, body);
    } finally {
      app.doc.removeEventListener('keydown', claim);
    }
    assertEqual(app.get('selectedIngredientId'), id, 'an Escape another handler claimed does not clear the selection');
    app.assertHealthy('after the Escape presses');
  });
});
