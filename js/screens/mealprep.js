// Meal prep calculator (spec §15) and the consolidated shopping list.
import * as data from '../data.js';
import { ctx } from '../ctx.js';
import { isoDate, addDays } from '../state.js';
import { t, fmtDate } from '../i18n.js';
import { main, esc, icon, toast, num, ltr } from '../ui.js';
import { loadIngredients, lx, tx } from '../content.js';
import { recipeNutrition, mergeShopping, shoppingAdds, useByDate, groupByAisle } from '../nutrition-logic.js';
import { subNav, SLOTS } from './nutrition.js';
import { loadRecipes, logRecipe, addToShopping, nutritionLine, amountText } from './recipes.js';

// ---------- meal prep ----------

export async function renderMealPrep(params) {
  const [recipes, { db }, batches] = await Promise.all([
    loadRecipes(),
    loadIngredients(),
    data.list('meal_prep_batches', { athlete_id: data.userId() }, '-prepared_on'),
  ]);
  const usable = [...recipes].sort((a, b) => Number(!!b.ingredients.length) - Number(!!a.ingredients.length) || lx(a, 'name').localeCompare(lx(b, 'name')));
  const firstId = params.get('r') || usable.find((r) => r.meal_prep)?.id || usable[0]?.id;
  const plan = [{ recipeId: firstId, servings: num(params.get('n')) || 4 }];
  const today = isoDate();
  const open = batches.filter((b) => num(b.portions_left) > 0);
  const done = batches.filter((b) => num(b.portions_left) <= 0).slice(0, 5);

  main().innerHTML = `
    ${subNav('meal-prep')}
    <header class="page-head"><h1>${esc(t('mealPrep'))}</h1><p class="muted">${esc(t('mealPrepIntro'))}</p></header>
    <section class="card" id="prep-plan"></section>
    <section class="card">
      <h2>${esc(t('preparedPortions'))}</h2>
      ${open.map((b) => {
        const soon = b.use_by && b.use_by <= addDays(today, 1);
        return `<div class="batch" data-id="${b.id}">
          <div class="grow"><b>${esc(b.recipe_name)}</b>
            <div class="small muted">${esc(t('preparedOn', fmtDate(b.prepared_on, { day: 'numeric', month: 'short' })))} · ${esc(t(b.storage === 'freezer' ? 'freezer' : 'fridge'))}
              ${b.use_by ? ` · <span class="${soon ? 'use-soon' : ''}">${esc(t('useBy', fmtDate(b.use_by, { day: 'numeric', month: 'short' })))}</span>` : ''}</div>
            <div class="small">${ltr(`${fmtN(b.portions_left)} / ${fmtN(b.servings)}`)} ${esc(t('portionsLeft'))}${b.nutrition_status === 'verified' ? '' : ` · ${esc(t('nutritionPending'))}`}</div></div>
          <div class="batch-actions">
            <select class="b-slot">${SLOTS.map((s) => `<option value="${s}" ${s === 'lunch' ? 'selected' : ''}>${esc(t('slots')[s])}</option>`).join('')}</select>
            <button class="btn small primary b-eat">${esc(t('eatPortion'))}</button>
            <button class="icon-btn b-del" aria-label="${esc(t('delete'))}">${icon('x')}</button>
          </div></div>`;
      }).join('') || `<p class="muted small">${esc(t('noPrepared'))}</p>`}
      ${done.length ? `<details><summary class="small muted">${esc(t('finishedBatches'))}</summary>${done.map((b) =>
        `<p class="small muted">${esc(b.recipe_name)} · ${esc(fmtDate(b.prepared_on, { day: 'numeric', month: 'short' }))}</p>`).join('')}</details>` : ''}
    </section>`;

  const box = document.getElementById('prep-plan');
  const draw = () => {
    const rows = plan.map((p) => ({ ...p, recipe: recipes.find((r) => r.id === p.recipeId) })).filter((p) => p.recipe);
    const totals = mergeShopping([], rows.flatMap((p) => shoppingAdds(p.recipe, p.servings, db)));
    const storage = box.querySelector('#prep-storage')?.value || 'fridge';
    const prepDate = box.querySelector('#prep-date')?.value || today;
    box.innerHTML = `
      <h2>${esc(t('planPrep'))}</h2>
      ${plan.map((p, i) => `<div class="plan-row" data-i="${i}">
        <select class="p-recipe">${usable.map((r) => `<option value="${r.id}" ${r.id === p.recipeId ? 'selected' : ''}>${esc(lx(r, 'name'))}${r.ingredients.length ? '' : ` (${esc(t('ingredientsComingShort'))})`}</option>`).join('')}</select>
        <label class="servings-in"><input class="p-servings" type="number" inputmode="numeric" min="1" max="40" value="${p.servings}"> <span>${esc(t('servingsWord'))}</span></label>
        ${plan.length > 1 ? `<button class="icon-btn p-del" aria-label="${esc(t('delete'))}">${icon('x')}</button>` : ''}
      </div>`).join('')}
      <button class="btn small secondary" id="p-add">${icon('plus')} ${esc(t('addAnotherRecipe'))}</button>
      <div class="grid2">
        <label class="field"><span>${esc(t('storageLabel'))}</span><select id="prep-storage">
          <option value="fridge" ${storage === 'fridge' ? 'selected' : ''}>${esc(t('fridge'))}</option>
          <option value="freezer" ${storage === 'freezer' ? 'selected' : ''}>${esc(t('freezer'))}</option></select></label>
        <label class="field"><span>${esc(t('prepDate'))}</span><input type="date" id="prep-date" value="${prepDate}"></label>
      </div>
      <h3 class="sub">${esc(t('totalIngredients'))}</h3>
      ${totals.length ? `<ul class="ing-list" id="prep-totals">${totals.map((x) => `<li><span class="grow">${esc(lx(x, 'name'))}${x.state ? ` <span class="state-chip">${esc(t('states')[x.state] || x.state)}</span>` : ''}</span>
          <b>${ltr(esc(amountText(x)))}</b></li>`).join('')}</ul>` : `<p class="pending">${esc(t('ingredientsComing'))}</p>`}
      ${rows.map((p) => {
        const n = recipeNutrition(p.recipe, 1);
        const useBy = useByDate(prepDate, storage, p.recipe);
        const freezerNo = storage === 'freezer' && p.recipe.freezer_ok === false;
        return `<p class="small"><b>${esc(lx(p.recipe, 'name'))}:</b> ${esc(t('perPortion'))} ${nutritionLine(n)}
          · ${useBy ? esc(t('useBy', fmtDate(useBy, { day: 'numeric', month: 'short' }))) : esc(t('storageComing'))}
          ${freezerNo ? ` · <span class="use-soon">${esc(t('notForFreezer'))}</span>` : ''}</p>`;
      }).join('')}
      <div class="row-actions">
        <button class="btn secondary" id="p-shop" ${totals.length ? '' : 'disabled'}>${icon('cart')} ${esc(t('addAllToShopping'))}</button>
        <button class="btn primary" id="p-prepared">${icon('check')} ${esc(t('markPrepared'))}</button>
      </div>`;

    box.querySelectorAll('.plan-row').forEach((row) => {
      const i = +row.dataset.i;
      row.querySelector('.p-recipe').addEventListener('change', (e) => { plan[i].recipeId = e.target.value; draw(); });
      row.querySelector('.p-servings').addEventListener('change', (e) => { plan[i].servings = Math.max(1, Math.round(num(e.target.value)) || 1); draw(); });
      row.querySelector('.p-del')?.addEventListener('click', () => { plan.splice(i, 1); draw(); });
    });
    box.querySelector('#prep-storage').addEventListener('change', draw);
    box.querySelector('#prep-date').addEventListener('change', draw);
    box.querySelector('#p-add').addEventListener('click', () => {
      plan.push({ recipeId: usable.find((r) => !plan.some((p) => p.recipeId === r.id))?.id || usable[0]?.id, servings: 4 });
      draw();
    });
    box.querySelector('#p-shop').addEventListener('click', async () => {
      await addToShopping(rows.map((p) => ({ recipe: p.recipe, servings: p.servings })));
      toast(t('addedToShopping'));
    });
    box.querySelector('#p-prepared').addEventListener('click', async () => {
      await data.save('meal_prep_batches', rows.map((p) => ({
        recipe_id: p.recipe.id, recipe_name: lx(p.recipe, 'name'), servings: p.servings, portions_left: p.servings,
        prepared_on: prepDate, storage, use_by: useByDate(prepDate, storage, p.recipe),
        per_serving: p.recipe.per_serving || {}, nutrition_status: recipeNutrition(p.recipe, 1).pending ? 'pending' : 'verified', notes: '',
      })));
      toast(t('preparedSaved'));
      ctx.rerender();
    });
  };
  draw();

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

// ---------- shopping list ----------

export async function renderShopping() {
  const [items, { aisles }] = await Promise.all([data.list('shopping_list_items', { athlete_id: data.userId() }), loadIngredients()]);
  const groups = groupByAisle(items, Object.keys(aisles));
  const bought = items.filter((i) => i.checked).length;

  main().innerHTML = `
    ${subNav('shopping')}
    <header class="page-head"><h1>${esc(t('shoppingList'))}</h1>
      <p class="muted">${esc(items.length ? t('shoppingCount', items.length - bought, bought) : t('shoppingEmpty'))}</p></header>
    <form class="inline-form card" id="shop-add">
      <input name="name" placeholder="${esc(t('addItem'))}" required>
      <input name="amount" placeholder="${esc(t('amount'))}" class="short">
      <button class="btn primary" type="submit">${icon('plus')}</button>
    </form>
    ${groups.map(([aisle, list]) => `<section class="card shop-group">
      <h2>${esc(tx({ en: aisles[aisle]?.[0] || aisle, he: aisles[aisle]?.[1] || aisle }))}</h2>
      ${list.map((it) => `<label class="shop-item ${it.checked ? 'done' : ''}" data-id="${it.id}">
        <input type="checkbox" ${it.checked ? 'checked' : ''}>
        <span class="grow">${esc(lx(it, 'name'))}${it.state && it.state !== 'as_sold' ? ` <span class="state-chip">${esc(t('states')[it.state] || it.state)}</span>` : ''}
          ${(it.sources || []).length ? `<small class="muted">${esc([...new Set(it.sources.map((s) => s.name))].join(', '))}</small>` : ''}</span>
        <b>${ltr(esc(amountText(it)))}</b>
        <button type="button" class="icon-btn s-del" aria-label="${esc(t('delete'))}">${icon('x')}</button>
      </label>`).join('')}
    </section>`).join('')}
    ${items.length ? `<div class="row-actions">
      <button class="btn secondary" id="clear-bought" ${bought ? '' : 'disabled'}>${esc(t('clearPurchased'))}</button>
      <button class="btn secondary" id="clear-all">${esc(t('clearAll'))}</button></div>` : `<p class="muted small">${esc(t('shoppingHint'))}</p>`}`;

  document.getElementById('shop-add').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const m = /^(\d+(?:[.,]\d+)?)\s*(.*)$/.exec(String(f.get('amount') || '').trim());
    await data.save('shopping_list_items', {
      ingredient_key: '', name: f.get('name').trim(), name_he: '', amount: m ? parseFloat(m[1].replace(',', '.')) : null,
      unit: m ? m[2] || '' : '', state: '', aisle: 'other', checked: false, manual: true, sources: [],
    });
    ctx.rerender();
  });
  main().querySelectorAll('.shop-item').forEach((el) => {
    const it = items.find((x) => x.id === el.dataset.id);
    el.querySelector('input').addEventListener('change', async (e) => {
      await data.save('shopping_list_items', { ...it, checked: e.target.checked });
      ctx.rerender();
    });
    el.querySelector('.s-del').addEventListener('click', async (e) => {
      e.preventDefault();
      await data.remove('shopping_list_items', it.id);
      ctx.rerender();
    });
  });
  document.getElementById('clear-bought')?.addEventListener('click', async () => {
    for (const it of items.filter((i) => i.checked)) await data.remove('shopping_list_items', it.id);
    ctx.rerender();
  });
  document.getElementById('clear-all')?.addEventListener('click', async () => {
    if (!confirm(t('confirmClearList'))) return;
    for (const it of items) await data.remove('shopping_list_items', it.id);
    ctx.rerender();
  });
}

