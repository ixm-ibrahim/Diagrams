/* 3-level checkbox tree (food_group → category → ingredient).
 *
 * Tree shape is derived from `ingredients`:
 *   - Top level: food_group (food-science classification: Vegetables, Fruits,
 *     Grains, Protein (animal/plant), Dairy, etc.). This is independent of
 *     the 3-channel [animal, plant, dairy] used for visualization color.
 *   - Mid level: categories within each food_group (ingredient.category).
 *   - Leaf level: individual ingredients.
 *
 * Empty food_groups (groups with no ingredients in the dataset) are omitted.
 *
 * State coupling:
 *   - Source of truth = state.ingredientFilter.excludedIds. UI mutates
 *     this via excludeIds/includeIds in core/filters.js and re-reads to
 *     refresh checkbox visuals.
 *   - DOM is rendered once at mount. Filter changes only touch each
 *     checkbox's `.checked` / `.indeterminate` props — no reconciliation.
 *
 * Search:
 *   - Filters which leaves are *visible*. Checkbox state is unaffected.
 *   - Matching leaves stay visible; their category and group ancestors
 *     auto-expand to reveal them.
 *
 * Tri-state behavior:
 *   - Leaf:  checked = id not in excludedIds
 *   - Cat:   all leaves checked / unchecked / mixed → checked / unchecked / indeterminate
 *   - Group: same logic over its categories' leaves
 *   - Clicking a parent: if checked → uncheck all descendants;
 *                        if unchecked or indeterminate → check all descendants.
 *     (Matches native HTML checkbox behavior on click.)
 *
 * What unchecking means depends on the level, and the help line at the top
 * of the section says so:
 *   - Ingredients: the unchecked food is hidden.
 *   - Categories:  a group is hidden once all its foods are unchecked. With
 *                  most foods unchecked the two switches
 *                  (state.ingredientFilterMatch / ...Scope) add conditions
 *                  on the categories a group holds; with a few unchecked
 *                  they do not act, since nearly every category still has
 *                  a checked food and AND would hide every group.
 *   - Meals:       every meal that lists an unchecked food is hidden. With
 *                  most foods unchecked the list is read the other way
 *                  round ("what can I make with these"): a meal is shown
 *                  when it uses the foods still checked, refined by the two
 *                  switches.
 * Which of the two Meals readings applies is decided by
 * ingredientFilterIntent in core/filters.js. A "Right now: …" line under
 * the switches spells out what is in force, because nothing else on screen
 * shows that the same tree has flipped its meaning, or that a switch set in
 * one view is still acting in another.
 */

/* The rules are read through the module namespace so that this panel still
 * loads if one of them is ever absent: the "Right now" line is then left
 * out and the tree works as it always did. A named import would stop the
 * whole app from starting over one status line. */
import * as filterRules from '../core/filters.js';
import { createRailSection } from './left-rail.js';
import { FOOD_GROUPS } from '../data/schema.js';
import { matchesQuery, searchItems } from '../core/text-match.js';
import { escapeHtml, escapeAttr, cssEscape } from '../util/dom.js';

const { excludeIds, includeIds } = filterRules;

/* Levels at which the filter pipeline reads the two switches. The row is
 * shown at exactly these: a switch that does nothing has no place on
 * screen, and one that still acts must not be out of sight, or a choice
 * made in Meals view would go on shaping the Categories view unseen. */
const SWITCH_LEVELS = ['category', 'meal'];

/* The switches test different things at the two levels, so their hover
 * text and spoken names differ too. */
const SWITCH_TEXT = {
  meal: {
    scopeName: 'Meals that use other foods as well',
    scopeTitle: 'Used when most foods are unchecked. Allowed: a meal may also use foods that are '
      + 'not checked. Not allowed: a meal may use only checked foods.',
    matchName: 'How checked foods combine',
    matchTitle: 'Used when most foods are unchecked. OR: a meal needs at least one checked food. '
      + 'AND: it needs every checked food.',
  },
  category: {
    scopeName: 'Dots that hold a category with no checked food',
    scopeTitle: 'Used when most foods are unchecked. Allowed: a dot stays while any food in it '
      + 'is checked. Not allowed: a dot is hidden as soon as one of its categories has no checked '
      + 'food. This only matters for a dot that holds several categories, such as a food group.',
    matchName: 'How the categories of the checked foods combine',
    matchTitle: 'Used when most foods are unchecked. OR: no extra condition. AND: a dot must hold '
      + 'every category that still has a checked food. A dot that is one category cannot hold '
      + 'two, so AND only suits dots that hold several categories, such as food groups.',
  },
};

/* What happens to meals once nothing at all is checked depends on how the
 * rule treats an empty selection, so the rule is asked instead of restated:
 * true when a meal that lists a food still passes. */
function emptySelectionShowsMeals(match, scope) {
  const passes = filterRules.mealPassesIngredientFilter;
  if (typeof passes !== 'function') return false;
  const probe = 'any-food';
  return passes([probe], {
    intent: 'have', checked: new Set(), unchecked: new Set([probe]), match, scope,
  }) === true;
}

/* The sentence for the reading in force at Meals level.
 *   intent — 'avoid' (few foods unchecked) or 'have' (most unchecked)
 *   match / scope — the two switches; they only act on 'have'. */
function mealReadingText(intent, { checked, unchecked, match, scope }) {
  const foods = (n) => `${n} ${n === 1 ? 'food' : 'foods'}`;
  if (intent === 'avoid') {
    return unchecked === 1
      ? 'Right now: meals that list the unchecked food are hidden.'
      : `Right now: meals that list any of the ${foods(unchecked)} you unchecked are hidden.`;
  }
  if (checked === 0) {
    return emptySelectionShowsMeals(match, scope)
      ? 'Right now: no food is checked, so there is nothing to require and every meal is shown.'
      : 'Right now: no food is checked, so no meal can match.';
  }
  const noOthers = scope === 'all';
  if (match === 'all') {
    return `Right now: a meal is shown when it uses ${checked === 1 ? 'the checked food' : `all ${checked} checked foods`}`
      + (noOthers ? ' and nothing else.' : '.');
  }
  return noOthers
    ? `Right now: a meal is shown when it uses nothing but checked foods (${checked} checked).`
    : `Right now: a meal is shown when it uses ${checked === 1 ? 'the checked food' : `at least one of the ${checked} checked foods`}.`;
}

/* The sentence for the switches in force at Categories level, or '' when
 * neither adds anything. `withChecked` is the number of categories that
 * still have a checked food. With only a few foods unchecked (the 'avoid'
 * reading) the switches do not act at this level, as the pipeline in
 * main.js decides. */
function groupReadingText({ intent, withChecked, match, scope }) {
  if (withChecked === 0) return 'Right now: no food is checked, so every dot is hidden.';
  if (intent === 'avoid') {
    return match === 'all' || scope === 'all'
      ? 'Right now: a dot is hidden once every food in it is unchecked. The switches act only '
        + 'once most foods are unchecked.'
      : '';
  }
  const parts = [];
  if (match === 'all') {
    parts.push(withChecked === 1
      ? 'AND keeps only a dot that holds the one category with a checked food'
      : `AND keeps only a dot that holds all ${withChecked} categories with a checked food `
        + '(a single category cannot; a food group might)');
  }
  if (scope === 'all') {
    parts.push('a dot is hidden when one of its categories has no checked food');
  }
  return parts.length > 0 ? `Right now: ${parts.join(', and ')}.` : '';
}

function buildTree(ingredients) {
  const byGroup = new Map(FOOD_GROUPS.map(name => [name, new Map()]));
  for (const ing of ingredients) {
    const group = byGroup.get(ing.food_group);
    if (!group) continue; // unknown food_group — ignored
    if (!group.has(ing.category)) group.set(ing.category, []);
    group.get(ing.category).push(ing);
  }
  // Alphabetical at every level (food groups, categories, ingredients) so
  // the tree can be scanned by name. FOOD_GROUPS itself is declared in a
  // semantic order that other code relies on, so the sort happens here.
  return [...FOOD_GROUPS]
    .sort((a, b) => a.localeCompare(b))
    .map(name => ({
      name,
      categories: [...byGroup.get(name).entries()]
        .map(([catName, leaves]) => ({
          name: catName,
          leaves: leaves.slice().sort((a, b) => a.name.localeCompare(b.name)),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .filter(g => g.categories.length > 0);
}

export function mountIngredientFilter(host, { state, ingredients }) {
  if (!host) return;

  const tree = buildTree(ingredients);
  const totalLeaves = ingredients.length;

  const { root: section, body } = createRailSection({
    title: 'Filter by ingredient',
    id: 'section-ingredient',
    tooltip: 'Uncheck a food to hide it. In Meals view every meal that lists it is hidden too. If you uncheck most foods the list works the other way round: meals are shown when they use the foods still checked.',
  });
  host.appendChild(section);

  const root = body;
  root.classList.add('ingredient-filter');
  root.innerHTML = `
    <p class="filter-help ingredient-filter-help muted"></p>
    <div class="ingredient-filter-controls">
      <input type="search" class="input ingredient-filter-search"
             placeholder="Search ingredients…"
             aria-label="Search ingredients">
      <span class="ingredient-filter-count muted"></span>
    </div>
    <div class="ingredient-filter-bulk-row">
      <button class="btn-link ingredient-filter-bulk" type="button"></button>
    </div>
    <div class="filter-modes-row">
      <div class="filter-mode-pair">
        <span class="filter-mode-label muted">Other foods:</span>
        <div class="filter-scope-toggle seg-group" role="group">
          <button type="button" class="seg-btn seg-btn-sm" data-scope="any">allowed</button>
          <button type="button" class="seg-btn seg-btn-sm" data-scope="all">not allowed</button>
        </div>
      </div>
      <div class="filter-mode-pair">
        <span class="filter-mode-label muted">Combine:</span>
        <div class="filter-match-toggle seg-group" role="group">
          <button type="button" class="seg-btn seg-btn-sm" data-match="any">OR</button>
          <button type="button" class="seg-btn seg-btn-sm" data-match="all">AND</button>
        </div>
      </div>
    </div>
    <p class="filter-help ingredient-filter-reading" aria-live="polite" hidden></p>
    <div class="ingredient-filter-collapse-all" hidden>
      <button class="btn-link ingredient-collapse-all-btn" type="button"
              title="Collapse every expanded food group and category">
        <span aria-hidden="true">⌃</span> Collapse all
      </button>
    </div>
    <div class="ingredient-filter-tree" role="group" aria-label="Ingredients by food group and category"></div>
  `;

  const helpEl      = root.querySelector('.ingredient-filter-help');
  const readingEl   = root.querySelector('.ingredient-filter-reading');
  const searchInput = root.querySelector('.ingredient-filter-search');
  const countEl     = root.querySelector('.ingredient-filter-count');
  const bulkBtn     = root.querySelector('.ingredient-filter-bulk');
  const matchGroup  = root.querySelector('.filter-match-toggle');
  const scopeGroup  = root.querySelector('.filter-scope-toggle');
  const modesRow    = root.querySelector('.filter-modes-row');
  const treeEl      = root.querySelector('.ingredient-filter-tree');
  const collapseAllBar = root.querySelector('.ingredient-filter-collapse-all');
  const collapseAllBtn = root.querySelector('.ingredient-collapse-all-btn');

  const HELP_BY_LEVEL = {
    individual: 'Uncheck a food to hide it.',
    category: 'At this level a dot is a group of foods (a category or a food group). '
      + 'It is hidden once every food in it is unchecked. If you uncheck most foods, the two '
      + 'switches below can also ask which categories a dot holds.',
    meal: 'Uncheck a food to hide it and every meal that lists it. If you uncheck most foods, '
      + 'the list works the other way round: a meal is shown when it uses the foods still '
      + 'checked, and the two switches below say how strictly.',
  };

  function applyViewLevel() {
    const level = state.get('viewLevel') || 'individual';
    modesRow.hidden = !SWITCH_LEVELS.includes(level);
    helpEl.textContent = HELP_BY_LEVEL[level] || HELP_BY_LEVEL.individual;
    const text = SWITCH_TEXT[level] || SWITCH_TEXT.meal;
    scopeGroup.setAttribute('aria-label', text.scopeName);
    scopeGroup.title = text.scopeTitle;
    matchGroup.setAttribute('aria-label', text.matchName);
    matchGroup.title = text.matchTitle;
  }
  state.subscribe(s => s.viewLevel, applyViewLevel);
  applyViewLevel();

  function refreshToggles() {
    const matchCur = state.get('ingredientFilterMatch') || 'any';
    matchGroup.querySelectorAll('[data-match]').forEach(btn => {
      const on = btn.dataset.match === matchCur;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    const scopeCur = state.get('ingredientFilterScope') || 'any';
    scopeGroup.querySelectorAll('[data-scope]').forEach(btn => {
      const on = btn.dataset.scope === scopeCur;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }
  matchGroup.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-match]');
    if (!btn) return;
    state.set({ ingredientFilterMatch: btn.dataset.match });
  });
  scopeGroup.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-scope]');
    if (!btn) return;
    state.set({ ingredientFilterScope: btn.dataset.scope });
  });
  state.subscribe(s => s.ingredientFilterMatch, refreshToggles);
  state.subscribe(s => s.ingredientFilterScope, refreshToggles);
  refreshToggles();

  const knownIds = new Set(ingredients.map(f => f.id));

  /* Say what the tree and the switches amount to right now, and mark the
   * switches idle while they have nothing to act on. The counts follow the
   * pipeline: at both levels an unchecked id that is no longer in the data
   * is ignored. */
  function refreshReading() {
    const level = state.get('viewLevel') || 'individual';
    const excludedIds = (state.get('ingredientFilter') || {}).excludedIds;
    const listed = Array.isArray(excludedIds) ? excludedIds : [];
    const match = state.get('ingredientFilterMatch') || 'any';
    const scope = state.get('ingredientFilterScope') || 'any';
    let text = '';
    let idle = false;

    if (level === 'meal') {
      const intentOf = filterRules.ingredientFilterIntent;
      const unchecked = listed.filter(id => knownIds.has(id)).length;
      const intent = typeof intentOf === 'function' ? intentOf(unchecked, totalLeaves) : null;
      idle = intent === 'avoid';
      if (intent !== null && unchecked > 0) {
        text = mealReadingText(intent, {
          checked: Math.max(0, totalLeaves - unchecked), unchecked, match, scope,
        });
      }
    } else if (level === 'category') {
      const excluded = new Set(listed.filter(id => knownIds.has(id)));
      const withChecked = new Set();
      for (const f of ingredients) {
        if (!excluded.has(f.id) && f.category) withChecked.add(f.category);
      }
      const intentOf = filterRules.ingredientFilterIntent;
      const intent = typeof intentOf === 'function' ? intentOf(excluded.size, totalLeaves) : 'have';
      idle = excluded.size === 0 || withChecked.size === 0 || intent === 'avoid';
      if (excluded.size > 0) text = groupReadingText({ intent, withChecked: withChecked.size, match, scope });
    }

    modesRow.classList.toggle('is-idle', idle);
    // The line is a live region; rewriting the same sentence would have it
    // read out again on every unrelated change.
    if (readingEl.textContent !== text) readingEl.textContent = text;
    readingEl.hidden = text === '';
  }
  state.subscribe(s => s.ingredientFilter, refreshReading);
  state.subscribe(s => s.viewLevel, refreshReading);
  state.subscribe(s => s.ingredientFilterMatch, refreshReading);
  state.subscribe(s => s.ingredientFilterScope, refreshReading);
  refreshReading();

  /* One bulk button whose label follows the majority: "Uncheck all" while
   * at least half the foods are checked, "Check all" otherwise. Unchecking
   * everything is the first step of "what can I make with these". */
  function refreshBulkLabel() {
    const filter = state.get('ingredientFilter') || { excludedIds: [] };
    const excluded = (filter.excludedIds || []).length;
    const checkedCount = totalLeaves - excluded;
    const majorityChecked = checkedCount * 2 >= totalLeaves;
    bulkBtn.textContent = majorityChecked ? 'Uncheck all' : 'Check all';
    bulkBtn.dataset.action = majorityChecked ? 'uncheck' : 'check';
  }
  bulkBtn.addEventListener('click', () => {
    const action = bulkBtn.dataset.action;
    if (action === 'uncheck') {
      state.set({ ingredientFilter: { excludedIds: ingredients.map(f => f.id) } });
    } else {
      state.set({ ingredientFilter: { excludedIds: [] } });
    }
  });
  state.subscribe(s => s.ingredientFilter, refreshBulkLabel);
  refreshBulkLabel();

  // Per-node DOM refs so updates are O(visible) not O(rerender).
  /** @type {Array<{ group, categories: Array<{ category, leaves: Array<{ingredient, checkbox, row}>, checkbox, row, body, disclose }>, checkbox, row, body, disclose }>} */
  const nodes = [];

  treeEl.innerHTML = tree.map((group, gi) => {
    const leavesInGroup = group.categories.reduce((acc, c) => acc + c.leaves.length, 0);
    return `
      <div class="filter-group" data-group="${escapeAttr(group.name)}">
        <div class="filter-row filter-row-group">
          <button class="filter-disclose" type="button" aria-expanded="true"
                  aria-label="${escapeAttr(group.name)}: categories">
            <span aria-hidden="true">▾</span>
          </button>
          <label class="filter-check">
            <input type="checkbox" class="filter-checkbox" data-level="group" data-gi="${gi}">
            <span class="filter-label">${escapeHtml(group.name)}</span>
          </label>
          <span class="filter-count muted">${leavesInGroup}</span>
        </div>
        <div class="filter-body">
          ${group.categories.map((cat, ci) => `
            <div class="filter-category" data-category="${escapeAttr(cat.name)}">
              <div class="filter-row filter-row-category">
                <button class="filter-disclose" type="button" aria-expanded="false"
                        aria-label="${escapeAttr(cat.name)}: ingredients">
                  <span aria-hidden="true">▸</span>
                </button>
                <label class="filter-check">
                  <input type="checkbox" class="filter-checkbox" data-level="category"
                         data-gi="${gi}" data-ci="${ci}">
                  <span class="filter-label">${escapeHtml(cat.name)}</span>
                </label>
                <span class="filter-count muted">${cat.leaves.length}</span>
              </div>
              <ul class="filter-leaves" hidden>
                ${cat.leaves.map((leaf, li) => `
                  <li class="filter-leaf" data-id="${escapeAttr(leaf.id)}">
                    <label class="filter-check">
                      <input type="checkbox" class="filter-checkbox" data-level="leaf"
                             data-gi="${gi}" data-ci="${ci}" data-li="${li}"
                             data-id="${escapeAttr(leaf.id)}">
                      <span class="filter-label">${escapeHtml(leaf.name)}</span>
                    </label>
                  </li>`).join('')}
              </ul>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }).join('');

  // Wire DOM refs into `nodes` so updates can target each checkbox cheaply.
  tree.forEach((group, gi) => {
    const groupEl = treeEl.querySelector(`.filter-group[data-group="${cssEscape(group.name)}"]`);
    const groupNode = {
      group, gi,
      el: groupEl,
      row: groupEl.querySelector('.filter-row-group'),
      checkbox: groupEl.querySelector(`.filter-checkbox[data-level="group"]`),
      body: groupEl.querySelector(':scope > .filter-body'),
      disclose: groupEl.querySelector(':scope > .filter-row-group .filter-disclose'),
      categories: [],
    };

    group.categories.forEach((cat, ci) => {
      const catEl = groupEl.querySelectorAll('.filter-category')[ci];
      const catNode = {
        category: cat, gi, ci,
        el: catEl,
        row: catEl.querySelector('.filter-row-category'),
        checkbox: catEl.querySelector(`.filter-checkbox[data-level="category"]`),
        body: catEl.querySelector('.filter-leaves'),
        disclose: catEl.querySelector('.filter-disclose'),
        leaves: [],
      };

      cat.leaves.forEach((leaf, li) => {
        const leafEl = catEl.querySelectorAll('.filter-leaf')[li];
        catNode.leaves.push({
          ingredient: leaf, gi, ci, li,
          el: leafEl,
          checkbox: leafEl.querySelector('.filter-checkbox'),
        });
      });

      groupNode.categories.push(catNode);
    });

    nodes.push(groupNode);
  });

  // Disclosure toggles — both food_group and category levels default
  // closed so the filter tree opens compact and the user picks which
  // branches to drill into.
  for (const groupNode of nodes) {
    setDisclosed(groupNode, false);
    groupNode.disclose.addEventListener('click', () => {
      const open = groupNode.body.hasAttribute('hidden') ? true : !isDisclosed(groupNode);
      setDisclosed(groupNode, open);
      refreshCollapseAll();
    });
    for (const catNode of groupNode.categories) {
      setDisclosed(catNode, false);
      catNode.disclose.addEventListener('click', () => {
        setDisclosed(catNode, !isDisclosed(catNode));
        refreshCollapseAll();
      });
    }
  }

  /* Section-internal "Collapse all": appears (sticky, just under the section
   * header) only while at least one food group or category branch is open,
   * and snaps the whole tree shut — distinct from the rail-level collapse
   * that closes entire sections. Hidden during an active search, since search
   * drives the open/closed state itself. */
  function anyBranchOpen() {
    return nodes.some(g => isDisclosed(g) || g.categories.some(c => isDisclosed(c)));
  }
  function refreshCollapseAll() {
    const searching = !!searchInput.value.trim();
    collapseAllBar.hidden = searching || !anyBranchOpen();
  }
  collapseAllBtn.addEventListener('click', () => {
    for (const groupNode of nodes) {
      for (const catNode of groupNode.categories) setDisclosed(catNode, false);
      setDisclosed(groupNode, false);
    }
    refreshCollapseAll();
  });

  // Checkbox click handlers — drive state mutations.
  // Native checkbox click semantics: indeterminate → checked → unchecked → checked → …
  // For groups/categories we override to: any state → if checked, uncheck all;
  // if not checked (= unchecked or indeterminate), check all. The browser has
  // already flipped `.checked` by the time `change` fires, so we read what it
  // wants and propagate to descendants.
  treeEl.addEventListener('change', (ev) => {
    const cb = ev.target;
    if (!(cb instanceof HTMLInputElement) || cb.type !== 'checkbox') return;
    const level = cb.dataset.level;
    const wantChecked = cb.checked;

    if (level === 'leaf') {
      const id = cb.dataset.id;
      const filter = state.get('ingredientFilter');
      const next = wantChecked ? includeIds(filter, [id]) : excludeIds(filter, [id]);
      state.set({ ingredientFilter: next });
      return;
    }

    if (level === 'category') {
      const cat = nodes[+cb.dataset.gi].categories[+cb.dataset.ci];
      const ids = cat.leaves.map(l => l.ingredient.id);
      const filter = state.get('ingredientFilter');
      const next = wantChecked ? includeIds(filter, ids) : excludeIds(filter, ids);
      state.set({ ingredientFilter: next });
      return;
    }

    if (level === 'group') {
      const group = nodes[+cb.dataset.gi];
      const ids = group.categories.flatMap(c => c.leaves.map(l => l.ingredient.id));
      const filter = state.get('ingredientFilter');
      const next = wantChecked ? includeIds(filter, ids) : excludeIds(filter, ids);
      state.set({ ingredientFilter: next });
      return;
    }
  });

  // Re-render checkbox state from the filter.
  function refreshCheckboxes() {
    const filter = state.get('ingredientFilter');
    const excluded = new Set(filter?.excludedIds || []);
    let active = 0;

    for (const groupNode of nodes) {
      let groupChecked = 0;
      let groupTotal = 0;

      for (const catNode of groupNode.categories) {
        let catChecked = 0;
        const catTotal = catNode.leaves.length;

        for (const leafNode of catNode.leaves) {
          const isExcluded = excluded.has(leafNode.ingredient.id);
          leafNode.checkbox.checked = !isExcluded;
          leafNode.checkbox.indeterminate = false;
          if (!isExcluded) { catChecked++; active++; }
        }

        if (catChecked === 0) {
          catNode.checkbox.checked = false;
          catNode.checkbox.indeterminate = false;
        } else if (catChecked === catTotal) {
          catNode.checkbox.checked = true;
          catNode.checkbox.indeterminate = false;
        } else {
          catNode.checkbox.checked = false;
          catNode.checkbox.indeterminate = true;
        }

        groupChecked += catChecked;
        groupTotal += catTotal;
      }

      if (groupChecked === 0) {
        groupNode.checkbox.checked = false;
        groupNode.checkbox.indeterminate = false;
      } else if (groupChecked === groupTotal) {
        groupNode.checkbox.checked = true;
        groupNode.checkbox.indeterminate = false;
      } else {
        groupNode.checkbox.checked = false;
        groupNode.checkbox.indeterminate = true;
      }
    }

    countEl.dataset.activeCount = String(active);
    countEl.dataset.totalCount = String(totalLeaves);
    updateCountText();
  }

  /* The count answers "how much of the list is still checked", which is
   * what decides the filter. While a search is typed it reports how many
   * rows the search found instead, since that is what the box is doing. */
  function updateCountText() {
    const checked = Number(countEl.dataset.activeCount ?? totalLeaves);
    const found = Number(countEl.dataset.visibleCount ?? totalLeaves);
    countEl.textContent = searchInput.value.trim()
      ? `${found} found`
      : `${checked} of ${totalLeaves} checked`;
  }

  // --- Search ---

  /* Foods are found with the app's own matcher, the one the header search
   * and the meal pickers use, so the other names a food carries in the data
   * ("minced turkey", "coriander" for cilantro) find it here too. A query
   * word may also sit inside a longer word ("berry" finds Strawberry), by
   * that matcher's rule. */
  function applySearch(q) {
    const query = q.trim();
    const found = query
      ? new Set(searchItems(ingredients, query, { limit: 0 }).map(hit => hit.item.id))
      : null;
    const nameMatches = (name) => matchesQuery(name, query, { insideWords: true });
    let visibleLeaves = 0;

    for (const groupNode of nodes) {
      let groupAnyVisible = false;
      const groupMatchesSelf = !!query && nameMatches(groupNode.group.name);

      for (const catNode of groupNode.categories) {
        let catAnyVisible = false;
        const catMatchesSelf = !query || groupMatchesSelf || nameMatches(catNode.category.name);

        for (const leafNode of catNode.leaves) {
          const visible = !query || catMatchesSelf || found.has(leafNode.ingredient.id);
          leafNode.el.hidden = !visible;
          if (visible) { catAnyVisible = true; visibleLeaves++; }
        }

        catNode.el.hidden = !catAnyVisible;
        if (catAnyVisible) groupAnyVisible = true;

        // While searching, force categories open so matches are visible;
        // when search clears, restore the user's manual open state by
        // collapsing categories (they default closed).
        if (query) setDisclosed(catNode, catAnyVisible);
        else       setDisclosed(catNode, false);
      }

      groupNode.el.hidden = !groupAnyVisible;
      // While searching, force groups open so matches are visible; when
      // search clears, collapse back to the default closed state.
      if (query) setDisclosed(groupNode, groupAnyVisible);
      else       setDisclosed(groupNode, false);
    }

    countEl.dataset.visibleCount = String(visibleLeaves);
    updateCountText();
    refreshCollapseAll();
  }

  searchInput.addEventListener('input', (ev) => applySearch(ev.target.value));

  // --- Initial render + subscriptions ---

  refreshCheckboxes();
  applySearch('');
  state.subscribe(s => s.ingredientFilter, refreshCheckboxes);
}

// --- Helpers ---

function isDisclosed(node) {
  return node.disclose.getAttribute('aria-expanded') === 'true';
}

function setDisclosed(node, open) {
  node.disclose.setAttribute('aria-expanded', open ? 'true' : 'false');
  node.disclose.querySelector('span').textContent = open ? '▾' : '▸';
  if (open) node.body.removeAttribute('hidden');
  else      node.body.setAttribute('hidden', '');
}

