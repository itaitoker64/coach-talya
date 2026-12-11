// Stage 05 — Guided aerobic run (Aerobic Endurance): overview per week, three stages, timer, voice (talk test every
// 5 min, halfway, last minute, end of main, end of workout), reopening, summary from real sources only (watch series in
// the timed main part, phone GPS, manual distance), pace and heart rate on one timeline, earlier runs for comparison.
// Local mode (IndexedDB), clock Thursday 10 Dec 2026, 07:00 Israel; the program starts Sun 6 Dec (week 1).
// BASE=https://… (and SHARE=<share link>) runs the same checks against a deployed preview, still in local mode.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok' : 'FAIL'} - ${msg}`); if (!ok) failed++; };
const plain = (s) => String(s).replace(/[⁦-⁩⁠‎‏]/g, '');
const COLORS = { warmup: 'rgb(152, 111, 53)', main: 'rgb(32, 107, 88)', cooldown: 'rgb(104, 97, 131)' };

const STUBS = ({ geo }) => {
  window.__said = [];
  Object.defineProperty(window, 'speechSynthesis', { value: { speak: (u) => window.__said.push(u.text), cancel() {}, getVoices: () => [] }, configurable: true });
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  if (geo === 'track') {
    // A steady 2.5 m/s run north, one fix every 2 s (6:40 /km).
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
      watchPosition: (ok) => { let lat = 32.08; const id = setInterval(() => { lat += 5 / 111320; ok({ coords: { latitude: lat, longitude: 34.78, accuracy: 5 }, timestamp: Date.now() }); }, 2000); return id; },
      clearWatch: (id) => clearInterval(id),
    } });
  }
};

async function setup(browser, base, lang, { viewport = { width: 390, height: 844 }, geo = '' } = {}) {
  const page = await browser.newPage({ viewport, timezoneId: 'Asia/Jerusalem', serviceWorkers: 'block' });
  const errors = [], liveCalls = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => /supabase\.co/.test(r.url()) && liveCalls.push(r.method() + ' ' + r.url()));
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = true;" }));
  await page.addInitScript(STUBS, { geo });
  await page.clock.install({ time: new Date('2026-12-10T07:00:00+02:00') });
  if (process.env.SHARE) await page.goto(process.env.SHARE);
  await page.goto(base + '/');
  await page.evaluate(() => localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: 'en' })));
  await page.reload();
  await page.locator('#welcome-form').waitFor();
  await page.fill('#welcome-form [name=display_name]', 'Itai Toker');
  await page.selectOption('#welcome-form [name=sex]', 'male');
  await page.fill('#welcome-form [name=height_cm]', '178');
  const start = page.locator('#welcome-form [name=start]');
  if (await start.count()) await start.fill('2026-12-06');
  await page.click('#welcome-form button[type=submit]');
  await page.locator('a.card[href="#progress"]').waitFor();
  if (lang === 'he') {
    await page.evaluate(() => (location.hash = '#profile'));
    await page.locator('[data-lang=he]').first().click();
    await page.waitForTimeout(500);
  }
  const id = await page.evaluate(async () => (await import('/js/ctx.js')).ctx.bundle.templates.find((t) => t.kind === 'run_easy').id);
  return { page, errors, liveCalls, id };
}

const helpers = (page, id) => ({
  open: async (d) => { await page.evaluate((h) => (location.hash = h), `#workout?w=${id}&d=${d}`); await page.waitForTimeout(150); await page.locator('.session-hero').first().waitFor(); await page.waitForTimeout(150); },
  db: (table) => page.evaluate(async (t) => (await import('/js/data.js')).list(t, {}), table),
  said: () => page.evaluate(() => window.__said.slice()),
  stage: async () => plain(await page.locator('#gd-stage').innerText()),
  bg: () => page.locator('#gd-active').evaluate((e) => getComputedStyle(e).backgroundColor),
  noOverflow: () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  goal: async (gid) => plain(await page.locator('#' + gid).innerText()).replace(/\s+/g, ' '),
  // "6:30" must be drawn to the left of "7:15", also on a right-to-left page.
  paceOrder: (sel) => page.evaluate((s) => {
    const root = document.querySelector(s);
    if (!root) return 'missing';
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const at = (needle) => { for (let n = w.currentNode = root; (n = w.nextNode()); ) { const i = n.data.indexOf(needle); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + needle.length); return r.getBoundingClientRect().left; } } return null; };
    const a = at('6:30'), b = at('7:15');
    return a == null || b == null ? 'missing' : a < b ? 'ltr' : 'reversed';
  }, sel),
});

async function run(browser, base, lang) {
  const { page, errors, liveCalls, id } = await setup(browser, base, lang);
  const H = helpers(page, id);
  const P = `[${lang}]`;
  const L = (he, en) => (lang === 'he' ? he : en);

  // ---- overview per week: 7 + main + 8 minutes; RPE 3–4, week 12 2–3
  for (const [d, est, main, rpe] of [['2026-12-10', '40:00', 25, '3–4'], ['2026-12-17', '45:00', 30, '3–4'], ['2027-02-11', '1:00:00', 45, '3–4'], ['2027-02-25', '40:00', 25, '2–3']]) {
    await H.open(d);
    const hero = plain(await page.locator('.session-hero').innerText());
    check(hero.includes('Aerobic Endurance') && hero.includes('Easy Run') && hero.includes(est) && plain(await page.locator('#gd-hero-line').innerText()) === L(`עיקרי ${main} דק׳ · עצימות שיחתית · RPE ${rpe}`, `Main ${main} min · Conversational · RPE ${rpe}`), `${P} ${d}: ${est}, main ${main} min, RPE ${rpe}`);
    const secs = plain((await page.locator('.gd-sec h2').allInnerTexts()).join(' | '));
    check(secs === L(`חימום · 7 דק׳ | עיקרי · ${main} דק׳ | שחרור · 8 דק׳`, `Warm-up · 7 min | Main · ${main} min | Cooldown · 8 min`), `${P} ${d}: sections ${secs}`);
  }
  await H.open('2026-12-10');
  check((await H.paceOrder('#gd-main-line')) === 'ltr' && plain(await page.locator('#gd-main-line').innerText()).includes(L('6:30–7:15 לק״מ', '6:30–7:15 /km')), `${P} conversational pace 6:30–7:15, drawn in order`);
  check(!/stability|יציבות|first half|מחצית ראשונה/i.test(await page.locator('main').innerText()), `${P} no Aerobic Stability anywhere`);
  if (lang === 'en') check(!/[֐-׿]/.test(await page.locator('main').innerText()), `${P} no Hebrew on the English overview`);
  check(await H.noOverflow(), `${P} no horizontal overflow (overview)`);
  await page.screenshot({ path: path.join(SHOTS, `af-01-overview-${lang}.png`), fullPage: true });
  check((await H.db('workout_sessions')).length === 0, `${P} looking at four weeks creates no session`);

  // ---- warm-up
  await page.click('#gd-start');
  await page.waitForTimeout(300);
  check((await H.stage()) === 'Joint Mobility' && (await page.locator('#gd-clock').innerText()) === '2:00' && (await H.bg()) === COLORS.warmup, `${P} warm-up: Joint Mobility 2:00, ochre`);
  check((await page.locator('#gd-active > div span').count()) === 3, `${P} progress shows three stages`);
  await page.click('#gd-next');
  check((await H.stage()) === 'Hip Hinge to Deep Squat' && (await page.locator('#gd-next').innerText()) === L('בוצע', 'Done'), `${P} Hip Hinge to Deep Squat is a manual stage (Done)`);
  await page.click('#gd-next');
  await page.click('#gd-next');
  check((await H.stage()) === 'Easy Jog' && (await page.locator('#gd-clock').innerText()) === '3:00', `${P} Easy Jog 3:00`);
  await page.clock.runFor(181000);

  // ---- main
  check((await H.stage()) === 'Easy Run' && (await H.bg()) === COLORS.main && (await page.locator('#gd-clock').innerText()).startsWith('2'), `${P} main: Easy Run, forest green, 25-minute countdown`);
  check((await H.paceOrder('#gd-instr')) === 'ltr', `${P} main instruction pace drawn in order`);
  check(plain(await page.locator('#gd-next-up').innerText()).endsWith('Walk 3:00'), `${P} UP NEXT · Walk 3:00`);
  await page.screenshot({ path: path.join(SHOTS, `af-02-main-${lang}.png`) });
  await page.clock.runFor(8 * 60000);
  const saidBefore = await H.said(); // a reload clears the recorded speech
  // reopen in the middle of the main run
  await page.reload();
  await page.locator('a.card[href="#progress"], #gd-active').first().waitFor();
  await H.open('2026-12-10');
  check((await page.locator('#gd-active').count()) === 1 && (await H.stage()) === 'Easy Run', `${P} reopened mid-run: back on the main run`);
  await page.clock.runFor(18 * 60000);
  const said = saidBefore.concat(await H.said());
  const talk = said.filter((x) => x === L('בדוק את הנשימה. האם אתה יכול לנהל שיחה בנוחות?', 'Check your breathing. Could you hold a conversation?')).length;
  check(talk === 4, `${P} voice: talk test every 5 minutes (${talk}×)`);
  check(said.some((x) => x.startsWith(L('הגעת למחצית הריצה', 'Halfway through the run'))) && said.some((x) => x === L('עוד דקה לסיום החלק העיקרי', 'One minute left of the main run')), `${P} voice: halfway and last minute`);
  check(said.some((x) => x.startsWith(L('סיימת את החלק העיקרי. הגענו לשחרור.', 'Main run done. Cooldown.'))), `${P} voice: end of the main run and cooldown`);
  check((await H.stage()) === 'Walk' && (await H.bg()) === COLORS.cooldown, `${P} cooldown: Walk, lavender`);
  await page.click('#gd-finish');
  await page.waitForTimeout(400);
  check((await H.said()).some((x) => x === L('האימון הסתיים. כל הכבוד.', 'Workout complete. Well done.')), `${P} voice: end of the workout`);

  // ---- summary without any measurement
  let sess = await H.db('workout_sessions');
  const main = (sess[0].run_log.segments || []).find((x) => x.phase === 'main');
  check(sess.length === 1 && sess[0].status === 'completed' && main?.duration_sec >= 1495 && main?.duration_sec <= 1500, `${P} saved: completed, main part ${main?.duration_sec} s`);
  check((await H.goal('gd-goal-main')).endsWith('25:00 / 25:00') && (await H.goal('gd-goal-pace')).endsWith('—') && (await H.goal('gd-goal-hr')).endsWith('—') && (await H.goal('gd-goal-max')).endsWith('—') && (await page.locator('#gd-goal-elev').count()) === 0, `${P} goals: main 25:00 / 25:00; no pace, HR or elevation without a measurement`);
  const sum = await page.locator('main').innerText();
  check(sum.includes(L('אין קצב או דופק מדודים לריצה הזו.', 'No measured pace or heart rate for this run.')) && ['Workout Insight', 'Your Route', 'Share Your Movement', 'Performance Analysis', 'Post-Workout Reflection'].every((x) => sum.includes(x)), `${P} insight (facts only), route, share, analysis, reflection`);
  check(!/stability|יציבות|\bRPE\b|score|ציון/i.test(sum) && (await page.locator('.rpe-scale, .pain-scale').count()) === 0 && (await page.locator('main fieldset').count()) === 3, `${P} no stability, score, RPE or pain prompts; three approved questions`);
  if (lang === 'en') check(!/[֐-׿]/.test(await page.evaluate(() => { const m = document.querySelector('main').cloneNode(true); m.querySelectorAll('fieldset').forEach((f) => f.remove()); return m.innerText; })), `${P} no Hebrew on the English summary outside the approved reflection questions`);
  // manual distance: pace over the timed main part, not over the whole workout
  await page.locator('details:has(#gd-distance) summary').click();
  await page.fill('#gd-distance', '3.5');
  await page.click('#gd-save-dist');
  await page.waitForTimeout(400);
  const heroTxt = plain(await page.locator('.session-hero').innerText());
  const mp = Math.round(main.duration_sec / 3.5);
  const mm = `${Math.floor(mp / 60)}:${String(mp % 60).padStart(2, '0')}`;
  check(heroTxt.includes('3.50 km') && heroTxt.includes(mm + ' /km') && (await H.goal('gd-goal-pace')).endsWith(mm + ' /km'), `${P} manual 3.5 km: pace ${mm} /km over the main part (whole workout would be slower)`);
  await page.screenshot({ path: path.join(SHOTS, `af-03-summary-${lang}.png`), fullPage: true });

  // ---- watch data: week 1 run timed in the app (main window known), week 2 recorded only by the watch
  const s1 = sess[0];
  const ids = await page.evaluate(async ({ tid, s1 }) => {
    const data = await import('/js/data.js');
    const mk = (startMs, mainFrom, mainTo, total) => {
      const series = [];
      for (let t = 0; t <= total; t += 10) { const inMain = t >= mainFrom && t <= mainTo; const alt = (t / 10) % 2 ? 1 : -1; series.push([t, inMain ? 150 + 2 * alt : 118 + Math.round(t / 120), inMain ? (alt > 0 ? 430 : 410) : 540 - Math.round(t / 60)]); }
      return { start_time: new Date(startMs).toISOString(), series, duration_sec: total };
    };
    const seg = s1.run_log.segments.find((x) => x.phase === 'main');
    const startMs = Date.parse(s1.started_at);
    const a1 = mk(startMs, (seg.t - seg.duration_sec * 1000 - startMs) / 1000, (seg.t - startMs) / 1000, 2400);
    await data.save('activities', { source: 'garmin', external_id: 'A1', sport: 'running', local_date: '2026-12-10', distance_m: 5100, avg_hr: 141, max_hr: 158, elevation_gain_m: null, avg_pace_sec_km: 471, laps: [], detail_status: 'done', ...a1, matched_session_id: s1.id, match_status: 'auto', match_score: 90 });
    const s2 = await data.save('workout_sessions', { workout_id: tid, workout_name: 'Aerobic Endurance', original_date: '2026-12-17', scheduled_date: '2026-12-17', status: 'planned', run_log: null, notes: '' });
    const a2 = mk(Date.parse('2026-12-17T05:00:00Z'), 420, 2220, 2700);
    await data.save('activities', { source: 'garmin', external_id: 'A2', sport: 'running', local_date: '2026-12-17', distance_m: 6200, avg_hr: 138, max_hr: 156, elevation_gain_m: 42, avg_pace_sec_km: 435, laps: [], detail_status: 'done', ...a2, matched_session_id: s2.id, match_status: 'auto', match_score: 90 });
    return { s1: s1.id, s2: s2.id };
  }, { tid: id, s1 });
  await page.evaluate((h) => (location.hash = h), `#workout?s=${ids.s1}`);
  await page.locator('#gd-goals').waitFor();
  await page.waitForTimeout(300);
  check((await H.goal('gd-goal-pace')).endsWith('7:00 /km') && (await H.goal('gd-goal-hr')).endsWith('150') && !(await H.goal('gd-goal-pace')).includes(L('כל הריצה', 'whole run')), `${P} timed run + watch: pace 7:00 and HR 150 from the main part only`);
  check((await H.goal('gd-goal-max')).endsWith('158') && (await page.locator('#gd-goal-elev').count()) === 0, `${P} max HR 158; no elevation row when not measured`);
  await page.locator('#watch-data summary').click();
  check((await page.locator('#gd-aero-chart .pace-line').count()) === 1 && (await page.locator('#gd-aero-chart .hr-line').count()) === 1 && (await page.locator('#gd-aero-chart .main-band').count()) === 1, `${P} pace and heart rate on one timeline, main part shaded`);

  await page.clock.setSystemTime(new Date('2026-12-17T18:00:00+02:00'));
  await page.evaluate((h) => (location.hash = h), `#workout?s=${ids.s2}`);
  await page.locator('#gd-goals').waitFor();
  await page.waitForTimeout(300);
  check((await page.locator('#gd-start').count()) === 0, `${P} a watch-recorded run opens its summary, not Start`);
  check((await H.goal('gd-goal-main')).endsWith('— / 30:00') && (await H.goal('gd-goal-pace')).includes(L('כל הריצה', 'whole run')) && (await H.goal('gd-goal-pace')).endsWith('7:15 /km') && (await H.goal('gd-goal-hr')).endsWith('138') && (await page.locator('#gd-whole-note').count()) === 1, `${P} not timed in the app: whole-run pace 7:15 and HR 138, labelled`);
  check((await H.goal('gd-goal-elev')).endsWith('42 m') && (await H.goal('gd-goal-max')).endsWith('156'), `${P} elevation 42 m and max HR 156 when measured`);
  await page.locator('#watch-data summary').click();
  const sim = (await page.locator('#gd-similar tbody tr').allInnerTexts()).map((x) => x.replace(/\s+/g, ' '));
  check(sim.length === 2 && sim[0].includes('45:00') && sim[0].includes('7:15') && sim[1].includes('40:00') && sim[1].includes('7:51'), `${P} compared with the earlier run (${sim.join(' | ')})`);
  check((await H.db('workout_sessions')).find((x) => x.id === ids.s2).status === 'planned', `${P} opening a recorded run changes nothing in the session`);
  check(await H.noOverflow(), `${P} no horizontal overflow (analysis)`);
  await page.screenshot({ path: path.join(SHOTS, `af-04-watch-${lang}.png`), fullPage: true });

  check(liveCalls.length === 0, `${P} no request to the live database`);
  check(errors.length === 0, `${P} no console errors` + (errors.length ? ': ' + errors.join(' | ') : ''));
  await page.close();
}

// Phone GPS: pace over the main part from real fixes; iPad width.
async function gpsAndIpad(browser, base) {
  const { page, errors, id } = await setup(browser, base, 'en', { viewport: { width: 820, height: 1180 }, geo: 'track' });
  const H = helpers(page, id);
  await H.open('2026-12-10');
  await page.selectOption('#gd-source', 'phone');
  check(await H.noOverflow(), '[ipad] overview: no horizontal overflow');
  await page.screenshot({ path: path.join(SHOTS, 'af-05-ipad-overview.png'), fullPage: true });
  await page.click('#gd-start');
  await page.locator('#gd-active').waitFor();
  for (let i = 0; i < 4; i++) await page.click('#gd-next');
  check((await H.stage()) === 'Easy Run', '[gps] on the main run');
  await page.clock.runFor(5 * 60000);
  check(/GPS on · \d+\.\d\d km/.test(await page.locator('#gd-live').innerText()), `[gps] live distance from the phone (${await page.locator('#gd-live').innerText()})`);
  check(await H.noOverflow(), '[ipad] active screen: no horizontal overflow');
  await page.screenshot({ path: path.join(SHOTS, 'af-06-ipad-main.png') });
  await page.clock.runFor(20 * 60000 + 2000);
  await page.click('#gd-finish');
  await page.waitForTimeout(400);
  const pace = await H.goal('gd-goal-pace');
  const m = /(\d+):(\d\d) \/km$/.exec(pace);
  const sec = m ? +m[1] * 60 + +m[2] : 0;
  check(sec >= 395 && sec <= 410 && (await H.goal('gd-goal-hr')).endsWith('—'), `[gps] main-part pace from the phone ≈ 6:40 /km (${pace}); no heart rate from a phone`);
  check((await page.locator('#gd-goals').innerText()).includes('Phone GPS'), '[gps] source: Phone GPS');
  check(errors.length === 0, '[gps/ipad] no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await page.close();
}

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
  await run(browser, base, 'en');
  await run(browser, base, 'he');
  await gpsAndIpad(browser, base);
  await browser.close();
  if (!process.env.BASE) server.close();
  console.log(failed ? `\n${failed} FAILED` : '\naerobic-flow ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
