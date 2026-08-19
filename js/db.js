/**
 * db.js
 * -----
 * Satu-satunya modul yang boleh bicara langsung ke IndexedDB.
 * Semua modul lain (tasks.js, calendar.js, settings.js, notifications.js)
 * WAJIB lewat fungsi-fungsi di file ini untuk akses data.
 *
 * Struktur database:
 *   TaskPlannerDB (v1)
 *     ├── tasks      (keyPath: id)   index: deadlineDate, category, status, priority
 *     ├── reminders  (keyPath: id)   index: taskId, triggerAt
 *     └── settings   (keyPath: key)
 */

const DB_NAME = 'TaskPlannerDB';
const DB_VERSION = 1;

let dbInstance = null;

/** Buka koneksi database, buat object store saat pertama kali / upgrade. */
function openDB() {
  if (dbInstance) return Promise.resolve(dbInstance);

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains('tasks')) {
        const taskStore = db.createObjectStore('tasks', { keyPath: 'id' });
        taskStore.createIndex('deadlineDate', 'deadlineDate', { unique: false });
        taskStore.createIndex('category', 'category', { unique: false });
        taskStore.createIndex('status', 'status', { unique: false });
        taskStore.createIndex('priority', 'priority', { unique: false });
      }

      if (!db.objectStoreNames.contains('reminders')) {
        const reminderStore = db.createObjectStore('reminders', { keyPath: 'id' });
        reminderStore.createIndex('taskId', 'taskId', { unique: false });
        reminderStore.createIndex('triggerAt', 'triggerAt', { unique: false });
      }

      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
    };

    request.onsuccess = (event) => {
      dbInstance = event.target.result;
      resolve(dbInstance);
    };

    request.onerror = (event) => {
      reject(event.target.error);
    };
  });
}

/** Helper generik untuk transaksi promise-based. */
function runTransaction(storeName, mode, callback) {
  return openDB().then((db) => {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const request = callback(store);

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  });
}

function generateId(prefix = 'id') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/* ---------------------------------------------------------------- */
/* TASKS                                                             */
/* ---------------------------------------------------------------- */

/**
 * Buat task baru.
 * @param {Object} taskData - { title, description, category, priority,
 *   status, deadlineDate, deadlineTime, reminders }
 */
async function createTask(taskData) {
  const now = new Date().toISOString();
  const task = {
    id: generateId('task'),
    title: taskData.title,
    description: taskData.description || '',
    category: taskData.category || 'Personal',
    priority: taskData.priority || 'Sedang',
    status: taskData.status || 'Belum mulai',
    deadlineDate: taskData.deadlineDate || null,
    deadlineTime: taskData.deadlineTime || '23:59',
    reminders: taskData.reminders || [],
    createdAt: now,
    updatedAt: now,
  };
  await runTransaction('tasks', 'readwrite', (store) => store.add(task));
  return task;
}

/** Ambil semua task. */
async function getTasks() {
  return runTransaction('tasks', 'readonly', (store) => store.getAll());
}

/** Ambil satu task berdasarkan id. */
async function getTaskById(id) {
  return runTransaction('tasks', 'readonly', (store) => store.get(id));
}

/** Update task (partial update, merge dengan data lama). */
async function updateTask(id, updates) {
  const existing = await getTaskById(id);
  if (!existing) throw new Error(`Task dengan id ${id} tidak ditemukan`);

  const updated = {
    ...existing,
    ...updates,
    id: existing.id, // id tidak boleh berubah
    createdAt: existing.createdAt, // createdAt tidak boleh berubah
    updatedAt: new Date().toISOString(),
  };

  await runTransaction('tasks', 'readwrite', (store) => store.put(updated));
  return updated;
}

/** Hapus task beserta reminder-reminder terkait. */
async function deleteTask(id) {
  await runTransaction('tasks', 'readwrite', (store) => store.delete(id));
  const reminders = await getReminders();
  const related = reminders.filter((r) => r.taskId === id);
  await Promise.all(related.map((r) => runTransaction('reminders', 'readwrite', (store) => store.delete(r.id))));
}

/** Tandai task selesai (shortcut dari updateTask). */
async function completeTask(id) {
  return updateTask(id, { status: 'Selesai' });
}

/* ---------------------------------------------------------------- */
/* REMINDERS                                                         */
/* ---------------------------------------------------------------- */

/**
 * Buat reminder untuk sebuah task.
 * @param {Object} reminderData - { taskId, triggerAt (ISO string), label }
 */
async function createReminder(reminderData) {
  const reminder = {
    id: generateId('rem'),
    taskId: reminderData.taskId,
    triggerAt: reminderData.triggerAt,
    label: reminderData.label || 'Reminder',
    fired: false,
    createdAt: new Date().toISOString(),
  };
  await runTransaction('reminders', 'readwrite', (store) => store.add(reminder));
  return reminder;
}

/** Ambil semua reminder (opsional filter by taskId). */
async function getReminders(taskId = null) {
  const all = await runTransaction('reminders', 'readonly', (store) => store.getAll());
  return taskId ? all.filter((r) => r.taskId === taskId) : all;
}

async function updateReminder(id, updates) {
  const all = await getReminders();
  const existing = all.find((r) => r.id === id);
  if (!existing) return null;
  const updated = { ...existing, ...updates, id: existing.id };
  await runTransaction('reminders', 'readwrite', (store) => store.put(updated));
  return updated;
}

async function deleteReminder(id) {
  return runTransaction('reminders', 'readwrite', (store) => store.delete(id));
}

/* ---------------------------------------------------------------- */
/* SETTINGS                                                           */
/* ---------------------------------------------------------------- */

const DEFAULT_SETTINGS = {
  userName: '',
  theme: 'light',
  notificationsEnabled: false,
  notificationPermissionAsked: false,
  defaultReminder: '1 jam sebelum',
};

async function getSetting(key) {
  const result = await runTransaction('settings', 'readonly', (store) => store.get(key));
  return result ? result.value : DEFAULT_SETTINGS[key];
}

async function setSetting(key, value) {
  await runTransaction('settings', 'readwrite', (store) => store.put({ key, value }));
  return value;
}

async function getAllSettings() {
  const rows = await runTransaction('settings', 'readonly', (store) => store.getAll());
  const settings = { ...DEFAULT_SETTINGS };
  rows.forEach((row) => { settings[row.key] = row.value; });
  return settings;
}

/* ---------------------------------------------------------------- */
/* BACKUP / RESTORE                                                   */
/* ---------------------------------------------------------------- */

/** Export seluruh database jadi satu object JSON siap di-download. */
async function exportAllData() {
  const [tasks, reminders, settings] = await Promise.all([
    getTasks(),
    getReminders(),
    getAllSettings(),
  ]);
  return {
    meta: {
      app: 'Task Planner PWA',
      exportedAt: new Date().toISOString(),
      version: DB_VERSION,
    },
    tasks,
    reminders,
    settings,
  };
}

/**
 * Import data dari JSON hasil export.
 * Validasi struktur dulu sebelum menulis apa pun ke DB,
 * supaya file rusak/salah format tidak merusak data yang sudah ada.
 */
async function importAllData(jsonData) {
  if (!jsonData || typeof jsonData !== 'object') {
    throw new Error('Format file tidak valid.');
  }
  if (!Array.isArray(jsonData.tasks) || !Array.isArray(jsonData.reminders)) {
    throw new Error('Struktur file tidak sesuai (tasks/reminders tidak ditemukan).');
  }
  for (const task of jsonData.tasks) {
    if (!task.id || !task.title) {
      throw new Error('Salah satu data task tidak memiliki id/judul yang valid.');
    }
  }

  const db = await openDB();
  const tx = db.transaction(['tasks', 'reminders', 'settings'], 'readwrite');

  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);

    const taskStore = tx.objectStore('tasks');
    const reminderStore = tx.objectStore('reminders');
    const settingsStore = tx.objectStore('settings');

    jsonData.tasks.forEach((t) => taskStore.put(t));
    jsonData.reminders.forEach((r) => reminderStore.put(r));
    if (jsonData.settings) {
      Object.entries(jsonData.settings).forEach(([key, value]) => {
        settingsStore.put({ key, value });
      });
    }
  });
}

/** Hapus SEMUA data (dipanggil setelah confirmation dialog di UI). */
async function clearAllData() {
  const db = await openDB();
  const tx = db.transaction(['tasks', 'reminders', 'settings'], 'readwrite');
  tx.objectStore('tasks').clear();
  tx.objectStore('reminders').clear();
  tx.objectStore('settings').clear();
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

export {
  openDB,
  createTask,
  getTasks,
  getTaskById,
  updateTask,
  deleteTask,
  completeTask,
  createReminder,
  getReminders,
  updateReminder,
  deleteReminder,
  getSetting,
  setSetting,
  getAllSettings,
  exportAllData,
  importAllData,
  clearAllData,
  DEFAULT_SETTINGS,
};
