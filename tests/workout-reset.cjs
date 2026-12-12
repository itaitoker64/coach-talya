// Reset a workout that did not really happen (12 Dec 2026). Local mode, clock fixed at Sat 12 Dec 2026 20:00 Israel;
// program starts Sun 13 Dec. Taps on future days (done / in progress) are reset from the week list; everything else stays.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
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
  if (!process.env.BASE) await new Promise((r) => server.listen(0, r));
  const base = process.env.BASE || `http://localhost:${server.address().port}`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Jerusalem', serviceWorkers: 'block' });
  const liveCalls = [];
  page.on('request', (r) => /supabase\.co/.test(r.url()) && liveCalls.push(r.method() + ' ' + r.url()));
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const dialogs = [];
  let accept = true;
  page.on('dialog', (d) => { dialogs.push(d.message()); accept ? d.accept() : d.dismiss(); });
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = true;" }));
  await page.clock.install({ time: new Date('2026-12-12T20:00:00+02:00') });
  if (process.env.SHARE) await page.goto(process.env.SHARE);
  await page.goto(base + '/');
  await page.evaluate(() => localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: 'en' })));
  await page.reload();
  await page.locator('#welcome-form').waitFor();
  await page.fill('#welcome-form [name=display_name]', 'Itai Test');
  await page.selectOption('#welcome-form [name=sex]', 'male');
  await page.fill('#welcome-form [name=height_cm]', '178');
  const start = page.locator('#welcome-form [name=start]');
  if (await start.count()) await start.fill('2026-12-13');
  await page.click('#welcome-form button[type=submit]');
  await page.locator('a.card[href="#progress"]').waitFor();

  const openWeek = async (hash) => { await page.evaluate((h) => (location.hash = h), hash); await page.waitForTimeout(150); await page.locator('.day-row').first().waitFor(); await page.waitForTimeout(300); };

  // Seed the state from the screenshot: Upper (Sun) done with sets and an answer and a matched watch run, Speed (Mon)
  // in progress, Recovery (Tue) done. Plus things that must survive: Lower (Wed) done with its own sets, a matched
  // activity of its own, and a Hybrid moved from Sat 19 to Fri 18 and done (reset keeps the move).
  const ids = await page.evaluate(async () => {
    const data = await import('/js/data.js');
    const { ctx } = await import('/js/ctx.js');
    const P = await import('/js/program.js');
    const b = ctx.bundle;
    const uid = data.userId();
    const item = async (d, kind) => ((await P.itemsByDate(b, d, d)).get(d) || []).find((i) => i.template?.kind === kind || i.template?.key === kind);
    const upper = await item('2026-12-13', 'strength');
    const speed = await item('2026-12-14', 'run_intervals');
    const rec = await item('2026-12-15', 'recovery');
    const lower = await item('2026-12-16', 'strength');
    const hyb = await item('2026-12-19', 'hybrid');
    const sU = await P.setStatus(upper, 'completed');
    const sS = await P.setStatus(speed, 'in_progress');
    const sR = await P.setStatus(rec, 'completed');
    const sL = await P.setStatus(lower, 'completed');
    await P.reschedule(hyb, '2026-12-18');
    hyb.session = (await data.list('workout_sessions', { workout_id: hyb.template.id }))[0];
    const sH = await P.setStatus(hyb, 'completed');
    const set = (s, i) => data.save('set_logs', { athlete_id: uid, session_id: s.id, exercise_name: 'Test', set_index: i, weight: 50, reps: 8, done: true });
    await set(sU, 1); await set(sU, 2); await set(sL, 1); await set(sH, 1);
    await data.save('wellness_logs', { athlete_id: uid, date: '2026-12-13', session_id: sU.id, pain: 0, notes: 'tap' });
    await data.save('wellness_logs', { athlete_id: uid, date: '2026-12-16', session_id: sL.id, pain: 1, notes: 'keep' });
    const act = (s, ext) => data.save('activities', { athlete_id: uid, source: 'garmin', external_id: ext, sport: 'running', start_time: '2026-12-12T08:00:00Z', local_date: '2026-12-12', distance_m: 5000, matched_session_id: s.id, match_status: 'auto', match_score: 0.9 });
    await act(sU, 'g1'); await act(sL, 'g2');
    localStorage.setItem('coach-talya.strength-clock:' + uid + ':' + sU.id, '{"pausedTotal":5}');
    localStorage.setItem('coach-talya.strength-clock:' + uid + ':' + sL.id, '{"pausedTotal":7}');
    data.invalidate?.();
    return { U: sU.id, S: sS.id, R: sR.id, L: sL.id, H: sH.id, uid };
  });
  const state = () => page.evaluate(async (ids) => {
    const data = await import('/js/data.js');
    data.invalidate?.();
    const sessions = await data.list('workout_sessions', {});
    const sets = await data.list('set_logs', {});
    const well = await data.list('wellness_logs', {});
    const acts = await data.list('activities', {});
    const by = (id) => sessions.find((s) => s.id === id) || null;
    return {
      n: sessions.length, U: by(ids.U), S: by(ids.S), R: by(ids.R), L: by(ids.L), H: by(ids.H),
      setsU: sets.filter((x) => x.session_id === ids.U).length, setsL: sets.filter((x) => x.session_id === ids.L).length, setsH: sets.filter((x) => x.session_id === ids.H).length,
      wellU: well.filter((x) => x.session_id === ids.U).length, wellL: well.filter((x) => x.session_id === ids.L).length,
      actU: acts.find((a) => a.external_id === 'g1'), actL: acts.find((a) => a.external_id === 'g2'), acts: acts.length,
      clockU: localStorage.getItem('coach-talya.strength-clock:' + ids.uid + ':' + ids.U), clockL: localStorage.getItem('coach-talya.strength-clock:' + ids.uid + ':' + ids.L),
    };
  }, ids);

  await openWeek('#training?wk=1');
  const pills = async () => (await page.locator('.week-row .status-pill').allInnerTexts()).length;
  check(await pills() === 5, `five workouts carry a status before the reset (${await pills()})`);
  check(await page.locator('.week-reset').count() === 5, 'each started or done workout has a reset button; planned ones do not');
  check(await page.locator('.day-row').count() === 7, 'seven days');
  await page.screenshot({ path: path.join(SHOTS, 'wr-01-before-en.png'), fullPage: true });

  const resetBtn = (id) => page.locator(`.week-reset[data-reset="${id}"]`);
  // Cancel in the confirmation changes nothing.
  accept = false;
  await resetBtn(ids.U).click();
  await page.waitForTimeout(400);
  let s = await state();
  check(dialogs.length === 1 && /Reset this workout\?/.test(dialogs[0]), `asks first (${dialogs[0]})`);
  check(s.U?.status === 'completed' && s.setsU === 2, 'cancel keeps the workout and its sets');
  accept = true;

  // Reset Upper (done, with sets, answer, watch activity, timer).
  await resetBtn(ids.U).click();
  await page.waitForTimeout(700);
  s = await state();
  check(s.U === null, 'Upper Body: session removed, the workout is planned again');
  check(s.setsU === 0 && s.wellU === 0, 'its sets and "how was it?" answer are removed');
  check(s.actU && s.actU.matched_session_id === null && s.actU.match_status === 'unmatched', 'the watch activity stays, only unlinked');
  check(s.clockU === null, 'its timer state on this phone is cleared');
  check(s.L?.status === 'completed' && s.setsL === 1 && s.wellL === 1 && s.actL?.matched_session_id === ids.L && s.clockL !== null, 'Lower Body (not reset): status, sets, answer, watch link and timer untouched');
  check(s.acts === 2, 'no activity deleted');
  check((await page.locator('.day-row').nth(0).locator('.status-pill').count()) === 0 && await page.locator('.day-row').nth(0).locator('a.week-row').getAttribute('href') === `#workout?w=${await page.locator('.day-row').nth(0).locator('a.week-row').getAttribute('data-w')}&d=2026-12-13`, 'Sunday shows Upper Body as planned again, opening the plan');

  // Speed (in progress) and Recovery (done).
  await resetBtn(ids.S).click(); await page.waitForTimeout(600);
  await resetBtn(ids.R).click(); await page.waitForTimeout(600);
  s = await state();
  check(s.S === null && s.R === null, 'Speed & Anaerobic (in progress) and Recovery Day (done) reset');

  // Hybrid moved to Friday and done: keeps its day, goes back to planned.
  await resetBtn(ids.H).click(); await page.waitForTimeout(600);
  s = await state();
  check(s.H && s.H.status === 'planned' && s.H.scheduled_date === '2026-12-18' && s.H.original_date === '2026-12-19' && s.H.completed_at === null, 'a moved workout keeps its new day and becomes planned');
  check(s.setsH === 0, 'its sets are removed');
  const names = await page.locator('.week-row b').allInnerTexts();
  check(JSON.stringify(names) === JSON.stringify(['Upper Body', 'Speed & Anaerobic', 'Recovery Day', 'Lower Body', 'Aerobic Endurance', 'Recovery Day', 'Hybrid']), `week order: ${names.join(' · ')}`);
  check(await page.locator('.day-row').nth(5).locator('.week-row').count() === 2 && await page.locator('.day-row').nth(6).locator('.week-row').count() === 0, 'Hybrid stays on Friday next to Recovery Day; Saturday is free');
  check(await pills() === 1 && await page.locator('.week-reset').count() === 1, 'only Lower Body still shows done');
  check((await page.locator('.week-progress').innerText()).includes('1 of 5'), 'progress: 1 of 5');
  check(s.n === 2, `two sessions left: Lower (done) and the moved Hybrid (planned) — ${s.n}`);

  // Persists after reload.
  await page.reload();
  await page.waitForFunction(() => document.querySelector('main')?.children.length > 0);
  await page.waitForTimeout(500);
  await openWeek('#training?wk=1');
  check(await pills() === 1, 'after reload: still only Lower Body done');
  await page.screenshot({ path: path.join(SHOTS, 'wr-02-after-en.png'), fullPage: true });

  // Hebrew label.
  await page.evaluate(() => (location.hash = '#profile'));
  await page.locator('[data-lang=he]').first().click();
  await page.waitForTimeout(500);
  await openWeek('#training?wk=1');
  const label = (await page.locator('.week-reset').first().innerText()).trim();
  check(label === 'איפוס אימון', `Hebrew label (${label})`);
  await page.screenshot({ path: path.join(SHOTS, 'wr-03-after-he.png'), fullPage: true });

  check(errors.length === 0, `no page errors (${errors.slice(0, 3).join(' | ')})`);
  check(liveCalls.length === 0, 'no calls to the live database');
  await browser.close(); server.close();
  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
