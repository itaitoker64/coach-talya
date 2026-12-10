// Offline support: the app shell is cached; while online, the network is tried first so
// a new deploy reaches the phone on the next open. AI requests (/api/) are never cached.
const CACHE = 'coach-talya-v10';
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
  '/js/state.js',
  '/js/content.js',
  '/js/nutrition-logic.js',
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

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match('/index.html'))),
  );
});
