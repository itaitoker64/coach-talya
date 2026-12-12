// Recipe library: list, recipe card (scaling, nutrition, log, shopping, meal prep) and editor.
import * as data from '../data.js';
import { ctx } from '../ctx.js';
import { isoDate, settings } from '../state.js';
import { t } from '../i18n.js';
import { main, esc, icon, toast, num, numOrNull, statusChip, ltr } from '../ui.js';
import { canEditProgram } from '../ctx.js';
import * as F from '../food-log.js';
import { syncRecipes, loadIngredients, lx } from '../content.js';
import { recipeNutrition, shoppingAdds, mergeShopping, customizeRecipe, roundAmount } from '../nutrition-logic.js';
import { isHouseholdUnit, householdText, fraction, unitName, stepAmount } from '../household.js';
import { subNav, SLOTS } from './nutrition.js';

export const CATEGORIES = ['breakfast', 'lunch', 'dinner', 'snack', 'performance_fuel'];
export const STATES = ['raw', 'cooked', 'dry', 'as_sold'];

/** "650 kcal · P 55 · C 70 · F 15" or the pending label. */
export function nutritionLine(n) {
  if (!n.values) return esc(t('nutritionPending'));
  const v = n.values;
  return esc(`${Math.round(v.calories)} ${t('kcal')} · ${t('proteinShort')} ${Math.round(v.protein)} · ${t('carbsShort')} ${Math.round(v.carbs)} · ${t('fatShort')} ${Math.round(v.fat)}`);
}

export const amountText = (ing) => (ing.amount == null ? '' : `${ing.amount} ${ing.unit || ''}`.trim());

export async function loadRecipes() {
  await syncRecipes();
  return (await data.list('recipes', { athlete_id: data.userId() }, 'name')).filter((r) => !r.archived);
}

/** Logs `servings` of a recipe (optionally from a prepared batch) as a meal. */
export async function logRecipe(recipe, servings, slot, date = isoDate(), batch = null) {
  const per = batch ? { nutrition_status: batch.nutrition_status, per_serving: batch.per_serving } : recipe;
  const n = recipeNutrition(per, servings);
  const estimated = !!n.estimated;
  const name = lx(recipe, 'name') || batch?.recipe_name || t('slots')[slot];
  // An estimated recipe is stored as one item marked 'recipe_estimate', so the day shows "Estimate" next to it.
  const items = estimated && n.values
    ? [F.makeItem({ name, basis: 'serving', amount: servings, per: Object.fromEntries(['calories', 'protein', 'carbs', 'fat'].map((k) => [k, Math.round((n.values[k] / servings) * 10) / 10])), provenance: 'recipe_estimate' })]
    : [];
  await data.save('meal_logs', {
    date, slot, name, source: 'recipe',
    items, calories: n.values?.calories || 0, protein: n.values?.protein || 0, carbs: n.values?.carbs || 0, fat: n.values?.fat || 0,
    fiber: n.values?.fiber ?? null, photo_path: null, ai_estimate: false,
    recipe_id: recipe?.id || null, batch_id: batch?.id || null, servings, nutrition_pending: n.pending,
  });
  if (batch) await data.save('meal_prep_batches', { ...batch, portions_left: Math.max(0, num(batch.portions_left) - servings) });
}

/** Adds recipes × servings to the shopping list, merged with what is already on it. */
export async function addToShopping(entries) {
  const { db } = await loadIngredients();
  const { list, items: existing } = await (await import('./mealprep.js')).listForAdding(); // Stage 09: the active list only
  const adds = entries.flatMap(({ recipe, servings }) => shoppingAdds(recipe, servings, db));
  const rows = mergeShopping(existing, adds).map((x) => ({ ...x, list_id: list.id }));
  await data.save('shopping_list_items', rows);
  return adds.length;
}

// ---------- list (Stage 08: Recipe Library) ----------

/** Library filters → recipe categories. Performance fuel sits under Snacks; "All" shows everything. */
export const FILTERS = { all: null, breakfast: ['breakfast'], main: ['lunch', 'dinner'], snacks: ['snack', 'performance_fuel'] };
/** Supplied local photos (data/images/) are shown; anything else keeps the neutral placeholder (Stage 08: unverified). */
/** Preparation, storage and transport tips: the `storage` text, one tip per line. */
const tipLines = (r) => String(lx(r, 'storage') || '').split('\n').map((x) => x.trim()).filter(Boolean);

export const hasPhoto = (r) => /^\/data\/images\/[\w/.-]+\.(webp|jpe?g|png)$/.test(r?.image || '');
const placeholder = (r, cls) => (hasPhoto(r)
  ? `<img class="rc-photo ${cls}" src="${esc(r.image)}" alt="${esc(lx(r, 'name'))}" loading="lazy" decoding="async">`
  : `<div class="rc-ph ${cls}" role="img" aria-label="${esc(t('rc').placeholder)}">${icon('nutrition')}</div>`);
const estChip = () => `<span class="state-chip est-chip">${esc(t('rc').estimated)}</span>`;
const isVersion = (r) => !!r.variant_of;

export async function renderRecipes(params) {
  const rc = t('rc');
  const recipes = await loadRecipes();
  const filter = FILTERS[params.get('f')] !== undefined ? params.get('f') : 'all';
  const q = (params.get('q') || '').trim().toLowerCase();
  const shown = recipes
    .filter((r) => !FILTERS[filter] || FILTERS[filter].includes(r.category))
    .filter((r) => !q || `${r.name} ${r.name_he}`.toLowerCase().includes(q))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || lx(a, 'name').localeCompare(lx(b, 'name')));

  main().innerHTML = `
    ${subNav('recipes')}
    <header class="page-head"><h1 dir="ltr" class="rc-title">${esc(rc.library)}</h1></header>
    <input class="search" id="r-search" type="search" placeholder="${esc(rc.search)}" value="${esc(params.get('q') || '')}">
    <div class="chips scroll-x rc-filters">${Object.keys(FILTERS).map((f) => `<a class="chip ${f === filter ? 'on' : ''}" data-f="${f}" href="#recipes?f=${f}${q ? `&q=${encodeURIComponent(q)}` : ''}">${esc(rc.filters[f])}</a>`).join('')}</div>
    <div class="rc-grid">${shown.map((r) => {
      const n = recipeNutrition(r, 1);
      return `<div class="rc-card recipe-row" data-id="${r.id}">
        <a class="rc-link" href="#recipe?id=${r.id}">
          ${placeholder(r, 'thumb')}
          <b class="rc-name">${esc(lx(r, 'name'))}</b>
          ${isVersion(r) ? `<span class="state-chip">${esc(rc.myVersion)}</span>` : ''}
          <span class="rc-meta small">${r.prep_min != null ? `${icon('clock')} ${ltr(r.prep_min)} ${esc(rc.min('').trim())}` : `${icon('clock')} –`}</span>
          <span class="rc-meta small rc-macros">${n.values
            ? `<span>${ltr(Math.round(n.values.calories))} ${esc(rc.kcal)} · ${ltr(Math.round(n.values.protein))} ${esc(t('rc').g)} ${esc(rc.protein)}</span>`
            : `<span class="status-chip pending">${esc(rc.pending)}</span>`}</span>
        </a>
        <button class="icon-btn bm fav ${r.favorite ? 'on' : ''}" aria-label="${esc(rc.bookmark)}" aria-pressed="${r.favorite}">${icon('bookmark')}</button>
      </div>`;
    }).join('') || `<p class="muted">${esc(rc.none)}</p>`}</div>`;

  const search = document.getElementById('r-search');
  search.addEventListener('change', () => {
    location.hash = `#recipes?f=${filter}&q=${encodeURIComponent(search.value.trim())}`;
  });
  main().querySelectorAll('.rc-card .bm').forEach((b) =>
    b.addEventListener('click', async () => {
      const r = recipes.find((x) => x.id === b.closest('.rc-card').dataset.id);
      await data.save('recipes', { ...r, favorite: !r.favorite });
      ctx.rerender();
    }),
  );
}

// ---------- recipe detail ----------

/** Nutrition Facts card body: total for the chosen servings and per serving. */
function factsCard(n, per, servings, note) {
  const rc = t('rc');
  const cell = (k, label, unit) => `<div class="rc-fact"><small>${esc(label)}</small><b>${n.values ? ltr(Math.round(n.values[k])) : '–'}${unit && n.values ? ` <small>${esc(unit)}</small>` : ''}</b>
    <small class="rc-per">${per.values ? `${ltr(Math.round(per.values[k]))} ${esc(unit || rc.kcal)} ${esc(rc.perServing)}` : ''}</small></div>`;
  return `<section class="card rc-facts" id="rc-facts">
    ${n.estimated ? `<h2>${esc(rc.estimated)}</h2>` : `<h2 dir="ltr">${esc(rc.facts)}</h2>`}
    <p class="small rc-total">${esc(rc.totalFor(servings))}</p>
    <div class="rc-fact-grid">${cell('calories', rc.calories, '')}${cell('protein', rc.proteinL, t('rc').g)}${cell('carbs', rc.carbs, t('rc').g)}${cell('fat', rc.fats, t('rc').g)}</div>
    ${note ? `<p class="small rc-facts-note">${esc(note)}</p>` : ''}
  </section>`;
}

const unitLabel = (unit) => ({ g: t('rc').g, ml: t('rc').ml })[unit] || unit || '';
/** Household units (cups, spoons, pieces…) as natural fractions with the unit named in the athlete's language. */
const fmtAmount = (amount, unit) => (amount == null ? '' : isHouseholdUnit(unit) ? householdText(amount, unit, settings.lang)
  : `${roundAmount(amount, unit)}${unit ? ' ' + unitLabel(unit) : ''}`);
/** Number kept left-to-right, unit outside it so a Hebrew unit is not reversed. */
const amountHtml = (amount, unit) => (amount == null ? '' : isHouseholdUnit(unit)
  ? `${ltr(fraction(amount))} ${esc(unitName(unit, amount, settings.lang))}`
  : `${ltr(roundAmount(amount, unit))}${unit ? ' ' + esc(unitLabel(unit)) : ''}`);

export async function renderRecipe(params) {
  const rc = t('rc');
  const [orig, { db }] = await Promise.all([data.get('recipes', params.get('id')), loadIngredients()]);
  if (!orig) return void (location.hash = '#recipes');
  let r = orig;
  let servings = num(params.get('n')) || orig.servings || 1;
  let editing = false;
  let amounts = {}; // ingredient index → amount for orig.servings (the recipe's own servings)
  const ticked = new Set(); // ingredient checklist, this visit only
  const stateLabel = (s) => (s ? t('states')[s] || s : '');
  const scaleTo = (amt) => (amt == null ? null : (amt * servings) / (orig.servings || 1));
  const stepFor = (unit) => (unit === 'g' || unit === 'ml' ? 10 : 0.5);

  const draw = () => {
    const custom = customizeRecipe(orig, amounts, db);
    const cur = custom.recipe;
    const n = recipeNutrition(cur, servings);
    const per = recipeNutrition(cur, 1);
    const note = custom.changed ? (custom.pending && !recipeNutrition(orig, 1).pending ? rc.factsChanged : n.pending ? rc.factsPending : n.estimated ? `${rc.customizedNote}. ${rc.factsEstimated}` : rc.customizedNote)
      : (n.pending ? rc.factsPending : n.estimated ? rc.factsEstimated : '');
    const steps = lx(orig, 'steps');
    const ings = cur.ingredients || [];
    const desc = orig.description_he || orig.description;
    main().innerHTML = `
      ${subNav('recipes')}
      <div class="rc-top">
        <a class="icon-btn rc-back" href="#recipes" aria-label="${esc(rc.back)}">${icon(document.dir === 'rtl' ? 'chevronR' : 'chevronL')}</a>
        <button class="icon-btn bm ${orig.favorite ? 'on' : ''}" id="fav" aria-label="${esc(rc.bookmark)}" aria-pressed="${orig.favorite}">${icon('bookmark')}</button>
      </div>
      ${placeholder(orig, 'hero')}
      ${hasPhoto(orig) ? `<p class="small muted rc-photo-note">${esc(rc.photoNote)}</p>` : ''}
      <header class="page-head rc-head">
        <h1>${esc(lx(orig, 'name'))} ${statusChip(orig.status)}</h1>
        <p class="small muted rc-sub">${icon('clock')} ${orig.prep_min != null ? `${ltr(orig.prep_min)} ${esc(rc.min('').trim())}` : '–'}${orig.difficulty ? ` · ${esc(rc.difficulty)}: ${esc(orig.difficulty)}` : ''}${isVersion(orig) ? ` · <span class="state-chip">${esc(rc.myVersion)}</span>` : ''}</p>
        ${desc ? `<p class="rc-desc" dir="${orig.description_he ? 'rtl' : 'auto'}">${esc(desc)}</p>` : ''}
      </header>
      <section class="card rc-serv">
        <span>${esc(rc.servings)}</span>
        <div class="stepper"><button class="icon-btn" id="sv-minus" aria-label="−">${icon('minus')}</button>
          <b id="sv-n">${ltr(servings)}</b>
          <button class="icon-btn" id="sv-plus" aria-label="+">${icon('plus')}</button></div>
      </section>
      ${factsCard(n, per, servings, note)}
      <section class="card">
        <div class="section-head"><h2>${esc(rc.ingredients)}</h2>
          ${ings.length ? `<button class="btn small ${editing ? 'primary' : 'secondary'}" id="rc-customize">${esc(editing ? rc.done : rc.customize)}</button>` : ''}</div>
        ${editing ? `<p class="small muted">${esc(rc.customHint)}</p>` : ''}
        ${ings.length ? `<ul class="ing-list rc-ings">${ings.map((ing, i) => {
          const shown = scaleTo(ing.amount);
          const was = 'original' in ing ? fmtAmount(scaleTo(ing.original), ing.unit) : '';
          return `<li class="${'original' in ing ? 'adjusted' : ''}" data-i="${i}">
            ${editing ? '' : `<input type="checkbox" class="rc-tick" aria-label="${esc(lx(ing, 'name'))}" ${ticked.has(i) ? 'checked' : ''}>`}
            <span class="grow">${esc(lx(ing, 'name'))}${ing.state && !isHouseholdUnit(ing.unit) ? ` <span class="state-chip">${esc(stateLabel(ing.state))}</span>` : ''}
              ${was ? `<small class="muted rc-was">${esc(rc.was(was))}</small>` : ''}
              ${(ing.substitutes || []).map((sb) => `<small class="muted rc-sub">${esc(t('orSub'))} ${esc(lx(sb, 'name'))}${lx(sb, 'note') ? ` — ${esc(lx(sb, 'note'))}` : ''}</small>`).join('')}</span>
            ${editing && ing.amount != null ? `<span class="rc-adj">
                <button class="icon-btn rc-dec" aria-label="−">${icon('minus')}</button>
                ${isHouseholdUnit(ing.unit)
                  ? `<b class="rc-hh" aria-live="polite">${amountHtml(shown, ing.unit)}</b>`
                  : `<input class="rc-amt" type="number" inputmode="decimal" min="0" step="any" value="${esc(roundAmount(shown, ing.unit))}" aria-label="${esc(lx(ing, 'name'))}">
                <span class="small">${esc(unitLabel(ing.unit))}</span>`}
                <button class="icon-btn rc-inc" aria-label="+">${icon('plus')}</button></span>`
              : `<b>${amountHtml(shown, ing.unit)}</b>`}
          </li>`;
        }).join('')}</ul>
        ${editing ? `<div class="row-actions"><button class="btn secondary" id="rc-reset" ${custom.changed ? '' : 'disabled'}>${icon('undo')} ${esc(rc.reset)}</button></div>` : ''}`
          : `<p class="pending">${esc(rc.ingredientsPending)}</p>`}
      </section>
      <section class="card">
        <h2>${esc(rc.preparation)}</h2>
        ${steps.length ? `<ol class="steps">${steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : `<p class="pending">${esc(rc.stepsPending)}</p>`}
        ${tipLines(orig).length ? `<h3 class="rc-tips-h">${esc(rc.tips)}</h3><ul class="rc-tips">${tipLines(orig).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        ${orig.fridge_days ? `<p class="small">${esc(t('fridgeDays', orig.fridge_days))}</p>` : ''}
        ${lx(orig, 'freezing') ? `<p><b>${esc(t('freezing'))}:</b> ${esc(lx(orig, 'freezing'))}</p>` : ''}
      </section>
      <section class="card actions-card">
        <button class="btn primary block" id="rc-add-meals">${icon('plus')} ${esc(rc.addMeals)}</button>
        <div id="rc-log" hidden></div>
        <button class="btn secondary block" id="to-shop" ${ings.length ? '' : 'disabled'}>${icon('cart')} ${esc(rc.addShopping)}</button>
        ${custom.changed ? `<button class="btn secondary block" id="rc-save-version">${icon('check')} ${esc(rc.saveVersion)}</button>` : ''}
        <div class="row-actions rc-more">
          <a class="btn small secondary" href="#meal-prep?r=${orig.id}&n=${servings}">${icon('box')} ${esc(rc.mealPrep)}</a>
          ${ings.some((i) => i.carb_portion) ? `<a class="btn small secondary" href="#tools?t=adjust&r=${orig.id}">${icon('bolt')} ${esc(rc.fuelAdjust)}</a>` : ''}
          ${canEditProgram() && !isVersion(orig) ? `<a class="btn small secondary" id="rc-edit" href="#recipe-edit?id=${orig.id}">${icon('edit')} ${esc(rc.edit)}</a>` : ''}
        </div>
        ${orig.template_key && orig.edited ? `<p class="small muted">${esc(t('editedNote'))}</p>` : ''}
      </section>`;

    r = cur;
    const $ = (id) => document.getElementById(id);
    $('sv-minus').addEventListener('click', () => { servings = Math.max(1, servings - 1); draw(); });
    $('sv-plus').addEventListener('click', () => { servings += 1; draw(); });
    $('fav').addEventListener('click', async () => {
      Object.assign(orig, await data.save('recipes', { ...orig, favorite: !orig.favorite }));
      draw();
    });
    $('rc-customize')?.addEventListener('click', () => { editing = !editing; draw(); });
    $('rc-reset')?.addEventListener('click', () => { amounts = {}; draw(); });
    main().querySelectorAll('.rc-tick').forEach((c) => c.addEventListener('change', () => {
      const i = +c.closest('li').dataset.i;
      if (c.checked) ticked.add(i); else ticked.delete(i);
    }));
    const setShown = (i, shownAmt) => {
      const ing = orig.ingredients[i];
      const v = Math.max(0, shownAmt) * (orig.servings || 1) / servings;
      if (Math.abs(v - ing.amount) < 1e-9) delete amounts[i]; else amounts[i] = v;
      draw();
    };
    main().querySelectorAll('.rc-ings li').forEach((li) => {
      const i = +li.dataset.i;
      const ing = cur.ingredients[i];
      const next = (dir) => (isHouseholdUnit(ing.unit) ? stepAmount(scaleTo(ing.amount), ing.unit, ing.ingredient, dir) : scaleTo(ing.amount) + dir * stepFor(ing.unit));
      li.querySelector('.rc-dec')?.addEventListener('click', () => setShown(i, next(-1)));
      li.querySelector('.rc-inc')?.addEventListener('click', () => setShown(i, next(1)));
      li.querySelector('.rc-amt')?.addEventListener('change', (e) => {
        const v = F.parseValue(e.target.value);
        if (v == null) return void draw();
        setShown(i, v);
      });
    });
    $('to-shop').addEventListener('click', async () => {
      await addToShopping([{ recipe: cur, servings }]);
      toast(rc.addedShopping);
    });
    $('rc-add-meals').addEventListener('click', () => openLog(cur));
    $('rc-save-version')?.addEventListener('click', async () => {
      const copy = {
        ...cur, id: data.newId(), template_key: '', content_version: '', edited: true, variant_of: orig.id, favorite: false, archived: false,
        status: 'provisional', name: (orig.name || '') + ' (my version)', name_he: orig.name_he ? orig.name_he + ' (הגרסה שלי)' : '',
        ingredients: cur.ingredients.map(({ original, ...ing }) => ing),
      };
      delete copy.created_at; delete copy.updated_at;
      const saved = await data.save('recipes', copy);
      toast(rc.versionSaved);
      location.hash = `#recipe?id=${saved.id}`;
    });
  };

  /** Asks amount, meal and date before anything is logged. */
  function openLog(recipe) {
    const box = document.getElementById('rc-log');
    const today = isoDate();
    box.hidden = false;
    box.innerHTML = `<form id="rc-log-form" class="stack rc-log">
      <h3>${esc(rc.logTitle)}</h3>
      <label class="field"><span>${esc(rc.logAmount)}</span><input id="rl-amount" type="number" inputmode="decimal" min="0" step="0.25" value="1"></label>
      <label class="field"><span>${esc(rc.logMeal)}</span><select id="rl-meal">${SLOTS.map((x) => `<option value="${x}" ${x === slotFor(recipe.category) ? 'selected' : ''}>${esc(t('nt').rows[x])}</option>`).join('')}</select></label>
      <label class="field"><span>${esc(rc.logDate)}</span><input id="rl-date" type="date" value="${today}" max="${today}"></label>
      <p class="small muted" id="rl-sum"></p>
      <div class="row-actions"><button type="button" class="btn secondary" id="rl-cancel">${esc(rc.cancel)}</button>
        <button class="btn primary" id="rl-confirm">${esc(rc.logConfirm)}</button></div>
    </form>`;
    const sum = () => {
      const a = F.parseValue(document.getElementById('rl-amount').value);
      const n = a ? recipeNutrition(recipe, a) : null;
      document.getElementById('rl-sum').innerHTML = n?.values ? `${ltr(Math.round(n.values.calories))} ${esc(rc.kcal)} · ${ltr(Math.round(n.values.protein))} ${esc(t('rc').g)} ${esc(rc.protein)}${n.estimated ? ` ${estChip()}` : ''}` : n ? esc(rc.pending) : '';
    };
    sum();
    document.getElementById('rl-amount').addEventListener('input', sum);
    document.getElementById('rl-cancel').addEventListener('click', () => { box.hidden = true; box.innerHTML = ''; });
    document.getElementById('rc-log-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const a = F.parseValue(document.getElementById('rl-amount').value);
      const date = document.getElementById('rl-date').value || today;
      if (!a) return void toast(rc.badAmount);
      await logRecipe(recipe, a, document.getElementById('rl-meal').value, date);
      box.hidden = true; box.innerHTML = '';
      toast(rc.logged);
    });
  }
  draw();
}

const slotFor = (cat) => ({ breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner' })[cat] || 'snack';

// ---------- editor ----------

export async function renderRecipeEdit(params) {
  const id = params.get('id');
  // Stage 08: no recipe-from-scratch in the pilot, and only whoever edits the program edits a recipe.
  if (id === 'new' || !canEditProgram()) return void (location.hash = id && id !== 'new' ? `#recipe?id=${id}` : '#recipes');
  const { db } = await loadIngredients();
  const r = id === 'new'
    ? { id: data.newId(), template_key: '', content_version: '', edited: true, category: 'lunch', name: '', name_he: '', description: '', description_he: '',
        status: 'provisional', nutrition_status: 'pending', image: '', servings: 1, prep_min: null, cook_min: null, meal_prep: null, fridge_days: null,
        freezer_ok: null, freezer_months: null, storage: '', storage_he: '', freezing: '', freezing_he: '', ingredients: [], steps: [], steps_he: [],
        per_serving: {}, tags: [], notes: '', favorite: false, archived: false }
    : await data.get('recipes', id);
  if (!r) return void (location.hash = '#recipes');
  const ps = r.per_serving || {};
  const tri = (name, v) => `<select name="${name}"><option value="" ${v == null ? 'selected' : ''}>–</option>
    <option value="1" ${v === true ? 'selected' : ''}>${esc(t('yes'))}</option><option value="0" ${v === false ? 'selected' : ''}>${esc(t('no'))}</option></select>`;
  const ingRow = (ing = {}) => `<div class="ing-edit">
      <input class="ie-name" placeholder="${esc(t('ingredient'))}" value="${esc(ing.name || '')}" list="ing-keys">
      <input class="ie-amount" type="number" inputmode="decimal" min="0" placeholder="${esc(t('amount'))}" value="${esc(ing.amount ?? '')}">
      <input class="ie-unit" placeholder="g" value="${esc(ing.unit || 'g')}">
      <select class="ie-state">${STATES.map((s) => `<option value="${s}" ${s === (ing.state || 'raw') ? 'selected' : ''}>${esc(t('states')[s])}</option>`).join('')}</select>
      <label class="check-row small"><input type="checkbox" class="ie-carb" ${ing.carb_portion ? 'checked' : ''}> ${esc(t('carbPortion'))}</label>
      <input class="ie-subs" placeholder="${esc(t('substitutesHint'))}" value="${esc((ing.substitutes || []).map((s) => `${s.name}${s.amount != null ? ` ${s.amount}${s.unit || ''}` : ''}`).join('; '))}">
      <button type="button" class="icon-btn ie-del" aria-label="${esc(t('delete'))}">${icon('x')}</button>
    </div>`;

  main().innerHTML = `
    ${subNav('recipes')}
    <header class="page-head"><a class="back" href="${id === 'new' ? '#recipes' : `#recipe?id=${r.id}`}">${icon(document.dir === 'rtl' ? 'chevronR' : 'chevronL')} ${esc(t('recipes'))}</a>
      <h1>${esc(id === 'new' ? t('newRecipe') : t('editRecipe'))}</h1>
      ${r.template_key ? `<p class="small muted">${esc(t('editCoachRecipeNote'))}</p>` : ''}</header>
    <form id="recipe-form" class="card stack">
      <div class="grid2">
        <label class="field"><span>${esc(t('nameEn'))}</span><input name="name" required value="${esc(r.name)}"></label>
        <label class="field"><span>${esc(t('nameHe'))}</span><input name="name_he" dir="rtl" value="${esc(r.name_he)}"></label>
      </div>
      <label class="field"><span>${esc(t('categoryLabel'))}</span><select name="category">${CATEGORIES.map((c) => `<option value="${c}" ${c === r.category ? 'selected' : ''}>${esc(t('categories')[c])}</option>`).join('')}</select></label>
      <label class="field"><span>${esc(t('descriptionLabel'))}</span><input name="description" value="${esc(r.description)}"></label>
      <div class="grid3">
        <label class="field"><span>${esc(t('servingsLabel'))}</span><input name="servings" type="number" min="1" step="1" required value="${esc(r.servings)}"></label>
        <label class="field"><span>${esc(t('activePrepMin'))}</span><input name="prep_min" type="number" min="0" value="${esc(r.prep_min ?? '')}"></label>
        <label class="field"><span>${esc(t('totalCookMin'))}</span><input name="cook_min" type="number" min="0" value="${esc(r.cook_min ?? '')}"></label>
      </div>
      <h2>${esc(t('ingredients'))}</h2>
      <p class="small muted">${esc(t('ingredientsForAll'))}</p>
      <datalist id="ing-keys">${[...db.values()].map((i) => `<option value="${esc(i.name)}">`).join('')}</datalist>
      <div id="ing-rows">${r.ingredients.map(ingRow).join('')}</div>
      <button type="button" class="btn small secondary" id="add-ing">${icon('plus')} ${esc(t('addIngredient'))}</button>
      <h2>${esc(t('preparation'))}</h2>
      <label class="field"><span>${esc(t('stepsEn'))}</span><textarea dir="auto" name="steps" rows="5">${esc(r.steps.join('\n'))}</textarea></label>
      <label class="field"><span>${esc(t('stepsHe'))}</span><textarea name="steps_he" rows="5" dir="rtl">${esc((r.steps_he || []).join('\n'))}</textarea></label>
      <h2>${esc(t('storageAndPrep'))}</h2>
      <div class="grid3">
        <label class="field"><span>${esc(t('mealPrep'))}</span>${tri('meal_prep', r.meal_prep)}</label>
        <label class="field"><span>${esc(t('fridgeDaysLabel'))}</span><input name="fridge_days" type="number" min="0" value="${esc(r.fridge_days ?? '')}"></label>
        <label class="field"><span>${esc(t('freezer'))}</span>${tri('freezer_ok', r.freezer_ok)}</label>
        <label class="field"><span>${esc(t('freezerMonths'))}</span><input name="freezer_months" type="number" min="0" value="${esc(r.freezer_months ?? '')}"></label>
      </div>
      <label class="field"><span>${esc(t('storage'))}</span><textarea dir="auto" name="storage" rows="2">${esc(r.storage)}</textarea></label>
      <label class="field"><span>${esc(t('freezing'))}</span><input name="freezing" value="${esc(r.freezing)}"></label>
      <h2>${esc(t('nutritionPerServing'))}</h2>
      <div class="grid4">${['calories', 'protein', 'carbs', 'fat', 'fiber'].map((k) => `<label class="field"><span>${esc(t('targetLabels')[k] || t('fiber'))}</span>
        <input name="ps_${k}" type="number" inputmode="decimal" min="0" value="${esc(ps[k] ?? '')}"></label>`).join('')}</div>
      <label class="field"><span>${esc(t('nutritionStatusLabel'))}</span><select name="nutrition_status">
        <option value="pending" ${r.nutrition_status !== 'verified' ? 'selected' : ''}>${esc(t('nutritionPending'))}</option>
        <option value="verified" ${r.nutrition_status === 'verified' ? 'selected' : ''}>${esc(t('verifiedByCoach'))}</option></select></label>
      <label class="field"><span>${esc(t('notes'))}</span><textarea dir="auto" name="notes" rows="2">${esc(r.notes)}</textarea></label>
      <button class="btn primary block" type="submit">${esc(t('save'))}</button>
      ${id !== 'new' ? `<button type="button" class="btn danger block" id="archive">${esc(t('removeRecipe'))}</button>` : ''}
    </form>`;

  const rows = document.getElementById('ing-rows');
  document.getElementById('add-ing').addEventListener('click', () => {
    rows.insertAdjacentHTML('beforeend', ingRow());
    rows.lastElementChild.querySelector('input').focus();
  });
  rows.addEventListener('click', (e) => e.target.closest('.ie-del')?.closest('.ing-edit').remove());

  const byName = new Map([...db.values()].flatMap((i) => [[i.name.toLowerCase(), i], [i.name_he, i]]));
  const parseSubs = (s) => s.split(';').map((x) => x.trim()).filter(Boolean).map((x) => {
    const m = /^(.*?)\s+(\d+(?:\.\d+)?)\s*([a-zA-Zא-ת]*)$/.exec(x);
    return m ? { name: m[1], amount: +m[2], unit: m[3] || 'g' } : { name: x, amount: null, unit: '' };
  });

  document.getElementById('recipe-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const tri01 = (k) => (f.get(k) === '' ? null : f.get(k) === '1');
    const ingredients = [...rows.querySelectorAll('.ing-edit')].map((row) => {
      const name = row.querySelector('.ie-name').value.trim();
      const prev = r.ingredients.find((x) => x.name === name);
      const ref = byName.get(name.toLowerCase()) || byName.get(name);
      return {
        ingredient: prev?.ingredient || ref?.key || '', name, name_he: prev?.name_he || ref?.name_he || '',
        amount: numOrNull(row.querySelector('.ie-amount').value), unit: row.querySelector('.ie-unit').value.trim() || 'g',
        state: row.querySelector('.ie-state').value, carb_portion: row.querySelector('.ie-carb').checked,
        substitutes: parseSubs(row.querySelector('.ie-subs').value),
      };
    }).filter((i) => i.name);
    const per = {};
    for (const k of ['calories', 'protein', 'carbs', 'fat', 'fiber']) per[k] = numOrNull(f.get('ps_' + k));
    const complete = ['calories', 'protein', 'carbs', 'fat'].every((k) => per[k] != null);
    const lines = (k) => String(f.get(k) || '').split('\n').map((s) => s.trim()).filter(Boolean);
    const saved = await data.save('recipes', {
      ...r, edited: true,
      name: f.get('name').trim(), name_he: f.get('name_he').trim(), category: f.get('category'), description: f.get('description').trim(),
      servings: Math.max(1, num(f.get('servings'))), prep_min: numOrNull(f.get('prep_min')), cook_min: numOrNull(f.get('cook_min')),
      meal_prep: tri01('meal_prep'), fridge_days: numOrNull(f.get('fridge_days')), freezer_ok: tri01('freezer_ok'), freezer_months: numOrNull(f.get('freezer_months')),
      storage: f.get('storage').trim(), freezing: f.get('freezing').trim(), ingredients, steps: lines('steps'), steps_he: lines('steps_he'),
      per_serving: per, nutrition_status: f.get('nutrition_status') === 'verified' && complete ? 'verified' : 'pending', notes: f.get('notes').trim(),
    });
    toast(f.get('nutrition_status') === 'verified' && !complete ? t('verifiedNeedsValues') : t('saved'));
    location.hash = `#recipe?id=${saved.id}`;
  });
  document.getElementById('archive')?.addEventListener('click', async () => {
    if (!confirm(t('confirmRemoveRecipe'))) return;
    await data.save('recipes', { ...r, archived: true });
    location.hash = '#recipes';
  });
}
