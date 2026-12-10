-- Coach-only program editing (migration 0007) on a local Postgres — NOT for the live database.
-- Fresh database:  psql -d <db> -f tests/sql/auth_stub.sql && psql -d <db> -f supabase/setup_all.sql
--                  && psql -d <db> -f tests/sql/coach_permissions.sql
-- Acts as an athlete with a coach (A), the coach (C), an athlete with no coach (S), a stranger (X) and nobody
-- signed in, the way the API does (role authenticated + request.jwt.claim.sub), and writes with upserts like the app.
-- Ends with the number of failed checks (0 = pass).
\set ON_ERROR_STOP 1
\o /dev/null
create temp table results (n serial, label text, got text, expected text);
create or replace function pg_temp.as_user(u uuid, stmt text) returns text language plpgsql as $$
declare n int;
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true);
  execute 'set local role authenticated';
  begin
    execute stmt;
    get diagnostics n = row_count;
    execute 'reset role';
    return 'ok ' || n;
  exception when others then
    execute 'reset role';
    return 'error';
  end;
end $$;
create or replace function pg_temp.chk(label text, got text, expected text) returns void language sql as $$
  insert into results (label, got, expected) values (label, got, expected) $$;

-- people: A athlete with coach C, S solo athlete, X stranger
insert into auth.users (id, email) values
 ('aaaaaaaa-0000-0000-0000-00000000000a', 'a@x'), ('cccccccc-0000-0000-0000-00000000000c', 'c@x'),
 ('55555555-0000-0000-0000-000000000005', 's@x'), ('99999999-0000-0000-0000-000000000009', 'x@x');
insert into coach_athletes values ('cccccccc-0000-0000-0000-00000000000c', 'aaaaaaaa-0000-0000-0000-00000000000a');
insert into programs (id, athlete_id, name, start_date) values
 ('10000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-00000000000a', 'A prog', '2026-12-06'),
 ('10000000-0000-0000-0000-000000000005', '55555555-0000-0000-0000-000000000005', 'S prog', '2026-12-06');
insert into exercises (id, athlete_id, name) values ('e0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-00000000000a', 'Bench');
insert into workout_templates (id, athlete_id, program_id, key, name, kind) values
 ('20000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a', 'upper', 'Upper', 'strength');
insert into workout_blocks (id, athlete_id, workout_id, kind) values
 ('30000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', 'main');
insert into exercise_prescriptions (id, athlete_id, block_id, exercise_id) values
 ('40000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-00000000000a');
insert into challenges (id, athlete_id, name, start_date, coach_feedback) values
 ('50000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-00000000000a', 'Pull-ups', '2026-12-06', '');
insert into weekly_checkins (id, athlete_id, week_start, answers) values
 ('60000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-00000000000a', '2026-12-06', '{"energy": 3}');

\set A '''aaaaaaaa-0000-0000-0000-00000000000a'''
\set C '''cccccccc-0000-0000-0000-00000000000c'''
\set S '''55555555-0000-0000-0000-000000000005'''
\set X '''99999999-0000-0000-0000-000000000009'''

-- program tables: athlete with a coach reads, cannot write (upsert = what the app sends)
select pg_temp.chk('A reads own program', pg_temp.as_user(:A, 'select * from programs'), 'ok 1');
select pg_temp.chk('A upserts own program (start date)', pg_temp.as_user(:A, $q$insert into programs (id, athlete_id, name, start_date) values ('10000000-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-00000000000a','A prog','2026-12-13') on conflict (id) do update set start_date = excluded.start_date$q$), 'error');
select pg_temp.chk('A plain update own program', pg_temp.as_user(:A, $q$update programs set start_date = '2026-12-13'$q$), 'ok 0');
select pg_temp.chk('A upserts prescription', pg_temp.as_user(:A, $q$insert into exercise_prescriptions (id, athlete_id, block_id, exercise_id, sets) values ('40000000-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-00000000000a','30000000-0000-0000-0000-00000000000a','e0000000-0000-0000-0000-00000000000a', 9) on conflict (id) do update set sets = excluded.sets$q$), 'error');
select pg_temp.chk('A adds exercise', pg_temp.as_user(:A, $q$insert into exercises (athlete_id, name) values ('aaaaaaaa-0000-0000-0000-00000000000a','Mine')$q$), 'error');
select pg_temp.chk('A deletes own exercise', pg_temp.as_user(:A, 'delete from exercises'), 'ok 0');
select pg_temp.chk('A deletes own program', pg_temp.as_user(:A, 'delete from programs'), 'ok 0');
-- the coach writes the athlete's program
select pg_temp.chk('C reads A program', pg_temp.as_user(:C, 'select * from programs'), 'ok 1');
select pg_temp.chk('C upserts A prescription', pg_temp.as_user(:C, $q$insert into exercise_prescriptions (id, athlete_id, block_id, exercise_id, sets) values ('40000000-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-00000000000a','30000000-0000-0000-0000-00000000000a','e0000000-0000-0000-0000-00000000000a', 4) on conflict (id) do update set sets = excluded.sets$q$), 'ok 1');
select pg_temp.chk('C upserts A program start', pg_temp.as_user(:C, $q$insert into programs (id, athlete_id, name, start_date) values ('10000000-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-00000000000a','A prog','2026-12-13') on conflict (id) do update set start_date = excluded.start_date$q$), 'ok 1');
select pg_temp.chk('C adds A exercise', pg_temp.as_user(:C, $q$insert into exercises (id, athlete_id, name) values ('e0000000-0000-0000-0000-0000000000c1','aaaaaaaa-0000-0000-0000-00000000000a','Coach added')$q$), 'ok 1');
select pg_temp.chk('C deletes that exercise', pg_temp.as_user(:C, $q$delete from exercises where id = 'e0000000-0000-0000-0000-0000000000c1'$q$), 'ok 1');
select pg_temp.chk('C cannot write S program', pg_temp.as_user(:C, $q$insert into programs (id, athlete_id, name, start_date) values ('10000000-0000-0000-0000-000000000005','55555555-0000-0000-0000-000000000005','S prog','2026-12-20') on conflict (id) do update set start_date = excluded.start_date$q$), 'error');
-- an athlete with no coach edits as before
select pg_temp.chk('S upserts own program', pg_temp.as_user(:S, $q$insert into programs (id, athlete_id, name, start_date) values ('10000000-0000-0000-0000-000000000005','55555555-0000-0000-0000-000000000005','S prog','2026-12-20') on conflict (id) do update set start_date = excluded.start_date$q$), 'ok 1');
select pg_temp.chk('S adds exercise', pg_temp.as_user(:S, $q$insert into exercises (athlete_id, name) values ('55555555-0000-0000-0000-000000000005','Solo')$q$), 'ok 1');
-- strangers see and write nothing
select pg_temp.chk('X reads programs', pg_temp.as_user(:X, 'select * from programs'), 'ok 0');
select pg_temp.chk('X writes A program', pg_temp.as_user(:X, $q$insert into programs (id, athlete_id, name, start_date) values ('10000000-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-00000000000a','A prog','2027-01-01') on conflict (id) do update set start_date = excluded.start_date$q$), 'error');
select pg_temp.chk('logged out reads programs', pg_temp.as_user(null, 'select * from programs'), 'ok 0');

-- challenges: the athlete closes, the coach sets
select pg_temp.chk('A marks challenge completed (and tries a new name + feedback)', pg_temp.as_user(:A, $q$insert into challenges (id, athlete_id, name, start_date, status, completed_on, coach_feedback) values ('50000000-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-00000000000a','Renamed','2026-12-06','completed','2026-12-10','self-praise') on conflict (id) do update set name = excluded.name, status = excluded.status, completed_on = excluded.completed_on, coach_feedback = excluded.coach_feedback$q$), 'ok 1');
select pg_temp.chk('  stored: status/name/feedback', (select status || '/' || name || '/' || coalesce(nullif(coach_feedback, ''), '(none)') from challenges where id = '50000000-0000-0000-0000-00000000000a'), 'completed/Pull-ups/(none)');
select pg_temp.chk('A creates a challenge', pg_temp.as_user(:A, $q$insert into challenges (athlete_id, name, start_date) values ('aaaaaaaa-0000-0000-0000-00000000000a','Own','2026-12-06')$q$), 'error');
select pg_temp.chk('A deletes a challenge', pg_temp.as_user(:A, 'delete from challenges'), 'ok 0');
select pg_temp.chk('C writes feedback + new target', pg_temp.as_user(:C, $q$insert into challenges (id, athlete_id, name, start_date, coach_feedback, target_value) values ('50000000-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-00000000000a','Pull-ups','2026-12-06','Great work',30) on conflict (id) do update set coach_feedback = excluded.coach_feedback, target_value = excluded.target_value$q$), 'ok 1');
select pg_temp.chk('  stored: feedback/target', (select coach_feedback || '/' || target_value from challenges where id = '50000000-0000-0000-0000-00000000000a'), 'Great work/30');
select pg_temp.chk('C creates a challenge for A', pg_temp.as_user(:C, $q$insert into challenges (id, athlete_id, name, start_date) values ('50000000-0000-0000-0000-0000000000c1','aaaaaaaa-0000-0000-0000-00000000000a','From coach','2026-12-06')$q$), 'ok 1');
select pg_temp.chk('A still sees both challenges', pg_temp.as_user(:A, 'select * from challenges'), 'ok 2');
select pg_temp.chk('C deletes it', pg_temp.as_user(:C, $q$delete from challenges where id = '50000000-0000-0000-0000-0000000000c1'$q$), 'ok 1');
select pg_temp.chk('S creates own challenge', pg_temp.as_user(:S, $q$insert into challenges (athlete_id, name, start_date) values ('55555555-0000-0000-0000-000000000005','Solo','2026-12-06')$q$), 'ok 1');
select pg_temp.chk('X writes A challenge', pg_temp.as_user(:X, $q$insert into challenges (id, athlete_id, name, start_date, status) values ('50000000-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-00000000000a','x','2026-12-06','stopped') on conflict (id) do update set status = excluded.status$q$), 'error');

-- check-ins: each side keeps the other's fields
select pg_temp.chk('C writes feedback with stale answers', pg_temp.as_user(:C, $q$insert into weekly_checkins (id, athlete_id, week_start, answers, coach_feedback, coach_reviewed_at) values ('60000000-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-00000000000a','2026-12-06','{}','Rest more','2026-12-10T10:00:00Z') on conflict (id) do update set answers = excluded.answers, coach_feedback = excluded.coach_feedback, coach_reviewed_at = excluded.coach_reviewed_at$q$), 'ok 1');
select pg_temp.chk('  stored answers kept', (select answers->>'energy' from weekly_checkins), '3');
select pg_temp.chk('A re-submits with stale feedback', pg_temp.as_user(:A, $q$insert into weekly_checkins (id, athlete_id, week_start, answers, coach_feedback, coach_reviewed_at) values ('60000000-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-00000000000a','2026-12-06','{"energy": 4}','',null) on conflict (id) do update set answers = excluded.answers, coach_feedback = excluded.coach_feedback, coach_reviewed_at = excluded.coach_reviewed_at$q$), 'ok 1');
select pg_temp.chk('  stored: answers/feedback/reviewed', (select (answers->>'energy') || '/' || coach_feedback || '/' || (coach_reviewed_at is not null) from weekly_checkins), '4/Rest more/true');

-- what the athlete logs is untouched
select pg_temp.chk('A logs a session', pg_temp.as_user(:A, $q$insert into workout_sessions (id, athlete_id, scheduled_date, status) values ('70000000-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-00000000000a','2026-12-10','completed') on conflict (id) do update set status = excluded.status$q$), 'ok 1');
select pg_temp.chk('A logs a set', pg_temp.as_user(:A, $q$insert into set_logs (athlete_id, session_id, prescription_id, exercise_id, set_index, weight, reps, done) values ('aaaaaaaa-0000-0000-0000-00000000000a','70000000-0000-0000-0000-00000000000a','40000000-0000-0000-0000-00000000000a','e0000000-0000-0000-0000-00000000000a',0,80,5,true)$q$), 'ok 1');
select pg_temp.chk('A logs a habit', pg_temp.as_user(:A, $q$insert into habit_logs (athlete_id, challenge_id, date) values ('aaaaaaaa-0000-0000-0000-00000000000a','50000000-0000-0000-0000-00000000000a','2026-12-10')$q$), 'ok 1');
select pg_temp.chk('A logs wellness', pg_temp.as_user(:A, $q$insert into wellness_logs (athlete_id, date, fatigue) values ('aaaaaaaa-0000-0000-0000-00000000000a','2026-12-10',3)$q$), 'ok 1');
with u as (update challenges set name = 'Pull-ups (fixed)' where id = '50000000-0000-0000-0000-00000000000a' returning 1)
select pg_temp.chk('server/editor (no user) can still fix a challenge', (select 'ok ' || count(*) from u), 'ok 1');
\o

select n, case when got = expected then 'PASS' else 'FAIL' end as r, label, got, expected from results order by n;
select count(*) filter (where got <> expected) as fails, count(*) as checks from results;
