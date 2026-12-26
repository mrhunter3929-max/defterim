/*__PRECACHE_INJECT__*/

const CACHE_NAME = 'defterim-shell-v1';
const PRECACHE_ASSETS = self.__PRECACHE_ASSETS__ || [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon.svg',
];

const BYPASSED_HOSTS = new Set([
  'api.github.com',
  'gist.githubusercontent.com',
  'raw.githubusercontent.com',
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          PRECACHE_ASSETS.map((assetUrl) =>
            cache.add(new Request(assetUrl, { cache: 'reload' })).catch(() => undefined)
          )
        )
      )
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
            .filter((key) => key !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') {
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return;
  }

  // Harici bulut eşitleme isteklerini ve farklı kaynaklı API çağrılarını önbelleğe alma
  if (url.origin !== self.location.origin || BYPASSED_HOSTS.has(url.hostname)) {
    return;
  }

  // Sayfa gezinmelerinde (navigation) önbellek/ağ ve çevrimdışı index.html geri dönüşü
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html', { ignoreVary: true }).then((cachedIndex) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
            }
            return response;
          })
          .catch(() => cachedIndex || caches.match('./', { ignoreVary: true }));

        return cachedIndex || networkFetch;
      })
    );
    return;
  }

  // Aynı kaynaklı statik dosyalar ve KaTeX .woff2 fontları için cache-first stratejisi
  event.respondWith(
    caches.match(request, { ignoreVary: true }).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }

      return fetch(request).then((networkResponse) => {
        if (networkResponse && networkResponse.ok) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, responseToCache));
        }
        return networkResponse;
      });
    })
  );
});
