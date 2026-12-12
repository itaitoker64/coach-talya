// End-to-end check in a phone-sized Chromium. Runs the app in local mode (config.js served with no
// Supabase key) and with /api/ai stubbed, so it needs neither Supabase nor a Gemini key.
// Run: node tests/e2e.cjs            (screenshots go to $SHOTS or ./tests/shots)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

function serve() {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(ROOT, p === '/' ? 'index.html' : p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return void res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(0, () => r(server)));
}

const WEEKDAY_WORKOUT = ['Upper Body', 'Speed & Anaerobic', 'Recovery', 'Lower Body', 'Aerobic Endurance', 'Recovery', 'Hybrid'];

const REPLIES = {
  meal: { usable: true, name: 'Thai basil chicken', note: 'Oil amount is a guess.', items: [
    { name: 'Chicken breast', grams: 200, calories: 330, protein: 62, carbs: 0, fat: 7 },
    { name: 'Rice', grams: 250, calories: 325, protein: 6, carbs: 70, fat: 1 },
  ] },
  body: (prev) => ({ usable: true, photo_problem: 'none', body_fat_pct: prev ? 19 : 20, body_fat_low: 17, body_fat_high: 23, muscularity: 4, confidence: 'medium',
    summary: 'Good shoulder development.', regions: [{ area: 'Waist', note: 'Some fat at the lower abdomen.' }],
    comparison: prev ? 'Waist looks slightly tighter.' : '' }),
};

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await serve();
  const base = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', (d) => d.accept());
  global.__page = page;
  global.__errors = errors;

  // Local mode: no Supabase key.
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = false;" }));
  const aiCalls = [];
  let bodyOverride = null; // a canned 'photos not usable' reply for one call
  await page.route('**/api/ai', async (route) => {
    const body = route.request().postDataJSON();
    const sys = body.systemInstruction.parts[0].text;
    const hasPrev = body.contents[0].parts.some((p) => p.text && p.text.startsWith('Previous photos'));
    const kind = sys.includes('meal photo') ? 'meal' : 'body';
    aiCalls.push(kind);
    const reply = kind === 'body' ? (bodyOverride || REPLIES.body(hasPrev)) : REPLIES[kind];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }) });
  });

  // Phase 2 fixtures: one TEST recipe and two TEST ingredient values, so the calculators can be exercised.
  // These values exist only inside this test — the real content files keep them pending.
  const realRecipes = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/recipes.json'), 'utf8'));
  realRecipes.recipes.push({ key: 'test-chicken-rice', category: 'lunch', name: 'TEST chicken & rice', name_he: 'בדיקה עוף ואורז', status: 'approved',
    nutrition_status: 'verified', servings: 4, prep_min: 15, cook_min: 30, meal_prep: true, fridge_days: 4, freezer_ok: true, freezer_months: 3,
    ingredients: [
      { ingredient: 'chicken-breast', name: 'Chicken breast', name_he: 'חזה עוף', amount: 880, unit: 'g', state: 'raw', carb_portion: false },
      { ingredient: 'rice', name: 'Rice', name_he: 'אורז', amount: 440, unit: 'g', state: 'dry', carb_portion: true }],
    steps: ['Cook.'], per_serving: { calories: 600, protein: 55, carbs: 85, fat: 8, fiber: 2 } });
  await page.route('**/data/recipes.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(realRecipes) }));
  const realIngs = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/ingredients.json'), 'utf8'));
  const rice = realIngs.ingredients.find((i) => i.key === 'rice');
  Object.assign(rice, { status: 'verified', cooked_yield: 2.8, per_100g: { raw: { calories: 360, protein: 7, carbs: 79, fat: 0.6 }, cooked: null } });
  await page.route('**/data/ingredients.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(realIngs) }));
  const tcxFile = path.join(SHOTS, '_run.tcx');
  const t0 = new Date(); t0.setHours(7, 0, 0, 0);
  const iso = (s) => new Date(t0.getTime() + s * 1000).toISOString();
  fs.writeFileSync(tcxFile, `<?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities>
<Activity Sport="Running"><Id>${iso(0)}</Id>
<Lap StartTime="${iso(0)}"><TotalTimeSeconds>1500</TotalTimeSeconds><DistanceMeters>4800</DistanceMeters><AverageHeartRateBpm><Value>142</Value></AverageHeartRateBpm><Intensity>Active</Intensity>
<Track><Trackpoint><Time>${iso(1500)}</Time><HeartRateBpm><Value>150</Value></HeartRateBpm></Trackpoint></Track></Lap>
</Activity></Activities></TrainingCenterDatabase>`);

  const check = (cond, msg) => {
    if (!cond) throw new Error('FAILED: ' + msg);
    console.log('ok -', msg);
  };
  const shot = (name) => page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true });
  const text = (sel) => page.locator(sel).first().textContent();
  const waitText = (sel, s) => page.waitForFunction(([q, x]) => [...document.querySelectorAll(q)].some((e) => e.textContent.includes(x)), [sel, s], { timeout: 5000 });

  // Real photo for the pickers.
  await page.goto(base + '/');
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 600; c.height = 800;
    const g = c.getContext('2d');
    g.fillStyle = '#c96'; g.fillRect(0, 0, 600, 800); g.fillStyle = '#fff'; g.fillRect(150, 200, 300, 400);
    return c.toDataURL('image/png').split(',')[1];
  });
  const photo = path.join(SHOTS, '_photo.png');
  fs.writeFileSync(photo, Buffer.from(png, 'base64'));
  const png2 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 600; c.height = 800;
    const g = c.getContext('2d');
    g.fillStyle = '#6a9'; g.fillRect(0, 0, 600, 800); g.fillStyle = '#222'; g.fillRect(250, 100, 120, 650);
    return c.toDataURL('image/png').split(',')[1];
  });
  const photo2 = path.join(SHOTS, '_photo2.png');
  fs.writeFileSync(photo2, Buffer.from(png2, 'base64'));
  await page.evaluate(() => localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: 'en' })));
  await page.reload();

  // --- onboarding
  await page.locator('#welcome-form').waitFor();
  check(true, 'first run shows program setup');
  await page.fill('#welcome-form [name=display_name]', 'Test');
  await page.selectOption('#welcome-form [name=sex]', 'male');
  await page.fill('#welcome-form [name=height_cm]', '178');
  await shot('01-welcome');
  await page.click('#welcome-form button[type=submit]');
  await page.locator('a.card[href="#progress"] .section-head .small').waitFor();
  check((await text('a.card[href="#progress"] .section-head .small')).includes('Week 1 of 12 · Foundation'), 'Today shows week 1 of 12 and the Foundation phase');
  const wd = await page.evaluate(() => new Date().getDay());
  check((await text('.workout-card b')).includes(WEEKDAY_WORKOUT[wd]), `today's workout is ${WEEKDAY_WORKOUT[wd]}`);
  check((await text('.macro.calories b')).includes('0 / 2800'), 'nutrition targets loaded (2800 kcal, provisional)');

  // An account with no targets row (program set up before targets were seeded) gets the provisional ones back.
  await page.evaluate(async () => {
    const data = await import('/js/data.js');
    for (const r of await data.list('nutrition_targets', {})) await data.remove('nutrition_targets', r.id);
  });
  await page.reload();
  await page.locator('.macro.calories b').waitFor();
  check((await text('.macro.calories b')).includes('0 / 2800'), 'missing targets are re-seeded from the program (provisional)');
  await page.click('a[data-route=nutrition]');
  await page.locator('#targets-form').waitFor({ state: 'attached' });
  check(!(await page.locator('#targets-form').isVisible()), 'targets edit form stays hidden until asked');
  await page.click('a[data-route=today]');
  await page.locator('.water-row').waitFor();

  // --- water & weight
  await page.locator('.water-row .add-water[data-ml="500"]').click();
  await waitText('.water-label', '0.50');
  check(true, 'water +500 ml');
  // Weight is logged in Progress → Measurements (Quick Actions left Home in the correction stage).
  await page.evaluate(() => (location.hash = '#progress-details'));
  await page.locator('#w-form').waitFor();
  await page.fill('#w-form [name=v]', '90');
  await page.click('#w-form button');
  await waitText('main', '90');
  await page.click('a[data-route=today]');
  await page.locator('.water-row').waitFor();
  check(true, 'weight recorded in Progress → Measurements');
  await shot('02-today');

  // --- Training week
  await page.click('a[data-route=training]');
  await page.locator('.day-row').first().waitFor();
  check((await page.locator('.day-row').count()) === 7, 'week view has 7 days');
  check((await page.locator('.day-row').nth(0).textContent()).includes('Upper Body'), 'Sunday is Upper Body');
  check((await page.locator('.day-row').nth(1).textContent()).includes('Speed & Anaerobic'), 'Monday is Speed & Anaerobic');
  check((await page.locator('details.phase').count()) === 3, 'three phases listed');
  await shot('03-training');

  // --- Stage 02: the week view opens a workout without starting it
  const sessionsBeforeOpen = await page.evaluate(async () => (await (await import('/js/data.js')).list('workout_sessions', {})).length);
  await page.locator('.day-row').nth(0).locator('a.week-row').click();
  await page.waitForURL(/#workout\?w=/);
  await page.waitForTimeout(800);
  check(await page.evaluate(async () => (await (await import('/js/data.js')).list('workout_sessions', {})).length) === sessionsBeforeOpen,
    'opening a workout from the week creates no session (nothing starts until "Start workout")');
  await page.click('a[data-route=training]');
  await page.locator('.day-row').first().waitFor();

  // --- SETUP, not a UI test: the old session screens (strength logger, in-session move, run timer) were replaced by the
  // approved Stage 03–05 screens in the baseline (9e4493e); their UI tests belong to those stages. The same state is made
  // here through the app's own data functions so the later checks (week view, progress, analytics) still run.
  const wkDates = await page.evaluate(() => {
    const d = new Date(); const sun = new Date(d); sun.setDate(d.getDate() - d.getDay());
    const iso = (x) => new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const at = (n) => { const x = new Date(sun); x.setDate(sun.getDate() + n); return iso(x); };
    return { sun: at(0), mon: at(1), wed: at(3), fri: at(5) };
  });
  await page.evaluate(async (D) => {
    const data = await import('/js/data.js');
    const P = await import('/js/program.js');
    const { ctx } = await import('/js/ctx.js');
    const b = ctx.bundle;
    const itemOn = async (date, name) => ((await P.itemsByDate(b, date, date)).get(date) || []).find((i) => i.template?.name === name);
    // Upper Body done: bench top set 60×8 @2 and one warm-up set 40×10 (warm-up excluded from history).
    const up = await itemOn(D.sun, 'Upper Body');
    const s = await P.setStatus(up, 'completed');
    const blocks = b.blocks.filter((x) => x.workout_id === up.template.id && x.kind === 'main').map((x) => x.id);
    const bench = b.prescriptions.find((p) => blocks.includes(p.block_id) && /bench/i.test(b.exercises.find((e) => e.id === p.exercise_id)?.name || ''));
    await data.save('set_logs', { session_id: s.id, prescription_id: bench.id, exercise_id: bench.exercise_id, exercise_name: 'Bench Press', set_index: 0, is_warmup: false, weight: 60, reps: 8, rir: 2, done: true });
    await data.save('set_logs', { session_id: s.id, prescription_id: bench.id, exercise_id: bench.exercise_id, exercise_name: 'Bench Press', set_index: 1, is_warmup: true, weight: 40, reps: 10, rir: null, done: true });
    // Lower Body moved from Wednesday to Friday.
    await P.reschedule(await itemOn(D.wed, 'Lower Body'), D.fri);
    // Monday intervals done, with six interval paces.
    const run = await itemOn(D.mon, 'Speed & Anaerobic');
    const rs = await P.setStatus(run, 'completed');
    await data.save('workout_sessions', { ...rs, run_log: { intervals: ['4:40', '4:36', '4:38', '4:33', '4:41', '4:45'].map((pace) => ({ pace })) } });
    return (await data.list('workout_sessions', {})).map((x) => `${x.workout_name}:${x.status}:${x.original_date}->${x.scheduled_date}`);
  }, wkDates).then((r) => console.log('setup sessions:', JSON.stringify(r)));
  await page.reload();
  await page.locator('.day-row').nth(0).locator('.status-pill.completed').waitFor();
  check(true, 'Upper Body shows Done in the week view');
  check(!(await page.locator('.day-row').nth(3).textContent()).includes('Lower Body'), 'Lower Body no longer on Wednesday');
  check((await page.locator('.day-row').nth(5).textContent()).includes('Lower Body') && (await page.locator('.day-row').nth(5).textContent()).includes('moved from'),
    'Lower Body now on Friday, marked as moved');
  check((await page.locator('.day-row a.week-row').count()) === 7, 'still one row per workout after the move (no duplicate)');
  check((await text('.week-progress')).includes('2 of 5'), 'week progress 2 of 5: recovery days not counted, the moved workout counted once');
  check((await page.locator('.week-segments span').count()) === 5 && (await page.locator('.week-segments span.done').count()) === 2, 'five segments, two filled');

  // --- Edit the program (solo athlete may edit): give Bench a prescription in the plan editor
  await page.locator('.list-row', { hasText: 'Upper Body' }).click();
  await page.locator('.pres').first().waitFor();
  const presIdx = await page.locator('.pres').evaluateAll((els) => els.findIndex((e) => /Bench/.test(e.textContent) && !/ramp|warm/i.test(e.textContent)));
  const pres = page.locator('.pres').nth(presIdx);
  for (const [f, v] of [['sets', '3'], ['reps', '5'], ['rest_sec', '150']]) {
    await pres.locator(`[data-f=${f}]`).fill(v);
    await pres.locator(`[data-f=${f}]`).dispatchEvent('change');
  }
  await page.waitForTimeout(300);
  const saved = await page.evaluate(async () => {
    const data = await import('/js/data.js');
    return (await data.list('exercise_prescriptions', {})).some((p) => p.sets === 3 && p.reps === '5' && p.rest_sec === 150);
  });
  check(saved, 'plan editor saves the edited prescription');
  await shot('06-plan-editor');

  // --- Nutrition
  await page.click('a[data-route=nutrition]');
  await page.locator('#todays-meals').waitFor();
  check((await page.locator('.status-chip.provisional').count()) >= 1, 'targets marked provisional');
  // Stage 07: no whole-meal photo entry on Nutrition Today; a manual entry stands in for the old AI meal.
  await page.locator('.add-row[data-row=lunch]').click();
  await page.click('#e-ways [data-way=manual]');
  await page.fill('#mf-name', 'TEST lunch');
  await page.selectOption('#mf-basis', 'serving');
  for (const [k, v] of [['calories', '655'], ['protein', '68'], ['carbs', '50'], ['fat', '20']]) await page.fill(`#manual-form [name=${k}]`, v);
  await page.fill('#mf-amount', '1');
  await page.click('#mf-add');
  await page.locator('.meal-row[data-row=lunch] .logged-meal').waitFor();
  check((await text('.meal-row[data-row=lunch] .meal-toggle')).includes('655'), 'manual meal 655 kcal in the lunch row');
  check((await text('.macro.protein b')).includes('68 / 180'), 'protein counted against 180 g');
  await page.click('#edit-targets');
  await page.fill('#targets-form [name=protein]', '190');
  await page.click('#targets-form button');
  await waitText('.macro.protein b', '68 / 190');
  check(true, 'editing targets creates new targets from today');
  check((await page.locator('.macro .bar i').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor))).every((c) => c !== 'rgb(248, 113, 113)'), 'no red food indicators');
  await shot('07-nutrition');

  // --- Phase 2: recipe library (test recipe with values, injected below — never shipped)
  await page.click('a[data-route=nutrition]');
  await page.click('.subnav a[href="#recipes"]');
  await page.locator('.recipe-row').first().waitFor();
  check((await page.locator('.recipe-row').count()) === realRecipes.recipes.length, `library has the ${realRecipes.recipes.length - 1} recipes from the content file + the test recipe`);
  await page.click('.chip[href="#recipes?f=breakfast"]');
  const nBreakfast = realRecipes.recipes.filter((r) => r.category === 'breakfast').length;
  await page.waitForFunction((n) => document.querySelectorAll('.recipe-row').length === n, nBreakfast);
  check(true, `${nBreakfast} breakfast recipes`);
  await page.click('.chip[href="#recipes?f=all"]');
  await page.locator('.recipe-row a', { hasText: 'Homemade Burger' }).first().click();
  await page.locator('#rc-facts').waitFor();
  check((await page.locator('.pending', { hasText: 'Ingredients coming from the coach' }).count()) === 1, 'recipe without content says ingredients are coming, nothing invented');
  check((await text('main')).includes('pending coach approval'), 'missing nutrition marked pending coach approval');
  await page.goto(base + '/#recipes');
  await page.locator('.recipe-row a', { hasText: 'TEST chicken' }).click();
  await page.locator('#rc-facts').waitFor();
  check((await text('.ing-list')).includes('880 g'), 'test recipe shows 880 g chicken for 4 servings');
  await page.click('#sv-plus'); await page.click('#sv-plus');
  await waitText('.ing-list', '1320 g');
  check((await text('.ing-list')).includes('660 g'), 'scaling 4 → 6 servings: chicken 1320 g, rice 660 g');
  check((await text('main')).includes('Total for 6'), 'totals shown for the scaled servings');
  await page.click('#fav');
  await page.locator('#fav.on').waitFor();
  check(true, 'recipe marked favorite');
  await page.click('#to-shop');
  await page.click('#rc-add-meals'); // Stage 08: amount, meal and date are confirmed first (1 serving, lunch, today)
  await page.click('#rl-confirm');
  await page.waitForTimeout(200);
  await shot('20-recipe');

  // --- recipe "Add to Shopping List" (6 servings) went to a list; Stage 09 meal prep: 4 servings of the same recipe
  await page.goto(base + '/#lists');
  await page.locator('.list-card').first().waitFor();
  check((await page.locator('.list-card').count()) === 1, 'recipe added to a shopping list (one list created)');
  await page.goto(base + '/#prep-plan');
  await page.click('#add-more');
  await page.locator('#picker .pick-row', { hasText: 'TEST chicken' }).locator('.pick-add').click();
  await page.click('#pick-close');
  check(/1 recipes? · 4 servings/.test(await text('#prep-summary')), 'meal prep: the recipe at its 4 servings');
  await page.click('.prep-done summary');
  await page.click('#p-prepared');
  await page.goto(base + '/#meal-prep');
  await page.locator('.batch').first().waitFor();
  check((await text('.batch')).includes('4 / 4'), 'prepared batch with 4 portions');
  await page.click('.batch .b-eat');
  await waitText('.batch', '3 / 4');
  check(true, 'eating a portion logs it and leaves 3');
  await shot('21-meal-prep');

  // --- generated shopping list: one line per ingredient, by department
  await page.goto(base + '/#prep-plan');
  await page.locator('.prep-entry').first().waitFor();
  await page.click('#gen-list');
  await page.locator('.shop-item').first().waitFor();
  check((await page.locator('.shop-item', { hasText: 'Chicken breast' }).count()) === 1, 'same ingredient on one shopping line');
  check((await page.locator('.shop-item', { hasText: 'Chicken breast' }).textContent()).includes('880 g'), 'chicken 880 g for 4 servings');
  check((await page.locator('.shop-group').count()) >= 2, 'shopping list grouped by department');
  const riceLine = page.locator('.shop-item', { hasText: 'Rice' });
  check((await riceLine.count()) === 1 && (await riceLine.textContent()).includes('440 g'), 'rice 440 g dry on one line');
  await riceLine.locator('.s-check').check();
  await page.locator('#save-status', { hasText: 'Saved' }).waitFor();
  check(true, 'item ticked as purchased');
  await shot('22-shopping');
  check((await page.evaluate(async () => (await (await import('/js/data.js')).list('shopping_lists', {})).length)) === 2, 'the recipe list is kept beside the new one');

  // --- logged recipe meals count against targets
  await page.click('.subnav a[href="#nutrition"]');
  await page.locator('#todays-meals').waitFor();
  check((await page.locator('.logged-meal', { hasText: 'TEST chicken' }).count()) === 2, 'recipe and prepared portion both logged to today');
  check((await text('.macro.protein b')).startsWith('178 '), 'recipe protein counted: 68 + 55 + 55 = 178 g');

  // --- supplements: creatine needs coach + medical confirmation (managed on Measurements since Stage 07)
  check((await page.locator('#supplements').count()) === 0, 'no supplements card on Nutrition Today while none is active');
  await page.evaluate(() => (location.hash = '#progress-details'));
  await page.locator('#supplements .supp').first().waitFor();
  check((await text('#supplements')).includes('Needs confirmation'), 'creatine starts inactive, awaiting confirmation');
  check((await page.locator('#supplements .s-taken').count()) === 0, 'no adherence tracking before confirmation');
  await page.locator('#supplements .s-coach').check();
  await page.waitForTimeout(200);
  await page.locator('#supplements .s-med').check();
  await page.locator('#supplements .s-go').waitFor();
  const todayIso = await page.evaluate(() => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); });
  check((await page.inputValue('#supplements .s-start')) > todayIso, 'start date defaults to the planned week-5 date');
  await page.fill('#supplements .s-start', todayIso);
  await page.click('#supplements .s-go');
  await page.locator('#supplements .s-taken').waitFor();
  await page.click('#supplements .s-taken');
  await waitText('#supplements', 'Taken today');
  check(true, 'after both confirmations creatine starts and today is marked taken');
  await shot('23-supplements');

  // --- tools
  await page.evaluate(() => (location.hash = '#tools'));
  await page.locator('#fuel-results').waitFor();
  check((await text('#fuel-results')).includes('full meal recently'), 'fuel selector: just ate a full meal → no extra food needed');
  await page.fill('#since', '5');
  await page.locator('#since').dispatchEvent('change');
  await page.locator('.fuel-opt').first().waitFor();
  check((await page.locator('.fuel-opt').count()) >= 1, 'fuel selector lists options 5 h after a meal');
  await shot('24-fuel');
  await page.click('.chip[href="#tools?t=adjust"]');
  await page.locator('#adj-list').waitFor();
  await page.click('.chip[data-day=high]');
  await waitText('#adj-list', '140 g');
  check(true, 'fuel adjustment: high-demand day sets rice to 140 g dry per serving');
  await page.click('.chip[data-day=field]');
  await waitText('main', 'No portion set for this day type yet');
  check(true, 'field day has no approved portion: recipe unchanged, nothing invented');
  await page.click('.chip[href="#tools?t=portion"]');
  await page.locator('#pc-conv').waitFor();
  await page.selectOption('#pc-ing', 'rice');
  await page.fill('#pc-g', '100');
  await page.locator('#pc-g').dispatchEvent('change');
  await waitText('#pc-conv', '280 g');
  check(true, 'portion calculator: 100 g dry rice ≈ 280 g cooked');
  await page.click('.chip[href="#tools?t=sweat"]');
  await page.fill('#sweat-form [name=pre]', '80');
  await page.fill('#sweat-form [name=post]', '79');
  await page.fill('#sweat-form [name=fluid]', '0.5');
  await page.fill('#sweat-form [name=min]', '60');
  await page.click('#sweat-form button');
  await waitText('#sweat-out', '1.5 L/h');
  check(true, 'sweat rate 80 → 79 kg + 0.5 L in 60 min = 1.5 L/h');

  // --- guides
  await page.click('.subnav a[href="#guides"]'); // Stage 10: the Fuel & Learn hub; the field guides sit under Practical Tools
  await page.click('#area-tools');
  await page.click('.fl-links a[href="#guides?g=base"]');
  await page.locator('.hand-card').first().waitFor();
  check((await page.locator('.guide-section').count()) === 9, 'base & field guide has 9 sections (texts coming from the coach)');
  await page.click('.chip[href="#guides?g=emergency"]');
  await page.locator('.checklist input').first().check();
  await waitText('main', '1 of 9 packed');
  check(true, 'emergency checklist ticks are saved');
  await shot('25-guides');

  // --- watch file import + weekly report
  await page.click('a[data-route=progress]');
  await page.locator('#journey-hero').waitFor();
  check((await text('#journey-hero')).includes('Week 1 of 12') && (await text('#journey-hero h2')).includes('Foundation'), 'My journey: week 1 of 12, Foundation phase');
  check((await page.locator('#journey-roadmap .list-row').count()) === 3, 'roadmap lists the three phases');
  check((await page.locator('#journey-phase .journey-goal').count()) === 3 && (await page.locator('#journey-phase .status-chip.provisional').count()) === 3,
    'phase goals come from the program file, marked provisional');
  await page.locator('#journey-roadmap .list-row').nth(2).click();
  await waitText('#journey-phase', 'Bench Press Challenge');
  check(true, 'choosing a phase shows its goals');
  await shot('08a-journey');
  await page.click('.subnav a[href="#progress-details"]');
  await page.locator('#test-photos-only').waitFor();
  check(true, 'progress photos warn: test images only until secure storage');
  // Real photos switched on in config: the privacy note takes the warning's place. Then back, for the rest of the run.
  const configWith = (real) => async () => {
    await page.unroute('**/js/config.js');
    await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = ${real};` }));
    await page.reload();
  };
  await configWith(true)();
  await page.locator('#photo-privacy').waitFor();
  check((await page.locator('#test-photos-only').count()) === 0 && (await text('#photo-privacy')).includes('Google Gemini'),
    'real photos on: a privacy note (private storage, sent to Gemini) instead of the test-images warning');
  await shot('08b-photo-privacy');
  await configWith(false)();
  await page.locator('#test-photos-only').waitFor();
  await page.click('.subnav a[href="#progress-running"]');
  await page.locator('#watch-card #tcx-any').waitFor({ state: 'attached' });
  await page.locator('#tcx-any').setInputFiles(tcxFile);
  await page.locator('#watch-card .activity-list li').first().waitFor();
  check((await text('#watch-card .activity-list')).includes('File import'), 'imported activity is labelled with its source');
  await page.click('.subnav a[href="#checkin"]');
  await page.locator('#weekly-report').waitFor();
  await waitText('#weekly-report', 'This week for the coach');
  check(true, 'weekly coach report renders');
  check(await page.evaluate(async () => (await import('/js/ui.js')).lineChart([{ points: [{ x: 0, y: 80 }, { x: 10, y: 79 }] }], { markers: [{ x: 5, label: 'Creatine' }] }).includes('class="marker"')),
    'charts can carry a supplement start marker');

  // --- A workout already completed by hand still gets its watch recording linked (and only one).
  const linked = await page.evaluate(async () => {
    const data = await import('/js/data.js');
    const { ctx } = await import('/js/ctx.js');
    const P = await import('/js/program.js');
    const W = await import('/js/screens/watch.js');
    const d = new Date(); d.setDate(d.getDate() + 3); // inside the program (it starts today in this test)
    const day = d.toISOString().slice(0, 10);
    const [item] = (await P.itemsByDate(ctx.bundle, day, day)).get(day) || [];
    if (!item) return { skipped: true };
    const s = await P.ensureSession(item);
    await P.setStatus({ ...item, session: s }, 'completed');
    const sport = { run_easy: 'running', run_intervals: 'running', strength: 'strength_training', hybrid: 'strength_training', recovery: 'yoga' }[item.template.kind];
    const mk = (n) => ({ id: data.newId(), source: 'garmin', external_id: 'e2e-' + n, sport, name: 'watch', start_time: day + 'T06:00:00Z', local_date: day,
      duration_sec: 3000, laps: [], sync_status: 'synced', match_status: 'unmatched', detail_status: 'none', detail_error: '' });
    const a1 = await W.linkToPlan(await data.save('activities', mk(1)));
    const a2 = await W.linkToPlan(await data.save('activities', mk(2)));
    return { first: a1.activity.matched_session_id === s.id, second: a2.activity.match_status };
  });
  if (!linked.skipped) check(linked.first && linked.second === 'unplanned', 'a hand-completed workout takes its watch recording; a second recording stays unplanned');

  // --- Garmin card states (the sync itself runs on the server; tests/garmin*.mjs cover it)
  await page.click('.subnav a[href="#progress-running"]');
  await page.locator('#watch-card #garmin-box').waitFor();
  check((await text('#watch-card')).includes('needs an account'), 'local mode: Garmin sync explained, .tcx import still offered');
  const garminStates = await page.evaluate(async () => {
    const w = await import('/js/screens/watch.js');
    const box = document.createElement('section');
    box.className = 'card';
    box.id = 'garmin-preview';
    document.getElementById('main').prepend(box);
    const out = {};
    box.innerHTML = w.garminHtml(null, null, 'supabase');
    out.notConnected = { form: !!box.querySelector('#garmin-connect input[type=password]'), link: box.querySelector('a[href*="personalApiToken"]')?.target };
    box.innerHTML = w.garminHtml({ status: 'connected', last_error: '', settings: { key_hint: '…AB12' } }, { counts: { activities_new: 3, metrics: 21, weights_new: 1 } }, 'supabase');
    out.connected = { text: box.textContent, sync: !!box.querySelector('#garmin-sync'), form: !!box.querySelector('#garmin-connect') };
    box.innerHTML = w.garminHtml({ status: 'error', last_error: 'key_rejected', settings: {} }, null, 'supabase');
    out.rejected = { text: box.textContent, form: !!box.querySelector('#garmin-connect') };
    return out;
  });
  check(garminStates.notConnected.form && garminStates.notConnected.link === '_blank', 'not connected: key form (password field) with the Garmin Connect link');
  check(garminStates.connected.sync && !garminStates.connected.form && garminStates.connected.text.includes('3 new activities') && garminStates.connected.text.includes('…AB12'), 'connected: last sync counts, key hint only, sync button');
  check(garminStates.rejected.form && garminStates.rejected.text.includes('rejected the key'), 'rejected key: explained, form to paste a new one');
  await page.evaluate(async () => {
    const w = await import('/js/screens/watch.js');
    document.getElementById('garmin-preview').innerHTML = w.garminHtml(null, null, 'supabase');
  });
  await page.locator('#garmin-preview').screenshot({ path: path.join(SHOTS, '26-garmin-connect.png') });

  // --- Progress
  await page.click('a[data-route=progress]');
  await page.locator('#journey-hero').waitFor();
  await page.click('.subnav a[href="#progress-details"]');
  await page.locator('#phase-compare').waitFor();
  // Upper (Sun) and Speed (Mon) were completed; Monday only counts once it is not in the future.
  // On Thursdays the imported 25-min .tcx run (dated today) auto-matches the planned Aerobic run and completes it;
  // on Saturdays it matches the Hybrid workout (which has a run in it) the same way.
  // Planned workouts on days already past that were not done count as missed: from Friday Thursday's Aerobic run,
  // from Saturday also Lower Body (moved to Friday). Today's not-yet-done workout is not counted.
  const doneExpected = (wd >= 1 ? 2 : 1) + (wd === 4 || wd === 6 ? 1 : 0);
  const plannedExpected = doneExpected + (wd >= 5 ? 1 : 0) + (wd >= 6 ? 1 : 0);
  const adherence = (await text('.stat-cards')).replace(/\s+/g, ' ');
  check(adherence.includes(`${doneExpected}/${plannedExpected}`), `adherence ${doneExpected}/${plannedExpected} (moved and pending-content workouts not counted) [got: ${adherence}]`);
  await page.click('.subnav a[href="#progress-training"]');
  await page.locator('#ex-pick').waitFor();
  check((await text('#ex-latest')).includes('76'), 'bench estimated 1RM 76 kg from 60×8');
  await page.click('.subnav a[href="#progress-details"]');
  await page.locator('#phase-compare').waitFor();
  check((await page.locator('#w-form ~ svg.chart').count()) === 0, 'no weight chart from a single weigh-in');
  // The same picture as front and side is refused before anything is sent.
  const callsBefore = aiCalls.length;
  await page.locator('#front-file').setInputFiles(photo);
  await page.locator('#side-file').setInputFiles(photo);
  await page.click('#photo-analyze');
  await waitText('.toast', 'same photo');
  check(aiCalls.length === callsBefore && !(await page.locator('#scan-save').count()), 'front = side refused without calling the AI');
  // A statue (the AI says not a real person) gets a clear reason and no estimate.
  bodyOverride = { ...REPLIES.body(false), usable: false, photo_problem: 'not_real_person' };
  await page.locator('#side-file').setInputFiles(photo2);
  await page.click('#photo-analyze');
  await waitText('.toast', 'real person');
  check(!(await page.locator('#scan-save').count()), 'not a real person: refused with the reason, nothing to save');
  bodyOverride = null;
  for (let i = 0; i < 2; i++) {
    await page.locator('#front-file').setInputFiles(photo);
    await page.locator('#side-file').setInputFiles(photo2);
    await page.click('#photo-analyze');
    await page.locator('#scan-save').waitFor();
    if (i === 1) check((await text('#photo-result .comparison')).includes('tighter'), 'second photo check-in compares with the first');
    await page.click('#scan-save');
    await page.waitForFunction((n) => document.querySelectorAll('details.scan').length === n, i + 1);
  }
  await page.locator('#compare .compare-grid img').first().waitFor();
  check((await text('.compare-deltas')).includes('-1%'), 'before/after shows -1% body fat');
  await shot('08-progress');

  // --- Export
  await page.click('a[data-route=profile]');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  const file = path.join(SHOTS, '_export.json');
  await download.saveAs(file);
  const exp = JSON.parse(fs.readFileSync(file, 'utf8'));
  check(exp.set_logs.length >= 2 && exp.workout_sessions.length >= 3 && exp.exercise_prescriptions.length > 20, 'export includes logs, sessions and program');
  fs.rmSync(file);

  // --- Hebrew
  await page.click('[data-lang=he]');
  check((await page.evaluate(() => document.documentElement.dir)) === 'rtl', 'Hebrew switches to right-to-left');
  await page.click('a[data-route=today]');
  await page.locator('a.card[href="#progress"] .section-head .small').waitFor();
  check((await text('a.card[href="#progress"] .section-head .small')).includes('שבוע 1 מתוך 12 · בסיס'), 'week and phase in Hebrew');
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'no horizontal overflow at 390px (Today)');
  await shot('09-today-he');
  for (const [route, name] of [['training', '10-training-he'], ['nutrition', '11-nutrition-he'], ['progress', '12-progress-he']]) {
    await page.click(`a[data-route=${route}]`);
    await page.waitForTimeout(300);
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), `no horizontal overflow (${route})`);
    await shot(name);
  }
  for (const [hash, name] of [['#recipes', '14-recipes-he'], ['#meal-prep', '15-meal-prep-he'], ['#lists', '16-shopping-he'], ['#tools?t=fuel', '17-fuel-he'],
    ['#tools?t=adjust', '18-adjust-he'], ['#guides', '19-guides-he'], ['#nutrition', '11b-nutrition-he']]) {
    await page.goto(base + '/' + hash);
    await page.waitForTimeout(400);
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), `no horizontal overflow (${hash})`);
    await shot(name);
  }
  await page.goto(base + '/#recipes');
  await page.locator('.recipe-row a').first().waitFor();
  check((await text('.recipe-row a')).match(/[\u0590-\u05FF]/) != null, 'recipe names in Hebrew');
  await page.locator('.recipe-row a', { hasText: 'בדיקה' }).click();
  await page.locator('#rc-facts').waitFor();
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'no horizontal overflow (recipe card)');
  await shot('20b-recipe-he');
  await page.goto(base + '/#training?wk=1');
  await page.locator('.day-row').nth(0).locator('a.week-row').click();
  // The strength screen itself is Stage 03 (approved design: English names with Hebrew explanation); here only that the
  // week opens it in Hebrew without overflow.
  await page.locator('.session-hero').first().waitFor();
  check((await text('.session-hero h1')).includes('Upper Body'), 'week (Hebrew) opens the Upper Body overview');
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'no horizontal overflow (workout overview, Hebrew)');
  await shot('13-workout-he');

  check((await page.evaluate(async () => (await import('/js/i18n.js')).missingKeys())).length === 0, 'every text exists in English and Hebrew');
  check(JSON.stringify(aiCalls) === JSON.stringify(['body', 'body', 'body']), 'AI called once per action (the refused statue included, the duplicate photo not): ' + aiCalls.join(','));
  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));

  await browser.close();
  server.close();
  fs.rmSync(photo); fs.rmSync(photo2);
  fs.rmSync(tcxFile);
  console.log('\nall passed');
})().catch(async (e) => {
  console.error(e);
  if (global.__page) {
    console.error('--- screen ---\n' + (await global.__page.locator('main').innerText().catch(() => '')).slice(0, 1500));
    console.error('--- console errors ---\n' + (global.__errors || []).join('\n'));
  }
  process.exit(1);
});
