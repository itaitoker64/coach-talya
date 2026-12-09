-- Coach Talya — Phase 2: hybrid nutrition, supplements, and the data model for wearables (Garmin).
-- Run after 0001_init.sql, in Supabase → SQL Editor. Safe to re-run. Existing rows are untouched.
--
-- Same rule as 0001: every row belongs to one athlete; RLS lets the athlete (and a linked coach)
-- read and write it. One exception: integration_secrets has no policy at all, so the app can never
-- read a wearable token — only server code holding the service-role key can.

-- ---------- recipes & meal prep ----------

create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  template_key text not null default '',          -- key in data/recipes.json ('' = athlete's own recipe)
  content_version text not null default '',       -- version of data/recipes.json it was copied from
  edited boolean not null default false,          -- edited by the athlete: content updates leave it alone
  category text not null default 'lunch' check (category in ('breakfast', 'lunch', 'dinner', 'snack', 'performance_fuel')),
  name text not null,
  name_he text not null default '',
  description text not null default '',
  description_he text not null default '',
  status text not null default 'provisional' check (status in ('approved', 'provisional', 'missing')),
  nutrition_status text not null default 'pending' check (nutrition_status in ('verified', 'pending')),
  image text not null default '',
  servings numeric not null default 1 check (servings > 0),
  prep_min int,
  cook_min int,
  meal_prep boolean,
  fridge_days int,
  freezer_ok boolean,
  freezer_months int,
  storage text not null default '',
  storage_he text not null default '',
  freezing text not null default '',
  freezing_he text not null default '',
  ingredients jsonb not null default '[]'::jsonb,  -- [{ingredient, name, name_he, amount, unit, state, carb_portion, substitutes}]
  steps jsonb not null default '[]'::jsonb,
  steps_he jsonb not null default '[]'::jsonb,
  per_serving jsonb not null default '{}'::jsonb,  -- {calories, protein, carbs, fat, fiber}; null values = pending
  tags text[] not null default '{}',
  notes text not null default '',
  favorite boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.meal_prep_batches (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  recipe_id uuid references public.recipes (id) on delete set null,
  recipe_name text not null default '',
  servings numeric not null check (servings > 0),
  portions_left numeric not null check (portions_left >= 0),
  prepared_on date not null,
  storage text not null default 'fridge' check (storage in ('fridge', 'freezer')),
  use_by date,
  per_serving jsonb not null default '{}'::jsonb,  -- snapshot at preparation time
  nutrition_status text not null default 'pending' check (nutrition_status in ('verified', 'pending')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.shopping_list_items (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  ingredient_key text not null default '',
  name text not null,
  name_he text not null default '',
  amount numeric,
  unit text not null default '',
  state text not null default '',
  aisle text not null default 'other',
  checked boolean not null default false,          -- purchased
  manual boolean not null default false,
  sources jsonb not null default '[]'::jsonb,      -- [{recipe_id, name, servings}]
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.meal_logs add column if not exists recipe_id uuid references public.recipes (id) on delete set null;
alter table public.meal_logs add column if not exists batch_id uuid references public.meal_prep_batches (id) on delete set null;
alter table public.meal_logs add column if not exists servings numeric;
alter table public.meal_logs add column if not exists nutrition_pending boolean not null default false;

alter table public.hydration_logs add column if not exists electrolytes boolean not null default false;

-- ---------- supplements ----------

create table if not exists public.supplements (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  template_key text not null default '',
  name text not null,
  name_he text not null default '',
  purpose text not null default '',
  dose numeric,
  unit text not null default 'g',
  frequency text not null default 'daily',
  planned_start_date date,
  start_date date,                                 -- actual start: the marker on weight / performance graphs
  coach_confirmed_at timestamptz,
  medical_cleared_at timestamptz,
  active boolean not null default false,
  stopped_on date,
  instructions text not null default '',
  side_effect_notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Never active without both confirmations on record.
  constraint supplement_needs_confirmation check (not active or (coach_confirmed_at is not null and medical_cleared_at is not null and start_date is not null))
);

create table if not exists public.supplement_logs (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  supplement_id uuid not null references public.supplements (id) on delete cascade,
  date date not null,
  taken boolean not null default true,
  note text not null default '',
  created_at timestamptz not null default now(),
  unique (supplement_id, date)
);

-- ---------- wearables (prepared for Garmin; nothing syncs yet) ----------
-- Principle: the athlete does not type what the watch already measured. Every value carries its
-- source, when it was measured, and its sync status.

create table if not exists public.integrations (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  provider text not null check (provider in ('garmin', 'intervals_icu', 'strava', 'file')),
  status text not null default 'not_connected' check (status in ('not_connected', 'pending', 'connected', 'error', 'revoked')),
  external_user_id text not null default '',
  scopes text[] not null default '{}',
  last_sync_at timestamptz,
  last_error text not null default '',
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (athlete_id, provider)
);

-- Tokens / API keys. RLS on and NO policy: invisible to the app, readable only with the service role.
create table if not exists public.integration_secrets (
  integration_id uuid primary key references public.integrations (id) on delete cascade,
  athlete_id uuid not null references auth.users (id) on delete cascade,
  access_token text,
  refresh_token text,
  api_key text,
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.activities (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  source text not null check (source in ('garmin', 'intervals_icu', 'strava', 'file', 'manual')),
  external_id text not null default '',
  sport text not null default '',                  -- running, trail_running, strength_training, cycling, motorcycling, …
  name text not null default '',
  start_time timestamptz not null,
  local_date date not null,
  duration_sec numeric,
  moving_sec numeric,
  distance_m numeric,
  avg_hr numeric,
  max_hr numeric,
  avg_pace_sec_km numeric,
  avg_cadence numeric,
  elevation_gain_m numeric,
  calories numeric,
  training_load numeric,
  aerobic_te numeric,
  anaerobic_te numeric,
  vo2max numeric,
  recovery_hr numeric,                             -- heart-rate drop 60 s after the end, when available
  laps jsonb not null default '[]'::jsonb,         -- [{index, start_offset_sec, duration_sec, distance_m, avg_hr, max_hr, avg_pace_sec_km, intensity}]
  file_path text,                                  -- original FIT/TCX in storage, if kept
  raw jsonb,
  sync_status text not null default 'synced' check (sync_status in ('synced', 'pending', 'error', 'manual')),
  synced_at timestamptz,
  matched_session_id uuid references public.workout_sessions (id) on delete set null,
  match_status text not null default 'unmatched' check (match_status in ('unmatched', 'auto', 'confirmed', 'rejected', 'unplanned')),
  match_score numeric,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists activities_source_ext on public.activities (athlete_id, source, external_id) where external_id <> '';

create table if not exists public.daily_metrics (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  metric text not null check (metric in ('steps', 'sleep_sec', 'sleep_score', 'resting_hr', 'hrv_ms', 'hrv_status',
    'body_battery', 'stress_avg', 'training_readiness', 'recovery_time_h', 'vo2max', 'intensity_minutes')),
  value numeric,
  value_text text not null default '',
  source text not null default 'garmin' check (source in ('garmin', 'intervals_icu', 'strava', 'file', 'manual')),
  measured_at timestamptz,
  synced_at timestamptz,
  sync_status text not null default 'synced' check (sync_status in ('synced', 'pending', 'error', 'manual')),
  external_id text not null default '',
  raw jsonb,
  created_at timestamptz not null default now(),
  unique (athlete_id, date, metric, source)
);

-- What only the athlete can say: effort, fatigue, pain, how they feel.
create table if not exists public.wellness_logs (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  session_id uuid references public.workout_sessions (id) on delete cascade,
  fatigue int check (fatigue between 1 and 5),
  soreness int check (soreness between 1 and 5),
  pain int check (pain between 0 and 10),
  pain_area text not null default '',
  mood int check (mood between 1 and 5),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.weekly_reports (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  week_start date not null,
  generated_at timestamptz not null default now(),
  data jsonb not null default '{}'::jsonb,
  coach_notes text not null default '',
  status text not null default 'draft' check (status in ('draft', 'final')),
  created_at timestamptz not null default now(),
  unique (athlete_id, week_start)
);

-- Measurements get the same provenance fields as wearable data.
alter table public.measurements add column if not exists measured_at timestamptz;
alter table public.measurements add column if not exists synced_at timestamptz;
alter table public.measurements add column if not exists sync_status text not null default 'manual';
alter table public.measurements add column if not exists external_id text not null default '';
do $$ begin
  alter table public.measurements add constraint measurements_sync_status check (sync_status in ('synced', 'pending', 'error', 'manual'));
exception when duplicate_object then null; end $$;

-- ---------- indexes ----------

create index if not exists recipes_athlete on public.recipes (athlete_id, category);
create index if not exists batches_athlete on public.meal_prep_batches (athlete_id, prepared_on);
create index if not exists shopping_athlete on public.shopping_list_items (athlete_id);
create index if not exists supplements_athlete on public.supplements (athlete_id);
create index if not exists supplement_logs_athlete on public.supplement_logs (athlete_id, date);
create index if not exists activities_athlete_date on public.activities (athlete_id, local_date);
create index if not exists daily_metrics_athlete on public.daily_metrics (athlete_id, metric, date);
create index if not exists wellness_athlete on public.wellness_logs (athlete_id, date);

-- ---------- row level security ----------

do $$
declare t text;
begin
  foreach t in array array[
    'recipes', 'meal_prep_batches', 'shopping_list_items', 'supplements', 'supplement_logs',
    'integrations', 'activities', 'daily_metrics', 'wellness_logs', 'weekly_reports'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_rw on public.%I', t);
    execute format(
      'create policy owner_rw on public.%I for all to authenticated using (public.can_access(athlete_id)) with check (public.can_access(athlete_id))',
      t);
  end loop;
end $$;

alter table public.integration_secrets enable row level security;
-- Deliberately no policy on integration_secrets.
