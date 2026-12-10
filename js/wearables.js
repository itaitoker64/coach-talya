// Wearable data: matching recorded activities to planned workouts, interval statistics, TCX file import,
// and the weekly coaching report. Pure functions (unit-tested in tests/unit.mjs).
//
// Principle: the athlete does not type what the watch measured. Every number here comes from an
// activity / metric row that carries its own source; anything not measured is null, never estimated.

// Which recorded sports can be the planned workout of each kind.
const SPORTS = {
  run_intervals: ['running', 'treadmill_running', 'track_running', 'trail_running'],
  run_easy: ['running', 'treadmill_running', 'track_running', 'trail_running'],
  strength: ['strength_training', 'training', 'fitness_equipment', 'hiit', 'other'],
  hybrid: ['strength_training', 'training', 'fitness_equipment', 'hiit', 'other', 'running'],
  recovery: ['yoga', 'mobility', 'pilates', 'breathwork', 'walking', 'other'],
};
export const sportFits = (kind, sport) => (SPORTS[kind] || []).includes(normSport(sport));

/** Garmin / TCX sport names → one vocabulary. */
export function normSport(s) {
  const x = String(s || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (['run', 'running', 'street_running'].includes(x)) return 'running';
  if (x === 'biking' || x === 'cycling') return 'cycling';
  if (x.includes('strength')) return 'strength_training';
  return x || 'other';
}

const dayDiff = (a, b) => Math.round((Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 86400000);

/**
 * Score of an activity against one planned item ({ date, template: {kind, run_plan}, plan (that week's run plan), plannedSec }).
 * null = cannot be this workout.
 */
export function matchScore(activity, item) {
  const kind = item.template?.kind;
  if (!kind || !sportFits(kind, activity.sport)) return null;
  const dd = Math.abs(dayDiff(activity.local_date, item.date));
  if (dd > 1) return null;
  let score = dd === 0 ? 60 : 25;
  if (item.plannedSec && activity.duration_sec) {
    const r = activity.duration_sec / item.plannedSec;
    if (r > 0.75 && r < 1.33) score += 20;
    else if (r > 0.5 && r < 2) score += 8;
  }
  const plan = item.plan || item.template?.run_plan;
  const n = plan?.intervals;
  if (kind === 'run_intervals' && n && workLaps(activity.laps || [], plan).length === n) score += 20;
  return score;
}

export const MATCH_THRESHOLD = 60;

/**
 * Assigns each activity to at most one planned item and each item to at most one activity, best
 * scores first. Returns [{ activity, item, score }] for matches ≥ threshold; the rest are unplanned.
 */
export function matchActivities(activities, items, threshold = MATCH_THRESHOLD) {
  const pairs = [];
  for (const a of activities) for (const it of items) {
    const s = matchScore(a, it);
    if (s != null && s >= threshold) pairs.push({ activity: a, item: it, score: s });
  }
  pairs.sort((x, y) => y.score - x.score);
  const usedA = new Set();
  const usedI = new Set();
  const out = [];
  for (const p of pairs) {
    const ik = `${p.item.date}|${p.item.template?.id}`;
    if (usedA.has(p.activity.id) || usedI.has(ik)) continue;
    usedA.add(p.activity.id);
    usedI.add(ik);
    out.push(p);
  }
  return out;
}

// ---------- intervals ----------

/**
 * The work intervals among an activity's laps. Uses the watch's own lap intensity when present
 * ('active' vs 'rest'); otherwise laps whose duration is within 20% of the planned work duration.
 */
export function workLaps(laps, plan) {
  if (!laps.length) return [];
  const flagged = laps.some((l) => l.intensity === 'rest' || l.intensity === 'recovery');
  const near = (l) => plan?.work_sec && Math.abs(l.duration_sec - plan.work_sec) <= plan.work_sec * 0.2;
  if (flagged) {
    const active = laps.filter((l) => l.intensity === 'active');
    // Warm-up and cool-down laps are often 'active' too: keep the ones that look like work reps.
    return plan?.work_sec ? active.filter(near) : active;
  }
  return plan?.work_sec ? laps.filter(near) : [];
}

/** Per-interval pace / HR and consistency (fastest–slowest) from an activity's laps. */
export function intervalStats(activity, plan) {
  const reps = workLaps(activity.laps || [], plan).map((l, i) => ({
    n: i + 1,
    duration_sec: l.duration_sec,
    distance_m: l.distance_m ?? null,
    pace_sec_km: l.distance_m ? Math.round((l.duration_sec / l.distance_m) * 1000) : null,
    avg_hr: l.avg_hr ?? null,
    max_hr: l.max_hr ?? null,
    hr_drop: l.hr_drop_60 ?? null,
  }));
  const paces = reps.map((r) => r.pace_sec_km).filter((x) => x != null);
  return {
    reps,
    planned: plan?.intervals ?? null,
    spread_sec: paces.length >= 2 ? Math.max(...paces) - Math.min(...paces) : null,
    recovery_hr: activity.recovery_hr ?? null,
  };
}

// ---------- TCX import ----------

const tag = (xml, name) => {
  const m = new RegExp(`<(?:\\w+:)?${name}[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`).exec(xml);
  return m ? m[1].trim() : null;
};
const numTag = (xml, name) => {
  const v = tag(xml, name);
  const n = v == null ? NaN : parseFloat(v.replace(/<[^>]+>/g, ''));
  return Number.isFinite(n) ? n : null;
};
const hrIn = (xml, name) => {
  const block = tag(xml, name);
  return block == null ? null : numTag(block, 'Value');
};

/** Local calendar date (YYYY-MM-DD) of a timestamp, in the device's time zone. */
const localDate = (iso) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

/**
 * Reads a Garmin TCX export into an activity row (source 'file'). Laps keep the watch's intensity.
 * recovery_hr: heart-rate drop in the 60 s after the last work lap, when the file has the samples.
 */
export function parseTcx(xml) {
  const act = /<(?:\w+:)?Activity\s+Sport="([^"]*)"[\s\S]*?<\/(?:\w+:)?Activity>/.exec(xml);
  if (!act) throw new Error('not-tcx');
  const body = act[0];
  const id = tag(body, 'Id');
  const lapRe = /<(?:\w+:)?Lap\s+StartTime="([^"]+)"[^>]*>([\s\S]*?)<\/(?:\w+:)?Lap>/g;
  const laps = [];
  const points = [];
  let m;
  const t0 = Date.parse(id || '');
  while ((m = lapRe.exec(body))) {
    const lx = m[2];
    const start = Date.parse(m[1]);
    const intensity = (tag(lx, 'Intensity') || '').toLowerCase();
    laps.push({
      index: laps.length + 1,
      start_offset_sec: Number.isFinite(t0) ? Math.round((start - t0) / 1000) : null,
      duration_sec: numTag(lx, 'TotalTimeSeconds'),
      distance_m: numTag(lx, 'DistanceMeters'),
      avg_hr: hrIn(lx, 'AverageHeartRateBpm'),
      max_hr: hrIn(lx, 'MaximumHeartRateBpm'),
      avg_pace_sec_km: null,
      intensity: intensity === 'resting' ? 'rest' : intensity || null,
    });
    const tpRe = /<(?:\w+:)?Trackpoint>([\s\S]*?)<\/(?:\w+:)?Trackpoint>/g;
    let p;
    while ((p = tpRe.exec(lx))) {
      const time = Date.parse(tag(p[1], 'Time'));
      const hr = hrIn(p[1], 'HeartRateBpm');
      if (Number.isFinite(time) && hr != null) points.push({ time, hr });
    }
  }
  if (!laps.length) throw new Error('no-laps');
  for (const l of laps) if (l.distance_m && l.duration_sec) l.avg_pace_sec_km = Math.round((l.duration_sec / l.distance_m) * 1000);
  const duration = laps.reduce((a, l) => a + (l.duration_sec || 0), 0);
  const distance = laps.reduce((a, l) => a + (l.distance_m || 0), 0);
  const hrLaps = laps.filter((l) => l.avg_hr != null && l.duration_sec);
  const avgHr = hrLaps.length ? Math.round(hrLaps.reduce((a, l) => a + l.avg_hr * l.duration_sec, 0) / hrLaps.reduce((a, l) => a + l.duration_sec, 0)) : null;
  const maxHr = laps.some((l) => l.max_hr != null) ? Math.max(...laps.map((l) => l.max_hr || 0)) : null;

  let recovery = null;
  const lastWork = [...laps].reverse().find((l) => l.intensity === 'active' && l.start_offset_sec != null);
  if (lastWork && points.length && Number.isFinite(t0)) {
    const end = t0 + (lastWork.start_offset_sec + lastWork.duration_sec) * 1000;
    const at = (t) => points.reduce((best, q) => (Math.abs(q.time - t) < Math.abs(best.time - t) ? q : best), points[0]);
    const a = at(end);
    const b = at(end + 60000);
    if (Math.abs(a.time - end) <= 5000 && Math.abs(b.time - end - 60000) <= 5000) recovery = a.hr - b.hr;
  }
  const start = id || laps[0] && new Date(t0).toISOString();
  return {
    source: 'file',
    external_id: id || '',
    sport: normSport(act[1]),
    name: '',
    start_time: new Date(start).toISOString(),
    local_date: localDate(start),
    duration_sec: Math.round(duration),
    moving_sec: null,
    distance_m: Math.round(distance),
    avg_hr: avgHr,
    max_hr: maxHr,
    avg_pace_sec_km: distance ? Math.round((duration / distance) * 1000) : null,
    recovery_hr: recovery,
    laps,
    sync_status: 'synced',
    synced_at: new Date().toISOString(),
  };
}

// ---------- weekly coaching report ----------

const avg = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

/**
 * Summary of one week for the coach. Inputs are plain rows; missing data gives null, not zero.
 * { weekStart, items (planned items with .session / .template), activities, metrics, setLogs,
 *   exercisesById, meals, targets, water, supplementLogs, wellness, today }
 */
export function weeklyReport(w) {
  const today = w.today;
  const due = w.items.filter((i) => i.date <= today && !(i.template?.kind === 'recovery' && i.template?.status === 'missing'));
  const status = (i) => i.session?.status || 'planned';
  const completed = due.filter((i) => status(i) === 'completed').length;
  const skipped = due.filter((i) => status(i) === 'skipped').length;

  const runs = w.activities.filter((a) => ['running', 'treadmill_running', 'track_running', 'trail_running'].includes(normSport(a.sport)));
  const runKm = runs.reduce((s, a) => s + (a.distance_m || 0), 0) / 1000;
  const runSec = runs.reduce((s, a) => s + (a.duration_sec || 0), 0);

  const working = w.setLogs.filter((s) => s.done && !s.is_warmup && w.exercisesById.get(s.exercise_id)?.counts_for_volume !== false);
  const volume = working.reduce((s, x) => s + (x.weight || 0) * (x.reps || 0), 0);

  const metric = (name) => w.metrics.filter((m) => m.metric === name && m.value != null);
  const sources = (name) => [...new Set(metric(name).map((m) => m.source))];

  const days = [...new Set(w.meals.map((m) => m.date))];
  const dayTotals = days.map((d) => {
    const ms = w.meals.filter((m) => m.date === d && !m.nutrition_pending);
    return { date: d, calories: ms.reduce((s, m) => s + (m.calories || 0), 0), protein: ms.reduce((s, m) => s + (m.protein || 0), 0) };
  });
  const proteinTarget = w.targets?.protein ?? null;

  const waterDays = [...new Set(w.water.map((x) => x.date))];
  const rpes = w.items.map((i) => i.session?.rpe).filter((x) => x != null);

  return {
    week_start: w.weekStart,
    training: {
      planned_due: due.length,
      completed,
      skipped,
      adherence_pct: due.length ? Math.round((completed / due.length) * 100) : null,
      session_rpe_avg: avg(rpes),
    },
    running: {
      runs: runs.length,
      km: runs.length ? Math.round(runKm * 10) / 10 : null,
      minutes: runs.length ? Math.round(runSec / 60) : null,
      avg_hr: avg(runs.map((a) => a.avg_hr).filter((x) => x != null)),
      sources: [...new Set(runs.map((a) => a.source))],
    },
    strength: { working_sets: working.length, volume_kg: working.length ? Math.round(volume) : null },
    nutrition: {
      days_logged: days.length,
      avg_calories: avg(dayTotals.map((d) => d.calories)),
      avg_protein: avg(dayTotals.map((d) => d.protein)),
      protein_target: proteinTarget,
      protein_target_days: proteinTarget ? dayTotals.filter((d) => d.protein >= proteinTarget).length : null,
      pending_meals: w.meals.filter((m) => m.nutrition_pending).length,
    },
    hydration: {
      days_logged: waterDays.length,
      avg_ml: waterDays.length ? Math.round(w.water.reduce((s, x) => s + (x.ml || 0), 0) / waterDays.length) : null,
    },
    recovery: {
      resting_hr: avg(metric('resting_hr').map((m) => m.value)),
      hrv_ms: avg(metric('hrv_ms').map((m) => m.value)),
      sleep_h: metric('sleep_sec').length ? Math.round((avg(metric('sleep_sec').map((m) => m.value)) / 3600) * 10) / 10 : null,
      steps: metric('steps').length ? Math.round(avg(metric('steps').map((m) => m.value))) : null,
      sources: [...new Set(['resting_hr', 'hrv_ms', 'sleep_sec', 'steps'].flatMap(sources))],
    },
    subjective: {
      fatigue_avg: avg(w.wellness.map((x) => x.fatigue).filter((x) => x != null)),
      pain_reports: w.wellness.filter((x) => (x.pain || 0) > 0).map((x) => ({ date: x.date, pain: x.pain, area: x.pain_area })),
    },
    supplements: {
      logged_days: new Set(w.supplementLogs.filter((l) => l.taken).map((l) => l.date)).size,
    },
  };
}

const isoAdd = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

/** weeklyReport for several weeks from rows covering all of them (one query per table instead of one per week),
 *  plus the week's average body weight. Weeks after today are not reported. */
export function weeklyReports(weekStarts, w) {
  return weekStarts.filter((ws) => ws <= w.today).map((ws) => {
    const we = isoAdd(ws, 6);
    const inWeek = (d) => !!d && d >= ws && d <= we;
    const items = w.items.filter((i) => inWeek(i.date));
    const sessionIds = new Set(items.map((i) => i.session?.id).filter(Boolean));
    const r = weeklyReport({
      weekStart: ws, today: we < w.today ? we : w.today, items,
      activities: w.activities.filter((a) => inWeek(a.local_date)),
      metrics: w.metrics.filter((m) => inWeek(m.date)),
      setLogs: w.setLogs.filter((x) => sessionIds.has(x.session_id)),
      exercisesById: w.exercisesById,
      meals: w.meals.filter((m) => inWeek(m.date)),
      targets: w.targets,
      water: w.water.filter((x) => inWeek(x.date)),
      supplementLogs: w.supplementLogs.filter((x) => inWeek(x.date)),
      wellness: w.wellness.filter((x) => inWeek(x.date)),
    });
    r.body = { weight_avg: avg(w.weights.filter((m) => inWeek(m.date) && m.value != null).map((m) => Number(m.value))) };
    return r;
  });
}
