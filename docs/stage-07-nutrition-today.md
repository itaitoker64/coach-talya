# Stage 07 — Nutrition Today and food logging

Baseline: Stage 06 (`61d4ef9`, branch `review/stage-06-recovery-share`). Branch: `review/stage-07-nutrition-today`.
Spec: master handoff, Source B §2 (shared architecture) and §3 "Nutrition Today — approved". Recipes (§4), Meal
Planning (§5) and Fuel & Learn (§7–8) are Stages 08–10 and were not redesigned here; their existing screens stay
reachable. Home, Training and the Stage 03–06 workout screens were not changed.

## What changed

| # | Baseline | Now |
|---|---|---|
| 1 | Subnav of six tabs (Today, Recipes, Meal prep, Shopping, Tools, Guides) | Exactly Today / Recipes / Meal Planning / Fuel & Learn. Meal prep + Shopping and Guides + Tools keep their screens, reached by a second row inside their section |
| 2 | No date choice (only `?d=` in the address) | Date shown in the header with previous / next day and a date picker |
| 3 | Targets card with "left / above target" texts and a weekly calorie bar chart | Deep green Daily Fuel: calorie ring consumed / target, Protein / Carbs / Fats bars actual / target, no remaining figures, no weekly graph. Bars stop at 100 %, the text shows the real number, nothing red. Target status (provisional) stays visible |
| 4 | A food with an unknown value was saved as 0 | Empty stays empty (`null`) per food; totals add what is known and say "Some logged foods have no values yet". A value that is only unknown shows "–", never 0; a real 0 (water, black coffee) stays 0 |
| 5 | Anyone could edit targets | Edit targets only for the coach or an athlete without a coach (`canEditProgram()`), as for the program |
| 6 | Water: buttons from the bottle-size setting, electrolytes and tools on the card | Muted blue Hydration: actual / target L, bar, +250 / +500 / +750 ml, "Undo last". Electrolytes, the personal bottle sizes and the sweat-rate tool moved under "More options". Same rows as Home, so Home shows the same total |
| 7 | Five slot cards including a separate Pre-workout | One Today's Meals card: Breakfast / Lunch / Dinner / Snacks, each with kcal + protein or "No food logged yet", tap to see the foods, plus to add, × to remove. Earlier pre-workout entries show under Snacks; new logging offers the four meals only (also in Recipes and Meal prep) |
| 8 | Meal entry: photo of the whole meal analysed by AI, a manual table, or a recipe | "Log a Meal" asks the meal first, then exactly three choices: My Food, Manual Entry, Scan Nutrition Label. The whole-meal photo is no longer offered (older photo entries still show with their photo and "AI estimate" label) |
| 9 | — | My Food: tabs Recipes (with prepared portions from meal prep) and Saved Products, search by name, amount → summary → Add to Meal |
| 10 | — | Manual Entry: name, basis (Per 100 g / Per 100 ml / Per serving), kcal / protein / carbs / fats (decimals, empty allowed), amount in the basis' unit, summary, "Save this food for reuse". Changing the basis keeps the numbers and says nothing was converted |
| 11 | — | Estimate Nutrition: first the app's verified ingredient database (USDA FoodData Central values in `data/ingredients.json`), asking raw or cooked when both exist; only if the athlete asks, "Estimate with AI" (the existing Gemini proxy, name only). Both fill editable values labelled as an estimate. Nothing found → the food can still be logged without values |
| 12 | — | Scan Nutrition Label: frame and "מקם את טבלת הערכים התזונתיים בתוך המסגרת", Capture Label (camera) / Upload from Gallery, read by the existing Gemini proxy (kcal and kJ apart, total fat / total carbs, per 100 g / 100 ml / serving; unread values come back empty). Review: "בדוק שהערכים שזוהו תואמים לאריזה.", all four values required, explicit confirmation required, then the product is saved to Saved Products (an identical one is reused; different values become a new version). The photo is not stored. Unreadable → retake or manual entry |
| 13 | Supplements card always shown with its setup (confirmations, start date, notes, stop) | On Nutrition: only when a supplement is active, both confirmations are on record and it has started — name (tap for its purpose), dose, frequency and a checkbox for the shown day. The setup moved to Progress → Measurements |
| 14 | — | Weekly Nutrition Focus (sage, last): the approved three lines in order by program week `(week − 1) % 3`, English with the Hebrew translation. No card when the program week is unknown |

## Data
- New table `saved_foods` (migration `0008_saved_foods.sql`; RLS `can_access()`, `authenticated` only, `anon` revoked).
  Checked on a local Postgres: the athlete and the linked coach see the row, another user sees 0 and cannot write for
  the athlete, logged-out is refused, an unknown basis is refused; the 38 coach-permission checks still pass; the file
  runs twice without error. **Not applied to the live database yet** — `supabase/setup_all.sql` (0001–0008) must be
  run in the SQL Editor before this is deployed to production, or saving a product will fail there.
- `meal_logs.source` may now be `label`. New entries keep each food in `items` as
  `{v: 2, name, basis, amount, unit, per, values, provenance, saved_food_id}`; the columns hold the known sums and
  `nutrition_pending` is true when anything is unknown. Older entries are read as before.
- IndexedDB version 6 (new table).

## Not built / open
- **Household measures** (cup, spoon, slice, unit): the ingredient file has no food-specific conversions yet, so the
  amount is in g, ml or servings only. Nothing generic was invented.
- **AI estimate by name**: uses the Gemini integration already approved for meal photos; it is offered only after the
  database, only on request, labelled, editable. Needs the owner's confirmation that this counts as "approved".
- **Label reading** has only been tested with a stubbed reply; the real Gemini has not read a real label yet.
- **Correcting** a logged food is by removing and adding it again (no in-place edit).
- **Target editing**: the coach edits the athlete's targets from the athlete's Nutrition screen (existing control);
  the database does not yet stop an athlete with a coach from writing `nutrition_targets`.
- **Viewing writes once**: an account with no targets at all gets the program's provisional targets written on first
  view (unchanged from before; tested in `tests/e2e.cjs`).

## Wording that is mine (needs approval)
English descriptions under the three choices ("Recipes and saved products", "Enter the values or estimate them",
"Photograph the nutrition facts table"), all Hebrew UI labels not given in the spec (e.g. "תיעוד ארוחה", "בדיקת
הערכים", "צילום התווית", "העלאה מהגלריה", "אפשרויות נוספות", "ביטול האחרון"), the partial-data sentence in both
languages, and the error / disclosure sentences. Card titles and the subnav are in English in both languages, as in
the spec.

## Tests
- `node tests/nutrition-today.cjs` — everything above in English and Hebrew, coach/athlete target editing, iPad.
- `node tests/unit.mjs` — scaling, null vs 0, partial totals, saved-product de-duplication, kJ → kcal, unknown basis,
  focus lines for weeks 1–12.
- `tests/e2e.cjs` updated where the behaviour changed on purpose: the AI meal-photo entry is replaced by a manual
  entry with the same values, supplements are confirmed on Measurements, Tools is opened directly.
