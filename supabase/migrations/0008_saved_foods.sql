-- Coach Talya — Stage 07: saved products for Nutrition Today. Run after 0001–0007. Safe to re-run.
--
-- A product the athlete confirmed (typed in, or read from a nutrition label and checked) is kept
-- here so it can be logged again without retyping or rescanning. Values stay null when unknown —
-- never 0 — and the basis they were given in is kept (per 100 g, per 100 ml or per serving).
-- A product with the same name but different values is saved as a new row: a changed formulation
-- does not overwrite the old one. No label photo is stored.

create table if not exists public.saved_foods (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  basis text not null check (basis in ('100g', '100ml', 'serving')),
  serving_label text not null default '',
  calories numeric check (calories >= 0),
  protein numeric check (protein >= 0),
  carbs numeric check (carbs >= 0),
  fat numeric check (fat >= 0),
  source text not null default 'manual' check (source in ('manual', 'label', 'database', 'ai_estimate')),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists saved_foods_athlete on public.saved_foods (athlete_id, name);

alter table public.saved_foods enable row level security;
drop policy if exists owner_rw on public.saved_foods;
create policy owner_rw on public.saved_foods for all to authenticated
  using (public.can_access(athlete_id)) with check (public.can_access(athlete_id));

grant select, insert, update, delete on public.saved_foods to authenticated;
revoke all on public.saved_foods from anon;

-- A meal can now come from a nutrition label. Each item keeps its own provenance in items.
alter table public.meal_logs drop constraint if exists meal_logs_source_check;
alter table public.meal_logs add constraint meal_logs_source_check
  check (source in ('manual', 'photo', 'recipe', 'label'));
