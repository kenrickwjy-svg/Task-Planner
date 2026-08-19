/**
 * calendar.js
 * -----------
 * Halaman Calendar: tampilan bulan, pilih tanggal, lihat task pada
 * tanggal tersebut, buka detail, atau tambah task baru di tanggal itu.
 */

import * as db from './db.js';
import { formatDateISO, formatDateDisplay, CATEGORY_COLORS } from './utils.js';
import { renderTaskCard, renderEmptyState, renderLoadingState } from './ui.js';
import { openTaskForm } from './tasks.js';

const DOW_LABELS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const MONTH_LABELS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

let viewDate = new Date(); // bulan yang sedang ditampilkan
let selectedDate = formatDateISO(new Date());

async function renderCalendarPage(root) {
  root.innerHTML = `
    <div class="page-header">
      <h1>Calendar</h1>
    </div>
    <div class="calendar-header">
      <div class="icon-btn" id="cal-prev">‹</div>
      <div class="calendar-month-label" id="cal-month-label"></div>
      <div class="icon-btn" id="cal-next">›</div>
    </div>
    <div class="calendar-grid" id="calendar-grid"></div>
    <div class="section-title"><span id="selected-date-label"></span></div>
    <div id="day-task-list">${renderLoadingState()}</div>
    <div class="fab" data-action="add-on-date">+</div>
  `;

  root.querySelector('#cal-prev').addEventListener('click', () => {
    viewDate.setMonth(viewDate.getMonth() - 1);
    renderMonth(root);
  });
  root.querySelector('#cal-next').addEventListener('click', () => {
    viewDate.setMonth(viewDate.getMonth() + 1);
    renderMonth(root);
  });
  root.querySelector('[data-action="add-on-date"]').addEventListener('click', () => {
    openTaskForm(null, selectedDate);
  });

  root.addEventListener('click', (e) => {
    const card = e.target.closest('[data-action="open-task"]');
    if (card) window.location.hash = `#/task/${card.dataset.taskId}`;
  });

  window.addEventListener('tasks:changed', () => renderMonth(root));

  await renderMonth(root);
}

async function renderMonth(root) {
  const allTasks = await db.getTasks();
  const tasksByDate = groupTasksByDate(allTasks);

  root.querySelector('#cal-month-label').textContent = `${MONTH_LABELS[viewDate.getMonth()]} ${viewDate.getFullYear()}`;

  const grid = root.querySelector('#calendar-grid');
  const firstOfMonth = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1);
  const startOffset = firstOfMonth.getDay(); // 0 = Minggu
  const daysInMonth = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 0).getDate();
  const todayStr = formatDateISO(new Date());

  let cellsHTML = DOW_LABELS.map((d) => `<div class="calendar-dow">${d}</div>`).join('');

  // Padding hari dari bulan sebelumnya
  const prevMonthDays = new Date(viewDate.getFullYear(), viewDate.getMonth(), 0).getDate();
  for (let i = startOffset - 1; i >= 0; i--) {
    cellsHTML += `<div class="calendar-day muted">${prevMonthDays - i}</div>`;
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = formatDateISO(new Date(viewDate.getFullYear(), viewDate.getMonth(), day));
    const dayTasks = tasksByDate[dateStr] || [];
    const isToday = dateStr === todayStr;
    const isSelected = dateStr === selectedDate;
    const dots = dayTasks.slice(0, 3).map((t) => `<span class="dot" style="background:${CATEGORY_COLORS[t.category] || '#999'}"></span>`).join('');

    cellsHTML += `
      <div class="calendar-day ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''}" data-date="${dateStr}">
        <span>${day}</span>
        <span class="dot-row">${dots}</span>
      </div>
    `;
  }

  // Padding hari dari bulan berikutnya biar grid genap 7 kolom
  const totalCells = startOffset + daysInMonth;
  const trailing = (7 - (totalCells % 7)) % 7;
  for (let i = 1; i <= trailing; i++) {
    cellsHTML += `<div class="calendar-day muted">${i}</div>`;
  }

  grid.innerHTML = cellsHTML;
  grid.querySelectorAll('.calendar-day[data-date]').forEach((cell) => {
    cell.addEventListener('click', () => {
      selectedDate = cell.dataset.date;
      renderMonth(root);
      renderDayTasks(root, tasksByDate[selectedDate] || []);
    });
  });

  renderDayTasks(root, tasksByDate[selectedDate] || []);
}

function renderDayTasks(root, dayTasks) {
  root.querySelector('#selected-date-label').textContent = formatDateDisplay(selectedDate);
  const container = root.querySelector('#day-task-list');
  if (dayTasks.length === 0) {
    container.innerHTML = renderEmptyState({
      emoji: '🌤️',
      title: 'Tidak ada task',
      desc: 'Tidak ada deadline di tanggal ini. Ketuk + untuk menambahkan.',
    });
    return;
  }
  container.innerHTML = `<div class="task-list">${dayTasks.map(renderTaskCard).join('')}</div>`;
}

function groupTasksByDate(tasks) {
  const map = {};
  tasks.forEach((t) => {
    if (!t.deadlineDate) return;
    if (!map[t.deadlineDate]) map[t.deadlineDate] = [];
    map[t.deadlineDate].push(t);
  });
  return map;
}

export { renderCalendarPage };
