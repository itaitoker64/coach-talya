-- Coach Talya — Phase 3: performance analytics — mobility assessments, challenges & habits, weekly check-ins.
-- Run after 0001 and 0002, in Supabase → SQL Editor. Safe to re-run. Existing rows are untouched.
--
-- Same rule as before: every row belongs to one athlete; RLS lets the athlete (and a linked coach)
-- read and write it. Graphs are computed from existing tables (set_logs, workout_sessions,
-- activities, measurements, daily_metrics) — no analytics data is stored twice.

-- ---------- assessments (mobility & movement control) ----------
-- Test definitions and protocols come from data/assessments.json. Each result keeps the unit it was
-- measured in, so results are only compared when the unit matches.

create table if not exists public.assessments (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  test_key text not null,
  name text not null default '',
  unit text not null default '' check (unit in ('', 'deg', 'cm', 'score')),
  left_value numeric,
  right_value numeric,
  value numeric,                                   -- tests without sides
  pain boolean not null default false,
  measured_by text not null default 'athlete' check (measured_by in ('athlete', 'coach')),
  source text not null default 'manual',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- challenges & habits ----------
-- A challenge is a personal goal with dates and completion criteria. kind = 'habit' (days per week)
-- or 'measure' (a value moving toward a target). auto_source lets a challenge count data the app
-- already has (completed workouts, prepared meals) instead of asking the athlete to tick it.

create table if not exists public.challenges (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  template_key text not null default '',
  name text not null,
  name_he text not null default '',
  goal text not null default '',
  kind text not null default 'habit' check (kind in ('habit', 'measure')),
  auto_source text not null default 'manual' check (auto_source in ('manual', 'workouts', 'meal_prep', 'runs')),
  days_per_week int check (days_per_week between 1 and 7),
  target_value numeric,
  baseline_value numeric,
  unit text not null default '',
  completion_criteria text not null default '',
  start_date date not null,
  end_date date,
  status text not null default 'active' check (status in ('active', 'completed', 'stopped')),
  completed_on date,
  coach_feedback text not null default '',
  coach_feedback_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint challenge_dates check (end_date is null or end_date >= start_date)
);

create table if not exists public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  date date not null,
  done boolean not null default true,
  value numeric,                                   -- for 'measure' challenges
  note text not null default '',
  created_at timestamptz not null default now(),
  unique (challenge_id, date)
);

-- ---------- weekly check-in ----------
-- One per athlete per week. Training completion is filled from the logs, not asked. The coach
-- answers in coach_feedback and can adjust next week's plan.

create table if not exists public.weekly_checkins (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  week_start date not null,
  answers jsonb not null default '{}'::jsonb,
  training_done int,
  training_planned int,
  submitted_at timestamptz,
  coach_feedback text not null default '',
  coach_reviewed_at timestamptz,
  plan_adjusted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (athlete_id, week_start)
);

-- ---------- indexes ----------

create index if not exists assessments_athlete on public.assessments (athlete_id, test_key, date);
create index if not exists challenges_athlete on public.challenges (athlete_id, status);
create index if not exists habit_logs_athlete on public.habit_logs (athlete_id, date);
create index if not exists checkins_athlete on public.weekly_checkins (athlete_id, week_start);
create index if not exists set_logs_athlete_exercise on public.set_logs (athlete_id, exercise_id);

-- ---------- row level security ----------

do $$
declare t text;
begin
  foreach t in array array['assessments', 'challenges', 'habit_logs', 'weekly_checkins'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_rw on public.%I', t);
    execute format(
      'create policy owner_rw on public.%I for all to authenticated using (public.can_access(athlete_id)) with check (public.can_access(athlete_id))',
      t);
  end loop;
end $$;
