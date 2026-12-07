// App service worker. Online: network first, so a
// deploy shows up on the next open. Offline: the cached app shell. Videos are
// not here; they live in Shaka's IndexedDB storage.
const CACHE = 'app-v3';
const SHELL = [
  './', './index.html', './styles.css', './app.js', './library.js', './unlock.js', './player.js',
  './drive.js', './streamed.js', './shelf.js', './series.js', './features.js', './state.js', './jobs.js', './adding.js', './downloads.js', './selection.js', './features/watch-time.js', './features/time-up.js',
  './vendor/shelfvideo-1.0.0/shelfvideo.js', './vendor/shelfvideo-1.0.0/format.json', './vendor/shelfvideo-1.0.0/shaka-player-5.3.5.compiled.js',
  './manifest.webmanifest', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('app-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  // Google's scripts and Drive's video bytes (sent with the sign-in token) are
  // not the app's: they go to the network untouched, never into this cache.
  // The Drive scenarios fake Google with Playwright routes, which make the page
  // skip the service worker, so no scenario reaches this branch (owner OK).
  // v8 ignore next
  if (new URL(request.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    try {
      const fresh = await fetch(request, { cache: 'no-cache' });
      if (fresh.ok) {
        const copy = fresh.clone();
        caches.open(CACHE).then((c) => c.put(request, copy));
      }
      return fresh;
    } catch {
      // Run by "the app and a stored video work with no network"; Chrome reports
      // no block coverage inside an installed service worker (owner OK).
      // v8 ignore next
      return (await caches.match(request, { ignoreSearch: true })) ?? Response.error();
    }
  })());
});
