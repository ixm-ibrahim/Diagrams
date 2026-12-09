/* Dietary restriction definitions.
 *
 * Each restriction maps to a set of `contains` tags. An ingredient is
 * hidden if ANY active restriction's tag set intersects with the
 * ingredient's `contains` array. Restrictions compose by union — picking
 * Vegan + Gluten-free hides everything either one would hide. How a MEAL is
 * judged against the same tags is in core/meal-rules.js.
 *
 * Group structure is for UI rendering only (dietary patterns vs allergies
 * vs religious). The filter logic doesn't care which group a restriction
 * is in.
 *
 * `note` is shown beside the checkbox. A restriction is a tag match and
 * nothing more, so each note says what the match covers and what it leaves
 * unchecked; nobody should read "Halal" or "Gluten-free" here as a
 * certificate.
 */

/* `caffeine` is carried by coffee, tea, cola, energy drinks and cocoa-derived
 * products. `gelatin` marks gelatin whose source the data does not state;
 * pig skin is a common source, so Halal treats an unstated one as not
 * permitted. `halal_disputed_animal` marks an animal the schools of Islamic
 * law disagree on (frog, alligator, land snails); Halal takes the stricter
 * view and hides it, so a permitted one can be shown again by taking the tag
 * off its row. */
export const CONTAINS_TAGS = [
  'meat', 'fish', 'shellfish', 'pork', 'dairy', 'eggs', 'gluten',
  'tree_nut', 'peanut', 'soy', 'sesame', 'alcohol', 'honey',
  'animal_byproduct', 'caffeine', 'gelatin', 'halal_disputed_animal',
];

/* A tag as it reads inside a sentence ("contains tree nut"). The names are
 * written for the data files; one of them tells a reader nothing as it
 * stands, so it gets words of its own. Every place that names a tag to the
 * user goes through here, so that no reason shows a data name. */
const TAG_WORDS = { halal_disputed_animal: 'an animal the schools of law differ on' };

export function containsTagText(tag) {
  return TAG_WORDS[tag] || String(tag).replace(/_/g, ' ');
}

const LISTED_NOT_GUARANTEED = 'based on the ingredients a meal lists, not a guarantee.';

/* The three meat-free patterns name `pork` and `gelatin` as well as `meat`
 * and `animal_byproduct`. A dish that is pork by definition, or set with
 * gelatin, says so with that one tag on the meal record; without these
 * entries such a meal would also need `meat` or `animal_byproduct` spelled
 * out to stay off a vegetarian's map. */
export const DIETARY_RESTRICTIONS = [
  // Lifestyle / pattern
  { key: 'vegetarian',   label: 'Vegetarian',       group: 'Diet',     excludes: ['meat', 'pork', 'fish', 'shellfish', 'gelatin', 'animal_byproduct'],
    note: 'Hides meat (pork included), fish, shellfish, gelatin and other animal by-products such as lard; does not check rennet in cheese or how a prepared food was made.' },
  { key: 'vegan',        label: 'Vegan',            group: 'Diet',     excludes: ['meat', 'pork', 'fish', 'shellfish', 'gelatin', 'animal_byproduct', 'dairy', 'eggs', 'honey'],
    note: 'Hides meat (pork included), fish, shellfish, gelatin and other animal by-products, dairy, eggs and honey; does not check additives or how a prepared food was made.' },
  { key: 'pescatarian',  label: 'Pescatarian',      group: 'Diet',     excludes: ['meat', 'pork', 'gelatin', 'animal_byproduct'],
    note: 'Hides meat (pork included), gelatin and other animal by-products, and keeps fish and shellfish; does not check how a prepared food was made.' },
  // Religious
  { key: 'halal',        label: 'Halal',            group: 'Religious', excludes: ['pork', 'alcohol', 'gelatin', 'halal_disputed_animal'],
    note: 'Hides pork, alcohol, gelatin of unstated origin, and frog, alligator and land snails, on which the schools of law differ; does not judge other animals such as shellfish, or verify slaughter or certification.' },
  { key: 'kosher',       label: 'Kosher (pork and shellfish only)', group: 'Religious', excludes: ['pork', 'shellfish'],
    note: 'Hides pork and shellfish only; does not check which other animals, birds and fish are kosher (rabbit, camel and catfish stay), slaughter, certification, gelatin or the mixing of meat and dairy.' },
  // Allergies / intolerances
  { key: 'gluten_free',  label: 'Gluten-free',      group: 'Allergy',  excludes: ['gluten'],
    note: `Hides foods tagged as containing gluten and meals that list one; ${LISTED_NOT_GUARANTEED}` },
  { key: 'dairy_free',   label: 'Dairy-free',       group: 'Allergy',  excludes: ['dairy'],
    note: `Hides dairy foods and meals that list one; ${LISTED_NOT_GUARANTEED}` },
  { key: 'tree_nut_free',label: 'Tree-nut allergy', group: 'Allergy',  excludes: ['tree_nut'],
    note: `Hides tree nuts, foods made from them and meals that list one; ${LISTED_NOT_GUARANTEED}` },
  { key: 'peanut_free',  label: 'Peanut allergy',   group: 'Allergy',  excludes: ['peanut'],
    note: `Hides peanuts, foods made from them and meals that list one; ${LISTED_NOT_GUARANTEED}` },
  { key: 'egg_free',     label: 'Egg allergy',      group: 'Allergy',  excludes: ['eggs'],
    note: `Hides eggs, foods made with them and meals that list one; ${LISTED_NOT_GUARANTEED}` },
  { key: 'soy_free',     label: 'Soy allergy',      group: 'Allergy',  excludes: ['soy'],
    note: `Hides soy foods and meals that list one; soybean oil inside prepared foods (mayonnaise, shortening) and the soy lecithin in plain chocolate, frostings and sprinkles are not tracked, and the filter is ${LISTED_NOT_GUARANTEED}` },
  { key: 'shellfish_free', label: 'Shellfish allergy', group: 'Allergy', excludes: ['shellfish'],
    note: `Hides shellfish, foods made with them and meals that list one; ${LISTED_NOT_GUARANTEED}` },
  { key: 'fish_free',    label: 'Fish allergy',     group: 'Allergy',  excludes: ['fish'],
    note: `Hides fish, foods made with it and meals that list one; ${LISTED_NOT_GUARANTEED}` },
  { key: 'sesame_free',  label: 'Sesame allergy',   group: 'Allergy',  excludes: ['sesame'],
    note: `Hides sesame, foods made with it and meals that list one; ${LISTED_NOT_GUARANTEED}` },
  // Sensitivities
  { key: 'caffeine_free',label: 'Caffeine-free',    group: 'Sensitivity', excludes: ['caffeine'],
    note: `Hides coffee, tea, cola, energy drinks and cocoa products, and meals that list one; ${LISTED_NOT_GUARANTEED}` },
];

const BY_KEY = new Map(DIETARY_RESTRICTIONS.map(r => [r.key, r]));

/* Given the list of active restriction keys, return the union of tags
 * that should hide an ingredient. */
export function excludedTagsFor(activeKeys) {
  const out = new Set();
  for (const key of activeKeys || []) {
    const r = BY_KEY.get(key);
    if (!r) continue;
    for (const t of r.excludes) out.add(t);
  }
  return out;
}

/* Predicate: would the active restrictions hide this ingredient? */
export function isRestricted(ingredient, excludedTags) {
  if (!excludedTags || excludedTags.size === 0) return false;
  const contains = ingredient.contains || [];
  for (const t of contains) if (excludedTags.has(t)) return true;
  return false;
}

/* Given the active restriction keys and the ingredient list, return the
 * set of ingredient ids that pass (i.e., are NOT restricted). Returns null
 * when there are no active restrictions, signaling "no filter". */
export function passingIngredientIds(ingredients, activeKeys) {
  const tags = excludedTagsFor(activeKeys);
  if (tags.size === 0) return null;
  const out = new Set();
  for (const ing of ingredients) {
    if (!isRestricted(ing, tags)) out.add(ing.id);
  }
  return out;
}

/* Group restrictions by their `group` field for grouped UI rendering. */
export function groupedRestrictions() {
  const groups = new Map();
  for (const r of DIETARY_RESTRICTIONS) {
    if (!groups.has(r.group)) groups.set(r.group, []);
    groups.get(r.group).push(r);
  }
  return [...groups.entries()].map(([group, items]) => ({ group, items }));
}
