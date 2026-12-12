// App update test (PWA): an installed version, then a deploy. Checks that the new version takes over on the first open
// after the deploy (the page reloads itself once), that a page never runs files of two versions, that the old cache is
// removed, and that the athlete's data (IndexedDB, localStorage) survives. Local mode, local HTTPS (self-signed).
// Run: node tests/sw-update.cjs [OLD_ROOT]   (OLD_ROOT: the installed version, default this checkout)
const https = require('https'), fs = require('fs'), path = require('path'), os = require('os'), { execSync } = require('child_process');
const { chromium } = require('playwright');
const HERE = path.resolve(__dirname, '..');
const OLD = path.resolve(process.argv[2] || HERE);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-'));
execSync(`openssl req -x509 -newkey rsa:2048 -nodes -keyout ${tmp}/k.pem -out ${tmp}/c.pem -days 1 -subj /CN=localhost 2>/dev/null`);
// The "new deploy": this checkout with a new cache name and a marker in every shell file we compare.
const NEW = path.join(tmp, 'new');
execSync(`mkdir -p ${NEW} && cp -r ${HERE}/index.html ${HERE}/styles.css ${HERE}/sw.js ${HERE}/manifest.webmanifest ${HERE}/js ${HERE}/data ${HERE}/icons ${NEW}/`);
const MARK = ['js/app.js', 'js/i18n.js', 'js/data.js', 'js/screens/today.js', 'styles.css'];
for (const f of MARK) fs.appendFileSync(path.join(NEW, f), '\n/* deploy-marker */\n');
fs.writeFileSync(path.join(NEW, 'sw.js'), fs.readFileSync(path.join(NEW, 'sw.js'), 'utf8').replace(/coach-talya-v\d+/, 'coach-talya-v999'));
let ROOT = OLD;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok' : 'FAIL'} - ${msg}`); if (!ok) failed++; };
const srv = https.createServer({ key: fs.readFileSync(tmp + '/k.pem'), cert: fs.readFileSync(tmp + '/c.pem') }, (req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  if (p === '/js/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end("export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = false;"); }
  const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  // Like a CDN: files may be cached by the browser for a while (sw.js itself is always revalidated by the browser).
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cache-control': 'public, max-age=300' }); fs.createReadStream(f).pipe(res);
}).listen(0, async () => {
  const base = `https://localhost:${srv.address().port}`;
  const b = await chromium.launch({ args: ['--ignore-certificate-errors'] });
  const ctx = await b.newContext({ ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  let loads = 0; page.on('load', () => loads++);
  // Which version each loaded shell file came from, as the page actually received it.
  const versions = async () => page.evaluate(async (files) => {
    const out = {};
    for (const f of files) out[f] = (await (await fetch('/' + f)).text()).includes('deploy-marker') ? 'new' : 'old';
    return out;
  }, MARK);
  try {
    await page.goto(base + '/');
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 });
    await page.locator('#app-main, main').first().waitFor();
    await page.waitForTimeout(1500);
    // Data written while the old version runs: one water entry (IndexedDB, local mode) and a localStorage key.
    await page.evaluate(async () => {
      const data = await import('/js/data.js');
      await data.save('hydration_logs', { id: 'sw-test-water', date: '2026-12-12', ml: 250 });
      localStorage.setItem('sw-test-key', 'kept');
    });
    const before = await page.evaluate(async () => (await caches.keys()).join(','));
    check(/coach-talya-v\d+/.test(before) && !before.includes('v999'), `old version installed (${before})`);
    ROOT = NEW; // deploy
    loads = 0;
    await page.reload();
    // The new worker installs and takes over; the page reloads itself once.
    await page.waitForFunction(async () => (await caches.keys()).includes('coach-talya-v999') && navigator.serviceWorker.controller, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    const v = await versions();
    const vals = Object.values(v);
    check(vals.every((x) => x === 'new'), `first open after the deploy runs the new version (${JSON.stringify(v)})`);
    check(loads >= 2, `the page reloaded itself into the new version without the user closing it (${loads} loads)`);
    const keys = await page.evaluate(async () => (await caches.keys()).join(','));
    check(keys === 'coach-talya-v999', `only the new cache is left (${keys})`);
    const kept = await page.evaluate(async () => {
      const data = await import('/js/data.js');
      const rows = await data.list('hydration_logs', { date: '2026-12-12' });
      return { water: rows.some((r) => r.id === 'sw-test-water'), ls: localStorage.getItem('sw-test-key') };
    });
    check(kept.water && kept.ls === 'kept', `athlete data kept across the update (water entry ${kept.water}, localStorage ${kept.ls})`);
    // A second open: still the new version, no further reload.
    loads = 0;
    await page.reload(); await page.waitForTimeout(2500);
    check(Object.values(await versions()).every((x) => x === 'new') && loads === 1, `second open: new version, no extra reload (${loads} load)`);
    // Offline after the update: the app still opens from the new cache.
    await ctx.setOffline(true);
    await page.reload(); await page.waitForTimeout(2000);
    check(await page.locator('main').count() > 0 && Object.values(await versions()).every((x) => x === 'new'), 'offline: opens from the new version\'s cache');
    await ctx.setOffline(false);
    check(!errors.length, `no page errors (${errors.slice(0, 2).join(' | ')})`);
  } catch (e) { console.log('FAIL - ' + e.message); failed++; }
  await b.close(); srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(failed ? `\n${failed} failed` : '\nsw-update ok');
  process.exit(failed ? 1 : 0);
});
