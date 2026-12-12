// Offline logging in Supabase mode, against a small stand-in for Supabase's REST API (no real project needed).
// The app is opened with a stored session, the connection is cut, things are logged, and the connection comes
// back: the writes must reach the server in order, and a write the server refuses must be kept and shown.
// Run: node tests/offline.cjs
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const UID = '11111111-2222-4333-8444-555555555555';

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

(async () => {
  const app = await serveApp();
  const sb = fakeSupabase();
  const sbServer = await sb.server;
  const base = `http://localhost:${app.address().port}`;
  const sbUrl = `http://localhost:${sbServer.address().port}`;
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  const check = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); console.log('ok -', msg); };
  const waitText = (sel, s, timeout = 8000) => page.waitForFunction(([q, x]) => [...document.querySelectorAll(q)].some((e) => !e.hidden && e.textContent.includes(x)), [sel, s], { timeout });

  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `export const SUPABASE_URL = '${sbUrl}'; export const SUPABASE_ANON_KEY = 'test-anon'; export const REAL_PHOTOS_OK = false;` }));
  await page.route('**/api/**', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"sign_in_required"}' }));
  // A stored session, as supabase-js keeps it after sign-in.
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600 * 24;
  const jwt = `${b64({ alg: 'HS256' })}.${b64({ sub: UID, exp, role: 'authenticated' })}.sig`;
  const session = { access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: { id: UID, email: 'test@example.com', aud: 'authenticated', role: 'authenticated' } };
  await page.goto(base + '/');
  await page.evaluate(([s]) => { localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s)); localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: 'en' })); }, [session]);
  await page.reload();

  // Online: set up the program; it lands on the server.
  await page.locator('#welcome-form').waitFor();
  await page.fill('#welcome-form [name=display_name]', 'Offline test');
  await page.click('#welcome-form button[type=submit]');
  await page.locator('.water-row').waitFor({ timeout: 20000 });
  check((sb.db.programs || []).length === 1 && (sb.db.workout_templates || []).length > 3, 'online: program saved to the server');
  check(await page.locator('#sync-state').isHidden(), 'online with nothing waiting: no connection badge');

  // Offline: log water twice and a weight. The screen shows them; the server does not have them yet.
  await context.setOffline(true);
  await waitText('#sync-state', 'Offline');
  check(true, 'offline badge shown');
  await page.locator('.water-row .add-water[data-ml="250"]').click();
  await waitText('.water-label', '0.25');
  await page.locator('.water-row .add-water[data-ml="500"]').click();
  await waitText('.water-label', '0.75');
  check(true, 'offline: water logged and shown on Today (0.75 l)');
  // Weight is logged in Progress → Measurements (Quick Actions left Home in the correction stage).
  await page.evaluate(() => (location.hash = '#progress-details'));
  await page.locator('#w-form').waitFor();
  await page.fill('#w-form [name=v]', '81.5');
  await page.click('#w-form button');
  await waitText('main', '81.5');
  await page.click('a[data-route=today]');
  await page.locator('.water-row').waitFor();
  check(true, 'offline: weight logged and shown');
  await waitText('#sync-state', '3 waiting');
  check(true, 'badge counts 3 changes waiting');
  if (process.env.SHOTS !== '0') await page.screenshot({ path: path.join(process.env.SHOTS || path.join(__dirname, 'shots'), '50-offline.png') });
  check(!(sb.db.hydration_logs || []).length && !(sb.db.measurements || []).length, 'nothing reached the server while offline');
  await page.click('a[data-route=nutrition]');
  await waitText('main', '0.75');
  check(true, 'offline: Nutrition opens from the phone copy, with the water logged offline');
  await page.click('a[data-route=today]');
  await page.locator('.water-row').waitFor();

  // Back online: sent in order, badge gone, server has everything.
  await context.setOffline(false);
  await page.waitForFunction(() => document.getElementById('sync-state').hidden, null, { timeout: 10000 });
  check((sb.db.hydration_logs || []).length === 2 && (sb.db.hydration_logs || []).reduce((a, r) => a + r.ml, 0) === 750, 'online again: both water entries on the server');
  check((sb.db.measurements || []).some((r) => r.kind === 'weight' && r.value === 81.5), 'online again: weight on the server');
  check(await page.evaluate(async () => (await (await import('/js/data.js')).queueState()).pending === 0), 'outbox empty');

  // A write the server refuses stays on the phone, marked, and can be removed.
  await context.setOffline(true);
  await page.evaluate(async () => { const d = await import('/js/data.js'); await d.save('hydration_logs', { date: new Date().toISOString().slice(0, 10), ml: 999, electrolytes: false }); });
  await context.setOffline(false);
  await waitText('#sync-state', '1 not saved');
  check((sb.db.hydration_logs || []).length === 2, 'refused write not on the server, shown as "1 not saved"');
  await page.click('#sync-state');
  await page.waitForFunction(() => document.getElementById('sync-state').hidden, null, { timeout: 5000 });
  check(true, 'refused write removed after confirming; badge gone');

  // Writes while online go straight through (no queue).
  const before = sb.log.length;
  await page.locator('.water-row .add-water[data-ml="250"]').click();
  await page.waitForFunction(() => document.querySelector('.water-label')?.textContent.includes('1.00'), null, { timeout: 8000 });
  check(sb.log.length === before + 1 && (sb.db.hydration_logs || []).length === 3, 'online write sent at once');

  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  app.close();
  sbServer.close();
  console.log('offline test passed');
})().catch((e) => { console.error(e); process.exit(1); });
