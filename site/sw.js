// Офлайн-режим: спершу мережа (щоб нові сценарії з'являлися одразу), а якщо інтернету немає — кеш.
const CACHE = 'interview-sim-v34';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'data/scenarios.json', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // GitHub Pages дозволяє браузеру кешувати файли 10 хв — тому завжди перепитуємо сервер (no-cache = перевірка за ETag, дешево).
  const img = e.request.destination === 'image';
  e.respondWith(
    (img ? fetch(e.request) : fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' })).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});
