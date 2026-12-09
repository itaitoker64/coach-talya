// Unit tests for the pure calculation modules. Run: node tests/unit.mjs
import assert from 'node:assert/strict';
import * as N from '../js/nutrition-logic.js';
import * as W from '../js/wearables.js';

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

console.log(`\n${passed} unit tests passed`);
