// Optional, coach-controlled supplements (spec §20). Never active without both the coach's confirmation
// and medical suitability on record (also enforced by a database constraint).
import * as data from '../data.js';
import { ctx } from '../ctx.js';
import { isoDate, addDays } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { esc, icon, toast, statusChip, ltr } from '../ui.js';
import { loadSupplementContent, tx, lx } from '../content.js';
import { plannedStart, supplementState, supplementAdherence } from '../nutrition-logic.js';
import { startOfWeek } from '../program.js';

/** The athlete's supplement rows, created from data/supplements.json the first time (inactive). */
export async function loadSupplements() {
  const uid = data.userId();
  const [doc, rows] = await Promise.all([loadSupplementContent(), data.list('supplements', { athlete_id: uid })]);
  const have = new Set(rows.map((r) => r.template_key));
  const start = ctx.bundle?.program?.start_date;
  const add = doc.supplements.filter((s) => !have.has(s.key)).map((s) => ({
    template_key: s.key, name: s.name, name_he: s.name_he || '', purpose: s.purpose || '', dose: s.dose, unit: s.unit, frequency: s.frequency,
    planned_start_date: start ? plannedStart(start, s.start_week) : null, start_date: null,
    coach_confirmed_at: null, medical_cleared_at: null, active: false, stopped_on: null, instructions: '', side_effect_notes: '',
  }));
  if (add.length) rows.push(...(await data.save('supplements', add)));
  return { rows, content: new Map(doc.supplements.map((s) => [s.key, s])) };
}

export async function renderSupplements(box) {
  const today = isoDate();
  const [{ rows, content }, logs] = await Promise.all([
    loadSupplements(),
    data.list('supplement_logs', { athlete_id: data.userId(), date: { gte: addDays(today, -60) } }),
  ]);
  if (!rows.length) return void (box.hidden = true);

  box.innerHTML = `<h2>${icon('pill')} ${esc(t('supplements'))}</h2>` + rows.map((s) => {
    const c = content.get(s.template_key) || {};
    const st = supplementState(s);
    const mine = logs.filter((l) => l.supplement_id === s.id);
    const takenToday = mine.some((l) => l.date === today && l.taken);
    const from = s.start_date && s.start_date > startOfWeek(today) ? s.start_date : startOfWeek(today);
    const week = supplementAdherence(mine, from, today);
    const dose = s.dose != null ? `${s.dose} ${s.unit} · ${t('frequency')[s.frequency] || s.frequency}` : '';
    return `<div class="supp" data-id="${s.id}">
      <div class="section-head"><b>${esc(lx(s, 'name'))}</b> <span class="status-pill ${st}">${esc(t('suppStates')[st])}</span></div>
      <p class="small">${ltr(esc(dose))}${c.start_week ? ` · ${esc(t('plannedWeek', c.start_week))}` : ''}${s.planned_start_date ? ` (${esc(fmtDate(s.planned_start_date, { day: 'numeric', month: 'short' }))})` : ''}</p>
      ${(c.rules || []).length ? `<ul class="small rules">${c.rules.map((r) => `<li>${esc(tx(r))}</li>`).join('')}</ul>` : ''}
      ${st === 'awaiting' || st === 'ready' ? `
        <p class="small muted">${esc(t('suppNeedsConfirmation'))}</p>
        <label class="check-row"><input type="checkbox" class="s-coach" ${s.coach_confirmed_at ? 'checked' : ''}> ${esc(t('coachConfirmed'))}</label>
        <label class="check-row"><input type="checkbox" class="s-med" ${s.medical_cleared_at ? 'checked' : ''}> ${esc(t('medicalConfirmed'))}</label>
        ${st === 'ready' ? `<div class="inline-form"><input type="date" class="s-start" value="${s.planned_start_date && s.planned_start_date > today ? s.planned_start_date : today}">
          <button class="btn small primary s-go">${esc(t('startSupplement'))}</button></div>` : ''}` : ''}
      ${st === 'active' ? `
        <p class="small">${esc(t('startedOn', fmtDate(s.start_date, { day: 'numeric', month: 'short' })))}${s.start_date <= today ? ` · ${esc(t('thisWeekN', week.taken, week.days))}` : ''}</p>
        ${s.start_date <= today ? `<button class="btn ${takenToday ? 'secondary' : 'primary'} block s-taken" aria-pressed="${takenToday}">${takenToday ? icon('check') + ' ' + esc(t('takenToday')) : esc(t('markTaken'))}</button>` : `<p class="small muted">${esc(t('startsOn', fmtDate(s.start_date)))}</p>`}
        <p class="small muted">${esc(t('noDoubleDose'))}</p>
        <label class="field"><span>${esc(t('sideEffects'))}</span><textarea dir="auto" class="s-notes" rows="2">${esc(s.side_effect_notes)}</textarea></label>
        <button class="btn small secondary s-stop">${esc(t('stopSupplement'))}</button>` : ''}
      ${st === 'stopped' ? `<p class="small muted">${esc(t('stoppedOn', fmtDate(s.stopped_on)))}</p>` : ''}
      ${c.education ? `<details><summary class="small">${esc(t('aboutSupplement'))}</summary><p class="small">${esc(tx(c.education))}</p></details>` : ''}
      ${c.weight_note ? `<p class="small muted">${esc(tx(c.weight_note))}</p>` : ''}
    </div>`;
  }).join('');

  box.querySelectorAll('.supp').forEach((el) => {
    let s = rows.find((x) => x.id === el.dataset.id);
    const save = async (patch) => {
      s = await data.save('supplements', { ...s, ...patch });
      ctx.rerender();
    };
    el.querySelector('.s-coach')?.addEventListener('change', (e) => save({ coach_confirmed_at: e.target.checked ? new Date().toISOString() : null }));
    el.querySelector('.s-med')?.addEventListener('change', (e) => save({ medical_cleared_at: e.target.checked ? new Date().toISOString() : null }));
    el.querySelector('.s-go')?.addEventListener('click', () => save({ active: true, start_date: el.querySelector('.s-start').value || today }));
    el.querySelector('.s-taken')?.addEventListener('click', async () => {
      const cur = logs.find((l) => l.supplement_id === s.id && l.date === today);
      if (cur) await data.remove('supplement_logs', cur.id);
      else await data.save('supplement_logs', { supplement_id: s.id, date: today, taken: true, note: '' });
      ctx.rerender();
    });
    el.querySelector('.s-notes')?.addEventListener('change', async (e) => {
      s = await data.save('supplements', { ...s, side_effect_notes: e.target.value.trim() });
      toast(t('saved'));
    });
    el.querySelector('.s-stop')?.addEventListener('click', () => confirm(t('confirmStop')) && save({ active: false, stopped_on: today }));
  });
}
