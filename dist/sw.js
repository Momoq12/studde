const cacheName = 'studyframe-v27';
const appFiles = ['./', './index.html', './planner.css', './studde.mjs', './study-progress.mjs', './calendar-dates.mjs', './calendar-bs-data.mjs', './study-community.mjs', './cover.mjs', './cover.css', './tutor-directory.css', './tutors.mjs', './become-tutor.js', './account.css', './account.mjs', './ranked.mjs', './ranked.css', './planner-storage.mjs', './qrcode.mjs', './dm-sans.woff2', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable.png', './apple-touch-icon.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(appFiles)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(names.filter(name => name.startsWith('studyframe-') && name !== cacheName).map(name => caches.delete(name)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const asset = appFiles.some(path => new URL(path, self.registration.scope).pathname === url.pathname);
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => response.status >= 500 && asset ? caches.match('./index.html') : response).catch(() => asset ? caches.match('./index.html') : Response.error()));
  } else if (asset && /\.(?:m?js|css)$/.test(url.pathname)) {
    event.respondWith(fetch(request).then(response => response.ok ? response : (response.status >= 500 ? caches.match(request) : response)).catch(() => caches.match(request)));
  } else if (asset) {
    event.respondWith(caches.match(request, {ignoreSearch: true}).then(response => response || fetch(request)));
  }
});
