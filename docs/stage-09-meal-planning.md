# Stage 09 — Meal Planning and shopping lists (spec §5)

Built on Stage 08 (`998a261`), branch `review/stage-09-meal-planning`. Preview only; nothing merged to production.

## What it does
- **Meal Planning** (`#meal-prep`): PLAN AHEAD (the six approved lines, by the athlete's program week,
  `(week - 1) % 6`; hidden when there is no program week), the Meal Prep card (approved Hebrew text,
  `Plan Your Meals`), the Shopping Lists card (active list, date, progress, `View Shopping Lists`) and the
  prepared portions kept from before.
- **Weekly Meal Prep** (`#prep-plan`): recipes from the real Recipe Library through a picker that stays open;
  the same recipe can be chosen more than once (separate selections); servings per selection; Customize on
  every selection (per-serving amounts, multiplied by servings exactly once in `generateItems()`); the
  selection is a draft in profile settings (`prepDraft`) and survives a reload. Planning never writes
  `meal_logs` or `hydration_logs`. "Mark as prepared" still saves prepared batches.
- **Generate Shopping List**: one list for all selected recipes, grouped by department. Same ingredient +
  state + unit family are summed in base units (g/kg; ml/tsp/tbsp/cup with the defined 5/15/240 ml); raw and
  cooked stay separate. Amounts keep full precision; only the display rounds (g/ml whole, others to ¼).
- **Regenerating** a list made from the draft asks first: *Update this list* (reconcile: ticks, manual items
  and edited amounts kept, the new plan amount shown beside an edited one; untouched lines the plan no longer
  needs are removed) or *Create a new list*.
- **The list** (`#shopping?list=`): tick, edit amount, remove, add a product, progress, copy as text for
  WhatsApp (follows the current list), native share where the browser has it, rename. "Saved" appears only
  after the save succeeded.
- **Shopping Lists** (`#lists`): Create New List → From Recipes / Blank List / Duplicate a List; active list
  and saved lists with Open, Copy, and a ⋯ menu (rename, duplicate, delete with confirmation). A new list never
  deletes another; a duplicate is independent and unticked.
- A recipe's **Add to Shopping List** now adds to the active list (a new list if there is none) and merges only
  within it.

## Data
- Migration `0010_shopping_lists.sql`: table `shopping_lists` (RLS `owner_rw` via `can_access`), and
  `shopping_list_items.list_id` (cascade on list delete), `gen_key`, `edited`, `plan_amount`.
- Items saved before Stage 09 (no `list_id`) are moved, not deleted, into a list called "My shopping list"
  the first time a Meal Planning screen opens. Ticks are kept.
- Logic: `js/shopping.js` (pure; unit-tested).

## Not done / blocked
- **Household measures** for ingredient amounts: needs verified per-ingredient conversions, which do not exist
  yet. Amounts stay in the recipe's own units.
- The real recipes have no ingredient lists yet (pending coach), so a list generated from them is empty until
  the coach adds ingredients. The tests use a test recipe.
- Department assignment comes from the ingredient record's aisle; unknown items go to Other.
- The English Meal Prep sentence and all button/UI wording other than the approved Hebrew line, the two buttons
  and PLAN AHEAD are my wording.
- The live database needs `supabase/setup_all.sql` (0001–0010) run once.

## Tests
`node tests/meal-planning.cjs` (English, Hebrew, iPad Hebrew; `BASE=` and `SHARE=` for a preview);
`tests/unit.mjs` (combined list, reconcile, duplicate/copy text/PLAN AHEAD); `tests/e2e.cjs` meal-prep section
updated for the new flow.
