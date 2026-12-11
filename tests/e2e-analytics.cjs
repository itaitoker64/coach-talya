// Phase 3 check with SAMPLE DATA: seven weeks of generated workouts, runs, weigh-ins, check-ins, mobility results and
// challenges, written straight into local mode inside this test only. Nothing here ships with the app or reaches
// Supabase; the numbers are invented to exercise the charts, not coaching values.
// Run: node tests/e2e-analytics.cjs     (screenshots go to $SHOTS or ./tests/shots)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

function serve() {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(ROOT, p === '/' ? 'index.html' : p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return void res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(0, () => r(server)));
}

/** Runs in the page: fills local mode with sample history from the program start to yesterday. */
async function seed() {
  const data = await import('/js/data.js');
  const P = await import('/js/program.js');
  const { isoDate, addDays } = await import('/js/state.js');
  const bundle = await P.loadBundle();
  const today = isoDate();
  const start = bundle.program.start_date;
  const byDate = await P.itemsByDate(bundle, start, addDays(today, -1));
  const ex = (name) => bundle.exercises.find((e) => e.name === name);
  const lifts = { strength: ['Barbell Bench Press', 'Conventional Deadlift', 'Pull Ups'], hybrid: ['Pull Ups'] };
  let week = 0, n = 0;
  const skipped = [];
  let lastIntervalSession = null;
  for (const [date, items] of [...byDate.entries()].sort()) {
    week = Math.floor((new Date(date) - new Date(start)) / (7 * 86400000));
    for (const it of items) {
      const kind = it.template?.kind;
      if (!kind || kind === 'recovery') continue;
      n++;
      if (n % 7 === 3) { skipped.push(date); continue; } // a few missed sessions
      const s = await data.save('workout_sessions', {
        program_id: bundle.program.id, workout_id: it.template.id, workout_name: it.template.name, original_date: date, scheduled_date: date,
        status: 'completed', completed_at: date + 'T18:00:00Z', notes: '', overrides: {},
        run_log: kind === 'run_easy' && week % 2 === 0 ? { source: 'manual', duration_min: 25, distance_km: 4.2 + week * 0.05, avg_hr: 146 - week } : null,
      });
      if (kind === 'strength' || kind === 'hybrid') {
        const names = kind === 'hybrid' ? lifts.hybrid : it.template.name.startsWith('Upper') ? ['Barbell Bench Press', 'Pull Ups'] : ['Conventional Deadlift'];
        for (const name of names) {
          const e = ex(name);
          if (!e) continue;
          const pull = /Pull/.test(name);
          const base = name.includes('Bench') ? 60 : 90;
          const rows = [{ w: pull ? null : base * 0.5, r: 10, warm: true }];
          for (let i = 0; i < 3; i++) rows.push({ w: pull ? null : base + week * 2.5, r: pull ? 6 + Math.floor(week / 2) : 8 - (i === 2 ? 1 : 0) });
          let idx = 0;
          for (const r of rows) await data.save('set_logs', { session_id: s.id, prescription_id: null, set_index: idx++, is_warmup: !!r.warm, done: true, exercise_id: e.id, exercise_name: e.name, weight: r.w, reps: r.r });
        }
      }
      if (kind === 'run_intervals' || (kind === 'run_easy' && week % 2 === 1)) {
        const t0 = new Date(date + 'T07:00:00');
        const laps = [];
        if (kind === 'run_intervals') {
          laps.push({ index: 1, duration_sec: 900, distance_m: 2600, avg_hr: 135, intensity: 'active' });
          for (let i = 0; i < 6; i++) {
            const pace = 260 - week * 2 + (i === 5 ? 9 - week : i); // seconds per km, last rep fades less as weeks pass
            laps.push({ index: laps.length + 1, duration_sec: 90, distance_m: Math.round((90 / pace) * 1000), avg_hr: 165 + i, intensity: 'active' });
            if (i < 5) laps.push({ index: laps.length + 1, duration_sec: 90, distance_m: 180, avg_hr: 140, intensity: 'rest' });
          }
          laps.push({ index: laps.length + 1, duration_sec: 600, distance_m: 1700, avg_hr: 138, intensity: 'active' });
        }
        // Offsets, per-rep recovery and a 10-s heart-rate series, as the FIT reader produces them.
        let off = 0;
        const series = [];
        for (const [i, l] of laps.entries()) {
          l.start_offset_sec = off;
          l.avg_pace_sec_km = Math.round((l.duration_sec / l.distance_m) * 1000);
          if (l.intensity === 'active' && laps[i + 1]?.intensity === 'rest') l.hr_drop_60 = 24 + week + (i % 3);
          for (let t = 0; t < l.duration_sec; t += 10) series.push([off + t, Math.round(l.avg_hr + (l.intensity === 'rest' ? 15 - t / 6 : t / 15)), l.avg_pace_sec_km]);
          off += l.duration_sec;
        }
        if (kind === 'run_intervals') lastIntervalSession = s.id;
        const dist = kind === 'run_intervals' ? laps.reduce((a, l) => a + l.distance_m, 0) : 4600 + week * 60;
        const dur = kind === 'run_intervals' ? laps.reduce((a, l) => a + l.duration_sec, 0) : 1500;
        await data.save('activities', {
          source: 'file', external_id: 'SAMPLE-' + date, sport: 'running', start_time: t0.toISOString(), local_date: date,
          duration_sec: dur, distance_m: dist, avg_hr: kind === 'run_intervals' ? 152 : 145 - week, max_hr: 178, laps, series: kind === 'run_intervals' ? series : null, detail_status: 'done',
          recovery_hr: kind === 'run_intervals' ? 24 + week : null, raw: null, file_path: null,
          matched_session_id: s.id, match_status: 'auto', match_score: 90,
        });
      }
    }
  }
  // Watch dailies for the last 14 days (source garmin, as the sync stores them).
  for (let i = 13; i >= 0; i--) {
    const d = addDays(today, -i);
    for (const [metric, value] of [['steps', 6000 + ((i * 1733) % 7000)], ['resting_hr', 52 - Math.floor((13 - i) / 4) + (i % 2)], ['body_battery', 40 + ((i * 17) % 55)]]) {
      await data.save('daily_metrics', { date: d, metric, value, value_text: '', source: 'garmin', measured_at: null, synced_at: d + 'T08:00:00Z', sync_status: 'synced', external_id: '', raw: null });
    }
  }
  // Weigh-ins every other day, drifting down with noise.
  for (let d = start, i = 0; d < today; d = addDays(d, 2), i++) {
    await data.save('measurements', { date: d, kind: 'weight', value: Math.round((90 - i * 0.07 + ((i * 7) % 5) * 0.12) * 10) / 10, unit: 'kg', source: 'manual', notes: '' });
  }
  // Weekly check-ins for every finished week.
  for (let w = start, i = 0; addDays(w, 6) < today; w = addDays(w, 7), i++) {
    await data.save('weekly_checkins', {
      week_start: w, answers: { energy: 3 + (i % 3 === 2 ? 1 : 0), sleep: 3 + (i % 2), recovery: 3, stress: 2 + (i % 2), hunger: 3, nutrition: 4, success: 'SAMPLE' },
      training_done: 4, training_planned: 5, submitted_at: addDays(w, 6) + 'T20:00:00Z',
      coach_feedback: i === 0 ? 'SAMPLE feedback' : '', coach_reviewed_at: i === 0 ? addDays(w, 7) + 'T09:00:00Z' : null, plan_adjusted: false,
    });
  }
  // Mobility: shoulder flexion week 1 and week 5, both sides.
  for (const [d, l, r] of [[start, 150, 162], [addDays(start, 28), 158, 164]]) {
    await data.save('assessments', { date: d, test_key: 'shoulder_flexion', name: 'Shoulder flexion', unit: 'deg', left_value: l, right_value: r, value: null, pain: false, measured_by: 'coach', source: 'manual', notes: 'SAMPLE' });
  }
  // One manual habit challenge with ticks, one measurement challenge.
  const c = await data.save('challenges', { template_key: 'own-your-range', name: 'SAMPLE mobility habit', name_he: 'הרגל מוביליטי לדוגמה', goal: '', kind: 'habit', auto_source: 'manual',
    days_per_week: 4, target_value: null, baseline_value: null, unit: '', completion_criteria: '', start_date: addDays(today, -20), end_date: null, status: 'active', completed_on: null, coach_feedback: '', coach_feedback_at: null });
  for (let i = 1; i <= 20; i++) if (i % 3 !== 0) await data.save('habit_logs', { challenge_id: c.id, date: addDays(today, -i), done: true, value: null, note: '' });
  const m = await data.save('challenges', { template_key: 'pullup-progression', name: 'SAMPLE pull-ups', name_he: 'מתח לדוגמה', goal: '', kind: 'measure', auto_source: 'manual',
    days_per_week: null, target_value: 12, baseline_value: 6, unit: 'reps', completion_criteria: '', start_date: addDays(today, -21), end_date: null, status: 'active', completed_on: null, coach_feedback: '', coach_feedback_at: null });
  for (const [i, v] of [[21, 6], [14, 7], [7, 8]]) await data.save('habit_logs', { challenge_id: m.id, date: addDays(today, -i), done: true, value: v, note: '' });
  return { start, skipped: skipped.length, lastIntervalSession };
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await serve();
  const base = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', (d) => d.accept());
  global.__errors = errors;
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = false;" }));
  await page.route('**/api/ai', (r) => r.fulfill({ status: 500, body: 'no AI in this test' }));

  const check = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); console.log('ok -', msg); };
  const shot = (name) => page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true });
  const text = (sel) => page.locator(sel).first().textContent();
  const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const go = async (hash, sel) => { await page.evaluate((h) => (location.hash = h), hash); await page.locator(sel).first().waitFor(); await page.waitForTimeout(200); };

  await page.goto(base + '/');
  await page.evaluate(() => localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: 'en' })));
  await page.reload();
  await page.locator('#welcome-form').waitFor();
  const start = await page.evaluate(() => {
    const d = new Date(); d.setDate(d.getDate() - d.getDay() - 49);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  await page.fill('#welcome-form [name=display_name]', 'Sample');
  await page.fill('#welcome-form [name=start]', start);
  await page.click('#welcome-form button[type=submit]');
  await page.locator('a.card[href="#progress"] .section-head .small').waitFor();
  check((await text('a.card[href="#progress"] .section-head .small')).includes('Week 8 of 12'), 'program started 7 weeks ago (week 8)');
  const seeded = await page.evaluate(seed);
  check(seeded.skipped > 0, `sample history seeded from ${seeded.start} with ${seeded.skipped} missed sessions`);
  await page.reload();
  await page.locator('a.card[href="#progress"] .section-head .small').waitFor();

  // Today: habits card
  await page.locator('#habits .habit-row').first().waitFor();
  check((await page.locator('#habits .habit-row').count()) === 2, 'Today lists the two active challenges');
  await page.locator('#habits .h-tick').check();
  await page.waitForTimeout(300);
  check(await page.evaluate(async () => (await (await import('/js/data.js')).list('habit_logs', { date: (await import('/js/state.js')).isoDate() })).length === 1), 'habit ticked from Today is saved');

  // Overview
  await go('#progress-details?r=all', '#phase-compare');
  const adh = await text('.stat-cards');
  check(/\d+%/.test(adh) && !adh.includes('100%'), 'adherence below 100% with missed sessions: ' + adh.trim().split(/\s+/).slice(0, 3).join(' '));
  check((await page.locator('main svg.chart').count()) >= 1, 'weight chart drawn');
  check((await text('main')).includes('Trend: falling'), 'weight trend reported as falling');
  const phaseTxt = await text('#phase-compare');
  check(phaseTxt.includes('Foundation') && phaseTxt.includes('Build') && phaseTxt.includes('–'), 'phase comparison: Foundation vs Build, empty phase shown as a dash');
  check((await text('#recovery-card')).includes('From your check-ins'), 'recovery & lifestyle from check-ins');
  check(await noOverflow(), 'no horizontal overflow (overview)');
  await shot('30-overview-sample');
  await go('#progress-details?r=p1', '#phase-compare');
  check((await page.locator('.range .chip.on').textContent()).includes('Foundation'), 'phase range filter selected');

  // Training
  await go('#progress-training?r=all', '#ex-pick');
  check((await page.locator('#freq svg .col').count()) >= 7, 'weekly workout frequency bars');
  check((await text('#ex-progress')).includes('Trend: rising'), 'bench e1RM trend rising');
  check((await page.locator('#ex-history tbody tr').count()) >= 7, 'bench history table');
  check(!(await text('#ex-history')).includes('30×10'), 'warm-up sets excluded from the history');
  check((await page.locator('#prs .pr-list li').count()) >= 2, 'personal records listed');
  const heat = await text('#muscle-sets table.heat');
  check(heat.includes('Chest'), 'sets per muscle table');
  check((await page.locator('#volume svg .col').count()) >= 1, 'weekly working-set volume chart');
  await page.fill('#fraction-form [name=f]', '0.25');
  await page.click('#fraction-form button');
  await page.waitForTimeout(400);
  check((await page.inputValue('#fraction-form [name=f]')) === '0.25', 'secondary-muscle fraction is editable and saved');
  check(await noOverflow(), 'no horizontal overflow (training)');
  await shot('31-training-sample');
  const pullId = await page.evaluate(() => [...document.querySelectorAll('#ex-pick option')].find((o) => /Pull/.test(o.textContent))?.value);
  await go(`#progress-training?r=all&ex=${pullId}`, '#ex-progress');
  check((await text('#ex-progress')).includes('Best set (reps)'), 'pull-ups tracked by reps, not kg');

  // Running
  await go('#progress-running?r=all', '#run-weekly');
  check((await page.locator('#run-weekly svg .col').count()) >= 6, 'weekly running distance bars');
  check((await page.locator('#run-pace svg.chart').count()) >= 1, 'pace chart');
  check((await text('#run-efficiency')).includes('Trend'), 'efficiency trend');
  check((await page.locator('#interval-consistency svg.chart').count()) === 1, 'interval consistency chart');
  check((await page.locator('#hr-recovery svg.chart').count()) === 1, 'heart-rate recovery from the watch laps');
  check((await text('#run-list')).includes('File import') || (await page.locator('#run-list .source-chip').count()) > 0, 'runs keep their source');
  check(await noOverflow(), 'no horizontal overflow (running)');
  await shot('32-running-sample');

  // One interval run from the watch: lap blocks, heart-rate line, per-rep HR drop (Stage 04: the guided summary's
  // Performance Analysis; until then the recorded run opened the guided overview and none of this was reachable).
  await page.evaluate((h) => (location.hash = h), `#workout?s=${seeded.lastIntervalSession}`);
  await page.locator('#watch-data').waitFor();
  await page.locator('#watch-data summary').click();
  check((await page.locator('#watch-data .run-chart rect.lap.work').count()) >= 6, 'run chart: work laps drawn');
  check((await page.locator('#watch-data .run-chart .hr-line').count()) === 1, 'run chart: heart-rate line');
  check((await text('#watch-intervals')).includes('HR drop'), 'per-rep HR drop column');
  check(await noOverflow(), 'no horizontal overflow (run session)');
  await shot('32b-run-session');

  // Watch numbers on Today and in Progress — no typing
  await go('#today', '.watch-today');
  check((await page.locator('.watch-tile').count()) === 3, 'today: steps, resting HR, body battery from the watch');
  // Approved Home: steps and Body Battery as bars against their goal, a 7-day spark for resting HR only.
  check((await page.locator('.watch-tile.resting_hr svg.spark').count()) === 1 && (await page.locator('.watch-tile.steps svg.spark').count()) === 0, 'today: resting-HR spark; steps against the goal');
  await shot('29-today-watch');
  await go('#progress-details?r=all', '#recovery-card');
  check((await page.locator('#recovery-card svg.chart').count()) === 2, 'progress: resting HR line and steps bars');

  // Mobility
  await go('#mobility', 'details.test');
  check((await page.locator('details.test').count()) === 5, 'five mobility tests');
  check((await text('details.test[data-key=shoulder_flexion] summary')).includes('158'), 'latest shoulder flexion shown');
  check((await text('details.test[data-key=aslr]')).includes('coming from the coach'), 'missing protocol stays pending');
  check((await text('main')).includes('1, 4, 8, 12'), 'test weeks 1, 4, 8, 12 shown');
  await page.locator('details.test[data-key=shoulder_flexion] summary').click();
  check((await page.locator('details.test[data-key=shoulder_flexion] .assess-history svg.chart').count()) === 1, 'left/right history chart');
  check(await noOverflow(), 'no horizontal overflow (mobility)');
  await shot('33-mobility-sample');

  // Challenges
  await go('#challenges', '.challenge');
  check((await page.locator('.challenge').count()) === 2, 'two active challenges');
  check((await text('.challenge .habit-weeks')).length > 0, 'habit weeks shown');
  check((await text('main')).includes('weeks met'), 'weeks met counted');
  await page.fill('.challenge .c-value input', '9');
  await page.click('.challenge .c-value button');
  await page.waitForTimeout(400);
  check((await text('main')).includes('9 reps'), 'measurement challenge value added');
  check((await page.locator('.tpl-list li').count()) === 7, 'seven challenge templates, details pending');
  check(await noOverflow(), 'no horizontal overflow (challenges)');
  await shot('34-challenges-sample');

  // Check-in
  await go('#checkin', '#checkin-form');
  await page.click('.q.scale[data-key=energy] .chip[data-v="4"]');
  await page.click('.q.scale[data-key=sleep] .chip[data-v="3"]');
  await page.click('#checkin-form button[type=submit]');
  await page.locator('#coach-feedback').waitFor();
  check((await text('#coach-feedback')).includes('Waiting for the coach'), 'check-in sent, awaiting coach');
  check((await page.locator('#checkin-trends svg.chart').count()) === 1, 'check-in trend chart');
  await page.locator('#weekly-report h2').waitFor();
  check((await text('#weekly-report')).includes('This week for the coach'), 'weekly coach report on the check-in page');
  check(await noOverflow(), 'no horizontal overflow (check-in)');
  await shot('35-checkin-sample');

  // Hebrew
  await go('#profile', '[data-lang=he]');
  await page.click('[data-lang=he]');
  await page.waitForTimeout(300);
  for (const [hash, sel, name] of [['#progress', '#journey-hero', '36a-journey-he'], ['#progress-details?r=all', '#phase-compare', '36-overview-he'], ['#progress-training?r=all', '#ex-pick', '37-training-he'],
    ['#progress-running?r=all', '#run-weekly', '38-running-he'], ['#today', '.watch-today', '42-today-watch-he'], ['#mobility', 'details.test', '39-mobility-he'], ['#challenges', '.challenge', '40-challenges-he'], ['#checkin', '#checkin-form', '41-checkin-he']]) {
    await go(hash, sel);
    if (name === '39-mobility-he') await page.locator('details.test[data-key=shoulder_flexion] summary').click();
    check(await noOverflow(), `no horizontal overflow in Hebrew (${hash})`);
    await shot(name);
  }
  await page.evaluate((h) => (location.hash = h), `#workout?s=${seeded.lastIntervalSession}`);
  await page.locator('#watch-data').waitFor();
  await page.locator('#watch-data summary').click();
  check((await page.locator('#watch-data .run-chart').count()) === 1 && (await text('#watch-intervals')).includes('ירידת דופק'), 'Hebrew: recorded-run analysis with the HR drop column');
  check(await noOverflow(), 'no horizontal overflow in Hebrew (recorded-run analysis)');
  await shot('32c-run-session-he');
  check((await page.evaluate(() => document.documentElement.dir)) === 'rtl', 'Hebrew is right-to-left');
  check((await page.evaluate(async () => (await import('/js/i18n.js')).missingKeys())).length === 0, 'every text exists in English and Hebrew');
  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  console.log('\nall passed');
  await browser.close();
  server.close();
})().catch((e) => {
  console.error(e);
  console.error('--- console errors ---\n' + (global.__errors || []).join('\n'));
  process.exit(1);
});
