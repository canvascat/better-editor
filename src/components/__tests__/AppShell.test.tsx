import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  appendTabRecord,
  dialogStore,
  setActiveTabId,
  setWorkspaceRoot,
  tabsStore,
  workspaceStore,
} from "@/store";
import { closeTreeContextMenu, prepareTreeContextMenu } from "@/ui/fileTree";
import { flushReactUpdate } from "@/ui/reactMount";
import { validateCustomCss } from "@/ui/skinEngine";
import { setAppShellHandlers } from "../appShellHandlers";
import { isAppMounted, mountApp, unmountApp } from "../mountApp";
import { ensureAppDialogsMounted, unmountAppDialogs } from "../mountAppDialogs";

beforeEach(() => {
  tabsStore.reset();
  dialogStore.reset();
  workspaceStore.reset();
  document.body.replaceChildren();
});

afterEach(() => {
  closeTreeContextMenu();
  unmountAppDialogs();
  unmountApp();
  document.body.replaceChildren();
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
    const openFolderBtn = document.getElementById("btn-open-folder");
    expect(openFolderBtn?.title).toBe("打开本地文件夹 (Ctrl+O / Alt+O)");
    expect(openFolderBtn?.getAttribute("aria-label")).toBe("打开本地文件夹");

    const topbar = document.getElementById("topbar");
    expect(topbar).not.toBeNull();
    expect(topbar!.classList.contains("h-10")).toBe(true);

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

  it("opens shadcn ContextMenu on right-click and toggles item actions", () => {
    mountApp();
    flushReactUpdate(() => {
      setWorkspaceRoot("/notes");
    });

    const paneFiles = document.getElementById("pane-files")!;
    flushReactUpdate(() => {
      paneFiles.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    const emptyMenu = document.getElementById("tree-context-menu");
    expect(emptyMenu).not.toBeNull();
    expect(emptyMenu!.querySelector('[data-tree-act="new-file"]')).not.toBeNull();
    expect(emptyMenu!.querySelector('[data-tree-act="rename"]')).toBeNull();
    expect(emptyMenu!.querySelector('[data-tree-act="delete"]')).toBeNull();

    closeTreeContextMenu();
    expect(document.getElementById("tree-context-menu")).toBeNull();

    // 右键文件节点时显示重命名与删除
    const fileItem = document.createElement("li");
    fileItem.dataset.path = "/notes/a.md";
    fileItem.dataset.kind = "file";
    document.getElementById("file-tree")!.appendChild(fileItem);
    prepareTreeContextMenu("/notes", "/notes/a.md", "file");
    flushReactUpdate(() => {
      fileItem.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    const itemMenu = document.getElementById("tree-context-menu");
    expect(itemMenu).not.toBeNull();
    expect(itemMenu!.querySelector('[data-tree-act="rename"]')).not.toBeNull();
    expect(itemMenu!.querySelector('[data-tree-act="delete"]')).not.toBeNull();

    closeTreeContextMenu();
    expect(document.getElementById("tree-context-menu")).toBeNull();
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
    expect(css).toMatch(/\.ProseMirror ul\[data-type="taskList"\]\s*\{\s*list-style:\s*none;/);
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
    expect(wcoCss).toContain("max(40px, env(titlebar-area-height, 40px))");
    expect(wcoCss).toContain("env(titlebar-area-x, 0px)");
    expect(wcoCss).toContain("env(titlebar-area-width, 100%)");
    expect(wcoCss).toMatch(/-webkit-app-region:\s*drag;\s*app-region:\s*drag;/);
    expect(wcoCss).toMatch(/-webkit-app-region:\s*no-drag;\s*app-region:\s*no-drag;/);

    const viteConfig = readFileSync("vite.config.ts", "utf8");
    expect(viteConfig).toMatch(/display_override:\s*\["window-controls-overlay",\s*"standalone"\]/);
  });
});
