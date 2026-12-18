const CACHE_NAME = 'paceline-v16';
const AUDIO_CACHE_NAME = 'paceline-audio-v1';

const APP_SHELL_URLS = [
  '/',
  '/manifest.webmanifest',
  '/audio/manifest.json',
  '/fonts/remixicon/remixicon.css',
  '/fonts/remixicon/remixicon.woff2',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png',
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
          keys
            .filter((k) => k !== CACHE_NAME && k !== AUDIO_CACHE_NAME)
            .map((k) => caches.delete(k))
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

  // Only cache same-origin requests (HTML navigations + /_next/static assets + icons + local fonts)
  if (url.origin !== self.location.origin) {
    return;
  }

  // Never intercept or cache backend API routes (OAuth, Strava sync, Ops), private ops portal, or short-link redirects
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/r/') || url.pathname.startsWith('/ops/')) {
    return;
  }

  // Cache-first for offline neural MP3 voice packs in a dedicated cache preserved across app deploys
  if (url.pathname.startsWith('/audio/') && url.pathname.endsWith('.mp3')) {
    event.respondWith(
      caches.open(AUDIO_CACHE_NAME).then((audioCache) =>
        audioCache.match(request).then((cached) => {
          if (cached) return cached;
          return fetch(request)
            .then((response) => {
              if (response && response.status === 200 && response.type === 'basic') {
                const copy = response.clone();
                event.waitUntil(audioCache.put(request, copy));
              }
              return response;
            })
            .catch(() => Response.error());
        })
      )
    );
    return;
  }

  // Cache-first for immutable hashed Next.js static bundles
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request)
          .then((response) => {
            if (response && response.status === 200 && response.type === 'basic') {
              const copy = response.clone();
              event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)));
            }
            return response;
          })
          .catch(() => Response.error());
      })
    );
    return;
  }

  // Network-First with cache fallback for HTML navigations to prevent ChunkLoadError after deployments,
  // and Stale-While-Revalidate for other same-origin assets.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then((c) => c || caches.match('/')))
    );
    return;
  }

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
        .catch(() => cached || Response.error());

      if (cached) {
        event.waitUntil(networkFetch);
        return cached;
      }
      return networkFetch;
    })
  );
});
