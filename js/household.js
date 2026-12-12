// Household measures for recipes (breakfast collection, 2026-12-12). Pure functions — unit-tested in tests/unit.mjs.
// The athlete sees cups, spoons, pieces, slices, tubs and squares with natural fractions — never grams. Grams per unit
// stay internal and are only used to estimate nutrition. A cup is 240 ml, a tablespoon 15 ml, a teaspoon 5 ml.

export const HOUSEHOLD_UNITS = ['piece', 'slice', 'cup', 'tbsp', 'tsp', 'tub', 'square'];
export const isHouseholdUnit = (unit) => HOUSEHOLD_UNITS.includes(unit);

/** Singular / plural names. Hebrew singulars come from the handoff; plurals follow standard Hebrew. */
const NAMES = {
  en: { piece: ['piece', 'pieces'], slice: ['slice', 'slices'], cup: ['cup', 'cups'], tbsp: ['tbsp', 'tbsp'], tsp: ['tsp', 'tsp'],
    tub: ['tub', 'tubs'], square: ['small square', 'small squares'] },
  he: { piece: ['יחידה', 'יחידות'], slice: ['פרוסה', 'פרוסות'], cup: ['כוס', 'כוסות'], tbsp: ['כף', 'כפות'], tsp: ['כפית', 'כפיות'],
    tub: ['גביע', 'גביעים'], square: ['קובייה קטנה', 'קוביות קטנות'] },
};

/** Fractions a kitchen uses. An amount is shown as the nearest whole + one of these. */
const FRACTIONS = [[0, ''], [1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾'], [1, '']];

/** 1.5 → "1½", 0.333 → "⅓", 2 → "2", 0.04 → "⅛" (never "0" for an amount that is there). */
export function fraction(amount) {
  if (amount == null || !isFinite(amount)) return '';
  if (amount <= 0) return '0';
  let whole = Math.floor(amount + 1e-9);
  const rest = amount - whole;
  let best = FRACTIONS[0];
  for (const f of FRACTIONS) if (Math.abs(rest - f[0]) < Math.abs(rest - best[0])) best = f;
  if (best[0] === 1) { whole += 1; best = FRACTIONS[0]; }
  if (!whole && !best[1]) return '⅛';
  return `${whole || ''}${best[1]}` || '0';
}

/** The value the fraction text stands for (for plural choice): fraction(1.04) is "1" → 1. */
const shownValue = (amount) => {
  const s = fraction(amount);
  const m = /^(\d*)(.?)$/.exec(s);
  const fr = FRACTIONS.find((f) => f[1] && f[1] === m?.[2]);
  return (m?.[1] ? +m[1] : 0) + (fr ? fr[0] : 0);
};

/** Unit name for an amount: plural above one ("1½ cups"), singular otherwise ("½ cup", "1 cup"). */
export function unitName(unit, amount, lang = 'en') {
  const n = (NAMES[lang] || NAMES.en)[unit];
  if (!n) return unit || '';
  return shownValue(amount) > 1 ? n[1] : n[0];
}

/** Plain text, e.g. "1½ cups" / "1½ כוסות". */
export const householdText = (amount, unit, lang = 'en') => (amount == null ? '' : `${fraction(amount)} ${unitName(unit, amount, lang)}`.trim());

/** Step for + / − while customizing: a quarter cup, half a spoon, half a piece (whole eggs), one slice or square. */
export function stepFor(unit, ingredient) {
  if (unit === 'cup') return 0.25;
  if (unit === 'tbsp' || unit === 'tsp') return 0.25;
  if (unit === 'piece') return ingredient === 'eggs' ? 1 : 0.5;
  if (unit === 'tub') return 0.5;
  return 1; // slice, square
}

/** Next amount after + or −: moves to the next step, never below zero. */
export function stepAmount(amount, unit, ingredient, dir) {
  const s = stepFor(unit, ingredient);
  const next = dir > 0 ? Math.floor(amount / s + 1e-9) * s + s : Math.ceil(amount / s - 1e-9) * s - s;
  return Math.max(0, Math.round(next * 1000) / 1000);
}

// ---------- estimated nutrition ----------

const MACROS = ['calories', 'protein', 'carbs', 'fat'];
const isNum = (v) => typeof v === 'number' && isFinite(v);

/** A recipe line that carries household data: grams per unit and values per 100 g (estimates, see the content file). */
export const hasHousehold = (ing) =>
  !!ing?.household && isNum(ing.household.grams_per_unit) && MACROS.every((k) => isNum(ing.household.per_100g?.[k]));

/** True when every ingredient of a recipe can be estimated from its household data. */
export const isEstimated = (recipe) => (recipe?.ingredients || []).length > 0 && recipe.ingredients.every(hasHousehold);

/** Estimated macros of one line at its amount (internal grams = amount × grams per unit). */
export function lineValues(ing, amount = ing.amount) {
  if (!hasHousehold(ing) || !isNum(amount)) return null;
  const g = amount * ing.household.grams_per_unit;
  return Object.fromEntries(MACROS.map((k) => [k, (ing.household.per_100g[k] * g) / 100]));
}

/** Estimated macros of the whole recipe (all its servings), unrounded; null if a line cannot be estimated. */
export function recipeTotals(recipe) {
  if (!isEstimated(recipe)) return null;
  const t = Object.fromEntries(MACROS.map((k) => [k, 0]));
  for (const ing of recipe.ingredients) {
    const v = lineValues(ing);
    for (const k of MACROS) t[k] += v[k];
  }
  return t;
}
