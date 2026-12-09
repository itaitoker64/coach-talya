# Coach Talya

Hybrid-performance training app: a 12-week coach-led program (strength, running, hybrid sessions, recovery) with
nutrition tracking and AI for meal photos and progress photos. English and Hebrew. Installable web app (PWA).

This is **Phase 1** of the product spec: athlete side, program structure, workout logging, basic progress.
Coach screens and Phases 2–4 are not built yet.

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
- **Progress** — adherence, weight with weekly average, waist, strength (estimated 1RM, sets of up to 12 reps),
  3 km time, progress photos with AI body-fat estimate (range, labelled as estimate) and a before/after view.
- **Profile** — profile, language, program start date, data export, sign out.

Program content is never hard-coded in screens: it lives in `data/program-hybrid-12wk.json` as a template that is
copied into the athlete's own tables, and is then editable in the app. Each item carries `approved`, `provisional` or
`missing`; content the coach has not supplied yet shows as "coming from the coach".

## Data and privacy

Each user signs in (email + password). Data lives in Supabase Postgres with row-level security: a user reads and writes
only their own rows; a coach linked to an athlete in `coach_athletes` can read and write that athlete's rows. Photos go to
a private storage bucket under the user's own folder. Photos are sent to Gemini only for the moment of analysis.

## Setup

### 1. Supabase (once)

1. Supabase → your project → **SQL Editor** → paste all of `supabase/migrations/0001_init.sql` → Run.
   It is safe to run again.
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
| `supabase/migrations/0001_init.sql` | Tables, row-level security, storage bucket |
| `api/ai.js` | Vercel function that holds the Gemini key |
| `sw.js` | Offline shell cache |

## Test

```bash
node tests/e2e.cjs
```

Runs the Phase 1 flow in a phone-sized Chromium, local mode, AI stubbed: onboarding, logging a strength workout,
warm-up sets, moving a workout, the run timer, the plan editor, previous performance, nutrition and meal photo, progress
and photos, Hebrew layout. Screenshots go to `tests/shots/` (or `$SHOTS`). Needs Playwright with Chromium.
