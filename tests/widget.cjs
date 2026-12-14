// The Android home-screen widget: what Home hands to the Android app (window.CoachTalyaWidget), checked in the real
// web app with a stand-in for the Android bridge. Also the Android app's share/save polyfill (NativeBridge.POLYFILL,
// read from the Kotlin source) against the same page. The Android side itself is tested in android/ (Robolectric).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const POLYFILL = fs.readFileSync(path.join(ROOT, 'android/app/src/main/java/app/coachtalya/NativeBridge.kt'), 'utf8').split('"""')[1].replace(/^\s+/gm, '');
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok' : 'FAIL'} - ${msg}`); if (!ok) failed++; };

(async () => {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(ROOT, p === '/' ? 'index.html' : p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return void res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch();
  const errors = [];

  // 1. A plain browser: no bridge, nothing breaks.
  const plain = await browser.newPage({ viewport: { width: 400, height: 860 } });
  plain.on('pageerror', (e) => errors.push(String(e)));
  await plain.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = true;" }));

  // 2. Inside the Android app: the bridge objects exist before the page runs (as addJavascriptInterface does).
  const page = await browser.newPage({ viewport: { width: 400, height: 860 }, timezoneId: 'Asia/Jerusalem' });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = true;" }));
  await page.addInitScript(() => {
    window.__widget = []; window.__shared = [];
    window.CoachTalyaWidget = { update: (j) => window.__widget.push(JSON.parse(j)) };
    window.CoachTalyaNative = { share: (title, text, name, mime, data) => window.__shared.push({ title, text, name, mime, len: data ? data.length : 0 }) };
  });
  await page.addInitScript(POLYFILL);
  await page.clock.install({ time: new Date('2026-12-14T09:00:00+02:00') });

  for (const p of [plain, page]) {
    await p.goto(base + '/');
    await p.evaluate(() => localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: 'en' })));
    await p.reload();
    await p.locator('#welcome-form').waitFor();
    await p.fill('#welcome-form [name=display_name]', 'Test');
    await p.selectOption('#welcome-form [name=sex]', 'male');
    await p.fill('#welcome-form [name=height_cm]', '178');
    await p.click('#welcome-form button[type=submit]');
    await p.locator('.water-row').waitFor();
  }
  check(await plain.evaluate(() => !('__widget' in window)), 'browser: Home renders with no Android bridge');

  const last = () => page.evaluate(() => window.__widget[window.__widget.length - 1]);
  let w = await last();
  check(!!w && w.v === 1 && w.date === '2026-12-14', `Home sends today's summary (date ${w && w.date})`);
  check(w && w.dir === 'ltr' && w.title === "Today's training", 'English, left to right, titled as on Home');
  const target = (await page.locator('.water-label').innerText()).replace(/\s+/g, ' ');
  check(w && /^0\.0/.test(w.water), `water starts at 0 (widget "${w && w.water}", Home "${target}")`);

  await page.locator('.water-row .add-water[data-ml="500"]').click();
  await page.waitForFunction(() => document.querySelector('.water-label b')?.textContent.includes('0.50'));
  await page.waitForTimeout(500);
  w = await last();
  check(w && w.water.startsWith('0.5'), `a glass on Home reaches the widget (widget "${w && w.water}")`);
  check(w && w.waterPct >= 0 && w.waterPct <= 100, `water bar in range (${w && w.waterPct}%)`);

  await page.goto(base + '/#profile');
  await page.locator('[data-lang=he]').click();
  await page.goto(base + '/#today');
  await page.locator('.water-row').waitFor();
  await page.waitForTimeout(500);
  w = await last();
  check(w && w.dir === 'rtl' && w.lang === 'he' && w.title === 'האימון של היום', `Hebrew: right to left, Hebrew title ("${w && w.title}")`);
  check(w && w.stale === 'פתח את האפליקציה לעדכון', 'Hebrew text for "open the app"');

  // The quick widget: each tap opens the app at #quick-<action>; it runs once.
  await page.goto(base + '/#profile');
  await page.locator('[data-lang=en]').click();
  await page.goto(base + '/#today');
  await page.locator('.water-row').waitFor();
  const water = () => page.locator('.water-label b').innerText();
  const before = await water();
  await page.goto(base + '/#quick-water-250');
  await page.waitForFunction((b) => document.querySelector('.water-label b')?.textContent !== b, before, { timeout: 5000 }).catch(() => {});
  check((await water()).startsWith('0.75') && (await page.evaluate(() => location.hash)) === '#today', `quick +250: water ${before} → ${await water()}, lands on Home`);
  await page.reload();
  await page.locator('.water-row').waitFor();
  await page.waitForTimeout(800);
  check((await water()).startsWith('0.75'), `a reload does not add the water again (${await water()})`);
  await page.goto(base + '/#quick-water-500');
  await page.waitForFunction(() => document.querySelector('.water-label b')?.textContent.startsWith('1.25'), null, { timeout: 5000 }).catch(() => {});
  check((await water()).startsWith('1.25'), `quick +500 (${await water()})`);
  w = await last();
  check(w && w.water.startsWith('1.3') && w.waterPct === 42, `the summary widget follows (${w && w.water}, ${w && w.waterPct}%)`);
  await page.goto(base + '/#quick-meal');
  await page.locator('#e-meals').waitFor({ timeout: 5000 }).catch(() => {});
  check(await page.locator('#e-meals').isVisible() && (await page.evaluate(() => location.hash)) === '#nutrition?add=1', 'quick meal: Nutrition opens on "which meal?"');
  await page.waitForTimeout(1200); // let any scrolling settle
  const onScreen = () => page.evaluate(() => { const r = document.getElementById('meal-entry').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight - 80; });
  check(await onScreen(), `quick meal: the "which meal?" box is on the screen, not below it (top ${await page.evaluate(() => Math.round(document.getElementById('meal-entry').getBoundingClientRect().top))} px of ${await page.evaluate(() => innerHeight)})`);
  await page.goto(base + '/#quick-scan');
  await page.locator('#e-meals [data-row]').first().waitFor({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(1200);
  check(await onScreen(), 'quick scan: the "which meal?" box is on the screen');
  await page.locator('#e-meals [data-row]').first().click();
  check(await page.locator('#l-capture').count() === 1, 'quick scan: after choosing the meal, straight to the camera screen');
  // From the Android app's own camera: the scan screen reads the photo it was handed, once, with no tap on "Take photo".
  const before2 = await page.evaluate(() => window.__photoTaken || 0);
  await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 40; c.height = 30;
    const b64 = c.toDataURL('image/jpeg').split(',')[1];
    let left = 1;
    window.CoachTalyaNative.takePhoto = () => { window.__photoTaken = (window.__photoTaken || 0) + 1; return left-- > 0 ? b64 : null; };
  });
  await page.locator('#e-back').click();
  await page.locator('#e-ways [data-way=scan]').click();
  await page.locator('#l-status p').first().waitFor({ timeout: 5000 }).catch(() => {});
  check(await page.locator('#l-status p').count() >= 1, `a photo from the app's camera is read straight away (${await page.locator('#l-status').innerText().catch(() => '')})`);
  await page.locator('#e-back').click();
  await page.locator('#e-ways [data-way=scan]').click();
  await page.waitForTimeout(300);
  check((await page.locator('#l-status').innerText()) === '' && (await page.evaluate(() => window.__photoTaken)) === before2 + 2, 'the same photo is not read a second time');
  await page.locator('#e-back').click();
  check(await page.locator('#e-ways').isVisible(), 'Back from the scan shows the other ways to log');
  const meals = await page.evaluate(() => new Promise((ok) => { const r = indexedDB.open('coach-talya-local'); r.onsuccess = () => { try { const tx = r.result.transaction('meal_logs'); const q = tx.objectStore('meal_logs').getAll(); q.onsuccess = () => ok(q.result.length); q.onerror = () => ok(-1); } catch { ok(-2); } }; r.onerror = () => ok(-3); }));
  check(meals === 0, `opening meal/scan logs nothing by itself (${meals} meals)`);
  const waters = await page.evaluate(() => new Promise((ok) => { const r = indexedDB.open('coach-talya-local'); r.onsuccess = () => { const q = r.result.transaction('hydration_logs').objectStore('hydration_logs').getAll(); q.onsuccess = () => ok(q.result.map((x) => x.ml).join(',')); }; }));
  check(waters === '500,250,500' || waters.split(',').sort().join(',') === '250,500,500', `exactly three water entries: Home 500, quick 250, quick 500 (${waters})`);

  // The coach's own session never overwrites the widget with the athlete's day — covered by `!ctx.coach` in today.js;
  // the coach screen does not call renderToday (tests/coach.cjs).

  // Share and save, through the Android app's polyfill.
  check(await page.evaluate(() => typeof navigator.share === 'function' && navigator.canShare({ files: [new File(['x'], 'a.png')] })), 'navigator.share exists inside the app');
  await page.evaluate(async () => { await navigator.share({ title: 'List', text: 'milk\neggs' }); });
  await page.evaluate(async () => { await navigator.share({ files: [new File([new Uint8Array(3000)], 'movement-workout.png', { type: 'image/png' })] }); });
  await page.evaluate(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['{"a":1}'], { type: 'application/json' })); a.download = 'coach-talya-2026-12-14.json'; a.click(); });
  await page.waitForFunction(() => window.__shared.length >= 3, null, { timeout: 5000 }).catch(() => {});
  const shared = await page.evaluate(() => window.__shared);
  check(shared[0] && shared[0].text === 'milk\neggs' && !shared[0].name, 'a shopping list is shared as text');
  check(shared[1] && shared[1].name === 'movement-workout.png' && shared[1].mime === 'image/png' && shared[1].len === 4000, 'a story image goes to the share sheet as a PNG file');
  check(shared[2] && shared[2].name === 'coach-talya-2026-12-14.json' && shared[2].len > 0, 'a download (data export) goes to the share sheet to be saved');

  // 3. Inside the iPhone app: ios/App/bridge.js over WKWebView message handlers (host check pointed at the test server).
  const IOS = fs.readFileSync(path.join(ROOT, 'ios/App/bridge.js'), 'utf8');
  const ios = await browser.newPage({ viewport: { width: 400, height: 860 } });
  ios.on('pageerror', (e) => errors.push(String(e)));
  await ios.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = true;" }));
  await ios.addInitScript(() => {
    window.__posted = { widget: [], share: [] };
    window.webkit = { messageHandlers: {
      widget: { postMessage: (m) => window.__posted.widget.push(m) },
      share: { postMessage: (m) => window.__posted.share.push(m) },
    } };
  });
  await ios.addInitScript(IOS.replace("'coach-talya.vercel.app'", 'location.host'));
  await ios.goto(base + '/');
  await ios.evaluate(() => localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: 'he' })));
  await ios.reload();
  await ios.locator('#welcome-form').waitFor();
  await ios.fill('#welcome-form [name=display_name]', 'Test');
  await ios.selectOption('#welcome-form [name=sex]', 'male');
  await ios.fill('#welcome-form [name=height_cm]', '178');
  await ios.click('#welcome-form button[type=submit]');
  await ios.locator('.water-row').waitFor();
  await ios.waitForTimeout(500);
  const iw = await ios.evaluate(() => window.__posted.widget.map((j) => JSON.parse(j)).pop());
  check(iw && iw.v === 1 && iw.date && iw.title && iw.kcal, `iPhone: Home sends the summary through the WKWebView handler (${iw && iw.title})`);
  await ios.evaluate(async () => { await navigator.share({ files: [new File([new Uint8Array(30)], 'movement-workout.png', { type: 'image/png' })] }); });
  await ios.waitForFunction(() => window.__posted.share.length >= 1, null, { timeout: 5000 }).catch(() => {});
  const is = await ios.evaluate(() => window.__posted.share[0]);
  check(is && is.name === 'movement-workout.png' && is.mime === 'image/png' && is.data.length === 40, 'iPhone: a shared image reaches the share handler');
  const plainHost = await browser.newPage();
  await plainHost.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = true;" }));
  await plainHost.addInitScript(() => { window.webkit = { messageHandlers: { widget: { postMessage() {} }, share: { postMessage() {} } } }; });
  await plainHost.addInitScript(IOS);
  await plainHost.goto(base + '/');
  check(await plainHost.evaluate(() => !window.CoachTalyaWidget && !window.__ctNative), 'iPhone bridge does nothing on any other host');

  check(errors.length === 0, `no page errors (${errors.join(' | ') || 'none'})`);
  await browser.close(); server.close();
  console.log(failed ? `\n${failed} FAILED` : '\nall widget checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
