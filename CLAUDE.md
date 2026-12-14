# Coach Talya — notes for Claude

Plain HTML/CSS/JS, ES modules, no build step. Static files + `api/ai.js` on Vercel; data in Supabase.
Built from the "HYBRID PERFORMANCE APP" spec in four phases; Phases 1 (athlete side), 2 (nutrition) and 3 (performance analytics) exist; Phase 4 has Supabase, Garmin sync, offline logging and the coach view.

- **Spec rules that bind every change:** no program content hard-coded in screens (it comes from the tables, seeded
  from `data/program-hybrid-12wk.json`); keep `approved` / `provisional` / `missing` status visible; never invent
  prescriptions or nutrition values; AI estimates are labelled and editable; no red or guilt indicators for food;
  warm-up sets don't count toward volume; no HR zones from age formulas; planned and actual stay separate
  (`original_date` vs `scheduled_date`); wearable data separate from manual (`measurements.source`); no demo users.
- **Coaching content** lives in `data/*.json`, edited in this repo by the coach/ChatGPT (`data/README.md` is the
  contract). `null` = pending coach approval — never fill it in. Run `node tests/content.mjs` after any change there.
- **Principle:** maximum information for the coach, minimum manual input for the athlete. Do not add manual inputs for
  anything a watch measures; wearable rows carry `source`, `measured_at`, `synced_at`, `sync_status` (`docs/GARMIN.md`).
- **Secrets:** Gemini key and any Supabase service-role key stay server-side (Vercel env). `integration_secrets` has RLS
  with no policies on purpose. Auth and the private bucket were verified live on 2026-12-10
  (`supabase/checks/photo_privacy.sql`: bucket private; athlete and coach see the one file, a made-up stranger sees 0 files
  and 0 rows; only the `photos_rw` rule; logged out, the bucket lists empty, the public link is refused, table reads are
  denied). `REAL_PHOTOS_OK` is `true` since 2026-12-10 by the user's informed choice: body photos go to Gemini on the
  free tier (no Cloud Billing = Unpaid Services), where Google may use them to improve its products and human reviewers
  may read them — the Gemini API terms (effective 2026-03-23) say "Do not submit sensitive, confidential, or personal
  information to the Unpaid Services". The user was told and said they take the risk. The photos card says where the
  photos go (`photoPrivacy`). The body analysis has still never seen a real person: false refusals are unknown.
- **Coach (Phase 4):** a profile with `role = 'coach'` linked in `coach_athletes` (SQL in the Talya guide; no UI to link
  yet). After login (`app.js afterLogin`) a coach's session calls `data.setActing(athleteId)`: `data.userId()` is then
  the athlete, so every screen reads and writes the athlete's rows (RLS allows a linked coach); `data.selfId()` is the
  coach. `ctx.me` = own profile (language), `ctx.profile` = the athlete's, `ctx.coach = { athletes, current }`. The coach
  lands on `#coach` (`screens/coach.js`: flags from the logs — no thresholds of our own —, week's workouts with the watch
  recording, check-in answers + feedback, weekly report saved to `weekly_reports` with her notes, challenge feedback).
  A coach never syncs or connects Garmin (the server ties it to the signed-in user). The athlete sees feedback from the
  last 7 days on Today. The coach screen opens with "week at a glance" (workouts ring + run km, resting HR, protein,
  weight, each with ▲/▼ vs last week in a neutral colour — whether down is good is the coach's call) and 8-week trend
  bars, all from `weeklyReports()` in `wearables.js` (one set of queries for 8 weeks); pain reported in `wellness_logs`
  becomes a flag. Athlete-side inputs stay one tap: after a completed workout Today asks "how was it?" (RPE 1–10 saves on
  tap; pain/area/note optional → `wellness_logs` with `session_id`), and a check-in reminder shows Fri–Sun
  (`checkinDue()` in `analytics.js`). Live: Talya (coach) linked to Itai on 2026-12-10 and signed in on the live site the same day; the user
  reports the coach screen works for her (no further detail). Automated coverage: `tests/coach.cjs` (fake REST server).
- **Who edits the program (PR #1 review, 2026-12-10):** `canEditProgram()` in `ctx.js` — a coach, or an athlete with
  no linked coach (solo; also local mode). An athlete with a coach (`ctx.hasCoach`, from `data.myCoaches()` after
  login, kept in `settings.hasCoach` for offline) sees Training without the phases card, workout list or plan editor
  (`plan-workout`, `exercises`, `exercise`, `challenge-edit` redirect), and challenges without create/edit; ticking and
  logging stay. Migration 0007 enforces the same in the database: program tables are readable with `can_access()` and
  writable with `can_edit_program()`; challenges have a trigger that lets an athlete with a coach change only
  `status`/`completed_on` (an upsert is an INSERT … ON CONFLICT, which always checks the INSERT policy, so this cannot
  be a policy); weekly check-ins have a trigger so the athlete cannot write the coach's fields and the coach cannot
  change the athlete's answers. `tests/sql/coach_permissions.sql` (38 checks) runs on a local Postgres with
  `tests/sql/auth_stub.sql`; it has not been run against the live database.
- **Program file updates:** `js/program-update.js` plans and applies a newer `program-hybrid-12wk.json` to an athlete
  who already started — fills empty prescriptions in place (same ids), adds what is new, raises status, fills blanks,
  deletes nothing, keeps anything filled in, never touches weekdays/names/phases. The coach sees "Program update" on
  Training and a flag on the dashboard; tested in `tests/unit.mjs` (fixture `tests/fixtures/program-hybrid-12wk.unversioned.json`
  = the file the live athlete started from) and `tests/coach.cjs`. Week-by-week runs: `run_plan.weekly` merged over the
  base plan by `runPlanForWeek()`/`planOf()` for the week a session was planned in (`original_date`). Rep schemes per set:
  `repTargets()` ("3–5; 3×6–8", "10/8/6"). Sets in prep/warm-up blocks are warm-up sets; supersets rest after the pair.
  Recipe content needs no apply step: `syncRecipes()` (`content.js`) brings unedited recipes to the file's version on the
  next open of Recipes and leaves edited ones alone; only the program file waits for the coach's "Apply the update".
- **Progress tab:** `#progress` is **My journey** (phase roadmap; goals from `phases[].goals` in the program file, with
  status); weight, waist, photos, supplements and recovery moved to `#progress-details` ("Measurements" tab).
- **Detailed analytics are for whoever reads them** (branch `talya/athlete-interface-cleanup`, merged 2026-12-10 with
  fixes): sets per muscle (with the secondary-muscle factor), weekly volume, top-set/reps charts, the set history, average
  HR, running efficiency, interval consistency and HR recovery show when `showDetailedAnalytics()` (`ctx.js`) — the coach,
  or an athlete with no coach. An athlete with a coach keeps exercise progress, records, weekly distance, pace and the 3 km
  test. Progress tabs: My journey first, Measurements last. Checked both ways in `tests/coach.cjs`; the solo view in
  `tests/e2e-analytics.cjs`.
- **Data** goes through `js/data.js` only (`list/get/save/remove`, photos). Two backends: Supabase when
  `js/config.js` has a key, IndexedDB ("local mode") otherwise — the tests use local mode, so both must keep working.
- **Schema** changes: new migration file in `supabase/migrations/` (the app needs all of them — currently 0001–0010), idempotent, with RLS via `public.can_access()`.
  Regenerate `supabase/setup_all.sql` (all migrations concatenated, checked by `tests/content.mjs`) — that is the one file the user pastes into the SQL Editor. Test it on a local Postgres with the auth stub before handing it over.
- Every user-facing string goes in `js/i18n.js` in **both** `en` and `he`. Hebrew is RTL: logical CSS properties,
  and wrap numbers that mix with text in `<bdi dir="ltr">` (`ltr()` in `ui.js`).
- **Design (direction A, chosen 2026-12-10):** light, calm, visual — tokens at the top of `styles.css` (green accent `#1f6f5c`, one colour per workout kind: `--run`, `--strength`, `--recovery`), Heebo font, calories as a ring (`ring()` in `ui.js`), week strip and water glasses on Today. Use the tokens, never new hex values; no red for food.
- When adding a file the app loads, add it to `SHELL` in `sw.js`. Bump `CACHE` on **every** deploy that changes app files: the worker serves the shell from the cache, so a new `CACHE` is what makes phones fetch the new version (on the next open).
- **Stage gates (from 2026-12-11):** work goes one screen at a time on `review/stage-NN-*` branches from the frozen approved baseline (`9e4493e`, `talya/milestone-01-home-training` — never move it); Vercel Preview only, no production merge without the owner's approval. Stage 02 notes: `docs/stage-02-training-week.md`. `itemsByDate()` shows one item per workout and day (duplicates merged, never deleted); adherence never counts recovery days.
- **New day while open:** `checkNewDay()` in `app.js` redraws Today/Nutrition/Training/Coach when the local date changed (on visibilitychange/pageshow/focus and every minute); screens with typing in progress are left alone. Until 2026-12-11 there was none, so a glass added in the morning on a screen left open overnight was saved to the previous day.
- **Food values (Stage 07):** `js/food-log.js` — an unknown value is `null`, never 0; totals add what is known and flag `missing`. New `meal_logs.items` are `{v:2, basis, amount, per, values, provenance}`; the columns hold the known sums. Saved products are `saved_foods` (0008).
- **Recipes (Stage 08):** recipe photos are not shown (unverified) — a neutral placeholder. `customizeRecipe()` recalculates only from verified ingredient records in grams; anything else is pending. Save My Version = a new `recipes` row with `variant_of` (0009) and no `template_key`; the original is never written. Recipe editor only for `canEditProgram()`; no recipe from scratch.
- **Breakfast collection (2026-12-12, `review/breakfast-collection`):** 10 breakfasts from `talya/breakfast-collection`
  in household units (`js/household.js`: fractions, plurals, steps, estimate = Σ amount × grams/unit × per-100 g). Shown
  as **Estimated Nutrition** on the recipe screen only (cards stay minimal), never verified; tips in `storage`/`storage_he` (one per line); no grams in the UI or shopping list; supplied WebP photos (Everyday Yogurt held).
  USDA comparison and wording to approve: `docs/breakfast-collection-review.md`. Test: `tests/breakfast.cjs`.
- **Reset a workout (2026-12-12, `review/workout-reset`):** on the Training week, a started/done/skipped workout has
  "Reset workout" under its row (athlete and coach). `resetWorkout()` in `program.js`: deletes that session's `set_logs`
  and `wellness_logs`, unlinks a matched `activities` row (the activity stays), clears its timer keys in localStorage, then
  deletes the session (back to planned on its planned day) — or, if it was moved, keeps it on the new day as `planned`.
  Nothing else is touched. Test: `tests/workout-reset.cjs`.
- **One-tap sets (2026-12-12, owner's request):** in the strength workout, working sets come filled in —
  `suggestWeight()`/`suggestReps()` in `program.js`, used by `wOf`/`rOf` in `renderStrengthScreen`: set 1 = the same set
  last time (else the prescribed weight); each later set = the set before it; a pyramid ("increase") is not copied
  (last time's weight for that set, else empty); the first back-off set = top × 0.875 rounded to 2.5 kg (the approved
  "reduce 10–15%"); reps: exact target, else the previous set's reps with the same target, else last time, else the bottom
  of the range. Untouched, unticked later sets follow when an earlier one changes (`refill`); anything typed or logged wins.
  Warm-up sets are a tick only (weight/reps optional). No progression rule of our own (the coach's rules are pending).
- **Scan = label or dish (2026-12-12, `review/workout-reset`):** Nutrition → Scan reads the photo as a label first
  (`ai.readLabel`, printed values only, temperature 0); if the model says it is not a label, `ai.analyzeMeal` estimates
  the dish. `reviewMeal()` in `nutrition.js` lists each food with its grams (editable, removable; values kept per 100 g so
  grams rescale), labelled "AI estimate", and logs one `meal_logs` row (`source: 'photo'`, `ai_estimate: true`) only after
  the athlete ticks the confirmation. Counted foods (olives, eggs, slices): the AI also returns `count`/`unit`; the review
  shows a pieces field linked to grams (grams per piece = AI grams ÷ count) and the item keeps `pieces: {count, unit}`,
  which the meal list shows instead of grams (2026-12-13). The new Hebrew/English lines (`scanOrMeal`, `mealReview…`, the capture button
  "צילום") were written by Claude and approved by the owner on 2026-12-12. Tested in `tests/nutrition-today.cjs` against a fake Gemini only.
- **Android app + home-screen widget (2026-12-14, `review/android-widget`):** `android/` is a small Kotlin shell that
  shows the website in a WebView (so every web deploy reaches it with no new APK; on resume it asks the service worker
  for the newest version) and adds a home-screen widget (`TodayWidget`: today's workout, kcal/protein vs target, water).
  Home sends the widget exactly what it shows through `window.CoachTalyaWidget.update()` (`js/widget.js`
  `widgetSummary()`; not on the coach's view); a summary from another day is never shown as today's. The shell also
  adds the camera/gallery picker, GPS permission and `navigator.share`/download → Android share sheet
  (`NativeBridge.POLYFILL`). Shell updates: `tools/android-release.sh <versionCode>` builds, tests and writes
  `download/coach-talya.apk` + `download/latest.json` (sha256); installed apps offer it on start (`Updater`; Android
  always asks to confirm a sideloaded install). Signed with `android/app/sideload.keystore` (committed on purpose, see
  `app/build.gradle.kts`); `.vercelignore` keeps `android/` off the website. Tests: `android/` Robolectric
  (`./gradlew :app:testReleaseUnitTest`, needs Java 21 + Android SDK 35) and `tests/widget.cjs`. Never run on a real
  phone or emulator here (no KVM).
- **Quick widget (2026-12-14):** second widget on Android (`QuickWidget`) and iPhone (`QuickView`): +250 / +500 ml water,
  Meal, Scan. A tap opens the app at `#quick-water-250|quick-water-500|quick-meal|quick-scan`; `js/quick.js` replaces
  the hash first, then saves water through `data.save` (so it runs once — a reload or recreated screen never repeats
  it; Android also drops the intent's hash) or opens Nutrition's meal entry (`?add=1`, `&way=scan` goes straight to the
  camera after the meal is chosen; on Android the app opens its own camera first — `QuickPhoto` keeps the shrunk photo
  and the scan screen takes it once via `CoachTalyaNative.takePhoto()` / `takeNativePhoto()`). Nothing is logged in the background without the app (it needs the signed-in
  session). Labels come from the app's language via the summary (`quickMeal`, `quickScan`, `ml`). The new words
  (Meal/ארוחה, Scan/סריקה, "… ml of water added"/"נוספו … מ״ל מים") are Claude's wording, not yet approved.
- **iPhone app + widget (2026-12-14, `review/ios-app`):** `ios/` — SwiftUI + WKWebView on the same site (app-bound
  domain for the service worker; alert/confirm dialogs implemented — the reset confirm needs them), WidgetKit widget
  `TodayWidget` (systemMedium) reading the same summary from the App Group `group.app.coachtalya`, redrawn at midnight
  so yesterday's numbers are never shown as today's; links `coachtalya://today|training|nutrition`. Page side:
  `ios/App/bridge.js` (tested in `tests/widget.cjs`). No Mac here: `.github/workflows/ios.yml` runs XcodeGen
  (`ios/project.yml`), a simulator compile check on every `ios/**` change (result readable via
  `gh api …/commits/<sha>/check-runs` + `/annotations` — Actions logs are blocked), and, on the production branch once
  the secrets `APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` exist, archives with cloud signing
  (`-allowProvisioningUpdates` + API key) and uploads to TestFlight (build number 100 + run number). Compile check
  passed on 2026-12-14 (Xcode 16.4); signing/upload and the app on a real iPhone not yet run.
- **Meal Planning (Stage 09):** `js/shopping.js` (combine, reconcile, duplicate, copy text, PLAN AHEAD by program week). Lists are `shopping_lists` (0010); items have `list_id`. Regenerating asks first and never drops a tick, a manual item or an edited amount. Old items without a list are moved into "My shopping list", never deleted. Planning never logs food or water.
- **Fuel & Learn (Stage 10):** content in `data/fuel-learn.json` (approved Hebrew text verbatim, references with a reviewed date); `js/screens/fuel-learn.js`. `#guides` is the hub, `#fuel` picks today's workout type, `#learn` opens only `approved` topics, `#practical` links the old tools unchanged. No supplements in Fuel Strategy (checked in `tests/content.mjs`).
- **Weekly lines (Stage 11):** Nutrition Focus and Plan Ahead come from `js/inspiration.js` (`weeklyLine(context, week)`,
  `programWeek(program, date)`); Home's daily quote and Training completion lines keep their own cadence. Going live:
  `docs/stage-11-integration.md` (database first, then the app; rollback = promote the previous deployment).
- **Speed:** `data.list` caches reads for 60 s and drops a table's cache on `save`/`remove`; anything written outside `data.js` (the server, e.g. Garmin sync) must be followed by `data.invalidate()`. Lists of `activities`/`daily_metrics` skip the `raw` column (`LIST_COLUMNS`).
  Since 2026-12-12 (Supabase mode): **writes are instant** — `save`/`remove` put the row in the mirror and the outbox and
  send in the background (in order; a refused write stays marked failed in the top bar, nothing is thrown to the screen);
  **reads open from the phone** — a cache miss returns the mirror's rows (or `[]` for a query the server already answered
  empty, `coach-talya.known-queries`) and asks the server at the same time; a different answer fires `data.onStale(tables)`,
  and `app.js` redraws the screen only if nothing was tapped or typed since it was drawn (program tables reload the
  bundle). Server answers replace the mirror's rows for that query, so rows deleted elsewhere disappear. A table with
  writes waiting is read from the mirror. `tests/speed.cjs` (800 ms per request) checks all of it.
- **Offline (Supabase mode):** reads are copied to the IndexedDB `coach-talya-mirror`; writes without a connection (or while others wait) go to its `outbox` and are sent in order on `online`. Writes are upserts/deletes by client-made id, so a resend is harmless. A write the server refuses stays in the outbox marked `failed` and shows in the top-bar badge. Sign-out deletes the mirror.
- Verify with `node tests/content.mjs`, `node tests/unit.mjs`, `node tests/e2e.cjs`, `node tests/e2e-analytics.cjs` (sample data, test-only), `node tests/garmin.mjs` + `node tests/garmin-handler.mjs` (fake Garmin) + `node tests/fit.mjs` (FIT laps) + `node tests/offline.cjs` (Supabase mode against a fake REST server, connection cut) + `node tests/coach.cjs` (coach and athlete against the fake REST server) + `node tests/recipes-sync.cjs` + `node tests/day-change.cjs` + `node tests/training-week.cjs` (Stage 02 weekly schedule) + `node tests/strength-flow.cjs` (Stage 03 strength workout, `docs/stage-03-strength.md`) + `node tests/intervals-flow.cjs` (Stage 04 guided intervals, `docs/stage-04-intervals.md`) + `node tests/aerobic-flow.cjs` (Stage 05 guided aerobic run, `docs/stage-05-aerobic.md`) + `node tests/recovery-share.cjs` (Stage 06 recovery day, story image, reminder consent, `docs/stage-06-recovery-share.md`) + `node tests/nutrition-today.cjs` (Stage 07 Nutrition Today and food logging, `docs/stage-07-nutrition-today.md`) + `node tests/recipes-ui.cjs` (Stage 08 Recipes, `docs/stage-08-recipes.md`) + `node tests/meal-planning.cjs` (Stage 09 Meal Planning, `docs/stage-09-meal-planning.md`) + `node tests/fuel-learn.cjs` (Stage 10 Fuel & Learn, `docs/stage-10-fuel-learn.md`) + `node tests/breakfast.cjs` (breakfast collection) + `node tests/workout-reset.cjs` + `node tests/widget.cjs` (Android widget feed + share polyfill) + `node tests/integration.cjs` (Stage 11: screens share one source of truth in Supabase mode, coach sees the same) + `node tests/speed.cjs` (slow connection: instant taps, open from the phone, background refresh) (app left open overnight: Today redraws on the new day, water logs to the right date) (a library synced from the
  pre-PR #1 `recipes.json` upgraded to the current one: stars and the athlete's edits kept, ids unchanged), the SQL permission checks
  (`psql -f tests/sql/auth_stub.sql`, then `supabase/setup_all.sql`, then `tests/sql/coach_permissions.sql` and `tests/sql/nutrition_isolation.sql`, on a scratch
  database) and `node --check` on changed JS. Look at the screenshots in both languages
  before claiming a UI change works. Real Gemini was tested live on 2026-12-10 with public test images only
  (a food photo and a marble statue): meal analysis worked in English and Hebrew; body analysis first returned an estimate
  for the statue; since the photo check (`photo_problem` in `ai.js`, plus a fingerprint check for front = side before any call)
  the live model refuses it as `not_real_person`. Not yet tested on real photos of a person (false refusals unknown). Real Supabase is live (the user signed up; anon access verified blocked). The Garmin sync ran live on 2026-12-10: 9 activities and daily metrics (steps, resting HR, stress, Body Battery,
  intensity minutes) arrived; sleep/HRV are empty because the watch is not worn at night, so their mapping is unverified.
  The FIT download (laps, recovery HR, HR/pace series; migration 0006) has NOT run against real Garmin yet — say so.
