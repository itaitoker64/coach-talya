// Coach view, against a small stand-in for Supabase's REST API (no real project needed; RLS is tested in SQL).
// The athlete sets up a program and sends a check-in; the coach signs in, lands on her dashboard, reads the
// athlete's week, answers the check-in and saves the weekly report — all written to the athlete's rows — and the
// athlete then sees the feedback on Today. Run: node tests/coach.cjs
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const waitTrue = async (page, fn, arg, timeout = 15000) => { const t0 = Date.now(); while (!(await page.evaluate(fn, arg))) { if (Date.now() - t0 > timeout) throw new Error('timed out waiting for: ' + String(fn).slice(0, 120)); await page.waitForTimeout(100); } }; // page.waitForFunction does not await an async predicate (a Promise is truthy)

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
  // Writes go out in the background: wait until the phone's outbox is empty before reading the server's copy.
  const waitSent = () => waitTrue(page, async () => (await (await import('/js/data.js')).queueState()).pending === 0);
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
  // The program is made from the previous program file — the state of the live athlete before the coach's update.
  const OLD_TPL = fs.readFileSync(path.join(__dirname, 'fixtures/program-hybrid-12wk.unversioned.json'), 'utf8');
  await page.route('**/data/program-hybrid-12wk.json', (r) => r.fulfill({ contentType: 'application/json', body: OLD_TPL }));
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

  // Two workouts finished (today and yesterday) without an effort rating: Today asks, one at a time.
  const ids = await page.evaluate(async () => {
    const data = await import('/js/data.js');
    const { ctx } = await import('/js/ctx.js');
    const { isoDate, addDays } = await import('/js/state.js');
    const today = isoDate();
    const strength = ctx.bundle.templates.find((x) => x.kind === 'strength');
    const run = ctx.bundle.templates.find((x) => x.kind === 'run_easy');
    const mk = (tpl, d) => ({ workout_id: tpl.id, workout_name: tpl.name, program_id: ctx.bundle.program.id, original_date: d, scheduled_date: d,
      status: 'completed', started_at: new Date().toISOString(), completed_at: new Date().toISOString(), rpe: null, notes: '', overrides: {} });
    const a = await data.save('workout_sessions', mk(strength, today));
    const b = await data.save('workout_sessions', mk(run, addDays(today, -1)));
    // History on the program's first prescription (an empty one in the old file): it must survive the update.
    const upper = ctx.bundle.templates.find((x) => x.key === 'upper');
    const main = ctx.bundle.blocks.find((x) => x.workout_id === upper.id && x.kind === 'main');
    const bench = ctx.bundle.prescriptions.filter((x) => x.block_id === main.id).sort((x, y) => x.sort - y.sort)[0];
    const log = await data.save('set_logs', { session_id: a.id, prescription_id: bench.id, exercise_id: bench.exercise_id, exercise_name: 'Barbell Bench Press',
      set_index: 0, is_warmup: false, weight: 70, reps: 6, rir: 2, done: true });
    // A hybrid session with a tick on a cool-down exercise the approved correction removes: the tick must stay.
    const hybrid = ctx.bundle.templates.find((x) => x.key === 'hybrid');
    const hyBlocks = ctx.bundle.blocks.filter((x) => x.workout_id === hybrid.id && (x.kind === 'warmup' || x.kind === 'cooldown')).map((x) => x.id);
    const cool = ctx.bundle.blocks.find((x) => x.workout_id === hybrid.id && x.kind === 'cooldown');
    const coolFirst = ctx.bundle.prescriptions.filter((x) => x.block_id === cool.id).sort((x, y) => x.sort - y.sort)[0];
    const coolName = ctx.bundle.exerciseById.get(coolFirst.exercise_id).name;
    const h = await data.save('workout_sessions', mk(hybrid, addDays(today, -2)));
    const hlog = await data.save('set_logs', { session_id: h.id, prescription_id: coolFirst.id, exercise_id: coolFirst.exercise_id, exercise_name: coolName, set_index: 0, is_warmup: true, done: true });
    return { a: a.id, b: b.id, h: h.id, hdate: addDays(today, -2), hlog: hlog.id, coolFirst: coolFirst.id, coolName, hyPres: ctx.bundle.prescriptions.filter((x) => hyBlocks.includes(x.block_id)).map((x) => x.id),
      bench: bench.id, log: log.id, upper: upper.id, upperDays: upper.weekdays, presCount: ctx.bundle.prescriptions.length, presIds: ctx.bundle.prescriptions.map((p) => p.id) };
  });
  await page.unroute('**/data/program-hybrid-12wk.json');
  await page.goto(base + '/#today');
  // Approved Home (2026-12-11): the old "How was it?" RPE / pain prompt is not shown for program workouts.
  await page.locator('a.card[href="#progress"]').waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  check(await page.locator('#after-workout:not([hidden]) .rpe-scale').count() === 0, 'approved Home: no old RPE prompt after a finished program workout');
  // A pain report recorded earlier (older app version) still reaches the coach: seed it as stored data.
  Object.assign(sb.db.workout_sessions.find((x) => x.id === ids.a), { rpe: 7 });
  (sb.db.wellness_logs ||= []).push({ id: require('crypto').randomUUID(), athlete_id: ATH, session_id: ids.a, date: sb.db.workout_sessions.find((x) => x.id === ids.a).scheduled_date,
    pain: 4, pain_area: 'knee', notes: 'tight on the last set', created_at: new Date().toISOString() });

  // ---- 8 weeks of watch, weight and meal rows (test-only), so the dashboard has numbers to show ----
  const iso = (d) => d.toISOString().slice(0, 10);
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(new Date(d.getTime() - d.getTimezoneOffset() * 60000)); };
  const uuid = () => require('crypto').randomUUID();
  for (let n = 0; n < 56; n++) {
    const d = day(n);
    sb.db.daily_metrics ||= [];
    sb.db.daily_metrics.push({ id: uuid(), athlete_id: ATH, date: d, metric: 'resting_hr', value: 52 + (n % 7 === 0 ? 2 : 0) - Math.floor((56 - n) / 14), source: 'garmin', sync_status: 'synced' });
    sb.db.daily_metrics.push({ id: uuid(), athlete_id: ATH, date: d, metric: 'steps', value: 8000 + ((n * 937) % 4000), source: 'garmin', sync_status: 'synced' });
    if (n % 3 === 0) (sb.db.measurements ||= []).push({ id: uuid(), athlete_id: ATH, date: d, kind: 'weight', value: 84 + n * 0.04, unit: 'kg', source: 'manual' });
    if (n % 2 === 0) (sb.db.meal_logs ||= []).push({ id: uuid(), athlete_id: ATH, date: d, slot: 'lunch', name: 'Lunch', source: 'manual', items: [], calories: 2600 + (n % 5) * 60, protein: 165 + (n % 4) * 5, carbs: 300, fat: 80, created_at: new Date().toISOString() });
    if (n % 7 === 1 || n % 7 === 4) (sb.db.activities ||= []).push({ id: uuid(), athlete_id: ATH, source: 'garmin', external_id: 'g' + n, sport: 'running', name: 'Run',
      start_time: d + 'T06:00:00Z', local_date: d, duration_sec: 1800 + n * 10, distance_m: 5000 + ((n * 371) % 3000), avg_hr: 145, match_status: 'unplanned', sync_status: 'synced' });
  }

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
  await waitText('#coach-flags', 'Pain reported once');
  check(true, 'flag: pain reported this week');
  await waitText('#coach-week', 'pain 4/10 · knee');
  await waitText('#coach-week', 'tight on the last set');
  check(true, "the athlete's pain and note show on the workout");
  await page.locator('#coach-hero .hero-ring').waitFor({ timeout: 10000 });
  check(await page.locator('#coach-hero .hero-tile').count() === 4, 'week at a glance: workouts ring and four tiles');
  await page.locator('#coach-trends .trend-row').first().waitFor({ timeout: 10000 });
  check(await page.locator('#coach-trends .trend-row').count() >= 6, '8-week trends rendered (workouts, running, resting HR, steps, weight, nutrition)');
  await waitText('#coach-hero .hero-tile.ht-run', 'km');
  check(true, 'hero shows this week\'s running from the watch');
  check(await page.locator('#coach-week .coach-workouts li').count() >= 3, "the athlete's planned workouts this week are listed");
  await waitText('#coach-report', 'This week for the coach');
  check(true, 'weekly report rendered from the athlete\'s data');
  await waitText('#coach-flags', 'program file has a newer version');
  check(true, 'flag: the coach\'s program file has changes for this athlete');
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

  // The program update, applied by the coach: in place, history kept.
  const sessionsBefore = JSON.stringify(sb.db.workout_sessions);
  const logsBefore = JSON.stringify(sb.db.set_logs);
  await page.goto(base + '/#training');
  await page.locator('#program-update').waitFor({ timeout: 10000 });
  check((await page.locator('#program-update').textContent()).includes('Upper Body'), 'Training shows the update, workout by workout');
  if (process.env.SHOTS !== '0') await page.locator('#program-update').screenshot({ path: path.join(shots, '64-program-update.png') });
  await page.click('#pu-apply');
  await page.waitForFunction(() => !document.getElementById('program-update'), null, { timeout: 15000 });
  await waitSent();
  const pres = sb.db.exercise_prescriptions.filter((r) => r.athlete_id === ATH);
  const benchNow = pres.find((r) => r.id === ids.bench);
  check(benchNow && benchNow.sets === 4 && benchNow.reps === '3–5; 3×6–8' && benchNow.status === 'approved', 'the bench prescription is filled in place (same id)');
  // The approved program file (2026-12-11.2) adds preparation, warm-up and cooldown items: count them, none removed.
  const presNow = new Set(pres.map((r) => r.id));
  const gone = ids.presIds.filter((id) => !presNow.has(id));
  check(gone.length > 0 && gone.every((id) => ids.hyPres.includes(id)) && gone.includes(ids.coolFirst),
    `${gone.length} obsolete Hybrid warm-up / cool-down rows removed from the template, nothing outside the corrected blocks`);
  check(sb.db.exercises.filter((e) => e.athlete_id === ATH && e.name === 'Bench Press').length === 1 && !sb.db.exercises.some((e) => e.athlete_id === ATH && e.name === 'Barbell Bench Press'),
    'Barbell Bench Press renamed to Bench Press in place: one exercise, no duplicate');
  check(JSON.stringify(sb.db.workout_sessions) === sessionsBefore && JSON.stringify(sb.db.set_logs) === logsBefore && sb.db.set_logs.some((l) => l.id === ids.log && l.prescription_id === ids.bench),
    'workout history untouched: sessions and logged sets unchanged, the logged set still points at its prescription');
  check(sb.db.set_logs.some((l) => l.id === ids.hlog && l.exercise_name === ids.coolName), 'the tick on the removed cool-down exercise is still in the history');
  await page.goto(base + `/#workout?s=${ids.h}`);
  await page.locator('.session-hero').first().waitFor({ timeout: 10000 });
  if (await page.locator('#st-review').count()) await page.click('#st-review');
  await page.locator('#st-orphans').waitFor({ timeout: 10000 }).catch(() => {});
  check(((await page.locator('#st-orphans').textContent().catch(() => '')) || '').includes(ids.coolName), `the hybrid workout shows "${ids.coolName}" under Logged earlier`);
  const upperNow = sb.db.workout_templates.find((w) => w.id === ids.upper);
  check(upperNow.status === 'approved' && JSON.stringify(upperNow.weekdays) === JSON.stringify(ids.upperDays), 'workout approved, its days unchanged');
  await page.goto(base + '/#coach');
  await page.locator('#coach-flags').waitFor();
  await page.waitForTimeout(300);
  check(!(await page.locator('#coach-flags').textContent()).includes('program file has a newer version'), 'after the update the flag is gone');

  // The coach's writes elsewhere go to the athlete's rows.
  await page.goto(base + '/#today');
  await page.locator('.water-row').waitFor();
  await page.locator('.water-row .add-water[data-ml="250"]').click();
  await page.waitForTimeout(600);
  check((sb.db.hydration_logs || []).every((r) => r.athlete_id === ATH) && sb.db.hydration_logs.length === 1, "a coach's log goes to the athlete's data");
  await page.goto(base + '/#progress-running');
  await waitText('#garmin-box', 'connects and syncs the watch');
  check(true, 'coach does not get the Garmin connect/sync controls');
  const DETAIL_RUN = ['#run-efficiency', '#interval-consistency', '#hr-recovery'];
  const DETAIL_TRAIN = ['#muscle-sets', '#volume', '#fraction-form'];
  const present = async (sels) => (await Promise.all(sels.map((q) => page.locator(q).count()))).map((n, i) => (n ? sels[i] : null)).filter(Boolean);
  check((await present(DETAIL_RUN)).length === 3, "coach: running efficiency, interval consistency and HR recovery in the athlete's running analytics");
  await page.goto(base + '/#progress-training');
  await page.locator('#ex-progress').waitFor();
  check((await present(DETAIL_TRAIN)).length === 3, 'coach: sets per muscle (with the secondary-muscle factor) and weekly volume');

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
  await page.goto(base + '/#training');
  await page.locator('.day-row').first().waitFor();
  check(!(await page.locator('details.phase').count()) && !(await page.locator('a[href^="#plan-workout"]').count()) && !(await page.locator('#program-update').count()),
    'athlete with a coach: the week to train, no program editor');
  await page.goto(base + `/#plan-workout?id=${ids.upper}`);
  await page.waitForFunction(() => location.hash.startsWith('#training'), null, { timeout: 8000 });
  check(true, 'the program editor link sends the athlete back to Training');
  await page.goto(base + '/#challenges');
  await page.locator('main h1').waitFor();
  check(!(await page.locator('a[href^="#challenge-edit"]').count()), 'challenges are set by the coach: no create or edit links for the athlete');
  if (process.env.SHOTS !== '0') await page.screenshot({ path: path.join(shots, '62-athlete-feedback.png') });
  await page.goto(base + '/#progress-training');
  await page.locator('#ex-progress').waitFor();
  check((await page.locator('#prs').count()) === 1 && !(await present([...DETAIL_TRAIN, '#ex-history'])).length,
    'athlete with a coach: exercise progress and records, without the per-muscle, volume and set-history detail');
  const tabs = await page.locator('.subnav a').evaluateAll((as) => as.map((a) => [a.getAttribute('href'), a.textContent.trim()]));
  check(tabs[0][1] === 'My journey' && tabs.at(-1)[0] === '#progress-details' && tabs.at(-1)[1] === 'Measurements', 'Progress tabs: My journey first, Measurements last');
  await page.goto(base + '/#progress-running');
  await page.locator('#run-pace').waitFor();
  check((await page.locator('#run-weekly').count()) === 1 && !(await present(DETAIL_RUN)).length,
    'athlete with a coach: weekly distance and pace, without efficiency, interval consistency and HR recovery');
  if (process.env.SHOTS !== '0') await page.screenshot({ path: path.join(shots, '63-athlete-running.png'), fullPage: true });

  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  app.close();
  sbServer.close();
  console.log('coach test passed');
})().catch((e) => { console.error(e); process.exit(1); });
