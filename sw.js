/* ============================================================
   খাlLaas service worker
   ------------------------------------------------------------
   App-shell precache + runtime caching for CDN assets.
   Mapbox tiles/styles and API requests always go to the network
   (live data must not be cached as if it were static).
   ============================================================ */
// Bump CACHE_VERSION on each release. ASSET_V must match the ?v= used in index.html.
const CACHE_VERSION = 'v26';
const ASSET_V = '77';
const SHELL_CACHE = 'khalas-shell-' + CACHE_VERSION;
const RUNTIME_CACHE = 'khalas-runtime-' + CACHE_VERSION;

const v = (path) => `${path}?v=${ASSET_V}`;
const SHELL_FILES = [
  './',
  './index.html',
  './manifest.json',
  v('./assets/css/tailwind.css'),
  v('./assets/css/styles.css'),
  v('./assets/css/ad-wall.css'),
  ...[
    'config', 'i18n', 'store', 'db', 'map-engine', 'theme', 'auth', 'map', 'directions', 'filters',
    'booking', 'delivery', 'community', 'gallery', 'status', 'reviews', 'qr', 'crowdsource', 'pwa',
    'spot-modal', 'app', 'ad-wall'
  ].map((n) => v(`./assets/js/${n}.js`)),
  './assets/images/icons/icon-192.png',
  './assets/images/icons/icon-512.png',
  './assets/images/icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => Promise.all(SHELL_FILES.map((url) =>
        cache.add(url).catch((err) => console.warn('[SW] Skipped precache of', url, err))
      )))
      .then(() => self.skipWaiting())
      .catch((err) => {
        console.warn('[SW] Precache incomplete:', err);
        return self.skipWaiting();
      })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

function isLiveHost(hostname) {
  return hostname.includes('mapbox.com') ||
    hostname.includes('mapbox.cn') ||
    hostname.includes('tiles');
}

function isCdnHost(hostname) {
  return hostname.includes('cdn.jsdelivr.net') ||
    hostname.includes('cdnjs.cloudflare.com') ||
    hostname.includes('fonts.googleapis.com') ||
    hostname.includes('fonts.gstatic.com') ||
    hostname.includes('images.unsplash.com') ||
    hostname.includes('api.mapbox.com');
}

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const cache = await caches.open(SHELL_CACHE);
      cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    return (await caches.match('./index.html', { ignoreSearch: true })) ||
      (await caches.match('./')) ||
      new Response('Offline — open খাlLaas once while online to cache the app.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
  }
}

async function staleWhileRevalidate(request) {
  // On localhost / 127.0.0.1, always fetch fresh from network to prevent dev staleness
  if (self.location.hostname === '127.0.0.1' || self.location.hostname === 'localhost') {
    return networkFirst(request);
  }
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => cached);
  return network || cached;
}

async function cacheFirst(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response && (response.ok || response.type === 'opaque')) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!request || request.method !== 'GET') return;

  let url;
  try { url = new URL(request.url); } catch (e) { return; }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Live API / map tiles / Mapbox styles always go to the network.
  // The Mapbox GL JS script itself can be cached for faster app startup.
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(request));
    return;
  }
  const isMapboxLib = request.url.includes('/mapbox-gl-js/');
  if (isLiveHost(url.hostname) && !isMapboxLib) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }

  if (isCdnHost(url.hostname)) {
    event.respondWith(cacheFirst(request));
  }
});
