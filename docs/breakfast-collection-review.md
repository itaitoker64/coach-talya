# Breakfast collection: implementation and review (2026-12-12)

Source: branch `talya/breakfast-collection` (`6f73609`): `docs/breakfast-collection/README.md` (the contract),
`breakfast_recipes.json` (4 full + 6 light breakfasts) and the 10 supplied WebP photos. Implemented on
`review/breakfast-collection`, based on `review/correction-stage` (`2b499e8`). Preview only, nothing in production.

## What changed

- `data/recipes.json` (2026-12-12.1): the 10 breakfasts, content copied verbatim from the handoff file (names, amounts,
  units, grams per unit, values per 100 g, steps in both languages, notes). Existing keys reused so nothing is
  duplicated: `israeli-breakfast`, `breakfast-wrap`, `yogurt-granola` (= Crunchy Yogurt Bowl, same Hebrew title),
  `oats` (= Banana & Cinnamon Overnight Oats). Six new keys. An athlete who synced the earlier file keeps the same row ids,
  favourites, personal versions and logged meals (checked in `tests/breakfast.cjs`).
- `data/ingredients.json`: 15 new ingredient keys with names and shopping aisle only (no per-100 g values: the recipe
  lines carry their own provisional estimates).
- `data/images/recipes/*.webp`: the supplied photos. Cards crop 4:3, the recipe page 16:9, with "Illustrative photo —
  portions may differ". **Everyday Yogurt's photo is held** (the README: berries shown, granola not visible): the card
  shows the neutral placeholder.
- `js/household.js` (new): household units (cup 240 ml, tbsp 15 ml, tsp 5 ml, piece, slice, tub, small square), natural
  fractions (⅛ ¼ ⅓ ½ ⅔ ¾), plurals in English and Hebrew, +/− steps, and the estimate = Σ amount × grams per unit ×
  value per 100 g. Grams stay internal; no gram amount is shown in ingredient lists, the customizer, meal prep or the
  shopping list.
- Nutrition is shown as **Estimated Nutrition** on the recipe screen (heading, the note "Nutrition values may vary…"
  and the log dialog); cards show only kcal and protein. `nutrition_status` stays `pending`; no value is marked verified.
  Servings and single-ingredient changes recalculate; Save My Version saves a private copy and never writes the
  original. Logging only after the athlete confirms. Daily targets untouched.
- Preparation Tips per recipe, in Hebrew and English (see below).
- Shopping list: compatible units are summed (cups / tbsp / tsp via millilitres; pieces, slices, tubs, squares each
  by themselves), water is never added.

## Wording (approved 2026-12-12)

| key | English | Hebrew |
|---|---|---|
| rc.estimated (detail heading, log dialog) | Estimated Nutrition | ערכים תזונתיים משוערים |
| rc.factsEstimated (detail screen) | Nutrition values may vary depending on ingredients and quantities. | הערכים התזונתיים עשויים להשתנות בהתאם למוצרים ולכמויות. |
| rc.serving / rc.servings | Serving / Servings | מנה / מנות |
| rc.tips | Preparation Tips | טיפים להכנה |

Cards stay minimal: no estimate label or photo note on cards; both appear only on the recipe screen.
Still written by Claude and **not yet approved**: "Illustrative photo — portions may differ." / "תמונה להמחשה — הכמויות
עשויות להיות שונות." and the unit plurals (יחידה/יחידות, פרוסה/פרוסות, כוס/כוסות, כף/כפות, כפית/כפיות, גביע/גביעים,
קובייה קטנה/קוביות קטנות).

## Preparation Tips (from the handoff; Hebrew translated by Claude — please review)

Stored in the recipe's `storage` / `storage_he` text, one tip per line, shown under "Preparation Tips".

| recipe | English (from the handoff) | Hebrew (translation, for approval) |
|---|---|---|
| yogurt-granola (Crunchy Yogurt Bowl) | Pack granola separately for crunch. | ארזו את הגרנולה בנפרד כדי שתישאר פריכה. |
| oats (Overnight Oats) | 5 min active + overnight refrigeration. | 5 דקות הכנה פעילה + לילה במקרר. |
| everyday-yogurt | Apple is the default for calculations; another fruit requires recalculation. | הערכים מחושבים לפי תפוח; פרי אחר מחייב חישוב מחדש. |
| all 10 (each contains egg or dairy) | Perishable egg and dairy meals should be kept refrigerated or carried with an ice pack. (README) | ארוחה עם ביצים או מוצרי חלב: יש לשמור בקירור או לשאת עם קרחון. |

Not shown: "No protein powder." (banana smoothie — a content rule, not a tip) and the Everyday Yogurt photo remark
(internal).

## Provisional values vs USDA FoodData Central (SR Legacy, per 100 g)

Nothing below was changed in the app: the handoff values stay until Talya approves a source for each ingredient.

| food_id | handoff kcal/P/C/F per 100 g | g/unit | USDA | FDC | kcal diff |
|---|---|---|---|---|---|
| egg (Egg) | 143 / 12.6 / 0.7 / 9.5 | 50 | 143 / 12.56 / 0.72 / 9.51 | 171287 | +0% |
| cottage (3% cottage cheese) | 80 / 11 / 3 / 3 | 226 | 81 / 10.4 / 4.76 / 2.27 | 172182 | -1% |
| bread (Whole wheat bread) | 250 / 10 / 43 / 4 | 32 | 252 / 12.45 / 42.71 / 3.5 | 172688 | -1% |
| avocado (Avocado) | 160 / 2 / 8.5 / 14.7 | 150 | 160 / 2.0 / 8.53 / 14.66 | 171705 | +0% |
| cucumber (Cucumber) | 15 / 0.7 / 3.6 / 0.1 | 100 | 15 / 0.65 / 3.63 / 0.11 | 168409 | +0% |
| tomato (Tomato) | 18 / 0.9 / 3.9 / 0.2 | 120 | 18 / 0.88 / 3.89 / 0.2 | 170457 | +0% |
| oil (Olive oil) | 884 / 0 / 0 / 100 | 4.5 | 884 / 0 / 0 / 100 | 171413 | +0% |
| lemon (Lemon juice) | 22 / 0.4 / 7 / 0.2 | 5 | 22 / 0.35 / 6.9 / 0.24 | 167747 | +0% |
| tortilla (Whole wheat tortilla) | 310 / 9 / 50 / 8 | 60 | 310 / 9.76 / 45.9 / 9.76 | 174081 | +0% |
| cheese (9% fat yellow cheese) | 200 / 30 / 2 / 9 | 25 | No USDA record for 9%-fat yellow cheese (closest: 171292 Cheese, cheddar, reduced fat ≈20% fat: 316 / 27.4 / 2.67 / 20.4) — needs the product label | None | — |
| zaatar (Za’atar) | 400 / 12 / 35 / 25 | 2 | No USDA record for za'atar (nearest: 170938 Spices, thyme, dried: 276 / 9.11 / 63.9 / 7.43) — needs the product label | None | — |
| skyr (Plain nonfat skyr) | 63 / 11 / 4 / 0.2 | 245 | 54 / 9.53 / 3.43 / 0.24 | 171312 | +17% |
| granola (Granola) | 450 / 10 / 65 / 17 | 100 | 489 / 13.7 / 53.9 / 24.3 | 171646 | -8% |
| banana (Banana) | 89 / 1.1 / 22.8 / 0.3 | 118 | 89 / 1.09 / 22.8 / 0.33 | 173944 | +0% |
| berries (Berries) | 50 / 0.8 / 12 / 0.4 | 140 | 47 / 0.87 / 11.36 / 0.43 | 167762/171711/167755 | +6% |
| pb (Natural peanut butter) | 590 / 25 / 20 / 50 | 5 | 598 / 22.2 / 22.3 / 51.4 | 172470 | -1% |
| cinnamon (Cinnamon) | 247 / 4 / 81 / 1.2 | 2.6 | 247 / 3.99 / 80.6 / 1.24 | 171320 | +0% |
| oats (Dry rolled oats) | 379 / 13.2 / 67.7 / 6.5 | 81 | 379 / 13.2 / 67.7 / 6.52 | 173904 | +0% |
| milk (1% milk) | 42 / 3.4 / 5 / 1 | 247 | 42 / 3.37 / 4.99 / 0.97 | 170872 | +0% |
| chia (Chia seeds) | 486 / 16.5 / 42 / 30.7 | 4 | 486 / 16.5 / 42.1 / 30.7 | 170554 | +0% |
| vanilla (Vanilla extract) | 288 / 0 / 13 / 0 | 4.2 | 288 / 0.06 / 12.6 / 0.06 | 173471 | +0% |
| apple (Apple) | 52 / 0.3 / 14 / 0.2 | 182 | 52 / 0.26 / 13.8 / 0.17 | 171688 | +0% |
| mustard (Mustard) | 66 / 4 / 6 / 4 | 5 | 60 / 3.74 / 5.83 / 3.34 | 172234 | +10% |
| water (Water) | 0 / 0 / 0 / 0 | 240 | 0 / 0 / 0 / 0 | None | — |
| chocolate (Dark chocolate) | 598 / 7.8 / 46 / 43 | 5 | 598 / 7.79 / 45.9 / 42.6 | 170273 | +0% |

| recipe | handoff kcal / P / C / F | with USDA values (same grams) | kcal diff |
|---|---|---|---|
| israeli-breakfast | 582 / 40 / 44 / 28 | 585 / 41 / 46 / 27 | -0.4% |
| breakfast-wrap | 544 / 39 / 40 / 26 | 545 / 39 / 40 / 26 | -0.2% |
| crunchy-yogurt | 553 / 47 / 73 / 10 | 531 / 43 / 67 / 12 | +4.1% |
| overnight-oats | 520 / 40 / 74 / 8 | 498 / 36 / 73 / 9 | +4.3% |
| everyday-yogurt | 278 / 24 / 42 / 3 | 265 / 21 / 39 / 4 | +4.9% |
| cottage-toast | 276 / 20 / 36 / 6 | 278 / 21 / 38 / 5 | -0.9% |
| egg-cheese-sandwich | 353 / 29 / 33 / 12 | 354 / 30 / 33 / 12 | -0.3% |
| banana-smoothie | 313 / 32 / 43 / 2 | 291 / 29 / 42 / 2 | +7.6% |
| yogurt-chocolate | 221 / 23 / 21 / 5 | 201 / 20 / 19 / 5 | +10.0% |
| apple-oat-bowl | 272 / 24 / 40 / 2 | 255 / 21 / 38 / 2 | +6.5% |


Notes on the differences:
- **Skyr** (+17 % vs USDA): USDA has no skyr; the row is nonfat Greek yogurt (Chobani). Israeli skyr labels need checking.
- **Granola** (−8 % kcal, more carbs, less fat than USDA "homemade"): granola varies most by brand — use the label.
- **Mustard** (+10 %), **berries** (+6 %): small amounts, small effect.
- **9 % yellow cheese** and **za'atar**: no USDA record — product label needed.
- **Grams per unit**: avocado "1 piece" = 150 g in the handoff (USDA whole fruit 201 g; 150 g = 1 cup of cubes);
  cucumber 100 g (USDA medium 301 g; an Israeli cucumber is smaller). Recipes use ¼ avocado and 1 cucumber.
- Effect on recipe totals with the same grams: from −0.9 % to +10 % kcal; the largest is Yogurt & Dark Chocolate (+10 %),
  driven by the skyr value.


## Corrected comparison — Israeli labels for Israeli products (for approval; nothing changed in the app)

Decision 2026-12-12: Israeli manufacturer labels for skyr, 9 % yellow cheese, 3 % cottage, granola without added sugar
and za'atar; USDA for generic foods. The values in the app are still the handoff's.

| ingredient | in the app now (kcal / P / C / F per 100 g) | Israeli label found | source | proposal |
|---|---|---|---|---|
| 3 % cottage cheese | 80 / 11 / 3 / 3 | Tnuva Cottage 3 %: **77 / 11 / 1.5 / 3** | label values as published by FoodsDictionary, Fuder, Fitatu (the Tnuva site page was not found) | use 77 / 11 / 1.5 / 3 after a look at the tub |
| 9 % yellow cheese | 200 / 30 / 2 / 9 | Tnuva Emek Light 9 %: **201 / 30 / 0.2–0.5 / 9** | tnuva.co.il product page; Shufersal; Fuder | use 201 / 30 / 0.5 / 9 |
| natural skyr | 63 / 11 / 4 / 0.2 | **not found online** for a 0 % natural skyr sold in Israel (Danone "skyr white" found is 75 / 8 / 4 / 3 — a different, fat-containing product) | — | **need the label of the product Itai buys** (photo of the table) |
| granola, no added sugar | 450 / 10 / 65 / 17 | depends on the brand: Raphael's 410 / 13.1 / 59.5 / 15.5; Mandel 413 / 13 / 52 / 17 (isomalt); others 379–491 kcal | FoodsDictionary, Kaloria, brand pages | **choose the brand**; then its label |
| za'atar | 400 / 12 / 35 / 25 | blend with sesame 377–571 kcal (FoodsDictionary 455 / 14.9 / 14 / 33.7); dried herb only ≈ 271–276 kcal | FoodsDictionary, Foodiepedia, Kaloria | **choose the product**; 1 tsp ≈ 2 g, so ≤ 5 kcal either way |

USDA stays for the generic foods (egg, bread, avocado, cucumber, tomato, olive oil, lemon, tortilla, banana, berries,
peanut butter, cinnamon, oats, 1 % milk, chia, vanilla, apple, mustard, dark chocolate): table above.

**Avocado:** one "piece" = **150 g edible flesh of a medium avocado, without skin and pit** (kept as in the handoff).
References: USDA 171706 California/Hass, 1 fruit without skin and seed = 136 g; USDA 171705 all varieties = 201 g.

Effect if the two labels found were applied (same household amounts):

| recipe | now kcal / P / C / F | with Tnuva cottage 3 % + Emek 9 % |
|---|---|---|
| israeli-breakfast | 582.5 / 40.3 / 43.8 / 28.3 | 579.1 / 40.3 / 42.1 / 28.3 |
| breakfast-wrap | 544.2 / 39.3 / 40.5 / 25.8 | 541.1 / 39.3 / 38.4 / 25.8 |
| cottage-toast | 276.0 / 20.0 / 35.9 / 6.4 | 272.6 / 20.0 / 34.2 / 6.4 |
| egg-cheese-sandwich | 353.1 / 28.8 / 33.3 / 12.2 | 353.6 / 28.8 / 32.6 / 12.2 |

## Preparing for menu-style categories (not implemented)

The future library is organised like a restaurant menu (cuisine + meal style). No new column is needed: the content file
can carry `tags` such as `cuisine:asian`, `cuisine:israeli`, `style:bowl`, `collection:full|light` (already used), which
the sync copies to every athlete's row. Filters for them come with the next collections, after approval. The Asian (8)
and beef (6) files on `talya/breakfast-collection` are not imported.

## Tests

`tests/breakfast.cjs` (English, Hebrew, upgrade from the previous recipe file, iPad) and 4 unit tests in
`tests/unit.mjs`. Rounding: the app rounds the estimate to 0.1 kcal before showing whole numbers (Israeli Breakfast:
582.49 → 582.5 → "583").
