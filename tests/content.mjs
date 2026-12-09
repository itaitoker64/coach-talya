// Validates the coaching content files in data/ — run before pushing a content change:
//   node tests/content.mjs
// Exits non-zero with a list of problems. Catches what would break the app or slip an unapproved value in.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// CONTENT_DIR lets the check run on a copy (used to test the checker itself).
const DIR = process.env.CONTENT_DIR || new URL('../data/', import.meta.url).pathname;
const load = (f) => JSON.parse(readFileSync(join(DIR, f), 'utf8'));
const problems = [];
const bad = (where, msg) => problems.push(`${where}: ${msg}`);

const STATUS = ['approved', 'provisional', 'missing'];
const STATES = ['raw', 'cooked', 'dry', 'as_sold'];
const CATS = ['breakfast', 'lunch', 'dinner', 'snack', 'performance_fuel'];
const MACROS = ['calories', 'protein', 'carbs', 'fat', 'fiber'];
const isNum = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const numOrNull = (x) => x === null || x === undefined || isNum(x);
const bilingual = (o) => o && typeof o.en === 'string' && typeof o.he === 'string' && o.en && o.he;

function header(file, doc, schema) {
  if (doc.schema !== schema) bad(file, `schema must be "${schema}"`);
  if (typeof doc.version !== 'string' || !doc.version) bad(file, 'version missing — bump it on every change');
}
function uniqueKeys(file, list) {
  const seen = new Set();
  for (const it of list) {
    if (!it.key || typeof it.key !== 'string') bad(file, `item without key: ${JSON.stringify(it).slice(0, 60)}`);
    else if (seen.has(it.key)) bad(file, `duplicate key "${it.key}"`);
    seen.add(it.key);
  }
  return seen;
}
function macros(where, m, allowNull = true) {
  if (m == null) return allowNull || bad(where, 'nutrition missing');
  for (const k of MACROS) if (!numOrNull(m[k])) bad(where, `${k} must be a number ≥ 0 or null`);
}

// ingredients.json
const ingDoc = load('ingredients.json');
header('ingredients.json', ingDoc, 'coach-talya/ingredients@1');
const ingKeys = uniqueKeys('ingredients.json', ingDoc.ingredients);
for (const i of ingDoc.ingredients) {
  const w = `ingredients.json ${i.key}`;
  if (!i.name || !i.name_he) bad(w, 'name and name_he required');
  if (!ingDoc.aisles[i.aisle]) bad(w, `unknown aisle "${i.aisle}"`);
  if (!STATES.includes(i.default_state)) bad(w, `default_state must be one of ${STATES}`);
  if (!['verified', 'pending'].includes(i.status)) bad(w, 'status must be verified or pending');
  for (const s of ['raw', 'cooked']) macros(`${w} per_100g.${s}`, i.per_100g?.[s]);
  if (!numOrNull(i.cooked_yield) || i.cooked_yield === 0) bad(w, 'cooked_yield must be a positive number or null');
  if (i.status === 'verified' && !i.per_100g?.raw && !i.per_100g?.cooked) bad(w, 'verified but has no values');
}

// recipes.json
const recDoc = load('recipes.json');
header('recipes.json', recDoc, 'coach-talya/recipes@1');
uniqueKeys('recipes.json', recDoc.recipes);
for (const r of recDoc.recipes) {
  const w = `recipes.json ${r.key}`;
  if (!CATS.includes(r.category)) bad(w, `category must be one of ${CATS}`);
  if (!r.name || !r.name_he) bad(w, 'name and name_he required');
  if (!STATUS.includes(r.status)) bad(w, `status must be one of ${STATUS}`);
  if (!['verified', 'pending'].includes(r.nutrition_status)) bad(w, 'nutrition_status must be verified or pending');
  if (!isNum(r.servings) || r.servings < 1) bad(w, 'servings must be ≥ 1');
  for (const k of ['prep_min', 'cook_min', 'fridge_days', 'freezer_months']) if (!numOrNull(r[k])) bad(w, `${k} must be a number or null`);
  macros(`${w} per_serving`, r.per_serving, false);
  if (r.nutrition_status === 'verified' && ['calories', 'protein', 'carbs', 'fat'].some((k) => !isNum(r.per_serving?.[k])))
    bad(w, 'nutrition_status is verified but calories/protein/carbs/fat are not all filled in');
  if (!Array.isArray(r.ingredients) || !Array.isArray(r.steps)) bad(w, 'ingredients and steps must be lists');
  (r.ingredients || []).forEach((ing, n) => {
    const iw = `${w} ingredient ${n + 1}`;
    if (!ing.name) bad(iw, 'name required');
    if (!isNum(ing.amount)) bad(iw, 'amount must be a number');
    if (!ing.unit) bad(iw, 'unit required');
    if (!STATES.includes(ing.state)) bad(iw, `state must be one of ${STATES}`);
    if (ing.ingredient && !ingKeys.has(ing.ingredient)) bad(iw, `unknown ingredient key "${ing.ingredient}" — add it to ingredients.json`);
    for (const s of ing.substitutes || []) if (!s.name) bad(iw, 'substitute without name');
  });
  if ((r.steps_he || []).length && r.steps_he.length !== r.steps.length) bad(w, 'steps_he must have as many steps as steps');
}

// nutrition-guides.json
const g = load('nutrition-guides.json');
header('nutrition-guides.json', g, 'coach-talya/nutrition-guides@1');
const days = uniqueKeys('fuel_adjustment.day_types', g.fuel_adjustment.day_types);
for (const f of g.fuel_adjustment.foods) {
  if (!ingKeys.has(f.ingredient)) bad('fuel_adjustment', `unknown ingredient "${f.ingredient}"`);
  if (!STATES.includes(f.state)) bad('fuel_adjustment', `bad state for ${f.ingredient}`);
  for (const d of days) if (!numOrNull(f.grams[d])) bad('fuel_adjustment', `${f.ingredient}.${d} must be grams or null`);
}
const fs = g.fuel_selector;
const windows = uniqueKeys('fuel_selector.windows', fs.windows);
const avail = uniqueKeys('fuel_selector.availability', fs.availability);
uniqueKeys('fuel_selector.workouts', fs.workouts);
uniqueKeys('fuel_selector.options', fs.options);
for (const o of fs.options) {
  const w = `fuel_selector ${o.key}`;
  if (!bilingual(o.name) || !bilingual(o.why)) bad(w, 'name and why need en and he');
  for (const x of o.windows) if (!windows.has(x)) bad(w, `unknown window "${x}"`);
  for (const x of o.availability) if (!avail.has(x)) bad(w, `unknown availability "${x}"`);
  if (o.estimate) macros(`${w} estimate`, o.estimate);
  if (o.recipe && !recDoc.recipes.some((r) => r.key === o.recipe)) bad(w, `unknown recipe "${o.recipe}"`);
}
for (const s of g.base_field_guide.sections) if (!bilingual(s.title) || (s.body && !bilingual(s.body))) bad(`base_field_guide ${s.key}`, 'title/body need en and he');
for (const it of g.emergency_checklist.items) if (!bilingual(it.name)) bad(`emergency_checklist ${it.key}`, 'name needs en and he');
for (const part of ['pre', 'post']) for (const it of g.pre_post[part]) if (!bilingual(it.title) || !bilingual(it.body)) bad(`pre_post.${part}`, 'title/body need en and he');
for (const sec of ['fuel_adjustment', 'fuel_selector', 'pre_post', 'base_field_guide', 'hand_portions', 'emergency_checklist', 'hydration'])
  if (!STATUS.includes(g[sec].status)) bad(`nutrition-guides.json ${sec}`, `status must be one of ${STATUS}`);

// supplements.json
const sup = load('supplements.json');
header('supplements.json', sup, 'coach-talya/supplements@1');
uniqueKeys('supplements.json', sup.supplements);
for (const s of sup.supplements) {
  const w = `supplements.json ${s.key}`;
  if (!s.name || !s.name_he) bad(w, 'name and name_he required');
  if (!numOrNull(s.dose) || !s.unit) bad(w, 'dose (number) and unit required');
  if (!Number.isInteger(s.start_week) || s.start_week < 1) bad(w, 'start_week must be a program week ≥ 1');
  if (!STATUS.includes(s.status)) bad(w, `status must be one of ${STATUS}`);
  if (!(s.requires || []).includes('coach_confirmation')) bad(w, 'must require coach_confirmation');
}

if (problems.length) {
  console.error(problems.map((p) => '✗ ' + p).join('\n'));
  console.error(`\n${problems.length} problem(s) in data/`);
  process.exit(1);
}
console.log(`content ok — ${recDoc.recipes.length} recipes, ${ingDoc.ingredients.length} ingredients, ${fs.options.length} fuel options, ${sup.supplements.length} supplement(s)`);
