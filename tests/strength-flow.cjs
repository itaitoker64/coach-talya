// Stage 03 — Strength workout: overview, preparation, exercise screens, set saving, rest, timer, cooldown, completion and
// reflection. Local mode (IndexedDB), clock fixed at Sunday 13 Dec 2026, 09:00 Israel; the program starts Sun 6 Dec.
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

// Approved copy (docs/training-approved-spec.md), checked word for word in Hebrew.
const COPY_HE = [
  'חימום מדורג לקראת עומס העבודה.',
  'התחל במשקל קל והעלה אותו בהדרגה, תוך הפחתת מספר החזרות והימנעות מעייפות.',
  'סט עבודה כבד בטווח חזרות נמוך.',
  'בחר משקל מאתגר המאפשר להשלים 3–5 חזרות בטכניקה נכונה ובשליטה מלאה, ללא הגעה לכשל.',
  'הפחתת העומס והגדלת מספר החזרות לאחר הסט הכבד.',
  'הפחת 10%–15% מהמשקל שביצעת ב־Top Set והשלם שלושה סטים מאתגרים בטכניקה נכונה.',
];
const LINES = ['Every session is a step toward a stronger you.', 'Progress is built, not rushed.', 'More than a workout. A step forward.', 'Small steps. Strong foundations.', 'Strength is built one session at a time.', 'The goal is progress, not perfection.', 'Every movement has a purpose.', 'Keep showing up for yourself.'];

async function run(browser, base, lang) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Jerusalem', serviceWorkers: 'block' });
  const errors = [];
  const liveCalls = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => /supabase\.co/.test(r.url()) && liveCalls.push(r.method() + ' ' + r.url()));
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = true;" }));
  await page.clock.install({ time: new Date('2026-12-13T09:00:00+02:00') });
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
  const P = `[${lang}]`;
  const db = (table) => page.evaluate(async (t) => (await import('/js/data.js')).list(t, {}), table);
  if (lang === 'he') {
    // Switching language right after the welcome form must not undo it (it used to save an older copy of the profile).
    await page.evaluate(() => (location.hash = '#profile'));
    await page.locator('[data-lang=he]').first().click();
    await page.waitForTimeout(500);
    const prof = await db('profiles');
    check(prof.length === 1 && prof[0].display_name === 'Itai Toker' && Number(prof[0].height_cm) === 178 && prof[0].lang === 'he', `${P} language switch keeps the name and height entered on the welcome form`);
  }
  const ids = await page.evaluate(async () => { const { ctx } = await import('/js/ctx.js'); return Object.fromEntries(ctx.bundle.templates.map((t) => [t.name, t.id])); });
  const open = async (name, d) => { await page.evaluate((h) => (location.hash = h), `#workout?w=${ids[name]}&d=${d}`); await page.waitForTimeout(150); await page.locator('.st-hero').first().waitFor(); await page.waitForTimeout(150); };
  const mainText = () => page.locator('main').innerText();
  const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

  // ---- overview, before starting
  const counts = { 'Upper Body': ['2026-12-13', 9, 23], 'Lower Body': ['2026-12-09', 7, 18], Hybrid: ['2026-12-12', 6, 16] };
  for (const [name, [d, exN, setN]] of Object.entries(counts)) {
    await open(name, d);
    const hero = await page.locator('.st-hero').innerText();
    const tiles = await page.locator('.st-hero .stat-row > div').allInnerTexts();
    check(hero.includes(name) && hero.includes(name === 'Hybrid' ? 'Hybrid Training' : 'Strength Training') && tiles.some((x) => x.includes('60 min')) && tiles.some((x) => /\n9$|\b/.test(x) && x.endsWith(String(exN))) && tiles.some((x) => x.endsWith(String(setN))), `${P} ${name}: 60 min, ${exN} exercises, ${setN} main sets`);
    check(!/Week|שבוע \d|\d{1,2}\.\d{1,2}|Dec|דצמ/.test(hero.replace(/This Week’s Workouts|אימונים השבוע/, '')), `${P} ${name}: no date or week in the workout header`);
  }
  check((await db('workout_sessions')).length === 0, `${P} looking at three workouts creates no session`);
  await open('Upper Body', '2026-12-13');
  // Hero tiles are readable: light text on a see-through tile over the green header.
  const tile = await page.locator('.st-hero .stat-row > div').first().evaluate((el) => ({ c: getComputedStyle(el.querySelector('b')).color, bg: getComputedStyle(el).backgroundColor }));
  check(tile.c === 'rgb(255, 255, 255)' && /rgba\(255, 255, 255, 0\.1/.test(tile.bg), `${P} header tiles: white text on a translucent tile (${tile.c} on ${tile.bg})`);
  const prepNames = await page.locator('.st-mob-row details').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
  check(prepNames.length >= 7 && Math.min(...prepNames) > 240, `${P} preparation and cooldown names use the row's full width (${prepNames.length} rows, narrowest ${Math.round(Math.min(...prepNames))}px)`);
  check(await page.locator('.st-mob[disabled]').count() === await page.locator('.st-mob').count() && await page.locator('.st-row').count() === 0, `${P} nothing can be ticked before Start`);
  const ov = await mainText();
  check(['Bench Press', 'Top Set & Back-off', 'Superset', 'Pec Stretch', '6/side'].every((x) => ov.includes(x)), `${P} overview: grouped main list, preparation and cooldown with dosage`);
  check(!/\bRIR\b|RPE/.test(ov) && await page.locator('.rpe-scale, .pain-scale').count() === 0, `${P} no RIR, RPE or pain prompts`);
  await page.screenshot({ path: path.join(SHOTS, `sf-01-overview-${lang}.png`), fullPage: true });

  // ---- start, timer
  await page.click('#st-start');
  await page.waitForTimeout(300);
  const sessions = await db('workout_sessions');
  check(sessions.length === 1 && sessions[0].status === 'in_progress' && sessions[0].started_at, `${P} Start creates one session, in progress`);
  check(/^59:5\d|^1:00:00|^60:00/.test(await page.locator('#st-clock').innerText()), `${P} 60-minute countdown starts`);

  // ---- bench press: warm-ups, top set, back-off
  await page.locator('.st-open').first().click();
  await page.waitForTimeout(200);
  let ex = await mainText();
  check(ex.includes('Bench Press') && ex.includes('לחיצת חזה במוט'), `${P} exercise screen: English title with the Hebrew name`);
  const warm = page.locator('.st-row[data-warm="1"]');
  check(await warm.count() === 3 && (await warm.locator('.st-r').evaluateAll((els) => els.map((e) => e.value + e.placeholder))).every((x) => x === ''), `${P} bench: 3 warm-up rows, reps left open (exact ramp reps not approved)`);
  await page.click('.st-add-warm');
  await page.waitForTimeout(200);
  check(await page.locator('.st-row[data-warm="1"]').count() === 4, `${P} bench: a 4th warm-up row can be added`);
  const heads = await page.locator('.st-row').first().evaluate(() => [...document.querySelectorAll('main [dir=ltr] > span')].slice(0, 4).map((s) => s.textContent));
  check(heads.length === 4 && !heads.join(' ').match(/RIR/), `${P} four columns: ${heads.join(' / ')}`);
  const work = page.locator('.st-row[data-warm="0"]');
  check(await work.count() === 4 && (await work.locator('.st-r').evaluateAll((els) => els.map((e) => e.placeholder))).join(',') === '3–5,6–8,6–8,6–8', `${P} bench: top set 3–5, then 3 back-off sets of 6–8 (as placeholders)`);
  // Reps come filled in (bottom of the 3–5 range), so a set is one tap; the athlete can change them.
  await work.nth(0).locator('.st-w').fill('80');
  await work.nth(0).locator('.st-w').dispatchEvent('change');
  await page.waitForTimeout(200);
  check(await work.nth(0).locator('.st-r').inputValue() === '3' && await work.nth(0).locator('button').getAttribute('aria-pressed') === 'false', `${P} top set reps filled in (3 of 3–5), nothing ticked yet`);
  await work.nth(0).locator('.st-r').fill('5');
  await work.nth(0).locator('.st-r').dispatchEvent('change');
  await work.nth(0).locator('button').click();
  await page.waitForTimeout(200);
  check((await page.locator('#st-backoff').innerText()).includes('68.0–72.0 kg'), `${P} back-off load: 85–90% of the actual top set (68.0–72.0 kg)`);
  const backoff = await work.evaluateAll((els) => els.slice(1).map((e) => e.querySelector('.st-w').value + '/' + e.querySelector('.st-r').value));
  check(backoff.join(' ') === '70/6 70/6 70/6', `${P} back-off sets filled in: 80 × 0.875 = 70 kg, 6 reps, carried to every back-off set (${backoff.join(' ')})`);
  const hint = await work.nth(1).locator('small').evaluate((e) => ({ t: e.textContent, dir: e.getAttribute('dir') }));
  check(hint.t.includes('⁦') && hint.dir === (lang === 'he' ? 'rtl' : 'ltr'), `${P} back-off hint keeps "10–15%" in reading order`);
  // A warm-up set is one tap (nothing to type) and does not count.
  await warm.nth(0).locator('.st-w').fill('');
  await warm.nth(0).locator('.st-r').fill('');
  await warm.nth(0).locator('button').click();
  await page.waitForTimeout(200);
  check((await page.locator('#st-count').innerText()).startsWith('1/23'), `${P} warm-up set not counted: 1/23`);
  // Autosave: typed but not done is kept.
  await work.nth(1).locator('.st-w').fill('70');
  await work.nth(1).locator('.st-w').dispatchEvent('change');
  await page.waitForTimeout(300);
  const logs = await db('set_logs');
  const benchTop = logs.find((l) => !l.is_warmup && l.set_index === 0);
  check(benchTop?.weight === 80 && benchTop.reps === 5 && benchTop.done === true && logs.some((l) => l.is_warmup && l.done) && logs.some((l) => !l.is_warmup && l.set_index === 1 && l.weight === 70 && !l.done), `${P} sets autosave: top set, warm-up ticked with nothing typed (flagged as warm-up), a typed back-off weight kept before it is done`);
  if (lang === 'he') { ex = await mainText(); check(COPY_HE.every((c) => ex.includes(c)), `${P} approved Hebrew method copy, word for word`); }
  // Rest timer: start, pause, reset.
  await page.locator('.st-rest').first().click();
  await page.clock.runFor(5000);
  const r1 = await page.locator('[data-rest-display]').first().innerText();
  await page.locator('.st-rest').first().click();
  await page.waitForTimeout(300);
  const r2 = await page.locator('[data-rest-display]').first().innerText();
  await page.clock.runFor(5000);
  const r3 = await page.locator('[data-rest-display]').first().innerText();
  await page.locator('.st-rest-reset').first().click();
  await page.waitForTimeout(300);
  check(/^2:5[56]$/.test(r1) && r2 === r3 && /^2:5[56]$/.test(r2) && await page.locator('[data-rest-display]').first().innerText() === '', `${P} rest timer counts down from 3:00, pauses and resets (${r1}; paused ${r2} → ${r3})`);
  await page.screenshot({ path: path.join(SHOTS, `sf-02-bench-${lang}.png`), fullPage: true });

  // ---- superset: A1/A2 per round, rest after the pair
  await page.click('#st-back');
  await page.locator('.st-open').nth(5).click();
  await page.waitForTimeout(200);
  ex = await mainText();
  const rounds = await page.locator('main section section').count();
  check(ex.includes('A1 · DB Lateral Raise') && ex.includes('A2 · Rope Face Pull') && rounds === 2 && await page.locator('main section section .st-rest').count() === 2, `${P} superset: A1/A2 together, 2 rounds, one rest per round after A2`);
  await page.screenshot({ path: path.join(SHOTS, `sf-03-superset-${lang}.png`), fullPage: true });
  check(await noOverflow(), `${P} exercise screens fit the phone width`);

  // ---- timer survives a reload, pauses, runs past 60 minutes
  await page.clock.runFor(60000);
  await page.reload();
  await page.locator('.st-hero').waitFor();
  await page.waitForTimeout(300);
  const c1 = await page.locator('#st-clock').innerText();
  check(/^58:/.test(c1) && await page.locator('#st-finish').count() === 1, `${P} reopened mid-workout: still in progress, countdown kept (${c1})`);
  await page.click('#st-pause');
  await page.clock.runFor(120000);
  const c2 = await page.locator('#st-clock').innerText();
  await page.click('#st-pause');
  check(c2 === c1 || Math.abs(parseInt(c2.split(':')[1], 10) - parseInt(c1.split(':')[1], 10)) <= 1, `${P} paused: the clock does not move (${c1} → ${c2})`);
  await page.clock.runFor(3700000);
  await page.waitForTimeout(400);
  const c3 = await page.locator('#st-clock').innerText();
  check(/^0:00 \+\d+:\d\d$/.test(c3), `${P} past 60 minutes the overrun shows (${c3})`);

  // ---- the last exercise leads to the cooldown and the finish button (no dead end)
  if (await page.locator('#st-back').count()) { await page.click('#st-back'); await page.waitForTimeout(200); }
  await page.locator('.st-open').last().click();
  await page.waitForTimeout(200);
  check(await page.locator('#st-next').count() === 0 && await page.locator('#st-to-finish').count() === 1, `${P} last exercise: "Cooldown & finish" instead of a disabled Next`);
  await page.click('#st-to-finish');
  await page.waitForTimeout(300);
  check(await page.locator('#st-cooldown').count() === 1 && await page.locator('#st-finish').isVisible(), `${P} "Cooldown & finish" opens the cooldown with the finish button`);
  // ---- cooldown and finish with partial sets
  const cool = page.locator('.st-mob').last();
  await cool.click();
  await page.waitForTimeout(300);
  const coolId = await cool.getAttribute('data-p');
  check((await db('set_logs')).some((l) => l.is_warmup && l.done && l.prescription_id === coolId) && await cool.getAttribute('aria-pressed') === 'true', `${P} a cooldown item ticks and is saved (outside the main sets)`);
  check((await page.locator('#st-count').innerText()).startsWith('1/23'), `${P} cooldown and preparation are outside the main-set count`);
  await page.click('#st-finish');
  await page.waitForTimeout(500);
  const done = (await db('workout_sessions'))[0];
  check(done.status === 'completed' && done.run_log?.workout_duration_sec >= 3600 && done.completed_at, `${P} finish with 1 of 23 sets: saved as completed with the actual duration (${done.run_log?.workout_duration_sec}s)`);
  const fin = await mainText();
  check(fin.includes('Well done, Itai.') && LINES.some((l) => fin.includes(l)), `${P} completion: "Well done, Itai." and one of the approved lines`);
  const stats = await page.locator('.st-hero .stat-row').innerText();
  check(stats.includes('0/9') && stats.includes('1/23') && !stats.includes('100%'), `${P} completion counts are the real ones: 0/9 exercises, 1/23 sets`);
  const order = await page.evaluate(() => { const t = document.querySelector('main').innerText; return [t.indexOf('Share Your Movement'), t.indexOf('Post-Workout Reflection')]; });
  check(order[0] > 0 && order[1] > order[0], `${P} share comes before the reflection`);
  check(!/RPE|pain|כאב|ציון/.test(fin) && await page.locator('main input[type=radio]').count() === 9, `${P} reflection: 3 questions × 3 choices, no pain question, no score`);
  await page.screenshot({ path: path.join(SHOTS, `sf-04-complete-${lang}.png`), fullPage: true });
  // Review the logs: read-only.
  await page.click('#st-review');
  await page.locator('.st-open').first().click();
  await page.waitForTimeout(200);
  check(await page.locator('.st-row input:not([disabled])').count() === 0 && (await page.locator('.st-row[data-warm="0"] .st-w').first().inputValue()) === '80', `${P} reviewing a finished workout shows the saved sets, read-only`);
  await page.click('#st-back');
  await page.click('#st-summary');
  await page.waitForTimeout(200);
  // Reflection: categorical answers, versioned.
  await page.locator('input[name="challenge"]').nth(1).check();
  await page.locator('input[name="wellbeing"]').nth(2).check();
  await page.fill('#st-note', 'Felt good');
  await page.click('#st-save-ref');
  await page.waitForTimeout(400);
  const ref = (await db('workout_sessions'))[0];
  check(JSON.stringify(ref.run_log.reflection) === '{"challenge":1,"wellbeing":2}' && ref.run_log.reflection_version === '2026-12-11' && ref.notes === 'Felt good' && ref.status === 'completed', `${P} reflection saved as categories with its version; the workout stays completed`);

  // ---- next week: last week's loads offered, reps left to enter
  await open('Upper Body', '2026-12-06');
  await page.click('#st-start');
  await page.waitForTimeout(200);
  await page.click('#st-finish');
  await page.waitForTimeout(300);
  await page.locator('a[href="#training"]').first().click();
  check((await db('workout_sessions')).filter((s) => s.status === 'completed').length === 2, `${P} "Finish without reflection" path: a workout completes with no reflection`);
  await open('Lower Body', '2026-12-16');
  await page.click('#st-start');
  await page.waitForTimeout(200);
  await page.locator('.st-open').first().click();
  await page.waitForTimeout(200);
  const sq = await page.locator('.st-row').evaluateAll((els) => els.map((e) => (e.dataset.warm === '1' ? 'W' : 'S') + (e.querySelector('.st-r').value || e.querySelector('.st-r').placeholder)));
  check(sq.join(' ') === 'W10 W5 S10 S8 S6', `${P} squat: warm-ups 10 and 5, pyramid 10/8/6 (${sq.join(' ')})`);
  await page.click('#st-back');
  await page.locator('.st-open').nth(2).click();
  await page.waitForTimeout(200);
  check(await page.locator('.st-row[data-warm="1"]').count() === 2, `${P} deadlift: 2 warm-up sets`);
  await page.click('#st-back');
  await page.locator('.st-open').nth(4).click();
  await page.waitForTimeout(200);
  check((await mainText()).includes(lang === 'he' ? 'חזרות לכל צד; סמן ביצוע לאחר שני הצדדים.' : 'Reps per side; mark done after both sides.'), `${P} unilateral exercise: reps per side, done after both sides`);
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.waitForTimeout(200);
  check(await noOverflow(), `${P} iPad width: no overflow`);
  await page.screenshot({ path: path.join(SHOTS, `sf-05-ipad-${lang}.png`), fullPage: true });
  check(errors.length === 0, `${P} no page or console errors ${errors.join(' | ')}`);
  check(liveCalls.length === 0, `${P} no request reached the live database ${liveCalls.slice(0, 3).join(' | ')}`);
  await page.close();
}

async function prefill(browser, base) {
  // A finished Upper Body fills next week's sets: weight and reps, so each set is one tap.
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Jerusalem', serviceWorkers: 'block' });
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = true;" }));
  await page.clock.install({ time: new Date('2026-12-13T09:00:00+02:00') });
  if (process.env.SHARE) await page.goto(process.env.SHARE);
  await page.goto(base + '/');
  await page.evaluate(() => localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: 'en' })));
  await page.reload();
  await page.locator('#welcome-form').waitFor();
  await page.fill('#welcome-form [name=display_name]', 'Itai');
  await page.selectOption('#welcome-form [name=sex]', 'male');
  await page.fill('#welcome-form [name=height_cm]', '178');
  const start = page.locator('#welcome-form [name=start]');
  if (await start.count()) await start.fill('2026-12-06');
  await page.click('#welcome-form button[type=submit]');
  await page.locator('a.card[href="#progress"]').waitFor();
  const id = await page.evaluate(async () => (await import('/js/ctx.js')).ctx.bundle.templates.find((t) => t.name === 'Upper Body').id);
  const go = async (d) => { await page.evaluate((h) => (location.hash = h), `#workout?w=${id}&d=${d}`); await page.locator('#st-start').waitFor(); await page.click('#st-start'); await page.waitForTimeout(200); await page.locator('.st-open').first().click(); await page.waitForTimeout(200); };
  await go('2026-12-06');
  const w = page.locator('.st-row[data-warm="0"]');
  for (const [i, kg, reps] of [[0, '80', '5'], [1, '70', '8']]) {
    await w.nth(i).locator('.st-w').fill(kg);
    await w.nth(i).locator('.st-r').fill(reps);
    await w.nth(i).locator('.st-r').dispatchEvent('change');
    await w.nth(i).locator('button').click();
    await page.waitForTimeout(150);
  }
  await page.click('#st-back');
  await page.click('#st-finish');
  await page.waitForTimeout(300);
  await go('2026-12-13');
  const vals = await page.locator('.st-row[data-warm="0"]').evaluateAll((els) => els.map((e) => e.querySelector('.st-w').value + '/' + e.querySelector('.st-r').value));
  check(vals.join(' ') === '80/5 70/8 70/8 70/8', `next week: top set = last week (80 × 5), back-off = 80 − 12.5% = 70 kg with last week's 8 reps, carried down (${vals.join(' ')})`);
  // Changing the top set moves the back-off sets that were not touched; a typed one stays.
  const w2 = page.locator('.st-row[data-warm="0"]');
  await w2.nth(3).locator('.st-w').fill('65');
  await w2.nth(3).locator('.st-w').dispatchEvent('input');
  await w2.nth(3).locator('.st-w').dispatchEvent('change');
  await w2.nth(0).locator('.st-w').fill('90');
  await w2.nth(0).locator('.st-w').dispatchEvent('input');
  await w2.nth(0).locator('.st-w').dispatchEvent('change');
  await page.waitForTimeout(300);
  const vals2 = await w2.evaluateAll((els) => els.map((e) => e.querySelector('.st-w').value));
  check(vals2.join(' ') === '90 80 80 65', `top set 90 kg → back-off 78.75 → 80 kg (nearest 2.5), followed by the next set; the typed 65 kept (${vals2.join(' ')})`);
  await w2.nth(1).locator('button').click();
  await page.waitForTimeout(200);
  const ticked = (await page.evaluate(async () => (await import('/js/data.js')).list('set_logs', {}))).find((l) => !l.is_warmup && l.set_index === 1 && l.done && l.weight === 80 && l.reps === 8);
  check(!!ticked, 'one tap logs the suggested set: 80 kg × 8');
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
  await prefill(browser, base);
  await browser.close();
  if (!process.env.BASE) server.close();
  console.log(failed ? `\n${failed} FAILED` : '\nstrength-flow ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
