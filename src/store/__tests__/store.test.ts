import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  DEFAULT_EDITOR_FONT_SIZE,
  DEFAULT_EDITOR_LINE_HEIGHT,
  DEFAULT_EDITOR_WIDTH,
  MAX_EDITOR_FONT_SIZE,
  MAX_EDITOR_WIDTH,
  MIN_EDITOR_FONT_SIZE,
  MIN_EDITOR_WIDTH,
  appendTabRecord,
  clampEditorFontSize,
  clampEditorLineHeight,
  clampEditorWidth,
  clearDirCache,
  createStore,
  decrementFileChanges,
  deleteDirCacheEntry,
  findTabById,
  findTabByPath,
  formatFontSizeLabel,
  getActiveTab,
  getActiveTabId,
  getSettings,
  getTabs,
  getViewState,
  hydrateSettings,
  incrementFileChanges,
  invalidateDirCacheBySamePath,
  notifyTabsChanged,
  patchSettings,
  pruneExpandedDirsInside,
  remapExpandedDirsPrefix,
  removeTabById,
  setActiveTabId,
  setBootReady,
  setClosingTab,
  setClosingWindow,
  setDirCacheEntry,
  setDirExpanded,
  setEditorFontSize,
  setEditorLineHeight,
  setEditorWidth,
  setFocusMode,
  setImmersiveMode,
  setPendingWorkspaceInfo,
  setSessionOwner,
  setSidebarOpen,
  setSidebarPane,
  setSidebarWidth,
  setSourceMode,
  setSplitOpen,
  setTreeSelectionState,
  setTypewriterMode,
  setWidthPopoverOpen,
  setWorkspaceFilesFlat,
  setWorkspaceRoot,
  settingsStore,
  tabsStore,
  toggleDirExpanded,
  viewStore,
  workspaceStore,
} from "../index";

describe("createStore", () => {
  it("skips notifications when values are unchanged via Object.is", () => {
    const store = createStore({ count: 0, label: "a" });
    const listener = vi.fn();
    store.subscribe(listener);

    store.setState({ count: 0 });
    store.setState((s) => ({ label: s.label }));
    expect(listener).not.toHaveBeenCalled();

    store.setState({ count: 1 });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ count: 1, label: "a" }, { count: 0, label: "a" });
  });

  it("supports subscribeSelector and unsubscribe", () => {
    const store = createStore({ count: 0, label: "init" });
    const listener = vi.fn();
    const unsub = store.subscribeSelector((s) => s.label, listener);

    store.setState({ count: 1 });
    expect(listener).not.toHaveBeenCalled();

    store.setState({ label: "next" });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith("next", "init");

    unsub();
    store.setState({ label: "after" });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("re-creates fresh references on reset() when given a factory", () => {
    const store = createStore(() => ({ items: new Set<string>() }));
    const initial = store.getState().items;
    const next = new Set(initial).add("x");
    store.setState({ items: next });

    const listener = vi.fn();
    store.subscribe(listener);
    store.reset();

    expect(store.getState().items.size).toBe(0);
    expect(store.getState().items).not.toBe(initial);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("settingsStore", () => {
  beforeEach(() => {
    settingsStore.reset();
  });

  it("clamps typography preferences and formats font size labels", () => {
    expect(clampEditorFontSize(2)).toBe(MIN_EDITOR_FONT_SIZE);
    expect(clampEditorFontSize(99)).toBe(MAX_EDITOR_FONT_SIZE);
    expect(clampEditorFontSize(Number.NaN)).toBe(DEFAULT_EDITOR_FONT_SIZE);
    expect(clampEditorLineHeight(0.5)).toBe(1.2);
    expect(clampEditorLineHeight(5)).toBe(2.6);
    expect(clampEditorLineHeight(Number.NaN)).toBe(DEFAULT_EDITOR_LINE_HEIGHT);
    expect(clampEditorWidth(100)).toBe(MIN_EDITOR_WIDTH);
    expect(clampEditorWidth(5000)).toBe(MAX_EDITOR_WIDTH);
    expect(clampEditorWidth(Number.NaN)).toBe(DEFAULT_EDITOR_WIDTH);
    expect(formatFontSizeLabel(16)).toBe("16");
    expect(formatFontSizeLabel(15.5)).toBe("15.5");
  });

  it("hydrates settings and patches immutably with synced numeric fields", () => {
    hydrateSettings({
      editorFontSize: 18,
      editorLineHeight: 2.0,
      editorMaxWidth: 920,
      editorFullWidth: true,
      sidebarWidth: 300,
      skin: "midnight",
    });

    const before = getSettings();
    expect(settingsStore.getState()).toMatchObject({
      editorFontSize: 18,
      editorLineHeight: 2.0,
      editorWidth: 920,
      editorFullWidth: true,
      sidebarWidth: 300,
    });

    patchSettings({ editorWidth: 1000, autoSave: false });
    const after = getSettings();
    expect(after).not.toBe(before);
    expect(after.skin).toBe("midnight");
    expect(after.autoSave).toBe(false);
    expect(settingsStore.getState().editorWidth).toBe(1000);
  });

  it("updates boot/session flags and direct layout setters", () => {
    setBootReady(true);
    setSessionOwner(true);
    expect(settingsStore.getState().bootReady).toBe(true);
    expect(settingsStore.getState().isSessionOwner).toBe(true);

    expect(setEditorFontSize(17.24)).toEqual({ next: 17.2, changed: true });
    expect(setEditorFontSize(17.2)).toEqual({ next: 17.2, changed: false });
    expect(setEditorLineHeight(1.95)).toBe(1.95);
    expect(setEditorWidth(860, true)).toEqual({ width: 860, fullWidth: true });
    expect(setSidebarWidth(280)).toBe(280);
  });
});

describe("viewStore", () => {
  beforeEach(() => {
    viewStore.reset();
  });

  it("updates view modes and resets cleanly", () => {
    setSourceMode(true);
    setSplitOpen(true);
    setImmersiveMode(true);
    setFocusMode(true);
    setTypewriterMode(true);
    setSidebarOpen(false);
    setSidebarPane("outline");
    setWidthPopoverOpen(true);

    expect(getViewState()).toEqual({
      sourceMode: true,
      splitOpen: true,
      immersiveMode: true,
      focusMode: true,
      typewriterMode: true,
      sidebarOpen: false,
      sidebarPane: "outline",
      outlineFitsRight: false,
      outlineItems: [],
      outlineCountText: "",
      outlineEmptyMode: "none",
      widthPopoverOpen: true,
      docLoading: false,
      displaySource: false,
      displaySplit: false,
      splitSyncScroll: true,
      wordsText: "0 字",
      wordsTitle: "",
      readTimeText: "",
      showReadTime: true,
      perfText: "就绪",
    });

    viewStore.reset();
    expect(getViewState()).toEqual({
      sourceMode: false,
      splitOpen: false,
      immersiveMode: false,
      focusMode: false,
      typewriterMode: false,
      sidebarOpen: true,
      sidebarPane: "files",
      outlineFitsRight: false,
      outlineItems: [],
      outlineCountText: "",
      outlineEmptyMode: "none",
      widthPopoverOpen: false,
      docLoading: false,
      displaySource: false,
      displaySplit: false,
      splitSyncScroll: true,
      wordsText: "0 字",
      wordsTitle: "",
      readTimeText: "",
      showReadTime: true,
      perfText: "就绪",
    });
  });
});

describe("tabsStore", () => {
  beforeEach(() => {
    tabsStore.reset();
  });

  it("deduplicates tabs by normalized path and removes immutably", () => {
    const first = appendTabRecord({ path: "C:\\notes\\Readme.md", content: "hello" });
    expect(first.existed).toBe(false);
    const listBefore = getTabs();

    const dup = appendTabRecord({ path: "c:/notes/readme.md", content: "other" });
    expect(dup.existed).toBe(true);
    expect(dup.tab).toBe(first.tab);

    const second = appendTabRecord({ title: "未命名.md", content: "" });
    expect(getTabs()).not.toBe(listBefore);
    expect(getTabs()).toHaveLength(2);
    expect(findTabById(second.tab.id)).toBe(second.tab);
    expect(findTabByPath("C:/notes/README.md")).toBe(first.tab);

    setActiveTabId(first.tab.id);
    expect(getActiveTabId()).toBe(first.tab.id);
    expect(getActiveTab()).toBe(first.tab);

    const removed = removeTabById(first.tab.id);
    expect(removed).toEqual({ removed: first.tab, index: 0 });
    expect(getTabs()).toEqual([second.tab]);
    expect(getActiveTab()).toBeNull();
    expect(removeTabById("missing")).toBeNull();
  });

  it("tracks revision, closing state, and fileChanges counter", () => {
    const { tab } = appendTabRecord({ title: "a.md", content: "" });
    const revBefore = tabsStore.getState().revision;
    notifyTabsChanged();
    expect(tabsStore.getState().revision).toBe(revBefore + 1);

    setClosingTab(tab);
    setClosingWindow(true);
    expect(tabsStore.getState().closingTab).toBe(tab);
    expect(tabsStore.getState().isClosingWindow).toBe(true);

    expect(incrementFileChanges()).toBe(1);
    expect(incrementFileChanges()).toBe(2);
    expect(decrementFileChanges()).toBe(1);
    expect(decrementFileChanges()).toBe(0);
    expect(decrementFileChanges()).toBe(0);
  });
});

describe("workspaceStore", () => {
  beforeEach(() => {
    workspaceStore.reset();
  });

  it("bumps workspaceVersion and clears transient state on setWorkspaceRoot", () => {
    setPendingWorkspaceInfo({ id: "ws1", name: "notes", rootPath: "/notes" });
    setWorkspaceFilesFlat([{ name: "a.md", path: "/notes/a.md" }]);
    setDirExpanded("/notes/sub", true);
    setDirCacheEntry("/notes", { dirs: [], files: [{ name: "a.md", path: "/notes/a.md" }] });
    setTreeSelectionState("/notes/a.md", "file");

    const v1 = setWorkspaceRoot("/notes");
    expect(v1).toBe(1);
    expect(workspaceStore.getState().workspaceDir).toBe("/notes");
    expect(workspaceStore.getState().pendingWorkspace).toBeNull();
    expect(workspaceStore.getState().workspaceFilesFlat).toEqual([]);
    expect(workspaceStore.getState().expandedDirs.size).toBe(0);
    expect(workspaceStore.getState().dirCache.size).toBe(0);
    expect(workspaceStore.getState().selectedTreePath).toBeNull();
    expect(workspaceStore.getState().selectedTreeKind).toBeNull();

    const v2 = setWorkspaceRoot("/other");
    expect(v2).toBe(2);
  });

  it("toggles, prunes, and remaps expanded dirs and invalidates cache immutably", () => {
    setWorkspaceRoot("/notes");
    expect(toggleDirExpanded("/notes/a")).toBe(true);
    setDirExpanded("/notes/a/b", true);
    setDirExpanded("/notes/c", true);

    remapExpandedDirsPrefix("/notes/a", "/notes/renamed");
    expect([...workspaceStore.getState().expandedDirs].sort()).toEqual([
      "/notes/c",
      "/notes/renamed",
      "/notes/renamed/b",
    ]);

    pruneExpandedDirsInside("/notes/renamed");
    expect([...workspaceStore.getState().expandedDirs]).toEqual(["/notes/c"]);

    setDirCacheEntry("C:\\notes\\Sub", { dirs: [], files: [] });
    setDirCacheEntry("/notes/Sub", { dirs: [], files: [] });
    setDirCacheEntry("/notes/other", { dirs: [], files: [] });
    invalidateDirCacheBySamePath("c:/notes/sub");
    expect(workspaceStore.getState().dirCache.has("C:\\notes\\Sub")).toBe(false);
    expect(workspaceStore.getState().dirCache.has("/notes/Sub")).toBe(true);
    expect(workspaceStore.getState().dirCache.has("/notes/other")).toBe(true);

    invalidateDirCacheBySamePath("/notes/Sub");
    expect(workspaceStore.getState().dirCache.has("/notes/Sub")).toBe(false);

    deleteDirCacheEntry("/notes/other");
    expect(workspaceStore.getState().dirCache.size).toBe(0);

    setDirCacheEntry("/notes", { dirs: [], files: [] });
    clearDirCache();
    expect(workspaceStore.getState().dirCache.size).toBe(0);
  });
});
