import * as data from '../data.js';
import * as ai from '../ai.js';
import { ctx, targetsOn, sumMacros } from '../ctx.js';
import { isoDate, addDays, settings } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, icon, toast, num, numOrNull, macroBars, statusChip, photoPicker, bindPicker, blobToB64, blobUrl, downscale, busy, ltr, barChart } from '../ui.js';
import { loadGuides, tx, lx, saveProfileSetting } from '../content.js';
import { weekOf } from '../program.js';
import { renderSupplements } from './supplements.js';
import { loadRecipes, logRecipe } from './recipes.js';

export const SLOTS = ['breakfast', 'lunch', 'preworkout', 'dinner', 'snack'];

const SUB = [['nutrition'], ['recipes'], ['meal-prep'], ['shopping'], ['tools'], ['guides']];
/** Sub-navigation shown at the top of every Nutrition screen. */
export const subNav = (active) =>
  `<nav class="subnav scroll-x" aria-label="${esc(t('navNutrition'))}">${SUB.map(([r]) =>
    `<a href="#${r}" class="${r === active ? 'on' : ''}" ${r === active ? 'aria-current="page"' : ''}>${esc(t('nutTabs')[r])}</a>`).join('')}</nav>`;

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
  const [water, targets, guides, weekMeals] = await Promise.all([
    data.list('hydration_logs', { athlete_id: uid, date }),
    targetsOn(date),
    loadGuides(),
    data.list('meal_logs', { athlete_id: uid, date: { gte: addDays(date, -6), lte: date } }),
  ]);
  const meals = weekMeals.filter((m) => m.date === date).sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  const eaten = sumMacros(meals);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(date, i - 6));
  const kcalTarget = num(targets?.calories) || null;
  const weekBars = weekMeals.length ? barChart(weekDays.map((d) => ({
    label: fmtDate(d, { weekday: 'narrow' }),
    value: Math.round(sumMacros(weekMeals.filter((m) => m.date === d)).calories || 0) || null,
    max: kcalTarget,
    cls: d === date ? '' : 'soft',
  })), { height: 130, fmtV: (v) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(v)) }) : '';
  const ml = water.reduce((a, w) => a + num(w.ml), 0);
  const electrolytes = water.filter((w) => w.electrolytes).length;
  const bottles = ctx.profile?.settings?.bottles?.length ? ctx.profile.settings.bottles : guides.hydration.bottle_sizes_ml;
  const week = ctx.bundle ? weekOf(ctx.bundle.program, date) : null;
  const phase = week ? guides.nutrition_phases.items.find((p) => week >= p.weeks[0] && week <= p.weeks[1]) : null;
  const pendingMeals = meals.filter((m) => m.nutrition_pending).length;

  main().innerHTML = `
    ${subNav('nutrition')}
    <header class="page-head">${phase ? `<p class="eyebrow">${esc(t('weekShort', week))} · ${esc(tx(phase.name))}</p>` : ''}
      <h1>${esc(t('navNutrition'))}</h1><p class="muted">${esc(fmtDate(date))}</p></header>
    <section class="card">
      <div class="section-head"><h2>${esc(t('dailyTargets'))} ${statusChip(targets?.status)}</h2>
        <button class="btn small secondary" id="edit-targets">${esc(t('edit'))}</button></div>
      ${macroBars(eaten, targets)}
      ${pendingMeals ? `<p class="small muted">${esc(t('pendingMealsNote', pendingMeals))}</p>` : ''}
      ${targets?.status === 'provisional' ? `<p class="muted small">${esc(t('targetsProvisionalNote'))}</p>` : ''}
      ${targets?.notes ? `<p class="muted small">${esc(targets.notes)}</p>` : ''}
      ${weekBars ? `<h3 class="sub">${esc(t('kcalPerDay'))}</h3><div class="week-kcal">${weekBars}</div>` : ''}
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
          ${bottles.map((v) => `<button class="btn small secondary add-water" data-ml="${v}">${ltr(`+${v}`)}</button>`).join('')}
        </div>
      </div>
      ${targets?.water_ml ? `<div class="bar water"><i style="width:${Math.min(100, (ml / targets.water_ml) * 100)}%"></i></div>` : ''}
      <div class="water-opts">
        <label class="check-row small"><input type="checkbox" id="w-elec"> ${esc(t('withElectrolytes'))}</label>
        ${electrolytes ? `<span class="small muted">${esc(t('electrolytesN', electrolytes))}</span>` : ''}
      </div>
      <div class="row-actions">
        ${water.length ? `<button class="btn small secondary" id="undo-water">${esc(t('undoLastWater'))}</button>` : ''}
        <button class="btn small secondary" id="edit-bottles">${esc(t('bottleSizes'))}</button>
        <a class="btn small secondary" href="#tools?t=sweat">${esc(t('toolNames').sweat)}</a>
      </div>
      <form class="inline-form" id="bottles-form" hidden>
        <input name="b" value="${esc(bottles.join(', '))}" inputmode="numeric" aria-label="${esc(t('bottleSizes'))}">
        <button class="btn small primary">${esc(t('save'))}</button></form>
    </section>

    <section class="card" id="supplements"></section>

    <section class="card" id="meal-entry"></section>

    ${SLOTS.map((slot) => {
      const list = meals.filter((m) => m.slot === slot);
      return `<section class="card slot" data-slot="${slot}">
        <div class="section-head"><h2>${esc(t('slots')[slot])}</h2>
          <button class="btn small secondary add-meal" data-slot="${slot}">${icon('plus')} ${esc(t('add'))}</button></div>
        ${list.map((m) => `<div class="logged-meal" data-id="${m.id}">
            ${m.photo_path ? `<img class="thumb" data-photo="${esc(m.photo_path)}" alt="">` : `<span class="thumb tick">${icon('check')}</span>`}
            <div class="grow"><b>${esc(m.name)}</b>${m.ai_estimate ? ` <span class="ai-chip">${esc(t('aiEstimate'))}</span>` : ''}${m.batch_id ? ` <span class="state-chip">${esc(t('prepared'))}</span>` : ''}
              <div class="small muted">${m.nutrition_pending ? esc(t('nutritionPending')) : esc(mealLine(m))}</div></div>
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
      await data.save('hydration_logs', { date, ml: +btn.dataset.ml, electrolytes: document.getElementById('w-elec').checked });
      ctx.rerender();
    }),
  );
  document.getElementById('edit-bottles').addEventListener('click', () => {
    const f = document.getElementById('bottles-form');
    f.hidden = !f.hidden;
  });
  document.getElementById('bottles-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const sizes = [...new Set(String(new FormData(e.target).get('b')).split(/[,\s]+/).map((x) => Math.round(num(x))).filter((x) => x > 0 && x <= 5000))].slice(0, 5);
    if (!sizes.length) return;
    await saveProfileSetting('bottles', sizes);
    ctx.rerender();
  });
  renderSupplements(document.getElementById('supplements'));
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
    ${photoPicker('meal-file', t('takePhoto'))}
    <label class="field"><span>${esc(t('hintLabel'))}</span><input id="m-hint" placeholder="${esc(t('hintPlaceholder'))}"></label>
    <div class="row-actions">
      <button class="btn primary" id="m-analyze" disabled>${esc(t('analyze'))}</button>
      <button class="btn secondary" id="m-manual">${esc(t('manual'))}</button>
      <button class="btn secondary" id="m-recipe">${icon('book')} ${esc(t('fromRecipe'))}</button>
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
  document.getElementById('m-recipe').addEventListener('click', () => recipePicker(date));
  document.getElementById('m-manual').addEventListener('click', () =>
    showEditor(date, { name: '', note: '', items: [{ name: '', grams: 0, calories: 0, protein: 0, carbs: 0, fat: 0 }] }, photo, false),
  );
}

/** Log a recipe serving, or a portion from a prepared batch. */
async function recipePicker(date) {
  const box = document.getElementById('m-editor');
  const [recipes, batches] = await Promise.all([
    loadRecipes(),
    data.list('meal_prep_batches', { athlete_id: data.userId() }, '-prepared_on'),
  ]);
  const open = batches.filter((b) => num(b.portions_left) > 0);
  const sorted = [...recipes].sort((a, b) => Number(b.favorite) - Number(a.favorite) || lx(a, 'name').localeCompare(lx(b, 'name')));
  box.innerHTML = `
    ${open.length ? `<label class="field"><span>${esc(t('preparedPortions'))}</span><select id="r-batch"><option value="">–</option>
      ${open.map((b) => `<option value="${b.id}">${esc(b.recipe_name)} (${esc(t('nLeft', Math.round(num(b.portions_left) * 10) / 10))})</option>`).join('')}</select></label>` : ''}
    <label class="field"><span>${esc(t('recipe'))}</span><select id="r-recipe">${sorted.map((r) => `<option value="${r.id}">${r.favorite ? '★ ' : ''}${esc(lx(r, 'name'))}</option>`).join('')}</select></label>
    <label class="field"><span>${esc(t('servingsLabel'))}</span><input id="r-servings" type="number" inputmode="decimal" min="0.25" step="0.25" value="1"></label>
    <button class="btn primary block" id="r-save">${esc(t('save'))}</button>`;
  document.getElementById('r-batch')?.addEventListener('change', (e) => {
    document.getElementById('r-recipe').disabled = !!e.target.value;
  });
  document.getElementById('r-save').addEventListener('click', async () => {
    const batch = open.find((b) => b.id === document.getElementById('r-batch')?.value) || null;
    const recipe = batch ? recipes.find((r) => r.id === batch.recipe_id) || { id: null, name: batch.recipe_name } : recipes.find((r) => r.id === document.getElementById('r-recipe').value);
    if (!recipe) return;
    await logRecipe(recipe, num(document.getElementById('r-servings').value) || 1, document.getElementById('m-slot').value, date, batch);
    toast(t('saved'));
    location.hash = '#nutrition';
    ctx.rerender();
  });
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
