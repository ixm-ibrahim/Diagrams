/* Text matching shared by the header search, the table's search box and the
 * "add ingredient" pickers.
 *
 * The rule: every word of the query must start a word of the text, in any
 * order. A word of the text counts in every way it can be written (singular
 * and plural, British and American spelling), and the query is compared as
 * typed. Expanding the text instead of stemming the query keeps the results
 * steady while a word is still being typed: "tomatoe", on the way to
 * "tomatoes", is already the start of a written form of "Tomato", where a
 * stemmer has nothing to say until the final "s" arrives. It is also more
 * exact: "peas" finds "Pea" but not "Peach".
 */

/* Latin letters Unicode does not split into a base letter plus an accent, so
 * stripping accents leaves them out of reach of plain typing ("smorrebrod"). */
const UNDECOMPOSED_LATIN = {
  'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ø': 'o', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ł': 'l', 'ı': 'i',
};

/**
 * Lowercase, strip accents, turn punctuation into single spaces.
 *
 * Letters and digits of every script are kept, so a meal the user named in
 * Arabic or Greek stays searchable. Two things people type either way are
 * settled here: "&" reads as "and" (the data has both "Fish and chips" and
 * "Chicken & rice bowl"), and a possessive loses its apostrophe ("Farmer's"
 * and "farmers" are one word to whoever is typing). Any other apostrophe
 * separates, so the noun in "Piment d'Espelette" still starts a word.
 */
export function normalizeText(text) {
  return String(text == null ? '' : text)
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\p{M}\p{Cf}\u02bb\u02bc]+/gu, '')
    .replace(/[ßæœøđðþłı]/g, (letter) => UNDECOMPOSED_LATIN[letter])
    .replace(/['\u2018\u2019]s(?![\p{L}\p{N}])/gu, 's')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const SINGULAR_FROM_PLURAL = new Map([
  ['leaves', 'leaf'], ['loaves', 'loaf'], ['halves', 'half'], ['calves', 'calf'], ['geese', 'goose'],
  // Without these the -ies rule would answer "chilly".
  ['chillies', 'chilli'], ['chilies', 'chili'],
]);
const PLURAL_FROM_SINGULAR = new Map(
  [...SINGULAR_FROM_PLURAL].map(([plural, singular]) => [singular, plural]),
);

/* Singular nouns ending in "s" that no ending rule below protects. */
const SINGULAR_IN_S = new Set([
  'molasses', 'schnapps', 'gras', 'christmas', 'texas', 'madras', 'lens', 'series', 'species',
  'boerewors', 'bigos', 'langos', 'gulyas', 'tibs',
]);

/* Singulars whose final "e" the -ies, -ches and -sses rules would cut off. */
const SINGULAR_IN_E = new Set([
  'cookie', 'brownie', 'blondie', 'smoothie', 'veggie', 'calorie', 'hoagie',
  'quiche', 'brioche', 'ceviche', 'ganache', 'leche', 'mousse',
]);

/**
 * Singular of one normalized English word: "eggs" → "egg", "tomatoes" →
 * "tomato", "berries" → "berry", "leaves" → "leaf". Words that merely end in
 * "s" come back unchanged ("hummus", "asparagus", "swiss", "molasses").
 */
export function singularize(word) {
  const w = String(word == null ? '' : word);
  const irregular = SINGULAR_FROM_PLURAL.get(w);
  if (irregular) return irregular;
  if (w.length < 4 || !w.endsWith('s')) return w;
  // -is stays: in food names it marks a singular (haggis, clafoutis, kecap
  // manis) far more often than a plural.
  if (/(ss|us|is)$/.test(w) || SINGULAR_IN_S.has(w)) return w;
  const withoutS = w.slice(0, -1);
  if (SINGULAR_IN_E.has(withoutS)) return withoutS;
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (/(ch|sh|ss|x|zz)es$/.test(w)) return w.slice(0, -2);
  // Short -oes words keep their "e": shoes, sloes, aloes.
  if (w.length > 5 && w.endsWith('oes')) return w.slice(0, -2);
  return withoutS;
}

/* Ways one word is spelled; the first is the spelling tokenize() settles on.
 * An entry also covers the words built on it ("flavoured", "omelettes"). */
const SPELLINGS = [
  ['yogurt', 'yoghurt', 'yoghourt'],
  ['flavor', 'flavour'],
  ['color', 'colour'],
  ['fiber', 'fibre'],
  ['chili', 'chilli', 'chile'],
  ['omelet', 'omelette'],
  ['donut', 'doughnut'],
  ['whiskey', 'whisky'],
  ['licorice', 'liquorice'],
  ['savory', 'savoury'],
  ['barbecue', 'barbeque', 'bbq'],
  ['lasagna', 'lasagne'],
];

/* What may follow a spelling for the word to count as built on it. Without
 * this "Chilean" reads as a way of writing "chili", and "omelette" as
 * "omelet" with something left over. */
const BUILT_ON_ENDING = /^(s|es|d|ed|ing|ings|ful|less|y)?$/;

function spellingIn(group, word) {
  return group.find(spelling => word.startsWith(spelling)
    && BUILT_ON_ENDING.test(word.slice(spelling.length)));
}

function standardSpelling(word) {
  for (const group of SPELLINGS) {
    const written = spellingIn(group, word);
    if (written) return group[0] + word.slice(written.length);
  }
  return word;
}

function otherSpellings(word) {
  const out = [];
  for (const group of SPELLINGS) {
    const written = spellingIn(group, word);
    if (!written) continue;
    const rest = word.slice(written.length);
    for (const spelling of group) {
      if (spelling !== written) out.push(spelling + rest);
    }
  }
  return out;
}

/** Normalized tokens of a string, each singular and in its standard spelling. */
export function tokenize(text) {
  return normalizeText(text).split(' ').filter(Boolean)
    .map(word => standardSpelling(singularize(word)));
}

function pluralsOf(word) {
  const plurals = [];
  const irregular = PLURAL_FROM_SINGULAR.get(word);
  if (irregular) plurals.push(irregular);
  if (/[^aeiou]y$/.test(word)) plurals.push(word.slice(0, -1) + 'ies');
  else if (/(s|x|z|ch|sh)$/.test(word)) plurals.push(word + 'es');
  // Both are in use after o and i: avocados, tomatoes, chilis, chillies.
  else if (/[oi]$/.test(word)) plurals.push(word + 's', word + 'es');
  else plurals.push(word + 's');
  return plurals;
}

const ENGLISH_WORD = /^[a-z]+$/;

/* Every way one word of a text may be typed. Words under three letters are
 * left alone: a plural of "a" or "of" would only let "as" and "ofs" match. */
function writtenForms(word) {
  const forms = new Set([word]);
  if (word.length >= 3 && ENGLISH_WORD.test(word)) {
    const singular = singularize(word);
    for (const spelling of [singular, ...otherSpellings(singular)]) {
      forms.add(spelling);
      for (const plural of pluralsOf(spelling)) forms.add(plural);
    }
  }
  return [...forms];
}

/* Words that join the parts of a name without naming anything. They match
 * like any other word, but a name is also ranked with them left out, so that
 * "chicken rice" is as good as exact for "Chicken and rice". */
const CONNECTIVES = new Set(['and', 'with', 'of', 'the', 'in', 'on', 'a', 'an']);

/* The same few thousand names are matched on every keystroke, so each is
 * analysed once. The cap only matters if callers start feeding it free text;
 * emptying the cache then costs one slower search. */
const TEXT_CACHE_LIMIT = 20000;
const textCache = new Map();

function readText(text) {
  const key = String(text == null ? '' : text);
  let entry = textCache.get(key);
  if (!entry) {
    const tokens = normalizeText(key).split(' ').filter(Boolean);
    const words = tokens.map(writtenForms);
    const core = words.filter((forms, i) => !CONNECTIVES.has(tokens[i]));
    entry = {
      words,
      core: core.length === words.length ? words : core,
      // Neighbouring words written as one, because spaces and hyphens are
      // the least dependable part of a food name: "flaxseed" for "Flax
      // seed", "tbone" for "T-bone".
      joined: tokens.slice(1).map((token, i) => writtenForms(tokens[i] + token)),
      whole: writtenForms(tokens.join('')),
      head: readHead(key),
      tokens,
    };
    if (textCache.size >= TEXT_CACHE_LIMIT) textCache.clear();
    textCache.set(key, entry);
  }
  return entry;
}

/* Words in front of a food's name that mark its everyday form: "White
 * rice", "Whole milk", "Rolled oats", "All-purpose flour", "Egg (whole)". */
const PLAIN_MODIFIERS = new Set(['white', 'whole', 'plain', 'regular', 'rolled', 'russet', 'table', 'all purpose']);

/* English food names put the food last and what kind of it first ("White
 * rice", "Sticky rice (glutinous)"), with a bracket saying more. The head is
 * the last word before any bracket; `plain` says whether what qualifies it
 * marks the everyday form. */
function readHead(text) {
  const main = normalizeText(String(text).replace(/\(.*$/, '')).split(' ').filter(Boolean);
  if (main.length === 0) return null;
  const bracket = /\(([^)]*)\)/.exec(String(text));
  const modifiers = main.slice(0, -1).join(' ');
  const qualifier = bracket ? normalizeText(bracket[1]) : '';
  return {
    forms: writtenForms(main[main.length - 1]),
    alone: main.length === 1,
    plain: modifiers ? PLAIN_MODIFIERS.has(modifiers) : PLAIN_MODIFIERS.has(qualifier),
  };
}

/* A filter calls matchesQuery once per row with the same query. */
let lastQueryText = null;
let lastQuery = { words: [], core: [], joined: '' };

function readQuery(query) {
  const key = String(query == null ? '' : query);
  if (key !== lastQueryText) {
    const tokens = normalizeText(key).split(' ').filter(Boolean);
    const words = tokens.map(text => ({
      text,
      // Matching at word starts is an English precision rule (it is what
      // keeps "lard" away from "Collard greens"). Other scripts attach
      // articles to their words or do not space words at all, so there a
      // query word may sit anywhere inside a word of the text.
      anywhere: !/^[a-z0-9]+$/.test(text),
    }));
    // The last word may still be growing: "on" is how "onion" starts.
    const core = words.filter((word, i) => i === words.length - 1 || !CONNECTIVES.has(word.text));
    lastQueryText = key;
    lastQuery = { words, core: core.length === words.length ? words : core, joined: tokens.join('') };
  }
  return lastQuery;
}

function startsForm(forms, word) {
  for (const form of forms) {
    if (word.anywhere ? form.includes(word.text) : form.startsWith(word.text)) return true;
  }
  return false;
}

function startsAWord(text, word) {
  return text.words.some(forms => startsForm(forms, word))
    || text.joined.some(forms => startsForm(forms, word));
}

/* English compounds put the kind of food last (strawberry, swordfish,
 * walnut), so a word found further inside a word is still worth listing,
 * below everything matched at a word start. It has to sit at least three
 * letters in, the shortest first half that is a word of its own (pea|nut,
 * cat|fish): without that "ice" lists every rice and "tea" every steak.
 * Shorter queries are not tried at all; two letters occur inside most words. */
const INSIDE_MIN_OFFSET = 3;
const INSIDE_MIN_LENGTH = 3;

function isInsideAWord(text, word) {
  // A word in another script already matches anywhere (see readQuery).
  if (word.anywhere || word.text.length < INSIDE_MIN_LENGTH) return false;
  return text.words.some(forms => forms.some(form => form.indexOf(word.text, INSIDE_MIN_OFFSET) !== -1));
}

const SCORE = Object.freeze({
  EXACT: 100,          // the name is the query
  SAME_WORDS: 95,      // ... but for word order, spacing or a joining word
  HEAD_ALONE: 88,      // a one-word query is the name but for a bracket: "Milk (2%)"
  HEAD: 85,            // a one-word query is the food the name ends on: "White rice"
  PLAIN: 5,            // added to either when the name marks the everyday form
  PREFIX: 80,          // the name starts with the query, word for word
  WORDS: 60,           // every query word starts a word of the name
  ALIAS_EXACT: 58,
  ALIAS_PREFIX: 54,
  ALIAS: 50,
  EXTRA: 30,
  INSIDE: [12, 11, 10], // found inside a word of the name / an alias / an extra
  NEAR: [6, 5],        // only a near miss in spelling, in the name / an alias
});
const FIELDS = ['name', 'alias', 'extra'];

function sameWords(tokens, words) {
  const taken = new Array(tokens.length).fill(false);
  return words.every(word => {
    const at = tokens.findIndex((forms, i) => !taken[i] && forms.includes(word.text));
    if (at === -1) return false;
    taken[at] = true;
    return true;
  });
}

/* How closely the query follows the words of a text: EXACT, PREFIX,
 * SAME_WORDS or 0. Only the last query word may be unfinished; letting every
 * word be a prefix would rank "Seasoned salt" as starting with "sea salt". */
function orderRank(tokens, words) {
  const last = words.length - 1;
  if (last < 0 || words.length > tokens.length) return 0;
  const inOrder = words.every((word, i) => (
    i < last ? tokens[i].includes(word.text) : startsForm(tokens[i], word)
  ));
  if (inOrder) {
    const complete = words.length === tokens.length && tokens[last].includes(words[last].text);
    return complete ? SCORE.EXACT : SCORE.PREFIX;
  }
  return words.length === tokens.length && sameWords(tokens, words) ? SCORE.SAME_WORDS : 0;
}

/* How well one text answers the query by itself: a SCORE from EXACT down to
 * WORDS, or 0 when a query word starts none of its words. */
/* A query of one finished word that is the food a name ends on ranks above a
 * name that merely starts with it: "rice" asks for White rice before Rice
 * bran oil, and "berry" for Goji berry before Berry smoothie. Among such
 * names the everyday form ("White rice", "Whole milk") comes first. Only one
 * word: a longer query already says which food it means. */
function headRank(text, words) {
  const { head } = text;
  if (!head || words.length !== 1 || !head.forms.includes(words[0].text)) return 0;
  return (head.alone ? SCORE.HEAD_ALONE : SCORE.HEAD) + (head.plain ? SCORE.PLAIN : 0);
}

function fieldRank(text, query) {
  const { words } = query;
  let rank = 0;
  if (words.every(word => startsAWord(text, word))) {
    rank = Math.max(SCORE.WORDS, orderRank(text.words, words));
    if (rank < SCORE.SAME_WORDS && (text.core !== text.words || query.core !== words)) {
      rank = Math.max(rank, Math.min(SCORE.SAME_WORDS, orderRank(text.core, query.core)));
    }
    if (rank < SCORE.SAME_WORDS) rank = Math.max(rank, headRank(text, words));
  }
  // "corn starch" for "Cornstarch", "flaxseed" for "Flax seed": the same
  // letters, spaced differently.
  if (rank < SCORE.SAME_WORDS && text.whole.includes(query.joined)) rank = SCORE.SAME_WORDS;
  return rank;
}

/**
 * True when `text` answers `query`: every query word starts a word of the
 * text, in any order, whatever the number or spelling. An empty query
 * matches everything, so a cleared filter box shows every row.
 *
 * With `insideWords: true` a query word may also sit inside a word, the way
 * searchItems lists "Strawberry" for "berry". A filter has no ranking to push
 * such rows to the bottom, so it is off unless asked for.
 */
export function matchesQuery(text, query, { insideWords = false } = {}) {
  const parsed = readQuery(query);
  if (parsed.words.length === 0) return true;
  const read = readText(text);
  if (fieldRank(read, parsed) > 0) return true;
  return insideWords
    && parsed.words.every(word => startsAWord(read, word) || isInsideAWord(read, word));
}

function strings(list) {
  return Array.isArray(list) ? list.filter(entry => typeof entry === 'string' && entry) : [];
}

function rankItem(item, query, getName, getAliases, getExtra, insideWords) {
  const name = readText(getName(item));
  const direct = fieldRank(name, query);
  if (direct) return { score: direct, matched: 'name', via: [] };

  const aliases = strings(getAliases(item));
  let bestRank = 0;
  let bestAlias;
  for (const alias of aliases) {
    const rank = fieldRank(readText(alias), query);
    if (rank > bestRank) { bestRank = rank; bestAlias = alias; }
  }
  if (bestRank) {
    const score = bestRank >= SCORE.SAME_WORDS ? SCORE.ALIAS_EXACT
      : bestRank >= SCORE.PREFIX ? SCORE.ALIAS_PREFIX : SCORE.ALIAS;
    return { score, matched: 'alias', via: [bestAlias] };
  }

  // No single name answers the whole query, so its words may be spread over
  // the name, the aliases and the extras ("chicken rice" for a biryani that
  // lists both as ingredients). Extras are only asked for here because
  // building them is the costly part for a meal.
  let extras = null;
  const extraTexts = () => extras || (extras = strings(getExtra(item)));
  let field = 0;
  let inside = false;
  const via = [];
  for (const word of query.words) {
    if (startsAWord(name, word)) continue;
    let level = 1;
    let source = aliases.find(alias => startsAWord(readText(alias), word));
    if (source === undefined) {
      level = 2;
      source = extraTexts().find(extra => startsAWord(readText(extra), word));
    }
    if (source === undefined) {
      if (!insideWords) return null;
      inside = true;
      if (isInsideAWord(name, word)) {
        level = 0;
      } else {
        level = 1;
        source = aliases.find(alias => isInsideAWord(readText(alias), word));
        if (source === undefined) {
          level = 2;
          source = extraTexts().find(extra => isInsideAWord(readText(extra), word));
          if (source === undefined) return null;
        }
      }
    }
    if (level > field) field = level;
    if (source !== undefined && !via.includes(source)) via.push(source);
  }
  const score = inside ? SCORE.INSIDE[field] : (field === 1 ? SCORE.ALIAS : SCORE.EXTRA);
  return { score, matched: FIELDS[field], via };
}

/* Spelling slips: a query word of 4 to 7 letters may be one letter off a
 * word of the text (a letter missing, extra, changed, or two swapped), a
 * longer one two letters off. Shorter words are not tried: one letter off
 * "egg" is "leg", "fig", "eel". */
const NEAR_MIN_LENGTH = 4;
const NEAR_TWO_EDITS_FROM = 8;

function nearMissBudget(word) {
  if (word.anywhere || word.text.length < NEAR_MIN_LENGTH) return 0;
  return word.text.length >= NEAR_TWO_EDITS_FROM ? 2 : 1;
}

/* Edit distance with adjacent swaps counted as one edit, given up as soon as
 * it must exceed `budget`. With `prefix` the query may stop part way through
 * the word, as it does while still being typed. */
function withinEdits(query, word, budget, prefix) {
  const n = query.length;
  const m = word.length;
  if (!prefix && Math.abs(n - m) > budget) return false;
  if (prefix && m < n - budget) return false;
  let before = null;
  let previous = new Array(m + 1);
  for (let j = 0; j <= m; j++) previous[j] = j;
  for (let i = 1; i <= n; i++) {
    const current = new Array(m + 1);
    current[0] = i;
    let rowBest = i;
    for (let j = 1; j <= m; j++) {
      const cost = query[i - 1] === word[j - 1] ? 0 : 1;
      let d = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      if (before && i > 1 && j > 1 && query[i - 1] === word[j - 2] && query[i - 2] === word[j - 1]) {
        d = Math.min(d, before[j - 2] + 1);
      }
      current[j] = d;
      if (d < rowBest) rowBest = d;
    }
    if (rowBest > budget) return false;
    before = previous;
    previous = current;
  }
  return prefix ? Math.min(...previous) <= budget : previous[m] <= budget;
}

function nearAWord(text, word, budget, prefix) {
  return text.words.some(forms => forms.some(form => withinEdits(word.text, form, budget, prefix)));
}

/* Ranks an item that matched nothing as typed, letting each query word that
 * starts no word of the name (or of one alias) be a near miss of one. */
function rankNearMiss(item, query, getName, getAliases) {
  const last = query.words.length - 1;
  const fits = (text) => query.words.every((word, i) => {
    if (startsAWord(text, word)) return true;
    const budget = nearMissBudget(word);
    return budget > 0 && nearAWord(text, word, budget, i === last);
  });
  if (fits(readText(getName(item)))) return { score: SCORE.NEAR[0], matched: 'name', via: [], nearMiss: true };
  for (const alias of strings(getAliases(item))) {
    if (fits(readText(alias))) return { score: SCORE.NEAR[1], matched: 'alias', via: [alias], nearMiss: true };
  }
  return null;
}

/* One fixed locale, so the order of equal-ranked rows does not depend on the
 * language the browser runs in. */
const ALPHABETICAL = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

/**
 * Rank `items` against `query`, best first. Returns [{ item, score, matched, via }].
 *
 *   getName(item) → string; getAliases(item) → string[]; getExtra(item) → string[]
 *   limit         rows to return after ranking (default 20); 0 returns all
 *   insideWords   set false to drop the inside-a-word tier (see below)
 *   nearMisses    set false to never fall back to near misses in spelling
 *
 * Order, with ties alphabetical by name:
 *   100 the name is the query            95 ... but for word order, spacing or an "and"
 *    80 the name starts with the query   60 every query word starts a word of the name
 *    58 / 54 / 50 an alias is the query / starts with it / supplies the missing words
 *    30 extras supply the missing words
 *    12 / 11 / 10 a query word only occurs inside a word of the name / an alias / an extra
 *    88 / 85      a one-word query is the name but for a bracket / the food the name
 *                 ends on ("White rice" for "rice"); 5 more for the everyday form
 *     6 / 5       nothing matched as typed, and the name / an alias is a near miss
 *                 in spelling ("brocoli"); such rows carry `nearMiss: true`
 *
 * `matched` is 'name' | 'alias' | 'extra': the outermost field that was
 * needed. `via` lists the aliases or extras that supplied words, so a caller
 * can say why a row is listed ("also: courgette"). Everything is ranked
 * before `limit` is applied; cutting first loses the best match whenever it
 * sits late in `items`.
 */
export function searchItems(items, query, {
  getName = (item) => item.name,
  getAliases = (item) => item.aliases || [],
  getExtra = () => [],
  limit = 20,
  insideWords = true,
  nearMisses = true,
} = {}) {
  const parsed = readQuery(query);
  if (parsed.words.length === 0) return [];
  const found = [];
  for (const item of items || []) {
    if (item == null) continue;
    const hit = rankItem(item, parsed, getName, getAliases, getExtra, insideWords);
    if (hit) found.push({ item, name: String(getName(item) ?? ''), ...hit });
  }
  /* Near misses are looked for only when nothing matched as typed: they are
   * the costly part, and beside real matches they would only be noise. */
  if (found.length === 0 && nearMisses) {
    for (const item of items || []) {
      if (item == null) continue;
      const hit = rankNearMiss(item, parsed, getName, getAliases);
      if (hit) found.push({ item, name: String(getName(item) ?? ''), ...hit });
    }
  }
  found.sort((a, b) => b.score - a.score || ALPHABETICAL.compare(a.name, b.name));
  const kept = limit > 0 ? found.slice(0, limit) : found;
  return kept.map(({ item, score, matched, via, nearMiss }) => (
    nearMiss ? { item, score, matched, via, nearMiss } : { item, score, matched, via }));
}
