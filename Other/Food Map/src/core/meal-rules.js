/* Rules that judge a MEAL by what the meal itself says it is made of.
 *
 * A shipped meal references broad categories ("Red meat") and lists a few
 * specific ingredients. Judging it through the categories alone goes wrong in
 * both directions: "Red meat" holds pork, so every steak dinner looked
 * restricted under Halal, and no category is made only of gluten, so
 * Gluten-free hid nothing. The rules here read the ingredients the meal lists,
 * and fall back to a whole category only when nothing in it could be used.
 *
 * Every function takes the raw record (meals JSON entry or user meal) and/or
 * the aggregate that is plotted. Where both say something, the aggregate wins:
 * it reflects a remix draft or "Modify all meals", i.e. what is on screen.
 */

import { NUTRIENT_TAG_RULES, NUTRIENT_TAG_KEYS } from '../data/schema.js';
import { mealCategoryNames } from './diet-compatibility.js';
import { containsTagText } from './restrictions.js';

/* Flavouring extracts. A recipe uses a few drops and an alcohol-free version
 * is a straight swap, so one of these does not hide a meal by itself; the
 * caller shows a note instead (the `soft` list below). */
export const SOFT_RESTRICTED_INGREDIENT_IDS = new Set([
  'vanilla-extract',
  'almond-extract',
]);

/* The only tag an extract is excused for. Almond extract is still a tree nut
 * to someone with a tree-nut allergy. */
const SOFT_TAGS = new Set(['alcohol']);

/* The alcohol-free counterpart of an extract, where the data has one, so
 * that "choose an alcohol-free one" can name a product. extract id → the id
 * of its stand-in. Callers check the stand-in against the loaded data and
 * the active restrictions before naming it. */
export const ALCOHOL_FREE_STAND_INS = Object.freeze({
  'vanilla-extract': 'vanilla-flavoring-alcohol-free',
});

/* Tags that describe when a dish is eaten. Only the dish can carry them: an
 * egg is a breakfast food, but that does not make a carbonara breakfast. */
export const MEAL_OCCASION_TAGS = ['breakfast', 'lunch', 'dinner', 'snack', 'dessert'];

const NUTRIENT_TAGS = new Set(NUTRIENT_TAG_KEYS);
const OCCASION_TAGS = new Set(MEAL_OCCASION_TAGS);

/**
 * Which "Meal sources" switch a meal answers to: 'curated', 'cookbook',
 * 'corpus' or 'mine'. Takes a shipped record or any meal aggregate.
 *
 * The two corpus files differ in how a pattern came by its name, not in what
 * it is, so they share one switch. A shipped record that names no source is
 * hand-written, which is also how the aggregation reads it. A user's own
 * record carries no source either, so it can only be told apart through its
 * aggregate (isUserMade); callers hold those records in a list of their own.
 */
export function mealSourceKey(meal) {
  if (!meal) return 'curated';
  if (meal.isUserMade === true || meal.source === 'user') return 'mine';
  if (meal.source === 'cookbook') return 'cookbook';
  if (meal.source === 'corpus' || meal.source === 'corpus-titled') return 'corpus';
  return 'curated';
}

/* Every id in the two corpus files starts with this, and no other shipped
 * meal's does (a unit test holds the data files to it). */
const CORPUS_ID_PREFIX = 'corpus-';

/**
 * Whether an id is that of a corpus pattern. The corpus files are only in
 * memory while their source has been asked for, so a pattern someone still
 * refers to (an entry in the day plan) can be recognised by its id alone.
 */
export function isCorpusMealId(id) {
  return typeof id === 'string' && id.startsWith(CORPUS_ID_PREFIX);
}

function gramRows(record) {
  return record && Array.isArray(record.ingredients) && record.ingredients.length > 0
    ? record.ingredients : null;
}

function exampleIds(record) {
  return record && Array.isArray(record.example_ingredients) && record.example_ingredients.length > 0
    ? record.example_ingredients : null;
}

/**
 * Ids of the ingredients a meal lists: the gram quantities of a recipe or a
 * user-built meal, otherwise its example ingredients. No repeats, in order.
 */
export function mealIngredientIds(rawMeal, agg) {
  const ids = [];
  const seen = new Set();
  const add = (id) => {
    if (typeof id !== 'string' || id === '' || seen.has(id)) return;
    seen.add(id);
    ids.push(id);
  };
  /* When the aggregate's examples ARE its ingredients (a user-built meal, an
   * ingredient-mode remix draft) that list is complete, and the raw record
   * must not be read instead: for a draft it is the meal the draft started
   * from, not the meal on screen. */
  const own = agg && agg.examplesAreIngredients === true ? exampleIds(agg) : null;
  if (own) {
    for (const id of own) add(id);
    return ids;
  }
  const grams = gramRows(agg) || gramRows(rawMeal);
  if (grams) {
    for (const row of grams) add(row && row.ingredientId);
    return ids;
  }
  for (const id of exampleIds(agg) || exampleIds(rawMeal) || []) add(id);
  return ids;
}

function matchedTags(ingredient, excludedTags) {
  const out = [];
  for (const tag of (ingredient && ingredient.contains) || []) {
    if (excludedTags.has(tag) && !out.includes(tag)) out.push(tag);
  }
  return out;
}

function isSoftMatch(ingredientId, tags) {
  return SOFT_RESTRICTED_INGREDIENT_IDS.has(ingredientId) && tags.every(tag => SOFT_TAGS.has(tag));
}

const tagLabel = containsTagText;

/**
 * Do the active restrictions hide this meal?
 *
 *   excludedTags          — excludedTagsFor(state.restrictions)
 *   ingredientById        — Map(id → ingredient)
 *   ingredientsByCategory — Map(category name → [ingredient])
 *
 * Hidden when the meal's own `contains` has an excluded tag, when an
 * ingredient it lists has one (flavouring extracts excused for alcohol), or
 * when one of its categories has no member left that could be used.
 *
 * Returns { hidden, reasons, soft }: `reasons` are short phrases for the
 * "why is this hidden" text, `soft` lists the excused extracts as
 * { ingredientId, tags } so the caller can suggest an alcohol-free one.
 */
export function mealRestrictionStatus(rawMeal, agg, {
  excludedTags = null, ingredientById = null, ingredientsByCategory = null,
} = {}) {
  const status = { hidden: false, reasons: [], soft: [] };
  if (!excludedTags || excludedTags.size === 0) return status;
  if (!rawMeal && !agg) return status;

  const own = (rawMeal && Array.isArray(rawMeal.contains)) ? rawMeal.contains
    : (agg && Array.isArray(agg.contains)) ? agg.contains : [];
  const ownHits = own.filter((tag, i) => excludedTags.has(tag) && own.indexOf(tag) === i);
  if (ownHits.length > 0) {
    status.hidden = true;
    status.reasons.push(`Marked as containing ${ownHits.map(tagLabel).join(', ')}`);
  }

  if (ingredientById) {
    const listed = [];
    for (const id of mealIngredientIds(rawMeal, agg)) {
      const ingredient = ingredientById.get(id);
      if (!ingredient) continue;
      const tags = matchedTags(ingredient, excludedTags);
      if (tags.length === 0) continue;
      if (isSoftMatch(id, tags)) {
        status.soft.push({ ingredientId: id, tags });
      } else {
        listed.push(`${ingredient.name || id} (${tags.map(tagLabel).join(', ')})`);
      }
    }
    if (listed.length > 0) {
      status.hidden = true;
      status.reasons.push(`Lists ${listed.join(', ')}`);
    }
  }

  if (ingredientsByCategory) {
    const categories = agg
      ? mealCategoryNames(agg, ingredientById)
      : (Array.isArray(rawMeal.ingredient_categories) ? rawMeal.ingredient_categories : []);
    const blocked = [];
    for (const name of categories) {
      const members = ingredientsByCategory.get(name);
      if (!members || members.length === 0 || blocked.includes(name)) continue;
      /* An excused extract still counts as usable, or a category holding
       * nothing but extracts would hide the meals the excuse exists for. */
      const usable = members.some((member) => {
        const tags = matchedTags(member, excludedTags);
        return tags.length === 0 || isSoftMatch(member.id, tags);
      });
      if (!usable) blocked.push(name);
    }
    if (blocked.length > 0) {
      status.hidden = true;
      status.reasons.push(`Every food in ${blocked.join(', ')} is restricted`);
    }
  }

  return status;
}

/* The aggregates whose make-up is a list of specific foods rather than of
 * categories; the same test mealCategoryNames applies, so a meal's category
 * list and its food groups are always read from the same place. */
function definedByIngredients(agg) {
  return agg.kind === 'exact' || agg.kind === 'ingredient' || agg.examplesAreIngredients === true;
}

/**
 * The food groups a meal is made of, as a Set.
 *
 *   ingredientById       — Map(id → ingredient)
 *   foodGroupsByCategory — Map(category name → Set of food groups)
 *
 * A meal defined by its ingredients (a gram recipe, a user-built meal, an
 * ingredient-mode draft) is exactly those foods. Going through their
 * categories instead would add groups the meal does not contain: "Cream &
 * butter" holds dairy and rendered fats alike, so beef tallow would make a
 * meal count as dairy. An estimate names categories only, and takes every
 * group its categories hold.
 */
export function mealFoodGroups(agg, { ingredientById = null, foodGroupsByCategory = null } = {}) {
  const groups = new Set();
  if (!agg) return groups;
  if (ingredientById && definedByIngredients(agg)) {
    for (const id of mealIngredientIds(null, agg)) {
      const ingredient = ingredientById.get(id);
      if (ingredient && ingredient.food_group) groups.add(ingredient.food_group);
    }
    return groups;
  }
  if (!foodGroupsByCategory) return groups;
  for (const name of mealCategoryNames(agg, ingredientById)) {
    const ofCategory = foodGroupsByCategory.get(name);
    if (ofCategory) for (const group of ofCategory) groups.add(group);
  }
  return groups;
}

/**
 * The tags a meal answers to in the tag filter:
 *   - nutrient tags (high-protein, low-cal, …) from the meal's own numbers;
 *   - occasion tags (breakfast, dinner, …) from the meal's own tag list only;
 *   - every other tag (fermented, cured, smoked, …) from the meal's own tag
 *     list or from an ingredient it lists.
 * `agg` is the meal aggregate; `rawMeal` is only needed when the aggregate
 * carries no ingredient list.
 */
export function mealTags(agg, ingredientById = null, rawMeal = null) {
  if (!agg) return [];
  const tags = [];
  const add = (tag) => { if (!tags.includes(tag)) tags.push(tag); };
  for (const key of NUTRIENT_TAG_KEYS) {
    if (NUTRIENT_TAG_RULES[key](agg)) add(key);
  }
  for (const tag of Array.isArray(agg.tags) ? agg.tags : []) {
    if (!NUTRIENT_TAGS.has(tag)) add(tag);
  }
  if (ingredientById) {
    for (const id of mealIngredientIds(rawMeal, agg)) {
      const ingredient = ingredientById.get(id);
      for (const tag of (ingredient && Array.isArray(ingredient.tags)) ? ingredient.tags : []) {
        if (!NUTRIENT_TAGS.has(tag) && !OCCASION_TAGS.has(tag)) add(tag);
      }
    }
  }
  return tags;
}
