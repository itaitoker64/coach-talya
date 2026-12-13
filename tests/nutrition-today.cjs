// Stage 07 — Nutrition Today (spec §3): page order, Daily Fuel from the dated log and the coach's targets (partial
// totals never shown as zero), Hydration (+250/+500/+750, undo, same total as Home), Today's Meals (4 rows, kcal +
// protein only, expand, remove), Log a Meal with exactly three choices — My Food (recipes, prepared portions, saved
// products), Manual Entry (null for empty values, basis kept, estimate from the verified ingredient database, save
// for reuse) and Scan Nutrition Label (review, confirmation required, saved without duplicates, failure falls back
// to manual) — Supplements only when one is active and approved, Weekly Nutrition Focus by program week.
// Local mode (IndexedDB), /api/ai stubbed, clock Thursday 10 Dec 2026 07:00 Israel; the program starts Sun 6 Dec.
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
const plain = (s) => String(s).replace(/[⁦-⁩⁠‎‏]/g, '').replace(/\s+/g, ' ').trim();

// What the stubbed label reader returns next.
// Meal-photo replies (fake Gemini): a plate of rice and chicken, or a photo that is neither a label nor food.
const MEALS = {
  plate: { usable: true, name: 'TEST chicken and rice', note: 'Portion of rice is hard to judge.', items: [
    { name: 'Grilled chicken breast', grams: 150, calories: 248, protein: 46, carbs: 0, fat: 5 },
    { name: 'White rice', grams: 200, calories: 260, protein: 5, carbs: 57, fat: 0.6 },
    { name: 'Olive oil', grams: 10, calories: 88, protein: 0, carbs: 0, fat: 10, count: null, unit: null },
  ] },
  olives: { usable: true, name: 'TEST olives', note: '', items: [
    { name: 'Green olives', grams: 40, calories: 58, protein: 0.4, carbs: 1.6, fat: 6, count: 10, unit: 'olive' },
  ] },
  unusable: { usable: false, name: '', items: [], note: '' },
};
const LABELS = {
  incomplete: { usable: true, name: 'TEST protein milk', basis: '100ml', serving_size: null, energy_kcal: 64, energy_kj: null, protein_g: null, carbs_total_g: 4.8, fat_total_g: 1.5 },
  kj: { usable: true, name: 'TEST bar', basis: '100g', serving_size: null, energy_kcal: null, energy_kj: 1674, protein_g: 20, carbs_total_g: 40, fat_total_g: 15 },
  unusable: { usable: false, name: '', basis: null, energy_kcal: null, energy_kj: null, protein_g: null, carbs_total_g: null, fat_total_g: null },
};

async function setup(browser, base, lang, { viewport = { width: 390, height: 844 } } = {}) {
  const page = await browser.newPage({ viewport, timezoneId: 'Asia/Jerusalem', serviceWorkers: 'block' });
  const errors = [], liveCalls = [], aiCalls = [];
  const state = { label: 'incomplete', meal: 'unusable' };
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => /supabase\.co/.test(r.url()) && liveCalls.push(r.method() + ' ' + r.url()));
  page.on('dialog', (d) => d.accept());
  await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL = ''; export const SUPABASE_ANON_KEY = ''; export const REAL_PHOTOS_OK = true;" }));
  await page.route('**/api/ai', async (route) => {
    const body = route.request().postDataJSON();
    const sys = body.systemInstruction.parts[0].text;
    const kind = sys.includes('nutrition facts table') ? 'label' : sys.includes('typical nutrition values') ? 'estimate' : sys.includes('meal photo') ? 'meal' : 'other';
    aiCalls.push(kind);
    const reply = kind === 'label' ? LABELS[state.label] : kind === 'meal' ? MEALS[state.meal] : { known: false, basis: '100g', calories: 0, protein: 0, carbs: 0, fat: 0, question: '' };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }) });
  });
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
  return { page, errors, liveCalls, aiCalls, state };
}

const helpers = (page) => ({
  text: async (sel) => plain(await page.locator(sel).first().innerText()),
  count: (table) => page.evaluate(async (tb) => (await (await import('/js/data.js')).list(tb, {})).length, table),
  rows: (table) => page.evaluate(async (tb) => (await import('/js/data.js')).list(tb, {}), table),
  go: async (hash) => {
    await page.evaluate((h) => (location.hash = h), hash);
    await page.locator('#daily-fuel').waitFor();
    await page.waitForTimeout(150);
  },
  noOverflow: () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  photo: async () => {
    const f = path.join(SHOTS, '_label.png');
    if (!fs.existsSync(f)) {
      const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 600; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 600); g.fillStyle = '#000'; g.fillRect(40, 40, 320, 20); return c.toDataURL('image/png').split(',')[1]; });
      fs.writeFileSync(f, Buffer.from(png, 'base64'));
    }
    return f;
  },
});

async function today(browser, base, lang) {
  const tag = `[${lang}]`;
  const he = lang === 'he';
  const { page, errors, liveCalls, aiCalls, state } = await setup(browser, base, lang);
  const H = helpers(page);
  await H.go('#nutrition');

  // --- structure
  const tabs = await page.locator('.subnav:not(.sub2) a').allInnerTexts();
  check(JSON.stringify(tabs.map(plain)) === JSON.stringify(['Today', 'Recipes', 'Meal Planning', 'Fuel & Learn']), `${tag} subnav is exactly Today / Recipes / Meal Planning / Fuel & Learn (got ${tabs.join(' / ')})`);
  check((await page.locator('.subnav.sub2').count()) === 0, `${tag} no second row on Today`);
  const order = await page.evaluate(() => [...document.querySelectorAll('main > section')].map((s) => s.id).filter(Boolean));
  check(JSON.stringify(order) === JSON.stringify(['daily-fuel', 'hydration', 'todays-meals', 'meal-entry', 'nutrition-focus']), `${tag} order: Daily Fuel, Hydration, Today's Meals, (no supplements), Focus — got ${order.join(',')}`);
  check((await page.locator('.week-kcal, .bar-chart').count()) === 0, `${tag} no weekly calorie graph`);
  check(!/left|נותרו|נשארו|above target/i.test(await H.text('#daily-fuel')), `${tag} no "remaining" figures`);
  check((await H.text('#daily-fuel .macro.calories b')).startsWith('0 / 2800'), `${tag} Daily Fuel ring: 0 / 2800 kcal from the coach's provisional targets`);
  check((await H.text('#daily-fuel .macro.protein b')).startsWith('0 / 180'), `${tag} protein 0 / 180 g`);
  check((await page.locator('#fuel-partial').count()) === 0, `${tag} nothing missing yet, no partial note`);
  check((await H.text('#nutrition-focus')).includes('Better awareness. Better choices. Lasting habits.') && (await H.text('#nutrition-focus')).includes('מודעות טובה יותר, בחירות טובות יותר, הרגלים שנשארים.'), `${tag} week 1 focus, English + Hebrew`);
  check((await page.locator('.meal-row').count()) === 4, `${tag} four meal rows`);
  const rowNames = (await page.locator('.meal-row .meal-toggle b').allInnerTexts()).map(plain);
  check(JSON.stringify(rowNames) === JSON.stringify(he ? ['ארוחת בוקר', 'ארוחת צהריים', 'ארוחת ערב', 'ארוחות ביניים ונשנושים'] : ['Breakfast', 'Lunch', 'Dinner', 'Snacks']), `${tag} rows ${rowNames.join(' / ')}`);
  check((await H.text('.meal-row[data-row=lunch]')).includes(he ? 'עדיין לא תועד מזון' : 'No food logged yet'), `${tag} empty row says no food logged yet`);
  check(await H.noOverflow(), `${tag} no horizontal overflow`);
  await page.screenshot({ path: path.join(SHOTS, `nt-01-today-${lang}.png`), fullPage: true });

  // --- week 2 focus via the date picker, and viewing creates nothing
  const mealsBefore = await H.count('meal_logs');
  await H.go('#nutrition?d=2026-12-14');
  check((await H.text('#nutrition-focus')).includes("Today's awareness is tomorrow's independence."), `${tag} week 2 focus on 14 Dec`);
  await H.go('#nutrition?d=2026-12-20');
  check((await H.text('#nutrition-focus')).includes('Track to understand, not to restrict.'), `${tag} week 3 focus on Sun 20 Dec`);
  await H.go('#nutrition?d=2026-12-09');
  await page.click('#d-next');
  await page.waitForTimeout(300);
  check(await page.evaluate(() => location.hash === '#nutrition'), `${tag} next day from yesterday returns to today`);
  check((await H.count('meal_logs')) === mealsBefore, `${tag} viewing dates creates no meal records`);

  // --- hydration
  await page.click('.nt-water[data-ml="500"]');
  await page.waitForTimeout(250);
  check((await H.text('.hydra-total')).startsWith('0.50'), `${tag} +500 ml → 0.50 L`);
  await page.click('.nt-water[data-ml="750"]');
  await page.waitForTimeout(250);
  check((await H.text('.hydra-total')).startsWith('1.25'), `${tag} +750 ml → 1.25 L`);
  await page.click('#undo-water');
  await page.waitForTimeout(250);
  check((await H.text('.hydra-total')).startsWith('0.50'), `${tag} undo removes only the last glass`);
  check((await page.locator('.hydra-add .nt-water').count()) === 3, `${tag} exactly +250 / +500 / +750`);
  await page.evaluate(() => (location.hash = '#today'));
  await page.locator('.water-row').waitFor();
  check((await H.text('.water-label')).includes('0.50'), `${tag} Home shows the same 0.50 L`);
  await H.go('#nutrition');

  // --- Log a Meal: meal first, then exactly three choices
  await page.click('#log-meal');
  await page.locator('#e-meals').waitFor();
  check((await page.locator('#e-meals .choice').count()) === 4, `${tag} Log a Meal asks which meal first (4)`);
  await page.click('#e-meals [data-row=lunch]');
  await page.locator('#e-ways').waitFor();
  const ways = (await page.locator('#e-ways .choice b').allInnerTexts()).map(plain);
  check(JSON.stringify(ways) === JSON.stringify(['My Food', 'Manual Entry', 'Scan Nutrition Label']), `${tag} exactly three choices: ${ways.join(' / ')}`);
  if (he) check((await H.text('#e-ways')).includes('מתכונים ומוצרים שמורים') && (await H.text('#e-ways')).includes('צילום טבלת הערכים התזונתיים'), `${tag} Hebrew descriptions as approved`);
  check(!/barcode|ברקוד|photo of the meal|צילום ארוחה/i.test(await H.text('#e-ways')), `${tag} no barcode or whole-meal photo choice`);
  await page.screenshot({ path: path.join(SHOTS, `nt-02-log-choices-${lang}.png`), fullPage: false });

  // --- Manual Entry: an empty value stays empty; amount required; basis change warns
  await page.click('#e-ways [data-way=manual]');
  await page.locator('#manual-form').waitFor();
  await page.fill('#mf-name', 'TEST yogurt');
  await page.fill('#manual-form [name=calories]', '60');
  await page.fill('#manual-form [name=protein]', '10');
  await page.fill('#manual-form [name=fat]', '0');
  await page.click('#mf-add');
  await page.waitForTimeout(250);
  check((await H.count('meal_logs')) === mealsBefore, `${tag} no amount → nothing logged`);
  await page.selectOption('#mf-basis', 'serving');
  check(await page.locator('#mf-basis-note').isVisible(), `${tag} changing the basis says nothing was converted`);
  check((await page.inputValue('#manual-form [name=calories]')) === '60', `${tag} values kept as typed after basis change`);
  await page.selectOption('#mf-basis', '100g');
  await page.fill('#mf-amount', '200');
  await page.waitForTimeout(100);
  check(/\b120\b/.test(await H.text('#mf-sum')), `${tag} summary scales 60 kcal/100 g × 200 g = 120 kcal`);
  check((await H.text('#mf-sum')).includes(he ? 'לא ידוע' : 'unknown'), `${tag} summary says an empty value counts as unknown`);
  await page.check('#mf-save');
  await page.screenshot({ path: path.join(SHOTS, `nt-03-manual-${lang}.png`), fullPage: false });
  await page.click('#mf-add');
  await page.locator('.meal-row[data-row=lunch].open .logged-meal').waitFor();
  const lunch = (await H.rows('meal_logs')).find((m) => m.name === 'TEST yogurt');
  check(lunch && lunch.items[0].values.carbs === null && lunch.items[0].values.fat === 0 && lunch.items[0].basis === '100g' && lunch.items[0].provenance === 'manual', `${tag} stored: carbs null (not 0), fat a real 0, basis 100g, provenance manual`);
  check(lunch && lunch.nutrition_pending === true && lunch.calories === 120 && lunch.protein === 20, `${tag} columns hold the known sums, flagged pending`);
  check(/\b120\b/.test(await H.text('.meal-row[data-row=lunch] .meal-toggle')), `${tag} lunch row 120 kcal + protein`);
  check((await page.locator('#fuel-partial').count()) === 1, `${tag} Daily Fuel says some values are missing`);
  check((await H.text('#daily-fuel .macro.protein b')).startsWith('20 / 180'), `${tag} protein 20 / 180`);
  check((await H.count('saved_foods')) === 1, `${tag} saved for reuse`);

  // --- My Food → Saved Products → Snacks
  await page.click('.add-row[data-row=snack]');
  await page.click('#e-ways [data-way=food]');
  await page.click('[data-tab=saved]');
  await page.locator('#f-list .food-row').first().waitFor();
  check((await H.text('#f-list')).includes(he ? 'ל-100 גרם' : 'Per 100 g'), `${tag} saved product shows its basis`);
  await page.fill('#f-search', 'yog');
  await page.waitForTimeout(100);
  check((await page.locator('#f-list .food-row').count()) === 1, `${tag} search by name`);
  await page.click('#f-list .pick');
  await page.fill('#a-amount', '150');
  await page.click('#a-add');
  await page.locator('.meal-row[data-row=snack].open .logged-meal').waitFor();
  check(/\b90\b/.test(await H.text('.meal-row[data-row=snack] .meal-toggle')), `${tag} 150 g of the saved product → 90 kcal under Snacks`);
  check((await H.count('saved_foods')) === 1, `${tag} reusing a saved product adds no duplicate`);

  // --- My Food → a recipe whose nutrition is pending: logged, counted as unknown
  await page.click('.add-row[data-row=dinner]');
  await page.click('#e-ways [data-way=food]');
  await page.locator('#f-list .food-row').first().waitFor();
  check((await page.locator('#f-list .food-row').count()) >= 16, `${tag} recipes tab lists the library`);
  const pendRow = page.locator('#f-list .food-row', { hasText: he ? 'ממתינים לאישור' : 'pending coach approval' }).first();
  await pendRow.locator('.pick').click();
  await page.locator('#a-servings').waitFor();
  check((await H.text('#a-sum')).includes(he ? 'ממתינים לאישור' : 'pending'), `${tag} pending recipe nutrition is not invented`);
  await page.click('#a-add');
  await page.locator('.meal-row[data-row=dinner].open .logged-meal').waitFor();
  check((await H.text('.meal-row[data-row=dinner] .meal-toggle')).includes('–') && !/\b0\b/.test(await H.text('.meal-row[data-row=dinner] .meal-toggle')), `${tag} dinner row shows unknown, not 0`);

  // --- Estimate from the verified ingredient database
  await page.click('.add-row[data-row=breakfast]');
  await page.click('#e-ways [data-way=manual]');
  await page.fill('#mf-name', 'Chicken');
  await page.click('#mf-estimate');
  await page.locator('.db-hit').first().waitFor();
  await page.locator('.db-hit .db-state[data-state=cooked]').first().click();
  check((await page.inputValue('#manual-form [name=calories]')) === '165' && (await page.locator('#mf-estimated').count()) === 1, `${tag} database estimate fills cooked chicken 165 kcal/100 g, labelled as an estimate`);
  check(aiCalls.filter((k) => k === 'estimate').length === 0, `${tag} the database is tried before any AI call`);
  await page.click('#e-close');

  // --- Scan Nutrition Label: incomplete → must be completed and confirmed
  const savedBefore = await H.count('saved_foods');
  const mealsMid = await H.count('meal_logs');
  await page.click('.add-row[data-row=snack]');
  await page.click('#e-ways [data-way=scan]');
  check((await H.text('#meal-entry')).includes('מקם את טבלת הערכים התזונתיים בתוך המסגרת') || !he, `${tag} frame instruction (Hebrew as approved)`);
  check((await page.locator('#l-capture[capture]').count()) === 1 && (await page.locator('#l-upload:not([capture])').count()) === 1, `${tag} Capture Label (camera) and Upload from Gallery`);
  await page.screenshot({ path: path.join(SHOTS, `nt-04-scan-${lang}.png`), fullPage: false });
  state.label = 'incomplete';
  await page.setInputFiles('#l-upload', await H.photo());
  await page.locator('#label-form').waitFor();
  check((await page.locator('#l-incomplete').count()) === 1, `${tag} unread protein → incomplete notice`);
  check((await page.inputValue('#label-form [name=protein]')) === '', `${tag} unread value left empty, not guessed`);
  check((await H.text('#meal-entry')).includes(he ? 'בדוק שהערכים שזוהו תואמים לאריזה.' : 'Check that the values match the package.'), `${tag} review asks to check against the package`);
  await page.fill('#label-form [name=amount]', '250');
  await page.click('#lf-add');
  await page.waitForTimeout(200);
  check((await H.count('meal_logs')) === mealsMid, `${tag} incomplete label cannot be added`);
  await page.fill('#label-form [name=protein]', '6');
  await page.click('#lf-add');
  await page.waitForTimeout(200);
  check((await H.count('meal_logs')) === mealsMid, `${tag} not added without the explicit confirmation`);
  await page.check('#lf-confirm');
  await page.screenshot({ path: path.join(SHOTS, `nt-05-review-${lang}.png`), fullPage: false });
  await page.click('#lf-add');
  await page.waitForTimeout(400);
  const milk = (await H.rows('meal_logs')).find((m) => m.name === 'TEST protein milk');
  check(milk && milk.source === 'label' && milk.items[0].basis === '100ml' && milk.items[0].values.calories === 160 && milk.items[0].provenance === 'label', `${tag} label entry: 250 ml × 64 kcal/100 ml = 160 kcal, provenance label`);
  check((await H.count('saved_foods')) === savedBefore + 1, `${tag} confirmed product saved automatically`);

  // the same label again: reused, not duplicated; kJ-only energy converted
  await page.click('.add-row[data-row=snack]');
  await page.click('#e-ways [data-way=scan]');
  state.label = 'kj';
  await page.setInputFiles('#l-upload', await H.photo());
  await page.locator('#label-form').waitFor();
  check((await page.inputValue('#label-form [name=calories]')) === '400', `${tag} 1674 kJ read as 400 kcal`);
  await page.click('#e-close');

  // failure → retake or manual
  await page.click('.add-row[data-row=snack]');
  await page.click('#e-ways [data-way=scan]');
  state.label = 'unusable';
  await page.setInputFiles('#l-upload', await H.photo());
  await page.locator('#l-failed').waitFor();
  check(true, `${tag} unreadable label → message, nothing invented`);
  await page.click('#l-manual');
  await page.locator('#manual-form').waitFor();
  check(true, `${tag} manual entry offered as the fallback`);
  await page.click('#e-close');
  check(aiCalls.slice(-2).join(',') === 'label,meal', `${tag} not a label → the dish is estimated next (label, then meal)`);
  check(!aiCalls.includes('other'), `${tag} no other AI call from Nutrition Today`);

  // --- Photo of the dish itself: estimated, reviewed, corrected, confirmed
  const mealsDish = await H.count('meal_logs');
  await page.click('.add-row[data-row=lunch]');
  await page.click('#e-ways [data-way=scan]');
  check((await page.locator('#l-or-meal').count()) === 1, `${tag} scan screen says a photo of the dish works too`);
  state.label = 'unusable'; state.meal = 'plate';
  await page.setInputFiles('#l-upload', await H.photo());
  await page.locator('#meal-est-form').waitFor();
  check((await page.locator('.meal-est-item').count()) === 3, `${tag} dish: three foods listed for review`);
  check((await page.inputValue('#meal-est-form [name=mealname]')) === 'TEST chicken and rice' && (await H.text('#meal-entry')).includes(he ? 'הערכת AI' : 'AI estimate'), `${tag} dish: name filled, labelled as an AI estimate`);
  await page.click('#est-add');
  await page.waitForTimeout(200);
  check((await H.count('meal_logs')) === mealsDish, `${tag} dish: not added without the confirmation`);
  await page.fill('.meal-est-item[data-i="1"] [data-f=amount]', '100');
  await page.click('.meal-est-item[data-i="2"] [data-remove]');
  check((await page.locator('.meal-est-item').count()) === 2, `${tag} dish: a wrong food can be removed`);
  await page.check('#est-confirm');
  await page.screenshot({ path: path.join(SHOTS, `nt-05b-dish-${lang}.png`), fullPage: false });
  await page.click('#est-add');
  await page.waitForTimeout(400);
  const dish = (await H.rows('meal_logs')).find((m) => m.name === 'TEST chicken and rice');
  check(dish && dish.slot === 'lunch' && dish.source === 'photo' && dish.ai_estimate === true && dish.items.length === 2, `${tag} dish logged to lunch as one AI-estimated entry with 2 foods`);
  check(dish && dish.calories === 378 && dish.protein === 48.5 && dish.carbs === 28.5 && dish.items[1].values.calories === 130, `${tag} dish: rice rescaled to 100 g (130 kcal); total 248 + 130 = 378 kcal`);
  await page.evaluate(async (id) => (await import('/js/data.js')).remove('meal_logs', id), dish?.id);
  await H.go('#nutrition');

  // --- A counted food: pieces and grams move together; logged as pieces
  await page.click('.add-row[data-row=snack]');
  await page.click('#e-ways [data-way=scan]');
  state.label = 'unusable'; state.meal = 'olives';
  await page.setInputFiles('#l-upload', await H.photo());
  await page.locator('#meal-est-form').waitFor();
  const cnt = page.locator('.meal-est-item [data-f=count]');
  check(await cnt.count() === 1 && await cnt.inputValue() === '10' && await page.locator('.meal-est-item [data-f=amount]').inputValue() === '40', `${tag} olives: 10 pieces, 40 g`);
  await cnt.fill('5');
  await cnt.dispatchEvent('input');
  check(await page.locator('.meal-est-item [data-f=amount]').inputValue() === '20' && (await page.locator('.meal-est-item [data-kcal]').innerText()).includes('29'), `${tag} 5 olives → 20 g, 29 kcal`);
  await page.fill('.meal-est-item [data-f=amount]', '12');
  await page.locator('.meal-est-item [data-f=amount]').dispatchEvent('input');
  check(await cnt.inputValue() === '3', `${tag} 12 g → 3 olives`);
  await page.locator('#meal-est-form').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, `nt-05c-pieces-${lang}.png`), fullPage: false });
  await cnt.fill('5');
  await cnt.dispatchEvent('input');
  await page.check('#est-confirm');
  await page.click('#est-add');
  await page.waitForTimeout(400);
  const ol = (await H.rows('meal_logs')).find((m) => m.name === 'TEST olives');
  check(ol && ol.items[0].amount === 20 && ol.items[0].pieces?.count === 5 && ol.items[0].pieces.unit === 'olive' && ol.calories === 29, `${tag} logged: 5 olive = 20 g, 29 kcal`);
  await H.go('#nutrition');
  await page.locator('.meal-row[data-row=snack] .meal-toggle').click().catch(() => {});
  await page.waitForTimeout(200);
  check((await page.locator('main').innerText()).includes('5 olive'), `${tag} the meal list shows "5 olive", not grams`);
  await page.evaluate(async (id) => (await import('/js/data.js')).remove('meal_logs', id), ol?.id);
  await page.evaluate(() => (location.hash = '#today'));
  await page.waitForTimeout(300);
  await H.go('#nutrition');

  // --- remove an entry, totals recomputed
  const before = await H.text('#daily-fuel .macro.calories b');
  await page.locator('.meal-row[data-row=snack] .meal-toggle').click().catch(() => {});
  if (!(await page.locator('.meal-row[data-row=snack] .meal-items').isVisible())) await page.locator('.meal-row[data-row=snack] .meal-toggle').click();
  const n0 = await page.locator('.meal-row[data-row=snack] .logged-meal').count();
  await page.locator('.meal-row[data-row=snack] .del-meal').first().click();
  await page.waitForTimeout(400);
  check((await page.locator('.meal-row[data-row=snack] .logged-meal').count()) === n0 - 1, `${tag} removing an entry`);
  check((await H.text('#daily-fuel .macro.calories b')) !== before, `${tag} totals recomputed after removal`);
  await page.screenshot({ path: path.join(SHOTS, `nt-06-meals-${lang}.png`), fullPage: true });

  // --- supplements: hidden until active and approved; then one daily checkbox
  check((await page.locator('#supplements').count()) === 0, `${tag} no supplements card while none is active`);
  await page.evaluate(async () => {
    const data = await import('/js/data.js');
    await data.save('supplements', { template_key: 'creatine', name: 'Creatine monohydrate', name_he: 'קריאטין מונוהידרט', purpose: 'TEST purpose', dose: 5, unit: 'g', frequency: 'daily',
      planned_start_date: '2026-12-10', start_date: '2026-12-10', coach_confirmed_at: new Date().toISOString(), medical_cleared_at: new Date().toISOString(),
      active: true, stopped_on: null, instructions: '', side_effect_notes: '' });
  });
  await H.go('#nutrition?d=2026-12-09');
  check((await page.locator('#supplements').count()) === 0, `${tag} not shown before its start date`);
  await H.go('#nutrition');
  check((await page.locator('#supplements .supp-row').count()) === 1, `${tag} active approved supplement shows`);
  const order2 = await page.evaluate(() => [...document.querySelectorAll('main > section')].map((s) => s.id).filter(Boolean));
  check(order2.indexOf('supplements') === order2.indexOf('todays-meals') + 2 && order2.at(-1) === 'nutrition-focus', `${tag} supplements after meals, focus last`);
  await page.click('#supplements .s-day');
  await page.waitForTimeout(300);
  check((await H.rows('supplement_logs')).some((l) => l.date === '2026-12-10' && l.taken), `${tag} daily checkbox saved for the day`);
  await page.reload();
  await page.locator('#supplements .s-day').waitFor();
  check(await page.locator('#supplements .s-day').isChecked(), `${tag} tick persists`);
  await H.go('#nutrition?d=2026-12-11');
  check(!(await page.locator('#supplements .s-day').isChecked()), `${tag} a new day starts unticked`);

  // --- management of supplements moved to Measurements, still reachable
  await page.evaluate(() => (location.hash = '#progress-details'));
  await page.locator('#supplements .supp').first().waitFor();
  check(true, `${tag} supplement confirmations are on Measurements`);

  check(liveCalls.length === 0, `${tag} nothing sent to the live database`);
  check(errors.length === 0, `${tag} no console errors` + (errors.length ? ': ' + errors.join(' | ') : ''));
  await page.close();
}

async function coachEdits(browser, base) {
  // An athlete with a coach cannot edit targets; a solo athlete can (local mode = solo).
  const { page, errors } = await setup(browser, base, 'en');
  const H = helpers(page);
  await H.go('#nutrition');
  check((await page.locator('#edit-targets').count()) === 1, '[targets] a solo athlete can edit targets');
  await page.evaluate(async () => { (await import('/js/ctx.js')).ctx.hasCoach = true; });
  await H.go('#nutrition?d=2026-12-09');
  check((await page.locator('#edit-targets, #targets-form').count()) === 0, '[targets] an athlete with a coach sees no target editor');
  check(errors.length === 0, '[targets] no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await page.close();
}

async function ipad(browser, base) {
  const { page, errors } = await setup(browser, base, 'he', { viewport: { width: 820, height: 1180 } });
  const H = helpers(page);
  await H.go('#nutrition');
  check(await H.noOverflow(), '[ipad] Nutrition Today fits');
  await page.screenshot({ path: path.join(SHOTS, 'nt-07-ipad-he.png'), fullPage: true });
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
  for (const lang of ['en', 'he']) await today(browser, base, lang);
  await coachEdits(browser, base);
  await ipad(browser, base);
  await browser.close();
  if (!process.env.BASE) server.close();
  console.log(failed ? `\n${failed} FAILED` : '\nnutrition-today ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
