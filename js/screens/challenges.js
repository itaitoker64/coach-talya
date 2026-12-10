// Phase 3 — challenges & habits (spec §23). Personal goals with dates, a measure, completion criteria
// and coach feedback. No points or badges. A habit challenge can count data the app already has
// (workouts, meal prep, runs) so the athlete does not tick what is already recorded.
import * as data from '../data.js';
import { ctx, canEditProgram } from '../ctx.js';
import { isoDate, settings } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, icon, toast, num, numOrNull, fmt, ltr, statusChip, lineChart } from '../ui.js';
import * as A from '../analytics.js';
import { loadChallenges, tx, lx } from '../content.js';
import { progressNav, shortDate, ms, fmtX } from './analytics.js';

const SOURCES = ['manual', 'workouts', 'meal_prep', 'runs'];

async function sourcesFor(list) {
  const uid = data.userId();
  const need = new Set(list.map((c) => c.auto_source));
  const [habitLogs, sessions, batches, activities] = await Promise.all([
    data.list('habit_logs', { athlete_id: uid }),
    need.has('workouts') || need.has('runs') ? data.list('workout_sessions', { athlete_id: uid }) : [],
    need.has('meal_prep') ? data.list('meal_prep_batches', { athlete_id: uid }) : [],
    need.has('runs') ? data.list('activities', { athlete_id: uid }) : [],
  ]);
  return { habitLogs, sessions, batches, runs: need.has('runs') ? A.runSeries(activities, sessions) : [] };
}

/** Ticks (or unticks) today for a manual habit challenge. */
async function toggleToday(c, logs, today) {
  const cur = logs.find((h) => h.challenge_id === c.id && h.date === today);
  if (cur) await data.remove('habit_logs', cur.id);
  else await data.save('habit_logs', { challenge_id: c.id, date: today, done: true, value: null, note: '' });
}

function progressHtml(c, p) {
  if (p.kind === 'measure') {
    return `<div class="measure">
        <p class="small">${esc(t('latest'))}: <b>${p.latest != null ? ltr(`${fmt(p.latest)} ${esc(c.unit)}`) : '–'}</b>
          · ${esc(t('baseline'))} ${p.baseline != null ? ltr(fmt(p.baseline)) : '–'} · ${esc(t('target'))} ${p.target != null ? ltr(fmt(p.target)) : `<span class="pending">${esc(t('pendingShort'))}</span>`}</p>
        ${p.fraction != null ? `<div class="bar"><i style="width:${Math.round(p.fraction * 100)}%"></i></div>` : ''}
        ${p.entries.length >= 2 ? lineChart([{ points: p.entries.map((e) => ({ x: ms(e.date), y: e.value })), cls: 'accent' }], { fmtX, height: 110 }) : ''}
      </div>`;
  }
  const weeks = p.weeks.slice(-8);
  return `<div class="habit-weeks" dir="ltr">${weeks.map((w) => `<span class="hw ${w.met ? 'met' : ''} ${w.current ? 'current' : ''}" title="${esc(shortDate(w.week))}">
      <b>${w.count}${w.target != null ? `/${w.target}` : ''}</b><small>${esc(fmtDate(w.week, { day: 'numeric', month: 'numeric' }))}</small></span>`).join('')}</div>
    ${p.weeksCounted ? `<p class="small muted">${esc(t('weeksMet', p.weeksMet, p.weeksCounted))}</p>` : ''}`;
}

export async function renderChallenges() {
  const uid = data.userId();
  const today = isoDate();
  const [doc, all] = await Promise.all([loadChallenges(), data.list('challenges', { athlete_id: uid }, '-start_date')]);
  const active = all.filter((c) => c.status === 'active');
  const past = all.filter((c) => c.status !== 'active');
  const src = await sourcesFor(all);
  // Setting and changing challenges is the coach's once one is linked; the athlete ticks, logs values and closes them.
  const edit = canEditProgram();

  main().innerHTML = `
    ${progressNav('challenges')}
    <header class="page-head row-head"><h1>${esc(t('challenges'))}</h1>
      ${edit ? `<a class="btn small secondary" href="#challenge-edit">${icon('plus')} ${esc(t('ownChallenge'))}</a>` : ''}</header>
    <p class="muted small">${esc(tx(doc.note))}</p>

    ${active.length ? active.map((c) => {
      const p = A.challengeProgress(c, src, today);
      const manual = c.kind === 'habit' && c.auto_source === 'manual';
      return `<section class="card challenge" data-id="${c.id}">
        <div class="row-head"><h2>${esc(lx(c, 'name'))}</h2>${edit ? `<a class="icon-btn" href="#challenge-edit?id=${c.id}" aria-label="${esc(t('edit'))}">${icon('edit')}</a>` : ''}</div>
        <p class="small muted">${esc(shortDate(c.start_date))}${c.end_date ? ` – ${esc(shortDate(c.end_date))}` : ''}
          ${c.kind === 'habit' ? ` · ${c.days_per_week ? esc(t('daysPerWeekN', c.days_per_week)) : `<span class="pending">${esc(t('targetPending'))}</span>`}` : ''}
          ${c.auto_source !== 'manual' ? ` · <span class="source-chip">${esc(t('autoSources')[c.auto_source])}</span>` : ''}</p>
        ${c.goal ? `<p>${esc(c.goal)}</p>` : ''}
        ${progressHtml(c, p)}
        <p class="small"><b>${esc(t('completionCriteria'))}:</b> ${c.completion_criteria ? esc(c.completion_criteria) : `<span class="pending">${esc(t('comingFromCoach'))}</span>`}</p>
        ${manual ? `<button class="btn ${p.doneToday ? 'secondary' : 'primary'} block c-tick" aria-pressed="${p.doneToday}">${p.doneToday ? icon('check') + ' ' + esc(t('doneToday')) : esc(t('markDoneToday'))}</button>` : ''}
        ${c.kind === 'measure' ? `<form class="inline-form c-value"><input name="v" type="number" inputmode="decimal" step="any" placeholder="${esc(c.unit || t('value'))}" required>
          <button class="btn small primary" type="submit">${esc(t('addValue'))}</button></form>` : ''}
        <div class="coach-feedback">${c.coach_feedback ? `<b>${esc(t('coachFeedback'))}:</b> ${esc(c.coach_feedback)}` : `<span class="muted small">${esc(t('noCoachFeedback'))}</span>`}</div>
        <div class="row-actions">
          <button class="btn small secondary c-complete">${icon('check')} ${esc(t('markCompleted'))}</button>
          <button class="btn small secondary c-stop">${esc(t('stopChallenge'))}</button>
        </div>
      </section>`;
    }).join('') : `<section class="card"><p class="muted">${esc(t('noActiveChallenges'))}</p></section>`}

    ${edit ? `<section class="card">
      <h2>${esc(t('startChallenge'))}</h2>
      <ul class="tpl-list">${doc.challenges.map((c) => `<li><a href="#challenge-edit?tpl=${c.key}" class="grow"><b>${esc(lx(c, 'name'))}</b>
        <span class="small muted">${c.goal ? esc(tx(c.goal)) : esc(t('detailsComingFromCoach'))}</span></a>${statusChip(c.status)}</li>`).join('')}</ul>
    </section>` : active.length ? '' : `<p class="muted small">${esc(t('challengesFromCoach'))}</p>`}

    ${past.length ? `<section class="card"><h2>${esc(t('pastChallenges'))}</h2>${past.map((c) =>
      `<p class="small"><b>${esc(lx(c, 'name'))}</b> · ${esc(t('challengeStatus')[c.status])}${c.completed_on ? ` ${esc(shortDate(c.completed_on))}` : ''}
        ${c.coach_feedback ? `<br><span class="muted">${esc(t('coachFeedback'))}: ${esc(c.coach_feedback)}</span>` : ''}</p>`).join('')}</section>` : ''}`;

  main().querySelectorAll('.challenge').forEach((el) => {
    const c = active.find((x) => x.id === el.dataset.id);
    el.querySelector('.c-tick')?.addEventListener('click', async () => {
      await toggleToday(c, src.habitLogs, today);
      ctx.rerender();
    });
    el.querySelector('.c-value')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const cur = src.habitLogs.find((h) => h.challenge_id === c.id && h.date === today);
      await data.save('habit_logs', { ...(cur || {}), challenge_id: c.id, date: today, done: true, value: num(e.target.v.value), note: '' });
      toast(t('saved'));
      ctx.rerender();
    });
    el.querySelector('.c-complete').addEventListener('click', async () => {
      await data.save('challenges', { ...c, status: 'completed', completed_on: today });
      ctx.rerender();
    });
    el.querySelector('.c-stop').addEventListener('click', async () => {
      if (!confirm(t('confirmStopChallenge'))) return;
      await data.save('challenges', { ...c, status: 'stopped' });
      ctx.rerender();
    });
  });
}

export async function renderChallengeEdit(params) {
  const today = isoDate();
  const doc = await loadChallenges();
  const id = params.get('id');
  const tpl = doc.challenges.find((c) => c.key === params.get('tpl'));
  const c = id ? await data.get('challenges', id) : {
    template_key: tpl?.key || '', name: tpl?.name || '', name_he: tpl?.name_he || '', goal: tpl?.goal ? tx(tpl.goal) : '',
    kind: tpl?.kind || 'habit', auto_source: tpl?.auto_source || 'manual', days_per_week: tpl?.days_per_week ?? null,
    target_value: tpl?.target_value ?? null, baseline_value: null, unit: tpl?.unit || '',
    completion_criteria: tpl?.completion_criteria ? tx(tpl.completion_criteria) : '',
    start_date: today, end_date: tpl?.duration_weeks ? A.addDays(today, tpl.duration_weeks * 7 - 1) : null, status: 'active',
    coach_feedback: '', coach_feedback_at: null, completed_on: null,
  };
  if (!c) return void (location.hash = '#challenges');

  main().innerHTML = `
    ${progressNav('challenges')}
    <header class="page-head"><a class="back" href="#challenges">${icon(document.dir === 'rtl' ? 'chevronR' : 'chevronL')} ${esc(t('challenges'))}</a>
      <h1>${esc(id ? t('editChallenge') : t('startChallenge'))}</h1>
      ${tpl && tpl.status !== 'approved' ? `<p class="small notice">${esc(t('challengeDetailsPending'))}</p>` : ''}</header>
    <form id="challenge-form" class="card stack">
      <label class="field"><span>${esc(t('challengeName'))}</span><input name="name" required value="${esc(lx(c, 'name'))}"></label>
      <label class="field"><span>${esc(t('goal'))}</span><textarea dir="auto" name="goal" rows="2">${esc(c.goal)}</textarea></label>
      <div class="grid2">
        <label class="field"><span>${esc(t('startDate'))}</span><input type="date" name="start" required value="${c.start_date}"></label>
        <label class="field"><span>${esc(t('endDate'))}</span><input type="date" name="end" value="${c.end_date || ''}"></label>
      </div>
      <label class="field"><span>${esc(t('challengeKind'))}</span><select name="kind">
        <option value="habit" ${c.kind === 'habit' ? 'selected' : ''}>${esc(t('kindHabit'))}</option>
        <option value="measure" ${c.kind === 'measure' ? 'selected' : ''}>${esc(t('kindMeasure'))}</option></select></label>
      <div class="kind-habit grid2">
        <label class="field"><span>${esc(t('daysPerWeek'))}</span><input name="days" type="number" inputmode="numeric" min="1" max="7" value="${c.days_per_week ?? ''}"></label>
        <label class="field"><span>${esc(t('countFrom'))}</span><select name="auto">${SOURCES.map((s) =>
          `<option value="${s}" ${s === c.auto_source ? 'selected' : ''}>${esc(t('autoSources')[s])}</option>`).join('')}</select></label>
      </div>
      <div class="kind-measure grid3">
        <label class="field"><span>${esc(t('baseline'))}</span><input name="baseline" type="number" inputmode="decimal" step="any" value="${c.baseline_value ?? ''}"></label>
        <label class="field"><span>${esc(t('target'))}</span><input name="target" type="number" inputmode="decimal" step="any" value="${c.target_value ?? ''}"></label>
        <label class="field"><span>${esc(t('unit'))}</span><input name="unit" value="${esc(c.unit)}"></label>
      </div>
      <label class="field"><span>${esc(t('completionCriteria'))}</span><textarea dir="auto" name="criteria" rows="2">${esc(c.completion_criteria)}</textarea></label>
      <button class="btn primary" type="submit">${esc(t('save'))}</button>
      ${id ? `<button class="btn danger" type="button" id="c-delete">${esc(t('delete'))}</button>` : ''}
    </form>`;

  const f = document.getElementById('challenge-form');
  const sync = () => {
    f.querySelector('.kind-habit').hidden = f.kind.value !== 'habit';
    f.querySelector('.kind-measure').hidden = f.kind.value !== 'measure';
  };
  f.kind.addEventListener('change', sync);
  sync();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (f.end.value && f.end.value < f.start.value) return toast(t('endBeforeStart'), true);
    const he = settings.lang === 'he';
    const name = f.name.value.trim();
    await data.save('challenges', {
      ...c,
      name: he ? c.name || name : name, name_he: he ? name : c.name_he || '',
      goal: f.goal.value.trim(), kind: f.kind.value,
      auto_source: f.kind.value === 'habit' ? f.auto.value : 'manual',
      days_per_week: f.kind.value === 'habit' ? numOrNull(f.days.value) : null,
      baseline_value: f.kind.value === 'measure' ? numOrNull(f.baseline.value) : null,
      target_value: f.kind.value === 'measure' ? numOrNull(f.target.value) : null,
      unit: f.kind.value === 'measure' ? f.unit.value.trim() : '',
      completion_criteria: f.criteria.value.trim(), start_date: f.start.value, end_date: f.end.value || null,
    });
    toast(t('saved'));
    location.hash = '#challenges';
  });
  document.getElementById('c-delete')?.addEventListener('click', async () => {
    if (!confirm(t('confirmDelete'))) return;
    await data.remove('challenges', c.id);
    location.hash = '#challenges';
  });
}

/** Today screen: active challenges with today's tick (manual habits) or this week's count. */
export async function renderHabitsCard(box) {
  const uid = data.userId();
  const today = isoDate();
  const active = (await data.list('challenges', { athlete_id: uid, status: 'active' })).filter((c) => c.start_date <= today);
  if (!active.length) return void box.remove();
  const src = await sourcesFor(active);
  box.innerHTML = `<div class="section-head"><h2>${esc(t('habitsToday'))}</h2><a class="link small" href="#challenges">${esc(t('challenges'))}</a></div>
    ${active.map((c) => {
      const p = A.challengeProgress(c, src, today);
      const wk = p.weeks?.find((w) => w.current);
      const manual = c.kind === 'habit' && c.auto_source === 'manual';
      return `<div class="habit-row" data-id="${c.id}">
        ${manual ? `<label class="check-row"><input type="checkbox" class="h-tick" ${p.doneToday ? 'checked' : ''}> <b>${esc(lx(c, 'name'))}</b></label>`
          : `<span class="grow"><b>${esc(lx(c, 'name'))}</b></span>`}
        <span class="small muted">${c.kind === 'habit' && wk ? ltr(`${wk.count}${wk.target != null ? `/${wk.target}` : ''}`) + ' ' + esc(t('thisWeek')) : p.latest != null ? ltr(`${fmt(p.latest)} ${esc(c.unit)}`) : ''}</span>
      </div>`;
    }).join('')}`;
  box.querySelectorAll('.h-tick').forEach((cb) => cb.addEventListener('change', async () => {
    const c = active.find((x) => x.id === cb.closest('.habit-row').dataset.id);
    await toggleToday(c, src.habitLogs, today);
    ctx.rerender();
  }));
}
