/* Service worker: menyimpan file aplikasi agar cepat dibuka & tetap tampil saat sinyal lemah.
   Data (API) selalu diambil langsung dari server, tidak pernah di-cache. */
var VERSION = 'cc-v2';
var ASSETS = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'js/config.js', 'js/vendor/chart.umd.min.js',
  'js/calc.js', 'js/service.js', 'js/memstore.js', 'js/importer.js', 'js/api.js', 'js/ui.js', 'js/app.js',
  'js/views-harian.js', 'js/views-laporan.js', 'js/views-pengaturan.js', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(ASSETS); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // API Apps Script lewat langsung
  // network-first agar pembaruan langsung terlihat; cache sebagai cadangan saat offline
  e.respondWith(fetch(e.request).then(function (res) {
    var copy = res.clone();
    if (res.ok) caches.open(VERSION).then(function (c) { c.put(e.request, copy); });
    return res;
  }).catch(function () { return caches.match(e.request).then(function (r) { return r || caches.match('index.html'); }); }));
});
