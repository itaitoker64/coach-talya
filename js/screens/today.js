import * as data from '../data.js';
import { ctx, nameOf, targetsOn, sumMacros } from '../ctx.js';
import { itemsByDate, itemStatus, weekOf, phaseOf, inProgram, reschedule, setStatus } from '../program.js';
import { isoDate, addDays } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, icon, macroBars, toast, num, ltr, fmt } from '../ui.js';
import { renderHabitsCard } from './challenges.js';

export const KIND_ICON = { strength: 'training', hybrid: 'training', run_intervals: 'run', run_easy: 'run', recovery: 'progress' };

export function workoutCard(item, { compact = false } = {}) {
  const tpl = item.template;
  const status = itemStatus(item);
  const name = tpl ? nameOf(tpl) : item.session?.workout_name || '';
  const href = item.session ? `#workout?s=${item.session.id}` : `#workout?w=${tpl.id}&d=${item.date}`;
  const statusLabel = t('sessionStatus')[status];
  return `<div class="workout-card status-${status}" data-date="${item.date}" data-w="${tpl?.id || ''}" data-s="${item.session?.id || ''}">
      <a class="workout-main" href="${href}">
        <span class="kind-icon">${icon(KIND_ICON[tpl?.kind] || 'training')}</span>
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
  const [items, meals, water, targets, weights] = await Promise.all([
    itemsByDate(b, date, date),
    data.list('meal_logs', { athlete_id: uid, date }),
    data.list('hydration_logs', { athlete_id: uid, date }),
    targetsOn(date),
    data.list('measurements', { athlete_id: uid, kind: 'weight' }, '-date'),
  ]);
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

    <section class="card">
      <h2>${esc(t('todayWorkout'))}</h2>
      ${todays.length ? todays.map((i) => workoutCard(i)).join('') : `<p class="muted">${esc(t('noWorkoutToday'))}</p>`}
    </section>

    <section class="card" id="habits"></section>

    <section class="card">
      <div class="section-head"><h2>${esc(t('nutrition'))}</h2><a class="small" href="#nutrition">${esc(t('details'))}</a></div>
      ${macroBars(eaten, targets)}
      <div class="water-row">
        <span class="water-label">${icon('water')} <b>${ltr(`${(ml / 1000).toFixed(2)}${waterTarget ? ` / ${(waterTarget / 1000).toFixed(1)}` : ''}`)}</b> ${esc(t('liters'))}</span>
        <div class="row-actions tight">
          <button class="btn small secondary add-water" data-ml="250">+250</button>
          <button class="btn small secondary add-water" data-ml="500">+500</button>
        </div>
      </div>
      ${waterTarget ? `<div class="bar water"><i style="width:${Math.min(100, (ml / waterTarget) * 100)}%"></i></div>` : ''}
    </section>

    <section class="card">
      <h2>${esc(t('quickActions'))}</h2>
      <div class="quick-grid">
        <a class="quick" href="#nutrition?add=1">${icon('camera')}<span>${esc(t('logMeal'))}</span></a>
        <a class="quick" href="#training">${icon('training')}<span>${esc(t('viewWeek'))}</span></a>
        <button class="quick" id="q-weight">${icon('scale')}<span>${esc(weighedToday ? t('weighedToday', fmt(lastWeight.value)) : t('recordWeight'))}</span></button>
        <button class="quick add-water" data-ml="250">${icon('water')}<span>${esc(t('addWater'))}</span></button>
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

/** One weight per day: today's entry replaces an earlier one from the same day. */
export async function saveWeight(date, kg) {
  const same = await data.list('measurements', { athlete_id: data.userId(), kind: 'weight', date });
  const row = same.find((m) => m.source === 'manual');
  await data.save('measurements', { ...(row || {}), date, kind: 'weight', value: kg, unit: 'kg', source: 'manual', notes: row?.notes || '' });
}
