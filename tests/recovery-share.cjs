// Stage 06 — Recovery Day (free choice: Active Recovery / Mobility Flow / Full Rest, the day's mobility flow, the
// optional Recovery Check-in), Share Your Movement (story image drawn left-to-right also in Hebrew, 1080×1920 PNG,
// truly transparent background, metric choice, no heart rate) and the Workout Reminder consent in Profile (off by
// default, consent before the browser permission, no second prompt after "Maybe later", preferences only).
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

const STUBS = ({ answer }) => {
  window.__said = [];
  Object.defineProperty(window, 'speechSynthesis', { value: { speak: (u) => window.__said.push(u.text), cancel() {}, getVoices: () => [] }, configurable: true });
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  // The browser's notification permission: counts every request; answers `answer` (persisted like a real browser).
  const stored = localStorage.getItem('__perm') || 'default';
  window.__permAsked = +(localStorage.getItem('__permAsked') || 0);
  window.Notification = function () {};
  window.Notification.permission = stored;
  window.Notification.requestPermission = async () => {
    window.__permAsked++;
    localStorage.setItem('__permAsked', String(window.__permAsked));
    window.Notification.permission = answer;
    localStorage.setItem('__perm', answer);
    return answer;
  };
};

async function setup(browser, base, lang, { viewport = { width: 390, height: 844 }, answer = 'granted' } = {}) {
  const page = await browser.newPage({ viewport, timezoneId: 'Asia/Jerusalem', serviceWorkers: 'block' });
  const errors = [], liveCalls = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => /supabase\.co/.test(r.url()) && liveCalls.push(r.method() + ' ' + r.url()));
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = true;" }));
  await page.addInitScript(STUBS, { answer });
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
  const ids = await page.evaluate(async () => {
    const ts = (await import('/js/ctx.js')).ctx.bundle.templates;
    const rec = ts.filter((t) => t.kind === 'recovery').sort((a, b) => a.weekdays[0] - b.weekdays[0]);
    return { tue: rec[0].id, fri: rec[1].id, easy: ts.find((t) => t.kind === 'run_easy').id, strength: ts.find((t) => t.kind === 'strength').id };
  });
  return { page, errors, liveCalls, ids };
}

const helpers = (page) => ({
  open: async (id, d) => { await page.evaluate((h) => (location.hash = h), `#workout?w=${id}&d=${d}`); await page.waitForTimeout(150); await page.locator('.session-hero').first().waitFor(); await page.waitForTimeout(200); },
  sessions: () => page.evaluate(async () => (await import('/js/data.js')).list('workout_sessions', {})),
  text: async (sel) => plain(await page.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim(),
  noOverflow: () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  // Pixels of the story canvas: near-white pixels in the left text column under the title, and one corner's alpha.
  canvas: (sel) => page.evaluate((s) => {
    const c = document.querySelector(s), g = c.getContext('2d');
    const d = g.getImageData(85, 1280, 520, 110).data;
    let white = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 230 && d[i + 1] > 230 && d[i + 2] > 230 && d[i + 3] > 200) white++;
    return { w: c.width, h: c.height, white, cornerAlpha: g.getImageData(4, 4, 1, 1).data[3], dir: g.direction };
  }, sel),
  png: (sel) => page.evaluate(async (s) => {
    const c = document.querySelector(s);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const bmp = await createImageBitmap(blob);
    return { type: blob.type, w: bmp.width, h: bmp.height };
  }, sel),
});

async function recovery(browser, base, lang) {
  const he = lang === 'he';
  const { page, errors, liveCalls, ids } = await setup(browser, base, lang);
  const H = helpers(page);
  const tag = `[recovery ${lang}]`;

  // Tuesday: overview — choice, the Restore flow, the optional check-in note; in the interface's language.
  await H.open(ids.tue, '2026-12-08');
  const hero = await H.text('.session-hero');
  check(hero.startsWith('Recovery Day') && hero.includes('Rest. Restore. Recharge.'), `${tag} hero: Recovery Day · Rest. Restore. Recharge.`);
  check((await page.locator('.session-hero h1').evaluate((e) => getComputedStyle(e).color)) !== 'rgb(255, 255, 255)', `${tag} title readable on the sage hero (not white)`);
  const intro = await H.text('#gd-rec-intro');
  check(intro === 'היום הגוף מקבל זמן להתאושש ולהסתגל לעומסים של האימונים האחרונים. בחר את סוג ההתאוששות שמתאים לך היום.', `${tag} the approved Recovery Day introduction, verbatim (${intro.slice(0, 40)})`);
  check((await H.text('#gd-rec-para')) === 'ההתאוששות חלק מהתהליך, לא חובה נוספת. פעילות קלה: הליכה, שחייה, רכיבה או קיאק. תנועה מבוקרת, ללא עייפות משמעותית וללא דחיפה לטווח קיצוני. אפשר לנוח באופן מלא, ללא פגיעה בהתמדה.', `${tag} the approved Recovery Day paragraph from the specification, verbatim`);
  const recText = await page.locator('main').innerText();
  check(!['בעצימות נמוכה', 'עצימות נמוכה, ללא דחיפה', 'Today your body', 'Walking, swimming', 'extra obligation', 'no forcing range'].some((x) => recText.includes(x)), `${tag} no unapproved recovery wording on the screen`);
  const opts = await page.locator('.rec-opt').evaluateAll((els) => els.map((e) => e.dataset.mode + ':' + e.innerText.replace(/\s+/g, ' ').trim()));
  check(opts.length === 3, `${tag} three choices`);
  check(opts[0]?.startsWith('active:Active Recovery 20–40 min · easy activity'), `${tag} Active Recovery · 20–40 min · easy activity`);
  check(opts[1]?.startsWith('mobility:Mobility Flow 10–15 min · controlled movement'), `${tag} Mobility Flow · 10–15 min · controlled movement`);
  check(opts[2]?.startsWith('rest:Full Rest No workout required'), `${tag} Full Rest · No workout required`);
  check((await H.text('#gd-rec-note')).includes('Recovery Check-in · Optional'), `${tag} Recovery Check-in · Optional`);
  const tueFlow = await H.text('#gd-rec-flow');
  check(tueFlow.startsWith('Restore — Lower Body Mobility'), `${tag} Tuesday flow title from the program: Restore — Lower Body Mobility`);
  for (const x of ['Ankle Mobility', '90/90 Hip Switches', 'Adductor Rock Back', 'Dynamic Hip Flexor Stretch', 'Active Straight Leg Raise', 'Supine Breathing'])
    check(tueFlow.includes(x), `${tag} Tuesday: ${x}`);
  // "10/side" must read 10/side, also inside a right-to-left page.
  const order = await page.evaluate(() => {
    const row = [...document.querySelectorAll('#gd-rec-flow .list-row')].find((r) => r.textContent.includes('Ankle Mobility'));
    const sp = row?.querySelector('.grow');
    if (!sp) return 'missing';
    const w = document.createTreeWalker(sp, NodeFilter.SHOW_TEXT), n = w.nextNode(), r = document.createRange();
    const pos = (a) => { r.setStart(n, a); r.setEnd(n, a + 1); return r.getBoundingClientRect().left; };
    const i = n.data.indexOf('10'), j = n.data.indexOf('side');
    return pos(i) < pos(j) ? 'ltr' : 'reversed';
  });
  check(order === 'ltr', `${tag} "10/side" is not reversed (${order})`);
  check(await H.noOverflow(), `${tag} no sideways scrolling`);
  await page.screenshot({ path: path.join(SHOTS, `rs-01-recovery-tue-${lang}.png`), fullPage: true });

  // Friday: the Recharge flow.
  await H.open(ids.fri, '2026-12-11');
  const friFlow = await H.text('#gd-rec-flow');
  check(friFlow.startsWith('Recharge — Full Body Mobility Flow') && ['Cat Cow', 'Shoulder CARs', 'Thread the Needle to Reach', 'Downward Dog to Cobra', 'Deep Squat with Rotation', 'Mermaid with Rotation', 'Supine Breathing'].every((x) => friFlow.includes(x)), `${tag} Friday flow: Recharge — Full Body Mobility Flow, seven exercises`);

  // Plan editor (solo athlete may edit): "10/side" keeps its order in Hebrew; the exercise library hides equipment "None".
  await page.evaluate((h) => (location.hash = h), `#plan-workout?id=${ids.tue}`);
  await page.locator('.pres').first().waitFor();
  const repsDir = await page.evaluate(() => [...document.querySelectorAll('.pres input[data-f=reps]')].map((i) => getComputedStyle(i).direction + ':' + i.value));
  check(repsDir.length && repsDir.every((x) => x.startsWith('ltr:')) && repsDir.some((x) => x.includes('/side')), `${tag} plan editor: reps read left to right (${repsDir.slice(0, 2).join(' ')})`);
  await page.evaluate(() => (location.hash = '#exercises'));
  await page.waitForTimeout(400);
  check(!/\bNone\b/.test(await page.locator('main').innerText()), `${tag} exercise library: no "None" under exercise names`);
  await H.open(ids.fri, '2026-12-11');

  // Mobility Flow on Friday: step through, end, summary without running numbers.
  await page.click('[data-mode=mobility]');
  await page.locator('#gd-active').waitFor();
  check((await H.text('#gd-stage')).includes('Cat Cow'), `${tag} mobility flow starts with Cat Cow`);
  for (let i = 0; i < 3; i++) { await page.click('#gd-next'); await page.waitForTimeout(80); }
  await page.clock.runFor(10 * 60 * 1000);
  await page.click('#gd-finish');
  await page.locator('#gd-rec-summary').waitFor();
  const sum = await H.text('#gd-rec-summary');
  check(sum.startsWith('Recovery Day') && sum.includes('Mobility Flow'), `${tag} summary: Recovery Day · Mobility Flow`);
  check((await page.locator('#gd-rec-summary h1').evaluate((e) => getComputedStyle(e).color)) !== 'rgb(255, 255, 255)', `${tag} summary title readable (not white)`);
  check(!/Distance|Avg\. Pace/.test(sum), `${tag} summary has no distance or pace`);
  check(/Duration 10:0\d/.test(sum), `${tag} summary duration ≈ 10:00 (${sum.match(/Duration \S+/)?.[0]})`);
  check(!(await page.locator('#gd-share').count()), `${tag} no share card on a recovery day`);
  const qs = await page.locator('fieldset legend').allInnerTexts();
  check(qs.length === 3 && qs[0].includes('איך הגוף שלך מרגיש היום') && qs[2].includes('איך אתה מרגיש לקראת האימון הבא'), `${tag} Recovery Check-in: the three approved questions`);
  await page.screenshot({ path: path.join(SHOTS, `rs-02-recovery-summary-${lang}.png`), fullPage: true });
  await page.locator('input[name]').nth(1).check();
  await page.click('#gd-ref');
  await page.waitForTimeout(400);
  let s = (await H.sessions()).find((x) => x.workout_id === ids.fri && x.original_date === '2026-12-11');
  check(s?.status === 'completed' && s.run_log?.recovery_mode === 'mobility' && Object.keys(s.run_log?.reflection || {}).length === 1, `${tag} saved: completed, mobility, one check-in answer`);

  // Active Recovery on Tuesday week 2: a free timer; 25 minutes.
  await H.open(ids.tue, '2026-12-15');
  await page.click('[data-mode=active]');
  await page.locator('#gd-active').waitFor();
  await page.waitForTimeout(300);
  await page.clock.runFor(25 * 60 * 1000);
  await page.click('#gd-finish');
  await page.locator('#gd-rec-summary').waitFor();
  const act = await H.text('#gd-rec-summary');
  check(act.includes('Active Recovery') && /Duration 25:0\d/.test(act), `${tag} Active Recovery 25 min (${act.match(/Duration \S+/)?.[0]})`);
  // Leaving without the check-in is allowed.
  check(await page.locator('a.btn[href="#training"]').count() === 1, `${tag} finish without the check-in is offered`);

  // Full Rest on Friday week 2: saved at once, no duration, no obligation.
  await H.open(ids.fri, '2026-12-18');
  await page.click('[data-mode=rest]');
  await page.locator('#gd-rec-summary').waitFor();
  const rest = await H.text('#gd-rec-summary');
  check(rest.includes('Full Rest') && !rest.includes('Duration'), `${tag} Full Rest: no duration`);
  s = (await H.sessions()).find((x) => x.workout_id === ids.fri && x.original_date === '2026-12-18');
  check(s?.status === 'completed' && s.run_log?.recovery_mode === 'rest', `${tag} Full Rest saved as completed`);
  await page.screenshot({ path: path.join(SHOTS, `rs-03-full-rest-${lang}.png`), fullPage: true });

  check(errors.length === 0, `${tag} no console errors` + (errors.length ? ': ' + errors.join(' | ') : ''));
  check(liveCalls.length === 0, `${tag} nothing sent to the live database`);
  await page.close();
}

async function share(browser, base, lang) {
  const he = lang === 'he';
  const { page, errors, ids } = await setup(browser, base, lang);
  const H = helpers(page);
  const tag = `[share ${lang}]`;

  // An aerobic run with a manual distance.
  await H.open(ids.easy, '2026-12-10');
  await page.click('#gd-start');
  await page.locator('#gd-active').waitFor();
  await page.waitForTimeout(300);
  for (let i = 0; i < 4; i++) { await page.click('#gd-next'); await page.waitForTimeout(80); } // warm-up done: the main part is timed
  await page.clock.runFor(26 * 60 * 1000);
  await page.click('#gd-finish');
  await page.locator('#gd-share').waitFor();
  await page.locator('#watch-data ~ details summary, details:has(#gd-distance) summary').first().click();
  await page.fill('#gd-distance', '4.2');
  await page.click('#gd-save-dist');
  await page.waitForTimeout(500);
  const card = page.locator('section:has(#gd-share)');
  check((await card.evaluate((e) => getComputedStyle(e).backgroundColor)) === 'rgb(240, 230, 172)', `${tag} butter-yellow card`);
  await page.click('#gd-share');
  await page.locator('#gd-share-box canvas').waitFor();
  const labels = await page.locator('#gd-share-box [data-stat]').evaluateAll((els) => els.map((e) => e.dataset.stat));
  check(labels.join(',') === 'Distance,Duration,Avg. Pace', `${tag} run metrics: distance, duration, pace (${labels})`);
  const boxText = await H.text('#gd-share-box');
  check(!/HR|דופק|reflection|סיכום אישי/i.test(boxText), `${tag} no heart rate or personal notes offered`);
  check(he ? boxText.includes('רקע') && boxText.includes('מרחק') && boxText.includes('שמירת PNG') : boxText.includes('Background') && boxText.includes('Export PNG'), `${tag} controls in the interface language`);
  const bgOpts = await page.locator('#st-bg option').evaluateAll((els) => els.map((e) => e.value));
  check(bgOpts.join() === 'photo,solid,clear', `${tag} photo, solid or transparent background`);
  check(await page.locator('#gd-share-box #st-camera[capture]').count() === 1 && (await page.locator('#gd-share-box #st-photo:not([capture])').count()) === 1, `${tag} camera and gallery`);
  // Solid, white text at the bottom: the title is drawn from the left edge (it was cut off in Hebrew).
  await page.selectOption('#gd-share-box #st-bg', 'solid');
  let c = await H.canvas('#gd-share-box canvas');
  check(c.w === 1080 && c.h === 1920, `${tag} canvas 1080×1920`);
  check(c.dir === 'ltr', `${tag} canvas text direction is left-to-right`);
  check(c.white > 2000, `${tag} title drawn inside the image (${c.white} white pixels in the title area)`);
  check(c.cornerAlpha === 255, `${tag} solid background is opaque`);
  await page.selectOption('#gd-share-box #st-bg', 'clear');
  c = await H.canvas('#gd-share-box canvas');
  check(c.cornerAlpha === 0, `${tag} transparent background is truly transparent`);
  const png = await H.png('#gd-share-box canvas');
  check(png.type === 'image/png' && png.w === 1080 && png.h === 1920, `${tag} PNG 1080×1920`);
  // Choosing metrics changes the image.
  const before = await page.evaluate(() => document.querySelector('#gd-share-box canvas').toDataURL());
  await page.locator('#gd-share-box [data-stat="Avg. Pace"]').uncheck();
  const after = await page.evaluate(() => document.querySelector('#gd-share-box canvas').toDataURL());
  check(before !== after, `${tag} unticking a metric redraws the image`);
  await page.selectOption('#gd-share-box #st-bg', 'solid');
  await page.screenshot({ path: path.join(SHOTS, `rs-04-share-run-${lang}.png`), fullPage: true });

  // A strength session's story: duration, exercises, sets.
  await H.open(ids.strength, '2026-12-06');
  await page.click('#st-start');
  await page.waitForTimeout(300);
  await page.clock.runFor(5 * 60 * 1000);
  await page.click('#st-finish');
  await page.locator('#st-share').waitFor();
  await page.click('#st-share');
  await page.locator('#st-share-panel canvas').waitFor();
  const sl = await page.locator('#st-share-panel [data-stat]').evaluateAll((els) => els.map((e) => e.dataset.stat));
  check(sl.join(',') === 'Duration,Exercises,Sets', `${tag} strength metrics: duration, exercises, sets (${sl})`);
  await page.selectOption('#st-share-panel #st-bg', 'solid');
  c = await H.canvas('#st-share-panel canvas');
  check(c.white > 2000, `${tag} strength title drawn inside the image (${c.white})`);
  check(await H.noOverflow(), `${tag} no sideways scrolling`);
  check(errors.length === 0, `${tag} no console errors` + (errors.length ? ': ' + errors.join(' | ') : ''));
  await page.close();
}

async function reminder(browser, base, lang) {
  const he = lang === 'he';
  const tag = `[reminder ${lang}]`;
  // Decline first: no permission prompt, no second offer.
  {
    const { page, errors } = await setup(browser, base, lang, { answer: 'granted' });
    await page.evaluate(() => (location.hash = '#profile'));
    await page.locator('#workout-reminder').waitFor();
    const t = plain(await page.locator('#workout-reminder').innerText());
    check(t.includes('Stay Consistent.') && t.includes(he ? 'הרגלים קטנים יוצרים שינוי גדול.' : 'Small habits create big change.'), `${tag} consent copy`);
    check(await page.locator('#reminder-time').count() === 0, `${tag} no time picker before consent`);
    check((await page.locator('#reminder-accept').innerText()).includes(he ? 'אשמח לקבל תזכורות' : 'I would like reminders') && (await page.locator('#reminder-decline').innerText()).includes(he ? 'אולי בהמשך' : 'Maybe later'), `${tag} accept / maybe later`);
    await page.screenshot({ path: path.join(SHOTS, `rs-05-reminder-consent-${lang}.png`), fullPage: true });
    await page.click('#reminder-decline');
    await page.reload();
    await page.evaluate(() => (location.hash = '#profile'));
    await page.locator('#workout-reminder').waitFor();
    check((await page.locator('#reminder-decline').count()) === 0 && (await page.locator('#reminder-state').innerText()).includes(he ? 'כבויות' : 'off'), `${tag} after "Maybe later": off, no second prompt`);
    check((await page.evaluate(() => window.__permAsked)) === 0, `${tag} the browser permission was never requested`);
    check(errors.length === 0, `${tag} no console errors (decline)` + (errors.length ? ': ' + errors.join(' | ') : ''));
    await page.close();
  }
  // Accept: time 07:00 and recovery off by default; the permission is asked once, only on "Turn on reminders".
  {
    const { page, errors } = await setup(browser, base, lang, { answer: 'denied' });
    await page.evaluate(() => (location.hash = '#profile'));
    await page.locator('#reminder-accept').waitFor();
    await page.click('#reminder-accept');
    check((await page.locator('#reminder-time').inputValue()) === '07:00' && !(await page.locator('#reminder-recovery').isChecked()), `${tag} defaults: 07:00, recovery days off`);
    check((await page.locator('#workout-reminder h3').innerText()) === 'Make it your routine.', `${tag} Make it your routine.`);
    check((await page.evaluate(() => window.__permAsked)) === 0, `${tag} accepting the copy does not ask the browser yet`);
    check((await page.locator('#reminder-pending').innerText()).length > 20, `${tag} says no notification will arrive yet`);
    await page.fill('#reminder-time', '18:30');
    await page.locator('#reminder-recovery').check();
    await page.click('#reminder-on');
    await page.waitForTimeout(300);
    check((await page.evaluate(() => window.__permAsked)) === 1, `${tag} the browser permission is asked once`);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('movement-reminder:')))));
    check(saved.consent === 'yes' && saved.enabled === true && saved.time === '18:30' && saved.recovery === true && saved.timezone === 'Asia/Jerusalem', `${tag} saved on the device: on, 18:30, recovery days, Asia/Jerusalem`);
    check((await page.locator('#reminder-perm').innerText()).includes(he ? 'חוסם' : 'blocks'), `${tag} a refused permission is shown, not hidden`);
    await page.screenshot({ path: path.join(SHOTS, `rs-06-reminder-on-${lang}.png`), fullPage: true });
    await page.reload();
    await page.evaluate(() => (location.hash = '#profile'));
    await page.locator('#reminder-on').waitFor();
    check((await page.locator('#reminder-time').inputValue()) === '18:30' && (await page.locator('#reminder-state').innerText()).includes('18:30'), `${tag} kept after reloading`);
    await page.click('#reminder-on');
    await page.waitForTimeout(200);
    check((await page.evaluate(() => window.__permAsked)) === 1, `${tag} a refused permission is not asked again`);
    await page.click('#reminder-off');
    await page.waitForTimeout(200);
    const off = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('movement-reminder:')))));
    check(off.enabled === false && off.time === '18:30', `${tag} turned off in the profile, time kept`);
    check(errors.length === 0, `${tag} no console errors (accept)` + (errors.length ? ': ' + errors.join(' | ') : ''));
    await page.close();
  }
}

async function ipad(browser, base) {
  const { page, errors, ids } = await setup(browser, base, 'he', { viewport: { width: 820, height: 1180 } });
  const H = helpers(page);
  await H.open(ids.tue, '2026-12-08');
  check(await H.noOverflow(), '[ipad] recovery overview fits');
  await page.screenshot({ path: path.join(SHOTS, 'rs-07-ipad-recovery-he.png'), fullPage: true });
  check(errors.length === 0, '[ipad] no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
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
  for (const lang of ['en', 'he']) {
    await recovery(browser, base, lang);
    await share(browser, base, lang);
    await reminder(browser, base, lang);
  }
  await ipad(browser, base);
  await browser.close();
  if (!process.env.BASE) server.close();
  console.log(failed ? `\n${failed} FAILED` : '\nrecovery-share ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
