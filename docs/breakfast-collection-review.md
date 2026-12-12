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
- Nutrition is labelled **Estimate** (card, Nutrition Facts, log dialog, Nutrition Today) with "Estimated from typical
  values for each ingredient — not yet verified. Brands vary." `nutrition_status` stays `pending`; no value is marked
  verified. Servings and single-ingredient changes recalculate; Save My Version saves a private copy and never writes
  the original. Logging only after the athlete confirms. Daily targets untouched.
- Shopping list: compatible units are summed (cups / tbsp / tsp via millilitres; pieces, slices, tubs, squares each
  by themselves), water is never added.

## Wording written by Claude (needs Talya's approval)

| key | English | Hebrew |
|---|---|---|
| rc.estimated | Estimate | הערכה |
| rc.factsEstimated | Estimated from typical values for each ingredient — not yet verified. Brands vary. | הערכה לפי ערכים טיפוסיים של כל מרכיב — טרם אומתה. יש הבדלים בין מותגים. |
| rc.photoNote | Illustrative photo — portions may differ. | תמונה להמחשה — הכמויות עשויות להיות שונות. |
| unit plurals | piece/pieces, slice/slices, cup/cups, tub/tubs, small square/small squares | יחידה/יחידות, פרוסה/פרוסות, כוס/כוסות, כף/כפות, כפית/כפיות, גביע/גביעים, קובייה קטנה/קוביות קטנות |

Not shown yet (English only in the handoff, so no approved Hebrew): the per-recipe `notes` (e.g. "Pack granola
separately", "No protein powder") and the README's refrigeration / ice-pack advice.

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

## Tests

`tests/breakfast.cjs` (English, Hebrew, upgrade from the previous recipe file, iPad) and 4 unit tests in
`tests/unit.mjs`. Rounding: the app rounds the estimate to 0.1 kcal before showing whole numbers (Israeli Breakfast:
582.49 → 582.5 → "583").
