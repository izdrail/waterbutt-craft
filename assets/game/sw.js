// Water-butt Craft service worker: cache-first, offline-capable (PWA pass).
// Release checklist: bump this cache name whenever game assets change.
const C = 'wbc-v12';
const A = [
  './index.html',
  './manifest.webmanifest',
  './vendor/three.min.js',
  './npc-models.js',
  './npc.js?v=12',
  './plant-control.js?v=12',
  './icon-192.png',
  './icon-512.png'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(C).then(c => c.addAll(A)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  // The opt-in local vector service owns its revision and cache semantics.
  const url = new URL(e.request.url);
  if (e.request.cache === 'no-store' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      url.pathname === '/api/v2/terrain/game/vectors/v1') return;
  if (e.request.mode === 'navigate') {
    // network-first: a stale cached index.html once shipped an old world loader
    // for days; online visits must always get the current game.
    const path = new URL(e.request.url).pathname;
    const game = path === '/' || path === '/index.html';
    if (!game) return;
    e.respondWith(fetch(e.request).then(async n => {
      // /v2 shares index.html on the server, but must never poison the root
      // offline entry, especially if a rollback returns a 404 for /v2.
      if (n.ok) await caches.open(C).then(c => c.put('./index.html', n.clone())).catch(() => {});
      return n;
    }).catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(n => {
    const cp = n.clone();
    caches.open(C).then(c => c.put(e.request, cp));
    return n;
  })));
});
