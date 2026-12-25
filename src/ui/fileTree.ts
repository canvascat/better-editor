// 侧栏文件树：目录加载、原地新建/重命名/删除、右键菜单与全文件夹搜索

import { ensureAppDialogsMounted } from "../components/mountAppDialogs";
import { bridge, type DirEntryItem, type PendingWorkspaceInfo } from "../services/bridge";
import { DOC_EXT_RE } from "../utils/docExt";
import { iconSvg } from "../utils/icons";
import type { ConfirmDialogOptions } from "./dialogs";
import { $ } from "./dom";
import type { SidebarPane, SidebarOptions } from "./sidebarState";
import {
  basename,
  dirname,
  isPathInside,
  isSamePath,
  normalizeLegacyDriveRoot,
  replacePathPrefix,
} from "./paths";
import { readWithTimeout } from "./session";
import { styleAsButton } from "./domButton";
import { flushReactUpdate } from "./reactMount";
import {
  closeWorkspaceRestoreModal,
  dialogStore,
  openWorkspaceRestoreModal,
  resetTreeContextMenuState,
  setTreeContextMenuState,
} from "../store/dialogStore";
import {
  clearDirCache,
  deleteDirCacheEntry,
  invalidateDirCacheBySamePath,
  pruneExpandedDirsInside,
  remapExpandedDirsPrefix,
  setDirCacheEntry,
  setDirExpanded,
  setPendingWorkspaceInfo,
  setTreeSelectionState,
  setWorkspaceFilesFlat,
  setWorkspaceRoot,
  toggleDirExpanded,
  workspaceStore,
} from "../store/workspaceStore";
import type { DocTab } from "./types";

export interface FileTreeDeps {
  onSessionChange: () => void;
  pauseFileChanges: (affected: DocTab[]) => Promise<(() => void) | null>;
  clearTabDraft: (tab: DocTab) => void;
  getTabs: () => DocTab[];
  getActiveTab: () => DocTab | null;
  getActiveTabId: () => string;
  removeTabById?: (id: string) => DocTab | undefined;
  onTabRemoved?: (tab: DocTab) => void;
  onFileRenamed?: (tab: DocTab, oldPath: string, newPath: string) => void;
  notifyTabsChanged?: () => void;
  /** 清空当前激活 id 后按普通流程激活，用于删除后的兜底切换 */
  activateTabFresh: (id: string) => void;
  createTab: () => DocTab;
  renderTabBar: () => void;
  refreshExternalBanner: () => void;
  openFileByPath: (path: string) => Promise<unknown>;
  pickFolder: () => Promise<void>;
  openCloudWorkspace?: () => void;
  toggleSidebar: (force?: boolean, persist?: boolean) => void;
  switchSidebarPane: (pane: SidebarPane, opts?: SidebarOptions) => void;
  showToast: (msg: string) => void;
  showConfirmDialog: (opts: ConfirmDialogOptions) => Promise<"primary" | "secondary" | "cancel">;
  retainWatch: (path: string | null) => void;
  releaseWatch: (path: string | null) => Promise<void>;
  /** 搜索命中后交给页内查找定位 */
  revealSearchHit: (term: string, line: number) => void;
}

let deps: FileTreeDeps | null = null;

function d(): FileTreeDeps {
  if (!deps) throw new Error("文件树尚未初始化");
  return deps;
}

export function initFileTree(next: FileTreeDeps): void {
  deps = next;
}

let pendingResumeHandler: (() => Promise<void>) | null = null;
let treeRequest = 0;
let searchRequest = 0;
/** 新建输入框请求编号：同一工作区里重复点击新建时，旧请求自动作废，避免两个输入框互相打架 */
let inlineCreateRequest = 0;

export function invalidateAssetParent(docPath: string): void {
  invalidateDirCacheBySamePath(dirname(docPath));
}

export function getWorkspaceDir(): string | null {
  return workspaceStore.getState().workspaceDir;
}

export function hasWorkspaceDir(): boolean {
  return Boolean(workspaceStore.getState().workspaceDir);
}

export function setPendingWorkspace(
  info: PendingWorkspaceInfo | null,
  onResume?: () => Promise<void>,
): void {
  setPendingWorkspaceInfo(info);
  pendingResumeHandler = info && onResume ? onResume : null;
}

export function clearPendingWorkspace(): void {
  pendingResumeHandler = null;
  setPendingWorkspaceInfo(null);
  closeWorkspaceRestoreModal();
  void refreshFileTree();
}

export function openPendingWorkspaceRestoreDialog(): boolean {
  const { workspaceDir, pendingWorkspace } = workspaceStore.getState();
  if (workspaceDir || !pendingWorkspace || !pendingResumeHandler) return false;
  const onResume = pendingResumeHandler;
  ensureAppDialogsMounted();
  flushReactUpdate(() => {
    openWorkspaceRestoreModal({
      workspace: pendingWorkspace,
      onResume,
      onPickOther: () => d().pickFolder(),
    });
  });
  return true;
}

export function getWorkspaceFilesFlat(): DirEntryItem[] {
  return workspaceStore.getState().workspaceFilesFlat;
}

export function getSelectedTree(): { path: string | null; kind: "file" | "dir" | null } {
  const { selectedTreePath, selectedTreeKind } = workspaceStore.getState();
  return { path: selectedTreePath, kind: selectedTreeKind };
}

function validateFileName(raw: string): string | null {
  const name = raw.trim();
  if (!name) return "名称不能为空";
  if (name === "." || name === "..") return "名称不合法";
  // 拦截文件与文件夹名中的路径符号与控制字符
  // oxlint-disable-next-line no-control-regex
  if (/[/\\:*?"<>|\u0000-\u001f]/.test(name)) return '名称不能包含 / \\ : * ? " < > | 等字符';
  return null;
}

function setTreeSelection(path: string | null, kind: "file" | "dir" | null): void {
  setTreeSelectionState(path, kind);
  $("file-tree")
    .querySelectorAll<HTMLElement>("li[data-path]")
    .forEach((li) => {
      li.setAttribute("aria-selected", String(Boolean(path && isSamePath(li.dataset.path, path))));
    });
}

function findTreeLiByPath(targetPath: string): HTMLElement | null {
  const items = $("file-tree").querySelectorAll<HTMLElement>("li[data-path]");
  for (const li of items) {
    if (isSamePath(li.dataset.path, targetPath)) return li;
  }
  return null;
}

export async function restoreWorkspaceDir(dir: string) {
  dir = normalizeLegacyDriveRoot(dir);
  // 只给读取操作计时，迟到的结果不能再改动界面。
  const request = workspaceStore.getState().workspaceDir ? null : ++treeRequest;
  const result = await readWithTimeout(() => bridge.listDir(dir));
  if (
    result.status === "ok" &&
    request === treeRequest &&
    !workspaceStore.getState().workspaceDir
  ) {
    selectWorkspace(dir);
    setDirCacheEntry(dir, result.value);
    await refreshFileTree();
  }
  return result;
}

function syncWorkspaceHead(): void {
  const { workspaceDir: dir, workspaceName } = workspaceStore.getState();
  const label = document.getElementById("workspace-dir");
  if (label) {
    label.textContent = dir
      ? workspaceName || basename(dir) || dir
      : bridge.isFsApiSupported()
        ? "未打开文件夹"
        : "未连接云端仓库";
    label.title = dir ? workspaceName || dir : "";
  }
  document.getElementById("btn-close-folder")?.classList.toggle("hidden", !dir);
}

function selectWorkspace(dir: string) {
  closeTreeContextMenu();
  const ws = bridge.getActiveWorkspace();
  setWorkspaceRoot(
    dir,
    ws
      ? {
          id: ws.id,
          name: ws.name,
          kind: ws.kind,
          readOnly: ws.readOnly,
          subtitle: ws.subtitle ?? null,
        }
      : null,
  );
  pendingResumeHandler = null;
  closeWorkspaceRestoreModal();
  const searchInput = document.getElementById("ws-search-input") as HTMLInputElement | null;
  if (searchInput) searchInput.value = "";
  resetWorkspaceSearch();
  $("file-tree").replaceChildren();
  syncWorkspaceHead();
}

export async function setWorkspaceDir(dir: string): Promise<void> {
  selectWorkspace(normalizeLegacyDriveRoot(dir));
  d().onSessionChange();
  await refreshFileTree();
}

/** 用户主动关闭当前文件夹：清空目录状态与搜索结果，保留所有已打开文档和未保存修改 */
export function closeWorkspaceDir(): void {
  // 让尚未返回的 listDir / 搜索 / 新建 / 重命名自动作废，防止迟到结果把旧目录写回来
  treeRequest++;
  searchRequest++;
  inlineCreateRequest++;
  closeTreeContextMenu();
  setWorkspaceRoot(null);
  pendingResumeHandler = null;
  closeWorkspaceRestoreModal();
  const searchInput = document.getElementById("ws-search-input") as HTMLInputElement | null;
  if (searchInput) searchInput.value = "";
  resetWorkspaceSearch();
  syncWorkspaceHead();
  void bridge.clearSavedWorkspaceSelection();
  void refreshFileTree();
  d().onSessionChange();
}

interface TreeRefresh {
  current: () => boolean;
  fragment: DocumentFragment;
  files: DirEntryItem[];
}

function emptyTip(title: string, hint: string): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "empty-tip";
  const detail = document.createElement("small");
  detail.textContent = hint;
  item.append(title, detail);
  return item;
}

export async function refreshFileTree(targetPath?: string): Promise<void> {
  if (targetPath) invalidateAssetParent(targetPath);
  const request = ++treeRequest;
  const { workspaceDir: root, workspaceVersion: version } = workspaceStore.getState();
  const tree: TreeRefresh = {
    current: () =>
      request === treeRequest &&
      root === workspaceStore.getState().workspaceDir &&
      version === workspaceStore.getState().workspaceVersion,
    fragment: document.createDocumentFragment(),
    files: [],
  };
  if (!root) {
    if (bridge.isFsApiSupported()) {
      const empty = emptyTip("从本地文件夹开始", "选择一个文件夹作为写作工作区");
      const btn = document.createElement("button");
      styleAsButton(btn, { className: "ws-open-btn" });
      btn.textContent = "打开本地文件夹";
      btn.title = "打开本地文件夹 (Ctrl+O / Alt+O)";
      btn.addEventListener("click", () => void d().pickFolder());
      empty.append(btn);
      tree.fragment.append(empty);
    } else {
      const empty = emptyTip(
        "本地文件夹暂不可用",
        "需使用桌面端 Chrome / Edge 才能直接读写本地文件夹；当前仍可连接云端仓库，或直接写作并导出文档。",
      );
      if (d().openCloudWorkspace) {
        const btn = document.createElement("button");
        btn.id = "btn-empty-open-cloud";
        styleAsButton(btn, { className: "ws-open-btn" });
        btn.textContent = "连接云端仓库";
        btn.title = "连接 GitHub / Gitee / WebDAV 云端笔记仓库";
        btn.addEventListener("click", () => d().openCloudWorkspace?.());
        empty.append(btn);
      }
      tree.fragment.append(empty);
    }
  } else {
    await appendTreeNodes(tree, root, 0);
    if (!tree.current()) return;
    if (!tree.fragment.children.length) {
      tree.fragment.append(emptyTip("这里还没有 Markdown 文件", "可以新建一篇笔记"));
    }
  }
  setWorkspaceFilesFlat(tree.files);
  $("file-tree").replaceChildren(tree.fragment);
  if (!root) return;
  highlightCurrentInTree();
  const { selectedTreePath, selectedTreeKind } = workspaceStore.getState();
  if (selectedTreePath) setTreeSelection(selectedTreePath, selectedTreeKind);
}

async function appendTreeNodes(tree: TreeRefresh, dir: string, depth: number): Promise<void> {
  const ul = tree.fragment;
  let entries = workspaceStore.getState().dirCache.get(dir);
  if (!entries) {
    entries = await bridge.listDir(dir).catch(() => undefined);
    if (!tree.current()) return;
    if (entries) setDirCacheEntry(dir, entries);
  }
  if (!entries) {
    const tip = emptyTip("暂时打不开这个文件夹", "请检查连接，或重新选择文件夹");
    tip.style.paddingLeft = `${6 + depth * 14}px`;
    ul.append(tip);
    return;
  }
  const { dirs, files } = entries;
  for (const item of dirs) {
    const expanded = workspaceStore.getState().expandedDirs.has(item.path);
    const li = document.createElement("li");
    li.tabIndex = -1;
    li.dataset.path = item.path;
    li.dataset.kind = "dir";
    li.dataset.dir = dir;
    li.dataset.depth = String(depth);
    li.style.paddingLeft = `${6 + depth * 14}px`;
    li.title = item.path;
    const tw = document.createElement("span");
    tw.className = "tw";
    tw.innerHTML = iconSvg(expanded ? "chevronDown" : "chevronRight", 13);
    const ico = document.createElement("span");
    ico.className = "tree-ico";
    ico.innerHTML = iconSvg(expanded ? "folderOpen" : "folder", 14);
    const name = document.createElement("span");
    name.className = "tree-name";
    name.textContent = item.name;
    li.append(tw, ico, name);

    li.addEventListener("click", (e) => {
      if ((e.target as HTMLElement | null)?.closest(".tree-inline-input")) return;
      setTreeSelection(item.path, "dir");
      toggleDirExpanded(item.path);
      void refreshFileTree();
    });
    li.addEventListener("contextmenu", () => {
      // 不拦截冒泡，交给 Radix ContextMenuTrigger 在光标位置打开右键菜单
      setTreeSelection(item.path, "dir");
      prepareTreeContextMenu(item.path, item.path, "dir");
    });
    ul.appendChild(li);
    if (expanded) {
      await appendTreeNodes(tree, item.path, depth + 1);
      if (!tree.current()) return;
    }
  }
  for (const f of files) {
    tree.files.push(f);
    const li = document.createElement("li");
    li.tabIndex = -1;
    li.dataset.path = f.path;
    li.dataset.kind = "file";
    li.dataset.dir = dir;
    li.dataset.depth = String(depth);
    li.style.paddingLeft = `${26 + depth * 14}px`;
    li.title = f.path;
    const ico = document.createElement("span");
    ico.className = "tree-ico";
    ico.innerHTML = iconSvg("file", 14);
    const name = document.createElement("span");
    name.className = "tree-name";
    name.textContent = f.name;
    li.append(ico, name);

    li.addEventListener("click", (e) => {
      if ((e.target as HTMLElement | null)?.closest(".tree-inline-input")) return;
      setTreeSelection(f.path, "file");
      li.focus({ preventScroll: true });
      void d().openFileByPath(f.path);
    });
    li.addEventListener("contextmenu", () => {
      // 不拦截冒泡，交给 Radix ContextMenuTrigger 在光标位置打开右键菜单
      setTreeSelection(f.path, "file");
      prepareTreeContextMenu(dirname(f.path), f.path, "file");
    });
    ul.appendChild(li);
  }
}

export function highlightCurrentInTree(): void {
  const curPath = d().getActiveTab()?.path;
  $("file-tree")
    .querySelectorAll("li[data-path]")
    .forEach((li) => {
      const el = li as HTMLElement;
      el.classList.toggle(
        "current",
        Boolean(el.dataset.kind === "file" && isSamePath(el.dataset.path, curPath)),
      );
    });
}

export function prepareTreeContextMenu(
  targetDir: string,
  itemPath: string | null,
  itemKind: "file" | "dir" | null,
): void {
  flushReactUpdate(() => {
    setTreeContextMenuState({ targetDir, itemPath, itemKind });
  });
}

export function closeTreeContextMenu(): void {
  const wasOpen = dialogStore.getState().treeMenu.open;
  flushReactUpdate(() => {
    resetTreeContextMenuState();
    if (wasOpen) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: false }));
    }
  });
}

export function openTreeContextMenu(
  _x: number,
  _y: number,
  targetDir: string,
  itemPath: string | null,
  itemKind: "file" | "dir" | null,
): void {
  prepareTreeContextMenu(targetDir, itemPath, itemKind);
}

export async function runTreeContextMenuAction(
  act: "new-file" | "new-dir" | "rename" | "delete",
): Promise<void> {
  const { targetDir: rawDir, itemPath, itemKind } = dialogStore.getState().treeMenu;
  const targetDir = rawDir || workspaceStore.getState().workspaceDir || "";
  closeTreeContextMenu();
  if (act === "new-file") {
    if (targetDir) await startInlineTreeCreate("file", targetDir);
  } else if (act === "new-dir") {
    if (targetDir) await startInlineTreeCreate("dir", targetDir);
  } else if (act === "rename") {
    if (itemPath && itemKind) startInlineTreeRename(itemPath, itemKind);
  } else if (act === "delete") {
    if (itemPath && itemKind) await deleteTreeItem(itemPath, itemKind);
  }
}

export async function startInlineTreeCreate(
  kind: "file" | "dir",
  targetDir: string,
): Promise<void> {
  const {
    workspaceDir: root,
    workspaceVersion: version,
    workspaceReadOnly,
  } = workspaceStore.getState();
  if (!root) return;
  if (workspaceReadOnly) {
    d().showToast("当前工作区为只读模式，无法修改文件");
    return;
  }
  const request = ++inlineCreateRequest;
  // 目录切换/关闭或又发起了一次新建：等待前的上下文已失效，迟到的界面更新与创建一律作废
  const stillCurrent = () => {
    const ws = workspaceStore.getState();
    return (
      ws.workspaceVersion === version && ws.workspaceDir === root && request === inlineCreateRequest
    );
  };
  if ($("sidebar").classList.contains("hidden")) d().toggleSidebar(true, false);
  d().switchSidebarPane("files", { persist: false, autoFocus: false });

  if (!isSamePath(targetDir, root)) {
    setDirExpanded(targetDir, true);
  }
  deleteDirCacheEntry(targetDir);
  await refreshFileTree();
  if (!stillCurrent()) return;

  const ul = $("file-tree");
  ul.querySelector(".empty-tip")?.remove();
  ul.querySelector(".tree-inline-row")?.remove();

  let depth = 0;
  let anchor: HTMLElement | null = null;
  if (!isSamePath(targetDir, root)) {
    anchor = findTreeLiByPath(targetDir);
    if (anchor) depth = Number(anchor.dataset.depth || 0) + 1;
  }

  const row = document.createElement("li");
  row.className = "tree-inline-row";
  row.dataset.depth = String(depth);
  row.style.paddingLeft = `${(kind === "dir" ? 6 : 26) + depth * 14}px`;

  if (kind === "dir") {
    const tw = document.createElement("span");
    tw.className = "tw";
    tw.innerHTML = iconSvg("chevronRight", 13);
    row.appendChild(tw);
  }
  const ico = document.createElement("span");
  ico.className = "tree-ico";
  ico.innerHTML = iconSvg(kind === "dir" ? "folder" : "file", 14);
  const input = document.createElement("input");
  input.type = "text";
  input.className = "tree-inline-input";
  input.value = kind === "file" ? "新笔记.md" : "新建文件夹";
  input.placeholder = kind === "file" ? "输入文件名，回车创建…" : "输入文件夹名，回车创建…";
  row.append(ico, input);

  if (anchor && anchor.parentElement === ul) {
    anchor.insertAdjacentElement("afterend", row);
  } else {
    ul.prepend(row);
  }

  let settled = false;
  const cancel = () => {
    if (settled) return;
    settled = true;
    row.remove();
    if (!ul.children.length) void refreshFileTree();
  };
  const commit = async () => {
    if (settled) return;
    // 回车提交前再核对一次上下文：目录已切换/关闭或本次新建已作废时，绝不向旧目录创建
    if (!stillCurrent()) {
      settled = true;
      row.remove();
      return;
    }
    const raw = input.value.trim();
    const err = validateFileName(raw);
    if (err) {
      settled = true;
      row.remove();
      d().showToast(err);
      if (!ul.children.length) void refreshFileTree();
      return;
    }
    settled = true;
    try {
      if (kind === "file") {
        const created = await bridge.createFile(targetDir, raw);
        if (!stillCurrent()) {
          row.remove();
          return;
        }
        deleteDirCacheEntry(targetDir);
        setTreeSelection(created, "file");
        await refreshFileTree();
        if (!stillCurrent()) return;
        if (DOC_EXT_RE.test(created)) {
          await d().openFileByPath(created);
        }
      } else {
        const created = await bridge.createDir(targetDir, raw);
        if (!stillCurrent()) {
          row.remove();
          return;
        }
        deleteDirCacheEntry(targetDir);
        setDirExpanded(created, true);
        setTreeSelection(created, "dir");
        await refreshFileTree();
      }
    } catch (createErr) {
      row.remove();
      if (!stillCurrent()) return;
      d().showToast(`新建失败: ${String(createErr)}`);
      await refreshFileTree();
    }
  };

  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      void commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancel();
    }
  });
  input.addEventListener("blur", () => {
    if (!settled) cancel();
  });

  input.focus();
  if (kind === "file") {
    const dot = input.value.lastIndexOf(".");
    if (dot > 0) input.setSelectionRange(0, dot);
    else input.select();
  } else {
    input.select();
  }
}

export function startInlineTreeRename(itemPath: string, kind: "file" | "dir"): void {
  const {
    workspaceDir: root,
    workspaceVersion: version,
    workspaceReadOnly,
  } = workspaceStore.getState();
  if (workspaceReadOnly) {
    d().showToast("当前工作区为只读模式，无法修改文件");
    return;
  }
  const stillCurrent = () => {
    const ws = workspaceStore.getState();
    return Boolean(root) && ws.workspaceVersion === version && ws.workspaceDir === root;
  };
  const li = findTreeLiByPath(itemPath);
  if (!li) return;
  const nameSpan = li.querySelector<HTMLElement>(".tree-name");
  if (!nameSpan) return;

  const oldName = nameSpan.textContent || basename(itemPath);
  const input = document.createElement("input");
  input.type = "text";
  input.className = "tree-inline-input";
  input.value = oldName;
  nameSpan.replaceWith(input);

  let settled = false;
  const restore = () => {
    if (settled) return;
    settled = true;
    input.replaceWith(nameSpan);
  };
  const commit = async () => {
    if (settled) return;
    if (!stillCurrent()) {
      settled = true;
      if (input.isConnected) input.replaceWith(nameSpan);
      return;
    }
    const nextName = input.value.trim();
    if (!nextName || nextName === oldName) {
      restore();
      return;
    }
    const err = validateFileName(nextName);
    if (err) {
      d().showToast(err);
      restore();
      return;
    }
    settled = true;
    const tabs = d().getTabs();
    const affected = tabs.filter((tab) =>
      tab.path
        ? kind === "file"
          ? isSamePath(tab.path, itemPath)
          : isPathInside(tab.path, itemPath)
        : false,
    );
    const resume = await d().pauseFileChanges(affected);
    if (!resume) {
      if (input.isConnected) input.replaceWith(nameSpan);
      return;
    }
    if (!stillCurrent()) {
      resume();
      if (input.isConnected) input.replaceWith(nameSpan);
      return;
    }
    // 重命名前先撤销监听，避免系统把旧路径的删除事件误报成外部改动
    await Promise.all(affected.map((tab) => d().releaseWatch(tab.path)));
    if (!stillCurrent()) {
      for (const tab of affected) d().retainWatch(tab.path);
      resume();
      return;
    }
    let watchesRestored = false;
    try {
      const newPath = await bridge.renameItem(itemPath, nextName);
      if (kind === "file") {
        for (const tab of tabs) {
          if (isSamePath(tab.path, itemPath)) {
            tab.path = newPath;
            tab.title = basename(newPath);
            d().onFileRenamed?.(tab, itemPath, newPath);
          }
        }
      } else {
        remapExpandedDirsPrefix(itemPath, newPath);
        for (const tab of tabs) {
          if (tab.path && isPathInside(tab.path, itemPath)) {
            tab.path = replacePathPrefix(tab.path, itemPath, newPath);
          }
        }
      }
      for (const tab of affected) d().retainWatch(tab.path);
      watchesRestored = true;
      d().notifyTabsChanged?.();
      d().onSessionChange();
      d().renderTabBar();
      if (!stillCurrent()) return;
      clearDirCache();
      setTreeSelection(newPath, kind);
      await refreshFileTree();
      d().showToast(`已重命名为 ${basename(newPath)}`);
    } catch (renameErr) {
      if (!watchesRestored) for (const tab of affected) d().retainWatch(tab.path);
      input.replaceWith(nameSpan);
      if (stillCurrent()) d().showToast(`重命名失败: ${String(renameErr)}`);
    } finally {
      resume();
    }
  };

  input.addEventListener("click", (e) => e.stopPropagation());
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      void commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      restore();
    }
  });
  input.addEventListener("blur", () => {
    if (!settled) void commit();
  });

  input.focus();
  if (kind === "file") {
    const dot = oldName.lastIndexOf(".");
    if (dot > 0) input.setSelectionRange(0, dot);
    else input.select();
  } else {
    input.select();
  }
}

export async function deleteTreeItem(itemPath: string, kind: "file" | "dir"): Promise<void> {
  const {
    workspaceDir: root,
    workspaceVersion: version,
    workspaceReadOnly,
  } = workspaceStore.getState();
  if (workspaceReadOnly) {
    d().showToast("当前工作区为只读模式，无法修改文件");
    return;
  }
  if (
    !root ||
    isSamePath(itemPath, root) ||
    !isPathInside(itemPath, root) ||
    /(?:^|[\\/])\.{1,2}(?:[\\/]|$)/.test(itemPath)
  ) {
    d().showToast("只能删除当前工作区内的文件或子文件夹");
    return;
  }
  const choice = await d().showConfirmDialog({
    title: kind === "dir" ? "删除文件夹" : "删除文档",
    message:
      kind === "dir"
        ? `确定永久删除文件夹「${itemPath}」及其中的全部内容吗？此操作无法撤销。若里面有共用图片，其他文档也会看不到这些图片。`
        : `确定永久删除文档「${itemPath}」吗？此操作无法撤销。`,
    primaryText: "确认删除",
    cancelText: "取消",
    danger: true,
  });
  if (choice !== "primary" || version !== workspaceStore.getState().workspaceVersion) return;

  const tabs = d().getTabs();
  const affected = tabs.filter((tab) =>
    tab.path
      ? kind === "dir"
        ? isPathInside(tab.path, itemPath)
        : isSamePath(tab.path, itemPath)
      : false,
  );
  const resume = await d().pauseFileChanges(affected);
  if (!resume) return;
  let deleted = false;
  try {
    if (version !== workspaceStore.getState().workspaceVersion) return;
    // 等待撤销监听时也可能切换工作区，此时恢复监听并中止删除。
    await Promise.all(affected.map((tab) => d().releaseWatch(tab.path)));
    if (version !== workspaceStore.getState().workspaceVersion) {
      for (const tab of affected) d().retainWatch(tab.path);
      return;
    }
    await bridge.deleteItem(itemPath);
    deleted = true;
    if (kind === "dir") {
      pruneExpandedDirsInside(itemPath);
      clearDirCache();
    } else {
      deleteDirCacheEntry(dirname(itemPath));
    }

    const toCloseIds: string[] = [];
    for (const tab of tabs) {
      if (!tab.path) continue;
      const hit =
        kind === "dir" ? isPathInside(tab.path, itemPath) : isSamePath(tab.path, itemPath);
      if (!hit) continue;
      if (!tab.dirty) {
        toCloseIds.push(tab.id);
      } else {
        tab.path = null;
        tab.externalChange = null;
      }
    }
    for (const id of toCloseIds) {
      if (d().removeTabById) {
        const removed = d().removeTabById!(id);
        if (removed) {
          d().onTabRemoved?.(removed);
          d().clearTabDraft(removed);
        }
      } else {
        const idx = tabs.findIndex((t) => t.id === id);
        if (idx !== -1) {
          const [removed] = tabs.splice(idx, 1);
          d().onTabRemoved?.(removed);
          d().clearTabDraft(removed);
        }
      }
    }
    d().notifyTabsChanged?.();
    const remainingTabs = d().getTabs();
    if (!remainingTabs.length) {
      d().createTab();
    } else if (!remainingTabs.some((t) => t.id === d().getActiveTabId())) {
      d().activateTabFresh(remainingTabs[0].id);
    } else {
      d().renderTabBar();
      d().refreshExternalBanner();
    }

    d().onSessionChange();
    const { selectedTreePath } = workspaceStore.getState();
    if (selectedTreePath && isPathInside(selectedTreePath, itemPath)) {
      setTreeSelectionState(null, null);
    }
    await refreshFileTree();
    d().showToast(`已删除 ${basename(itemPath)}`);
  } catch (err) {
    if (!deleted) for (const tab of affected) d().retainWatch(tab.path);
    d().showToast(`删除失败: ${String(err)}`);
  } finally {
    resume();
  }
}

function resetWorkspaceSearch(): void {
  searchRequest++;
  $("ws-search-results").replaceChildren();
  $("ws-search-meta").textContent = "输入关键词检索整个目录";
}

export async function runWorkspaceSearch(): Promise<void> {
  const request = ++searchRequest;
  const root = workspaceStore.getState().workspaceDir;
  const input = $<HTMLInputElement>("ws-search-input");
  const q = input.value.trim();
  const current = () =>
    request === searchRequest &&
    root === workspaceStore.getState().workspaceDir &&
    q === input.value.trim();
  const list = $("ws-search-results");
  const meta = $("ws-search-meta");
  list.replaceChildren();
  if (!root) {
    meta.textContent = bridge.isFsApiSupported()
      ? "请先在「文件」页打开一个文件夹"
      : "请先在「文件」页连接一个云端仓库";
    return;
  }
  if (!q) {
    meta.textContent = "输入关键词检索整个目录";
    return;
  }
  meta.textContent = "正在搜索…";
  const t0 = performance.now();
  try {
    const hits = await bridge.searchWorkspace(root, q, 150);
    if (!current()) return;
    const cost = Math.round((performance.now() - t0) * 10) / 10;
    meta.textContent = `命中 ${hits.length} 处 · ${cost} ms`;
    if (!hits.length) {
      list.append(emptyTip("没有找到匹配的内容", "试试更短的关键词"));
      return;
    }
    for (const hit of hits) {
      const li = document.createElement("li");
      li.className = "search-hit";
      const fileRow = document.createElement("div");
      fileRow.className = "search-hit-file";
      const relPath = document.createElement("span");
      relPath.textContent = hit.relPath;
      const lineNo = document.createElement("span");
      lineNo.textContent = `:${hit.line}`;
      fileRow.append(relPath, lineNo);
      const lineText = document.createElement("div");
      lineText.className = "search-hit-line";
      lineText.textContent = hit.snippet;
      li.append(fileRow, lineText);
      li.addEventListener("click", async () => {
        if ((await d().openFileByPath(hit.path)) && current()) d().revealSearchHit(q, hit.line);
      });
      list.appendChild(li);
    }
  } catch (err) {
    if (!current()) return;
    meta.textContent = `搜索出错: ${String(err)}`;
  }
}

/** 侧栏文件树专属事件：空白右键、右键菜单动作与键盘删除/重命名 */
export function bindFileTreeEvents(): void {
  const fileTreeEl = $("file-tree");
  const paneFilesEl = $("pane-files");
  paneFilesEl.addEventListener("scroll", closeTreeContextMenu);
  window.addEventListener("blur", closeTreeContextMenu);
  fileTreeEl.addEventListener("keydown", (e) => {
    if ((e.target as HTMLElement | null)?.closest(".tree-inline-input")) return;
    const { selectedTreePath, selectedTreeKind } = workspaceStore.getState();
    if (!selectedTreePath || !selectedTreeKind) return;
    if (e.key === "F2") {
      e.preventDefault();
      e.stopPropagation();
      startInlineTreeRename(selectedTreePath, selectedTreeKind);
    } else if (e.key === "Delete") {
      e.preventDefault();
      e.stopPropagation();
      void deleteTreeItem(selectedTreePath, selectedTreeKind);
    }
  });

  const search = $<HTMLInputElement>("ws-search-input");
  search.addEventListener("input", resetWorkspaceSearch);
  search.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) void runWorkspaceSearch();
  });
}
