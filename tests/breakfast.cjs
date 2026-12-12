// Breakfast collection (handoff 2026-12-12, branch talya/breakfast-collection): 4 full + 6 light breakfasts with household
// measures, supplied photos and provisional estimated nutrition. Checks: the library shows 10 breakfasts, no duplicates
// and the supplied photos (Everyday Yogurt's photo held); amounts only in cups / spoons / pieces / slices / tubs /
// squares with natural fractions, never grams; estimated totals equal the sum of the ingredient lines and are labelled
// as estimates; servings and single-ingredient changes recalculate; Save My Version leaves the original alone; the
// shopping list sums compatible household units and leaves water out; logging asks first and marks the meal as an
// estimate; daily targets are untouched; an athlete who synced the previous recipe file keeps ids, favourites and
// personal versions, with no duplicates. Local mode (IndexedDB), clock Sat 12 Dec 2026 08:00 Israel.
// BASE=https://… and SHARE=<full share link> run the same checks against a deployed preview.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const waitTrue = async (page, fn, arg, timeout = 15000) => { const t0 = Date.now(); while (!(await page.evaluate(fn, arg))) { if (Date.now() - t0 > timeout) throw new Error('timed out waiting for: ' + String(fn).slice(0, 120)); await page.waitForTimeout(100); } };

const ROOT = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS && process.env.SHOTS !== '0' ? process.env.SHOTS : path.join(__dirname, 'shots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok' : 'FAIL'} - ${msg}`); if (!ok) failed++; };
const plain = (s) => String(s).replace(/[⁦-⁩⁠‎‏]/g, '').replace(/\s+/g, ' ').trim();

const FILE = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/recipes.json'), 'utf8'));
const BREAKFAST = FILE.recipes.filter((r) => r.tags?.includes('breakfast-collection'));
// The recipe file as it was before this collection (keys israeli-breakfast, oats, breakfast-wrap, yogurt-granola, empty).
const OLD = JSON.parse(require('child_process').execSync('git show 2b499e8:data/recipes.json', { cwd: ROOT, encoding: 'utf8' }));
// No ingredient amount may be shown in grams: a number followed by g / gram / גרם / ג׳.
const GRAMS = /\d\s*(g|gram|grams|גרם|ג׳)(?![a-zא-ת])/i;

async function setup(browser, base, lang, { viewport = { width: 390, height: 844 }, recipesFile = null } = {}) {
  const page = await browser.newPage({ viewport, timezoneId: 'Asia/Jerusalem', serviceWorkers: 'block' });
  const errors = [], liveCalls = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => /supabase\.co/.test(r.url()) && liveCalls.push(r.method() + ' ' + r.url()));
  page.on('dialog', (d) => d.accept());
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = true;" }));
  const file = { current: recipesFile };
  await page.route('**/data/recipes.json', (r) => (file.current ? r.fulfill({ contentType: 'application/json', body: JSON.stringify(file.current) }) : r.continue()));
  await page.clock.install({ time: new Date('2026-12-12T08:00:00+02:00') });
  if (process.env.SHARE) await page.goto(process.env.SHARE);
  await page.goto(base + '/');
  await page.evaluate(() => localStorage.setItem('coach-talya.settings', JSON.stringify({ lang: 'en' })));
  await page.reload();
  await page.locator('#welcome-form').waitFor();
  await page.fill('#welcome-form [name=display_name]', 'Itai Toker');
  await page.selectOption('#welcome-form [name=sex]', 'male');
  await page.fill('#welcome-form [name=height_cm]', '178');
  const start = page.locator('#welcome-form [name=start]');
  if (await start.count()) await start.fill('2026-12-13');
  await page.click('#welcome-form button[type=submit]');
  await page.locator('a.card[href="#progress"]').waitFor();
  if (lang === 'he') await setLang(page, 'he');
  return { page, errors, liveCalls, file };
}
async function setLang(page, lang) {
  await page.evaluate(() => (location.hash = '#profile'));
  await page.locator(`[data-lang=${lang}]`).first().click();
  await page.waitForTimeout(500);
}

const helpers = (page) => ({
  text: async (sel) => plain(await page.locator(sel).first().innerText()),
  rows: (table) => page.evaluate(async (tb) => (await import('/js/data.js')).list(tb, {}), table),
  go: async (hash, wait) => {
    await page.evaluate((h) => (location.hash = h), hash);
    await page.locator(wait).first().waitFor();
    await page.waitForTimeout(200);
  },
  idOf: (key) => page.evaluate(async (k) => (await (await import('/js/data.js')).list('recipes', {})).find((r) => r.template_key === k && !r.variant_of)?.id, key),
  noOverflow: () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ingText: async () => plain(await page.locator('.rc-ings').innerText()),
  facts: async () => plain(await page.locator('#rc-facts').innerText()),
});

const sumLines = (r, f = 1) => {
  const t = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  for (const i of r.ingredients) for (const k in t) t[k] += (i.household.per_100g[k] * i.amount * i.household.grams_per_unit * f) / 100;
  return t;
};

async function athlete(browser, base, lang) {
  const tag = `[${lang}]`;
  const { page, errors, liveCalls } = await setup(browser, base, lang);
  const H = helpers(page);
  const he = lang === 'he';

  // ---- library ----
  await H.go('#recipes?f=breakfast', '.rc-card');
  const names = await page.locator('.rc-card .rc-name').allInnerTexts();
  check(names.length === 10 && new Set(names).size === 10, `${tag} Breakfast shows 10 recipes, no duplicates (${names.length})`);
  const all = (await H.rows('recipes')).filter((r) => r.category === 'breakfast');
  check(all.length === 10 && new Set(all.map((r) => r.template_key)).size === 10, `${tag} 10 breakfast rows in the library, one per key`);
  await waitTrue(page, () => [...document.querySelectorAll('.rc-card img.rc-photo')].every((i) => i.complete && i.naturalWidth > 0));
  const imgs = await page.evaluate(() => [...document.querySelectorAll('.rc-card img.rc-photo')].map((i) => ({ src: i.getAttribute('src'), w: i.naturalWidth, ratio: i.clientWidth / i.clientHeight })));
  await waitTrue(page, () => [...document.querySelectorAll('.rc-card img.rc-photo')].every((i) => i.complete && i.naturalWidth > 0));
  check(imgs.length === 9, `${tag} 9 supplied photos on cards; Everyday Yogurt's photo is held (${imgs.length})`);
  check(imgs.every((i) => /^\/data\/images\/recipes\/[a-z-]+\.webp$/.test(i.src) && Math.abs(i.ratio - 4 / 3) < 0.03), `${tag} card photos are the local WebP files, cropped 4:3 (${imgs.map((i) => i.ratio.toFixed(2)).join(' ')})`);
  const ey = page.locator('.rc-card', { hasText: he ? 'יוגורט ופירות' : 'Everyday Yogurt' });
  check((await ey.locator('.rc-ph').count()) === 1 && (await ey.locator('img').count()) === 0, `${tag} Everyday Yogurt shows the neutral placeholder`);
  const ib = plain(await page.locator('.rc-card', { hasText: he ? 'ארוחת בוקר ישראלית' : 'Israeli Breakfast' }).innerText());
  check(/579/.test(ib) && /40/.test(ib) && !/הערכה|משוער|Estimate|vary/.test(ib), `${tag} card stays minimal: 579 kcal, 40 g protein, no estimate note (${ib})`);
  check((await page.locator('.rc-card .rc-photo-note, .rc-card .est-chip').count()) === 0, `${tag} no estimate or photo note on cards`);
  check(await H.noOverflow(), `${tag} library: no horizontal overflow`);
  await page.evaluate(() => Promise.all([...document.querySelectorAll('img.rc-photo')].map((i) => { i.loading = 'eager'; return i.decode().catch(() => {}); })));
  await page.screenshot({ path: path.join(SHOTS, `bf-01-library-${lang}.png`), fullPage: true });

  // ---- recipe: Israeli Breakfast ----
  const ibId = await H.idOf('israeli-breakfast');
  await H.go(`#recipe?id=${ibId}`, '#rc-facts');
  await waitTrue(page, () => { const i = document.querySelector('img.rc-photo.hero'); return i && i.complete && i.naturalWidth > 0; });
  const hero = await page.evaluate(() => { const i = document.querySelector('img.rc-photo.hero'); return i.clientWidth / i.clientHeight; });
  check(Math.abs(hero - 16 / 9) < 0.03, `${tag} recipe photo cropped 16:9 (${hero.toFixed(2)})`);
  check((he ? /להמחשה/ : /Illustrative/).test(await H.text('.rc-photo-note')), `${tag} photo marked as illustrative`);
  let facts = await H.facts();
  check(/579/.test(facts) && /40/.test(facts) && /42/.test(facts) && /28/.test(facts), `${tag} facts 579 kcal · 40 P · 42 C · 28 F (Tnuva cottage 3 % label) (${facts})`);
  check(plain(await page.locator('#rc-facts h2').innerText()) === (he ? 'ערכים תזונתיים משוערים' : 'Estimated Nutrition'), `${tag} heading: approved "Estimated Nutrition" wording`);
  check(facts.includes(he ? 'הערכים התזונתיים עשויים להשתנות בהתאם למוצרים ולכמויות.' : 'Nutrition values may vary depending on ingredients and quantities.'), `${tag} approved estimate explanation shown`);
  let ing = await H.ingText();
  check(!GRAMS.test(ing), `${tag} no gram amounts in the ingredient list`);
  check(he ? /½ כוס/.test(ing) && /3 יחידות/.test(ing) && /¼ יחידה/.test(ing) && /2 פרוסות/.test(ing) && /½ כפית/.test(ing)
    : /½ cup/.test(ing) && /3 pieces/.test(ing) && /¼ piece/.test(ing) && /2 slices/.test(ing) && /½ tsp/.test(ing), `${tag} household amounts with fractions and plurals (${ing.slice(0, 160)}…)`);
  const steps = await page.locator('.steps li').allInnerTexts();
  check((await page.locator('.rc-ings .state-chip').count()) === 0, `${tag} household lines carry no raw/cooked/as-sold chip`);
  const tips = await page.locator('.rc-tips li').allInnerTexts();
  check(tips.length === 1 && (he ? /קרחון/ : /ice pack/).test(tips[0]) && (await H.text('main')).includes(he ? 'טיפים להכנה' : 'Preparation Tips'), `${tag} Preparation Tips: keep cold / ice pack`);
  check(steps.length === 3 && (he ? /חביתה/.test(steps[0]) : /omelet/.test(steps[0])), `${tag} preparation in the chosen language`);
  check(await H.noOverflow(), `${tag} recipe: no horizontal overflow`);
  await page.screenshot({ path: path.join(SHOTS, `bf-02-recipe-${lang}.png`), fullPage: true });

  // servings 2: every amount doubles, totals double
  await page.click('#sv-plus');
  ing = await H.ingText();
  facts = await H.facts();
  check(he ? /6 יחידות/.test(ing) && /1 כוס/.test(ing) && /½ יחידה/.test(ing) && /4 פרוסות/.test(ing) : /6 pieces/.test(ing) && /1 cup/.test(ing) && /½ piece/.test(ing) && /4 slices/.test(ing), `${tag} 2 servings: 6 eggs, 1 cup cottage, ½ avocado, 4 slices`);
  check(/1158/.test(facts) && /81/.test(facts), `${tag} 2 servings: 1158 kcal, 81 g protein (${facts})`);
  await page.click('#sv-minus');

  // customize one ingredient: +1 egg → +71.5 kcal (50 g × 143 kcal/100 g), then reset
  await page.click('#rc-customize');
  const eggRow = page.locator('.rc-ings li').nth(0);
  await eggRow.locator('.rc-inc').click();
  check(/4/.test(plain(await page.locator('.rc-ings li').nth(0).locator('.rc-hh').innerText())), `${tag} customize: egg + → 4`);
  facts = await H.facts();
  check(/651/.test(facts), `${tag} customize: kcal recalculated to 651 (${facts})`);
  check((he ? /משוערים/ : /Estimated Nutrition/).test(facts), `${tag} customized values still labelled as an estimate`);
  await page.locator('.rc-ings li').nth(3).locator('.rc-dec').click(); // avocado ¼ → 0
  check(/0/.test(plain(await page.locator('.rc-ings li').nth(3).locator('.rc-hh').innerText())), `${tag} customize: avocado − → 0 (never negative)`);
  await page.locator('.rc-ings li').nth(3).locator('.rc-dec').click();
  check(/^0/.test(plain(await page.locator('.rc-ings li').nth(3).locator('.rc-hh').innerText())), `${tag} customize: stays at 0`);
  await page.locator('.rc-ings li').nth(3).locator('.rc-inc').click();
  check(/½/.test(plain(await page.locator('.rc-ings li').nth(3).locator('.rc-hh').innerText())), `${tag} customize: avocado 0 → ½ (half-piece steps)`);
  // ¼ (original) … now ½: +37.5 g avocado vs original ¼ (37.5 g): +60 kcal → 654 + 60 = 714
  check(/711/.test(await H.facts()), `${tag} customize: avocado ½ → 711 kcal`);
  await page.screenshot({ path: path.join(SHOTS, `bf-03-customize-${lang}.png`), fullPage: true });

  // Save My Version: a new recipe; the original row is unchanged
  const before = JSON.stringify((await H.rows('recipes')).find((r) => r.id === ibId));
  await page.click('#rc-save-version');
  await page.waitForFunction(() => /recipe\?id=/.test(location.hash) && document.querySelector('#rc-facts'));
  await page.waitForTimeout(300);
  const rowsNow = await H.rows('recipes');
  const mine = rowsNow.find((r) => r.variant_of === ibId);
  check(!!mine && !mine.template_key && mine.ingredients[0].amount === 4 && mine.ingredients[3].amount === 0.5, `${tag} my version saved with 4 eggs and ½ avocado`);
  check(JSON.stringify(rowsNow.find((r) => r.id === ibId)) === before, `${tag} the original recipe is unchanged`);
  check(/711/.test(await H.facts()), `${tag} my version shows its own estimate (711 kcal)`);

  // ---- shopping list: Crunchy Yogurt Bowl + Banana Smoothie, 1 serving each ----
  await H.go(`#recipe?id=${await H.idOf('yogurt-granola')}`, '#rc-facts');
  check((he ? /או יוגורט טבעי עשיר בחלבון — יש לחשב את הערכים מחדש/ : /or Plain high-protein yogurt — Values must be recalculated/).test(await H.ingText()), `${tag} skyr shows the plain high-protein yogurt alternative`);
  for (const key of ['yogurt-granola', 'banana-smoothie']) {
    await H.go(`#recipe?id=${await H.idOf(key)}`, '#to-shop');
    await page.click('#to-shop');
    await page.waitForTimeout(400);
  }
  const items = await H.rows('shopping_list_items');
  const byKey = (k) => items.filter((i) => i.ingredient_key === k);
  const skyr = byKey('skyr');
  check(skyr.length === 1 && skyr[0].unit === 'cup' && Math.abs(skyr[0].amount - 2.5) < 1e-6, `${tag} shopping: skyr 1½ + 1 cup = 2½ cups in one line`);
  check(byKey('banana').length === 1 && byKey('banana')[0].amount === 2 && byKey('banana')[0].unit === 'piece', `${tag} shopping: bananas 1 + 1 = 2 pieces`);
  check(byKey('cinnamon').length === 1 && Math.abs(byKey('cinnamon')[0].amount - 0.5) < 1e-6, `${tag} shopping: cinnamon ¼ + ¼ = ½ tsp`);
  check(byKey('water').length === 0, `${tag} shopping: water is not on the list`);
  check(items.every((i) => !['g', 'kg'].includes(i.unit)), `${tag} shopping: no gram units`);
  await H.go('#shopping', '.shop-item');
  const shopText = plain(await page.locator('main').innerText());
  check(he ? /2½ כוסות/.test(shopText) && /2 יחידות/.test(shopText) && /½ כפית/.test(shopText) && /⅓ כוס/.test(shopText)
    : /2½ cups/.test(shopText) && /2 pieces/.test(shopText) && /½ tsp/.test(shopText) && /⅓ cup/.test(shopText), `${tag} shopping list shows 2½ cups, 2 pieces, ½ tsp, ⅓ cup granola`);
  check(!GRAMS.test(plain(await page.locator('.shop-item').allInnerTexts().then((a) => a.join(' ')))), `${tag} shopping list: no gram amounts`);
  await page.screenshot({ path: path.join(SHOTS, `bf-04-shopping-${lang}.png`), fullPage: true });

  // ---- log to meals: asks first; marked as an estimate; targets untouched ----
  const targetsBefore = JSON.stringify(await H.rows('nutrition_targets'));
  const mealsBefore = (await H.rows('meal_logs')).length;
  await H.go(`#recipe?id=${ibId}`, '#rc-add-meals');
  check((await H.rows('meal_logs')).length === mealsBefore, `${tag} opening a recipe logs nothing`);
  await page.click('#rc-add-meals');
  check((he ? /משוערים/ : /Estimated Nutrition/).test(await H.text('#rl-sum')), `${tag} log dialog shows the estimate label`);
  await page.click('#rl-confirm');
  await waitTrue(page, async (n) => (await (await import('/js/data.js')).list('meal_logs', {})).length === n + 1, mealsBefore);
  const meal = (await H.rows('meal_logs')).at(-1);
  check(meal.recipe_id === ibId && Math.abs(meal.calories - 579.1) < 0.05 && meal.items?.[0]?.provenance === 'recipe_estimate' && meal.nutrition_pending === false, `${tag} meal logged: 579.1 kcal, marked recipe_estimate`);
  await page.evaluate(() => (location.hash = '#nutrition'));
  await page.locator('.meal-row[data-row=breakfast] .logged-meal').first().waitFor({ state: 'attached' });
  if (!(await page.locator('.meal-row[data-row=breakfast].open').count())) await page.click('.meal-row[data-row=breakfast] .meal-toggle');
  await page.locator('.meal-row[data-row=breakfast].open .logged-meal').first().waitFor();
  check((he ? /הערכה/ : /Estimate/).test(plain(await page.locator('.logged-meal', { hasText: he ? 'ארוחת בוקר ישראלית' : 'Israeli Breakfast' }).innerText())), `${tag} Nutrition Today shows the meal with an Estimate chip`);
  check(JSON.stringify(await H.rows('nutrition_targets')) === targetsBefore, `${tag} daily nutrition targets unchanged`);

  // ---- every breakfast: displayed estimate = sum of its lines; no grams anywhere on the page ----
  for (const r of BREAKFAST) {
    await H.go(`#recipe?id=${await H.idOf(r.key)}`, '#rc-facts');
    const want = Math.round(sumLines(r).calories + 1e-9);
    const ft = await H.facts();
    const shown = Number((ft.match(/(?:Calories|קלוריות)\s*(\d+)/) || [])[1]);
    const ok = shown === Math.round(Math.round(sumLines(r).calories * 10) / 10) && !GRAMS.test(await H.ingText());
    if (!ok) check(false, `${tag} ${r.key}: ${want} kcal from the lines, no grams (${ft})`);
    const wantTips = (he ? r.storage_he : r.storage).split('\n').filter(Boolean);
    const gotTips = (await page.locator('.rc-tips li').allInnerTexts()).map(plain);
    if (JSON.stringify(gotTips) !== JSON.stringify(wantTips)) check(false, `${tag} ${r.key}: tips ${JSON.stringify(gotTips)} ≠ ${JSON.stringify(wantTips)}`);
  }
  check(true, `${tag} all 10 recipes: displayed kcal = sum of ingredient lines, no gram amounts, tips in the chosen language`);
  check(!/spinach|תרד|protein powder|אבקת חלבון/i.test(JSON.stringify(BREAKFAST.map((r) => [r.name, r.name_he, r.ingredients.map((i) => [i.ingredient, i.name, i.name_he])]))), `${tag} no spinach, no protein powder in the collection`);

  check(!liveCalls.length, `${tag} no calls to the live database`);
  check(!errors.length, `${tag} no page errors` + (errors.length ? ': ' + errors.join(' | ') : ''));
  await page.close();
}

/** An athlete who synced the previous recipe file, starred a breakfast and saved a version, then gets this file. */
async function upgrade(browser, base) {
  const tag = '[upgrade]';
  const { page, errors, file } = await setup(browser, base, 'en', { recipesFile: OLD });
  const H = helpers(page);
  await H.go('#recipes?f=breakfast', '.rc-card');
  const old = (await H.rows('recipes')).filter((r) => r.category === 'breakfast');
  check(old.length === 4, `${tag} before: 4 breakfast rows from the previous file`);
  const ids = Object.fromEntries(old.map((r) => [r.template_key, r.id]));
  const yg = old.find((r) => r.template_key === 'yogurt-granola');
  await page.evaluate(async (r) => {
    const data = await import('/js/data.js');
    await data.save('recipes', { ...r, favorite: true });
    await data.save('recipes', { ...r, id: data.newId(), template_key: '', content_version: '', edited: true, variant_of: r.id, name: r.name + ' (my version)', favorite: false });
  }, yg);
  await page.evaluate(async (id) => (await import('/js/data.js')).save('meal_logs', { date: '2026-12-11', slot: 'breakfast', name: 'Yogurt & Granola Bowl', source: 'recipe', items: [], calories: 0, protein: 0, carbs: 0, fat: 0, recipe_id: id, servings: 1, nutrition_pending: true }), yg.id);
  file.current = null; // the real, new file
  await page.evaluate(() => (location.hash = '#today'));
  await page.reload();
  await page.locator('a.card[href="#progress"]').waitFor();
  await H.go('#recipes?f=breakfast', '.rc-card');
  const rows = await H.rows('recipes');
  const bf = rows.filter((r) => r.category === 'breakfast' && !r.variant_of);
  check(bf.length === 10 && new Set(bf.map((r) => r.template_key)).size === 10, `${tag} after: 10 breakfast recipes, no duplicates`);
  check(Object.entries(ids).every(([k, id]) => bf.find((r) => r.template_key === k)?.id === id), `${tag} the 4 existing recipes keep their ids`);
  const yg2 = bf.find((r) => r.template_key === 'yogurt-granola');
  check(yg2.favorite === true && yg2.name === 'Crunchy Yogurt Bowl' && yg2.ingredients.length === 6, `${tag} favourite kept; content updated to Crunchy Yogurt Bowl`);
  const ver = rows.find((r) => r.variant_of === yg.id);
  check(!!ver && ver.name === 'Yogurt & Granola Bowl (my version)' && ver.ingredients.length === 0, `${tag} personal version left as it was`);
  const meal = (await H.rows('meal_logs')).find((m) => m.recipe_id === yg.id);
  check(!!meal && meal.date === '2026-12-11', `${tag} an earlier meal still points at the same recipe id`);
  check(!errors.length, `${tag} no page errors` + (errors.length ? ': ' + errors.join(' | ') : ''));
  await page.close();
}

async function ipad(browser, base) {
  const { page, errors } = await setup(browser, base, 'he', { viewport: { width: 820, height: 1180 } });
  const H = helpers(page);
  await H.go('#recipes?f=breakfast', '.rc-card');
  await waitTrue(page, () => [...document.querySelectorAll('.rc-card img.rc-photo')].every((i) => i.complete && i.naturalWidth > 0));
  check(await H.noOverflow(), '[ipad] library: no horizontal overflow');
  await page.screenshot({ path: path.join(SHOTS, 'bf-05-ipad-library-he.png') });
  await H.go(`#recipe?id=${await H.idOf('oats')}`, '#rc-facts');
  await waitTrue(page, () => { const i = document.querySelector('img.rc-photo.hero'); return i && i.complete && i.naturalWidth > 0; });
  check(await H.noOverflow(), '[ipad] recipe: no horizontal overflow');
  await page.screenshot({ path: path.join(SHOTS, 'bf-06-ipad-recipe-he.png'), fullPage: true });
  check(!errors.length, '[ipad] no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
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
  for (const lang of ['en', 'he']) await athlete(browser, base, lang);
  await upgrade(browser, base);
  await ipad(browser, base);
  await browser.close();
  if (!process.env.BASE) server.close();
  console.log(failed ? `\n${failed} FAILED` : '\nbreakfast ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
