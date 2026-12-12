# Coaching content

Everything the coach decides lives in these files, not in the app's code. Edit a file, commit, push: the app picks
the change up on its next load. Run `node tests/content.mjs` before pushing — it rejects a file the app cannot read.

| File | What |
|---|---|
| `program-hybrid-12wk.json` | 12-week program: phases, workouts, exercises, prescriptions, nutrition targets |
| `recipes.json` | Recipe library |
| `ingredients.json` | Ingredient reference: nutrition per 100 g, raw→cooked yield, shopping aisle |
| `fuel-learn.json` | Fuel & Learn: Fuel Strategy per training type, Timing Your Fuel, Nutrition Knowledge topics and guides, references |
| `nutrition-guides.json` | Fuel adjustment table, Performance Fuel Selector, base & field guide, hand portions, emergency checklist, pre/post workout, hydration |
| `supplements.json` | Supplement protocols (creatine) |
| `assessments.json` | Mobility tests: name, sides, unit, protocol, test weeks (`checkpoints.weeks` = 1, 4, 8, 12, set by the coach) — protocols, units and testing conditions pending |
| `challenges.json` | Challenge templates: goal, kind (habit / measure), days per week, target, completion criteria — all pending |
| `checkin.json` | Weekly check-in questions (1–5 scales with labels, free text) — provisional |
| `analytics.json` | Fractional-set model (`volume.secondary_fraction`, provisional 0.5; `volume.overrides`: `[{ "exercise": "<program exercise name>", "muscle": "<one of its secondary muscles>", "fraction": 0–1, "status": "approved"|"provisional" }]`, empty for now), trend minimums, Hebrew muscle names |

## Rules

- **Never invent a value.** A number nobody has approved stays `null`. The app shows `null` as "pending coach approval".
- **Status on every item**: `approved`, `provisional` (in use, may change) or `missing` (not supplied yet).
  Recipes also have `nutrition_status`: `verified` or `pending`.
- **Bump `version`** at the top of a file whenever you change it (any new string, e.g. `2026-12-15.1`). The app only
  re-reads content when the version changes.
- **Keys are permanent.** `key` identifies a recipe, ingredient or option across versions; renaming the `name` is fine,
  changing the `key` creates a new item. Logged history refers to keys and ids, so never reuse a key for something else.
- Text shown to the athlete comes in both languages: `name` + `name_he`, or `{ "en": …, "he": … }`.
- Weights are grams. Every ingredient amount says which state it was weighed in: `raw`, `cooked`, `dry` or `as_sold`.

## How updates reach the athlete

- **Recipes** are copied into the athlete's own library so they can be edited, favourited and logged. When
  `recipes.json` gets a new `version`, new recipes are added and recipes the athlete has **not** edited are updated.
  Recipes the athlete edited are left alone. Nothing is ever deleted, so meal logs keep pointing at real recipes.
- **Guides, ingredients and supplements** are read straight from the files.
- **The program** is copied once when the athlete starts it (see `js/program.js`). A later version of
  `program-hybrid-12wk.json` reaches an athlete who already started through **Training → Program update**, which the
  coach applies (`js/program-update.js`): prescriptions still empty are filled in place (same ids, so logged sets keep
  pointing at them), new blocks, items, exercises and workouts are added, statuses only move up (missing → provisional
  → approved), blank coach notes and run fields are filled. Nothing is deleted, and anything already filled in is kept
  and listed as "kept". Weekdays, names and phases are never changed by an update. Bump `version` with every change.
- **Phase goals** (`phases[].goals`) and **reference-photo credits** (`recipes[].image_credit`) are read straight from
  the files.

## program-hybrid-12wk.json

- `phases[].goals` — what the phase aims at, shown on **My journey**: `[{ "name", "name_he", "text", "text_he",
  "status" }]`. `provisional` goals show as not final until the coach sets them to `approved`.
- Prescriptions (`workouts[].blocks[].items[]`): `sets` (whole number or `null`), `reps` as written by the coach.
  Two schemes are understood per set: a top set + back-off sets `"3–5; 3×6–8"` (with `"method": "top_backoff"`) and a
  pyramid `"10/8/6"` (with `"method": "pyramid"`); anything else is the same target for every set. Items in `prep`
  and `warmup` blocks are logged as warm-up sets (never counted as volume). `superset` items with the same
  `superset_group` rest after the last one of the group.
- `run_plan.weekly` — week-by-week changes to a run: `{ "1": { "intervals": 6, "recovery_sec": 135 }, … }` (keys are
  program weeks; values override the base plan's fields for that week). A week without a row shows the base plan
  marked "week N pending".

## recipes.json

```jsonc
{
  "key": "thai-basil-chicken",          // permanent id
  "category": "lunch",                  // breakfast | lunch | dinner | snack | performance_fuel
  "name": "Thai Basil Chicken", "name_he": "…",
  "description": "", "description_he": "",
  "status": "approved",                 // the recipe itself
  "nutrition_status": "pending",        // verified | pending
  "image": "",                          // URL or path under /data/images/ (optional)
  "image_credit": { "author": "…", "source": "https://…", "license": "https://…", "label": "CC BY 2.0" }, // required for a photo from another site
  "servings": 4,                        // the ingredient amounts below make this many servings
  "prep_min": 15, "cook_min": 25,       // active preparation / total cooking time
  "meal_prep": true, "fridge_days": 4, "freezer_ok": true, "freezer_months": 3,
  "storage": "", "storage_he": "", "freezing": "", "freezing_he": "",
  "ingredients": [
    {
      "ingredient": "chicken-breast",   // key in ingredients.json (optional, enables calculators & shopping merge)
      "name": "Chicken breast", "name_he": "חזה עוף",
      "amount": 880, "unit": "g",       // for the whole recipe (all servings)
      "state": "raw",                   // raw | cooked | dry | as_sold
      "carb_portion": false,            // true on the carbohydrate the fuel calculator may resize
      "substitutes": [ { "name": "Turkey breast", "name_he": "חזה הודו", "amount": 880, "unit": "g", "note": "" } ]
    }
  ],
  "steps": ["…"], "steps_he": ["…"],
  "per_serving": { "calories": null, "protein": null, "carbs": null, "fat": null, "fiber": null },
  "tags": [], "notes": ""
}
```

### Household-measure recipes (breakfast collection, 2026-12-12)

A line may give its amount in a household unit — `piece | slice | cup | tbsp | tsp | tub | square` (cup 240 ml,
tbsp 15 ml, tsp 5 ml) — with an internal estimate:
`"household": { "grams_per_unit": 50, "per_100g": { "calories": 143, "protein": 12.6, "carbs": 0.7, "fat": 9.5 }, "status": "estimated" }`.
When **every** line has one, the app computes the nutrition from the lines and labels it **Estimate**
(`nutrition_status` stays `pending`, `per_serving` stays null). Grams are never shown to the athlete; amounts show as
natural fractions (½ cup, ¼ piece). `"shopping": false` keeps a line (water) off the shopping list. `collection`
(`full | light`) and `handoff_totals` are metadata. `image_held: true` keeps a supplied photo hidden until approved.

## ingredients.json

```jsonc
{
  "key": "rice", "name": "Rice", "name_he": "אורז", "aisle": "grains", "default_state": "dry",
  "per_100g": {                         // per 100 g in that state; null = pending
    "raw":    { "calories": 360, "protein": 7, "carbs": 79, "fat": 0.6, "fiber": 1 },
    "cooked": null
  },
  "cooked_yield": 2.8,                  // cooked weight ÷ raw (or dry) weight
  "status": "verified",                 // verified | pending
  "source": "where the values come from"
}
```
For dry foods (rice, pasta, oats) put the dry values under `raw`.

## nutrition-guides.json

- `fuel_adjustment.foods[].grams` — carbohydrate portion per day type (`light`, `standard`, `high`, `field`, `offroad`).
- `fuel_selector.options[]` — `windows` (which time-before-training windows the option fits), `availability`
  (`home`, `base`, `road`), `why` (shown to the athlete), `estimate` (`{calories, protein, carbs, fat}` or `null`),
  optional `recipe` key. `skip_if_full_meal_within_h`: when the last full meal is this recent, no extra food is suggested.
- `base_field_guide.sections[].body` — `{ "en": …, "he": … }`, or `null` while missing.
- `hand_portions.items[].per_meal` — number of portions per meal, or `null`.
- `pre_post.pre` / `pre_post.post` — list of `{ "title": {en,he}, "body": {en,he} }`.

## fuel-learn.json

- `fuel_strategy.types[]`: one per training type (`strength`, `speed`, `aerobic`, `hybrid`, `recovery`): `headline`,
  `focus_he`, `practical_he[]`, `ideas_label` + `ideas_he`, `science_he[]`, `refs[]` (keys into `references`).
  No supplements here.
- `knowledge.topics[]`: `key`, `no`, `title`, `status` — `approved` opens; `pending_approval` and `not_written` are
  listed but closed. A guide in `knowledge.guides` needs an `approved` topic.
- `references`: `authors`, `title`, `journal`, `year`, `url` (https). Update `reviewed` when the links are checked again.

## supplements.json

`start_week` is a program week. A supplement is **never** active until the athlete's app records both the coach's
confirmation and medical suitability; until then it is only shown as planned.
