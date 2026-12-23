// PWA 离线更新管理器：基于 vite-plugin-pwa（Workbox + virtual:pwa-register）

import { registerSW } from "virtual:pwa-register";
import { version } from "../../package.json";
import { APP_NAME } from "../appInfo";
import { bridge } from "./bridge";

export type PwaUpdateState =
  | "idle"
  | "checking"
  | "available"
  | "current"
  | "offline-ready"
  | "unsupported";

export interface UpdateInfo {
  state: PwaUpdateState;
  currentVersion: string;
  hasUpdate: boolean;
  title: string;
  message: string;
}

let swRegistration: ServiceWorkerRegistration | null = null;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let pendingUpdate = false;
let updateCallback: ((info: UpdateInfo) => void) | null = null;
let registered = false;

export function getUpdateVersion(): Promise<string> {
  return bridge.getAppVersion().catch(() => version);
}

function makeInfo(state: PwaUpdateState, currentVersion: string, message?: string): UpdateInfo {
  const hasUpdate = state === "available";
  const defaults: Record<PwaUpdateState, { title: string; message: string }> = {
    idle: {
      title: "离线缓存就绪",
      message: "已准备好离线写作环境，点击「检查更新」可立即检查新版本。",
    },
    checking: {
      title: "正在检查更新",
      message: "正在向服务器核对最新网页版本…",
    },
    available: {
      title: "发现新版本",
      message: "新版本已在后台下载完成，刷新页面即可立即生效（会先帮你保存当前文档）。",
    },
    current: {
      title: "已是最新版本",
      message: `${APP_NAME} v${currentVersion.replace(/^v+/i, "")} · 当前已是最新版本。`,
    },
    "offline-ready": {
      title: "已支持离线使用",
      message: "应用资源已缓存到本地，断网时也可以继续打开与写作。",
    },
    unsupported: {
      title: "当前为开发预览模式",
      message: "离线缓存与自动更新仅在生产构建（HTTPS / localhost）下启用。",
    },
  };
  return {
    state,
    currentVersion,
    hasUpdate,
    title: defaults[state].title,
    message: message || defaults[state].message,
  };
}

function isPwaEnabled(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    (import.meta.env.PROD || import.meta.env.VITE_PWA_DEV === "true")
  );
}

/** 初始化 Service Worker 注册（通过 vite-plugin-pwa 生成的 Workbox SW） */
export async function initPwaUpdater(onUpdate?: (info: UpdateInfo) => void): Promise<void> {
  if (onUpdate) updateCallback = onUpdate;
  if (!isPwaEnabled() || registered) return;
  registered = true;

  updateSWFn = registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, reg) {
      swRegistration = reg ?? null;
      if (reg?.waiting && navigator.serviceWorker.controller) {
        pendingUpdate = true;
        void getUpdateVersion().then((cur) => {
          updateCallback?.(makeInfo("available", cur));
        });
      }
    },
    onNeedRefresh() {
      pendingUpdate = true;
      void getUpdateVersion().then((cur) => {
        updateCallback?.(makeInfo("available", cur));
      });
    },
    onOfflineReady() {
      void getUpdateVersion().then((cur) => {
        updateCallback?.(makeInfo("offline-ready", cur));
      });
    },
    onRegisterError(err) {
      registered = false;
      console.warn("Service Worker 注册失败:", err);
    },
  });
}

/** 手动或静默触发一次 Service Worker 更新检查 */
export async function checkForUpdates(): Promise<UpdateInfo> {
  const currentVersion = await getUpdateVersion();
  if (!isPwaEnabled()) {
    return makeInfo("unsupported", currentVersion);
  }

  if (pendingUpdate) {
    return makeInfo("available", currentVersion);
  }

  try {
    const reg = swRegistration ?? (await navigator.serviceWorker.getRegistration("./"));
    if (!reg) return makeInfo("unsupported", currentVersion);
    swRegistration = reg;

    await reg.update();

    if (reg.waiting && navigator.serviceWorker.controller) {
      pendingUpdate = true;
      return makeInfo("available", currentVersion);
    }

    if (reg.installing) {
      const installing = reg.installing;
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 4000);
        installing.addEventListener("statechange", () => {
          if (installing.state === "installed" || installing.state === "redundant") {
            window.clearTimeout(timer);
            resolve();
          }
        });
      });
      if (reg.waiting && navigator.serviceWorker.controller) {
        pendingUpdate = true;
        return makeInfo("available", currentVersion);
      }
    }

    return pendingUpdate
      ? makeInfo("available", currentVersion)
      : makeInfo("current", currentVersion);
  } catch {
    return makeInfo("current", currentVersion, "暂时无法连接更新服务器，当前可继续离线使用。");
  }
}

/** 激活等待中的新版本 Service Worker 并刷新页面 */
export async function applyPwaUpdate(): Promise<void> {
  if (updateSWFn) {
    await updateSWFn(true);
    return;
  }
  window.location.reload();
}

export function hasPendingPwaUpdate(): boolean {
  return pendingUpdate;
}

/** 仅用于测试重置内部状态 */
export function _resetPwaUpdaterForTests(): void {
  swRegistration = null;
  updateSWFn = null;
  pendingUpdate = false;
  updateCallback = null;
  registered = false;
}
