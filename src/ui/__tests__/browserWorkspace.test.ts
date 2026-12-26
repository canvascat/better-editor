import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { setAppShellHandlers } from "@/components/appShellHandlers";
import { mountApp, unmountApp } from "@/components/mountApp";
import { ensureAppDialogsMounted, unmountAppDialogs } from "@/components/mountAppDialogs";
import { bridge } from "@/services/bridge";
import * as storage from "@/services/pwaStorage";
import * as workspaceManager from "@/services/workspaceManager";
import { dialogStore, setRecentWorkspaces, tabsStore, workspaceStore } from "@/store";
import { createSaveController } from "@/app/saveController";
import { createTabController } from "@/app/tabController";
import { createEventBus } from "@/core/eventBus";
import { initFileTree } from "@/ui/fileTree";
import { flushReactUpdate } from "@/ui/reactMount";

beforeEach(() => {
  storage._resetMemoryStorageForTests();
  workspaceManager._resetWorkspaceManagerForTests();
  tabsStore.reset();
  dialogStore.reset();
  workspaceStore.reset();
  document.body.replaceChildren();
  sessionStorage.clear();
  vi.spyOn(bridge, "isFsApiSupported").mockReturnValue(true);
});

afterEach(() => {
  unmountAppDialogs();
  unmountApp();
  document.body.replaceChildren();
  storage._resetMemoryStorageForTests();
  workspaceManager._resetWorkspaceManagerForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("创建工作区 UI 与控制器交互", () => {
  it("WorkspaceSwitcher 展示「创建工作区…」入口并触发回调", () => {
    const onCreateBrowserWorkspace = vi.fn();
    setAppShellHandlers({ onCreateBrowserWorkspace });
    mountApp();

    const trigger = document.getElementById("btn-workspace-switcher")!;
    flushReactUpdate(() => {
      trigger.click();
    });

    const createBtn = document.getElementById("btn-create-workspace");
    expect(createBtn).not.toBeNull();
    expect(createBtn!.textContent).toContain("创建工作区");

    flushReactUpdate(() => {
      createBtn!.click();
    });
    expect(onCreateBrowserWorkspace).toHaveBeenCalledTimes(1);
  });

  it("删除 browser 类型工作区前弹出危险确认，取消时不删数据，确认后彻底删除", async () => {
    mountApp();
    ensureAppDialogsMounted();
    initFileTree({
      pauseFileChanges: async () => null,
      clearTabDraft: () => {},
      onSessionChange: () => {},
      getTabs: () => [],
      getActiveTab: () => null,
      getActiveTabId: () => "",
      activateTabFresh: () => {},
      createTab: () => ({}) as never,
      renderTabBar: () => {},
      refreshExternalBanner: () => {},
      openFileByPath: async () => null,
      pickFolder: async () => {},
      toggleSidebar: () => {},
      switchSidebarPane: () => {},
      showToast: () => {},
      showConfirmDialog: async () => "cancel",
      retainWatch: () => {},
      releaseWatch: async () => {},
      revealSearchHit: () => {},
    });

    const meta = await workspaceManager.createBrowserWorkspace("待删工作区");
    const recents = await workspaceManager.listRecentWorkspaces();
    setRecentWorkspaces(recents);

    const tabCtrl = createTabController({
      bus: createEventBus(),
      blueEd: { editor: { state: { doc: { eq: () => true } } } } as never,
      richScroll: document.createElement("div"),
      primarySource: document.createElement("textarea"),
      splitSource: document.createElement("textarea"),
      usesSource: () => false,
      usesSplit: () => false,
      isLargeFile: () => false,
      isRawComposing: () => false,
      getSoftLineBreaks: () => false,
      flushSplit: () => true,
      updateSplitControls: () => {},
      getPendingSplit: () => undefined,
      isRightOnly: () => false,
      richSnapshot: () => ({ markdown: "", blockLines: [] }),
      enterLarge: () => {},
      reconcileEdit: () => {},
      stopAuto: () => {},
      triggerAuto: () => {},
      scheduleAuto: () => {},
      canAutoSave: () => false,
      enqueueSave: async () => true,
      finishSnapshot: async () => {},
      clearTabDraft: () => {},
      withDocLoadingDelay: async (t) => t(),
      holdDocLoading: () => () => {},
      waitForNextPaint: async () => {},
      needsComplexPrompt: () => false,
      chooseComplexityOnce: async () => "rich",
      toggleSidebar: () => {},
      switchSidebarPane: () => {},
      showToast: () => {},
    });

    // 第一次：点取消
    const cancelTask = tabCtrl.removeRecentWorkspaceById(meta.id);
    await vi.waitFor(() => expect(document.getElementById("confirm-dialog")).not.toBeNull());
    expect(document.getElementById("confirm-title")?.textContent).toContain("待删工作区");
    document.getElementById("confirm-btn-cancel")!.click();
    await cancelTask;
    expect(await storage.getWorkspaceRecord(meta.id)).not.toBeNull();

    // 第二次：点确认删除
    const confirmTask = tabCtrl.removeRecentWorkspaceById(meta.id);
    await vi.waitFor(() => expect(document.getElementById("confirm-dialog")).not.toBeNull());
    document.getElementById("confirm-btn-primary")!.click();
    await confirmTask;
    expect(await storage.getWorkspaceRecord(meta.id)).toBeNull();
  });

  it("浏览器工作区自动保存延迟为 400ms", async () => {
    vi.useFakeTimers();
    const meta = await workspaceManager.createBrowserWorkspace("实时保存");
    const file = await workspaceManager.createFile(meta.rootPath, "a.md");
    const read = await workspaceManager.readTextFile(file);

    const writeSpy = vi.spyOn(bridge, "writeTextFile").mockResolvedValue({
      fingerprint: "fp-next",
      diskBytes: 10,
      snapshotStatus: "saved",
    });

    const saveCtrl = createSaveController({
      bus: createEventBus(),
      blueEd: {
        editor: {
          state: { doc: { eq: () => false } },
          view: { composing: false },
        },
        refreshImages: () => {},
        waitForImages: async () => true,
      } as never,
      primarySource: document.createElement("textarea"),
      usesSource: () => true,
      isRawComposing: () => false,
      isComposing: () => false,
      hasDecodingErrors: () => false,
      hasPendingHtml: () => false,
      commitHtml: () => true,
      prepareDocument: () => true,
      draftMarkdown: () => "新内容",
      syncActiveTabContent: () => {},
      renderTabBar: () => {},
      enterLarge: () => {},
      flushSplit: () => true,
      syncSplitPane: () => {},
      refreshWordsAndOutline: () => {},
      cacheDelete: () => {},
      getLoadEpoch: () => 0,
      getOriginal: () => undefined,
      setOriginal: () => {},
      getRestoredSources: () => new WeakMap(),
      activateTab: () => {},
      watchClose: () => ({ changed: () => false, commit: () => true }),
      saveBeforeClose: async () => {},
      confirmClose: async () => "discard",
      pickAndOpenFolder: async () => {},
      handleDocModeChanged: () => {},
      flushEditorFontSizeSave: () => {},
      flushEditorLineHeightSave: () => {},
      flushSessionSave: async () => {},
      showToast: () => {},
    });

    const tab = {
      id: "t1",
      title: "a.md",
      path: file,
      content: "新内容",
      savedContent: read.content,
      dirty: true,
      diskFingerprint: read.fingerprint,
      eol: "LF" as const,
      encoding: "utf8",
      scrollTop: 0,
      editRevision: 1,
      externalEventSeq: 0,
      largeFileMode: false,
    };
    tabsStore.setState({ tabs: [tab], activeTabId: "t1" });

    saveCtrl.scheduleAuto(tab);
    await vi.advanceTimersByTimeAsync(399);
    expect(writeSpy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2);
    expect(writeSpy).toHaveBeenCalledTimes(1);
  });
});
