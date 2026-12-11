// Stage 02 — Training: weekly schedule. Local mode, clock fixed at Friday 11 Dec 2026, 09:00 Israel; program starts Sun 6 Dec.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok' : 'FAIL'} - ${msg}`); if (!ok) failed++; };

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(ROOT, p === '/' ? 'index.html' : p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return void res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  // BASE=https://… (and SHARE=<share link> for a protected Vercel Preview) runs the same checks against a deployment,
  // still in local mode (config.js is replaced below), so nothing is written to the live database.
  if (!process.env.BASE) await new Promise((r) => server.listen(0, r));
  const base = process.env.BASE || `http://localhost:${server.address().port}`;
  const browser = await chromium.launch();
  // Service workers blocked: a worker's own fetch of config.js would bypass the route below and reach the live database.
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Jerusalem', serviceWorkers: 'block' });
  const liveCalls = [];
  page.on('request', (r) => /supabase\.co/.test(r.url()) && liveCalls.push(r.method() + ' ' + r.url()));
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = true;" }));
  await page.clock.install({ time: new Date('2026-12-11T09:00:00+02:00') });
  if (process.env.SHARE) await page.goto(process.env.SHARE);
  await page.goto(base + '/');
  await page.evaluate(() => localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: 'en' })));
  await page.reload();
  await page.locator('#welcome-form').waitFor();
  await page.fill('#welcome-form [name=display_name]', 'Itai Test');
  await page.selectOption('#welcome-form [name=sex]', 'male');
  await page.fill('#welcome-form [name=height_cm]', '178');
  const start = page.locator('#welcome-form [name=start]');
  if (await start.count()) await start.fill('2026-12-06');
  await page.click('#welcome-form button[type=submit]');
  await page.locator('a.card[href="#progress"]').waitFor();
  const homeBefore = await page.locator('main').innerText();

  const rows = () => page.locator('.day-row');
  const openWeek = async (hash = '#training') => { await page.evaluate((h) => (location.hash = h), hash); await page.waitForTimeout(150); await page.locator('.day-row').first().waitFor(); await page.waitForTimeout(250); };

  // ---- the week, English
  await openWeek();
  check((await page.locator('main h1').innerText()) === 'This Week’s Workouts', 'title "This Week’s Workouts"');
  const nav = await page.locator('.week-nav').innerText();
  check(nav.includes('Week 1 of 12') && nav.includes('Foundation') && nav.includes('6 Dec') && nav.includes('12 Dec'), `week 1 of 12, phase and date range (${nav.replace(/\s+/g, ' ')})`);
  check(await page.locator('.week-nav a[href="#training?wk=-1"]').count() === 1 && await page.locator('.week-nav a[href="#training?wk=1"]').count() === 1, 'arrows to the previous and next week');
  check(await rows().count() === 7, 'seven days');
  const expected = ['Upper Body', 'Speed & Anaerobic', 'Recovery Day', 'Lower Body', 'Aerobic Endurance', 'Recovery Day', 'Hybrid'];
  const names = await page.locator('.week-row b').allInnerTexts();
  check(JSON.stringify(names) === JSON.stringify(expected), `Sun–Sat: ${names.join(' · ')}`);
  check(await page.locator('.week-row .status-pill').count() === 0, 'planned workouts carry no status pill');
  check(await page.locator('.week-row > svg, .week-row > .icon').count() === 7, 'every row ends in a chevron');
  check(await page.locator('.week-segments span').count() === 5 && (await page.locator('.week-progress').innerText()).includes('0 of 5'), 'five segments: recovery days not counted (0 of 5)');
  check(await page.locator('.day-row.is-today').count() === 1 && (await page.locator('.day-row.is-today').innerText()).includes('Fri'), 'today (Friday) marked');
  await page.screenshot({ path: path.join(SHOTS, 'tw-01-week-en.png'), fullPage: true });

  // ---- opening a workout shows it; nothing is written until "Start workout"
  const count = () => page.evaluate(async () => (await (await import('/js/data.js')).list('workout_sessions', {})).length);
  const n0 = await count();
  for (const i of [0, 1, 2]) {
    await openWeek();
    await rows().nth(i).locator('a.week-row').click();
    await page.waitForURL(/#workout\?w=/);
    await page.waitForTimeout(700);
  }
  check(await count() === n0, 'opening strength, interval and recovery workouts creates no session');

  // ---- completed, duplicate, moved
  await page.evaluate(async () => {
    const data = await import('/js/data.js');
    const { ctx } = await import('/js/ctx.js');
    const tpl = (name) => ctx.bundle.templates.find((t) => t.name === name);
    const sess = (t, d, status, extra = {}) => data.save('workout_sessions', { program_id: t.program_id, workout_id: t.id, workout_name: t.name, original_date: d, scheduled_date: d, status, notes: '', run_log: null, overrides: {}, ...extra });
    // Upper Body done — and a second, older "in progress" record for the same workout and day (two devices).
    await sess(tpl('Upper Body'), '2026-12-06', 'in_progress', { updated_at: '2026-12-06T07:00:00Z' });
    await sess(tpl('Upper Body'), '2026-12-06', 'completed', { completed_at: '2026-12-06T08:00:00Z' });
    // Tuesday's recovery done: still not counted.
    await sess(tpl('Recovery'), '2026-12-08', 'completed');
    // Lower Body moved from Wednesday to Saturday.
    await sess(tpl('Lower Body'), '2026-12-09', 'planned', { scheduled_date: '2026-12-12' });
  });
  await page.reload();
  await openWeek();
  check(await rows().nth(0).locator('a.week-row').count() === 1, 'two records for Upper Body on Sunday: one row');
  check(await rows().nth(0).locator('.status-pill.completed').count() === 1, 'the row shows the completed record');
  check((await page.locator('.week-progress').innerText()).includes('1 of 5') && await page.locator('.week-segments span.done').count() === 1, 'counted once: 1 of 5 (the completed recovery day not counted)');
  check(!(await rows().nth(3).innerText()).includes('Lower Body') && (await rows().nth(6).innerText()).includes('Lower Body') && (await rows().nth(6).innerText()).includes('moved from'), 'Lower Body moved to Saturday, marked');
  check(await page.locator('.week-segments span').count() === 5, 'still five segments after the move');
  const stored = await page.evaluate(async () => (await (await import('/js/data.js')).list('workout_sessions', {})).filter((s) => s.workout_name === 'Upper Body').length);
  check(stored === 2, 'both Upper Body records are kept in the data (nothing deleted)');
  await page.screenshot({ path: path.join(SHOTS, 'tw-02-week-states-en.png'), fullPage: true });

  // ---- navigation
  await openWeek('#training?wk=1');
  check((await page.locator('.week-nav').innerText()).includes('Week 2 of 12'), 'next week: Week 2 of 12');
  await openWeek('#training?wk=4');
  check((await page.locator('.week-nav').innerText()).includes('Week 5 of 12') && (await page.locator('.week-nav').innerText()).includes('Build'), 'week 5: Build phase');
  await openWeek('#training?wk=-1');
  const pre = await page.locator('.week-nav').innerText();
  check(!pre.includes('Week') && pre.includes('29 Nov') && await page.locator('.week-row').count() === 0, `before the program: date range only, no workouts (${pre.replace(/\s+/g, ' ')})`);
  check(await page.locator('.week-segments').count() === 0, 'before the program: no progress bar');
  await openWeek('#training?wk=12');
  check(await page.locator('.week-row').count() === 0, 'after week 12: no workouts');

  // ---- Hebrew
  await page.evaluate((h) => (location.hash = h), '#profile');
  await page.locator('[data-lang=he]').first().click();
  await page.waitForTimeout(500);
  await openWeek('#training');
  check((await page.locator('main h1').innerText()) === 'אימונים השבוע', 'Hebrew title "אימונים השבוע"');
  const heNames = await page.locator('.week-row b').allInnerTexts();
  check(heNames[0] === 'Upper Body' && heNames[2] === 'Recovery Day' && heNames.every((n) => !/[֐-׿]/.test(n)), 'Hebrew: workout names stay in English');
  const types = await page.locator('.week-row .grow .small').allInnerTexts();
  check(types[0].startsWith('כוח') && types[2].startsWith('התאוששות'), `Hebrew: short type in Hebrew (${types[0]}, ${types[2]})`);
  check((await page.locator('.week-progress').innerText()).includes('1 מתוך 5'), 'Hebrew: 1 מתוך 5');
  check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Hebrew: no horizontal overflow');
  await page.screenshot({ path: path.join(SHOTS, 'tw-03-week-he.png'), fullPage: true });

  // ---- Home unchanged by this stage (same text as before, apart from the data added above)
  await page.locator('[data-lang=en]').first().click().catch(() => {});
  await page.evaluate((h) => (location.hash = h), '#profile');
  await page.locator('[data-lang=en]').first().click();
  await page.waitForTimeout(400);
  await page.evaluate((h) => (location.hash = h), '#today');
  await page.locator('a.card[href="#progress"]').waitFor();
  await page.waitForTimeout(400);
  const homeAfter = await page.locator('main').innerText();
  check(homeAfter === homeBefore, 'Home text unchanged (today has no session, so the added data does not show there)');

  // ---- iPad width
  await page.setViewportSize({ width: 820, height: 1180 });
  await openWeek('#training');
  check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'iPad: no horizontal overflow');
  await page.screenshot({ path: path.join(SHOTS, 'tw-04-week-ipad-en.png'), fullPage: true });

  check(errors.length === 0, `no page or console errors ${errors.join(' | ')}`);
  check(liveCalls.length === 0, `no request reached the live database ${liveCalls.slice(0, 3).join(' | ')}`);
  await browser.close();
  if (!process.env.BASE) server.close();
  console.log(failed ? `\n${failed} FAILED` : '\ntraining-week ok');
  process.exit(failed ? 1 : 0);
})();
