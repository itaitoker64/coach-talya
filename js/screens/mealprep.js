// Meal Planning (Stage 09, spec §5): main page (PLAN AHEAD, Meal Prep, Shopping Lists, prepared portions),
// Weekly Meal Prep (a selection of recipes → one combined shopping list), Shopping Lists management and one list.
import * as data from '../data.js';
import { ctx } from '../ctx.js';
import { isoDate, addDays, settings } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, icon, toast, num, ltr } from '../ui.js';
import { loadIngredients, lx, saveProfileSetting } from '../content.js';
import { recipeNutrition, customizeRecipe, useByDate, roundAmount } from '../nutrition-logic.js';
import { isHouseholdUnit, unitName, stepAmount } from '../household.js';
import * as S from '../shopping.js';
import * as F from '../food-log.js';
import { programWeek } from '../inspiration.js';
import { subNav, SLOTS } from './nutrition.js';
import { loadRecipes, logRecipe } from './recipes.js';

const mp = () => t('mp');
const day = (iso) => fmtDate(String(iso).slice(0, 10), { day: 'numeric', month: 'short' });
const unitOf = (u, amount = 1) => (isHouseholdUnit(u) ? unitName(u, amount, settings.lang) : mp().units[u] || u || '');
const amountHtml = (amount, unit) => (amount == null ? '' : `${ltr(S.practical(amount, unit))}${unit ? ' ' + esc(unitOf(unit, amount)) : ''}`);
const placeholder = () => `<div class="rc-ph mp-thumb" aria-hidden="true">${icon('nutrition')}</div>`;
const uid = () => Math.random().toString(36).slice(2, 10);
/** Nutrition snapshot for a prepared batch. An estimate is kept with estimated: true and status pending (never "verified"). */
function batchNutrition(r) {
  const n = recipeNutrition(r, 1);
  if (n.estimated) return { per_serving: { ...n.values, estimated: true }, nutrition_status: 'pending' };
  return { per_serving: r.per_serving || {}, nutrition_status: n.pending ? 'pending' : 'verified' };
}

// ---------- lists: data ----------

/** All lists, newest first. Items saved before Stage 09 (no list) are put into one list once — nothing is deleted. */
export async function loadLists() {
  let [lists, items] = await Promise.all([
    data.list('shopping_lists', { athlete_id: data.userId() }),
    data.list('shopping_list_items', { athlete_id: data.userId() }),
  ]);
  const loose = items.filter((x) => !x.list_id);
  if (loose.length) {
    const list = await data.save('shopping_lists', { title: mp().legacyTitle, source: 'legacy', plan: null, archived: false });
    await data.save('shopping_list_items', loose.map((x) => ({ ...x, list_id: list.id })));
    lists = [...lists, list];
    items = items.map((x) => (x.list_id ? x : { ...x, list_id: list.id }));
  }
  lists = lists.filter((l) => !l.archived).sort((a, b) => String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at)));
  return { lists, items };
}

/** The list a recipe's "Add to Shopping List" goes to: the active one, or a new list if there is none. */
export async function listForAdding() {
  const { lists, items } = await loadLists();
  let list = activeOf(lists);
  if (!list) {
    list = await data.save('shopping_lists', { title: mp().blankTitle(day(isoDate())), source: 'blank', plan: null, archived: false });
    await setActive(list.id);
  } else await touch(list);
  return { list, items: items.filter((x) => x.list_id === list.id) };
}

const activeOf = (lists) => lists.find((l) => l.id === ctx.profile?.settings?.activeList) || lists[0] || null;
const setActive = (id) => (ctx.profile?.settings?.activeList === id ? null : saveProfileSetting('activeList', id));
const touch = (list) => data.save('shopping_lists', { ...list }); // bumps updated_at

// ---------- main: Meal Planning ----------

export async function renderMealPrep() {
  const [{ lists, items }, batches, recipes] = await Promise.all([
    loadLists(),
    data.list('meal_prep_batches', { athlete_id: data.userId() }, '-prepared_on'),
    loadRecipes(),
  ]);
  const m = mp();
  const ahead = S.planAheadFor(programWeek(ctx.bundle?.program, isoDate()));
  const active = activeOf(lists);
  const ai = active ? items.filter((x) => x.list_id === active.id) : [];
  const pr = S.progress(ai);
  const today = isoDate();
  const open = batches.filter((b) => num(b.portions_left) > 0);
  const done = batches.filter((b) => num(b.portions_left) <= 0).slice(0, 5);

  main().innerHTML = `
    ${subNav('meal-prep')}
    <header class="page-head"><h1 dir="ltr" class="rc-title">${esc(m.title)}</h1></header>
    ${ahead ? `<section class="card focus-card" id="plan-ahead">
      <p class="eyebrow" dir="ltr">${esc(m.planAhead)}</p>
      <p class="focus-en" dir="ltr" lang="en"><b>${esc(ahead[0])}</b></p>
      <p class="focus-he" dir="rtl" lang="he">${esc(ahead[1])}</p>
    </section>` : ''}
    <section class="card mp-card" id="prep-card">
      <div class="mp-card-head"><span class="title-icon">${icon('box')}</span><h2 dir="ltr">${esc(m.prepTitle)}</h2></div>
      <p>${esc(m.prepText)}</p>
      <a class="btn primary block" href="#prep-plan" id="plan-meals">${esc(m.planMeals)}</a>
    </section>
    <section class="card mp-card" id="lists-card">
      <div class="mp-card-head"><span class="title-icon">${icon('cart')}</span><h2 dir="ltr">${esc(m.listsTitle)}</h2></div>
      ${active ? `<a class="mp-active" href="#shopping?list=${active.id}">
          <b>${esc(active.title)}</b><small class="muted">${esc(m.created(day(active.created_at)))}</small>
          <div class="bar"><i style="width:${pr.total ? Math.round((pr.done / pr.total) * 100) : 0}%"></i></div>
          <small>${esc(m.progress(pr.done, pr.total))}</small></a>` : `<p class="muted">${esc(m.noLists)}</p>`}
      <a class="btn secondary block" href="#lists" id="view-lists">${esc(m.viewLists)}</a>
    </section>
    <section class="card">
      <h2>${esc(t('preparedPortions'))}</h2>
      ${open.map((b) => {
        const soon = b.use_by && b.use_by <= addDays(today, 1);
        return `<div class="batch" data-id="${b.id}">
          <div class="grow"><b>${esc(b.recipe_name)}</b>
            <div class="small muted">${esc(t('preparedOn', day(b.prepared_on)))} · ${esc(t(b.storage === 'freezer' ? 'freezer' : 'fridge'))}
              ${b.use_by ? ` · <span class="${soon ? 'use-soon' : ''}">${esc(t('useBy', day(b.use_by)))}</span>` : ''}</div>
            <div class="small">${ltr(`${fmtN(b.portions_left)} / ${fmtN(b.servings)}`)} ${esc(t('portionsLeft'))}${b.nutrition_status === 'verified' ? '' : b.per_serving?.estimated ? ` · ${esc(t('rc').estimated)}` : ` · ${esc(t('nutritionPending'))}`}</div></div>
          <div class="batch-actions">
            <select class="b-slot">${SLOTS.map((s) => `<option value="${s}" ${s === 'lunch' ? 'selected' : ''}>${esc(t('nt').rows[s])}</option>`).join('')}</select>
            <button class="btn small primary b-eat">${esc(t('eatPortion'))}</button>
            <button class="icon-btn b-del" aria-label="${esc(t('delete'))}">${icon('x')}</button>
          </div></div>`;
      }).join('') || `<p class="muted small">${esc(t('noPrepared'))}</p>`}
      ${done.length ? `<details><summary class="small muted">${esc(t('finishedBatches'))}</summary>${done.map((b) =>
        `<p class="small muted">${esc(b.recipe_name)} · ${esc(day(b.prepared_on))}</p>`).join('')}</details>` : ''}
    </section>`;

  main().querySelectorAll('.batch').forEach((el) => {
    const b = batches.find((x) => x.id === el.dataset.id);
    el.querySelector('.b-eat').addEventListener('click', async () => {
      const recipe = recipes.find((r) => r.id === b.recipe_id) || { id: null, name: b.recipe_name };
      await logRecipe(recipe, 1, el.querySelector('.b-slot').value, today, b);
      toast(t('loggedToToday'));
      ctx.rerender();
    });
    el.querySelector('.b-del').addEventListener('click', async () => {
      if (!confirm(t('confirmDelete'))) return;
      await data.remove('meal_prep_batches', b.id);
      ctx.rerender();
    });
  });
}

const fmtN = (x) => String(Math.round(num(x) * 10) / 10);

// ---------- Weekly Meal Prep ----------

/** The prep selection is a draft kept in the profile settings (synced, survives reloads): entries + the list made from it. */
const loadDraft = () => structuredClone(ctx.profile?.settings?.prepDraft || { entries: [], list_id: null });
const saveDraft = (d) => saveProfileSetting('prepDraft', d);

export async function renderPrepPlan(params) {
  const m = mp();
  const [recipes, { db }] = await Promise.all([loadRecipes(), loadIngredients()]);
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const draft = loadDraft();
  draft.entries = draft.entries.filter((e) => byId.has(e.recipe_id)); // a recipe that was removed drops out
  const add = params.get('r');
  if (add && byId.has(add) && !draft.entries.some((e) => e.recipe_id === add)) {
    draft.entries.push({ uid: uid(), recipe_id: add, servings: num(params.get('n')) || byId.get(add).servings || 4, amounts: {} });
    await saveDraft(draft);
  }
  let picker = false;
  const editing = new Set();
  const today = isoDate();

  const entryRecipe = (e) => {
    const r = byId.get(e.recipe_id);
    return Object.keys(e.amounts || {}).length ? customizeRecipe(r, e.amounts, db) : { recipe: r, changed: false, pending: recipeNutrition(r, 1).pending };
  };
  const persist = async () => { await saveDraft(draft); draw(); };

  function draw() {
    const totalServ = draft.entries.reduce((a, e) => a + num(e.servings), 0);
    const anyIngredients = draft.entries.some((e) => byId.get(e.recipe_id)?.ingredients?.length);
    const storage = document.getElementById('prep-storage')?.value || 'fridge';
    const prepDate = document.getElementById('prep-date')?.value || today;
    main().innerHTML = `
      ${subNav('prep-plan')}
      <div class="rc-top"><a class="icon-btn rc-back" href="#meal-prep" aria-label="${esc(m.title)}">${icon(document.dir === 'rtl' ? 'chevronR' : 'chevronL')}</a></div>
      <header class="page-head"><h1 dir="ltr" class="rc-title">${esc(m.weekly)}</h1>
        <p class="muted" id="prep-summary">${esc(m.summary(draft.entries.length, totalServ))}</p></header>
      <div id="prep-entries">${draft.entries.map((e) => {
        const r = byId.get(e.recipe_id);
        const c = entryRecipe(e);
        const n = recipeNutrition(c.recipe, 1);
        const per = r.servings || 1;
        return `<section class="card prep-entry" data-uid="${e.uid}">
          <div class="prep-head">${placeholder()}
            <div class="grow"><b>${esc(lx(r, 'name'))}</b>${c.changed ? ` <span class="state-chip">${esc(t('rc').customizedNote)}</span>` : ''}
              <div class="small muted">${n.values ? `${ltr(Math.round(n.values.calories))} ${esc(t('rc').kcal)} · ${ltr(Math.round(n.values.protein))} ${esc(t('rc').g)} ${esc(t('rc').protein)} ${esc(m.perServing)}` : esc(m.pending)}</div></div>
            <button class="icon-btn e-del" aria-label="${esc(m.remove)}">${icon('x')}</button></div>
          <div class="prep-row"><span>${esc(m.servings)}</span>
            <div class="stepper"><button class="icon-btn e-minus" aria-label="−">${icon('minus')}</button><b class="e-n">${ltr(e.servings)}</b>
              <button class="icon-btn e-plus" aria-label="+">${icon('plus')}</button></div></div>
          ${r.ingredients.length ? `<button class="btn small secondary e-cust">${esc(editing.has(e.uid) ? m.done : m.customize)}</button>
            ${editing.has(e.uid) ? `<ul class="ing-list e-ings">${r.ingredients.map((ing, i) => {
              const amt = (e.amounts?.[i] ?? ing.amount);
              return `<li data-i="${i}"><span class="grow">${esc(lx(ing, 'name'))}</span>${amt == null ? '' : `<span class="rc-adj">
                <button class="icon-btn e-dec" aria-label="−">${icon('minus')}</button>
                ${isHouseholdUnit(ing.unit) ? `<b class="rc-hh">${amountHtml(amt / per, ing.unit)}</b> <span class="small">/ ${esc(m.perServing)}</span>`
                  : `<input class="rc-amt e-amt" type="number" inputmode="decimal" min="0" step="any" value="${esc(roundAmount(amt / per, ing.unit))}">
                <span class="small">${esc(unitOf(ing.unit))} / ${esc(m.perServing)}</span>`}
                <button class="icon-btn e-inc" aria-label="+">${icon('plus')}</button></span>`}</li>`;
            }).join('')}</ul>
            ${c.changed ? `<button class="btn small secondary e-reset">${icon('undo')} ${esc(m.reset)}</button>` : ''}` : ''}` : `<p class="small pending">${esc(m.noIngredients)}</p>`}
        </section>`;
      }).join('') || `<p class="muted card">${esc(m.empty)}</p>`}</div>
      <button class="btn secondary block" id="add-more">${icon('plus')} ${esc(m.addMore)}</button>
      ${picker ? `<section class="card" id="picker"><div class="section-head"><h2>${esc(m.pick)}</h2><button class="btn small secondary" id="pick-close">${esc(m.close)}</button></div>
        ${recipes.map((r) => {
          const n = draft.entries.filter((e) => e.recipe_id === r.id).length;
          return `<div class="food-row pick-row" data-id="${r.id}"><span class="grow"><b>${esc(lx(r, 'name'))}</b>${n ? ` <span class="state-chip">${esc(m.added)} ×${n}</span>` : ''}</span>
            <button class="btn small ${n ? 'secondary' : 'primary'} pick-add">${icon('plus')} ${esc(m.add)}</button></div>`;
        }).join('')}</section>` : ''}
      <section class="card stack" id="prep-actions">
        <button class="btn primary block" id="gen-list" ${draft.entries.length ? '' : 'disabled'}>${icon('cart')} ${esc(m.generate)}</button>
        ${draft.entries.length && !anyIngredients ? `<p class="small muted">${esc(m.generateNone)}</p>` : ''}
        <div id="regen"></div>
        <details class="prep-done"><summary>${esc(m.prepared)}</summary>
          <p class="small muted">${esc(m.preparedNote)}</p>
          <div class="grid2">
            <label class="field"><span>${esc(t('storageLabel'))}</span><select id="prep-storage">
              <option value="fridge" ${storage === 'fridge' ? 'selected' : ''}>${esc(t('fridge'))}</option>
              <option value="freezer" ${storage === 'freezer' ? 'selected' : ''}>${esc(t('freezer'))}</option></select></label>
            <label class="field"><span>${esc(t('prepDate'))}</span><input type="date" id="prep-date" value="${prepDate}"></label>
          </div>
          <button class="btn secondary block" id="p-prepared" ${draft.entries.length ? '' : 'disabled'}>${icon('check')} ${esc(m.prepared)}</button>
        </details>
      </section>`;
    wire();
  }

  function wire() {
    main().querySelectorAll('.prep-entry').forEach((el) => {
      const e = draft.entries.find((x) => x.uid === el.dataset.uid);
      const r = byId.get(e.recipe_id);
      const per = r.servings || 1;
      el.querySelector('.e-del').addEventListener('click', () => { draft.entries = draft.entries.filter((x) => x !== e); persist(); });
      el.querySelector('.e-minus').addEventListener('click', () => { e.servings = Math.max(1, num(e.servings) - 1); persist(); });
      el.querySelector('.e-plus').addEventListener('click', () => { e.servings = num(e.servings) + 1; persist(); });
      el.querySelector('.e-cust')?.addEventListener('click', () => { if (editing.has(e.uid)) editing.delete(e.uid); else editing.add(e.uid); draw(); });
      el.querySelector('.e-reset')?.addEventListener('click', () => { e.amounts = {}; persist(); });
      const setPer = (i, perServing) => {
        const v = Math.max(0, perServing) * per; // amounts are kept for the recipe's own servings
        e.amounts = { ...(e.amounts || {}) };
        if (Math.abs(v - r.ingredients[i].amount) < 1e-9) delete e.amounts[i]; else e.amounts[i] = v;
        persist();
      };
      el.querySelectorAll('.e-ings li').forEach((li) => {
        const i = +li.dataset.i;
        const ing = r.ingredients[i];
        const cur = () => (e.amounts?.[i] ?? ing.amount) / per;
        const step = ing.unit === 'g' || ing.unit === 'ml' ? 5 : 0.25;
        const next = (dir) => (isHouseholdUnit(ing.unit) ? stepAmount(cur(), ing.unit, ing.ingredient, dir) : cur() + dir * step);
        li.querySelector('.e-dec')?.addEventListener('click', () => setPer(i, next(-1)));
        li.querySelector('.e-inc')?.addEventListener('click', () => setPer(i, next(1)));
        li.querySelector('.e-amt')?.addEventListener('change', (ev) => { const v = F.parseValue(ev.target.value); if (v == null) draw(); else setPer(i, v); });
      });
    });
    document.getElementById('add-more').addEventListener('click', () => { picker = true; draw(); document.getElementById('picker')?.scrollIntoView(); });
    document.getElementById('pick-close')?.addEventListener('click', () => { picker = false; draw(); });
    main().querySelectorAll('.pick-row .pick-add').forEach((b) => b.addEventListener('click', () => {
      const r = byId.get(b.closest('.pick-row').dataset.id);
      draft.entries.push({ uid: uid(), recipe_id: r.id, servings: r.servings || 1, amounts: {} });
      persist();
    }));
    document.getElementById('gen-list').addEventListener('click', generate);
    document.getElementById('p-prepared').addEventListener('click', async () => {
      const storage = document.getElementById('prep-storage').value;
      const prepDate = document.getElementById('prep-date').value || today;
      await data.save('meal_prep_batches', draft.entries.map((e) => {
        const r = entryRecipe(e).recipe;
        return { recipe_id: e.recipe_id, recipe_name: lx(r, 'name'), servings: e.servings, portions_left: e.servings, prepared_on: prepDate, storage,
          use_by: useByDate(prepDate, storage, r), ...batchNutrition(r), notes: '' };
      }));
      toast(t('preparedSaved'));
    });
  }

  async function generate() {
    const entries = draft.entries.map((e) => ({ recipe: byId.get(e.recipe_id), servings: num(e.servings), amounts: e.amounts }));
    const gen = S.generateItems(entries, db);
    const plan = draft.entries.map(({ recipe_id, servings, amounts }) => ({ recipe_id, servings, amounts }));
    const prev = draft.list_id ? await data.get('shopping_lists', draft.list_id) : null;
    const create = async () => {
      const list = await data.save('shopping_lists', { title: mp().prepListTitle(day(today)), source: 'recipes', plan, archived: false });
      await data.save('shopping_list_items', gen.map((g) => ({ ...g, list_id: list.id })));
      draft.list_id = list.id;
      await saveDraft(draft);
      await setActive(list.id);
      location.hash = `#shopping?list=${list.id}`;
    };
    if (!prev || prev.archived) return create();
    const box = document.getElementById('regen');
    box.innerHTML = `<div class="regen-box"><b>${esc(mp().regenTitle)}</b>
      <button class="btn primary block" id="regen-update">${esc(mp().regenUpdate(prev.title))}</button><p class="small muted">${esc(mp().regenUpdateNote)}</p>
      <button class="btn secondary block" id="regen-new">${esc(mp().regenNew)}</button>
      <button class="btn small secondary" id="regen-cancel">${esc(mp().cancel)}</button></div>`;
    document.getElementById('regen-cancel').addEventListener('click', () => { box.innerHTML = ''; });
    document.getElementById('regen-new').addEventListener('click', create);
    document.getElementById('regen-update').addEventListener('click', async () => {
      const existing = (await data.list('shopping_list_items', { athlete_id: data.userId() })).filter((x) => x.list_id === prev.id);
      const res = S.reconcile(existing, gen);
      await data.save('shopping_list_items', res.keep.map((x) => ({ ...x, list_id: prev.id })));
      for (const id of res.remove) await data.remove('shopping_list_items', id);
      await data.save('shopping_lists', { ...prev, plan });
      await setActive(prev.id);
      toast(mp().regenDone(res.added, res.updated, res.kept));
      location.hash = `#shopping?list=${prev.id}`;
    });
  }

  draw();
}

// ---------- Shopping Lists ----------

export async function renderLists(params) {
  const m = mp();
  const { lists, items } = await loadLists();
  const active = activeOf(lists);
  const mode = params.get('new');
  const row = (l, isActive) => {
    const its = items.filter((x) => x.list_id === l.id);
    const p = S.progress(its);
    return `<section class="card list-card ${isActive ? 'active' : ''}" data-id="${l.id}">
      ${isActive ? `<p class="eyebrow">${esc(m.active)}</p>` : ''}
      <div class="section-head"><a class="grow" href="#shopping?list=${l.id}"><b class="l-title">${esc(l.title)}</b>
        <small class="muted d-block">${esc(m.created(day(l.created_at)))}</small></a>
        <details class="overflow"><summary class="icon-btn" aria-label="${esc(m.more)}">⋯</summary>
          <div class="menu"><button class="l-rename">${esc(m.rename)}</button><button class="l-dup">${esc(m.duplicate)}</button><button class="l-del">${esc(m.del)}</button></div></details></div>
      <div class="bar"><i style="width:${p.total ? Math.round((p.done / p.total) * 100) : 0}%"></i></div>
      <small>${esc(m.progress(p.done, p.total))}</small>
      <div class="row-actions"><a class="btn small primary" href="#shopping?list=${l.id}">${esc(m.open)}</a>
        <button class="btn small secondary l-copy">${icon('book')} ${esc(m.copy)}</button></div>
    </section>`;
  };
  main().innerHTML = `
    ${subNav('lists')}
    <div class="rc-top"><a class="icon-btn rc-back" href="#meal-prep" aria-label="${esc(m.title)}">${icon(document.dir === 'rtl' ? 'chevronR' : 'chevronL')}</a></div>
    <header class="page-head"><h1 dir="ltr" class="rc-title">${esc(m.lists)}</h1></header>
    <section class="card" id="create">
      <button class="btn primary block" id="create-btn">${icon('plus')} ${esc(m.create)}</button>
      ${mode ? `<div class="choices">
        <a class="choice" href="#prep-plan" data-new="recipes"><b>${esc(m.fromRecipes)}</b></a>
        <button class="choice" data-new="blank"><b>${esc(m.blank)}</b></button>
        <button class="choice" data-new="dup" ${lists.length ? '' : 'disabled'}><b>${esc(m.duplicate)}</b></button></div>
        ${mode === 'dup' ? `<div class="stack" id="dup-pick"><p class="small">${esc(m.chooseDup)}</p>${lists.map((l) => `<button class="btn secondary block dup-one" data-id="${l.id}">${esc(l.title)}</button>`).join('')}</div>` : ''}` : ''}
    </section>
    ${active ? row(active, true) : `<p class="muted">${esc(m.noLists)}</p>`}
    ${lists.filter((l) => l !== active).length ? `<h2 class="sub">${esc(m.saved)}</h2>${lists.filter((l) => l !== active).map((l) => row(l, false)).join('')}` : ''}`;

  document.getElementById('create-btn').addEventListener('click', () => { location.hash = '#lists?new=1'; });
  main().querySelector('[data-new=blank]')?.addEventListener('click', async () => {
    const l = await data.save('shopping_lists', { title: m.blankTitle(day(isoDate())), source: 'blank', plan: null, archived: false });
    await setActive(l.id);
    location.hash = `#shopping?list=${l.id}`;
  });
  main().querySelector('[data-new=dup]')?.addEventListener('click', () => { location.hash = '#lists?new=dup'; });
  const duplicate = async (src) => {
    const l = await data.save('shopping_lists', { title: m.copyOf(src.title), source: 'duplicate', plan: src.plan || null, archived: false });
    await data.save('shopping_list_items', S.duplicateItems(items.filter((x) => x.list_id === src.id), l.id));
    await setActive(l.id);
    location.hash = `#shopping?list=${l.id}`;
  };
  main().querySelectorAll('.dup-one').forEach((b) => b.addEventListener('click', () => duplicate(lists.find((l) => l.id === b.dataset.id))));
  main().querySelectorAll('.list-card').forEach((el) => {
    const l = lists.find((x) => x.id === el.dataset.id);
    el.querySelector('.l-copy').addEventListener('click', () => copyList(l, items.filter((x) => x.list_id === l.id)));
    el.querySelector('.l-dup').addEventListener('click', () => duplicate(l));
    el.querySelector('.l-rename').addEventListener('click', async () => {
      const name = prompt(m.titleLabel, l.title);
      if (!name || !name.trim()) return;
      await data.save('shopping_lists', { ...l, title: name.trim() });
      ctx.rerender();
    });
    el.querySelector('.l-del').addEventListener('click', async () => {
      if (!confirm(m.confirmDel(l.title))) return;
      for (const it of items.filter((x) => x.list_id === l.id)) await data.remove('shopping_list_items', it.id);
      await data.remove('shopping_lists', l.id);
      ctx.rerender();
    });
  });
}

const deptName = (d) => mp().depts[d] || d;
const nameOf = (it) => lx(it, 'name');

async function copyList(list, items) {
  const text = S.listText(list.title, items, deptName, nameOf, unitOf);
  try {
    await navigator.clipboard.writeText(text);
    toast(mp().copied);
  } catch {
    toast(mp().copyFail);
  }
  return text;
}

// ---------- one list ----------

export async function renderShopping(params) {
  const m = mp();
  const { lists, items: all } = await loadLists();
  const list = lists.find((l) => l.id === params.get('list')) || activeOf(lists);
  if (!list) return void (location.hash = '#lists');
  if (ctx.profile?.settings?.activeList !== list.id) setActive(list.id);
  let items = all.filter((x) => x.list_id === list.id);
  let editing = null;
  let status = '';

  const draw = () => {
    const p = S.progress(items);
    main().innerHTML = `
      ${subNav('shopping')}
      <div class="rc-top"><a class="icon-btn rc-back" href="#lists" aria-label="${esc(m.back)}">${icon(document.dir === 'rtl' ? 'chevronR' : 'chevronL')}</a>
        <span class="small muted" id="save-status" aria-live="polite">${esc(status)}</span></div>
      <header class="page-head"><h1 id="list-title">${esc(list.title)}</h1>
        <small class="muted">${esc(m.created(day(list.created_at)))}</small></header>
      <section class="card" id="list-progress">
        <div class="bar"><i style="width:${p.total ? Math.round((p.done / p.total) * 100) : 0}%"></i></div>
        <small>${esc(m.progress(p.done, p.total))}</small>
        <div class="row-actions"><button class="btn small secondary" id="copy-list">${icon('book')} ${esc(m.copy)}</button>
          ${navigator.share ? `<button class="btn small secondary" id="share-list">${icon('upload')} ${esc(m.share)}</button>` : ''}
          <button class="btn small secondary" id="rename-list">${icon('edit')} ${esc(m.rename)}</button></div>
      </section>
      <form class="card inline-form" id="shop-add">
        <input name="name" placeholder="${esc(m.itemName)}" required>
        <input name="amount" class="short" inputmode="decimal" placeholder="${esc(m.amount)}">
        <input name="unit" class="short" placeholder="${esc(m.unit)}">
        <button class="btn primary" type="submit" aria-label="${esc(m.addItem)}">${icon('plus')}</button>
      </form>
      ${S.DEPARTMENTS.map(([d]) => {
        const its = items.filter((x) => S.departmentOf(x.aisle) === d).sort((a, b) => Number(a.checked) - Number(b.checked) || nameOf(a).localeCompare(nameOf(b)));
        if (!its.length) return '';
        return `<section class="card shop-group" data-dept="${d}"><h2>${esc(deptName(d))}</h2>${its.map((it) => `
          <div class="shop-item ${it.checked ? 'done' : ''}" data-id="${it.id}">
            <input type="checkbox" class="s-check" ${it.checked ? 'checked' : ''} aria-label="${esc(nameOf(it))}">
            <span class="grow">${esc(nameOf(it))}${it.state && it.state !== 'as_sold' ? ` <span class="state-chip">${esc(t('states')[it.state] || it.state)}</span>` : ''}
              ${it.edited && it.plan_amount != null && it.plan_amount !== it.amount ? `<small class="muted d-block">${esc(m.planSays(`${S.practical(it.plan_amount, it.unit)} ${unitOf(it.unit, it.plan_amount)}`))}</small>` : ''}</span>
            ${editing === it.id ? `<input class="rc-amt s-amt" type="number" inputmode="decimal" min="0" step="any" value="${esc(it.amount ?? '')}" aria-label="${esc(m.editAmount)}"> <span class="small">${esc(unitOf(it.unit, it.amount))}</span>`
              : `<button class="link s-edit" aria-label="${esc(m.editAmount)}"><b>${amountHtml(it.amount, it.unit) || '–'}</b></button>`}
            <button type="button" class="icon-btn s-del" aria-label="${esc(m.remove)}">${icon('x')}</button>
          </div>`).join('')}</section>`;
      }).join('')}`;
    wire();
  };

  const persist = async (fn) => {
    status = m.saving; document.getElementById('save-status').textContent = status;
    try {
      await fn();
      await touch(list);
      status = m.savedOk;
    } catch {
      status = m.saveFail;
    }
    draw();
  };

  function wire() {
    document.getElementById('copy-list').addEventListener('click', () => copyList(list, items));
    document.getElementById('share-list')?.addEventListener('click', () =>
      navigator.share({ title: list.title, text: S.listText(list.title, items, deptName, nameOf, unitOf) }).catch(() => {}));
    document.getElementById('rename-list').addEventListener('click', () => {
      const name = prompt(m.titleLabel, list.title);
      if (!name || !name.trim()) return;
      list.title = name.trim();
      persist(() => data.save('shopping_lists', { ...list }));
    });
    document.getElementById('shop-add').addEventListener('submit', (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const row = { list_id: list.id, ingredient_key: '', name: String(f.get('name')).trim(), name_he: '', amount: F.parseValue(f.get('amount')),
        unit: String(f.get('unit') || '').trim(), state: '', aisle: 'other', checked: false, manual: true, edited: false, gen_key: '', plan_amount: null, sources: [] };
      if (!row.name) return;
      persist(async () => { items.push(await data.save('shopping_list_items', row)); });
    });
    main().querySelectorAll('.shop-item').forEach((el) => {
      const it = items.find((x) => x.id === el.dataset.id);
      el.querySelector('.s-check').addEventListener('change', (e) => {
        it.checked = e.target.checked;
        persist(() => data.save('shopping_list_items', it));
      });
      el.querySelector('.s-edit')?.addEventListener('click', () => { editing = it.id; draw(); el.ownerDocument.querySelector('.s-amt')?.focus(); });
      el.querySelector('.s-amt')?.addEventListener('change', (e) => {
        const v = F.parseValue(e.target.value);
        editing = null;
        if (v == null || v === it.amount) return void draw();
        it.amount = v; it.edited = true;
        persist(() => data.save('shopping_list_items', it));
      });
      el.querySelector('.s-del').addEventListener('click', () => {
        items = items.filter((x) => x !== it);
        persist(() => data.remove('shopping_list_items', it.id));
      });
    });
  }
  draw();
}
