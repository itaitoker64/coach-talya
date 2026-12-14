// Offline support and fast starts: the app shell is served from the cache (see fetch below).
// Bump CACHE on every deploy that changes app files. AI and Garmin requests (/api/) are never cached.
const CACHE = 'coach-talya-v49';
const SHELL = [
  '/',
  '/index.html',
  '/styles.css', '/typo-preview.css',
  '/js/app.js',
  '/js/ai.js',
  '/js/config.js',
  '/js/ctx.js',
  '/js/widget.js',
  '/js/quick.js',
  '/js/data.js',
  '/js/i18n.js',
  '/js/program.js',
  '/js/program-update.js',
  '/js/state.js',
  '/js/content.js',
  '/js/nutrition-logic.js',
  '/js/household.js',
  '/js/food-log.js',
  '/js/shopping.js',
  '/js/inspiration.js',
  '/js/screens/fuel-learn.js',
  '/data/fuel-learn.json',
  '/js/wearables.js',
  '/js/analytics.js',
  '/js/ui.js',
  '/js/screens/today.js',
  '/js/screens/training.js',
  '/js/screens/session.js',
  '/js/screens/nutrition.js',
  '/js/screens/progress.js',
  '/js/screens/profile.js',
  '/js/screens/recipes.js',
  '/js/screens/mealprep.js',
  '/js/screens/tools.js',
  '/js/screens/guides.js',
  '/js/screens/supplements.js',
  '/js/screens/watch.js',
  '/js/screens/analytics.js',
  '/js/screens/mobility.js',
  '/js/screens/challenges.js',
  '/js/screens/checkin.js',
  '/js/screens/coach.js',
  '/js/vendor/supabase.js',
  '/js/training-approved.js',
  '/data/program-hybrid-12wk.json',
  '/data/recipes.json',
  '/data/ingredients.json',
  '/data/nutrition-guides.json',
  '/data/supplements.json',
  '/data/assessments.json',
  '/data/challenges.json',
  '/data/checkin.json',
  '/data/analytics.json',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
];

// Install: fetch the whole shell fresh from the server (never from the browser's HTTP cache) into this version's cache.
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(SHELL.map((u) => fetch(new Request(u, { cache: 'reload' })).then((r) => { if (!r.ok) throw new Error(u + ' ' + r.status); return c.put(u, r); }))))
      .then(() => self.skipWaiting()),
  );
});

// Activate: delete every older version's cache, then take over open pages (the page reloads itself on the change).
// Only Cache Storage is touched: the athlete's data lives in IndexedDB and localStorage and is never cleared here.
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const SHELL_PATHS = new Set(SHELL);

// Fetch: app files come from THIS version's cache only, as installed, so a page never mixes files of two versions.
// Nothing is refreshed in the background into a version's cache: a new deploy is a new worker with a new cache.
// Same-origin files outside the shell (e.g. images) go to the network first and fall back to this version's cache.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const path = e.request.mode === 'navigate' ? '/' : url.pathname;
  e.respondWith(
    caches.open(CACHE).then(async (c) => {
      if (SHELL_PATHS.has(path) || e.request.mode === 'navigate') {
        const hit = await c.match(path === '/' && !SHELL_PATHS.has('/') ? '/index.html' : path);
        if (hit) return hit;
      }
      try {
        const res = await fetch(e.request);
        if (res.ok && !SHELL_PATHS.has(path)) c.put(e.request, res.clone());
        return res;
      } catch (err) {
        return (await c.match(url.pathname)) || (await c.match('/index.html')) || Response.error();
      }
    }),
  );
});
