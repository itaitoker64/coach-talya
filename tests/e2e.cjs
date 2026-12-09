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
  body: (prev) => ({ usable: true, body_fat_pct: prev ? 19 : 20, body_fat_low: 17, body_fat_high: 23, muscularity: 4, confidence: 'medium',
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
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = '';" }));
  const aiCalls = [];
  await page.route('**/api/ai', async (route) => {
    const body = route.request().postDataJSON();
    const sys = body.systemInstruction.parts[0].text;
    const hasPrev = body.contents[0].parts.some((p) => p.text && p.text.startsWith('Previous photos'));
    const kind = sys.includes('meal photo') ? 'meal' : 'body';
    aiCalls.push(kind);
    const reply = kind === 'body' ? REPLIES.body(hasPrev) : REPLIES[kind];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }) });
  });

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
  await page.locator('.eyebrow').waitFor();
  check((await text('.eyebrow')).includes('Week 1 of 12 · Foundation'), 'Today shows week 1 of 12 and the Foundation phase');
  const wd = await page.evaluate(() => new Date().getDay());
  check((await text('.workout-card b')).includes(WEEKDAY_WORKOUT[wd]), `today's workout is ${WEEKDAY_WORKOUT[wd]}`);
  check((await text('.macro.calories b')).includes('0 / 2800'), 'nutrition targets loaded (2800 kcal, provisional)');

  // --- water & weight
  await page.locator('.water-row .add-water[data-ml="500"]').click();
  await waitText('.water-label', '0.50');
  check(true, 'water +500 ml');
  await page.click('#q-weight');
  await page.fill('#weight-form [name=w]', '90');
  await page.click('#weight-form button');
  await waitText('.quick', 'Weighed today: 90');
  check(true, 'weight recorded from Today');
  await shot('02-today');

  // --- Training week
  await page.click('a[data-route=training]');
  await page.locator('.day-row').first().waitFor();
  check((await page.locator('.day-row').count()) === 7, 'week view has 7 days');
  check((await page.locator('.day-row').nth(0).textContent()).includes('Upper Body'), 'Sunday is Upper Body');
  check((await page.locator('.day-row').nth(1).textContent()).includes('Speed & Anaerobic'), 'Monday is Speed & Anaerobic');
  check((await page.locator('details.phase').count()) === 3, 'three phases listed');
  await shot('03-training');

  // --- Strength logging (Sunday Upper)
  await page.locator('.day-row').nth(0).locator('a.workout-main').click();
  await page.locator('.exercise').first().waitFor();
  check((await page.locator('.exercise').count()) === 9, 'Upper Body has the 9 exercises from the brief');
  check((await text('.exercise p.pending')).includes('Prescription coming from the coach'), 'missing prescriptions are labelled, not invented');
  const bench = page.locator('.exercise').first();
  await bench.locator('.set-row').first().locator('.w').fill('60');
  await bench.locator('.set-row').first().locator('.r').fill('8');
  await bench.locator('.set-row').first().locator('.rir').fill('2');
  await bench.locator('.set-row').first().locator('.set-check').click();
  await bench.locator('.add-set').click();
  await bench.locator('.set-row').nth(1).locator('.set-num').click();
  await page.waitForTimeout(150);
  check(await bench.locator('.set-row').nth(1).evaluate((e) => e.classList.contains('warmup')), 'a set can be marked as warm-up');
  await bench.locator('.set-row').nth(1).locator('.w').fill('40');
  await bench.locator('.set-row').nth(1).locator('.r').fill('10');
  await bench.locator('.set-row').nth(1).locator('.set-check').click();
  // Swap Cable Fly for another exercise
  const fly = page.locator('.exercise').nth(2);
  await fly.locator('.swap').click();
  const opt = await fly.locator('.swap-select option').nth(3).getAttribute('value');
  await fly.locator('.swap-select').selectOption(opt);
  await waitText('.exercise h3', 'instead of Cable Fly');
  check(true, 'exercise swapped for this session only');
  await page.fill('#s-notes', 'Felt strong');
  await page.locator('#s-notes').dispatchEvent('change');
  await shot('04-logger');
  await page.click('#complete');
  await page.waitForURL(/#today/);
  await page.click('a[data-route=training]');
  await page.locator('.day-row').nth(0).locator('.status-pill.completed').waitFor();
  check(true, 'Upper Body shows Done in the week view');

  // --- Move Wednesday Lower to Friday
  await page.locator('.day-row').nth(3).locator('a.workout-main').click();
  await page.locator('#move-btn').waitFor();
  await page.click('#move-btn');
  const friday = await page.evaluate(() => {
    const d = new Date(); d.setDate(d.getDate() - d.getDay() + 5);
    const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 10);
  });
  await page.fill('#move-date', friday);
  await page.click('#move-save');
  await page.waitForURL(/#training/);
  await page.locator('.day-row').first().waitFor();
  check(!(await page.locator('.day-row').nth(3).textContent()).includes('Lower Body'), 'Lower Body no longer on Wednesday');
  check((await page.locator('.day-row').nth(5).textContent()).includes('Lower Body') && (await page.locator('.day-row').nth(5).textContent()).includes('moved from'),
    'Lower Body now on Friday, marked as moved');

  // --- Interval run (Monday)
  await page.locator('.day-row').nth(1).locator('a.workout-main').click();
  await page.locator('#run-timer').waitFor();
  check((await text('#session-body .card p b')).includes('6 × 1:30 @ 4:30–4:45 /km'), 'interval plan from the brief');
  check((await text('#session-body .card p.muted')).includes('43:15'), 'total time 43:15 as in the brief');
  check((await page.locator('.seg').count()) === 13, 'timer has warm-up + 6 work + 5 recovery + cooldown');
  await page.click('#tm-play');
  await page.waitForTimeout(1200);
  const left = await text('#tm-left');
  check(left.startsWith('14:5'), 'warm-up counts down from 15:00 (' + left + ')');
  await page.click('#tm-skip');
  await waitText('#tm-label', 'Interval 1/6');
  check(true, 'skip moves to interval 1/6');
  await page.click('#tm-play');
  const paces = ['4:40', '4:36', '4:38', '4:33', '4:41', '4:45'];
  for (let i = 0; i < 6; i++) {
    const inp = page.locator(`.intervals tbody tr[data-i="${i}"] [data-k=pace]`);
    await inp.fill(paces[i]);
    await inp.dispatchEvent('change');
  }
  await page.locator('.ival').first().waitFor();
  await waitText('#interval-chart', '0:12');
  check(true, 'interval consistency: 12 s from fastest to slowest');
  await shot('05-run');
  await page.click('#complete');
  await page.waitForURL(/#today/);

  // --- Edit the program: give Bench a prescription
  await page.click('a[data-route=training]');
  await page.locator('.list-row').first().waitFor();
  await page.locator('.list-row', { hasText: 'Upper Body' }).click();
  const pres = page.locator('.pres').first();
  await pres.waitFor();
  for (const [f, v] of [['sets', '3'], ['reps', '5'], ['rest_sec', '150']]) {
    await pres.locator(`[data-f=${f}]`).fill(v);
    await pres.locator(`[data-f=${f}]`).dispatchEvent('change');
  }
  await pres.locator('[data-f=status]').selectOption('approved');
  await page.waitForTimeout(300);
  await shot('06-plan-editor');

  // Next week: Upper shows the new prescription and last week's sets
  await page.goto(base + '/#training?wk=1');
  await page.locator('.day-row').nth(0).locator('a.workout-main').click();
  await page.locator('.exercise').first().waitFor();
  const b2 = page.locator('.exercise').first();
  check((await b2.locator('p.small').first().textContent()).includes('3 × 5'), 'edited prescription shows in the logger');
  check((await b2.locator('.set-row').count()) === 3, 'three set rows from the prescription');
  check((await b2.locator('.last').textContent()).includes('60×8 @2'), 'previous performance shown (warm-up set excluded)');
  check((await b2.locator('.set-row').first().locator('.w').getAttribute('placeholder')) === '60', 'weight placeholder from last time');

  // --- Nutrition
  await page.click('a[data-route=nutrition]');
  await page.locator('.slot').first().waitFor();
  check((await page.locator('.status-chip.provisional').count()) >= 1, 'targets marked provisional');
  await page.locator('.add-meal[data-slot=lunch]').click();
  await page.locator('#meal-file').setInputFiles(photo);
  await page.click('#m-analyze');
  await page.locator('#m-save').waitFor();
  check((await text('#m-totals')).includes('655'), 'AI meal estimate totals 655 kcal');
  check((await text('#m-editor .notice')).includes('AI estimate'), 'AI estimate is labelled and editable');
  await page.click('#m-save');
  await page.locator('.slot[data-slot=lunch] .logged-meal').waitFor();
  check((await page.locator('.slot[data-slot=lunch] .ai-chip').count()) === 1, 'saved meal keeps the AI-estimate label');
  check((await text('.macro.protein b')).includes('68 / 180'), 'protein counted against 180 g');
  await page.click('#edit-targets');
  await page.fill('#targets-form [name=protein]', '190');
  await page.click('#targets-form button');
  await waitText('.macro.protein b', '68 / 190');
  check(true, 'editing targets creates new targets from today');
  check((await page.locator('.macro .bar i').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor))).every((c) => c !== 'rgb(248, 113, 113)'), 'no red food indicators');
  await shot('07-nutrition');

  // --- Progress
  await page.click('a[data-route=progress]');
  await page.locator('#ex-pick').waitFor();
  // Upper (Sun) and Speed (Mon) were completed; Monday only counts once it is not in the future.
  const doneExpected = wd >= 1 ? 2 : 1;
  check((await text('.stat-cards')).includes(`${doneExpected}/${doneExpected}`), `adherence ${doneExpected}/${doneExpected} (moved and pending-content workouts not counted)`);
  check((await text('.big-stat .value')) === '76', 'bench estimated 1RM 76 kg from 60×8');
  check((await page.locator('#w-form ~ svg.chart').count()) === 0, 'no weight chart from a single weigh-in');
  for (let i = 0; i < 2; i++) {
    await page.locator('#front-file').setInputFiles(photo);
    await page.locator('#side-file').setInputFiles(photo);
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
  await page.locator('.eyebrow').waitFor();
  check((await text('.eyebrow')).includes('שבוע 1 מתוך 12 · בסיס'), 'week and phase in Hebrew');
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'no horizontal overflow at 390px (Today)');
  await shot('09-today-he');
  for (const [route, name] of [['training', '10-training-he'], ['nutrition', '11-nutrition-he'], ['progress', '12-progress-he']]) {
    await page.click(`a[data-route=${route}]`);
    await page.waitForTimeout(300);
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), `no horizontal overflow (${route})`);
    await shot(name);
  }
  await page.goto(base + '/#training?wk=1');
  await page.locator('.day-row').nth(0).locator('a.workout-main').click();
  await page.locator('.exercise').first().waitFor();
  check((await text('.exercise h3')).includes('לחיצת חזה במוט'), 'exercise names in Hebrew');
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'no horizontal overflow (logger)');
  await shot('13-logger-he');

  check((await page.evaluate(async () => (await import('/js/i18n.js')).missingKeys())).length === 0, 'every text exists in English and Hebrew');
  check(JSON.stringify(aiCalls) === JSON.stringify(['meal', 'body', 'body']), 'AI called once per action: ' + aiCalls.join(','));
  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));

  await browser.close();
  server.close();
  fs.rmSync(photo);
  console.log('\nall passed');
})().catch(async (e) => {
  console.error(e);
  if (global.__page) {
    console.error('--- screen ---\n' + (await global.__page.locator('main').innerText().catch(() => '')).slice(0, 1500));
    console.error('--- console errors ---\n' + (global.__errors || []).join('\n'));
  }
  process.exit(1);
});
