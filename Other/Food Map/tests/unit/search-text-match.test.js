import { test, assert, assertEqual, loadData } from '../lib/harness.js';
import {
  normalizeText, singularize, tokenize, matchesQuery, searchItems,
} from '../../src/core/text-match.js';

/* Expected values are worked out here without the matcher: a name "has the
 * word" when one of its plain lowercase words equals one of the given forms. */
function plainWords(text) {
  return String(text).normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
}
const hasWord = (text, ...forms) => plainWords(text).some(word => forms.includes(word));

/* Several browser suites share this machine, and under that load a fetch of
 * the large data files now and then fails outright. One retry tells that
 * apart from a file that is really missing. */
async function load(path) {
  try {
    return await loadData(path);
  } catch {
    await new Promise(resolve => setTimeout(resolve, 500));
    return loadData(path);
  }
}

let ingredientCache = null;
async function ingredients() {
  if (!ingredientCache) ingredientCache = await load('src/data/ingredients.json');
  return ingredientCache;
}

const names = (results) => results.map(r => r.item.name);
const named = (...list) => list.map(name => ({ name }));

// ---------------------------------------------------------------- normalizeText

test('normalizeText lowercases, strips accents and turns punctuation into spaces', () => {
  assertEqual(normalizeText('Egg (whole)'), 'egg whole');
  assertEqual(normalizeText('  Ground beef (80/20) '), 'ground beef 80 20');
  assertEqual(normalizeText('Crème fraîche'), 'creme fraiche');
  assertEqual(normalizeText('Jalapeño'), 'jalapeno');
  assertEqual(normalizeText('All-purpose flour'), 'all purpose flour');
  assertEqual(normalizeText(null), '');
  assertEqual(normalizeText(undefined), '');
  assertEqual(normalizeText('(,)'), '');
});

test('normalizeText folds the Latin letters that have no accent to strip', () => {
  assertEqual(normalizeText('Smørrebrød'), 'smorrebrod');
  assertEqual(normalizeText('Bœuf bourguignon'), 'boeuf bourguignon');
  assertEqual(normalizeText('Weißwurst'), 'weisswurst');
  assertEqual(normalizeText('Żurek i Łazanki'), 'zurek i lazanki');
});

test('normalizeText reads "&" as "and" and drops the apostrophe of a possessive', () => {
  assertEqual(normalizeText('Salt & seasonings'), 'salt and seasonings');
  assertEqual(normalizeText("Farmer's cheese"), 'farmers cheese');
  assertEqual(normalizeText('Shepherd’s pie'), 'shepherds pie');
  assertEqual(normalizeText("Kids' lunchbox"), 'kids lunchbox');
  // Any other apostrophe separates, so the noun after an elision starts a word.
  assertEqual(normalizeText("Piment d'Espelette"), 'piment d espelette');
  assertEqual(normalizeText("'Nduja"), 'nduja');
});

test('normalizeText keeps letters of other scripts', () => {
  assertEqual(normalizeText('كبسة  لحم'), 'كبسة لحم');
  assertEqual(normalizeText('Μουσακάς'), 'μουσακας');
  assertEqual(normalizeText('宫保鸡丁'), '宫保鸡丁');
});

// ------------------------------------------------------------------ singularize

test('singularize handles ordinary English plurals', () => {
  const cases = {
    eggs: 'egg', almonds: 'almond', mushrooms: 'mushroom', avocados: 'avocado',
    tomatoes: 'tomato', potatoes: 'potato', berries: 'berry', cherries: 'cherry',
    leaves: 'leaf', loaves: 'loaf', peaches: 'peach', sandwiches: 'sandwich',
    radishes: 'radish', boxes: 'box', olives: 'olive', chives: 'chive',
    cheeses: 'cheese', cookies: 'cookie', brownies: 'brownie', pies: 'pie',
    fries: 'fry', chickpeas: 'chickpea', greens: 'green', chillies: 'chilli',
  };
  for (const [plural, singular] of Object.entries(cases)) {
    assertEqual(singularize(plural), singular, plural);
  }
});

test('singularize leaves words alone that only end in "s"', () => {
  const unchanged = [
    'hummus', 'asparagus', 'couscous', 'swiss', 'molasses', 'citrus',
    'bass', 'watercress', 'haggis', 'octopus', 'boneless', 'gas', 'egg', 'rice', '',
  ];
  for (const word of unchanged) assertEqual(singularize(word), word, word);
});

test('tokenize gives singular words in their standard spelling', () => {
  assertEqual(tokenize('Greek yoghurts'), ['greek', 'yogurt']);
  assertEqual(tokenize('Bay leaves'), ['bay', 'leaf']);
  assertEqual(tokenize('Red chillies (dried)'), ['red', 'chili', 'dried']);
  assertEqual(tokenize('Flavoured milks'), ['flavored', 'milk']);
  assertEqual(tokenize('Chilean sea bass'), ['chilean', 'sea', 'bass']);
  assertEqual(tokenize('  '), []);
});

// ----------------------------------------------------------------- matchesQuery

test('matchesQuery: every query word must start a word, in any order', () => {
  assert(matchesQuery('Egg (whole)', 'whole egg'), 'word order does not matter');
  assert(matchesQuery('Egg (whole)', 'egg wh'), 'a word still being typed matches as a prefix');
  assert(matchesQuery('Chicken breast (skinless)', 'skin chick'), 'prefixes in any order');
  assert(!matchesQuery('Cheddar', 'cheddar cheese'), 'a word the text lacks rules it out');
  assert(!matchesQuery('Egg (whole)', 'egg yolk'), 'one matching word is not enough');
});

test('matchesQuery: an empty query matches everything', () => {
  assert(matchesQuery('Anything', ''));
  assert(matchesQuery('Anything', '   '));
  assert(matchesQuery('Anything', null));
  assert(matchesQuery('', ''));
  assert(!matchesQuery('', 'egg'));
  assert(!matchesQuery(null, 'egg'));
});

test('matchesQuery: plurals match in both directions', () => {
  assert(matchesQuery('Egg (whole)', 'eggs'));
  assert(matchesQuery('Almond', 'almonds'));
  assert(matchesQuery('Tomato', 'tomatoes'));
  assert(matchesQuery('Tomato', 'tomatos'));
  assert(matchesQuery('Avocado', 'avocados'));
  assert(matchesQuery('White mushroom', 'mushrooms'));
  assert(matchesQuery('Blueberry', 'blueberries'));
  assert(matchesQuery('Bay leaf', 'bay leaves'));
  assert(matchesQuery('Meat loaf', 'loaves'));
  assert(matchesQuery('Chicken thigh', 'chicken thighs'));
  assert(matchesQuery('Curry leaves', 'curry leaf'), 'plural text, singular query');
  assert(matchesQuery('Mixed berries', 'berry'));
  assert(matchesQuery('Collard greens', 'green'));
  assert(matchesQuery('Hummus', 'hummus'));
  assert(matchesQuery('Swiss chard', 'swiss'));
});

test('matchesQuery: a plural still being typed keeps matching', () => {
  for (const partial of ['tomato', 'tomatoe', 'tomatoes']) assert(matchesQuery('Tomato', partial), partial);
  for (const partial of ['berr', 'berri', 'berrie', 'berries']) assert(matchesQuery('Goji berry', partial), partial);
  for (const partial of ['leav', 'leave', 'leaves']) assert(matchesQuery('Bay leaf', partial), partial);
  for (const partial of ['peache', 'peaches']) assert(matchesQuery('Peach', partial), partial);
});

test('matchesQuery: matches at word starts, and a full plural is not a prefix of other words', () => {
  assert(matchesQuery('Lard', 'lard'));
  assert(!matchesQuery('Collard greens', 'lard'), '"lard" is not a word start in "Collard"');
  assert(!matchesQuery('Beef flank steak', 'tea'));
  assert(matchesQuery('Peach', 'pea'), 'a prefix matches');
  assert(!matchesQuery('Peach', 'peas'), 'but "peas" is the plural of another word');
  assert(matchesQuery('Pea protein', 'peas'));
  assert(!matchesQuery('Eggplant', 'eggs'));
});

test('matchesQuery looks inside words only when asked to', () => {
  assert(!matchesQuery('Strawberry', 'berry'));
  assert(matchesQuery('Strawberry', 'berry', { insideWords: true }));
  assert(matchesQuery('Strawberry jam', 'jam berries', { insideWords: true }), 'mixed with a word-start match');
  assert(!matchesQuery('Rice', 'ice', { insideWords: true }), 'not this close to the start of a word');
  assert(!matchesQuery('Strawberry', 'rr', { insideWords: true }), 'not for two letters');
  assert(!matchesQuery('Strawberry', 'melon', { insideWords: true }));
});

test('matchesQuery: accents are ignored on both sides', () => {
  assert(matchesQuery('Jalapeño', 'jalapeno'));
  assert(matchesQuery('Jalapeno popper', 'jalapeño'));
  assert(matchesQuery('Gruyère', 'gruyere'));
  assert(matchesQuery('Crème fraîche', 'creme fraiche'));
  assert(matchesQuery('Açaí berry', 'acai'));
});

test('matchesQuery: British and American spellings are the same word', () => {
  assert(matchesQuery('Yogurt (Greek)', 'yoghurt'));
  assert(matchesQuery('Yoghurt', 'yogurt'));
  assert(matchesQuery('Yogurt (Greek)', 'greek yoghurts'));
  for (const partial of ['yog', 'yogh', 'yoghu', 'yoghur', 'yoghurt']) {
    assert(matchesQuery('Yogurt (Greek)', partial), `while typing: ${partial}`);
  }
  assert(matchesQuery('Chili powder', 'chilli'));
  assert(matchesQuery('Chilli flakes', 'chili'));
  assert(matchesQuery('Green chile', 'chillies'));
  assert(matchesQuery('Flavored water', 'flavoured'));
  assert(matchesQuery('Natural flavour', 'flavor'));
  assert(matchesQuery('Food coloring', 'colouring'));
  assert(matchesQuery('Colour', 'color'));
  assert(matchesQuery('Fiber supplement', 'fibre'));
  assert(matchesQuery('Fibre', 'fiber'));
  assert(matchesQuery('Cheese omelet', 'omelette'));
  assert(matchesQuery('BBQ sauce', 'barbecue sauce'));
  assert(!matchesQuery('Chilean sea bass', 'chili'), 'a longer word is not a spelling of a shorter one');
});

test('matchesQuery: "&" and "and", spaces and hyphens do not get in the way', () => {
  assert(matchesQuery('Chicken & rice bowl', 'chicken and rice'));
  assert(matchesQuery('Fish and chips', 'fish & chips'));
  assert(matchesQuery('Fish and chips', 'fish chips'));
  assert(matchesQuery("Farmer's cheese", 'farmers cheese'));
  assert(matchesQuery("Farmer's cheese", 'farmer cheese'));
  assert(matchesQuery("Za'atar", 'zaatar'));
  assert(matchesQuery("S'mores", 'smores'));
  assert(matchesQuery("Piment d'Espelette", 'espelette'));
  assert(matchesQuery('Flax seed', 'flaxseed'), 'two words typed as one');
  assert(matchesQuery('Ground flax seed', 'flaxseeds'));
  assert(matchesQuery('T-bone steak', 'tbone'));
  assert(matchesQuery('Cornstarch', 'corn starch'), 'one word typed as two');
  assert(matchesQuery('All-purpose flour', 'all purpose'));
});

test('matchesQuery: a word in another script may sit anywhere inside a word', () => {
  assert(matchesQuery('الكبسة باللحم', 'كبسة'), 'Arabic attaches the article to the word');
  assert(matchesQuery('宫保鸡丁', '鸡丁'), 'Chinese does not space its words');
  assert(!matchesQuery('الكبسة باللحم', 'دجاج'));
});

// ------------------------------------------------------------------ searchItems

test('searchItems ranks exact > same words > prefix > all words > alias > extra > inside a word', () => {
  const items = [
    { name: 'Buttermilk whole wheat pancakes' },                  // "milk" only inside a word
    { name: 'Latte', uses: ['Espresso', 'Milk (whole)'] },        // extra
    { name: 'Full-fat dairy drink', aliases: ['whole milk'] },    // alias
    { name: 'Powdered whole milk' },                              // all words
    { name: 'Whole milk powder' },                                // prefix
    { name: 'Milk (whole)' },                                     // same words, other order
    { name: 'Whole milk' },                                       // exact
    { name: 'Skim milk' },                                        // no match
  ];
  const results = searchItems(items, 'whole milk', { getExtra: item => item.uses || [] });
  assertEqual(names(results), [
    'Whole milk', 'Milk (whole)', 'Whole milk powder', 'Powdered whole milk',
    'Full-fat dairy drink', 'Latte', 'Buttermilk whole wheat pancakes',
  ]);
  assertEqual(results.map(r => r.matched), ['name', 'name', 'name', 'name', 'alias', 'extra', 'name']);
  for (let i = 1; i < results.length; i++) {
    assert(results[i - 1].score > results[i].score, `scores fall from row ${i - 1} to row ${i}`);
  }
});

test('searchItems: a joining word does not cost a name its rank', () => {
  const items = named('Baked chicken and rice', 'Chicken rice casserole', 'Chicken & rice bowl', 'Chicken and rice');
  assertEqual(names(searchItems(items, 'chicken rice')),
    ['Chicken and rice', 'Chicken & rice bowl', 'Chicken rice casserole', 'Baked chicken and rice']);
  assertEqual(names(searchItems(items, 'chicken and rice')),
    ['Chicken and rice', 'Chicken & rice bowl', 'Baked chicken and rice'], 'typed in full it is still required');
  assertEqual(names(searchItems(named('French onion soup', 'Onion soup', 'Egg on toast'), 'on')),
    ['Onion soup', 'Egg on toast', 'French onion soup'], 'a last word that may still be growing is kept');
});

test('searchItems: a name only starts with the query when its earlier words are complete', () => {
  assertEqual(names(searchItems(named('Seasoned salt', 'Sea salt flakes', 'Salt (sea)', 'Flaky sea salt'), 'sea salt')),
    ['Salt (sea)', 'Sea salt flakes', 'Flaky sea salt', 'Seasoned salt']);
  assertEqual(names(searchItems(named('Egg yolk', 'Egg white', 'Egg (whole)'), 'eggs wh')),
    ['Egg (whole)', 'Egg white'], 'the last word may be unfinished');
});

test('searchItems breaks ties alphabetically', () => {
  const results = searchItems(named('Egg yolk', 'Eggplant', 'Egg white', 'Egg (whole)', 'Egg noodles'), 'egg');
  assertEqual(names(results), ['Egg (whole)', 'Egg noodles', 'Egg white', 'Egg yolk', 'Eggplant']);
  const lower = searchItems(named('Scotch egg', 'Duck egg', 'Century egg'), 'egg');
  assertEqual(names(lower), ['Century egg', 'Duck egg', 'Scotch egg']);
});

test('searchItems ranks before it applies the limit', () => {
  const items = [];
  for (let i = 0; i < 3000; i++) items.push({ name: `Lardy cake number ${i}` });
  items.push({ name: 'Collard greens' }, { name: 'Lard' });
  const top = searchItems(items, 'lard', { limit: 5 });
  assertEqual(top.length, 5);
  assertEqual(top[0].item.name, 'Lard', 'the exact match is first although it is last in the list');
  assertEqual(searchItems(items, 'lard', { limit: 0 }).length, 3002, 'limit 0 returns every match');
  assertEqual(searchItems(items, 'lard').length, 20, 'the default limit is 20');
});

test('searchItems: "lard" lists Lard before Collard greens', () => {
  const items = named('Collard greens', 'Lard', 'Mallard duck', 'Lardo');
  const results = searchItems(items, 'lard');
  assertEqual(names(results), ['Lard', 'Lardo', 'Collard greens', 'Mallard duck']);
  assertEqual(names(searchItems(items, 'lard', { insideWords: false })), ['Lard', 'Lardo'],
    'insideWords: false keeps to word starts');
});

test('searchItems finds compound words by their last part, below word-start matches', () => {
  const items = named('Strawberry', 'Berry smoothie', 'Goji berry', 'Cucumber', 'Blueberry jam');
  // Goji berry is a berry, a berry smoothie a smoothie: the food a name ends
  // on comes before a name that only starts with the word.
  assertEqual(names(searchItems(items, 'berry')),
    ['Goji berry', 'Berry smoothie', 'Blueberry jam', 'Strawberry']);
  assertEqual(names(searchItems(items, 'berries')),
    ['Goji berry', 'Berry smoothie', 'Blueberry jam', 'Strawberry'], 'plural of the last part');
  assertEqual(names(searchItems(named('Rice', 'Ice cream', 'Beef flank steak', 'Kale'), 'ice')), ['Ice cream'],
    'a fragment near the start of a word is not a compound');
  assertEqual(names(searchItems(named('Walnut', 'Peanut butter'), 'nu')), [],
    'two letters are not tried inside words');
});

test('searchItems says which alias or extra made the match', () => {
  const zucchini = { name: 'Zucchini', aliases: ['zoodles', 'zucchini noodles', 'courgette'] };
  const [alias] = searchItems([zucchini], 'courgettes');
  assertEqual(alias.matched, 'alias');
  assertEqual(alias.via, ['courgette']);

  const [exactAlias, looseAlias] = searchItems([
    { name: 'Tofu shirataki noodles', aliases: ['konjac tofu noodles'] },
    { name: 'Shirataki noodles', aliases: ['miracle noodle', 'konjac noodles'] },
  ], 'konjac noodles');
  assertEqual(exactAlias.item.name, 'Shirataki noodles', 'an alias that is the whole query ranks first');
  assertEqual(exactAlias.via, ['konjac noodles']);
  assertEqual(looseAlias.matched, 'alias');

  const biryani = { name: 'Biryani', uses: ['Chicken thigh', 'Basmati rice', 'Onion'] };
  const [extra] = searchItems([biryani], 'chicken rice', { getExtra: item => item.uses });
  assertEqual(extra.matched, 'extra');
  assertEqual(extra.via, ['Chicken thigh', 'Basmati rice']);

  const [byName] = searchItems([zucchini], 'zucc');
  assertEqual(byName.matched, 'name');
  assertEqual(byName.via, []);
});

test('searchItems tolerates empty queries and incomplete items', () => {
  assertEqual(searchItems(named('Egg'), ''), []);
  assertEqual(searchItems(named('Egg'), '  ( ) '), []);
  assertEqual(searchItems(null, 'egg'), []);
  const odd = [null, {}, { name: null }, { name: 'Egg', aliases: 'not a list' }, { name: 'Leg', aliases: [null, 7, 'egg substitute'] }];
  assertEqual(names(searchItems(odd, 'egg')), ['Egg', 'Leg']);
});

// ---------------------------------------------------------------- with real data

test('real data: a plural query finds every ingredient named with that word', async () => {
  const all = await ingredients();
  const probes = [
    ['eggs', 'egg'], ['almonds', 'almond'], ['tomatoes', 'tomato'],
    ['mushrooms', 'mushroom'], ['avocados', 'avocado'],
  ];
  for (const [plural, singular] of probes) {
    const expected = all.filter(item => hasWord(item.name, singular, plural));
    assert(expected.length > 0, `the data has an ingredient named with "${singular}"`);
    const found = new Set(searchItems(all, plural, { limit: 0 }).map(r => r.item.id));
    const missed = expected.filter(item => !found.has(item.id)).map(item => item.name);
    assertEqual(missed, [], `"${plural}" misses`);
  }
});

test('real data: an ingredient stays listed while its plural is being typed', async () => {
  const all = await ingredients();
  const probes = [
    ['tomatoes', 'tomato'], ['potatoes', 'potato'], ['strawberries', 'strawberry'], ['cherries', 'cherry'],
    ['anchovies', 'anchovy'], ['peaches', 'peach'], ['radishes', 'radish'], ['leaves', 'leaf'],
    ['avocados', 'avocado'], ['mushrooms', 'mushroom'], ['yoghurts', 'yogurt'], ['chillies', 'chili'],
  ];
  let checked = 0;
  for (const [typed, word] of probes) {
    const target = all.find(item => hasWord(item.name, word));
    if (!target) continue;
    checked++;
    const dropped = [];
    for (let length = 3; length <= typed.length; length++) {
      const query = typed.slice(0, length);
      if (!searchItems(all, query, { limit: 0 }).some(r => r.item.id === target.id)) dropped.push(query);
    }
    assertEqual(dropped, [], `${target.name} is not listed for`);
  }
  assert(checked >= 8, `most probe words exist in the data (${checked} of ${probes.length})`);
});

test('real data: the plain food is in the first rows for its plural', async () => {
  const all = await ingredients();
  for (const [plural, id] of [['eggs', 'egg-whole'], ['almonds', 'almond'], ['tomatoes', 'tomato'], ['avocados', 'avocado']]) {
    const target = all.find(item => item.id === id);
    assert(target, `ingredient ${id} exists`);
    const top = searchItems(all, plural).map(r => r.item.id);
    assert(top.includes(id), `"${plural}" lists ${target.name} in its first 20 rows`);
  }
});

test('real data: "courgette" finds Zucchini through its alias', async () => {
  const all = await ingredients();
  const holders = all.filter(item => (item.aliases || []).some(alias => hasWord(alias, 'courgette', 'courgettes')));
  assert(holders.length > 0, 'some ingredient lists courgette as an alias');
  const results = searchItems(all, 'courgette', { limit: 0 });
  for (const holder of holders) {
    const hit = results.find(r => r.item.id === holder.id);
    assert(hit, `${holder.name} is found`);
    if (!hasWord(holder.name, 'courgette', 'courgettes')) {
      assertEqual(hit.matched, 'alias', holder.name);
      assert(hit.via.some(alias => hasWord(alias, 'courgette', 'courgettes')), 'the alias is reported');
    }
  }
  assert(results.some(r => r.item.id === 'zucchini'), 'Zucchini is among them');
});

test('real data: "whole egg" finds Egg (whole) and lists it first', async () => {
  const all = await ingredients();
  const wholeEgg = all.find(item => item.id === 'egg-whole');
  assert(wholeEgg, 'ingredient egg-whole exists');
  const results = searchItems(all, 'whole egg', { limit: 0 });
  assert(results.some(r => r.item.id === 'egg-whole'), `${wholeEgg.name} is found`);
  if (plainWords(wholeEgg.name).sort().join(' ') === 'egg whole') {
    const exact = all.filter(item => plainWords(item.name).sort().join(' ') === 'egg whole').map(item => item.id);
    assert(exact.includes(results[0].item.id), `the first row is ${wholeEgg.name}, got ${results[0].item.name}`);
  }
});

test('real data: "lard" ranks Lard first and Collard greens below it', async () => {
  const all = await ingredients();
  assert(all.some(item => item.name === 'Lard'), 'the data has Lard');
  const results = searchItems(all, 'lard', { limit: 0 });
  assertEqual(results[0].item.name, 'Lard');
  const collard = results.findIndex(r => hasWord(r.item.name, 'collard'));
  if (collard !== -1) {
    const lastWordStart = results.map(r => hasWord(r.item.name, 'lard', 'lards')).lastIndexOf(true);
    assert(collard > lastWordStart, 'every name with the word "lard" comes before Collard greens');
  }
});

test('real data: accents and spelling variants reach their ingredient', async () => {
  const all = await ingredients();
  const probes = [['yoghurt', 'yogurt'], ['jalapeno', 'jalapeno'], ['gruyere', 'gruyere'], ['chilli', 'chili']];
  for (const [query, word] of probes) {
    const expected = all.filter(item => hasWord(item.name, word));
    assert(expected.length > 0, `the data has an ingredient named with "${word}"`);
    const found = new Set(searchItems(all, query, { limit: 0 }).map(r => r.item.id));
    assertEqual(expected.filter(item => !found.has(item.id)).map(item => item.name), [], `"${query}" misses`);
  }
});

test('real data: at Meals level no name match is lost behind ingredient matches', async () => {
  const all = await ingredients();
  const nameById = new Map(all.map(item => [item.id, item.name]));
  let meals = await load('src/data/meals.json');
  for (const file of ['src/data/compositional-meals.json', 'src/data/corpus-titled-meals.json']) {
    try { meals = meals.concat(await load(file)); } catch { /* that source is optional here */ }
  }
  const getExtra = meal => (meal.example_ingredients || []).map(id => nameById.get(id) || '');

  for (const [query, ...forms] of [['onion', 'onion', 'onions'], ['egg', 'egg', 'eggs']]) {
    const byName = meals.filter(meal => hasWord(meal.name, ...forms));
    assert(byName.length > 0, `some meal is named with "${query}"`);
    const results = searchItems(meals, query, { getExtra, limit: 0 });
    assert(results.some(r => r.matched === 'extra'), `some meal matches "${query}" only through an ingredient`);
    assert(results.length > byName.length, 'ingredient matches add to the name matches');

    // Rows that match by a word start in the name score 60 or more; the
    // first row below that marks the end of the name matches.
    const isNameMatch = r => r.matched === 'name' && r.score >= 60;
    const lead = results.findIndex(r => !isNameMatch(r));
    const position = new Map(results.map((r, i) => [r.item.id, i]));
    const late = byName.filter(meal => !(position.get(meal.id) < lead)).map(meal => meal.name);
    assertEqual(late, [], `meals named with "${query}" listed after a weaker match`);

    const shown = 20;
    const top = searchItems(meals, query, { getExtra, limit: shown });
    assertEqual(top.filter(isNameMatch).length, Math.min(shown, lead),
      `the first ${shown} rows are name matches for as long as there are any`);
  }
});

// ------------------------------------------------- the food a name ends on

test('searchItems: a one-word query lists the food a name ends on before names that start with it', () => {
  const items = named('Rice bran oil', 'Rice pudding', 'Brown rice', 'White rice', 'Wild rice', 'Rice vinegar');
  assertEqual(names(searchItems(items, 'rice')),
    ['White rice', 'Brown rice', 'Wild rice', 'Rice bran oil', 'Rice pudding', 'Rice vinegar'],
    'the everyday form first, then the other rices, then names that start with "rice"');
  assertEqual(names(searchItems(named('Oat fiber', 'Steel-cut oats', 'Rolled oats', 'Oat milk'), 'oats')),
    ['Rolled oats', 'Steel-cut oats', 'Oat fiber', 'Oat milk']);
  assertEqual(names(searchItems(named('Almond milk', 'Milk (2%)', 'Whole milk', 'Milk chocolate'), 'milk')),
    ['Whole milk', 'Milk (2%)', 'Almond milk', 'Milk chocolate'],
    'a bracket only qualifies the food it follows');
  assertEqual(names(searchItems(named('Rice bran oil', 'White rice'), 'ric')), ['Rice bran oil', 'White rice'],
    'an unfinished word is still read as the start of a name');
  assertEqual(names(searchItems(named('Rice bran oil', 'White rice'), 'white rice')), ['White rice'],
    'a longer query is unaffected');
});

test('real data: Enter on a staple opens the staple', async () => {
  const all = await ingredients();
  const cases = [
    ['rice', 'white-rice'], ['pasta', 'white-pasta'], ['oats', 'oats-rolled'], ['bread', 'white-bread'],
    ['sugar', 'white-sugar'], ['flour', 'all-purpose-flour'], ['mushrooms', 'mushroom-white'], ['milk', 'whole-milk'],
  ];
  const checked = [];
  for (const [query, id] of cases) {
    const target = all.find(item => item.id === id);
    if (!target) continue;
    checked.push(query);
    const [first] = searchItems(all, query);
    assertEqual(first && first.item.id, id, `"${query}" lists ${target.name} first, got ${first && first.item.name}`);
  }
  assert(checked.length >= 6, `most staples exist in the data (${checked.join(', ')})`);
});

// ------------------------------------------------------------- near misses

test('searchItems: a near miss in spelling is found when nothing matches as typed', () => {
  const items = named('Broccoli', 'Broccoli rabe', 'Zucchini', 'Avocado', 'Mozzarella', 'Egg (whole)', 'Leg of lamb');
  const brocoli = searchItems(items, 'brocoli');
  assertEqual(names(brocoli), ['Broccoli', 'Broccoli rabe'], 'one letter missing');
  assert(brocoli.every(r => r.nearMiss === true && r.matched === 'name'), 'rows say they are near misses');
  assert(brocoli.every(r => r.score < 10), 'near misses rank below every match as typed');
  assertEqual(names(searchItems(items, 'avacado')), ['Avocado'], 'one letter changed');
  assertEqual(names(searchItems(items, 'zuchinni')), ['Zucchini'], 'a letter missing and one extra');
  assertEqual(names(searchItems(items, 'zucchnii')), ['Zucchini'], 'two letters swapped');
  assertEqual(names(searchItems(items, 'mozzerela')), ['Mozzarella'], 'two edits in a long word');
  assertEqual(names(searchItems(items, 'avcd')), [], 'more than one edit in a short word is not a near miss');
  assertEqual(names(searchItems(items, 'egs')), [], 'words under four letters are not tried');
  assertEqual(names(searchItems(items, 'brocoli rabe')), ['Broccoli rabe'], 'the other words still have to match');
  assertEqual(names(searchItems(items, 'brocol')), ['Broccoli', 'Broccoli rabe'], 'a misspelt word still being typed');
  assertEqual(names(searchItems(items, 'brocoli', { nearMisses: false })), [], 'can be switched off');
  assert(!('nearMiss' in searchItems(items, 'broccoli')[0]), 'a match as typed carries no flag');
});

test('searchItems: a near miss through an alias says which alias', () => {
  const [hit] = searchItems([{ name: 'Zucchini', aliases: ['courgette'] }], 'corgette');
  assertEqual(hit.matched, 'alias');
  assertEqual(hit.via, ['courgette']);
  assertEqual(hit.nearMiss, true);
});

test('real data: common misspellings find their food, quickly', async () => {
  const all = await ingredients();
  const cases = [
    ['brocoli', 'broccoli'], ['zuchini', 'zucchini'], ['avacado', 'avocado'], ['mozarella', 'mozzarella'],
    ['parmasan', 'parmesan'], ['cinamon', 'cinnamon'], ['tumeric', 'turmeric'], ['caulifower', 'cauliflower'],
    ['bannana', 'banana'], ['letuce', 'lettuce'], ['chiken', 'chicken'], ['mayonaise', 'mayonnaise'],
  ];
  const misses = [];
  let slowest = 0;
  let checked = 0;
  for (const [typo, word] of cases) {
    if (!all.some(item => hasWord(item.name, word, word + 's'))) continue;
    checked++;
    const started = performance.now();
    const results = searchItems(all, typo, { limit: 0 });
    slowest = Math.max(slowest, performance.now() - started);
    if (!results.some(r => hasWord(r.item.name, word, word + 's'))) misses.push(typo);
  }
  assert(checked >= 8, `most of the words are in the data (${checked})`);
  assertEqual(misses, [], 'misspellings that find nothing with the word');
  // Generous for a busy machine; a near-miss pass normally takes a few ms.
  assert(slowest < 500, `a near-miss search over the ingredient list takes ${Math.round(slowest)} ms`);
});
