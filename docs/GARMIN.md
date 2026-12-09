# Garmin integration — findings and plan

Principle (from the coach, Dec 2026): **maximum useful information for the coach, minimum manual input for the athlete.**
The athlete should not type anything the Forerunner 970 already measures. The athlete enters only what a watch cannot:
perceived effort, pain, fatigue, subjective feedback.

Status: **not connected.** Phase 2 prepared the database and the analytics; the sync itself is Phase 4.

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

- Itay to create a Personal API token once we build the sync (not before — it would sit unused).
- Confirm the Personal API's rate limits and whether it covers recovery HR and HRV on the Forerunner 970.
- Decide whether to apply to the Developer Program (needs a public site and privacy policy).
