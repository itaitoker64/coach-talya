-- Coach Talya — Stage 09: several shopping lists, and lists generated from a weekly meal prep. Run after 0001–0009.
-- Safe to re-run. Existing shopping items are kept: the app puts items that have no list into one list the first
-- time it opens (nothing is deleted).
--
-- A list has a title and remembers the meal-prep selection it was generated from (plan), so regenerating can
-- reconcile instead of replacing. Items keep a stable gen_key (ingredient + state + unit family), whether the
-- athlete edited the amount (edited) and what the plan last asked for (plan_amount).

create table if not exists public.shopping_lists (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references auth.users (id) on delete cascade,
  title text not null default '',
  source text not null default 'blank' check (source in ('recipes', 'blank', 'duplicate', 'legacy')),
  plan jsonb,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists shopping_lists_athlete on public.shopping_lists (athlete_id, updated_at);

alter table public.shopping_list_items add column if not exists list_id uuid references public.shopping_lists (id) on delete cascade;
alter table public.shopping_list_items add column if not exists gen_key text not null default '';
alter table public.shopping_list_items add column if not exists edited boolean not null default false;
alter table public.shopping_list_items add column if not exists plan_amount numeric;
create index if not exists shopping_items_list on public.shopping_list_items (list_id);

alter table public.shopping_lists enable row level security;
drop policy if exists owner_rw on public.shopping_lists;
create policy owner_rw on public.shopping_lists for all to authenticated
  using (public.can_access(athlete_id)) with check (public.can_access(athlete_id));

grant select, insert, update, delete on public.shopping_lists to authenticated;
revoke all on public.shopping_lists from anon;
