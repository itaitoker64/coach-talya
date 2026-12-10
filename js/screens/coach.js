// Phase 4 — the coach's view of one athlete. Everything here is read from what the athlete logged and what the
// watch synced; the coach writes only her feedback (check-in, challenges) and her notes on the weekly report.
// The rest of the app works as usual: a coach's session reads and writes the athlete's rows (data.setActing).
import * as data from '../data.js';
import { ctx, nameOf, targetsOn, refreshBundle } from '../ctx.js';
import { itemsByDate, itemStatus, startOfWeek, weekOf, phaseOf, inProgram, seedProgram, loadTemplate } from '../program.js';
import { planProgramUpdate, hasUpdate } from '../program-update.js';
import { isoDate, addDays } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, icon, toast, fmt, mmss, ltr, ring, sparkBars, statusChip, busy, errorText } from '../ui.js';
import { weeklyReports } from '../wearables.js';
import { loadCheckin, tx } from '../content.js';
import { renderWeeklyReport } from './watch.js';
import { KIND_ICON } from './today.js';

const RUNS = ['running', 'treadmill_running', 'track_running', 'trail_running'];

/** A coach account with no athlete linked yet, or whose athlete has not set up the program. */
export async function renderNoAthlete() {
  const a = ctx.coach?.current;
  main().innerHTML = `
    <header class="page-head"><h1>${esc(t('coachDashboard'))}</h1>${a ? `<p class="muted">${esc(a.display_name || t('athlete'))}</p>` : ''}</header>
    <section class="card empty-state">${icon('coach')}<p>${esc(a ? t('athleteNoProgram') : t('noAthleteLinked'))}</p></section>
    ${a ? `<form class="card" id="coach-setup">
      <label class="field"><span>${esc(t('programStart'))}</span><input name="start" type="date" required value="${startOfWeek(isoDate())}"></label>
      <p class="muted small">${esc(t('programStartHint'))}</p>
      <button class="btn primary block" type="submit">${esc(t('startProgram'))}</button>
    </form>` : ''}`;
  // With a coach linked, the coach sets the program up (the athlete's own setup screen waits for her).
  const form = document.getElementById('coach-setup');
  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(form.querySelector('button'), t('saving'), async () => {
      try {
        await seedProgram(form.start.value);
        await refreshBundle();
        location.hash = '#coach';
        ctx.rerender();
      } catch (err) {
        toast(errorText(err), true);
      }
    });
  });
}

const activityLine = (a) => `${esc(t('sports')[a.sport] || a.sport)} · ${ltr([
  a.duration_sec ? mmss(a.duration_sec) : '',
  a.distance_m ? `${fmt(a.distance_m / 1000, 2)} km` : '',
  a.avg_pace_sec_km && RUNS.includes(a.sport) ? `${mmss(a.avg_pace_sec_km)}/km` : '',
  a.avg_hr ? `${Math.round(a.avg_hr)} bpm` : '',
].filter(Boolean).join(' · '))}`;

export async function renderCoach(params) {
  const athlete = ctx.coach?.current;
  if (!athlete || !ctx.bundle) return renderNoAthlete();
  const uid = data.userId();
  const b = ctx.bundle;
  const today = isoDate();
  const thisWeek = startOfWeek(today);
  const week = params.get('w') && params.get('w') <= thisWeek ? startOfWeek(params.get('w')) : thisWeek;
  const weekEnd = addDays(week, 6);
  const range = { gte: week, lte: weekEnd };
  const [byDate, activities, checkins, challenges, reports, doc, wellness] = await Promise.all([
    itemsByDate(b, week, weekEnd),
    data.list('activities', { athlete_id: uid, local_date: range }, 'start_time'),
    data.list('weekly_checkins', { athlete_id: uid, week_start: week }),
    data.list('challenges', { athlete_id: uid, status: 'active' }, 'start_date'),
    data.list('weekly_reports', { athlete_id: uid, week_start: week }),
    loadCheckin(),
    data.list('wellness_logs', { athlete_id: uid, date: range }),
  ]);
  const wellBySession = new Map(wellness.filter((w) => w.session_id).map((w) => [w.session_id, w]));
  const pains = wellness.filter((w) => (w.pain || 0) > 0);
  const items = [...byDate.values()].flat().sort((x, y) => (x.date < y.date ? -1 : 1));
  const checkin = checkins.find((c) => c.submitted_at) || null;
  const report = reports[0] || null;
  const bySession = new Map(activities.filter((a) => a.matched_session_id).map((a) => [a.matched_session_id, a]));
  const unplanned = activities.filter((a) => !a.matched_session_id);
  const pw = inProgram(b.program, today) ? weekOf(b.program, week) : null;
  const phase = pw ? phaseOf(b.phases, pw) : null;
  const skipped = items.filter((i) => itemStatus(i) === 'skipped');
  const missed = items.filter((i) => i.date < today && itemStatus(i) === 'planned' && !(i.template?.kind === 'recovery' && i.template?.status === 'missing'));

  // A newer program file than the athlete's program: the coach reviews and applies it on the Training screen.
  const tpl = await loadTemplate().catch(() => null);
  const update = tpl && hasUpdate(planProgramUpdate(b, tpl));

  // What needs the coach: facts from the logs, no thresholds of our own.
  const flags = [
    update ? ['#training', t('flagProgramUpdate')] : null,
    checkin && !checkin.coach_reviewed_at ? [`#coach-checkin`, t('flagCheckinWaiting')] : null,
    pains.length ? ['#coach-week', t('flagPain', pains.length)] : null,
    !checkin && week < thisWeek ? [null, t('flagNoCheckin')] : null,
    skipped.length ? [null, t('flagSkipped', skipped.length)] : null,
    missed.length ? [null, t('flagMissed', missed.length)] : null,
    unplanned.length ? [null, t('flagUnplanned', unplanned.length)] : null,
  ].filter(Boolean);

  const scaleQs = doc.questions.filter((q) => q.type === 'scale');
  const textQs = doc.questions.filter((q) => q.type === 'text');

  main().innerHTML = `
    <header class="page-head"><h1>${esc(t('coachDashboard'))}</h1>
      <p class="muted">${esc(athlete.display_name || t('athlete'))}${pw ? ` · ${esc(t('weekN', pw, b.program.weeks))}${phase ? ` · ${esc(nameOf(phase))}` : ''}` : ''}</p>
      ${ctx.coach.athletes.length > 1 ? `<div class="chips">${ctx.coach.athletes.map((a) =>
        `<button class="chip ${a.id === athlete.id ? 'on' : ''}" data-athlete="${a.id}">${esc(a.display_name || t('athlete'))}</button>`).join('')}</div>` : ''}
      <div class="week-nav">
        <a class="icon-btn" href="#coach?w=${addDays(week, -7)}" aria-label="${esc(t('prevWeek'))}">${icon(document.dir === 'rtl' ? 'chevronR' : 'chevronL')}</a>
        <b>${esc(t('weekOf', fmtDate(week, { day: 'numeric', month: 'short' })))}</b>
        ${week < thisWeek ? `<a class="icon-btn" href="#coach?w=${addDays(week, 7)}" aria-label="${esc(t('nextWeek'))}">${icon(document.dir === 'rtl' ? 'chevronL' : 'chevronR')}</a>` : '<span class="icon-btn"></span>'}
      </div></header>

    <section class="card coach-hero" id="coach-hero" aria-busy="true"><div class="skeleton"></div></section>

    <section class="card" id="coach-flags">
      <h2>${esc(t('needsAttention'))}</h2>
      ${flags.length ? `<ul class="flag-list">${flags.map(([href, txt]) => `<li>${href ? `<a class="link" href="${href}">${esc(txt)}</a>` : esc(txt)}</li>`).join('')}</ul>`
        : `<p class="muted small">${esc(t('nothingOpen'))}</p>`}
    </section>

    <section class="card" id="coach-week">
      <h2>${esc(t('weekWorkouts'))}</h2>
      ${items.length ? `<ul class="coach-workouts">${items.map((i) => {
        const st = itemStatus(i);
        const a = i.session && bySession.get(i.session.id);
        return `<li><span class="kind-icon kind-${esc(i.template?.kind || 'strength')}">${icon(KIND_ICON[i.template?.kind] || 'training')}</span>
          <span class="grow"><b>${esc(i.template ? nameOf(i.template) : i.session?.workout_name || '')} ${statusChip(i.template?.status)}</b>
            <small class="muted">${esc(fmtDate(i.date, { weekday: 'short', day: 'numeric', month: 'numeric' }))}${i.session?.rpe != null ? ` · ${ltr(`RPE ${fmt(i.session.rpe)}`)}` : ''}</small>
            ${a ? `<small><span class="source-chip">${esc(t('sources')[a.source] || a.source)}</span> ${activityLine(a)}</small>` : ''}
            ${i.session?.notes ? `<small class="note" dir="auto">“${esc(i.session.notes)}”</small>` : ''}
            ${wellLine(i.session && wellBySession.get(i.session.id))}</span>
          <span class="status-pill ${st}">${esc(t('sessionStatus')[st])}</span></li>`;
      }).join('')}</ul>` : `<p class="muted small">${esc(t('noWorkoutsWeek'))}</p>`}
      ${unplanned.length ? `<h3 class="sub">${esc(t('unplannedActivities'))}</h3>
        <ul class="coach-workouts">${unplanned.map((a) => `<li><span class="grow"><small>${esc(fmtDate(a.local_date, { weekday: 'short', day: 'numeric', month: 'numeric' }))} · ${activityLine(a)}</small></span>
          <span class="source-chip">${esc(t('sources')[a.source] || a.source)}</span></li>`).join('')}</ul>` : ''}
    </section>

    <section class="card" id="coach-trends" aria-busy="true"><h2>${esc(t('trends8'))}</h2><div class="skeleton"></div></section>

    <section class="card" id="coach-checkin">
      <h2>${esc(t('weeklyCheckin'))}</h2>
      ${checkin ? `
        <div class="checkin-answers">${scaleQs.map((q) => `<div class="report-row"><span>${esc(tx(q.short || q.question))}</span>
          <b>${checkin.answers?.[q.key] != null ? ltr(`${checkin.answers[q.key]}/${q.max}`) : '–'}</b></div>`).join('')}
          ${textQs.filter((q) => checkin.answers?.[q.key]).map((q) => `<p class="small"><b>${esc(tx(q.short || q.question))}:</b> <bdi>${esc(checkin.answers[q.key])}</bdi></p>`).join('')}</div>
        <form id="checkin-feedback" class="stack">
          <label class="field"><span>${esc(t('yourFeedback'))}</span><textarea dir="auto" name="fb" rows="4">${esc(checkin.coach_feedback || '')}</textarea></label>
          <label class="check-row"><input type="checkbox" name="adj" ${checkin.plan_adjusted ? 'checked' : ''}> ${esc(t('planAdjusted'))}</label>
          <button class="btn primary" type="submit">${esc(t('sendFeedback'))}</button>
          ${checkin.coach_reviewed_at ? `<p class="small muted">${esc(t('reviewedOn', fmtDate(checkin.coach_reviewed_at.slice(0, 10), { day: 'numeric', month: 'short' })))}</p>` : ''}
        </form>` : `<p class="muted small">${esc(t('checkinNotSent'))}</p>`}
    </section>

    <section class="card" id="coach-report"></section>
    <form class="card stack" id="report-notes">
      <h2>${esc(t('coachReportNotes'))}</h2>
      <textarea dir="auto" name="notes" rows="4">${esc(report?.coach_notes || '')}</textarea>
      <button class="btn primary" type="submit">${esc(t('saveReport'))}</button>
      ${report ? `<p class="small muted">${esc(t('reportSavedOn', fmtDate(report.generated_at.slice(0, 10), { day: 'numeric', month: 'short' })))}</p>` : ''}
    </form>

    ${challenges.length ? `<section class="card" id="coach-challenges">
      <h2>${esc(t('challenges'))}</h2>
      ${challenges.map((c) => `<form class="stack coach-challenge" data-id="${c.id}">
        <b>${esc(nameOf(c))}</b>${c.goal ? `<small class="muted">${esc(c.goal)}</small>` : ''}
        <textarea dir="auto" name="fb" rows="2" placeholder="${esc(t('yourFeedback'))}">${esc(c.coach_feedback || '')}</textarea>
        <button class="btn small secondary" type="submit">${esc(t('save'))}</button></form>`).join('')}
      <p class="small"><a class="link" href="#challenges">${esc(t('openChallenges'))}</a></p>
    </section>` : ''}

    <section class="card">
      <h2>${esc(t('athleteScreens'))}</h2>
      <div class="chips">
        <a class="chip" href="#today">${esc(t('navToday'))}</a>
        <a class="chip" href="#training">${esc(t('navTraining'))}</a>
        <a class="chip" href="#nutrition">${esc(t('navNutrition'))}</a>
        <a class="chip" href="#progress">${esc(t('navProgress'))}</a>
        <a class="chip" href="#progress-running">${esc(t('progTabs')['progress-running'])}</a>
        <a class="chip" href="#mobility">${esc(t('progTabs').mobility)}</a>
      </div>
      <p class="small muted">${esc(t('coachEditsNote'))}</p>
    </section>`;

  main().querySelectorAll('[data-athlete]').forEach((btn) => btn.addEventListener('click', () => ctx.switchAthlete?.(btn.dataset.athlete)));

  const reportData = renderWeeklyReport(document.getElementById('coach-report'), week);
  renderTrends(week);

  document.getElementById('checkin-feedback')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await data.save('weekly_checkins', {
      ...checkin, coach_feedback: e.target.fb.value.trim(), plan_adjusted: e.target.adj.checked, coach_reviewed_at: new Date().toISOString(),
    });
    toast(t('feedbackSent'));
    ctx.rerender();
  });

  document.getElementById('report-notes').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await reportData;
    // One report per athlete per week (unique in the database): keep the row's id so a second save replaces it.
    await data.save('weekly_reports', {
      ...(report || {}), week_start: week, generated_at: new Date().toISOString(), data: r || {},
      coach_notes: e.target.notes.value.trim(), status: 'final',
    });
    toast(t('saved'));
    ctx.rerender();
  });

  main().querySelectorAll('.coach-challenge').forEach((f) => f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const c = challenges.find((x) => x.id === f.dataset.id);
    await data.save('challenges', { ...c, coach_feedback: f.fb.value.trim(), coach_feedback_at: new Date().toISOString() });
    toast(t('saved'));
  }));
}

/** Pain, fatigue and a note the athlete left on a workout. */
function wellLine(w) {
  if (!w) return '';
  const bits = [
    (w.pain || 0) > 0 ? `<span class="pain-chip">${esc(t('painShort'))} ${ltr(`${w.pain}/10`)}${w.pain_area ? ` · <bdi>${esc(w.pain_area)}</bdi>` : ''}</span>` : '',
    w.fatigue != null ? `<span class="muted">${esc(t('fatigue15'))} ${ltr(String(w.fatigue))}</span>` : '',
    w.notes ? `<span class="note" dir="auto">“${esc(w.notes)}”</span>` : '',
  ].filter(Boolean);
  return bits.length ? `<small class="well-line">${bits.join(' ')}</small>` : '';
}

/** The selected week at a glance (hero) and the 8 weeks up to it (trends), from one set of queries. */
async function renderTrends(week) {
  const b = ctx.bundle;
  const uid = data.userId();
  const today = isoDate();
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(week, (i - 7) * 7));
  const from = weeks[0];
  const to = addDays(week, 6);
  const range = { gte: from, lte: to };
  const byDate = await itemsByDate(b, from, to);
  const items = [...byDate.values()].flat();
  const sessionIds = items.map((i) => i.session?.id).filter(Boolean);
  const [activities, metrics, setLogs, meals, water, supplementLogs, wellness, weights, targets] = await Promise.all([
    data.list('activities', { athlete_id: uid, local_date: range }),
    data.list('daily_metrics', { athlete_id: uid, date: range }),
    sessionIds.length ? data.list('set_logs', { session_id: { in: sessionIds } }) : [],
    data.list('meal_logs', { athlete_id: uid, date: range }),
    data.list('hydration_logs', { athlete_id: uid, date: range }),
    data.list('supplement_logs', { athlete_id: uid, date: range }),
    data.list('wellness_logs', { athlete_id: uid, date: range }),
    data.list('measurements', { athlete_id: uid, kind: 'weight', date: range }),
    targetsOn(to < today ? to : today),
  ]);
  const reps = weeklyReports(weeks, { today, items, activities, metrics, setLogs, exercisesById: b.exerciseById, meals, targets, water, supplementLogs, wellness, weights });
  const hero = document.getElementById('coach-hero');
  const box = document.getElementById('coach-trends');
  if (!hero?.isConnected || !box?.isConnected) return; // the coach moved on
  const cur = reps.at(-1);
  const prev = reps.at(-2) || null;

  // ---- hero: this week ----
  const tr = cur.training;
  const pct = tr.planned_due ? (tr.completed / tr.planned_due) * 100 : 0;
  // Change vs last week: an arrow and the size, never a judgement colour (whether down is good is the coach's call).
  const delta = (a, b_, unit = '', d = 1) => {
    if (a == null || b_ == null) return '';
    const x = Math.round((a - b_) * 10 ** d) / 10 ** d;
    if (x === 0) return `<small class="delta">${esc(t('noChange'))}</small>`;
    return `<small class="delta">${ltr(`${x > 0 ? '▲' : '▼'} ${fmt(Math.abs(x), d)}${esc(unit)}`)}</small>`;
  };
  const val = (main, sub = '') => ltr(`${esc(main)}${sub ? `<small>${esc(sub)}</small>` : ''}`);
  const tile = (cls, ic, label, value, extra = '') => `<div class="hero-tile ht-${cls}">
      <span class="hero-ic">${icon(ic)}</span><span class="small muted">${esc(label)}</span>
      <b>${value == null ? `<span class="muted">–</span>` : value}</b>${extra}</div>`;
  const n = cur.nutrition;
  hero.removeAttribute('aria-busy');
  hero.innerHTML = `
    <h2>${esc(t('weekAtGlance'))}</h2>
    <div class="hero-row">
      <div class="ring-box hero-ring">${ring(pct, 'adherence', 116, 12)}
        <div class="ring-center"><b>${ltr(`${tr.completed}/${tr.planned_due}`)}</b><small>${esc(t('workoutsDone'))}</small></div></div>
      <div class="hero-tiles">
        ${tile('run', 'run', t('runKm'), cur.running.km != null ? val(fmt(cur.running.km), ' km') : null, delta(cur.running.km, prev?.running.km, ' km'))}
        ${tile('hr', 'watch', t('restingHr'), cur.recovery.resting_hr != null ? val(String(Math.round(cur.recovery.resting_hr)), ' bpm') : null, delta(cur.recovery.resting_hr, prev?.recovery.resting_hr, '', 0))}
        ${tile('protein', 'nutrition', t('avgProtein'), n.avg_protein != null ? val(String(Math.round(n.avg_protein)), `${n.protein_target ? `/${n.protein_target}` : ''} g`) : null,
          n.days_logged ? `<small class="muted">${esc(t('daysLoggedN', n.days_logged))}</small>` : '')}
        ${tile('weight', 'scale', t('bodyWeight'), cur.body.weight_avg != null ? val(fmt(cur.body.weight_avg), ' kg') : null, delta(cur.body.weight_avg, prev?.body.weight_avg, ' kg'))}
      </div>
    </div>
    ${prev ? `<p class="small muted hero-note">${esc(t('changeVsLastWeek'))}</p>` : ''}`;

  // ---- trends: 8 weeks, the selected one highlighted ----
  const pad = (vals) => [...Array(Math.max(0, weeks.length - vals.length)).fill(null), ...vals]; // weeks after today are not reported
  const rows = [
    ['adherence', t('trendWorkouts'), (r) => (r.training.planned_due ? Math.round((r.training.completed / r.training.planned_due) * 100) : null), (v) => `${v}%`, { min: 0, max: 100 }],
    ['run', t('runKm'), (r) => r.running.km, (v) => `${fmt(v)} km`],
    ['volume', t('volumeKg'), (r) => r.strength.volume_kg, (v) => `${Math.round(v).toLocaleString()} kg`],
    ['hr', t('restingHr'), (r) => r.recovery.resting_hr, (v) => `${Math.round(v)}`],
    ['steps', t('steps'), (r) => r.recovery.steps, (v) => Math.round(v).toLocaleString()],
    ['weight', t('bodyWeight'), (r) => r.body.weight_avg, (v) => `${fmt(v)} kg`],
    ['calories', t('avgCalories'), (r) => r.nutrition.avg_calories, (v) => `${Math.round(v)}`],
    ['protein', t('avgProtein'), (r) => r.nutrition.avg_protein, (v) => `${Math.round(v)} g`],
  ].map(([cls, label, get, f, scale]) => {
    const vals = pad(reps.map(get));
    if (!vals.some((v) => v != null && v > 0)) return null;
    const last = vals.at(-1);
    return `<div class="trend-row tr-${cls}"><span class="tr-label">${esc(label)}</span>${sparkBars(vals, '', scale)}
      <b>${last != null ? ltr(esc(f(last))) : '<span class="muted">–</span>'}</b></div>`;
  }).filter(Boolean);
  box.removeAttribute('aria-busy');
  box.innerHTML = `<h2>${esc(t('trends8'))}</h2>
    ${rows.length ? `<div class="trend-rows">${rows.join('')}</div>
      <p class="small muted">${esc(t('trendsNote', fmtDate(weeks[0], { day: 'numeric', month: 'short' })))}</p>` : `<p class="muted small">${esc(t('noData'))}</p>`}`;
}
