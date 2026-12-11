# Stage 08 — Recipes (spec §4)

Built on Stage 07 (`review/stage-07-nutrition-today`, 9dd84fb). Branch `review/stage-08-recipes`.

## What changed

| Area | Before (Stage 07) | Now |
|---|---|---|
| Library header | "Recipes" + **New recipe** button | **Recipe Library**, no New recipe (no recipe-from-scratch in the pilot) |
| Search | "Search recipes" below the chips | `Find your next meal...` above the filters (Hebrew: `מצא את הארוחה הבאה שלך...`) |
| Filters | All / Favorites / Breakfast / Lunch / Dinner / Snack / Performance fuel | **All / Breakfast / Lunch & Dinner / Snacks** (Snacks = snack + performance fuel) |
| Cards | One-column rows, Wikimedia photos for 7 recipes, full macro line, category, chips | Two-column cards (one under 330 px, three on a tablet), neutral placeholder, **name, prep time, kcal and protein per serving only**; pending values say "Values pending", never 0 |
| Favorites | Star | Bookmark, on the card and on the detail screen; bookmarked recipes first |
| Detail header | Back link, category, name, star, English description, photo + credit | Back and bookmark buttons, placeholder hero, name, prep time, difficulty only if the recipe has one, Hebrew description |
| Servings | Stepper inside Ingredients | Own row, +/- |
| Nutrition | Text lines | Green **Nutrition Facts**: kcal / protein / carbs / fats total for the chosen servings, per serving under each |
| Ingredients | List | Checklist (this visit only); Hebrew units outside the number |
| Logging | "Add to today": 1 serving, today, chosen meal, logged at once | **Add to My Meals** asks how many servings, which meal and the date; nothing is logged before **Add** |
| Shopping | Add to shopping list | **Add to Shopping List**, merged into the existing list (same rules as before) |
| Customize | — | **Customize** → per-ingredient −/+ and amount box → **Done**; **Reset to Original Recipe**; "was 1100 g" shown |
| My Version | — | **Save My Version**: a separate recipe (`variant_of` → original, no content key), listed in the library and My Food |
| Editor | Every athlete | Only `canEditProgram()` (the coach, or an athlete without one); `#recipe-edit?id=new` goes back to the library |

## Customized nutrition — the rule

`customizeRecipe()` (`js/nutrition-logic.js`) starts from the coach-verified per-serving values and adds the
difference of each changed ingredient, from its **verified** ingredient record, per 100 g. It is pending — no numbers —
when the recipe's values are not verified, the ingredient has no verified record, or the unit is not grams (ml, tbsp,
pieces have no verified conversion). Nothing is rounded until it is shown. The original row is never written.

## Data

Migration `0009_recipe_versions.sql`: `recipes.variant_of uuid references recipes(id) on delete set null`. Tested on
local Postgres: setup_all runs twice cleanly, coach_permissions 38/38, athlete sees their version, a stranger sees
nothing, deleting the original keeps the version. **The live database needs `setup_all.sql` (0001–0009) before Save My
Version works for a signed-in user.**

## Not built / open

- **Household measures** (240 ml cup, 15 ml tbsp, 5 ml tsp, handfuls…) as the primary unit: there are no
  ingredient-specific verified gram conversions in `data/ingredients.json`, and the spec forbids a generic conversion.
  Amounts show in the units the recipe has. Needs the coach's conversion table.
- **No recipe has ingredients, steps or verified values yet** (all 16 pending), so Customize, Nutrition Facts numbers
  and Add to Shopping List only work on the test recipe in `tests/recipes-ui.cjs`.
- **Photos:** the 7 Wikimedia photos stay in `recipes.json` but are not displayed (unverified; spec prefers a neutral
  placeholder). Final images are a separate, deferred task.
- **Difficulty:** no recipe has one; the field is shown only when present.
- Meal-prep and fuel-adjust links stay on the detail screen (existing features), below the main actions.

## My own wording (not from the spec)

"Values pending", "Photo coming", "Changes apply to this recipe only. The original stays as it is.", "Updated for your
changes", the "can't be calculated" note, "How many servings did you eat?", "Saved as your version — find it in My Food."
and their Hebrew versions.

## Tests

`tests/recipes-ui.cjs` — 119 checks, English, Hebrew, iPad. Unit test for `customizeRecipe`. `tests/e2e.cjs` and
`tests/recipes-sync.cjs` updated for the intentional changes (Add to My Meals confirms first; photos not shown).
