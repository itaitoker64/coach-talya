import * as data from './data.js';
import { ctx, refreshBundle } from './ctx.js';
import { settings, saveSettings } from './state.js';
import { t, applyLang } from './i18n.js';
import { main, esc, icon, releaseUrls, errorText } from './ui.js';
import { renderToday } from './screens/today.js';
import { renderTraining, renderPlanWorkout, renderExercises, renderExercise } from './screens/training.js';
import { renderSession } from './screens/session.js';
import { renderNutrition } from './screens/nutrition.js';
import { renderRecipes, renderRecipe, renderRecipeEdit } from './screens/recipes.js';
import { renderMealPrep, renderShopping } from './screens/mealprep.js';
import { renderTools } from './screens/tools.js';
import { renderGuides } from './screens/guides.js';
import { renderProgress } from './screens/progress.js';
import { renderTrainingAnalytics, renderRunningAnalytics } from './screens/analytics.js';
import { renderMobility } from './screens/mobility.js';
import { renderChallenges, renderChallengeEdit } from './screens/challenges.js';
import { renderCheckin } from './screens/checkin.js';
import { backgroundGarminSync } from './screens/watch.js';
import { renderProfile, renderWelcome, renderAuth } from './screens/profile.js';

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
  tools: renderTools,
  guides: renderGuides,
  progress: renderProgress,
  'progress-training': renderTrainingAnalytics,
  'progress-running': renderRunningAnalytics,
  mobility: renderMobility,
  challenges: renderChallenges,
  'challenge-edit': renderChallengeEdit,
  checkin: renderCheckin,
  profile: renderProfile,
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
  recipes: 'nutrition', recipe: 'nutrition', 'recipe-edit': 'nutrition', 'meal-prep': 'nutrition', shopping: 'nutrition', tools: 'nutrition', guides: 'nutrition',
  'progress-training': 'progress', 'progress-running': 'progress', mobility: 'progress', challenges: 'progress', 'challenge-edit': 'progress', checkin: 'progress',
};

function renderShell(showNav = true) {
  applyLang();
  document.getElementById('app-title').textContent = t('appName');
  const nav = document.getElementById('nav');
  nav.hidden = !showNav;
  document.body.classList.toggle('no-nav', !showNav);
  nav.innerHTML = NAV.map(([r, label, ic]) => `<a href="#${r}" data-route="${r}">${icon(ic)}<span>${esc(t(label))}</span></a>`).join('');
}
ctx.renderShell = () => renderShell(true);

function parseHash() {
  const [name, query] = location.hash.slice(1).split('?');
  return { name: ROUTES[name] ? name : 'today', params: new URLSearchParams(query || '') };
}

let ready = false;
async function route(keepScroll = false) {
  if (!ready) return;
  const { name, params } = parseHash();
  releaseUrls();
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.route === (TAB_OF[name] || name)));
  try {
    if (!ctx.bundle && name !== 'profile') await renderWelcome();
    else await ROUTES[name](params);
  } catch (e) {
    console.error(e);
    main().innerHTML = `<div class="card error-card">${esc(errorText(e))}</div>`;
  }
  if (keepScroll !== true) window.scrollTo(0, 0);
}
ctx.rerender = () => route(true);

/** Logged in: load profile and program, then show the app. */
async function afterLogin() {
  // Profile and program load in parallel: two round trips instead of one after the other.
  const [profile] = await Promise.all([data.get('profiles', data.userId()), refreshBundle()]);
  ctx.profile = profile || await data.save('profiles', { id: data.userId(), display_name: '', role: 'athlete', lang: settings.lang, settings: {} });
  if (ctx.profile.lang && ctx.profile.lang !== settings.lang) saveSettings({ lang: ctx.profile.lang });
  renderShell(true);
  ready = true;
  await route();
  // New watch data arrives quietly; redraw only when something changed.
  backgroundGarminSync().then((r) => {
    if (r && !r.error && (r.linked || r.sync?.counts?.activities_new || r.sync?.counts?.metrics)) ctx.rerender?.();
  });
}
ctx.afterLogin = afterLogin;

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

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
