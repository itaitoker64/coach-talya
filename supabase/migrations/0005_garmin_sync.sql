-- Coach Talya — Phase 4: Garmin sync log and server privileges. Run after 0001–0004. Safe to re-run.
--
-- The sync runs on the server (api/garmin.js) with the service-role key. Every run is logged in
-- sync_runs: when, what came in, which endpoints failed, and the FIELD NAMES each Garmin endpoint
-- returned (no values), so the mapping can be checked without anyone reading the athlete's data.

create table if not exists public.sync_runs (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  provider text not null default 'garmin',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'ok' check (status in ('ok', 'partial', 'error')),
  counts jsonb not null default '{}'::jsonb,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists sync_runs_athlete on public.sync_runs (athlete_id, started_at desc);

alter table public.sync_runs enable row level security;
drop policy if exists owner_read on public.sync_runs;
create policy owner_read on public.sync_runs for select to authenticated using (public.can_access(athlete_id));
grant select on public.sync_runs to authenticated;
revoke all on public.sync_runs from anon;

-- The server (service role) writes integrations, secrets, activities, metrics, measurements and the log.
-- Newer Supabase projects grant it nothing on tables created in SQL.
grant usage on schema public to service_role;
do $$
declare t text;
begin
  foreach t in array array['integrations', 'integration_secrets', 'activities', 'daily_metrics', 'measurements', 'sync_runs'] loop
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
