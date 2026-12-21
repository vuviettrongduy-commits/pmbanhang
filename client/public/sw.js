/* Service Worker tối giản cho PWA — luôn ưu tiên mạng cho API và tài nguyên động */
const CACHE_NAME = 'pmbanhang-shell-v1';

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      cache.addAll(['/', '/index.html', '/manifest.webmanifest', '/icon.svg']).catch(() => {})
    )
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // API luôn đi thẳng lên server (không cache) để số liệu tồn kho/nợ luôn mới nhất
  if (url.pathname.startsWith('/api')) return;

  // Network-first cho trang & tài nguyên tĩnh, fallback về cache nếu mất mạng tạm thời
  event.respondWith(
    fetch(req)
      .then(res => {
        if (res && res.status === 200 && url.origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then(cached => cached || caches.match('/index.html')))
  );
});
