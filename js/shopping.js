// Shopping lists and weekly meal prep (Stage 09). Pure functions — no DOM, no storage — unit-tested in tests/unit.mjs.
// Rules: one combined list for all chosen recipes; the same ingredient in the same state and a compatible unit is summed
// (teaspoons, tablespoons, cups and ml through their defined volumes; g and kg); raw and cooked stay separate lines;
// nothing is rounded until it is shown; regenerating never silently drops a manual item, an edited amount or a tick.
import { customizeRecipe, shoppingAdds, roundAmount } from './nutrition-logic.js';

/** Departments shown on a list, in order, and the ingredient aisles that belong to each. */
export const DEPARTMENTS = [
  ['meat_fish', ['meat_fish']],
  ['produce', ['produce']],
  ['grains_pantry', ['grains', 'pantry']],
  ['dairy_eggs', ['dairy_eggs']],
  ['bakery', ['bakery']],
  ['other', ['other']],
];
export const departmentOf = (aisle) => (DEPARTMENTS.find(([, a]) => a.includes(aisle)) || ['other'])[0];

/** Defined units only (spec): a measuring cup is 240 ml, a tablespoon 15 ml, a teaspoon 5 ml. */
const VOLUME_ML = { ml: 1, tsp: 5, tbsp: 15, cup: 240 };
const MASS_G = { g: 1, kg: 1000 };
const familyOf = (unit) => (unit in VOLUME_ML ? 'volume' : unit in MASS_G ? 'mass' : `unit:${unit || ''}`);
const toBase = (amount, unit) => amount * (VOLUME_ML[unit] || MASS_G[unit] || 1);

/** Stable identity of a generated line: ingredient (or name), state and unit family — never the display name alone. */
export const genKey = (x) => `${(x.ingredient_key || x.name || '').trim().toLowerCase()}|${x.state || ''}|${familyOf(x.unit || '')}`;

/**
 * Picks the unit to show a summed amount in. Volume: ml stays ml; otherwise the kitchen measure that reads naturally —
 * a cup was used or it is at least a cup → cup, at least a tablespoon → tbsp, else tsp (12 tsp = 60 ml → 4 tbsp).
 */
function displayUnit(units, family, base) {
  if (family === 'volume') {
    if (units.has('ml')) return 'ml';
    if (units.has('cup') || base >= VOLUME_ML.cup) return 'cup';
    return base >= VOLUME_ML.tbsp || units.has('tbsp') ? 'tbsp' : 'tsp';
  }
  if (family === 'mass') return units.has('kg') ? 'kg' : 'g';
  return [...units][0] || '';
}

/**
 * One combined list from prep entries: [{ recipe, servings, amounts }] (amounts = customizations, see customizeRecipe).
 * Every recipe is scaled to its servings exactly once. Returns lines with gen_key, amount (unrounded), unit, sources.
 */
export function generateItems(entries, ingDb) {
  const acc = new Map();
  for (const e of entries) {
    if (!e.recipe || !(e.servings > 0)) continue;
    const r = e.amounts && Object.keys(e.amounts).length ? customizeRecipe(e.recipe, e.amounts, ingDb).recipe : e.recipe;
    for (const a of shoppingAdds(r, e.servings, ingDb, { exact: true })) {
      const k = genKey(a);
      const fam = familyOf(a.unit);
      const cur = acc.get(k) || { ...a, gen_key: k, base: 0, units: new Set(), unknown: false, sources: [] };
      if (a.amount == null) cur.unknown = true;
      else cur.base += toBase(a.amount, a.unit);
      cur.units.add(a.unit || '');
      cur.sources.push(...(a.sources || []));
      cur.family = fam;
      acc.set(k, cur);
    }
  }
  return [...acc.values()].map(({ base, units, unknown, family, ...it }) => {
    const unit = displayUnit(units, family, base);
    const amount = unknown ? null : family === 'volume' ? base / VOLUME_ML[unit] : family === 'mass' ? base / MASS_G[unit] : base;
    return { ...it, unit, amount, plan_amount: amount, checked: false, manual: false, edited: false };
  });
}

/**
 * Brings an existing list up to date with a regenerated plan, keeping what the athlete did:
 * - manual items stay as they are;
 * - a ticked line stays ticked;
 * - a line whose amount the athlete edited keeps their amount (plan_amount shows what the plan now says);
 * - other generated lines take the new amount;
 * - a generated line the plan no longer needs is removed only if it is untouched (not ticked, not edited).
 * Returns { keep: rows to save, remove: ids to delete, added, updated, kept }.
 */
export function reconcile(existing, generated) {
  const byKey = new Map(existing.filter((x) => !x.manual && x.gen_key).map((x) => [x.gen_key, x]));
  const keep = [], remove = [];
  let added = 0, updated = 0, kept = 0;
  for (const g of generated) {
    const cur = byKey.get(g.gen_key);
    byKey.delete(g.gen_key);
    if (!cur) { keep.push(g); added++; continue; }
    if (cur.edited) { keep.push({ ...cur, plan_amount: g.amount, sources: g.sources }); kept++; continue; }
    keep.push({ ...cur, amount: g.amount, unit: g.unit, plan_amount: g.amount, sources: g.sources });
    if (cur.amount !== g.amount || cur.unit !== g.unit) updated++;
  }
  for (const left of byKey.values()) {
    if (left.checked || left.edited) { keep.push(left); kept++; } else remove.push(left.id);
  }
  return { keep, remove, added, updated, kept };
}

/** A copy of a list's items for a new, independent list: fresh ids, no ticks. */
export const duplicateItems = (items, listId) =>
  items.map(({ id, created_at, updated_at, ...it }) => ({ ...it, list_id: listId, checked: false }));

export const progress = (items) => ({ done: items.filter((x) => x.checked).length, total: items.length });

/** Practical amount for display: grams and ml whole, others to a quarter, as a fraction where it reads naturally. */
export function practical(amount, unit) {
  if (amount == null) return '';
  if (unit === 'g' || unit === 'ml') return String(Math.round(amount));
  const q = Math.round(amount * 4) / 4;
  const whole = Math.floor(q), frac = q - whole;
  const f = { 0.25: '¼', 0.5: '½', 0.75: '¾' }[frac] || '';
  return whole ? `${whole}${f}` : f || '0';
}

/** Plain text for WhatsApp: title, then each department with ☐ / ✓ lines. */
export function listText(title, items, deptName, nameOf, unitOf = (u) => u) {
  const lines = [title];
  for (const [dept] of DEPARTMENTS) {
    const its = items.filter((x) => departmentOf(x.aisle) === dept);
    if (!its.length) continue;
    lines.push('', `*${deptName(dept)}*`);
    for (const it of its) {
      const amt = practical(it.amount, it.unit);
      lines.push(`${it.checked ? '✓' : '☐'} ${nameOf(it)}${amt ? ` — ${amt}${it.unit ? ' ' + unitOf(it.unit) : ''}` : ''}`);
    }
  }
  return lines.join('\n');
}

/** Weekly PLAN AHEAD line by program week: (week − 1) % 6; null when the week is unknown (nothing invented). */
export const PLAN_AHEAD = [
  ['Plan with intention. Live with flexibility.', 'תכנן מתוך מחשבה, התנהל מתוך גמישות.'],
  ["Today's preparation is tomorrow's freedom.", 'ההכנה של היום היא החופש של מחר.'],
  ['Make healthy choices easier, not harder.', 'הפוך את הבחירות הבריאות לפשוטות יותר.'],
  ['Consistency begins before the moment of choice.', 'התמדה מתחילה עוד לפני רגע הבחירה.'],
  ['Build an environment that supports your goals.', 'צור לעצמך סביבה שתומכת במטרות שלך.'],
  ['Small preparations. Sustainable habits.', 'צעדים קטנים של הכנה, הרגלים שנשארים לאורך זמן.'],
];
export const planAheadFor = (week) => (Number.isInteger(week) && week >= 1 ? PLAN_AHEAD[(week - 1) % PLAN_AHEAD.length] : null);
