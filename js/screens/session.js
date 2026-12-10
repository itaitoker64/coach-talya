// Workout logging: strength / hybrid sets, run timer and run log, recovery.
import * as data from '../data.js';
import { ctx, nameOf, blockSubtitle } from '../ctx.js';
import { itemsByDate, ensureSession, setStatus, reschedule, previousSets, workoutTree, runSegments, weekOf, planOf, repTargets } from '../program.js';
import { addDays, isoDate, settings } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, icon, toast, num, numOrNull, fmt, mmss, parseMmss, statusChip, cue, keepAwake, ltr, runChart } from '../ui.js';
import { parseTcx, intervalStats } from '../wearables.js';
import { KIND_ICON } from './today.js';

export async function renderSession(params) {
  const b = ctx.bundle;
  let item;
  if (params.get('s')) {
    const s = await data.get('workout_sessions', params.get('s'));
    if (!s) return void (location.hash = '#today');
    const tpl = b?.templates.find((x) => x.id === s.workout_id) || null;
    item = { date: s.scheduled_date, template: tpl, session: s, plan: planOf(b, tpl, s.original_date || s.scheduled_date) };
  } else {
    const d = params.get('d') || isoDate();
    const items = (await itemsByDate(b, d, d)).get(d) || [];
    const tpl = b?.templates.find((x) => x.id === params.get('w')) || null;
    item = items.find((i) => i.template?.id === params.get('w')) || { date: d, template: tpl, session: null, plan: planOf(b, tpl, d) };
  }
  const tpl = item.template;
  if (!tpl && !item.session) return void (location.hash = '#today');

  const status = item.session?.status || 'planned';
  let wellness = item.session ? (await data.list('wellness_logs', { athlete_id: data.userId(), session_id: item.session.id }))[0] || null : null;
  const week = b ? weekOf(b.program, item.date) : null;
  const kind = tpl?.kind || 'strength';

  main().innerHTML = `
    <header class="page-head session-head">
      <a class="back" href="#today">${icon(document.dir === 'rtl' ? 'chevronR' : 'chevronL')} ${esc(t('navToday'))}</a>
    </header>
    <section class="session-hero kind-${esc(kind)} status-${status}">
      <div class="sh-top">
        <span class="kind-icon">${icon(KIND_ICON[kind] || 'training')}</span>
        <div class="grow">
          <p class="sh-when">${esc(fmtDate(item.date))}${week >= 1 ? ` · ${esc(t('weekShort', week))}` : ''}</p>
          <h1>${esc(tpl ? nameOf(tpl) : item.session.workout_name)} ${statusChip(tpl?.status)}</h1>
          <p class="sh-kind">${esc(t('kind')[kind] || '')} <span class="status-pill ${status}">${esc(t('sessionStatus')[status])}</span></p>
        </div>
      </div>
      <div class="sh-progress" hidden><div class="bar"><i></i></div><span class="small"></span></div>
      ${tpl?.coach_notes ? `<p class="coach-note" dir="auto">${esc(tpl.coach_notes)}</p>` : ''}
    </section>
    <div id="session-body"></div>
    <section class="card">
      <label class="field"><span>${esc(t('workoutNotes'))}</span><textarea dir="auto" id="s-notes" rows="3">${esc(item.session?.notes || '')}</textarea></label>
      <p class="small muted">${esc(t('onlyWhatWatchCant'))}</p>
      <div class="field"><span>${esc(t('sessionRpe'))}</span>
        <div class="rpe-scale" id="s-rpe" dir="ltr" role="group" aria-label="RPE">${Array.from({ length: 10 }, (_, i) => i + 1).map((n) =>
          `<button type="button" class="rpe r${n} ${item.session?.rpe === n ? 'on' : ''}" data-v="${n}" aria-pressed="${item.session?.rpe === n}">${n}</button>`).join('')}</div>
        <div class="scale-ends small muted" dir="ltr"><span>${esc(t('rpeEasy'))}</span><span>${esc(t('rpeMax'))}</span></div></div>
      <div id="wellness" class="stack">
        <div class="field"><span>${esc(t('fatigue15'))}</span>
          <div class="chips tap-scale" data-w="fatigue" dir="ltr">${[1, 2, 3, 4, 5].map((n) =>
            `<button type="button" class="chip ${wellness?.fatigue === n ? 'on' : ''}" data-v="${n}" aria-pressed="${wellness?.fatigue === n}">${n}</button>`).join('')}</div></div>
        <div class="field"><span>${esc(t('pain010'))}</span>
          <div class="pain-scale tap-scale" data-w="pain" dir="ltr">${Array.from({ length: 11 }, (_, i) => i).map((n) =>
            `<button type="button" class="chip ${wellness?.pain === n ? 'on' : ''}" data-v="${n}" aria-pressed="${wellness?.pain === n}">${n}</button>`).join('')}</div></div>
        <label class="field"><span>${esc(t('painWhere'))}</span><input data-w="pain_area" value="${esc(wellness?.pain_area || '')}"></label>
      </div>
      ${status === 'completed'
        ? `<p class="done-line">${icon('check')} ${esc(t('completedAt', new Date(item.session.completed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })))}</p>
           <button class="btn secondary block" id="reopen">${esc(t('reopen'))}</button>`
        : `<button class="btn primary block" id="complete">${icon('check')} ${esc(t('completeWorkout'))}</button>
           <div class="row-actions">
             <button class="btn small secondary" id="move-btn">${icon('move')} ${esc(t('move'))}</button>
             ${status === 'skipped' ? '' : `<button class="btn small secondary" id="skip-btn">${esc(t('skip'))}</button>`}
           </div>
           <div class="move-box" hidden><label class="field"><span>${esc(t('moveTo'))}</span><input type="date" id="move-date" value="${addDays(item.date, 1)}"></label>
             <button class="btn small primary" id="move-save">${esc(t('save'))}</button></div>`}
    </section>`;

  const body = document.getElementById('session-body');
  if (kind === 'run_intervals' || kind === 'run_easy') await renderRun(body, item);
  else if (kind === 'recovery' && !(b && workoutTree(b, tpl.id).some((bl) => bl.items.length))) {
    body.innerHTML = `<section class="card"><p class="muted">${esc(t('recoveryPending'))}</p></section>`;
  } else await renderSets(body, item);

  const saveSession = async (patch) => {
    const s = await ensureSession(item);
    item.session = await data.save('workout_sessions', { ...s, ...patch });
  };
  document.getElementById('s-notes').addEventListener('change', (e) => saveSession({ notes: e.target.value }));
  // Tap scales: tapping the chosen value again clears it.
  const tapScale = (box, cur, onPick) => box.querySelectorAll('[data-v]').forEach((btn) => btn.addEventListener('click', () => {
    const v = +btn.dataset.v;
    cur = cur === v ? null : v;
    box.querySelectorAll('[data-v]').forEach((x) => { const on = +x.dataset.v === cur; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    onPick(cur);
  }));
  tapScale(document.getElementById('s-rpe'), item.session?.rpe ?? null, (v) => saveSession({ rpe: v }));
  const well = { fatigue: wellness?.fatigue ?? null, pain: wellness?.pain ?? null };
  const saveWellness = async () => {
    const s = await ensureSession(item);
    wellness = await data.save('wellness_logs', {
      ...(wellness || { date: item.date, session_id: s.id, soreness: null, mood: null, notes: '' }),
      fatigue: well.fatigue, pain: well.pain, pain_area: document.querySelector('#wellness [data-w="pain_area"]').value.trim(),
    });
  };
  document.querySelectorAll('#wellness .tap-scale').forEach((box) => tapScale(box, well[box.dataset.w], (v) => { well[box.dataset.w] = v; saveWellness(); }));
  document.querySelector('#wellness [data-w="pain_area"]').addEventListener('change', saveWellness);

  // Sets done, live in the header (strength / hybrid).
  const prog = main().querySelector('.sh-progress');
  const updateProgress = () => {
    const rows = [...body.querySelectorAll('.set-row:not(.warmup), .mobility-row')];
    if (!rows.length) return void (prog.hidden = true);
    const done = rows.filter((r) => r.classList.contains('done')).length;
    prog.hidden = false;
    prog.querySelector('i').style.width = `${Math.round((done / rows.length) * 100)}%`;
    prog.querySelector('span').innerHTML = esc(t('setsDoneOf', done, rows.length));
  };
  updateProgress();
  body.addEventListener('click', () => requestAnimationFrame(updateProgress));
  document.getElementById('complete')?.addEventListener('click', async () => {
    await setStatus(item, 'completed');
    keepAwake(false);
    toast(t('workoutSaved'));
    location.hash = '#today';
  });
  document.getElementById('reopen')?.addEventListener('click', async () => {
    await setStatus(item, 'in_progress');
    ctx.rerender();
  });
  document.getElementById('skip-btn')?.addEventListener('click', async () => {
    await setStatus(item, 'skipped');
    location.hash = '#today';
  });
  document.getElementById('move-btn')?.addEventListener('click', () => {
    const box = main().querySelector('.move-box');
    box.hidden = !box.hidden;
  });
  document.getElementById('move-save')?.addEventListener('click', async () => {
    const d = document.getElementById('move-date').value;
    if (!d) return;
    await reschedule(item, d);
    toast(t('moved'));
    location.hash = '#training';
  });
}

// ---------- strength / hybrid ----------

/** "1 × 3–5 + 3 × 6–8" for a top set with back-off sets; otherwise "sets × reps". */
function setsText(p) {
  const targets = String(p.reps || '').includes(';') ? repTargets(p) : null;
  if (!targets) return `${p.sets || '?'} × ${p.reps || '?'}`;
  const groups = [];
  for (const r of targets) {
    if (groups.length && groups.at(-1).r === r) groups.at(-1).n++;
    else groups.push({ r, n: 1 });
  }
  return groups.map((g) => `${g.n} × ${g.r}`).join(' + ');
}

/** The prescription as HTML: numbers and ranges are kept left-to-right ("3 × 5–7" must not turn into "7–5 × 3" in Hebrew). */
function prescriptionHtml(p) {
  if (p.status === 'missing' && !p.sets && !p.reps) return esc(t('prescriptionPending'));
  const n = (x) => ltr(esc(x));
  const bits = [];
  if (p.sets || p.reps) bits.push(n(setsText(p)));
  if (p.weight != null) bits.push(`${n(fmt(p.weight))} ${esc(t('kg'))}`);
  if (p.rir) bits.push(n(`RIR ${p.rir}`));
  if (p.rpe) bits.push(n(`RPE ${p.rpe}`));
  if (p.rest_sec) bits.push(`${esc(t('rest'))} ${n(mmss(p.rest_sec))}`);
  if (p.tempo) bits.push(`${esc(t('tempo'))} ${n(p.tempo)}`);
  return bits.join(' · ');
}

async function renderSets(body, item) {
  const b = ctx.bundle;
  const tree = workoutTree(b, item.template.id);
  const overrides = item.session?.overrides || {};
  const exFor = (p) => b.exerciseById.get(overrides[p.id] || p.exercise_id) || p.exercise;
  const logs = item.session ? await data.list('set_logs', { session_id: item.session.id }) : [];
  const logKey = (pid, i) => `${pid}:${i}`;
  const logMap = new Map(logs.map((l) => [logKey(l.prescription_id, l.set_index), l]));
  const allEx = tree.flatMap((bl) => bl.items.map((p) => exFor(p)?.id)).filter(Boolean);
  const prev = await previousSets([...new Set(allEx)], item.session?.id);
  // Sets in the preparation and warm-up blocks are warm-up sets: they never count toward volume or records.
  const warmBlock = new Set(tree.filter((bl) => bl.kind === 'prep' || bl.kind === 'warmup').flatMap((bl) => bl.items.map((p) => p.id)));
  const targetsOf = new Map(tree.flatMap((bl) => bl.items).map((p) => [p.id, repTargets(p)]));
  // Last time's working sets are hints for working sets only — not for the ramp-up before them.
  const lastOf = (p, ex) => (warmBlock.has(p.id) ? [] : prev.get(ex.id) || []);
  // A superset rests after the pair: the rest timer starts after the last exercise of the group, not between them.
  const pairEnd = new Set(tree.flatMap((bl) => {
    const last = new Map();
    for (const p of bl.items) if (p.method === 'superset' && p.superset_group) last.set(p.superset_group, p.id);
    return [...last.values()];
  }));
  const restAfter = (p) => (p.method === 'superset' && p.superset_group && !pairEnd.has(p.id) ? 0 : p.rest_sec || 0);


  const he = settings.lang === 'he';
  const L = (en, heb) => he ? heb : en;
  const setGuide = (p, i) => {
    const target = targetsOf.get(p.id)?.[i] || p.reps || '';
    const reps = target.replace('/direction/arm', L(' each direction per arm',' לכל כיוון בכל יד')).replace('/side', L(' per side',' בכל צד'));
    let kind = L('Working set','סט עבודה');
    let action = L('Complete the reps with control.','בצע את החזרות בשליטה.');
    if (warmBlock.has(p.id)) {
      kind = L('Warm-up','סט חימום'); action = L('Use a light load; increase gradually without fatigue.','התחל קל והעלה משקל בהדרגה, בלי להתעייף.');
    } else if (p.method === 'top_backoff') {
      kind = i === 0 ? L('Top set','סט כבד') : L('Back-off set','סט הפחתת משקל');
      action = i === 0 ? L('Use a heavy controlled load.','בחר משקל כבד בשליטה.') : L('Use 10–15% less than the top set.','הפחת 10–15% ממשקל הסט הכבד.');
    } else if (p.method === 'pyramid') {
      kind = L('Ascending pyramid','פירמידה עולה'); action = i === 0 ? L('Start with a controlled load.','התחל במשקל נשלט.') : L('Increase load if the previous set met the effort target.','העלה משקל אם עמדת ביעד המאמץ בסט הקודם.');
    } else if (p.method === 'superset') {
      kind = L('Superset','סופרסט'); action = pairEnd.has(p.id) ? L('Rest after this exercise, then repeat the pair.','נוח אחרי התרגיל הזה ואז חזור על הזוג.') : L('Go straight to the paired exercise without resting.','עבור מיד לתרגיל הבא בזוג, ללא מנוחה.');
    } else if (p.method === 'explosive') {
      kind = L('Power set','סט כוח מתפרץ'); action = L('Move explosively with control; stop if speed or technique drops.','בצע בתנועה מהירה ונשלטת; עצור אם המהירות או הטכניקה נפגעות.');
    }
    return {kind, action, reps};
  };

  const swappedWeight = (p, ex) => ex.id === p.exercise_id ? p.weight : null;
  const setRow = (p, i, ex) => {
    const l = logMap.get(logKey(p.id, i)) || {};
    const warm = l.is_warmup ?? warmBlock.has(p.id);
    const last = lastOf(p, ex);
    const ref = last[i] || last[last.length - 1];
    const target = targetsOf.get(p.id)?.[i];
    const wHint = warm ? '' : (['top_backoff','pyramid'].includes(p.method) ? (last[i]?.weight ?? (i === 0 ? swappedWeight(p, ex) : null) ?? '') : (swappedWeight(p, ex) ?? ref?.weight ?? ''));
    const guide = setGuide(p, i);
    const rHint = parseInt(target ?? p.reps, 10) || ref?.reps || '';
    const rirHint = parseInt(p.rir, 10);
    return `<div class="set-row ${l.done ? 'done' : ''} ${warm ? 'warmup' : ''}" data-p="${p.id}" data-i="${i}" style="flex-wrap:wrap">
        <div style="flex-basis:100%;font-size:.8rem;padding:5px 0"><b>${esc(guide.kind)} ${i+1}${guide.reps ? ` · ${esc(guide.reps)}` : ''}${guide.reps ? ` ${esc(L('reps','חזרות'))}` : ''}</b><div class="muted">${esc(guide.action)}${!warm && p.rir ? ` · ${esc(L('Reps in reserve: ','חזרות שנותרו במאגר: ') + p.rir)}` : ''}</div></div>
        <button class="set-num" title="${esc(t('warmupToggle'))}" aria-label="${esc(t('warmupToggle'))}">${warm ? 'W' : i + 1}</button>
        <label class="set-field"><input class="w" type="number" inputmode="decimal" step="0.5" min="0" value="${esc(l.weight ?? (l.done || item.session?.status === 'completed' ? '' : wHint))}" placeholder="${esc(wHint)}"><span>${esc(t('kg'))}</span></label>
        <label class="set-field"><input class="r" type="number" inputmode="numeric" min="0" value="${l.reps ?? ''}" placeholder="${esc(rHint)}"><span>${esc(t('repsShort'))}</span></label>
        <label class="set-field narrow"><input class="rir" type="number" inputmode="numeric" min="0" max="10" value="${l.rir ?? ''}" placeholder="${Number.isFinite(rirHint) ? rirHint : ''}"><span>RIR</span></label>
        <button class="set-check" aria-pressed="${!!l.done}" aria-label="✓">${icon('check')}</button>
      </div>`;
  };

  const exerciseHtml = (p) => {
    const ex = exFor(p);
    const swapped = overrides[p.id] && overrides[p.id] !== p.exercise_id;
    if (p.method === 'mobility') {
      const l = logMap.get(logKey(p.id, 0)) || {};
      return `<div class="mobility-row ${l.done ? 'done' : ''}" data-p="${p.id}">
          <span class="grow"><b>${esc(nameOf(ex))}</b>${p.reps || p.duration_sec ? `<span class="small muted"> ${ltr(esc(p.reps || mmss(p.duration_sec)))}</span>` : ''}
          ${p.notes ? `<div class="small muted" dir="auto">${esc(p.notes)}</div>` : ''}</span>
          <button class="set-check mob" aria-pressed="${!!l.done}" aria-label="✓">${icon('check')}</button>
        </div>`;
    }
    const last = lastOf(p, ex);
    const loggedCount = logs.filter((l) => l.prescription_id === p.id).reduce((m, l) => Math.max(m, l.set_index + 1), 0);
    const rows = Math.max(p.sets || 1, targetsOf.get(p.id)?.length || 0, loggedCount);
    return `<div class="exercise" data-p="${p.id}" data-rest="${restAfter(p)}">
        <div class="ex-head"><h3>${esc(nameOf(ex))}${swapped ? ` <span class="small muted">(${esc(t('swappedFrom', nameOf(p.exercise)))})</span>` : ''}</h3>
          <button class="icon-btn swap" aria-label="${esc(t('swapExercise'))}" title="${esc(t('swapExercise'))}">${icon('swap')}</button></div>
        <p class="small ${p.status === 'missing' ? 'pending' : 'muted'}">${p.method !== 'straight' ? `<span class="method">${esc(t('methods')[p.method])}</span> ` : ''}${prescriptionHtml(p)}</p>
        ${last.length ? `<p class="last small">${esc(t('lastTime'))}: ${ltr(last.map((s) => `${fmt(s.weight)}×${s.reps}${s.rir != null ? ` @${s.rir}` : ''}`).join(', '))}</p>` : ''}
        ${p.notes ? `<p class="muted small" dir="auto">${esc(p.notes)}</p>` : ''}
        ${ex.media_url ? `<a class="small" href="${esc(ex.media_url)}" target="_blank" rel="noopener">${esc(t('demo'))}</a>` : ''}
        <div class="swap-box" hidden><select class="swap-select"><option value="">${esc(t('chooseExercise'))}…</option>
          ${[p.exercise_id, ...b.exercises.filter((e) => ex.alternatives.includes(e.name)).map((e) => e.id)].concat(b.exercises.map((e) => e.id))
            .filter((id, i, a) => a.indexOf(id) === i).map((id) => `<option value="${id}">${esc(nameOf(b.exerciseById.get(id)))}${id === p.exercise_id ? ` (${esc(t('planned'))})` : ''}</option>`).join('')}
        </select></div>
        ${!warmBlock.has(p.id) ? `<p class="small muted">${esc(L('Weight fields are editable. Suggested weight comes from your plan or previous completed sets.','אפשר לשנות את המשקל בתיבה. ההצעה מבוססת על התוכנית או על סטים קודמים שבוצעו.'))}</p>` : ''}
        <div class="sets">${Array.from({ length: rows }, (_, i) => setRow(p, i, ex)).join('')}</div>
        <button class="btn small secondary add-set">${icon('plus')} ${esc(t('addSet'))}</button>
      </div>`;
  };

  body.innerHTML = tree.length
    ? tree.map((bl) => `<section class="card">
        <h2 class="block-title">${esc(t('blockKinds')[bl.kind])}${blockSubtitle(bl) ? ` <span class="muted small">${esc(blockSubtitle(bl))}</span>` : ''}</h2>
        ${bl.items.length ? bl.items.map(exerciseHtml).join('') : `<p class="muted small">${esc(t('blockPending'))}</p>`}
      </section>`).join('')
    : `<section class="card"><p class="muted">${esc(t('blockPending'))}</p></section>`;

  const presById = new Map(tree.flatMap((bl) => bl.items).map((p) => [p.id, p]));

  async function saveSet(pid, i, patch) {
    const s = await ensureSession(item);
    const p = presById.get(pid);
    const ex = exFor(p);
    const key = logKey(pid, i);
    const row = await data.save('set_logs', {
      ...(logMap.get(key) || { session_id: s.id, prescription_id: pid, set_index: i, is_warmup: warmBlock.has(pid), done: false }),
      exercise_id: ex.id,
      exercise_name: ex.name,
      ...patch,
    });
    logMap.set(key, row);
  }

  body.querySelectorAll('.set-row').forEach(bindSetRow);
  function bindSetRow(row) {
    const pid = row.dataset.p;
    const i = +row.dataset.i;
    const w = row.querySelector('.w');
    const r = row.querySelector('.r');
    const rir = row.querySelector('.rir');
    const check = row.querySelector('.set-check');
    const vals = () => ({ weight: numOrNull(w.value), reps: numOrNull(r.value) == null ? null : Math.round(num(r.value)), rir: numOrNull(rir.value) });
    [w, r, rir].forEach((el) => el.addEventListener('change', () => saveSet(pid, i, vals())));
    row.querySelector('.set-num').addEventListener('click', async () => {
      const warm = !row.classList.contains('warmup');
      row.classList.toggle('warmup', warm);
      row.querySelector('.set-num').textContent = warm ? 'W' : i + 1;
      await saveSet(pid, i, { is_warmup: warm });
    });
    check.addEventListener('click', async () => {
      const done = check.getAttribute('aria-pressed') !== 'true';
      if (done) {
        if (w.value === '' && w.placeholder !== '') w.value = w.placeholder;
        if (r.value === '' && r.placeholder !== '') r.value = r.placeholder;
      }
      check.setAttribute('aria-pressed', String(done));
      row.classList.toggle('done', done);
      await saveSet(pid, i, { ...vals(), done });
      const rest = +row.closest('.exercise').dataset.rest;
      if (done && rest && !row.classList.contains('warmup')) startRest(rest);
    });
  }

  body.querySelectorAll('.mobility-row').forEach((row) => {
    const btn = row.querySelector('.set-check');
    btn.addEventListener('click', async () => {
      const done = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', String(done));
      row.classList.toggle('done', done);
      await saveSet(row.dataset.p, 0, { done });
    });
  });

  body.querySelectorAll('.add-set').forEach((btn) =>
    btn.addEventListener('click', () => {
      const exEl = btn.closest('.exercise');
      const p = presById.get(exEl.dataset.p);
      const sets = exEl.querySelector('.sets');
      sets.insertAdjacentHTML('beforeend', setRow(p, sets.children.length, exFor(p)));
      bindSetRow(sets.lastElementChild);
    }),
  );

  body.querySelectorAll('.swap').forEach((btn) =>
    btn.addEventListener('click', () => {
      const box = btn.closest('.exercise').querySelector('.swap-box');
      box.hidden = !box.hidden;
    }),
  );
  body.querySelectorAll('.swap-select').forEach((sel) =>
    sel.addEventListener('change', async () => {
      if (!sel.value) return;
      const pid = sel.closest('.exercise').dataset.p;
      const s = await ensureSession(item);
      const ov = { ...(s.overrides || {}) };
      if (sel.value === presById.get(pid).exercise_id) delete ov[pid];
      else ov[pid] = sel.value;
      item.session = await data.save('workout_sessions', { ...s, overrides: ov });
      location.hash = `#workout?s=${item.session.id}`;
      ctx.rerender();
    }),
  );
}

let restTimer;
function startRest(seconds) {
  const el = document.getElementById('rest-timer');
  const end = Date.now() + seconds * 1000;
  clearInterval(restTimer);
  const tick = () => {
    const left = Math.max(0, Math.round((end - Date.now()) / 1000));
    el.textContent = `${t('rest')} ${mmss(left)}`;
    if (!left) {
      clearInterval(restTimer);
      cue(true);
      setTimeout(() => el.classList.remove('show'), 1500);
    }
  };
  el.classList.add('show');
  el.onclick = () => {
    clearInterval(restTimer);
    el.classList.remove('show');
  };
  tick();
  restTimer = setInterval(tick, 500);
}

// ---------- runs ----------

function runSummary(plan, kind) {
  const bits = [];
  if (plan.warmup_min) bits.push(t('warmupN', plan.warmup_min));
  if (kind === 'run_intervals' && plan.intervals) {
    bits.push(`${plan.intervals} × ${mmss(plan.work_sec)}${plan.pace ? ` @ ${plan.pace}` : ''}`);
    if (plan.recovery_sec) bits.push(t('recoveryN', mmss(plan.recovery_sec)));
  }
  if (plan.main_min) bits.push(t('easyRunN', plan.main_min));
  if (plan.rpe) bits.push(`RPE ${plan.rpe}`);
  if (plan.cooldown_min) bits.push(t('cooldownN', plan.cooldown_min));
  return bits.join(' · ');
}

let timer = null; // { segs, idx, segEnd, pausedLeft, iv }

async function renderRun(body, item) {
  const plan = item.plan || item.template?.run_plan || {};
  const kind = item.template.kind;
  const segs = runSegments(plan);
  const total = segs.reduce((a, s) => a + s.sec, 0);
  const log = item.session?.run_log || {};
  const intervals = log.intervals || Array.from({ length: plan.intervals || 0 }, () => ({}));
  const activity = item.session
    ? (await data.list('activities', { athlete_id: data.userId(), matched_session_id: item.session.id }, '-start_time'))[0] || null
    : null;
  const stats = activity ? intervalStats(activity, plan) : null;

  body.innerHTML = `
    <section class="card">
      <p><b>${esc(runSummary(plan, kind))}</b></p>
      ${plan.weekPending ? `<p class="small pending" id="run-week-pending">${esc(t('runWeekPending', plan.week))}</p>` : ''}
      <p class="muted small">${esc(t('totalTime'))}: ${ltr(mmss(total))}${plan.target_main_min ? ` · ${esc(t('progressTo', plan.target_main_min))}` : ''}</p>
      ${plan.warmup_note ? `<p class="small" dir="auto"><b>${esc(t('segKinds').warmup)}:</b> ${esc(plan.warmup_note)}</p>` : ''}
      ${plan.cooldown_note ? `<p class="small" dir="auto"><b>${esc(t('segKinds').cooldown)}:</b> ${esc(plan.cooldown_note)}</p>` : ''}
      ${plan.note ? `<p class="muted small" dir="auto">${esc(plan.note)}</p>` : ''}
    </section>
    ${segs.length ? `<section class="card run-timer" id="run-timer">
      <div class="seg-strip" dir="ltr">${segs.map((s, i) => `<i class="seg ${s.kind}" data-i="${i}" style="flex:${s.sec}"></i>`).join('')}</div>
      <div class="timer-label" id="tm-label">${esc(t('segKinds')[segs[0].kind])}</div>
      <div class="timer-big" id="tm-left" dir="ltr">${mmss(segs[0].sec)}</div>
      <div class="timer-next muted small" id="tm-next"></div>
      <div class="timer-controls">
        <button class="btn primary" id="tm-play">${icon('play')} ${esc(t('start'))}</button>
        <button class="btn secondary" id="tm-skip">${icon('skip')} ${esc(t('nextSeg'))}</button>
        <button class="btn secondary" id="tm-reset">${esc(t('reset'))}</button>
      </div>
      <p class="muted small center">${esc(t('timerHint'))}</p>
    </section>` : ''}
    <section class="card" id="watch-data">
      <h2>${icon('watch')} ${esc(t('watchData'))}</h2>
      ${activity ? `
        <p class="small"><span class="source-chip">${esc(t('sources')[activity.source] || activity.source)}</span>
          ${esc(new Date(activity.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</p>
        <div class="stat-row" dir="ltr">
          <div><small>${esc(t('durationMin'))}</small><b>${activity.duration_sec ? mmss(activity.duration_sec) : '–'}</b></div>
          <div><small>${esc(t('distanceKm'))}</small><b>${activity.distance_m ? fmt(activity.distance_m / 1000, 2) : '–'}</b></div>
          <div><small>${esc(t('avgPace'))}</small><b>${activity.avg_pace_sec_km ? mmss(activity.avg_pace_sec_km) : '–'}</b></div>
          <div><small>${esc(t('avgHr'))}</small><b>${activity.avg_hr ?? '–'}</b></div>
        </div>
        ${activity.detail_status === 'pending' && !(activity.laps || []).length ? `<p class="small muted">${esc(t('detailPending'))}</p>` : ''}
        ${activity.detail_status === 'failed' ? `<p class="small muted">${esc(t('detailFailed'))}</p>` : ''}
        ${runChart(activity)}
        ${kind === 'run_intervals' ? `
          <p class="small">${esc(t('intervalsFound', stats.reps.length, stats.planned ?? '?'))}${stats.recovery_hr != null ? ` · ${esc(t('recoveryHr'))}: ${ltr(`−${stats.recovery_hr}`)}` : ''}</p>
          ${stats.reps.length ? `<div class="table-wrap"><table class="items" dir="ltr" id="watch-intervals"><thead><tr><th>#</th><th>${esc(t('pace'))}</th><th>${esc(t('distanceM'))}</th><th>${esc(t('avgHr'))}</th><th>${esc(t('maxHr'))}</th>${stats.reps.some((r) => r.hr_drop != null) ? `<th>${esc(t('hrDrop'))}</th>` : ''}</tr></thead>
            <tbody>${stats.reps.map((r) => `<tr><td>${r.n}</td><td>${r.pace_sec_km ? mmss(r.pace_sec_km) : '–'}</td><td>${r.distance_m ?? '–'}</td><td>${r.avg_hr ?? '–'}</td><td>${r.max_hr ?? '–'}</td>${stats.reps.some((x) => x.hr_drop != null) ? `<td>${r.hr_drop != null ? `−${r.hr_drop}` : '–'}</td>` : ''}</tr>`).join('')}</tbody></table></div>
            ${stats.reps.some((r) => r.hr_drop != null) ? `<p class="small muted">${esc(t('recoveryHint'))}</p>` : ''}` : ''}
          <div id="watch-chart"></div>` : ''}
        <button class="btn small secondary" id="unlink-activity">${esc(t('notThisRun'))}</button>`
      : `<p class="small muted">${esc(t('watchNotConnected'))}</p>
        <label class="btn secondary file-btn">${icon('upload')} ${esc(t('importTcx'))}<input type="file" id="tcx-file" accept=".tcx,application/vnd.garmin.tcx+xml,application/xml,text/xml" hidden></label>`}
    </section>
    <details class="card" id="run-log" ${activity ? '' : log.source === 'manual' && (log.duration_min || (log.intervals || []).some((i) => i.pace)) ? 'open' : ''}>
      <summary><h2>${esc(t(activity ? 'manualLogAlso' : 'manualLog'))}</h2></summary>
      ${kind === 'run_intervals' ? `<div class="table-wrap"><table class="items intervals" dir="ltr">
          <thead><tr><th>#</th><th>${esc(t('pace'))}</th><th>${esc(t('distanceM'))}</th><th>${esc(t('avgHr'))}</th><th>RPE</th></tr></thead>
          <tbody>${intervals.map((iv, i) => `<tr data-i="${i}"><td>${i + 1}</td>
            <td><input data-k="pace" placeholder="4:35" value="${esc(iv.pace || '')}"></td>
            <td><input data-k="distance_m" type="number" inputmode="numeric" value="${esc(iv.distance_m ?? '')}"></td>
            <td><input data-k="hr" type="number" inputmode="numeric" value="${esc(iv.hr ?? '')}"></td>
            <td><input data-k="rpe" type="number" inputmode="decimal" step="0.5" value="${esc(iv.rpe ?? '')}"></td></tr>`).join('')}</tbody>
        </table></div>
        <div id="interval-chart"></div>` : ''}
      <div class="grid2">
        <label class="field"><span>${esc(t('durationMin'))}</span><input data-sum="duration_min" type="number" inputmode="decimal" value="${esc(log.duration_min ?? '')}"></label>
        <label class="field"><span>${esc(t('distanceKm'))}</span><input data-sum="distance_km" type="number" inputmode="decimal" step="0.01" value="${esc(log.distance_km ?? '')}"></label>
        <label class="field"><span>${esc(t('avgHr'))}</span><input data-sum="avg_hr" type="number" inputmode="numeric" value="${esc(log.avg_hr ?? '')}"></label>
        <label class="field"><span>${esc(t('avgPace'))}</span><input data-sum="avg_pace" placeholder="5:40" value="${esc(log.avg_pace ?? '')}"></label>
      </div>
      <p class="muted small">${esc(t('sourceManual'))}</p>
    </details>`;

  const saveLog = async () => {
    const s = await ensureSession(item);
    const runLog = { ...(s.run_log || {}), source: 'manual' };
    if (kind === 'run_intervals') {
      runLog.intervals = [...body.querySelectorAll('.intervals tbody tr')].map((tr) => {
        const g = (k) => tr.querySelector(`[data-k="${k}"]`).value.trim();
        return { pace: parseMmss(g('pace')) != null ? g('pace') : '', distance_m: numOrNull(g('distance_m')), hr: numOrNull(g('hr')), rpe: numOrNull(g('rpe')) };
      });
    }
    body.querySelectorAll('[data-sum]').forEach((el) => {
      runLog[el.dataset.sum] = el.dataset.sum === 'avg_pace' ? (parseMmss(el.value) != null ? el.value.trim() : '') : numOrNull(el.value);
    });
    item.session = await data.save('workout_sessions', { ...s, run_log: runLog });
    drawIntervals(runLog.intervals);
  };
  body.querySelectorAll('#run-log input').forEach((el) => el.addEventListener('change', saveLog));

  function drawIntervals(list, boxId = 'interval-chart') {
    const box = document.getElementById(boxId);
    if (!box || !list) return;
    const secs = list.map((iv) => parseMmss(iv.pace));
    const valid = secs.filter((x) => x != null);
    if (valid.length < 2) return void (box.innerHTML = '');
    const best = Math.min(...valid);
    const worst = Math.max(...valid);
    box.innerHTML = `<h3 class="sub">${esc(t('intervalConsistency'))}</h3>
      <div class="ivals" dir="ltr">${secs.map((s, i) => `<div class="ival"><span>${i + 1}</span>
        <i style="width:${s == null ? 0 : 40 + 60 * (worst === best ? 1 : (worst - s) / (worst - best))}%"></i>
        <b>${s == null ? '–' : mmss(s)}</b></div>`).join('')}</div>
      <p class="small muted">${esc(t('spread'))}: ${ltr(mmss(worst - best))}</p>`;
  }
  drawIntervals(intervals);
  if (stats?.reps.length >= 2) drawIntervals(stats.reps.map((r) => ({ pace: r.pace_sec_km ? mmss(r.pace_sec_km) : '' })), 'watch-chart');

  document.getElementById('tcx-file')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    let row;
    try {
      row = parseTcx(await file.text());
    } catch {
      return void toast(t('tcxUnreadable'), true);
    }
    const s = await ensureSession(item);
    const dup = row.external_id ? (await data.list('activities', { athlete_id: data.userId(), source: 'file', external_id: row.external_id }))[0] : null;
    await data.save('activities', { ...(dup || {}), ...row, matched_session_id: s.id, match_status: 'confirmed', match_score: null, raw: null, file_path: null });
    toast(t('watchImported'));
    ctx.rerender();
  });
  document.getElementById('unlink-activity')?.addEventListener('click', async () => {
    await data.save('activities', { ...activity, matched_session_id: null, match_status: 'rejected' });
    ctx.rerender();
  });

  if (!segs.length) return;
  // Timer
  const el = (id) => document.getElementById(id);
  const show = () => {
    if (!el('tm-left')) return stop();
    const seg = segs[timer.idx];
    const left = timer.running ? (timer.segEnd - Date.now()) / 1000 : timer.pausedLeft;
    el('tm-left').textContent = mmss(left);
    el('tm-label').textContent = t('segKinds')[seg.kind] + (seg.n ? ` ${seg.n}/${plan.intervals}` : '');
    el('tm-label').className = 'timer-label ' + seg.kind;
    const next = segs[timer.idx + 1];
    el('tm-next').textContent = next ? `${t('next')}: ${t('segKinds')[next.kind]} ${mmss(next.sec)}` : '';
    document.querySelectorAll('.seg').forEach((s, i) => s.classList.toggle('past', i < timer.idx));
    document.querySelectorAll('.seg').forEach((s, i) => s.classList.toggle('now', i === timer.idx));
    el('tm-play').innerHTML = timer.running ? `${icon('pause')} ${esc(t('pause'))}` : `${icon('play')} ${esc(t(timer.started ? 'resume' : 'start'))}`;
  };
  const advance = () => {
    timer.idx++;
    if (timer.idx >= segs.length) {
      timer.idx = segs.length - 1;
      timer.running = false;
      timer.pausedLeft = 0;
      clearInterval(timer.iv);
      cue(true);
      keepAwake(false);
      el('tm-label') && (el('tm-label').textContent = t('runDone'));
      return;
    }
    cue(segs[timer.idx].kind === 'work');
    timer.segEnd = Date.now() + segs[timer.idx].sec * 1000;
    timer.pausedLeft = segs[timer.idx].sec;
  };
  const tick = () => {
    if (!el('tm-left')) return stop();
    if (timer.running && Date.now() >= timer.segEnd) advance();
    show();
  };
  function stop() {
    clearInterval(timer?.iv);
    keepAwake(false);
  }
  if (timer) clearInterval(timer.iv);
  timer = { idx: 0, running: false, started: false, pausedLeft: segs[0].sec, segEnd: 0, iv: null };
  show();

  el('tm-play').addEventListener('click', async () => {
    if (timer.running) {
      timer.pausedLeft = (timer.segEnd - Date.now()) / 1000;
      timer.running = false;
      clearInterval(timer.iv);
      keepAwake(false);
    } else {
      if (!timer.started) {
        timer.started = true;
        await ensureSession(item);
        cue();
      }
      timer.segEnd = Date.now() + timer.pausedLeft * 1000;
      timer.running = true;
      clearInterval(timer.iv);
      timer.iv = setInterval(tick, 250);
      keepAwake(true);
    }
    show();
  });
  el('tm-skip').addEventListener('click', () => {
    advance();
    if (!timer.running) timer.pausedLeft = segs[timer.idx].sec;
    show();
  });
  el('tm-reset').addEventListener('click', () => {
    clearInterval(timer.iv);
    keepAwake(false);
    timer = { idx: 0, running: false, started: false, pausedLeft: segs[0].sec, segEnd: 0, iv: null };
    show();
  });
}

/** For tests: lets a test fast-forward the run timer. */
export const _timer = () => timer;
