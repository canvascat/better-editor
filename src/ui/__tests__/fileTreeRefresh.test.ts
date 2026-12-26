import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { bridge, type ListDirResp } from "../../services/bridge";
import {
  dialogStore,
  resetTreeContextMenuState,
  setTreeContextMenuState,
} from "../../store/dialogStore";
import { workspaceStore } from "../../store/workspaceStore";
import { $ } from "../dom";
import {
  disposeFileTree,
  initFileTree,
  isTreeLocalBusy,
  notifyTreeInteractionEnd,
  requestSilentTreeRefresh,
  setWorkspaceDir,
  type FileTreeDeps,
} from "../fileTree";

function setup() {
  document.body.innerHTML =
    '<aside id="sidebar"><div id="pane-files" style="overflow-y:auto"><ul id="file-tree"></ul></div><div id="ws-search-meta"></div><ul id="ws-search-results"></ul></aside>';
  workspaceStore.reset();
  dialogStore.reset();
  const root = "/notes";
  let listing: ListDirResp = {
    path: root,
    dirs: [],
    files: [{ name: "a.md", path: "/notes/a.md" }],
  };
  const listDir = vi.spyOn(bridge, "listDir").mockImplementation(async (dir) => ({
    ...listing,
    path: dir,
  }));
  initFileTree({
    onSessionChange: vi.fn(),
    pauseFileChanges: async () => () => {},
    clearTabDraft: vi.fn(),
    getTabs: () => [],
    getActiveTab: () => null,
    getActiveTabId: () => "",
    activateTabFresh: vi.fn(),
    createTab: vi.fn() as unknown as FileTreeDeps["createTab"],
    renderTabBar: vi.fn(),
    refreshExternalBanner: vi.fn(),
    openFileByPath: vi.fn().mockResolvedValue(undefined),
    pickFolder: vi.fn().mockResolvedValue(undefined),
    toggleSidebar: vi.fn(),
    switchSidebarPane: vi.fn(),
    showToast: vi.fn(),
    showConfirmDialog: vi.fn().mockResolvedValue("cancel"),
    retainWatch: vi.fn(),
    releaseWatch: vi.fn().mockResolvedValue(undefined),
    revealSearchHit: vi.fn(),
  });
  return {
    root,
    listDir,
    setListing: (next: ListDirResp) => {
      listing = next;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  disposeFileTree();
  resetTreeContextMenuState();
  workspaceStore.reset();
  dialogStore.reset();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("目录树静默局部刷新", () => {
  it("目录内容无变化时不重绘 DOM 节点", async () => {
    const { root } = setup();
    await setWorkspaceDir(root);
    const firstLi = $("file-tree").querySelector("li[data-path]")!;
    expect(firstLi).not.toBeNull();

    requestSilentTreeRefresh([root]);
    await vi.advanceTimersByTimeAsync(200);
    expect($("file-tree").querySelector("li[data-path]")).toBe(firstLi);
  });

  it("目录有变化时刷新节点并保留滚动位置", async () => {
    const { root, setListing } = setup();
    await setWorkspaceDir(root);
    const pane = $("pane-files");
    pane.scrollTop = 120;

    setListing({
      path: root,
      dirs: [],
      files: [
        { name: "a.md", path: "/notes/a.md" },
        { name: "b.md", path: "/notes/b.md" },
      ],
    });
    requestSilentTreeRefresh([root]);
    await vi.advanceTimersByTimeAsync(200);

    const names = [...$("file-tree").querySelectorAll(".tree-name")].map((el) => el.textContent);
    expect(names).toEqual(["a.md", "b.md"]);
    expect(pane.scrollTop).toBe(120);
  });

  it("右键菜单打开期间暂缓刷新，关闭后自动补刷", async () => {
    const { root, setListing } = setup();
    await setWorkspaceDir(root);

    setTreeContextMenuState({ open: true });
    expect(isTreeLocalBusy()).toBe(true);
    setListing({
      path: root,
      dirs: [],
      files: [
        { name: "a.md", path: "/notes/a.md" },
        { name: "new.md", path: "/notes/new.md" },
      ],
    });
    requestSilentTreeRefresh([root]);
    await vi.advanceTimersByTimeAsync(300);
    expect($("file-tree").querySelectorAll("li[data-path]")).toHaveLength(1);

    resetTreeContextMenuState();
    notifyTreeInteractionEnd();
    await vi.advanceTimersByTimeAsync(200);
    expect($("file-tree").querySelectorAll("li[data-path]")).toHaveLength(2);
  });
});
