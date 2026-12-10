# Garmin integration — findings and plan

Principle (from the coach, Dec 2026): **maximum useful information for the coach, minimum manual input for the athlete.**
The athlete should not type anything the Forerunner 970 already measures. The athlete enters only what a watch cannot:
perceived effort, pain, fatigue, subjective feedback.

Status (10 Dec 2026): **sync built, not yet run against a real Garmin account.** `api/garmin.js` +
`api/_lib/garmin.js` implement the Personal API path below, tested against a fake Garmin (`tests/garmin.mjs`,
`tests/garmin-handler.mjs`). Garmin does not document its response fields, so the first real sync is the real test:
each run logs the field names Garmin returned (no values) in `sync_runs.details`.

## How it works now

1. Itay creates a Personal API key in Garmin Connect (web: Settings → Personal API token, expiry up to one year) and
   pastes it in the app (Progress → Running → Watch data). The app sends it once to `POST /api/garmin {action:'connect'}`
   with his Supabase session; the server checks it with Garmin, stores it in `integration_secrets` (no RLS policy, no
   grants — only the service role can read it) and runs the first sync (last 30 days).
2. The key is exchanged for a 24 h bearer token (`POST personal.connectapi.garmin.com/personalapitoken-service/
   personal-api/personal-api-key/token`, header `Authorization: ApiKey <key>`, body = the raw JWT). The token is cached
   server-side and renewed when less than an hour is left.
3. Each sync pulls, from `https://personal.connectapi.garmin.com` with `Authorization: Bearer <token>`:
   activities (`/activitylist-service/activities/search/activities`, paged by 100), daily summaries
   (`/usersummary-service/v2/dailysummaries`), steps, sleep summaries, HRV, weight. Window: from the last sync − 2 days.
   Each endpoint fails independently; the run is `ok`, `partial` or `error` in `sync_runs`.
4. Every row: `source = 'garmin'`, `synced_at`, `sync_status`, `measured_at` where Garmin gives it, the whole Garmin
   object in `raw`. Activities are de-duplicated by Garmin's activity id; a re-sync refreshes values but keeps the
   athlete's match decision. Manual rows are never touched.
5. Triggers: when the app opens (if the last sync is over an hour old), the **Sync now** button (at most every 5 min),
   and a daily Vercel Cron at 03:17 UTC (`vercel.json`; the Hobby plan allows one cron a day).
6. The app links new activities to the planned workouts with the existing matcher (`js/wearables.js`).
7. **Disconnect** deletes the key from the server; synced history stays. A key that expired or was deleted shows
   "Garmin rejected the key" with the form to paste a new one.

Not yet: interval laps and recovery HR (they are in the original FIT file, not the activity summary — next step is
downloading `/download-service/files/activity/{id}` and parsing laps); body battery, stress detail, training readiness.

Vercel environment variables the sync needs: `SUPABASE_SERVICE_ROLE_KEY` (Supabase → API Keys → secret) and
`CRON_SECRET` (any long random string). Neither ever reaches the browser.

## Official options (researched 9 Dec 2026)

| Option | Who | What it gives | Catch |
|---|---|---|---|
| **Garmin Personal API** | Any Garmin Connect user, self-serve token at Garmin Connect → Settings → Personal API token | Your own activities (JSON summary + original `.FIT` file) and health data (daily summaries, sleep, HRV, stress, resting HR, steps) | Pull only, read only, one person's own account. No pushing workouts to the watch. New programme — limits and stability unproven. |
| **Garmin Connect Developer Program** (Health API / Activity API, Starter or Enterprise) | Businesses, after Garmin approves the application | Push/ping of activities and health data for many users via OAuth; Training API can send workouts to the watch | Needs approval, a public website and a privacy policy. New applications were paused in spring 2026 and reopened around October 2026. |
| Third parties (intervals.icu, Strava) | — | Activities only, via their own APIs | Another account in the chain; not Garmin's own data contract. Not recommended as the primary path. |

Sources:
- [Garmin Connect Developer Program overview](https://developer.garmin.com/gc-developer-program/overview)
- [Garmin Personal API](https://developer.garmin.com/gc-developer-program/personal/)
- [Health API](https://developer.garmin.com/gc-developer-program/health-api), [Enterprise Health API](https://developer.garmin.com/gc-developer-program/enterprise/health-api/), [Programme FAQ](https://developer.garmin.com/gc-developer-program/enterprise/program-faq/)
- the5krunner: [Garmin developer API access paused](https://the5krunner.com/2026/09/14/garmin-developer-api-access-paused/) (14 Sep 2026), [Garmin Personal API](https://the5krunner.com/2026/10/22/garmin-personal-api/) (22 Oct 2026)

Unofficial scraping libraries (logging in with the athlete's Garmin password) are **not** an option: against Garmin's
terms, and it would put a password on a server.

## Recommended path

1. **Now (one athlete): Personal API.** Itay creates a token in Garmin Connect. A Vercel cron function
   (`api/garmin-sync.js`, to be written) runs every 30–60 min, reads new activities and daily health data, and writes
   them with the Supabase **service-role key** — which lives only in Vercel environment variables, never in the browser.
   The Garmin token goes in `integration_secrets`, a table with row-level security and **no policies**, so no user —
   not even the athlete — can read it through the API; only the server can.
2. **When there are more athletes: apply to the Developer Program** (Health + Activity API, and Training API to send the
   program's workouts to the watch). Same tables; the sync swaps from polling to Garmin's push notifications.

## Data model (migration 0002)

Every row says where it came from, when it was measured, when it was synced, and the sync state.

| Table | Holds | Key columns |
|---|---|---|
| `integrations` | One row per athlete per provider | `provider`, `status` (not_connected / pending / connected / error / revoked), `last_sync_at`, `last_error`, `scopes` |
| `integration_secrets` | Tokens | server-only (no RLS policy) |
| `activities` | Each watch activity | `source`, `external_id` (unique per source), `start_time`, `local_date`, `sport`, `duration_sec`, `distance_m`, `avg_pace_sec_km`, `avg_hr`, `max_hr`, `recovery_hr`, `laps` (with intensity), `matched_session_id`, `match_status`, `match_score`, `synced_at`, `sync_status` |
| `daily_metrics` | One value per day per metric per source | `metric` (resting_hr, hrv, sleep_sec, steps, …), `value`, `measured_at`, `source`, `sync_status` |
| `measurements` | Weight, waist… | gained `measured_at`, `synced_at`, `sync_status`, `external_id` — manual and wearable rows stay separate |
| `wellness_logs` | What only the athlete knows | effort, fatigue, pain (+ where), notes, per session or per day |
| `weekly_reports` | Stored weekly coach reports | `week_start`, `data`, `generated_at` |

## Already working without Garmin (tested with stubbed files, not with a real watch)

- **Activity matching** (`js/wearables.js`): a synced or imported activity is matched to the planned workout by date
  (same day / ±1 day), sport, duration, and interval-lap count; one activity to one workout; below the threshold it is
  kept as "unplanned". The athlete can unlink a wrong match.
- **Interval analysis**: work laps from the watch become the interval table and chart (pace, HR, spread between
  fastest and slowest rep) and the HR drop 60 s after the last work rep.
- **Weekly coach report**: training, running km, strength sets and volume, recovery metrics, nutrition and water
  averages, pain reports, supplement adherence. Missing data shows "no data", never zero.
- **Interim import**: a `.tcx` file exported from Garmin Connect can be imported on the run screen or on Progress.
  `.FIT` files are not parsed yet.

## Open

- First real sync: check `sync_runs.details.shapes` against the mapping in `api/_lib/garmin.js`.
- Confirm the Personal API's rate limits and whether it covers recovery HR and HRV on the Forerunner 970.
- Decide whether to apply to the Developer Program (needs a public site and privacy policy).


## First live sync — 2026-12-10

Ran against Itay's real account (Forerunner 970). Result: `partial`.

- **Activities:** 9 stored, none unmapped. The list fields match the mapping (`activityId`, `startTimeGMT`, `startTimeLocal`,
  `distance`, `duration`, `movingDuration`, `averageSpeed`, `averageHR`, `maxHR`, `activityTrainingLoad`,
  `aerobicTrainingEffect`, `anaerobicTrainingEffect`, `activityType.typeKey`). Not in the list: cadence, VO2max, laps —
  those need the FIT file. `hrTimeInZone_1..5` is present and kept in `raw`.
- **Daily summaries:** returned as `{ data: [{ calendarDate, heartRate: { restingValue }, movement: { steps }, stress: { avgLevel },
  bodyBattery: {...}, intensityMinutes: { moderate, vigorous } }] }` — nested, not the flat Garmin Connect names. The
  first mapping read none of it (0 metrics). Fixed; the next sync backfills 30 days because no metric was stored.
- **Steps endpoint** (`/usersummary-service/stats/steps/daily/…`): HTTP 400. Dropped — steps come in the daily summaries.
- **Sleep:** an array of daily sleep objects (`sleepTimeSeconds`, `deepSleepSeconds`, …); the sampled element was empty,
  so the shape log now describes the fullest element and prints `null` instead of `object`.
- **HRV** (`/hrv-service/hrv/daily/{from}/{to}`): empty body. Fallback added, **unverified**: the per-night
  `/hrv-service/hrv/{date}` for the last 3 nights; its result is logged in `shapes` as `hrv@<date>`.
- **Weight:** no weigh-ins in Garmin (`dailyWeightSummaries: []`).
- **Second sync (after the fix):** daily metrics stored — body_battery 22 days, intensity_minutes 27, resting_hr 23,
  steps 22, stress_avg 27. Sleep and HRV still empty in every day, including the per-night HRV fallback: **the athlete
  does not wear the watch at night** (confirmed by him). Not a mapping bug; sleep comes from the weekly check-in.
  The sleep and HRV mapping is therefore still unverified against real values.

## Run detail from the FIT file (2026-12-10, not yet run against real Garmin)
After the summary sync, each new Garmin run is marked `detail_status = 'pending'`. `fetchDetails` (api/_lib/garmin.js)
downloads up to 6 per sync from `/download-service/files/activity/{id}` (a zip), and `api/_lib/fit.js` reads the FIT
lap (19), record (20) and session (18) messages. Stored on the activity: `laps` (intensity, duration, distance, pace,
HR, `hr_drop_60` after work laps), `recovery_hr` (HR drop in the 60 s after the last work lap, samples within ±5 s)
and `series` (`[offset_sec, hr, pace_sec_km]` about every 10 s). A file that cannot be read is `failed` with the
reason in `detail_error`; a 401 leaves it pending. Re-syncing never overwrites laps already read.
First live run (2026-12-10): the two runs failed with `http_406` — Garmin refuses `Accept: application/octet-stream`; now `*/*`, and 406 failures are retried. The other 7 are `none`, which should mean they are not runs (sport not yet checked).
Needs migration 0006. Check after the first real run:
`select external_id, detail_status, detail_error, jsonb_array_length(laps), recovery_hr from activities where source='garmin' order by start_time desc;`

- **After the Accept fix (2026-12-10):** both runs read (`done`, 9 and 4 laps, 329 and 121 HR samples). Both were
  recorded with auto-lap every 1 km (all laps `active`, no rest laps) and the recording stops at the end of the last
  lap, so `recovery_hr` and `hr_drop_60` are correctly null: there are no samples after a work lap. The run chart
  shows such laps as splits, not reps. Recovery HR needs a structured interval workout on the watch (rest laps) or
  recording kept running ~60 s after the last rep.
