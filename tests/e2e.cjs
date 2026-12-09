// End-to-end check in a phone-sized Chromium, with /api/ai stubbed (no Gemini key needed).
// Run: node tests/e2e.cjs            (screenshots go to $SHOTS or ./tests/shots)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

function serve() {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(ROOT, p === '/' ? 'index.html' : p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(0, () => r(server)));
}

const today = new Date();
const wd = today.getDay();

const REPLIES = {
  workout: {
    days: [
      { name: 'Upper A', weekdays: [], notes: '', exercises: [
        { name: 'Bench press', sets: 3, reps: '8-10', weight: 40, rest_sec: 90, notes: '' },
        { name: 'Row', sets: 3, reps: '10', weight: 30, rest_sec: 60, notes: 'Squeeze at the top' },
      ] },
      { name: 'Lower A', weekdays: [], notes: '', exercises: [
        { name: 'Squat', sets: 4, reps: '6', weight: 60, rest_sec: 120, notes: '' },
      ] },
    ],
  },
  nutrition: {
    calories: 2000, protein: 140, carbs: 200, fat: 70, notes: '',
    meals: [
      { name: 'Breakfast', time: '08:00', items: ['3 eggs', '2 slices bread'], calories: 450, protein: 30, carbs: 40, fat: 18 },
      { name: 'Lunch', time: '13:00', items: ['200g chicken', '1 cup rice'], calories: 650, protein: 55, carbs: 70, fat: 12 },
    ],
  },
  meal: { usable: true, name: 'Chicken salad', note: 'Dressing amount is a guess.', items: [
    { name: 'Chicken breast', grams: 150, calories: 250, protein: 46, carbs: 0, fat: 5 },
    { name: 'Salad', grams: 200, calories: 60, protein: 2, carbs: 10, fat: 1 },
  ] },
  body: (prev) => ({ usable: true, body_fat_pct: prev ? 21 : 22.5, body_fat_low: 19, body_fat_high: 25, muscularity: 3, confidence: 'medium',
    summary: 'Moderate definition in the shoulders.', regions: [{ area: 'Waist', note: 'Some fat at the lower abdomen.' }],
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

  const aiCalls = [];
  await page.route('**/api/ai', async (route) => {
    const body = route.request().postDataJSON();
    const sys = body.systemInstruction.parts[0].text;
    const hasPrev = body.contents[0].parts.some((p) => p.text && p.text.startsWith('Previous photos'));
    const kind = sys.includes('workout plan') ? 'workout' : sys.includes('nutrition plan') ? 'nutrition' : sys.includes('meal photo') ? 'meal' : 'body';
    aiCalls.push(kind);
    const reply = kind === 'body' ? REPLIES.body(hasPrev) : REPLIES[kind];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }) });
  });

  const check = (cond, msg) => {
    if (!cond) throw new Error('FAILED: ' + msg);
    console.log('ok -', msg);
  };
  const shot = (name) => page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true });
  const photo = path.join(SHOTS, '_photo.png');
  // A real image so createImageBitmap and canvas work.
  await page.goto(base + '/#today');
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 600; c.height = 800;
    const g = c.getContext('2d');
    g.fillStyle = '#c96'; g.fillRect(0, 0, 600, 800); g.fillStyle = '#fff'; g.fillRect(150, 200, 300, 400);
    return c.toDataURL('image/png').split(',')[1];
  });
  fs.writeFileSync(photo, Buffer.from(png, 'base64'));

  // --- empty state
  check(await page.locator('text=No workout plan yet.').isVisible(), 'empty Today shows "no workout plan"');
  await shot('01-today-empty');

  // --- plan import: workout
  await page.click('a[data-route=plan]');
  const wCard = page.locator('#plan-workout');
  await wCard.locator('textarea').fill('Upper A: bench 3x8-10 @40, row 3x10 @30\nLower A: squat 4x6 @60');
  await wCard.locator('.read-plan').click();
  await wCard.locator('.save-plan').waitFor();
  // Schedule Upper A for today's weekday.
  await wCard.locator(`.preview .chips[data-day="0"] .chip[data-wd="${wd}"]`).click();
  await shot('02-plan-preview');
  await wCard.locator('.save-plan').click();
  await wCard.locator('.replace').waitFor();
  check(await wCard.locator(`.chips[data-day="0"] .chip.on[data-wd="${wd}"]`).count() === 1, 'workout plan saved with today scheduled');

  // --- plan import: nutrition
  const nCard = page.locator('#plan-nutrition');
  await nCard.locator('textarea').fill('Breakfast 3 eggs 2 bread; lunch chicken rice; 2000 kcal 140 protein');
  await nCard.locator('.read-plan').click();
  await nCard.locator('.save-plan').click();
  await nCard.locator('.replace').waitFor();
  await nCard.locator('[data-target=protein]').fill('150');
  await nCard.locator('[data-target=protein]').dispatchEvent('change');
  await page.waitForTimeout(200);
  await shot('03-plan-saved');

  // --- Today: workout
  await page.click('a[data-route=today]');
  await page.locator('.set-row').first().waitFor();
  check((await page.locator('#day-select').inputValue()) === '0', "today's scheduled workout is selected");
  check((await page.locator('.set-row').count()) === 6, 'Upper A shows 6 set rows');
  await page.locator('.set-row').first().locator('.set-check').click();
  check((await page.locator('.set-row').first().locator('.w').inputValue()) === '40', 'ticking a set fills the planned weight');
  check((await page.locator('.set-row').first().locator('.r').inputValue()) === '8', 'ticking a set fills the planned reps');
  await page.locator('#rest-timer.show').waitFor({ timeout: 3000 });
  check(true, 'rest timer starts');
  await page.locator('.set-row').nth(1).locator('.w').fill('42.5');
  await page.locator('.set-row').nth(1).locator('.w').dispatchEvent('change');
  await page.locator('.set-row').nth(1).locator('.set-check').click();
  await page.waitForFunction(() => document.getElementById('sets-progress').textContent.includes('2/6'), null, { timeout: 3000 });
  check(true, 'progress shows 2/6 sets');

  // --- Today: meals
  await page.locator('.ate').first().click();
  await page.locator('.planned-meal.is-logged').first().waitFor();
  check((await page.locator('.macro.calories b').textContent()).includes('450 / 2000'), 'eating breakfast as planned adds 450 kcal');
  check((await page.locator('.macro.protein b').textContent()).includes('30 / 150'), 'protein target edit is used');
  await shot('04-today');

  await page.reload();
  await page.locator('.set-row').first().waitFor();
  check((await page.locator('.set-row.done').count()) === 2, 'logged sets persist after reload');
  check((await page.locator('.set-row').nth(1).locator('.w').inputValue()) === '42.5', 'edited weight persists');

  // --- Meal photo
  await page.locator('.planned-meal').nth(1).locator('a.btn').click();
  await page.locator('#meal-file').setInputFiles(photo);
  check((await page.locator('#meal-plan').inputValue()) === '1', 'photo from the Lunch row preselects Lunch');
  await page.locator('#meal-hint').fill('olive oil dressing');
  await page.click('#meal-analyze');
  await page.locator('#meal-save').waitFor();
  check((await page.locator('#meal-totals').textContent()).includes('310'), 'meal totals computed from AI items');
  check((await page.locator('#meal-totals').textContent()).includes('-340'), 'shows difference versus the planned lunch');
  await page.locator('tbody tr').first().locator('.i-calories').fill('300');
  check((await page.locator('#meal-totals').textContent()).includes('360'), 'editing an item updates totals');
  await shot('05-meal-editor');
  await page.click('#meal-save');
  await page.waitForURL(/#today/);
  await page.locator('.planned-meal.is-logged').nth(1).waitFor();
  check((await page.locator('.macro.calories b').textContent()).includes('810 / 2000'), 'meal photo totals added to the day');
  check((await page.locator('.planned-meal .thumb').count()) >= 1, 'meal photo thumbnail shown');

  // --- Progress
  await page.click('a[data-route=progress]');
  await page.selectOption('#profile-form select[name=sex]', 'female');
  await page.fill('#profile-form input[name=age]', '30');
  await page.fill('#profile-form input[name=height]', '165');
  await page.click('#profile-form button');
  await page.locator('#profile-form').waitFor({ state: 'detached' });
  await page.locator('#front-file').setInputFiles(photo);
  await page.locator('#side-file').setInputFiles(photo);
  await page.fill('#checkin-weight', '62');
  await page.click('#checkin-analyze');
  await page.locator('#scan-save').waitFor();
  check((await page.locator('#checkin-result .big-stat .value').textContent()) === '22.5%', 'body-fat estimate shown');
  await page.click('#scan-save');
  await page.locator('details.scan').first().waitFor();
  // Second check-in: compares with the first.
  await page.locator('#front-file').setInputFiles(photo);
  await page.locator('#side-file').setInputFiles(photo);
  await page.fill('#checkin-weight', '61');
  await page.click('#checkin-analyze');
  await page.locator('#scan-save').waitFor();
  check((await page.locator('#checkin-result .comparison').textContent()).includes('tighter'), 'second check-in sends previous photos and shows the comparison');
  await page.click('#scan-save');
  await page.locator('#compare-card .compare-grid').waitFor();
  check(await page.locator('svg.chart polyline').isVisible(), 'trend chart drawn');
  check((await page.locator('.compare-deltas').textContent()).includes('-1.5%'), 'before/after shows -1.5% body fat');
  await shot('06-progress');

  // --- History
  await page.click('a[data-route=history]');
  const hist = await page.locator('.history-day').first().textContent();
  check(hist.includes('Upper A') && hist.includes('2 meals') && hist.includes('21%'), 'history lists workout, meals and check-in');
  await shot('07-history');

  // --- Backup round trip
  await page.click('#settings-link');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  const backupFile = path.join(SHOTS, '_backup.json');
  await download.saveAs(backupFile);
  const backup = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
  check(backup.progress.length === 2 && backup.progress[0].front.startsWith('data:image/jpeg'), 'backup includes progress photos');
  page.on('dialog', (d) => d.accept());
  await page.click('#erase');
  await page.waitForTimeout(300);
  check((await page.evaluate(() => new Promise((r) => { const q = indexedDB.open('coach-talya'); q.onsuccess = () => { const g = q.result.transaction('progress').objectStore('progress').count(); g.onsuccess = () => r(g.result); }; }))) === 0, 'erase removes data');
  await page.locator('#import').setInputFiles(backupFile);
  await page.waitForTimeout(800);
  await page.click('a[data-route=today]');
  await page.locator('.set-row.done').first().waitFor();
  check((await page.locator('.set-row.done').count()) === 2 && (await page.locator('.macro.calories b').textContent()).includes('810'), 'import restores workouts and meals');

  // --- Hebrew
  await page.click('#settings-link');
  await page.click('[data-lang=he]');
  check((await page.evaluate(() => document.documentElement.dir)) === 'rtl', 'Hebrew switches to right-to-left');
  await page.click('a[data-route=today]');
  await page.locator('.set-row').first().waitFor();
  check((await page.locator('#nav a.active span').textContent()) === 'היום', 'tab bar in Hebrew');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(!overflow, 'no horizontal overflow at 390px');
  await shot('08-today-he');
  await page.click('a[data-route=progress]');
  await page.locator('#compare-card').waitFor();
  await shot('09-progress-he');

  check(JSON.stringify(aiCalls) === JSON.stringify(['workout', 'nutrition', 'meal', 'body', 'body']), 'AI called once per action: ' + aiCalls.join(','));
  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));

  await browser.close();
  server.close();
  fs.rmSync(photo);
  fs.rmSync(backupFile);
  console.log('\nall passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
