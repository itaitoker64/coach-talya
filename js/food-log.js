// Food logging rules for Nutrition Today (Stage 07). Pure functions, no DOM, no storage.
//
// A logged food keeps what was actually known: a value the athlete left empty stays null, never 0.
// Totals add up the known values and say when something is missing, so a partial day is never
// shown as a complete one, and a real 0 (water, black coffee) stays distinct from "not known".

export const CORE = ['calories', 'protein', 'carbs', 'fat'];
export const BASES = ['100g', '100ml', 'serving'];
/** The unit the eaten amount is entered in, for each basis. */
export const BASIS_UNIT = { '100g': 'g', '100ml': 'ml', serving: 'serving' };
export const PROVENANCE = ['manual', 'label', 'database', 'ai_estimate', 'recipe'];

const r1 = (x) => Math.round(x * 10) / 10;

/** A non-negative finite number, or null for empty / invalid input. Accepts a decimal comma. */
export function parseValue(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim().replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** How many "basis units" were eaten: grams/100, ml/100, or servings. null when the amount is not positive. */
export function factor(basis, amount) {
  const a = parseValue(amount);
  if (!a || !BASES.includes(basis)) return null;
  return basis === 'serving' ? a : a / 100;
}

/**
 * Scales per-basis values to what was eaten. Each value is scaled once; unknown stays null.
 * Rounded to 0.1 only at the end.
 */
export function scale(per, basis, amount) {
  const f = factor(basis, amount);
  const out = {};
  for (const k of CORE) {
    const v = parseValue(per?.[k]);
    out[k] = f == null || v == null ? null : r1(v * f);
  }
  return out;
}

/** A logged item in the shape stored in meal_logs.items. */
export function makeItem({ name, basis, amount, per, provenance = 'manual', saved_food_id = null }) {
  const p = {};
  for (const k of CORE) p[k] = parseValue(per?.[k]);
  return {
    v: 2, name: String(name || '').trim(), basis, amount: parseValue(amount), unit: BASIS_UNIT[basis],
    per: p, values: scale(p, basis, amount), provenance, saved_food_id,
  };
}

const isV2 = (it) => it && it.v === 2 && it.values;

/**
 * The macros of one meal_logs row: { values: {calories…} with null for unknown, missing: bool }.
 * New entries carry per-item values; older ones carry only the columns. A recipe whose nutrition
 * is pending is stored with 0 in the columns, so `nutrition_pending` decides that it is unknown.
 */
export function mealMacros(m) {
  const items = Array.isArray(m?.items) ? m.items.filter(isV2) : [];
  if (items.length) {
    const values = {};
    let missing = false;
    for (const k of CORE) {
      const known = items.map((it) => it.values[k]).filter((v) => typeof v === 'number');
      if (known.length < items.length) missing = true;
      values[k] = known.length ? r1(known.reduce((a, b) => a + b, 0)) : null;
    }
    return { values, missing };
  }
  if (m?.nutrition_pending) return { values: Object.fromEntries(CORE.map((k) => [k, null])), missing: true };
  return { values: Object.fromEntries(CORE.map((k) => [k, r1(Number(m?.[k]) || 0)])), missing: false };
}

/** Known totals for a list of meals, and whether any value is missing. */
export function totals(meals) {
  const values = Object.fromEntries(CORE.map((k) => [k, 0]));
  const known = Object.fromEntries(CORE.map((k) => [k, 0]));
  let missing = false;
  for (const m of meals) {
    const mm = mealMacros(m);
    if (mm.missing) missing = true;
    for (const k of CORE) if (typeof mm.values[k] === 'number') { values[k] = r1(values[k] + mm.values[k]); known[k]++; }
  }
  // Nothing known at all for a value (only foods without values): unknown, not 0. No food at all: 0.
  if (missing) for (const k of CORE) if (!known[k]) values[k] = null;
  return { values, missing };
}

/** Column values to store with a meal: the known sums (the columns cannot hold null). */
export function columnsFor(items) {
  const t = totals([{ items }]);
  const v = Object.fromEntries(CORE.map((k) => [k, t.values[k] ?? 0]));
  return { ...v, nutrition_pending: t.missing };
}

/** The four Today's Meals rows. The old separate pre-workout slot counts as a snack. */
export const MEAL_ROWS = ['breakfast', 'lunch', 'dinner', 'snack'];
export const rowOf = (slot) => (slot === 'preworkout' ? 'snack' : MEAL_ROWS.includes(slot) ? slot : 'snack');

/** Bar width for actual vs target: clamped to 100 %, never a penalty colour. null when there is no target. */
export function barPct(actual, target) {
  const tg = Number(target);
  if (!tg || tg <= 0) return null;
  return Math.max(0, Math.min(100, ((Number(actual) || 0) / tg) * 100));
}

// ---------- saved products ----------

const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
const sameValues = (a, b) => CORE.every((k) => parseValue(a?.[k]) === parseValue(b?.[k]));

/**
 * The saved product a confirmed food should reuse: same name, basis and values. A product with the
 * same name and basis but other values is a new version (the formulation may have changed), so
 * nothing is overwritten.
 */
export function findSaved(saved, food) {
  return saved.find((s) => norm(s.name) === norm(food.name) && s.basis === food.basis && sameValues(s, food)) || null;
}

/** Search by name, case-insensitive, in either language. */
export function searchByName(list, q, nameOf = (x) => `${x.name || ''} ${x.name_he || ''}`) {
  const s = norm(q);
  return s ? list.filter((x) => norm(nameOf(x)).includes(s)) : list;
}

// ---------- nutrition label (the AI reads it; nothing is guessed) ----------

const KJ_PER_KCAL = 4.184;

/**
 * Turns what the label reader returned into reviewable values. kJ-only energy is converted to kcal.
 * Anything unreadable stays null and the label is "incomplete": the athlete has to retake or fill it in.
 */
export function labelValues(raw) {
  const basis = BASES.includes(raw?.basis) ? raw.basis : null;
  let kcal = parseValue(raw?.energy_kcal);
  const kj = parseValue(raw?.energy_kj);
  if (kcal == null && kj != null) kcal = Math.round(kj / KJ_PER_KCAL);
  const per = { calories: kcal, protein: parseValue(raw?.protein_g), carbs: parseValue(raw?.carbs_total_g), fat: parseValue(raw?.fat_total_g) };
  const complete = !!basis && CORE.every((k) => per[k] != null);
  return { name: String(raw?.name || '').slice(0, 80), basis, per, complete, serving_g: parseValue(raw?.serving_size) };
}

// ---------- Weekly Nutrition Focus (approved copy, approved order) ----------

export const NUTRITION_FOCUS = [
  { en: 'Better awareness. Better choices. Lasting habits.', he: 'מודעות טובה יותר, בחירות טובות יותר, הרגלים שנשארים.' },
  { en: "Today's awareness is tomorrow's independence.", he: 'המודעות של היום היא העצמאות של מחר.' },
  { en: 'Track to understand, not to restrict.', he: 'תעד כדי להבין, לא כדי להגביל.' },
];

/** The line for a program week, (week − 1) % 3. null when the week is not known: nothing is invented. */
export function focusFor(week) {
  const w = Number(week);
  if (!Number.isInteger(w) || w < 1) return null;
  return NUTRITION_FOCUS[(w - 1) % NUTRITION_FOCUS.length];
}
