// Recipe library: list, recipe card (scaling, nutrition, log, shopping, meal prep) and editor.
import * as data from '../data.js';
import { ctx } from '../ctx.js';
import { isoDate } from '../state.js';
import { t } from '../i18n.js';
import { main, esc, icon, toast, num, numOrNull, statusChip, ltr } from '../ui.js';
import { syncRecipes, loadIngredients, lx } from '../content.js';
import { scaleRecipe, recipeNutrition, shoppingAdds, mergeShopping } from '../nutrition-logic.js';
import { subNav, SLOTS } from './nutrition.js';

export const CATEGORIES = ['breakfast', 'lunch', 'dinner', 'snack', 'performance_fuel'];
export const STATES = ['raw', 'cooked', 'dry', 'as_sold'];

const photoCredits = {
  "https://commons.wikimedia.org/wiki/Special:FilePath/Thai_basil_chicken_(20976874546).jpg?width=800": {
    "author": "Luca Nebuloni",
    "source": "https://commons.wikimedia.org/wiki/File:Thai_basil_chicken_(20976874546).jpg",
    "license": "https://creativecommons.org/licenses/by/2.0/",
    "label": "CC BY 2.0"
  },
  "https://commons.wikimedia.org/wiki/Special:FilePath/%E0%B9%84%E0%B8%81%E0%B9%88%E0%B8%9C%E0%B8%B1%E0%B8%94%E0%B9%80%E0%B8%A1%E0%B9%87%E0%B8%94%E0%B8%A1%E0%B8%B0%E0%B8%A1%E0%B9%88%E0%B8%A7%E0%B8%87%E0%B8%AB%E0%B8%B4%E0%B8%A1%E0%B8%9E%E0%B8%B2%E0%B8%99%E0%B8%95%E0%B9%8C_%E0%B8%81%E0%B8%B1%E0%B8%9A%E0%B8%82%E0%B9%89%E0%B8%B2%E0%B8%A7%E0%B8%AA%E0%B8%A7%E0%B8%A2%E0%B8%A3%E0%B9%89%E0%B8%AD%E0%B8%99_%E0%B9%86_01.jpg?width=800": {
    "author": "Chainwit.",
    "source": "https://commons.wikimedia.org/wiki/File:%E0%B9%84%E0%B8%81%E0%B9%88%E0%B8%9C%E0%B8%B1%E0%B8%94%E0%B9%80%E0%B8%A1%E0%B9%87%E0%B8%94%E0%B8%A1%E0%B8%B0%E0%B8%A1%E0%B9%88%E0%B8%A7%E0%B8%87%E0%B8%AB%E0%B8%B4%E0%B8%A1%E0%B8%9E%E0%B8%B2%E0%B8%99%E0%B8%95%E0%B9%8C_%E0%B8%81%E0%B8%B1%E0%B8%9A%E0%B8%82%E0%B9%89%E0%B8%B2%E0%B8%A7%E0%B8%AA%E0%B8%A7%E0%B8%A2%E0%B8%A3%E0%B9%89%E0%B8%AD%E0%B8%99_%E0%B9%86_01.jpg",
    "license": "https://creativecommons.org/licenses/by-sa/4.0/",
    "label": "CC BY-SA 4.0"
  },
  "https://commons.wikimedia.org/wiki/Special:FilePath/Thai_Fried_Rice_with_Chicken_-_Kao_Gang_(2440905796).jpg?width=800": {
    "author": "Alpha",
    "source": "https://commons.wikimedia.org/wiki/File:Thai_Fried_Rice_with_Chicken_-_Kao_Gang_(2440905796).jpg",
    "license": "https://creativecommons.org/licenses/by-sa/2.0/",
    "label": "CC BY-SA 2.0"
  },
  "https://commons.wikimedia.org/wiki/Special:FilePath/Sirloin_Steak_with_Rice.JPG?width=800": {
    "author": "Ceeseven",
    "source": "https://commons.wikimedia.org/wiki/File:Sirloin_Steak_with_Rice.JPG",
    "license": "https://creativecommons.org/licenses/by-sa/4.0/",
    "label": "CC BY-SA 4.0"
  },
  "https://commons.wikimedia.org/wiki/Special:FilePath/Thai_Beef_Salad_(8476361911).jpg?width=800": {
    "author": "Jen Arrr",
    "source": "https://commons.wikimedia.org/wiki/File:Thai_Beef_Salad_(8476361911).jpg",
    "license": "https://creativecommons.org/licenses/by/2.0/",
    "label": "CC BY 2.0"
  },
  "https://commons.wikimedia.org/wiki/Special:FilePath/Drunkennoodles.jpg?width=800": {
    "author": "Elliot",
    "source": "https://commons.wikimedia.org/wiki/File:Drunkennoodles.jpg",
    "license": "https://creativecommons.org/licenses/by/2.0/",
    "label": "CC BY 2.0"
  },
  "https://commons.wikimedia.org/wiki/Special:FilePath/Home-made_pasta_bolognese.jpg?width=800": {
    "author": "JIP",
    "source": "https://commons.wikimedia.org/wiki/File:Home-made_pasta_bolognese.jpg",
    "license": "https://creativecommons.org/licenses/by-sa/4.0/",
    "label": "CC BY-SA 4.0"
  }
};
const photoCredit = (r) => { const p = photoCredits[r.image]; return p ? `<small class="muted" style="display:block">Reference photo / תמונת המחשה: <a href="${esc(p.source)}" target="_blank" rel="noopener noreferrer">${esc(p.author)}</a> · <a href="${esc(p.license)}" target="_blank" rel="noopener noreferrer">${esc(p.label)}</a></small>` : ''; };
const pendingChip = () => `<span class="status-chip pending">${esc(t('nutritionPending'))}</span>`;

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
  await data.save('meal_logs', {
    date, slot, name: lx(recipe, 'name') || batch?.recipe_name || t('slots')[slot], source: 'recipe',
    items: [], calories: n.values?.calories || 0, protein: n.values?.protein || 0, carbs: n.values?.carbs || 0, fat: n.values?.fat || 0,
    fiber: n.values?.fiber ?? null, photo_path: null, ai_estimate: false,
    recipe_id: recipe?.id || null, batch_id: batch?.id || null, servings, nutrition_pending: n.pending,
  });
  if (batch) await data.save('meal_prep_batches', { ...batch, portions_left: Math.max(0, num(batch.portions_left) - servings) });
}

/** Adds recipes × servings to the shopping list, merged with what is already on it. */
export async function addToShopping(entries) {
  const { db } = await loadIngredients();
  const existing = await data.list('shopping_list_items', { athlete_id: data.userId() });
  const adds = entries.flatMap(({ recipe, servings }) => shoppingAdds(recipe, servings, db));
  const rows = mergeShopping(existing, adds);
  await data.save('shopping_list_items', rows);
  return adds.length;
}

// ---------- list ----------

export async function renderRecipes(params) {
  const recipes = await loadRecipes();
  const filter = params.get('f') || 'all';
  const q = (params.get('q') || '').toLowerCase();
  const shown = recipes
    .filter((r) => filter === 'all' || (filter === 'fav' ? r.favorite : r.category === filter))
    .filter((r) => !q || `${r.name} ${r.name_he}`.toLowerCase().includes(q))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || lx(a, 'name').localeCompare(lx(b, 'name')));

  main().innerHTML = `
    ${subNav('recipes')}
    <header class="page-head row-head"><h1>${esc(t('recipes'))}</h1>
      <a class="btn small secondary" href="#recipe-edit?id=new">${icon('plus')} ${esc(t('newRecipe'))}</a></header>
    <div class="chips scroll-x">${['all', 'fav', ...CATEGORIES].map((f) => `<a class="chip ${f === filter ? 'on' : ''}" href="#recipes?f=${f}">${
      f === 'fav' ? icon('star') + ' ' : ''}${esc(f === 'all' ? t('all') : f === 'fav' ? t('favorites') : t('categories')[f])}</a>`).join('')}</div>
    <input class="search" id="r-search" type="search" placeholder="${esc(t('searchRecipes'))}" value="${esc(params.get('q') || '')}">
    <div class="recipe-list">${shown.map((r) => {
      const n = recipeNutrition(r, 1);
      return `<div class="recipe-row" data-id="${r.id}">
        <a class="grow" href="#recipe?id=${r.id}">
          ${r.image ? `<img src="${esc(r.image)}" alt="${esc(lx(r, 'name'))}" loading="lazy" style="display:block;width:100%;aspect-ratio:5/4;object-fit:cover;border-radius:12px;margin-bottom:8px" onerror="this.hidden=true">` : ''}
          <b>${esc(lx(r, 'name'))}</b>
          <div class="small muted">${esc(t('categories')[r.category])}${r.meal_prep && r.category !== 'lunch' ? ` · ${esc(t('mealPrepOk'))}` : ''}${r.prep_min ? ` · <bdi>${esc(t('minN', r.prep_min))}</bdi>` : ''}</div>
          <div class="small">${n.pending ? pendingChip() : nutritionLine(n)} ${r.ingredients.length ? '' : `<span class="status-chip missing">${esc(t('ingredientsComing'))}</span>`}</div>
        </a>
        <button class="icon-btn fav ${r.favorite ? 'on' : ''}" aria-label="${esc(t('favorite'))}" aria-pressed="${r.favorite}">${icon('star')}</button>
      </div>`;
    }).join('') || `<p class="muted">${esc(t('noRecipes'))}</p>`}</div>`;

  document.getElementById('r-search').addEventListener('change', (e) => {
    location.hash = `#recipes?f=${filter}&q=${encodeURIComponent(e.target.value.trim())}`;
  });
  main().querySelectorAll('.recipe-row .fav').forEach((b) =>
    b.addEventListener('click', async () => {
      const r = recipes.find((x) => x.id === b.closest('.recipe-row').dataset.id);
      await data.save('recipes', { ...r, favorite: !r.favorite });
      ctx.rerender();
    }),
  );
}

// ---------- recipe card ----------

export async function renderRecipe(params) {
  const r = await data.get('recipes', params.get('id'));
  if (!r) return void (location.hash = '#recipes');
  let servings = num(params.get('n')) || r.servings;
  const stateLabel = (s) => (s ? t('states')[s] || s : '');

  const draw = () => {
    const ings = scaleRecipe(r, servings);
    const n = recipeNutrition(r, servings);
    const per = recipeNutrition(r, 1);
    const steps = lx(r, 'steps');
    main().innerHTML = `
      ${subNav('recipes')}
      <header class="page-head">
        <a class="back" href="#recipes">${icon(document.dir === 'rtl' ? 'chevronR' : 'chevronL')} ${esc(t('recipes'))}</a>
        <p class="eyebrow">${esc(t('categories')[r.category])}</p>
        <div class="row-head"><h1>${esc(lx(r, 'name'))} ${statusChip(r.status)}</h1>
          <button class="icon-btn fav ${r.favorite ? 'on' : ''}" id="fav" aria-label="${esc(t('favorite'))}" aria-pressed="${r.favorite}">${icon('star')}</button></div>
        ${lx(r, 'description') ? `<p class="muted">${esc(lx(r, 'description'))}</p>` : ''}
      </header>
      ${r.image ? `<img class="recipe-img" src="${esc(r.image)}" alt="${esc(lx(r, 'name'))}" onerror="this.hidden=true">${photoCredit(r)}` : ''}
      <section class="card">
        <div class="meta-grid">
          <div>${icon('clock')}<small>${esc(t('activePrep'))}</small><b>${r.prep_min != null ? esc(t('minN', r.prep_min)) : '–'}</b></div>
          <div>${icon('clock')}<small>${esc(t('totalCook'))}</small><b>${r.cook_min != null ? esc(t('minN', r.cook_min)) : '–'}</b></div>
          <div>${icon('box')}<small>${esc(t('mealPrep'))}</small><b>${esc(r.meal_prep == null ? '–' : r.meal_prep ? t('yes') : t('no'))}</b></div>
          <div>${icon('box')}<small>${esc(t('freezer'))}</small><b>${esc(r.freezer_ok == null ? '–' : r.freezer_ok ? (r.freezer_months ? t('upToMonths', r.freezer_months) : t('yes')) : t('no'))}</b></div>
        </div>
      </section>
      <section class="card">
        <div class="section-head"><h2>${esc(t('ingredients'))}</h2>
          <div class="stepper"><button class="icon-btn" id="sv-minus" aria-label="−">−</button>
            <span>${ltr(servings)} ${esc(t('servingsWord'))}</span>
            <button class="icon-btn" id="sv-plus" aria-label="+">+</button></div></div>
        ${servings !== r.servings ? `<p class="small muted">${esc(t('scaledFrom', r.servings))}</p>` : ''}
        ${ings.length ? `<ul class="ing-list">${ings.map((ing) => `<li>
            <span class="grow">${esc(lx(ing, 'name'))}${ing.state ? ` <span class="state-chip">${esc(stateLabel(ing.state))}</span>` : ''}${ing.carb_portion ? ` <span class="state-chip carb">${esc(t('carbPortion'))}</span>` : ''}
            ${(ing.substitutes || []).length ? `<small class="muted subs">${esc(t('orSub'))} ${ing.substitutes.map((s) => esc(`${lx(s, 'name')}${s.amount != null ? ` ${s.amount} ${s.unit || ''}` : ''}`)).join(', ')}</small>` : ''}</span>
            <b>${ltr(esc(amountText(ing)))}</b></li>`).join('')}</ul>`
          : `<p class="pending">${esc(t('ingredientsComing'))}</p>`}
      </section>
      <section class="card">
        <h2>${esc(t('nutrition'))} ${n.pending ? pendingChip() : ''}</h2>
        ${n.pending ? `<p class="muted small">${esc(t('nutritionPendingNote'))}</p>` : `
          <p><b>${esc(t('perServing'))}:</b> ${nutritionLine(per)}</p>
          <p><b>${esc(t('totalFor', servings))}:</b> ${nutritionLine(n)}</p>`}
      </section>
      <section class="card">
        <h2>${esc(t('preparation'))}</h2>
        ${steps.length ? `<ol class="steps">${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : `<p class="pending">${esc(t('stepsComing'))}</p>`}
        ${lx(r, 'storage') ? `<p><b>${esc(t('storage'))}:</b> ${esc(lx(r, 'storage'))}</p>` : ''}
        ${r.fridge_days ? `<p class="small">${esc(t('fridgeDays', r.fridge_days))}</p>` : ''}
        ${lx(r, 'freezing') ? `<p><b>${esc(t('freezing'))}:</b> ${esc(lx(r, 'freezing'))}</p>` : ''}
      </section>
      <section class="card actions-card">
        <div class="inline-form">
          <select id="log-slot">${SLOTS.map((s) => `<option value="${s}" ${s === slotFor(r.category) ? 'selected' : ''}>${esc(t('slots')[s])}</option>`).join('')}</select>
          <button class="btn primary" id="log-it">${icon('plus')} ${esc(t('addToToday'))}</button>
        </div>
        <p class="small muted">${esc(t('logsOneServing'))}</p>
        <div class="row-actions">
          <button class="btn secondary" id="to-shop" ${ings.length ? '' : 'disabled'}>${icon('cart')} ${esc(t('addToShopping'))}</button>
          <a class="btn secondary" href="#meal-prep?r=${r.id}&n=${servings}">${icon('box')} ${esc(t('mealPrep'))}</a>
          ${ings.some((i) => i.carb_portion) ? `<a class="btn secondary" href="#tools?t=adjust&r=${r.id}">${icon('bolt')} ${esc(t('fuelAdjust'))}</a>` : ''}
          <a class="btn secondary" href="#recipe-edit?id=${r.id}">${icon('edit')} ${esc(t('edit'))}</a>
        </div>
        ${r.template_key && r.edited ? `<p class="small muted">${esc(t('editedNote'))}</p>` : ''}
      </section>`;

    document.getElementById('sv-minus').addEventListener('click', () => { servings = Math.max(1, servings - 1); draw(); });
    document.getElementById('sv-plus').addEventListener('click', () => { servings += 1; draw(); });
    document.getElementById('fav').addEventListener('click', async () => {
      Object.assign(r, await data.save('recipes', { ...r, favorite: !r.favorite }));
      draw();
    });
    document.getElementById('log-it').addEventListener('click', async () => {
      await logRecipe(r, 1, document.getElementById('log-slot').value);
      toast(t('loggedToToday'));
    });
    document.getElementById('to-shop').addEventListener('click', async () => {
      await addToShopping([{ recipe: r, servings }]);
      toast(t('addedToShopping'));
    });
  };
  draw();
}

const slotFor = (cat) => ({ breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner', performance_fuel: 'preworkout' })[cat] || 'snack';

// ---------- editor ----------

export async function renderRecipeEdit(params) {
  const id = params.get('id');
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
      <label class="field"><span>${esc(t('storage'))}</span><input name="storage" value="${esc(r.storage)}"></label>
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
