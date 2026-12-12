// Speed on a slow connection, in Supabase mode against the stand-in REST server with a delay on every request.
// A tap shows at once (the write goes to the phone and is sent in the background); a reopened app shows what the
// phone has and then the server's answer; a row added or deleted elsewhere shows up without a tap; a refresh never
// redraws a screen the athlete has started using; every write reaches the server; a refused write is shown, not lost.
// Run: node tests/speed.cjs
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
const ATH = '11111111-2222-4333-8444-555555555555';
const COACH = '99999999-2222-4333-8444-555555555555';
const plain = (s) => String(s).replace(/[⁦-⁩⁠‎‏]/g, '').replace(/\s+/g, ' ').trim();

const listen = (handler) => new Promise((r) => { const s = http.createServer(handler); s.listen(0, () => r(s)); });

function serveApp() {
  return listen((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(ROOT, p === '/' ? 'index.html' : p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return void res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
}

/** Just enough PostgREST: select with eq/gte/lte/in filters, upsert, delete by id. */
function fakeSupabase() {
  const db = {};
  const log = [];
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*' };
  const filterOf = (params) => {
    const fs_ = [];
    for (const [k, v] of params) {
      if (['select', 'limit', 'order', 'columns', 'on_conflict'].includes(k)) continue;
      const [op, ...rest] = v.split('.');
      const val = rest.join('.');
      if (op === 'eq') fs_.push((r) => String(r[k]) === val);
      else if (op === 'gte') fs_.push((r) => r[k] != null && String(r[k]) >= val);
      else if (op === 'lte') fs_.push((r) => r[k] != null && String(r[k]) <= val);
      else if (op === 'in') { const set = new Set(val.slice(1, -1).split(',').map((x) => x.replace(/^"|"$/g, ''))); fs_.push((r) => set.has(String(r[k]))); }
      else if (op === 'is') fs_.push((r) => r[k] == null);
    }
    return (r) => fs_.every((f) => f(r));
  };
  const server = listen((req, res) => {
    if (req.method === 'OPTIONS') return void res.writeHead(204, cors).end();
    const u = new URL(req.url, 'http://x');
    const m = u.pathname.match(/^\/rest\/v1\/(\w+)$/);
    if (!m) return void res.writeHead(404, cors).end('{}');
    const table = m[1];
    db[table] ||= [];
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const send = (status, json) => { res.writeHead(status, { ...cors, 'Content-Type': 'application/json' }); res.end(json === undefined ? '' : JSON.stringify(json)); };
      if (req.method === 'GET') return send(200, db[table].filter(filterOf(u.searchParams)));
      if (req.method === 'POST') {
        const rows = [].concat(JSON.parse(body || '[]'));
        // A refused write, like a database constraint would refuse it.
        if (table === 'hydration_logs' && rows.some((r) => r.ml === 999)) return send(400, { code: '23514', message: 'new row violates check constraint' });
        for (const r of rows) {
          const i = db[table].findIndex((x) => x.id === r.id);
          if (i >= 0) db[table][i] = { ...db[table][i], ...r }; else db[table].push(r);
        }
        log.push(['upsert', table, rows.length]);
        return send(201);
      }
      if (req.method === 'DELETE') {
        const keep = filterOf(u.searchParams);
        db[table] = db[table].filter((r) => !keep(r));
        log.push(['delete', table]);
        return send(204);
      }
      send(405, {});
    });
  });
  return { server, db, log };
}


const FILE = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/recipes.json'), 'utf8'));
const TEST_RECIPE = {
  key: 'test-chicken-rice', category: 'lunch', name: 'TEST chicken & rice', name_he: 'בדיקה עוף ואורז', status: 'approved', nutrition_status: 'verified',
  servings: 4, prep_min: 15, meal_prep: true,
  ingredients: [
    { ingredient: 'chicken-breast', name: 'Chicken breast', name_he: 'חזה עוף', amount: 880, unit: 'g', state: 'raw' },
    { ingredient: 'rice', name: 'Rice', name_he: 'אורז', amount: 440, unit: 'g', state: 'dry' }],
  steps: ['Cook.'], per_serving: { calories: 600, protein: 55, carbs: 85, fat: 8, fiber: 2 },
};


const DELAY = 800;
(async () => {
  const app = await serveApp();
  const sb = fakeSupabase();
  const sbServer = await sb.server;
  const orig = sbServer.listeners('request')[0];
  sbServer.removeAllListeners('request');
  let refuse = null; // table name whose writes the server refuses
  sbServer.on('request', (req, res) => {
    const t = req.url.split('?')[0].split('/').pop();
    if (refuse && req.method === 'POST' && t === refuse) return void setTimeout(() => { res.writeHead(403, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': '*' }); res.end('{"code":"42501","message":"new row violates row-level security policy"}'); }, DELAY);
    setTimeout(() => orig(req, res), req.method === 'OPTIONS' ? 0 : DELAY);
  });
  const base = `http://localhost:${app.address().port}`;
  const sbUrl = `http://localhost:${sbServer.address().port}`;
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', timezoneId: 'Asia/Jerusalem' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  let failed = 0;
  const check = (cond, msg) => { console.log(`${cond ? 'ok' : 'FAIL'} - ${msg}`); if (!cond) failed++; };
  const rows = (t) => (sb.db[t] || []);
  const label = () => page.locator('.water-label').innerText().then(plain);
  await page.clock.install({ time: new Date('2026-12-10T07:00:00+02:00') });
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `export const SUPABASE_URL = '${sbUrl}'; export const SUPABASE_ANON_KEY = 'test-anon'; export const REAL_PHOTOS_OK = false;` }));
  await page.route('**/api/**', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"sign_in_required"}' }));
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.parse('2026-12-10T05:00:00Z') / 1000) + 3600 * 24 * 30;
  const s = { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: ATH, exp, role: 'authenticated' })}.sig`, refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: { id: ATH, email: 'a@x', aud: 'authenticated', role: 'authenticated' } };
  await page.goto(base + '/#');
  await page.evaluate((x) => { localStorage.clear(); localStorage.setItem('sb-localhost-auth-token', JSON.stringify(x)); localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: 'en' })); }, s);
  await page.reload();
  await page.locator('#welcome-form').waitFor({ timeout: 60000 });
  await page.fill('#welcome-form [name=display_name]', 'Itai');
  const st = page.locator('#welcome-form [name=start]'); if (await st.count()) await st.fill('2026-12-06');
  await page.click('#welcome-form button[type=submit]');
  await page.locator('.water-row').waitFor({ timeout: 60000 });
  await page.waitForTimeout(4 * DELAY);

  // ---- a tap shows at once
  let t0 = Date.now();
  await page.click('.add-water[data-ml="500"]');
  await page.waitForFunction(() => document.querySelector('.water-label')?.innerText.includes('0.50'));
  const tapMs = Date.now() - t0;
  check(tapMs < DELAY, `water shows ${tapMs} ms after the tap (server takes ${DELAY} ms)`);
  for (let i = 0; i < 40 && rows('hydration_logs').length < 1; i++) await page.waitForTimeout(100);
  check(rows('hydration_logs').length === 1 && rows('hydration_logs')[0].ml === 500, 'the glass reached the server in the background');
  await page.click('.add-water[data-ml="250"]'); await page.click('.add-water[data-ml="250"]');
  await page.waitForFunction(() => document.querySelector('.water-label')?.innerText.includes('1.00'));
  for (let i = 0; i < 60 && rows('hydration_logs').length < 3; i++) await page.waitForTimeout(100);
  check(rows('hydration_logs').length === 3, 'two quick taps: both reach the server, in order');

  // ---- reopening shows what the phone has, at once
  await page.waitForTimeout(2 * DELAY);
  t0 = Date.now();
  await page.reload();
  await page.locator('.water-row').waitFor({ timeout: 60000 });
  const openMs = Date.now() - t0;
  check(openMs < 2 * DELAY, `reopened app shows Today in ${openMs} ms (one server round trip is ${DELAY} ms)`);
  check((await label()).includes('1.00'), 'and shows the water logged before');

  // ---- added elsewhere (e.g. another phone): shown after the server answers, without a tap
  sb.db.hydration_logs.push({ id: '00000000-0000-4000-8000-0000000000aa', athlete_id: ATH, date: '2026-12-10', ml: 500, electrolytes: false, created_at: '2026-12-10T05:30:00Z' });
  await page.reload();
  await page.locator('.water-row').waitFor({ timeout: 60000 });
  const first = await label();
  await page.waitForFunction(() => document.querySelector('.water-label')?.innerText.includes('1.50'), null, { timeout: 8000 }).catch(() => {});
  check(first.includes('1.00') && (await label()).includes('1.50'), `a glass added elsewhere appears by itself (first ${first.match(/[\d.]+/)?.[0]}, then ${(await label()).match(/[\d.]+/)?.[0]})`);

  // ---- deleted elsewhere: gone, and gone from the phone's copy too
  sb.db.hydration_logs = sb.db.hydration_logs.filter((w) => w.id !== '00000000-0000-4000-8000-0000000000aa');
  await page.reload();
  await page.locator('.water-row').waitFor({ timeout: 60000 });
  await page.waitForFunction(() => document.querySelector('.water-label')?.innerText.includes('1.00'), null, { timeout: 8000 }).catch(() => {});
  check((await label()).includes('1.00'), 'a glass deleted elsewhere disappears by itself');
  await page.waitForTimeout(2 * DELAY);
  await page.reload();
  await page.locator('.water-row').waitFor({ timeout: 60000 });
  check((await label()).includes('1.00'), 'and does not come back on the next opening');

  // ---- a refresh never wipes what the athlete started
  sb.db.hydration_logs.push({ id: '00000000-0000-4000-8000-0000000000bb', athlete_id: ATH, date: '2026-12-10', ml: 250, electrolytes: false, created_at: '2026-12-10T05:40:00Z' });
  await page.evaluate(() => (location.hash = '#nutrition'));
  await page.locator('#log-meal').waitFor({ timeout: 60000 });
  await page.reload();
  await page.locator('#log-meal').waitFor({ timeout: 60000 });
  await page.click('#log-meal');
  await page.locator('#e-meals').waitFor();
  await page.waitForTimeout(3 * DELAY);
  check(await page.locator('#e-meals').isVisible(), 'the meal sheet opened before the server answered stays open');
  await page.evaluate(() => (location.hash = '#today'));
  await page.locator('.water-row').waitFor();
  check((await label()).includes('1.25'), 'the next screen uses the newer data (1.25 L)');

  // ---- moving on before a slow screen has loaded: the slow screen must not draw over the newer one
  await page.evaluate(() => (location.hash = '#progress-running'));
  await page.waitForTimeout(150);
  await page.evaluate(() => (location.hash = '#today'));
  await page.waitForTimeout(3 * DELAY + 1500);
  check(await page.evaluate(() => location.hash) === '#today' && await page.locator('.water-row').isVisible() && !(await page.locator('#garmin-box').count()),
    'a slow screen left before it loaded does not cover the screen you moved to');

  // ---- a screen that must wait for the server shows that it is loading
  await page.evaluate(() => (location.hash = '#challenges'));
  await page.waitForTimeout(400);
  const loadingShown = await page.locator('main .spinner').count();
  await page.locator('main h1').first().waitFor({ timeout: 10000 });
  check(loadingShown === 1 && (await page.locator('main .spinner').count()) === 0, 'a screen waiting for the server shows a loading sign, then the screen');
  await page.evaluate(() => (location.hash = '#today'));
  await page.locator('.water-row').waitFor();

  // ---- a write the server refuses is kept and shown, not lost
  refuse = 'hydration_logs';
  await page.click('.add-water[data-ml="250"]');
  await page.waitForFunction(() => document.querySelector('.water-label')?.innerText.includes('1.50'));
  await page.locator('#sync-state.failed').waitFor({ timeout: 10000 }).catch(() => {});
  check(await page.locator('#sync-state.failed').isVisible(), 'a refused write shows in the top bar');
  check(rows('hydration_logs').length === 4, 'and nothing half-written reached the server');
  refuse = null;
  await page.click('#sync-state');
  await page.waitForFunction(() => document.getElementById('sync-state').hidden, null, { timeout: 5000 }).catch(() => {});
  await page.evaluate(() => (location.hash = '#nutrition'));
  await page.locator('#daily-fuel').waitFor();
  await page.evaluate(() => (location.hash = '#today'));
  await page.locator('.water-row').waitFor();
  check((await label()).includes('1.25'), 'after discarding the refused glass, the total is back to 1.25 L');

  // ---- rapid navigation across the main screens on the slow connection: the screen shown is always the last one asked for
  const MAIN = ['#today', '#training', '#nutrition', '#progress', '#progress-details', '#progress-running', '#progress-training', '#recipes', '#guides', '#challenges', '#profile'];
  const sig = () => page.evaluate(() => (document.querySelector('main h1, main h2')?.textContent || '').trim() + '|' + document.querySelectorAll('main section').length);
  const expected = {};
  for (const h of MAIN) { await page.evaluate((x) => (location.hash = x), h); await page.waitForTimeout(3 * DELAY + 1200); expected[h] = await sig(); }
  const orders = [MAIN, [...MAIN].reverse(), ['#progress-running', '#today', '#challenges', '#nutrition', '#progress-training', '#training'], ['#recipes', '#progress', '#guides', '#profile', '#today']];
  for (const [n, seq] of orders.entries()) {
    for (const h of seq) { await page.evaluate((x) => (location.hash = x), h); await page.waitForTimeout(60 + (n * 37) % 120); }
    await page.waitForTimeout(4 * DELAY + 2000);
    const last = seq[seq.length - 1], got = await sig();
    check(await page.evaluate(() => location.hash) === last && got === expected[last], `rapid navigation ${n + 1} (${seq.length} screens, ending on ${last}): the last screen asked for is shown (${got.slice(0, 40)})`);
  }

  // ---- the coach's dashboard reopens from her phone too
  const COACH = '99999999-2222-4333-8444-555555555555';
  sb.db.profiles = [...(sb.db.profiles || []).filter((p) => p.id !== COACH), { id: COACH, display_name: 'Talya', role: 'coach', lang: 'en', settings: {} }];
  sb.db.coach_athletes = [{ coach_id: COACH, athlete_id: ATH }];
  const cs = { ...s, access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: COACH, exp, role: 'authenticated' })}.sig`, user: { ...s.user, id: COACH, email: 'c@x' } };
  await page.evaluate(async (x) => { localStorage.clear(); localStorage.setItem('sb-localhost-auth-token', JSON.stringify(x)); localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: 'en' })); await new Promise((r) => { const q = indexedDB.deleteDatabase('coach-talya-mirror'); q.onsuccess = q.onerror = q.onblocked = r; }); }, cs);
  await page.reload();
  await page.waitForFunction(() => location.hash === '#coach' && document.querySelector('main h1'), null, { timeout: 60000 });
  await page.waitForTimeout(4 * DELAY);
  t0 = Date.now();
  await page.reload();
  await page.waitForFunction(() => location.hash === '#coach' && document.querySelector('main h1'), null, { timeout: 60000 });
  const coachMs = Date.now() - t0;
  check(coachMs < 2 * DELAY, `the coach's dashboard reopens in ${coachMs} ms (one server round trip is ${DELAY} ms)`);
  check((await page.locator('main').innerText()).includes('Itai'), "and it is the athlete's dashboard");

  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close(); app.close(); sbServer.close();
  console.log(failed ? `\n${failed} FAILED` : '\nspeed ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
