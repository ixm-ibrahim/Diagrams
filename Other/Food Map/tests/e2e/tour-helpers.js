/* Shared by the guided-tour tests (W-TOUR-*.test.js). Not a test file itself. */

import { waitFor, sleep } from '../lib/app-driver.js';
import { PERSISTABLE_KEYS } from '../../src/core/persistence.js';

/* Slices the tour's slides overwrite that are not, or have not always been,
 * among the saved keys; the tour puts these back too. */
export const SESSION_KEYS = ['selectedIngredientId', 'mealDraft', 'tableSort'];

export const SAVED_KEYS = [...PERSISTABLE_KEYS];
export const ALL_KEYS = [...PERSISTABLE_KEYS, ...SESSION_KEYS.filter(key => !PERSISTABLE_KEYS.includes(key))];

/** The named state slices as JSON text, so two captures can be compared by value. */
export function capture(app, keys = ALL_KEYS) {
  const out = {};
  for (const key of keys) out[key] = JSON.stringify(app.get(key));
  return out;
}

/** A capture without the named slices. */
export function without(captured, ...keys) {
  const rest = { ...captured };
  for (const key of keys) delete rest[key];
  return rest;
}

const clip = (text) => (text === undefined ? 'undefined' : (text.length > 160 ? text.slice(0, 160) + '…' : text));

/** Throws, naming every slice whose value differs between two captures. */
export function assertSame(before, after, context) {
  const changed = Object.keys(before).filter(key => before[key] !== after[key]);
  if (changed.length === 0) return;
  const first = changed[0];
  throw new Error(`${context}: ${changed.length} slice(s) differ (${changed.join(', ')}); `
    + `${first} was ${clip(before[first])} and is now ${clip(after[first])}`);
}

export const tourRoot = (app) => app.$('.tutorial:not(.is-leaving)');
export const tourOpen = (app) => tourRoot(app) !== null;
export const tourCard = (app) => tourRoot(app).querySelector('.tutorial-card');

/** Start the tour the way the ⋯ menu's "Show the tour again" does. */
export async function startTour(app) {
  app.doc.dispatchEvent(new app.win.CustomEvent('food-map:start-tutorial'));
  await waitFor(() => tourOpen(app), { label: 'the tour to open' });
}

/** { index, total } read from the card's "3 of 10". */
export function progress(app) {
  const root = tourRoot(app);
  const match = root && /(\d+)\s+of\s+(\d+)/.exec(root.querySelector('.tutorial-progress').textContent);
  if (!match) throw new Error('the tour is not showing a step');
  return { index: Number(match[1]), total: Number(match[2]) };
}

export async function clickNext(app) {
  const button = tourRoot(app).querySelector('.tutorial-next');
  button.click();
  await sleep(20);
}

/** Wait until the tour's node has left the page (it fades out first). */
export async function tourGone(app) {
  await waitFor(() => app.$('.tutorial') === null, { label: 'the tour to close' });
}

/** True while every ingredient is unchecked in the ingredient filter. */
export const everyIngredientUnchecked = (app) =>
  ((app.get('ingredientFilter') || {}).excludedIds || []).length === app.fm.getIngredients().length;

/** Click Next until the slide that unchecks every ingredient is showing. */
export async function goToUncheckedSlide(app) {
  const { total } = progress(app);
  while (!everyIngredientUnchecked(app) && progress(app).index < total) await clickNext(app);
  if (!everyIngredientUnchecked(app)) throw new Error('no slide of the tour unchecks every ingredient');
}

/** Dispatch a keydown the way the browser would, and return the event. */
export function press(app, target, key, init = {}) {
  const event = new app.win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

/** Add one element to the app's page and return it. */
export function addElement(app, html) {
  const host = app.doc.createElement('div');
  host.innerHTML = html;
  const el = host.firstElementChild;
  app.doc.body.appendChild(el);
  return el;
}

/** One of each kind of control that keys can be typed into. */
export function typingControls(app) {
  return [
    ['a text input', addElement(app, '<input type="text">')],
    ['a search input', addElement(app, '<input type="search">')],
    ['a number input', addElement(app, '<input type="number">')],
    ['a range slider', addElement(app, '<input type="range" min="0" max="10">')],
    ['a textarea', addElement(app, '<textarea></textarea>')],
    ['a select', addElement(app, '<select><option>one</option><option>two</option></select>')],
    ['an editable element', addElement(app, '<div contenteditable="true">text</div>')],
    ['a custom slider', addElement(app, '<div role="slider" tabindex="0" aria-valuenow="1"></div>')],
  ];
}

/** Type into the search box of the ingredient filter, the way a user would. */
export function typeIngredientSearch(app, text) {
  const box = app.$('#section-ingredient .ingredient-filter-search');
  if (!box) return null;
  box.value = text;
  box.dispatchEvent(new app.win.Event('input', { bubbles: true }));
  return box;
}

/**
 * The Keto view button, the Meal sources section and the Today section, each
 * mounted here with the call the app makes when the app has not mounted it
 * itself, so that the tour is tested with all three on the page either way.
 * Returns the names of the ones this call had to mount.
 */
export async function mountMissingControls(app) {
  const mounted = [];
  const rail = app.$('.left-rail .rail-sections');
  const slot = app.$('#keto-view-slot');
  if (slot && slot.childElementCount === 0) {
    const keto = await app.win.eval('import("/src/ui/keto-view.js")');
    keto.mountKetoView(slot, { state: app.state, ranges: (app.get('normalized') || {}).ranges });
    mounted.push('Keto view');
  }
  if (rail && !app.$('#section-meal-sources')) {
    const sources = await app.win.eval('import("/src/ui/meal-sources.js")');
    sources.mountMealSources(rail, { state: app.state });
    mounted.push('Meal sources');
  }
  if (rail && !app.$('#section-day-plan')) {
    const day = await app.win.eval('import("/src/ui/day-plan.js")');
    day.mountDayPlan(rail, {
      state: app.state,
      ingredients: app.fm.getIngredients(),
      getMealAggregate: typeof app.fm.getMealAggregate === 'function' ? app.fm.getMealAggregate : () => null,
    });
    mounted.push('Today');
  }
  return mounted;
}

/**
 * Give the app a setup that differs from the defaults in the slices the tour
 * touches: a restriction, a tag filter, unchecked ingredients, narrowed
 * thresholds in both units, Score mode with the color guide closed by hand,
 * a hidden color group, per-serving unit, the Categories level, the table
 * view, and an open detail panel. Values come from the live data.
 */
export async function makeSetupNonDefault(app) {
  const ingredients = app.fm.getIngredients();
  const tagged = ingredients.find(item => Array.isArray(item.tags) && item.tags.length > 0);
  const narrowed = (slot) => {
    const current = app.get(slot);
    const nutrient = Object.keys(current)[0];
    const range = current[nutrient];
    return { ...current, [nutrient]: { min: range.min, max: (range.min + range.max) / 2 } };
  };
  app.set({
    restrictions: ['vegetarian'],
    tagFilter: [tagged ? tagged.tags[0] : 'high-protein'],
    ingredientFilter: { excludedIds: ingredients.slice(0, 3).map(item => item.id) },
    thresholds: narrowed('thresholds'),
    thresholdsServing: narrowed('thresholdsServing'),
    thresholdMode: 'score',
    legendHidden: { rgb: ['dairy'], food_group: [] },
    axisControlsOpen: true,
  });
  // Entering Score mode opens the color guide; closing it afterwards is the
  // "closed by hand" state.
  app.set({ legendOpen: false });
  app.set({ nutrientUnit: 'serving' });
  app.set({ viewLevel: 'category' });
  app.set({ view: 'table' });
  await app.settle();
  const first = app.dataset()[0];
  if (first) app.set({ selectedIngredientId: first.id });
  await app.settle();
}
