// Lets the app be installed and opened without internet. The network is always tried first, so updates
// arrive straight away; the saved copy is only used when there's no connection.
const CACHE = 'remix-1';
const FILES = [
  './',
  'css/styles.css',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'js/backdrop.js',
  'js/compare.js',
  'js/covers.js',
  'js/export.js',
  'js/install.js',
  'js/library.js',
  'js/main.js',
  'js/phone-upload.js',
  'js/player.js',
  'js/poster.js',
  'js/poster-window.js',
  'js/visualizer.js',
  'js/worker.js',
  'js/wormhole.js',
  'js/engine/analyze.js',
  'js/engine/effects.js',
  'js/engine/fft.js',
  'js/engine/hardstyle.js',
  'js/engine/harmony.js',
  'js/engine/remix.js',
  'js/engine/stretch.js',
  'js/engine/styles.js',
  'js/engine/synth.js',
  'vendor/mediabunny.min.mjs',
  'vendor/mp3-encoder.min.mjs',
  'vendor/qrcode.mjs',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // The phone-upload calls must always reach the app's server.
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok) event.waitUntil(cache.put(request, response.clone()));
      return response;
    } catch (err) {
      const saved = await cache.match(request, { ignoreSearch: true });
      if (saved) return saved;
      throw err;
    }
  })());
});
