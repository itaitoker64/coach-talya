// Stage 10 — Fuel & Learn (spec §7–8): hub with three areas; Fuel Strategy picks today's scheduled workout from the
// program (Thu 10 Dec 2026, week 1 → Aerobic Endurance), other types browsable without changing the schedule,
// green header / yellow Fuel Focus / Make it practical / collapsed science / shared Timing Your Fuel, exact approved
// text, no supplements; Nutrition Knowledge opens only the approved guides (01, 02), 03 waits for approval, 04–08 in
// preparation, references link to the checked sources; Practical Tools keeps the existing tools working.
// Local mode, clock Thursday 10 Dec 2026 07:00 Israel, program from Sun 6 Dec. BASE= / SHARE= for a preview.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
const FL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/fuel-learn.json'), 'utf8'));
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok' : 'FAIL'} - ${msg}`); if (!ok) failed++; };
const plain = (s) => String(s).replace(/[⁦-⁩⁠‎‏]/g, '').replace(/\s+/g, ' ').trim();

async function setup(browser, base, lang, { viewport = { width: 390, height: 844 }, time = '2026-12-10T07:00:00+02:00' } = {}) {
  const page = await browser.newPage({ viewport, timezoneId: 'Asia/Jerusalem', serviceWorkers: 'block' });
  const errors = [], liveCalls = [], external = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => {
    if (/supabase\.co/.test(r.url())) liveCalls.push(r.method() + ' ' + r.url());
    const u = new URL(r.url());
    if (!/^(localhost|127\.0\.0\.1)$/.test(u.hostname) && !/vercel\.app$/.test(u.hostname) && !/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) external.push(r.url());
  });
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = true;" }));
  await page.clock.install({ time: new Date(time) });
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
  return { page, errors, liveCalls, external };
}

const H = (page) => ({
  text: async (sel) => plain(await page.locator(sel).first().innerText()),
  go: async (hash, wait) => { await page.evaluate((h) => (location.hash = h), hash); await page.locator(wait).first().waitFor(); await page.waitForTimeout(200); },
  noOverflow: () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
});

async function english(browser, base) {
  const tag = '[en]';
  const { page, errors, liveCalls, external } = await setup(browser, base, 'en');
  const h = H(page);
  const sessionsBefore = await page.evaluate(async () => (await (await import('/js/data.js')).list('workout_sessions', {})).length);

  // ---- hub
  await h.go('#guides', '#area-fuel');
  check((await page.locator('.subnav a.on').innerText()) === 'Fuel & Learn' && (await page.locator('.subnav.sub2').count()) === 0, `${tag} Fuel & Learn tab, no second row`);
  const areas = (await page.locator('.fl-area h2').allInnerTexts()).map(plain);
  check(JSON.stringify(areas) === JSON.stringify(['Fuel Strategy', 'Nutrition Knowledge', 'Practical Tools']), `${tag} three areas (${areas})`);
  check(/Today: Aerobic Endurance/.test(await h.text('#area-fuel')), `${tag} hub names today's training type (Thu week 1 = Aerobic Endurance)`);
  check(!/quote|“/.test(await h.text('main')), `${tag} no opening quote (not approved yet)`);
  await page.screenshot({ path: path.join(SHOTS, 'fl-01-hub-en.png'), fullPage: true });

  // ---- Fuel Strategy opens on today's workout
  await page.click('#area-fuel');
  await page.locator('#fl-head').waitFor();
  check(/Aerobic Endurance/.test(await h.text('#fl-head')) && /ריצה אירובית/.test(await h.text('#fl-head')) && /Today's workout/.test(await h.text('#fl-head')), `${tag} green header: today's Aerobic Endurance / ריצה אירובית`);
  check(/Aerobic Endurance · Foundation · Week 1/.test(await h.text('#fl-workout')), `${tag} actual workout, phase and week (${await h.text('#fl-workout')})`);
  check((await page.locator('.chips a.on').innerText()).includes('today'), `${tag} today's type marked in the chips`);
  // ---- Strength in detail
  await page.click('.chips a[href="#fuel?w=strength"]');
  await page.waitForFunction(() => document.querySelector('#fl-head')?.innerText.includes('Strength Training'));
  check(/Strength Training/.test(await h.text('#fl-head')) && /אימוני כוח/.test(await h.text('#fl-head')), `${tag} green header: Strength Training / אימוני כוח`);
  check(/Build on consistency\./.test(await h.text('#fl-focus')) && (await h.text('#fl-focus')).includes('אם אכלת מספיק לאורך היום, אין צורך באכילה מיוחדת לפני אימון הכוח.'), `${tag} Fuel Focus exact text`);
  const prac = await h.text('#fl-practical');
  check(prac.includes('באימון בוקר לאחר צום הלילה, אפשר לשלב נשנוש עשיר בפחמימות.') && prac.includes('QUICK FUEL IDEAS') && prac.includes('בננה, פרוסת לחם עם ריבה או קערית דייסת שיבולת שועל.'), `${tag} Make it practical + quick fuel ideas exact`);
  check(!(await page.locator('#fl-science').evaluate((d) => d.open)), `${tag} The Science Behind It starts collapsed`);
  await page.click('#fl-science summary');
  check((await h.text('#fl-science')).includes('התפתחות הכוח ומסת השריר תלויה בגירוי האימוני') && (await page.locator('#fl-science .fl-refs li').count()) === 2, `${tag} science text + its 2 references`);
  check((await page.locator('#fl-timing tbody tr').count()) === 4 && (await h.text('#fl-timing')).includes('הזמנים הם קווים מנחים מעשיים, לא חלונות אכילה מחייבים.') && /Fuel with intention, not by obligation\./.test(await h.text('#fl-timing')), `${tag} Timing Your Fuel: 4 rows, note, closing line`);
  check(!/supplement|creatine|תוסף|קריאטין|caffeine|קפאין/i.test(await h.text('main')), `${tag} no supplements in Fuel Strategy`);
  await page.screenshot({ path: path.join(SHOTS, 'fl-02-fuel-strength-en.png'), fullPage: true });

  // ---- browse every type; the schedule is not changed
  for (const ty of FL.fuel_strategy.types) {
    await page.click(`.chips a[href="#fuel?w=${ty.key}"]`);
    await page.waitForFunction((n) => document.querySelector('#fl-head')?.innerText.includes(n), ty.name);
    const main = await h.text('main');
    const all = [ty.focus_he, ...ty.practical_he, ...(ty.ideas_he ? [ty.ideas_he] : [])];
    check(all.every((s) => main.includes(s)) && main.includes(ty.headline), `${tag} ${ty.key}: exact headline, focus, practical${ty.ideas_he ? ', ideas' : ''}`);
    check(!/supplement|creatine|תוסף|קריאטין/i.test(main), `${tag} ${ty.key}: no supplements`);
    if (ty.key !== 'aerobic') check((await page.locator('#fl-workout').count()) === 0 && /Training type/.test(await h.text('#fl-head')), `${tag} ${ty.key}: browsing does not claim it is today's workout`);
  }
  const sessionsAfter = await page.evaluate(async () => (await (await import('/js/data.js')).list('workout_sessions', {})).length);
  check(sessionsAfter === sessionsBefore, `${tag} browsing created no workout session`);
  check(await h.noOverflow(), `${tag} Fuel Strategy fits the phone width`);

  // ---- Nutrition Knowledge
  await h.go('#learn', '.fl-topic');
  const topics = await page.locator('.fl-topic').evaluateAll((els) => els.map((e) => [e.dataset.topic, e.tagName]));
  check(topics.length === 8, `${tag} 8 approved topics listed`);
  check(JSON.stringify(topics.filter(([, tg]) => tg === 'A').map(([k]) => k)) === JSON.stringify(['energy_balance', 'protein']), `${tag} only 01 and 02 open (${topics.filter(([, tg]) => tg === 'A').map(([k]) => k)})`);
  check(/awaiting approval/.test(await h.text('[data-topic=carbohydrates]')) && /In preparation/.test(await h.text('[data-topic=fats]')), `${tag} 03 awaiting approval, 04–08 in preparation`);
  await h.go('#learn?g=carbohydrates', '.fl-topic');
  check((await page.locator('.fl-guide-head').count()) === 0, `${tag} 03 cannot be opened by link`);
  await page.screenshot({ path: path.join(SHOTS, 'fl-03-library-en.png'), fullPage: true });
  for (const key of ['energy_balance', 'protein']) {
    const g = FL.knowledge.guides[key];
    const topic = FL.knowledge.topics.find((x) => x.key === key);
    await h.go(`#learn?g=${key}`, '.fl-guide-head');
    const main = await h.text('main');
    check(main.includes(`NUTRITION SCIENCE · ${topic.no}`) && main.includes(g.subtitle) && main.includes(`${g.read_min} min read`), `${tag} ${key}: header, subtitle, read time`);
    const texts = [...g.science_he, g.why_he, ...g.practical_he, g.take, g.take_he, ...(g.where || []).map((x) => x[1]), ...(g.states || []).map((s) => s.text_he), ...(g.eaa_he ? [g.eaa_he, g.muscle_he, g.sources_note_he] : [])];
    const missing = texts.filter((s) => !main.includes(s));
    check(!missing.length, `${tag} ${key}: every approved paragraph present` + (missing.length ? ` (missing: ${missing[0]})` : ''));
    check((await page.locator('.fl-fig svg').count()) === 1, `${tag} ${key}: one local SVG diagram`);
    const hrefs = await page.locator('.fl-refs a').evaluateAll((as) => as.map((a) => a.href));
    check(JSON.stringify(hrefs) === JSON.stringify(g.refs.map((r) => FL.references[r].url)), `${tag} ${key}: references link to the checked sources`);
    check((await page.locator('main img').count()) === 0, `${tag} ${key}: no images`);
    check(await h.noOverflow(), `${tag} ${key}: fits the phone width`);
    await page.screenshot({ path: path.join(SHOTS, `fl-04-${key}-en.png`), fullPage: true });
  }

  // ---- Practical Tools: the existing tools still open
  await h.go('#practical', '.fl-links');
  check((await page.locator('.fl-links a').count()) === 7, `${tag} 7 existing tools and guides linked`);
  await page.click('.fl-links a[href="#tools?t=sweat"]');
  await page.locator('#tool').waitFor();
  check((await page.locator('#tool input').count()) > 0, `${tag} sweat-rate tool still works`);
  await h.go('#guides?g=emergency', '[data-key]');
  check(true, `${tag} old guide links keep working (#guides?g=emergency)`);

  check(!errors.length, `${tag} no page errors` + (errors.length ? ': ' + errors.join(' | ') : ''));
  check(!liveCalls.length, `${tag} nothing reached the live database`);
  check(!external.length, `${tag} no external requests (references open only when tapped)` + (external.length ? ': ' + external[0] : ''));
  await page.close();
}

async function noWorkoutDay(browser, base) {
  // Tue 8 Dec is a recovery day; Sat 5 Dec is before the program starts (nothing scheduled)
  for (const [time, expect, tag] of [['2026-12-08T07:00:00+02:00', 'Recovery Day', '[tue]'], ['2026-12-05T07:00:00+02:00', null, '[before start]']]) {
    const { page, errors } = await setup(browser, base, 'en', { time });
    const h = H(page);
    await h.go('#fuel', '#fl-head');
    if (expect) check(/Recovery Day/.test(await h.text('#fl-head')) && /Today's workout/.test(await h.text('#fl-head')), `${tag} recovery day picked from the schedule`);
    else check((await page.locator('#no-workout').count()) === 1, `${tag} no workout today: says so, shows a type to browse`);
    check(!errors.length, `${tag} no page errors`);
    await page.close();
  }
}

async function hebrew(browser, base, { viewport, name = 'he' } = {}) {
  const tag = `[${name}]`;
  const { page, errors } = await setup(browser, base, 'he', { viewport });
  const h = H(page);
  await h.go('#guides', '#area-fuel');
  check(/היום: ריצה אירובית/.test(await h.text('#area-fuel')), `${tag} hub in Hebrew`);
  await page.screenshot({ path: path.join(SHOTS, `fl-05-hub-${name}.png`), fullPage: true });
  await h.go('#fuel', '#fl-head');
  check(await page.locator('#fl-focus p[lang=he]').evaluate((el) => getComputedStyle(el).direction === 'rtl'), `${tag} Hebrew text right-to-left`);
  check(await h.noOverflow(), `${tag} Fuel Strategy fits`);
  await page.screenshot({ path: path.join(SHOTS, `fl-06-fuel-${name}.png`), fullPage: true });
  await h.go('#learn?g=protein', '.fl-guide-head');
  check(await h.noOverflow(), `${tag} Protein guide fits`);
  await page.screenshot({ path: path.join(SHOTS, `fl-07-protein-${name}.png`), fullPage: true });
  check(!errors.length, `${tag} no page errors` + (errors.length ? ': ' + errors.join(' | ') : ''));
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
  await english(browser, base);
  await noWorkoutDay(browser, base);
  await hebrew(browser, base);
  await hebrew(browser, base, { viewport: { width: 820, height: 1180 }, name: 'ipad-he' });
  await browser.close();
  if (!process.env.BASE) server.close();
  console.log(failed ? `\n${failed} FAILED` : '\nfuel-learn ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
