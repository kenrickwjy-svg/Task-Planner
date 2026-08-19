/**
 * tasks.js
 * --------
 * Halaman Task List, form tambah/edit task (modal), dan Task Detail.
 * Semua akses data lewat db.js, semua render/DOM lewat helper di ui.js.
 */

import * as db from './db.js';
import {
  formatDateDisplay, formatCountdown, isOverdue, validateTask,
  sortTasks, filterTasks, escapeHTML, CATEGORY_COLORS, REMINDER_OPTIONS,
} from './utils.js';
import {
  showToast, openSheet, closeModal, confirmDialog,
  renderTaskCard, renderEmptyState, renderLoadingState, renderErrorState,
} from './ui.js';
import { scheduleReminder, calculateTriggerAt, cancelReminderTimer } from './notifications.js';

const CATEGORIES = ['Kuliah', 'Kerja', 'Joki', 'Personal'];
const PRIORITIES = ['Rendah', 'Sedang', 'Tinggi'];
const STATUSES = ['Belum mulai', 'Sedang dikerjakan', 'Selesai'];

let listState = {
  search: '',
  category: 'Semua',
  status: 'Semua',
  priority: 'Semua',
  overdueOnly: false,
  sortBy: 'deadline-asc',
};

/* ---------------------------------------------------------------- */
/* TASK LIST PAGE                                                     */
/* ---------------------------------------------------------------- */

async function renderTaskListPage(root) {
  root.innerHTML = `
    <div class="page-header">
      <h1>Tasks</h1>
    </div>
    <div class="search-bar">
      <span>🔍</span>
      <input type="text" id="search-input" placeholder="Cari judul task..." value="${escapeHTML(listState.search)}">
    </div>
    <div class="filter-row" id="filter-category"></div>
    <div class="filter-row" id="filter-status"></div>
    <div class="filter-row" id="filter-extra"></div>
    <div id="task-list-container">${renderLoadingState('Memuat tugas...')}</div>
    <div class="fab" data-action="add-task">+</div>
  `;

  renderFilterPills(root);

  root.querySelector('#search-input').addEventListener('input', (e) => {
    listState.search = e.target.value;
    refreshList(root);
  });

  root.querySelector('[data-action="add-task"]').addEventListener('click', () => openTaskForm());

  root.addEventListener('click', handleListDelegatedClick);

  await refreshList(root);
}

function renderFilterPills(root) {
  const catContainer = root.querySelector('#filter-category');
  catContainer.innerHTML = ['Semua', ...CATEGORIES].map((c) => pillHTML(c, listState.category === c, 'category')).join('');

  const statusContainer = root.querySelector('#filter-status');
  statusContainer.innerHTML = ['Semua', ...STATUSES].map((s) => pillHTML(s, listState.status === s, 'status')).join('');

  const extraContainer = root.querySelector('#filter-extra');
  extraContainer.innerHTML = `
    ${pillHTML('Terlambat saja', listState.overdueOnly, 'overdue')}
    ${sortPillHTML('deadline-asc', 'Deadline terdekat')}
    ${sortPillHTML('priority-desc', 'Prioritas tertinggi')}
    ${sortPillHTML('newest', 'Terbaru')}
    ${sortPillHTML('oldest', 'Terlama')}
  `;

  [catContainer, statusContainer, extraContainer].forEach((c) => {
    c.querySelectorAll('.filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => onFilterPillClick(pill, root));
    });
  });
}

function pillHTML(label, active, group) {
  return `<div class="filter-pill ${active ? 'active' : ''}" data-group="${group}" data-value="${escapeHTML(label)}">${escapeHTML(label)}</div>`;
}
function sortPillHTML(value, label) {
  return `<div class="filter-pill ${listState.sortBy === value ? 'active' : ''}" data-group="sort" data-value="${value}">↕ ${escapeHTML(label)}</div>`;
}

function onFilterPillClick(pill, root) {
  const group = pill.dataset.group;
  const value = pill.dataset.value;

  if (group === 'category') listState.category = value;
  else if (group === 'status') listState.status = value;
  else if (group === 'overdue') listState.overdueOnly = !listState.overdueOnly;
  else if (group === 'sort') listState.sortBy = value;

  renderFilterPills(root);
  refreshList(root);
}

async function refreshList(root) {
  const container = root.querySelector('#task-list-container');
  try {
    const allTasks = await db.getTasks();
    let tasks = filterTasks(allTasks, listState);
    tasks = sortTasks(tasks, listState.sortBy);

    if (tasks.length === 0) {
      container.innerHTML = renderEmptyState({
        emoji: '🗒️',
        title: allTasks.length === 0 ? 'Belum ada task' : 'Tidak ada hasil',
        desc: allTasks.length === 0
          ? 'Ketuk tombol + untuk menambahkan task pertamamu.'
          : 'Coba ubah kata kunci pencarian atau filter.',
      });
      return;
    }

    container.innerHTML = `<div class="task-list">${tasks.map(renderTaskCard).join('')}</div>`;
  } catch (err) {
    console.error(err);
    container.innerHTML = renderErrorState('Gagal memuat daftar task.');
  }
}

/** Event delegation untuk klik di dalam task list (buka detail / toggle selesai). */
function handleListDelegatedClick(e) {
  const toggle = e.target.closest('[data-action="toggle-complete"]');
  if (toggle) {
    e.stopPropagation();
    toggleComplete(toggle.dataset.taskId, e.currentTarget);
    return;
  }
  const card = e.target.closest('[data-action="open-task"]');
  if (card) {
    window.location.hash = `#/task/${card.dataset.taskId}`;
  }
}

async function toggleComplete(taskId, root) {
  const task = await db.getTaskById(taskId);
  if (!task) return;
  const newStatus = task.status === 'Selesai' ? 'Belum mulai' : 'Selesai';
  await db.updateTask(taskId, { status: newStatus });
  showToast(newStatus === 'Selesai' ? 'Task ditandai selesai ✅' : 'Task ditandai belum selesai');
  refreshList(root);
  window.dispatchEvent(new CustomEvent('tasks:changed'));
}

/* ---------------------------------------------------------------- */
/* TASK FORM (create / edit) — modal bottom-sheet                    */
/* ---------------------------------------------------------------- */

async function openTaskForm(existingTask = null, prefillDate = null) {
  const isEdit = !!existingTask;
  const t = existingTask || {
    title: '', description: '', category: 'Kuliah', priority: 'Sedang',
    status: 'Belum mulai', deadlineDate: prefillDate || '', deadlineTime: '18:00',
    reminders: [],
  };
  const existingReminders = isEdit ? await db.getReminders(existingTask.id) : [];
  const selectedReminderLabels = new Set(existingReminders.map((r) => r.label));

  const sheet = openSheet(`
    <h2 style="margin-bottom:16px;">${isEdit ? 'Edit Task' : 'Task Baru'}</h2>
    <div class="form-group">
      <label class="form-label">Judul</label>
      <input class="form-input" id="f-title" type="text" maxlength="120" value="${escapeHTML(t.title)}" placeholder="Mis. Kerjakan laporan statistik">
    </div>
    <div class="form-group">
      <label class="form-label">Kategori</label>
      <div class="chip-select" id="f-category">
        ${CATEGORIES.map((c) => `<div class="chip-option ${t.category === c ? 'selected' : ''}" data-value="${c}">${c}</div>`).join('')}
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Prioritas</label>
      <div class="chip-select" id="f-priority">
        ${PRIORITIES.map((p) => `<div class="chip-option ${t.priority === p ? 'selected' : ''}" data-value="${p}">${p}</div>`).join('')}
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Status</label>
      <div class="chip-select" id="f-status">
        ${STATUSES.map((s) => `<div class="chip-option ${t.status === s ? 'selected' : ''}" data-value="${s}">${s}</div>`).join('')}
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Tanggal deadline</label>
        <input class="form-input" id="f-date" type="date" value="${t.deadlineDate || ''}">
      </div>
      <div class="form-group">
        <label class="form-label">Jam deadline</label>
        <input class="form-input" id="f-time" type="time" value="${t.deadlineTime || '18:00'}">
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Deskripsi / catatan</label>
      <textarea class="form-textarea" id="f-desc" maxlength="1000" placeholder="Opsional...">${escapeHTML(t.description)}</textarea>
    </div>
    <div class="form-group">
      <label class="form-label">Reminder</label>
      <div class="chip-select" id="f-reminders">
        ${REMINDER_OPTIONS.map((r) => `<div class="chip-option ${selectedReminderLabels.has(r.label) ? 'selected' : ''}" data-value="${r.label}">${r.label}</div>`).join('')}
      </div>
    </div>
    <div id="f-error" style="color:var(--color-danger);font-size:0.82rem;margin-bottom:10px;"></div>
    <div class="btn-row">
      <button class="btn btn-secondary" id="f-cancel">Batal</button>
      <button class="btn btn-primary" id="f-save">${isEdit ? 'Simpan Perubahan' : 'Tambah Task'}</button>
    </div>
  `);

  setupChipGroup(sheet, '#f-category');
  setupChipGroup(sheet, '#f-priority');
  setupChipGroup(sheet, '#f-status');
  setupChipGroup(sheet, '#f-reminders', { multi: true });

  sheet.querySelector('#f-cancel').addEventListener('click', closeModal);

  sheet.querySelector('#f-save').addEventListener('click', async () => {
    const formData = {
      title: sheet.querySelector('#f-title').value.trim(),
      category: getSelectedChip(sheet, '#f-category') || 'Personal',
      priority: getSelectedChip(sheet, '#f-priority') || 'Sedang',
      status: getSelectedChip(sheet, '#f-status') || 'Belum mulai',
      deadlineDate: sheet.querySelector('#f-date').value || null,
      deadlineTime: sheet.querySelector('#f-time').value || '23:59',
      description: sheet.querySelector('#f-desc').value.trim(),
    };
    const selectedReminders = getSelectedChips(sheet, '#f-reminders');

    const { valid, errors } = validateTask(formData);
    if (!valid) {
      sheet.querySelector('#f-error').textContent = errors[0];
      return;
    }

    try {
      let savedTask;
      if (isEdit) {
        savedTask = await db.updateTask(existingTask.id, formData);
        // reset reminder lama, buat ulang sesuai pilihan baru
        const oldReminders = await db.getReminders(existingTask.id);
        await Promise.all(oldReminders.map((r) => { cancelReminderTimer(r.id); return db.deleteReminder(r.id); }));
      } else {
        savedTask = await db.createTask(formData);
      }

      if (formData.deadlineDate) {
        for (const label of selectedReminders) {
          const opt = REMINDER_OPTIONS.find((r) => r.label === label);
          if (!opt) continue;
          const triggerAt = calculateTriggerAt(formData.deadlineDate, formData.deadlineTime, opt.minutes);
          const reminder = await db.createReminder({ taskId: savedTask.id, triggerAt, label });
          scheduleReminder(reminder);
        }
      }

      closeModal();
      showToast(isEdit ? 'Task diperbarui 💫' : 'Task ditambahkan 🎉');
      window.dispatchEvent(new CustomEvent('tasks:changed'));
    } catch (err) {
      console.error(err);
      sheet.querySelector('#f-error').textContent = 'Gagal menyimpan task. Coba lagi.';
    }
  });
}

function setupChipGroup(sheet, selector, { multi = false } = {}) {
  const container = sheet.querySelector(selector);
  container.querySelectorAll('.chip-option').forEach((chip) => {
    chip.addEventListener('click', () => {
      if (multi) {
        chip.classList.toggle('selected');
      } else {
        container.querySelectorAll('.chip-option').forEach((c) => c.classList.remove('selected'));
        chip.classList.add('selected');
      }
    });
  });
}
function getSelectedChip(sheet, selector) {
  const el = sheet.querySelector(`${selector} .chip-option.selected`);
  return el ? el.dataset.value : null;
}
function getSelectedChips(sheet, selector) {
  return Array.from(sheet.querySelectorAll(`${selector} .chip-option.selected`)).map((c) => c.dataset.value);
}

/* ---------------------------------------------------------------- */
/* TASK DETAIL PAGE                                                    */
/* ---------------------------------------------------------------- */

async function renderTaskDetailPage(root, taskId) {
  root.innerHTML = renderLoadingState('Memuat detail task...');
  const task = await db.getTaskById(taskId);

  if (!task) {
    root.innerHTML = `
      <div class="page-header"><a href="#/tasks" class="icon-btn">←</a><h1>Detail</h1><span></span></div>
      ${renderEmptyState({ emoji: '🔎', title: 'Task tidak ditemukan', desc: 'Mungkin sudah dihapus.' })}
    `;
    return;
  }

  const overdue = isOverdue(task);
  const catColor = CATEGORY_COLORS[task.category] || 'var(--color-primary)';
  const countdownClass = overdue ? 'overdue' : '';

  root.innerHTML = `
    <div class="page-header">
      <a href="#/tasks" class="icon-btn">←</a>
      <h1 style="font-size:1.1rem;">Detail Task</h1>
      <div class="icon-btn" id="btn-edit">✎</div>
    </div>

    <div class="detail-hero">
      <div class="detail-title">${escapeHTML(task.title)}</div>
      <div class="detail-tags">
        <span class="category-tag" style="background:${catColor}">${escapeHTML(task.category)}</span>
        <span class="category-tag" style="background:var(--color-ink-soft)">${escapeHTML(task.priority)}</span>
      </div>
      <span class="countdown-badge ${countdownClass}">${overdue ? '⚠️ Overdue' : '⏳ ' + formatCountdown(task)}</span>
    </div>

    <div class="detail-section">
      <div class="detail-label">Status</div>
      <div class="detail-value">${escapeHTML(task.status)}</div>
    </div>
    <div class="detail-section">
      <div class="detail-label">Deadline</div>
      <div class="detail-value">${task.deadlineDate ? `${formatDateDisplay(task.deadlineDate)}, ${task.deadlineTime}` : 'Tidak diatur'}</div>
    </div>
    <div class="detail-section">
      <div class="detail-label">Deskripsi</div>
      <div class="detail-value">${task.description ? escapeHTML(task.description) : '<span style="color:var(--color-ink-soft)">Tidak ada catatan.</span>'}</div>
    </div>
    <div class="detail-section">
      <div class="detail-label">Dibuat</div>
      <div class="detail-value">${formatDateDisplay(task.createdAt.slice(0, 10))}</div>
    </div>

    <div class="btn-row" style="margin-top:20px;">
      <button class="btn btn-secondary" id="btn-toggle">${task.status === 'Selesai' ? 'Tandai Belum Selesai' : 'Tandai Selesai'}</button>
    </div>
    <div class="btn-row">
      <button class="btn btn-danger" id="btn-delete">Hapus Task</button>
    </div>
  `;

  root.querySelector('#btn-edit').addEventListener('click', () => openTaskForm(task));
  root.querySelector('#btn-toggle').addEventListener('click', async () => {
    const newStatus = task.status === 'Selesai' ? 'Belum mulai' : 'Selesai';
    await db.updateTask(task.id, { status: newStatus });
    showToast('Status diperbarui');
    window.dispatchEvent(new CustomEvent('tasks:changed'));
    renderTaskDetailPage(root, taskId);
  });
  root.querySelector('#btn-delete').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Hapus task ini?',
      desc: `"${task.title}" akan dihapus permanen beserta reminder-nya.`,
    });
    if (!ok) return;
    await db.deleteTask(task.id);
    showToast('Task dihapus');
    window.dispatchEvent(new CustomEvent('tasks:changed'));
    window.location.hash = '#/tasks';
  });
}

export { renderTaskListPage, renderTaskDetailPage, openTaskForm };
