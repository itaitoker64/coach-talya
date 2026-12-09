-- Coach Talya — database schema, Phase 1.
-- Run once in Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- Every row belongs to one athlete (athlete_id = the auth user). Row Level Security lets an
-- athlete read and write only their own rows; a coach linked in coach_athletes can read and
-- write the rows of their athletes. Nothing is readable without logging in.

-- ---------- people ----------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  role text not null default 'athlete' check (role in ('athlete', 'coach')),
  sex text check (sex in ('male', 'female')),
  birth_date date,
  height_cm numeric check (height_cm between 100 and 250),
  lang text not null default 'he' check (lang in ('he', 'en')),
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.coach_athletes (
  coach_id uuid not null references auth.users (id) on delete cascade,
  athlete_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (coach_id, athlete_id)
);

-- True when the logged-in user is the athlete, or a coach linked to the athlete.
create or replace function public.can_access(athlete uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and (
    auth.uid() = athlete
    or exists (select 1 from public.coach_athletes ca where ca.coach_id = auth.uid() and ca.athlete_id = athlete)
  );
$$;

-- New sign-ups get a profile row automatically.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- program content (planned) ----------
-- status on content rows: approved | provisional | missing — what the coach has signed off.

create table if not exists public.exercises (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  name_he text not null default '',
  equipment text not null default '',
  primary_muscles text[] not null default '{}',
  secondary_muscles text[] not null default '{}',
  movement_pattern text not null default '',
  plane text not null default '',
  objective text not null default '',
  media_url text not null default '',
  notes text not null default '',
  alternatives text[] not null default '{}',
  counts_for_volume boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.programs (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  start_date date not null,
  weeks int not null default 12 check (weeks between 1 and 104),
  active boolean not null default true,
  notes text not null default '',
  template_key text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.program_phases (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  program_id uuid not null references public.programs (id) on delete cascade,
  name text not null,
  name_he text not null default '',
  week_start int not null,
  week_end int not null,
  focus text[] not null default '{}',
  coach_notes text not null default '',
  status text not null default 'provisional' check (status in ('approved', 'provisional', 'missing')),
  sort int not null default 0,
  check (week_end >= week_start)
);

create table if not exists public.workout_templates (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  program_id uuid not null references public.programs (id) on delete cascade,
  key text not null default '',
  name text not null,
  name_he text not null default '',
  kind text not null check (kind in ('strength', 'hybrid', 'run_intervals', 'run_easy', 'recovery')),
  weekdays int[] not null default '{}',            -- 0 = Sunday … 6 = Saturday
  run_plan jsonb,                                  -- for runs: warm-up, intervals, cooldown (see app)
  coach_notes text not null default '',
  status text not null default 'provisional' check (status in ('approved', 'provisional', 'missing')),
  sort int not null default 0
);

create table if not exists public.workout_blocks (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  workout_id uuid not null references public.workout_templates (id) on delete cascade,
  kind text not null check (kind in ('prep', 'warmup', 'main', 'cooldown')),
  name text not null default '',
  sort int not null default 0
);

create table if not exists public.exercise_prescriptions (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  block_id uuid not null references public.workout_blocks (id) on delete cascade,
  exercise_id uuid not null references public.exercises (id) on delete restrict,
  sort int not null default 0,
  method text not null default 'straight'
    check (method in ('straight', 'superset', 'pyramid', 'top_backoff', 'explosive', 'time_interval', 'distance_interval', 'mobility')),
  superset_group text not null default '',
  sets int check (sets between 0 and 30),
  reps text not null default '',
  weight numeric,
  rir text not null default '',
  rpe text not null default '',
  rest_sec int,
  tempo text not null default '',
  duration_sec int,
  distance_m numeric,
  notes text not null default '',
  status text not null default 'missing' check (status in ('approved', 'provisional', 'missing'))
);

-- ---------- what actually happened ----------

-- One row per workout that was started, completed, skipped or moved. A planned workout with no
-- row is simply "planned". Moving keeps original_date, so the program structure is never lost.
create table if not exists public.workout_sessions (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  program_id uuid references public.programs (id) on delete set null,
  workout_id uuid references public.workout_templates (id) on delete set null,
  workout_name text not null default '',
  original_date date,
  scheduled_date date not null,
  status text not null default 'planned' check (status in ('planned', 'in_progress', 'completed', 'skipped')),
  started_at timestamptz,
  completed_at timestamptz,
  rpe numeric,
  notes text not null default '',
  run_log jsonb,                                   -- per-interval / summary data for runs
  overrides jsonb not null default '{}'::jsonb,     -- exercise swaps made during this session
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.set_logs (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null references public.workout_sessions (id) on delete cascade,
  prescription_id uuid references public.exercise_prescriptions (id) on delete set null,
  exercise_id uuid references public.exercises (id) on delete set null,
  exercise_name text not null default '',
  set_index int not null,
  is_warmup boolean not null default false,
  weight numeric check (weight >= 0),
  reps int check (reps >= 0),
  rir numeric check (rir between 0 and 10),
  done boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.nutrition_targets (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  effective_from date not null,
  calories numeric check (calories >= 0),
  protein numeric check (protein >= 0),
  carbs numeric check (carbs >= 0),
  fat numeric check (fat >= 0),
  water_ml numeric check (water_ml >= 0),
  status text not null default 'provisional' check (status in ('approved', 'provisional', 'missing')),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.meal_logs (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  slot text not null default 'snack' check (slot in ('breakfast', 'lunch', 'preworkout', 'dinner', 'snack')),
  name text not null default '',
  source text not null default 'manual' check (source in ('manual', 'photo', 'recipe')),
  items jsonb not null default '[]'::jsonb,
  calories numeric not null default 0,
  protein numeric not null default 0,
  carbs numeric not null default 0,
  fat numeric not null default 0,
  fiber numeric,
  photo_path text,
  ai_estimate boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.hydration_logs (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  ml numeric not null check (ml > 0 and ml <= 5000),
  created_at timestamptz not null default now()
);

create table if not exists public.measurements (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  kind text not null check (kind in ('weight', 'waist', 'body_fat', 'resting_hr', 'run_3k_sec')),
  value numeric not null,
  unit text not null default '',
  source text not null default 'manual' check (source in ('manual', 'ai_estimate', 'garmin', 'import')),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.progress_photos (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  front_path text not null,
  side_path text not null,
  weight numeric,
  analysis jsonb,                                  -- AI estimate: always an estimate, editable
  created_at timestamptz not null default now()
);

-- ---------- indexes ----------

create index if not exists exercises_athlete on public.exercises (athlete_id);
create index if not exists programs_athlete on public.programs (athlete_id);
create index if not exists phases_program on public.program_phases (program_id);
create index if not exists templates_program on public.workout_templates (program_id);
create index if not exists blocks_workout on public.workout_blocks (workout_id);
create index if not exists prescriptions_block on public.exercise_prescriptions (block_id);
create index if not exists sessions_athlete_date on public.workout_sessions (athlete_id, scheduled_date);
create index if not exists sessions_athlete_orig on public.workout_sessions (athlete_id, original_date);
create index if not exists set_logs_session on public.set_logs (session_id);
create index if not exists set_logs_athlete_ex on public.set_logs (athlete_id, exercise_id);
create index if not exists targets_athlete on public.nutrition_targets (athlete_id, effective_from);
create index if not exists meals_athlete_date on public.meal_logs (athlete_id, date);
create index if not exists water_athlete_date on public.hydration_logs (athlete_id, date);
create index if not exists measurements_athlete on public.measurements (athlete_id, kind, date);
create index if not exists photos_athlete on public.progress_photos (athlete_id, date);

-- ---------- row level security ----------

alter table public.profiles enable row level security;
alter table public.coach_athletes enable row level security;

drop policy if exists profiles_rw on public.profiles;
create policy profiles_rw on public.profiles for all to authenticated
  using (public.can_access(id)) with check (public.can_access(id));

-- Links are created by an admin (SQL editor) for now; users can only see their own links.
drop policy if exists coach_links_read on public.coach_athletes;
create policy coach_links_read on public.coach_athletes for select to authenticated
  using (coach_id = auth.uid() or athlete_id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array[
    'exercises', 'programs', 'program_phases', 'workout_templates', 'workout_blocks',
    'exercise_prescriptions', 'workout_sessions', 'set_logs', 'nutrition_targets',
    'meal_logs', 'hydration_logs', 'measurements', 'progress_photos'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_rw on public.%I', t);
    execute format(
      'create policy owner_rw on public.%I for all to authenticated using (public.can_access(athlete_id)) with check (public.can_access(athlete_id))',
      t);
  end loop;
end $$;

-- ---------- private photo storage ----------
-- Files live at photos/<athlete_id>/...; only that athlete (or their coach) can read or write them.

insert into storage.buckets (id, name, public)
values ('photos', 'photos', false)
on conflict (id) do nothing;

drop policy if exists photos_rw on storage.objects;
create policy photos_rw on storage.objects for all to authenticated
  using (bucket_id = 'photos' and public.can_access(((storage.foldername(name))[1])::uuid))
  with check (bucket_id = 'photos' and public.can_access(((storage.foldername(name))[1])::uuid));
