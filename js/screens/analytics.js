// Phase 3 — performance analytics: shared Progress navigation, date ranges, and the Training and
// Running analysis screens. All numbers come from js/analytics.js over data the app already stores.
import * as data from '../data.js';
import { ctx, nameOf, showDetailedAnalytics } from '../ctx.js';
import { itemsByDate, planOf } from '../program.js';
import { isoDate, settings } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, toast, num, fmt, lineChart, barChart, mmss, parseMmss, ltr, statusChip } from '../ui.js';
import * as A from '../analytics.js';
import { intervalStats } from '../wearables.js';
import { loadAnalytics, tx, saveProfileSetting } from '../content.js';
import { renderWatchCard } from './watch.js';

const SUB = ['progress', 'progress-training', 'progress-running', 'mobility', 'challenges', 'checkin', 'progress-details'];
/** Sub-navigation shown at the top of every Progress screen. */
export const progressNav = (active) =>
  `<nav class="subnav scroll-x" aria-label="${esc(t('navProgress'))}">${SUB.map((r) =>
    `<a href="#${r}" class="${r === active ? 'on' : ''}" ${r === active ? 'aria-current="page"' : ''}>${esc(t('progTabs')[r])}</a>`).join('')}</nav>`;

export const ms = (iso) => new Date(iso + 'T12:00:00').getTime();
export const shortDate = (iso) => fmtDate(iso, { day: 'numeric', month: 'short' });
export const fmtX = (x) => shortDate(isoDate(new Date(x)));

/** The selected range from ?r=, with the program's phases as extra choices. */
export function rangeOf(params) {
  const b = ctx.bundle;
  const key = params.get('r') || 'all';
  const range = A.dateRange(key, { today: isoDate(), programStart: b?.program?.start_date, phases: b?.phases || [] });
  return { key, range };
}
export function rangeNav(route, key, extra = '') {
  const phases = ctx.bundle?.phases || [];
  const opts = [['4w', t('range4w')], ['12w', t('range12w')], ['all', t('rangeAll')], ...phases.map((p, i) => [`p${i + 1}`, nameOf(p)])];
  return `<div class="chips scroll-x range" role="group" aria-label="${esc(t('dateRange'))}">${opts.map(([k, label]) =>
    `<a class="chip ${k === key ? 'on' : ''}" href="#${route}?r=${k}${extra}">${esc(label)}</a>`).join('')}</div>`;
}

/** Program items as [{ date, status, missing, kind }] (missing = content not supplied, not counted). */
export async function programItems(from, to) {
  const b = ctx.bundle;
  if (!b?.program?.start_date) return [];
  const start = from > b.program.start_date ? from : b.program.start_date;
  if (start > to) return [];
  const map = await itemsByDate(b, start, to);
  return [...map.values()].flat().map((i) => ({
    date: i.date,
    status: i.session?.status || 'planned',
    missing: i.template?.kind === 'recovery' && i.template.status === 'missing',
    kind: i.template?.kind || null,
  }));
}

/** A sentence about a trend — or that there is not enough data for one (spec: no single-point verdicts). */
export function trendLine(points, cfg, unit, { fmtV = (v) => fmt(Math.abs(v)), better = null } = {}) {
  const tr = A.trend(points, cfg);
  if (!tr) return `<p class="small muted trend">${esc(t('trendNotEnough', cfg?.minPoints ?? 3))}</p>`;
  const flat = Math.abs(tr.perWeek) < 1e-9;
  const dir = flat ? 'flat' : tr.perWeek > 0 ? 'up' : 'down';
  return `<p class="small trend ${better && !flat ? (dir === better ? 'good' : '') : ''}">${esc(t('trendPerWeek')[dir])} ${flat ? '' : ltr(`${fmtV(tr.perWeek)}${unit}`)}
    <span class="muted">· ${esc(t('trendBasis', tr.points, Math.round(tr.days / 7)))}</span></p>`;
}

const exercisesById = () => new Map((ctx.bundle?.exercises || []).map((e) => [e.id, e]));
// Each key lift by its current name and the name it had before the program update of 12 Dec 2026 (same exercise).
const KEY_LIFTS = [['Bench Press', 'Barbell Bench Press'], ['Conventional Deadlift'], ['Pull-up', 'Pull Ups']];

// ---------- Training ----------

export async function renderTrainingAnalytics(params) {
  const uid = data.userId();
  const detailed = showDetailedAnalytics();
  const today = isoDate();
  const { key, range } = rangeOf(params);
  const [setLogs, sessions, cfg] = await Promise.all([
    data.list('set_logs', { athlete_id: uid, done: true }),
    data.list('workout_sessions', { athlete_id: uid }),
    loadAnalytics(),
  ]);
  const inR = sessions.filter((s) => A.inRange(s.scheduled_date, range));
  const sessionDate = new Map(inR.map((s) => [s.id, s.scheduled_date]));
  const allDates = new Map(sessions.map((s) => [s.id, s.scheduled_date]));
  const exById = exercisesById();
  const exercises = ctx.bundle?.exercises || [];
  const fraction = ctx.profile?.settings?.secondary_fraction ?? cfg.volume.secondary_fraction;

  const items = await programItems(range.from, range.to > today ? today : range.to);
  const adherence = A.weeklyAdherence(items, today);
  const done = adherence.reduce((a, w) => a + w.done, 0), planned = adherence.reduce((a, w) => a + w.planned, 0);
  const volume = A.weeklyVolume(setLogs, sessionDate, exById);
  const muscle = A.weeklyMuscleSets(setLogs, sessionDate, exById, { secondaryFraction: fraction, overrides: cfg.volume.overrides || [] });

  // Exercise progression (all-time history; the range only trims the chart).
  const keyIds = KEY_LIFTS.map((names) => exercises.find((e) => names.includes(e.name))?.id).filter(Boolean);
  const loggedIds = [...new Set(setLogs.map((l) => l.exercise_id).filter((id) => id && exById.get(id)?.counts_for_volume !== false))];
  const chosen = params.get('ex') || keyIds.find((id) => loggedIds.includes(id)) || loggedIds[0] || keyIds[0];
  const ex = exById.get(chosen);
  const bodyweight = ex && /pull[- ]?ups?|chin[- ]?ups?|מתח/i.test(ex.name);
  const hist = chosen ? A.exerciseHistory(setLogs, allDates, chosen).filter((h) => A.inRange(h.date, range)) : [];
  const metric = bodyweight ? 'bestReps' : 'bestE1rm';
  const pts = hist.filter((h) => h[metric] != null).map((h) => ({ x: ms(h.date), y: h[metric], date: h.date, value: h[metric] }));
  const topPts = hist.filter((h) => h.topWeight != null).map((h) => ({ x: ms(h.date), y: h.topWeight }));
  const repPts = hist.filter((h) => h.topWeightReps != null).map((h) => ({ x: ms(h.date), y: h.topWeightReps }));
  const prs = A.personalRecords(setLogs, allDates, exercises.filter((e) => loggedIds.includes(e.id)), A.addDays(today, -13));
  const weekLabel = (w) => fmtDate(w, { day: 'numeric', month: 'numeric' });
  const lastWeeks = muscle.weeks.slice(-6);

  main().innerHTML = `
    ${progressNav('progress-training')}
    <header class="page-head"><h1>${esc(t('trainingAnalytics'))}</h1></header>
    ${rangeNav('progress-training', key, chosen ? `&ex=${chosen}` : '')}

    <section class="card stat-cards">
      <div><small class="muted">${esc(t('adherence'))}</small><b>${planned ? Math.round((done / planned) * 100) + '%' : '–'}</b>
        <span class="small muted">${ltr(`${done}/${planned}`)} ${esc(t('workoutsDone'))}</span></div>
      <div><small class="muted">${esc(t('setsPerWeek'))}</small><b>${volume.length ? fmt(volume.reduce((a, w) => a + w.sets, 0) / volume.length) : '–'}</b>
        <span class="small muted">${esc(t('workingSetsOnly'))}</span></div>
    </section>

    <section class="card" id="freq">
      <h2>${esc(t('workoutFrequency'))}</h2>
      ${adherence.length ? barChart(adherence.slice(-12).map((w) => ({ label: weekLabel(w.week), value: w.done, max: w.planned }))) +
        `<p class="small muted">${esc(t('freqNote'))}</p>` : `<p class="muted small">${esc(t('noDataRange'))}</p>`}
    </section>

    <section class="card" id="ex-progress">
      <h2>${esc(t('exerciseProgression'))}</h2>
      <select id="ex-pick">${[...new Set([...keyIds, ...loggedIds])].map((id) => {
        const e = exById.get(id);
        return e ? `<option value="${id}" ${id === chosen ? 'selected' : ''}>${esc(nameOf(e))}</option>` : '';
      }).join('')}</select>
      ${pts.length ? `<h3 class="sub">${esc(bodyweight ? t('bestReps') : t('bestE1rm'))}</h3>
        <p class="small">${esc(t('latest'))}: <b id="ex-latest">${ltr(`${fmt(pts[pts.length - 1].value)}${bodyweight ? '' : ' kg'}`)}</b> · ${esc(shortDate(pts[pts.length - 1].date))}</p>
        ${lineChart([{ points: pts, cls: 'accent' }], { fmtX }) || `<p class="muted small">${esc(t('needTwoPoints'))}</p>`}
        ${trendLine(pts, { minPoints: cfg.trend.min_points, minDays: cfg.trend.min_days }, bodyweight ? '' : ' kg', { better: 'up' })}` : `<p class="muted small">${esc(t('strengthEmpty'))}</p>`}
      ${detailed && !bodyweight && topPts.length >= 2 ? `<h3 class="sub">${esc(t('topSetWeight'))}</h3>${lineChart([{ points: topPts, cls: 'accent' }], { fmtX, height: 120 })}` : ''}
      ${detailed && repPts.length >= 2 ? `<h3 class="sub">${esc(t('repsAtTopSet'))}</h3>${lineChart([{ points: repPts, cls: 'protein' }], { fmtX, height: 110 })}` : ''}
      ${detailed && hist.length ? `<div class="table-wrap"><table class="items" id="ex-history"><thead><tr><th>${esc(t('date'))}</th><th>${esc(t('topSet'))}</th><th>${esc(t('sets'))}</th><th>${esc(bodyweight ? t('reps') : 'e1RM')}</th></tr></thead>
        <tbody>${[...hist].reverse().slice(0, 8).map((h) => `<tr><td>${esc(shortDate(h.date))}</td><td dir="ltr">${h.topWeight != null ? `${fmt(h.topWeight)}×${h.topWeightReps ?? '–'}` : `${h.bestReps ?? '–'}`}</td>
          <td>${h.sets}</td><td dir="ltr">${bodyweight ? h.bestReps ?? '–' : h.bestE1rm != null ? fmt(h.bestE1rm) : '–'}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${!bodyweight && pts.length ? `<p class="muted small">${esc(t('e1rmNote'))}</p>` : ''}
    </section>

    <section class="card" id="prs">
      <h2>${esc(t('personalRecords'))}</h2>
      ${prs.length ? `<ul class="pr-list">${prs.map((p) => `<li>
          <a href="#progress-training?r=${key}&ex=${p.exercise_id}" class="grow"><b>${esc(nameOf(p))}</b>
            <span class="small muted">${[
              p.e1rm ? `${t('e1rmShort')} ${ltr(fmt(p.e1rm.value))} (${esc(shortDate(p.e1rm.date))})` : '',
              p.weight ? `${t('heaviest')} ${ltr(`${fmt(p.weight.value)}×${p.weight.reps}`)}` : '',
              p.reps ? `${t('mostReps')} ${p.reps.value}` : '',
            ].filter(Boolean).join(' · ')}</span></a>
          ${p.recent.length ? `<span class="tag">${esc(t('newPr'))}</span>` : ''}</li>`).join('')}</ul>`
        : `<p class="muted small">${esc(t('strengthEmpty'))}</p>`}
    </section>

    ${detailed ? `<section class="card" id="muscle-sets">
      <h2>${esc(t('setsPerMuscle'))} ${statusChip(cfg.volume.status)}</h2>
      ${lastWeeks.length ? `<div class="table-wrap"><table class="heat" dir="ltr"><thead><tr><th></th>${lastWeeks.map((w) => `<th>${esc(weekLabel(w))}</th>`).join('')}</tr></thead>
        <tbody>${muscle.muscles.map((m) => {
          const vals = lastWeeks.map((w) => muscle.sets.get(w)[m] || 0);
          const top = Math.max(...muscle.muscles.flatMap((mm) => lastWeeks.map((w) => muscle.sets.get(w)[mm] || 0)), 1);
          return `<tr><th>${esc(muscleName(m, cfg))}</th>${vals.map((v) => `<td style="--a:${(v / top).toFixed(2)}">${v ? fmt(v) : ''}</td>`).join('')}</tr>`;
        }).join('')}</tbody></table></div>` : `<p class="muted small">${esc(t('noDataRange'))}</p>`}
      <p class="small muted">${esc(tx(cfg.volume.note))}</p>
      <form class="inline-form" id="fraction-form">
        <label class="field grow"><span>${esc(t('secondaryFraction'))}</span>
          <input name="f" type="number" inputmode="decimal" min="0" max="1" step="0.05" value="${fraction}"></label>
        <button class="btn small secondary" type="submit">${esc(t('save'))}</button>
      </form>
    </section>

    ` : ''}

    ${detailed ? `<section class="card" id="volume">
      <h2>${esc(t('weeklyVolume'))}</h2>
      ${volume.length ? barChart(volume.slice(-12).map((w) => ({ label: weekLabel(w.week), value: w.sets }))) +
        `<p class="small muted">${esc(t('volumeKgNote', fmt(volume.reduce((a, w) => a + w.kg, 0) / volume.length, 0)))}</p>` : `<p class="muted small">${esc(t('noDataRange'))}</p>`}
    </section>` : ''}`;

  document.getElementById('ex-pick')?.addEventListener('change', (e) => (location.hash = `#progress-training?r=${key}&ex=${e.target.value}`));
  document.getElementById('fraction-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Math.max(0, Math.min(1, num(e.target.f.value)));
    await saveProfileSetting('secondary_fraction', f);
    toast(t('saved'));
    ctx.rerender();
  });
}

export const muscleName = (m, cfg) => (settings.lang === 'he' && cfg.muscles?.[m] ? cfg.muscles[m] : m.charAt(0).toUpperCase() + m.slice(1));

// ---------- Running ----------

export async function renderRunningAnalytics(params) {
  const uid = data.userId();
  const detailed = showDetailedAnalytics();
  const today = isoDate();
  const { key, range } = rangeOf(params);
  const [activities, sessions, measurements, cfg] = await Promise.all([
    data.list('activities', { athlete_id: uid }),
    data.list('workout_sessions', { athlete_id: uid }),
    data.list('measurements', { athlete_id: uid, kind: 'run_3k_sec' }, 'date'),
    loadAnalytics(),
  ]);
  const runs = A.runSeries(activities, sessions).filter((r) => A.inRange(r.date, range));
  const weekly = A.weeklyRunning(runs);
  const tplById = new Map((ctx.bundle?.templates || []).map((x) => [x.id, x]));
  const actBySession = new Map(activities.filter((a) => a.matched_session_id && a.match_status !== 'rejected').map((a) => [a.matched_session_id, a]));
  const intervalSessions = sessions.filter((s) => tplById.get(s.workout_id)?.kind === 'run_intervals' && A.inRange(s.scheduled_date, range));
  const consistency = A.intervalConsistency(intervalSessions, (s) => {
    const a = actBySession.get(s.id);
    return a ? intervalStats(a, planOf(ctx.bundle, tplById.get(s.workout_id), s.original_date || s.scheduled_date)) : null;
  });
  const runs3k = measurements.filter((m) => A.inRange(m.date, range));
  const tcfg = { minPoints: cfg.trend.min_points, minDays: cfg.trend.min_days };
  const pace = runs.filter((r) => r.pace).map((r) => ({ x: ms(r.date), y: r.pace, date: r.date, value: r.pace }));
  const hr = runs.filter((r) => r.hr).map((r) => ({ x: ms(r.date), y: r.hr }));
  const eff = runs.filter((r) => r.efficiency).map((r) => ({ x: ms(r.date), y: r.efficiency, date: r.date, value: r.efficiency }));
  const rec = runs.filter((r) => r.recovery_hr != null).map((r) => ({ x: ms(r.date), y: r.recovery_hr, date: r.date, value: r.recovery_hr }));
  const totKm = runs.reduce((a, r) => a + (r.km || 0), 0), totMin = runs.reduce((a, r) => a + (r.min || 0), 0);
  const weekLabel = (w) => fmtDate(w, { day: 'numeric', month: 'numeric' });

  main().innerHTML = `
    ${progressNav('progress-running')}
    <header class="page-head"><h1>${esc(t('runningAnalytics'))}</h1></header>
    ${rangeNav('progress-running', key)}

    <section class="card stat-cards">
      <div><small class="muted">${esc(t('runs'))}</small><b>${runs.length}</b><span class="small muted">${ltr(`${fmt(totKm)} km`)}</span></div>
      <div><small class="muted">${esc(t('avgPace'))}</small><b dir="ltr">${totKm ? mmss(Math.round((totMin * 60) / totKm)) : '–'}</b>
        <span class="small muted">${ltr(`${Math.round(totMin)} min`)}</span></div>
    </section>

    <section class="card" id="run-weekly">
      <h2>${esc(t('weeklyDistance'))}</h2>
      ${weekly.length ? barChart(weekly.slice(-12).map((w) => ({ label: weekLabel(w.week), value: w.km, cls: 'protein' }))) : `<p class="muted small">${esc(t('noRunsYet'))}</p>`}
    </section>

    <section class="card" id="run-pace">
      <h2>${esc(t('paceTrend'))}</h2>
      ${lineChart([{ points: pace, cls: 'accent' }], { fmtX, fmtY: (v) => mmss(Math.round(v)) }) || `<p class="muted small">${esc(t('needTwoPoints'))}</p>`}
      ${pace.length ? trendLine(pace, tcfg, ' /km', { fmtV: (v) => `${Math.round(Math.abs(v))} s`, better: 'down' }) : ''}
      ${detailed && hr.length >= 2 ? `<h3 class="sub">${esc(t('avgHr'))}</h3>${lineChart([{ points: hr, cls: 'protein' }], { fmtX, height: 110 })}` : ''}
      <p class="small muted">${esc(t('paceMixNote'))}</p>
    </section>

    ${detailed ? `<section class="card" id="run-efficiency">
      <h2>${esc(t('runEfficiency'))}</h2>
      ${lineChart([{ points: eff, cls: 'accent' }], { fmtX }) || `<p class="muted small">${esc(t('efficiencyNeedsHr'))}</p>`}
      ${eff.length ? trendLine(eff, tcfg, '', { fmtV: (v) => fmt(Math.abs(v), 2), better: 'up' }) : ''}
      <p class="small muted">${esc(t('efficiencyNote'))}</p>
    </section>

    <section class="card" id="interval-consistency">
      <h2>${esc(t('intervalConsistency'))}</h2>
      ${consistency.length ? `${barChart(consistency.slice(-10).map((c) => ({ label: shortDate(c.date), value: c.spread, cls: 'accent' })), { fmtV: (v) => `${v}s` })}
        <p class="small muted">${esc(t('spreadNote'))}</p>` : `<p class="muted small">${esc(t('noIntervalsYet'))}</p>`}
    </section>

    <section class="card" id="hr-recovery">
      <h2>${esc(t('hrRecovery'))}</h2>
      ${rec.length ? `${lineChart([{ points: rec, cls: 'good' }], { fmtX }) || `<p class="small">${esc(t('recoveryHr'))}: <b>${ltr(`−${rec[0].y}`)}</b></p>`}
        ${trendLine(rec, tcfg, ' bpm', { better: 'up' })}` : `<p class="muted small">${esc(t('hrRecoveryNeedsWatch'))}</p>`}
    </section>

    ` : ''}

    <section class="card">
      <h2>${esc(t('run3k'))}</h2>
      <form class="inline-form" id="run-form">
        <input name="v" placeholder="15:00" required pattern="\\d{1,2}:[0-5]\\d" dir="ltr">
        <button class="btn primary" type="submit">${esc(t('save'))}</button>
      </form>
      ${runs3k.length >= 2 ? lineChart([{ points: runs3k.map((r) => ({ x: ms(r.date), y: num(r.value) })), cls: 'accent' }], { fmtX, fmtY: (v) => mmss(Math.round(v)), height: 120 }) : ''}
      ${runs3k.length ? `<div class="mini-list">${runs3k.slice(-6).reverse().map((r) => `<span>${esc(shortDate(r.date))}: <b dir="ltr">${mmss(r.value)}</b></span>`).join('')}</div>` : ''}
      <p class="muted small">${esc(t('run3kNote'))}</p>
    </section>

    <section class="card" id="run-list">
      <h2>${esc(t('runLog'))}</h2>
      ${runs.length ? `<div class="table-wrap"><table class="items" dir="ltr"><thead><tr><th>${esc(t('date'))}</th><th>km</th><th>${esc(t('pace'))}</th><th>${esc(t('hrShort'))}</th><th></th></tr></thead>
        <tbody>${[...runs].reverse().slice(0, 12).map((r) => `<tr><td>${esc(shortDate(r.date))}</td><td>${r.km != null ? fmt(r.km, 2) : '–'}</td><td>${r.pace ? mmss(r.pace) : '–'}</td><td>${r.hr ?? '–'}</td>
          <td><span class="source-chip">${esc(t('sources')[r.source] || r.source)}</span></td></tr>`).join('')}</tbody></table></div>` : `<p class="muted small">${esc(t('noRunsYet'))}</p>`}
    </section>

    <section class="card" id="watch-card"></section>`;

  renderWatchCard(document.getElementById('watch-card'));
  document.getElementById('run-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const sec = parseMmss(e.target.v.value);
    if (sec == null) return;
    await data.save('measurements', { date: today, kind: 'run_3k_sec', value: sec, unit: 's', source: 'manual', notes: '' });
    toast(t('saved'));
    ctx.rerender();
  });
}

