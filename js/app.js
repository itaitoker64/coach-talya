import * as db from './db.js';
import * as ai from './ai.js';
import { settings, saveSettings, isoDate, weekdayOf } from './state.js';
import { t, applyLang, setLang, fmtDate } from './i18n.js';

const main = document.getElementById('main');

// ---------- small helpers ----------

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (x) => (Number.isFinite(parseFloat(x)) ? parseFloat(x) : 0);
const fmt = (x) => (Math.round(num(x) * 10) / 10).toString();

let liveUrls = [];
function blobUrl(blob) {
  const u = URL.createObjectURL(blob);
  liveUrls.push(u);
  return u;
}

let toastTimer;
function toast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast show' + (isError ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = 'toast'), isError ? 5000 : 2200);
}

function aiErrorText(e, unusableKey) {
  if (e?.code === 'unusable') return t(unusableKey);
  if (e?.code === 'passcode') return t('errPasscode');
  if (e?.code === 'network') return t('errNetwork');
  return t('errServer') + (e?.message ? `: ${e.message}` : '');
}

async function busy(btn, label, fn) {
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = label;
  btn.classList.add('loading');
  try {
    return await fn();
  } finally {
    btn.disabled = false;
    btn.textContent = old;
    btn.classList.remove('loading');
  }
}

/** Shrinks a photo to at most `edge` px on the long side, as JPEG. Keeps requests and storage small. */
async function downscale(file, edge = 1024, quality = 0.82) {
  let src;
  try {
    src = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    src = new Image();
    src.src = URL.createObjectURL(file);
    await src.decode();
  }
  const scale = Math.min(1, edge / Math.max(src.width, src.height));
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * scale);
  c.height = Math.round(src.height * scale);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', quality));
}

const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
const blobToB64 = async (blob) => (await blobToDataUrl(blob)).split(',')[1];
const dataUrlToBlob = async (d) => (await fetch(d)).blob();

// Ask the browser not to evict our storage: photos live only here.
let persistAsked = false;
function askPersist() {
  if (persistAsked || !navigator.storage?.persist) return;
  persistAsked = true;
  navigator.storage.persist().catch(() => {});
}

const getPlan = async () => (await db.kvGet('plan')) || {};
async function savePlan(patch) {
  const plan = { ...(await getPlan()), ...patch };
  for (const k of Object.keys(plan)) if (plan[k] == null) delete plan[k];
  await db.kvSet('plan', plan);
  askPersist();
}

const sumMacros = (list) =>
  list.reduce(
    (a, m) => ({
      calories: a.calories + num(m.calories),
      protein: a.protein + num(m.protein),
      carbs: a.carbs + num(m.carbs),
      fat: a.fat + num(m.fat),
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0 },
  );

const doneSets = (w) => (w.exercises || []).reduce((a, e) => a + (e?.sets || []).filter((s) => s?.done).length, 0);

function photoPicker(id, label, opts = '') {
  return `<label class="photo-pick" for="${id}">
      <input type="file" id="${id}" accept="image/*" ${opts} hidden>
      <img alt="" hidden>
      <span class="photo-pick-label">${icon('camera')}<span>${esc(label)}</span></span>
    </label>`;
}

/** Wires a photoPicker: shows the chosen photo and hands the downscaled blob to onPick. */
function bindPicker(id, onPick, edge) {
  const input = document.getElementById(id);
  const label = input.closest('.photo-pick');
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    const blob = await downscale(file, edge);
    const im = label.querySelector('img');
    im.src = blobUrl(blob);
    im.hidden = false;
    label.classList.add('has-photo');
    onPick(blob);
  });
}

const ICONS = {
  today: '<path d="M8 2v3M16 2v3M3 9h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/><path d="m9 15 2 2 4-4"/>',
  meals: '<path d="M7 2v9a2 2 0 0 1-4 0V2M5 11v11M17 2c-2 0-3 3-3 6s1 4 3 4v10"/>',
  progress: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>',
  plan: '<path d="M9 4h6M9 4a2 2 0 0 0-2 2H5v15h14V6h-2a2 2 0 0 0-2-2M9 4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2"/><path d="M9 12h6M9 16h4"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  camera: '<path d="M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="4"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};
const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

// ---------- shell & routing ----------

const ROUTES = {
  today: renderToday,
  meals: renderMeals,
  progress: renderProgress,
  plan: renderPlan,
  history: renderHistory,
  settings: renderSettings,
};
const NAV = ['today', 'meals', 'progress', 'plan', 'history'];
const NAV_LABEL = { today: 'navToday', meals: 'navMeals', progress: 'navProgress', plan: 'navPlan', history: 'navHistory' };

function renderShell() {
  applyLang();
  document.getElementById('app-title').textContent = t('appName');
  const gear = document.getElementById('settings-link');
  gear.innerHTML = icon('settings');
  gear.setAttribute('aria-label', t('settings'));
  document.getElementById('nav').innerHTML = NAV.map(
    (r) => `<a href="#${r}" data-route="${r}">${icon(r)}<span>${esc(t(NAV_LABEL[r]))}</span></a>`,
  ).join('');
}

function parseHash() {
  const [name, query] = location.hash.slice(1).split('?');
  return { name: ROUTES[name] ? name : 'today', params: new URLSearchParams(query || '') };
}

let routeSeq = 0;
async function route(keepScroll = false) {
  const seq = ++routeSeq;
  const { name, params } = parseHash();
  liveUrls.forEach((u) => URL.revokeObjectURL(u));
  liveUrls = [];
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.route === name));
  try {
    await ROUTES[name](params, () => seq === routeSeq);
  } catch (e) {
    console.error(e);
    main.innerHTML = `<div class="card error-card">${esc(e.message || e)}</div>`;
  }
  if (keepScroll !== true) window.scrollTo(0, 0);
}
const rerender = () => route(true);

// ---------- Today ----------

function pickDay(days, date, workouts) {
  const stored = sessionStorage.getItem('ct.day.' + date);
  if (stored !== null && +stored < days.length) return +stored;
  const today = workouts
    .filter((w) => w.date === date && doneSets(w) > 0 && w.dayIndex < days.length)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (today) return today.dayIndex;
  if (days.some((d) => d.weekdays?.length)) return days.findIndex((d) => d.weekdays?.includes(weekdayOf(date)));
  const prev = workouts.filter((w) => w.date < date && doneSets(w) > 0).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  return prev ? (prev.dayIndex + 1) % days.length : 0;
}

/** For each exercise name: the sets from the most recent earlier workout that has any done. */
function lastSetsByExercise(workouts, date) {
  const map = new Map();
  const sorted = workouts.filter((w) => w.date < date).sort((a, b) => (a.date < b.date ? 1 : -1) || b.updatedAt - a.updatedAt);
  for (const w of sorted) {
    for (const e of w.exercises || []) {
      if (!e) continue;
      const key = e.name.trim().toLowerCase();
      const done = (e.sets || []).filter((s) => s?.done);
      if (done.length && !map.has(key)) map.set(key, done);
    }
  }
  return map;
}

async function renderToday() {
  const date = isoDate();
  const plan = await getPlan();
  const [workouts, meals] = await Promise.all([db.all('workouts'), db.byDate('meals', date)]);

  main.innerHTML = `
    <header class="page-head"><h1>${esc(t('navToday'))}</h1><p class="muted">${esc(fmtDate(date))}</p></header>
    <section class="card" id="workout-card"></section>
    <section class="card" id="nutrition-card"></section>`;
  renderTodayWorkout(plan.workout, date, workouts);
  renderTodayNutrition(plan.nutrition, meals);
}

function renderTodayWorkout(workout, date, workouts) {
  const card = document.getElementById('workout-card');
  if (!workout?.days?.length) {
    card.innerHTML = `<h2>${esc(t('todayWorkout'))}</h2><p class="muted">${esc(t('noWorkoutPlan'))}</p>
      <a class="btn" href="#plan">${esc(t('loadPlan'))}</a>`;
    return;
  }
  const days = workout.days;
  const idx = pickDay(days, date, workouts);
  const scheduled = days.some((d) => d.weekdays?.length);
  const options =
    (scheduled ? `<option value="-1" ${idx === -1 ? 'selected' : ''}>${esc(t('restDay'))}</option>` : '') +
    days.map((d, i) => `<option value="${i}" ${i === idx ? 'selected' : ''}>${esc(d.name)}</option>`).join('');

  let body = '';
  if (idx === -1) {
    body = `<p class="muted">${esc(t('restDayHint'))}</p>`;
  } else {
    const day = days[idx];
    const logId = `${date}:${idx}`;
    const log = workouts.find((w) => w.id === logId);
    const last = lastSetsByExercise(workouts, date);
    const total = day.exercises.reduce((a, e) => a + e.sets, 0);
    body =
      (day.notes ? `<p class="muted small">${esc(day.notes)}</p>` : '') +
      day.exercises
        .map((ex, i) => {
          const prev = last.get(ex.name.trim().toLowerCase()) || [];
          const logged = log?.exercises?.[i]?.sets || [];
          const planBits = [`${ex.sets} × ${ex.reps}`];
          if (ex.weight) planBits.push(`${fmt(ex.weight)} ${t('kg')}`);
          if (ex.rest) planBits.push(`${t('rest')} ${ex.rest}${t('sec')}`);
          const repsHint = parseInt(ex.reps, 10) || '';
          const rows = Array.from({ length: ex.sets }, (_, j) => {
            const s = logged[j] || {};
            const p = prev[j] || prev[prev.length - 1];
            const wHint = p?.w ?? (ex.weight || '');
            const rHint = p?.r ?? repsHint;
            return `<div class="set-row ${s.done ? 'done' : ''}" data-ex="${i}" data-set="${j}">
                <span class="set-num">${j + 1}</span>
                <label class="set-field"><input class="w" type="number" inputmode="decimal" step="0.5" min="0"
                  value="${s.w ?? ''}" placeholder="${esc(wHint)}"><span>${esc(t('kg'))}</span></label>
                <label class="set-field"><input class="r" type="number" inputmode="numeric" min="0"
                  value="${s.r ?? ''}" placeholder="${esc(rHint)}"><span>${esc(t('reps'))}</span></label>
                <button class="set-check" aria-pressed="${!!s.done}" aria-label="✓">${icon('check')}</button>
              </div>`;
          }).join('');
          const lastLine = prev.length
            ? `<p class="last small">${esc(t('lastTime'))}: ${prev.map((s) => `${fmt(s.w)}×${s.r}`).join(', ')}</p>`
            : '';
          return `<div class="exercise" data-rest="${ex.rest || 0}">
              <div class="ex-head"><h3>${esc(ex.name)}</h3><span class="muted small">${esc(planBits.join(' · '))}</span></div>
              ${lastLine}${ex.notes ? `<p class="muted small">${esc(ex.notes)}</p>` : ''}
              ${rows}
            </div>`;
        })
        .join('') +
      `<p class="sets-progress" id="sets-progress" data-total="${total}">${esc(t('setsDone', log ? doneSets(log) : 0, total))}</p>`;
  }

  card.innerHTML = `
    <div class="section-head">
      <h2>${esc(t('todayWorkout'))}</h2>
      <select id="day-select" aria-label="${esc(t('chooseWorkout'))}">${options}</select>
    </div>
    ${body}`;

  document.getElementById('day-select').addEventListener('change', (e) => {
    sessionStorage.setItem('ct.day.' + date, e.target.value);
    renderTodayWorkout(workout, date, workouts);
  });
  if (idx === -1) return;

  const day = days[idx];
  const logId = `${date}:${idx}`;
  let log = workouts.find((w) => w.id === logId);

  async function save(exI, setI, patch) {
    if (!log) {
      log = { id: logId, date, dayIndex: idx, dayName: day.name, exercises: [], updatedAt: 0 };
      workouts.push(log);
    }
    const ex = (log.exercises[exI] ||= { name: day.exercises[exI].name, sets: [] });
    ex.sets[setI] = { ...(ex.sets[setI] || {}), ...patch };
    log.updatedAt = Date.now();
    await db.put('workouts', log);
    askPersist();
    const p = document.getElementById('sets-progress');
    p.textContent = t('setsDone', doneSets(log), +p.dataset.total);
  }

  card.querySelectorAll('.set-row').forEach((row) => {
    const exI = +row.dataset.ex;
    const setI = +row.dataset.set;
    const w = row.querySelector('.w');
    const r = row.querySelector('.r');
    const btn = row.querySelector('.set-check');
    const values = () => ({ w: w.value === '' ? null : num(w.value), r: r.value === '' ? null : num(r.value) });
    w.addEventListener('change', () => save(exI, setI, values()));
    r.addEventListener('change', () => save(exI, setI, values()));
    btn.addEventListener('click', async () => {
      const done = btn.getAttribute('aria-pressed') !== 'true';
      if (done) {
        if (w.value === '' && w.placeholder !== '') w.value = w.placeholder;
        if (r.value === '' && r.placeholder !== '') r.value = r.placeholder;
      }
      btn.setAttribute('aria-pressed', String(done));
      row.classList.toggle('done', done);
      await save(exI, setI, { ...values(), done });
      const rest = +row.closest('.exercise').dataset.rest;
      if (done && rest) startRest(rest);
    });
  });
}

let restTimer;
function startRest(seconds) {
  const el = document.getElementById('rest-timer');
  const end = Date.now() + seconds * 1000;
  clearInterval(restTimer);
  const tick = () => {
    const left = Math.max(0, Math.round((end - Date.now()) / 1000));
    el.textContent = `${t('rest')} ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    if (!left) {
      clearInterval(restTimer);
      navigator.vibrate?.([200, 100, 200]);
      setTimeout(() => el.classList.remove('show'), 1500);
    }
  };
  el.classList.add('show');
  el.onclick = () => {
    clearInterval(restTimer);
    el.classList.remove('show');
  };
  tick();
  restTimer = setInterval(tick, 500);
}

function macroBars(eaten, targets) {
  const rows = [
    ['calories', t('calories'), t('kcal')],
    ['protein', t('protein'), t('g')],
    ['carbs', t('carbs'), t('g')],
    ['fat', t('fat'), t('g')],
  ];
  return `<div class="macros">${rows
    .map(([k, label, unit]) => {
      const e = Math.round(eaten[k]);
      const tg = Math.round(num(targets?.[k]));
      const pct = tg ? Math.min(100, (e / tg) * 100) : 0;
      const diff = tg - e;
      const note = tg ? (diff >= 0 ? `${diff} ${t('left')}` : `${-diff} ${t('over')}`) : '';
      return `<div class="macro ${k} ${tg && diff < 0 ? 'over' : ''}">
          <div class="macro-top"><span>${esc(label)}</span><b><bdi dir="ltr">${e}${tg ? ` / ${tg}` : ''}</bdi> <small>${esc(unit)}</small></b></div>
          ${tg ? `<div class="bar"><i style="width:${pct}%"></i></div><div class="small muted">${esc(note)}</div>` : ''}
        </div>`;
    })
    .join('')}</div>`;
}

function mealLine(m) {
  return `${Math.round(m.calories)} ${t('kcal')} · ${t('proteinShort')} ${Math.round(m.protein)} · ${t('carbsShort')} ${Math.round(m.carbs)} · ${t('fatShort')} ${Math.round(m.fat)}`;
}

function loggedMealHtml(m) {
  if (m.source === 'plan') {
    return `<div class="logged-meal as-planned" data-id="${esc(m.id)}">
        <span class="small ok">${icon('check')} ${esc(t('ateAsPlanned'))}</span>
        <button class="btn small secondary del-meal">${esc(t('undo'))}</button>
      </div>`;
  }
  return `<div class="logged-meal" data-id="${esc(m.id)}">
      ${m.photo ? `<img class="thumb" src="${blobUrl(m.photo)}" alt="">` : `<span class="thumb tick">${icon('check')}</span>`}
      <div class="grow"><b>${esc(m.name)}</b><div class="small muted">${esc(mealLine(m.totals))}</div></div>
      <button class="icon-btn del-meal" aria-label="${esc(t('delete'))}">${icon('x')}</button>
    </div>`;
}

function renderTodayNutrition(nutrition, meals) {
  const card = document.getElementById('nutrition-card');
  const eaten = sumMacros(meals.map((m) => m.totals));
  const planMeals = nutrition?.meals || [];
  const planned = planMeals
    .map((pm, i) => {
      const logged = meals.filter((m) => m.planIndex === i);
      const head = `<div class="meal-head"><b>${esc(pm.name)}</b>${pm.time ? `<span class="muted small">${esc(pm.time)}</span>` : ''}</div>
        <div class="small muted">${esc(pm.items.join(' · '))}</div>
        <div class="small">${esc(mealLine(pm))}</div>`;
      const actions = logged.length
        ? logged.map(loggedMealHtml).join('')
        : `<div class="row-actions">
             <button class="btn small ate" data-i="${i}">${icon('check')} ${esc(t('ateAsPlanned'))}</button>
             <a class="btn small secondary" href="#meals?plan=${i}">${icon('camera')} ${esc(t('snap'))}</a>
           </div>`;
      return `<div class="planned-meal ${logged.length ? 'is-logged' : ''}">${head}${actions}</div>`;
    })
    .join('');
  const extra = meals.filter((m) => m.planIndex == null || m.planIndex >= planMeals.length);

  card.innerHTML = `
    <h2>${esc(t('todayMeals'))}</h2>
    ${macroBars(eaten, nutrition)}
    ${nutrition ? planned : `<p class="muted">${esc(t('noNutritionPlan'))} <a href="#plan">${esc(t('loadPlan'))}</a></p>`}
    ${extra.length ? `<h3 class="sub">${esc(t('extraMeals'))}</h3>${extra.map(loggedMealHtml).join('')}` : ''}
    <a class="btn block" href="#meals">${icon('camera')} ${esc(t('logMealPhoto'))}</a>`;

  card.querySelectorAll('.ate').forEach((b) =>
    b.addEventListener('click', async () => {
      const pm = planMeals[+b.dataset.i];
      await db.put('meals', {
        id: crypto.randomUUID(),
        date: isoDate(),
        createdAt: Date.now(),
        planIndex: +b.dataset.i,
        name: pm.name,
        source: 'plan',
        items: [],
        totals: { calories: pm.calories, protein: pm.protein, carbs: pm.carbs, fat: pm.fat },
        photo: null,
      });
      askPersist();
      rerender();
    }),
  );
  bindDeleteMeal(card);
}

function bindDeleteMeal(root) {
  root.querySelectorAll('.del-meal').forEach((b) =>
    b.addEventListener('click', async () => {
      const row = b.closest('.logged-meal');
      if (!row.classList.contains('as-planned') && !confirm(t('confirmDelete'))) return;
      await db.del('meals', row.dataset.id);
      rerender();
    }),
  );
}

// ---------- Meals ----------

async function renderMeals(params) {
  const date = isoDate();
  const plan = await getPlan();
  const planMeals = plan.nutrition?.meals || [];
  const meals = (await db.byDate('meals', date)).sort((a, b) => a.createdAt - b.createdAt);
  const pre = params.get('plan');
  const loggedIdx = new Set(meals.map((m) => m.planIndex));

  main.innerHTML = `
    <header class="page-head"><h1>${esc(t('mealPhotoTitle'))}</h1></header>
    <section class="card">
      ${photoPicker('meal-file', t('takePhoto'), 'capture="environment"')}
      ${planMeals.length ? `<label class="field"><span>${esc(t('forMeal'))}</span>
        <select id="meal-plan">
          <option value="">${esc(t('notPlanned'))}</option>
          ${planMeals.map((m, i) => `<option value="${i}" ${String(i) === pre ? 'selected' : ''}>${esc(m.name)}${loggedIdx.has(i) ? ' ✓' : ''}</option>`).join('')}
        </select></label>` : ''}
      <label class="field"><span>${esc(t('hintLabel'))}</span>
        <input id="meal-hint" type="text" placeholder="${esc(t('hintPlaceholder'))}"></label>
      <div class="row-actions">
        <button class="btn primary" id="meal-analyze" disabled>${esc(t('analyze'))}</button>
        <button class="btn secondary" id="meal-manual">${esc(t('manual'))}</button>
      </div>
      <div id="meal-result"></div>
    </section>
    <section class="card">
      <h2>${esc(t('mealsLoggedToday'))}</h2>
      ${meals.length ? meals.map(loggedMealHtml).join('') : `<p class="muted">${esc(t('noMealsYet'))}</p>`}
      ${macroBars(sumMacros(meals.map((m) => m.totals)), plan.nutrition)}
    </section>`;
  bindDeleteMeal(main);

  let photo = null;
  const analyzeBtn = document.getElementById('meal-analyze');
  bindPicker('meal-file', (blob) => {
    photo = blob;
    analyzeBtn.disabled = false;
  });
  const selectedPlan = () => {
    const v = document.getElementById('meal-plan')?.value;
    return v === '' || v == null ? null : +v;
  };

  analyzeBtn.addEventListener('click', () =>
    busy(analyzeBtn, t('analyzing'), async () => {
      const pi = selectedPlan();
      try {
        const result = await ai.analyzeMeal(await blobToB64(photo), {
          hint: document.getElementById('meal-hint').value.trim(),
          planned: pi == null ? null : planMeals[pi],
          lang: settings.lang,
        });
        showMealEditor(result, photo, planMeals);
      } catch (e) {
        toast(aiErrorText(e, 'errUnusableMeal'), true);
      }
    }),
  );
  document.getElementById('meal-manual').addEventListener('click', () =>
    showMealEditor({ name: '', note: '', items: [{ name: '', grams: 0, calories: 0, protein: 0, carbs: 0, fat: 0 }] }, photo, planMeals),
  );
}

function showMealEditor(result, photo, planMeals) {
  const box = document.getElementById('meal-result');
  const cols = ['grams', 'calories', 'protein', 'carbs', 'fat'];
  const head = [t('g'), t('kcal'), t('proteinShort'), t('carbsShort'), t('fatShort')];
  const rowHtml = (it) => `<tr>
      <td><input class="i-name" value="${esc(it.name)}" placeholder="${esc(t('food'))}"></td>
      ${cols.map((c) => `<td><input class="i-${c}" type="number" inputmode="decimal" min="0" value="${it[c] || ''}"></td>`).join('')}
      <td><button class="icon-btn del-row" aria-label="${esc(t('delete'))}">${icon('x')}</button></td>
    </tr>`;

  box.innerHTML = `
    <div class="editor">
      <label class="field"><span>${esc(t('mealName'))}</span><input id="meal-name" value="${esc(result.name)}"></label>
      ${result.note ? `<p class="muted small">${esc(result.note)}</p>` : ''}
      <div class="table-wrap"><table class="items">
        <thead><tr><th>${esc(t('food'))}</th>${head.map((h) => `<th>${esc(h)}</th>`).join('')}<th></th></tr></thead>
        <tbody>${result.items.map(rowHtml).join('')}</tbody>
      </table></div>
      <button class="btn small secondary" id="add-row">${icon('plus')} ${esc(t('addRow'))}</button>
      <div id="meal-totals" class="totals"></div>
      <div class="row-actions">
        <button class="btn primary" id="meal-save">${esc(t('save'))}</button>
        <button class="btn secondary" id="meal-cancel">${esc(t('cancel'))}</button>
      </div>
    </div>`;

  const tbody = box.querySelector('tbody');
  const readItems = () =>
    [...tbody.querySelectorAll('tr')]
      .map((tr) => {
        const it = { name: tr.querySelector('.i-name').value.trim() };
        for (const c of cols) it[c] = Math.round(num(tr.querySelector('.i-' + c).value));
        return it;
      })
      .filter((it) => it.name || it.calories);
  const update = () => {
    const tot = sumMacros(readItems());
    const pi = document.getElementById('meal-plan')?.value;
    const pm = pi ? planMeals[+pi] : null;
    let vs = '';
    if (pm) {
      const d = (k) => {
        const x = Math.round(tot[k] - pm[k]);
        return (x > 0 ? '+' : '') + x;
      };
      vs = `<div class="small muted">${esc(t('vsPlan'))} (${esc(pm.name)}): ${d('calories')} ${esc(t('kcal'))} · ${esc(t('proteinShort'))} ${d('protein')}</div>`;
    }
    document.getElementById('meal-totals').innerHTML = `<b>${esc(t('total'))}: ${esc(mealLine(tot))}</b>${vs}`;
  };
  tbody.addEventListener('input', update);
  tbody.addEventListener('click', (e) => {
    const b = e.target.closest('.del-row');
    if (b) {
      b.closest('tr').remove();
      update();
    }
  });
  document.getElementById('meal-plan')?.addEventListener('change', update);
  document.getElementById('add-row').addEventListener('click', () => {
    tbody.insertAdjacentHTML('beforeend', rowHtml({ name: '', grams: 0, calories: 0, protein: 0, carbs: 0, fat: 0 }));
    tbody.lastElementChild.querySelector('input').focus();
  });
  document.getElementById('meal-cancel').addEventListener('click', () => (box.innerHTML = ''));
  document.getElementById('meal-save').addEventListener('click', async () => {
    const items = readItems();
    if (!items.length) return;
    const pi = document.getElementById('meal-plan')?.value;
    const planIndex = pi ? +pi : null;
    await db.put('meals', {
      id: crypto.randomUUID(),
      date: isoDate(),
      createdAt: Date.now(),
      planIndex,
      name: document.getElementById('meal-name').value.trim() || (planIndex != null ? planMeals[planIndex].name : t('navMeals')),
      source: photo ? 'photo' : 'manual',
      items,
      totals: sumMacros(items),
      photo: photo ? await downscale(photo, 480, 0.75) : null,
    });
    askPersist();
    toast(t('saved'));
    location.hash = '#today';
  });
  update();
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- Progress ----------

const sortScans = (list) => list.sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1));

function scanResultHtml(s) {
  const lean = s.weight ? Math.round(s.weight * (1 - s.bf / 100) * 10) / 10 : null;
  const fatKg = s.weight ? Math.round((s.weight - lean) * 10) / 10 : null;
  return `<div class="scan-result">
      <div class="big-stat"><span class="value">${fmt(s.bf)}%</span><span class="label">${esc(t('bodyFat'))}
        <small class="muted">${esc(t('range'))} ${fmt(s.low)}–${fmt(s.high)}%</small></span></div>
      <div class="stat-row">
        <div><small class="muted">${esc(t('muscularity'))}</small><b>${s.muscularity}/5</b></div>
        <div><small class="muted">${esc(t('confidence'))}</small><b>${esc(t('conf')[s.confidence] || s.confidence)}</b></div>
        ${s.weight ? `<div><small class="muted">${esc(t('fatMass'))}</small><b>${fmt(fatKg)} ${esc(t('kg'))}</b></div>
        <div><small class="muted">${esc(t('leanMass'))}</small><b>${fmt(lean)} ${esc(t('kg'))}</b></div>` : ''}
      </div>
      <p>${esc(s.summary)}</p>
      ${s.regions?.length ? `<ul class="regions">${s.regions.map((r) => `<li><b>${esc(r.area)}</b> ${esc(r.note)}</li>`).join('')}</ul>` : ''}
      ${s.comparison ? `<div class="comparison"><b>${esc(t('changes'))}</b><p>${esc(s.comparison)}</p></div>` : ''}
    </div>`;
}

function trendChart(scans) {
  if (scans.length < 2) return '';
  const W = 320, H = 150, P = 28;
  let times = scans.map((s) => new Date(s.date + 'T12:00:00').getTime());
  // All on one day (e.g. a retake): spread the points evenly instead of stacking them.
  if (times[0] === times[times.length - 1]) times = times.map((_, i) => i);
  const t0 = times[0], t1 = times[times.length - 1];
  const lo = Math.floor(Math.min(...scans.map((s) => s.low)) - 1);
  const hi = Math.ceil(Math.max(...scans.map((s) => s.high)) + 1);
  const x = (tm) => P + ((tm - t0) / Math.max(1, t1 - t0)) * (W - 2 * P);
  const y = (v) => H - P + 10 - ((v - lo) / Math.max(1, hi - lo)) * (H - 2 * P);
  const band =
    scans.map((s, i) => `${x(times[i])},${y(s.high)}`).join(' ') + ' ' +
    scans.map((s, i) => `${x(times[i])},${y(s.low)}`).reverse().join(' ');
  const line = scans.map((s, i) => `${x(times[i])},${y(s.bf)}`).join(' ');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('trend'))}" dir="ltr">
      <line x1="${P}" y1="${y(lo)}" x2="${W - P}" y2="${y(lo)}" class="axis"/>
      <text x="4" y="${y(hi) + 4}" class="tick">${hi}%</text><text x="4" y="${y(lo) + 4}" class="tick">${lo}%</text>
      <polygon points="${band}" class="band"/>
      <polyline points="${line}" class="line"/>
      ${scans.map((s, i) => `<circle cx="${x(times[i])}" cy="${y(s.bf)}" r="4" class="dot"/>`).join('')}
      <text x="${P}" y="${H - 4}" class="tick">${esc(fmtDate(scans[0].date, { day: 'numeric', month: 'short' }))}</text>
      <text x="${W - P}" y="${H - 4}" class="tick" text-anchor="end">${esc(fmtDate(scans[scans.length - 1].date, { day: 'numeric', month: 'short' }))}</text>
    </svg>`;
}

async function renderProgress() {
  const scans = sortScans(await db.all('progress'));
  const p = settings.profile;
  const needProfile = !p.sex || !p.age || !p.height;
  const lastWeight = [...scans].reverse().find((s) => s.weight)?.weight || '';

  main.innerHTML = `
    <header class="page-head"><h1>${esc(t('progressTitle'))}</h1></header>
    ${needProfile ? `<section class="card">${profileForm(t('profileNeeded'))}</section>` : ''}
    <section class="card">
      <h2>${esc(t('newCheckin'))}</h2>
      <p class="muted small">${esc(t('checkinHint'))}</p>
      <div class="photo-pair">
        ${photoPicker('front-file', t('front'))}
        ${photoPicker('side-file', t('side'))}
      </div>
      <label class="field"><span>${esc(t('weightToday'))}</span>
        <input id="checkin-weight" type="number" inputmode="decimal" step="0.1" min="0" value="${esc(lastWeight)}"></label>
      <button class="btn primary block" id="checkin-analyze">${esc(t('analyze'))}</button>
      <div id="checkin-result"></div>
    </section>
    ${scans.length ? '' : `<p class="muted center">${esc(t('noCheckins'))}</p>`}
    ${scans.length >= 2 ? `<section class="card"><h2>${esc(t('trend'))}</h2>${trendChart(scans)}</section>` : ''}
    ${scans.length >= 2 ? `<section class="card" id="compare-card"></section>` : ''}
    ${scans.length ? `<section class="card"><h2>${esc(t('allCheckins'))}</h2>
      ${[...scans].reverse().map((s) => `<details class="scan" data-id="${esc(s.id)}">
          <summary><span>${esc(fmtDate(s.date, { day: 'numeric', month: 'short', year: 'numeric' }))}</span>
            <b>${fmt(s.bf)}%</b>${s.weight ? `<span class="muted">${fmt(s.weight)} ${esc(t('kg'))}</span>` : ''}</summary>
          <div class="photo-pair">
            <img src="${blobUrl(s.front)}" alt="${esc(t('front'))}"><img src="${blobUrl(s.side)}" alt="${esc(t('side'))}">
          </div>
          ${scanResultHtml(s)}
          <button class="btn small danger del-scan">${esc(t('delete'))}</button>
        </details>`).join('')}
      <p class="muted small">${esc(t('estimateNote'))}</p></section>` : ''}`;

  if (needProfile) bindProfileForm(rerender);
  if (scans.length >= 2) renderCompare(scans);

  main.querySelectorAll('.del-scan').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm(t('confirmDelete'))) return;
      await db.del('progress', b.closest('.scan').dataset.id);
      rerender();
    }),
  );

  let front = null, side = null;
  bindPicker('front-file', (b) => (front = b), 1024);
  bindPicker('side-file', (b) => (side = b), 1024);
  const btn = document.getElementById('checkin-analyze');
  btn.addEventListener('click', () => {
    if (!front || !side) return toast(t('needBothPhotos'), true);
    busy(btn, t('analyzing'), async () => {
      const weight = num(document.getElementById('checkin-weight').value) || null;
      const prev = scans[scans.length - 1];
      try {
        const est = await ai.analyzeBody({
          frontB64: await blobToB64(front),
          sideB64: await blobToB64(side),
          previous: prev ? { date: prev.date, bf: prev.bf, weight: prev.weight, frontB64: await blobToB64(prev.front), sideB64: await blobToB64(prev.side) } : null,
          profile: settings.profile,
          weight,
          lang: settings.lang,
        });
        const scan = { id: crypto.randomUUID(), date: isoDate(), createdAt: Date.now(), weight, front, side, ...est };
        const box = document.getElementById('checkin-result');
        box.innerHTML = `${scanResultHtml(scan)}
          <div class="row-actions"><button class="btn primary" id="scan-save">${esc(t('save'))}</button>
          <button class="btn secondary" id="scan-cancel">${esc(t('cancel'))}</button></div>`;
        document.getElementById('scan-save').addEventListener('click', async () => {
          await db.put('progress', scan);
          askPersist();
          toast(t('saved'));
          rerender();
        });
        document.getElementById('scan-cancel').addEventListener('click', () => (box.innerHTML = ''));
        box.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (e) {
        toast(aiErrorText(e, 'errUnusableBody'), true);
      }
    });
  });
}

function renderCompare(scans, a = 0, b = scans.length - 1) {
  const card = document.getElementById('compare-card');
  const opts = (sel) =>
    scans.map((s, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(fmtDate(s.date, { day: 'numeric', month: 'short', year: 'numeric' }))} · ${fmt(s.bf)}%</option>`).join('');
  const A = scans[a], B = scans[b];
  const d = (x, y, unit) => {
    if (x == null || y == null) return '';
    const v = Math.round((y - x) * 10) / 10;
    return `<span class="delta ${v < 0 ? 'down' : v > 0 ? 'up' : ''}" dir="ltr">${v > 0 ? '+' : ''}${v}${unit}</span>`;
  };
  card.innerHTML = `
    <h2>${esc(t('compare'))}</h2>
    <div class="compare-pick"><select id="cmp-a">${opts(a)}</select><select id="cmp-b">${opts(b)}</select></div>
    <div class="compare-deltas">${esc(t('bodyFat'))} ${d(A.bf, B.bf, '%')}
      ${A.weight && B.weight ? ` · ${esc(t('kg'))} ${d(A.weight, B.weight, '')}` : ''}</div>
    <div class="compare-grid">
      ${[A, B].map((s) => `<div><img src="${blobUrl(s.front)}" alt="${esc(t('front'))}"><img src="${blobUrl(s.side)}" alt="${esc(t('side'))}">
        <div class="small center">${esc(fmtDate(s.date, { day: 'numeric', month: 'short' }))} · <b>${fmt(s.bf)}%</b>${s.weight ? ` · ${fmt(s.weight)} ${esc(t('kg'))}` : ''}</div></div>`).join('')}
    </div>`;
  const onPick = () => renderCompare(scans, +document.getElementById('cmp-a').value, +document.getElementById('cmp-b').value);
  document.getElementById('cmp-a').addEventListener('change', onPick);
  document.getElementById('cmp-b').addEventListener('change', onPick);
}

function profileForm(title) {
  const p = settings.profile;
  return `<form id="profile-form" class="profile-form">
      ${title ? `<h2>${esc(title)}</h2>` : ''}
      <div class="grid3">
        <label class="field"><span>${esc(t('sex'))}</span><select name="sex">
          <option value=""></option>
          <option value="female" ${p.sex === 'female' ? 'selected' : ''}>${esc(t('female'))}</option>
          <option value="male" ${p.sex === 'male' ? 'selected' : ''}>${esc(t('male'))}</option></select></label>
        <label class="field"><span>${esc(t('age'))}</span><input name="age" type="number" inputmode="numeric" min="10" max="100" value="${p.age || ''}"></label>
        <label class="field"><span>${esc(t('heightCm'))}</span><input name="height" type="number" inputmode="numeric" min="100" max="230" value="${p.height || ''}"></label>
      </div>
      <button class="btn small" type="submit">${esc(t('save'))}</button>
    </form>`;
}

function bindProfileForm(after) {
  document.getElementById('profile-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    saveSettings({ profile: { sex: f.get('sex') || '', age: num(f.get('age')), height: num(f.get('height')) } });
    toast(t('saved'));
    after?.();
  });
}

// ---------- Plan ----------

function weekdayChips(day, di) {
  const names = t('weekdays');
  return `<div class="chips" data-day="${di}">${names
    .map((n, wd) => `<button type="button" class="chip ${day.weekdays.includes(wd) ? 'on' : ''}" data-wd="${wd}" aria-pressed="${day.weekdays.includes(wd)}">${esc(n)}</button>`)
    .join('')}</div>`;
}

function workoutPlanHtml(workout) {
  return `<p class="muted small">${esc(t('weekdaysHint'))}</p>` + workout.days
    .map((d, di) => `<div class="plan-day">
        <h3>${esc(d.name)}</h3>
        ${weekdayChips(d, di)}
        ${d.notes ? `<p class="muted small">${esc(d.notes)}</p>` : ''}
        <ol class="plan-exercises">${d.exercises.map((e) => `<li><b>${esc(e.name)}</b>
            <span class="muted">${e.sets} × ${esc(e.reps)}${e.weight ? ` · ${fmt(e.weight)} ${esc(t('kg'))}` : ''}${e.rest ? ` · ${esc(t('rest'))} ${e.rest}${esc(t('sec'))}` : ''}</span>
            ${e.notes ? `<div class="small muted">${esc(e.notes)}</div>` : ''}</li>`).join('')}</ol>
      </div>`)
    .join('');
}

function bindWeekdayChips(root, workout, onChange) {
  root.querySelectorAll('.chips').forEach((box) =>
    box.addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      const day = workout.days[+box.dataset.day];
      const wd = +chip.dataset.wd;
      day.weekdays = day.weekdays.includes(wd) ? day.weekdays.filter((x) => x !== wd) : [...day.weekdays, wd].sort();
      chip.classList.toggle('on');
      chip.setAttribute('aria-pressed', String(day.weekdays.includes(wd)));
      onChange?.();
    }),
  );
}

function nutritionPlanHtml(n) {
  const field = (k, label) =>
    `<label class="field"><span>${esc(label)}</span><input type="number" inputmode="numeric" min="0" data-target="${k}" value="${Math.round(n[k]) || ''}"></label>`;
  return `<h3>${esc(t('dailyTargets'))}</h3>
    <div class="grid4">${field('calories', t('kcal'))}${field('protein', t('protein'))}${field('carbs', t('carbs'))}${field('fat', t('fat'))}</div>
    ${n.meals.map((m) => `<div class="plan-meal"><div class="meal-head"><b>${esc(m.name)}</b>${m.time ? `<span class="muted small">${esc(m.time)}</span>` : ''}</div>
      <ul>${m.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>
      <div class="small muted">${esc(mealLine(m))}</div></div>`).join('')}
    ${n.notes ? `<p class="muted small">${esc(n.notes)}</p>` : ''}`;
}

function bindTargets(root, n, onChange) {
  root.querySelectorAll('[data-target]').forEach((inp) =>
    inp.addEventListener('change', () => {
      n[inp.dataset.target] = Math.round(num(inp.value));
      onChange?.();
    }),
  );
}

function importFormHtml(kind) {
  return `<div class="import" data-kind="${kind}">
      <p class="muted small">${esc(t('importPlan'))}</p>
      <textarea rows="7" placeholder="${esc(t('planText'))}"></textarea>
      <label class="btn small secondary file-btn">${icon('camera')} ${esc(t('planImages'))}
        <input type="file" accept="image/*" multiple hidden></label>
      <span class="files-count small muted"></span>
      <button class="btn primary block read-plan">${esc(t('readPlan'))}</button>
      <div class="preview"></div>
    </div>`;
}

async function renderPlan() {
  const plan = await getPlan();
  main.innerHTML = `
    <header class="page-head"><h1>${esc(t('navPlan'))}</h1></header>
    <section class="card" id="plan-workout"></section>
    <section class="card" id="plan-nutrition"></section>`;
  renderPlanSection('workout', plan.workout);
  renderPlanSection('nutrition', plan.nutrition);
}

function renderPlanSection(kind, data, importing = false) {
  const card = document.getElementById('plan-' + kind);
  const title = t(kind === 'workout' ? 'workoutPlan' : 'nutritionPlan');
  if (data && !importing) {
    card.innerHTML = `<div class="section-head"><h2>${esc(title)}</h2>
        <button class="btn small secondary replace">${esc(t('replacePlan'))}</button></div>
      ${kind === 'workout' ? workoutPlanHtml(data) : nutritionPlanHtml(data)}
      <button class="btn small danger remove">${esc(t('removePlan'))}</button>`;
    const persist = () => savePlan({ [kind]: data }).then(() => toast(t('saved')));
    if (kind === 'workout') bindWeekdayChips(card, data, persist);
    else bindTargets(card, data, persist);
    card.querySelector('.replace').addEventListener('click', () => renderPlanSection(kind, data, true));
    card.querySelector('.remove').addEventListener('click', async () => {
      if (!confirm(t('confirmDelete'))) return;
      await savePlan({ [kind]: null });
      renderPlanSection(kind, null);
    });
    return;
  }

  card.innerHTML = `<div class="section-head"><h2>${esc(title)}</h2>
      ${data ? `<button class="btn small secondary back">${esc(t('cancel'))}</button>` : ''}</div>
    ${importFormHtml(kind)}`;
  card.querySelector('.back')?.addEventListener('click', () => renderPlanSection(kind, data));

  const fileInput = card.querySelector('input[type=file]');
  let images = [];
  fileInput.addEventListener('change', async () => {
    images = await Promise.all([...fileInput.files].slice(0, 6).map((f) => downscale(f, 1600, 0.85)));
    card.querySelector('.files-count').textContent = images.length ? `${images.length} 📎` : '';
  });
  const readBtn = card.querySelector('.read-plan');
  readBtn.addEventListener('click', () => {
    const text = card.querySelector('textarea').value;
    if (!text.trim() && !images.length) return;
    busy(readBtn, t('readingPlan'), async () => {
      try {
        const b64 = await Promise.all(images.map(blobToB64));
        const parsed =
          kind === 'workout'
            ? await ai.parseWorkoutPlan(text, b64, settings.lang)
            : await ai.parseNutritionPlan(text, b64, settings.lang);
        parsed.source = text.trim().slice(0, 20000);
        parsed.importedAt = Date.now();
        const preview = card.querySelector('.preview');
        preview.innerHTML = `<p class="notice">${esc(t('checkPlan'))}</p>
          ${kind === 'workout' ? workoutPlanHtml(parsed) : nutritionPlanHtml(parsed)}
          <button class="btn primary block save-plan">${esc(t('save'))}</button>`;
        if (kind === 'workout') bindWeekdayChips(preview, parsed);
        else bindTargets(preview, parsed);
        preview.querySelector('.save-plan').addEventListener('click', async () => {
          await savePlan({ [kind]: parsed });
          toast(t('saved'));
          renderPlanSection(kind, parsed);
        });
        preview.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (e) {
        toast(aiErrorText(e, 'errUnusablePlan'), true);
      }
    });
  });
}

// ---------- History ----------

async function renderHistory() {
  const plan = await getPlan();
  const [workouts, meals, scans] = await Promise.all([db.all('workouts'), db.all('meals'), db.all('progress')]);
  const byDate = new Map();
  const at = (d) => byDate.get(d) || byDate.set(d, { workouts: [], meals: [], scans: [] }).get(d);
  workouts.filter((w) => doneSets(w) > 0).forEach((w) => at(w.date).workouts.push(w));
  meals.forEach((m) => at(m.date).meals.push(m));
  scans.forEach((s) => at(s.date).scans.push(s));
  const dates = [...byDate.keys()].sort().reverse();
  const target = plan.nutrition;

  main.innerHTML = `
    <header class="page-head"><h1>${esc(t('historyTitle'))}</h1></header>
    ${dates.length ? '' : `<p class="muted center">${esc(t('noHistory'))}</p>`}
    ${dates.map((d) => {
      const e = byDate.get(d);
      const tot = sumMacros(e.meals.map((m) => m.totals));
      return `<section class="card history-day">
        <h3>${esc(fmtDate(d))}</h3>
        ${e.workouts.map((w) => {
          const planned = plan.workout?.days?.[w.dayIndex]?.exercises?.reduce((a, x) => a + x.sets, 0);
          return `<div class="h-row"><span class="tag">${esc(t('workoutDone'))}</span> ${esc(w.dayName)}
            <span class="muted">· ${esc(t('setsDone', doneSets(w), planned || doneSets(w)))}</span></div>`;
        }).join('')}
        ${e.meals.length ? `<div class="h-row"><span class="tag food">${e.meals.length} ${esc(t('meals'))}</span>
          ${Math.round(tot.calories)}${target ? `/${Math.round(target.calories)}` : ''} ${esc(t('kcal'))} ·
          ${esc(t('protein'))} ${Math.round(tot.protein)}${target ? `/${Math.round(target.protein)}` : ''}${esc(t('g'))}</div>` : ''}
        ${e.scans.map((s) => `<div class="h-row"><span class="tag body">${esc(t('bodyFat'))}</span> ${fmt(s.bf)}%${s.weight ? ` · ${fmt(s.weight)} ${esc(t('kg'))}` : ''}</div>`).join('')}
      </section>`;
    }).join('')}`;
}

// ---------- Settings ----------

async function renderSettings() {
  main.innerHTML = `
    <header class="page-head"><h1>${esc(t('settings'))}</h1></header>
    <section class="card">
      <h2>${esc(t('language'))}</h2>
      <div class="segmented">
        <button data-lang="he" class="${settings.lang === 'he' ? 'on' : ''}">עברית</button>
        <button data-lang="en" class="${settings.lang === 'en' ? 'on' : ''}">English</button>
      </div>
    </section>
    <section class="card">${profileForm(t('profile'))}</section>
    <section class="card">
      <h2>${esc(t('aiPasscode'))}</h2>
      <p class="muted small">${esc(t('aiPasscodeHint'))}</p>
      <input id="passcode" type="password" autocomplete="off" value="${esc(settings.passcode)}">
    </section>
    <section class="card">
      <h2>${esc(t('backup'))}</h2>
      <p class="muted small">${esc(t('backupHint'))}</p>
      <div class="row-actions">
        <button class="btn" id="export">${esc(t('exportBackup'))}</button>
        <label class="btn secondary file-btn">${esc(t('importBackup'))}<input id="import" type="file" accept="application/json,.json" hidden></label>
      </div>
    </section>
    <section class="card"><button class="btn danger" id="erase">${esc(t('eraseAll'))}</button></section>`;

  main.querySelectorAll('[data-lang]').forEach((b) =>
    b.addEventListener('click', () => {
      setLang(b.dataset.lang);
      renderShell();
      rerender();
    }),
  );
  bindProfileForm();
  document.getElementById('passcode').addEventListener('change', (e) => {
    saveSettings({ passcode: e.target.value.trim() });
    toast(t('saved'));
  });
  document.getElementById('export').addEventListener('click', exportBackup);
  document.getElementById('import').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file || !confirm(t('importConfirm'))) return;
    try {
      await importBackup(JSON.parse(await file.text()));
      toast(t('importDone'));
      renderShell();
      rerender();
    } catch (err) {
      toast(String(err.message || err), true);
    }
  });
  document.getElementById('erase').addEventListener('click', async () => {
    if (!confirm(t('eraseConfirm'))) return;
    for (const s of db.STORES) await db.clear(s);
    await db.kvDel('plan');
    toast(t('saved'));
  });
}

async function exportBackup() {
  const [workouts, meals, progress] = await Promise.all([db.all('workouts'), db.all('meals'), db.all('progress')]);
  const data = {
    app: 'coach-talya',
    version: 1,
    exportedAt: new Date().toISOString(),
    plan: await getPlan(),
    profile: settings.profile,
    lang: settings.lang,
    workouts,
    meals: await Promise.all(meals.map(async (m) => ({ ...m, photo: m.photo ? await blobToDataUrl(m.photo) : null }))),
    progress: await Promise.all(progress.map(async (s) => ({ ...s, front: await blobToDataUrl(s.front), side: await blobToDataUrl(s.side) }))),
  };
  const a = document.createElement('a');
  a.href = blobUrl(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `coach-talya-${isoDate()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function importBackup(data) {
  if (data?.app !== 'coach-talya') throw new Error('Not a Coach Talya backup');
  const meals = await Promise.all((data.meals || []).map(async (m) => ({ ...m, photo: m.photo ? await dataUrlToBlob(m.photo) : null })));
  const progress = await Promise.all((data.progress || []).map(async (s) => ({ ...s, front: await dataUrlToBlob(s.front), side: await dataUrlToBlob(s.side) })));
  for (const s of db.STORES) await db.clear(s);
  for (const w of data.workouts || []) await db.put('workouts', w);
  for (const m of meals) await db.put('meals', m);
  for (const s of progress) await db.put('progress', s);
  await db.kvSet('plan', data.plan || {});
  saveSettings({ profile: { ...settings.profile, ...(data.profile || {}) }, ...(data.lang ? { lang: data.lang } : {}) });
}

// ---------- start ----------

renderShell();
window.addEventListener('hashchange', route);
route();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
