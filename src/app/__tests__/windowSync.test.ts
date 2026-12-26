import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { bridge } from "../../services/bridge";
import { settingsStore } from "../../store/settingsStore";
import { tabsStore } from "../../store/tabsStore";
import * as externalSync from "../../ui/externalSync";
import * as fileTree from "../../ui/fileTree";
import { createWindowSyncController } from "../windowSync";

describe("windowSyncController", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    settingsStore.reset();
    tabsStore.reset();
    settingsStore.setState({ bootReady: true });
    vi.spyOn(bridge, "checkWatchedFiles").mockResolvedValue(undefined);
    vi.spyOn(externalSync, "checkActiveOnFocus").mockResolvedValue(undefined);
    vi.spyOn(externalSync, "wakeExternalSyncActions").mockImplementation(() => {});
    vi.spyOn(fileTree, "flushDeferredTreeRefresh").mockImplementation(() => {});
    vi.spyOn(fileTree, "hasWorkspaceDir").mockReturnValue(false);
    vi.spyOn(fileTree, "isTreeLocalBusy").mockReturnValue(false);
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    settingsStore.reset();
    tabsStore.reset();
  });

  it("按 100ms 合并并受 750ms 最小间隔节流窗口重检", async () => {
    const ctrl = createWindowSyncController({
      isComposing: () => false,
      isRawComposing: () => false,
    });

    ctrl.scheduleWindowRecheck();
    ctrl.scheduleWindowRecheck();
    await vi.advanceTimersByTimeAsync(99);
    expect(bridge.checkWatchedFiles).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(bridge.checkWatchedFiles).toHaveBeenCalledTimes(1);
    expect(externalSync.checkActiveOnFocus).toHaveBeenCalledTimes(1);

    // 紧接着再次触发，应等待 750ms 节流间隔
    ctrl.scheduleWindowRecheck();
    await vi.advanceTimersByTimeAsync(749);
    expect(bridge.checkWatchedFiles).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(bridge.checkWatchedFiles).toHaveBeenCalledTimes(2);
    ctrl.dispose();
  });

  it("页面隐藏时挂起重检，恢复可见后 wakeDeferred 自动补检；dispose 后彻底停用", async () => {
    const ctrl = createWindowSyncController({
      isComposing: () => false,
      isRawComposing: () => false,
    });

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    ctrl.scheduleWindowRecheck();
    await vi.advanceTimersByTimeAsync(1000);
    expect(bridge.checkWatchedFiles).not.toHaveBeenCalled();

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    ctrl.wakeDeferred();
    expect(fileTree.flushDeferredTreeRefresh).toHaveBeenCalledTimes(1);
    expect(externalSync.wakeExternalSyncActions).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(100);
    expect(bridge.checkWatchedFiles).toHaveBeenCalledTimes(1);

    ctrl.dispose();
    ctrl.scheduleWindowRecheck();
    await vi.advanceTimersByTimeAsync(2000);
    expect(bridge.checkWatchedFiles).toHaveBeenCalledTimes(1);
  });
});
