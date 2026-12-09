/* Global per-100 g / per-serving switch.
 *
 * Mounted in the header because the unit applies to every surface at once
 * (3D positions, table, detail panel, thresholds); a copy inside one view
 * left the others without a way to change it.
 *
 * State key: state.nutrientUnit = '100g' | 'serving'.
 */

export function mountUnitToggle(root, { state }) {
  if (!root) return;

  root.classList.add('unit-toggle');
  root.innerHTML = `
    <div class="unit-toggle-group seg-group" role="group" aria-label="Nutrient unit">
      <button type="button" class="seg-btn seg-btn-sm" data-unit="100g">per 100g</button>
      <button type="button" class="seg-btn seg-btn-sm" data-unit="serving">per serving</button>
    </div>
  `;

  const group = root.querySelector('.unit-toggle-group');

  function refresh() {
    const cur = state.get('nutrientUnit') || '100g';
    group.querySelectorAll('[data-unit]').forEach(btn => {
      const on = btn.dataset.unit === cur;
      btn.classList.toggle('is-active', on);
      // The colour alone tells a sighted user which unit is on; this tells
      // everyone else.
      btn.setAttribute('aria-pressed', String(on));
    });
  }
  group.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-unit]');
    if (!btn) return;
    if (state.get('nutrientUnit') !== btn.dataset.unit) {
      state.set({ nutrientUnit: btn.dataset.unit });
    }
  });
  refresh();
  state.subscribe(s => s.nutrientUnit, refresh);
}
