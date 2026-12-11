// The app stays open overnight (a phone keeps it in the background). On the next day Today must show the new day:
// water back at 0, and a tap logs to the new date — not yesterday's.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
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
  const page = await browser.newPage({ viewport: { width: 400, height: 860 }, timezoneId: 'Asia/Jerusalem' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // Local mode (no Supabase key), like the other browser tests.
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = true;" }));
  // 22:30 local time, Israel.
  await page.clock.install({ time: new Date('2026-12-10T22:30:00+02:00') });
  await page.goto(base + '/');
  await page.evaluate(() => localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: 'en' })));
  await page.reload();
  await page.locator('#welcome-form').waitFor();
  await page.fill('#welcome-form [name=display_name]', 'Test');
  await page.selectOption('#welcome-form [name=sex]', 'male');
  await page.fill('#welcome-form [name=height_cm]', '178');
  await page.click('#welcome-form button[type=submit]');
  await page.locator('.water-row').waitFor();

  const label = () => page.locator('.water-label b').innerText();
  await page.locator('.water-row .add-water[data-ml="500"]').click();
  await page.waitForFunction(() => document.querySelector('.water-label b')?.textContent.includes('0.50'));
  check((await label()).includes('0.50'), 'evening: 0.5 l logged on the 10th');

  // The night passes with the app in the background; it comes back at 07:00.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.setSystemTime(new Date('2026-12-11T07:00:00+02:00'));
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(() => document.querySelector('.water-label b')?.textContent.startsWith('0.00'), null, { timeout: 5000 }).catch(() => {});
  check((await label()).startsWith('0.00'), `next morning: water is back at 0 (shows "${await label()}")`);

  await page.locator('.water-row .add-water[data-ml="250"]').click();
  await page.waitForFunction(() => document.querySelector('.water-label b')?.textContent.startsWith('0.25'), null, { timeout: 5000 }).catch(() => {});
  const rows = await page.evaluate(async () => (await (await import('/js/data.js')).list('hydration_logs', {})).map((r) => `${r.date}:${r.ml}`).sort());
  check(JSON.stringify(rows) === JSON.stringify(['2026-12-10:500', '2026-12-11:250']), `each glass on its own day (${rows.join(', ')})`);

  // Without the visibility event too: the app left open across midnight updates within a minute.
  await page.clock.setSystemTime(new Date('2026-12-11T23:59:30+02:00'));
  await page.clock.runFor(90000);
  await page.waitForFunction(() => document.querySelector('.water-label b')?.textContent.startsWith('0.00'), null, { timeout: 5000 }).catch(() => {});
  check((await label()).startsWith('0.00'), 'open across midnight: resets within a minute');

  check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  await browser.close();
  server.close();
  console.log(failed ? `\n${failed} FAILED` : '\nday-change ok');
  process.exit(failed ? 1 : 0);
})();
