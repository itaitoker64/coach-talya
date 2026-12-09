// Nutrition tools: Performance Fuel Selector (§17), fuel adjustment calculator (§16),
// ingredient portion calculator, sweat-rate calculator (§19).
import * as data from '../data.js';
import { ctx } from '../ctx.js';
import { isoDate } from '../state.js';
import { t } from '../i18n.js';
import { main, esc, icon, toast, num, numOrNull, statusChip, ltr } from '../ui.js';
import { loadGuides, loadIngredients, tx, lx, saveProfileSetting } from '../content.js';
import { selectFuel, fuelAdjust, convertWeight, ingredientNutrition, gramsForMacro, sweatRate } from '../nutrition-logic.js';
import { itemsByDate } from '../program.js';
import { subNav } from './nutrition.js';
import { loadRecipes, nutritionLine } from './recipes.js';

const TOOLS = ['fuel', 'adjust', 'portion', 'sweat'];
// Program workout → selector workout option.
const WORKOUT_OF = { upper: 'upper', lower: 'lower', hybrid: 'hybrid', speed: 'anaerobic_run', aerobic: 'aerobic_run' };

export async function renderTools(params) {
  const tool = TOOLS.includes(params.get('t')) ? params.get('t') : 'fuel';
  main().innerHTML = `
    ${subNav('tools')}
    <header class="page-head"><h1>${esc(t('nutritionTools'))}</h1></header>
    <div class="chips scroll-x">${TOOLS.map((k) => `<a class="chip ${k === tool ? 'on' : ''}" href="#tools?t=${k}">${esc(t('toolNames')[k])}</a>`).join('')}</div>
    <div id="tool"></div>`;
  const box = document.getElementById('tool');
  if (tool === 'fuel') await fuelSelector(box);
  if (tool === 'adjust') await fuelAdjuster(box, params.get('r'));
  if (tool === 'portion') await portionCalc(box);
  if (tool === 'sweat') sweatCalc(box);
}

const estimateLine = (e) =>
  e ? esc(`≈ ${e.calories ?? '–'} ${t('kcal')} · ${t('proteinShort')} ${e.protein ?? '–'} · ${t('carbsShort')} ${e.carbs ?? '–'} · ${t('fatShort')} ${e.fat ?? '–'}`) : esc(t('nutritionPending'));

// ---------- Performance Fuel Selector ----------

async function fuelSelector(box) {
  const g = await loadGuides();
  const sel = g.fuel_selector;
  const today = isoDate();
  const [meals, todayItems] = await Promise.all([
    data.list('meal_logs', { athlete_id: data.userId(), date: today }, '-created_at'),
    ctx.bundle ? itemsByDate(ctx.bundle, today, today).then((m) => m.get(today) || []) : [],
  ]);
  const planned = todayItems.map((i) => WORKOUT_OF[i.template?.key]).find(Boolean) || sel.workouts[0].key;
  const last = meals[0];
  const sinceH = last ? Math.max(0, Math.round(((Date.now() - Date.parse(last.created_at)) / 3600000) * 2) / 2) : null;
  const favs = new Set(ctx.profile?.settings?.fuel_favorites || []);
  const state = {
    workout: planned, window: '60-90', availability: 'home',
    hoursSinceMeal: sinceH, fullMeal: last ? ['breakfast', 'lunch', 'dinner'].includes(last.slot) : false,
  };

  const radios = (name, list, cur) => `<div class="chips wrap" role="radiogroup">${list.map((o) =>
    `<button type="button" class="chip ${o.key === cur ? 'on' : ''}" data-${name}="${o.key}" aria-pressed="${o.key === cur}">${esc(tx(o.name))}</button>`).join('')}</div>`;

  const draw = () => {
    const res = selectFuel(sel, { ...state, favorites: favs });
    box.innerHTML = `
      <section class="card">
        <h2>${esc(t('toolNames').fuel)} ${statusChip(sel.status)}</h2>
        ${sel.note ? `<p class="small muted">${esc(tx(sel.note))}</p>` : ''}
        <h3 class="sub">${esc(t('workoutLabel'))}</h3>${radios('workout', sel.workouts, state.workout)}
        <h3 class="sub">${esc(t('timeUntilTraining'))}</h3>${radios('window', sel.windows, state.window)}
        <h3 class="sub">${esc(t('foodAvailable'))}</h3>${radios('avail', sel.availability, state.availability)}
        <div class="grid2">
          <label class="field"><span>${esc(t('hoursSinceMeal'))}</span>
            <input id="since" type="number" inputmode="decimal" min="0" max="24" step="0.5" value="${state.hoursSinceMeal ?? ''}"></label>
          <label class="check-row"><input type="checkbox" id="full" ${state.fullMeal ? 'checked' : ''}> ${esc(t('wasFullMeal'))}</label>
        </div>
        ${last ? `<p class="small muted">${esc(t('lastMealWas', lx(last, 'name') || t('slots')[last.slot]))}</p>` : ''}
      </section>
      <section class="card" id="fuel-results">
        ${res.skip ? `<p class="notice">${esc(tx(sel.skip_note))}</p>`
          : res.options.map((o) => `<div class="fuel-opt" data-key="${o.key}">
            <div class="grow"><b>${esc(tx(o.name))}</b><p class="small">${esc(tx(o.why))}</p><p class="small muted">${estimateLine(o.estimate)}</p></div>
            <div class="fuel-actions">
              <button class="icon-btn fav ${favs.has(o.key) ? 'on' : ''}" aria-label="${esc(t('favorite'))}" aria-pressed="${favs.has(o.key)}">${icon('star')}</button>
              <button class="btn small secondary f-log">${icon('plus')} ${esc(t('logIt'))}</button>
            </div></div>`).join('') || `<p class="muted">${esc(t('noFuelOptions'))}</p>`}
      </section>`;

    box.querySelectorAll('[data-workout]').forEach((b) => b.addEventListener('click', () => { state.workout = b.dataset.workout; draw(); }));
    box.querySelectorAll('[data-window]').forEach((b) => b.addEventListener('click', () => { state.window = b.dataset.window; draw(); }));
    box.querySelectorAll('[data-avail]').forEach((b) => b.addEventListener('click', () => { state.availability = b.dataset.avail; draw(); }));
    box.querySelector('#since').addEventListener('change', (e) => { state.hoursSinceMeal = numOrNull(e.target.value); draw(); });
    box.querySelector('#full').addEventListener('change', (e) => { state.fullMeal = e.target.checked; draw(); });
    box.querySelectorAll('.fuel-opt').forEach((el) => {
      const o = sel.options.find((x) => x.key === el.dataset.key);
      el.querySelector('.fav').addEventListener('click', async () => {
        favs.has(o.key) ? favs.delete(o.key) : favs.add(o.key);
        await saveProfileSetting('fuel_favorites', [...favs]);
        draw();
      });
      el.querySelector('.f-log').addEventListener('click', async () => {
        const e = o.estimate;
        await data.save('meal_logs', {
          date: today, slot: 'preworkout', name: tx(o.name), source: 'manual', items: [],
          calories: e?.calories || 0, protein: e?.protein || 0, carbs: e?.carbs || 0, fat: e?.fat || 0, fiber: null,
          photo_path: null, ai_estimate: false, recipe_id: null, batch_id: null, servings: 1, nutrition_pending: !e,
        });
        toast(t('loggedToToday'));
      });
    });
  };
  draw();
}

// ---------- Fuel adjustment ----------

async function fuelAdjuster(box, recipeId) {
  const [g, { db }, recipes] = await Promise.all([loadGuides(), loadIngredients(), loadRecipes()]);
  const fa = g.fuel_adjustment;
  const withCarb = recipes.filter((r) => r.ingredients.some((i) => i.carb_portion));
  let day = 'standard';
  let rid = recipeId && withCarb.some((r) => r.id === recipeId) ? recipeId : withCarb[0]?.id || '';

  const draw = () => {
    const recipe = withCarb.find((r) => r.id === rid);
    const res = recipe ? fuelAdjust(recipe, day, fa, db) : null;
    box.innerHTML = `
      <section class="card">
        <h2>${esc(t('toolNames').adjust)} ${statusChip(fa.status)}</h2>
        <p class="small muted">${esc(tx(fa.note))}</p>
        <div class="chips wrap">${fa.day_types.map((d) => `<button type="button" class="chip ${d.key === day ? 'on' : ''}" data-day="${d.key}">${esc(tx(d.name))}</button>`).join('')}</div>
        <div class="table-wrap"><table class="fuel-table">
          <thead><tr><th>${esc(t('food'))}</th>${fa.day_types.map((d) => `<th class="${d.key === day ? 'on' : ''}">${esc(tx(d.name))}</th>`).join('')}</tr></thead>
          <tbody>${fa.foods.map((f) => `<tr><td>${esc(lx(db.get(f.ingredient), 'name') || f.ingredient)} <small class="muted">${esc(t('states')[f.state])}</small></td>
            ${fa.day_types.map((d) => `<td class="${d.key === day ? 'on' : ''}">${f.grams[d.key] == null ? `<span class="muted">${esc(t('pendingShort'))}</span>` : ltr(`${f.grams[d.key]} g`)}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>
      </section>
      <section class="card">
        <h2>${esc(t('adjustARecipe'))}</h2>
        ${withCarb.length ? `<select id="adj-recipe">${withCarb.map((r) => `<option value="${r.id}" ${r.id === rid ? 'selected' : ''}>${esc(lx(r, 'name'))}</option>`).join('')}</select>` : `<p class="muted small">${esc(t('noCarbRecipes'))}</p>`}
        ${res ? `
          <p class="small muted">${esc(t('perServingFor', tx(fa.day_types.find((d) => d.key === day).name)))}</p>
          <ul class="ing-list" id="adj-list">${res.ingredients.map((i) => `<li class="${i.adjusted ? 'adjusted' : ''}"><span class="grow">${esc(lx(i, 'name'))} <span class="state-chip">${esc(t('states')[i.state] || '')}</span></span>
            <b>${i.adjusted && i.previous !== i.amount ? `<s class="muted">${ltr(`${i.previous} ${i.unit}`)}</s> ` : ''}${ltr(esc(`${i.amount ?? ''} ${i.unit || ''}`))}</b></li>`).join('')}</ul>
          ${res.noRule ? `<p class="small muted">${esc(t('noRuleForDay'))}</p>` : ''}
          <p><b>${esc(t('perServing'))}:</b> ${res.values ? nutritionLine({ values: res.values }) : esc(t('nutritionPending'))}</p>
          <p class="small muted">${esc(t('proteinStable'))}</p>` : ''}
      </section>`;
    box.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => { day = b.dataset.day; draw(); }));
    box.querySelector('#adj-recipe')?.addEventListener('change', (e) => { rid = e.target.value; draw(); });
  };
  draw();
}

// ---------- Portion calculator ----------

async function portionCalc(box) {
  const { db } = await loadIngredients();
  const list = [...db.values()].sort((a, b) => lx(a, 'name').localeCompare(lx(b, 'name')));
  const st = { key: 'rice', grams: 100, from: 'dry', to: 'cooked', macro: 'carbs', target: 50 };
  const draw = () => {
    const e = db.get(st.key);
    const conv = convertWeight(e, st.grams, st.from, st.to);
    const n = ingredientNutrition(e, st.grams, st.from);
    const need = gramsForMacro(e, st.macro, st.target, st.from);
    const stateSel = (id, v) => `<select id="${id}">${['raw', 'dry', 'cooked'].map((s) => `<option value="${s}" ${s === v ? 'selected' : ''}>${esc(t('states')[s])}</option>`).join('')}</select>`;
    box.innerHTML = `
      <section class="card">
        <h2>${esc(t('toolNames').portion)}</h2>
        <label class="field"><span>${esc(t('ingredient'))}</span><select id="pc-ing">${list.map((i) => `<option value="${i.key}" ${i.key === st.key ? 'selected' : ''}>${esc(lx(i, 'name'))}</option>`).join('')}</select></label>
        ${e.status !== 'verified' ? `<p class="small"><span class="status-chip pending">${esc(t('valuesPending'))}</span></p>` : ''}
        <div class="grid3">
          <label class="field"><span>${esc(t('weightG'))}</span><input id="pc-g" type="number" inputmode="decimal" min="0" value="${st.grams}"></label>
          <label class="field"><span>${esc(t('weighed'))}</span>${stateSel('pc-from', st.from)}</label>
          <label class="field"><span>${esc(t('convertTo'))}</span>${stateSel('pc-to', st.to)}</label>
        </div>
        <p class="result" id="pc-conv">${conv == null ? esc(t('yieldPending')) : `${ltr(`${st.grams} g`)} ${esc(t('states')[st.from])} ≈ <b>${ltr(`${conv} g`)}</b> ${esc(t('states')[st.to])}`}</p>
        <p id="pc-n">${n ? nutritionLine({ values: n }) : esc(t('nutritionPending'))}</p>
      </section>
      <section class="card">
        <h2>${esc(t('gramsForTarget'))}</h2>
        <div class="grid2">
          <label class="field"><span>${esc(t('macroLabel'))}</span><select id="pc-macro">${['protein', 'carbs', 'fat'].map((m) => `<option value="${m}" ${m === st.macro ? 'selected' : ''}>${esc(t(m))}</option>`).join('')}</select></label>
          <label class="field"><span>${esc(t('targetG'))}</span><input id="pc-target" type="number" inputmode="decimal" min="0" value="${st.target}"></label>
        </div>
        <p class="result" id="pc-need">${need == null ? esc(t('nutritionPending')) : `<b>${ltr(`${need} g`)}</b> ${esc(lx(e, 'name'))} (${esc(t('states')[st.from])})`}</p>
      </section>`;
    const on = (id, fn) => box.querySelector('#' + id).addEventListener('change', (ev) => { fn(ev.target.value); draw(); });
    on('pc-ing', (v) => { st.key = v; st.from = db.get(v).default_state === 'dry' ? 'dry' : 'raw'; });
    on('pc-g', (v) => (st.grams = num(v)));
    on('pc-from', (v) => (st.from = v));
    on('pc-to', (v) => (st.to = v));
    on('pc-macro', (v) => (st.macro = v));
    on('pc-target', (v) => (st.target = num(v)));
  };
  draw();
}

// ---------- Sweat rate ----------

function sweatCalc(box) {
  box.innerHTML = `
    <section class="card">
      <h2>${esc(t('toolNames').sweat)}</h2>
      <p class="small muted">${esc(t('sweatIntro'))}</p>
      <form id="sweat-form" class="grid2">
        <label class="field"><span>${esc(t('preKg'))}</span><input name="pre" type="number" inputmode="decimal" step="0.1" required></label>
        <label class="field"><span>${esc(t('postKg'))}</span><input name="post" type="number" inputmode="decimal" step="0.1" required></label>
        <label class="field"><span>${esc(t('fluidL'))}</span><input name="fluid" type="number" inputmode="decimal" step="0.05" value="0"></label>
        <label class="field"><span>${esc(t('urineL'))}</span><input name="urine" type="number" inputmode="decimal" step="0.05" value="0"></label>
        <label class="field"><span>${esc(t('durationMin'))}</span><input name="min" type="number" inputmode="numeric" required></label>
        <button class="btn primary" type="submit">${esc(t('calculate'))}</button>
      </form>
      <div id="sweat-out"></div>
      <p class="small muted">${esc(t('sweatNote'))}</p>
    </section>`;
  box.querySelector('#sweat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const r = sweatRate({ preKg: numOrNull(f.get('pre')), postKg: numOrNull(f.get('post')), fluidL: num(f.get('fluid')), urineL: num(f.get('urine')), hours: num(f.get('min')) / 60 });
    box.querySelector('#sweat-out').innerHTML = r.errors.length
      ? `<p class="notice">${r.errors.map((k) => esc(t('sweatErrors')[k])).join(' ')}</p>`
      : `<p class="result">${esc(t('sweatLoss'))}: <b>${ltr(`${r.lossL} L`)}</b> · ${esc(t('sweatRate'))}: <b>${ltr(`${r.rateLph} L/h`)}</b></p>`;
  });
}

