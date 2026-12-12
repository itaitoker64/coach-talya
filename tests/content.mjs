// Validates the coaching content files in data/ — run before pushing a content change:
//   node tests/content.mjs
// Exits non-zero with a list of problems. Catches what would break the app or slip an unapproved value in.
import { readFileSync, existsSync } from 'node:fs';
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
// Kosher (decided 2026-12-12 for every collection): no recipe mixes meat and dairy, and none uses a non-kosher item.
// Fish counts as neither; eggs are pareve. Ingredient keys come from ingredients.json; names are checked as a backstop.
const MEAT = new Set(['chicken-breast', 'beef-sirloin', 'lean-ground-beef']);
const DAIRY = new Set(['cottage-cheese', 'yogurt', 'skyr', 'yellow-cheese-9', 'milk-1']);
const NOT_KOSHER = /\b(pork|bacon|ham|shrimp|prawn|lobster|crab|shellfish|squid|octopus|mussel|clam|oyster)\b|חזיר|שרימפס|סרטן|פירות ים|קלמרי/i;
for (const r of recDoc.recipes) {
  const keys = (r.ingredients || []).map((i) => i.ingredient);
  if (keys.some((k) => MEAT.has(k)) && keys.some((k) => DAIRY.has(k))) bad(`recipes.json ${r.key}`, 'mixes meat and dairy');
  if ((r.ingredients || []).some((i) => NOT_KOSHER.test(`${i.name} ${i.name_he}`))) bad(`recipes.json ${r.key}`, 'non-kosher ingredient');
}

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
  // A photo from elsewhere needs its attribution (author, source page, licence) next to it.
  const c = r.image_credit;
  if (/^https?:/.test(r.image || '') && !c) bad(w, 'image from another site needs image_credit { author, source, license, label }');
  if (c && !(c.author && /^https:\/\//.test(c.source || '') && /^https:\/\//.test(c.license || '') && c.label)) bad(w, 'image_credit needs author, source (https), license (https) and label');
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

// assessments.json
const asDoc = load('assessments.json');
header('assessments.json', asDoc, 'coach-talya/assessments@1');
const unitKeys = new Set((asDoc.units || []).map((u) => u.key));
for (const k of ['deg', 'cm', 'score']) if (!unitKeys.has(k)) bad('assessments.json', `unit "${k}" missing (the database accepts deg, cm, score)`);
for (const k of unitKeys) if (!['deg', 'cm', 'score'].includes(k)) bad('assessments.json', `unit "${k}" is not accepted by the database`);
uniqueKeys('assessments.json', asDoc.tests);
for (const x of asDoc.tests) {
  const w = `assessments.json ${x.key}`;
  if (!x.name || !x.name_he) bad(w, 'name and name_he required');
  if (typeof x.sides !== 'boolean') bad(w, 'sides must be true or false');
  if (x.unit != null && !unitKeys.has(x.unit)) bad(w, `unknown unit "${x.unit}"`);
  if (x.protocol != null && !bilingual(x.protocol)) bad(w, 'protocol must be { en, he } or null');
  if (!STATUS.includes(x.status)) bad(w, `status must be one of ${STATUS}`);
  if (x.status === 'approved' && (!x.protocol || !x.unit)) bad(w, 'approved needs a protocol and a unit');
}
if (asDoc.checkpoints?.weeks != null && !(Array.isArray(asDoc.checkpoints.weeks) && asDoc.checkpoints.weeks.every((n) => Number.isInteger(n) && n >= 1 && n <= 12)))
  bad('assessments.json', 'checkpoints.weeks must be a list of week numbers 1–12, or null');

// challenges.json
const chDoc = load('challenges.json');
header('challenges.json', chDoc, 'coach-talya/challenges@1');
uniqueKeys('challenges.json', chDoc.challenges);
for (const c of chDoc.challenges) {
  const w = `challenges.json ${c.key}`;
  if (!c.name || !c.name_he) bad(w, 'name and name_he required');
  if (c.kind != null && !['habit', 'measure'].includes(c.kind)) bad(w, 'kind must be habit, measure or null');
  if (c.auto_source != null && !['manual', 'workouts', 'meal_prep', 'runs'].includes(c.auto_source)) bad(w, 'auto_source must be manual, workouts, meal_prep, runs or null');
  if (c.days_per_week != null && !(Number.isInteger(c.days_per_week) && c.days_per_week >= 1 && c.days_per_week <= 7)) bad(w, 'days_per_week must be 1–7 or null');
  if (!numOrNull(c.target_value)) bad(w, 'target_value must be a number or null');
  for (const f of ['goal', 'completion_criteria']) if (c[f] != null && !bilingual(c[f])) bad(w, `${f} must be { en, he } or null`);
  if (!STATUS.includes(c.status)) bad(w, `status must be one of ${STATUS}`);
  if (c.status === 'approved' && (!c.kind || !c.completion_criteria)) bad(w, 'approved needs kind and completion_criteria');
  if (c.kind === 'habit' && c.status === 'approved' && !c.days_per_week) bad(w, 'an approved habit challenge needs days_per_week');
}

// checkin.json
const ciDoc = load('checkin.json');
header('checkin.json', ciDoc, 'coach-talya/checkin@1');
uniqueKeys('checkin.json', ciDoc.questions);
for (const q of ciDoc.questions) {
  const w = `checkin.json ${q.key}`;
  if (!['scale', 'text', 'auto'].includes(q.type)) bad(w, 'type must be scale, text or auto');
  if (!bilingual(q.question)) bad(w, 'question must be { en, he }');
  if (q.short != null && !bilingual(q.short)) bad(w, 'short must be { en, he }');
  if (q.type === 'scale' && (!(q.min < q.max) || !bilingual(q.low) || !bilingual(q.high))) bad(w, 'scale needs min < max and low/high labels in both languages');
}

// analytics.json
const anDoc = load('analytics.json');
header('analytics.json', anDoc, 'coach-talya/analytics@1');
const v = anDoc.volume || {};
if (!(isNum(v.secondary_fraction) && v.secondary_fraction <= 1)) bad('analytics.json', 'volume.secondary_fraction must be 0–1');
if (v.direct_set !== 1) bad('analytics.json', 'volume.direct_set must be 1');
if (v.overrides != null && !Array.isArray(v.overrides)) bad('analytics.json', 'volume.overrides must be a list');
if (!(Number.isInteger(anDoc.trend?.min_points) && anDoc.trend.min_points >= 2)) bad('analytics.json', 'trend.min_points must be an integer ≥ 2');
const progDoc = load('program-hybrid-12wk.json');
for (const e of progDoc.exercises) for (const m of [...(e.primary_muscles || []), ...(e.secondary_muscles || [])])
  if (!anDoc.muscles?.[m]) bad('analytics.json', `muscle "${m}" (exercise ${e.key}) has no Hebrew name in muscles`);
for (const [i, o] of (v.overrides || []).entries()) {
  const e = progDoc.exercises.find((x) => x.name === o.exercise);
  if (!e) bad('analytics.json', `volume.overrides[${i}]: exercise "${o.exercise}" is not in the program`);
  else if (!(e.secondary_muscles || []).includes(o.muscle)) bad('analytics.json', `volume.overrides[${i}]: "${o.muscle}" is not a secondary muscle of ${o.exercise}`);
  if (!(isNum(o.fraction) && o.fraction <= 1)) bad('analytics.json', `volume.overrides[${i}]: fraction must be 0–1`);
  if (!['approved', 'provisional'].includes(o.status)) bad('analytics.json', `volume.overrides[${i}]: status must be approved or provisional`);
}

// program-hybrid-12wk.json: the parts the app reads (phases and goals, workouts, prescriptions, week-by-week runs).
{
  const P = progDoc, w0 = 'program-hybrid-12wk.json';
  if (typeof P.version !== 'string' || !P.version) bad(w0, 'version missing — bump it on every change');
  const exKeys = new Set(P.exercises.map((e) => e.key));
  const KINDS = ['strength', 'hybrid', 'run_intervals', 'run_easy', 'recovery'];
  const METHODS = ['straight', 'superset', 'pyramid', 'top_backoff', 'explosive', 'time_interval', 'distance_interval', 'mobility'];
  const RUN_KEYS = ['warmup_min', 'cooldown_min', 'intervals', 'work_sec', 'recovery_sec', 'pace', 'main_min', 'target_main_min', 'rpe', 'note', 'warmup_note', 'cooldown_note'];
  for (const [i, ph] of P.phases.entries()) {
    const w = `${w0} phases[${i}]`;
    if (!ph.name || !ph.name_he) bad(w, 'name and name_he required');
    if (!(Number.isInteger(ph.week_start) && Number.isInteger(ph.week_end) && ph.week_start <= ph.week_end && ph.week_end <= P.weeks)) bad(w, 'week_start ≤ week_end ≤ weeks');
    if (!STATUS.includes(ph.status)) bad(w, `status must be one of ${STATUS}`);
    for (const [j, g] of (ph.goals || []).entries()) {
      if (!g.name || !g.name_he || !g.text || !g.text_he) bad(`${w} goals[${j}]`, 'name, name_he, text and text_he required');
      if (!STATUS.includes(g.status)) bad(`${w} goals[${j}]`, `status must be one of ${STATUS}`);
    }
  }
  uniqueKeys(w0, P.workouts);
  for (const wk of P.workouts) {
    const w = `${w0} ${wk.key}`;
    if (!KINDS.includes(wk.kind)) bad(w, `kind must be one of ${KINDS}`);
    if (!STATUS.includes(wk.status)) bad(w, `status must be one of ${STATUS}`);
    for (const b of wk.blocks || []) for (const it of b.items || []) {
      const iw = `${w} ${b.kind} ${it.exercise}`;
      if (!exKeys.has(it.exercise)) bad(iw, 'unknown exercise key');
      if (!METHODS.includes(it.method || 'straight')) bad(iw, `method must be one of ${METHODS}`);
      if (!(it.sets == null || (Number.isInteger(it.sets) && it.sets >= 0 && it.sets <= 30))) bad(iw, 'sets must be a whole number or null');
      if (!STATUS.includes(it.status || 'missing')) bad(iw, `status must be one of ${STATUS}`);
    }
    for (const [week, o] of Object.entries(wk.run_plan?.weekly || {})) {
      if (!(/^\d+$/.test(week) && +week >= 1 && +week <= P.weeks)) bad(`${w} run_plan.weekly`, `"${week}" is not a program week`);
      for (const [k, v] of Object.entries(o)) {
        if (!RUN_KEYS.includes(k)) bad(`${w} run_plan.weekly.${week}`, `unknown field "${k}"`);
        else if (k.endsWith('_min') || k.endsWith('_sec') || k === 'intervals') { if (!numOrNull(v)) bad(`${w} run_plan.weekly.${week}`, `${k} must be a number or null`); }
      }
    }
  }
}

// fuel-learn.json (Stage 10): every reference used exists and is https; only approved topics have guides; no supplement
// content in Fuel Strategy (spec §7).
const flDoc = load('fuel-learn.json');
header('fuel-learn.json', flDoc, 'coach-talya/fuel-learn@1');
uniqueKeys('fuel-learn.json', flDoc.fuel_strategy.types);
for (const [k, r] of Object.entries(flDoc.references)) if (!/^https:\/\//.test(r.url || '')) bad('fuel-learn.json', `reference ${k} has no https link`);
const flRefs = [...flDoc.fuel_strategy.types.flatMap((x) => x.refs), ...Object.values(flDoc.knowledge.guides).flatMap((g) => g.refs)];
for (const k of flRefs) if (!flDoc.references[k]) bad('fuel-learn.json', `reference "${k}" is used but not defined`);
for (const k of Object.keys(flDoc.knowledge.guides)) {
  const topic = flDoc.knowledge.topics.find((x) => x.key === k);
  if (!topic || topic.status !== 'approved') bad('fuel-learn.json', `guide "${k}" is not an approved topic`);
}
if (/supplement|creatine|caffeine|תוסף|קריאטין|קפאין/i.test(JSON.stringify(flDoc.fuel_strategy))) bad('fuel-learn.json', 'Fuel Strategy mentions supplements');

// supabase/setup_all.sql must contain every migration, verbatim and in order (it is what the user pastes).
{
  const { readdirSync } = await import('node:fs');
  const sdir = new URL('../supabase/', import.meta.url).pathname;
  const mdir = join(sdir, 'migrations');
  const all = readFileSync(join(sdir, 'setup_all.sql'), 'utf8');
  let at = 0;
  for (const f of readdirSync(mdir).filter((x) => x.endsWith('.sql')).sort()) {
    const k = all.indexOf(readFileSync(join(mdir, f), 'utf8'), at);
    if (k < 0) bad('supabase/setup_all.sql', `${f} is missing or out of date — regenerate it from supabase/migrations`);
    else at = k;
  }
}

// sw.js: every file of the app shell must exist, or the new version never installs (the worker keeps the old one).
{
  const root = new URL('..', import.meta.url).pathname;
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  const shell = [...(sw.match(/SHELL\s*=\s*\[([\s\S]*?)\]/)?.[1] || '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
  if (!shell.length) bad('sw.js', 'no SHELL list found');
  for (const f of shell) if (!existsSync(join(root, f === '/' ? 'index.html' : f.slice(1)))) bad('sw.js', `shell file missing: ${f}`);
}

if (problems.length) {
  console.error(problems.map((p) => '✗ ' + p).join('\n'));
  console.error(`\n${problems.length} problem(s) in data/`);
  process.exit(1);
}
console.log(`content ok — ${recDoc.recipes.length} recipes, ${ingDoc.ingredients.length} ingredients, ${fs.options.length} fuel options, ${sup.supplements.length} supplement(s), ${asDoc.tests.length} assessments, ${chDoc.challenges.length} challenges, ${ciDoc.questions.length} check-in questions`);
