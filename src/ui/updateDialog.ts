// PWA 离线更新控制器：Service Worker 版本检查与一键刷新生效（UI 内联于设置中心「更新与关于」）

import { type AppSettings } from "../services/bridge";
import {
  applyPwaUpdate,
  checkForUpdates,
  getUpdateVersion,
  hasPendingPwaUpdate,
  type UpdateInfo,
} from "../services/updater";
import { setUpdateDialogState } from "../store/dialogStore";
import { flushReactUpdate } from "./reactMount";

export interface UpdateDialogDeps {
  withSavedDocuments: (install: () => Promise<void>) => Promise<void>;
  getSettings: () => AppSettings;
  setSettings: (patch: Partial<AppSettings>) => void;
  showToast: (msg: string) => void;
  openSettingsAbout?: () => Promise<void>;
}

let deps: UpdateDialogDeps | null = null;
let updBusy = false;

function d(): UpdateDialogDeps {
  if (!deps) throw new Error("更新控制器尚未初始化");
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
    flushReactUpdate(() => {
      setUpdateDialogState({ checking: false, info });
    });
    d().showToast("发现新版本，点击底部版本号刷新即可生效");
  } else if (info.state === "offline-ready") {
    if (!hasPendingPwaUpdate()) {
      flushReactUpdate(() => {
        setUpdateDialogState({ checking: false, info });
      });
    }
    d().showToast("离线缓存已就绪，断网时也能继续写作");
  }
}

export async function checkUpdatesInline(runCheck = true): Promise<void> {
  const cur = await getUpdateVersion();
  const hasPending = hasPendingPwaUpdate();
  if (hasPending) {
    const info: UpdateInfo = {
      state: "available",
      currentVersion: cur,
      hasUpdate: true,
      title: "发现新版本",
      message: "新版本已在后台下载完成，刷新页面即可立即生效（会先帮你保存当前文档）。",
    };
    flushReactUpdate(() => {
      setUpdateDialogState({ checking: false, busy: updBusy, info });
    });
    markVersionBadge(true);
    return;
  }

  if (!runCheck) {
    const info: UpdateInfo = {
      state: "current",
      currentVersion: cur,
      hasUpdate: false,
      title: "离线缓存就绪",
      message: "离线缓存就绪，可随时检查在线更新。",
    };
    flushReactUpdate(() => {
      setUpdateDialogState({ checking: false, busy: updBusy, info });
    });
    markVersionBadge(false);
    return;
  }

  const initial: UpdateInfo = {
    state: "checking",
    currentVersion: cur,
    hasUpdate: false,
    title: "正在检查更新",
    message: "正在核对最新离线版本…",
  };
  flushReactUpdate(() => {
    setUpdateDialogState({ checking: true, busy: updBusy, info: initial });
  });
  markVersionBadge(false);

  const info = await checkForUpdates();
  flushReactUpdate(() => {
    setUpdateDialogState({ checking: false, busy: updBusy, info });
  });
  markVersionBadge(info.hasUpdate);
}

/** 打开设置中心「更新与关于」页签并内联执行更新检查 */
export async function openUpdateDialog(runCheck = true): Promise<void> {
  await d().openSettingsAbout?.();
  await checkUpdatesInline(runCheck);
}

export async function checkUpdatesSilently(): Promise<void> {
  try {
    const info = await checkForUpdates();
    if (info.hasUpdate) {
      markVersionBadge(true);
      flushReactUpdate(() => {
        setUpdateDialogState({ checking: false, info });
      });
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
