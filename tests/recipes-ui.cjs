// Stage 08 — Recipes (spec §4): Recipe Library (search, All / Breakfast / Lunch & Dinner / Snacks, bookmarks, two-column
// cards with neutral placeholders, name + prep time + kcal + protein per serving only, no "New recipe"), recipe detail
// (back, bookmark, placeholder hero, servings +/-, green Nutrition Facts total vs per serving, ingredient checklist,
// numbered steps), Add to My Meals asks amount / meal / date before anything is logged, Add to Shopping List merges,
// Customize / Done / Reset to Original Recipe with nutrition recalculated from verified ingredient records only,
// Save My Version as a separate recipe (the original never changes), and the coach-only editor.
// Local mode (IndexedDB), clock Thursday 10 Dec 2026 07:00 Israel. TEST recipes exist only inside this test.
// BASE=https://… and SHARE=<full share link> run the same checks against a deployed preview, still in local mode.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const waitTrue = async (page, fn, arg, timeout = 15000) => { const t0 = Date.now(); while (!(await page.evaluate(fn, arg))) { if (Date.now() - t0 > timeout) throw new Error('timed out waiting for: ' + String(fn).slice(0, 120)); await page.waitForTimeout(100); } }; // page.waitForFunction does not await an async predicate (a Promise is truthy)

const ROOT = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || path.join(__dirname, 'shots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? 'ok' : 'FAIL'} - ${msg}`); if (!ok) failed++; };
const plain = (s) => String(s).replace(/[⁦-⁩⁠‎‏]/g, '').replace(/\s+/g, ' ').trim();

const FILE = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/recipes.json'), 'utf8'));
const INGS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/ingredients.json'), 'utf8'));
const chicken = INGS.ingredients.find((i) => i.key === 'chicken-breast').per_100g.raw;
const TEST = {
  key: 'test-chicken-rice', category: 'lunch', name: 'TEST chicken & rice', name_he: 'בדיקה עוף ואורז', status: 'approved',
  description: 'Test only', description_he: 'לבדיקה בלבד', nutrition_status: 'verified', servings: 4, prep_min: 15, cook_min: 30, meal_prep: true,
  ingredients: [
    { ingredient: 'chicken-breast', name: 'Chicken breast', name_he: 'חזה עוף', amount: 880, unit: 'g', state: 'raw', carb_portion: false },
    { ingredient: 'rice', name: 'Rice', name_he: 'אורז', amount: 440, unit: 'g', state: 'dry', carb_portion: true },
    { ingredient: '', name: 'Spice mix', name_he: 'תבלינים', amount: 2, unit: 'tbsp', state: 'as_sold', carb_portion: false }],
  steps: ['Cook the rice.', 'Grill the chicken.'], steps_he: ['לבשל את האורז.', 'לצלות את העוף.'],
  per_serving: { calories: 600, protein: 55, carbs: 85, fat: 8, fiber: 2 },
};
const SNACK = { key: 'test-snack', category: 'snack', name: 'TEST snack', name_he: 'בדיקה נשנוש', status: 'provisional', nutrition_status: 'pending', servings: 1, ingredients: [], steps: [], per_serving: {} };
const FUEL = { key: 'test-fuel', category: 'performance_fuel', name: 'TEST fuel', name_he: 'בדיקה תדלוק', status: 'provisional', nutrition_status: 'pending', servings: 1, ingredients: [], steps: [], per_serving: {} };
const fixture = { ...FILE, recipes: [...FILE.recipes, TEST, SNACK, FUEL] };
const TOTAL = fixture.recipes.length;

async function setup(browser, base, lang, { viewport = { width: 390, height: 844 } } = {}) {
  const page = await browser.newPage({ viewport, timezoneId: 'Asia/Jerusalem', serviceWorkers: 'block' });
  const errors = [], liveCalls = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => /supabase\.co/.test(r.url()) && liveCalls.push(r.method() + ' ' + r.url()));
  page.on('dialog', (d) => d.accept());
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = true;" }));
  await page.route('**/data/recipes.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(fixture) }));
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
  return { page, errors, liveCalls };
}

const helpers = (page) => ({
  text: async (sel) => plain(await page.locator(sel).first().innerText()),
  rows: (table) => page.evaluate(async (tb) => (await import('/js/data.js')).list(tb, {}), table),
  go: async (hash, wait) => {
    await page.evaluate((h) => (location.hash = h), hash);
    await page.locator(wait).first().waitFor();
    await page.waitForTimeout(150);
  },
  noOverflow: () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  cards: () => page.locator('.rc-card').count(),
  testId: () => page.evaluate(async () => (await (await import('/js/data.js')).list('recipes', {})).find((r) => r.template_key === 'test-chicken-rice').id),
});

async function athlete(browser, base, lang) {
  const tag = `[${lang}]`;
  const he = lang === 'he';
  const { page, errors, liveCalls } = await setup(browser, base, lang);
  const H = helpers(page);

  // ---- library
  await H.go('#recipes', '.rc-card');
  const title = await H.text('h1');
  check(title === 'Recipe Library', `${tag} title "Recipe Library"`);
  const ph = await page.locator('#r-search').getAttribute('placeholder');
  check(ph === (he ? 'מצא את הארוחה הבאה שלך...' : 'Find your next meal...'), `${tag} search placeholder "${ph}"`);
  const chips = await page.locator('.rc-filters .chip').allInnerTexts();
  check(JSON.stringify(chips.map(plain)) === JSON.stringify(he ? ['הכול', 'ארוחת בוקר', 'צהריים וערב', 'נשנושים'] : ['All', 'Breakfast', 'Lunch & Dinner', 'Snacks']),
    `${tag} filters exactly All / Breakfast / Lunch & Dinner / Snacks (${chips.join(' | ')})`);
  check((await page.locator('a[href="#recipe-edit?id=new"]').count()) === 0, `${tag} no "New recipe" button (no recipes from scratch in the pilot)`);
  check((await H.cards()) === TOTAL, `${tag} every recipe in the library (${TOTAL})`);
  // Only the supplied local photos (breakfast collection, 2026-12-12) are shown; reference photos from other sites never are.
  const imgSrcs = await page.locator('.rc-grid img').evaluateAll((els) => els.map((e) => e.getAttribute('src')));
  check(imgSrcs.every((x) => /^\/data\/images\/recipes\/[a-z-]+\.webp$/.test(x)) && (await page.locator('.rc-card .rc-ph.thumb').count()) === TOTAL - imgSrcs.length,
    `${tag} cards: supplied local photos or the neutral placeholder — no unverified or external images (${imgSrcs.length} photos)`);
  const cols = await page.evaluate(() => getComputedStyle(document.querySelector('.rc-grid')).gridTemplateColumns.split(' ').length);
  check(cols === 2, `${tag} two-column cards on a phone (${cols})`);
  const testCard = plain(await page.locator('.rc-card', { hasText: he ? 'בדיקה עוף' : 'TEST chicken' }).innerText());
  check(/15/.test(testCard) && /600/.test(testCard) && /55/.test(testCard), `${tag} card: prep time 15, 600 kcal, 55 g protein per serving ("${testCard}")`);
  check(!/85|Lunch|צהריים ·/.test(testCard), `${tag} card shows nothing else (no carbs, no category)`);
  const pendCard = plain(await page.locator('.rc-card').filter({ hasText: he ? 'המבורגר ביתי' : 'Homemade Burger' }).innerText());
  check(/(Values pending|ערכים ממתינים)/.test(pendCard) && !/\b0 (kcal|קק״ל)/.test(pendCard), `${tag} recipe without verified values says pending, never 0`);

  // filters
  const count = async (f) => { await page.click(`.rc-filters .chip[data-f=${f}]`); await page.waitForTimeout(250); return H.cards(); };
  const byCat = (cats) => fixture.recipes.filter((r) => cats.includes(r.category)).length;
  check((await count('breakfast')) === byCat(['breakfast']), `${tag} Breakfast filter (${byCat(['breakfast'])})`);
  check((await count('main')) === byCat(['lunch', 'dinner']), `${tag} Lunch & Dinner filter (${byCat(['lunch', 'dinner'])})`);
  check((await count('snacks')) === 2, `${tag} Snacks filter shows snacks and performance fuel (2)`);
  check((await count('all')) === TOTAL, `${tag} All again`);

  // search
  await page.fill('#r-search', he ? 'בדיקה עוף' : 'chicken');
  await page.locator('#r-search').press('Enter');
  await page.waitForTimeout(300);
  const found = await page.locator('.rc-card .rc-name').allInnerTexts();
  check(found.length >= 1 && found.length < TOTAL && found.some((n) => /TEST chicken|בדיקה עוף/.test(n)), `${tag} search finds the recipe (${found.length})`);
  await H.go('#recipes', '.rc-card');

  // bookmark from the card: saved, survives a reload, shown first
  await page.locator('.rc-card', { hasText: he ? 'בדיקה עוף' : 'TEST chicken' }).locator('.bm').click();
  await page.locator('.rc-card .bm.on').first().waitFor();
  await page.reload();
  await page.locator('.rc-card').first().waitFor();
  check(/TEST chicken|בדיקה עוף/.test(await H.text('.rc-card .rc-name')) && (await page.locator('.rc-card').first().locator('.bm.on').count()) === 1,
    `${tag} bookmark kept after reload and listed first`);
  check(await H.noOverflow(), `${tag} library fits the phone width`);
  await page.screenshot({ path: path.join(SHOTS, `rc-01-library-${lang}.png`), fullPage: true });

  // ---- detail
  const id = await H.testId();
  await H.go(`#recipe?id=${id}`, '#rc-facts');
  check((await page.locator('.rc-back').count()) === 1 && (await page.locator('#fav.bm.on').count()) === 1, `${tag} back and bookmark (already bookmarked)`);
  check((await page.locator('.rc-ph.hero').count()) === 1 && (await page.locator('main img').count()) === 0, `${tag} placeholder hero, no photo`);
  check(/15/.test(await H.text('.rc-sub')), `${tag} prep time shown`);
  check((await page.locator('.rc-sub', { hasText: he ? 'רמת קושי' : 'Difficulty' }).count()) === 0, `${tag} no difficulty shown — the recipe has none`);
  check((await H.text('.rc-desc')) === 'לבדיקה בלבד', `${tag} Hebrew description`);
  check((await H.text('#sv-n')) === '4', `${tag} starts at the recipe's 4 servings`);
  let facts = await H.text('#rc-facts');
  check(/2400/.test(facts) && /220/.test(facts) && /340/.test(facts) && /32/.test(facts), `${tag} Nutrition Facts total for 4: 2400 kcal, 220 P, 340 C, 32 F`);
  check(/600/.test(facts) && (he ? /למנה/.test(facts) : /per serving/i.test(facts)), `${tag} per serving shown separately (600)`);
  check(/(Total for 4 servings|סה״כ ל-4 מנות)/.test(facts), `${tag} says what the total is for`);
  await page.click('#sv-plus');
  await page.waitForTimeout(150);
  facts = await H.text('#rc-facts');
  check(/3000/.test(facts) && /1100/.test(await H.text('.rc-ings')) && /550/.test(await H.text('.rc-ings')), `${tag} 5 servings: 3000 kcal, chicken 1100 g, rice 550 g`);
  const steps = await page.locator('ol.steps li').allInnerTexts();
  check(steps.length === 2 && (he ? steps[0] === 'לבשל את האורז.' : steps[0] === 'Cook the rice.'), `${tag} numbered steps in the interface language`);
  // checklist
  await page.locator('.rc-ings li').first().locator('.rc-tick').check();
  check(await page.evaluate(() => getComputedStyle(document.querySelector('.rc-ings li .grow')).textDecorationLine.includes('line-through')), `${tag} ingredient ticked off`);

  // ---- Add to My Meals: nothing logged until amount, meal and date are confirmed
  const before = (await H.rows('meal_logs')).length;
  await page.click('#rc-add-meals');
  await page.locator('#rc-log-form').waitFor();
  check((await H.rows('meal_logs')).length === before, `${tag} opening Add to My Meals logs nothing`);
  await page.fill('#rl-amount', '1.5');
  await page.selectOption('#rl-meal', 'dinner');
  await page.fill('#rl-date', '2026-12-09');
  check(/900/.test(await H.text('#rl-sum')), `${tag} shows what 1.5 servings is (900 kcal)`);
  await page.click('#rl-confirm');
  await waitTrue(page, async (n) => (await (await import('/js/data.js')).list('meal_logs', {})).length > n, before);
  const log = (await H.rows('meal_logs')).find((m) => m.source === 'recipe');
  check(log && log.date === '2026-12-09' && log.slot === 'dinner' && log.servings === 1.5 && log.calories === 900 && log.protein === 82.5,
    `${tag} logged 1.5 servings to dinner on 9 Dec: 900 kcal, 82.5 g protein`);
  check((await page.locator('#rc-log-form').count()) === 0, `${tag} form closes after adding`);

  // ---- Add to Shopping List merges with what is there
  await page.click('#to-shop');
  await page.waitForTimeout(300);
  await page.click('#to-shop');
  await page.waitForTimeout(300);
  const shop = await H.rows('shopping_list_items');
  const ck = shop.filter((s) => s.ingredient_key === 'chicken-breast');
  check(ck.length === 1 && ck[0].amount === 2200, `${tag} added twice → one chicken line, 1100 + 1100 = 2200 g`);

  // ---- Customize
  await page.click('#rc-customize');
  await page.locator('.rc-ings .rc-inc').first().waitFor();
  check((await H.text('#rc-customize')) === (he ? 'סיום' : 'Done'), `${tag} Customize turns into Done`);
  check((await page.locator('#rc-save-version').count()) === 0 && (await page.locator('#rc-reset[disabled]').count()) === 1, `${tag} nothing changed yet: no Save My Version, Reset disabled`);
  await page.locator('.rc-ings li').first().locator('.rc-inc').click();
  await page.waitForTimeout(150);
  check((await page.locator('.rc-ings li').first().locator('.rc-amt').inputValue()) === '1110', `${tag} chicken +10 g → 1110 g`);
  facts = await H.text('#rc-facts');
  const exp1 = Math.round(3000 + 10 * chicken.calories / 100);
  check(new RegExp(String(exp1)).test(facts), `${tag} nutrition recalculated from the verified chicken record: ${exp1} kcal`);
  check(/(Updated for your changes|מעודכן לפי השינויים שלך)/.test(facts), `${tag} says the values follow the change`);
  await page.locator('.rc-ings li').first().locator('.rc-amt').fill('1300');
  await page.locator('.rc-ings li').first().locator('.rc-amt').press('Tab');
  await page.waitForTimeout(150);
  facts = await H.text('#rc-facts');
  const exp2 = { kcal: Math.round(3000 + 200 * chicken.calories / 100), p: Math.round(275 + 200 * chicken.protein / 100) };
  check(new RegExp(String(exp2.kcal)).test(facts) && new RegExp(String(exp2.p)).test(facts), `${tag} typed 1300 g → ${exp2.kcal} kcal, ${exp2.p} g protein`);
  check(/1100/.test(await H.text('.rc-ings li .rc-was')), `${tag} the original amount stays visible ("was 1100 g")`);
  // an ingredient without a verified record cannot be recalculated → pending, nothing invented
  await page.locator('.rc-ings li').nth(2).locator('.rc-inc').click();
  await page.waitForTimeout(150);
  facts = await H.text('#rc-facts');
  check(!/\d{3,}/.test(facts.replace(/(Total for 5 servings|סה״כ ל-5 מנות)/, '')) && /(can't be calculated|אי אפשר לחשב)/.test(facts), `${tag} changing an ingredient with no verified values → pending, no numbers`);
  await page.locator('.rc-ings li').nth(2).locator('.rc-dec').click();
  await page.waitForTimeout(150);
  // Reset
  await page.click('#rc-reset');
  await page.waitForTimeout(150);
  facts = await H.text('#rc-facts');
  check(/3000/.test(facts) && (await page.locator('.rc-ings li .rc-was').count()) === 0, `${tag} Reset to Original Recipe: back to 3000 kcal, 1100 g`);
  // change again, Done, Save My Version
  await page.locator('.rc-ings li').first().locator('.rc-amt').fill('1300');
  await page.locator('.rc-ings li').first().locator('.rc-amt').press('Tab');
  await page.waitForTimeout(150);
  await page.click('#rc-customize');
  await page.waitForTimeout(150);
  check((await page.locator('.rc-ings .rc-tick').count()) === 3 && /1300/.test(await H.text('.rc-ings')), `${tag} Done keeps the change and shows the checklist again`);
  await page.click('#rc-save-version');
  await waitTrue(page, async () => (await (await import('/js/data.js')).list('recipes', {})).some((r) => r.variant_of));
  const all = await H.rows('recipes');
  const orig = all.find((r) => r.template_key === 'test-chicken-rice');
  const ver = all.find((r) => r.variant_of === orig.id);
  check(orig.ingredients[0].amount === 880 && orig.per_serving.calories === 600 && !orig.edited, `${tag} the original recipe is unchanged (880 g, 600 kcal, not marked edited)`);
  check(ver && ver.template_key === '' && Math.abs(ver.ingredients[0].amount - 1040) < 1e-6 && !('original' in ver.ingredients[0]),
    `${tag} My Version saved separately: 1040 g chicken for 4 servings, no content key (content updates leave it alone)`);
  check(ver && ver.nutrition_status === 'verified' && Math.round(ver.per_serving.calories) === Math.round(600 + 40 * chicken.calories / 100),
    `${tag} My Version per serving = 600 + 40 g chicken from the verified record`);
  await page.locator('.rc-sub .state-chip').waitFor();
  check(/(My version|הגרסה שלי)/.test(await H.text('main')), `${tag} opens the saved version, marked as mine`);
  // visible in My Food
  await H.go('#nutrition', '#daily-fuel');
  await page.click('#log-meal');
  await page.click('#e-meals [data-row=lunch]');
  await page.click('#e-ways [data-way=food]');
  await page.locator('#f-list .pick').first().waitFor();
  check(/\(my version\)|\(הגרסה שלי\)/.test(await H.text('#f-list')), `${tag} My Version listed in My Food`);

  // ---- a recipe still pending: no numbers, no customize, no shopping
  const pend = all.find((r) => r.template_key === 'homemade-burger');
  await H.go(`#recipe?id=${pend.id}`, '#rc-facts');
  facts = await H.text('#rc-facts');
  check(!/\d/.test(facts.replace(/\d+ (servings?|מנות|מנה)/, '').replace(/ל-\d/, '')) && /(pending coach approval|ממתינים לאישור)/.test(facts), `${tag} pending recipe: no numbers, pending note`);
  check((await page.locator('#rc-customize').count()) === 0 && (await page.locator('#to-shop[disabled]').count()) === 1, `${tag} nothing to customize or shop before the ingredients arrive`);
  check(await H.noOverflow(), `${tag} detail fits the phone width`);

  // ---- editor: solo athlete can edit an existing recipe, nobody creates one from scratch
  await H.go(`#recipe?id=${id}`, '#rc-facts');
  check((await page.locator('#rc-edit').count()) === 1, `${tag} an athlete without a coach keeps the editor`);
  await page.evaluate(() => (location.hash = '#recipe-edit?id=new'));
  await page.locator('.rc-card').first().waitFor();
  check(true, `${tag} #recipe-edit?id=new goes back to the library`);

  await H.go(`#recipe?id=${id}`, '#rc-facts');
  await page.screenshot({ path: path.join(SHOTS, `rc-02-detail-${lang}.png`), fullPage: true });
  await page.click('#rc-customize');
  await page.locator('.rc-ings li').first().locator('.rc-inc').click();
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SHOTS, `rc-03-customize-${lang}.png`), fullPage: true });
  await page.click('#rc-add-meals');
  await page.locator('#rc-log-form').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, `rc-04-add-meals-${lang}.png`) });

  // ---- an athlete with a coach: recipe editing is the coach's
  await page.evaluate(async () => { (await import('/js/ctx.js')).ctx.hasCoach = true; });
  await page.evaluate(() => (location.hash = '#recipes'));
  await page.locator('.rc-card').first().waitFor();
  await H.go(`#recipe?id=${id}`, '#rc-facts');
  check((await page.locator('#rc-edit').count()) === 0, `${tag} athlete with a coach: no edit button`);
  await page.evaluate((x) => (location.hash = `#recipe-edit?id=${x}`), id);
  await page.waitForTimeout(400);
  check((await page.locator('#recipe-form').count()) === 0 && (await page.locator('#rc-facts').count()) === 1, `${tag} athlete with a coach: the editor redirects to the recipe`);

  check(!errors.length, `${tag} no page errors` + (errors.length ? ': ' + errors.join(' | ') : ''));
  check(!liveCalls.length, `${tag} nothing reached the live database`);
  await page.close();
}

async function ipad(browser, base) {
  const { page, errors } = await setup(browser, base, 'he', { viewport: { width: 820, height: 1180 } });
  await page.evaluate(() => (location.hash = '#recipes'));
  await page.locator('.rc-card').first().waitFor();
  const cols = await page.evaluate(() => getComputedStyle(document.querySelector('.rc-grid')).gridTemplateColumns.split(' ').length);
  check(cols === 3, `[ipad] three columns on a tablet (${cols})`);
  check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '[ipad] no horizontal overflow');
  await page.screenshot({ path: path.join(SHOTS, 'rc-05-ipad-he.png') });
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
  await ipad(browser, base);
  await browser.close();
  if (!process.env.BASE) server.close();
  console.log(failed ? `\n${failed} FAILED` : '\nrecipes-ui ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
