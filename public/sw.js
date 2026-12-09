const CACHE_NAME = 'paceline-v5';

const APP_SHELL_URLS = [
  '/',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
];

const REMIXICON_CDN_ORIGIN = 'https://cdn.jsdelivr.net';
const REMIXICON_CDN_PREFIX = '/npm/remixicon@4.5.0/';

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
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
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

  // Cache-first for pinned immutable Remixicon CDN CSS & fonts so icons work offline
  if (url.origin === REMIXICON_CDN_ORIGIN && url.pathname.startsWith(REMIXICON_CDN_PREFIX)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached && !(request.mode === 'cors' && cached.type === 'opaque')) {
          return cached;
        }
        return fetch(request)
          .then((response) => {
            if (response && response.ok && response.type !== 'opaque') {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached || Response.error());
      })
    );
    return;
  }

  // Only cache same-origin requests (HTML navigations + /_next/static assets + icons)
  if (url.origin !== self.location.origin) {
    return;
  }

  // Cache-first for immutable hashed Next.js static bundles
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // Stale-While-Revalidate for navigations & app shell: instant PWA cold launch + background update
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached || caches.match('/'));

      if (cached) {
        event.waitUntil(networkFetch);
        return cached;
      }
      return networkFetch;
    })
  );
});
