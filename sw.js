// Primero la red (para tomar actualizaciones); sin conexión o si tarda, la copia guardada.
const CACHE = 'registro-diario-v4';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/styles.css',
  'js/app.js', 'js/logic.js', 'js/store.js', 'js/charts.js', 'js/icons.js', 'js/cloud.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  // Solo borra cachés viejos de esta app: otros sitios pueden compartir el origen.
  ev.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('registro-diario-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (ev) => {
  const { request } = ev;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  ev.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(request, { signal: AbortSignal.timeout(2500), cache: 'no-cache' });
      if (!res.ok) throw new Error(res.status);
      await cache.put(request, res.clone());
      return res;
    } catch {
      const hit = await cache.match(request, { ignoreSearch: true })
        || (request.mode === 'navigate' && await cache.match('index.html'));
      return hit || Response.error();
    }
  })());
});
