/* 3D ↔ table view switch.
 *
 * A small segmented control in the page header. It only writes state.view;
 * showing the canvas or the table, and the controls that belong to each,
 * is done by whoever subscribes to that key.
 *
 * `unavailable` maps a view to the reason it cannot be shown (the 3D view
 * without WebGL); its button is disabled and says why.
 */

import { escapeAttr } from '../util/dom.js';

const OPTIONS = [
  { value: '3d',    label: '3D'    },
  { value: 'table', label: 'Table' },
];

export function mountViewToggle(root, { state, unavailable = null }) {
  if (!root) return;

  const reasonFor = (value) => (unavailable && typeof unavailable[value] === 'string' ? unavailable[value] : '');
  root.innerHTML = `
    <div class="seg-group" role="group" aria-label="View">
      ${OPTIONS.map(o => (reasonFor(o.value)
        ? `<button type="button" class="seg-btn" data-value="${o.value}" disabled
                   title="${escapeAttr(reasonFor(o.value))}">${o.label}</button>`
        : `<button type="button" class="seg-btn" data-value="${o.value}">${o.label}</button>`)).join('')}
    </div>
  `;

  function sync() {
    const view = state.get('view');
    root.querySelectorAll('.seg-btn').forEach(btn => {
      const on = btn.dataset.value === view;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }

  root.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.seg-btn');
    if (!btn || btn.disabled) return;
    const value = btn.dataset.value;
    if (value && state.get('view') !== value) state.set({ view: value });
  });

  state.subscribe(s => s.view, sync);
  sync();
}
