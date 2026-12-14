// Nutrition Today (Stage 07, spec §3): Daily Fuel, Hydration, Today's Meals, Log a Meal (My Food /
// Manual Entry / Scan Nutrition Label), Supplements (only when one is active and approved) and the
// Weekly Nutrition Focus. Values that are not known stay empty — never 0 — and totals say so.
import * as data from '../data.js';
import * as ai from '../ai.js';
import { ctx, targetsOn, canEditProgram } from '../ctx.js';
import { isoDate, addDays, settings } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, icon, toast, num, numOrNull, ring, waterBar, blobToB64, blobUrl, downscale, busy, ltr, statusChip } from '../ui.js';
import { loadGuides, loadIngredients, lx, saveProfileSetting } from '../content.js';
import { programWeek } from '../inspiration.js';
import { loadRecipes, logRecipe } from './recipes.js';
import { recipeNutrition } from '../nutrition-logic.js';
import { takeNativePhoto } from '../quick.js';
import * as F from '../food-log.js';

/** Meal slots offered when logging. Older entries made as "pre-workout" show under Snacks. */
export const SLOTS = F.MEAL_ROWS;

// Nutrition subnav: exactly Today / Recipes / Meal Planning / Fuel & Learn. Meal prep + Shopping and
// Guides + Tools keep their existing screens, reached by a second row under their section.
// The fourth item lists the pages under a tab; a second row of tabs shows only where the group has one (Fuel & Learn).
const SUB = [['nutrition', 'Today'], ['meal-prep', 'Meal Planning', ['meal-prep', 'prep-plan', 'lists', 'shopping'], false], ['recipes', 'Recipes'], ['guides', 'Fuel & Learn', ['guides', 'tools', 'fuel', 'learn', 'practical'], false]];
const ORDER = ['nutrition', 'recipes', 'meal-prep', 'guides'];
export const subNav = (active) => {
  const top = SUB.find(([r, , kids]) => r === active || kids?.includes(active));
  const tabs = ORDER.map((r) => SUB.find((x) => x[0] === r));
  const second = top?.[3]
    ? `<nav class="subnav sub2" aria-label="${esc(top[1])}">${top[2].map((r) =>
      `<a href="#${r}" class="${r === active ? 'on' : ''}" ${r === active ? 'aria-current="page"' : ''}>${esc(t('nutTabs')[r])}</a>`).join('')}</nav>`
    : '';
  return `<nav class="subnav scroll-x" dir="ltr" aria-label="${esc(t('navNutrition'))}">${tabs.map(([r, label]) =>
    `<a href="#${r}" class="${r === top?.[0] ? 'on' : ''}" ${r === top?.[0] ? 'aria-current="page"' : ''}>${esc(label)}</a>`).join('')}</nav>${second}`;
};

export function aiErrorText(e, unusableKey) {
  if (e?.code === 'unusable') return t(unusableKey);
  if (e?.code === 'passcode') return t('errPasscode');
  if (e?.code === 'network') return t('errNetwork');
  return t('errServer') + (e?.message ? `: ${e.message}` : '');
}

const N = () => t('nt');
const r0 = (x) => Math.round(num(x));
const fmt1 = (x) => (Math.round(num(x) * 10) / 10).toString();
const valTxt = (v) => (typeof v === 'number' ? fmt1(v) : '–');

/** One line for a meal or a row: kcal and protein only (spec: no per-meal targets). */
function kcalProtein(mm) {
  const k = mm.values.calories;
  const p = mm.values.protein;
  return `${ltr(`${typeof k === 'number' ? r0(k) : '–'}`)} ${esc(t('kcal'))} · ${ltr(`${typeof p === 'number' ? r0(p) : '–'}`)} ${esc(t('g'))} ${esc(t('protein').toLowerCase())}`;
}

// ---------- the screen ----------

export async function renderNutrition(params) {
  const date = params.get('d') || isoDate();
  const today = isoDate();
  const uid = data.userId();
  const [water, targets, guides, meals, supps, suppLogs] = await Promise.all([
    data.list('hydration_logs', { athlete_id: uid, date }),
    targetsOn(date),
    loadGuides(),
    data.list('meal_logs', { athlete_id: uid, date }),
    data.list('supplements', { athlete_id: uid }),
    data.list('supplement_logs', { athlete_id: uid, date }),
  ]);
  meals.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  const day = F.totals(meals);
  const ml = water.reduce((a, w) => a + num(w.ml), 0);
  const focus = F.focusFor(programWeek(ctx.bundle?.program, date));
  const bottles = ctx.profile?.settings?.bottles?.length ? ctx.profile.settings.bottles : guides.hydration.bottle_sizes_ml;
  // Only an active supplement with both confirmations, started on or before this day and not stopped.
  const activeSupps = supps.filter((s) => s.active && s.coach_confirmed_at && s.medical_cleared_at && s.start_date && s.start_date <= date && (!s.stopped_on || s.stopped_on > date));
  const n = N();
  const open = new Set((params.get('open') || '').split(',').filter(Boolean));

  const bar = (k, cls) => {
    const v = day.values[k];
    const tg = num(targets?.[k]) || null;
    const pct = F.barPct(v, tg);
    return `<div class="macro ${cls}">
        <div class="macro-top"><span>${esc((k === 'fat' ? N().fats : t(k)))}</span><b>${ltr(`${v == null ? '–' : r0(v)}${tg ? ` / ${r0(tg)}` : ''}`)} ${esc(t('g'))}</b></div>
        <div class="bar"><i style="width:${pct ?? 0}%"></i></div>
      </div>`;
  };
  const kcalTg = num(targets?.calories) || null;

  main().innerHTML = `
    <header class="page-head nt-head">
      <h1 dir="ltr">Nutrition</h1>
      <div class="date-nav">
        <a class="icon-btn" id="d-prev" href="#nutrition?d=${addDays(date, -1)}" aria-label="${esc(n.prevDay)}">${icon('chevron-left')}</a>
        <label class="date-pick"><span>${esc(date === today ? n.today : fmtDate(date, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
          <input type="date" id="d-pick" value="${date}" max="${addDays(today, 7)}" aria-label="${esc(n.pickDate)}"></label>
        ${date < today ? `<a class="icon-btn" id="d-next" href="${addDays(date, 1) === today ? '#nutrition' : `#nutrition?d=${addDays(date, 1)}`}" aria-label="${esc(n.nextDay)}">${icon('chevron-right')}</a>` : '<span class="icon-btn ghost"></span>'}
      </div>
    </header>
    ${subNav('nutrition')}

    <section class="card fuel-card" id="daily-fuel">
      <div class="section-head"><h2><span dir="ltr">${esc(n.fuel)}</span> ${statusChip(targets?.status)}</h2>
        ${canEditProgram() ? `<button class="btn small ghost-light" id="edit-targets">${esc(n.editTargets)}</button>` : ''}</div>
      <div class="macros">
        <div class="macro calories">
          <div class="ring-box">${ring(F.barPct(day.values.calories, kcalTg) ?? 0, 'calories', 132, 13)}
            <div class="ring-center"><span class="small">${esc(t('calories'))}</span><b>${ltr(`${day.values.calories == null ? '–' : r0(day.values.calories)}${kcalTg ? ` / ${r0(kcalTg)}` : ''}`)} <small>${esc(t('kcal'))}</small></b></div>
          </div>
        </div>
        <div class="macro-list">${bar('protein', 'protein')}${bar('carbs', 'carbs')}${bar('fat', 'fat')}</div>
      </div>
      ${day.missing ? `<p class="small fuel-note" id="fuel-partial">${esc(n.partial)}</p>` : ''}
      ${!targets ? `<p class="small fuel-note">${esc(n.noTarget)}</p>` : ''}
      ${!canEditProgram() ? '' : `<form id="targets-form" class="grid4" hidden>
        ${['calories', 'protein', 'carbs', 'fat', 'water_ml'].map((k) => `<label class="field"><span>${esc(t('targetLabels')[k])}</span>
          <input name="${k}" type="number" inputmode="numeric" min="0" value="${esc(targets?.[k] ?? '')}"></label>`).join('')}
        <button class="btn primary" type="submit">${esc(t('save'))}</button>
      </form>`}
    </section>

    <section class="card hydra-card" id="hydration">
      <div class="section-head"><h2 dir="ltr">${icon('water')} ${esc(n.hydration)}</h2>
        <b class="hydra-total">${ltr(`${(ml / 1000).toFixed(2)}${targets?.water_ml ? ` / ${(targets.water_ml / 1000).toFixed(1)}` : ''} L`)}</b></div>
      ${targets?.water_ml ? waterBar(ml, targets.water_ml) : `<p class="small">${esc(n.noTarget)}</p>`}
      <div class="hydra-add">${[250, 500, 750].map((v) => `<button class="btn nt-water" data-ml="${v}">${ltr(`+${v} ml`)}</button>`).join('')}</div>
      ${water.length ? `<button class="btn small link" id="undo-water">${icon('undo')} ${esc(n.undo)}</button>` : ''}
      <details class="hydra-more"><summary class="small">${esc(n.more)}</summary>
        <label class="check-row small"><input type="checkbox" id="w-elec"> ${esc(t('withElectrolytes'))}</label>
        ${water.some((w) => w.electrolytes) ? `<p class="small">${esc(t('electrolytesN', water.filter((w) => w.electrolytes).length))}</p>` : ''}
        <div class="row-actions tight">${bottles.map((v) => `<button class="btn small secondary nt-water" data-ml="${v}">${ltr(`+${v}`)}</button>`).join('')}</div>
        <form class="inline-form" id="bottles-form">
          <input name="b" value="${esc(bottles.join(', '))}" inputmode="numeric" aria-label="${esc(t('bottleSizes'))}">
          <button class="btn small secondary">${esc(t('bottleSizes'))}</button></form>
        <a class="btn small secondary" href="#tools?t=sweat">${esc(t('toolNames').sweat)}</a>
      </details>
    </section>

    <section class="card" id="todays-meals">
      <h2 dir="ltr">${esc(n.meals)}</h2>
      ${F.MEAL_ROWS.map((row) => {
        const list = meals.filter((m) => F.rowOf(m.slot) === row);
        const mm = F.totals(list);
        return `<div class="meal-row ${open.has(row) ? 'open' : ''}" data-row="${row}">
          <div class="meal-row-head">
            <button class="meal-toggle grow" aria-expanded="${open.has(row)}" ${list.length ? '' : 'disabled'}>
              <b>${esc(n.rows[row])}</b>
              <span class="small muted">${list.length ? `${kcalProtein(mm)}${mm.missing ? ` <span class="partial-mark" title="${esc(n.partial)}">*</span>` : ''}` : esc(n.noFood)}</span>
            </button>
            <button class="icon-btn add-row" data-row="${row}" aria-label="${esc(n.addTo(n.rows[row]))}">${icon('plus')}</button>
          </div>
          <div class="meal-items" ${open.has(row) ? '' : 'hidden'}>${list.map((m) => mealItem(m)).join('')}</div>
        </div>`;
      }).join('')}
      <button class="btn primary block" id="log-meal">${icon('plus')} ${esc(n.logMeal)}</button>
    </section>

    <section class="card entry-card" id="meal-entry" hidden></section>

    ${activeSupps.length ? `<section class="card supp-card" id="supplements">
      <h2 dir="ltr">${esc(n.supplements)}</h2>
      ${activeSupps.map((s) => {
        const taken = suppLogs.some((l) => l.supplement_id === s.id && l.taken);
        return `<div class="supp-row" data-id="${s.id}">
          <label class="check-row"><input type="checkbox" class="s-day" ${taken ? 'checked' : ''} ${date > today ? 'disabled' : ''}>
            <span class="grow"><button type="button" class="link s-name">${esc(lx(s, 'name'))}</button>
            <span class="small muted"> ${ltr(esc(`${s.dose ?? ''} ${s.unit || ''}`.trim()))} · ${esc(t('frequency')[s.frequency] || s.frequency)}</span></span></label>
          <p class="small muted s-about" hidden>${esc([s.purpose, s.instructions].filter(Boolean).join(' · ') || '')}</p>
        </div>`;
      }).join('')}
    </section>` : ''}

    ${focus ? `<section class="card focus-card" id="nutrition-focus">
      <p class="eyebrow" dir="ltr">${esc(n.focus)}</p>
      <p class="focus-en" dir="ltr" lang="en"><b>${esc(focus.en)}</b></p>
      <p class="focus-he" dir="rtl" lang="he">${esc(focus.he)}</p>
    </section>` : ''}`;

  // Thumbnails of older photo entries load after the page is shown.
  main().querySelectorAll('img[data-photo]').forEach(async (img) => {
    const blob = await data.downloadPhoto(img.dataset.photo);
    if (blob && img.isConnected) img.src = blobUrl(blob);
  });

  const go = (d) => (location.hash = d === today ? '#nutrition' : `#nutrition?d=${d}`);
  document.getElementById('d-pick').addEventListener('change', (e) => e.target.value && go(e.target.value));

  document.getElementById('edit-targets')?.addEventListener('click', () => {
    const f = document.getElementById('targets-form');
    f.hidden = !f.hidden;
  });
  document.getElementById('targets-form')?.addEventListener('submit', async (e) => {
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

  main().querySelectorAll('.nt-water').forEach((btn) =>
    btn.addEventListener('click', async () => {
      await data.save('hydration_logs', { date, ml: +btn.dataset.ml, electrolytes: document.getElementById('w-elec').checked });
      ctx.rerender();
    }),
  );
  document.getElementById('undo-water')?.addEventListener('click', async () => {
    const last = [...water].sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];
    await data.remove('hydration_logs', last.id);
    ctx.rerender();
  });
  document.getElementById('bottles-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const sizes = [...new Set(String(new FormData(e.target).get('b')).split(/[,\s]+/).map((x) => Math.round(num(x))).filter((x) => x > 0 && x <= 5000))].slice(0, 5);
    if (!sizes.length) return;
    await saveProfileSetting('bottles', sizes);
    ctx.rerender();
  });

  main().querySelectorAll('.meal-toggle').forEach((btn) =>
    btn.addEventListener('click', () => {
      const row = btn.closest('.meal-row');
      const items = row.querySelector('.meal-items');
      items.hidden = !items.hidden;
      row.classList.toggle('open', !items.hidden);
      btn.setAttribute('aria-expanded', String(!items.hidden));
    }),
  );
  main().querySelectorAll('.del-meal').forEach((btn) =>
    btn.addEventListener('click', async () => {
      if (!confirm(t('confirmDelete'))) return;
      const m = meals.find((x) => x.id === btn.closest('.logged-meal').dataset.id);
      await data.remove('meal_logs', m.id);
      if (m.photo_path) await data.deletePhotos([m.photo_path]);
      const row = F.rowOf(m.slot);
      location.hash = `#nutrition?${new URLSearchParams({ ...(date !== today ? { d: date } : {}), open: row })}`;
      ctx.rerender();
    }),
  );
  main().querySelectorAll('.add-row').forEach((btn) => btn.addEventListener('click', () => openEntry(date, btn.dataset.row)));
  document.getElementById('log-meal').addEventListener('click', () => openEntry(date, null));

  main().querySelectorAll('.supp-row').forEach((el) => {
    const s = activeSupps.find((x) => x.id === el.dataset.id);
    el.querySelector('.s-name').addEventListener('click', (e) => {
      e.preventDefault();
      const p = el.querySelector('.s-about');
      p.hidden = !p.hidden || !p.textContent;
    });
    el.querySelector('.s-day').addEventListener('change', async (e) => {
      const cur = suppLogs.find((l) => l.supplement_id === s.id);
      if (e.target.checked && !cur) await data.save('supplement_logs', { supplement_id: s.id, date, taken: true, note: '' });
      if (!e.target.checked && cur) await data.remove('supplement_logs', cur.id);
      ctx.rerender();
    });
  });

  // Opened from a link (the quick widget): after the screen has finished drawing — the router scrolls a new screen to
  // the top when it is done, which would leave the box out of sight further down.
  if (params.get('add')) setTimeout(() => openEntry(date, F.MEAL_ROWS.includes(params.get('slot')) ? params.get('slot') : null, params.get('way')));
}

function mealItem(m) {
  const n = N();
  const mm = F.mealMacros(m);
  const prov = (m.items || []).find((it) => it?.v === 2)?.provenance;
  const chip = m.ai_estimate ? `<span class="ai-chip">${esc(t('aiEstimate'))}</span>`
    : prov === 'database' || prov === 'recipe_estimate' ? `<span class="state-chip">${esc(n.estimatedChip)}</span>`
      : prov === 'label' || m.source === 'label' ? `<span class="state-chip">${esc(n.labelChip)}</span>` : '';
  const line = m.nutrition_pending && !(m.items || []).some((it) => it?.v === 2) ? esc(t('nutritionPending'))
    : `${ltr(`${valTxt(mm.values.calories)}`)} ${esc(t('kcal'))} · ${t('proteinShort')} ${ltr(valTxt(mm.values.protein))} · ${t('carbsShort')} ${ltr(valTxt(mm.values.carbs))} · ${t('fatShort')} ${ltr(valTxt(mm.values.fat))}`;
  const amount = (m.items || []).filter((it) => it?.v === 2 && it.amount).map((it) => (it.pieces?.count ? `${ltr(fmt1(it.pieces.count))} ${esc(it.pieces.unit || '')}`.trim() : `${ltr(fmt1(it.amount))} ${esc(n.unitShort[it.unit] || '')}`)).join(', ')
    || (m.servings ? `${ltr(`${fmt1(m.servings)} ×`)} ${esc(n.perServingShort)}` : '');
  return `<div class="logged-meal" data-id="${m.id}">
      ${m.photo_path ? `<img class="thumb" data-photo="${esc(m.photo_path)}" alt="">` : ''}
      <div class="grow"><b dir="auto">${esc(m.name)}</b> ${chip}${m.batch_id ? ` <span class="state-chip">${esc(n.prepared)}</span>` : ''}
        <div class="small muted">${amount ? `${amount} · ` : ''}${line}</div></div>
      <button class="icon-btn del-meal" aria-label="${esc(n.remove)}">${icon('x')}</button>
    </div>`;
}

// ---------- Log a Meal ----------

function openEntry(date, row, way = null) {
  const box = document.getElementById('meal-entry');
  const n = N();
  box.hidden = false;
  const close = () => { box.hidden = true; box.innerHTML = ''; };
  const head = (title, back) => `<div class="section-head entry-head">
      ${back ? `<button class="icon-btn" id="e-back" aria-label="${esc(n.back)}">${icon('chevron-left')}</button>` : ''}
      <h2 class="grow">${esc(title)}</h2>
      <button class="icon-btn" id="e-close" aria-label="${esc(t('cancel'))}">${icon('x')}</button></div>`;
  const wire = (back) => {
    box.querySelector('#e-close').addEventListener('click', close);
    box.querySelector('#e-back')?.addEventListener('click', back);
  };

  const chooseMeal = () => {
    box.innerHTML = `${head(n.chooseMeal)}<div class="choice-list" id="e-meals">${F.MEAL_ROWS.map((r) =>
      `<button class="choice" data-row="${r}"><b>${esc(n.rows[r])}</b></button>`).join('')}</div>`;
    wire();
    box.querySelectorAll('[data-row]').forEach((b) => b.addEventListener('click', () => { row = b.dataset.row; chooseWay(true); }));
  };
  const chooseWay = (fromMeal) => {
    if (way === 'scan') { way = null; return scanLabel(); } // straight to the camera (quick widget); Back shows the ways
    box.innerHTML = `${head(n.addTo(n.rows[row]), fromMeal)}<div class="choice-list" id="e-ways">${[['food', 'book'], ['manual', 'edit'], ['scan', 'camera']].map(([k, ic]) =>
      `<button class="choice" data-way="${k}">${icon(ic)}<span class="grow"><b dir="ltr">${esc(n.choices[k][0])}</b><small>${esc(n.choices[k][1])}</small></span></button>`).join('')}</div>`;
    wire(chooseMeal);
    const ways = { food: myFood, manual: () => manualEntry({}), scan: scanLabel };
    box.querySelectorAll('[data-way]').forEach((b) => b.addEventListener('click', () => ways[b.dataset.way]()));
  };

  const logged = async (name) => {
    toast(`${n.added}: ${name}`);
    const today = isoDate();
    location.hash = `#nutrition?${new URLSearchParams({ ...(date !== today ? { d: date } : {}), open: row })}`;
    ctx.rerender();
  };

  /** Saves one item as a meal entry in the chosen row. */
  const logItem = async (item, source) => {
    const col = F.columnsFor([item]);
    await data.save('meal_logs', {
      date, slot: row, name: item.name, source, items: [item],
      calories: col.calories, protein: col.protein, carbs: col.carbs, fat: col.fat, fiber: null,
      photo_path: null, ai_estimate: item.provenance === 'ai_estimate', nutrition_pending: col.nutrition_pending,
    });
    await logged(item.name);
  };

  /** Keeps a confirmed food in Saved Products; an identical one is reused, a changed one becomes a new version. */
  const keepProduct = async (food, source) => {
    const saved = await data.list('saved_foods', { athlete_id: data.userId() });
    const same = F.findSaved(saved, food);
    if (same) return same;
    return data.save('saved_foods', { name: food.name, basis: food.basis, serving_label: '', calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat, source, archived: false });
  };

  // ---- 1. My Food: recipes (and prepared portions) or saved products ----
  async function myFood(tab = 'recipes', q = '') {
    const [recipes, batches, saved] = await Promise.all([
      loadRecipes(),
      data.list('meal_prep_batches', { athlete_id: data.userId() }, '-prepared_on'),
      data.list('saved_foods', { athlete_id: data.userId() }),
    ]);
    const openBatches = batches.filter((b) => num(b.portions_left) > 0);
    const draw = () => {
      const recs = F.searchByName(recipes, q).sort((a, b) => Number(b.favorite) - Number(a.favorite) || lx(a, 'name').localeCompare(lx(b, 'name')));
      const bats = F.searchByName(openBatches, q, (b) => b.recipe_name);
      const prods = F.searchByName(saved.filter((s) => !s.archived), q).sort((a, b) => a.name.localeCompare(b.name));
      const recLine = (per) => {
        const nn = recipeNutrition(per, 1);
        return nn.pending ? esc(t('nutritionPending')) : `${ltr(`${r0(nn.values.calories)}`)} ${esc(t('kcal'))} · ${ltr(`${r0(nn.values.protein)}`)} ${esc(t('g'))} ${esc(t('protein').toLowerCase())} · ${esc(n.perServingShort)}`;
      };
      const list = tab === 'recipes'
        ? [...bats.map((b) => `<div class="food-row"><div class="grow"><b dir="auto">${esc(b.recipe_name)}</b> <span class="state-chip">${esc(n.prepared)}</span>
              <div class="small muted">${recLine(b)} · ${esc(t('nLeft', fmt1(b.portions_left)))}</div></div>
              <button class="icon-btn pick" data-batch="${b.id}" aria-label="${esc(t('add'))}">${icon('plus')}</button></div>`),
          ...recs.map((r) => `<div class="food-row"><div class="grow"><b dir="auto">${r.favorite ? '★ ' : ''}${esc(lx(r, 'name'))}</b>
              <div class="small muted">${recLine(r)}</div></div>
              <button class="icon-btn pick" data-recipe="${r.id}" aria-label="${esc(t('add'))}">${icon('plus')}</button></div>`)]
        : prods.map((s) => `<div class="food-row"><div class="grow"><b dir="auto">${esc(s.name)}</b>
              <div class="small muted">${ltr(`${valTxt(s.calories)}`)} ${esc(t('kcal'))} · ${ltr(`${valTxt(s.protein)}`)} ${esc(t('g'))} ${esc(t('protein').toLowerCase())} · ${esc(n.basis[s.basis])}</div></div>
              <button class="icon-btn pick" data-saved="${s.id}" aria-label="${esc(t('add'))}">${icon('plus')}</button></div>`);
      box.innerHTML = `${head(n.choices.food[0], true)}
        <div class="seg" role="tablist"><button class="chip ${tab === 'recipes' ? 'on' : ''}" data-tab="recipes" role="tab">${esc(n.tabRecipes)}</button>
          <button class="chip ${tab === 'saved' ? 'on' : ''}" data-tab="saved" role="tab">${esc(n.tabSaved)}</button></div>
        <input type="search" id="f-search" class="search" placeholder="${esc(n.search)}" value="${esc(q)}" aria-label="${esc(n.search)}">
        <div class="food-list" id="f-list">${list.join('') || `<p class="small muted">${esc(tab === 'saved' && !saved.length ? n.noSaved : n.noMatch)}</p>`}</div>`;
      wire(() => chooseWay(false));
      box.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; draw(); }));
      const s = box.querySelector('#f-search');
      s.addEventListener('input', () => { q = s.value; const pos = s.selectionStart; draw(); const s2 = box.querySelector('#f-search'); s2.focus(); s2.setSelectionRange(pos, pos); });
      box.querySelectorAll('.pick').forEach((b) => b.addEventListener('click', () => {
        if (b.dataset.saved) return amountForProduct(saved.find((x) => x.id === b.dataset.saved));
        const batch = openBatches.find((x) => x.id === b.dataset.batch) || null;
        const recipe = batch ? recipes.find((r) => r.id === batch.recipe_id) || { id: null, name: batch.recipe_name } : recipes.find((r) => r.id === b.dataset.recipe);
        amountForRecipe(recipe, batch);
      }));
    };
    draw();
  }

  function amountForRecipe(recipe, batch) {
    const per = batch ? { nutrition_status: batch.nutrition_status, per_serving: batch.per_serving } : recipe;
    const name = lx(recipe, 'name') || batch?.recipe_name || '';
    const max = batch ? num(batch.portions_left) : null;
    box.innerHTML = `${head(name, true)}
      <label class="field"><span>${esc(n.amount.serving)}</span><input id="a-servings" type="number" inputmode="decimal" min="0.25" step="0.25" ${max ? `max="${max}"` : ''} value="1"></label>
      <div class="summary" id="a-sum"></div>
      <button class="btn primary block" id="a-add">${esc(n.addToMeal)}</button>`;
    wire(() => myFood('recipes'));
    const inp = box.querySelector('#a-servings');
    const upd = () => {
      const s = F.parseValue(inp.value);
      const nn = recipeNutrition(per, s || 0);
      box.querySelector('#a-sum').innerHTML = `<p class="small muted">${esc(n.summary)}</p>${nn.pending ? `<p>${esc(t('nutritionPending'))}</p>` : `<p><b>${kcalLine(nn.values)}</b></p>`}`;
    };
    inp.addEventListener('input', upd);
    upd();
    box.querySelector('#a-add').addEventListener('click', async () => {
      const s = F.parseValue(inp.value);
      if (!s || (max && s > max)) return toast(n.needAmount);
      await logRecipe(recipe, s, row, date, batch);
      await logged(name);
    });
  }

  function amountForProduct(p) {
    const unit = F.BASIS_UNIT[p.basis];
    box.innerHTML = `${head(p.name, true)}
      <p class="small muted">${esc(n.basis[p.basis])}: ${kcalLine(p)}</p>
      <label class="field"><span>${esc(n.amount[unit])}</span><input id="a-amount" type="number" inputmode="decimal" min="0" step="any" value="${unit === 'serving' ? 1 : ''}"></label>
      <div class="summary" id="a-sum"></div>
      <button class="btn primary block" id="a-add">${esc(n.addToMeal)}</button>`;
    wire(() => myFood('saved'));
    const inp = box.querySelector('#a-amount');
    const upd = () => (box.querySelector('#a-sum').innerHTML = `<p class="small muted">${esc(n.summary)}</p><p><b>${kcalLine(F.scale(p, p.basis, inp.value))}</b></p>`);
    inp.addEventListener('input', upd);
    upd();
    box.querySelector('#a-add').addEventListener('click', async () => {
      if (!F.parseValue(inp.value)) return toast(n.needAmount);
      const item = F.makeItem({ name: p.name, basis: p.basis, amount: inp.value, per: p, provenance: p.source === 'label' ? 'label' : p.source || 'manual', saved_food_id: p.id });
      await logItem(item, p.source === 'label' ? 'label' : 'manual');
    });
  }

  // ---- 2. Manual Entry (with an optional estimate) ----
  function manualEntry(init) {
    let provenance = init.provenance || 'manual';
    box.innerHTML = `${head(n.choices.manual[0], true)}
      <form id="manual-form" novalidate>
        <label class="field"><span>${esc(n.foodName)}</span><input name="name" id="mf-name" dir="auto" value="${esc(init.name || '')}" autocomplete="off"></label>
        <label class="field"><span>${esc(n.basisLabel)}</span><select name="basis" id="mf-basis">${F.BASES.map((b) => `<option value="${b}" ${b === (init.basis || '100g') ? 'selected' : ''}>${esc(n.basis[b])}</option>`).join('')}</select></label>
        <p class="notice small" id="mf-basis-note" hidden>${esc(n.basisChanged)}</p>
        <div class="grid4">${F.CORE.map((k) => `<label class="field"><span>${esc(t('targetLabels')[k] || t(k))}</span>
          <input name="${k}" class="mf-v" type="text" inputmode="decimal" value="${init.per?.[k] ?? ''}" aria-label="${esc((k === 'fat' ? N().fats : t(k)))}"></label>`).join('')}</div>
        <div id="mf-est-note"></div>
        <button type="button" class="btn small secondary" id="mf-estimate">${esc(n.estimate)}</button>
        <span class="small muted">${esc(n.estimateHint)}</span>
        <div id="mf-estimate-box"></div>
        <label class="field"><span id="mf-amount-label">${esc(n.amount[F.BASIS_UNIT[init.basis || '100g']])}</span><input name="amount" id="mf-amount" type="text" inputmode="decimal"></label>
        <div class="summary" id="mf-sum"></div>
        <label class="check-row"><input type="checkbox" id="mf-save"> ${esc(n.saveForReuse)}</label>
        <button class="btn primary block" id="mf-add" type="submit">${esc(n.addToMeal)}</button>
      </form>`;
    wire(() => chooseWay(false));
    const f = box.querySelector('#manual-form');
    const read = () => ({ name: f.name.value.trim(), basis: f.basis.value, amount: f.amount.value, per: Object.fromEntries(F.CORE.map((k) => [k, f[k].value])) });
    const upd = () => {
      const v = read();
      const sc = F.scale(v.per, v.basis, v.amount);
      const some = F.CORE.some((k) => F.parseValue(v.per[k]) == null);
      box.querySelector('#mf-sum').innerHTML = F.factor(v.basis, v.amount) ? `<p class="small muted">${esc(n.summary)}</p><p><b>${kcalLine(sc)}</b></p>${some ? `<p class="small muted">${esc(n.valuesMissing)}</p>` : ''}` : '';
      box.querySelector('#mf-amount-label').textContent = n.amount[F.BASIS_UNIT[v.basis]];
    };
    let lastBasis = f.basis.value;
    f.basis.addEventListener('change', () => {
      if (F.CORE.some((k) => f[k].value.trim() !== '') && f.basis.value !== lastBasis) box.querySelector('#mf-basis-note').hidden = false;
      lastBasis = f.basis.value;
      upd();
    });
    f.addEventListener('input', upd);
    const setEstimate = (per, basis, prov, note) => {
      for (const k of F.CORE) f[k].value = per[k] ?? '';
      f.basis.value = basis;
      lastBasis = basis;
      box.querySelector('#mf-basis-note').hidden = true;
      provenance = prov;
      box.querySelector('#mf-est-note').innerHTML = `<p class="notice small" id="mf-estimated">${prov === 'ai_estimate' ? `<span class="ai-chip">${esc(t('aiEstimate'))}</span> ` : ''}${esc(note)} ${esc(n.estimatedNote)}</p>`;
      box.querySelector('#mf-estimate-box').innerHTML = '';
      upd();
    };
    box.querySelector('#mf-estimate').addEventListener('click', async () => {
      const name = f.name.value.trim();
      const out = box.querySelector('#mf-estimate-box');
      if (!name) return toast(n.needName);
      const { db } = await loadIngredients();
      const hits = F.searchByName([...db.values()].filter((i) => i.status === 'verified' && i.per_100g), name).slice(0, 5);
      out.innerHTML = `${hits.length ? `<p class="small muted">${esc(n.dbSource)}</p>${hits.map((i) => {
        const states = ['raw', 'cooked'].filter((s) => i.per_100g[s]);
        return `<div class="food-row db-hit" data-key="${esc(i.key)}"><div class="grow"><b>${esc(lx(i, 'name'))}</b>
          ${states.length > 1 ? `<div class="small">${esc(n.rawOrCooked)} ${states.map((s) => `<button type="button" class="chip db-state" data-state="${s}">${esc(n[s])}</button>`).join(' ')}</div>`
            : `<div class="small"><button type="button" class="chip db-state" data-state="${states[0]}">${esc(n[states[0]])} · ${esc(n.basis['100g'])}</button></div>`}</div></div>`;
      }).join('')}` : ''}
        <button type="button" class="btn small secondary" id="mf-ai">${esc(n.askAi)}</button><p class="small muted">${esc(n.aiDisclosure)}</p>`;
      out.querySelectorAll('.db-state').forEach((b) => b.addEventListener('click', () => {
        const ing = db.get(b.closest('.db-hit').dataset.key);
        const v = ing.per_100g[b.dataset.state];
        setEstimate({ calories: v.calories, protein: v.protein, carbs: v.carbs, fat: v.fat }, '100g', 'database', `${lx(ing, 'name')} (${n[b.dataset.state]}) — ${n.dbSource}.`);
      }));
      const aiBtn = out.querySelector('#mf-ai');
      aiBtn.addEventListener('click', () => busy(aiBtn, t('analyzing'), async () => {
        try {
          const e = await ai.estimateFood(name, settings.lang);
          setEstimate(e, F.BASES.includes(e.basis) ? e.basis : '100g', 'ai_estimate', [e.serving_desc, e.question].filter(Boolean).join(' · '));
        } catch (err) {
          out.insertAdjacentHTML('beforeend', `<p class="small notice">${esc(err?.code === 'unusable' ? n.noEstimate : aiErrorText(err, 'errUnusableMeal'))}</p>`);
        }
      }));
    });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = read();
      if (!v.name) return toast(n.needName);
      if (!F.factor(v.basis, v.amount)) return toast(n.needAmount);
      const btn = box.querySelector('#mf-add');
      await busy(btn, t('saving'), async () => {
        let saved = null;
        if (box.querySelector('#mf-save').checked) {
          const food = { name: v.name, basis: v.basis, ...Object.fromEntries(F.CORE.map((k) => [k, F.parseValue(v.per[k])])) };
          saved = await keepProduct(food, provenance === 'label' ? 'label' : provenance);
        }
        await logItem(F.makeItem({ ...v, provenance, saved_food_id: saved?.id || null }), 'manual');
      });
    });
    upd();
  }

  // ---- 3. Scan Nutrition Label ----
  function scanLabel() {
    box.innerHTML = `${head(n.choices.scan[0], true)}
      <div class="label-frame" aria-hidden="true"><span>${esc(n.frame)}</span></div>
      <p class="small muted center">${esc(n.frame)}</p>
      <p class="small center" id="l-or-meal">${esc(n.scanOrMeal)}</p>
      <div class="row-actions">
        <label class="btn primary grow" for="l-capture">${icon('camera')} ${esc(n.capture)}</label>
        <input type="file" id="l-capture" accept="image/*" capture="environment" hidden>
        <label class="btn secondary grow" for="l-upload">${esc(n.upload)}</label>
        <input type="file" id="l-upload" accept="image/*" hidden>
      </div>
      <p class="small muted">${esc(n.scanDisclosure)}</p>
      <div id="l-status"></div>
      <button class="btn small link" id="l-manual">${esc(n.manualInstead)}</button>`;
    wire(() => chooseWay(false));
    box.querySelector('#l-manual').addEventListener('click', () => manualEntry({}));
    const onFile = async (file) => {
      if (!file) return;
      const st = box.querySelector('#l-status');
      st.innerHTML = `<p class="small">${esc(n.reading)}</p>`;
      try {
        const b64 = await blobToB64(await downscale(file, 1400, 0.85));
        // A label first (printed values, nothing guessed). Not a label: the AI estimates the dish in the photo.
        let raw = null;
        try { raw = await ai.readLabel(b64); } catch (e) { if (e?.code !== 'unusable') throw e; }
        if (raw) return reviewLabel(F.labelValues(raw));
        if (!box.querySelector('#l-status')) return;
        box.querySelector('#l-status').innerHTML = `<p class="small" id="l-meal-reading">${esc(n.readingMeal)}</p>`;
        reviewMeal(await ai.analyzeMeal(b64, { lang: settings.lang }));
      } catch (e) {
        if (!box.querySelector('#l-status')) return;
        box.querySelector('#l-status').innerHTML = `<p class="notice small" id="l-failed">${esc(e?.code === 'unusable' ? n.scanFailed : aiErrorText(e, 'errUnusableMeal'))}</p>`;
      }
    };
    box.querySelector('#l-capture').addEventListener('change', (e) => onFile(e.target.files[0]));
    // Home-screen Scan in the Android app: the photo was taken before the app opened — read it straight away.
    const taken = takeNativePhoto();
    if (taken) onFile(taken);
    box.querySelector('#l-upload').addEventListener('change', (e) => onFile(e.target.files[0]));
  }

  /** The dish in a photo, estimated by the AI: every food with its grams, editable, removable; logged only after the
   *  athlete confirms. Values are kept per 100 g, so changing the grams rescales them. Labelled as an AI estimate. */
  function reviewMeal(est) {
    const items = est.items.map((i) => {
      const g = i.grams > 0 ? i.grams : null;
      const per = Object.fromEntries(F.CORE.map((k) => [k, g ? (i[k] / g) * 100 : i[k]]));
      // A counted food (olives, eggs) can be entered in pieces: grams per piece = the AI's grams ÷ its count.
      const gPer = g && i.count > 0 ? g / i.count : null;
      return { name: i.name, basis: g ? '100g' : 'serving', amount: g ?? 1, per, count: gPer ? i.count : null, unit: gPer ? i.unit || '' : null, gPer };
    });
    const itemRow = (it, idx) => `<div class="meal-est-item" data-i="${idx}">
        <label class="field grow"><span>${esc(n.foodName)}</span><input data-f="name" dir="auto" value="${esc(it.name)}"></label>
        ${it.gPer ? `<label class="field est-g"><span>${esc(n.pieces(it.unit))}</span><input data-f="count" type="text" inputmode="decimal" value="${it.count}"></label>` : ''}
        ${it.basis === '100g' ? `<label class="field est-g"><span>${esc(n.grams)}</span><input data-f="amount" type="text" inputmode="decimal" value="${it.amount}"></label>` : ''}
        <p class="small muted est-kcal" data-kcal></p>
        <button type="button" class="btn small link" data-remove>${esc(n.removeItem)}</button>
      </div>`;
    box.innerHTML = `${head(n.mealReview, true)}
      <p class="notice small" dir="auto"><span class="ai-chip">${esc(t('aiEstimate'))}</span> ${esc(n.mealReviewNote)}</p>
      ${est.note ? `<p class="small muted" dir="auto">${esc(est.note)}</p>` : ''}
      <form id="meal-est-form" novalidate>
        <label class="field"><span>${esc(n.mealName)}</span><input name="mealname" dir="auto" value="${esc(est.name)}"></label>
        <div id="est-items" class="stack">${items.map(itemRow).join('')}</div>
        <div class="summary" id="est-sum"></div>
        <label class="check-row"><input type="checkbox" id="est-confirm"> ${esc(n.confirmEstimate)}</label>
        <div class="row-actions"><button type="button" class="btn secondary" id="est-retake">${esc(n.retake)}</button>
          <button class="btn primary grow" id="est-add" type="submit">${esc(n.addToMeal)}</button></div>
      </form>`;
    wire(scanLabel);
    const f = box.querySelector('#meal-est-form');
    const live = () => [...box.querySelectorAll('.meal-est-item')].map((el) => {
      const it = items[+el.dataset.i];
      const name = el.querySelector('[data-f=name]').value.trim();
      const amount = it.basis === '100g' ? el.querySelector('[data-f=amount]').value : 1;
      const item = F.makeItem({ name, basis: it.basis, amount, per: it.per, provenance: 'ai_estimate' });
      const cnt = it.gPer ? F.parseValue(el.querySelector('[data-f=count]').value) : null;
      if (cnt) item.pieces = { count: cnt, unit: it.unit };
      return { el, item };
    });
    const upd = () => {
      const rows = live();
      for (const { el, item } of rows) el.querySelector('[data-kcal]').innerHTML = item.amount ? kcalLine(item.values) : '';
      const col = F.columnsFor(rows.map((r) => r.item));
      box.querySelector('#est-sum').innerHTML = rows.length ? `<p class="small muted">${esc(n.summary)}</p><p><b>${kcalLine(col)}</b></p>` : '';
    };
    // Pieces and grams move together.
    f.addEventListener('input', (e) => {
      const el = e.target.closest('.meal-est-item');
      const it = el && items[+el.dataset.i];
      if (it?.gPer && e.target.dataset.f === 'count') {
        const c = F.parseValue(e.target.value);
        if (c != null) el.querySelector('[data-f=amount]').value = Math.round(c * it.gPer * 10) / 10;
      } else if (it?.gPer && e.target.dataset.f === 'amount') {
        const g = F.parseValue(e.target.value);
        if (g != null) el.querySelector('[data-f=count]').value = Math.round((g / it.gPer) * 2) / 2;
      }
      upd();
    });
    box.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => { b.closest('.meal-est-item').remove(); upd(); }));
    box.querySelector('#est-retake').addEventListener('click', scanLabel);
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const rows = live().map((r) => r.item);
      if (!rows.length) return toast(n.incomplete);
      if (rows.some((i) => !i.name)) return toast(n.needName);
      if (rows.some((i) => !i.amount)) return toast(n.needAmount);
      if (!box.querySelector('#est-confirm').checked) return toast(n.mustConfirm);
      const name = f.mealname.value.trim() || rows.map((i) => i.name).join(', ').slice(0, 60);
      await busy(box.querySelector('#est-add'), t('saving'), async () => {
        const col = F.columnsFor(rows);
        await data.save('meal_logs', {
          date, slot: row, name, source: 'photo', items: rows,
          calories: col.calories, protein: col.protein, carbs: col.carbs, fat: col.fat, fiber: null,
          photo_path: null, ai_estimate: true, nutrition_pending: col.nutrition_pending,
        });
        await logged(name);
      });
    });
    upd();
  }

  function reviewLabel(v) {
    box.innerHTML = `${head(n.review, true)}
      <p class="notice small" dir="auto">${esc(n.reviewNote)}</p>
      ${v.complete ? '' : `<p class="notice small" id="l-incomplete">${esc(n.incomplete)}</p>`}
      <form id="label-form" novalidate>
        <label class="field"><span>${esc(n.foodName)}</span><input name="name" dir="auto" value="${esc(v.name)}"></label>
        <label class="field"><span>${esc(n.basisLabel)}</span><select name="basis">${!v.basis ? '<option value="">–</option>' : ''}${F.BASES.map((b) => `<option value="${b}" ${b === v.basis ? 'selected' : ''}>${esc(n.basis[b])}</option>`).join('')}</select></label>
        <div class="grid4">${F.CORE.map((k) => `<label class="field ${v.per[k] == null ? 'missing' : ''}"><span>${esc(t('targetLabels')[k] || t(k))}</span>
          <input name="${k}" type="text" inputmode="decimal" value="${v.per[k] ?? ''}"></label>`).join('')}</div>
        <label class="field"><span id="lf-amount-label">${esc(n.amount[F.BASIS_UNIT[v.basis || '100g']])}</span><input name="amount" type="text" inputmode="decimal" value="${v.basis === 'serving' ? 1 : ''}"></label>
        <div class="summary" id="lf-sum"></div>
        <label class="check-row"><input type="checkbox" id="lf-confirm"> ${esc(n.confirmValues)}</label>
        <div class="row-actions"><button type="button" class="btn secondary" id="lf-retake">${esc(n.retake)}</button>
          <button class="btn primary grow" id="lf-add" type="submit">${esc(n.addToMeal)}</button></div>
      </form>`;
    wire(scanLabel);
    const f = box.querySelector('#label-form');
    const read = () => ({ name: f.name.value.trim(), basis: f.basis.value, amount: f.amount.value, per: Object.fromEntries(F.CORE.map((k) => [k, f[k].value])) });
    const upd = () => {
      const r = read();
      if (r.basis) box.querySelector('#lf-amount-label').textContent = n.amount[F.BASIS_UNIT[r.basis]];
      box.querySelector('#lf-sum').innerHTML = r.basis && F.factor(r.basis, r.amount) ? `<p class="small muted">${esc(n.summary)}</p><p><b>${kcalLine(F.scale(r.per, r.basis, r.amount))}</b></p>` : '';
    };
    f.addEventListener('input', upd);
    f.addEventListener('change', upd);
    box.querySelector('#lf-retake').addEventListener('click', scanLabel);
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const r = read();
      if (!r.name) return toast(n.needName);
      if (!r.basis || F.CORE.some((k) => F.parseValue(r.per[k]) == null)) return toast(n.incomplete);
      if (!F.factor(r.basis, r.amount)) return toast(n.needAmount);
      if (!box.querySelector('#lf-confirm').checked) return toast(n.mustConfirm);
      await busy(box.querySelector('#lf-add'), t('saving'), async () => {
        const food = { name: r.name, basis: r.basis, ...Object.fromEntries(F.CORE.map((k) => [k, F.parseValue(r.per[k])])) };
        const saved = await keepProduct(food, 'label');
        toast(n.savedProduct);
        await logItem(F.makeItem({ ...r, provenance: 'label', saved_food_id: saved.id }), 'label');
      });
    });
    upd();
  }

  if (row) chooseWay(false);
  else chooseMeal();
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function kcalLine(v) {
  return `${ltr(`${valTxt(v.calories)}`)} ${esc(t('kcal'))} · ${t('proteinShort')} ${ltr(valTxt(v.protein))} · ${t('carbsShort')} ${ltr(valTxt(v.carbs))} · ${t('fatShort')} ${ltr(valTxt(v.fat))}`;
}

