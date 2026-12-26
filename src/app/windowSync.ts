// 外部同步交互阻塞判定、聚焦合并重检与延迟动作唤醒

import { isSessionInteractionBlocked } from "../core/sessionGuard";
import { bridge } from "../services/bridge";
import { hasOpenModalDialog, settingsStore, tabsStore } from "../store";
import { checkActiveOnFocus, wakeExternalSyncActions } from "../ui/externalSync";
import {
  flushDeferredTreeRefresh,
  hasWorkspaceDir,
  isTreeLocalBusy,
  requestSilentTreeRefresh,
} from "../ui/fileTree";

const FOCUS_COALESCE_MS = 100;
const FOCUS_MIN_INTERVAL_MS = 750;

export interface WindowSyncDeps {
  isComposing: () => boolean;
  isRawComposing: () => boolean;
}

export function createWindowSyncController(deps: WindowSyncDeps) {
  let focusTriggerTimer = 0;
  let focusLastStartedAt = -Infinity;
  let windowRecheckPending = false;
  let syncSubscriptionsDisposed = false;

  function baseInteractionBlocked(ignoreDialogId?: string): boolean {
    const { isClosingWindow, closingTab, fileChanges } = tabsStore.getState();
    return isSessionInteractionBlocked({
      bootReady: settingsStore.getState().bootReady,
      isClosingWindow,
      hasClosingTab: Boolean(closingTab),
      fileChanges,
      isComposing: deps.isComposing() || deps.isRawComposing(),
      hasOpenModal: hasOpenModalDialog(ignoreDialogId),
    });
  }

  function syncInteractionBlocked(ignoreDialogId?: string): boolean {
    return baseInteractionBlocked(ignoreDialogId) || isTreeLocalBusy();
  }

  function cancelWindowRecheck(): void {
    if (focusTriggerTimer) {
      window.clearTimeout(focusTriggerTimer);
      focusTriggerTimer = 0;
    }
  }

  function pauseWindowRecheckForHidden(): void {
    if (syncSubscriptionsDisposed) return;
    cancelWindowRecheck();
    windowRecheckPending = true;
  }

  function windowRecheckReady(): boolean {
    return (
      settingsStore.getState().bootReady &&
      !tabsStore.getState().isClosingWindow &&
      document.visibilityState !== "hidden"
    );
  }

  function scheduleWindowRecheck(): void {
    if (syncSubscriptionsDisposed) return;
    if (document.visibilityState === "hidden") {
      pauseWindowRecheckForHidden();
      return;
    }
    windowRecheckPending = true;
    if (focusTriggerTimer) return;
    const now = performance.now();
    const wait = Math.max(FOCUS_COALESCE_MS, focusLastStartedAt + FOCUS_MIN_INTERVAL_MS - now);
    focusTriggerTimer = window.setTimeout(() => {
      focusTriggerTimer = 0;
      if (syncSubscriptionsDisposed) return;
      if (document.visibilityState === "hidden" || !windowRecheckReady()) {
        windowRecheckPending = true;
        return;
      }
      focusLastStartedAt = performance.now();
      void runWindowRecheck();
    }, wait);
  }

  async function runWindowRecheck(): Promise<void> {
    if (syncSubscriptionsDisposed) return;
    if (document.visibilityState === "hidden" || !windowRecheckReady()) {
      windowRecheckPending = true;
      return;
    }
    windowRecheckPending = false;
    await bridge.checkWatchedFiles().catch(() => {});
    const docCheck = checkActiveOnFocus().catch(() => {});
    if (hasWorkspaceDir() && bridge.getActiveWorkspaceKind() === "local") {
      requestSilentTreeRefresh();
    }
    await docCheck;
  }

  function wakeDeferred(): void {
    flushDeferredTreeRefresh();
    wakeExternalSyncActions();
    if (windowRecheckPending && !focusTriggerTimer && windowRecheckReady()) {
      scheduleWindowRecheck();
    }
  }

  function dispose(): void {
    syncSubscriptionsDisposed = true;
    cancelWindowRecheck();
  }

  return {
    baseInteractionBlocked,
    syncInteractionBlocked,
    cancelWindowRecheck,
    pauseWindowRecheckForHidden,
    scheduleWindowRecheck,
    wakeDeferred,
    dispose,
  };
}
