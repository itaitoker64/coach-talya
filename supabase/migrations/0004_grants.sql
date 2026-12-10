-- Coach Talya — table privileges for the Data API. Run after 0001–0003. Safe to re-run.
--
-- Newer Supabase projects no longer grant the API roles access to tables created in SQL, so
-- logged-in users got "permission denied" before Row Level Security was even consulted.
-- Logged-in users (authenticated) get the table privileges; RLS (public.can_access) still decides
-- which rows. Logged-out visitors (anon) get nothing. integration_secrets stays closed to both.

grant usage on schema public to authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'coach_athletes',
    'exercises', 'programs', 'program_phases', 'workout_templates', 'workout_blocks',
    'exercise_prescriptions', 'workout_sessions', 'set_logs', 'nutrition_targets',
    'meal_logs', 'hydration_logs', 'measurements', 'progress_photos',
    'recipes', 'meal_prep_batches', 'shopping_list_items', 'supplements', 'supplement_logs',
    'integrations', 'activities', 'daily_metrics', 'wellness_logs', 'weekly_reports',
    'assessments', 'challenges', 'habit_logs', 'weekly_checkins'
  ] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- coach_athletes links are created by an admin; the app only reads them.
revoke insert, update, delete on public.coach_athletes from authenticated;

revoke all on public.integration_secrets from anon, authenticated;

revoke all on function public.can_access(uuid) from public, anon;
grant execute on function public.can_access(uuid) to authenticated;
