/* The global state: every key, what it means, and the value it starts with.
 *
 * state.js holds the observable (get / set / subscribe); this file is the
 * list of keys, kept apart so the whole shape can be read in one place.
 * main.js replaces many of the starting values once the dataset has loaded
 * (they depend on the data), and core/persistence.js then lays the user's
 * saved values on top.
 *
 * "Saved" means the key is in PERSISTABLE_KEYS (core/persistence.js): it is
 * written to localStorage, exported, imported, and checked field by field on
 * the way back in. Anything not marked "Saved" lasts for the session only.
 * A new saved key needs three things: an entry here, an entry in
 * PERSISTABLE_KEYS, and a check in persistence.js (a key without a check is
 * never read back).
 */

export const INITIAL_STATE = {
  // ----- Appearance -------------------------------------------------------

  // Saved. 'light' | 'dark'. 'auto' is only the value before
  // ui/theme-toggle.js has run: it then settles on the theme kept under its
  // own storage key (the one index.html reads before first paint) or, with
  // none there, on the operating system's preference.
  theme: 'auto',

  // ----- Data -------------------------------------------------------------

  // The ingredient records (nutrients per 100 g). Set once at boot.
  ingredients: [],

  // { ranges } where ranges[nutrient] = { min, max } across the ingredients.
  normalized: null,

  // Bumped by main.js whenever the set of loaded meal records changes (the
  // corpus files arrive only when that source is switched on). Lists built
  // from meal data re-read when it changes.
  mealDataVersion: 0,

  // ----- What is plotted --------------------------------------------------

  // Saved. What one dot stands for:
  //   'individual' one ingredient | 'category' an average per group | 'meal'.
  viewLevel: 'individual',

  // Saved. At the 'category' level, the field that forms the groups:
  // 'food_group' | 'category' | 'subcategory'.
  categoryGroupBy: 'category',

  // Saved. '3d' | 'table'. Both show the same filtered dataset.
  view: '3d',

  // Saved. 'perspective' | 'orthographic'.
  cameraMode: 'perspective',

  // Saved. '100g' | 'serving'. The data is always per 100 g; 'serving'
  // multiplies each value by the item's own serving weight (core/unit.js) on
  // every surface: dot positions, sliders, table, detail panel.
  nutrientUnit: '100g',

  // ----- Axes -------------------------------------------------------------

  // Saved. Three entries, one per axis:
  //   { nutrient, direction, orientation, constraint: { min, max } }
  // `direction` ('min' | 'max') says which end is best; `orientation`
  // ('ascending' | 'descending') which way the axis runs; `constraint` is the
  // window being plotted. The three nutrients are always different.
  //
  // A window that suits per-100 g values is useless per serving, so each unit
  // keeps its own set: `axes100g` and `axesServing`. `axes` is the set for
  // the unit in use, and is what the scene and every control read; main.js
  // copies it into the matching slot on change and swaps it on a unit switch.
  // Seeded in main.js once the dataset ranges are known.
  axes: null,
  axes100g: null,
  axesServing: null,

  // Saved. Optional fourth axis: the nutrient drives dot radius, clamped to
  // the constraint window. Off = every dot the same size.
  sizeAxis: { enabled: false, nutrient: null, constraint: null },

  // Saved. { [nutrient]: { direction, orientation, constraint,
  // constraintServing? } }. Remembers a nutrient's settings while it is not
  // on an axis, so putting it back restores them. `constraint` is its
  // per-100 g window; `constraintServing` is the per-serving one, present
  // once the nutrient has been on an axis in that unit. Seeded in main.js.
  nutrientPrefs: null,

  // In an orthographic snap view, the index (0 | 1 | 2) of the axis pointing
  // at the camera: its label fades and its row in the Axes panel greys out.
  // null otherwise. Written by the render loop.
  hiddenAxisIndex: null,

  // Saved. Tick values, axis names and the Best / Worst markers can be hidden
  // when they cover dots.
  axisLabelsVisible: true,

  // Saved. Which end of the window stays put when zooming an axis from the
  // Axes panel: 'left' | 'center' | 'right'. Unset reads as 'center'.
  zoomAnchor: undefined,

  // ----- Colour -----------------------------------------------------------

  // Saved. 'rgb' (animal / plant / dairy blend) | 'food_group' (one colour
  // per food group).
  colorScheme: 'rgb',

  // Saved. Per colour scheme, the legend rows the user unticked. Items whose
  // dominant channel or food group is listed are filtered out.
  legendHidden: { rgb: [], food_group: [] },

  // ----- Table view -------------------------------------------------------

  // Saved. { [columnId]: boolean }. A column the map does not mention is
  // shown or hidden as that column's own default says (ui/table-view.js).
  tableColumns: null,

  // Saved. { [nutrient]: weight } for the Score column; 0 leaves the
  // nutrient out. A nutrient the map does not mention gets its default
  // weight (core/scoring.js).
  compositeWeights: null,

  // Saved. { column, direction: 'asc' | 'desc' }, or null for the natural
  // order.
  tableSort: null,

  // ----- Selection --------------------------------------------------------

  // Id of the selected / hovered item in the dataset currently plotted (an
  // ingredient, a category average or a meal), or null.
  selectedIngredientId: null,
  hoveredIngredientId: null,

  // Id of the search result under the pointer; its dot pulses without being
  // selected.
  previewIngredientId: null,

  // ----- Filters ----------------------------------------------------------
  //
  // Several filters carry two toggles of their own:
  //   ...Match  'any' | 'all' — must an item have one of the selected values,
  //             or every one of them?
  //   ...Scope  'any' | 'all' — may it also have values that are not
  //             selected ('any'), or must it have nothing else ('all')?
  // With X and Y selected in the ingredient filter, at the Meals level:
  //   Match all + Scope any — contains X and Y, and may contain Z
  //   Match any + Scope any — contains X or Y,  and may contain Z
  //   Match all + Scope all — contains X and Y, and nothing else
  //   Match any + Scope all — contains X or Y,  and nothing else

  // Saved. Ingredient ids unticked in the ingredient tree. Empty = no filter.
  ingredientFilter: { excludedIds: [] },
  ingredientFilterMatch: 'any',
  ingredientFilterScope: 'any',

  // Saved. Category names: `included` must be present, `excluded` hides
  // whatever has one. Both empty = no filter.
  categoryFilter: { included: [], excluded: [] },
  categoryFilterMatch: 'any',
  categoryFilterScope: 'any',

  // Saved. The same for food groups. The two toggles only matter at the Meals
  // level, where an item can belong to several groups.
  foodGroupFilter: { included: [], excluded: [] },
  foodGroupFilterMatch: 'any',
  foodGroupFilterScope: 'any',

  // Saved. Tags an item must carry. Empty = no filter.
  tagFilter: [],
  tagFilterMatch: 'any',
  tagFilterScope: 'any',

  // Saved. Meals level only. `dietFilter.included` holds diet keys (DIETS in
  // data/schema.js); a meal's diets are worked out at runtime from what is
  // plotted (core/diet-compatibility.js). `cuisineFilter.included` holds
  // cuisine names. Match 'all' = a meal must pass both the diet and the
  // cuisine test; 'any' = either.
  dietFilter: { included: [] },
  cuisineFilter: { included: [] },
  dietCuisineFilterMatch: 'all',
  dietCuisineFilterScope: 'any',

  // Saved. Keys from DIETARY_RESTRICTIONS (core/restrictions.js). Hides the
  // ingredients that carry an excluded `contains` tag, and the meals made
  // with them.
  restrictions: [],

  // Saved. Active rule filters: 'keto' | 'low-carb' (RULE_FILTERS in
  // core/keto.js). These are rules rather than slider positions because they
  // test per serving and per 100 g at once. An item must satisfy every one.
  ruleFilters: [],

  // Saved. Which meal sources are plotted and listed at the Meals level:
  //   curated  — the hand-written meals
  //   cookbook — recipes from the keto bread & pasta book
  //   mine     — the user's own meals
  //   corpus   — patterns derived from a recipe corpus; estimates, so off
  //              until asked for (their data files load on first use)
  mealSources: { curated: true, cookbook: true, mine: true, corpus: false },

  // Saved. "Modify all meals": categories added to, or removed from, the
  // category lists of the corpus patterns before they are plotted. A pattern
  // left with no category is hidden. Both empty = patterns plot as written.
  // The section, and its chips, show only at Meals level with the corpus
  // source on, the only place the change acts.
  mealComposition: { added: [], removed: [] },

  // Not saved, and no control fills it any more. It exists because older
  // saved state carried meal-only filters here: persistence.js folds those
  // into categoryFilter and foodGroupFilter when it meets them, and "Clear
  // all" in the active-filters panel still empties it.
  mealFilters: {
    ingredientIds: [], ingredientIdsExcluded: [],
    categories: [],    categoriesExcluded: [],
    nutrients: {},
    foodGroupsExcluded: [],
  },

  // True while the filters leave nothing visible in the current view. Drives
  // the warning in the active-filters panel. Recomputed on every filter pass.
  filtersHideAll: false,

  // ----- Nutrient ranges --------------------------------------------------

  // Saved. { [nutrient]: { min, max } }, one set per unit so that switching
  // unit never rescales a range: `thresholds` is per 100 g,
  // `thresholdsServing` per serving. The sliders edit the set for the unit in
  // use. Each is seeded in main.js from that unit's slider limits, which
  // means "no filter".
  thresholds: null,
  thresholdsServing: null,

  // Saved. 'filter' hides what falls outside the ranges; 'score' keeps
  // everything and colours each dot by how close it is to them.
  thresholdMode: 'filter',

  // Saved. How a preset button combines with the ranges already set:
  // 'narrowest' tightens, 'widest' loosens.
  nutrientProfileMode: 'narrowest',

  // ----- Keto -------------------------------------------------------------

  // Saved. The user's changes to the keto limits, or null for none. Never
  // read directly: go through resolveKetoSettings (core/keto.js), which fills
  // in KETO_DEFAULTS and keeps every number within range.
  ketoSettings: null,

  // Saved. Whether the Keto view is on (per serving, net carbs / fat /
  // protein axes, the keto rule filter).
  ketoView: false,

  // Saved. The view settings to put back when the Keto view is switched off,
  // or null. Settings only, never the meals or the day plan: restored with
  // those inside, it would undo whatever was added while the view was on.
  // persistence.js strips them from a snapshot it reads back.
  ketoViewSnapshot: null,

  // ----- Meals ------------------------------------------------------------

  // Saved. The user's own meals. Two shapes:
  //   gram recipe      { id, name, ingredients: [{ ingredientId, grams }],
  //                      servings?, yield_grams?, serving_label?, url?,
  //                      tags?, notes? }
  //   category remix   { id, name, ingredient_categories: [name, …],
  //                      ingredients: [], tags?, notes? }
  // `grams` are for the whole recipe. `servings` (≥ 1, default 1) is how many
  // portions it makes; `yield_grams` (default: the sum of the grams) is its
  // finished weight, for recipes that lose or gain water in cooking. A copy
  // of a shipped recipe also keeps that recipe's `serving_label` ("slice")
  // and the `url` of its source.
  // A remix saved from the detail panel may also carry:
  //   amounts: 'typical'  the gram weights are typical servings nobody chose;
  //                       the meal counts as an estimate until a weight is
  //                       edited in the meal builder
  //   serving_grams       a saved Categories remix keeps the serving of the
  //                       pattern it came from
  //   contains            restriction tags of its own, copied from the meal
  //                       it was remixed from
  userMeals: [],

  // The unsaved Remix of one meal, open in the detail panel:
  //   { mealId, categories: [...] } or { mealId, ingredients: [id, …] }
  // depending on remixMode. While it matches the selected meal, that meal is
  // plotted from the draft. null when nothing is being remixed.
  mealDraft: null,

  // Saved. What the Remix section edits: 'ingredient' (the meal's listed
  // ingredients) | 'category' (its broad categories).
  remixMode: 'ingredient',

  // Saved, but read by no current control: they belonged to lists that have
  // since left the rail. Kept so older saved state still loads cleanly.
  mealsCuratedOpen: false,
  mealsUserOpen: false,

  // ----- Day plan ---------------------------------------------------------

  // Saved. What the user plans to eat today:
  //   { entries: [{ id, refType: 'ingredient' | 'meal', refId, servings }] }
  // `refId` is an ingredient id or the id of any meal (shipped, cookbook or
  // the user's own). `servings` multiplies one serving of that item.
  dayPlan: { entries: [] },

  // Saved. Daily targets, or null for none:
  //   { net_carbs, protein, calories, fiber, sodium, potassium, magnesium }
  // each a number or null. Net carbs always has a target: without one here it
  // is ketoSettings.dailyNetCarbs. The others are unset until given.
  dayTargets: null,

  // ----- Panels -----------------------------------------------------------

  // Saved. On desktop both rails start open. On a phone the left rail is a
  // drawer that main.js starts closed, and the right rail is a bottom sheet
  // shown whenever something is selected, whatever this says.
  leftRailOpen: true,
  rightRailOpen: true,

  // Saved. The three corner panels. Readers treat anything but `false` as
  // open, so the two that start unset are open until the user (or the phone
  // layout, which shows one at a time) closes them.
  activeFiltersOpen: true,
  legendOpen: undefined,
  axisControlsOpen: undefined,
};
