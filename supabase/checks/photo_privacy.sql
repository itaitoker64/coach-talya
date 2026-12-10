-- Coach Talya — are the photos private? Paste into Supabase → SQL Editor → Run (as the default postgres role).
-- Reads only; changes nothing: the settings below are local to this one run and vanish when it ends.
--
-- It counts the files in the private `photos` bucket as three signed-in users: the athlete and the coach from
-- coach_athletes, and a made-up stranger. Expected: bucket_private = true; athlete_sees = coach_sees = the athlete's
-- files; stranger_sees = 0; stranger_sees_rows = 0; storage_rules = only "photos_rw ALL authenticated".
-- If photo_files is 0 the check proves nothing about files: log one meal photo first.
-- Tested on a local Postgres with the Supabase stubs, including a deliberately leaky rule (it reported the leak).
-- Live result 2026-12-10: true | 1 | 1 | 1 | 0 | 0 | photos_rw ALL authenticated.
select set_config('ct.athlete', (select athlete_id::text from public.coach_athletes limit 1), true),
       set_config('ct.coach', (select coach_id::text from public.coach_athletes limit 1), true),
       set_config('ct.stranger', gen_random_uuid()::text, true),
       set_config('ct.public', coalesce((select public::text from storage.buckets where id = 'photos'), 'no bucket'), true),
       set_config('ct.files', (select count(*)::text from storage.objects where bucket_id = 'photos'), true),
       set_config('ct.rules', coalesce((select string_agg(policyname || ' ' || cmd || ' ' || array_to_string(roles, ','), '; ') from pg_policies where schemaname = 'storage' and tablename = 'objects'), 'none'), true);
set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('ct.stranger'), true), set_config('request.jwt.claims', json_build_object('sub', current_setting('ct.stranger'), 'role', 'authenticated')::text, true);
select set_config('ct.s_files', (select count(*)::text from storage.objects where bucket_id = 'photos'), true),
       set_config('ct.s_rows', ((select count(*) from public.profiles) + (select count(*) from public.coach_athletes) + (select count(*) from public.meal_logs) + (select count(*) from public.measurements) + (select count(*) from public.workout_sessions) + (select count(*) from public.activities) + (select count(*) from public.progress_photos))::text, true);
select set_config('request.jwt.claim.sub', current_setting('ct.athlete'), true), set_config('request.jwt.claims', json_build_object('sub', current_setting('ct.athlete'), 'role', 'authenticated')::text, true);
select set_config('ct.a_files', (select count(*)::text from storage.objects where bucket_id = 'photos'), true);
select set_config('request.jwt.claim.sub', current_setting('ct.coach'), true), set_config('request.jwt.claims', json_build_object('sub', current_setting('ct.coach'), 'role', 'authenticated')::text, true);
select set_config('ct.c_files', (select count(*)::text from storage.objects where bucket_id = 'photos'), true);
select current_setting('ct.public') = 'false' as bucket_private,
       current_setting('ct.files')::int as photo_files,
       current_setting('ct.a_files')::int as athlete_sees,
       current_setting('ct.c_files')::int as coach_sees,
       current_setting('ct.s_files')::int as stranger_sees,
       current_setting('ct.s_rows')::int as stranger_sees_rows,
       current_setting('ct.rules') as storage_rules;
