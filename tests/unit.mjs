// Unit tests for the pure calculation modules. Run: node tests/unit.mjs
import assert from 'node:assert/strict';
import * as N from '../js/nutrition-logic.js';
import * as W from '../js/wearables.js';
import * as A from '../js/analytics.js';
import * as P from '../js/program.js';
import * as U from '../js/program-update.js';
import * as F from '../js/food-log.js';
import * as SH from '../js/shopping.js';
import * as HH from '../js/household.js';
import { widgetSummary, pushWidget } from '../js/widget.js';
import { QUICK, quickPlan } from '../js/quick.js';
import { settings as appSettings } from '../js/state.js';
const setLang = (l) => { appSettings.lang = l; };
import { readFileSync } from 'node:fs';

let passed = 0;
const test = (name, fn) => {
  try {
    fn();
    passed++;
    console.log('ok -', name);
  } catch (e) {
    console.error('FAILED -', name);
    throw e;
  }
};

// Test-only ingredient values (not coaching content).
const ingDb = new Map([
  ['rice', { key: 'rice', status: 'verified', aisle: 'grains', cooked_yield: 3, per_100g: { raw: { calories: 360, protein: 7, carbs: 80, fat: 1 }, cooked: null } }],
  ['chicken-breast', { key: 'chicken-breast', status: 'verified', aisle: 'meat_fish', cooked_yield: 0.75, per_100g: { raw: { calories: 110, protein: 23, carbs: 0, fat: 2 }, cooked: null } }],
  ['pasta', { key: 'pasta', status: 'pending', aisle: 'grains', cooked_yield: null, per_100g: { raw: null, cooked: null } }],
]);

// Spec §15 example: one serving = 220 g chicken, 100 g dry rice, 200 g vegetables, 10 g oil.
const prep = {
  name: 'Spec example', servings: 1, nutrition_status: 'verified',
  per_serving: { calories: 700, protein: 60, carbs: 85, fat: 14 },
  ingredients: [
    { ingredient: 'chicken-breast', name: 'Chicken breast', amount: 220, unit: 'g', state: 'raw' },
    { ingredient: 'rice', name: 'Rice', amount: 100, unit: 'g', state: 'dry', carb_portion: true },
    { name: 'Vegetables', amount: 200, unit: 'g', state: 'raw' },
    { name: 'Oil', amount: 10, unit: 'g', state: 'as_sold' },
  ],
};

test('meal prep: 4 servings of the spec example = 880 / 400 / 800 / 40 g', () => {
  assert.deepEqual(N.scaleRecipe(prep, 4).map((i) => i.amount), [880, 400, 800, 40]);
});
test('scaling a 4-serving recipe down to 1', () => {
  const four = { ...prep, servings: 4, ingredients: N.scaleRecipe(prep, 4) };
  assert.deepEqual(N.scaleRecipe(four, 1).map((i) => i.amount), [220, 100, 200, 10]);
});
test('substitutes scale with their ingredient', () => {
  const r = { servings: 2, ingredients: [{ name: 'Chicken', amount: 400, unit: 'g', state: 'raw', substitutes: [{ name: 'Turkey', amount: 400, unit: 'g' }] }] };
  assert.equal(N.scaleRecipe(r, 3)[0].substitutes[0].amount, 600);
});
test('recipe nutrition is pending until verified — never guessed', () => {
  assert.deepEqual(N.recipeNutrition({ ...prep, nutrition_status: 'pending' }), { values: null, pending: true });
  assert.equal(N.recipeNutrition({ ...prep, per_serving: { calories: 700, protein: null, carbs: 85, fat: 14 } }).pending, true);
  assert.equal(N.recipeNutrition(prep, 2).values.calories, 1400);
});
test('raw ↔ cooked conversion uses the yield, null when unknown', () => {
  assert.equal(N.convertWeight(ingDb.get('rice'), 100, 'dry', 'cooked'), 300);
  assert.equal(N.convertWeight(ingDb.get('rice'), 300, 'cooked', 'raw'), 100);
  assert.equal(N.convertWeight(ingDb.get('pasta'), 100, 'dry', 'cooked'), null);
});
test('ingredient nutrition, including from cooked weight via the yield', () => {
  assert.deepEqual(N.ingredientNutrition(ingDb.get('rice'), 100, 'dry'), { calories: 360, protein: 7, carbs: 80, fat: 1, fiber: null });
  assert.equal(N.ingredientNutrition(ingDb.get('rice'), 300, 'cooked').carbs, 80);
  assert.equal(N.ingredientNutrition(ingDb.get('pasta'), 100, 'dry'), null);
});
test('grams for a macro target', () => {
  assert.equal(N.gramsForMacro(ingDb.get('rice'), 'carbs', 40, 'dry'), 50);
  assert.equal(N.gramsForMacro(ingDb.get('pasta'), 'carbs', 40, 'dry'), null);
});

const fuelTable = { foods: [{ ingredient: 'rice', state: 'dry', grams: { light: 80, standard: 110, high: 140, field: null } }] };
test('fuel adjustment resizes only the carb portion and recalculates', () => {
  const r = N.fuelAdjust(prep, 'high', fuelTable, ingDb);
  assert.equal(r.ingredients.find((i) => i.ingredient === 'rice').amount, 140);
  assert.equal(r.ingredients.find((i) => i.ingredient === 'chicken-breast').amount, 220, 'protein unchanged');
  assert.equal(r.values.carbs, 85 + 32);
  assert.equal(r.values.protein, 60 + 2.8);
  assert.equal(r.pending, false);
});
test('fuel adjustment with no value for the day type changes nothing', () => {
  const r = N.fuelAdjust(prep, 'field', fuelTable, ingDb);
  assert.equal(r.changed, false);
  assert.equal(r.noRule, true);
  assert.equal(r.ingredients.find((i) => i.ingredient === 'rice').amount, 100);
});
test('fuel adjustment on a recipe with pending nutrition stays pending', () => {
  const r = N.fuelAdjust({ ...prep, nutrition_status: 'pending' }, 'light', fuelTable, ingDb);
  assert.equal(r.values, null);
  assert.equal(r.pending, true);
  assert.equal(r.ingredients.find((i) => i.ingredient === 'rice').amount, 80);
});

test('shopping list consolidates the same ingredient across recipes', () => {
  const other = { name: 'Other', servings: 2, ingredients: [{ ingredient: 'chicken-breast', name: 'Chicken breast', amount: 400, unit: 'g', state: 'raw' }] };
  let list = N.mergeShopping([], N.shoppingAdds(prep, 4, ingDb));
  list = list.map((x, i) => ({ ...x, id: 'r' + i }));
  const changed = N.mergeShopping(list, N.shoppingAdds(other, 2, ingDb));
  assert.equal(changed.length, 1);
  assert.equal(changed[0].amount, 880 + 400);
  assert.equal(changed[0].id, 'r0', 'updates the existing line');
  assert.equal(changed[0].sources.length, 2);
  assert.equal(changed[0].aisle, 'meat_fish');
});
test('purchased lines are not merged into', () => {
  const changed = N.mergeShopping([{ id: 'x', ingredient_key: 'rice', name: 'Rice', amount: 400, unit: 'g', state: 'dry', checked: true }],
    [{ ingredient_key: 'rice', name: 'Rice', amount: 100, unit: 'g', state: 'dry', sources: [] }]);
  assert.equal(changed.length, 1);
  assert.equal(changed[0].id, undefined, 'a new line');
  assert.equal(changed[0].amount, 100);
});
test('different units or states stay separate', () => {
  const r = N.mergeShopping([], [
    { ingredient_key: 'rice', name: 'Rice', amount: 100, unit: 'g', state: 'dry' },
    { ingredient_key: 'rice', name: 'Rice', amount: 300, unit: 'g', state: 'cooked' },
  ]);
  assert.equal(r.length, 2);
});
test('aisle grouping, unpurchased first', () => {
  const g = N.groupByAisle([
    { name: 'B', aisle: 'grains', checked: true }, { name: 'A', aisle: 'grains', checked: false }, { name: 'C', aisle: 'unknown', checked: false },
  ], ['produce', 'grains', 'other']);
  assert.deepEqual(g.map(([a, l]) => [a, l.map((x) => x.name)]), [['grains', ['A', 'B']], ['other', ['C']]]);
});
test('use-by date from fridge days / freezer months; null when not given', () => {
  const r = { fridge_days: 4, freezer_ok: true, freezer_months: 3 };
  assert.equal(N.useByDate('2026-12-09', 'fridge', r), '2026-12-13');
  assert.equal(N.useByDate('2026-12-09', 'freezer', r), '2027-03-09');
  assert.equal(N.useByDate('2026-12-09', 'fridge', {}), null);
  assert.equal(N.useByDate('2026-12-09', 'freezer', { freezer_ok: false, freezer_months: 3 }), null);
});

const selector = {
  skip_if_full_meal_within_h: 3,
  options: [
    { key: 'banana', windows: ['15-30', '60-90'], availability: ['home', 'base', 'road'] },
    { key: 'meal', windows: ['2-3h'], availability: ['home', 'base'] },
    { key: 'sandwich', windows: ['60-90', '2-3h'], availability: ['road'] },
  ],
};
test('fuel selector filters by time window and availability', () => {
  assert.deepEqual(N.selectFuel(selector, { window: '60-90', availability: 'road' }).options.map((o) => o.key), ['banana', 'sandwich']);
  assert.deepEqual(N.selectFuel(selector, { window: '2-3h', availability: 'base' }).options.map((o) => o.key), ['meal']);
});
test('fuel selector suggests nothing extra after a recent full meal', () => {
  assert.equal(N.selectFuel(selector, { window: '60-90', hoursSinceMeal: 1, fullMeal: true }).skip, true);
  assert.equal(N.selectFuel(selector, { window: '60-90', hoursSinceMeal: 1, fullMeal: false }).skip, false);
  assert.equal(N.selectFuel(selector, { window: '2-3h', hoursSinceMeal: 2, fullMeal: true }).skip, false);
});
test('fuel selector puts favourites first', () => {
  const r = N.selectFuel(selector, { window: '60-90', favorites: new Set(['sandwich']) });
  assert.equal(r.options[0].key, 'sandwich');
});

test('sweat rate follows the spec formula', () => {
  // 80 − 79 + 0.5 − 0 = 1.5 L over 1.5 h = 1.0 L/h
  assert.deepEqual(N.sweatRate({ preKg: 80, postKg: 79, fluidL: 0.5, urineL: 0, hours: 1.5 }), { lossL: 1.5, rateLph: 1, errors: [] });
});
test('sweat rate rejects invalid input', () => {
  assert.deepEqual(N.sweatRate({ preKg: 80, postKg: 79, hours: 0 }).errors, ['hours']);
  assert.deepEqual(N.sweatRate({ preKg: 800, postKg: 79, hours: 1 }).errors, ['pre']);
  assert.deepEqual(N.sweatRate({ preKg: 80, postKg: 70, hours: 1 }).errors, ['change']);
  assert.deepEqual(N.sweatRate({ preKg: 79, postKg: 80, fluidL: 0, hours: 1 }).errors, ['negative']);
});

test('creatine planned for week 5 starts four weeks after the program', () => {
  assert.equal(N.plannedStart('2026-12-06', 5), '2027-01-03');
});
test('a supplement is never active without both confirmations', () => {
  assert.equal(N.supplementState({ active: true, start_date: '2027-01-03' }), 'awaiting');
  assert.equal(N.supplementState({ active: true, start_date: '2027-01-03', coach_confirmed_at: 'x' }), 'awaiting');
  assert.equal(N.supplementState({ active: false, coach_confirmed_at: 'x', medical_cleared_at: 'y' }), 'ready');
  assert.equal(N.supplementState({ active: true, start_date: '2027-01-03', coach_confirmed_at: 'x', medical_cleared_at: 'y' }), 'active');
  assert.equal(N.supplementState({ active: true, stopped_on: '2027-02-01', coach_confirmed_at: 'x', medical_cleared_at: 'y' }), 'stopped');
});
test('supplement adherence counts each day once', () => {
  const logs = [{ date: '2027-01-03', taken: true }, { date: '2027-01-03', taken: true }, { date: '2027-01-05', taken: true }, { date: '2027-01-04', taken: false }];
  assert.deepEqual(N.supplementAdherence(logs, '2027-01-03', '2027-01-06'), { taken: 2, days: 4, pct: 50 });
});

// ---------- wearables ----------

const intervalsTpl = { id: 'w-speed', kind: 'run_intervals', run_plan: { warmup_min: 15, intervals: 6, work_sec: 90, recovery_sec: 135, cooldown_min: 8 } };
const upperTpl = { id: 'w-upper', kind: 'strength' };
const laps = [
  { duration_sec: 900, distance_m: 2600, intensity: 'active' },
  ...Array.from({ length: 6 }, (_, i) => [
    { duration_sec: 90, distance_m: 330 - i * 2, avg_hr: 160 + i, intensity: 'active' },
    ...(i < 5 ? [{ duration_sec: 135, distance_m: 250, intensity: 'rest' }] : []),
  ]).flat(),
  { duration_sec: 480, distance_m: 1300, intensity: 'active' },
];
const run = { id: 'a1', source: 'garmin', sport: 'running', local_date: '2026-12-07', duration_sec: 2600, distance_m: laps.reduce((s, l) => s + l.distance_m, 0), laps };

test('a run matches the planned interval session the same day', () => {
  const items = [{ date: '2026-12-07', template: intervalsTpl, plannedSec: 2595 }, { date: '2026-12-07', template: upperTpl }];
  const m = W.matchActivities([run], items);
  assert.equal(m.length, 1);
  assert.equal(m[0].item.template.id, 'w-speed');
  assert.equal(m[0].score, 100);
});
test('a run never matches a strength workout, and two days off is no match', () => {
  assert.equal(W.matchScore(run, { date: '2026-12-07', template: upperTpl }), null);
  assert.equal(W.matchScore(run, { date: '2026-12-09', template: intervalsTpl }), null);
});
test('a run done the day after a moved session still matches, with a lower score', () => {
  const s = W.matchScore(run, { date: '2026-12-06', template: intervalsTpl, plannedSec: 2595 });
  assert.equal(s, 25 + 20 + 20);
});
test('one activity per planned workout', () => {
  const run2 = { ...run, id: 'a2', duration_sec: 1500, laps: [] };
  const m = W.matchActivities([run, run2], [{ date: '2026-12-07', template: intervalsTpl, plannedSec: 2595 }]);
  assert.equal(m.length, 1);
  assert.equal(m[0].activity.id, 'a1');
});
test('interval stats find the 6 work reps and the pace spread', () => {
  const s = W.intervalStats(run, intervalsTpl.run_plan);
  assert.equal(s.reps.length, 6);
  assert.equal(s.reps[0].pace_sec_km, Math.round((90 / 330) * 1000));
  assert.equal(s.spread_sec, Math.round((90 / 320) * 1000) - Math.round((90 / 330) * 1000));
  assert.equal(s.reps[5].avg_hr, 165);
});
test('laps without intensity flags: work reps found by planned duration', () => {
  const plain = laps.map(({ intensity, ...l }) => l);
  assert.equal(W.workLaps(plain, intervalsTpl.run_plan).length, 6);
});

const tcx = `<?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities>
<Activity Sport="Running"><Id>2026-12-07T05:00:00.000Z</Id>
<Lap StartTime="2026-12-07T05:00:00.000Z"><TotalTimeSeconds>90</TotalTimeSeconds><DistanceMeters>330</DistanceMeters>
<AverageHeartRateBpm><Value>158</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>170</Value></MaximumHeartRateBpm><Intensity>Active</Intensity>
<Track><Trackpoint><Time>2026-12-07T05:01:30.000Z</Time><HeartRateBpm><Value>170</Value></HeartRateBpm></Trackpoint></Track></Lap>
<Lap StartTime="2026-12-07T05:01:30.000Z"><TotalTimeSeconds>135</TotalTimeSeconds><DistanceMeters>250</DistanceMeters>
<AverageHeartRateBpm><Value>140</Value></AverageHeartRateBpm><Intensity>Resting</Intensity>
<Track><Trackpoint><Time>2026-12-07T05:02:30.000Z</Time><HeartRateBpm><Value>135</Value></HeartRateBpm></Trackpoint></Track></Lap>
</Activity></Activities></TrainingCenterDatabase>`;
test('TCX import reads laps, heart rate and recovery HR', () => {
  const a = W.parseTcx(tcx);
  assert.equal(a.sport, 'running');
  assert.equal(a.source, 'file');
  assert.equal(a.external_id, '2026-12-07T05:00:00.000Z');
  assert.equal(a.laps.length, 2);
  assert.deepEqual([a.laps[0].intensity, a.laps[1].intensity], ['active', 'rest']);
  assert.equal(a.duration_sec, 225);
  assert.equal(a.distance_m, 580);
  assert.equal(a.max_hr, 170);
  assert.equal(a.avg_hr, Math.round((158 * 90 + 140 * 135) / 225));
  assert.equal(a.recovery_hr, 35, 'HR 170 at the end of the work lap, 135 one minute later');
});
test('TCX import rejects other files', () => {
  assert.throws(() => W.parseTcx('<gpx></gpx>'), /not-tcx/);
});

test('weekly report: measured values only, null where nothing was measured', () => {
  const r = W.weeklyReport({
    weekStart: '2026-12-06', today: '2026-12-09',
    items: [
      { date: '2026-12-06', template: upperTpl, session: { status: 'completed', rpe: 7 } },
      { date: '2026-12-07', template: intervalsTpl, session: { status: 'completed', rpe: 8 } },
      { date: '2026-12-08', template: { kind: 'recovery', status: 'missing' }, session: null },
      { date: '2026-12-09', template: upperTpl, session: null },
      { date: '2026-12-10', template: upperTpl, session: null },
    ],
    activities: [run],
    metrics: [{ metric: 'resting_hr', value: 50, source: 'garmin' }, { metric: 'resting_hr', value: 52, source: 'garmin' }],
    setLogs: [
      { done: true, is_warmup: false, weight: 60, reps: 8, exercise_id: 'bench' },
      { done: true, is_warmup: true, weight: 40, reps: 10, exercise_id: 'bench' },
      { done: true, is_warmup: false, weight: 0, reps: 10, exercise_id: 'mob' },
    ],
    exercisesById: new Map([['bench', { counts_for_volume: true }], ['mob', { counts_for_volume: false }]]),
    meals: [{ date: '2026-12-06', calories: 2800, protein: 185 }, { date: '2026-12-07', calories: 2600, protein: 170 }, { date: '2026-12-07', nutrition_pending: true, calories: 0, protein: 0 }],
    targets: { protein: 180 }, water: [], supplementLogs: [], wellness: [{ date: '2026-12-07', fatigue: 3, pain: 2, pain_area: 'knee' }],
  });
  assert.deepEqual([r.training.planned_due, r.training.completed, r.training.adherence_pct], [3, 2, 67]);
  assert.equal(r.training.session_rpe_avg, 7.5);
  assert.deepEqual([r.running.runs, r.running.km], [1, Math.round(laps.reduce((s, l) => s + l.distance_m, 0) / 100) / 10]);
  assert.deepEqual([r.strength.working_sets, r.strength.volume_kg], [1, 480]);
  assert.deepEqual([r.nutrition.days_logged, r.nutrition.avg_calories, r.nutrition.protein_target_days, r.nutrition.pending_meals], [2, 2700, 1, 1]);
  assert.equal(r.recovery.resting_hr, 51);
  assert.deepEqual(r.recovery.sources, ['garmin']);
  assert.equal(r.recovery.hrv_ms, null, 'no HRV data → null, not 0');
  assert.equal(r.recovery.sleep_h, null);
  assert.equal(r.hydration.avg_ml, null);
  assert.deepEqual(r.subjective.pain_reports, [{ date: '2026-12-07', pain: 2, area: 'knee' }]);
});

// ---------- analytics (Phase 3) ----------

const sessDate = new Map([['s1', '2026-11-01'], ['s2', '2026-11-08'], ['s3', '2026-11-15']]);
const exs = [
  { id: 'bench', name: 'Bench', primary_muscles: ['chest'], secondary_muscles: ['triceps', 'front delts'] },
  { id: 'swing', name: 'KB swing', primary_muscles: ['glutes'], secondary_muscles: [], counts_for_volume: false },
  { id: 'mob', name: 'Mobility', counts_for_volume: true },
];
const exById = new Map(exs.map((e) => [e.id, e]));
const sl = (session_id, exercise_id, weight, reps, extra = {}) => ({ session_id, exercise_id, weight, reps, done: true, is_warmup: false, ...extra });
const logs = [
  sl('s1', 'bench', 40, 10, { is_warmup: true }), sl('s1', 'bench', 60, 8), sl('s1', 'bench', 60, 7),
  sl('s2', 'bench', 62.5, 8), sl('s2', 'bench', 62.5, 8), sl('s2', 'swing', 24, 15),
  sl('s3', 'bench', 65, 6), sl('s3', 'bench', 50, 14), sl('s3', 'mob', null, null), sl('s3', 'bench', 70, 1, { done: false }),
];

test('exercise history: warm-ups and unfinished sets ignored, top set and e1RM per session', () => {
  const h = A.exerciseHistory(logs, sessDate, 'bench');
  assert.deepEqual(h.map((x) => [x.date, x.topWeight, x.topWeightReps, x.sets]), [['2026-11-01', 60, 8, 2], ['2026-11-08', 62.5, 8, 2], ['2026-11-15', 65, 6, 2]]);
  assert.equal(h[0].bestE1rm, 76);
  assert.equal(h[0].volume, 900);
  assert.equal(h[2].bestReps, 14);
  assert.equal(h[2].bestE1rm, 78, '14 reps is outside the e1RM range; 65×6 = 78');
});

test('personal records with dates; recent PRs flagged only after an earlier session', () => {
  const [pr] = A.personalRecords(logs, sessDate, [exs[0]], '2026-11-10');
  assert.deepEqual([pr.e1rm.value, pr.e1rm.date], [79.2, '2026-11-08'], '62.5×8 beats 65×6');
  assert.deepEqual([pr.weight.value, pr.weight.date], [65, '2026-11-15']);
  assert.deepEqual([pr.reps.value, pr.reps.date], [14, '2026-11-15']);
  assert.deepEqual(pr.recent.sort(), ['reps', 'weight'], 'the e1RM record is older than the window');
  const [first] = A.personalRecords(logs.filter((l) => l.session_id === 's1'), sessDate, [exs[0]], '2026-10-01');
  assert.deepEqual(first.recent, [], 'a first session is not a "new PR"');
});

test('fractional weekly sets: 1 primary, fraction secondary; explosive and muscle-less work excluded', () => {
  const r = A.weeklyMuscleSets(logs, sessDate, exById, { secondaryFraction: 0.5 });
  assert.deepEqual(r.sets.get('2026-11-01'), { chest: 2, triceps: 1, 'front delts': 1 });
  assert.deepEqual(r.sets.get('2026-11-08'), { chest: 2, triceps: 1, 'front delts': 1 }, 'kettlebell swing not counted');
  assert.equal(r.excluded, 2, 'swing + mobility set');
  assert.equal(r.muscles[0], 'chest');
  const zero = A.weeklyMuscleSets(logs, sessDate, exById, { secondaryFraction: 0 });
  assert.deepEqual(zero.sets.get('2026-11-01'), { chest: 2 }, 'fraction 0 → only primary');
  const bench = [...exById.values()].find((e) => (e.secondary_muscles || []).includes('triceps'));
  const ov = A.weeklyMuscleSets(logs, sessDate, exById, { secondaryFraction: 0.5, overrides: [{ exercise: bench.name, muscle: 'triceps', fraction: 0.25 }] });
  assert.deepEqual(ov.sets.get('2026-11-01'), { chest: 2, triceps: 0.5, 'front delts': 1 }, 'a per-exercise override applies to that muscle only');
});

test('weekly volume excludes warm-ups and not-counted exercises', () => {
  assert.deepEqual(A.weeklyVolume(logs, sessDate, exById).map((w) => [w.week, w.sets, w.kg]),
    [['2026-11-01', 2, 900], ['2026-11-08', 2, 1000], ['2026-11-15', 3, 1090]]);
});

test('weekly adherence ignores future, missing content and today\'s open workout', () => {
  const items = [
    { date: '2026-11-01', status: 'completed' }, { date: '2026-11-02', status: 'planned' }, { date: '2026-11-03', status: 'planned', missing: true },
    { date: '2026-11-08', status: 'completed' }, { date: '2026-11-09', status: 'planned' }, { date: '2026-11-10', status: 'planned' },
  ];
  assert.deepEqual(A.weeklyAdherence(items, '2026-11-09').map((w) => [w.week, w.done, w.planned, w.pct]),
    [['2026-11-01', 1, 2, 50], ['2026-11-08', 1, 1, 100]]);
});

test('trend needs ≥3 points over ≥2 weeks; then gives a weekly slope', () => {
  assert.equal(A.trend([{ date: '2026-11-01', value: 80 }]), null);
  assert.equal(A.trend([{ date: '2026-11-01', value: 80 }, { date: '2026-11-03', value: 79.8 }, { date: '2026-11-05', value: 79.5 }]), null, 'only 4 days');
  const t = A.trend([0, 7, 14, 21].map((d, i) => ({ date: A.addDays('2026-11-01', d), value: 80 - 0.5 * i })));
  assert.equal(Math.round(t.perWeek * 100) / 100, -0.5);
  assert.equal(t.points, 4);
});

test('runs: watch activity wins over the manual log of the same session; efficiency = m/min per bpm', () => {
  const acts = [{ id: 'a1', sport: 'running', local_date: '2026-11-02', distance_m: 5000, duration_sec: 1800, avg_hr: 150, source: 'garmin', matched_session_id: 'r1', match_status: 'auto', recovery_hr: 28 }];
  const sess = [
    { id: 'r1', status: 'completed', scheduled_date: '2026-11-02', run_log: { distance_km: 5, duration_min: 31 } },
    { id: 'r2', status: 'completed', scheduled_date: '2026-11-05', run_log: { distance_km: 4, duration_min: 24, avg_hr: 145 } },
    { id: 'r3', status: 'skipped', scheduled_date: '2026-11-06', run_log: { distance_km: 4, duration_min: 24 } },
  ];
  const runs = A.runSeries(acts, sess);
  assert.deepEqual(runs.map((r) => [r.date, r.source, r.km, r.pace]), [['2026-11-02', 'garmin', 5, 360], ['2026-11-05', 'manual', 4, 360]]);
  assert.equal(runs[0].efficiency, 1.11, '166.7 m/min ÷ 150 bpm');
  assert.equal(runs[0].recovery_hr, 28);
  assert.deepEqual(A.weeklyRunning(runs), [{ week: '2026-11-01', km: 9, min: 54, runs: 2 }]);
});

test('interval consistency from the manual log when no watch laps', () => {
  const s = [{ id: 'i1', status: 'completed', scheduled_date: '2026-11-02', run_log: { intervals: [{ pace: '4:40' }, { pace: '4:33' }, { pace: '4:45' }, { pace: '' }] } }];
  const [r] = A.intervalConsistency(s);
  assert.deepEqual([r.reps, r.spread, r.fastest, r.source], [3, 12, 273, 'manual']);
});

test('date ranges and phase comparison', () => {
  const phases = [{ name: 'Foundation', week_start: 1, week_end: 4 }, { name: 'Build', week_start: 5, week_end: 8 }];
  assert.deepEqual(A.dateRange('p2', { today: '2026-12-31', programStart: '2026-11-01', phases }), { from: '2026-11-29', to: '2026-12-26' });
  assert.deepEqual(A.dateRange('4w', { today: '2026-11-28' }), { from: '2026-11-01', to: '2026-11-28' });
  assert.equal(A.phaseIndex('2026-10-31', '2026-11-01', phases), -1);
  const cmp = A.phaseComparison({ weight: [{ date: '2026-11-02', value: 80 }, { date: '2026-11-20', value: 79 }, { date: '2026-12-01', value: 78 }] }, '2026-11-01', phases);
  assert.deepEqual(cmp.map((p) => [p.weight, p.weight_n]), [[79.5, 2], [78, 1]]);
  const empty = A.phaseComparison({ weight: [] }, '2026-11-01', phases);
  assert.equal(empty[0].weight, null, 'no data → null, not 0');
});

test('assessments grouped by unit, never compared across units; asymmetry', () => {
  const rows = [
    { test_key: 'aslr', date: '2026-11-01', unit: 'deg', left_value: 70, right_value: 78 },
    { test_key: 'aslr', date: '2026-11-29', unit: 'deg', left_value: 76, right_value: 79 },
    { test_key: 'aslr', date: '2026-11-15', unit: 'score', left_value: 2, right_value: 3 },
    { test_key: 'hip_rotation', date: '2026-11-01', unit: 'deg', left_value: 40, right_value: 42 },
  ];
  const h = A.assessmentHistory(rows, 'aslr');
  assert.deepEqual([...h.keys()].sort(), ['deg', 'score']);
  assert.deepEqual(h.get('deg').map((x) => x.asymmetry), [8, 3]);
});

test('habit challenge: manual ticks and auto-counted workouts; open week not counted as missed', () => {
  const c = { id: 'c1', kind: 'habit', days_per_week: 3, start_date: '2026-11-01', auto_source: 'manual' };
  const habitLogs = ['2026-11-01', '2026-11-03', '2026-11-05', '2026-11-09', '2026-11-16'].map((date) => ({ challenge_id: 'c1', date, done: true }));
  const p = A.challengeProgress(c, { habitLogs }, '2026-11-17');
  assert.deepEqual(p.weeks.map((w) => [w.week, w.count, w.met]), [['2026-11-01', 3, true], ['2026-11-08', 1, false], ['2026-11-15', 1, false]]);
  assert.deepEqual([p.weeksMet, p.weeksCounted], [1, 2], 'current week still open');
  const auto = A.challengeProgress({ ...c, auto_source: 'workouts' }, { sessions: [{ status: 'completed', scheduled_date: '2026-11-02' }, { status: 'skipped', scheduled_date: '2026-11-03' }] }, '2026-11-07');
  assert.equal(auto.weeks[0].count, 1, 'only completed workouts count');
});

test('measure challenge: progress from baseline toward target', () => {
  const c = { id: 'c2', kind: 'measure', start_date: '2026-11-01', baseline_value: 4, target_value: 10, unit: 'reps' };
  const habitLogs = [{ challenge_id: 'c2', date: '2026-11-08', value: 6 }, { challenge_id: 'c2', date: '2026-11-15', value: 7 }];
  const p = A.challengeProgress(c, { habitLogs }, '2026-11-20');
  assert.deepEqual([p.latest, p.baseline, p.target, p.fraction, p.met], [7, 4, 10, 0.5, false]);
});

test('shopping: spec example 1.5 tsp × 4 servings + 2 tsp × 3 = 12 tsp = 4 tbsp; unknown conversions not merged', () => {
  const a = { servings: 1, ingredients: [{ ingredient: '', name: 'Cumin', amount: 1.5, unit: 'tsp', state: 'as_sold' }, { ingredient: '', name: 'Garlic', amount: 1, unit: 'clove', state: 'raw' }] };
  const b = { servings: 1, ingredients: [{ ingredient: '', name: 'Cumin', amount: 2, unit: 'tsp', state: 'as_sold' }, { ingredient: '', name: 'Garlic', amount: 10, unit: 'g', state: 'raw' }] };
  const items = SH.generateItems([{ recipe: a, servings: 4 }, { recipe: b, servings: 3 }], new Map());
  const cumin = items.filter((x) => x.name === 'Cumin');
  assert.equal(cumin.length, 1); assert.equal(cumin[0].unit, 'tbsp'); assert.ok(Math.abs(cumin[0].amount - 4) < 1e-9);
  assert.equal(items.filter((x) => x.name === 'Garlic').length, 2, 'cloves and grams stay separate lines');
});

test('inspiration registry: weeks 1–12, both weekly contexts switch on the same program-week boundary, nothing outside the program', async () => {
  const I = await import('../js/inspiration.js');
  const program = { start_date: '2026-12-06', weeks: 12 }; // Sunday
  for (let w = 1; w <= 12; w++) {
    assert.deepEqual(I.weeklyLine('nutrition_focus', w), I.WEEKLY.nutrition_focus[(w - 1) % 3]);
    assert.deepEqual(I.weeklyLine('plan_ahead', w), I.WEEKLY.plan_ahead[(w - 1) % 6]);
  }
  assert.equal(I.programWeek(program, '2026-12-12'), 1, 'Saturday is still week 1');
  assert.equal(I.programWeek(program, '2026-12-13'), 2, 'Sunday starts week 2 for every context');
  assert.equal(I.programWeek(program, '2027-02-27'), 12);
  assert.equal(I.programWeek(program, '2027-02-28'), null, 'after the program: no line');
  assert.equal(I.programWeek(program, '2026-12-05'), null, 'before the program: no line');
  assert.equal(I.programWeek(null, '2026-12-10'), null);
  assert.equal(I.weeklyLine('unknown', 1), null);
  assert.equal(F.focusFor(2).en, I.WEEKLY.nutrition_focus[1][0], 'Nutrition Today reads the registry');
  assert.equal(SH.planAheadFor(2), I.WEEKLY.plan_ahead[1], 'Meal Planning reads the registry');
});

test('check-in reminder: this week from Friday, last week on Sunday, never once sent', () => {
  const none = new Set();
  // 2026-12-06 is a Sunday.
  assert.equal(A.checkinDue('2026-12-10', none), null, 'Thursday: not due');
  assert.equal(A.checkinDue('2026-12-11', none), '2026-12-06', 'Friday: this week');
  assert.equal(A.checkinDue('2026-12-12', none), '2026-12-06', 'Saturday: this week');
  assert.equal(A.checkinDue('2026-12-13', none), '2026-12-06', 'Sunday: the week that just ended');
  assert.equal(A.checkinDue('2026-12-14', none), null, 'Monday: not due');
  assert.equal(A.checkinDue('2026-12-11', new Set(['2026-12-06'])), null, 'already sent');
  assert.equal(A.checkinDue('2026-12-13', none, '2026-12-13'), null, 'the week before the program is not asked about');
  assert.equal(A.checkinDue('2026-12-11', none, '2026-12-08'), '2026-12-06', 'a program starting mid-week still gets its first check-in');
});

test('weekly reports for several weeks: rows land in their own week, future weeks are left out', () => {
  const tpl = { kind: 'strength', status: 'approved' };
  const reps = W.weeklyReports(['2026-11-29', '2026-12-06', '2026-12-13'], {
    today: '2026-12-09',
    items: [
      { date: '2026-11-29', template: tpl, session: { id: 's1', status: 'completed', rpe: 7 } },
      { date: '2026-12-01', template: tpl, session: null },
      { date: '2026-12-06', template: tpl, session: { id: 's2', status: 'completed', rpe: 8 } },
    ],
    activities: [{ sport: 'running', local_date: '2026-12-07', distance_m: 5000, duration_sec: 1500, source: 'garmin' }],
    metrics: [{ metric: 'resting_hr', value: 50, date: '2026-11-30', source: 'garmin' }, { metric: 'resting_hr', value: 54, date: '2026-12-07', source: 'garmin' }],
    setLogs: [
      { session_id: 's1', done: true, is_warmup: false, weight: 50, reps: 10, exercise_id: 'x' },
      { session_id: 's2', done: true, is_warmup: false, weight: 60, reps: 10, exercise_id: 'x' },
    ],
    exercisesById: new Map([['x', { counts_for_volume: true }]]),
    meals: [], targets: null, water: [], supplementLogs: [], wellness: [],
    weights: [{ date: '2026-11-30', value: 80 }, { date: '2026-12-02', value: 81 }, { date: '2026-12-08', value: 82 }],
  });
  assert.equal(reps.length, 2, 'the week after today is not reported');
  assert.deepEqual([reps[0].training.completed, reps[0].training.planned_due], [1, 2]);
  assert.deepEqual([reps[1].training.completed, reps[1].training.planned_due], [1, 1]);
  assert.deepEqual([reps[0].strength.volume_kg, reps[1].strength.volume_kg], [500, 600], 'sets counted in the week of their session');
  assert.deepEqual([reps[0].running.km, reps[1].running.km], [null, 5]);
  assert.deepEqual([reps[0].recovery.resting_hr, reps[1].recovery.resting_hr], [50, 54]);
  assert.deepEqual([reps[0].body.weight_avg, reps[1].body.weight_avg], [80.5, 82]);
});

// ---------- program file updates, run weeks, rep schemes ----------

const json = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
/** The rows seedProgram writes, in memory. */
function seeded(tpl) {
  const exercises = tpl.exercises.map((e) => P.exerciseRow(e));
  const exByKey = new Map(tpl.exercises.map((e, i) => [e.key, exercises[i]]));
  const program = { id: 'prog', template_key: tpl.key, start_date: '2026-12-06', weeks: tpl.weeks };
  const templates = [], blocks = [], prescriptions = [];
  tpl.workouts.forEach((w, wi) => {
    const wid = `w-${w.key}`;
    templates.push({ id: wid, program_id: 'prog', key: w.key, name: w.name, name_he: w.name_he || '', kind: w.kind, weekdays: w.weekdays || [],
      run_plan: w.run_plan || null, coach_notes: w.coach_notes || '', status: w.status || 'provisional', sort: wi });
    (w.blocks || []).forEach((b, bi) => {
      const bid = `${wid}-b${bi}`;
      blocks.push({ id: bid, workout_id: wid, kind: b.kind, name: b.name || '', sort: bi });
      (b.items || []).forEach((it, ii) => prescriptions.push({ id: `${bid}-p${ii}`, block_id: bid, exercise_id: exByKey.get(it.exercise).id, sort: ii, ...P.prescriptionFields(it) }));
    });
  });
  return { program, phases: [], templates, blocks, prescriptions, exercises, exerciseById: new Map(exercises.map((e) => [e.id, e])) };
}
const applyInMemory = (bundle, plan) => {
  const tables = { exercises: 'exercises', workout_templates: 'templates', workout_blocks: 'blocks', exercise_prescriptions: 'prescriptions' };
  for (const [table, key] of Object.entries(tables)) for (const row of plan.rows[table]) {
    const i = bundle[key].findIndex((x) => x.id === row.id);
    if (i >= 0) bundle[key][i] = row; else bundle[key].push(row);
  }
  const gone = new Set(plan.deletes?.exercise_prescriptions || []);
  bundle.prescriptions = bundle.prescriptions.filter((p) => !gone.has(p.id));
  bundle.exerciseById = new Map(bundle.exercises.map((e) => [e.id, e]));
};

test('program update: fills the empty prescriptions in place, adds the new ones, keeps what was filled in', () => {
  const oldTpl = json('./fixtures/program-hybrid-12wk.unversioned.json');
  // Pinned to the file of 2026-12-10 (PR #1), so the expected rows stay exact; the current file is tested below.
  const newTpl = json('./fixtures/program-hybrid-12wk.2026-12-10.2.json');
  const b = seeded(oldTpl);
  // Before the update the coach filled in the bench press, changed the easy run and moved upper body to Monday.
  const upper = b.templates.find((w) => w.key === 'upper');
  upper.weekdays = [1];
  const bench = b.prescriptions.find((p) => p.id === 'w-upper-b2-p0');
  Object.assign(bench, { sets: 5, reps: '5', status: 'approved' });
  const aerobic = b.templates.find((w) => w.key === 'aerobic');
  aerobic.run_plan = { ...aerobic.run_plan, main_min: 28 };
  const ids = new Set(b.prescriptions.map((p) => p.id));

  const plan = U.planProgramUpdate(b, newTpl);
  assert.equal(U.hasUpdate(plan), true);
  assert.deepEqual(plan.rows.exercises.map((e) => e.name).sort(), ['Quadruped Thoracic Rotation', 'Wall Scapular Protraction and Retraction']);
  // Every existing prescription keeps its id; the bench press somebody filled in is left alone.
  const updated = plan.rows.exercise_prescriptions.filter((p) => ids.has(p.id));
  const added = plan.rows.exercise_prescriptions.filter((p) => !ids.has(p.id));
  assert.equal(updated.some((p) => p.id === bench.id), false);
  assert.ok(plan.items.some((i) => i.kind === 'kept' && i.exercise?.name === 'Barbell Bench Press'));
  assert.equal(added.length, 6); // upper prep 3, upper warm-up 1, lower prep 2
  assert.ok(updated.every((p) => p.status === 'approved' && (p.sets != null || p.reps || p.duration_sec)));
  const squat = updated.find((p) => p.id === 'w-lower-b2-p0');
  assert.deepEqual([squat.sets, squat.reps, squat.method, squat.rest_sec], [3, '10/8/6', 'pyramid', 180]);
  // The deadlift's old template note is replaced, and the change is listed.
  assert.ok(plan.items.some((i) => i.kind === 'note_replaced' && i.from === 'Technique focus'));
  // Workouts: status up, notes added, weekdays untouched; the run table arrives; the coach's 28 minutes stay.
  const up = plan.rows.workout_templates.find((w) => w.key === 'upper');
  assert.deepEqual([up.status, up.weekdays, !!up.coach_notes], ['approved', [1], true]);
  const aer = plan.rows.workout_templates.find((w) => w.key === 'aerobic');
  assert.deepEqual([aer.run_plan.main_min, Object.keys(aer.run_plan.weekly).length, !!aer.run_plan.warmup_note], [28, 12, true]);
  assert.ok(plan.items.some((i) => i.kind === 'kept' && i.field === 'main_min' && i.value === 28 && i.file === 25));
  const speed = plan.rows.workout_templates.find((w) => w.key === 'speed');
  assert.ok(speed.run_plan.warmup_note.startsWith('2 min joint mobility'));
  // Applying it and planning again finds nothing more to write.
  applyInMemory(b, plan);
  assert.equal(U.hasUpdate(U.planProgramUpdate(b, newTpl)), false);
});

test('program update to the current file: renames in place, Hybrid warm-up/cool-down corrected, history untouched, idempotent', () => {
  const tpl = json('../data/program-hybrid-12wk.json');
  const blockNames = (b, wkey, kind) => {
    const w = b.templates.find((x) => x.key === wkey);
    const blk = b.blocks.find((x) => x.workout_id === w.id && x.kind === kind);
    return b.prescriptions.filter((p) => p.block_id === blk.id).sort((x, y) => x.sort - y.sort).map((p) => b.exerciseById.get(p.exercise_id).name);
  };
  const fileNames = (wkey, kind) => {
    const byKey = new Map(tpl.exercises.map((e) => [e.key, e.name]));
    return tpl.workouts.find((w) => w.key === wkey).blocks.find((x) => x.kind === kind).items.map((it) => byKey.get(it.exercise));
  };
  for (const startFrom of ['./fixtures/program-hybrid-12wk.unversioned.json', './fixtures/program-hybrid-12wk.2026-12-10.2.json', './fixtures/program-hybrid-12wk.2026-12-11.2.json']) {
    const b = seeded(json(startFrom));
    const bench = b.prescriptions.find((p) => p.id === 'w-upper-b2-p0');
    Object.assign(bench, { sets: 5, reps: '5', status: 'approved' });
    const exIds = new Map(b.exercises.map((e) => [e.name, e.id]));
    // A logged history that points at the rows: one set on every prescription, including the ones a correction removes.
    const logs = b.prescriptions.map((p, i) => ({ id: `log${i}`, prescription_id: p.id, exercise_id: p.exercise_id, exercise_name: b.exerciseById.get(p.exercise_id).name, set_index: 0, weight: 10, reps: 5, done: true }));
    const logsBefore = JSON.stringify(logs);
    const tplCount = b.templates.length;
    const plan = U.planProgramUpdate(b, tpl);
    applyInMemory(b, plan);
    assert.equal(JSON.stringify(logs), logsBefore, `${startFrom}: logged sets untouched`);
    // Renamed exercises keep their id: the history under them is the same exercise.
    assert.equal(b.exercises.find((e) => e.name === 'Bench Press')?.id, exIds.get('Barbell Bench Press') || exIds.get('Bench Press'), `${startFrom}: bench renamed in place`);
    assert.equal(b.exercises.filter((e) => e.name === 'Bench Press').length, 1, `${startFrom}: no duplicate exercise`);
    assert.equal(new Set(b.exercises.map((e) => e.name.toLowerCase())).size, b.exercises.length, `${startFrom}: no duplicate exercise names`);
    for (const e of tpl.exercises) assert.ok(b.exercises.some((x) => x.name === e.name), `${startFrom}: ${e.name} present`);
    // Hybrid warm-up and cool-down exactly as in the approved file.
    assert.deepEqual(blockNames(b, 'hybrid', 'warmup'), fileNames('hybrid', 'warmup'), `${startFrom}: hybrid warm-up`);
    assert.deepEqual(blockNames(b, 'hybrid', 'cooldown'), fileNames('hybrid', 'cooldown'), `${startFrom}: hybrid cool-down`);
    // Only rows in the corrected blocks are removed; everything else keeps its id.
    const removed = plan.deletes.exercise_prescriptions;
    const hybridBlocks = new Set(b.blocks.filter((x) => x.workout_id === 'w-hybrid' && ['warmup', 'cooldown'].includes(x.kind)).map((x) => x.id));
    assert.ok(removed.every((id) => hybridBlocks.has(id.replace(/-p\d+$/, ''))), `${startFrom}: removals only in the corrected blocks`);
    const benchNow = b.prescriptions.find((p) => p.id === 'w-upper-b2-p0');
    assert.deepEqual([benchNow.sets, benchNow.reps], [5, '5'], `${startFrom}: the coach's bench values kept`);
    assert.equal(b.templates.length, tplCount, `${startFrom}: no workout added or removed`);
    // A second plan, and a third, find nothing.
    assert.equal(U.hasUpdate(U.planProgramUpdate(b, tpl)), false, `${startFrom}: a second plan finds nothing`);
  }
});

test('weekly adherence never counts recovery days, even with coach content', async () => {
  const A = await import('../js/analytics.js');
  const items = [
    { date: '2026-12-06', status: 'completed', kind: 'strength' },
    { date: '2026-12-07', status: 'completed', kind: 'run_intervals' },
    { date: '2026-12-08', status: 'planned', kind: 'recovery' },
    { date: '2026-12-10', status: 'planned', kind: 'run_easy' },
    { date: '2026-12-11', status: 'planned', kind: 'recovery' },
  ];
  const [w] = A.weeklyAdherence(items, '2026-12-11');
  assert.deepEqual([w.done, w.planned], [2, 3]);
});

test('program update: a different program, or one already current, needs nothing', () => {
  const tpl = json('../data/program-hybrid-12wk.json');
  assert.equal(U.hasUpdate(U.planProgramUpdate(seeded(tpl), tpl)), false);
  const other = seeded(tpl);
  other.program.template_key = 'something-else';
  assert.equal(U.hasUpdate(U.planProgramUpdate(other, { ...tpl, version: 'x' })), false);
});

test('run plan per week: the coach table over the base plan, pending weeks marked', () => {
  const tpl = json('../data/program-hybrid-12wk.json');
  const speed = tpl.workouts.find((w) => w.key === 'speed').run_plan;
  assert.deepEqual([P.runPlanForWeek(speed, 3).intervals, P.runPlanForWeek(speed, 3).recovery_sec], [6, 120]);
  assert.deepEqual([P.runPlanForWeek(speed, 4).intervals, P.runPlanForWeek(speed, 4).recovery_sec], [5, 120]);
  assert.equal(P.runPlanForWeek(speed, 6).weekPending, true);
  assert.equal(P.runPlanForWeek(speed, 6).intervals, speed.intervals);
  assert.equal('weekly' in P.runPlanForWeek(speed, 1), false);
  const aerobic = tpl.workouts.find((w) => w.key === 'aerobic').run_plan;
  assert.deepEqual([P.runPlanForWeek(aerobic, 10).main_min, P.runPlanForWeek(aerobic, 12).rpe], [45, '2–3']);
  const segs = P.runSegments(P.runPlanForWeek(speed, 4));
  assert.equal(segs.filter((s) => s.kind === 'work').length, 5);
  // A session moved to another week keeps the week it was planned in.
  const bundle = { program: { start_date: '2026-12-06' } };
  assert.equal(P.planOf(bundle, { run_plan: speed }, '2026-12-28').week, 4);
});

test('rep targets: top set + back-off sets, pyramids, everything else unchanged', () => {
  assert.deepEqual(P.repTargets({ reps: '3–5; 3×6–8', sets: 4, method: 'top_backoff' }), ['3–5', '6–8', '6–8', '6–8']);
  assert.deepEqual(P.repTargets({ reps: '10/8/6', sets: 3, method: 'pyramid' }), ['10', '8', '6']);
  assert.equal(P.repTargets({ reps: '8/side', sets: 2, method: 'straight' }), null);
  assert.equal(P.repTargets({ reps: '3/direction/arm', sets: 1, method: 'mobility' }), null);
  assert.equal(P.repTargets({ reps: '5–7', sets: 3, method: 'straight' }), null);
});

// ---------- Stage 07: food logging ----------

test('food log: values scale once by basis; empty stays null, a real 0 stays 0', () => {
  assert.deepEqual(F.scale({ calories: 120, protein: 10, carbs: '', fat: 0 }, '100g', 150), { calories: 180, protein: 15, carbs: null, fat: 0 });
  assert.deepEqual(F.scale({ calories: 250, protein: 20, carbs: 30, fat: 5 }, 'serving', 1.5), { calories: 375, protein: 30, carbs: 45, fat: 7.5 });
  assert.deepEqual(F.scale({ calories: 42, protein: 3.4, carbs: 4.8, fat: 1 }, '100ml', '250'), { calories: 105, protein: 8.5, carbs: 12, fat: 2.5 });
  assert.equal(F.factor('100g', 0), null, 'no amount, nothing eaten');
  assert.equal(F.factor('100g', -5), null);
  assert.equal(F.parseValue('12,5'), 12.5, 'decimal comma');
  assert.equal(F.parseValue('-1'), null, 'negative rejected');
  assert.equal(F.parseValue('abc'), null);
  assert.equal(F.parseValue('0'), 0);
});

test('food log: a day with a missing value is partial, not zero', () => {
  const a = F.makeItem({ name: 'Yogurt', basis: '100g', amount: 200, per: { calories: 60, protein: 10, carbs: 4, fat: 0 } });
  const b = F.makeItem({ name: 'Bread', basis: 'serving', amount: 2, per: { calories: 80, protein: '', carbs: 15, fat: 1 } });
  const day = F.totals([{ items: [a] }, { items: [b] }]);
  assert.deepEqual(day.values, { calories: 280, protein: 20, carbs: 38, fat: 2 });
  assert.equal(day.missing, true);
  assert.deepEqual(F.columnsFor([b]), { calories: 160, protein: 0, carbs: 30, fat: 2, nutrition_pending: true }, 'columns hold the known sums');
  const full = F.totals([{ items: [a] }]);
  assert.equal(full.missing, false);
  const nothing = F.totals([{ items: [F.makeItem({ name: 'Apple', basis: 'serving', amount: 1, per: {} })] }]);
  assert.deepEqual(nothing.values, { calories: null, protein: null, carbs: null, fat: null }, 'only unknown foods: unknown, not 0');
  assert.deepEqual(F.totals([]).values, { calories: 0, protein: 0, carbs: 0, fat: 0 }, 'nothing eaten is a real 0');
  assert.equal(nothing.missing, true, 'food logged without values is flagged');
});

test('food log: older meals keep their columns; a pending recipe counts as unknown', () => {
  assert.deepEqual(F.mealMacros({ items: [{ name: 'x', calories: 5 }], calories: 655, protein: 68, carbs: 50, fat: 20 }).values, { calories: 655, protein: 68, carbs: 50, fat: 20 });
  const pend = F.mealMacros({ items: [], nutrition_pending: true, calories: 0, protein: 0, carbs: 0, fat: 0 });
  assert.equal(pend.missing, true);
  assert.equal(pend.values.calories, null);
  assert.equal(F.rowOf('preworkout'), 'snack', 'pre-workout entries show under Snacks');
  assert.equal(F.rowOf('dinner'), 'dinner');
});

test('food log: bars clamp at 100 %, no target → no bar', () => {
  assert.equal(F.barPct(3400, 2800), 100);
  assert.equal(F.barPct(1400, 2800), 50);
  assert.equal(F.barPct(10, null), null);
  assert.equal(F.barPct(10, 0), null);
});

test('saved products: reuse an identical product, keep a changed formulation as a new version', () => {
  const saved = [{ id: 's1', name: 'Protein Yogurt', basis: '100g', calories: 60, protein: 10, carbs: 4, fat: 0 }];
  assert.equal(F.findSaved(saved, { name: ' protein  yogurt', basis: '100g', calories: 60, protein: 10, carbs: 4, fat: 0 })?.id, 's1');
  assert.equal(F.findSaved(saved, { name: 'Protein Yogurt', basis: '100g', calories: 65, protein: 10, carbs: 4, fat: 0 }), null);
  assert.equal(F.findSaved(saved, { name: 'Protein Yogurt', basis: 'serving', calories: 60, protein: 10, carbs: 4, fat: 0 }), null);
  assert.equal(F.searchByName([{ name: 'Oats', name_he: 'שיבולת שועל' }, { name: 'Rice' }], 'שועל').length, 1);
});

test('nutrition label: kJ only is converted, an unreadable value keeps the label incomplete', () => {
  const v = F.labelValues({ name: 'Bar', basis: '100g', energy_kcal: null, energy_kj: 1674, protein_g: 20, carbs_total_g: 40, fat_total_g: 15 });
  assert.equal(v.per.calories, 400);
  assert.equal(v.complete, true);
  const u = F.labelValues({ name: 'Milk', basis: '100ml', energy_kcal: 64, protein_g: null, carbs_total_g: 4.8, fat_total_g: 3 });
  assert.equal(u.complete, false);
  assert.equal(u.per.protein, null, 'never guessed');
  assert.equal(F.labelValues({ basis: 'per pack', energy_kcal: 1, protein_g: 1, carbs_total_g: 1, fat_total_g: 1 }).complete, false, 'unknown basis is incomplete');
});

test('customize a recipe: verified records only, original untouched, nothing changed returns the recipe itself', () => {
  const db = new Map([
    ['chicken-breast', { key: 'chicken-breast', status: 'verified', per_100g: { raw: { calories: 120, protein: 22.5, carbs: 0, fat: 2.62 } } }],
    ['mystery', { key: 'mystery', status: 'pending', per_100g: { raw: { calories: 100, protein: 1, carbs: 1, fat: 1 } } }],
  ]);
  const r = { servings: 4, nutrition_status: 'verified', per_serving: { calories: 600, protein: 55, carbs: 85, fat: 8, fiber: 2 },
    ingredients: [{ ingredient: 'chicken-breast', amount: 880, unit: 'g', state: 'raw' }, { ingredient: 'mystery', amount: 100, unit: 'g', state: 'raw' },
      { ingredient: 'chicken-breast', amount: 2, unit: 'tbsp', state: 'raw' }] };
  const same = N.customizeRecipe(r, {}, db);
  assert.equal(same.recipe, r); assert.equal(same.changed, false);
  const c = N.customizeRecipe(r, { 0: 1040 }, db); // +160 g for 4 servings = +40 g a serving
  assert.equal(c.changed, true); assert.equal(c.pending, false);
  assert.equal(c.recipe.per_serving.calories, 648); assert.equal(c.recipe.per_serving.protein, 64);
  assert.equal(c.recipe.ingredients[0].original, 880);
  assert.equal(r.ingredients[0].amount, 880); assert.equal(r.per_serving.calories, 600);
  assert.equal(N.customizeRecipe(r, { 1: 150 }, db).pending, true, 'an unverified ingredient record → pending');
  assert.equal(N.customizeRecipe(r, { 2: 3 }, db).pending, true, 'tbsp has no verified conversion → pending');
  const pend = N.customizeRecipe({ ...r, nutrition_status: 'pending' }, { 0: 1040 }, db);
  assert.equal(pend.pending, true); assert.equal(pend.recipe.per_serving.calories, null);
});

test('shopping: one combined list, servings applied once, compatible units summed, raw and cooked apart', () => {
  const db = new Map([['rice', { key: 'rice', status: 'verified', aisle: 'grains', per_100g: { raw: { calories: 365, protein: 7, carbs: 80, fat: 1 } } }],
    ['oil', { key: 'oil', status: 'pending', aisle: 'pantry' }]]);
  const a = { id: 'a', name: 'A', servings: 4, ingredients: [
    { ingredient: 'rice', name: 'Rice', amount: 440, unit: 'g', state: 'dry' },
    { ingredient: 'oil', name: 'Olive oil', amount: 2, unit: 'tbsp', state: 'as_sold' },
    { ingredient: 'rice', name: 'Rice', amount: 300, unit: 'g', state: 'cooked' }] };
  const b = { id: 'b', name: 'B', servings: 1, ingredients: [
    { ingredient: 'rice', name: 'Rice', amount: 100, unit: 'g', state: 'dry' },
    { ingredient: 'oil', name: 'Olive oil', amount: 1, unit: 'tsp', state: 'as_sold' }] };
  const items = SH.generateItems([{ recipe: a, servings: 6 }, { recipe: b, servings: 3 }], db);
  const dry = items.find((x) => x.gen_key === 'rice|dry|mass');
  assert.equal(dry.amount, 660 + 300, 'rice dry: 440×6/4 + 100×3');
  assert.equal(dry.sources.length, 2);
  assert.ok(items.find((x) => x.gen_key === 'rice|cooked|mass'), 'cooked rice is its own line (no unverified yield conversion)');
  const oil = items.find((x) => x.gen_key === 'oil|as_sold|volume');
  assert.equal(oil.unit, 'tbsp'); assert.equal(oil.amount, 3 + 1, '2 tbsp×6/4 = 3 tbsp, + 3 tsp = 1 tbsp');
  assert.equal(items.length, 3);
  // customized amounts per entry: the same recipe twice stays two separate selections, summed once each
  const twice = SH.generateItems([{ recipe: b, servings: 1 }, { recipe: b, servings: 1, amounts: { 0: 150 } }], db);
  assert.equal(twice.find((x) => x.gen_key === 'rice|dry|mass').amount, 250);
});

test('shopping: regenerating keeps ticks, manual items and edited amounts; removes only untouched lines', () => {
  const gen = (k, amount) => ({ gen_key: k, name: k, amount, unit: 'g', plan_amount: amount, checked: false, manual: false, edited: false, sources: [] });
  const existing = [
    { id: 1, ...gen('rice|dry|mass', 960) },
    { id: 2, ...gen('chicken|raw|mass', 880), checked: true },
    { id: 3, ...gen('oats|raw|mass', 200), amount: 250, edited: true },
    { id: 4, name: 'Coffee', manual: true, gen_key: '', amount: null, checked: false },
    { id: 5, ...gen('beans|raw|mass', 100) },
    { id: 6, ...gen('salt|as_sold|mass', 5), checked: true },
  ];
  const next = [gen('rice|dry|mass', 1100), gen('chicken|raw|mass', 1320), gen('oats|raw|mass', 300), gen('eggs|raw|unit:', 6)];
  const r = SH.reconcile(existing, next);
  const by = (id) => r.keep.find((x) => x.id === id);
  assert.equal(by(1).amount, 1100);
  assert.equal(by(2).checked, true); assert.equal(by(2).amount, 1320);
  assert.equal(by(3).amount, 250, 'edited amount kept'); assert.equal(by(3).plan_amount, 300, 'and the new plan shown beside it');
  assert.equal(r.keep.some((x) => x.id === 4), false, 'manual items are not touched at all (not in keep, not removed)');
  assert.deepEqual(r.remove, [5], 'only the untouched line the plan no longer needs is removed');
  assert.ok(by(6), 'a ticked line the plan no longer needs stays');
  assert.equal(r.added, 1); assert.equal(r.kept, 2);
});

test('shopping: duplicate is independent and unticked; copy text and practical amounts; PLAN AHEAD by program week', () => {
  const its = [{ id: 1, list_id: 'L', name: 'Rice', amount: 960, unit: 'g', aisle: 'grains', checked: true, created_at: 'x' },
    { id: 2, list_id: 'L', name: 'Oil', amount: 1.5, unit: 'tbsp', aisle: 'pantry', checked: false }];
  const d = SH.duplicateItems(its, 'M');
  assert.ok(d.every((x) => !('id' in x) && x.list_id === 'M' && x.checked === false && !('created_at' in x)));
  assert.equal(its[0].checked, true, 'the source list is not changed');
  assert.equal(SH.practical(1.5, 'tbsp'), '1½'); assert.equal(SH.practical(0.25, 'cup'), '¼'); assert.equal(SH.practical(959.6, 'g'), '960');
  const txt = SH.listText('Week', its, (k) => k, (x) => x.name);
  assert.equal(txt, 'Week\n\n*grains_pantry*\n✓ Rice — 960 g\n☐ Oil — 1½ tbsp');
  assert.equal(SH.departmentOf('produce'), 'produce'); assert.equal(SH.departmentOf('pantry'), 'grains_pantry'); assert.equal(SH.departmentOf('x'), 'other');
  assert.equal(SH.planAheadFor(1)[0], 'Plan with intention. Live with flexibility.');
  assert.equal(SH.planAheadFor(7)[0], SH.planAheadFor(1)[0]);
  assert.equal(SH.planAheadFor(12)[0], 'Small preparations. Sustainable habits.');
  assert.equal(SH.planAheadFor(null), null); assert.equal(SH.planAheadFor(0), null);
});

test('weekly nutrition focus: approved order by program week, nothing when the week is unknown', () => {
  const lines = Array.from({ length: 12 }, (_, i) => F.focusFor(i + 1).en);
  assert.deepEqual(lines.slice(0, 3), ['Better awareness. Better choices. Lasting habits.', "Today's awareness is tomorrow's independence.", 'Track to understand, not to restrict.']);
  for (const w of [1, 4, 7, 10]) assert.equal(F.focusFor(w).he, 'מודעות טובה יותר, בחירות טובות יותר, הרגלים שנשארים.');
  for (const w of [2, 5, 8, 11]) assert.equal(F.focusFor(w).en, "Today's awareness is tomorrow's independence.");
  for (const w of [3, 6, 9, 12]) assert.equal(F.focusFor(w).he, 'תעד כדי להבין, לא כדי להגביל.');
  assert.equal(F.focusFor(null), null);
  assert.equal(F.focusFor(0), null);
});

test('household: natural fractions', () => {
  assert.deepEqual([0.5, 0.25, 1 / 3, 2 / 3, 0.75, 1.5, 2.5, 3, 0.125, 0.04, 0].map(HH.fraction), ['½', '¼', '⅓', '⅔', '¾', '1½', '2½', '3', '⅛', '⅛', '0']);
});
test('household: unit names, plurals, Hebrew', () => {
  assert.equal(HH.householdText(0.5, 'cup'), '½ cup');
  assert.equal(HH.householdText(2.5, 'cup'), '2½ cups');
  assert.equal(HH.householdText(3, 'piece', 'he'), '3 יחידות');
  assert.equal(HH.householdText(1, 'slice', 'he'), '1 פרוסה');
  assert.equal(HH.householdText(2, 'tbsp', 'he'), '2 כפות');
  assert.equal(HH.householdText(0.25, 'tsp', 'he'), '¼ כפית');
  assert.equal(HH.householdText(2, 'square'), '2 small squares');
});
test('household: steps never go below 0; eggs move by whole pieces', () => {
  assert.equal(HH.stepAmount(0.25, 'piece', 'avocado', -1), 0);
  assert.equal(HH.stepAmount(0, 'piece', 'avocado', 1), 0.5);
  assert.equal(HH.stepAmount(3, 'piece', 'eggs', 1), 4);
  assert.equal(HH.stepAmount(0.5, 'cup', 'skyr', 1), 0.75);
  assert.equal(HH.stepAmount(1, 'slice', 'bread', -1), 0);
});
test('household: every breakfast total = sum of its ingredient lines; nothing in grams shown', () => {
  const file = JSON.parse(readFileSync(new URL('../data/recipes.json', import.meta.url), 'utf8'));
  const bf = file.recipes.filter((r) => r.tags?.includes('breakfast-collection'));
  assert.equal(bf.length, 10);
  for (const r of bf) {
    assert.ok(HH.isEstimated(r), r.key);
    assert.ok(r.ingredients.every((i) => HH.isHouseholdUnit(i.unit)), r.key);
    const t = HH.recipeTotals(r);
    // Lines updated from an approved label (household.source) no longer match the handoff's totals.
    if (!r.ingredients.some((i) => i.household.source)) for (const [k, h] of [['calories', 'kcal'], ['protein', 'protein_g'], ['carbs', 'carbs_g'], ['fat', 'fat_g']]) assert.ok(Math.abs(t[k] - r.handoff_totals[h]) < 0.06, `${r.key} ${k} ${t[k]} vs ${r.handoff_totals[h]}`);
    const n = N.recipeNutrition(r, 2);
    assert.ok(n.estimated && !n.pending && Math.abs(n.values.calories - Math.round(t.calories * 20) / 10) < 0.11, r.key);
  }
});

test('set suggestions: carry the previous set; pyramid and back-off follow their instruction; nothing invented', () => {
  const straight = { method: 'straight' }, pyr = { method: 'pyramid' }, tb = { method: 'top_backoff' };
  assert.equal(P.suggestWeight(straight, 0, { history: [60, 60, 57.5] }), 60, 'set 1 = same set last time');
  assert.equal(P.suggestWeight(straight, 0, { history: [], prescribed: 40 }), 40, 'no history: prescribed weight');
  assert.equal(P.suggestWeight(straight, 0, {}), null, 'nothing known: no suggestion');
  assert.equal(P.suggestWeight(straight, 2, { prevWeight: 62.5, history: [60, 60, 57.5] }), 62.5, 'later set = the set before it, not last time');
  assert.equal(P.suggestWeight(straight, 1, { prevWeight: null, history: [60, 55] }), 55, 'set before unknown: last time');
  assert.equal(P.suggestWeight(pyr, 1, { prevWeight: 60, history: [60] }), null, 'pyramid: increase → not copied; no history → athlete chooses');
  assert.equal(P.suggestWeight(pyr, 1, { prevWeight: 60, history: [60, 70] }), 70, 'pyramid: last time for that set');
  assert.equal(P.suggestWeight(tb, 1, { topWeight: 100 }), 87.5, 'back-off 1 = top − 12.5%');
  assert.equal(P.suggestWeight(tb, 1, { topWeight: 82.5 }), 72.5, '82.5 × 0.875 = 72.2 → 72.5 kg');
  assert.equal(P.suggestWeight(tb, 1, { topWeight: null, history: [100, 87.5] }), null, 'no top weight today: no back-off guess');
  assert.equal(P.suggestWeight(tb, 2, { prevWeight: 87.5 }), 87.5, 'back-off 2 = back-off 1 ("maintain")');
  assert.equal(P.suggestReps('8', 0), 8, 'exact target');
  assert.equal(P.suggestReps('6–8', 0, {}), 6, 'range, nothing known: bottom of range');
  assert.equal(P.suggestReps('6–8', 0, { historyReps: 7 }), 7, 'range: last time');
  assert.equal(P.suggestReps('6–8', 1, { prevReps: 8, prevTarget: '6–8', historyReps: 6 }), 8, 'range: previous set with the same target');
  assert.equal(P.suggestReps('6–8', 1, { prevReps: 4, prevTarget: '3–5' }), 6, 'different target (top → back-off): not copied');
  assert.equal(P.suggestReps('', 1, {}), null, 'no target, nothing known: empty');
});

test('widget summary: today as shown on Home, in the athlete language; nothing sent without the Android bridge', () => {
  const todays = [
    { template: { kind: 'strength', name: 'Upper Body' }, session: { status: 'completed' }, date: '2026-12-14' },
  ];
  setLang('en');
  const en = widgetSummary({ date: '2026-12-14', lang: 'en', todays, eaten: { calories: 1240.4, protein: 96 }, targets: { calories: 2800, protein: 180 }, ml: 1500, waterTarget: 3000 });
  assert.equal(en.workout, 'Upper Body · ' + en.workout.split(' · ')[1]);
  assert.equal(en.kcal, '1,240 / 2,800 kcal'); assert.equal(en.kcalPct, 44);
  assert.equal(en.protein, '96 / 180 g'); assert.equal(en.water, '1.5 / 3.0 L'); assert.equal(en.waterPct, 50);
  assert.equal(en.dir, 'ltr');
  // No targets: show what was eaten, no made-up target or percentage.
  const none = widgetSummary({ date: '2026-12-14', lang: 'en', todays: [], eaten: { calories: 0, protein: 0 }, targets: null, ml: 0, waterTarget: 0 });
  assert.equal(none.kcal, '0 kcal'); assert.equal(none.kcalPct, 0); assert.equal(none.workout, 'Nothing scheduled today.');
  setLang('he');
  const he = widgetSummary({ date: '2026-12-14', lang: 'he', todays: [], eaten: { calories: 3000, protein: 10 }, targets: { calories: 2800, protein: 180 }, ml: 500, waterTarget: 3000 });
  assert.equal(he.dir, 'rtl'); assert.equal(he.kcalPct, 100); assert.ok(he.kcal.endsWith('קק״ל')); assert.equal(he.stale, 'פתח את האפליקציה לעדכון');
  setLang('en');
  assert.equal(pushWidget({ date: '2026-12-14', lang: 'en', todays: [] }), false); // a browser has no bridge
  let got = null; globalThis.window = { CoachTalyaWidget: { update: (j) => { got = JSON.parse(j); } } };
  assert.equal(pushWidget({ date: '2026-12-14', lang: 'en', todays, eaten: {}, targets: {}, ml: 0, waterTarget: 0 }), true);
  assert.equal(got.v, 1); assert.equal(got.date, '2026-12-14');
  globalThis.window = { CoachTalyaWidget: { update: () => { throw new Error('bridge gone'); } } };
  assert.equal(pushWidget({ date: '2026-12-14', lang: 'en', todays: [] }), false); // never breaks Home
  delete globalThis.window;
});

test('quick widget actions: only the four known actions, water lands on Home, meal/scan open the meal entry', () => {
  for (const ok of ['quick-water-250', 'quick-water-500', 'quick-meal', 'quick-scan']) assert.ok(QUICK.test(ok), ok);
  for (const bad of ['quick-water-5000', 'quick-water-', 'quick-delete', 'quick-meal?x', 'today']) assert.ok(!QUICK.test(bad), bad);
  assert.deepEqual(quickPlan('water-250'), { hash: '#today', water: 250 });
  assert.deepEqual(quickPlan('water-500'), { hash: '#today', water: 500 });
  assert.deepEqual(quickPlan('meal'), { hash: '#nutrition?add=1', water: 0 });
  assert.deepEqual(quickPlan('scan'), { hash: '#nutrition?add=1&way=scan', water: 0 });
  appSettings.lang = 'he';
  const w = widgetSummary({ date: '2026-12-14', lang: 'he', todays: [] });
  assert.equal(w.quickMeal, 'ארוחה'); assert.equal(w.quickScan, 'סריקה'); assert.equal(w.ml, 'מ״ל');
  appSettings.lang = 'en';
});

console.log(`\n${passed} unit tests passed`);
