# Rencana — Personal Task Planner (PWA)

Task planner personal untuk mengatur tugas kuliah, kerja, dan joki/freelance, dibuat sebagai hadiah pribadi. Dibangun dengan HTML, CSS, dan Vanilla JavaScript murni (tanpa framework), data tersimpan 100% lokal di perangkat lewat IndexedDB, dan bisa dipasang ke Home Screen iPhone seperti aplikasi native.

## Fitur

- Dashboard: ringkasan tugas hari ini, progress, overview per kategori, deadline terdekat
- CRUD task lengkap: kategori, prioritas, status, deadline (tanggal + jam), deskripsi, reminder
- Kalender bulanan dengan indikator task per tanggal
- Detail task dengan countdown menuju deadline & status overdue
- Reminder & notifikasi lokal (lihat catatan iOS di bawah)
- Search, filter (kategori/status/prioritas/overdue), sorting
- Export & import data (backup manual ke file `.json`)
- Mode gelap, dan pengaturan lain di halaman Settings
- Bisa dipakai offline setelah pertama kali dibuka (Service Worker)

## Struktur Project

```
/
├── index.html
├── manifest.json
├── service-worker.js
├── README.md
├── css/
│   ├── style.css        # design tokens + semua komponen
│   └── responsive.css   # penyesuaian tablet/desktop & landscape
├── js/
│   ├── app.js            # router + dashboard + init
│   ├── db.js              # satu-satunya modul yang akses IndexedDB
│   ├── tasks.js           # task list, form, detail
│   ├── calendar.js        # halaman kalender
│   ├── notifications.js   # permission + penjadwalan reminder lokal
│   ├── settings.js        # halaman settings + backup/restore
│   ├── ui.js               # helper DOM bersama (toast, modal, task card)
│   └── utils.js            # fungsi murni (format tanggal, validasi, dst)
└── assets/icons/          # icon PWA berbagai ukuran
```

## Menjalankan Secara Lokal

PWA butuh HTTPS atau `localhost` supaya Service Worker & IndexedDB berjalan normal — tidak bisa dibuka langsung dari `file://`.

Cara termudah, pakai server statis sederhana dari folder project:

```bash
# Python
python3 -m http.server 8080

# atau Node.js
npx serve .
```

Lalu buka `http://localhost:8080` di browser.

## Membuat Repository GitHub & Mengaktifkan GitHub Pages

1. Buat repository baru di GitHub, misalnya `rencana-task-planner`.
2. Push seluruh isi folder ini ke branch `main`:
   ```bash
   git init
   git add .
   git commit -m "Initial commit: Rencana task planner PWA"
   git branch -M main
   git remote add origin https://github.com/USERNAME/rencana-task-planner.git
   git push -u origin main
   ```
3. Di repo GitHub → **Settings → Pages**.
4. Pada **Source**, pilih branch `main` dan folder `/ (root)`, lalu **Save**.
5. Tunggu beberapa menit, GitHub akan memberi URL seperti:
   `https://USERNAME.github.io/rencana-task-planner/`

## Install ke Home Screen iPhone

1. Buka URL GitHub Pages di **Safari** (bukan Chrome — di iOS, install PWA harus lewat Safari).
2. Ketuk tombol **Share** (ikon kotak dengan panah ke atas).
3. Pilih **Add to Home Screen**.
4. Beri nama (default "Rencana"), lalu ketuk **Add**.
5. Icon app akan muncul di Home Screen dan terbuka dalam mode standalone (tanpa address bar Safari) — inilah mode yang dibutuhkan agar Web Push bisa berfungsi di iOS 16.4+.

## Memberikan Permission Notifikasi

1. Buka app dari icon di Home Screen (bukan dari Safari tab biasa).
2. Saat pertama kali membuka Dashboard, akan muncul dialog penjelasan singkat lalu tombol **Aktifkan**.
3. Ketuk **Aktifkan** → iOS akan menampilkan dialog permission notifikasi sistem → pilih **Allow**.
4. Status permission tersimpan otomatis, app tidak akan menanyakan berulang kali (bisa diaktifkan/nonaktifkan lagi kapan saja lewat **Settings → Notifikasi deadline**).
5. Jika sudah ditolak, aktifkan manual lewat **iPhone Settings → Notifications → Rencana**.

---

## ⚠️ Keterbatasan PWA & Web Push di iOS — Baca Ini

Ini bagian paling penting untuk dipahami sebelum berharap notifikasi "selalu muncul walau app ditutup total":

| Kondisi | Apakah notifikasi muncul? |
|---|---|
| App sedang dibuka (foreground) | ✅ Ya, lewat notifikasi lokal (`notifications.js`) |
| App baru saja di-*background* (device tidak dikunci lama) | ✅ Biasanya ya, selama proses masih hidup |
| App ditutup total / device idle lama / di-restart | ❌ Tidak, **kecuali** ada backend Web Push (lihat di bawah) |
| Dibuka dari Safari tab biasa (belum di-*Add to Home Screen*) | ❌ Web Push tidak didukung sama sekali oleh iOS di mode ini |
| iOS di bawah 16.4 | ❌ Web Push untuk PWA belum didukung |

**Kenapa begini?** Notifikasi "background penuh" butuh sistem yang bisa membangunkan perangkat dari server meski app tidak berjalan — ini namanya *Web Push*, dan secara teknis butuh:
1. **VAPID key pair** (identitas pengirim push)
2. **Push subscription** yang disimpan di server
3. **Server + scheduler** yang tahu kapan harus mengirim push (mis. "1 jam sebelum deadline task X")

GitHub Pages adalah **static hosting** — tidak bisa menjalankan proses server yang hidup terus-menerus untuk poin ke-3. Karena itu, versi default aplikasi ini memakai **notifikasi lokal** (Notification API + Service Worker `showNotification()`), yang cukup andal selama app dibuka rutin, tapi tidak 100% terjamin saat app benar-benar idle lama.

### Opsional: Menambahkan Backend Push Sungguhan

Jika ke depannya benar-benar ingin notifikasi walau app ditutup total, dibutuhkan **layanan terpisah** dari GitHub Pages (arsitektur paling murah untuk project personal):

```
[Browser/PWA] --subscribe--> [Server kecil, mis. Render/Railway free tier]
                                   │
                                   ├── simpan: { endpoint, keys, reminderTimes }
                                   │   (BUKAN seluruh data task — cukup info
                                   │    minimal untuk tahu kapan harus push)
                                   │
                                   └── cron job tiap beberapa menit:
                                       cek reminder yang jatuh tempo →
                                       kirim via library `web-push` (VAPID)
```

Contoh server minimal (Node.js + Express + `web-push`, database SQLite ringan):

```js
// server.js (dijalankan di layanan terpisah, BUKAN GitHub Pages)
const webpush = require('web-push');
const express = require('express');
const app = express();
app.use(express.json());

webpush.setVapidDetails(
  'mailto:you@example.com',
  process.env.VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY
);

// Simpan subscription dari frontend
app.post('/subscribe', (req, res) => {
  // simpan req.body (PushSubscription) + reminderAt ke database
  res.status(201).end();
});

// Dipanggil oleh scheduler (cron) tiap 1-5 menit
async function checkAndSendDueReminders() {
  const due = /* query reminder yang triggerAt <= sekarang && belum dikirim */;
  for (const r of due) {
    await webpush.sendNotification(r.subscription, JSON.stringify({
      title: r.taskTitle,
      body: `Deadline ${r.remindLabel}`,
    }));
  }
}
```

Frontend perlu ditambah kode `PushManager.subscribe()` dengan public VAPID key, lalu kirim subscription-nya ke endpoint `/subscribe` di atas. Kode penerima `push` event di `service-worker.js` **sudah disiapkan** di project ini (lihat komentar "OPSIONAL" di file tersebut), jadi tinggal sambungkan begitu backend-nya ada. Ini sengaja tidak dibuatkan servernya secara langsung karena butuh hosting & domain terpisah milik Anda sendiri — bukan sesuatu yang bisa "dititipkan" di GitHub Pages.

---

## IndexedDB — Struktur Data

Database `TaskPlannerDB`, 3 object store:

- **tasks** — `id, title, description, category, priority, status, deadlineDate, deadlineTime, reminders, createdAt, updatedAt`
- **reminders** — `id, taskId, triggerAt, label, fired, createdAt`
- **settings** — key-value: `userName, theme, notificationsEnabled, notificationPermissionAsked, defaultReminder`

## Development Approach (yang sudah dikerjakan)

- ✅ Tahap 1 — Struktur project, UI, Dashboard, Task CRUD, IndexedDB
- ✅ Tahap 2 — Calendar, Search, Filter, Sorting, Task Detail, Progress
- ✅ Tahap 3 — PWA: manifest, Service Worker, installability
- ✅ Tahap 4 — Notification permission, reminder system lokal
- ✅ Tahap 5 — Export/Import, Settings, siap deploy ke GitHub Pages

## Catatan Keamanan

- Tidak ada `eval()` di seluruh kode.
- Semua input judul/deskripsi di-escape sebelum dirender ke DOM (cegah XSS sederhana).
- Import JSON divalidasi strukturnya sebelum ditulis ke database — file rusak/format salah tidak akan merusak data yang sudah ada.
- Tidak ada data sensitif (password, dsb.) yang disimpan — hanya data task personal.
