-- Coach Talya — coach-only program editing. Run after 0001–0006. Safe to re-run.
--
-- Until now any athlete could change their own program rows (0001 gave every table one "owner_rw" policy).
-- From here, once a coach is linked to an athlete, the program is the coach's to change and the athlete's to follow:
--   * programs, program_phases, workout_templates, workout_blocks, exercise_prescriptions, exercises:
--     the athlete and the coach read them; only can_edit_program() writes them.
--   * challenges: the coach sets and changes them; the athlete may still mark one completed or stopped
--     (enforced by a trigger, because the app writes with upserts, which Postgres checks against the INSERT rule
--     even when the row already exists).
--   * weekly_checkins: the coach's fields (feedback, reviewed, plan adjusted) are hers and the answers are the
--     athlete's — each side's save keeps the other side's stored values.
-- An athlete with no coach linked keeps editing their own program, exactly as before.
-- Everything the athlete logs (sessions, sets, meals, check-ins, wellness, habits, …) is unchanged.

create or replace function public.can_edit_program(athlete uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and (
    exists (select 1 from public.coach_athletes ca where ca.coach_id = auth.uid() and ca.athlete_id = athlete)
    or (auth.uid() = athlete and not exists (select 1 from public.coach_athletes ca where ca.athlete_id = athlete))
  );
$$;

revoke all on function public.can_edit_program(uuid) from public, anon;
grant execute on function public.can_edit_program(uuid) to authenticated;

-- ---------- program tables: read with can_access, write with can_edit_program ----------

do $$
declare t text;
begin
  foreach t in array array[
    'programs', 'program_phases', 'workout_templates', 'workout_blocks', 'exercise_prescriptions', 'exercises'
  ] loop
    execute format('drop policy if exists owner_rw on public.%I', t);
    execute format('drop policy if exists owner_read on public.%I', t);
    execute format('drop policy if exists editor_insert on public.%I', t);
    execute format('drop policy if exists editor_update on public.%I', t);
    execute format('drop policy if exists editor_delete on public.%I', t);
    execute format('create policy owner_read on public.%I for select to authenticated using (public.can_access(athlete_id))', t);
    execute format('create policy editor_insert on public.%I for insert to authenticated with check (public.can_edit_program(athlete_id))', t);
    execute format(
      'create policy editor_update on public.%I for update to authenticated using (public.can_edit_program(athlete_id)) with check (public.can_edit_program(athlete_id))',
      t);
    execute format('create policy editor_delete on public.%I for delete to authenticated using (public.can_edit_program(athlete_id))', t);
  end loop;
end $$;

-- ---------- challenges: the coach sets them, the athlete closes them ----------

drop policy if exists owner_rw on public.challenges;
drop policy if exists owner_read on public.challenges;
drop policy if exists owner_write on public.challenges;
drop policy if exists owner_update on public.challenges;
drop policy if exists editor_delete on public.challenges;
create policy owner_read on public.challenges for select to authenticated using (public.can_access(athlete_id));
create policy owner_write on public.challenges for insert to authenticated with check (public.can_access(athlete_id));
create policy owner_update on public.challenges for update to authenticated
  using (public.can_access(athlete_id)) with check (public.can_access(athlete_id));
create policy editor_delete on public.challenges for delete to authenticated using (public.can_edit_program(athlete_id));

create or replace function public.challenges_coach_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Server code and the SQL editor (nobody signed in), the coach, and an athlete without a coach: no restriction.
  if auth.uid() is null or public.can_edit_program(new.athlete_id) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    -- An upsert of an existing challenge passes through here first; the UPDATE branch decides what may change.
    if exists (select 1 from public.challenges c where c.id = new.id) then
      return new;
    end if;
    raise exception 'coach_only: challenges are set by the coach' using errcode = '42501';
  end if;
  -- An athlete with a coach may only mark a challenge completed or stopped: every other column keeps its stored
  -- value, so a save from a screen loaded before the coach's last change cannot undo it (the app saves whole rows).
  return jsonb_populate_record(old, jsonb_build_object(
    'status', new.status, 'completed_on', new.completed_on, 'updated_at', new.updated_at));
end;
$$;

drop trigger if exists challenges_coach_guard on public.challenges;
create trigger challenges_coach_guard before insert or update on public.challenges
  for each row execute function public.challenges_coach_guard();

-- ---------- weekly check-ins: the feedback fields belong to the coach ----------

create or replace function public.checkins_coach_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- When the athlete saves their check-in, the coach's fields keep their stored values (a whole-row save from a
  -- screen loaded before the coach answered would otherwise erase her feedback).
  if auth.uid() is not null and auth.uid() = new.athlete_id then
    new.coach_feedback := old.coach_feedback;
    new.coach_reviewed_at := old.coach_reviewed_at;
    new.plan_adjusted := old.plan_adjusted;
  elsif auth.uid() is not null then
    -- …and the coach's save keeps the athlete's answers.
    new.answers := old.answers;
    new.submitted_at := old.submitted_at;
    new.training_done := old.training_done;
    new.training_planned := old.training_planned;
  end if;
  return new;
end;
$$;

drop trigger if exists checkins_coach_fields on public.weekly_checkins;
create trigger checkins_coach_fields before update on public.weekly_checkins
  for each row execute function public.checkins_coach_fields();
