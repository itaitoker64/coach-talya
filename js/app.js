import * as data from './data.js';
import { ctx, refreshBundle, canEditProgram } from './ctx.js';
import { settings, saveSettings, isoDate } from './state.js';
import { t, applyLang } from './i18n.js';
import { main, esc, icon, releaseUrls, errorText } from './ui.js';
import { renderToday } from './screens/today.js';
import { renderTraining, renderPlanWorkout, renderExercises, renderExercise } from './screens/training.js';
import { renderSession } from './screens/session.js';
import { renderNutrition } from './screens/nutrition.js';
import { renderRecipes, renderRecipe, renderRecipeEdit } from './screens/recipes.js';
import { renderMealPrep, renderShopping, renderPrepPlan, renderLists } from './screens/mealprep.js';
import { renderTools } from './screens/tools.js';
import { renderGuides } from './screens/guides.js';
import { renderFuel, renderLearn, renderPractical } from './screens/fuel-learn.js';
import { renderProgress, renderJourney } from './screens/progress.js';
import { renderTrainingAnalytics, renderRunningAnalytics } from './screens/analytics.js';
import { renderMobility } from './screens/mobility.js';
import { renderChallenges, renderChallengeEdit } from './screens/challenges.js';
import { renderCheckin } from './screens/checkin.js';
import { backgroundGarminSync } from './screens/watch.js';
import { renderProfile, renderWelcome, renderAuth } from './screens/profile.js';
import { renderCoach, renderNoAthlete } from './screens/coach.js';
import { QUICK, runQuick } from './quick.js';

const ROUTES = {
  today: renderToday,
  training: renderTraining,
  'plan-workout': renderPlanWorkout,
  exercises: renderExercises,
  exercise: renderExercise,
  workout: renderSession,
  nutrition: renderNutrition,
  recipes: renderRecipes,
  recipe: renderRecipe,
  'recipe-edit': renderRecipeEdit,
  'meal-prep': renderMealPrep,
  shopping: renderShopping,
  'prep-plan': renderPrepPlan,
  lists: renderLists,
  tools: renderTools,
  guides: renderGuides,
  fuel: renderFuel,
  learn: renderLearn,
  practical: renderPractical,
  progress: renderJourney,
  'progress-details': renderProgress,
  'progress-training': renderTrainingAnalytics,
  'progress-running': renderRunningAnalytics,
  mobility: renderMobility,
  challenges: renderChallenges,
  'challenge-edit': renderChallengeEdit,
  checkin: renderCheckin,
  profile: renderProfile,
  coach: renderCoach,
};
const NAV = [
  ['today', 'navToday', 'today'],
  ['training', 'navTraining', 'training'],
  ['nutrition', 'navNutrition', 'nutrition'],
  ['progress', 'navProgress', 'progress'],
  ['profile', 'navProfile', 'profile'],
];
const TAB_OF = {
  'plan-workout': 'training', exercises: 'training', exercise: 'training', workout: 'training',
  recipes: 'nutrition', recipe: 'nutrition', 'recipe-edit': 'nutrition', 'meal-prep': 'nutrition', 'prep-plan': 'nutrition', lists: 'nutrition', shopping: 'nutrition', tools: 'nutrition', guides: 'nutrition', fuel: 'nutrition', learn: 'nutrition', practical: 'nutrition',
  'progress-details': 'progress', 'progress-training': 'progress', 'progress-running': 'progress', mobility: 'progress', challenges: 'progress', 'challenge-edit': 'progress', checkin: 'progress',
};

function renderShell(showNav = true) {
  applyLang();
  document.getElementById('app-title').textContent = t('appName');
  const nav = document.getElementById('nav');
  nav.hidden = !showNav;
  document.body.classList.toggle('no-nav', !showNav);
  const items = ctx.coach ? [['coach', 'navCoach', 'coach'], ...NAV.slice(1)] : NAV;
  nav.innerHTML = items.map(([r, label, ic]) => `<a href="#${r}" data-route="${r}">${icon(ic)}<span>${esc(t(label))}</span></a>`).join('');
}
ctx.renderShell = () => renderShell(true);

function parseHash() {
  const [name, query] = location.hash.slice(1).split('?');
  return { name: ROUTES[name] ? name : ctx.coach ? 'coach' : 'today', params: new URLSearchParams(query || '') };
}

const EDITOR_ROUTES = { 'plan-workout': '#training', exercises: '#training', exercise: '#training', 'challenge-edit': '#challenges' };

let ready = false;
let navToken = 0;
let updateReady = false; // a new version took over this page (see the end of this file)
let doneToken = 0; // the newest navigation whose screen has finished drawing
async function route(keepScroll = false) {
  if (updateReady && parseHash().name !== 'workout') return location.reload();
  if (!ready) return;
  // A tap on the home-screen quick widget (only the athlete's own app logs; a coach just lands on their screen).
  const quick = location.hash.slice(1).match(QUICK);
  if (quick) await runQuick(quick[1], { allowed: !ctx.coach && !!ctx.bundle });
  const { name, params } = parseHash();
  // Program editing belongs to the coach once one is linked; the athlete's links to these screens are hidden too.
  if (!canEditProgram() && EDITOR_ROUTES[name]) {
    location.hash = EDITOR_ROUTES[name];
    return;
  }
  releaseUrls();
  touchedSinceDraw = false;
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.route === (TAB_OF[name] || name)));
  // Moving to a screen that has to wait for the server: after a moment show that it is loading, instead of leaving
  // the previous screen up (which looks stuck). Redraws of the same screen never flash.
  const nav = ++navToken;
  const before = main().firstElementChild; // a screen that has started drawing (even partly) is left alone
  const slow = keepScroll === true ? null : setTimeout(() => {
    if (nav === navToken && main().firstElementChild === before) main().innerHTML = `<div class="loading-screen"><div class="spinner" role="status" aria-label="${esc(t('loading'))}"></div></div>`;
  }, 250);
  try {
    if (ctx.coach && !ctx.coach.current && name !== 'profile') await renderNoAthlete();
    else if (!ctx.bundle && name !== 'profile') await (ctx.coach ? renderNoAthlete() : renderWelcome());
    else await ROUTES[name](params);
  } catch (e) {
    console.error(e);
    if (nav === navToken) main().innerHTML = `<div class="card error-card">${esc(errorText(e))}</div>`;
  } finally {
    clearTimeout(slow);
  }
  if (nav !== navToken) {
    // A newer screen was asked for while this one was still loading. If that one has already been drawn, this late
    // screen has just drawn over it: draw the current one again (from what the phone already has, so it is quick).
    if (doneToken === navToken) route(true);
    return;
  }
  doneToken = nav;
  if (keepScroll !== true) window.scrollTo(0, 0);
}
ctx.rerender = () => route(true);

// Screens open with what the phone already has; when the server's answer arrives and differs, the screen is drawn
// again — unless the athlete has already started using it (a tap or typing since it was drawn), so nothing they are
// doing is wiped. Program tables also reload the program. The newer data is used on the next screen either way.
const FRESH_ROUTES = new Set(['today', 'training', 'nutrition', 'coach', 'progress', 'progress-details', 'recipes', 'meal-prep', 'lists', 'fuel', 'guides', 'learn', 'challenges']);
const PROGRAM_TABLES = new Set(['programs', 'program_phases', 'workout_templates', 'workout_blocks', 'exercise_prescriptions', 'exercises']);
let touchedSinceDraw = false;
for (const ev of ['pointerdown', 'keydown', 'input']) document.addEventListener(ev, () => { touchedSinceDraw = true; }, true);
data.onStale(async (tables) => {
  if (!ready) return;
  if ([...tables].some((tb) => PROGRAM_TABLES.has(tb))) await refreshBundle().catch(() => {});
  const { name } = parseHash();
  if (touchedSinceDraw || !FRESH_ROUTES.has(name) || document.visibilityState !== 'visible') return;
  route(true);
});

// A phone keeps the app open in the background for days. When it comes back on a new calendar day, screens that
// show "today" are drawn again, so yesterday's water, meals and workout don't stay on screen (and a tap doesn't
// log to yesterday). Screens with something being typed (a workout in progress, an editor) are left alone.
const DAY_ROUTES = new Set(['today', 'nutrition', 'training', 'coach']);
let shownDay = isoDate();
function checkNewDay() {
  if (!ready || document.visibilityState !== 'visible') return;
  const day = isoDate();
  if (day === shownDay) return;
  shownDay = day;
  const { name, params } = parseHash();
  if (!DAY_ROUTES.has(name) || params.get('d')) return;
  data.invalidate();
  route(true);
}
document.addEventListener('visibilitychange', checkNewDay);
window.addEventListener('pageshow', checkNewDay);
window.addEventListener('focus', checkNewDay);
setInterval(checkNewDay, 60000);

/** Logged in: load profile and program, then show the app. */
async function afterLogin() {
  // Profile and program load in parallel: two round trips instead of one after the other.
  data.setActing(null);
  const [profile, coaches] = await Promise.all([data.get('profiles', data.selfId()), linkedCoaches(), refreshBundle()]);
  ctx.me = profile || await data.save('profiles', { id: data.selfId(), display_name: '', role: 'athlete', lang: settings.lang, settings: {} });
  ctx.profile = ctx.me;
  if (ctx.me.lang && ctx.me.lang !== settings.lang) saveSettings({ lang: ctx.me.lang });
  ctx.coach = null;
  ctx.hasCoach = ctx.me.role !== 'coach' && coaches.length > 0;
  if (ctx.me.role === 'coach') {
    // A coach works on an athlete's data: every screen reads and writes the athlete she has open.
    // The athlete list is kept on the device so a coach can open the app without a connection.
    let ids;
    const ask = data.coachAthletes().then((fresh) => { saveSettings({ coachAthletes: fresh }); return fresh; });
    if (settings.coachAthletes?.length) {
      // The list from the last visit opens the dashboard at once; a change shows on the next opening.
      ids = settings.coachAthletes;
      ask.catch(() => {});
    } else {
      try {
        ids = await ask;
      } catch (e) {
        ids = [];
        throw e;
      }
    }
    const athletes = (await Promise.all(ids.map((id) => data.get('profiles', id)))).filter(Boolean);
    const current = athletes.find((a) => a.id === settings.athlete) || athletes[0] || null;
    ctx.coach = { athletes, current };
    if (current) {
      data.setActing(current.id);
      ctx.profile = current;
      await refreshBundle();
    } else ctx.bundle = null;
  }
  renderShell(true);
  ready = true;
  if (ctx.coach && (!location.hash || location.hash === '#today')) location.hash = '#coach';
  await route();
  showSyncState();
  if (ctx.coach) return; // the watch belongs to the athlete: only her own session syncs it
  // New watch data arrives quietly; redraw only when something changed.
  backgroundGarminSync().then((r) => {
    if (r && !r.error && (r.linked || r.sync?.counts?.activities_new || r.sync?.counts?.metrics) && !touchedSinceDraw && FRESH_ROUTES.has(parseHash().name)) ctx.rerender?.();
  });
}
ctx.afterLogin = afterLogin;

/** The athlete's coaches; the answer is kept on the device so the app opens the same way without a connection. */
async function linkedCoaches() {
  const ask = data.myCoaches().then((ids) => {
    const had = settings.hasCoach;
    saveSettings({ hasCoach: ids.length > 0 });
    if (had !== undefined && had !== ids.length > 0 && ready) { ctx.hasCoach = ctx.me?.role !== 'coach' && ids.length > 0; if (!touchedSinceDraw) route(true); }
    return ids;
  });
  // The answer from the last visit opens the app at once; the server's answer follows (and redraws if it changed).
  if (typeof settings.hasCoach === 'boolean') {
    ask.catch(() => {});
    return settings.hasCoach ? ['saved'] : [];
  }
  try {
    return await ask;
  } catch {
    return [];
  }
}

/** Coach: open another linked athlete. */
ctx.switchAthlete = async (id) => {
  const a = ctx.coach?.athletes.find((x) => x.id === id);
  if (!a) return;
  saveSettings({ athlete: id });
  ctx.coach.current = a;
  ctx.profile = a;
  data.setActing(id);
  await refreshBundle();
  location.hash = '#coach';
  await route();
};

// Connection and outbox state in the top bar (Supabase mode only): offline, changes waiting, changes refused.
async function showSyncState(st) {
  const el = document.getElementById('sync-state');
  if (!el || data.mode !== 'supabase') return;
  st ||= await data.queueState();
  const off = navigator.onLine === false;
  el.hidden = !off && !st.pending && !st.failed;
  el.className = 'sync-state' + (st.failed ? ' failed' : off ? ' off' : '');
  el.innerHTML = st.failed ? `${icon('x')}<span>${esc(t('syncFailed', st.failed))}</span>`
    : `${icon(off ? 'cloudOff' : 'sync')}<span>${esc(off ? (st.pending ? t('offlinePending', st.pending) : t('offline')) : t('syncPending', st.pending))}</span>`;
  el.onclick = async () => {
    if (st.failed) {
      if (confirm(t('syncFailedAsk'))) await data.discardFailed();
    } else data.flushOutbox();
  };
}
let lastPending = 0;
let pendingSince = 0;
data.onQueueChange((st) => {
  // Writes that waited (e.g. without a connection) have all been sent: show the server's version — unless the screen
  // is in use. Every tap goes through the outbox, so a quick send (the usual case) redraws nothing.
  if (!lastPending && st.pending) pendingSince = Date.now();
  if (lastPending && !st.pending && ready && Date.now() - pendingSince > 3000 && !touchedSinceDraw && FRESH_ROUTES.has(parseHash().name)) ctx.rerender?.();
  lastPending = st.pending;
  showSyncState(st);
});
window.addEventListener('online', () => showSyncState());
window.addEventListener('offline', () => showSyncState());

async function boot() {
  renderShell(false);
  main().innerHTML = `<div class="loading-screen"><div class="spinner"></div></div>`;
  try {
    const user = await data.init();
    data.onAuthChange((event) => {
      if (event === 'PASSWORD_RECOVERY') location.hash = '#profile?reset=1';
      if (event === 'SIGNED_OUT') location.reload();
    });
    if (!user) {
      renderAuth();
      return;
    }
    await afterLogin();
  } catch (e) {
    console.error(e);
    main().innerHTML = `<div class="card error-card">${esc(errorText(e))}</div>`;
  }
}

window.addEventListener('hashchange', () => route());
boot();

// App updates: a new deploy installs a new worker with its own cache; when it takes over, the page reloads once so it
// runs the new version whole (never a mix of two versions). Not in the middle of a workout or while typing: then the
// reload waits for the next screen change. Reloading never touches the athlete's data (IndexedDB / localStorage).
const busy = () => parseHash().name === 'workout' || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
const reloadForUpdateIfSafe = () => { if (updateReady && !busy()) location.reload(); };
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || updateReady) return; // first install: the page already runs the files the server sent
    updateReady = true;
    reloadForUpdateIfSafe();
  });
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((reg) => {
    let last = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - last > 60_000) { last = Date.now(); reg.update().catch(() => {}); }
      reloadForUpdateIfSafe();
    });
  }).catch(() => {});
}
