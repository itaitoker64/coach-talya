// Program logic: seeding a program from a template file, weeks and phases, what is planned on a
// date, sessions (actual), rescheduling. Program content lives in the database, never in the UI.
import * as data from './data.js';
import { addDays, weekdayOf } from './state.js';

export const TEMPLATE_URL = '/data/program-hybrid-12wk.json';

/** The active program and everything under it, or null. */
export async function loadBundle() {
  const uid = data.userId();
  const program = (await data.list('programs', { athlete_id: uid, active: true }, '-created_at'))[0];
  if (!program) return null;
  // One round of parallel reads (blocks and prescriptions by athlete, then narrowed to this program here).
  const [phases, templates, exercises, allBlocks, allPrescriptions] = await Promise.all([
    data.list('program_phases', { program_id: program.id }, 'sort'),
    data.list('workout_templates', { program_id: program.id }, 'sort'),
    data.list('exercises', { athlete_id: uid }, 'name'),
    data.list('workout_blocks', { athlete_id: uid }, 'sort'),
    data.list('exercise_prescriptions', { athlete_id: uid }, 'sort'),
  ]);
  const ids = new Set(templates.map((t) => t.id));
  const blocks = allBlocks.filter((b) => ids.has(b.workout_id));
  const bids = new Set(blocks.map((b) => b.id));
  const prescriptions = allPrescriptions.filter((p) => bids.has(p.block_id));
  return { program, phases, templates, blocks, prescriptions, exercises, exerciseById: new Map(exercises.map((e) => [e.id, e])) };
}

/** Blocks of a workout, each with its prescriptions and their exercises. */
export function workoutTree(bundle, workoutId) {
  return bundle.blocks
    .filter((b) => b.workout_id === workoutId)
    .map((b) => ({
      ...b,
      items: bundle.prescriptions
        .filter((p) => p.block_id === b.id)
        .map((p) => ({ ...p, exercise: bundle.exerciseById.get(p.exercise_id) })),
    }));
}

let templateLoad = null;
/** The program file (the coach's current version). Read once per app load; the service worker keeps it fresh. */
export function loadTemplate() {
  templateLoad ||= fetch(TEMPLATE_URL).then((r) => {
    if (!r.ok) throw new Error(`program file: HTTP ${r.status}`);
    return r.json();
  }).catch((e) => { templateLoad = null; throw e; });
  return templateLoad;
}

/** An exercise-library row from a template exercise. */
export const exerciseRow = (e) => ({
  id: data.newId(), name: e.name, name_he: e.name_he || '', equipment: e.equipment || '',
  primary_muscles: e.primary_muscles || [], secondary_muscles: e.secondary_muscles || [],
  movement_pattern: e.movement_pattern || '', plane: e.plane || '', objective: e.objective || '',
  media_url: '', notes: e.notes || '', alternatives: e.alternatives || [],
  counts_for_volume: e.counts_for_volume !== false,
});

/** The prescription columns a template item sets (no ids). */
export const prescriptionFields = (it) => ({
  method: it.method || 'straight', superset_group: it.superset_group || '', sets: it.sets ?? null, reps: it.reps || '',
  weight: it.weight ?? null, rir: it.rir || '', rpe: it.rpe || '', rest_sec: it.rest_sec ?? null, tempo: it.tempo || '',
  duration_sec: it.duration_sec ?? null, distance_m: it.distance_m ?? null, notes: it.notes || '',
  status: it.status || (it.sets ? 'provisional' : 'missing'),
});

/** Creates the program, its phases, workouts, exercise library and nutrition targets from the template file. */
export async function seedProgram(startDate, template = null) {
  const tpl = template || (await loadTemplate());
  const uid = data.userId();

  // Reuse exercises already in the library (same name) so history stays attached.
  const existing = await data.list('exercises', { athlete_id: uid });
  const byName = new Map(existing.map((e) => [e.name.toLowerCase(), e]));
  const exByKey = new Map();
  const newExercises = [];
  for (const e of tpl.exercises) {
    let row = byName.get(e.name.toLowerCase());
    if (!row) {
      row = exerciseRow(e);
      newExercises.push(row);
    }
    exByKey.set(e.key, row);
  }
  await data.save('exercises', newExercises);

  for (const p of await data.list('programs', { athlete_id: uid, active: true })) await data.save('programs', { ...p, active: false });
  const program = await data.save('programs', {
    id: data.newId(), name: tpl.name, start_date: startDate, weeks: tpl.weeks, active: true,
    notes: tpl.notes || '', template_key: tpl.key,
  });
  await data.save('program_phases', tpl.phases.map((ph, i) => ({
    id: data.newId(), program_id: program.id, name: ph.name, name_he: ph.name_he || '', week_start: ph.week_start,
    week_end: ph.week_end, focus: ph.focus || [], coach_notes: ph.coach_notes || '', status: ph.status || 'provisional', sort: i,
  })));

  const templates = [], blocks = [], prescriptions = [];
  tpl.workouts.forEach((w, wi) => {
    const wid = data.newId();
    templates.push({
      id: wid, program_id: program.id, key: w.key, name: w.name, name_he: w.name_he || '', kind: w.kind,
      weekdays: w.weekdays || [], run_plan: w.run_plan || null, coach_notes: w.coach_notes || '',
      status: w.status || 'provisional', sort: wi,
    });
    (w.blocks || []).forEach((b, bi) => {
      const bid = data.newId();
      blocks.push({ id: bid, workout_id: wid, kind: b.kind, name: b.name || '', sort: bi });
      (b.items || []).forEach((it, ii) => {
        const ex = exByKey.get(it.exercise);
        if (!ex) throw new Error('Unknown exercise key in template: ' + it.exercise);
        prescriptions.push({ id: data.newId(), block_id: bid, exercise_id: ex.id, sort: ii, ...prescriptionFields(it) });
      });
    });
  });
  await data.save('workout_templates', templates);
  await data.save('workout_blocks', blocks);
  await data.save('exercise_prescriptions', prescriptions);

  const hasTargets = (await data.list('nutrition_targets', { athlete_id: uid })).length > 0;
  if (!hasTargets && tpl.nutrition) {
    const n = tpl.nutrition;
    await data.save('nutrition_targets', {
      effective_from: startDate, calories: n.calories, protein: n.protein, carbs: n.carbs, fat: n.fat,
      water_ml: n.water_ml, status: n.status || 'provisional', notes: n.notes || '',
    });
  }
  return program;
}

// ---------- weeks & phases ----------

export const startOfWeek = (iso) => addDays(iso, -weekdayOf(iso)); // Sunday

export function weekOf(program, iso) {
  const days = Math.round((new Date(iso + 'T12:00:00') - new Date(program.start_date + 'T12:00:00')) / 86400000);
  return Math.floor(days / 7) + 1;
}

/** The run plan for one program week: that week's row of the coach's table (run_plan.weekly) over the base plan.
 *  When the table has no row for the week, the base plan is returned marked weekPending (not set by the coach yet). */
export function runPlanForWeek(plan, week) {
  if (!plan) return null;
  const { weekly, ...base } = plan;
  if (!weekly || !Object.keys(weekly).length || !(week >= 1)) return base;
  const row = weekly[String(week)];
  return row ? { ...base, ...row, week } : { ...base, week, weekPending: true };
}

/** The run plan of a workout on its planned date (a moved session keeps the week it was planned for). */
export const planOf = (bundle, template, plannedDate) =>
  template?.run_plan ? runPlanForWeek(template.run_plan, bundle?.program && plannedDate ? weekOf(bundle.program, plannedDate) : null) : null;

export const inProgram = (program, iso) => {
  const w = weekOf(program, iso);
  return w >= 1 && w <= program.weeks;
};

export const phaseOf = (phases, week) => phases.find((p) => week >= p.week_start && week <= p.week_end) || null;

// ---------- planned vs actual ----------

/**
 * Everything on each date from..to: planned workouts (from the weekly schedule) merged with sessions.
 * A session keeps original_date, so a workout moved to another day disappears from its original day
 * and shows on the new one, and the program structure itself never changes.
 */
export async function itemsByDate(bundle, from, to) {
  const uid = data.userId();
  const [byScheduled, byOriginal] = await Promise.all([
    data.list('workout_sessions', { athlete_id: uid, scheduled_date: { gte: from, lte: to } }),
    data.list('workout_sessions', { athlete_id: uid, original_date: { gte: from, lte: to } }),
  ]);
  const sessions = new Map([...byScheduled, ...byOriginal].map((s) => [s.id, s]));
  const tplById = new Map((bundle?.templates || []).map((t) => [t.id, t]));
  const out = new Map();
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const items = [];
    if (bundle && inProgram(bundle.program, d)) {
      for (const t of bundle.templates) {
        if (!t.weekdays.includes(weekdayOf(d))) continue;
        const s = [...sessions.values()].find((x) => x.workout_id === t.id && x.original_date === d);
        if (s && s.scheduled_date !== d) continue; // moved elsewhere
        items.push({ date: d, template: t, session: s || null, plan: planOf(bundle, t, d) });
      }
    }
    for (const s of sessions.values()) {
      if (s.scheduled_date !== d) continue;
      if (s.original_date === d && items.some((i) => i.session?.id === s.id)) continue;
      const tpl = tplById.get(s.workout_id) || null;
      items.push({ date: d, template: tpl, session: s, movedFrom: s.original_date !== d ? s.original_date : null, plan: planOf(bundle, tpl, s.original_date || d) });
    }
    // One item per planned workout and day: two session records for the same workout on the same day (two devices,
    // a double start) show and count once — the most advanced one. Nothing is deleted.
    out.set(d, dedupeItems(items));
  }
  return out;
}

const statusOf = (item) => item.session?.status || 'planned';
const STATUS_RANK = { completed: 4, in_progress: 3, skipped: 2, planned: 1 };

/** Items of one day, without a second row for the same workout (two session records for one planned workout). */
function dedupeItems(list) {
  const best = new Map();
  const out = [];
  for (const i of list) {
    if (!i.template) { out.push(i); continue; }
    const key = `${i.template.id}|${i.movedFrom || ''}`;
    const prev = best.get(key);
    const better = !prev
      || STATUS_RANK[statusOf(i)] > STATUS_RANK[statusOf(prev)]
      || (STATUS_RANK[statusOf(i)] === STATUS_RANK[statusOf(prev)] && (i.session?.updated_at || '') > (prev.session?.updated_at || ''));
    if (better) {
      if (prev) out[out.indexOf(prev)] = i; else out.push(i);
      best.set(key, i);
    }
  }
  return out;
}


export const itemStatus = (item) => item.session?.status || 'planned';

/** The session row for a planned item, created when the athlete starts logging. */
export async function ensureSession(item) {
  if (item.session) {
    if (item.session.status === 'planned') {
      item.session = await data.save('workout_sessions', { ...item.session, status: 'in_progress', started_at: new Date().toISOString() });
    }
    return item.session;
  }
  item.session = await data.save('workout_sessions', {
    program_id: item.template?.program_id || null,
    workout_id: item.template?.id || null,
    workout_name: item.template?.name || '',
    original_date: item.date,
    scheduled_date: item.date,
    status: 'in_progress',
    started_at: new Date().toISOString(),
    notes: '',
    run_log: null,
    overrides: {},
  });
  return item.session;
}

export async function reschedule(item, newDate) {
  const base = item.session || {
    program_id: item.template?.program_id || null, workout_id: item.template?.id || null,
    workout_name: item.template?.name || '', original_date: item.date, status: 'planned', notes: '', run_log: null, overrides: {},
  };
  return data.save('workout_sessions', { ...base, scheduled_date: newDate });
}

export async function setStatus(item, status) {
  const s = await ensureSession(item);
  const patch = { ...s, status };
  if (status === 'completed') patch.completed_at = new Date().toISOString();
  if (status === 'planned') patch.completed_at = null;
  item.session = await data.save('workout_sessions', patch);
  return item.session;
}

/** Undo a workout that did not really happen: it goes back to planned on the day it was planned for.
 *  Removes only what belongs to this one session — its logged sets, its "how was it?" answers, the timer state on
 *  this phone — and unlinks a watch activity that was matched to it (the activity itself stays). A workout that was
 *  moved keeps its new day; every other workout, set and setting is untouched. */
export async function resetWorkout(item) {
  const s = item.session;
  if (!s?.id) return null;
  const uid = data.userId();
  for (const l of await data.list('set_logs', { athlete_id: uid, session_id: s.id })) await data.remove('set_logs', l.id);
  for (const w of await data.list('wellness_logs', { athlete_id: uid, session_id: s.id })) await data.remove('wellness_logs', w.id);
  for (const a of await data.list('activities', { athlete_id: uid, matched_session_id: s.id })) {
    await data.save('activities', { ...a, matched_session_id: null, match_status: 'unmatched', match_score: null });
  }
  try {
    for (const k of Object.keys(localStorage)) if (k.includes(s.id)) localStorage.removeItem(k);
  } catch { /* storage unavailable: nothing to clear */ }
  const moved = s.original_date && s.original_date !== s.scheduled_date;
  if (moved) {
    item.session = await data.save('workout_sessions', {
      ...s, status: 'planned', started_at: null, completed_at: null, rpe: null, notes: '', run_log: null, overrides: {},
    });
  } else {
    await data.remove('workout_sessions', s.id);
    item.session = null;
  }
  return item.session;
}

// ---------- history ----------

/** Epley estimate; only meaningful for sets of up to ~12 reps. */
export const e1rm = (w, r) => (w > 0 && r > 0 && r <= 12 ? w * (1 + r / 30) : null);

/** For each exercise id: the working sets from the most recent other session that has any done. */
export async function previousSets(exerciseIds, excludeSessionId) {
  if (!exerciseIds.length) return new Map();
  const logs = await data.list('set_logs', { athlete_id: data.userId(), exercise_id: { in: exerciseIds }, done: true });
  const sessionIds = [...new Set(logs.map((l) => l.session_id))].filter((id) => id !== excludeSessionId);
  if (!sessionIds.length) return new Map();
  const sessions = await data.list('workout_sessions', { id: { in: sessionIds } });
  const dateOf = new Map(sessions.map((s) => [s.id, s.scheduled_date + (s.completed_at || s.updated_at || '')]));
  const out = new Map();
  for (const exId of exerciseIds) {
    const mine = logs.filter((l) => l.exercise_id === exId && dateOf.has(l.session_id) && !l.is_warmup);
    if (!mine.length) continue;
    const latest = mine.reduce((a, l) => (dateOf.get(l.session_id) > dateOf.get(a.session_id) ? l : a)).session_id;
    out.set(exId, mine.filter((l) => l.session_id === latest).sort((a, b) => a.set_index - b.set_index));
  }
  return out;
}

const REP_RANGE = /^\d+(?:\s*[–-]\s*\d+)?$/;

/** Nearest weight that can be loaded with 1.25 kg plates on each side. */
export const plateRound = (kg) => Math.round(kg / 2.5) * 2.5;

/** Suggested weight for working set i, so the athlete only ticks it (always editable). No progression rule of our own:
 *  set 1 = the same set last time (else the prescribed weight); every later set = the set before it, unless the method
 *  says to change the load — a pyramid increases (last time's weight for that set, else empty: the athlete chooses), and
 *  the first back-off set after a top set is the approved "reduce 10–15%": top × 0.875, to the nearest 2.5 kg.
 *  null = no suggestion. */
export function suggestWeight(p, i, { prevWeight = null, topWeight = null, history = [], prescribed = null } = {}) {
  const known = (x) => (x === null || x === undefined || x === '' ? null : +x);
  const h = (k) => known(history[k]);
  if (i === 0) return h(0) ?? known(prescribed);
  if (p.method === 'pyramid') return h(i);
  if (p.method === 'top_backoff' && i === 1) return known(topWeight) > 0 ? plateRound(topWeight * 0.875) : null;
  return known(prevWeight) ?? h(i) ?? known(prescribed);
}

/** Suggested reps for a set: an exact target as written; within a range, the previous set's reps when it has the same
 *  target, else last time's reps for this set, else the bottom of the range. */
export function suggestReps(target, i, { prevReps = null, prevTarget = null, historyReps = null } = {}) {
  const tg = String(target ?? '').trim();
  if (/^\d+$/.test(tg)) return +tg;
  const known = (x) => (x === null || x === undefined || x === '' ? null : +x);
  const range = tg.match(/^(\d+)\s*[–-]\s*(\d+)$/);
  if (i > 0 && prevTarget != null && String(prevTarget).trim() === tg && known(prevReps) != null) return known(prevReps);
  if (known(historyReps) != null) return known(historyReps);
  return range ? +range[1] : null;
}
/** Rep target of each set when the prescription spells them out: "3–5; 3×6–8" (a top set, then back-off sets)
 *  → ['3–5', '6–8', '6–8', '6–8']; a pyramid "10/8/6" → ['10', '8', '6']. null = the same target for every set. */
/** The approved rest range kept in the prescription's notes ("rest 120–180s") as [from, to] seconds, else null. */
export function restRange(p) {
  const m = String(p?.notes || '').match(/rest (\d+)\s*[–-]\s*(\d+)\s*s\b/i);
  return m ? [+m[1], +m[2]] : null;
}

/** The approved hold range kept in the notes ("30–45 seconds") as [from, to] seconds, else null. */
export function holdRange(p) {
  const m = String(p?.notes || '').match(/(\d+)\s*[–-]\s*(\d+) seconds/i);
  return m ? [+m[1], +m[2]] : null;
}

/** The approved warm-up set range kept in the notes ("3–4 gradual warm-up sets", "2–3 ramp sets") as [from, to], else null. */
export function warmupRange(p) {
  const m = String(p?.notes || '').match(/(\d+)\s*[–-]\s*(\d+) (?:gradual|ramp)/i);
  return m ? [+m[1], +m[2]] : null;
}

export function repTargets(p) {
  const reps = String(p.reps || '').trim();
  if (reps.includes(';')) {
    const out = [];
    for (const part of reps.split(';').map((x) => x.trim()).filter(Boolean)) {
      const m = part.match(/^(\d+)\s*[×x]\s*(.+)$/);
      if (m && REP_RANGE.test(m[2].trim())) out.push(...Array(+m[1]).fill(m[2].trim()));
      else if (REP_RANGE.test(part)) out.push(part);
      else return null;
    }
    return out.length ? out : null;
  }
  if (p.method === 'pyramid' && reps.includes('/')) {
    const parts = reps.split('/').map((x) => x.trim());
    if (parts.length > 1 && parts.every((x) => REP_RANGE.test(x))) return parts;
  }
  return null;
}

/** Run plan → timer segments: [{ kind: 'warmup'|'work'|'recovery'|'main'|'cooldown', sec, n }]. */
export function runSegments(plan) {
  if (!plan) return [];
  const segs = [];
  if (plan.warmup_min) segs.push({ kind: 'warmup', sec: plan.warmup_min * 60 });
  if (plan.intervals) {
    for (let i = 1; i <= plan.intervals; i++) {
      segs.push({ kind: 'work', sec: plan.work_sec, n: i });
      if (i < plan.intervals && plan.recovery_sec) segs.push({ kind: 'recovery', sec: plan.recovery_sec, n: i });
    }
  }
  if (plan.main_min) segs.push({ kind: 'main', sec: plan.main_min * 60 });
  if (plan.cooldown_min) segs.push({ kind: 'cooldown', sec: plan.cooldown_min * 60 });
  return segs;
}
