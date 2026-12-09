const CACHE_NAME = 'runtracker-shell-v8';

const APP_SHELL_URLS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './gps-engine.js',
  './step-counter.js',
  './interval-guide.js',
  './workout-manager.js',
  './audio-manager.js',
  './storage-manager.js',
  './manifest.webmanifest',
  './icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never bulk-cache OpenStreetMap tiles (respect OSM Tile Usage Policy)
  if (url.hostname.includes('tile.openstreetmap.org')) {
    return;
  }

  // Cache-first + background refresh for Remix Icon CDN assets
  if (url.hostname === 'cdn.jsdelivr.net') {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(request).then((cached) => {
          const networkPromise = fetch(request)
            .then((response) => {
              if (response && response.ok) {
                cache.put(request, response.clone());
              }
              return response;
            })
            .catch(() => cached);
          return cached || networkPromise;
        })
      )
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Stale-while-revalidate for local app shell files
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(request).then((cached) => {
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkPromise;
      })
    )
  );
});
