// Stage 11 — cross-screen integration in Supabase mode (the mode the live site runs), against the same stand-in for
// Supabase's REST API as tests/coach.cjs. Checks that the screens built in Stages 07–10 share one source of truth:
// Home and Nutrition read the same targets and the same water and food logs; a saved product, a recipe version and a
// shopping list land on the server with the athlete's id; reloading (with the offline mirror) keeps them; the coach,
// acting for the athlete, reads the same lists and logs; Fuel Strategy follows the same program week as Home.
// Run: node tests/integration.cjs
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const waitTrue = async (page, fn, arg, timeout = 15000) => { const t0 = Date.now(); while (!(await page.evaluate(fn, arg))) { if (Date.now() - t0 > timeout) throw new Error('timed out waiting for: ' + String(fn).slice(0, 120)); await page.waitForTimeout(100); } }; // page.waitForFunction does not await an async predicate (a Promise is truthy)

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

(async () => {
  const app = await serveApp();
  const sb = fakeSupabase();
  const sbServer = await sb.server;
  const base = `http://localhost:${app.address().port}`;
  const sbUrl = `http://localhost:${sbServer.address().port}`;
  const shots = process.env.SHOTS || path.join(__dirname, 'shots');
  fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', timezoneId: 'Asia/Jerusalem' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  let failed = 0;
  const check = (cond, msg) => { console.log(`${cond ? 'ok' : 'FAIL'} - ${msg}`); if (!cond) failed++; };
  const text = async (sel) => plain(await page.locator(sel).first().innerText());
  const rows = (t) => (sb.db[t] || []);
  // Writes go out in the background: wait until the phone's outbox is empty before reading the server's copy.
  const sent = () => waitTrue(page, async () => (await (await import('/js/data.js')).queueState()).pending === 0);

  await page.clock.install({ time: new Date('2026-12-10T07:00:00+02:00') });
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `export const SUPABASE_URL = '${sbUrl}'; export const SUPABASE_ANON_KEY = 'test-anon'; export const REAL_PHOTOS_OK = false;` }));
  await page.route('**/api/**', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"sign_in_required"}' }));
  await page.route('**/data/recipes.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...FILE, recipes: [...FILE.recipes, TEST_RECIPE] }) }));
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.parse('2026-12-10T05:00:00Z') / 1000) + 3600 * 24 * 30;
  const session = (id, email) => ({ access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: id, exp, role: 'authenticated' })}.sig`, refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: { id, email, aud: 'authenticated', role: 'authenticated' } });
  const signInAs = async (id, email) => {
    await page.goto(base + '/#');
    await page.evaluate(async (s) => {
      localStorage.clear();
      localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s));
      localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: 'en' }));
      await new Promise((r) => { const q = indexedDB.deleteDatabase('coach-talya-mirror'); q.onsuccess = q.onerror = q.onblocked = r; });
    }, session(id, email));
    await page.reload();
  };
  const go = async (hash, wait) => {
    await page.evaluate((h) => (location.hash = h), hash);
    try { await page.locator(wait).first().waitFor({ timeout: 20000 }); }
    catch (e) { console.log('--- page at', hash, ':', plain(await page.locator('main').innerText()).slice(0, 400), '| errors:', errors.join(' | ')); throw e; }
    await page.waitForTimeout(300);
  };

  // ---- athlete: program
  await signInAs(ATH, 'athlete@example.com');
  await page.locator('#welcome-form').waitFor({ timeout: 20000 });
  await page.fill('#welcome-form [name=display_name]', 'Itai');
  const start = page.locator('#welcome-form [name=start]');
  if (await start.count()) await start.fill('2026-12-06');
  await page.click('#welcome-form button[type=submit]');
  await page.locator('.water-row').waitFor({ timeout: 20000 });
  await sent();
  check(rows('programs').length === 1 && rows('nutrition_targets').length === 1, 'program and nutrition targets on the server');

  // ---- water: Home and Nutrition are one log
  await page.click('.add-water[data-ml="500"]');
  await page.waitForFunction(() => document.querySelector('.water-label')?.innerText.includes('0.50'));
  await go('#nutrition', '#hydration');
  check((await text('#hydration .hydra-total')).startsWith('0.50'), 'Nutrition shows the 500 ml added on Home');
  await page.click('#hydration .nt-water[data-ml="250"]');
  await page.waitForFunction(() => document.querySelector('#hydration .hydra-total')?.innerText.includes('0.75'));
  await go('#today', '.water-row');
  check((await text('.water-label')).includes('0.75'), 'Home shows the 250 ml added on Nutrition (0.75 L)');
  await sent();
  check(rows('hydration_logs').length === 2 && rows('hydration_logs').every((w) => w.athlete_id === ATH && w.date === '2026-12-10'), 'two water rows on the server, athlete id and local date');

  // ---- targets: the same numbers on both screens
  const tg = rows('nutrition_targets')[0];
  await go('#nutrition', '#daily-fuel');
  check((await text('#daily-fuel')).includes(`/ ${Math.round(tg.calories)}`), `Nutrition shows the calorie target from the server (${tg.calories})`);
  await go('#today', '.water-row');
  check((await text('main')).includes(String(Math.round(tg.protein))), `Home shows the same protein target (${tg.protein})`);

  // ---- food: logged on Nutrition (manual, saved for reuse), counted on Home
  await go('#nutrition', '#log-meal');
  await page.click('#log-meal');
  await page.click('#e-meals [data-row=lunch]');
  await page.click('#e-ways [data-way=manual]');
  await page.locator('#manual-form').waitFor();
  await page.fill('#mf-name', 'TEST skyr');
  await page.fill('#manual-form [name=calories]', '60');
  await page.fill('#manual-form [name=protein]', '10');
  await page.fill('#manual-form [name=carbs]', '4');
  await page.fill('#manual-form [name=fat]', '0');
  await page.fill('#mf-amount', '200');
  await page.check('#mf-save');
  await page.click('#mf-add');
  await page.locator('.meal-row[data-row=lunch] .logged-meal').first().waitFor({ timeout: 10000 });
  await sent();
  for (let i = 0; i < 50 && !rows('meal_logs').some((m) => m.name === 'TEST skyr'); i++) await page.waitForTimeout(100);
  const meal = rows('meal_logs').find((m) => m.name === 'TEST skyr');
  check(meal && meal.athlete_id === ATH && Number(meal.calories) === 120 && Number(meal.protein) === 20, 'meal on the server: 200 g → 120 kcal, 20 g protein');
  check(rows('saved_foods').some((f) => f.name === 'TEST skyr' && f.athlete_id === ATH), 'product saved for reuse (saved_foods, migration 0008)');
  await go('#today', '.water-row');
  check((await text('main')).includes('120'), 'Home counts the meal logged on Nutrition (120 kcal)');

  // ---- recipe version (0009) and a shopping list (0010)
  await go('#recipes', '.rc-card');
  await page.locator('.recipe-row a', { hasText: 'TEST chicken' }).click();
  await page.locator('#rc-facts').waitFor();
  await page.click('#rc-customize');
  await page.locator('.rc-ings li').first().locator('.rc-inc').click();
  await page.click('#rc-customize');
  await page.click('#rc-save-version');
  for (let i = 0; i < 50 && !rows('recipes').some((r) => r.variant_of); i++) await page.waitForTimeout(200);
  await sent();
  const versions = rows('recipes').filter((r) => r.variant_of);
  check(versions.length === 1 && versions[0].athlete_id === ATH && rows('recipes').some((r) => r.id === versions[0].variant_of && r.template_key === 'test-chicken-rice'), 'recipe version on the server with variant_of, original kept');
  await go('#prep-plan', '#add-more');
  await page.click('#add-more');
  await page.locator('#picker .pick-row', { hasText: 'TEST chicken' }).first().locator('.pick-add').click();
  await page.click('#pick-close');
  await page.click('#gen-list');
  await page.locator('.shop-item').first().waitFor({ timeout: 10000 });
  await page.locator('.shop-item', { hasText: 'Chicken breast' }).locator('.s-check').check();
  await page.locator('#save-status', { hasText: 'Saved' }).waitFor();
  await sent();
  const lists = rows('shopping_lists');
  check(lists.length === 1 && lists[0].athlete_id === ATH, 'shopping list on the server (shopping_lists, migration 0010)');
  check(rows('shopping_list_items').length >= 2 && rows('shopping_list_items').every((x) => x.list_id === lists[0].id && x.athlete_id === ATH), 'items carry the list id and the athlete id');
  check(rows('shopping_list_items').some((x) => x.name === 'Chicken breast' && x.checked), 'tick saved on the server');
  check(rows('meal_logs').length === 1 && rows('hydration_logs').length === 2, 'planning logged no food and no water');

  // ---- reload: everything comes back from the server
  await page.reload();
  await go('#lists', '.list-card');
  check(/1 of 2 items/.test(await text('.list-card.active')), 'after a reload the list and its tick are back');

  // ---- Fuel Strategy and Home agree on the program week
  await go('#today', '.water-row');
  check(/Week 1/.test(await text('main')), 'Home: week 1');
  await go('#fuel', '#fl-head');
  check(/Week 1/.test(await text('#fl-workout')) && /Aerobic Endurance/.test(await text('#fl-head')), "Fuel Strategy: today's workout, week 1");

  // ---- coach reads the athlete's lists and logs
  sb.db.profiles = [...(sb.db.profiles || []).filter((p) => p.id !== COACH), { id: COACH, display_name: 'Talya', role: 'coach', lang: 'en', settings: {} }];
  sb.db.coach_athletes = [{ coach_id: COACH, athlete_id: ATH }];
  await signInAs(COACH, 'coach@example.com');
  await page.locator('#coach-week, .coach-head, main h1').first().waitFor({ timeout: 20000 });
  await go('#lists', '.list-card');
  check(/1 of 2 items/.test(await text('.list-card.active')), "coach sees the athlete's shopping list");
  await go('#nutrition', '#daily-fuel');
  check((await text('#hydration .hydra-total')).startsWith('0.75') && (await text('#todays-meals')).includes('120'), "coach sees the athlete's water and food for today");
  const writesBefore = sb.log.length;
  await go('#fuel', '#fl-head');
  await go('#learn', '.fl-topic');
  check(sb.log.length === writesBefore, 'reading Fuel & Learn writes nothing');

  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  app.close(); sbServer.close();
  console.log(failed ? `\n${failed} FAILED` : '\nintegration ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
