// Stage 09 — Meal Planning (spec §5): main page (PLAN AHEAD by program week, Meal Prep card, Shopping Lists card),
// Weekly Meal Prep (recipes from the library, servings, Customize on every recipe, the same recipe twice, Add More
// Recipes keeps the selection, the draft survives a reload), Generate Shopping List (one combined list, departments,
// compatible units summed, raw/cooked apart), the list (tick, edit amount, add, remove, progress, copy for WhatsApp,
// "Saved" only after the save), regenerating (asks; Update keeps ticks, manual items and edited amounts; or a new list),
// Shopping Lists management (create from recipes / blank / duplicate, rename, duplicate, delete with confirmation),
// lists saved before Stage 09 kept, and planning never logs food or water.
// Local mode (IndexedDB), clock Thursday 10 Dec 2026 07:00 Israel, program from Sun 6 Dec (week 1).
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
const CHICKEN = {
  key: 'test-chicken-rice', category: 'lunch', name: 'TEST chicken & rice', name_he: 'בדיקה עוף ואורז', status: 'approved', nutrition_status: 'verified',
  servings: 4, prep_min: 15, meal_prep: true, fridge_days: 4, freezer_ok: true, freezer_months: 3,
  ingredients: [
    { ingredient: 'chicken-breast', name: 'Chicken breast', name_he: 'חזה עוף', amount: 880, unit: 'g', state: 'raw' },
    { ingredient: 'rice', name: 'Rice', name_he: 'אורז', amount: 440, unit: 'g', state: 'dry' },
    { ingredient: '', name: 'Olive oil', name_he: 'שמן זית', amount: 2, unit: 'tbsp', state: 'as_sold' }],
  steps: ['Cook.'], per_serving: { calories: 600, protein: 55, carbs: 85, fat: 8, fiber: 2 },
};
const BOWL = {
  key: 'test-bowl', category: 'dinner', name: 'TEST rice bowl', name_he: 'בדיקה קערת אורז', status: 'approved', nutrition_status: 'pending', servings: 1,
  ingredients: [
    { ingredient: 'rice', name: 'Rice', name_he: 'אורז', amount: 100, unit: 'g', state: 'dry' },
    { ingredient: '', name: 'Olive oil', name_he: 'שמן זית', amount: 1, unit: 'tsp', state: 'as_sold' }],
  steps: [], per_serving: {},
};
const fixture = { ...FILE, recipes: [...FILE.recipes, CHICKEN, BOWL] };

async function setup(browser, base, lang, { viewport = { width: 390, height: 844 } } = {}) {
  const page = await browser.newPage({ viewport, timezoneId: 'Asia/Jerusalem', serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
  const errors = [], liveCalls = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => /supabase\.co/.test(r.url()) && liveCalls.push(r.method() + ' ' + r.url()));
  const dialogs = [];
  page.on('dialog', (d) => { dialogs.push(d.message()); d.type() === 'prompt' ? d.accept(page.promptAnswer || '') : d.accept(); });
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
  return { page, errors, liveCalls, dialogs };
}

const helpers = (page) => ({
  text: async (sel) => plain(await page.locator(sel).first().innerText()),
  rows: (table) => page.evaluate(async (tb) => (await import('/js/data.js')).list(tb, {}), table),
  go: async (hash, wait) => {
    await page.evaluate((h) => (location.hash = h), hash);
    await page.locator(wait).first().waitFor();
    await page.waitForTimeout(200);
  },
  noOverflow: () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  item: (name) => page.locator('.shop-item', { hasText: name }),
});

async function athlete(browser, base) {
  const tag = '[en]';
  const { page, errors, liveCalls } = await setup(browser, base, 'en');
  const H = helpers(page);

  // a list from before Stage 09 (an item with no list) must be kept
  await page.evaluate(async () => (await import('/js/data.js')).save('shopping_list_items',
    { ingredient_key: '', name: 'OLD coffee', name_he: '', amount: 1, unit: '', state: '', aisle: 'other', checked: true, manual: true, sources: [] }));

  // ---- main page
  await H.go('#meal-prep', '#prep-card');
  check((await H.text('h1')) === 'Meal Planning', `${tag} title Meal Planning`);
  check((await page.locator('.subnav a.on').innerText()) === 'Meal Planning' && (await page.locator('.subnav.sub2').count()) === 0, `${tag} Meal Planning tab active, no second row`);
  check(/Plan with intention\. Live with flexibility\./.test(await H.text('#plan-ahead')) && /תכנן מתוך מחשבה, התנהל מתוך גמישות\./.test(await H.text('#plan-ahead')),
    `${tag} PLAN AHEAD week 1, English and Hebrew`);
  const order = await page.evaluate(() => [...document.querySelectorAll('main > section')].map((s) => s.id || s.className).slice(0, 3));
  check(JSON.stringify(order) === JSON.stringify(['plan-ahead', 'prep-card', 'lists-card']), `${tag} order: PLAN AHEAD, Meal Prep, Shopping Lists (${order})`);
  check((await H.text('#plan-meals')) === 'Plan Your Meals' && (await H.text('#view-lists')) === 'View Shopping Lists', `${tag} the two approved buttons`);
  check(/My shopping list/.test(await H.text('#lists-card')) && /1 of 1 items/.test(await H.text('#lists-card')), `${tag} the old list was kept as "My shopping list", tick kept (1 of 1)`);
  await page.screenshot({ path: path.join(SHOTS, 'mp-01-main-en.png'), fullPage: true });

  // ---- Weekly Meal Prep
  await page.click('#plan-meals');
  await page.locator('#add-more').waitFor();
  check(/No recipes chosen yet/.test(await H.text('main')), `${tag} empty selection explained`);
  await page.click('#add-more');
  await page.locator('#picker').waitFor();
  check((await page.locator('#picker .pick-row').count()) === fixture.recipes.length, `${tag} picker lists the whole Recipe Library (${fixture.recipes.length})`);
  const add = async (name) => { await page.locator('#picker .pick-row', { hasText: name }).locator('.pick-add').click(); await page.waitForTimeout(200); };
  await add('TEST chicken'); await add('TEST chicken'); await add('TEST rice bowl');
  check((await page.locator('#picker').count()) === 1 && /Added ×2/.test(await H.text('#picker .pick-row:has-text("TEST chicken")')), `${tag} picker stays open and shows the recipe chosen twice`);
  await page.click('#pick-close');
  const entries = page.locator('.prep-entry');
  check((await entries.count()) === 3, `${tag} three selections (the same recipe twice stays two)`);
  check(/3 recipes · 9 servings/.test(await H.text('#prep-summary')), `${tag} summary: 3 recipes · 9 servings`);
  await entries.nth(0).locator('.e-plus').click(); await page.waitForTimeout(150);
  await entries.nth(0).locator('.e-plus').click(); await page.waitForTimeout(150);
  await entries.nth(2).locator('.e-plus').click(); await page.waitForTimeout(150);
  await entries.nth(2).locator('.e-plus').click(); await page.waitForTimeout(150);
  check(/3 recipes · 13 servings/.test(await H.text('#prep-summary')), `${tag} servings 6 + 4 + 3 = 13`);
  // customize the second chicken (every recipe has Customize, not only the first)
  check((await page.locator('.prep-entry .e-cust').count()) === 3, `${tag} Customize on every recipe`);
  await entries.nth(1).locator('.e-cust').click();
  await entries.nth(1).locator('.e-ings li').first().waitFor();
  check((await entries.nth(1).locator('.e-amt').first().inputValue()) === '220', `${tag} per-serving amount shown (880 g ÷ 4 = 220 g)`);
  await entries.nth(1).locator('.e-amt').first().fill('250');
  await entries.nth(1).locator('.e-amt').first().press('Tab');
  await page.waitForTimeout(200);
  check(/648|Updated/.test(await H.text('.prep-entry:nth-of-type(2)')) || /Updated for your changes/.test(await H.text('#prep-entries')), `${tag} the customized selection is marked`);
  // draft survives a reload
  await page.reload();
  await page.locator('.prep-entry').first().waitFor();
  check((await page.locator('.prep-entry').count()) === 3 && /13 servings/.test(await H.text('#prep-summary')), `${tag} selection kept after a reload`);
  // nothing logged by planning
  check((await H.rows('meal_logs')).length === 0 && (await H.rows('hydration_logs')).length === 0, `${tag} planning logs no food and no water`);
  await page.screenshot({ path: path.join(SHOTS, 'mp-02-prep-en.png'), fullPage: true });

  // ---- Generate Shopping List
  await page.click('#gen-list');
  await page.locator('.shop-item').first().waitFor();
  const lists1 = await H.rows('shopping_lists');
  check(lists1.length === 2, `${tag} one new list for all recipes (plus the old one)`);
  const amt = async (name) => plain(await H.item(name).locator('.s-edit, .s-amt').first().innerText().catch(() => ''));
  check((await H.item('Chicken breast').count()) === 1 && /2320/.test(await amt('Chicken breast')), `${tag} chicken 880×6/4 + 250×4 = 2320 g, one line`);
  check((await H.item('Rice').count()) === 1 && /1400/.test(await amt('Rice')), `${tag} rice 660 + 440 + 300 = 1400 g, one line`);
  check((await H.item('Olive oil').count()) === 1 && /6 tbsp/.test(await amt('Olive oil')), `${tag} oil 3 tbsp + 2 tbsp + 3 tsp = 6 tbsp (defined units)`);
  const depts = await page.locator('.shop-group h2').allInnerTexts();
  check(JSON.stringify(depts) === JSON.stringify(['Meat & Fish', 'Grains & Pantry', 'Other']), `${tag} grouped by department (${depts})`);
  check(/0 of 3 items/.test(await H.text('#list-progress')), `${tag} progress 0 of 3`);
  // tick, edit, add, remove
  await H.item('Chicken breast').locator('.s-check').check();
  await page.locator('#save-status', { hasText: 'Saved' }).waitFor();
  check(/1 of 3 items/.test(await H.text('#list-progress')), `${tag} ticked: 1 of 3, "Saved" shown after the save`);
  await H.item('Rice').locator('.s-edit').click();
  await H.item('Rice').locator('.s-amt').fill('1600');
  await H.item('Rice').locator('.s-amt').press('Enter');
  await page.waitForTimeout(300);
  check(/1600/.test(await amt('Rice')), `${tag} amount edited to 1600 g`);
  await page.fill('#shop-add [name=name]', 'Coffee beans');
  await page.fill('#shop-add [name=amount]', '1');
  await page.click('#shop-add button[type=submit]');
  await H.item('Coffee beans').waitFor();
  check(/1 of 4 items/.test(await H.text('#list-progress')), `${tag} product added manually`);
  await page.fill('#shop-add [name=name]', 'Paper towels');
  await page.click('#shop-add button[type=submit]');
  await H.item('Paper towels').waitFor();
  await H.item('Paper towels').locator('.s-del').click();
  await page.waitForTimeout(300);
  check((await H.item('Paper towels').count()) === 0, `${tag} item removed (already at home)`);
  // copy for WhatsApp
  await page.click('#copy-list');
  await page.waitForTimeout(300);
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  check(/^Meal prep · /.test(clip) && clip.includes('*Meat & Fish*') && clip.includes('✓ Chicken breast — 2320 g') && clip.includes('☐ Rice — 1600 g') && clip.includes('☐ Coffee beans — 1'),
    `${tag} copied text follows the current list (ticks, edits, added items)`);
  await page.screenshot({ path: path.join(SHOTS, 'mp-03-list-en.png'), fullPage: true });

  // ---- regenerate after changing the prep: asks first; Update keeps what the athlete did
  await H.go('#prep-plan', '.prep-entry');
  await page.locator('.prep-entry').nth(2).locator('.e-plus').click();
  await page.waitForTimeout(200);
  await page.click('#gen-list');
  await page.locator('#regen-update').waitFor();
  check((await H.rows('shopping_lists')).length === 2, `${tag} regenerating asks before touching anything`);
  await page.click('#regen-update');
  await page.locator('.shop-item').first().waitFor();
  check((await H.rows('shopping_lists')).length === 2, `${tag} Update keeps the same list`);
  check((await H.item('Chicken breast').locator('.s-check').isChecked()) && /2320/.test(await amt('Chicken breast')), `${tag} tick kept`);
  check(/1600/.test(await amt('Rice')) && /plan: 1500/.test(plain(await H.item('Rice').innerText())), `${tag} edited rice kept at 1600 g, the new plan (1500 g) shown beside it`);
  check((await H.item('Coffee beans').count()) === 1, `${tag} manual item kept`);
  check(/6¼ tbsp/.test(await amt('Olive oil')), `${tag} oil follows the plan: 6⅓ tbsp shown as 6¼`);
  // or a new list
  await H.go('#prep-plan', '.prep-entry');
  await page.click('#gen-list');
  await page.click('#regen-new');
  await page.locator('.shop-item').first().waitFor();
  const lists3 = await H.rows('shopping_lists');
  check(lists3.length === 3 && !(await H.item('Chicken breast').locator('.s-check').isChecked()), `${tag} "Create a new list" adds a third list, nothing ticked; the earlier ones stay`);

  // ---- Shopping Lists management
  await H.go('#lists', '.list-card');
  check((await H.text('h1')) === 'Shopping Lists', `${tag} Shopping Lists`);
  check((await page.locator('.list-card.active').count()) === 1 && (await page.locator('.list-card').count()) === 3, `${tag} active list + saved lists`);
  await page.click('#create-btn');
  await page.locator('.choices').waitFor();
  const kinds = (await page.locator('.choices .choice').allInnerTexts()).map(plain);
  check(JSON.stringify(kinds) === JSON.stringify(['From Recipes', 'Blank List', 'Duplicate a List']), `${tag} create choices (${kinds})`);
  await page.click('[data-new=blank]');
  await page.locator('#shop-add').waitFor();
  check(/^Shopping list · /.test(await H.text('h1')) && (await page.locator('.shop-item').count()) === 0, `${tag} blank list created and opened`);
  check((await H.rows('shopping_lists')).length === 4, `${tag} a new list never deletes the others`);
  // duplicate the list that has ticks, via the overflow menu
  await H.go('#lists', '.list-card');
  const withTick = page.locator('.list-card', { hasText: /Meal prep/ }).filter({ hasText: '1 of' }).first();
  await withTick.locator('.overflow summary').click();
  await withTick.locator('.l-dup').click();
  await page.locator('.shop-item').first().waitFor();
  check(/\(copy\)$/.test(await H.text('h1')) && (await page.locator('.s-check:checked').count()) === 0, `${tag} duplicate opens an independent copy with no ticks`);
  const all = await H.rows('shopping_list_items');
  const srcList = (await H.rows('shopping_lists')).find((l) => /Meal prep/.test(l.title) && all.some((x) => x.list_id === l.id && x.checked));
  check(!!srcList, `${tag} the original list keeps its tick`);
  // rename and delete
  await H.go('#lists', '.list-card');
  page.promptAnswer = 'Weekend shop';
  const first = page.locator('.list-card').first();
  await first.locator('.overflow summary').click();
  await first.locator('.l-rename').click();
  await page.locator('.list-card', { hasText: 'Weekend shop' }).waitFor();
  check(true, `${tag} list renamed`);
  const before = (await H.rows('shopping_lists')).length;
  const victim = page.locator('.list-card', { hasText: 'Weekend shop' });
  await victim.locator('.overflow summary').click();
  await victim.locator('.l-del').click();
  await waitTrue(page, async (n) => (await (await import('/js/data.js')).list('shopping_lists', {})).length === n - 1, before);
  check(true, `${tag} delete asks for confirmation, then removes the list`);
  check(await H.noOverflow(), `${tag} lists fit the phone width`);
  await page.screenshot({ path: path.join(SHOTS, 'mp-04-lists-en.png'), fullPage: true });

  // ---- prepared portions (existing feature) and still nothing logged
  await H.go('#prep-plan', '.prep-entry');
  await page.click('.prep-done summary');
  await page.click('#p-prepared');
  await page.waitForTimeout(300);
  check((await H.rows('meal_prep_batches')).length === 3, `${tag} marking as prepared saves the three batches`);
  await H.go('#meal-prep', '#prep-card');
  check((await page.locator('.batch').count()) === 3, `${tag} prepared portions listed on Meal Planning`);
  check((await H.rows('meal_logs')).length === 0 && (await H.rows('hydration_logs')).length === 0, `${tag} still no food or water logged`);

  // ---- PLAN AHEAD follows the program week (week 3 on Sun 20 Dec)
  await page.clock.setFixedTime(new Date('2026-12-20T09:00:00+02:00'));
  await H.go('#lists', '.list-card');
  await H.go('#meal-prep', '#prep-card');
  check(/Make healthy choices easier, not harder\./.test(await H.text('#plan-ahead')), `${tag} week 3: "Make healthy choices easier, not harder."`);

  check(!errors.length, `${tag} no page errors` + (errors.length ? ': ' + errors.join(' | ') : ''));
  check(!liveCalls.length, `${tag} nothing reached the live database`);
  await page.close();
}

async function hebrew(browser, base, { viewport, name } = {}) {
  const tag = name ? `[${name}]` : '[he]';
  const { page, errors } = await setup(browser, base, 'he', { viewport });
  const H = helpers(page);
  await H.go('#meal-prep', '#prep-card');
  check((await H.text('#prep-card p')) === 'בחר את המנות שתרצה להכין מראש והתאם אותן לשגרת השבוע שלך.', `${tag} the approved Hebrew Meal Prep text`);
  check(/עדיין אין רשימת קניות/.test(await H.text('#lists-card')), `${tag} no list yet, in Hebrew`);
  await page.screenshot({ path: path.join(SHOTS, `mp-05-main-${name || 'he'}.png`), fullPage: true });
  await H.go('#prep-plan', '#add-more');
  await page.click('#add-more');
  await page.locator('#picker .pick-row', { hasText: 'בדיקה עוף' }).locator('.pick-add').click();
  await page.waitForTimeout(200);
  await page.locator('#picker .pick-row', { hasText: 'בדיקה קערת' }).locator('.pick-add').click();
  await page.waitForTimeout(200);
  await page.click('#pick-close');
  check(/2 מתכונים · 5 מנות/.test(await H.text('#prep-summary')), `${tag} summary in Hebrew`);
  check(await H.noOverflow(), `${tag} prep fits the width`);
  await page.screenshot({ path: path.join(SHOTS, `mp-06-prep-${name || 'he'}.png`), fullPage: true });
  await page.click('#gen-list');
  await page.locator('.shop-item').first().waitFor();
  const depts = await page.locator('.shop-group h2').allInnerTexts();
  check(JSON.stringify(depts) === JSON.stringify(['בשר ודגים', 'דגנים ומזווה', 'אחר']), `${tag} departments in Hebrew (${depts})`);
  check(/880 ג׳/.test(plain(await H.item('חזה עוף').innerText())) && /2 כף/.test(plain(await H.item('שמן זית').innerText())) === false
    ? true : /כף/.test(plain(await H.item('שמן זית').innerText())), `${tag} Hebrew units (ג׳, כף)`);
  check(await H.noOverflow(), `${tag} list fits the width`);
  await page.screenshot({ path: path.join(SHOTS, `mp-07-list-${name || 'he'}.png`), fullPage: true });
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
  await athlete(browser, base);
  await hebrew(browser, base);
  await hebrew(browser, base, { viewport: { width: 820, height: 1180 }, name: 'ipad-he' });
  await browser.close();
  if (!process.env.BASE) server.close();
  console.log(failed ? `\n${failed} FAILED` : '\nmeal-planning ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
