// Coach view, against a small stand-in for Supabase's REST API (no real project needed; RLS is tested in SQL).
// The athlete sets up a program and sends a check-in; the coach signs in, lands on her dashboard, reads the
// athlete's week, answers the check-in and saves the weekly report — all written to the athlete's rows — and the
// athlete then sees the feedback on Today. Run: node tests/coach.cjs
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const ATH = '11111111-2222-4333-8444-555555555555';
const COACH = '99999999-2222-4333-8444-555555555555';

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
  const shots = process.env.SHOTS || path.join(__dirname, 'shots');
  fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  const check = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); console.log('ok -', msg); };
  const waitText = (sel, s, timeout = 10000) => page.waitForFunction(([q, x]) => [...document.querySelectorAll(q)].some((e) => !e.hidden && e.textContent.includes(x)), [sel, s], { timeout });

  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `export const SUPABASE_URL = '${sbUrl}'; export const SUPABASE_ANON_KEY = 'test-anon'; export const REAL_PHOTOS_OK = false;` }));
  await page.route('**/api/**', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"sign_in_required"}' }));
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600 * 24;
  const session = (id, email) => ({ access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: id, exp, role: 'authenticated' })}.sig`, refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: { id, email, aud: 'authenticated', role: 'authenticated' } });
  // Switching accounts the way a sign-out + sign-in would leave the device: new stored session, no offline copy.
  const signInAs = async (id, email, lang = 'en') => {
    await page.goto(base + '/#');
    await page.evaluate(async ([s, l]) => {
      localStorage.clear();
      localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s));
      localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: l }));
      await new Promise((r) => { const q = indexedDB.deleteDatabase('coach-talya-mirror'); q.onsuccess = q.onerror = q.onblocked = r; });
    }, [session(id, email), lang]);
    await page.reload();
  };

  // ---- athlete: program + a check-in ----
  await signInAs(ATH, 'athlete@example.com');
  await page.locator('#welcome-form').waitFor();
  await page.fill('#welcome-form [name=display_name]', 'Itai');
  await page.click('#welcome-form button[type=submit]');
  await page.locator('.water-row').waitFor({ timeout: 20000 });
  check((sb.db.programs || []).length === 1, 'athlete: program on the server');
  await page.goto(base + '/#checkin');
  await page.locator('#checkin-form').waitFor();
  for (const fs_ of await page.locator('#checkin-form .q.scale').all()) await fs_.locator('[data-v="4"]').click();
  await page.click('#checkin-form button[type=submit]');
  await page.waitForFunction(() => document.getElementById('coach-feedback'), null, { timeout: 8000 });
  check((sb.db.weekly_checkins || []).some((c) => c.athlete_id === ATH && c.submitted_at), 'athlete: check-in on the server');
  check(!(await page.locator('a[data-route=coach]').count()), 'athlete has no coach tab');

  // ---- link the coach (what the SQL in the guide does) ----
  sb.db.profiles.push({ id: COACH, display_name: 'Talya', role: 'coach', lang: 'en', settings: {} });
  (sb.db.coach_athletes ||= []).push({ coach_id: COACH, athlete_id: ATH });

  // ---- coach ----
  await signInAs(COACH, 'coach@example.com');
  await page.locator('#coach-flags').waitFor({ timeout: 20000 });
  check(page.url().endsWith('#coach'), 'coach lands on the dashboard');
  check(await page.locator('a[data-route=coach]').count() === 1 && !(await page.locator('a[data-route=today]').count()), 'coach nav: Coach tab instead of Today');
  await waitText('main h1 + p', 'Itai');
  check(true, "dashboard shows the athlete's name");
  await waitText('#coach-flags', 'waiting for your feedback');
  check(true, 'flag: check-in waiting for feedback');
  check(await page.locator('#coach-week .coach-workouts li').count() >= 3, "the athlete's planned workouts this week are listed");
  await waitText('#coach-report', 'This week for the coach');
  check(true, 'weekly report rendered from the athlete\'s data');
  check(await page.locator('#coach-checkin .report-row').count() >= 3, "check-in answers shown");
  if (process.env.SHOTS !== '0') await page.screenshot({ path: path.join(shots, '60-coach.png'), fullPage: true });

  await page.fill('#checkin-feedback [name=fb]', 'Great week. Keep the easy run easy.');
  await page.click('#checkin-feedback button[type=submit]');
  await waitText('#coach-checkin', 'Reviewed');
  const ci = sb.db.weekly_checkins.find((c) => c.athlete_id === ATH);
  check(ci.coach_feedback === 'Great week. Keep the easy run easy.' && ci.coach_reviewed_at && sb.db.weekly_checkins.length === 1, "feedback saved on the athlete's check-in (same row)");
  await page.waitForFunction(() => !document.getElementById('coach-flags').textContent.includes('waiting for your feedback'), null, { timeout: 8000 });
  check(true, 'check-in flag cleared after feedback');

  await page.fill('#report-notes [name=notes]', 'Volume fine, watch sleep.');
  await page.click('#report-notes button[type=submit]');
  await waitText('#report-notes', 'Report saved');
  await page.fill('#report-notes [name=notes]', 'Volume fine, watch sleep. Updated.');
  await page.click('#report-notes button[type=submit]');
  await page.waitForTimeout(500);
  const reps = sb.db.weekly_reports || [];
  check(reps.length === 1 && reps[0].athlete_id === ATH && reps[0].coach_notes.endsWith('Updated.') && reps[0].data?.training, 'weekly report saved once for the athlete, with the computed data; a second save replaces it');

  // The coach's writes elsewhere go to the athlete's rows.
  await page.goto(base + '/#today');
  await page.locator('.water-row').waitFor();
  await page.locator('.water-row .add-water[data-ml="250"]').click();
  await page.waitForTimeout(600);
  check((sb.db.hydration_logs || []).every((r) => r.athlete_id === ATH) && sb.db.hydration_logs.length === 1, "a coach's log goes to the athlete's data");
  await page.goto(base + '/#progress-running');
  await waitText('#garmin-box', 'connects and syncs the watch');
  check(true, 'coach does not get the Garmin connect/sync controls');

  // Language is the coach's own.
  await page.goto(base + '/#profile');
  await page.locator('#coach-account').waitFor();
  await page.click('[data-lang="he"]');
  await page.waitForTimeout(600);
  check(sb.db.profiles.find((p) => p.id === COACH).lang === 'he' && sb.db.profiles.find((p) => p.id === ATH).lang !== 'he', "coach's language saved on her own profile, not the athlete's");
  await page.goto(base + '/#coach');
  await page.locator('#coach-flags').waitFor();
  if (process.env.SHOTS !== '0') await page.screenshot({ path: path.join(shots, '61-coach-he.png'), fullPage: true });

  // ---- athlete sees the feedback ----
  await signInAs(ATH, 'athlete@example.com');
  await page.locator('.coach-feedback-card').waitFor({ timeout: 20000 });
  await waitText('.coach-feedback-card', 'Keep the easy run easy');
  check(true, 'athlete sees the new feedback on Today');
  if (process.env.SHOTS !== '0') await page.screenshot({ path: path.join(shots, '62-athlete-feedback.png') });

  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  app.close();
  sbServer.close();
  console.log('coach test passed');
})().catch((e) => { console.error(e); process.exit(1); });
