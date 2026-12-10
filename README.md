# Coach Talya

Hybrid-performance training app: a 12-week coach-led program (strength, running, hybrid sessions, recovery) with
nutrition tracking and AI for meal photos and progress photos. English and Hebrew. Installable web app (PWA).

Built so far: **Phase 1** (athlete side, program, workout logging, basic progress), **Phase 2** (hybrid nutrition,
plus the data architecture for Garmin and supplements) and **Phase 3** (performance analytics, mobility assessments,
challenges, weekly check-ins). Coach screens and Phase 4 are not built yet.

## What it does

- **Today** — week and phase of the program, today's planned workouts (move to another day, skip, undo), calories and
  macros against the targets, water, quick actions, today's weight.
- **Training** — the week day by day (planned vs. done, moved workouts keep their original date), the three phases with
  coach notes, every workout editable: weekdays, blocks, exercises, sets/reps/weight/RIR/rest, method, status.
  Exercise library.
- **Workout logger** — sets with weight, reps and RIR; warm-up sets marked and excluded from volume; last time's numbers
  as placeholders; swap an exercise for this session only; rest timer. Runs: segment timer with beeps and vibration,
  interval log (pace, HR, RPE). Session notes and RPE.
- **Nutrition** — daily targets (editable, marked provisional), water, five meal slots. Meal photo → AI estimate of each
  food (grams, calories, macros), editable before saving and labelled as an AI estimate. Manual entry. No red / guilt
  indicators.
- **Recipes** — library from `data/recipes.json` (breakfast, lunch meal prep, fresh dinner, snacks, performance fuel),
  search, favorites, scaling by servings, raw/cooked/dry weights, substitutions, storage and freezing, editor. Values the
  coach has not verified show as *pending coach approval* and are not counted in the day's totals.
- **Meal prep** — choose recipes and servings → consolidated ingredients, use-by date, prepared portions that are eaten
  one at a time (each logs a meal).
- **Shopping list** — from a recipe or a meal prep; the same ingredient in the same state merges into one line, grouped
  by aisle.
- **Tools** — Performance Fuel Selector (workout, time until training, food available, time since last meal), fuel
  adjustment of a recipe's carbohydrate by day type, raw ↔ cooked portion calculator, sweat rate.
- **Guides** — base & field nutrition with hand portions, emergency food checklist, before/after training.
- **Supplements** — creatine (planned week 5, 5 g daily): inactive until coach *and* medical confirmation, then daily
  adherence; its start date is marked on the weight and strength charts.
- **Watch data** — Garmin is not connected yet (see `docs/GARMIN.md`). A `.tcx` file can be imported; it is matched to
  the planned workout and its intervals and heart rate are shown. After a workout the athlete enters only effort,
  fatigue and pain. Weekly report for the coach on Progress.
- **Progress** — adherence, weight with weekly average, waist, strength (estimated 1RM, sets of up to 12 reps),
  3 km time, progress photos with AI body-fat estimate (range, labelled as estimate) and a before/after view.
- **Profile** — profile, language, program start date, data export, sign out.

Coaching content is never hard-coded in screens. Recipes, ingredients, guides and supplement protocols live in
`data/*.json`, maintained in this repository by the coach (see `data/README.md` for the format and the update rules).
The program lives in `data/program-hybrid-12wk.json` as a template that is
copied into the athlete's own tables, and is then editable in the app. Each item carries `approved`, `provisional` or
`missing`; content the coach has not supplied yet shows as "coming from the coach".

## Data and privacy

Each user signs in (email + password). Data lives in Supabase Postgres with row-level security: a user reads and writes
only their own rows; a coach linked to an athlete in `coach_athletes` can read and write that athlete's rows. Photos go to
a private storage bucket under the user's own folder. Photos are sent to Gemini only for the moment of analysis.

**Real body photos are switched off for now** (`REAL_PHOTOS_OK = false` in `js/config.js`): the Progress screen asks for
test images only. Switch it on only after Supabase login and the private photo bucket are running and have been
checked on the live site.

## Setup

### 1. Supabase (once)

1. Supabase → your project → **SQL Editor** → paste all of `supabase/setup_all.sql` → Run. It is the
   migrations in `supabase/migrations/` (0001–0005) in order; **all are required** and it is safe to run again.
2. **Authentication → URL Configuration**: set *Site URL* to the Vercel URL, and add it to *Redirect URLs*
   (used by the confirmation and password-reset emails).
3. **Project Settings → API**: copy the *anon / publishable* key into `js/config.js` (`SUPABASE_ANON_KEY`).
   This key is meant to be public; the row-level security policies are what protect the data.

With an empty key the app runs in **local mode** (data in the browser only, no login) — that is what the tests use.

### 2. Vercel

1. Add New → Project → import `itaitoker64/coach-talya`. Framework preset: **Other**. No build command.
2. Environment variables:
   - `GEMINI_API_KEY` — required (Google AI Studio key).
   - `APP_PASSCODE` — recommended; otherwise anyone with the URL can use the Gemini key. Enter the same code once in
     the app under Profile → AI passcode.
   - `GEMINI_MODEL` — optional, defaults to `gemini-2.5-flash`.
   - Never add the Supabase *service-role* key to the browser code. When the Garmin sync is built it goes in Vercel
     environment variables only.
3. Redeploy after adding variables. On the phone: open the URL → Share / menu → **Add to Home Screen**.

## Structure

| Path | What |
|---|---|
| `index.html`, `styles.css` | Shell and styles (dark, RTL-aware) |
| `js/app.js` | Routing, tabs, boot |
| `js/data.js` | Data layer: Supabase, or IndexedDB in local mode; auth; photo storage |
| `js/program.js` | Program template seeding, week/phase maths, planned vs. actual, rescheduling, e1RM |
| `js/ctx.js`, `js/ui.js`, `js/state.js` | Shared state, UI helpers, local settings |
| `js/screens/*.js` | Today, Training (+ plan editor, library), workout logger, Nutrition, Progress, Profile/auth |
| `js/ai.js` | Meal photo and progress photo analysis |
| `js/i18n.js` | English and Hebrew text |
| `js/vendor/supabase.js` | supabase-js 2.120.0 (UMD, vendored — no build step) |
| `data/program-hybrid-12wk.json` | The 12-week program template |
| `data/recipes.json`, `ingredients.json`, `nutrition-guides.json`, `supplements.json` | Coaching content (see `data/README.md`) |
| `js/content.js` | Loads the content files; copies recipes into the athlete's library |
| `js/nutrition-logic.js`, `js/wearables.js` | Pure calculations (scaling, shopping merge, fuel, sweat rate, activity matching, TCX, weekly report) |
| `supabase/migrations/0001_init.sql` | Tables, row-level security, storage bucket |
| `supabase/migrations/0002_nutrition_wearables.sql` | Recipes, meal prep, shopping, supplements, wearable data, wellness, weekly reports |
| `supabase/migrations/0003_performance_analytics.sql` | Mobility assessments, challenges, habit logs, weekly check-ins |
| `supabase/migrations/0004_grants.sql` | Table privileges for logged-in users (newer Supabase projects grant none); nothing for logged-out visitors |
| `supabase/migrations/0005_garmin_sync.sql` | Sync log (`sync_runs`) and server privileges for the Garmin sync |
| `api/garmin.js`, `api/_lib/garmin.js` | Garmin Personal API: connect, sync, disconnect, daily cron (see `docs/GARMIN.md`) |
| `supabase/setup_all.sql` | All migrations in one file — what gets run in the SQL Editor |
| `data/assessments.json`, `challenges.json`, `checkin.json`, `analytics.json` | Phase 3 coaching content and analytics settings |
| `js/analytics.js` | Pure analytics: trends, e1RM, PRs, fractional sets per muscle, adherence, running series, phase comparison, challenges |
| `docs/GARMIN.md` | Garmin options researched and the integration plan |
| `api/ai.js` | Vercel function that holds the Gemini key |
| `sw.js` | Offline shell cache |

## Test

```bash
node tests/content.mjs   # the content files are valid
node tests/unit.mjs      # calculations
node tests/e2e.cjs       # the app in a browser
node tests/e2e-analytics.cjs   # Phase 3 screens with seven weeks of generated SAMPLE data
node tests/garmin.mjs          # Garmin sync against a fake Garmin and a fake database
node tests/garmin-handler.mjs  # /api/garmin: sessions, cron secret, rejected keys
```

`e2e.cjs` runs the Phase 1 and Phase 2 flow in a phone-sized Chromium, local mode, AI stubbed: onboarding, logging a strength workout,
warm-up sets, moving a workout, the run timer, the plan editor, previous performance, nutrition and meal photo, progress
and photos, recipes, scaling, meal prep, shopping list, fuel tools, sweat rate, guides, creatine confirmation, watch
file import, Hebrew layout. It injects one TEST recipe with values (inside the test only) so the calculators run. Screenshots go to `tests/shots/` (or `$SHOTS`). Needs Playwright with Chromium.

`e2e-analytics.cjs` starts a program seven weeks back and writes generated SAMPLE workouts, runs (with laps), weigh-ins,
check-ins, mobility results and challenges into local mode **inside the test only** — the numbers are invented to
exercise the charts and are not coaching values. It then checks every Progress page in English and Hebrew.
