// Upgrading an athlete's recipe library to a newer recipes.json, in a phone-sized Chromium, local mode.
// The athlete synced the file as it was live before PR #1 (fixture: version 2026-12-09.1, no photos), starred one
// recipe and edited another. On the next open of Recipes the new file must reach every recipe they did not edit
// (photos, credits), keep their stars, and leave their own edits exactly as they are. Nothing is added twice or deleted.
// Run: node tests/recipes-sync.cjs
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const waitTrue = async (page, fn, arg, timeout = 15000) => { const t0 = Date.now(); while (!(await page.evaluate(fn, arg))) { if (Date.now() - t0 > timeout) throw new Error('timed out waiting for: ' + String(fn).slice(0, 120)); await page.waitForTimeout(100); } }; // page.waitForFunction does not await an async predicate (a Promise is truthy)

const ROOT = path.join(__dirname, '..');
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

(async () => {
  const server = await serve();
  const base = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let passed = 0;
  const check = (cond, msg) => { if (!cond) throw new Error('FAILED: ' + msg); passed++; console.log('ok -', msg); };

  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = false;" }));
  // Recipe photos are hotlinked from Wikimedia; this test is about the data, so they are not fetched.
  await page.route('https://commons.wikimedia.org/**', (r) => r.fulfill({ status: 204, body: '' }));
  const OLD = fs.readFileSync(path.join(__dirname, 'fixtures', 'recipes.2026-12-09.1.json'), 'utf8');
  const NEW = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'recipes.json'), 'utf8'));
  const OLD_VERSION = JSON.parse(OLD).version;
  let serveOld = true;
  await page.route('**/data/recipes.json', (r) => r.fulfill({ contentType: 'application/json', body: serveOld ? OLD : JSON.stringify(NEW) }));
  const recipes = () => page.evaluate(async () => (await import('/js/data.js')).list('recipes', {}));

  await page.goto(base + '/');
  await page.evaluate(() => localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: 'en' })));
  await page.reload();
  await page.locator('#welcome-form').waitFor();
  await page.fill('#welcome-form [name=display_name]', 'Sync');
  await page.click('#welcome-form button[type=submit]');
  await page.locator('.water-row').waitFor();

  // 1) the library as the athlete has it today
  await page.goto(base + '/#recipes');
  await page.locator('.recipe-row').first().waitFor();
  const before = await recipes();
  check(before.length === 16 && before.every((r) => r.content_version === OLD_VERSION && !r.image), `library synced from ${OLD_VERSION}: 16 recipes, no photos`);

  // 2) the athlete stars one recipe (the star button) and edits another; both get a photo in the new file
  // The 7 reference photos from other sites (unverified, never shown); the breakfast collection's own photos are local files.
  const withPhoto = NEW.recipes.filter((r) => /^https?:/.test(r.image)).map((r) => r.key);
  check(withPhoto.length === 7, 'the new file has reference photos for 7 recipes');
  const [favKey, editKey] = withPhoto;
  const favName = JSON.parse(OLD).recipes.find((r) => r.key === favKey).name;
  await page.locator('.recipe-row', { hasText: favName }).locator('.icon-btn.fav').click();
  await waitTrue(page, async (k) => (await (await import('/js/data.js')).list('recipes', {})).find((r) => r.template_key === k)?.favorite === true, favKey);
  await page.evaluate(async (k) => {
    const data = await import('/js/data.js');
    const r = (await data.list('recipes', {})).find((x) => x.template_key === k);
    await data.save('recipes', { ...r, name: 'My own version', notes: 'less oil', edited: true }); // what the edit form saves
  }, editKey);

  // 3) the new file goes live; the athlete opens Recipes again
  serveOld = false;
  await page.reload();
  await page.locator('.recipe-row').first().waitFor();
  await waitTrue(page, async (v) => (await (await import('/js/data.js')).list('recipes', {})).some((r) => r.content_version === v), NEW.version);
  const after = await recipes();
  const now = (k) => after.find((r) => r.template_key === k);
  const was = (k) => before.find((r) => r.template_key === k);
  const file = (k) => NEW.recipes.find((r) => r.key === k);

  const oldKeys = new Set(JSON.parse(OLD).recipes.map((r) => r.key));
  const expected = new Set([...oldKeys, ...NEW.recipes.map((r) => r.key)]).size;
  check(after.length === expected && new Set(after.map((r) => r.template_key)).size === expected && [...oldKeys].every((k) => after.some((r) => r.template_key === k)),
    `${expected} recipes: the 16 kept, the new ones added once, nothing deleted`);
  check(after.filter((r) => oldKeys.has(r.template_key)).every((r) => r.id === was(r.template_key).id), 'every recipe keeps its id (logged meals and prepared batches still point at it)');
  check(after.filter((r) => !r.edited).every((r) => r.content_version === NEW.version), `every recipe the athlete did not edit is now on ${NEW.version}`);
  check(withPhoto.filter((k) => k !== editKey).every((k) => now(k).image === file(k).image), 'their photos arrived (6 of 7; the 7th is the edited one)');
  check(now(favKey).favorite === true, 'the starred recipe is still starred');
  const ed = now(editKey);
  check(ed.edited === true && ed.name === 'My own version' && ed.notes === 'less oil' && !ed.image && ed.content_version === OLD_VERSION,
    "the athlete's edited recipe is exactly as they left it");
  const st = await page.evaluate(async () => (await import('/js/ctx.js')).ctx.profile.settings.content.recipes);
  check(st === NEW.version, 'the profile remembers the synced version, so the next open does not sync again');

  // 4) on screen (Stage 08): no reference photos are shown — they are unverified, a neutral placeholder stands in —
  // the starred recipe is bookmarked and the edited one keeps the "you edited this" note
  await page.goto(base + `/#recipe?id=${now(favKey).id}`);
  await page.locator('#rc-facts').waitFor();
  check((await page.locator('main img').count()) === 0 && (await page.locator('.rc-ph.hero').count()) === 1, 'the photo from the content file is kept in the data but not shown (unverified)');
  check((await page.locator('#fav.on').count()) === 1, 'the starred recipe shows as bookmarked');
  await page.goto(base + `/#recipe?id=${ed.id}`);
  await page.locator('h1', { hasText: 'My own version' }).first().waitFor();
  check((await page.locator('.actions-card', { hasText: 'You edited this recipe' }).count()) === 1, "the edited recipe keeps the 'you edited this' note");

  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  console.log(`\n${passed} recipe-sync checks passed`);
  await browser.close();
  server.close();
})().catch((e) => { console.error(e); process.exit(1); });
