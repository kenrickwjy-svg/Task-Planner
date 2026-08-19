/**
 * settings.js
 * -----------
 * Halaman Settings: nama pengguna, notifikasi, tema, default reminder,
 * export/import JSON (backup manual), hapus semua data, info app.
 */

import * as db from './db.js';
import { showToast, confirmDialog } from './ui.js';
import { REMINDER_OPTIONS } from './utils.js';
import { requestNotificationPermission, isNotificationEnabled, scheduleAllPendingReminders, sendTestNotification } from './notifications.js';

const APP_VERSION = '1.0.0';

async function renderSettingsPage(root) {
  const settings = await db.getAllSettings();
  const notifEnabled = await isNotificationEnabled();

  root.innerHTML = `
    <div class="page-header"><h1>Settings</h1></div>

    <div class="settings-group-title">Profil</div>
    <div class="settings-group">
      <div class="settings-row">
        <div class="settings-row-label"><span>Nama pengguna</span></div>
        <input class="form-input" id="s-username" style="max-width:160px;text-align:right;" value="${escapeAttr(settings.userName)}" placeholder="Nama kamu">
      </div>
    </div>

    <div class="settings-group-title">Notifikasi</div>
    <div class="settings-group">
      <div class="settings-row">
        <div class="settings-row-label">
          <span>Notifikasi deadline</span>
          <span class="settings-row-sub">${notifEnabled ? 'Aktif' : 'Nonaktif — ketuk untuk mengaktifkan'}</span>
        </div>
        <div class="switch ${notifEnabled ? 'on' : ''}" id="s-notif-toggle"></div>
      </div>
      <div class="settings-row">
        <div class="settings-row-label"><span>Reminder default</span></div>
        <select class="form-select" id="s-default-reminder" style="max-width:150px;">
          ${REMINDER_OPTIONS.map((r) => `<option value="${r.label}" ${settings.defaultReminder === r.label ? 'selected' : ''}>${r.label}</option>`).join('')}
        </select>
      </div>
      <div class="settings-row" id="s-test-notif" style="cursor:pointer;">
        <div class="settings-row-label"><span>🔔 Tes notifikasi sekarang</span><span class="settings-row-sub">Cek apakah notifikasi bisa muncul di perangkat ini</span></div>
        <span>›</span>
      </div>
    </div>

    <div class="settings-group-title">Tampilan</div>
    <div class="settings-group">
      <div class="settings-row">
        <div class="settings-row-label"><span>Tema gelap</span></div>
        <div class="switch ${settings.theme === 'dark' ? 'on' : ''}" id="s-theme-toggle"></div>
      </div>
    </div>

    <div class="settings-group-title">Data & Backup</div>
    <div class="settings-group">
      <div class="settings-row" id="s-export" style="cursor:pointer;">
        <div class="settings-row-label"><span>Export data (.json)</span><span class="settings-row-sub">Simpan salinan semua task ke file</span></div>
        <span>›</span>
      </div>
      <div class="settings-row" id="s-import" style="cursor:pointer;">
        <div class="settings-row-label"><span>Import data (.json)</span><span class="settings-row-sub">Pulihkan dari file backup</span></div>
        <span>›</span>
      </div>
      <input type="file" id="s-import-input" accept="application/json" style="display:none;">
      <div class="settings-row" id="s-clear" style="cursor:pointer;">
        <div class="settings-row-label"><span style="color:var(--color-danger);">Hapus semua data</span></div>
        <span>›</span>
      </div>
    </div>

    <div class="settings-group-title">Tentang</div>
    <div class="settings-group">
      <div class="settings-row"><div class="settings-row-label"><span>Rencana — Task Planner</span><span class="settings-row-sub">Versi ${APP_VERSION} · dibuat dengan 💛</span></div></div>
    </div>
  `;

  root.querySelector('#s-username').addEventListener('change', async (e) => {
    await db.setSetting('userName', e.target.value.trim());
    showToast('Nama disimpan');
  });

  root.querySelector('#s-notif-toggle').addEventListener('click', async (e) => {
    if (notifEnabled) {
      await db.setSetting('notificationsEnabled', false);
      showToast('Notifikasi dinonaktifkan');
      renderSettingsPage(root);
      return;
    }
    const result = await requestNotificationPermission();
    if (result.granted) {
      showToast('Notifikasi diaktifkan 🔔');
      scheduleAllPendingReminders();
    } else {
      showToast(result.reason || 'Izin notifikasi tidak diberikan');
    }
    renderSettingsPage(root);
  });

  root.querySelector('#s-default-reminder').addEventListener('change', async (e) => {
    await db.setSetting('defaultReminder', e.target.value);
    showToast('Reminder default disimpan');
  });

  root.querySelector('#s-theme-toggle').addEventListener('click', async () => {
    const newTheme = settings.theme === 'dark' ? 'light' : 'dark';
    await db.setSetting('theme', newTheme);
    document.documentElement.setAttribute('data-theme', newTheme);
    renderSettingsPage(root);
  });

  root.querySelector('#s-test-notif').addEventListener('click', async () => {
    const result = await sendTestNotification();
    if (result.success) {
      showToast('Notifikasi tes terkirim — cek notification center 🔔');
    } else {
      showToast(result.reason);
    }
  });

  root.querySelector('#s-export').addEventListener('click', exportData);

  root.querySelector('#s-import').addEventListener('click', () => {
    root.querySelector('#s-import-input').click();
  });
  root.querySelector('#s-import-input').addEventListener('change', (e) => importData(e, root));

  root.querySelector('#s-clear').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Hapus semua data?',
      desc: 'Semua task, reminder, dan pengaturan akan dihapus permanen dari perangkat ini. Aksi ini tidak bisa dibatalkan.',
      confirmLabel: 'Ya, hapus semua',
      emoji: '⚠️',
    });
    if (!ok) return;
    await db.clearAllData();
    showToast('Semua data telah dihapus');
    renderSettingsPage(root);
    window.dispatchEvent(new CustomEvent('tasks:changed'));
  });
}

async function exportData() {
  try {
    const data = await db.exportAllData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `rencana-backup-${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Backup berhasil diunduh 📦');
  } catch (err) {
    console.error(err);
    showToast('Gagal export data');
  }
}

async function importData(e, root) {
  const file = e.target.files[0];
  if (!file) return;

  try {
    const text = await file.text();
    const json = JSON.parse(text);
    await db.importAllData(json);
    showToast('Data berhasil diimport ✅');
    window.dispatchEvent(new CustomEvent('tasks:changed'));
    renderSettingsPage(root);
  } catch (err) {
    console.error(err);
    showToast(`Import gagal: ${err.message || 'file tidak valid'}`);
  } finally {
    e.target.value = '';
  }
}

function escapeAttr(str) {
  return (str || '').replace(/"/g, '&quot;');
}

export { renderSettingsPage };
