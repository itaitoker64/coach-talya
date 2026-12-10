// Brings an athlete's running program up to a newer version of the program file — in place.
//
// Every row keeps its id, so sessions, logged sets and Garmin matches keep pointing at the same workouts and
// prescriptions. Nothing is deleted. Never overwritten: a prescription somebody has filled in, a workout's coach notes,
// the run-plan values the coach can edit in the app (minutes, intervals, pace, RPE, note), weekdays and names.
// Filled in: whatever is still empty. Taken from the file as it is: what only the file sets (the warm-up and cool-down
// notes and the week-by-week table of a run). Statuses only move up (missing → provisional → approved).
// planProgramUpdate() lists every change before anything is written; whoever applies it — the coach, or an athlete
// without one — sees that list. Phases are not touched (edit them in the app).
import * as data from './data.js';
import { exerciseRow, prescriptionFields } from './program.js';

const RANK = { missing: 0, provisional: 1, approved: 2 };
const VALUES = ['sets', 'reps', 'weight', 'rir', 'rpe', 'rest_sec', 'tempo', 'duration_sec', 'distance_m'];
const RUN_EDITABLE = ['warmup_min', 'cooldown_min', 'intervals', 'work_sec', 'recovery_sec', 'pace', 'main_min', 'target_main_min', 'rpe', 'note'];
const blank = (v) => v == null || v === '';
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** A prescription nobody has filled in: no sets, reps, load, effort, rest, tempo, time or distance. */
export const isEmptyPrescription = (p) => VALUES.every((k) => blank(p[k]));

const upgrade = (cur, next) => (next && (RANK[next] ?? -1) > (RANK[cur] ?? -1) ? next : cur);

/** Run plan: fill what is missing, keep what the coach can edit, take the file's notes and weekly table. */
function mergeRunPlan(cur, next) {
  const plan = { ...(cur || {}) };
  const changed = [];
  const kept = [];
  for (const [k, v] of Object.entries(next || {})) {
    if (same(plan[k], v) || v == null) continue;
    if (plan[k] == null || plan[k] === '') {
      changed.push({ field: k, from: null, to: v });
      plan[k] = v;
    } else if (RUN_EDITABLE.includes(k)) {
      kept.push({ field: k, value: plan[k], file: v });
    } else {
      changed.push({ field: k, from: plan[k], to: v });
      plan[k] = v;
    }
  }
  return { plan, changed, kept };
}

/**
 * What updating `bundle` (the athlete's program) to `tpl` (the program file) would do.
 * { version, items: [{ workout, kind, … }], rows: { table: [rows to save] } } — `rows` is empty when there is nothing to do.
 * Item kinds: exercise_added, workout_added, status, coach_notes, filled, added, note_replaced, run, block_added,
 * and (nothing written) kept, conflict.
 */
export function planProgramUpdate(bundle, tpl) {
  const plan = { version: tpl?.version || '', items: [], rows: { exercises: [], workout_templates: [], workout_blocks: [], exercise_prescriptions: [] } };
  if (!bundle?.program || !tpl || bundle.program.template_key !== tpl.key) return plan;
  const push = (item) => plan.items.push(item);

  // Exercises are matched by name, as seedProgram does, so history stays attached.
  const byName = new Map(bundle.exercises.map((e) => [e.name.toLowerCase(), e]));
  const exByKey = new Map();
  for (const e of tpl.exercises) {
    let row = byName.get(e.name.toLowerCase());
    if (!row) {
      row = exerciseRow(e);
      byName.set(e.name.toLowerCase(), row);
      plan.rows.exercises.push(row);
      push({ workout: null, kind: 'exercise_added', exercise: row });
    }
    exByKey.set(e.key, row);
  }

  const newPrescription = (it, blockId, sort) => {
    const ex = exByKey.get(it.exercise);
    if (!ex) throw new Error('Unknown exercise key in template: ' + it.exercise);
    return { id: data.newId(), block_id: blockId, exercise_id: ex.id, sort, ...prescriptionFields(it) };
  };

  for (const [wi, w] of tpl.workouts.entries()) {
    const cur = bundle.templates.find((x) => x.key === w.key);
    if (!cur) {
      // A workout the file added: created whole, as at the start of the program.
      const wid = data.newId();
      const row = {
        id: wid, program_id: bundle.program.id, key: w.key, name: w.name, name_he: w.name_he || '', kind: w.kind,
        weekdays: w.weekdays || [], run_plan: w.run_plan || null, coach_notes: w.coach_notes || '',
        status: w.status || 'provisional', sort: bundle.templates.length + wi,
      };
      plan.rows.workout_templates.push(row);
      (w.blocks || []).forEach((b, bi) => {
        const bid = data.newId();
        plan.rows.workout_blocks.push({ id: bid, workout_id: wid, kind: b.kind, name: b.name || '', sort: bi });
        (b.items || []).forEach((it, ii) => plan.rows.exercise_prescriptions.push(newPrescription(it, bid, ii)));
      });
      push({ workout: row, kind: 'workout_added' });
      continue;
    }

    const patch = {};
    const status = upgrade(cur.status, w.status);
    if (status !== cur.status) {
      patch.status = status;
      push({ workout: cur, kind: 'status', from: cur.status, to: status });
    }
    if (w.coach_notes && !same(w.coach_notes, cur.coach_notes)) {
      if (blank(cur.coach_notes)) {
        patch.coach_notes = w.coach_notes;
        push({ workout: cur, kind: 'coach_notes', to: w.coach_notes });
      } else push({ workout: cur, kind: 'kept', field: 'coach_notes', value: cur.coach_notes, file: w.coach_notes });
    }
    if (w.run_plan) {
      const m = mergeRunPlan(cur.run_plan, w.run_plan);
      if (m.changed.length) {
        patch.run_plan = m.plan;
        for (const c of m.changed) push({ workout: cur, kind: 'run', ...c });
      }
      for (const k of m.kept) push({ workout: cur, kind: 'kept', ...k });
    }
    if (Object.keys(patch).length) plan.rows.workout_templates.push({ ...cur, ...patch });

    const blocks = bundle.blocks.filter((b) => b.workout_id === cur.id);
    for (const [bi, tb] of (w.blocks || []).entries()) {
      let block = blocks.find((b) => b.sort === bi);
      if (block && block.kind !== tb.kind) {
        push({ workout: cur, kind: 'conflict', block: tb.kind, reason: 'block' });
        continue;
      }
      if (!block) {
        block = { id: data.newId(), workout_id: cur.id, kind: tb.kind, name: tb.name || '', sort: bi };
        plan.rows.workout_blocks.push(block);
        push({ workout: cur, kind: 'block_added', block: tb.kind });
      }
      const pres = bundle.prescriptions.filter((p) => p.block_id === block.id);
      for (const [ii, it] of (tb.items || []).entries()) {
        const ex = exByKey.get(it.exercise);
        const p = pres.find((x) => x.sort === ii);
        if (!p) {
          plan.rows.exercise_prescriptions.push(newPrescription(it, block.id, ii));
          push({ workout: cur, kind: 'added', exercise: ex, block: tb.kind });
          continue;
        }
        if (p.exercise_id !== ex?.id) {
          push({ workout: cur, kind: 'conflict', exercise: bundle.exerciseById.get(p.exercise_id) || ex, block: tb.kind, reason: 'exercise' });
          continue;
        }
        const next = prescriptionFields(it);
        if (Object.entries(next).every(([k, v]) => same(p[k], v))) continue;
        if (!isEmptyPrescription(p)) {
          push({ workout: cur, kind: 'kept', exercise: ex, block: tb.kind });
          continue;
        }
        next.status = upgrade(p.status, next.status);
        plan.rows.exercise_prescriptions.push({ ...p, ...next });
        push({ workout: cur, kind: 'filled', exercise: ex, block: tb.kind, prescription: next });
        if (!blank(p.notes) && p.notes !== next.notes) push({ workout: cur, kind: 'note_replaced', exercise: ex, from: p.notes, to: next.notes });
      }
    }
  }
  return plan;
}

/** True when applying the plan would write something. */
export const hasUpdate = (plan) => Object.values(plan.rows).some((rows) => rows.length);

/** Writes the plan: new exercises first, then workouts, blocks and prescriptions (in that order for the foreign keys). */
export async function applyProgramUpdate(plan) {
  for (const table of ['exercises', 'workout_templates', 'workout_blocks', 'exercise_prescriptions']) {
    if (plan.rows[table].length) await data.save(table, plan.rows[table]);
  }
}
