const APP_CACHE = 'solyield-app-v2';
const MODEL_CACHE = 'solyield-models-v2';

const APP_SHELL = ['/', '/index.html'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== APP_CACHE && k !== MODEL_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') {
    return;
  }

  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return;
  }

  const isSameOrigin = url.origin === self.location.origin;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(APP_CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('/index.html')))
    );
    return;
  }

  const targetCache = isSameOrigin ? APP_CACHE : MODEL_CACHE;

  event.respondWith(
    caches.open(targetCache).then((cache) =>
      cache.match(req).then((cached) => {
        if (cached) {
          return cached;
        }
        return fetch(req).then((res) => {
          const ct = res.headers.get('content-type') || '';
          const skipHtmlFallback =
            !url.pathname.endsWith('.html') &&
            url.pathname !== '/' &&
            ct.includes('text/html');
          if (res && (res.ok || res.type === 'opaque') && !skipHtmlFallback) {
            cache.put(req, res.clone());
          }
          return res;
        });
      })
    )
  );
});
