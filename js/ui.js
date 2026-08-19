/**
 * ui.js
 * -----
 * Helper DOM yang dipakai lintas halaman: toast, modal sheet,
 * confirmation dialog, dan renderer task card (dengan signature
 * urgency ring). Dipisah dari app.js supaya tasks.js/calendar.js
 * bisa import tanpa circular dependency ke router.
 */

import { escapeHTML, formatDateDisplay, formatCountdown, getUrgencyRatio, getUrgencyZone, CATEGORY_COLORS, isOverdue, isDueSoon } from './utils.js';

const toastRoot = document.getElementById('toast-root');
const modalRoot = document.getElementById('modal-root');

function showToast(message, duration = 2200) {
  toastRoot.innerHTML = '';
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  toastRoot.appendChild(el);
  setTimeout(() => el.remove(), duration);
}

/** Tutup modal yang sedang terbuka. */
function closeModal() {
  modalRoot.innerHTML = '';
}

/** Tampilkan bottom-sheet modal berisi HTML kustom. Return element konten untuk attach listener. */
function openSheet(innerHTML, { center = false } = {}) {
  modalRoot.innerHTML = `
    <div class="modal-overlay ${center ? 'center' : ''}" id="modal-overlay">
      <div class="modal-sheet">
        ${center ? '' : '<div class="modal-handle"></div>'}
        ${innerHTML}
      </div>
    </div>
  `;
  const overlay = document.getElementById('modal-overlay');
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal();
  });
  return modalRoot.querySelector('.modal-sheet');
}

/** Dialog konfirmasi generik (dipakai sebelum hapus task / hapus semua data). */
function confirmDialog({ title, desc, confirmLabel = 'Hapus', cancelLabel = 'Batal', danger = true, emoji = '🗑️' }) {
  return new Promise((resolve) => {
    const sheet = openSheet(`
      <div class="confirm-icon">${emoji}</div>
      <div class="confirm-title">${escapeHTML(title)}</div>
      <div class="confirm-desc">${escapeHTML(desc)}</div>
      <div class="btn-row">
        <button class="btn btn-secondary" id="confirm-cancel">${escapeHTML(cancelLabel)}</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirm-ok">${escapeHTML(confirmLabel)}</button>
      </div>
    `, { center: true });

    sheet.querySelector('#confirm-cancel').addEventListener('click', () => {
      closeModal();
      resolve(false);
    });
    sheet.querySelector('#confirm-ok').addEventListener('click', () => {
      closeModal();
      resolve(true);
    });
  });
}

const ZONE_COLOR_VAR = {
  calm: 'var(--color-calm)',
  warn: 'var(--color-warn)',
  danger: 'var(--color-danger)',
};

/** SVG cincin urgency — signature element aplikasi. */
function renderUrgencyRing(task) {
  const ratio = task.status === 'Selesai' ? 1 : getUrgencyRatio(task);
  const zone = task.status === 'Selesai' ? 'calm' : getUrgencyZone(task);
  const color = task.status === 'Selesai' ? 'var(--color-secondary)' : ZONE_COLOR_VAR[zone];
  const r = 16;
  const circumference = 2 * Math.PI * r;
  const offset = circumference * (1 - ratio);
  const icon = task.status === 'Selesai' ? '✓' : categoryInitial(task.category);

  return `
    <svg class="urgency-ring" viewBox="0 0 40 40">
      <circle cx="20" cy="20" r="${r}" fill="none" stroke="var(--color-border)" stroke-width="3.5"></circle>
      <circle cx="20" cy="20" r="${r}" fill="none" stroke="${color}" stroke-width="3.5"
        stroke-linecap="round" stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"
        transform="rotate(-90 20 20)"></circle>
      <text x="20" y="24" text-anchor="middle" font-size="12" fill="${color}" font-family="var(--font-body)" font-weight="700">${icon}</text>
    </svg>
  `;
}

function categoryInitial(category) {
  return (category || '?').charAt(0);
}

const PRIORITY_FLAG = { Tinggi: '🔴', Sedang: '🟡', Rendah: '🟢' };

/** Render satu task card (dipakai di dashboard, task list, calendar day). */
function renderTaskCard(task) {
  const overdue = isOverdue(task);
  const soon = isDueSoon(task);
  const catColor = CATEGORY_COLORS[task.category] || 'var(--color-primary)';
  const deadlineText = task.deadlineDate
    ? `${formatDateDisplay(task.deadlineDate).split(',')[0]}, ${task.deadlineTime}`
    : 'Tanpa deadline';
  const deadlineClass = overdue ? 'overdue' : (soon ? 'soon' : '');

  return `
    <div class="task-card ${task.status === 'Selesai' ? 'completed' : ''}" data-task-id="${task.id}" data-action="open-task">
      ${renderUrgencyRing(task)}
      <div class="task-main">
        <div class="task-title">${escapeHTML(task.title)}</div>
        <div class="task-meta">
          <span class="category-tag" style="background:${catColor}">${escapeHTML(task.category)}</span>
          <span class="priority-flag">${PRIORITY_FLAG[task.priority] || ''}</span>
          <span class="task-deadline-text ${deadlineClass}">${overdue ? 'Terlambat' : deadlineText}</span>
        </div>
      </div>
      <div class="check-toggle ${task.status === 'Selesai' ? 'checked' : ''}" data-action="toggle-complete" data-task-id="${task.id}">
        ${task.status === 'Selesai' ? '✓' : ''}
      </div>
    </div>
  `;
}

function renderEmptyState({ emoji = '🌿', title, desc }) {
  return `
    <div class="state-block">
      <div class="state-emoji">${emoji}</div>
      <div class="state-title">${escapeHTML(title)}</div>
      <div class="state-desc">${escapeHTML(desc)}</div>
    </div>
  `;
}

function renderLoadingState(text = 'Memuat...') {
  return `<div class="state-block"><div class="spinner"></div><div class="state-desc">${escapeHTML(text)}</div></div>`;
}

function renderErrorState(desc = 'Terjadi kesalahan. Coba lagi.') {
  return renderEmptyState({ emoji: '⚠️', title: 'Ups, ada masalah', desc });
}

export {
  showToast,
  closeModal,
  openSheet,
  confirmDialog,
  renderUrgencyRing,
  renderTaskCard,
  renderEmptyState,
  renderLoadingState,
  renderErrorState,
};
