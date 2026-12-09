# Food Map: known issues and open decisions

What is known to be wrong, unfinished, unverified or undecided, as of the end
of the work described in `DEVELOPMENT-PLAN.md` (November 2026). Nothing here
stops the app from being used; the list exists so that none of it comes as a
surprise.

1. [Does not work yet](#1-does-not-work-yet)
2. [Rough edges](#2-rough-edges)
3. [Limits you should know about](#3-limits-you-should-know-about)
4. [Not verified](#4-not-verified)
5. [Yours to rule on](#5-yours-to-rule-on)
6. [Choices made without asking](#6-choices-made-without-asking)
7. [Data: known gaps](#7-data-known-gaps)
8. [Tests, tools and housekeeping](#8-tests-tools-and-housekeeping)

---

## 1. Does not work yet

These came out of the review and were set aside. All but the last concern the
keyboard or a screen reader; with a mouse or a finger none of them shows.

- **The Categories level cannot really be chosen from the keyboard.**
- **Focus is lost after closing a corner panel.** After closing the Color
  guide, the Axes panel, the Active filters box or *Modify all meals* with the
  keyboard, focus jumps to the top of the page.
- **Header search and screen readers.** The results are not announced, and
  choosing one sends focus to the top of the page.
- **Ten invisible Tab stops.** In the phone layout the closed filter drawer
  still takes ten presses of Tab to get past.
- **Focus rings.** A ticked tag shows no focus ring, and the two handles of a
  range slider look the same when focused.
- **Score mode answers by colour alone** (green to red), with no second cue
  for anyone who cannot tell the two apart. The table's Score column gives the
  numbers.
- **Pan and Zoom in the Axes panel** need a mouse or a finger.
- **Dead code.** Seven modules carry a second, never-run version of a helper
  for the case that a sibling module is missing. No effect on the app.

## 2. Rough edges

- **Active filters box over the Axes panel.** In a desktop window up to
  about 1440 px wide with both side panels open, the Active filters box, once
  it holds chips, covers the lower-left corner of the open Axes panel (about
  a quarter of it at 1280 px). Close one of the two, or widen the window.
- **A tall header in a medium window.** Between 1151 and 1279 px the header
  takes three rows (about 140 px). From 1280 px it is two rows.
- **On a phone, an open Color guide covers most of the map,** and while it is
  open the "Axes" button slides partly under the "Filters" button. Close the
  guide with "▾ Hide" to see the dots.
- **Per serving, single foods crowd into one corner of the cube.** The axis
  ranges per serving are sized for meals (up to 2,000 kcal). Press *Zoom to
  fit* in the Axes panel, or use the Keto view, which sets its own ranges.
- **Some phone controls are under 44 px:** in *Nutrient thresholds* the
  Filter / Score switch (40 px), *Profile presets* (32 px), a row's ↻ (36 px)
  and *Reset all* (28 px); and the category names in *Filter by ingredient*.
- **A figure just over a limit reads as the limit.** From 10 g up, grams are
  shown without decimals, so Horiatiki at 10.3 g net carbs reads "10g" while
  the panel says it fails the 10 g keto rule.
- **A serving weight is rounded differently in two places:** "85 g" in the
  panel on the right, "84.9 g" on the meal's card and in Today.
- **A deleted meal leaves a code in Today.** Its row reads "Unavailable item"
  and names the meal by its internal code, not by the name it had.
- **A copy keeps a mark it cannot lose.** *Save as new meal* and *Copy to Your
  meals* keep the restriction marks of the meal they came from ("marked as
  containing dairy"). A Remix drops a mark when you take out every listed
  food that explains it. A mark that no listed food explains stays, and
  nothing in the app lets you take a mark off a meal of your own. Example:
  a Remix of Broccoli salad without the bacon is shown under Halal again, but
  it is still hidden under Dairy-free although only mayonnaise is left.
- **Cookbook recipes hidden by an optional line.** A cookbook recipe carries
  every allergen its card names, also on an optional line or as an
  alternative ("olive oil or melted butter"). The reason shown says only
  "Marked as containing dairy", and the ingredient list beside it has no
  dairy, because optional lines are not in the numbers. About sixteen recipes
  are hidden under one restriction or another for this reason only
  (Cauliflower gnocchi under Gluten-free through "Optional: vital wheat
  gluten").
- **Chips for tags show the tag's data name.** Ticking *High protein* or
  *Breakfast* in *Filter by tag* gives a chip that reads "high-protein" or
  "breakfast" in the Active filters box.
- **Import result line.** When an import switches the Keto view off, the
  preview says so, and the line shown after *Apply* does not repeat it.
- **Without WebGL** the app opens in the table and saves that choice. In a
  browser that has WebGL again, switch back to 3D once.
- **"Recipes to make instead"** are offered for a single bread, wrap or bun,
  not for the bread row inside a recipe.

## 3. Limits you should know about

- **It is a guide.** A product on a shelf can differ from the row that stands
  for it, and a tag can be missing. For an allergy, a religious rule or a
  medical diet, read the label.
- **Halal** hides pork, alcohol, gelatin of unstated origin, and frog,
  alligator and land snails. It does not know how an animal was slaughtered or
  what is certified, and it does not hide shellfish. Wine vinegars are not
  flagged. A meal whose only flagged ingredient is a flavouring extract stays
  visible with a note to use an alcohol-free one.
- **Kosher** hides pork and shellfish only; it knows nothing of meat with
  milk, slaughter or certification.
- **Corpus patterns are estimates.** Their numbers are averages of food
  categories, not recipes. They are off by default, marked wherever they show,
  and the Keto and Low-carb rules refuse one that lists a high-carb category.
- **A recipe is the dish alone.** The bread, rice, potatoes or noodles served
  beside it are not in its numbers. Add the side to Today yourself.
- **Many recipes list no cooking salt.** Their sodium is what the ingredients
  bring, so a dish with no salty ingredient reads low (Rösti: 10 mg). Such a
  recipe is marked "before salting" beside its sodium.
- **One day.** Today holds one day and no history.
- **Search inside a word.** What you type is found at the start of a word,
  and also inside a longer word from its fourth letter on: "berry" finds
  Strawberry and "fish" finds Swordfish, while "ice" does not list every rice.
  Words of fewer than three letters are found at a word's start only.
- **A nutrient limit that sits where an old default was is treated as
  untouched.** Sliders once ended at fixed values (iron at 100 mg); they now
  end where the data ends (iron at 124 mg). A saved limit at the old end is
  moved to the new one on load, so that it does not come back as a filter
  nobody set. A limit set on purpose in that narrow gap is therefore lost on
  reload. Today that is only iron between 100 and 124 mg per 100 g.
- **Old and new versions do not share settings.** Settings saved by this
  version are not read by the version before it, which then starts from its
  defaults; your meals are kept either way.

## 4. Not verified

Nearly all of the checking was done in a headless browser that draws in
software, or by reading the code. The things below were never tried on the
real thing.

- **A real phone or tablet.** Touch was emulated. The phone layout, the
  bottom sheet and tapping dots were checked that way only.
- **A real graphics card, for more than a walk.** Part A of the hand-test
  list was walked once in a browser window on the laptop's own graphics card.
  Speed and smoothness over a long session, with the corpus on, were not
  judged.
- **A browser without WebGL.** The table-only start was tested by taking
  WebGL away inside a test page.
- **The reduce-motion setting of Windows.** A stand-in was used.
- **A real mouse wheel over the phone header strip** in a narrow desktop
  window.
- **Two real browser tabs,** one of them in the background, and a tab of the
  older version left open while the new one loads.
- **Your own saved settings from the older version.** Old profiles were built
  by hand for the tests.
- **A screen reader.**
- **Contrast** was computed from the colour values, not judged by eye.

## 5. Yours to rule on

Where the right answer depends on how you eat or what you hold permitted, the
cautious choice was made and is listed here. To change a tag, write a small
patch in `tools/data-patches/` (`contains_remove` or `contains_add` on the
row or meal) and run `python -X utf8 tools/apply_patches.py`.

### Halal

1. **Wine in mustard and pickled herring.** Dijon mustard (about half of the
   labels read list wine), whole-grain mustard (about a fifth) and pickled
   herring (about a quarter) carry the alcohol tag, so Halal hides them, and
   with them twelve hand-written meals that it showed before. Five of those
   pass the keto rule: Tuna salad lettuce wraps (4 g of Dijon), Tongue salad
   with horseradish (5 g), Gravlax plate, Gravlax with dill mustard and
   Smörgåsbord plate. Jansson's frestelse is hidden because pickled herring
   stands in for Swedish sprats, which are cured without wine. Three ways to
   go: leave it; have the recipes written with yellow mustard (no tag), which
   shows them again; or take the tag off if wine as an ingredient of mustard
   does not count for you.
2. **Dressings made with Dijon.** Balsamic vinaigrette, House vinaigrette and
   Honey mustard are *not* tagged: no label evidence was at hand. If Dijon
   stays hidden, say whether they should follow it.
3. **Soy sauce** is not tagged alcohol, although brewed soy sauce holds one to
   two percent from its fermentation. Mirin, cooking sake, Shaoxing wine,
   ponzu, teriyaki sauce and eel sauce are tagged.
4. **Animals the schools of law differ on.** Frog legs, Alligator and Snails
   (escargot) are hidden under Halal through a tag of their own
   (`halal_disputed_animal`). As far as I know, and without having read a
   source for it during this work: frog and land snails are held not permitted
   by the Hanafi, Shafi'i and Hanbali schools and permitted by the Maliki
   school; crocodile and alligator are held not permitted by most of the first
   three, with Maliki views divided. Shellfish and sea snails (shrimp, crab,
   oysters, whelk, conch) are *not* hidden, though the Hanafi school permits
   only fish from the sea: tick *Shellfish allergy* beside Halal to hide them.
5. **Gelatin of unstated origin.** Collagen peptides (the label names no
   animal), Fruit yogurt and Candy corn carry the gelatin tag. Three corpus
   patterns with gumdrops or orange-slice candies carry it too, although shop
   gumdrops are usually set with pectin or starch.
6. **Chicken sausage** carries the pork tag, because about a third of the
   labels read list a pork casing. That hides Churrasco plate under Halal and
   Kosher. A beef sausage in that recipe would show it again.
7. **Recipes written without the wine or the pork.** Twenty-two hand-written
   recipes say in their notes what was left out or replaced ("Written with no
   mirin; sugar takes its place."), among them Pasta bolognese, Risotto
   Milanese, Osso buco, Oyakodon and Baked ziti. They are shown under Halal.
   Decide whether those versions are the dishes you mean.
8. **"Sometimes with bacon."** A corpus pattern whose description names pork
   or gelatin as a variant is hidden under Halal: lentil soup, black bean soup
   and wild rice soup are among them.

### Sides

9. **The dish alone** was your ruling for bread and rice, and for the meat,
   fish and cheese plates. Within it, these calls were mine:
   - The same rule for potatoes, fries, mash, noodles, spaghetti, polenta and
     dumplings served beside a dish (22 recipes).
   - Döner kebab, both shawarmas and ta'meya lose their bread, although their
     notes describe a sandwich. Peking duck loses its pancakes. The two
     ceviches lose the sweet potato and corn beside the fish.
   - Sunday roast is counted without roast potatoes and Yorkshire pudding;
     Thanksgiving plate without mash, stuffing and candied yams; BBQ plate
     without cornbread and bun; Ploughman's lunch without bread and butter;
     Churrasco plate without rice and farofa (its beans are counted).
   - Kept whole: breakfasts, Vegetarian thali, Casado, Feijoada completa,
     Hummus plate (with 60 g of pita: 47.6 g net carbs, 15.4 g without), the
     two mezze plates, Falafel plate, the Mediterranean snack board.
   - Kept because the starch is the dish: Red red, Waakye, Mansaf, Loco moco,
     Lablabi, Iskender kebab, Vepřo-knedlo-zelo. Roti canai with dal keeps
     its name and its bread.
   - "Meatloaf with mashed potato" became "Meatloaf with gravy"; "Injera with
     beef tibs" became "Beef tibs".
   - A side effect: 38 of the changed meals no longer list anything with
     gluten, 11 nothing with dairy and 6 no egg, so those restrictions now
     show them.

### Allergies and other restrictions

10. **Soy.** A row is tagged where its label declares soy: soy protein, and
    the lecithin in chocolate chips, margarine and the milk chocolate bar.
    Plain milk and dark chocolate, truffles, sprinkles and frostings are not
    tagged, although most of their labels list soy lecithin; nor is the
    soybean oil in mayonnaise and shortening. So the same food can answer
    differently under two names (Chocolate bar (milk) is hidden, Milk
    chocolate is not). Tagging all of it would hide many more corpus patterns
    under Soy allergy; the margarine tags alone hid 440.
11. **Coconut counts as a tree nut** on eight rows. So do chestnut, ginkgo
    and pili nut.
12. **Oats carry no gluten tag.** Oats have none of their own but are often
    milled with wheat.
13. **Tags kept on the cautious side** although the description does not name
    the food: gluten on Fried green tomatoes, Fried okra and Fried catfish
    (dredged in cornmeal), on Puppy chow (Chex) and on four enchilada bakes
    (tortillas); soy on three sweet-and-sour dishes; fish on two shellfish
    gumbos; tree nut on Yogurt bowl (granola at the table); soy on Chicken
    noodle soup; gluten on Rye whiskey (bourbon and Scotch have none). Rows
    tagged because a fifth or more of their labels list the thing: gluten on
    Peanut sauce (bottled ones are made with soy sauce; this hides Gado-gado
    under Gluten-free), on Miso broth and on Injera (often blended with wheat
    or barley), and dairy on English muffin.
14. **Blood sausage** carries gluten after British black pudding (oats or
    barley). That hides Asado plate, Fabada asturiana and Soondae under
    Gluten-free, where it stands in for sausages made without grain. Gallo
    pinto is hidden there through the steak sauce that stands in for Salsa
    Lizano.
15. **What is served with a corpus dish is not tagged** ("served over egg
    noodles", "with crackers"), in keeping with the dish-alone rule. Cakes,
    brownies and cookie crusts are tagged eggs; battered dishes too.

### Numbers

16. **Keto limits** start at 20 g net carbs a day, 10 g a meal, 5 g a food
    and 10 g per 100 g; all four are in *Keto settings*.
17. **Nutrient tags are judged per serving** (high-protein, high-fiber,
    high-sodium, iron-rich): a food needs a fifth of the Daily Value in one
    serving, a meal 25 g protein, 8 g fibre, 6 mg iron or 770 mg sodium.
    Low-cal stays per 100 g.
18. **Rows where two good sources disagree** were settled one way: chicken
    broth is the regular kind, not low-sodium; smoked salmon uses the UK
    cold-smoked figure; fresh mozzarella uses USDA's whole-milk mozzarella.

### How the app behaves

19. ***Clear all* and the corpus.** *Clear all* leaves the dietary
    restrictions on but switches the *Corpus patterns (estimates)* source back
    off, because a meal source that is not at its default counts as a filter
    with a chip of its own. Say if meal sources should be left alone too.
20. **A rule switched on during the Keto view is dropped when you leave it.**
    Leaving the view puts back the filters you had before it, so Low-carb
    ticked while the view was on goes off again. This is on purpose; say if a
    rule added during the view should stay.
21. ***Reset settings* also resets your keto limits and daily targets.** Its
    question says so. Only your meals and Today are kept. Say if the limits
    and targets should survive a reset as the meals do.
22. **The old names of renamed dishes find nothing.** Eight dishes lost the
    side in their name ("Injera with doro wat" is now "Doro wat", "Bangers
    and mash" is "Bangers with onion gravy"). Searching the old name gives no
    match. They could be kept as other names for the dish.
23. **An estimate can come first in Today's add box.** Estimates are ranked
    after foods and recipes that match equally well. With the corpus on,
    "Pancakes" still puts the estimate of that exact name first, above
    Pancake (plain). Say if estimates should always come last.
24. **No egg-free bread among the recipe swaps.** All five recipes offered in
    place of White bread list egg, so with Egg allergy ticked the list is
    empty.
25. **Meal search also matches through other names of ingredients.** At
    Meals level "chicken rice" lists Cauliflower pizza crust, because egg is
    also called "chicken egg" and cauliflower "cauliflower rice". It works
    as built and adds noise.

## 6. Choices made without asking

You said to make calls of this kind and list them. Each can be reverted.

**How the app behaves**

- *Clear all* leaves the dietary restrictions on; a line under the button says
  so. (Before: it cleared them too, silently.)
- One layout breakpoint at 1150 px: a window up to that width gets the phone
  layout, with the header as a strip that scrolls sideways. (Before: 768 px,
  and tablets and half-screen windows got a desktop layout that did not fit.)
- The map is drawn only when something changes, and twice a second at rest.
  (Before: every frame, which kept several processor cores busy.)
- Saved settings are written as version 2 (section 3, last point).
- A Remix saved from ingredients is an "Estimate from typical servings" until
  you change a weight under *Your meals*. (Before: it called itself a recipe.)
- Search: for one word, the food whose name ends on it comes first ("rice"
  gives White rice); misspellings are found and announced as such.
- Several ticked cuisines are always alternatives. (Before: an AND switch that
  could match nothing.)
- Paleo, Whole30 and Low FODMAP are judged ingredient by ingredient where a
  meal's ingredients are known. The High protein diet is the same test as the
  high-protein tag.
- The Low-carb rule refuses an estimate that lists a high-carb category, as
  the Keto rule does. Today ranks estimates after foods and recipes and marks
  one whose carbs cannot be trusted.
- *Reset all* in the thresholds panel resets both units.
- The Keto view folds the Axes panel and the Color guide away, and puts them
  back when it is switched off.
- Light theme: the accent is #2563eb and the danger colour #c81e1e, for
  contrast.
- Meals, the day plan and dietary restrictions are merged between browser
  tabs instead of the last save winning.

**Files and tools**

- Test files and style sheets lost the names of the workstreams that wrote
  them (`W-…`, `M1-…`, `ws-…`) and are named after their area.
- The test runner lets one headless browser run at a time, on a quarter of
  the processor cores, at normal priority. The laptop went down three times
  under many browsers at once; a low priority, tried first, stalled test runs
  for an hour beside a render. Undo: `BROWSER_PRIORITY` in
  `tools/run_tests.py`, `FOODMAP_BROWSER_CORES=0` for all cores.

## 7. Data: known gaps

- **About 1,195 of the 1,450 ingredient rows carry no citation.** Their values
  were compiled when the project began.
- **The validator lists 239 warnings** (`python -X utf8 tools/validate.py
  --verbose`): 129 corpus patterns with an example food from a category the
  pattern does not list; 89 rows whose energy does not fit their
  macronutrients, 83 of them explained by alcohol or fibre; 12 meals whose
  text has a pork, alcohol or gelatin word and no tag, each left on purpose (a
  cider that calls itself non-alcoholic, a "marshmallow" that describes
  texture); and 9 others.
- **Stand-in ingredients.** Some recipes use the nearest row for a food the
  data does not have (teff for injera, mochi and pollock in Tteokbokki, a
  steak sauce for Salsa Lizano, beef jerky for "cured meats" in three corpus
  patterns).
- **Crackling rolls** (cookbook) are hidden under Tree-nut allergy because
  the chicken skin crisps they use carry the tag from one brand's frying oil.
  The book lists the recipe under "No tree nuts".
- **Dark chocolate** carries no dairy tag. The row is 70 to 85 % cocoa, where
  no label read lists milk; its other name "bittersweet chocolate" covers
  bars that often do.
- **Fermented black beans (douchi)** carry no gluten tag; one label read
  lists wheat.
- **Duplicates.** Nori and Gim, Yu choy and Choy sum are two rows each for
  nearly the same food.
- **Servings that differ between rows of one food.** Brown lentils have a
  130 g serving and count as iron rich (4.3 mg a serving); green and red
  lentils have 99 g and do not (3.3 mg), at the same iron per 100 g.
- **Notes on curry pastes and okonomiyaki sauce** say the shellfish tag is a
  precaution: most jars read list no shrimp paste.
- **Whipped cream (aerosol)** carries the form label "frozen".

## 8. Tests, tools and housekeeping

- **Time.** The whole end-to-end suite takes ten to twenty minutes on a
  quarter of the cores.
- **One test says "too busy" instead of passing** when the machine is so
  loaded that the page hardly ticks: the test that the map is not drawn at
  rest. Run it again on a quieter machine.
- **Two data tests are skipped by design**: they check a patch that is waiting
  to be applied, and none is.
- **No test reads the allergen words in corpus descriptions.** The tags of
  patch 985 were swept by word list once; a new pattern would not be caught.
  The cookbook test's own word list covers sesame, some dairy words, four tree
  nuts and wheat gluten, not eggs, soy, honey or caffeine.
- **Test fixtures** still carry old names ("M1 wiring meal", "W-DETAIL seed
  meal"). They are data inside tests.
- **`unused/`** holds 30 MB of history tracked in git. Nothing was deleted.
- **The published copy** under `docs/Other/Food Map` is the version before
  this work. `tools/publish.py` was not run.
- **Nothing is committed.**
