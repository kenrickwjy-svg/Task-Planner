/**
 * utils.js
 * --------
 * Fungsi-fungsi murni (tanpa side-effect, tidak menyentuh DOM/DB).
 * Dipakai oleh modul lain untuk format tanggal, hitung countdown, validasi, dsb.
 */

const CATEGORY_COLORS = {
  Kuliah: '#7C6FA8',
  Kerja: '#4F6D5C',
  Joki: '#B8874F',
  Personal: '#8E4A62',
};

const PRIORITY_ORDER = { Tinggi: 3, Sedang: 2, Rendah: 1 };

const REMINDER_OPTIONS = [
  { label: '1 hari sebelum', minutes: 24 * 60 },
  { label: '12 jam sebelum', minutes: 12 * 60 },
  { label: '6 jam sebelum', minutes: 6 * 60 },
  { label: '3 jam sebelum', minutes: 3 * 60 },
  { label: '1 jam sebelum', minutes: 60 },
  { label: '30 menit sebelum', minutes: 30 },
];

/** Gabungkan deadlineDate ('YYYY-MM-DD') + deadlineTime ('HH:MM') jadi Date object. */
function getDeadlineDateTime(task) {
  if (!task.deadlineDate) return null;
  const time = task.deadlineTime || '23:59';
  return new Date(`${task.deadlineDate}T${time}:00`);
}

/** Apakah task sudah lewat deadline dan belum selesai. */
function isOverdue(task) {
  if (task.status === 'Selesai') return false;
  const deadline = getDeadlineDateTime(task);
  if (!deadline) return false;
  return deadline.getTime() < Date.now();
}

/** Apakah deadline task ada di hari ini. */
function isDueToday(task) {
  if (!task.deadlineDate) return false;
  const today = new Date();
  const todayStr = formatDateISO(today);
  return task.deadlineDate === todayStr;
}

/** Apakah deadline task dalam waktu dekat (< 24 jam) dan belum lewat. */
function isDueSoon(task) {
  if (task.status === 'Selesai') return false;
  const deadline = getDeadlineDateTime(task);
  if (!deadline) return false;
  const diffMs = deadline.getTime() - Date.now();
  return diffMs > 0 && diffMs <= 24 * 60 * 60 * 1000;
}

/** Format Date -> 'YYYY-MM-DD' (lokal, bukan UTC, supaya konsisten dengan input type=date). */
function formatDateISO(date) {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Format tanggal untuk ditampilkan ke user, mis. "Senin, 18 Agu 2026". */
function formatDateDisplay(dateStr) {
  if (!dateStr) return '-';
  const date = new Date(`${dateStr}T00:00:00`);
  return date.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Hitung sisa waktu menuju deadline dalam bentuk teks countdown ("2 hari 4 jam lagi"). */
function formatCountdown(task) {
  const deadline = getDeadlineDateTime(task);
  if (!deadline) return 'Tanpa deadline';

  const diffMs = deadline.getTime() - Date.now();
  if (diffMs <= 0) return 'Terlambat';

  const totalMinutes = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) return `${days} hari ${hours} jam lagi`;
  if (hours > 0) return `${hours} jam ${minutes} menit lagi`;
  return `${minutes} menit lagi`;
}

/**
 * Hitung "urgency ratio" 0..1 untuk keperluan visual (signature progress ring).
 * 0 = baru saja dibuat / masih jauh, 1 = deadline sudah tiba/lewat.
 * Dihitung relatif terhadap window 7 hari sebelum deadline.
 */
function getUrgencyRatio(task) {
  const deadline = getDeadlineDateTime(task);
  if (!deadline) return 0;
  const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
  const remaining = deadline.getTime() - Date.now();
  if (remaining <= 0) return 1;
  const ratio = 1 - Math.min(remaining, WINDOW_MS) / WINDOW_MS;
  return Math.max(0, Math.min(1, ratio));
}

/** Urgency zone dipakai untuk warna: 'calm' | 'warn' | 'danger'. */
function getUrgencyZone(task) {
  if (isOverdue(task)) return 'danger';
  const deadline = getDeadlineDateTime(task);
  if (!deadline) return 'calm';
  const diffHours = (deadline.getTime() - Date.now()) / 3600000;
  if (diffHours <= 6) return 'danger';
  if (diffHours <= 24) return 'warn';
  return 'calm';
}

/** Validasi data task sebelum disimpan. Return { valid, errors[] }. */
function validateTask(taskData) {
  const errors = [];

  if (!taskData.title || !taskData.title.trim()) {
    errors.push('Judul task tidak boleh kosong.');
  }

  if (taskData.deadlineDate) {
    const d = new Date(`${taskData.deadlineDate}T${taskData.deadlineTime || '00:00'}:00`);
    if (Number.isNaN(d.getTime())) {
      errors.push('Deadline tidak valid.');
    }
  }

  if (Array.isArray(taskData.reminders) && taskData.deadlineDate) {
    const deadline = new Date(`${taskData.deadlineDate}T${taskData.deadlineTime || '23:59'}:00`);
    taskData.reminders.forEach((r) => {
      if (r.triggerAt && new Date(r.triggerAt).getTime() > deadline.getTime()) {
        errors.push('Reminder tidak boleh berada setelah deadline.');
      }
    });
  }

  return { valid: errors.length === 0, errors };
}

function sortTasks(tasks, sortBy) {
  const list = [...tasks];
  switch (sortBy) {
    case 'deadline-asc':
      return list.sort((a, b) => {
        const da = getDeadlineDateTime(a);
        const db = getDeadlineDateTime(b);
        if (!da) return 1;
        if (!db) return -1;
        return da - db;
      });
    case 'priority-desc':
      return list.sort((a, b) => PRIORITY_ORDER[b.priority] - PRIORITY_ORDER[a.priority]);
    case 'newest':
      return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    case 'oldest':
      return list.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    default:
      return list;
  }
}

function filterTasks(tasks, filters) {
  return tasks.filter((t) => {
    if (filters.category && filters.category !== 'Semua' && t.category !== filters.category) return false;
    if (filters.status && filters.status !== 'Semua' && t.status !== filters.status) return false;
    if (filters.priority && filters.priority !== 'Semua' && t.priority !== filters.priority) return false;
    if (filters.overdueOnly && !isOverdue(t)) return false;
    if (filters.search) {
      const q = filters.search.toLowerCase();
      if (!t.title.toLowerCase().includes(q)) return false;
    }
    return true;
  });
}

function escapeHTML(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}

export {
  CATEGORY_COLORS,
  PRIORITY_ORDER,
  REMINDER_OPTIONS,
  getDeadlineDateTime,
  isOverdue,
  isDueToday,
  isDueSoon,
  formatDateISO,
  formatDateDisplay,
  formatCountdown,
  getUrgencyRatio,
  getUrgencyZone,
  validateTask,
  sortTasks,
  filterTasks,
  escapeHTML,
};
