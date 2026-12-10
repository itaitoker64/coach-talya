// Phase 4 — the coach's view of one athlete. Everything here is read from what the athlete logged and what the
// watch synced; the coach writes only her feedback (check-in, challenges) and her notes on the weekly report.
// The rest of the app works as usual: a coach's session reads and writes the athlete's rows (data.setActing).
import * as data from '../data.js';
import { ctx, nameOf } from '../ctx.js';
import { itemsByDate, itemStatus, startOfWeek, weekOf, phaseOf, inProgram } from '../program.js';
import { isoDate, addDays } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, icon, toast, fmt, mmss, ltr } from '../ui.js';
import { loadCheckin, tx } from '../content.js';
import { renderWeeklyReport } from './watch.js';
import { KIND_ICON } from './today.js';

const RUNS = ['running', 'treadmill_running', 'track_running', 'trail_running'];

/** A coach account with no athlete linked yet. */
export async function renderNoAthlete() {
  main().innerHTML = `
    <header class="page-head"><h1>${esc(t('coachDashboard'))}</h1></header>
    <section class="card"><p>${esc(t('noAthleteLinked'))}</p></section>`;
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
  const [byDate, activities, checkins, challenges, reports, doc] = await Promise.all([
    itemsByDate(b, week, weekEnd),
    data.list('activities', { athlete_id: uid, local_date: range }, 'start_time'),
    data.list('weekly_checkins', { athlete_id: uid, week_start: week }),
    data.list('challenges', { athlete_id: uid, status: 'active' }, 'start_date'),
    data.list('weekly_reports', { athlete_id: uid, week_start: week }),
    loadCheckin(),
  ]);
  const items = [...byDate.values()].flat().sort((x, y) => (x.date < y.date ? -1 : 1));
  const checkin = checkins.find((c) => c.submitted_at) || null;
  const report = reports[0] || null;
  const bySession = new Map(activities.filter((a) => a.matched_session_id).map((a) => [a.matched_session_id, a]));
  const unplanned = activities.filter((a) => !a.matched_session_id);
  const pw = inProgram(b.program, today) ? weekOf(b.program, week) : null;
  const phase = pw ? phaseOf(b.phases, pw) : null;
  const skipped = items.filter((i) => itemStatus(i) === 'skipped');
  const missed = items.filter((i) => i.date < today && itemStatus(i) === 'planned' && !(i.template?.kind === 'recovery' && i.template?.status === 'missing'));

  // What needs the coach: facts from the logs, no thresholds of our own.
  const flags = [
    checkin && !checkin.coach_reviewed_at ? [`#coach-checkin`, t('flagCheckinWaiting')] : null,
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
          <span class="grow"><b>${esc(i.template ? nameOf(i.template) : i.session?.workout_name || '')}</b>
            <small class="muted">${esc(fmtDate(i.date, { weekday: 'short', day: 'numeric', month: 'numeric' }))}${i.session?.rpe != null ? ` · RPE ${ltr(fmt(i.session.rpe))}` : ''}</small>
            ${a ? `<small><span class="source-chip">${esc(t('sources')[a.source] || a.source)}</span> ${activityLine(a)}</small>` : ''}
            ${i.session?.notes ? `<small class="note">“${esc(i.session.notes)}”</small>` : ''}</span>
          <span class="status-pill ${st}">${esc(t('sessionStatus')[st])}</span></li>`;
      }).join('')}</ul>` : `<p class="muted small">${esc(t('noWorkoutsWeek'))}</p>`}
      ${unplanned.length ? `<h3 class="sub">${esc(t('unplannedActivities'))}</h3>
        <ul class="coach-workouts">${unplanned.map((a) => `<li><span class="grow"><small>${esc(fmtDate(a.local_date, { weekday: 'short', day: 'numeric', month: 'numeric' }))} · ${activityLine(a)}</small></span>
          <span class="source-chip">${esc(t('sources')[a.source] || a.source)}</span></li>`).join('')}</ul>` : ''}
    </section>

    <section class="card" id="coach-checkin">
      <h2>${esc(t('weeklyCheckin'))}</h2>
      ${checkin ? `
        <div class="checkin-answers">${scaleQs.map((q) => `<div class="report-row"><span>${esc(tx(q.short || q.question))}</span>
          <b>${checkin.answers?.[q.key] != null ? ltr(`${checkin.answers[q.key]}/${q.max}`) : '–'}</b></div>`).join('')}
          ${textQs.filter((q) => checkin.answers?.[q.key]).map((q) => `<p class="small"><b>${esc(tx(q.short || q.question))}:</b> ${esc(checkin.answers[q.key])}</p>`).join('')}</div>
        <form id="checkin-feedback" class="stack">
          <label class="field"><span>${esc(t('yourFeedback'))}</span><textarea name="fb" rows="4">${esc(checkin.coach_feedback || '')}</textarea></label>
          <label class="check-row"><input type="checkbox" name="adj" ${checkin.plan_adjusted ? 'checked' : ''}> ${esc(t('planAdjusted'))}</label>
          <button class="btn primary" type="submit">${esc(t('sendFeedback'))}</button>
          ${checkin.coach_reviewed_at ? `<p class="small muted">${esc(t('reviewedOn', fmtDate(checkin.coach_reviewed_at.slice(0, 10), { day: 'numeric', month: 'short' })))}</p>` : ''}
        </form>` : `<p class="muted small">${esc(t('checkinNotSent'))}</p>`}
    </section>

    <section class="card" id="coach-report"></section>
    <form class="card stack" id="report-notes">
      <h2>${esc(t('coachReportNotes'))}</h2>
      <textarea name="notes" rows="4">${esc(report?.coach_notes || '')}</textarea>
      <button class="btn primary" type="submit">${esc(t('saveReport'))}</button>
      ${report ? `<p class="small muted">${esc(t('reportSavedOn', fmtDate(report.generated_at.slice(0, 10), { day: 'numeric', month: 'short' })))}</p>` : ''}
    </form>

    ${challenges.length ? `<section class="card" id="coach-challenges">
      <h2>${esc(t('challenges'))}</h2>
      ${challenges.map((c) => `<form class="stack coach-challenge" data-id="${c.id}">
        <b>${esc(nameOf(c))}</b>${c.goal ? `<small class="muted">${esc(c.goal)}</small>` : ''}
        <textarea name="fb" rows="2" placeholder="${esc(t('yourFeedback'))}">${esc(c.coach_feedback || '')}</textarea>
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
