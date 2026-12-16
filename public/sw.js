const CACHE_NAME = 'paceline-v13';
const AUDIO_CACHE_NAME = 'paceline-audio-v1';

const APP_SHELL_URLS = [
  '/',
  '/manifest.webmanifest',
  '/audio/manifest.json',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
];

const REMIXICON_CDN_ORIGIN = 'https://cdn.jsdelivr.net';
const REMIXICON_CDN_PREFIX = '/npm/remixicon@4.5.0/';
const REMIXICON_CSS_URL = `${REMIXICON_CDN_ORIGIN}${REMIXICON_CDN_PREFIX}fonts/remixicon.css`;
const REMIXICON_WOFF2_URL = `${REMIXICON_CDN_ORIGIN}${REMIXICON_CDN_PREFIX}fonts/remixicon.woff2`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        await cache.addAll(APP_SHELL_URLS);
        // Best-effort precache Remixicon CSS + WOFF2 font so icons render on immediate cold offline launch
        for (const assetUrl of [REMIXICON_CSS_URL, REMIXICON_WOFF2_URL]) {
          try {
            const res = await fetch(assetUrl, { mode: 'cors' });
            if (res && res.ok) await cache.put(assetUrl, res);
          } catch {
            // Non-fatal when installing offline
          }
        }
      })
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

  // Cache-first for pinned immutable Remixicon CDN CSS & fonts so icons work offline
  if (url.origin === REMIXICON_CDN_ORIGIN && url.pathname.startsWith(REMIXICON_CDN_PREFIX)) {
    event.respondWith(
      caches.match(request, { ignoreSearch: true }).then((cached) => {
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

  // Never intercept or cache backend API routes (OAuth, Strava sync) or short-link redirects
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/r/')) {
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
