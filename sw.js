const CACHE_NAME = 'veer-prime-v4';
const CORE_SHELL = [
  './',
  './index.html',
  './offline-api.js',
  './nav-stability.js',
  './veer-app-v4.js',
  './index-tPJ27dZe.css',
  './core_batches.json',
  './topic_chunk_map.json'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(CORE_SHELL.map((u) => cache.add(u)))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/proxy/')) return;

  if (/\/(chunk_\d+\.json|veer-app-v4\.js|index-[^/]+\.css)$/i.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const fresh = await fetch(req);
        if (fresh && fresh.ok) cache.put(req, fresh.clone());
        return fresh;
      })
    );
    return;
  }

  event.respondWith(
    fetch(req).then((fresh) => {
      if (fresh && fresh.ok) {
        const copy = fresh.clone();
        caches.open(CACHE_NAME).then((c) => c.put(req, copy));
      }
      return fresh;
    }).catch(() => caches.match(req).then((c) => c || (req.mode === 'navigate' ? caches.match('./index.html') : new Response('Offline', { status: 503 }))))
  );
});
