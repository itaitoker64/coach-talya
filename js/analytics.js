// Performance analytics (spec §11, §21, Phase 3). Pure functions over rows the app already stores:
// set_logs, workout_sessions, activities, measurements, daily_metrics, assessments, challenges.
// No DOM, no data access — unit-tested in tests/unit.mjs.
//
// Rules carried through every function:
//  - warm-up sets never count; exercises with counts_for_volume = false (explosive, running,
//    mobility, stabilization) are not hypertrophy sets;
//  - missing data is null, never 0;
//  - a single entry is not a trend: trend() returns null below the configured minimum.

const DAY = 86400000;
const t12 = (iso) => Date.parse(iso + 'T12:00:00Z');
const isoOf = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso, n) => isoOf(t12(iso) + n * DAY);
export const daysBetween = (a, b) => Math.round((t12(b) - t12(a)) / DAY);
/** Sunday-based week, as in the program. */
export const weekStart = (iso) => addDays(iso, -new Date(t12(iso)).getUTCDay());
const round = (x, d = 1) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const n = (x) => (x == null || x === '' || !Number.isFinite(+x) ? null : +x);

export const e1rm = (w, r) => (w > 0 && r > 0 && r <= 12 ? w * (1 + r / 30) : null);

/** "4:35" → 275 */
export function paceSec(s) {
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(String(s ?? '').trim());
  return m ? +m[1] * 60 + +m[2] : null;
}

// ---------- date ranges & phases ----------

/** Range keys: '4w' | '12w' | 'all' | 'p<n>' (program phase n, 1-based). Returns { from, to } (inclusive). */
export function dateRange(key, { today, programStart, phases = [] }) {
  if (key === '4w') return { from: addDays(today, -27), to: today };
  if (key === '12w') return { from: addDays(today, -83), to: today };
  const m = /^p(\d+)$/.exec(key || '');
  if (m && programStart) {
    const p = phases[+m[1] - 1];
    if (p) return { from: addDays(programStart, (p.week_start - 1) * 7), to: addDays(programStart, p.week_end * 7 - 1) };
  }
  return { from: '0000-01-01', to: today };
}
export const inRange = (iso, r) => !!iso && iso >= r.from && iso <= r.to;

/** Phase index (0-based) of a date, or -1 outside the program. */
export function phaseIndex(iso, programStart, phases) {
  if (!programStart || !iso || iso < programStart) return -1;
  const week = Math.floor(daysBetween(programStart, iso) / 7) + 1;
  return phases.findIndex((p) => week >= p.week_start && week <= p.week_end);
}

// ---------- trends ----------

/**
 * Linear trend over [{ date, value }]. Returns null when there are too few points or they span too
 * few days to say anything (spec: avoid interpreting single data points).
 */
export function trend(points, { minPoints = 3, minDays = 14 } = {}) {
  const pts = points.filter((p) => p.date && n(p.value) != null).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (pts.length < minPoints) return null;
  const span = daysBetween(pts[0].date, pts[pts.length - 1].date);
  if (span < minDays) return null;
  const xs = pts.map((p) => daysBetween(pts[0].date, p.date));
  const ys = pts.map((p) => +p.value);
  const mx = mean(xs), my = mean(ys);
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const slope = sxx ? xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx : 0;
  return { perWeek: slope * 7, first: ys[0], last: ys[ys.length - 1], points: pts.length, days: span };
}

/** Weekly averages of dated values: [{ week, avg, n }]. */
export function weeklyAverages(rows, valueOf = (r) => r.value) {
  const m = new Map();
  for (const r of rows) {
    const v = n(valueOf(r));
    if (v == null || !r.date) continue;
    const w = weekStart(r.date);
    const e = m.get(w) || { sum: 0, n: 0 };
    e.sum += v;
    e.n++;
    m.set(w, e);
  }
  return [...m.entries()].sort().map(([week, e]) => ({ week, avg: e.sum / e.n, n: e.n }));
}

// ---------- strength ----------

const working = (l) => l.done !== false && !l.is_warmup;

/**
 * Per-session history of one exercise: top weight (and its reps), best e1RM, best reps, working
 * sets, volume (kg). bodyweight: reps are the measure (pull ups).
 */
export function exerciseHistory(setLogs, sessionDate, exerciseId) {
  const by = new Map();
  for (const l of setLogs) {
    if (l.exercise_id !== exerciseId || !working(l) || !sessionDate.has(l.session_id)) continue;
    const d = sessionDate.get(l.session_id);
    const w = n(l.weight), r = n(l.reps);
    const e = by.get(d) || { date: d, topWeight: null, topWeightReps: null, bestE1rm: null, bestReps: null, sets: 0, volume: 0 };
    e.sets++;
    if (w != null && r != null) e.volume += w * r;
    if (w != null && (e.topWeight == null || w > e.topWeight || (w === e.topWeight && r > e.topWeightReps))) {
      e.topWeight = w;
      e.topWeightReps = r;
    }
    const est = e1rm(w, r);
    if (est != null && (e.bestE1rm == null || est > e.bestE1rm)) e.bestE1rm = est;
    if (r != null && (e.bestReps == null || r > e.bestReps)) e.bestReps = r;
    by.set(d, e);
  }
  return [...by.values()].sort((a, b) => (a.date < b.date ? -1 : 1)).map((e) => ({ ...e, bestE1rm: round(e.bestE1rm), volume: round(e.volume, 0) }));
}

/**
 * Personal records per exercise: best e1RM, heaviest weight, most reps (any weight).
 * Each record keeps its date. `since`: also list records set on/after that date.
 */
export function personalRecords(setLogs, sessionDate, exercises, since = null) {
  const out = [];
  for (const ex of exercises) {
    const hist = exerciseHistory(setLogs, sessionDate, ex.id);
    if (!hist.length) continue;
    const best = (key) => hist.reduce((a, h) => (h[key] != null && (!a || h[key] > a[key]) ? h : a), null);
    const e = best('bestE1rm'), w = best('topWeight'), r = best('bestReps');
    const rec = {
      exercise_id: ex.id,
      name: ex.name,
      name_he: ex.name_he,
      e1rm: e && { value: e.bestE1rm, date: e.date, weight: e.topWeight, reps: e.topWeightReps },
      weight: w && { value: w.topWeight, date: w.date, reps: w.topWeightReps },
      reps: r && { value: r.bestReps, date: r.date },
      sessions: hist.length,
    };
    rec.recent = since ? ['e1rm', 'weight', 'reps'].filter((k) => rec[k] && rec[k].date >= since && hist.length > 1 && hist[0].date < rec[k].date) : [];
    out.push(rec);
  }
  return out;
}

/**
 * Weekly working sets per muscle with the fractional model: 1 per primary muscle, `secondaryFraction`
 * per secondary muscle. Warm-ups and exercises not counted for volume are skipped.
 * Returns { weeks: [week], muscles: [name], sets: Map(week → { muscle: sets }), excluded: count }.
 */
export function weeklyMuscleSets(setLogs, sessionDate, exercisesById, { secondaryFraction = 0.5, overrides = [] } = {}) {
  // Per-exercise, per-muscle fractions (analytics.json volume.overrides) win over the global fraction.
  const over = new Map(overrides.filter((o) => o && typeof o.fraction === 'number').map((o) => [`${String(o.exercise).toLowerCase()}|${o.muscle}`, o.fraction]));
  const fractionFor = (ex, m) => over.get(`${String(ex.name).toLowerCase()}|${m}`) ?? secondaryFraction;
  const sets = new Map();
  const muscles = new Set();
  let excluded = 0;
  for (const l of setLogs) {
    if (!working(l) || !sessionDate.has(l.session_id)) continue;
    const ex = exercisesById.get(l.exercise_id);
    if (!ex || ex.counts_for_volume === false || !(ex.primary_muscles || []).length) { excluded++; continue; }
    const w = weekStart(sessionDate.get(l.session_id));
    const row = sets.get(w) || {};
    for (const m of ex.primary_muscles) { row[m] = (row[m] || 0) + 1; muscles.add(m); }
    for (const m of ex.secondary_muscles || []) {
      const f = fractionFor(ex, m);
      if ((ex.primary_muscles || []).includes(m) || !f) continue;
      row[m] = (row[m] || 0) + f;
      muscles.add(m);
    }
    sets.set(w, row);
  }
  const weeks = [...sets.keys()].sort();
  const total = (m) => weeks.reduce((a, w) => a + (sets.get(w)[m] || 0), 0);
  return { weeks, muscles: [...muscles].sort((a, b) => total(b) - total(a)), sets, excluded };
}

/** Working sets (counted for volume) and tonnage per week. */
export function weeklyVolume(setLogs, sessionDate, exercisesById) {
  const m = new Map();
  for (const l of setLogs) {
    if (!working(l) || !sessionDate.has(l.session_id)) continue;
    const ex = exercisesById.get(l.exercise_id);
    if (ex && ex.counts_for_volume === false) continue;
    const w = weekStart(sessionDate.get(l.session_id));
    const e = m.get(w) || { week: w, sets: 0, kg: 0 };
    e.sets++;
    if (n(l.weight) != null && n(l.reps) != null) e.kg += +l.weight * +l.reps;
    m.set(w, e);
  }
  return [...m.values()].sort((a, b) => (a.week < b.week ? -1 : 1)).map((e) => ({ ...e, kg: Math.round(e.kg) }));
}

/**
 * Planned vs completed per week from program items [{ date, status, missing }]. `missing`: planned
 * content the coach has not supplied (not counted). Today's still-open items are not counted.
 */
export function weeklyAdherence(items, today) {
  const m = new Map();
  for (const it of items) {
    // Recovery days are never counted (approved Training week); a day without coach content neither.
    if (it.missing || it.kind === 'recovery' || it.date > today) continue;
    if (it.date === today && it.status !== 'completed') continue;
    const w = weekStart(it.date);
    const e = m.get(w) || { week: w, planned: 0, done: 0 };
    e.planned++;
    if (it.status === 'completed') e.done++;
    m.set(w, e);
  }
  return [...m.values()].sort((a, b) => (a.week < b.week ? -1 : 1)).map((e) => ({ ...e, pct: e.planned ? Math.round((e.done / e.planned) * 100) : null }));
}

// ---------- running ----------

const RUN = ['running', 'trail_running', 'treadmill_running', 'track_running'];

/**
 * One row per run. Watch/file activities first; a manual run log is used only for sessions with no
 * activity (wearable and manual data stay separate — `source` says which).
 * efficiency: metres per minute per heartbeat (speed ÷ HR) — higher = more speed for the same HR.
 */
export function runSeries(activities, sessions) {
  const out = [];
  const covered = new Set();
  for (const a of activities) {
    if (!RUN.includes(a.sport) || !a.local_date) continue;
    if (a.matched_session_id && a.match_status !== 'rejected') covered.add(a.matched_session_id);
    const km = n(a.distance_m) != null ? a.distance_m / 1000 : null;
    const min = n(a.duration_sec) != null ? a.duration_sec / 60 : null;
    out.push(runRow(a.local_date, km, min, n(a.avg_hr), a.source, n(a.recovery_hr), a.id, a.matched_session_id));
  }
  for (const s of sessions) {
    const log = s.run_log;
    if (!log || covered.has(s.id) || s.status !== 'completed') continue;
    const km = n(log.distance_km), min = n(log.duration_min);
    if (km == null && min == null) continue;
    out.push(runRow(s.scheduled_date, km, min, n(log.avg_hr), 'manual', null, null, s.id));
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}
function runRow(date, km, min, hr, source, recoveryHr, activityId, sessionId) {
  const pace = km && min ? Math.round((min * 60) / km) : null;
  const eff = km && min && hr ? round((km * 1000) / min / hr, 2) : null;
  return { date, km: round(km, 2), min: round(min, 1), pace, hr, efficiency: eff, recovery_hr: recoveryHr, source, activity_id: activityId, session_id: sessionId };
}

/** Running km, minutes and runs per week. */
export function weeklyRunning(runs) {
  const m = new Map();
  for (const r of runs) {
    const w = weekStart(r.date);
    const e = m.get(w) || { week: w, km: 0, min: 0, runs: 0 };
    e.km += r.km || 0;
    e.min += r.min || 0;
    e.runs++;
    m.set(w, e);
  }
  return [...m.values()].sort((a, b) => (a.week < b.week ? -1 : 1)).map((e) => ({ ...e, km: round(e.km, 1), min: Math.round(e.min) }));
}

/**
 * Interval consistency per interval session: spread (s/km) between fastest and slowest rep.
 * From watch laps when available (statsFor(session) → intervalStats result), else the manual log.
 */
export function intervalConsistency(sessions, statsFor = () => null) {
  const out = [];
  for (const s of sessions) {
    if (s.status !== 'completed') continue;
    const st = statsFor(s);
    let paces = st?.reps?.map((r) => r.pace_sec_km).filter((x) => x != null) || [];
    let source = st?.reps?.length ? 'watch' : null;
    if (paces.length < 2) {
      paces = (s.run_log?.intervals || []).map((i) => paceSec(i.pace)).filter((x) => x != null);
      source = 'manual';
    }
    if (paces.length < 2) continue;
    out.push({ date: s.scheduled_date, reps: paces.length, fastest: Math.min(...paces), slowest: Math.max(...paces),
      spread: Math.max(...paces) - Math.min(...paces), avg: Math.round(mean(paces)), source });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

// ---------- phases ----------

/**
 * Side-by-side phase comparison. series: { key: [{ date, value }] }; each value is averaged within a
 * phase. Phases with no data give null, not 0.
 */
export function phaseComparison(series, programStart, phases) {
  return phases.map((p, i) => {
    const row = { phase: i, name: p.name, name_he: p.name_he };
    for (const [k, list] of Object.entries(series)) {
      const vals = list.filter((x) => phaseIndex(x.date, programStart, phases) === i).map((x) => n(x.value)).filter((v) => v != null);
      row[k] = vals.length ? round(mean(vals), 1) : null;
      row[k + '_n'] = vals.length;
    }
    return row;
  });
}

// ---------- mobility assessments ----------

/**
 * History of one test, grouped by unit (results in different units are never compared).
 * Each entry: { date, left, right, value, asymmetry } — asymmetry = |left − right|.
 */
export function assessmentHistory(rows, testKey) {
  const byUnit = new Map();
  for (const r of rows.filter((x) => x.test_key === testKey).sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const l = n(r.left_value), rt = n(r.right_value);
    const list = byUnit.get(r.unit || '') || [];
    list.push({ date: r.date, id: r.id, left: l, right: rt, value: n(r.value), pain: !!r.pain, notes: r.notes || '',
      asymmetry: l != null && rt != null ? round(Math.abs(l - rt), 1) : null, measured_by: r.measured_by });
    byUnit.set(r.unit || '', list);
  }
  return byUnit;
}

// ---------- challenges ----------

/**
 * Progress of a challenge. Habit: count per week (days ticked, or what auto_source counts) against
 * days_per_week. Measure: latest value against baseline and target.
 * sources: { habitLogs, sessions (completed workouts), batches (meal prep), runs (runSeries) }.
 */
export function challengeProgress(c, { habitLogs = [], sessions = [], batches = [], runs = [] }, today) {
  const end = c.end_date && c.end_date < today ? c.end_date : today;
  if (c.kind === 'measure') {
    const vals = habitLogs.filter((h) => h.challenge_id === c.id && n(h.value) != null && h.date >= c.start_date && h.date <= end)
      .sort((a, b) => (a.date < b.date ? -1 : 1));
    const latest = vals.length ? +vals[vals.length - 1].value : null;
    const base = n(c.baseline_value) ?? (vals.length ? +vals[0].value : null);
    const target = n(c.target_value);
    const frac = latest != null && base != null && target != null && target !== base ? Math.max(0, Math.min(1, (latest - base) / (target - base))) : null;
    return { kind: 'measure', latest, baseline: base, target, fraction: frac, entries: vals.map((v) => ({ date: v.date, value: +v.value })),
      met: frac != null && frac >= 1 };
  }
  const dates = new Set();
  if (c.auto_source === 'workouts') sessions.filter((s) => s.status === 'completed').forEach((s) => dates.add(s.scheduled_date));
  else if (c.auto_source === 'meal_prep') batches.forEach((b) => dates.add(b.prepared_on));
  else if (c.auto_source === 'runs') runs.forEach((r) => dates.add(r.date));
  else habitLogs.filter((h) => h.challenge_id === c.id && h.done !== false).forEach((h) => dates.add(h.date));
  const target = n(c.days_per_week);
  const weeks = [];
  for (let w = weekStart(c.start_date); w <= end; w = addDays(w, 7)) {
    let count = 0;
    for (let i = 0; i < 7; i++) {
      const d = addDays(w, i);
      if (d >= c.start_date && d <= end && dates.has(d)) count++;
    }
    weeks.push({ week: w, count, target, met: target != null ? count >= target : null, current: w === weekStart(today) });
  }
  // The current week is still open: it is shown but not counted as missed.
  const closed = weeks.filter((w) => !w.current || w.met);
  return { kind: 'habit', weeks, weeksMet: closed.filter((w) => w.met).length, weeksCounted: closed.length, doneToday: dates.has(today) };
}

/** Which week's check-in to remind the athlete about on Today: the current week from Friday, the week that just
 *  ended on Sunday. null when it was sent, before the program started, or on other days. */
export function checkinDue(today, sentWeeks, programStart = null) {
  const dow = new Date(t12(today)).getUTCDay();
  const ws = weekStart(today);
  const week = dow >= 5 ? ws : dow === 0 ? addDays(ws, -7) : null;
  if (!week || sentWeeks.has(week)) return null;
  if (programStart && addDays(week, 6) < programStart) return null;
  return week;
}
