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
- **Data** goes through `js/data.js` only (`list/get/save/remove`, photos). Two backends: Supabase when
  `js/config.js` has a key, IndexedDB ("local mode") otherwise — the tests use local mode, so both must keep working.
- **Schema** changes: new migration file in `supabase/migrations/` (the app needs all of them — currently 0001–0006), idempotent, with RLS via `public.can_access()`.
  Regenerate `supabase/setup_all.sql` (all migrations concatenated, checked by `tests/content.mjs`) — that is the one file the user pastes into the SQL Editor. Test it on a local Postgres with the auth stub before handing it over.
- Every user-facing string goes in `js/i18n.js` in **both** `en` and `he`. Hebrew is RTL: logical CSS properties,
  and wrap numbers that mix with text in `<bdi dir="ltr">` (`ltr()` in `ui.js`).
- **Design (direction A, chosen 2026-12-10):** light, calm, visual — tokens at the top of `styles.css` (green accent `#1f6f5c`, one colour per workout kind: `--run`, `--strength`, `--recovery`), Heebo font, calories as a ring (`ring()` in `ui.js`), week strip and water glasses on Today. Use the tokens, never new hex values; no red for food.
- When adding a file the app loads, add it to `SHELL` in `sw.js`. Bump `CACHE` on **every** deploy that changes app files: the worker serves the shell from the cache, so a new `CACHE` is what makes phones fetch the new version (on the next open).
- **Speed:** `data.list` caches reads for 60 s and drops a table's cache on `save`/`remove`; anything written outside `data.js` (the server, e.g. Garmin sync) must be followed by `data.invalidate()`. Lists of `activities`/`daily_metrics` skip the `raw` column (`LIST_COLUMNS`).
- **Offline (Supabase mode):** reads are copied to the IndexedDB `coach-talya-mirror`; writes without a connection (or while others wait) go to its `outbox` and are sent in order on `online`. Writes are upserts/deletes by client-made id, so a resend is harmless. A write the server refuses stays in the outbox marked `failed` and shows in the top-bar badge. Sign-out deletes the mirror.
- Verify with `node tests/content.mjs`, `node tests/unit.mjs`, `node tests/e2e.cjs`, `node tests/e2e-analytics.cjs` (sample data, test-only), `node tests/garmin.mjs` + `node tests/garmin-handler.mjs` (fake Garmin) + `node tests/fit.mjs` (FIT laps) + `node tests/offline.cjs` (Supabase mode against a fake REST server, connection cut) + `node tests/coach.cjs` (coach and athlete against the fake REST server) and `node --check` on changed JS. Look at the screenshots in both languages
  before claiming a UI change works. Real Gemini was tested live on 2026-12-10 with public test images only
  (a food photo and a marble statue): meal analysis worked in English and Hebrew; body analysis first returned an estimate
  for the statue; since the photo check (`photo_problem` in `ai.js`, plus a fingerprint check for front = side before any call)
  the live model refuses it as `not_real_person`. Not yet tested on real photos of a person (false refusals unknown). Real Supabase is live (the user signed up; anon access verified blocked). The Garmin sync ran live on 2026-12-10: 9 activities and daily metrics (steps, resting HR, stress, Body Battery,
  intensity minutes) arrived; sleep/HRV are empty because the watch is not worn at night, so their mapping is unverified.
  The FIT download (laps, recovery HR, HR/pace series; migration 0006) has NOT run against real Garmin yet — say so.
