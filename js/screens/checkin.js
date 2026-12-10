// Phase 3 — weekly check-in (spec §24). Short and actionable: training completion is taken from the
// logs, sleep from the watch when it syncs; the athlete answers only what the data cannot say.
// Questions come from data/checkin.json. The coach answers in coach_feedback (coach screens: Phase 4).
import * as data from '../data.js';
import { ctx } from '../ctx.js';
import { startOfWeek } from '../program.js';
import { isoDate, addDays } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, icon, toast, fmt, ltr, lineChart, statusChip } from '../ui.js';
import * as A from '../analytics.js';
import { loadCheckin, tx } from '../content.js';
import { progressNav, programItems, ms, fmtX, shortDate } from './analytics.js';
import { renderWeeklyReport } from './watch.js';

export async function renderCheckin(params) {
  const uid = data.userId();
  const today = isoDate();
  const thisWeek = startOfWeek(today);
  const week = params.get('w') && params.get('w') <= thisWeek ? startOfWeek(params.get('w')) : thisWeek;
  const weekEnd = addDays(week, 6);
  const [doc, all, sleep] = await Promise.all([
    loadCheckin(),
    data.list('weekly_checkins', { athlete_id: uid }, 'week_start'),
    data.list('daily_metrics', { athlete_id: uid, metric: 'sleep_sec', date: { gte: week, lte: weekEnd } }),
  ]);
  const cur = all.find((c) => c.week_start === week) || null;
  const answers = cur?.answers || {};
  const items = await programItems(week, weekEnd < today ? weekEnd : today);
  const adh = A.weeklyAdherence(items, today)[0] || { done: 0, planned: 0 };
  const sleepAvg = sleep.length ? sleep.reduce((a, m) => a + Number(m.value), 0) / sleep.length / 3600 : null;
  const scales = doc.questions.filter((q) => q.type === 'scale');
  const history = all.filter((c) => c.submitted_at);

  const question = (q) => {
    if (q.type === 'auto') {
      return `<div class="q auto"><span>${esc(tx(q.question))}</span><b>${ltr(`${adh.done}/${adh.planned}`)}</b>
        <small class="muted">${esc(t('fromYourLogs'))}</small></div>`;
    }
    if (q.type === 'scale') {
      const v = answers[q.key];
      return `<fieldset class="q scale" data-key="${q.key}"><legend>${esc(tx(q.question))}</legend>
        ${q.key === 'sleep' && sleepAvg != null ? `<p class="small"><span class="source-chip">${esc(t('fromWatch'))}</span> ${ltr(`${fmt(sleepAvg)} h`)} ${esc(t('avgPerNight'))}</p>` : ''}
        <div class="scale-row" dir="ltr">${Array.from({ length: q.max - q.min + 1 }, (_, i) => q.min + i).map((n) =>
          `<button type="button" class="chip ${v === n ? 'on' : ''}" data-v="${n}" aria-pressed="${v === n}">${n}</button>`).join('')}</div>
        <div class="scale-labels small muted" dir="ltr"><span>${esc(tx(q.low))}</span>${q.mid ? `<span>${esc(tx(q.mid))}</span>` : ''}<span>${esc(tx(q.high))}</span></div>
      </fieldset>`;
    }
    return `<label class="field q text"><span>${esc(tx(q.question))}</span><textarea dir="auto" data-key="${q.key}" rows="2">${esc(answers[q.key] || '')}</textarea></label>`;
  };

  main().innerHTML = `
    ${progressNav('checkin')}
    <header class="page-head"><h1>${esc(t('weeklyCheckin'))} ${statusChip(doc.status)}</h1>
      <div class="week-nav">
        <a class="icon-btn" href="#checkin?w=${addDays(week, -7)}" aria-label="${esc(t('prevWeek'))}">${icon(document.dir === 'rtl' ? 'chevronR' : 'chevronL')}</a>
        <b>${esc(t('weekOf', fmtDate(week, { day: 'numeric', month: 'short' })))}</b>
        ${week < thisWeek ? `<a class="icon-btn" href="#checkin?w=${addDays(week, 7)}" aria-label="${esc(t('nextWeek'))}">${icon(document.dir === 'rtl' ? 'chevronL' : 'chevronR')}</a>` : '<span class="icon-btn"></span>'}
      </div>
      <p class="muted small">${esc(tx(doc.note))}</p></header>

    <form class="card stack" id="checkin-form">
      ${doc.questions.map(question).join('')}
      <button class="btn primary" type="submit">${esc(cur?.submitted_at ? t('updateCheckin') : t('submitCheckin'))}</button>
      ${cur?.submitted_at ? `<p class="small muted">${esc(t('submittedOn', fmtDate(cur.submitted_at.slice(0, 10), { day: 'numeric', month: 'short' })))}</p>` : ''}
    </form>

    ${cur?.submitted_at ? `<section class="card coach-feedback" id="coach-feedback">
      <h2>${esc(t('coachFeedback'))}</h2>
      ${cur.coach_feedback ? `<p>${esc(cur.coach_feedback)}</p>${cur.plan_adjusted ? `<p class="small"><span class="tag">${esc(t('planAdjusted'))}</span></p>` : ''}`
        : `<p class="muted small">${esc(t('awaitingCoach'))}</p>`}
    </section>` : ''}

    <section class="card" id="weekly-report"></section>

    <section class="card" id="checkin-trends">
      <h2>${esc(t('checkinTrends'))}</h2>
      ${history.length >= 2 ? `${lineChart(scales.filter((q) => ['energy', 'sleep', 'recovery', 'stress'].includes(q.key)).map((q, i) => ({
        points: history.filter((c) => c.answers?.[q.key] != null).map((c) => ({ x: ms(c.week_start), y: c.answers[q.key] })),
        cls: ['accent', 'protein', 'good', 'fat'][i],
      })), { fmtX, height: 140 })}
        <p class="small legend">${scales.filter((q) => ['energy', 'sleep', 'recovery', 'stress'].includes(q.key)).map((q, i) =>
          `<span class="key ${['accent', 'protein', 'good', 'fat'][i]}"></span>${esc(tx(q.short || q.question))}`).join(' ')}</p>`
        : `<p class="muted small">${esc(t('checkinTrendsEmpty'))}</p>`}
      ${history.length ? `<ul class="checkin-list">${[...history].reverse().slice(0, 8).map((c) => `<li><a href="#checkin?w=${c.week_start}" class="grow">
          <b>${esc(shortDate(c.week_start))}</b>
          <span class="small muted">${scales.slice(0, 4).map((q) => `${esc(tx(q.short || q.question))} ${c.answers?.[q.key] ?? '–'}`).join(' · ')}</span></a>
          ${c.coach_reviewed_at ? `<span class="tag">${esc(t('reviewed'))}</span>` : ''}</li>`).join('')}</ul>` : ''}
    </section>`;

  const form = document.getElementById('checkin-form');
  const picked = { ...answers };
  form.querySelectorAll('.q.scale').forEach((fs) => fs.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => {
    picked[fs.dataset.key] = +b.dataset.v;
    fs.querySelectorAll('[data-v]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
  })));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    form.querySelectorAll('textarea[data-key]').forEach((ta) => (picked[ta.dataset.key] = ta.value.trim()));
    await data.save('weekly_checkins', {
      ...(cur || {}), week_start: week, answers: picked, training_done: adh.done, training_planned: adh.planned,
      submitted_at: new Date().toISOString(), coach_feedback: cur?.coach_feedback || '', coach_reviewed_at: cur?.coach_reviewed_at || null,
      plan_adjusted: cur?.plan_adjusted || false,
    });
    toast(t('checkinSaved'));
    ctx.rerender();
  });
  renderWeeklyReport(document.getElementById('weekly-report'), week);
}
