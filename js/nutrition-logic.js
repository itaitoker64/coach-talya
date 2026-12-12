// Nutrition calculations. Pure functions — no DOM, no storage — so they are unit-tested (tests/unit.mjs).
// Rule everywhere: a value nobody has verified is `null` and stays null. Nothing here guesses a number.
// One exception, labelled everywhere it shows: a recipe whose every line carries household data from the coach's
// content (grams per unit and values per 100 g, see js/household.js) is *estimated* from those lines.
import { isEstimated, recipeTotals, isHouseholdUnit } from './household.js';

export const MACROS = ['calories', 'protein', 'carbs', 'fat'];
const CORE = MACROS;

const round = (x, d = 0) => {
  const m = 10 ** d;
  return Math.round(x * m) / m;
};
/** Grams to the gram; other units (pieces, ml, tbsp…) to one decimal. */
export const roundAmount = (amount, unit) => (unit === 'g' || unit === 'ml' ? Math.round(amount) : isHouseholdUnit(unit) ? round(amount, 3) : round(amount, 1));

// ---------- recipes ----------

/** Ingredients of `recipe` scaled to `servings` (amounts in the recipe are for recipe.servings). */
export function scaleRecipe(recipe, servings, { exact = false } = {}) {
  const f = servings / (recipe.servings || 1);
  const r = exact ? (x) => x : roundAmount;
  return (recipe.ingredients || []).map((ing) => ({
    ...ing,
    amount: ing.amount == null ? null : r(ing.amount * f, ing.unit),
    substitutes: (ing.substitutes || []).map((s) => ({ ...s, amount: s.amount == null ? null : r(s.amount * f, s.unit) })),
  }));
}

/** Nutrition for `servings` servings: { values, pending }. values is null while the coach has not verified it. */
export function recipeNutrition(recipe, servings = 1) {
  if (recipe.nutrition_status !== 'verified' && isEstimated(recipe)) {
    const tot = recipeTotals(recipe);
    const f = servings / (recipe.servings || 1);
    const values = Object.fromEntries(CORE.map((k) => [k, round(tot[k] * f, 1)]));
    values.fiber = null;
    return { values, pending: false, estimated: true };
  }
  const ps = recipe.per_serving || {};
  const complete = CORE.every((k) => typeof ps[k] === 'number');
  // A prepared batch of an estimated recipe keeps its snapshot marked { …, estimated: true } (status stays pending).
  if (recipe.nutrition_status !== 'verified' && ps.estimated === true && complete) {
    const values = Object.fromEntries(CORE.map((k) => [k, round(ps[k] * servings, 1)]));
    values.fiber = null;
    return { values, pending: false, estimated: true };
  }
  if (recipe.nutrition_status !== 'verified' || !complete) return { values: null, pending: true };
  const values = {};
  for (const k of [...CORE, 'fiber']) values[k] = typeof ps[k] === 'number' ? round(ps[k] * servings, 1) : null;
  return { values, pending: false };
}

// ---------- personal adaptation of a recipe (Stage 08) ----------

/**
 * A recipe with some ingredient amounts changed by the athlete, for `servings` servings.
 * `amounts` maps ingredient index → amount for the recipe's own number of servings (recipe.servings).
 * Nutrition starts from the coach-verified per-serving values and adds the difference of each changed
 * ingredient from its verified ingredient record; if the base or a changed ingredient has no verified
 * values, the result is pending — nothing is guessed. The original recipe object is not modified.
 */
export function customizeRecipe(recipe, amounts, ingDb) {
  if (recipe.nutrition_status !== 'verified' && isEstimated(recipe)) {
    // Household recipe: the estimate is recalculated from every line, so only the amounts change.
    const ingredients = recipe.ingredients.map((ing, i) => {
      const amt = amounts?.[i];
      return amt == null || amt === ing.amount ? { ...ing } : { ...ing, amount: amt, original: ing.amount };
    });
    const changed = ingredients.some((x) => 'original' in x);
    return { recipe: changed ? { ...recipe, ingredients } : recipe, changed, pending: false, estimated: true };
  }
  const per = recipe.servings || 1;
  const base = recipeNutrition(recipe, 1);
  let pending = base.pending;
  const delta = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  const ingredients = (recipe.ingredients || []).map((ing, i) => {
    const amt = amounts?.[i];
    if (amt == null || amt === ing.amount) return { ...ing };
    const entry = ingDb?.get(ing.ingredient);
    const unitOk = ing.unit === 'g'; // per_100g is per gram weight; ml or pieces need a verified conversion we do not have
    const before = unitOk ? ingredientNutrition(entry, (ing.amount || 0) / per, ing.state) : null;
    const after = unitOk ? ingredientNutrition(entry, amt / per, ing.state) : null;
    if (!before || !after) pending = true;
    else for (const k of MACROS) delta[k] += after[k] - before[k];
    return { ...ing, amount: amt, original: ing.amount };
  });
  const changed = ingredients.some((x) => 'original' in x);
  if (!changed) return { recipe, changed: false, pending: base.pending };
  const perServing = !pending && base.values
    ? Object.fromEntries(MACROS.map((k) => [k, Math.max(0, round(base.values[k] + delta[k], 1))]))
    : null;
  return {
    recipe: { ...recipe, ingredients, per_serving: perServing ? { ...perServing, fiber: null } : Object.fromEntries([...MACROS, 'fiber'].map((k) => [k, null])), nutrition_status: perServing ? 'verified' : 'pending' },
    changed,
    pending: !perServing,
  };
}

// ---------- ingredients: raw / cooked, macros ----------

const valuesFor = (entry, state) => {
  const s = state === 'dry' ? 'raw' : state;
  return entry?.per_100g?.[s] || null;
};

/**
 * Converts a weight between raw (or dry) and cooked using the ingredient's cooked_yield
 * (cooked weight ÷ raw weight). null when the yield is not known.
 */
export function convertWeight(entry, grams, from, to) {
  const a = from === 'dry' ? 'raw' : from;
  const b = to === 'dry' ? 'raw' : to;
  if (a === b) return grams;
  const y = entry?.cooked_yield;
  if (!y || !['raw', 'cooked'].includes(a) || !['raw', 'cooked'].includes(b)) return null;
  return a === 'raw' ? round(grams * y) : round(grams / y);
}

/** Macros of `grams` of an ingredient weighed in `state`. Converts through the yield if only the other state is known. */
export function ingredientNutrition(entry, grams, state) {
  if (!entry || entry.status !== 'verified' || grams == null) return null;
  let v = valuesFor(entry, state);
  let g = grams;
  if (!v) {
    const other = state === 'cooked' ? 'raw' : 'cooked';
    v = valuesFor(entry, other);
    g = convertWeight(entry, grams, state, other);
    if (!v || g == null) return null;
  }
  const out = {};
  for (const k of [...CORE, 'fiber']) out[k] = typeof v[k] === 'number' ? round((v[k] * g) / 100, 1) : null;
  return CORE.every((k) => out[k] != null) ? out : null;
}

/** Grams of an ingredient (in `state`) that provide `target` grams of `macro`. null when values are pending. */
export function gramsForMacro(entry, macro, target, state) {
  const per100 = ingredientNutrition(entry, 100, state);
  if (!per100 || !per100[macro]) return null;
  return Math.round((target * 100) / per100[macro]);
}

// ---------- fuel adjustment ----------

/**
 * Resizes the carbohydrate portion of one serving for a day type, using the fuel table.
 * Protein portions are untouched. Returns per-ingredient grams and the recalculated nutrition, or
 * pending flags where values are missing. Never returns less food because a workout was missed —
 * the day type is chosen by the athlete.
 */
export function fuelAdjust(recipe, dayType, fuelTable, ingDb) {
  const perServing = scaleRecipe(recipe, 1);
  const base = recipeNutrition(recipe, 1);
  let pending = base.pending;
  const delta = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  let changed = false;
  let noRule = false;
  const ingredients = perServing.map((ing) => {
    if (!ing.carb_portion) return { ...ing, adjusted: false };
    const rule = fuelTable.foods.find((f) => f.ingredient === ing.ingredient && f.state === ing.state);
    const grams = rule?.grams?.[dayType];
    if (grams == null) {
      noRule = true;
      return { ...ing, adjusted: false };
    }
    const entry = ingDb.get(ing.ingredient);
    const before = ingredientNutrition(entry, ing.amount, ing.state);
    const after = ingredientNutrition(entry, grams, ing.state);
    if (!before || !after) pending = true;
    else for (const k of MACROS) delta[k] += after[k] - before[k];
    changed = true;
    return { ...ing, amount: grams, previous: ing.amount, adjusted: true };
  });
  const values = !pending && base.values
    ? Object.fromEntries(MACROS.map((k) => [k, round(base.values[k] + delta[k], 1)]))
    : null;
  return { ingredients, values, pending: pending || !changed, changed, noRule };
}

// ---------- shopping list ----------

const itemKey = (x) => `${(x.ingredient_key || x.name || '').toLowerCase()}|${x.unit || ''}|${x.state || ''}`;

/** Shopping lines for `servings` of a recipe. */
export function shoppingAdds(recipe, servings, ingDb, opts) {
  return scaleRecipe(recipe, servings, opts)
    .filter((ing) => ing.name && ing.shopping !== false) // water and the like are not bought
    .map((ing) => ({
      ingredient_key: ing.ingredient || '',
      name: ing.name,
      name_he: ing.name_he || ingDb?.get(ing.ingredient)?.name_he || '',
      amount: ing.amount,
      unit: ing.unit || '',
      state: ing.state || '',
      aisle: ingDb?.get(ing.ingredient)?.aisle || 'other',
      sources: [{ recipe_id: recipe.id || null, name: recipe.name, servings }],
    }));
}

/**
 * Merges new lines into an existing list: the same ingredient in the same unit and state is summed
 * into one unpurchased line. Purchased lines are left alone (a new purchase starts a new line).
 * Returns only the rows that must be saved (changed or new).
 */
export function mergeShopping(existing, adds) {
  const open = new Map(existing.filter((x) => !x.checked).map((x) => [itemKey(x), { ...x }]));
  const touched = new Map();
  for (const a of adds) {
    const k = itemKey(a);
    const cur = touched.get(k) || open.get(k);
    if (cur) {
      cur.amount = cur.amount == null || a.amount == null ? null : roundAmount(cur.amount + a.amount, a.unit);
      cur.sources = [...(cur.sources || []), ...(a.sources || [])];
      touched.set(k, cur);
    } else touched.set(k, { ...a, checked: false, manual: false });
  }
  return [...touched.values()];
}

/** Groups list rows by aisle, in the order of `aisleOrder`, unpurchased first within each aisle. */
export function groupByAisle(items, aisleOrder) {
  const groups = new Map(aisleOrder.map((a) => [a, []]));
  for (const it of items) {
    const a = groups.has(it.aisle) ? it.aisle : 'other';
    if (!groups.has(a)) groups.set(a, []);
    groups.get(a).push(it);
  }
  for (const list of groups.values()) list.sort((x, y) => Number(x.checked) - Number(y.checked) || x.name.localeCompare(y.name));
  return [...groups.entries()].filter(([, list]) => list.length);
}

// ---------- meal prep ----------

/** Use-by date for a prepared batch, from the recipe's storage data; null when the recipe doesn't say. */
export function useByDate(preparedOn, storage, recipe) {
  const d = new Date(preparedOn + 'T12:00:00Z');
  if (storage === 'freezer') {
    if (!recipe.freezer_ok || !recipe.freezer_months) return null;
    d.setUTCMonth(d.getUTCMonth() + recipe.freezer_months);
  } else {
    if (!recipe.fridge_days) return null;
    d.setUTCDate(d.getUTCDate() + recipe.fridge_days);
  }
  return d.toISOString().slice(0, 10);
}

// ---------- Performance Fuel Selector ----------

// Midpoint of each time-before-training window, in hours.
const WINDOW_H = { '15-30': 0.375, '60-90': 1.25, '2-3h': 2.5 };

/**
 * Pre-workout options for a situation. When the last full meal is recent enough (meal → training within
 * skip_if_full_meal_within_h), nothing extra is suggested.
 * input: { workout, window, availability, hoursSinceMeal, fullMeal, favorites: Set<key> }
 */
export function selectFuel(selector, input) {
  const untilH = WINDOW_H[input.window] ?? null;
  const limit = selector.skip_if_full_meal_within_h;
  if (input.fullMeal && input.hoursSinceMeal != null && untilH != null && limit != null && input.hoursSinceMeal + untilH <= limit) {
    return { skip: true, options: [] };
  }
  const fav = input.favorites || new Set();
  const options = selector.options
    .filter((o) => !input.window || o.windows.includes(input.window))
    .filter((o) => !input.availability || o.availability.includes(input.availability))
    .filter((o) => !o.workouts || !input.workout || o.workouts.includes(input.workout))
    .sort((a, b) => Number(fav.has(b.key)) - Number(fav.has(a.key)));
  return { skip: false, options };
}

// ---------- hydration ----------

/**
 * Sweat rate (spec §19): loss L ≈ pre kg − post kg + fluid L − urine L; rate = loss ÷ hours.
 * Returns { lossL, rateLph, errors } — errors are keys for the UI; values are null when invalid.
 */
export function sweatRate({ preKg, postKg, fluidL = 0, urineL = 0, hours }) {
  const errors = [];
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  if (!isNum(preKg) || preKg < 30 || preKg > 250) errors.push('pre');
  if (!isNum(postKg) || postKg < 30 || postKg > 250) errors.push('post');
  if (!isNum(fluidL) || fluidL < 0 || fluidL > 10) errors.push('fluid');
  if (!isNum(urineL) || urineL < 0 || urineL > 5) errors.push('urine');
  if (!isNum(hours) || hours <= 0 || hours > 12) errors.push('hours');
  if (!errors.length && Math.abs(preKg - postKg) > 5) errors.push('change');
  if (errors.length) return { lossL: null, rateLph: null, errors };
  const lossL = round(preKg - postKg + fluidL - urineL, 2);
  if (lossL < 0) return { lossL: null, rateLph: null, errors: ['negative'] };
  return { lossL, rateLph: round(lossL / hours, 2), errors };
}

// ---------- supplements ----------

/** Planned start date: the first day of program week `startWeek`. */
export function plannedStart(programStart, startWeek) {
  const d = new Date(programStart + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + (startWeek - 1) * 7);
  return d.toISOString().slice(0, 10);
}

/**
 * 'stopped' | 'active' | 'ready' (both confirmations, waiting to start) | 'awaiting' (confirmation missing).
 * A supplement is never active without both confirmations.
 */
export function supplementState(s) {
  if (s.stopped_on) return 'stopped';
  const confirmed = !!(s.coach_confirmed_at && s.medical_cleared_at);
  if (s.active && confirmed && s.start_date) return 'active';
  return confirmed ? 'ready' : 'awaiting';
}

/** Adherence over [from, to]: days with a 'taken' log ÷ days. */
export function supplementAdherence(logs, from, to) {
  if (!from || to < from) return { taken: 0, days: 0, pct: null };
  const days = Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 86400000) + 1;
  const taken = new Set(logs.filter((l) => l.taken && l.date >= from && l.date <= to).map((l) => l.date)).size;
  return { taken, days, pct: Math.round((taken / days) * 100) };
}
