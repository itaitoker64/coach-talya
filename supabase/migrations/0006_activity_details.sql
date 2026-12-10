-- Coach Talya — Phase 4: per-run detail from the watch's FIT file. Run after 0001–0005. Safe to re-run.
--
-- laps (already there) and recovery_hr get filled from the FIT file; series keeps a heart-rate / pace
-- sample every ~10 s for the run chart. detail_status says whether the file has been read:
-- 'pending' (to fetch), 'done', 'failed' (detail_error says why — not retried), 'none' (not a run).

alter table public.activities add column if not exists series jsonb;
alter table public.activities add column if not exists detail_status text not null default 'none';
alter table public.activities add column if not exists detail_error text not null default '';
do $$ begin
  alter table public.activities add constraint activities_detail_status check (detail_status in ('pending', 'done', 'failed', 'none'));
exception when duplicate_object then null; end $$;

-- Runs synced before this migration: queue their files once.
update public.activities set detail_status = 'pending'
  where source = 'garmin' and detail_status = 'none' and sport like '%run%' and laps = '[]'::jsonb;

create index if not exists activities_detail_pending on public.activities (athlete_id, detail_status) where detail_status = 'pending';
