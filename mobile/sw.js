const CACHE = 'academic-os-mobile-shell-v12';
// The previous worker serves unversioned CSS/JS even with new HTML.
const SHELL = ['./', './index.html', './style.css?v=12', './app.mjs?v=12', './core.mjs', './finance.mjs', './statements.mjs', './reminders.mjs', './storage.mjs',
  './api.mjs', './config.js', './manifest.webmanifest', './vendor/supabase.js',
  './assets/logo.png', './assets/logo-256.png', './assets/logo-32.png'];
const urls = new Set(SHELL.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache =>
  cache.addAll(SHELL.map(path => new Request(path, { cache: 'reload' }))))));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('academic-os-mobile-shell-') && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  // Cache only application files. Auth, API responses and personal records never
  // enter the service worker cache; account data lives in the scoped IndexedDB.
  // Serve HTML and its assets from the same installed version until all tabs close.
  if (urls.has(request.url)) {
    event.respondWith(caches.match(request, { cacheName: CACHE }).then(cached => cached || fetch(request)));
  } else if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() =>
      caches.match(new URL('./index.html', self.registration.scope), { cacheName: CACHE })));
  }
});
