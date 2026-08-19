/**
 * app.js
 * ------
 * Entry point aplikasi: hash-router sederhana, render Dashboard,
 * inisialisasi tema, registrasi service worker, dan penjadwalan
 * ulang reminder saat app dibuka.
 */

import * as db from './db.js';
import {
  isOverdue, isDueToday, isDueSoon, CATEGORY_COLORS, formatDateISO,
} from './utils.js';
import { renderTaskCard, renderEmptyState, renderLoadingState } from './ui.js';
import { renderTaskListPage, renderTaskDetailPage } from './tasks.js';
import { renderCalendarPage } from './calendar.js';
import { renderSettingsPage } from './settings.js';
import { scheduleAllPendingReminders, hasAskedBefore, requestNotificationPermission } from './notifications.js';
import { showToast, openSheet, closeModal } from './ui.js';

const pageRoot = document.getElementById('page-root');
const CATEGORIES = ['Kuliah', 'Kerja', 'Joki', 'Personal'];

/* ---------------------------------------------------------------- */
/* ROUTER                                                             */
/* ---------------------------------------------------------------- */

const routes = [
  { pattern: /^\/$/, handler: renderDashboard },
  { pattern: /^\/tasks$/, handler: (root) => renderTaskListPage(root) },
  { pattern: /^\/task\/(.+)$/, handler: (root, m) => renderTaskDetailPage(root, m[1]) },
  { pattern: /^\/calendar$/, handler: (root) => renderCalendarPage(root) },
  { pattern: /^\/settings$/, handler: (root) => renderSettingsPage(root) },
];

function router() {
  const hash = window.location.hash.replace('#', '') || '/';
  const match = routes.find((r) => r.pattern.test(hash));

  updateActiveNav(hash);

  if (!match) {
    pageRoot.innerHTML = renderEmptyState({ emoji: '❓', title: 'Halaman tidak ditemukan', desc: 'Coba kembali ke Home.' });
    return;
  }
  const m = hash.match(match.pattern);
  closeModal();
  match.handler(pageRoot, m);
  window.scrollTo(0, 0);
}

function updateActiveNav(hash) {
  const topLevel = `/${hash.split('/')[1] || ''}`;
  document.querySelectorAll('.nav-item').forEach((item) => {
    const route = item.dataset.route;
    const isActive = route === topLevel || (route === '/' && topLevel === '/');
    item.classList.toggle('active', route === topLevel);
  });
  // Task detail (hash starts with /task/) should keep "Tasks" nav active
  if (hash.startsWith('/task/')) {
    document.querySelectorAll('.nav-item').forEach((item) => {
      item.classList.toggle('active', item.dataset.route === '/tasks');
    });
  }
}

/* ---------------------------------------------------------------- */
/* DASHBOARD                                                          */
/* ---------------------------------------------------------------- */

async function renderDashboard(root) {
  root.innerHTML = renderLoadingState('Menyiapkan dashboard...');
  const settings = await db.getAllSettings();
  const allTasks = await db.getTasks();

  const todayTasks = allTasks.filter(isDueToday);
  const unfinished = allTasks.filter((t) => t.status !== 'Selesai');
  const dueSoon = allTasks.filter(isDueSoon);
  const overdue = allTasks.filter(isOverdue);

  const upcoming = [...unfinished]
    .filter((t) => t.deadlineDate)
    .sort((a, b) => new Date(`${a.deadlineDate}T${a.deadlineTime || '23:59'}`) - new Date(`${b.deadlineDate}T${b.deadlineTime || '23:59'}`))
    .slice(0, 5);

  const todayDoneCount = todayTasks.filter((t) => t.status === 'Selesai').length;
  const todayProgress = todayTasks.length ? Math.round((todayDoneCount / todayTasks.length) * 100) : 0;

  const greeting = getGreeting();
  const name = settings.userName ? `, ${escapeName(settings.userName)}` : '';

  root.innerHTML = `
    <div class="page-header">
      <div>
        <div class="greeting">${greeting}${name} 👋</div>
        <div class="greeting-sub">${todayTasks.length === 0 ? 'Tidak ada deadline hari ini. Nikmati harimu!' : `Ada ${todayTasks.length} task hari ini`}</div>
      </div>
      <a href="#/settings" class="icon-btn">⚙️</a>
    </div>

    <div class="stat-grid">
      <div class="stat-card"><div class="stat-value">${todayTasks.length}</div><div class="stat-label">Task hari ini</div></div>
      <div class="stat-card"><div class="stat-value">${unfinished.length}</div><div class="stat-label">Belum selesai</div></div>
      <div class="stat-card warn"><div class="stat-value">${dueSoon.length}</div><div class="stat-label">Mendekati deadline</div></div>
      <div class="stat-card danger"><div class="stat-value">${overdue.length}</div><div class="stat-label">Terlambat</div></div>
    </div>

    <div class="section-title">Daily Overview</div>
    <div class="category-grid">
      ${CATEGORIES.map((cat) => {
        const count = todayTasks.filter((t) => t.category === cat).length;
        return `
          <div class="category-chip">
            <span class="category-dot" style="background:${CATEGORY_COLORS[cat]}"></span>
            <div>
              <div class="cat-name">${cat}</div>
              <div class="cat-count">${count} tugas</div>
            </div>
          </div>
        `;
      }).join('')}
    </div>

    <div class="overall-progress">
      <div style="display:flex;justify-content:space-between;font-size:0.85rem;">
        <span>Progress hari ini</span>
        <strong>${todayProgress}%</strong>
      </div>
      <div class="progress-bar-track"><div class="progress-bar-fill" style="width:${todayProgress}%"></div></div>
    </div>

    <div class="section-title">
      <span>Tugas Hari Ini</span>
      <a href="#/tasks" class="see-all">Lihat semua</a>
    </div>
    <div id="today-list">
      ${todayTasks.length ? `<div class="task-list">${todayTasks.map(renderTaskCard).join('')}</div>`
        : renderEmptyState({ emoji: '🌿', title: 'Tidak ada task hari ini', desc: 'Waktunya bernapas sejenak, atau kerjakan lebih awal.' })}
    </div>

    <div class="section-title">
      <span>Deadline Terdekat</span>
      <a href="#/calendar" class="see-all">Kalender</a>
    </div>
    <div id="upcoming-list">
      ${upcoming.length ? `<div class="task-list">${upcoming.map(renderTaskCard).join('')}</div>`
        : renderEmptyState({ emoji: '✨', title: 'Semua aman', desc: 'Belum ada deadline mendatang.' })}
    </div>
  `;

  root.addEventListener('click', (e) => {
    const toggle = e.target.closest('[data-action="toggle-complete"]');
    const card = e.target.closest('[data-action="open-task"]');
    if (toggle) {
      e.stopPropagation();
      toggleTaskFromDashboard(toggle.dataset.taskId);
    } else if (card) {
      window.location.hash = `#/task/${card.dataset.taskId}`;
    }
  });

  window.addEventListener('tasks:changed', () => renderDashboard(root), { once: true });

  maybeShowNotificationPrompt();
}

async function toggleTaskFromDashboard(taskId) {
  const task = await db.getTaskById(taskId);
  if (!task) return;
  const newStatus = task.status === 'Selesai' ? 'Belum mulai' : 'Selesai';
  await db.updateTask(taskId, { status: newStatus });
  window.dispatchEvent(new CustomEvent('tasks:changed'));
}

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 11) return 'Selamat pagi';
  if (hour < 15) return 'Selamat siang';
  if (hour < 18) return 'Selamat sore';
  return 'Selamat malam';
}

function escapeName(name) {
  const div = document.createElement('div');
  div.textContent = name;
  return div.innerHTML;
}

/* ---------------------------------------------------------------- */
/* NOTIFICATION ONBOARDING (jelaskan dulu sebelum minta permission)   */
/* ---------------------------------------------------------------- */

async function maybeShowNotificationPrompt() {
  const asked = await hasAskedBefore();
  if (asked) return;

  const sheet = openSheet(`
    <div class="confirm-icon">🔔</div>
    <div class="confirm-title">Aktifkan Pengingat?</div>
    <div class="confirm-desc">Rencana bisa mengingatkanmu sebelum deadline tiba — misalnya "Tugas Statistik deadline 1 jam lagi". Kamu bisa ubah ini kapan saja lewat Settings.</div>
    <div class="btn-row">
      <button class="btn btn-secondary" id="notif-later">Nanti saja</button>
      <button class="btn btn-primary" id="notif-allow">Aktifkan</button>
    </div>
  `, { center: true });

  sheet.querySelector('#notif-later').addEventListener('click', async () => {
    await db.setSetting('notificationPermissionAsked', false); // izinkan tanya lagi lain kali kalau user memilih "nanti"
    closeModal();
  });
  sheet.querySelector('#notif-allow').addEventListener('click', async () => {
    const result = await requestNotificationPermission();
    closeModal();
    if (result.granted) {
      showToast('Pengingat diaktifkan 🔔');
      scheduleAllPendingReminders();
    } else if (result.reason) {
      showToast(result.reason);
    }
  });
}

/* ---------------------------------------------------------------- */
/* INIT                                                                */
/* ---------------------------------------------------------------- */

async function init() {
  // Terapkan tema tersimpan sebelum render pertama (hindari flash warna salah)
  const theme = await db.getSetting('theme');
  if (theme === 'dark') document.documentElement.setAttribute('data-theme', 'dark');

  window.addEventListener('hashchange', router);
  router();

  await scheduleAllPendingReminders();

  registerServiceWorker();

  // Sembunyikan splash screen setelah app siap
  setTimeout(() => {
    const splash = document.getElementById('splash');
    if (splash) {
      splash.classList.add('hide');
      setTimeout(() => splash.remove(), 400);
    }
  }, 500);
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('service-worker.js').catch((err) => {
      console.warn('Registrasi service worker gagal:', err);
    });
  });
}

init();
