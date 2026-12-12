import * as data from '../data.js';
import { ctx, nameOf, refreshBundle, blockSubtitle, canEditProgram } from '../ctx.js';
import { itemsByDate, itemStatus, weekOf, phaseOf, startOfWeek, loadTemplate, resetWorkout } from '../program.js';
import { planProgramUpdate, hasUpdate, applyProgramUpdate } from '../program-update.js';
import { isoDate, addDays } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, icon, toast, numOrNull, statusChip, busy, errorText } from '../ui.js';
import { KIND_ICON } from './today.js';

const STATUSES = ['approved', 'provisional', 'missing'];
const METHODS = ['straight', 'superset', 'pyramid', 'top_backoff', 'explosive', 'time_interval', 'distance_interval', 'mobility'];
const BLOCK_KINDS = ['prep', 'warmup', 'main', 'cooldown'];

function weekdayChips(selected, cls = '') {
  return `<div class="chips ${cls}">${t('weekdays')
    .map((n, wd) => `<button type="button" class="chip ${selected.includes(wd) ? 'on' : ''}" data-wd="${wd}" aria-pressed="${selected.includes(wd)}">${esc(n)}</button>`)
    .join('')}</div>`;
}

// ---------- Training: week + program ----------

/** A compact row of the week: English workout name, short type in the interface language, icon, chevron.
 *  Opening it shows the workout; nothing starts until "Start workout" there. */
function weekRow(item) {
  const tpl = item.template;
  const status = itemStatus(item);
  const name = tpl ? (tpl.kind === 'recovery' ? t('recoveryDay') : tpl.name || nameOf(tpl)) : item.session?.workout_name || '';
  const href = item.session ? `#workout?s=${item.session.id}` : `#workout?w=${tpl.id}&d=${item.date}`;
  const moved = item.movedFrom ? ` · ${esc(t('movedFrom', fmtDate(item.movedFrom, { weekday: 'short', day: 'numeric', month: 'numeric' })))}` : '';
  const row = `<a class="week-row status-${status}" href="${href}" data-date="${item.date}" data-w="${tpl?.id || ''}" data-s="${item.session?.id || ''}">
      <span class="kind-icon kind-${esc(tpl?.kind || 'strength')}">${icon(KIND_ICON[tpl?.kind] || 'training')}</span>
      <span class="grow"><b dir="ltr">${esc(name)}</b><span class="small muted">${esc(t('kind')[tpl?.kind] || '')}${moved}</span></span>
      ${status === 'planned' ? '' : `<span class="status-pill ${status}">${esc(t('sessionStatus')[status])}</span>`}
      ${icon(document.dir === 'rtl' ? 'chevronL' : 'chevronR')}
    </a>`;
  if (status === 'planned' || !item.session) return row;
  return `<div class="week-item">${row}<button type="button" class="week-reset small" data-reset="${esc(item.session.id)}">${icon('undo')} ${esc(t('resetWorkout'))}</button></div>`;
}

export async function renderTraining(params) {
  const b = ctx.bundle;
  const today = isoDate();
  const offset = +(params.get('wk') || 0);
  const from = addDays(startOfWeek(today), offset * 7);
  const to = addDays(from, 6);
  const items = await itemsByDate(b, from, to);
  const week = b ? weekOf(b.program, from) : null;
  const phase = b ? phaseOf(b.phases, week) : null;
  const inRange = b && week >= 1 && week <= b.program.weeks;

  // The week's progress: recovery days still waiting for the coach's content are not counted.
  // A newer program file than this program (whoever may edit the program sees it and decides).
  const tpl = b && canEditProgram() ? await loadTemplate().catch(() => null) : null;
  const update = tpl ? planProgramUpdate(b, tpl) : null;

  // The week's progress counts program workouts only: recovery days are not counted.
  const counted = [...items.values()].flat().filter((i) => i.template && i.template.kind !== 'recovery');
  const doneN = counted.filter((i) => itemStatus(i) === 'completed').length;
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const list = items.get(d) || [];
    days.push(`<div class="day-row ${d === today ? 'is-today' : ''}">
        <div class="day-label"><b>${esc(fmtDate(d, { weekday: 'short' }))}</b><span class="muted small">${esc(fmtDate(d, { day: 'numeric', month: 'numeric' }))}</span></div>
        <div class="day-items">${list.length ? list.map(weekRow).join('') : `<span class="muted small">${esc(t('restOrFree'))}</span>`}</div>
      </div>`);
  }

  main().innerHTML = `
    <header class="page-head"><h1>${esc(t('weekTitle'))}</h1></header>
    <section class="card">
      <div class="week-nav">
        <a class="icon-btn" href="#training?wk=${offset - 1}" aria-label="${esc(t('prevWeek'))}">${icon(document.dir === 'rtl' ? 'chevronR' : 'chevronL')}</a>
        <div class="center"><b>${esc(inRange ? t('weekN', week, b.program.weeks) : fmtDate(from, { day: 'numeric', month: 'short' }) + ' – ' + fmtDate(to, { day: 'numeric', month: 'short' }))}</b>
          ${phase && inRange ? `<div class="small muted">${esc(phase.name || nameOf(phase))}</div><div class="small muted">${esc(fmtDate(from,{day:'numeric',month:'short'}))} – ${esc(fmtDate(to,{day:'numeric',month:'short'}))}</div>` : ''}</div>
        <a class="icon-btn" href="#training?wk=${offset + 1}" aria-label="${esc(t('nextWeek'))}">${icon(document.dir === 'rtl' ? 'chevronL' : 'chevronR')}</a>
      </div>
      ${counted.length ? `<div class="week-progress"><div class="week-segments" role="img" aria-label="${esc(t('weekDoneOf', doneN, counted.length))}">${counted.map((_, i) => `<span class="${i < doneN ? 'done' : ''}"></span>`).join('')}</div>
        <span class="small muted">${esc(t('weekDoneOf', doneN, counted.length))}</span></div>` : ''}
    </section>
    <section class="card">${days.join('')}</section>

    ${update && hasUpdate(update) ? programUpdateCard(update) : ''}

    ${b && canEditProgram() ? `<section class="card">
      <h2>${esc(t('phases'))}</h2>
      ${b.phases.map((p) => `<details class="phase ${phase?.id === p.id && inRange ? 'current' : ''}" data-id="${p.id}">
          <summary><b>${esc(nameOf(p))}</b> <span class="muted small">${esc(t('weeksRange', p.week_start, p.week_end))}</span> ${statusChip(p.status)}</summary>
          <ul class="focus">${p.focus.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
          <label class="field"><span>${esc(t('coachNotes'))}</span><textarea dir="auto" rows="3" class="ph-notes">${esc(p.coach_notes)}</textarea></label>
          <label class="field"><span>${esc(t('focusLines'))}</span><textarea dir="auto" rows="4" class="ph-focus">${esc(p.focus.join('\n'))}</textarea></label>
        </details>`).join('')}
    </section>

    <section class="card">
      <h2>${esc(t('weeklyWorkouts'))}</h2>
      ${b.templates.map((w) => `<a class="list-row" href="#plan-workout?id=${w.id}">
          <span class="kind-icon kind-${esc(w.kind)}">${icon(KIND_ICON[w.kind] || 'training')}</span>
          <span class="grow"><b>${esc(nameOf(w))}</b> ${statusChip(w.status)}
            <span class="small muted">${esc(w.weekdays.map((d) => t('weekdays')[d]).join(' · ') || t('unscheduled'))}</span></span>
          ${icon(document.dir === 'rtl' ? 'chevronL' : 'chevronR')}
        </a>`).join('')}
      <a class="list-row" href="#exercises"><span class="kind-icon">${icon('edit')}</span><span class="grow"><b>${esc(t('exerciseLibrary'))}</b>
        <span class="small muted">${b.exercises.length}</span></span>${icon(document.dir === 'rtl' ? 'chevronL' : 'chevronR')}</a>
    </section>` : ''}`;

  document.getElementById('pu-apply')?.addEventListener('click', (e) => {
    busy(e.currentTarget, t('saving'), async () => {
      try {
        await applyProgramUpdate(update);
        await refreshBundle();
        toast(t('puApplied'));
        ctx.rerender();
      } catch (err) {
        toast(errorText(err), true);
      }
    });
  });

  main().querySelectorAll('[data-reset]').forEach((btn) => btn.addEventListener('click', async () => {
    const item = [...items.values()].flat().find((i) => i.session?.id === btn.dataset.reset);
    if (!item || !confirm(t('resetWorkoutConfirm'))) return;
    btn.disabled = true;
    try {
      await resetWorkout(item);
      toast(t('resetWorkoutDone'));
      ctx.rerender();
    } catch (err) { toast(errorText(err), true); btn.disabled = false; }
  }));
  main().querySelectorAll('details.phase').forEach((det) => {
    const p = b.phases.find((x) => x.id === det.dataset.id);
    det.querySelector('.ph-notes').addEventListener('change', async (e) => {
      p.coach_notes = e.target.value;
      await data.save('program_phases', p);
      toast(t('saved'));
    });
    det.querySelector('.ph-focus').addEventListener('change', async (e) => {
      p.focus = e.target.value.split('\n').map((s) => s.trim()).filter(Boolean);
      await data.save('program_phases', p);
      toast(t('saved'));
      ctx.rerender();
    });
  });
}

// ---------- Program update (a newer program file) ----------

function programUpdateCard(update) {
  const byWorkout = new Map();
  const added = [];
  const renamed = [];
  for (const it of update.items) {
    if (it.kind === 'exercise_added') { added.push(it.exercise); continue; }
    if (it.kind === 'exercise_renamed') { renamed.push(it); continue; }
    const key = it.workout.id;
    if (!byWorkout.has(key)) byWorkout.set(key, { workout: it.workout, items: [] });
    byWorkout.get(key).items.push(it);
  }
  const count = (list, kind) => list.filter((i) => i.kind === kind).length;
  const runFields = (list) => [...new Set(list.filter((i) => i.kind === 'run').map((i) => t('puRunFields')[i.field] || i.field))].join(', ');
  const rows = [...byWorkout.values()].map(({ workout: w, items }) => {
    const bits = [];
    if (count(items, 'workout_added')) bits.push(t('puWorkoutAdded'));
    const st = items.find((i) => i.kind === 'status');
    if (st) bits.push(t('puStatus', t('status')[st.from] || st.from, t('status')[st.to] || st.to));
    if (count(items, 'coach_notes')) bits.push(t('puCoachNotes'));
    if (count(items, 'block_added')) bits.push(t('puBlocks', count(items, 'block_added')));
    if (count(items, 'filled')) bits.push(t('puFilled', count(items, 'filled')));
    if (count(items, 'added')) bits.push(t('puAdded', count(items, 'added')));
    if (runFields(items)) bits.push(t('puRun', runFields(items)));
    const corrected = items.filter((i) => i.kind === 'corrected' || i.kind === 'corrected_added' || i.kind === 'removed');
    const notes = items.filter((i) => i.kind === 'note_replaced');
    const kept = items.filter((i) => i.kind === 'kept' || i.kind === 'conflict');
    return `<li><b>${esc(nameOf(w))}</b>${bits.length ? `: ${esc(bits.join(' · '))}` : ''}
      ${notes.map((n) => `<div class="small muted">${esc(t('puNoteReplaced', nameOf(n.exercise)))}: <bdi dir="auto">“${esc(n.from)}”</bdi> ${document.dir === 'rtl' ? '←' : '→'} <bdi dir="auto">“${esc(n.to)}”</bdi></div>`).join('')}
      ${corrected.length ? `<div class="small pu-corrected">${esc(t('puCorrected'))}:${['removed', 'corrected_added', 'corrected'].map((k) => {
        const list = corrected.filter((i) => i.kind === k);
        return list.length ? `<div class="small"><span class="muted">${esc(t('puCorrectedKind')[k])}:</span> ${list.map((i) => `<bdi dir="ltr">${esc(i.exercise?.name || '')}</bdi>`).join(', ')}</div>` : '';
      }).join('')}</div>` : ''}
      ${kept.length ? `<div class="small muted">${esc(t('puKept', kept.length))}: ${esc([...new Set(kept.map((k) => k.exercise ? nameOf(k.exercise) : t('puRunFields')[k.field] || k.field || t('coachNotes')))].join(', '))}</div>` : ''}</li>`;
  });
  return `<section class="card program-update" id="program-update">
      <h2>${icon('sync')} ${esc(t('programUpdate'))}</h2>
      <p class="small">${esc(t('puIntro', update.version))}</p>
      <ul class="pu-list">${rows.join('')}${added.length ? `<li><b>${esc(t('puNewExercises'))}</b>: ${esc(added.map(nameOf).join(', '))}</li>` : ''}${renamed.length ? `<li><b>${esc(t('puRenamed'))}</b>${renamed.map((r) => `<div class="small"><bdi dir="ltr">${esc(r.from)} → ${esc(r.to)}</bdi></div>`).join('')}</li>` : ''}</ul>
      <button class="btn primary block" id="pu-apply">${esc(t('puApply'))}</button>
    </section>`;
}

// ---------- Workout template editor ----------

export async function renderPlanWorkout(params) {
  const b = ctx.bundle;
  const w = b?.templates.find((x) => x.id === params.get('id'));
  if (!w) {
    location.hash = '#training';
    return;
  }
  const blocks = b.blocks.filter((x) => x.workout_id === w.id);
  const isRun = w.kind === 'run_intervals' || w.kind === 'run_easy';
  const plan = w.run_plan || {};
  const runField = (k, label, type = 'number') =>
    `<label class="field"><span>${esc(label)}</span><input data-run="${k}" type="${type}" ${type === 'number' ? 'inputmode="decimal" min="0"' : ''} value="${esc(plan[k] ?? '')}"></label>`;
  const exOptions = b.exercises.map((e) => `<option value="${e.id}">${esc(nameOf(e))}</option>`).join('');

  const presRow = (p) => {
    const ex = b.exerciseById.get(p.exercise_id);
    const f = (k, label, type = 'text', w2 = '') =>
      `<label class="mini ${w2}"><span>${esc(label)}</span><input data-f="${k}" type="${type}" dir="ltr" ${type === 'number' ? 'inputmode="decimal" min="0"' : ''} value="${esc(p[k] ?? '')}"></label>`;
    return `<div class="pres" data-id="${p.id}">
        <div class="pres-head"><b>${esc(nameOf(ex))}</b> ${statusChip(p.status)}
          <span class="pres-tools">
            <button class="icon-btn mv-up" aria-label="up">${icon('up')}</button>
            <button class="icon-btn mv-down" aria-label="down">${icon('down')}</button>
            <button class="icon-btn rm" aria-label="${esc(t('delete'))}">${icon('x')}</button>
          </span></div>
        <div class="pres-grid">
          ${f('sets', t('setsLabel'), 'number')}${f('reps', t('repsLabel'))}${f('weight', t('kg'), 'number')}
          ${f('rir', 'RIR')}${f('rpe', 'RPE')}${f('rest_sec', t('restSec'), 'number')}${f('tempo', t('tempo'))}
          <label class="mini"><span>${esc(t('method'))}</span><select data-f="method">${METHODS.map((m) => `<option value="${m}" ${p.method === m ? 'selected' : ''}>${esc(t('methods')[m])}</option>`).join('')}</select></label>
          <label class="mini"><span>${esc(t('statusLabel'))}</span><select data-f="status">${STATUSES.map((s) => `<option value="${s}" ${p.status === s ? 'selected' : ''}>${esc(t('status')[s])}</option>`).join('')}</select></label>
          ${f('superset_group', t('supersetGroup'))}
        </div>
        <label class="mini wide"><span>${esc(t('notes'))}</span><input data-f="notes" value="${esc(p.notes)}"></label>
      </div>`;
  };

  main().innerHTML = `
    <header class="page-head"><a class="back" href="#training">${icon(document.dir === 'rtl' ? 'chevronR' : 'chevronL')} ${esc(t('navTraining'))}</a>
      <h1>${esc(nameOf(w))}</h1><p class="muted">${esc(t('kind')[w.kind])}</p></header>
    <section class="card" id="w-meta">
      <div class="grid2">
        <label class="field"><span>${esc(t('nameEn'))}</span><input data-w="name" value="${esc(w.name)}"></label>
        <label class="field"><span>${esc(t('nameHe'))}</span><input data-w="name_he" value="${esc(w.name_he)}" dir="rtl"></label>
      </div>
      <div class="field"><span>${esc(t('days'))}</span>${weekdayChips(w.weekdays, 'w-days')}</div>
      <label class="field"><span>${esc(t('statusLabel'))}</span><select data-w="status">${STATUSES.map((s) => `<option value="${s}" ${w.status === s ? 'selected' : ''}>${esc(t('status')[s])}</option>`).join('')}</select></label>
      <label class="field"><span>${esc(t('coachNotes'))}</span><textarea dir="auto" data-w="coach_notes" rows="3">${esc(w.coach_notes)}</textarea></label>
    </section>
    ${isRun ? `<section class="card" id="run-plan"><h2>${esc(t('runPlan'))}</h2>
      <div class="grid2">
        ${runField('warmup_min', t('warmupMin'))}${runField('cooldown_min', t('cooldownMin'))}
        ${w.kind === 'run_intervals' ? runField('intervals', t('intervals')) + runField('work_sec', t('workSec')) + runField('recovery_sec', t('recoverySec')) + runField('pace', t('targetPace'), 'text')
          : runField('main_min', t('mainMin')) + runField('target_main_min', t('targetMainMin'))}
        ${runField('rpe', 'RPE', 'text')}
      </div>
      ${runField('note', t('notes'), 'text')}
    </section>` : ''}
    ${blocks.map((bl) => `<section class="card block" data-block="${bl.id}">
        <div class="section-head"><h2>${esc(t('blockKinds')[bl.kind])}</h2><span class="muted small">${esc(blockSubtitle(bl))}</span></div>
        ${b.prescriptions.filter((p) => p.block_id === bl.id).map(presRow).join('') || `<p class="muted small">${esc(t('blockEmpty'))}</p>`}
        <div class="add-ex"><select class="add-ex-select"><option value="">${esc(t('addExercise'))}…</option>${exOptions}</select></div>
      </section>`).join('')}
    <section class="card">
      <div class="add-block"><select id="new-block-kind">${BLOCK_KINDS.map((k) => `<option value="${k}">${esc(t('blockKinds')[k])}</option>`).join('')}</select>
        <button class="btn small secondary" id="add-block">${icon('plus')} ${esc(t('addBlock'))}</button></div>
    </section>`;

  const saveW = async () => {
    await data.save('workout_templates', w);
    toast(t('saved'));
  };
  main().querySelectorAll('[data-w]').forEach((el) =>
    el.addEventListener('change', () => {
      w[el.dataset.w] = el.value;
      saveW();
    }),
  );
  main().querySelector('.w-days').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    const wd = +chip.dataset.wd;
    w.weekdays = w.weekdays.includes(wd) ? w.weekdays.filter((x) => x !== wd) : [...w.weekdays, wd].sort();
    chip.classList.toggle('on');
    saveW();
  });
  main().querySelectorAll('[data-run]').forEach((el) =>
    el.addEventListener('change', () => {
      const k = el.dataset.run;
      w.run_plan = { ...(w.run_plan || {}), [k]: el.type === 'number' ? numOrNull(el.value) : el.value };
      saveW();
    }),
  );

  main().querySelectorAll('.pres').forEach((row) => {
    const p = b.prescriptions.find((x) => x.id === row.dataset.id);
    row.querySelectorAll('[data-f]').forEach((el) =>
      el.addEventListener('change', async () => {
        const k = el.dataset.f;
        p[k] = el.type === 'number' ? numOrNull(el.value) : el.value;
        if (k === 'sets' && p[k] != null) p[k] = Math.round(p[k]);
        if (k === 'rest_sec' && p[k] != null) p[k] = Math.round(p[k]);
        await data.save('exercise_prescriptions', p);
        toast(t('saved'));
      }),
    );
    const siblings = () => b.prescriptions.filter((x) => x.block_id === p.block_id).sort((a, c) => a.sort - c.sort);
    const move = async (dir) => {
      const list = siblings();
      const i = list.indexOf(p);
      const j = i + dir;
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      list.forEach((x, n) => (x.sort = n));
      await data.save('exercise_prescriptions', list);
      ctx.rerender();
    };
    row.querySelector('.mv-up').addEventListener('click', () => move(-1));
    row.querySelector('.mv-down').addEventListener('click', () => move(1));
    row.querySelector('.rm').addEventListener('click', async () => {
      if (!confirm(t('confirmDelete'))) return;
      await data.remove('exercise_prescriptions', p.id);
      await refreshBundle();
      ctx.rerender();
    });
  });

  main().querySelectorAll('.add-ex-select').forEach((sel) =>
    sel.addEventListener('change', async () => {
      if (!sel.value) return;
      const blockId = sel.closest('.block').dataset.block;
      const n = b.prescriptions.filter((x) => x.block_id === blockId).length;
      await data.save('exercise_prescriptions', {
        block_id: blockId, exercise_id: sel.value, sort: n, method: 'straight', superset_group: '', sets: null, reps: '',
        weight: null, rir: '', rpe: '', rest_sec: null, tempo: '', duration_sec: null, distance_m: null, notes: '', status: 'missing',
      });
      await refreshBundle();
      ctx.rerender();
    }),
  );
  document.getElementById('add-block').addEventListener('click', async () => {
    const kind = document.getElementById('new-block-kind').value;
    await data.save('workout_blocks', { workout_id: w.id, kind, name: '', sort: blocks.length });
    await refreshBundle();
    ctx.rerender();
  });
}

// ---------- Exercise library ----------

export async function renderExercises(params) {
  const b = ctx.bundle;
  const q = (params.get('q') || '').toLowerCase();
  const list = (b?.exercises || []).filter((e) => !q || (e.name + ' ' + e.name_he).toLowerCase().includes(q));
  main().innerHTML = `
    <header class="page-head"><a class="back" href="#training">${icon(document.dir === 'rtl' ? 'chevronR' : 'chevronL')} ${esc(t('navTraining'))}</a>
      <h1>${esc(t('exerciseLibrary'))}</h1></header>
    <section class="card">
      <input id="ex-search" type="search" placeholder="${esc(t('search'))}" value="${esc(q)}">
      <a class="btn small secondary block" href="#exercise?id=new">${icon('plus')} ${esc(t('newExercise'))}</a>
      ${list.map((e) => `<a class="list-row" href="#exercise?id=${e.id}">
          <span class="grow"><b>${esc(nameOf(e))}</b><span class="small muted">${esc([e.equipment && e.equipment !== 'None' ? e.equipment : '', e.primary_muscles.join(', ')].filter(Boolean).join(' · '))}</span></span>
          ${icon(document.dir === 'rtl' ? 'chevronL' : 'chevronR')}</a>`).join('')}
    </section>`;
  const s = document.getElementById('ex-search');
  s.addEventListener('change', () => (location.hash = '#exercises?q=' + encodeURIComponent(s.value)));
}

export async function renderExercise(params) {
  const b = ctx.bundle;
  const id = params.get('id');
  const e = id === 'new'
    ? { id: data.newId(), name: '', name_he: '', equipment: '', primary_muscles: [], secondary_muscles: [], movement_pattern: '', plane: '',
        objective: '', media_url: '', notes: '', alternatives: [], counts_for_volume: true }
    : b?.exercises.find((x) => x.id === id);
  if (!e) {
    location.hash = '#exercises';
    return;
  }
  const field = (k, label, opts = '') => `<label class="field"><span>${esc(label)}</span><input data-k="${k}" value="${esc(Array.isArray(e[k]) ? e[k].join(', ') : e[k])}" ${opts}></label>`;
  const isVideo = /\.(mp4|webm|mov)(\?|$)/i.test(e.media_url);
  main().innerHTML = `
    <header class="page-head"><a class="back" href="#exercises">${icon(document.dir === 'rtl' ? 'chevronR' : 'chevronL')} ${esc(t('exerciseLibrary'))}</a>
      <h1>${esc(nameOf(e) || t('newExercise'))}</h1></header>
    ${e.media_url ? `<section class="card media">${isVideo ? `<video src="${esc(e.media_url)}" controls playsinline></video>` : `<img src="${esc(e.media_url)}" alt="">`}</section>` : ''}
    <form class="card" id="ex-form">
      <div class="grid2">${field('name', t('nameEn'), 'required')}${field('name_he', t('nameHe'), 'dir="rtl"')}</div>
      ${field('equipment', t('equipment'))}
      <div class="grid2">${field('primary_muscles', t('primaryMuscles'))}${field('secondary_muscles', t('secondaryMuscles'))}</div>
      <div class="grid2">${field('movement_pattern', t('movementPattern'))}${field('plane', t('plane'))}</div>
      ${field('objective', t('objective'))}
      ${field('media_url', t('mediaUrl'), 'type="url" placeholder="https://…"')}
      ${field('alternatives', t('alternatives'))}
      <label class="field"><span>${esc(t('notes'))}</span><textarea dir="auto" data-k="notes" rows="3">${esc(e.notes)}</textarea></label>
      <label class="check-row"><input type="checkbox" data-k="counts_for_volume" ${e.counts_for_volume ? 'checked' : ''}> ${esc(t('countsForVolume'))}</label>
      <button class="btn primary block" type="submit">${esc(t('save'))}</button>
    </form>`;
  document.getElementById('ex-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const row = { ...e };
    ev.target.querySelectorAll('[data-k]').forEach((el) => {
      const k = el.dataset.k;
      if (el.type === 'checkbox') row[k] = el.checked;
      else if (Array.isArray(e[k])) row[k] = el.value.split(',').map((s) => s.trim()).filter(Boolean);
      else row[k] = el.value.trim();
    });
    if (!row.name) return;
    await data.save('exercises', row);
    await refreshBundle();
    toast(t('saved'));
    location.hash = '#exercises';
  });
}
