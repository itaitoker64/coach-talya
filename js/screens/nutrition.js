import * as data from '../data.js';
import * as ai from '../ai.js';
import { ctx, targetsOn, sumMacros } from '../ctx.js';
import { isoDate, settings } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, icon, toast, num, numOrNull, macroBars, statusChip, photoPicker, bindPicker, blobToB64, blobUrl, downscale, busy, ltr } from '../ui.js';

export const SLOTS = ['breakfast', 'lunch', 'preworkout', 'dinner', 'snack'];

export function aiErrorText(e, unusableKey) {
  if (e?.code === 'unusable') return t(unusableKey);
  if (e?.code === 'passcode') return t('errPasscode');
  if (e?.code === 'network') return t('errNetwork');
  return t('errServer') + (e?.message ? `: ${e.message}` : '');
}

const mealLine = (m) =>
  `${Math.round(m.calories)} ${t('kcal')} · ${t('proteinShort')} ${Math.round(m.protein)} · ${t('carbsShort')} ${Math.round(m.carbs)} · ${t('fatShort')} ${Math.round(m.fat)}`;

export async function renderNutrition(params) {
  const date = params.get('d') || isoDate();
  const uid = data.userId();
  const [meals, water, targets] = await Promise.all([
    data.list('meal_logs', { athlete_id: uid, date }, 'created_at'),
    data.list('hydration_logs', { athlete_id: uid, date }),
    targetsOn(date),
  ]);
  const eaten = sumMacros(meals);
  const ml = water.reduce((a, w) => a + num(w.ml), 0);

  main().innerHTML = `
    <header class="page-head"><h1>${esc(t('navNutrition'))}</h1><p class="muted">${esc(fmtDate(date))}</p></header>
    <section class="card">
      <div class="section-head"><h2>${esc(t('dailyTargets'))} ${statusChip(targets?.status)}</h2>
        <button class="btn small secondary" id="edit-targets">${esc(t('edit'))}</button></div>
      ${macroBars(eaten, targets)}
      ${targets?.status === 'provisional' ? `<p class="muted small">${esc(t('targetsProvisionalNote'))}</p>` : ''}
      ${targets?.notes ? `<p class="muted small">${esc(targets.notes)}</p>` : ''}
      <form id="targets-form" class="grid4" hidden>
        ${['calories', 'protein', 'carbs', 'fat', 'water_ml'].map((k) => `<label class="field"><span>${esc(t('targetLabels')[k])}</span>
          <input name="${k}" type="number" inputmode="numeric" min="0" value="${esc(targets?.[k] ?? '')}"></label>`).join('')}
        <button class="btn primary" type="submit">${esc(t('save'))}</button>
      </form>
    </section>

    <section class="card">
      <div class="water-row">
        <span class="water-label">${icon('water')} <b>${ltr(`${(ml / 1000).toFixed(2)}${targets?.water_ml ? ` / ${(targets.water_ml / 1000).toFixed(1)}` : ''}`)}</b> ${esc(t('liters'))}</span>
        <div class="row-actions tight">
          ${[250, 500, 750].map((v) => `<button class="btn small secondary add-water" data-ml="${v}">+${v}</button>`).join('')}
        </div>
      </div>
      ${targets?.water_ml ? `<div class="bar water"><i style="width:${Math.min(100, (ml / targets.water_ml) * 100)}%"></i></div>` : ''}
      ${water.length ? `<button class="btn small secondary" id="undo-water">${esc(t('undoLastWater'))}</button>` : ''}
    </section>

    <section class="card" id="meal-entry"></section>

    ${SLOTS.map((slot) => {
      const list = meals.filter((m) => m.slot === slot);
      return `<section class="card slot" data-slot="${slot}">
        <div class="section-head"><h2>${esc(t('slots')[slot])}</h2>
          <button class="btn small secondary add-meal" data-slot="${slot}">${icon('plus')} ${esc(t('add'))}</button></div>
        ${list.map((m) => `<div class="logged-meal" data-id="${m.id}">
            ${m.photo_path ? `<img class="thumb" data-photo="${esc(m.photo_path)}" alt="">` : `<span class="thumb tick">${icon('check')}</span>`}
            <div class="grow"><b>${esc(m.name)}</b>${m.ai_estimate ? ` <span class="ai-chip">${esc(t('aiEstimate'))}</span>` : ''}
              <div class="small muted">${esc(mealLine(m))}</div></div>
            <button class="icon-btn del-meal" aria-label="${esc(t('delete'))}">${icon('x')}</button>
          </div>`).join('') || `<p class="muted small">${esc(t('nothingLogged'))}</p>`}
      </section>`;
    }).join('')}`;

  // Thumbnails load after the page is shown.
  main().querySelectorAll('img[data-photo]').forEach(async (img) => {
    const blob = await data.downloadPhoto(img.dataset.photo);
    if (blob && img.isConnected) img.src = blobUrl(blob);
  });

  document.getElementById('edit-targets').addEventListener('click', () => {
    const f = document.getElementById('targets-form');
    f.hidden = !f.hidden;
  });
  document.getElementById('targets-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    // A new row from today on: earlier days keep the targets that applied to them.
    await data.save('nutrition_targets', {
      effective_from: isoDate(),
      calories: numOrNull(f.get('calories')), protein: numOrNull(f.get('protein')), carbs: numOrNull(f.get('carbs')),
      fat: numOrNull(f.get('fat')), water_ml: numOrNull(f.get('water_ml')),
      status: targets?.status || 'provisional', notes: targets?.notes || '',
    });
    toast(t('saved'));
    ctx.rerender();
  });
  main().querySelectorAll('.add-water').forEach((btn) =>
    btn.addEventListener('click', async () => {
      await data.save('hydration_logs', { date, ml: +btn.dataset.ml });
      ctx.rerender();
    }),
  );
  document.getElementById('undo-water')?.addEventListener('click', async () => {
    const last = [...water].sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];
    await data.remove('hydration_logs', last.id);
    ctx.rerender();
  });
  main().querySelectorAll('.del-meal').forEach((btn) =>
    btn.addEventListener('click', async () => {
      if (!confirm(t('confirmDelete'))) return;
      const m = meals.find((x) => x.id === btn.closest('.logged-meal').dataset.id);
      await data.remove('meal_logs', m.id);
      if (m.photo_path) await data.deletePhotos([m.photo_path]);
      ctx.rerender();
    }),
  );
  main().querySelectorAll('.add-meal').forEach((btn) => btn.addEventListener('click', () => openEntry(date, btn.dataset.slot)));
  if (params.get('add')) openEntry(date, params.get('slot') || guessSlot());
}

function guessSlot() {
  const h = new Date().getHours();
  return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 18 ? 'preworkout' : 'dinner';
}

function openEntry(date, slot) {
  const box = document.getElementById('meal-entry');
  box.innerHTML = `
    <div class="section-head"><h2>${esc(t('logMeal'))}</h2><button class="icon-btn" id="close-entry" aria-label="${esc(t('cancel'))}">${icon('x')}</button></div>
    <label class="field"><span>${esc(t('slot'))}</span><select id="m-slot">${SLOTS.map((s) => `<option value="${s}" ${s === slot ? 'selected' : ''}>${esc(t('slots')[s])}</option>`).join('')}</select></label>
    ${photoPicker('meal-file', t('takePhoto'), 'capture="environment"')}
    <label class="field"><span>${esc(t('hintLabel'))}</span><input id="m-hint" placeholder="${esc(t('hintPlaceholder'))}"></label>
    <div class="row-actions">
      <button class="btn primary" id="m-analyze" disabled>${esc(t('analyze'))}</button>
      <button class="btn secondary" id="m-manual">${esc(t('manual'))}</button>
    </div>
    <div id="m-editor"></div>`;
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  let photo = null;
  const analyzeBtn = document.getElementById('m-analyze');
  bindPicker('meal-file', (blob) => {
    photo = blob;
    analyzeBtn.disabled = false;
  });
  document.getElementById('close-entry').addEventListener('click', () => (box.innerHTML = ''));
  analyzeBtn.addEventListener('click', () =>
    busy(analyzeBtn, t('analyzing'), async () => {
      try {
        const result = await ai.analyzeMeal(await blobToB64(photo), { hint: document.getElementById('m-hint').value.trim(), lang: settings.lang });
        showEditor(date, result, photo, true);
      } catch (e) {
        toast(aiErrorText(e, 'errUnusableMeal'), true);
      }
    }),
  );
  document.getElementById('m-manual').addEventListener('click', () =>
    showEditor(date, { name: '', note: '', items: [{ name: '', grams: 0, calories: 0, protein: 0, carbs: 0, fat: 0 }] }, photo, false),
  );
}

function showEditor(date, result, photo, fromAi) {
  const box = document.getElementById('m-editor');
  const cols = ['grams', 'calories', 'protein', 'carbs', 'fat'];
  const head = [t('g'), t('kcal'), t('proteinShort'), t('carbsShort'), t('fatShort')];
  const rowHtml = (it) => `<tr>
      <td><input class="i-name" value="${esc(it.name)}" placeholder="${esc(t('food'))}"></td>
      ${cols.map((c) => `<td><input class="i-${c}" type="number" inputmode="decimal" min="0" value="${it[c] || ''}"></td>`).join('')}
      <td><button class="icon-btn del-row" aria-label="${esc(t('delete'))}">${icon('x')}</button></td></tr>`;
  box.innerHTML = `
    ${fromAi ? `<p class="notice small">${esc(t('aiEstimateNote'))}</p>` : ''}
    <label class="field"><span>${esc(t('mealName'))}</span><input id="m-name" value="${esc(result.name)}"></label>
    ${result.note ? `<p class="muted small">${esc(result.note)}</p>` : ''}
    <div class="table-wrap"><table class="items">
      <thead><tr><th>${esc(t('food'))}</th>${head.map((h) => `<th>${esc(h)}</th>`).join('')}<th></th></tr></thead>
      <tbody>${result.items.map(rowHtml).join('')}</tbody></table></div>
    <button class="btn small secondary" id="m-add-row">${icon('plus')} ${esc(t('addRow'))}</button>
    <div id="m-totals" class="totals"></div>
    <button class="btn primary block" id="m-save">${esc(t('save'))}</button>`;
  const tbody = box.querySelector('tbody');
  const readItems = () =>
    [...tbody.querySelectorAll('tr')]
      .map((tr) => {
        const it = { name: tr.querySelector('.i-name').value.trim() };
        for (const c of cols) it[c] = Math.round(num(tr.querySelector('.i-' + c).value));
        return it;
      })
      .filter((it) => it.name || it.calories);
  const update = () => (document.getElementById('m-totals').innerHTML = `<b>${esc(t('total'))}: ${esc(mealLine(sumMacros(readItems())))}</b>`);
  tbody.addEventListener('input', update);
  tbody.addEventListener('click', (e) => {
    const b = e.target.closest('.del-row');
    if (b) {
      b.closest('tr').remove();
      update();
    }
  });
  document.getElementById('m-add-row').addEventListener('click', () => {
    tbody.insertAdjacentHTML('beforeend', rowHtml({ name: '', grams: 0, calories: 0, protein: 0, carbs: 0, fat: 0 }));
    tbody.lastElementChild.querySelector('input').focus();
  });
  const saveBtn = document.getElementById('m-save');
  saveBtn.addEventListener('click', () =>
    busy(saveBtn, t('saving'), async () => {
      const items = readItems();
      if (!items.length) return;
      const id = data.newId();
      let photo_path = null;
      if (photo) {
        photo_path = data.photoPath('meals', id);
        await data.uploadPhoto(photo_path, await downscale(photo, 640, 0.75));
      }
      const tot = sumMacros(items);
      await data.save('meal_logs', {
        id, date, slot: document.getElementById('m-slot').value, name: document.getElementById('m-name').value.trim() || t('slots')[document.getElementById('m-slot').value],
        source: fromAi ? 'photo' : 'manual', items, calories: tot.calories, protein: tot.protein, carbs: tot.carbs, fat: tot.fat,
        fiber: null, photo_path, ai_estimate: fromAi,
      });
      toast(t('saved'));
      location.hash = '#nutrition';
      ctx.rerender();
    }),
  );
  update();
}
