# Stage 11 — Cross-screen integration and production readiness

Branch `review/stage-11-integration`, from Stage 10 (`9cbab4e`). Production is `c944d9a` and is an ancestor of this
branch, so going live is a fast-forward of `claude/dazzling-einstein-ecitqs` — **only after the owner's explicit approval**.

## What changed in this stage

- **One registry for the weekly lines** (`js/inspiration.js`): Nutrition Focus (3 approved lines) and Plan Ahead
  (6 approved lines) now come from one place, chosen by program week with `weeklyLine(context, week)`; the program
  week is `programWeek(program, date)` (1–12, null outside the program). `food-log.js` and `shopping.js` read from it;
  their exports are unchanged. Home's daily quote and the Training completion lines keep their own cadence and were not
  touched (Home is approved as is).
- **`tests/integration.cjs`** — the app in Supabase mode (as on the live site) against a stand-in REST server:
  water added on Home shows on Nutrition and the other way round; both screens show the same targets; a meal logged on
  Nutrition is counted on Home; a saved product (0008), a recipe version (0009) and a shopping list with its items and a
  tick (0010) are on the server with the athlete's id; planning logs no food or water; everything is back after a
  reload; Home and Fuel Strategy agree on the program week; the coach sees the athlete's list, water and meals;
  reading Fuel & Learn writes nothing.
- **`tests/sql/nutrition_isolation.sql`** — 32 database checks for the Stage 07–09 tables: the athlete and the linked
  coach read and write; a stranger sees 0 rows and cannot write as the athlete; logged out, everything is refused;
  deleting a list removes its items. A stranger can hang an item of their own on a list id they know; it stays theirs,
  the athlete never sees it, and it goes when the list is deleted (no data crosses).

## Going live — in this order

1. **Database first** (owner, Supabase → SQL Editor). Run the three lines below. They apply all migrations 0001–0010
   from this exact commit's file; every migration is idempotent and only adds (no drop, truncate or delete). Expect
   `tables = 33`. Old shopping items are kept; the app moves them into "My shopping list" the first time Lists opens.
   ```sql
   create extension if not exists http with schema extensions;
   do $$ begin execute (select content from extensions.http_get('https://raw.githubusercontent.com/itaitoker64/coach-talya/<SHA>/supabase/setup_all.sql')); end $$;
   select count(*) as tables from pg_tables where schemaname = 'public';
   ```
   Tested here on a copy of the production schema with an old shopping item: exit 0, 33 tables, the item kept.
2. **App** — fast-forward `claude/dazzling-einstein-ecitqs` to the approved Stage 11 commit; Vercel deploys it. The new
   service-worker cache (`v31`) makes phones fetch the new version on the next open (close and reopen twice).
3. **Program content** — the program file moved from `2026-12-10.2` to `2026-12-11.2` (approved preparation, cooldown
   and mobility content from the frozen baseline). Talya sees "Program update" on Training; applying it adds and fills
   only, deletes nothing and keeps everything logged.

If the app goes live before step 1, saving a product, a recipe version or a shopping list fails on the server (those
writes stay in the outbox, marked failed); nothing else is affected.

## Rollback

- **App:** in Vercel, promote the previous production deployment (`c944d9a`) back. No data is lost: the old app ignores
  the new tables and columns.
- **Database:** nothing to undo. 0008–0010 only add a table, columns and policies; the old app runs on them as before.
  Do not drop them — they hold the athlete's saved products, recipe versions and lists.

## Checked

- Secrets: no keys in the repository (scan for Supabase secret keys, Google/GitHub/OpenAI keys, JWTs and private keys;
  no `.env` tracked). The page carries only the public Supabase key; Gemini, the service-role key and the cron secret
  are read only in `api/` from Vercel's environment.
- Against production: 60 files changed, none deleted; no existing migration edited; the API is unchanged.

## Not covered

- Nobody has used Stages 06–11 with a real account on a phone; the coach side was tested only against the stand-in.
- The live database has not had 0008–0010 applied yet (step 1).
- Open draft PRs #2–#5: `talya/clear-set-instructions` (1 commit) and `talya/home-approved-layout` (3 commits) are
  older than the approved baseline and not in it; the other talya branches are fully contained. Not merged — the owner
  decides whether to close them.
