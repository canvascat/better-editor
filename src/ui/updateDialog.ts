// PWA 离线更新弹窗：Service Worker 版本检查与一键刷新生效

import { openProjectRepo } from './projectShare';
import { type AppSettings } from '../services/bridge';
import {
  applyPwaUpdate,
  checkForUpdates,
  getUpdateVersion,
  hasPendingPwaUpdate,
  type UpdateInfo,
} from '../services/updater';
import { $ } from './dom';

export interface UpdateDialogDeps {
  withSavedDocuments: (install: () => Promise<void>) => Promise<void>;
  getSettings: () => AppSettings;
  setSettings: (patch: Partial<AppSettings>) => void;
  showToast: (msg: string) => void;
}

let deps: UpdateDialogDeps | null = null;
let updBusy = false;

function d(): UpdateDialogDeps {
  if (!deps) throw new Error('更新弹窗尚未初始化');
  return deps;
}

export function initUpdateDialog(next: UpdateDialogDeps): void {
  deps = next;
}

export function normalizeVer(v?: string | null): string {
  return (v || '').trim().replace(/^[vV]+/, '');
}

export function fmtVer(v?: string | null): string {
  const clean = normalizeVer(v);
  return clean ? `v${clean}` : '—';
}

function markVersionBadge(hasUpdate: boolean): void {
  $('btn-version').classList.toggle('has-update', hasUpdate);
}

function renderUpdateDialog(info: UpdateInfo, checking = false): void {
  const curText = fmtVer(info.currentVersion);
  $('upd-current').textContent = curText;
  const dlg = $<HTMLDialogElement>('update-dialog');
  dlg.dataset.state = checking ? 'checking' : info.hasUpdate ? 'available' : 'current';
  $('upd-title').textContent = checking ? '正在检查更新' : info.title;
  $('upd-status').textContent = checking ? '正在核对最新离线版本…' : info.message;

  const autoCheck = document.getElementById('upd-auto-check') as HTMLInputElement | null;
  if (autoCheck) autoCheck.checked = d().getSettings().autoCheckUpdate !== false;

  const primary = $<HTMLButtonElement>('upd-primary');
  const recheck = $<HTMLButtonElement>('upd-recheck');
  const later = $<HTMLButtonElement>('upd-later');

  primary.classList.toggle('hidden', checking || !info.hasUpdate);
  primary.disabled = updBusy;
  primary.textContent = '刷新并更新';

  recheck.classList.toggle('hidden', checking || info.hasUpdate);
  recheck.disabled = updBusy;

  later.textContent = info.hasUpdate ? '稍后' : '关闭';
  later.disabled = updBusy;

  markVersionBadge(info.hasUpdate);
}

export function handlePwaUpdateEvent(info: UpdateInfo): void {
  if (info.state === 'available') {
    markVersionBadge(true);
    d().showToast('发现新版本，点击底部版本号刷新即可生效');
  } else if (info.state === 'offline-ready') {
    d().showToast('离线缓存已就绪，断网时也能继续写作');
  }
}

export async function openUpdateDialog(runCheck = true): Promise<void> {
  const dlg = $<HTMLDialogElement>('update-dialog');
  const cur = await getUpdateVersion();
  const initial: UpdateInfo = hasPendingPwaUpdate()
    ? {
        state: 'available',
        currentVersion: cur,
        hasUpdate: true,
        title: '发现新版本',
        message: '新版本已在后台下载完成，刷新页面即可立即生效（会先帮你保存当前文档）。',
      }
    : {
        state: 'checking',
        currentVersion: cur,
        hasUpdate: false,
        title: '正在检查更新',
        message: '正在核对最新离线版本…',
      };

  renderUpdateDialog(initial, runCheck && !hasPendingPwaUpdate());
  if (!dlg.open) dlg.showModal();
  if (!runCheck || hasPendingPwaUpdate()) return;

  const info = await checkForUpdates();
  if (dlg.open) renderUpdateDialog(info, false);
  else markVersionBadge(info.hasUpdate);
}

export async function checkUpdatesSilently(): Promise<void> {
  try {
    const info = await checkForUpdates();
    if (info.hasUpdate) {
      markVersionBadge(true);
      d().showToast('发现新版本，点击底部版本号刷新即可生效');
    }
  } catch {
    // 静默检查失败不打扰写作
  }
}

export function bindUpdateDialogEvents(): void {
  $('upd-primary').addEventListener('click', () => {
    if (updBusy) return;
    updBusy = true;
    const primary = $<HTMLButtonElement>('upd-primary');
    primary.disabled = true;
    primary.textContent = '正在应用更新…';
    void d()
      .withSavedDocuments(async () => {
        await applyPwaUpdate();
      })
      .catch((err) => {
        d().showToast(`应用更新失败：${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => {
        updBusy = false;
        primary.disabled = false;
        primary.textContent = '刷新并更新';
      });
  });

  $('upd-recheck').addEventListener('click', () => void openUpdateDialog(true));
  $('upd-star').addEventListener('click', () => void openProjectRepo());

  const autoCheck = document.getElementById('upd-auto-check') as HTMLInputElement | null;
  autoCheck?.addEventListener('change', (e) => {
    const on = (e.target as HTMLInputElement).checked;
    d().setSettings({ autoCheckUpdate: on });
    const mirror = document.getElementById('set-auto-update') as HTMLInputElement | null;
    if (mirror) mirror.checked = on;
  });
}
