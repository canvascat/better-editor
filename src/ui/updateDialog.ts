// PWA 离线更新弹窗：Service Worker 版本检查与一键刷新生效（UI 由 React UpdateDialog 承载）

import { ensureAppDialogsMounted } from "../components/mountAppDialogs";
import { type AppSettings } from "../services/bridge";
import {
  applyPwaUpdate,
  checkForUpdates,
  getUpdateVersion,
  hasPendingPwaUpdate,
  type UpdateInfo,
} from "../services/updater";
import { dialogStore, setUpdateDialogState } from "../store/dialogStore";
import { flushReactUpdate } from "./reactMount";

export interface UpdateDialogDeps {
  withSavedDocuments: (install: () => Promise<void>) => Promise<void>;
  getSettings: () => AppSettings;
  setSettings: (patch: Partial<AppSettings>) => void;
  showToast: (msg: string) => void;
}

let deps: UpdateDialogDeps | null = null;
let updBusy = false;

function d(): UpdateDialogDeps {
  if (!deps) throw new Error("更新弹窗尚未初始化");
  return deps;
}

export function initUpdateDialog(next: UpdateDialogDeps): void {
  deps = next;
}

export function normalizeVer(v?: string | null): string {
  return (v || "").trim().replace(/^[vV]+/, "");
}

export function fmtVer(v?: string | null): string {
  const clean = normalizeVer(v);
  return clean ? `v${clean}` : "—";
}

function markVersionBadge(hasUpdate: boolean): void {
  document.getElementById("btn-version")?.classList.toggle("has-update", hasUpdate);
}

export function handlePwaUpdateEvent(info: UpdateInfo): void {
  if (info.state === "available") {
    markVersionBadge(true);
    d().showToast("发现新版本，点击底部版本号刷新即可生效");
  } else if (info.state === "offline-ready") {
    d().showToast("离线缓存已就绪，断网时也能继续写作");
  }
}

export async function openUpdateDialog(runCheck = true): Promise<void> {
  ensureAppDialogsMounted();
  const cur = await getUpdateVersion();
  const hasPending = hasPendingPwaUpdate();
  const initial: UpdateInfo = hasPending
    ? {
        state: "available",
        currentVersion: cur,
        hasUpdate: true,
        title: "发现新版本",
        message: "新版本已在后台下载完成，刷新页面即可立即生效（会先帮你保存当前文档）。",
      }
    : {
        state: "checking",
        currentVersion: cur,
        hasUpdate: false,
        title: "正在检查更新",
        message: "正在核对最新离线版本…",
      };

  const checking = runCheck && !hasPending;
  flushReactUpdate(() => {
    setUpdateDialogState({ open: true, checking, busy: updBusy, info: initial });
  });
  markVersionBadge(initial.hasUpdate);
  if (!runCheck || hasPending) return;

  const info = await checkForUpdates();
  if (dialogStore.getState().update.open) {
    flushReactUpdate(() => {
      setUpdateDialogState({ checking: false, busy: updBusy, info });
    });
  }
  markVersionBadge(info.hasUpdate);
}

export async function checkUpdatesSilently(): Promise<void> {
  try {
    const info = await checkForUpdates();
    if (info.hasUpdate) {
      markVersionBadge(true);
      d().showToast("发现新版本，点击底部版本号刷新即可生效");
    }
  } catch {
    // 静默检查失败不打扰写作
  }
}

export function triggerApplyPwaUpdate(): void {
  if (updBusy) return;
  updBusy = true;
  flushReactUpdate(() => {
    setUpdateDialogState({ busy: true });
  });
  void d()
    .withSavedDocuments(async () => {
      await applyPwaUpdate();
    })
    .catch((err) => {
      d().showToast(`应用更新失败：${err instanceof Error ? err.message : String(err)}`);
    })
    .finally(() => {
      updBusy = false;
      flushReactUpdate(() => {
        setUpdateDialogState({ busy: false });
      });
    });
}

export function triggerRecheckUpdate(): void {
  void openUpdateDialog(true);
}

export function toggleAutoCheckUpdate(on: boolean): void {
  d().setSettings({ autoCheckUpdate: on });
  const mirror = document.getElementById("set-auto-update") as HTMLInputElement | null;
  if (mirror) mirror.checked = on;
}

export function bindUpdateDialogEvents(): void {
  // React 更新弹窗自行绑定事件，保留空导出兼容既有调用
}
