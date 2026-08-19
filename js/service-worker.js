/**
 * service-worker.js
 * ------------------
 * Tanggung jawab:
 *  1. Cache app shell (HTML/CSS/JS/icons/font) supaya app bisa dibuka
 *     offline dan data task (IndexedDB) tetap bisa dibaca tanpa internet.
 *  2. Menampilkan notifikasi lokal lewat showNotification() yang dipanggil
 *     dari notifications.js.
 *  3. (Opsional, lihat README) Menerima event 'push' jika suatu saat
 *     backend Web Push ditambahkan — kode penerimanya sudah disiapkan
 *     di bawah walau backend-nya belum ada.
 */

const CACHE_NAME = 'rencana-cache-v2';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './css/responsive.css',
  './js/app.js',
  './js/db.js',
  './js/tasks.js',
  './js/calendar.js',
  './js/notifications.js',
  './js/settings.js',
  './js/utils.js',
  './js/ui.js',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

/**
 * Strategi cache: "stale-while-revalidate" untuk app shell —
 * langsung sajikan dari cache (cepat, offline-safe), lalu update cache
 * di background dari network kalau tersedia.
 */
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const networkFetch = fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => cached); // offline & tidak ada di cache -> biarkan gagal dengan tenang

      return cached || networkFetch;
    })
  );
});

/** Klik notifikasi -> buka/fokuskan app. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsArr) => {
      const existing = clientsArr.find((c) => c.url.includes(self.registration.scope));
      if (existing) return existing.focus();
      return self.clients.openWindow('./index.html');
    })
  );
});

/**
 * OPSIONAL — hanya aktif bila suatu saat kamu menambahkan backend Web Push
 * (lihat README bagian "Notification Backend"). Tanpa backend, event 'push'
 * ini tidak akan pernah terpicu dan tidak memengaruhi fungsi app sama sekali.
 */
self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload;
  try {
    payload = event.data.json();
  } catch (e) {
    payload = { title: 'Rencana', body: event.data.text() };
  }
  event.waitUntil(
    self.registration.showNotification(payload.title || 'Rencana', {
      body: payload.body || '',
      icon: './assets/icons/icon-192.png',
      badge: './assets/icons/icon-192.png',
      tag: payload.tag || 'rencana-push',
    })
  );
});
