// Service worker: keeps the whole app on the device so it opens with no internet.
// Bump VERSION whenever any app file changes so devices fetch the new files.
const VERSION = 'bw-v1.0.0';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/config.js', 'js/db.js', 'js/api.js', 'js/state.js', 'js/util.js', 'js/calc.js', 'js/billno.js', 'js/sync.js', 'js/ui.js',
  'js/print/receipt.js', 'js/print/escpos.js', 'js/print/printers.js',
  'js/screens/setup.js', 'js/screens/login.js', 'js/screens/pos.js', 'js/screens/bills.js', 'js/screens/kitchen.js',
  'js/screens/stock.js', 'js/screens/cash.js', 'js/screens/reports.js', 'js/screens/admin.js', 'js/screens/device.js', 'js/screens/syncscreen.js',
  'fonts/noto-sans-bengali-bengali-400-normal.woff2', 'fonts/noto-sans-bengali-bengali-700-normal.woff2',
  'fonts/noto-sans-bengali-latin-400-normal.woff2', 'fonts/noto-sans-bengali-latin-700-normal.woff2',
  'assets/logo/beefwala-logo-white.svg', 'assets/icons/favicon.ico', 'assets/icons/favicon.svg',
  'assets/icons/icon-192.png', 'assets/icons/icon-512.png', 'assets/icons/icon-maskable-192.png',
  'assets/icons/icon-maskable-512.png', 'assets/icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // server calls always go to the network
  if (req.mode === 'navigate') { e.respondWith(caches.match('index.html').then((hit) => hit || fetch(req))); return; }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
});
