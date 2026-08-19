/**
 * notifications.js
 * ----------------
 * Menangani permission notifikasi + penjadwalan reminder LOKAL.
 *
 * PENTING (baca README bagian "Keterbatasan iOS"):
 * Modul ini menjadwalkan notifikasi dengan setTimeout selama app terbuka
 * (foreground atau baru pindah background beberapa saat). ini BUKAN true
 * background push — untuk notifikasi yang muncul walau app sudah ditutup
 * total berjam-jam, dibutuhkan backend terpisah dengan Web Push (VAPID),
 * yang tidak bisa dijalankan di GitHub Pages. Lihat README untuk panduan
 * opsional menambahkan itu.
 */

import { getReminders, updateReminder, getTaskById, getSetting, setSetting } from './db.js';

const scheduledTimers = new Map(); // reminderId -> timeoutId

/**
 * Minta permission notifikasi dari browser, hanya sekali (status disimpan di settings).
 *
 * PENTING: Notification.requestPermission() HARUS dipanggil sesegera mungkin
 * setelah user gesture (klik), tanpa `await` apa pun sebelumnya. Safari/iOS
 * sangat ketat soal ini — kalau ada `await` (misalnya nulis ke IndexedDB) di
 * depannya, dialog permission bisa gagal muncul sama sekali secara diam-diam.
 * Karena itu semua penyimpanan ke settings dipindah ke SETELAH pemanggilan ini.
 */
async function requestNotificationPermission() {
  if (!('Notification' in window)) {
    return { granted: false, reason: 'Browser ini tidak mendukung notifikasi.' };
  }

  if (Notification.permission === 'granted') {
    await setSetting('notificationPermissionAsked', true);
    await setSetting('notificationsEnabled', true);
    return { granted: true };
  }

  if (Notification.permission === 'denied') {
    await setSetting('notificationPermissionAsked', true);
    return { granted: false, reason: 'Izin notifikasi ditolak. Aktifkan lewat pengaturan Safari/iOS (Settings > Notifications > nama app ini), lalu buka ulang app.' };
  }

  // Panggil LANGSUNG, tanpa await sebelumnya, supaya masih dianggap
  // "hasil sentuhan user" oleh Safari.
  const result = await Notification.requestPermission();
  const granted = result === 'granted';

  await setSetting('notificationPermissionAsked', true);
  await setSetting('notificationsEnabled', granted);
  return { granted, reason: granted ? null : 'Izin tidak diberikan saat dialog muncul.' };
}

/**
 * Kirim satu notifikasi tes SEKARANG (tanpa menunggu deadline apa pun).
 * Dipakai tombol "Tes Notifikasi Sekarang" di Settings untuk diagnosis cepat:
 * kalau ini gagal, masalahnya di permission/OS — bukan di logic reminder.
 * Return { success, reason } supaya UI bisa kasih pesan yang jelas.
 */
async function sendTestNotification() {
  if (!('Notification' in window)) {
    return { success: false, reason: 'Browser ini tidak mendukung Notification API sama sekali.' };
  }
  if (Notification.permission !== 'granted') {
    return { success: false, reason: `Izin belum diberikan (status: ${Notification.permission}). Aktifkan dulu toggle notifikasi di atas.` };
  }
  if (!('serviceWorker' in navigator)) {
    return { success: false, reason: 'Browser ini tidak mendukung Service Worker, jadi notifikasi tidak bisa ditampilkan di perangkat ini.' };
  }

  try {
    const reg = await getReadyRegistration();
    await reg.showNotification('🔔 Tes Notifikasi Rencana', {
      body: 'Kalau kamu melihat ini, sistem notifikasi berfungsi dengan baik!',
      icon: 'assets/icons/icon-192.png',
      badge: 'assets/icons/icon-192.png',
      tag: 'test-notification',
      vibrate: [80, 40, 80],
    });
    return { success: true };
  } catch (err) {
    return { success: false, reason: err.message };
  }
}

/** Apakah kita sudah pernah menanyakan permission sebelumnya (supaya tidak nanya berkali-kali). */
async function hasAskedBefore() {
  return getSetting('notificationPermissionAsked');
}

async function isNotificationEnabled() {
  const enabled = await getSetting('notificationsEnabled');
  return enabled && 'Notification' in window && Notification.permission === 'granted';
}

/**
 * Ambil ServiceWorkerRegistration yang aktif, dengan timeout + SATU KALI
 * percobaan registrasi ulang kalau yang pertama belum siap. Ini penting
 * karena `navigator.serviceWorker.ready` bisa menggantung lama di
 * percobaan pertama (instalasi SW belum selesai), dan di Android Chrome,
 * `new Notification()` langsung TIDAK DIIZINKAN sama sekali (harus lewat
 * Service Worker) — jadi tidak ada fallback selain menunggu SW siap.
 */
async function getReadyRegistration(timeoutMs = 6000) {
  const waitReady = (ms) => Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ]);

  try {
    return await waitReady(timeoutMs);
  } catch (firstErr) {
    // Percobaan pertama gagal/lambat -> coba registrasi ulang secara eksplisit,
    // kadang ini "membangunkan" registrasi yang sempat macet.
    try {
      await navigator.serviceWorker.register('service-worker.js');
      return await waitReady(timeoutMs);
    } catch (secondErr) {
      throw new Error('Service Worker tidak berhasil aktif. Coba tutup total app, hapus data situs di pengaturan browser, lalu buka ulang.');
    }
  }
}

/**
 * Tampilkan notifikasi lewat Service Worker. Ini SATU-SATUNYA cara yang
 * didukung konsisten di iOS Safari maupun Android Chrome — `new Notification()`
 * langsung ditolak (Illegal constructor) oleh Chrome di Android/mobile.
 */
async function showNotification(title, body, tag) {
  const options = {
    body,
    tag,
    icon: 'assets/icons/icon-192.png',
    badge: 'assets/icons/icon-192.png',
    vibrate: [80, 40, 80],
  };

  if (!('serviceWorker' in navigator)) {
    console.warn('Browser tidak mendukung Service Worker, notifikasi tidak bisa ditampilkan.');
    return;
  }

  try {
    const reg = await getReadyRegistration();
    await reg.showNotification(title, options);
  } catch (err) {
    console.warn('Gagal menampilkan notifikasi:', err.message);
  }
}

/** Jadwalkan satu reminder (dipanggil saat app start & setiap kali reminder baru dibuat). */
function scheduleReminder(reminder) {
  const triggerTime = new Date(reminder.triggerAt).getTime();
  const delay = triggerTime - Date.now();

  // Reminder di masa lalu / sudah fired -> skip
  if (reminder.fired || delay <= 0) return;

  // setTimeout maksimal aman ~24 hari; untuk reminder jauh, cek ulang berkala saja.
  const MAX_DELAY = 24 * 60 * 60 * 1000;
  const effectiveDelay = Math.min(delay, MAX_DELAY);

  const timeoutId = setTimeout(async () => {
    scheduledTimers.delete(reminder.id);
    const now = Date.now();
    if (new Date(reminder.triggerAt).getTime() <= now) {
      const task = await getTaskById(reminder.taskId);
      if (task && task.status !== 'Selesai') {
        const deadlineStr = task.deadlineTime ? ` (${task.deadlineTime})` : '';
        await showNotification(
          `⏰ ${task.title}`,
          `${reminder.label} — deadline ${task.deadlineDate}${deadlineStr}`,
          reminder.id
        );
      }
      await updateReminder(reminder.id, { fired: true });
    } else {
      // Belum waktunya (kena batas MAX_DELAY) -> jadwalkan ulang sisa waktunya
      scheduleReminder(reminder);
    }
  }, effectiveDelay);

  scheduledTimers.set(reminder.id, timeoutId);
}

/** Jadwalkan ulang SEMUA reminder yang belum fired. Dipanggil saat app start. */
async function scheduleAllPendingReminders() {
  const enabled = await isNotificationEnabled();
  if (!enabled) return;

  const reminders = await getReminders();
  const pending = reminders.filter((r) => !r.fired);

  for (const reminder of pending) {
    const triggerTime = new Date(reminder.triggerAt).getTime();

    if (triggerTime <= Date.now()) {
      // Waktu reminder sudah lewat SELAGI app tertutup (timer JS hilang saat
      // app ditutup). Daripada dibuang diam-diam, tampilkan notifikasi
      // susulan sekarang juga — selama tasknya belum ditandai selesai.
      const task = await getTaskById(reminder.taskId);
      if (task && task.status !== 'Selesai') {
        const deadlineStr = task.deadlineTime ? ` (${task.deadlineTime})` : '';
        await showNotification(
          `⏰ ${task.title}`,
          `${reminder.label} — deadline ${task.deadlineDate}${deadlineStr}`,
          reminder.id
        );
      }
      await updateReminder(reminder.id, { fired: true });
    } else {
      scheduleReminder(reminder);
    }
  }
}

/** Batalkan timer reminder tertentu (mis. saat task dihapus/di-edit). */
function cancelReminderTimer(reminderId) {
  const timeoutId = scheduledTimers.get(reminderId);
  if (timeoutId) {
    clearTimeout(timeoutId);
    scheduledTimers.delete(reminderId);
  }
}

/** Hitung Date triggerAt dari deadline task + pilihan menit sebelum. */
function calculateTriggerAt(deadlineDate, deadlineTime, minutesBefore) {
  const deadline = new Date(`${deadlineDate}T${deadlineTime || '23:59'}:00`);
  return new Date(deadline.getTime() - minutesBefore * 60000).toISOString();
}

export {
  requestNotificationPermission,
  hasAskedBefore,
  isNotificationEnabled,
  showNotification,
  sendTestNotification,
  scheduleReminder,
  scheduleAllPendingReminders,
  cancelReminderTimer,
  calculateTriggerAt,
};
