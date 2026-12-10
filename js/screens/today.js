import * as data from '../data.js';
import { ctx, nameOf, targetsOn, sumMacros } from '../ctx.js';
import { itemsByDate, itemStatus, weekOf, phaseOf, inProgram, reschedule, setStatus } from '../program.js';
import { isoDate, addDays } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, icon, macroBars, toast, num, ltr, fmt, sparkBars } from '../ui.js';
import { renderHabitsCard } from './challenges.js';

export const KIND_ICON = { strength: 'training', hybrid: 'training', run_intervals: 'run', run_easy: 'run', recovery: 'leaf' };

export function workoutCard(item, { compact = false, hero = false } = {}) {
  const tpl = item.template;
  const status = itemStatus(item);
  const name = tpl ? nameOf(tpl) : item.session?.workout_name || '';
  const href = item.session ? `#workout?s=${item.session.id}` : `#workout?w=${tpl.id}&d=${item.date}`;
  const statusLabel = t('sessionStatus')[status];
  return `<div class="workout-card status-${status}${hero ? ' hero' : ''}" data-date="${item.date}" data-w="${tpl?.id || ''}" data-s="${item.session?.id || ''}">
      <a class="workout-main" href="${href}">
        <span class="kind-icon kind-${esc(tpl?.kind || 'strength')}">${icon(KIND_ICON[tpl?.kind] || 'training')}</span>
        <span class="grow"><b>${esc(name)}</b>
          <span class="small muted">${esc(t('kind')[tpl?.kind] || '')}${item.movedFrom ? ` · ${esc(t('movedFrom', fmtDate(item.movedFrom, { weekday: 'short', day: 'numeric', month: 'numeric' })))}` : ''}</span></span>
        <span class="status-pill ${status}">${esc(statusLabel)}</span>
      </a>
      ${compact ? '' : `<div class="row-actions">
        ${status === 'completed' ? '' : `<a class="btn primary small" href="${href}">${icon('play')} ${esc(status === 'in_progress' ? t('continueWorkout') : t('startWorkout'))}</a>`}
        ${status === 'completed' || status === 'in_progress' ? '' : `<button class="btn small secondary act-move">${icon('move')} ${esc(t('move'))}</button>`}
        ${status === 'planned' ? `<button class="btn small secondary act-skip">${esc(t('skip'))}</button>` : ''}
        ${status === 'skipped' ? `<button class="btn small secondary act-unskip">${esc(t('undo'))}</button>` : ''}
      </div>
      <div class="move-box" hidden>
        <label class="field"><span>${esc(t('moveTo'))}</span><input type="date" class="move-date"></label>
        <div class="row-actions"><button class="btn small primary act-move-save">${esc(t('save'))}</button></div>
      </div>`}
    </div>`;
}

/** Move / skip / undo on workout cards rendered by workoutCard. */
export function bindWorkoutCards(root, itemsFor) {
  root.querySelectorAll('.workout-card').forEach((card) => {
    const item = () => itemsFor(card.dataset.date).find((i) => (i.session?.id || '') === card.dataset.s && (i.template?.id || '') === card.dataset.w);
    card.querySelector('.act-move')?.addEventListener('click', () => {
      const box = card.querySelector('.move-box');
      box.hidden = !box.hidden;
      card.querySelector('.move-date').value = addDays(card.dataset.date, 1);
    });
    card.querySelector('.act-move-save')?.addEventListener('click', async () => {
      const d = card.querySelector('.move-date').value;
      if (!d) return;
      await reschedule(item(), d);
      toast(t('moved'));
      ctx.rerender();
    });
    card.querySelector('.act-skip')?.addEventListener('click', async () => {
      await setStatus(item(), 'skipped');
      ctx.rerender();
    });
    card.querySelector('.act-unskip')?.addEventListener('click', async () => {
      await setStatus(item(), 'planned');
      ctx.rerender();
    });
  });
}

export async function renderToday() {
  const date = isoDate();
  const b = ctx.bundle;
  const uid = data.userId();
  const weekStart = addDays(date, -new Date(`${date}T12:00:00`).getDay());
  const [items, meals, water, targets, weights, metrics, reviewed] = await Promise.all([
    itemsByDate(b, weekStart, addDays(weekStart, 6)),
    data.list('meal_logs', { athlete_id: uid, date }),
    data.list('hydration_logs', { athlete_id: uid, date }),
    targetsOn(date),
    data.list('measurements', { athlete_id: uid, kind: 'weight' }, '-date'),
    data.list('daily_metrics', { athlete_id: uid, date: { gte: addDays(date, -6), lte: date } }),
    data.list('weekly_checkins', { athlete_id: uid, coach_reviewed_at: { gte: addDays(date, -7) } }, '-coach_reviewed_at'),
  ]);
  // The coach answered a check-in in the last week: show it to the athlete (not on the coach's own view).
  const feedback = !ctx.coach && reviewed.find((c) => c.coach_feedback);
  const todays = items.get(date) || [];
  const eaten = sumMacros(meals);
  const ml = water.reduce((a, w) => a + num(w.ml), 0);
  const waterTarget = num(targets?.water_ml);
  const week = b ? weekOf(b.program, date) : null;
  const phase = b ? phaseOf(b.phases, week) : null;
  const lastWeight = weights[0];
  const weighedToday = lastWeight?.date === date;

  let programLine = '';
  if (b) {
    if (week < 1) programLine = t('programStartsOn', fmtDate(b.program.start_date, { day: 'numeric', month: 'long' }));
    else if (!inProgram(b.program, date)) programLine = t('programFinished');
    else programLine = `${t('weekN', week, b.program.weeks)}${phase ? ` · ${nameOf(phase)}` : ''}`;
  }

  main().innerHTML = `
    <header class="page-head">
      <p class="eyebrow">${esc(programLine)}</p>
      <h1>${esc(t('greeting', ctx.profile?.display_name || ''))}</h1>
      <p class="muted">${esc(fmtDate(date))}</p>
    </header>

    ${b ? weekStrip(items, weekStart, date) : ''}

    ${feedback ? `<a class="card coach-feedback-card" href="#checkin?w=${feedback.week_start}">
      <h2 class="card-title"><span class="title-icon">${icon('coach')}</span>${esc(t('newCoachFeedback'))}</h2>
      <p>${esc(feedback.coach_feedback.length > 220 ? feedback.coach_feedback.slice(0, 220) + '…' : feedback.coach_feedback)}</p></a>` : ''}

    <section class="card today-workout">
      <h2 class="card-title"><span class="title-icon">${icon('training')}</span>${esc(t('todayWorkout'))}</h2>
      ${todays.length ? todays.map((i, n) => workoutCard(i, { hero: n === 0 })).join('') : `<div class="empty-state">${icon('leaf')}<p class="muted">${esc(t('noWorkoutToday'))}</p></div>`}
    </section>

    ${watchCard(metrics, date)}

    <section class="card" id="habits"></section>

    <section class="card">
      <div class="section-head"><h2 class="card-title"><span class="title-icon nutrition">${icon('nutrition')}</span>${esc(t('nutrition'))}</h2><a class="small" href="#nutrition">${esc(t('details'))}</a></div>
      ${macroBars(eaten, targets)}
      <div class="water-row">
        <span class="water-label">${icon('water')} <b>${ltr(`${(ml / 1000).toFixed(2)}${waterTarget ? ` / ${(waterTarget / 1000).toFixed(1)}` : ''}`)}</b> ${esc(t('liters'))}</span>
        <div class="row-actions tight">
          <button class="btn small secondary add-water" data-ml="250">+250</button>
          <button class="btn small secondary add-water" data-ml="500">+500</button>
        </div>
      </div>
      ${waterCups(ml, waterTarget)}
    </section>

    <section class="card">
      <h2 class="card-title"><span class="title-icon bolt">${icon('bolt')}</span>${esc(t('quickActions'))}</h2>
      <div class="quick-grid">
        <a class="quick q-meal" href="#nutrition?add=1">${icon('camera')}<span>${esc(t('logMeal'))}</span></a>
        <a class="quick q-week" href="#training">${icon('training')}<span>${esc(t('viewWeek'))}</span></a>
        <button class="quick q-weight" id="q-weight">${icon('scale')}<span>${esc(weighedToday ? t('weighedToday', fmt(lastWeight.value)) : t('recordWeight'))}</span></button>
        <button class="quick q-water add-water" data-ml="250">${icon('water')}<span>${esc(t('addWater'))}</span></button>
      </div>
      <form id="weight-form" class="inline-form" hidden>
        <input name="w" type="number" inputmode="decimal" step="0.1" min="30" max="300" required placeholder="${esc(t('weightKg'))}" value="${lastWeight ? esc(lastWeight.value) : ''}">
        <button class="btn primary" type="submit">${esc(t('save'))}</button>
      </form>
    </section>`;

  bindWorkoutCards(main(), (d) => items.get(d) || []);
  renderHabitsCard(document.getElementById('habits'));
  main().querySelectorAll('.add-water').forEach((btn) =>
    btn.addEventListener('click', async () => {
      await data.save('hydration_logs', { date, ml: +btn.dataset.ml });
      toast(`+${btn.dataset.ml} ml`);
      ctx.rerender();
    }),
  );
  document.getElementById('q-weight').addEventListener('click', () => {
    const f = document.getElementById('weight-form');
    f.hidden = !f.hidden;
    if (!f.hidden) f.w.focus();
  });
  document.getElementById('weight-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = num(e.target.w.value);
    if (v < 30 || v > 300) return;
    await saveWeight(date, v);
    toast(t('saved'));
    ctx.rerender();
  });
}

/** Sun–Sat strip: one dot per day, coloured by the planned workout's kind; a tick once done. */
function weekStrip(items, weekStart, today) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  return `<div class="week-strip" aria-hidden="true">${days
    .map((d) => {
      const list = items.get(d) || [];
      const first = list[0];
      const done = list.length && list.every((i) => ['completed', 'skipped'].includes(itemStatus(i))) && list.some((i) => itemStatus(i) === 'completed');
      const kind = first?.template?.kind || '';
      return `<div class="wd${d === today ? ' today' : ''}${d < today ? ' past' : ''}">
          <span class="wd-name">${esc(fmtDate(d, { weekday: 'narrow' }))}</span>
          <span class="wd-num">${esc(String(+d.slice(8)))}</span>
          <span class="wd-dot ${kind ? `kind-${esc(kind)}` : 'rest'}${done ? ' done' : ''}">${done ? icon('check') : kind ? icon(KIND_ICON[kind] || 'training') : ''}</span>
        </div>`;
    })
    .join('')}</div>`;
}

/** Today's watch numbers (latest day that has each) with a 7-day spark. Nothing typed by the athlete. */
function watchCard(metrics, today) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const rows = [
    ['steps', 'steps', 'run', (v) => Math.round(v).toLocaleString()],
    ['resting_hr', 'restingHr', 'watch', (v) => Math.round(v)],
    ['body_battery', 'bodyBattery', 'bolt', (v) => Math.round(v)],
  ].map(([metric, label, ic, f]) => {
    const by = new Map(metrics.filter((m) => m.metric === metric && m.value != null).map((m) => [m.date, Number(m.value)]));
    const last = [...days].reverse().find((d) => by.has(d));
    return last ? { metric, label, ic, value: f(by.get(last)), stale: last !== today, spark: sparkBars(days.map((d) => by.get(d)), metric) } : null;
  }).filter(Boolean);
  if (!rows.length) return '';
  return `<section class="card watch-today">
      <h2 class="card-title"><span class="title-icon run">${icon('watch')}</span>${esc(t('fromWatch'))}</h2>
      <div class="watch-tiles">${rows.map((r) => `<div class="watch-tile ${r.metric}">
          <span class="small muted">${esc(t(r.label))}</span>
          <b>${ltr(esc(String(r.value)))}</b>
          ${r.spark}
        </div>`).join('')}</div>
      <p class="small muted">${esc(t('last7Days'))}</p>
    </section>`;
}

/** Water as glasses of 250 ml (decorative — the litres are printed above). */
function waterCups(ml, target) {
  const total = Math.min(16, Math.max(4, Math.round((target || 2000) / 250)));
  const full = Math.min(total, Math.floor(ml / 250));
  return `<div class="cups" aria-hidden="true">${Array.from({ length: total }, (_, i) => `<span class="cup${i < full ? ' full' : ''}"></span>`).join('')}</div>`;
}

/** One weight per day: today's entry replaces an earlier one from the same day. */
export async function saveWeight(date, kg) {
  const same = await data.list('measurements', { athlete_id: data.userId(), kind: 'weight', date });
  const row = same.find((m) => m.source === 'manual');
  await data.save('measurements', { ...(row || {}), date, kind: 'weight', value: kg, unit: 'kg', source: 'manual', notes: row?.notes || '' });
}
