/* Dietary restrictions section of the left rail.
 *
 * One checkbox per entry of DIETARY_RESTRICTIONS, grouped by kind (diet,
 * religious, allergy, sensitivity). State is state.restrictions, an array of
 * restriction keys; what each key hides is decided by the filter pipeline.
 *
 * The wording is deliberately exact about what a restriction checks. A panel
 * that reads like an allergy or halal guarantee while it only matches tags
 * invites trust the data cannot back. So the section says how meals are
 * judged, and every restriction carries a note on what it does and does not
 * check. The note of a restriction that is switched on is always in view
 * under its checkbox, because that is the moment it is being relied on; the
 * rest stay in the hover text and behind one "show all" button, which keeps
 * fifteen rows from turning into fifteen paragraphs.
 */

import { createRailSection } from './left-rail.js';
import { DIETARY_RESTRICTIONS, groupedRestrictions } from '../core/restrictions.js';
import { escapeHtml, escapeAttr } from '../util/dom.js';

function noteOf(restriction) {
  return typeof restriction.note === 'string' ? restriction.note.trim() : '';
}

function itemHtml(restriction) {
  const note = noteOf(restriction);
  const noteId = `restriction-note-${restriction.key}`;
  return `
    <li class="restriction-item" data-key="${escapeAttr(restriction.key)}">
      <label class="restriction-check"${note ? ` title="${escapeAttr(note)}"` : ''}>
        <input type="checkbox" data-key="${escapeAttr(restriction.key)}"${
          note ? ` aria-describedby="${escapeAttr(noteId)}"` : ''}>
        <span>${escapeHtml(restriction.label)}</span>
      </label>
      ${note
        ? `<p class="restriction-note muted" id="${escapeAttr(noteId)}" hidden>${escapeHtml(note)}</p>`
        : ''}
    </li>`;
}

export function mountRestrictions(host, { state }) {
  if (!host) return;

  const { root: section, body } = createRailSection({
    title: 'Dietary restrictions',
    initiallyCollapsed: true,
    tooltip: 'Hide foods and meals by diet, religious rule or allergy. A meal is hidden when it is tagged itself, lists a restricted ingredient, or uses a category that is restricted in full.',
  });
  host.appendChild(section);

  body.classList.add('restrictions');

  const groups = groupedRestrictions();
  const anyNotes = DIETARY_RESTRICTIONS.some(r => noteOf(r));
  body.innerHTML = `
    <p class="restrictions-help muted">
      Hides every food that carries a restricted tag. A meal is hidden when
      it is tagged itself, lists a restricted ingredient, or uses a category
      that is restricted in full. The alcohol in a flavouring extract
      (vanilla, almond) does not hide a meal by itself: use an alcohol-free
      one.
    </p>
    <p class="restrictions-help muted">
      Category averages, and the meals estimated from them, are then worked
      out from the allowed foods only.
    </p>
    <p class="restrictions-help restrictions-caveat muted">
      The tags are this app's own data: a guide, not a guarantee. Check
      labels yourself, above all for an allergy.
    </p>
    <p class="restrictions-help restrictions-stay muted">
      A restriction stays on until you untick it here or remove its chip:
      "Clear all" in Active filters leaves it.
    </p>
    ${anyNotes
      ? `<div class="restrictions-notes-row">
           <button class="btn-link restrictions-notes-toggle" type="button"
                   aria-expanded="false"></button>
         </div>`
      : ''}
    ${groups.map(({ group, items }) => `
      <div class="restrictions-group">
        <h4 class="restrictions-group-title">${escapeHtml(group)}</h4>
        <ul class="restrictions-list">
          ${items.map(itemHtml).join('')}
        </ul>
      </div>
    `).join('')}
    <div class="restrictions-bulk-row">
      <button class="btn-link restrictions-bulk" type="button"></button>
      <span class="restrictions-summary muted" aria-live="polite"></span>
    </div>
  `;

  const bulkBtn = body.querySelector('.restrictions-bulk');
  const summary = body.querySelector('.restrictions-summary');
  const notesBtn = body.querySelector('.restrictions-notes-toggle');
  const allKeys = DIETARY_RESTRICTIONS.map(r => r.key);
  let showAllNotes = false;

  function refreshNotes() {
    const active = new Set(state.get('restrictions') || []);
    body.querySelectorAll('.restriction-item').forEach(item => {
      const note = item.querySelector('.restriction-note');
      if (note) note.hidden = !(showAllNotes || active.has(item.dataset.key));
    });
    if (notesBtn) {
      notesBtn.textContent = showAllNotes ? 'Hide the notes' : 'Show what each one checks';
      notesBtn.setAttribute('aria-expanded', String(showAllNotes));
    }
  }
  if (notesBtn) {
    notesBtn.addEventListener('click', () => {
      showAllNotes = !showAllNotes;
      refreshNotes();
    });
  }

  function refreshChecks() {
    const active = new Set(state.get('restrictions') || []);
    body.querySelectorAll('input[type="checkbox"][data-key]').forEach(cb => {
      cb.checked = active.has(cb.dataset.key);
    });
    summary.textContent = active.size === 0
      ? 'No restrictions active.'
      : `${active.size} active: ${[...active]
          .map(k => (DIETARY_RESTRICTIONS.find(r => r.key === k) || {}).label || k)
          .join(', ')}.`;
    // Same bulk control as every other filter section, for consistency;
    // here the useful half is "Uncheck all".
    const majorityChecked = active.size * 2 >= allKeys.length;
    bulkBtn.textContent = majorityChecked ? 'Uncheck all' : 'Check all';
    bulkBtn.dataset.action = majorityChecked ? 'uncheck' : 'check';
    refreshNotes();
  }

  body.addEventListener('change', (ev) => {
    const cb = ev.target;
    if (!(cb instanceof HTMLInputElement) || !cb.dataset.key) return;
    const key = cb.dataset.key;
    const next = new Set(state.get('restrictions') || []);
    if (cb.checked) next.add(key); else next.delete(key);
    state.set({ restrictions: [...next] });
  });

  bulkBtn.addEventListener('click', () => {
    const action = bulkBtn.dataset.action;
    state.set({ restrictions: action === 'check' ? allKeys.slice() : [] });
  });

  refreshChecks();
  state.subscribe(s => s.restrictions, refreshChecks);
}
