import { readFileSync } from "node:fs";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { FileTree } from "@/components/FileTree";
import { WorkspaceSearchMeta, WorkspaceSearchResults } from "@/components/WorkspaceSearchResults";
import { bridge, type ListDirResp } from "../../services/bridge";
import { clearDirCache, setWorkspaceSearchState, workspaceStore } from "../../store/workspaceStore";
import {
  closeWorkspaceDir,
  getWorkspaceDir,
  hasWorkspaceDir,
  initFileTree,
  refreshFileTree,
  setWorkspaceDir,
  startInlineTreeCreate,
  startInlineTreeRename,
} from "../fileTree";
import { collectCommands, initFindAndCmd } from "../findAndCmd";
import { flushReactUpdate } from "../reactMount";
import type { DocTab } from "../types";

const page = new DOMParser().parseFromString(readFileSync("index.html", "utf8"), "text/html");
const cleanup: (() => void)[] = [];
let treeRoot: Root | null = null;

function createSidebarDom() {
  document.body.innerHTML = `
    <aside id="sidebar">
      <div class="workspace-head">
        <span id="workspace-dir" title="">未打开文件夹</span>
        <div class="workspace-head-actions">
          <button id="btn-close-folder" type="button" class="hidden" title="关闭当前文件夹" aria-label="关闭当前文件夹"></button>
          <button id="btn-open-folder" type="button" title="打开本地文件夹" aria-label="打开本地文件夹"></button>
        </div>
      </div>
      <div id="file-tree-mount"></div>
      <input id="ws-search-input" type="search" />
      <div id="ws-search-mount"></div>
    </aside>
    <dialog id="cmd-dialog">
      <input id="cmd-input" type="text" />
      <div id="cmd-list"></div>
    </dialog>
  `;
  const mount = document.getElementById("file-tree-mount")!;
  const searchMount = document.getElementById("ws-search-mount")!;
  treeRoot = createRoot(mount);
  const searchRoot = createRoot(searchMount);
  flushReactUpdate(() => {
    treeRoot!.render(createElement(FileTree));
    searchRoot.render(
      createElement(
        "div",
        null,
        createElement(WorkspaceSearchMeta),
        createElement(WorkspaceSearchResults),
      ),
    );
  });
  cleanup.push(() => {
    flushReactUpdate(() => {
      searchRoot.unmount();
    });
    if (treeRoot) {
      flushReactUpdate(() => {
        treeRoot!.unmount();
      });
      treeRoot = null;
    }
  });
  const dlg = document.getElementById("cmd-dialog") as HTMLDialogElement;
  dlg.showModal = () => {
    dlg.open = true;
  };
  dlg.close = () => {
    dlg.open = false;
    dlg.dispatchEvent(new Event("close"));
  };
}

function setupFileTree(tabs: DocTab[] = []) {
  const onSessionChange = vi.fn();
  const showToast = vi.fn();
  const renderTabBar = vi.fn();
  const retainWatch = vi.fn();
  const releaseWatch = vi.fn(async () => {});
  const pauseFileChanges = vi.fn(async () => () => {});
  initFileTree({
    onSessionChange,
    pauseFileChanges,
    clearTabDraft: vi.fn(),
    getTabs: () => tabs,
    getActiveTab: () => tabs[0] ?? null,
    getActiveTabId: () => tabs[0]?.id ?? "",
    activateTabFresh: vi.fn(),
    createTab: () => tabs[0],
    renderTabBar,
    refreshExternalBanner: vi.fn(),
    openFileByPath: vi.fn(async () => {}),
    pickFolder: vi.fn(async () => {}),
    toggleSidebar: vi.fn(),
    switchSidebarPane: vi.fn(),
    showToast,
    showConfirmDialog: vi.fn(async () => "cancel" as const),
    retainWatch,
    releaseWatch,
    revealSearchHit: vi.fn(),
  });
  return { onSessionChange, showToast, renderTabBar, retainWatch, releaseWatch, pauseFileChanges };
}

let origShowDirectoryPicker: unknown;

beforeEach(() => {
  origShowDirectoryPicker = (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  Object.defineProperty(window, "showDirectoryPicker", {
    value: vi.fn(),
    configurable: true,
    writable: true,
  });
  createSidebarDom();
  vi.restoreAllMocks();
});

afterEach(() => {
  if (origShowDirectoryPicker === undefined) {
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  } else {
    Object.defineProperty(window, "showDirectoryPicker", {
      value: origShowDirectoryPicker,
      configurable: true,
      writable: true,
    });
  }
  cleanup
    .splice(0)
    .reverse()
    .forEach((fn) => fn());
  document.body.replaceChildren();
  workspaceStore.reset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("关闭当前文件夹", () => {
  it("打开工作区显示关闭按钮，关闭后清空状态、搜索与保存指向且保留已打开标签", async () => {
    const tabs: DocTab[] = [
      {
        id: "t1",
        title: "note.md",
        path: "/notes/note.md",
        content: "正文",
        dirty: true,
        eol: "LF",
      },
    ];
    const { onSessionChange } = setupFileTree(tabs);
    vi.spyOn(bridge, "listDir").mockResolvedValue({
      path: "/notes",
      dirs: [],
      files: [{ name: "note.md", path: "/notes/note.md" }],
    });
    const clearSaved = vi
      .spyOn(bridge, "clearSavedWorkspaceSelection")
      .mockResolvedValue(undefined);

    await setWorkspaceDir("/notes");
    expect(hasWorkspaceDir()).toBe(true);
    expect(getWorkspaceDir()).toBe("/notes");
    expect(document.getElementById("workspace-dir")!.textContent).toBe("notes");
    expect(document.getElementById("btn-close-folder")!.classList.contains("hidden")).toBe(false);

    const searchInput = document.getElementById("ws-search-input") as HTMLInputElement;
    searchInput.value = "关键词";
    setWorkspaceSearchState({
      status: "results",
      query: "关键词",
      metaText: "命中 1 处 · 1 ms",
      hits: [
        {
          name: "note.md",
          path: "/notes/note.md",
          relPath: "note.md",
          line: 1,
          snippet: "命中",
        },
      ],
      requestId: 1,
    });
    onSessionChange.mockClear();

    closeWorkspaceDir();
    expect(hasWorkspaceDir()).toBe(false);
    expect(getWorkspaceDir()).toBeNull();
    expect(document.getElementById("workspace-dir")!.textContent).toBe("未打开文件夹");
    expect(document.getElementById("workspace-dir")!.title).toBe("");
    expect(document.getElementById("btn-close-folder")!.classList.contains("hidden")).toBe(true);
    expect(searchInput.value).toBe("");
    expect(document.getElementById("ws-search-results")!.children).toHaveLength(0);
    expect(clearSaved).toHaveBeenCalledTimes(1);
    expect(onSessionChange).toHaveBeenCalledTimes(1);
    expect(tabs).toHaveLength(1);
    expect(tabs[0].dirty).toBe(true);
  });

  it("关闭文件夹后迟到的 listDir、新建与重命名结果不会写回旧目录", async () => {
    const { showToast, pauseFileChanges } = setupFileTree([]);
    let resolveList!: (resp: ListDirResp) => void;
    const listDir = vi.spyOn(bridge, "listDir").mockResolvedValue({
      path: "/notes",
      dirs: [],
      files: [{ name: "a.md", path: "/notes/a.md" }],
    });
    vi.spyOn(bridge, "clearSavedWorkspaceSelection").mockResolvedValue(undefined);
    const createFile = vi.spyOn(bridge, "createFile").mockResolvedValue("/notes/new.md");
    const renameItem = vi.spyOn(bridge, "renameItem").mockResolvedValue("/notes/renamed.md");

    await setWorkspaceDir("/notes");

    // 1. 迟到的 refreshFileTree（先清缓存以强制重新调用 listDir）
    clearDirCache();
    listDir.mockImplementationOnce(
      () =>
        new Promise<ListDirResp>((resolve) => {
          resolveList = resolve;
        }),
    );
    const staleRefresh = refreshFileTree();
    closeWorkspaceDir();
    resolveList({
      path: "/notes",
      dirs: [],
      files: [{ name: "stale.md", path: "/notes/stale.md" }],
    });
    await staleRefresh;
    expect(document.getElementById("file-tree")!.textContent).not.toContain("stale.md");

    // 2. 新建途中关闭文件夹：不得调用 bridge.createFile
    listDir.mockResolvedValue({
      path: "/notes",
      dirs: [],
      files: [{ name: "a.md", path: "/notes/a.md" }],
    });
    await setWorkspaceDir("/notes");
    await startInlineTreeCreate("file", "/notes");
    const createInput = document.querySelector<HTMLInputElement>(".tree-inline-input")!;
    expect(createInput).toBeTruthy();
    closeWorkspaceDir();
    createInput.value = "should-not-exist.md";
    createInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await Promise.resolve();
    expect(createFile).not.toHaveBeenCalled();

    // 3. 重命名等待 pauseFileChanges 期间关闭文件夹：不得调用 bridge.renameItem
    await setWorkspaceDir("/notes");
    let resolvePause!: (resume: () => void) => void;
    pauseFileChanges.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePause = resolve;
        }),
    );
    const resume = vi.fn();
    startInlineTreeRename("/notes/a.md", "file");
    const renameInput = document.querySelector<HTMLInputElement>(".tree-inline-input")!;
    renameInput.value = "b.md";
    renameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    closeWorkspaceDir();
    resolvePause(resume);
    await Promise.resolve();
    expect(resume).toHaveBeenCalledTimes(1);
    expect(renameItem).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it("命令面板包含「关闭当前文件夹」并根据当前状态给出提示", async () => {
    const { showToast } = setupFileTree([]);
    vi.spyOn(bridge, "listDir").mockResolvedValue({ path: "/notes", dirs: [], files: [] });
    vi.spyOn(bridge, "clearSavedWorkspaceSelection").mockResolvedValue(undefined);
    initFindAndCmd({
      getEditorHost: () =>
        ({
          editor: { state: { doc: {}, selection: { eq: () => true } } },
          getHeadings: () => [],
          scrollToPos: vi.fn(),
          showFindMatch: vi.fn(),
        }) as never,
      isSourceMode: () => false,
      isLargeFile: () => false,
      getSettings: () => ({}),
      showToast,
      toggleSidebar: vi.fn(),
      switchSidebarPane: vi.fn(),
      toggleSplitPane: vi.fn(),
      toggleSourceMode: vi.fn(),
      toggleImmersive: vi.fn(),
      togglePeek: vi.fn(),
      setImmersiveWing: vi.fn(),
      resetSplitRatio: vi.fn(),
      setFocusMode: vi.fn(),
      isFocusMode: () => false,
      setTypewriterMode: vi.fn(),
      isTypewriterMode: () => false,
      stepEditorFontSize: vi.fn(),
      resetEditorFontSize: vi.fn(),
      toggleEditorFullWidth: vi.fn(),
      resetSidebarAndEditorWidths: vi.fn(),
      runCnTypography: vi.fn(),
      copySelectionAsMarkdown: vi.fn(async () => {}),
      openFileByPath: vi.fn(async () => {}),
      pickFolder: vi.fn(async () => {}),
    });

    // 未打开文件夹时执行
    let cmd = collectCommands().find((entry) => entry.title === "关闭当前文件夹");
    expect(cmd).toBeTruthy();
    cmd!.run();
    expect(showToast).toHaveBeenLastCalledWith("当前未打开文件夹");

    // 已打开文件夹时执行
    await setWorkspaceDir("/notes");
    cmd = collectCommands().find((entry) => entry.title === "关闭当前文件夹");
    expect(cmd).toBeTruthy();
    cmd!.run();
    expect(hasWorkspaceDir()).toBe(false);
    expect(showToast).toHaveBeenLastCalledWith("已关闭当前文件夹");
  });

  it("真实 React 侧边栏通过工作区切换下拉菜单展示打开/关闭入口", async () => {
    document.body.replaceChildren(...page.body.cloneNode(true).childNodes);
    const { mountApp, unmountApp } = await import("../../components/mountApp");
    const { workspaceStore: liveWorkspaceStore } = await import("../../store/workspaceStore");
    const { flushReactUpdate } = await import("../reactMount");
    mountApp();
    cleanup.push(() => unmountApp());

    const switcher = document.getElementById("btn-workspace-switcher");
    expect(switcher).toBeTruthy();
    expect(document.getElementById("workspace-dir")?.textContent).toBe("未打开文件夹");

    // 未打开工作区时仅显示「打开文件夹…」，不显示「关闭工作区」
    flushReactUpdate(() => {
      switcher!.click();
    });
    expect(document.getElementById("btn-open-folder")?.title).toBe(
      "打开本地文件夹 (Ctrl+O / Alt+O)",
    );
    expect(document.getElementById("btn-close-folder")).toBeNull();

    // 打开工作区后菜单内显示「关闭工作区」
    flushReactUpdate(() => {
      liveWorkspaceStore.setState({ workspaceDir: "/notes", activeWorkspaceId: "ws-notes" });
    });
    expect(document.getElementById("btn-close-folder")?.title).toBe("关闭当前文件夹");
  });

  it("不支持本地文件接口时隐藏本地打开入口与命令并给出提示", async () => {
    vi.spyOn(bridge, "isFsApiSupported").mockReturnValue(false);
    const openCloudWorkspace = vi.fn();
    const { showToast } = setupFileTree([]);
    initFileTree({
      onSessionChange: vi.fn(),
      pauseFileChanges: vi.fn(async () => () => {}),
      clearTabDraft: vi.fn(),
      getTabs: () => [],
      getActiveTab: () => null,
      getActiveTabId: () => "",
      activateTabFresh: vi.fn(),
      createTab: () => ({
        id: "t1",
        title: "a.md",
        path: null,
        content: "",
        dirty: false,
        eol: "LF",
      }),
      renderTabBar: vi.fn(),
      refreshExternalBanner: vi.fn(),
      openFileByPath: vi.fn(async () => {}),
      pickFolder: vi.fn(async () => {}),
      openCloudWorkspace,
      toggleSidebar: vi.fn(),
      switchSidebarPane: vi.fn(),
      showToast,
      showConfirmDialog: vi.fn(async () => "cancel" as const),
      retainWatch: vi.fn(),
      releaseWatch: vi.fn(async () => {}),
      revealSearchHit: vi.fn(),
    });

    await refreshFileTree();
    const tree = document.getElementById("file-tree")!;
    expect(tree.textContent).toContain("本地文件夹暂不可用");
    expect(tree.textContent).not.toContain("打开本地文件夹");
    const cloudBtn = document.getElementById("btn-empty-open-cloud")!;
    expect(cloudBtn).not.toBeNull();
    cloudBtn.click();
    expect(openCloudWorkspace).toHaveBeenCalledOnce();

    initFindAndCmd({
      getEditorHost: () =>
        ({
          editor: { state: { doc: {}, selection: { eq: () => true } } },
          getHeadings: () => [],
          scrollToPos: vi.fn(),
          showFindMatch: vi.fn(),
        }) as never,
      isSourceMode: () => false,
      isLargeFile: () => false,
      getSettings: () => ({}),
      showToast,
      toggleSidebar: vi.fn(),
      switchSidebarPane: vi.fn(),
      toggleSplitPane: vi.fn(),
      toggleSourceMode: vi.fn(),
      toggleImmersive: vi.fn(),
      togglePeek: vi.fn(),
      setImmersiveWing: vi.fn(),
      resetSplitRatio: vi.fn(),
      setFocusMode: vi.fn(),
      isFocusMode: () => false,
      setTypewriterMode: vi.fn(),
      isTypewriterMode: () => false,
      stepEditorFontSize: vi.fn(),
      resetEditorFontSize: vi.fn(),
      toggleEditorFullWidth: vi.fn(),
      resetSidebarAndEditorWidths: vi.fn(),
      runCnTypography: vi.fn(),
      copySelectionAsMarkdown: vi.fn(async () => {}),
      openFileByPath: vi.fn(async () => {}),
      pickFolder: vi.fn(async () => {}),
    });

    const titles = collectCommands().map((entry) => entry.title);
    expect(titles).not.toContain("打开本地文件夹");
    expect(titles).not.toContain("自动保存");
    expect(titles).toContain("关闭当前工作区");
    expect(titles).toContain("搜索当前工作区");
  });
});
