// Offline support and fast starts: the app shell is served from the cache (see fetch below).
// Bump CACHE on every deploy that changes app files. AI and Garmin requests (/api/) are never cached.
const CACHE = 'coach-talya-v35';
const SHELL = [
  '/',
  '/index.html',
  '/styles.css',
  '/js/app.js',
  '/js/ai.js',
  '/js/config.js',
  '/js/ctx.js',
  '/js/data.js',
  '/js/i18n.js',
  '/js/program.js',
  '/js/program-update.js',
  '/js/state.js',
  '/js/content.js',
  '/js/nutrition-logic.js',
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

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// App files: answer from the cache at once and refresh the cached copy in the background, so opening the app does
// not wait for ~45 files over the phone's network. A new deploy (new CACHE name) is fetched whole by the new
// worker at install and used from the next open; files outside SHELL are still refreshed on every use.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const network = fetch(e.request).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
    }
    return res;
  });
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => {
      if (hit) {
        e.waitUntil(network.catch(() => {}));
        return hit;
      }
      return network.catch(() => caches.match('/index.html'));
    }),
  );
});
