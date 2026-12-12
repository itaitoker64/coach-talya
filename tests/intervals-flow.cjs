// Stage 04 — Guided intervals: overview per week, active screen (stages, colours, timer, pause, skip, manual stages, mute),
// voice cues, reopening mid-run, phone GPS refused, summary, Workout Insight and Performance Analysis from a watch run.
// Local mode (IndexedDB), clock fixed at Monday 7 Dec 2026, 07:00 Israel; the program starts Sun 6 Dec (week 1).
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
const COLORS = { warmup: 'rgb(152, 111, 53)', work: 'rgb(32, 107, 88)', recovery: 'rgb(49, 93, 122)', cooldown: 'rgb(104, 97, 131)' };

// Speech and location are replaced so what the app says, and a refused location, can be checked.
const STUBS = ({ geo }) => {
  window.__said = [];
  const synth = { speak: (u) => window.__said.push(u.text), cancel() {}, getVoices: () => [] };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  if (geo === 'denied') {
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { watchPosition: (ok, err) => { setTimeout(() => err({ code: 1, message: 'denied' }), 50); return 1; }, clearWatch() {} } });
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
  await page.clock.install({ time: new Date('2026-12-07T07:00:00+02:00') });
  if (process.env.SHARE) await page.goto(process.env.SHARE);
  await page.goto(base + '/');
  await page.evaluate((l) => localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: l })), lang);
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
  const id = await page.evaluate(async () => (await import('/js/ctx.js')).ctx.bundle.templates.find((t) => t.kind === 'run_intervals').id);
  return { page, errors, liveCalls, id };
}

const helpers = (page, id) => ({
  open: async (d) => { await page.evaluate((h) => (location.hash = h), `#workout?w=${id}&d=${d}`); await page.waitForTimeout(150); await page.locator('.session-hero').first().waitFor(); await page.waitForTimeout(150); },
  db: (table) => page.evaluate(async (t) => (await import('/js/data.js')).list(t, {}), table),
  said: () => page.evaluate(() => window.__said.slice()),
  stage: async () => plain(await page.locator('#gd-stage').innerText()),
  bg: () => page.locator('#gd-active').evaluate((e) => getComputedStyle(e).backgroundColor),
  noOverflow: () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  // Visual order of the pace: "4:30" must be drawn to the left of "4:45", also on a right-to-left page.
  paceOrder: (sel) => page.evaluate((s) => {
    const root = document.querySelector(s);
    if (!root) return 'missing';
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const at = (needle) => { for (let n = w.currentNode = root; (n = w.nextNode()); ) { const i = n.data.indexOf(needle); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + needle.length); return r.getBoundingClientRect().left; } } return null; };
    const a = at('4:30'), b = at('4:45');
    return a == null || b == null ? 'missing' : a < b ? 'ltr' : 'reversed';
  }, sel),
});

async function run(browser, base, lang) {
  const { page, errors, liveCalls, id } = await setup(browser, base, lang);
  const H = helpers(page, id);
  const P = `[${lang}]`;
  const L = (he, en) => (lang === 'he' ? he : en);

  // ---- overview per week (weeks 1–4 approved, 5–12 not)
  await H.open('2026-12-07');
  const hero = plain(await page.locator('.session-hero').innerText());
  check(hero.includes('Speed & Anaerobic') && hero.includes('Interval Running') && hero.includes('43:15') && hero.includes(L('6 אינטרוולים · 90 שנ׳', '6 intervals · 90 sec')), `${P} week 1 hero: name, Interval Running, 43:15, 6 intervals · 90 sec`);
  const secs = plain(await page.locator('.gd-sec').allInnerTexts().then((x) => x.join('\n')));
  check(secs.includes(L('חימום · 15 דק׳', 'Warm-up · 15 min')) && secs.includes(L('הנעת מפרקים · ריצה קלה · תרגילי טכניקה', 'Joint mobility · Easy jog · Drills')), `${P} warm-up · 15 min with joint mobility, easy jog, drills`);
  check(plain(await page.locator('#gd-main-line').innerText()) === '6 × 90s · 4:30–4:45/km' && secs.includes(L('התאוששות 2:15', 'Recover 2:15')), `${P} main: 6 × 90s · 4:30–4:45/km, recover 2:15`);
  check(secs.includes(L('שחרור · 8 דק׳', 'Cooldown · 8 min')), `${P} cooldown · 8 min`);
  check((await H.paceOrder('#gd-main-line')) === 'ltr', `${P} pace drawn 4:30 → 4:45 (not reversed)`);
  if (lang === 'en') check(!/[֐-׿]/.test(await page.locator('main').innerText()), `${P} no Hebrew on the English overview`);
  check(await H.noOverflow(), `${P} no horizontal overflow (overview)`);
  await page.screenshot({ path: path.join(SHOTS, `if-01-overview-${lang}.png`), fullPage: true });
  for (const [d, est, line, rec] of [['2026-12-14', '43:15', '6 × 90s', '2:15'], ['2026-12-21', '42:00', '6 × 90s', '2:00'], ['2026-12-28', '38:30', '5 × 90s', '2:00']]) {
    await H.open(d);
    const t = plain(await page.locator('main').innerText());
    check(t.includes(est) && plain(await page.locator('#gd-main-line').innerText()).startsWith(line) && t.includes(L('התאוששות ' + rec, 'Recover ' + rec)) && (await page.locator('#gd-start').count()) === 1, `${P} ${d}: ${est}, ${line}, recover ${rec}, can start`);
  }
  await H.open('2027-01-04');
  const w5 = plain(await page.locator('main').innerText());
  check((await page.locator('#gd-start').count()) === 0 && (await page.locator('#gd-week-pending').count()) === 1 && w5.includes(L('שבוע 5', 'Week 5')), `${P} week 5: not approved, no Start button`);
  check(!w5.includes('43:15') && (await page.locator('.gd-est, #gd-hero-line, #gd-main-line').count()) === 0 && !w5.includes('Run Fast'), `${P} week 5: no estimate and no week-1 intervals shown`);
  await page.screenshot({ path: path.join(SHOTS, `if-02-week5-${lang}.png`), fullPage: true });
  check((await H.db('workout_sessions')).length === 0, `${P} looking at five weeks creates no session`);

  // ---- start (week 1)
  await H.open('2026-12-07');
  await page.click('#gd-start');
  await page.waitForTimeout(300);
  let sess = await H.db('workout_sessions');
  check(sess.length === 1 && sess[0].status === 'in_progress', `${P} Start creates one session, in progress`);
  check((await H.stage()) === 'Joint Mobility' && (await page.locator('#gd-clock').innerText()) === '2:00' && (await H.bg()) === COLORS.warmup, `${P} warm-up: Joint Mobility 2:00, ochre`);
  check(plain(await page.locator('#gd-next-up').innerText()) === L('הבא', 'UP NEXT') + ' · Easy Jog 7:00', `${P} UP NEXT shows the next stage and its length`);
  const btns = await page.locator('#gd-active button').allInnerTexts();
  check(JSON.stringify(btns) === JSON.stringify(L(['השהיה', 'דילוג', 'השתקה', 'סיום אימון'], ['Pause', 'Skip', 'Mute', 'End workout'])), `${P} controls: ${btns.join(' / ')}`);
  check((await H.said())[0]?.startsWith(L('חימום.', 'Warm-up.')), `${P} voice: warm-up start (${(await H.said())[0]})`);
  if (lang === 'en') check(!/[֐-׿]/.test(await page.locator('#gd-active').innerText()), `${P} no Hebrew on the English active screen`);
  await page.screenshot({ path: path.join(SHOTS, `if-03-warmup-${lang}.png`) });

  // pause freezes the clock; resume continues
  await page.clock.runFor(5000);
  await page.click('#gd-pause');
  const frozen = await page.locator('#gd-clock').innerText();
  await page.clock.runFor(20000);
  check((await page.locator('#gd-clock').innerText()) === frozen && (await page.locator('#gd-pause').innerText()) === L('המשך', 'Resume'), `${P} pause freezes the clock at ${frozen}`);
  await page.click('#gd-pause');
  await page.clock.runFor(2000);
  check((await page.locator('#gd-clock').innerText()) !== frozen, `${P} resume continues the countdown`);

  // timed stages advance on their own
  await page.clock.runFor(120000);
  check((await H.stage()) === 'Easy Jog', `${P} timed stage advances automatically (Joint Mobility → Easy Jog)`);
  await page.clock.runFor(60000);
  const before = await page.locator('#gd-clock').innerText();

  // reopen mid-run: reload the page and come back to the same workout
  await page.reload();
  await page.locator('a.card[href="#progress"], #gd-active').first().waitFor();
  await H.open('2026-12-07');
  check((await page.locator('#gd-active').count()) === 1 && (await H.stage()) === 'Easy Jog', `${P} reopened mid-run: back on Easy Jog, not on the overview`);
  const after = await page.locator('#gd-clock').innerText();
  check(Math.abs(parseInt(after.split(':')[0]) * 60 + +after.split(':')[1] - (parseInt(before.split(':')[0]) * 60 + +before.split(':')[1])) <= 10 && after !== '7:00', `${P} reopened clock continues (${before} → ${after})`);
  sess = await H.db('workout_sessions');
  check(sess.length === 1 && sess[0].status === 'in_progress', `${P} reopening keeps one session in progress`);

  // skip, then manual stages need a tap
  await page.click('#gd-next');
  check((await H.stage()) === 'Leg Swings' && (await page.locator('#gd-clock').innerText()) === '✓' && (await page.locator('#gd-next').innerText()) === L('בוצע', 'Done'), `${P} Skip → Leg Swings, a manual stage with Done`);
  await page.clock.runFor(60000);
  check((await H.stage()) === 'Leg Swings', `${P} a manual stage waits for Done`);
  await page.click('#gd-next');
  check((await H.stage()) === 'A-Skip', `${P} Done → A-Skip`);
  await page.click('#gd-next');
  for (let i = 1; i <= 3; i++) { check((await H.stage()) === 'Stride ' + i, `${P} Stride ${i}`); await page.clock.runFor(15500); }

  // intervals
  check((await H.stage()) === 'Run Fast · 1 / 6' && (await H.bg()) === COLORS.work, `${P} Run Fast · 1 / 6, forest green`);
  check(plain(await page.locator('#gd-instr').innerText()) === L('יעד 4:30–4:45/km', 'Target 4:30–4:45/km') && (await H.paceOrder('#gd-instr')) === 'ltr', `${P} target 4:30–4:45/km, drawn in order`);
  check(plain(await page.locator('#gd-next-up').innerText()).endsWith('Recover 2:15'), `${P} UP NEXT · Recover 2:15`);
  check((await H.said()).some((x) => x.includes(L('אינטרוול 1 מתוך 6, 90 שניות', 'Interval 1 of 6, 90 seconds'))), `${P} voice: interval number and length`);
  await page.screenshot({ path: path.join(SHOTS, `if-04-work-${lang}.png`) });
  await page.clock.runFor(81000);
  check((await H.said()).some((x) => x === L('עוד עשר שניות', 'Ten seconds')), `${P} voice: ten seconds before the change`);
  await page.clock.runFor(10000);
  check((await H.stage()) === 'Recover' && (await H.bg()) === COLORS.recovery && (await H.said()).some((x) => x.startsWith(L('התאוששות.', 'Recover.'))), `${P} recovery: blue, announced`);
  await page.screenshot({ path: path.join(SHOTS, `if-05-recover-${lang}.png`) });
  const white = () => page.locator('#gd-active > div span').evaluateAll((els) => els.filter((e) => getComputedStyle(e).backgroundColor === 'rgb(255, 255, 255)').length);
  check((await page.locator('#gd-active > div span').count()) === 6 && (await white()) === 1, `${P} progress: 6 interval marks, 1 done`);
  for (let i = 2; i <= 6; i++) { await page.clock.runFor(135500); check((await H.stage()) === `Run Fast · ${i} / 6`, `${P} interval ${i} starts after recovery`); if (i < 6) await page.clock.runFor(90500); }
  const said = await H.said();
  check(said.some((x) => x.startsWith(L('חצי מהאינטרוולים מאחוריך', 'Halfway through the intervals')) && x.includes(L('אינטרוול 4', 'Interval 4'))), `${P} voice: halfway at interval 4`);
  check(said.some((x) => x.startsWith(L('אינטרוול אחרון', 'Final interval')) && x.includes(L('אינטרוול 6', 'Interval 6'))), `${P} voice: final interval`);
  if (P.includes('en')) check(said.every((x) => !/[\u0590-\u05FF]/.test(x)), `${P} voice: English mode speaks no Hebrew (${said.filter((x) => /[\u0590-\u05FF]/.test(x)).length} mixed cues)`);
  // mute: nothing more is said
  await page.click('#gd-mute');
  const n0 = (await H.said()).length;
  await page.clock.runFor(90500);
  check((await H.stage()) === 'Easy Jog / Walk' && (await H.bg()) === COLORS.cooldown && (await H.said()).length === n0 && (await page.locator('#gd-mute').innerText()) === L('הפעלת קול', 'Unmute'), `${P} muted: cooldown starts silently, lavender`);
  await page.click('#gd-mute');
  await page.click('#gd-next');
  check((await H.said()).length > n0, `${P} unmuted: cues resume`);
  await page.screenshot({ path: path.join(SHOTS, `if-06-cooldown-${lang}.png`) });

  // end → summary
  await page.click('#gd-finish');
  await page.waitForTimeout(400);
  sess = await H.db('workout_sessions');
  const log = sess[0].run_log || {};
  check(sess.length === 1 && sess[0].status === 'completed' && log.segments.filter((x) => x.phase === 'work' && x.complete).length === 6, `${P} saved: completed, 6 work segments complete`);
  check(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('movement-guided:')).length) === 0, `${P} the device's run state is cleared after the end`);
  const sum = plain(await page.locator('main').innerText());
  check(sum.includes('Well done, Itai.') && ['Distance', 'Duration', 'Avg. Pace'].every((x) => sum.includes(x)), `${P} summary hero: Well done, distance, duration, pace`);
  check(plain(await page.locator('#gd-goal-done').innerText()).endsWith('6/6') && plain(await page.locator('#gd-goal-work').innerText()).endsWith('9:00 / 9:00') && plain(await page.locator('#gd-goal-target').innerText()).endsWith('—'), `${P} goals: 6/6 intervals, work 9:00 / 9:00, no pace in range without a measurement`);
  check(sum.includes(L('הושלמו 6 מתוך 6 אינטרוולים.', 'Completed 6 of 6 intervals.')) && sum.includes(L('אין קצב מדוד לריצה הזו.', 'No measured pace for this run.')), `${P} Workout Insight: facts only`);
  check(['Your Route', 'Share Your Movement', 'Workout Insight', 'Performance Analysis', 'Post-Workout Reflection'].every((x) => sum.includes(x)), `${P} route, share, insight, analysis, reflection`);
  check(!/\bRPE\b|score|ציון/i.test(sum) && (await page.locator('.rpe-scale, .pain-scale').count()) === 0, `${P} no score, RPE or pain prompts`);
  check((await page.locator('main fieldset').count()) === 3, `${P} three approved interval reflection questions`);
  const tile = await page.locator('.st-hero .stat-row > div').first().evaluate((el) => ({ c: getComputedStyle(el.querySelector('b')).color, bg: getComputedStyle(el).backgroundColor }));
  check(tile.c === 'rgb(255, 255, 255)' && /rgba\(255, 255, 255, 0\.1/.test(tile.bg), `${P} summary tiles readable: white on a translucent tile (${tile.c} on ${tile.bg})`);
  if (lang === 'en') check(!/[\u0590-\u05FF]/.test(await page.evaluate(() => { const m = document.querySelector('main').cloneNode(true); m.querySelectorAll('fieldset').forEach((f) => f.remove()); return m.innerText; })), `${P} no Hebrew on the English summary outside the approved reflection questions`);
  await page.screenshot({ path: path.join(SHOTS, `if-07-summary-${lang}.png`), fullPage: true });
  await page.locator('main fieldset').nth(0).locator('input').nth(1).check();
  await page.fill('#gd-note', 'Felt good');
  await page.click('#gd-ref');
  await page.waitForTimeout(300);
  sess = await H.db('workout_sessions');
  check(sess[0].run_log.reflection?.intensity === 1 && sess[0].notes === 'Felt good' && sess[0].status === 'completed', `${P} reflection saved on the session`);

  // ---- a run recorded by the watch: summary and Performance Analysis
  const ids = await page.evaluate(async ({ tid }) => {
    const data = await import('/js/data.js');
    const mk = (pace0, fade) => {
      const laps = [{ index: 1, duration_sec: 900, distance_m: 2600, avg_hr: 135, intensity: 'active' }];
      for (let i = 0; i < 6; i++) {
        const pace = pace0 + (i === 5 ? fade : i * 2);
        laps.push({ index: laps.length + 1, duration_sec: 90, distance_m: Math.round((90 / pace) * 1000), avg_hr: 165 + i, max_hr: 172 + i, intensity: 'active' });
        if (i < 5) laps.push({ index: laps.length + 1, duration_sec: 135, distance_m: 280, avg_hr: 140, intensity: 'rest' });
      }
      laps.push({ index: laps.length + 1, duration_sec: 480, distance_m: 1300, avg_hr: 138, intensity: 'active' });
      let off = 0; const series = [];
      for (const [i, l] of laps.entries()) {
        l.start_offset_sec = off; l.avg_pace_sec_km = Math.round((l.duration_sec / l.distance_m) * 1000);
        if (l.intensity === 'active' && laps[i + 1]?.intensity === 'rest') l.hr_drop_60 = 25 + (i % 3);
        for (let t = 0; t < l.duration_sec; t += 10) series.push([off + t, Math.round(l.avg_hr + (l.intensity === 'rest' ? 15 - t / 6 : t / 15)), l.avg_pace_sec_km]);
        off += l.duration_sec;
      }
      return { laps, series, duration_sec: off, distance_m: laps.reduce((a, l) => a + l.distance_m, 0) };
    };
    const prev = (await data.list('workout_sessions', {}))[0];
    const a1 = mk(276, 14);
    await data.save('activities', { source: 'garmin', external_id: 'T1', sport: 'running', start_time: '2026-12-07T05:00:00Z', local_date: '2026-12-07', avg_hr: 150, max_hr: 177, recovery_hr: 25, detail_status: 'done', ...a1, matched_session_id: prev.id, match_status: 'auto', match_score: 90 });
    // Week 2: the watch recorded the run; the session was never opened in the app.
    const s2 = await data.save('workout_sessions', { workout_id: tid, workout_name: 'Speed & Anaerobic', original_date: '2026-12-14', scheduled_date: '2026-12-14', status: 'planned', run_log: null, notes: '' });
    const a2 = mk(268, 9);
    await data.save('activities', { source: 'garmin', external_id: 'T2', sport: 'running', start_time: '2026-12-14T05:00:00Z', local_date: '2026-12-14', avg_hr: 152, max_hr: 179, recovery_hr: 27, detail_status: 'done', ...a2, matched_session_id: s2.id, match_status: 'auto', match_score: 90 });
    return { s2: s2.id };
  }, { tid: id });
  await page.clock.setSystemTime(new Date('2026-12-14T18:00:00+02:00'));
  await page.evaluate((h) => (location.hash = h), `#workout?s=${ids.s2}`);
  await page.waitForTimeout(300);
  await page.locator('#watch-data').waitFor();
  check((await page.locator('#gd-start').count()) === 0 && (await page.locator('#watch-data .run-chart').count()) === 1, `${P} recorded watch run opens its summary with the lap/HR chart (no Start)`);
  check((await page.locator('#watch-data .run-chart rect.lap.work').count()) >= 6 && (await page.locator('#watch-data .run-chart .hr-line').count()) === 1, `${P} chart: work laps and heart-rate line`);
  check((await page.locator('#gd-pace-chart .target-band').count()) === 1 && (await page.locator('#gd-pace-chart .rep-dot').count()) === 6, `${P} pace chart: 6 intervals against the target band`);
  await page.locator('#watch-data summary').click();
  const rows = await page.locator('#watch-intervals tbody tr').count();
  const head = await page.locator('#watch-intervals thead').innerText();
  check(rows === 6 && head.includes(L('ירידת דופק', 'HR drop')), `${P} per-interval table: 6 rows with HR drop`);
  // paces 268,270,272,274,276,277 s/km → 4:28 is faster than the 4:30–4:45 range, the other five are in it
  check(plain(await page.locator('#gd-goal-target').innerText()).endsWith('5/6') && plain(await page.locator('#gd-goal-done').innerText()).endsWith('6/6'), `${P} goals from the watch: 6/6 intervals, 5/6 in target pace`);
  check(plain(await page.locator('#gd-goal-hr').innerText()).endsWith('152 / 179') && plain(await page.locator('#gd-goal-drop').innerText()).endsWith('−27'), `${P} goals: avg/max HR 152/179, 60-s HR drop −27`);
  const sim = await page.locator('#gd-similar tbody tr').allInnerTexts();
  check(sim.length === 2 && sim[0].includes('4:33') && sim[1].includes('4:42'), `${P} compared with the earlier similar session: 4:33 now, 4:42 before (${sim.map((x) => x.replace(/\s+/g, ' ')).join(' | ')})`);
  check((await page.locator('#gd-spread').count()) === 1, `${P} fast–slow gap shown`);
  check((await H.db('workout_sessions')).find((x) => x.id === ids.s2).status === 'planned', `${P} opening a recorded run changes nothing in the session`);
  check(await H.noOverflow(), `${P} no horizontal overflow (analysis)`);
  await page.screenshot({ path: path.join(SHOTS, `if-08-analysis-${lang}.png`), fullPage: true });

  check(liveCalls.length === 0, `${P} no request to the live database`);
  check(errors.length === 0, `${P} no console errors` + (errors.length ? ': ' + errors.join(' | ') : ''));
  await page.close();
}

// Phone GPS refused: the run continues without location and says so. iPad width: no overflow.
async function gpsAndIpad(browser, base) {
  const { page, errors, id } = await setup(browser, base, 'en', { viewport: { width: 820, height: 1180 }, geo: 'denied' });
  const H = helpers(page, id);
  await H.open('2026-12-07');
  await page.selectOption('#gd-source', 'phone');
  check(await H.noOverflow(), '[ipad] overview: no horizontal overflow');
  await page.screenshot({ path: path.join(SHOTS, 'if-09-ipad-overview.png'), fullPage: true });
  await page.click('#gd-start');
  await page.locator('#gd-active').waitFor();
  await page.waitForTimeout(300);
  await page.clock.runFor(3000);
  const live = await page.locator('#gd-live').innerText();
  check(/permission denied — continuing without location/.test(live) && /Elapsed 0:0[2-4]/.test(live), `[gps] refused: run continues and says so (${live})`);
  check(await H.noOverflow(), '[ipad] active screen: no horizontal overflow');
  await page.screenshot({ path: path.join(SHOTS, 'if-10-ipad-active.png') });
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
  console.log(failed ? `\n${failed} FAILED` : '\nintervals-flow ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
