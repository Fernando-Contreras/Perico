// Sirve la copia guardada (funciona sin internet) y la actualiza en segundo plano.
// Los cambios publicados se ven en la siguiente apertura.
const CACHE = 'mi-voz-v29';
const FILES = ['./', 'manifest.webmanifest', 'voz.js', 'perico-boton.svg', 'voz/ort.mjs', 'voz/fonemas.js', 'perico-sol-180.png', 'perico-sol-192.png', 'perico-sol-512.png', 'perico-tab.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('mi-voz-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Los archivos grandes de la voz los guarda voz.js una sola vez.
  if (/\.(onnx|wasm|data)$/.test(url.pathname)) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  const fresh = fetch(e.request).then(async r => {
    if (r.ok) await (await caches.open(CACHE)).put(key, r.clone());
    return r;
  });
  e.waitUntil(fresh.catch(() => {}));
  e.respondWith(caches.match(key, { cacheName: CACHE }).then(hit => hit || fresh));
});
