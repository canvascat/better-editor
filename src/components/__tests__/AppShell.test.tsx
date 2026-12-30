import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { bridge } from "@/services/bridge";
import { setHelpDialogOpen, setSettingsDialogState } from "@/store/dialogStore";
import { setOutlineViewState } from "@/store/viewStore";
import { setWorkspaceSearchState } from "@/store/workspaceStore";
import {
  appendTabRecord,
  dialogStore,
  setActiveTabId,
  setCloudWorkspaceOpen,
  setRecentWorkspaces,
  setSidebarOpen,
  setWorkspaceRoot,
  tabsStore,
  viewStore,
  workspaceStore,
} from "@/store";
import {
  closeTreeContextMenu,
  type FileTreeDeps,
  initFileTree,
  prepareTreeContextMenu,
  refreshFileTree,
} from "@/ui/fileTree";
import { flushReactUpdate } from "@/ui/reactMount";
import { validateCustomCss } from "@/ui/skinEngine";
import { setAppShellHandlers } from "../appShellHandlers";
import { isAppMounted, mountApp, unmountApp } from "../mountApp";
import { ensureAppDialogsMounted, unmountAppDialogs } from "../mountAppDialogs";

beforeEach(() => {
  tabsStore.reset();
  dialogStore.reset();
  viewStore.reset();
  workspaceStore.reset();
  document.body.replaceChildren();
  sessionStorage.clear();
  vi.spyOn(bridge, "isFsApiSupported").mockReturnValue(true);
});

afterEach(() => {
  closeTreeContextMenu();
  unmountAppDialogs();
  unmountApp();
  document.body.replaceChildren();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("App single-root shell", () => {
  it("mounts full workspace shell and avoids duplicate dialog roots", () => {
    expect(isAppMounted()).toBe(false);
    mountApp();
    expect(isAppMounted()).toBe(true);

    for (const id of [
      "shell",
      "topbar",
      "tabbar",
      "sidebar",
      "sidebar-resizer",
      "editor-stage",
      "external-banner-root",
      "findbar",
      "editor-mount",
      "source-editor",
      "statusbar",
      "toast",
    ]) {
      expect(document.getElementById(id), `#${id}`).not.toBeNull();
    }

    const sidebarTabs = document.querySelector(".sidebar-tabs");
    expect(sidebarTabs).not.toBeNull();
    expect(sidebarTabs!.classList.contains("w-full")).toBe(false);

    expect(document.querySelector(".pane-actions")).toBeNull();
    for (const id of ["btn-open-folder-pane", "btn-new-file", "btn-new-folder"]) {
      expect(document.getElementById(id), `#${id}`).toBeNull();
    }
    const switcherBtn = document.getElementById("btn-workspace-switcher");
    expect(switcherBtn).not.toBeNull();
    expect(document.getElementById("workspace-dir")?.textContent).toBe("未打开文件夹");
    expect(document.getElementById("workspace-switcher-menu")).toBeNull();

    const topbar = document.getElementById("topbar");
    expect(topbar).not.toBeNull();
    expect(topbar!.classList.contains("h-10")).toBe(true);

    // 皮肤弹窗顶部明暗切换靠右，按内容收窄
    const themeModeGroup = document.querySelector<HTMLElement>("#skin-popover .theme-mode-group");
    expect(themeModeGroup).not.toBeNull();
    expect(themeModeGroup!.classList.contains("flex-1")).toBe(false);
    expect(themeModeGroup!.classList.contains("w-fit")).toBe(true);
    for (const mode of ["light", "dark", "system"] as const) {
      const tab = document.querySelector<HTMLElement>(`#skin-popover [data-theme-mode="${mode}"]`);
      expect(tab, `theme mode ${mode}`).not.toBeNull();
      expect(tab!.classList.contains("flex-1")).toBe(false);
    }

    const statusLeft = document.querySelector("#statusbar .status-left");
    expect(statusLeft).not.toBeNull();
    for (const id of ["btn-settings", "btn-help", "btn-version"]) {
      const btn = document.getElementById(id);
      expect(btn, `#${id}`).not.toBeNull();
      expect(statusLeft!.contains(btn), `#${id} in .status-left`).toBe(true);
      expect(topbar!.contains(btn), `#${id} not in #topbar`).toBe(false);
    }

    for (const [id, keyword] of [
      ["btn-cmd", "命令面板"],
      ["btn-immersive", "沉浸"],
      ["btn-publish", "发布 / 导出"],
    ] as const) {
      const btn = document.getElementById(id)!;
      expect(btn.textContent?.trim(), `#${id} text`).toBe("");
      expect(btn.title, `#${id} title`).toContain(keyword);
    }

    ensureAppDialogsMounted();
    expect(document.getElementById("app-dialogs-root")).toBeNull();

    unmountApp();
    expect(isAppMounted()).toBe(false);
    expect(document.getElementById("shell")).toBeNull();
  });

  it("wires TabBar and ExternalChangeBanner through appShellHandlersStore", () => {
    const onActivateTab = vi.fn();
    const onCloseTab = vi.fn();
    const onExternalPrimary = vi.fn();
    const onExternalDiff = vi.fn();
    const onExternalIgnore = vi.fn();

    mountApp();
    flushReactUpdate(() => {
      setAppShellHandlers({
        onActivateTab,
        onCloseTab,
        onExternalPrimary,
        onExternalDiff,
        onExternalIgnore,
      });
      const { tab } = appendTabRecord({
        path: "/notes/demo.md",
        title: "demo.md",
        content: "hello",
      });
      tab.externalChange = "modified";
      setActiveTabId(tab.id);
    });

    const tabItem = document.querySelector<HTMLElement>(".tab-item")!;
    tabItem.click();
    expect(onActivateTab).toHaveBeenCalledOnce();

    tabItem.querySelector<HTMLButtonElement>(".tab-close")!.click();
    expect(onCloseTab).toHaveBeenCalledOnce();

    document.getElementById("ext-btn-primary")!.click();
    document.getElementById("ext-btn-diff")!.click();
    document.getElementById("ext-btn-ignore")!.click();
    expect(onExternalPrimary).toHaveBeenCalledOnce();
    expect(onExternalDiff).toHaveBeenCalledOnce();
    expect(onExternalIgnore).toHaveBeenCalledOnce();
  });

  it("opens shadcn ContextMenu on right-click and toggles item actions", async () => {
    mountApp();
    flushReactUpdate(() => {
      setWorkspaceRoot("/notes");
    });

    const renameSpy = vi.spyOn(bridge, "renameItem").mockResolvedValue("/notes/b.md");
    vi.spyOn(bridge, "listDir").mockResolvedValue({
      path: "/notes",
      dirs: [],
      files: [{ name: "b.md", path: "/notes/b.md" }],
    });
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
      openFileByPath: vi.fn(),
      pickFolder: vi.fn(),
      toggleSidebar: vi.fn(),
      switchSidebarPane: vi.fn(),
      showToast: vi.fn(),
      showConfirmDialog: vi.fn(async () => "cancel" as const),
      retainWatch: vi.fn(),
      releaseWatch: async () => {},
      revealSearchHit: vi.fn(),
    });

    const paneFiles = document.getElementById("pane-files")!;
    flushReactUpdate(() => {
      paneFiles.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    const emptyMenu = document.getElementById("tree-context-menu");
    expect(emptyMenu).not.toBeNull();
    expect(emptyMenu!.querySelector('[role="group"]')).not.toBeNull();
    expect(emptyMenu!.querySelector('[data-tree-act="new-file"]')).not.toBeNull();
    expect(emptyMenu!.querySelector('[data-tree-act="rename"]')).toBeNull();
    expect(emptyMenu!.querySelector('[data-tree-act="delete"]')).toBeNull();

    closeTreeContextMenu();
    expect(document.getElementById("tree-context-menu")).toBeNull();

    // 右键文件节点时高亮目标行并显示重命名与删除
    const listDirSpy = vi.spyOn(bridge, "listDir").mockResolvedValue({
      path: "/notes",
      dirs: [],
      files: [{ name: "a.md", path: "/notes/a.md" }],
    });
    await refreshFileTree();
    const fileItem = document.querySelector<HTMLElement>('#file-tree li[data-path="/notes/a.md"]')!;
    expect(fileItem).not.toBeNull();
    prepareTreeContextMenu("/notes", "/notes/a.md", "file");
    expect(fileItem.classList.contains("ctx-target")).toBe(true);
    flushReactUpdate(() => {
      fileItem.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    const itemMenu = document.getElementById("tree-context-menu");
    expect(itemMenu).not.toBeNull();
    const renameBtn = itemMenu!.querySelector<HTMLElement>('[data-tree-act="rename"]')!;
    expect(renameBtn).not.toBeNull();
    expect(itemMenu!.querySelector('[data-tree-act="delete"]')).not.toBeNull();

    // 点击重命名后菜单关闭、清除高亮，原地输入框保持聚焦且回车可提交
    listDirSpy.mockResolvedValue({
      path: "/notes",
      dirs: [],
      files: [{ name: "b.md", path: "/notes/b.md" }],
    });
    flushReactUpdate(() => {
      renameBtn.click();
    });
    await vi.waitFor(() => {
      expect(document.getElementById("tree-context-menu")).toBeNull();
      expect(fileItem.classList.contains("ctx-target")).toBe(false);
      expect(fileItem.querySelector<HTMLInputElement>(".tree-inline-input")).not.toBeNull();
    });
    const renameInput = fileItem.querySelector<HTMLInputElement>(".tree-inline-input")!;
    expect(document.activeElement).toBe(renameInput);
    renameInput.value = "b.md";
    renameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(() => {
      expect(renameSpy).toHaveBeenCalledWith("/notes/a.md", "b.md");
    });

    // 右键空白处应清除高亮
    const renamedItem = document.querySelector<HTMLElement>(
      '#file-tree li[data-path="/notes/b.md"]',
    )!;
    prepareTreeContextMenu("/notes", "/notes/b.md", "file");
    expect(renamedItem.classList.contains("ctx-target")).toBe(true);
    prepareTreeContextMenu("/notes", null, null);
    expect(renamedItem.classList.contains("ctx-target")).toBe(false);
  });

  it("keeps #root full height on screen, resets it in print, and warns on hiding it", () => {
    const css = readFileSync("src/styles/app.css", "utf8");
    expect(css).toMatch(/#root\s*\{\s*height:\s*100%;\s*\}/);
    expect(css).toMatch(/\nbody\s*\{\s*font-size:\s*14px;\s*\}/);
    expect(css).not.toMatch(/html,\s*body\s*\{[^}]*font-size:\s*14px;/);

    const printStart = css.indexOf("@media print");
    expect(printStart).toBeGreaterThan(-1);
    const printCss = css.slice(printStart);
    expect(printCss).toMatch(
      /html,\s*body,\s*#root,\s*#shell[\s\S]*?height:\s*auto\s*!important;[\s\S]*?overflow:\s*visible\s*!important;/,
    );

    expect(validateCustomCss("#root { display: none; }").level).toBe("warn");
  });

  it("opens WorkspaceSwitcher popover with recent workspaces and folder actions (no single-file open)", () => {
    const onPickFolder = vi.fn();
    const onCloseFolder = vi.fn();
    const onOpenRecentWorkspace = vi.fn();
    const onRemoveRecentWorkspace = vi.fn();
    const onRefreshRecentWorkspaces = vi.fn();

    mountApp();
    flushReactUpdate(() => {
      setAppShellHandlers({
        onPickFolder,
        onCloseFolder,
        onOpenRecentWorkspace,
        onRemoveRecentWorkspace,
        onRefreshRecentWorkspaces,
      });
    });

    // 未打开工作区：打开菜单后应有「打开文件夹…」「连接云端仓库…」，无「关闭工作区」和「打开文件…」
    const switcher = document.getElementById("btn-workspace-switcher")!;
    flushReactUpdate(() => {
      switcher.click();
    });
    expect(onRefreshRecentWorkspaces).toHaveBeenCalledTimes(1);
    const emptyMenu = document.getElementById("workspace-switcher-menu")!;
    expect(emptyMenu).not.toBeNull();
    expect(emptyMenu.querySelector('[role="separator"]')).not.toBeNull();
    expect(emptyMenu.textContent).toContain("最近工作区");
    expect(emptyMenu.textContent).toContain("打开文件夹…");
    expect(emptyMenu.textContent).toContain("连接云端仓库…");
    expect(emptyMenu.textContent).not.toMatch(/打开文件(?!夹)/);
    expect(document.getElementById("btn-close-folder")).toBeNull();

    // 菜单操作项文字应左对齐
    expect(document.getElementById("btn-open-folder")!.classList.contains("text-left")).toBe(true);
    expect(document.getElementById("btn-open-cloud")!.classList.contains("text-left")).toBe(true);

    flushReactUpdate(() => {
      document.getElementById("btn-open-folder")!.click();
    });
    expect(onPickFolder).toHaveBeenCalledOnce();

    // 打开工作区并写入两条历史记录
    flushReactUpdate(() => {
      setWorkspaceRoot("/obsidian", "ws-1");
      setRecentWorkspaces([
        { id: "ws-1", kind: "local", name: "obsidian", rootPath: "/obsidian", updatedAt: 200 },
        { id: "ws-2", kind: "local", name: "notes", rootPath: "/notes", updatedAt: 100 },
      ]);
    });
    expect(document.getElementById("workspace-dir")?.textContent).toBe("obsidian");

    flushReactUpdate(() => {
      switcher.click();
    });
    const menu = document.getElementById("workspace-switcher-menu")!;
    expect(menu.textContent).toContain("关闭工作区");
    expect(menu.textContent).not.toMatch(/打开文件(?!夹)/);
    expect(document.getElementById("btn-close-folder")!.classList.contains("text-left")).toBe(true);
    const openShortcutKbd = menu.querySelector<HTMLElement>("#btn-open-folder kbd");
    expect(openShortcutKbd).not.toBeNull();
    expect(openShortcutKbd?.classList.contains("font-kbd")).toBe(true);
    expect(openShortcutKbd?.classList.contains("font-mono")).toBe(false);
    expect(openShortcutKbd?.classList.contains("border")).toBe(false);

    const currentItem = menu.querySelector<HTMLButtonElement>('[data-recent-ws="ws-1"]');
    expect(currentItem?.getAttribute("data-current")).toBe("true");
    expect(currentItem?.textContent).toContain("当前");

    // 移除非当前历史项
    flushReactUpdate(() => {
      menu.querySelector<HTMLButtonElement>('[data-remove-recent-ws="ws-2"]')!.click();
    });
    expect(onRemoveRecentWorkspace).toHaveBeenCalledWith("ws-2");

    // 点击切换到非当前历史项
    flushReactUpdate(() => {
      menu.querySelector<HTMLButtonElement>('[data-recent-ws="ws-2"]')!.click();
    });
    expect(onOpenRecentWorkspace).toHaveBeenCalledWith("ws-2");

    // 重新打开后点击关闭工作区
    flushReactUpdate(() => {
      switcher.click();
    });
    flushReactUpdate(() => {
      document.getElementById("btn-close-folder")!.click();
    });
    expect(onCloseFolder).toHaveBeenCalledOnce();

    // 云端只读工作区展示只读标签并禁用文件树右键菜单；选中项不显示前置平台图标且单行展示仓库路径
    const onOpenCloudWorkspace = vi.fn();
    flushReactUpdate(() => {
      setAppShellHandlers({ onOpenCloudWorkspace });
      setRecentWorkspaces([
        {
          id: "gh:bob/cloud-notes@main",
          kind: "github",
          name: "bob/cloud-notes",
          rootPath: "/cloud-notes",
          readOnly: true,
          subtitle: "bob/cloud-notes · main",
          updatedAt: 400,
        },
        {
          id: "gh:carol/wiki@main",
          kind: "github",
          name: "carol/wiki/docs",
          rootPath: "/wiki_docs",
          readOnly: false,
          subtitle: "carol/wiki · main",
          updatedAt: 300,
        },
        {
          id: "gitee:dave/notes@master",
          kind: "gitee",
          name: "dave/notes",
          rootPath: "/notes",
          readOnly: false,
          subtitle: "dave/notes · master",
          updatedAt: 200,
        },
        {
          id: "webdav:https://dav.example.com/notes",
          kind: "webdav",
          name: "坚果云笔记",
          rootPath: "/dav",
          readOnly: true,
          subtitle: "alice@dav.example.com",
          updatedAt: 150,
        },
        {
          id: "ws-local",
          kind: "local",
          name: "obsidian",
          rootPath: "/obsidian",
          updatedAt: 100,
        },
      ]);
      setWorkspaceRoot("/cloud-notes", {
        id: "gh:bob/cloud-notes@main",
        name: "bob/cloud-notes",
        kind: "github",
        readOnly: true,
        subtitle: "bob/cloud-notes · main",
      });
    });
    expect(document.getElementById("workspace-dir")?.textContent).toBe("bob/cloud-notes");
    expect(document.getElementById("workspace-readonly-badge")?.textContent).toBe("只读");
    expect(switcher.querySelector('[data-ws-icon="github"]')).not.toBeNull();

    flushReactUpdate(() => {
      switcher.click();
    });
    const cloudMenu = document.getElementById("workspace-switcher-menu")!;
    const currentCloudItem = cloudMenu.querySelector('[data-recent-ws="gh:bob/cloud-notes@main"]')!;
    expect(currentCloudItem.getAttribute("data-current")).toBe("true");
    expect(currentCloudItem.textContent).toContain("bob/cloud-notes");
    expect(currentCloudItem.querySelector('[data-ws-icon="github"]')).toBeNull();
    expect(currentCloudItem.querySelector("small")).toBeNull();

    const otherCloudItem = cloudMenu.querySelector('[data-recent-ws="gh:carol/wiki@main"]')!;
    expect(otherCloudItem.textContent).toContain("carol/wiki/docs");
    expect(otherCloudItem.querySelector('[data-ws-icon="github"]')).not.toBeNull();

    const giteeItem = cloudMenu.querySelector('[data-recent-ws="gitee:dave/notes@master"]')!;
    expect(giteeItem.querySelector('[data-ws-icon="gitee"]')).not.toBeNull();

    const webdavItem = cloudMenu.querySelector(
      '[data-recent-ws="webdav:https://dav.example.com/notes"]',
    )!;
    expect(webdavItem.querySelector('[data-ws-icon="webdav"]')).not.toBeNull();

    const localItem = cloudMenu.querySelector('[data-recent-ws="ws-local"]')!;
    expect(localItem.querySelector('[data-ws-icon="local"]')).not.toBeNull();

    flushReactUpdate(() => {
      document.getElementById("btn-open-cloud")!.click();
    });
    expect(onOpenCloudWorkspace).toHaveBeenCalledOnce();

    const paneFiles = document.getElementById("pane-files")!;
    flushReactUpdate(() => {
      paneFiles.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    expect(document.getElementById("tree-context-menu")).toBeNull();
  });

  it("shows clear button inside sidebar search InputGroup and dispatches input on clear", () => {
    mountApp();
    const searchInput = document.getElementById("ws-search-input") as HTMLInputElement;
    expect(searchInput).not.toBeNull();
    expect(document.getElementById("btn-ws-search-clear")).toBeNull();

    flushReactUpdate(() => {
      searchInput.value = "hello";
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const clearBtn = document.getElementById("btn-ws-search-clear") as HTMLButtonElement;
    expect(clearBtn).not.toBeNull();

    const inputSpy = vi.fn();
    searchInput.addEventListener("input", inputSpy);
    flushReactUpdate(() => {
      clearBtn.click();
    });
    expect(searchInput.value).toBe("");
    expect(inputSpy).toHaveBeenCalledTimes(1);
    expect(document.getElementById("btn-ws-search-clear")).toBeNull();
  });

  it("switches CloudWorkspaceDialog between GitHub, Gitee, and WebDAV forms", () => {
    mountApp();
    flushReactUpdate(() => {
      setCloudWorkspaceOpen(true);
    });

    const dlg = document.getElementById("cloud-workspace-dialog")!;
    expect(dlg).not.toBeNull();
    const tablist = dlg.querySelector('[role="tablist"][aria-orientation="vertical"]');
    expect(tablist).not.toBeNull();
    expect(tablist?.querySelectorAll("[data-cloud-provider]")).toHaveLength(3);
    expect(document.getElementById("gh-repo-input")).not.toBeNull();
    expect(document.getElementById("gh-token-help-link")?.getAttribute("href")).toContain(
      "github.com",
    );

    // 切换至 Gitee
    flushReactUpdate(() => {
      dlg.querySelector<HTMLButtonElement>('[data-cloud-provider="gitee"]')!.click();
    });
    expect(document.getElementById("gh-repo-input")).not.toBeNull();
    expect(document.getElementById("gh-token-help-link")?.getAttribute("href")).toContain(
      "gitee.com",
    );

    // 切换至 WebDAV
    flushReactUpdate(() => {
      dlg.querySelector<HTMLButtonElement>('[data-cloud-provider="webdav"]')!.click();
    });
    expect(document.getElementById("webdav-url-input")).not.toBeNull();
    expect(document.getElementById("webdav-user-input")).not.toBeNull();
    expect(document.getElementById("webdav-pass-input")).not.toBeNull();
    expect(document.getElementById("webdav-readonly-toggle")).not.toBeNull();
    expect(document.getElementById("gh-repo-input")).toBeNull();
    expect(dlg.textContent).toContain("需经反代转发");
    expect(document.getElementById("webdav-label-input")?.getAttribute("placeholder")).not.toBe(
      "如 坚果云笔记",
    );

    flushReactUpdate(() => {
      setCloudWorkspaceOpen(false);
    });
  });

  it("restores rich-text and preview defaults overridden by Tailwind Preflight", () => {
    const css = readFileSync("src/styles/app.css", "utf8");
    expect(css).toMatch(
      /:is\(\.ProseMirror,\s*\.split-preview\)\s*:where\(h1,\s*h2,\s*h3,\s*h4,\s*h5,\s*h6\)\s*\{[\s\S]*?font-weight:\s*700;/,
    );
    expect(css).toMatch(
      /:is\(\.ProseMirror,\s*\.split-preview\)\s*:where\(ul\)\s*\{\s*list-style-type:\s*disc;\s*\}/,
    );
    expect(css).toMatch(
      /:is\(\.ProseMirror,\s*\.split-preview\)\s*:where\(ul ul\)\s*\{\s*list-style-type:\s*circle;\s*\}/,
    );
    expect(css).toMatch(
      /:is\(\.ProseMirror,\s*\.split-preview\)\s*:where\(ul ul ul\)\s*\{\s*list-style-type:\s*square;\s*\}/,
    );
    expect(css).toMatch(
      /:is\(\.ProseMirror,\s*\.split-preview\)\s*:where\(ol\)\s*\{\s*list-style-type:\s*decimal;\s*\}/,
    );
    expect(css).toMatch(
      /:is\(\.ProseMirror,\s*\.split-preview\)\s*:where\(img\)\s*\{[\s\S]*?display:\s*inline-block;/,
    );
    expect(css).toMatch(
      /:is\(\.ProseMirror,\s*\.split-preview\)\s*ul\[data-type="taskList"\]\s*\{\s*list-style:\s*none;/,
    );
    expect(css).toMatch(/\.pub-preview\s*:where\(ul\)\s*\{\s*list-style-type:\s*disc;\s*\}/);
    expect(css).toMatch(/\.pub-preview\s*:where\(ol\)\s*\{\s*list-style-type:\s*decimal;\s*\}/);
  });

  it("enables Window Controls Overlay safe-area and drag regions after mobile media rules", () => {
    const css = readFileSync("src/styles/app.css", "utf8");
    const narrowIdx = css.indexOf("@media screen and (max-width: 610px)");
    const wcoIdx = css.indexOf("@media (display-mode: window-controls-overlay)");
    expect(narrowIdx).toBeGreaterThan(-1);
    expect(wcoIdx).toBeGreaterThan(narrowIdx);

    const printIdx = css.indexOf("@media print", wcoIdx);
    const wcoCss = css.slice(wcoIdx, printIdx > -1 ? printIdx : undefined);
    expect(wcoCss).toContain("height: env(titlebar-area-height, 40px);");
    expect(wcoCss).toMatch(/#tabbar\s*\{[^}]*padding-block:\s*2px;/);
    expect(wcoCss).toMatch(/#tabbar \.tab-item\s*\{[^}]*height:\s*26px;/);
    expect(wcoCss).toContain("env(titlebar-area-x, 0px)");
    expect(wcoCss).toContain("env(titlebar-area-width, 100%)");
    expect(wcoCss).toMatch(/-webkit-app-region:\s*drag;\s*app-region:\s*drag;/);
    expect(wcoCss).toMatch(/-webkit-app-region:\s*no-drag;\s*app-region:\s*no-drag;/);

    const viteConfig = readFileSync("vite.config.ts", "utf8");
    expect(viteConfig).toMatch(/display_override:\s*\["window-controls-overlay",\s*"standalone"\]/);
  });

  it("hides local workspace entries and renders dismissible banner when FS API is unsupported", () => {
    vi.spyOn(bridge, "isFsApiSupported").mockReturnValue(false);
    const onOpenCloudWorkspace = vi.fn();
    mountApp();
    flushReactUpdate(() => {
      setAppShellHandlers({ onOpenCloudWorkspace });
      setRecentWorkspaces([
        { id: "ws-local", kind: "local", name: "local-notes", rootPath: "/local", updatedAt: 200 },
        {
          id: "gh:alice/notes@main",
          kind: "github",
          name: "alice/notes",
          rootPath: "/notes",
          readOnly: false,
          subtitle: "alice/notes · main",
          updatedAt: 100,
        },
      ]);
    });

    expect(document.getElementById("workspace-dir")?.textContent).toBe("未连接云端仓库");
    const banner = document.getElementById("fs-unsupported-banner");
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain("当前浏览器不支持读写本地文件夹");

    // 切换菜单隐藏本地打开入口、本地历史项并展示说明提示
    flushReactUpdate(() => {
      document.getElementById("btn-workspace-switcher")!.click();
    });
    const menu = document.getElementById("workspace-switcher-menu")!;
    expect(document.getElementById("btn-open-folder")).toBeNull();
    expect(document.getElementById("btn-open-cloud")).not.toBeNull();
    expect(document.getElementById("workspace-fs-unsupported-hint")).not.toBeNull();
    expect(menu.querySelector('[data-recent-ws="ws-local"]')).toBeNull();
    expect(menu.querySelector('[data-recent-ws="gh:alice/notes@main"]')).not.toBeNull();

    // 提示条可一键打开云端弹窗
    flushReactUpdate(() => {
      document.getElementById("btn-fs-banner-cloud")!.click();
    });
    expect(onOpenCloudWorkspace).toHaveBeenCalledOnce();

    // 连接云端工作区后提示条自动隐藏
    flushReactUpdate(() => {
      setWorkspaceRoot("/notes", {
        id: "gh:alice/notes@main",
        kind: "github",
        name: "alice/notes",
      });
    });
    expect(document.getElementById("fs-unsupported-banner")).toBeNull();

    // 回到未打开工作区状态后点击关闭提示并写入 sessionStorage
    flushReactUpdate(() => {
      setWorkspaceRoot(null);
    });
    expect(document.getElementById("fs-unsupported-banner")).not.toBeNull();
    flushReactUpdate(() => {
      document.getElementById("btn-fs-banner-dismiss")!.click();
    });
    expect(document.getElementById("fs-unsupported-banner")).toBeNull();
    expect(sessionStorage.length).toBeGreaterThan(0);
  });

  it("does not render FS unsupported banner when FS API is supported", () => {
    mountApp();
    expect(document.getElementById("fs-unsupported-banner")).toBeNull();
  });

  it("renders file tree more-action DropdownMenu button, supports rename, hides on read-only, and shows empty create button", async () => {
    const renameSpy = vi.spyOn(bridge, "renameItem").mockResolvedValue("/notes/renamed.md");
    const listDirSpy = vi.spyOn(bridge, "listDir").mockResolvedValue({
      path: "/notes",
      dirs: [{ name: "docs", path: "/notes/docs" }],
      files: [{ name: "a.md", path: "/notes/a.md" }],
    });

    mountApp();
    initFileTree({
      getActiveTab: () => null,
      getTabs: () => [],
      getActiveTabId: () => "",
      openFileByPath: vi.fn(async () => true),
      pickFolder: vi.fn(async () => {}),
      createTab: vi.fn(),
      activateTabFresh: vi.fn(),
      renderTabBar: vi.fn(),
      refreshExternalBanner: vi.fn(),
      onSessionChange: vi.fn(),
      onFileRenamed: vi.fn(),
      clearTabDraft: vi.fn(),
      showToast: vi.fn(),
      pauseFileChanges: vi.fn(async () => () => {}),
      toggleSidebar: vi.fn(),
      switchSidebarPane: vi.fn(),
      showConfirmDialog: vi.fn(async () => "cancel" as const),
      retainWatch: vi.fn(),
      releaseWatch: async () => {},
      revealSearchHit: vi.fn(),
    });

    flushReactUpdate(() => {
      setWorkspaceRoot("/notes", "ws-notes");
    });
    await refreshFileTree();

    const moreBtns = document.querySelectorAll<HTMLButtonElement>("#file-tree .tree-more-btn");
    expect(moreBtns).toHaveLength(2);
    const fileMoreBtn = document.querySelector<HTMLButtonElement>(
      '#file-tree li[data-path="/notes/a.md"] .tree-more-btn',
    )!;
    expect(fileMoreBtn).not.toBeNull();

    flushReactUpdate(() => {
      fileMoreBtn.click();
    });
    const actionMenu = document.getElementById("tree-action-menu");
    expect(actionMenu).not.toBeNull();
    expect(actionMenu!.querySelector('[role="group"]')).not.toBeNull();
    expect(actionMenu!.querySelector('[data-tree-act="new-file"]')).not.toBeNull();
    expect(actionMenu!.querySelector('[data-tree-act="delete"]')).not.toBeNull();

    const renameBtn = actionMenu!.querySelector<HTMLElement>('[data-tree-act="rename"]')!;
    flushReactUpdate(() => {
      renameBtn.click();
    });
    const fileItem = document.querySelector<HTMLElement>('#file-tree li[data-path="/notes/a.md"]')!;
    await vi.waitFor(() => {
      expect(document.getElementById("tree-action-menu")).toBeNull();
      expect(fileItem.querySelector<HTMLInputElement>(".tree-inline-input")).not.toBeNull();
    });
    const renameInput = fileItem.querySelector<HTMLInputElement>(".tree-inline-input")!;
    renameInput.value = "renamed.md";
    renameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(() => {
      expect(renameSpy).toHaveBeenCalledWith("/notes/a.md", "renamed.md");
    });

    // 只读工作区隐藏行尾更多按钮
    flushReactUpdate(() => {
      setWorkspaceRoot("/ro-notes", { id: "ro", kind: "github", name: "ro", readOnly: true });
    });
    listDirSpy.mockResolvedValue({
      path: "/ro-notes",
      dirs: [],
      files: [{ name: "read.md", path: "/ro-notes/read.md" }],
    });
    await refreshFileTree();
    expect(document.querySelectorAll("#file-tree .tree-more-btn")).toHaveLength(0);

    // 空目录非只读工作区展示新建文档按钮与 shadcn Empty 组件
    flushReactUpdate(() => {
      setWorkspaceRoot("/empty", "ws-empty");
    });
    listDirSpy.mockResolvedValue({ path: "/empty", dirs: [], files: [] });
    await refreshFileTree();
    expect(document.querySelector('#file-tree [data-slot="empty"]')).not.toBeNull();
    expect(document.getElementById("btn-empty-new-file")).not.toBeNull();
  });

  it("renders folders using shadcn Base UI Collapsible and lazily loads nested files", async () => {
    vi.spyOn(bridge, "listDir").mockImplementation(async (dir) => {
      if (dir === "/notes") {
        return {
          path: "/notes",
          dirs: [{ name: "docs", path: "/notes/docs" }],
          files: [],
        };
      }
      return {
        path: "/notes/docs",
        dirs: [],
        files: [{ name: "guide.md", path: "/notes/docs/guide.md" }],
      };
    });

    mountApp();
    flushReactUpdate(() => {
      setWorkspaceRoot("/notes", "ws-tree");
    });
    await refreshFileTree();

    const collapsible = document.querySelector<HTMLElement>('#file-tree [data-slot="collapsible"]');
    expect(collapsible).not.toBeNull();
    expect(document.querySelector('#file-tree li[data-path="/notes/docs/guide.md"]')).toBeNull();

    const trigger = document.querySelector<HTMLButtonElement>(
      '#file-tree [data-slot="collapsible-trigger"]',
    )!;
    flushReactUpdate(() => {
      trigger.click();
    });
    await vi.waitFor(() => {
      expect(
        document.querySelector('#file-tree li[data-path="/notes/docs/guide.md"]'),
      ).not.toBeNull();
    });

    flushReactUpdate(() => {
      trigger.click();
    });
    await vi.waitFor(() => {
      expect(document.querySelector('#file-tree li[data-path="/notes/docs/guide.md"]')).toBeNull();
    });
  });

  it("renders mobile drawer backdrop, close button, dialog role, and closes on backdrop/button/Escape", () => {
    const mql = Object.assign(new EventTarget(), {
      matches: true,
      media: "(max-width: 610px)",
    });
    vi.stubGlobal("matchMedia", () => mql);
    const onCloseMobileSidebar = vi.fn();

    mountApp();
    flushReactUpdate(() => {
      setAppShellHandlers({ onCloseMobileSidebar });
      setSidebarOpen(true);
    });

    const sidebar = document.getElementById("sidebar")!;
    expect(sidebar.getAttribute("role")).toBe("dialog");
    expect(sidebar.getAttribute("aria-modal")).toBe("true");
    const backdrop = document.getElementById("sidebar-backdrop")!;
    const closeBtn = document.getElementById("btn-sidebar-close")!;
    expect(backdrop).not.toBeNull();
    expect(closeBtn).not.toBeNull();

    backdrop.click();
    closeBtn.click();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onCloseMobileSidebar).toHaveBeenCalledTimes(3);

    flushReactUpdate(() => {
      setSidebarOpen(false);
    });
    expect(document.getElementById("sidebar-backdrop")).toBeNull();
    expect(sidebar.getAttribute("role")).toBeNull();
  });

  it("auto-closes sidebar when clicking a file row on mobile viewport", async () => {
    const mql = Object.assign(new EventTarget(), {
      matches: true,
      media: "(max-width: 610px)",
    });
    vi.stubGlobal("matchMedia", () => mql);
    vi.spyOn(bridge, "listDir").mockResolvedValue({
      path: "/notes",
      dirs: [],
      files: [{ name: "a.md", path: "/notes/a.md" }],
    });
    const toggleSidebar = vi.fn();

    mountApp();
    initFileTree({
      getActiveTab: () => null,
      getTabs: () => [],
      getActiveTabId: () => "",
      openFileByPath: vi.fn(async () => true),
      pickFolder: vi.fn(async () => {}),
      createTab: vi.fn(),
      activateTabFresh: vi.fn(),
      renderTabBar: vi.fn(),
      refreshExternalBanner: vi.fn(),
      onSessionChange: vi.fn(),
      onFileRenamed: vi.fn(),
      clearTabDraft: vi.fn(),
      showToast: vi.fn(),
      pauseFileChanges: vi.fn(async () => () => {}),
      toggleSidebar,
      switchSidebarPane: vi.fn(),
      showConfirmDialog: vi.fn(async () => "cancel" as const),
      retainWatch: vi.fn(),
      releaseWatch: async () => {},
      revealSearchHit: vi.fn(),
    });

    flushReactUpdate(() => {
      setWorkspaceRoot("/notes", "ws-mobile");
    });
    await refreshFileTree();

    const fileRow = document.querySelector<HTMLElement>('#file-tree li[data-path="/notes/a.md"]')!;
    fileRow.click();
    expect(toggleSidebar).toHaveBeenCalledWith(false, false);
  });

  it("enables viewport-fit=cover, responsive shell controls, and InputGroup search fields", () => {
    const html = readFileSync("index.html", "utf8");
    expect(html).toContain('viewport-fit=cover"');
    const css = readFileSync("src/styles/app.css", "utf8");
    expect(css).toContain('[data-slot="input-group-control"]:focus-visible');

    mountApp();
    const findbar = document.getElementById("findbar")!;
    expect(findbar.classList.contains("max-sm:flex-wrap")).toBe(true);
    const findInput = document.getElementById("find-input")!;
    expect(findInput.closest('[data-slot="input-group"]')).not.toBeNull();
    expect(document.getElementById("find-count")).not.toBeNull();
    expect(document.getElementById("replace-input")).not.toBeNull();
    expect(document.getElementById("find-close")).not.toBeNull();

    for (const id of ["btn-split", "btn-immersive", "btn-help", "btn-version"]) {
      expect(document.getElementById(id)!.classList.contains("max-[610px]:hidden"), id).toBe(true);
    }
    expect(document.querySelector('#statusbar [role="separator"]')).not.toBeNull();

    flushReactUpdate(() => {
      setSettingsDialogState({ open: true });
    });
    expect(
      document.getElementById("set-search")?.closest('[data-slot="input-group"]'),
    ).not.toBeNull();

    flushReactUpdate(() => {
      setSettingsDialogState({ open: false });
      setHelpDialogOpen(true);
    });
    expect(
      document.getElementById("help-filter")?.closest('[data-slot="input-group"]'),
    ).not.toBeNull();
  });

  it("renders React OutlineList and WorkspaceSearchResults with shadcn Empty and Button items", () => {
    mountApp();

    // 大纲空态与标题列表
    setOutlineViewState({
      outlineItems: [],
      outlineCountText: "0 个标题",
      outlineEmptyMode: "empty",
    });
    expect(document.querySelector('#outline-list [data-slot="empty"]')).not.toBeNull();
    expect(document.getElementById("outline-list")?.textContent).toContain("当前文档暂无标题");

    setOutlineViewState({
      outlineItems: [
        { level: 1, text: "章节一", pos: 0 },
        { level: 2, text: "小节一", pos: 12 },
      ],
      outlineCountText: "2 个标题",
      outlineEmptyMode: "none",
    });
    expect(document.querySelector('#outline-list [data-slot="empty"]')).toBeNull();
    expect(document.querySelectorAll("#outline-list li")).toHaveLength(2);
    expect(document.getElementById("outline-list")?.textContent).toContain("小节一");

    // 搜索空态与命中列表
    setWorkspaceSearchState({
      status: "empty",
      query: "none",
      metaText: "命中 0 处 · 1 ms",
      hits: [],
      requestId: 1,
    });
    expect(document.querySelector('#ws-search-results [data-slot="empty"]')).not.toBeNull();

    setWorkspaceSearchState({
      status: "results",
      query: "hello",
      metaText: "命中 1 处 · 2 ms",
      hits: [
        {
          name: "hello.md",
          path: "/notes/hello.md",
          relPath: "hello.md",
          line: 3,
          snippet: "hello world",
        },
      ],
      requestId: 2,
    });
    expect(document.querySelector('#ws-search-results [data-slot="empty"]')).toBeNull();
    expect(document.querySelectorAll("#ws-search-results .search-hit")).toHaveLength(1);
    expect(document.getElementById("ws-search-results")?.textContent).toContain("hello.md");
    expect(document.getElementById("ws-search-meta")?.textContent).toBe("命中 1 处 · 2 ms");
  });
});
