// 侧栏文件树：目录加载、原地新建/重命名/删除、右键菜单与全文件夹搜索

import { t } from "../i18n";
import { ensureAppDialogsMounted } from "../components/mountAppDialogs";
import {
  bridge,
  type DirEntryItem,
  type PendingWorkspaceInfo,
  type SearchHit,
} from "../services/bridge";
import { DOC_EXT_RE } from "../utils/docExt";
import type { ConfirmDialogOptions } from "./dialogs";
import { $ } from "./dom";
import { isMobileDrawerViewport, type SidebarPane, type SidebarOptions } from "./sidebarState";
import {
  basename,
  dirname,
  isPathInside,
  isSamePath,
  normalizeLegacyDriveRoot,
  replacePathPrefix,
} from "./paths";
import { readWithTimeout } from "./session";
import { flushReactUpdate } from "./reactMount";
import {
  closeWorkspaceRestoreModal,
  dialogStore,
  openWorkspaceRestoreModal,
  resetTreeContextMenuState,
  setTreeContextMenuState,
} from "../store/dialogStore";
import {
  bumpTreeDepsVersion,
  clearDirCache,
  deleteDirCacheEntry,
  invalidateDirCacheBySamePath,
  pruneExpandedDirsInside,
  remapExpandedDirsPrefix,
  setDirCacheEntry,
  setDirExpanded,
  setPendingWorkspaceInfo,
  setTreeActiveFilePath,
  setTreeContextTargetPath,
  setTreeFailedDirs,
  setTreeInlineEdit,
  setTreeSelectionState,
  setWorkspaceFilesFlat,
  setWorkspaceRoot,
  setWorkspaceSearchState,
  resetWorkspaceSearchState,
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
  createBrowserWorkspace?: () => Promise<void> | void;
  openCloudWorkspace?: () => void;
  toggleSidebar: (force?: boolean, persist?: boolean) => void;
  switchSidebarPane: (pane: SidebarPane, opts?: SidebarOptions) => void;
  showToast: (msg: string) => void;
  showConfirmDialog: (opts: ConfirmDialogOptions) => Promise<"primary" | "secondary" | "cancel">;
  retainWatch: (path: string | null) => void;
  releaseWatch: (path: string | null) => Promise<void>;
  /** 搜索命中后交给页内查找定位 */
  revealSearchHit: (term: string, line: number) => void;
  /** 主控侧全局阻塞判定（组字、弹窗、切页保存等），为真时静默刷新暂缓 */
  isInteractionBlocked?: () => boolean;
  /** 目录树本地交互结束回调，用于唤醒挂起的外部同步与刷新 */
  onInteractionEnd?: () => void;
}

let deps: FileTreeDeps | null = null;

function d(): FileTreeDeps {
  if (!deps) throw new Error("文件树尚未初始化");
  return deps;
}

export function initFileTree(next: FileTreeDeps): void {
  deps = next;
  bumpTreeDepsVersion();
}

export function getFileTreeEmptyCapabilities(): {
  canCreateBrowser: boolean;
  canOpenCloud: boolean;
} {
  return {
    canCreateBrowser: Boolean(deps?.createBrowserWorkspace),
    canOpenCloud: Boolean(deps?.openCloudWorkspace),
  };
}

export function triggerFileTreeEmptyAction(
  action: "create-browser" | "pick-folder" | "open-cloud" | "new-file",
): void {
  if (action === "create-browser") {
    void d().createBrowserWorkspace?.();
  } else if (action === "pick-folder") {
    void d().pickFolder();
  } else if (action === "open-cloud") {
    d().openCloudWorkspace?.();
  } else if (action === "new-file") {
    const root = workspaceStore.getState().workspaceDir;
    if (root) void startInlineTreeCreate("file", root);
  }
}

interface ActiveInlineEditContext {
  seq: number;
  mode: "create" | "rename";
  kind: "file" | "dir";
  targetPath: string;
  oldName?: string;
  workspaceDir: string;
  workspaceVersion: number;
  settled: boolean;
}

let pendingResumeHandler: (() => Promise<void>) | null = null;
let treeRequest = 0;
let searchRequest = 0;
/** 新建输入框请求编号：同一工作区里重复点击新建时，旧请求自动作废，避免两个输入框互相打架 */
let inlineCreateRequest = 0;
let inlineEditSeq = 0;
let activeInlineEdit: ActiveInlineEditContext | null = null;

// ---------- 静默局部刷新：无变化零重绘、保留滚动与选中、交互期间暂缓 ----------
const SILENT_REFRESH_DEBOUNCE_MS = 120;
const MAX_SILENT_DIRS = 32;
const IGNORED_TREE_DIRS = new Set([".git", "node_modules", "target", "dist", ".assets"]);
const lastShown = new Map<string, string>();
let silentRefreshTimer = 0;
let silentRefreshRunning = false;
let silentRefreshQueued = false;
const pendingSilentDirs = new Set<string>();
let silentAllVisible = false;
let deferredSilentRefresh = false;
let activeFileOps = 0;

function dirSnapshotSignature(res: { dirs: DirEntryItem[]; files: DirEntryItem[] }): string {
  const dList = res.dirs.map((x) => `${x.name}\0${x.path}`).join("\n");
  const fList = res.files.map((x) => `${x.name}\0${x.path}`).join("\n");
  return `D:${dList}|F:${fList}`;
}

function isIgnoredTreeDir(path: string): boolean {
  const name = basename(path);
  return IGNORED_TREE_DIRS.has(name);
}

/** 目录树自身是否正在进行不可打断的本地交互（行内新建、重命名、删除、右键菜单） */
export function isTreeLocalBusy(): boolean {
  return (
    Boolean(workspaceStore.getState().treeInlineEdit) ||
    Boolean(activeInlineEdit && !activeInlineEdit.settled) ||
    activeFileOps > 0 ||
    dialogStore.getState().treeMenu.open
  );
}

function collectVisibleDirs(root: string): string[] {
  const dirs: string[] = [root];
  const expanded = Array.from(workspaceStore.getState().expandedDirs).sort(
    (a, b) => a.length - b.length,
  );
  for (const p of expanded) {
    if (dirs.length >= MAX_SILENT_DIRS) break;
    if (isSamePath(p, root) || !isPathInside(p, root) || isIgnoredTreeDir(p)) continue;
    dirs.push(p);
  }
  return dirs;
}

function clearSilentRefreshTimers(): void {
  if (silentRefreshTimer) {
    window.clearTimeout(silentRefreshTimer);
    silentRefreshTimer = 0;
  }
}

export function disposeFileTree(): void {
  clearSilentRefreshTimers();
  pendingSilentDirs.clear();
  silentAllVisible = false;
  deferredSilentRefresh = false;
  silentRefreshQueued = false;
  lastShown.clear();
}

export function notifyTreeInteractionEnd(): void {
  if (isTreeLocalBusy()) return;
  flushDeferredTreeRefresh();
  deps?.onInteractionEnd?.();
}

export function flushDeferredTreeRefresh(): void {
  if (!deferredSilentRefresh && !pendingSilentDirs.size && !silentAllVisible) return;
  if (isTreeLocalBusy() || deps?.isInteractionBlocked?.()) return;
  deferredSilentRefresh = false;
  scheduleSilentRefreshTimer();
}

function scheduleSilentRefreshTimer(): void {
  if (silentRefreshTimer) return;
  silentRefreshTimer = window.setTimeout(() => {
    silentRefreshTimer = 0;
    void runSilentTreeRefresh();
  }, SILENT_REFRESH_DEBOUNCE_MS);
}

/** 排队静默刷新目录树：无变化不重绘，有变化保留滚动条与选中项，交互中暂缓 */
export function requestSilentTreeRefresh(dirs?: string[]): void {
  const { workspaceDir: root } = workspaceStore.getState();
  if (!root) return;
  if (!dirs || !dirs.length) {
    silentAllVisible = true;
  } else {
    for (const dir of dirs) {
      if (!dir) continue;
      if (isSamePath(dir, root) || (isPathInside(dir, root) && !isIgnoredTreeDir(dir))) {
        pendingSilentDirs.add(dir);
      }
    }
    if (!pendingSilentDirs.size && !silentAllVisible) return;
  }
  if (isTreeLocalBusy() || deps?.isInteractionBlocked?.()) {
    deferredSilentRefresh = true;
    return;
  }
  scheduleSilentRefreshTimer();
}

async function runSilentTreeRefresh(): Promise<void> {
  const { workspaceDir: root, workspaceVersion: version } = workspaceStore.getState();
  if (!root) {
    pendingSilentDirs.clear();
    silentAllVisible = false;
    deferredSilentRefresh = false;
    return;
  }
  if (isTreeLocalBusy() || deps?.isInteractionBlocked?.()) {
    deferredSilentRefresh = true;
    return;
  }
  if (silentRefreshRunning) {
    silentRefreshQueued = true;
    return;
  }
  const checkAll = silentAllVisible;
  const targets = checkAll ? collectVisibleDirs(root) : Array.from(pendingSilentDirs);
  silentAllVisible = false;
  pendingSilentDirs.clear();
  if (!targets.length) return;

  const visibleSet = new Set(collectVisibleDirs(root));
  const checkDirs = targets.filter((dir) => visibleSet.has(dir)).slice(0, MAX_SILENT_DIRS);
  if (!checkDirs.length) return;

  silentRefreshRunning = true;
  try {
    let changed = false;
    for (const dir of checkDirs) {
      const res = await bridge.listDir(dir).catch(() => undefined);
      if (
        version !== workspaceStore.getState().workspaceVersion ||
        root !== workspaceStore.getState().workspaceDir
      ) {
        return;
      }
      if (!res) continue;
      const sig = dirSnapshotSignature(res);
      if (lastShown.get(dir) !== sig) {
        changed = true;
        setDirCacheEntry(dir, res);
        lastShown.set(dir, sig);
      }
    }
    if (!changed) return;
    if (isTreeLocalBusy() || deps?.isInteractionBlocked?.()) {
      deferredSilentRefresh = true;
      for (const dir of checkDirs) pendingSilentDirs.add(dir);
      return;
    }
    const pane = document.getElementById("pane-files");
    const prevScroll = pane ? pane.scrollTop : 0;
    await refreshFileTree();
    if (
      pane &&
      version === workspaceStore.getState().workspaceVersion &&
      root === workspaceStore.getState().workspaceDir
    ) {
      pane.scrollTop = prevScroll;
    }
  } finally {
    silentRefreshRunning = false;
    if (silentRefreshQueued) {
      silentRefreshQueued = false;
      if (silentAllVisible || pendingSilentDirs.size) scheduleSilentRefreshTimer();
    }
  }
}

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
  inlineEditSeq++;
  activeInlineEdit = null;
  closeTreeContextMenu();
  disposeFileTree();
  const ws = bridge.getActiveWorkspace();
  flushReactUpdate(() => {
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
  });
  pendingResumeHandler = null;
  closeWorkspaceRestoreModal();
  const searchInput = document.getElementById("ws-search-input") as HTMLInputElement | null;
  if (searchInput) searchInput.value = "";
  resetWorkspaceSearch();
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
  inlineEditSeq++;
  activeInlineEdit = null;
  closeTreeContextMenu();
  disposeFileTree();
  flushReactUpdate(() => {
    setWorkspaceRoot(null);
  });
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
  files: DirEntryItem[];
  failedDirs: Set<string>;
}

export async function refreshFileTree(targetPath?: string): Promise<void> {
  if (targetPath) invalidateAssetParent(targetPath);
  const request = ++treeRequest;
  const { workspaceDir: root, workspaceVersion: version } = workspaceStore.getState();
  if (!root) {
    flushReactUpdate(() => {
      setWorkspaceFilesFlat([]);
      setTreeFailedDirs(new Set<string>());
    });
    return;
  }
  const tree: TreeRefresh = {
    current: () =>
      request === treeRequest &&
      root === workspaceStore.getState().workspaceDir &&
      version === workspaceStore.getState().workspaceVersion,
    files: [],
    failedDirs: new Set<string>(),
  };
  await loadTreeEntries(tree, root);
  if (!tree.current()) return;
  flushReactUpdate(() => {
    setWorkspaceFilesFlat(tree.files);
    setTreeFailedDirs(tree.failedDirs);
    highlightCurrentInTree();
  });
  const treeMenu = dialogStore.getState().treeMenu;
  if (treeMenu.open) syncTreeContextTarget(treeMenu.itemPath);
}

async function loadTreeEntries(tree: TreeRefresh, dir: string): Promise<void> {
  let entries = workspaceStore.getState().dirCache.get(dir);
  if (!entries) {
    entries = await bridge.listDir(dir).catch(() => undefined);
    if (!tree.current()) return;
    if (entries) {
      setDirCacheEntry(dir, entries);
      lastShown.set(dir, dirSnapshotSignature(entries));
    }
  } else {
    lastShown.set(dir, dirSnapshotSignature(entries));
  }
  if (!entries) {
    tree.failedDirs.add(dir);
    return;
  }
  const expandedDirs = workspaceStore.getState().expandedDirs;
  for (const item of entries.dirs) {
    if (expandedDirs.has(item.path)) {
      await loadTreeEntries(tree, item.path);
      if (!tree.current()) return;
    }
  }
  for (const f of entries.files) {
    tree.files.push(f);
  }
}

export function handleTreeFolderToggle(dirPath: string, nextOpen?: boolean): void {
  setTreeSelection(dirPath, "dir");
  if (nextOpen === undefined) toggleDirExpanded(dirPath);
  else setDirExpanded(dirPath, nextOpen);
  void refreshFileTree();
}

export function handleTreeFileOpen(filePath: string): void {
  setTreeSelection(filePath, "file");
  void d().openFileByPath(filePath);
  if (isMobileDrawerViewport()) d().toggleSidebar(false, false);
}

export function handleTreeRowContextMenu(
  targetDir: string,
  itemPath: string,
  itemKind: "file" | "dir",
): void {
  setTreeSelection(itemPath, itemKind);
  prepareTreeContextMenu(targetDir, itemPath, itemKind);
}

export function handleTreeMoreClick(
  anchorEl: HTMLElement,
  targetDir: string,
  itemPath: string,
  itemKind: "file" | "dir",
): void {
  setTreeSelection(itemPath, itemKind);
  openTreeActionMenu(anchorEl, targetDir, itemPath, itemKind);
}

export function highlightCurrentInTree(): void {
  const curPath = deps?.getActiveTab?.()?.path ?? null;
  setTreeActiveFilePath(curPath);
}

function syncTreeContextTarget(itemPath: string | null): void {
  flushReactUpdate(() => {
    setTreeContextTargetPath(itemPath);
  });
}

export function clearTreeContextTarget(): void {
  setTreeContextTargetPath(null);
}

export function prepareTreeContextMenu(
  targetDir: string,
  itemPath: string | null,
  itemKind: "file" | "dir" | null,
): void {
  syncTreeContextTarget(itemPath);
  flushReactUpdate(() => {
    setTreeContextMenuState({ mode: "context", anchorEl: null, targetDir, itemPath, itemKind });
  });
}

export function openTreeActionMenu(
  anchorEl: HTMLElement,
  targetDir: string,
  itemPath: string,
  itemKind: "file" | "dir",
): void {
  syncTreeContextTarget(itemPath);
  flushReactUpdate(() => {
    setTreeContextMenuState({
      open: true,
      mode: "dropdown",
      anchorEl,
      targetDir,
      itemPath,
      itemKind,
    });
  });
}

export function closeTreeContextMenu(): void {
  const wasOpen = dialogStore.getState().treeMenu.open;
  clearTreeContextTarget();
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

export interface TreeContextMenuActionTarget {
  targetDir: string;
  itemPath: string | null;
  itemKind: "file" | "dir" | null;
}

export async function executeTreeContextMenuAction(
  act: "new-file" | "new-dir" | "rename" | "delete",
  target: TreeContextMenuActionTarget,
): Promise<void> {
  const targetDir = target.targetDir || workspaceStore.getState().workspaceDir || "";
  if (act === "new-file") {
    if (targetDir) await startInlineTreeCreate("file", targetDir);
  } else if (act === "new-dir") {
    if (targetDir) await startInlineTreeCreate("dir", targetDir);
  } else if (act === "rename") {
    if (target.itemPath && target.itemKind) startInlineTreeRename(target.itemPath, target.itemKind);
  } else if (act === "delete") {
    if (target.itemPath && target.itemKind) await deleteTreeItem(target.itemPath, target.itemKind);
  }
}

export async function runTreeContextMenuAction(
  act: "new-file" | "new-dir" | "rename" | "delete",
): Promise<void> {
  const { targetDir, itemPath, itemKind } = dialogStore.getState().treeMenu;
  closeTreeContextMenu();
  await executeTreeContextMenuAction(act, { targetDir, itemPath, itemKind });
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

  const seq = ++inlineEditSeq;
  const initialValue = kind === "file" ? "新笔记.md" : "新建文件夹";
  activeInlineEdit = {
    seq,
    mode: "create",
    kind,
    targetPath: targetDir,
    workspaceDir: root,
    workspaceVersion: version,
    settled: false,
  };
  flushReactUpdate(() => {
    setTreeInlineEdit({
      mode: "create",
      kind,
      targetPath: targetDir,
      initialValue,
      seq,
    });
  });
}

export function startInlineTreeRename(itemPath: string, kind: "file" | "dir"): void {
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
  const seq = ++inlineEditSeq;
  const oldName = basename(itemPath);
  activeInlineEdit = {
    seq,
    mode: "rename",
    kind,
    targetPath: itemPath,
    oldName,
    workspaceDir: root,
    workspaceVersion: version,
    settled: false,
  };
  flushReactUpdate(() => {
    setTreeInlineEdit({
      mode: "rename",
      kind,
      targetPath: itemPath,
      initialValue: oldName,
      seq,
    });
  });
}

function clearInlineEditIfMatches(seq: number): void {
  if (activeInlineEdit?.seq === seq) activeInlineEdit = null;
  if (workspaceStore.getState().treeInlineEdit?.seq === seq) {
    flushReactUpdate(() => {
      setTreeInlineEdit(null);
    });
  }
  notifyTreeInteractionEnd();
}

export function cancelInlineTreeEdit(seq: number): void {
  const ctx = activeInlineEdit;
  if (!ctx || ctx.seq !== seq || ctx.settled) return;
  ctx.settled = true;
  clearInlineEditIfMatches(seq);
}

export function blurInlineTreeEdit(rawValue: string, seq: number): void {
  const ctx = activeInlineEdit;
  if (!ctx || ctx.seq !== seq || ctx.settled) return;
  if (ctx.mode === "rename") void commitInlineTreeEdit(rawValue, seq);
  else cancelInlineTreeEdit(seq);
}

export async function commitInlineTreeEdit(rawValue: string, seq: number): Promise<void> {
  const ctx = activeInlineEdit;
  if (!ctx || ctx.seq !== seq || ctx.settled) return;

  const stillCurrent = () => {
    const ws = workspaceStore.getState();
    return ws.workspaceVersion === ctx.workspaceVersion && ws.workspaceDir === ctx.workspaceDir;
  };

  if (!stillCurrent()) {
    ctx.settled = true;
    clearInlineEditIfMatches(seq);
    return;
  }

  if (ctx.mode === "create") {
    const raw = rawValue.trim();
    const err = validateFileName(raw);
    if (err) {
      ctx.settled = true;
      clearInlineEditIfMatches(seq);
      d().showToast(err);
      return;
    }
    ctx.settled = true;
    flushReactUpdate(() => {
      setTreeInlineEdit(null);
    });
    try {
      if (ctx.kind === "file") {
        const created = await bridge.createFile(ctx.targetPath, raw);
        if (!stillCurrent()) return;
        deleteDirCacheEntry(ctx.targetPath);
        setTreeSelection(created, "file");
        await refreshFileTree();
        if (!stillCurrent()) return;
        if (DOC_EXT_RE.test(created)) {
          await d().openFileByPath(created);
        }
      } else {
        const created = await bridge.createDir(ctx.targetPath, raw);
        if (!stillCurrent()) return;
        deleteDirCacheEntry(ctx.targetPath);
        setDirExpanded(created, true);
        setTreeSelection(created, "dir");
        await refreshFileTree();
      }
    } catch (createErr) {
      if (!stillCurrent()) return;
      d().showToast(`新建失败: ${String(createErr)}`);
      await refreshFileTree();
    } finally {
      clearInlineEditIfMatches(seq);
    }
    return;
  }

  // rename 模式
  const nextName = rawValue.trim();
  if (!nextName || nextName === ctx.oldName) {
    cancelInlineTreeEdit(seq);
    return;
  }
  const err = validateFileName(nextName);
  if (err) {
    d().showToast(err);
    cancelInlineTreeEdit(seq);
    return;
  }

  ctx.settled = true;
  flushReactUpdate(() => {
    setTreeInlineEdit(null);
  });

  const itemPath = ctx.targetPath;
  const kind = ctx.kind;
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
    clearInlineEditIfMatches(seq);
    return;
  }
  if (!stillCurrent()) {
    resume();
    clearInlineEditIfMatches(seq);
    return;
  }
  // 重命名前先撤销监听，避免系统把旧路径的删除事件误报成外部改动
  await Promise.all(affected.map((tab) => d().releaseWatch(tab.path)));
  if (!stillCurrent()) {
    for (const tab of affected) d().retainWatch(tab.path);
    resume();
    clearInlineEditIfMatches(seq);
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
    lastShown.clear();
    setTreeSelection(newPath, kind);
    await refreshFileTree();
    d().showToast(`已重命名为 ${basename(newPath)}`);
  } catch (renameErr) {
    if (!watchesRestored) for (const tab of affected) d().retainWatch(tab.path);
    if (stillCurrent()) d().showToast(`重命名失败: ${String(renameErr)}`);
  } finally {
    resume();
    clearInlineEditIfMatches(seq);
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
  activeFileOps++;
  const affected = tabs.filter((tab) =>
    tab.path
      ? kind === "dir"
        ? isPathInside(tab.path, itemPath)
        : isSamePath(tab.path, itemPath)
      : false,
  );
  const resume = await d().pauseFileChanges(affected);
  if (!resume) {
    activeFileOps = Math.max(0, activeFileOps - 1);
    notifyTreeInteractionEnd();
    return;
  }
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
      lastShown.clear();
    } else {
      deleteDirCacheEntry(dirname(itemPath));
      lastShown.delete(dirname(itemPath));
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
    activeFileOps = Math.max(0, activeFileOps - 1);
    resume();
    notifyTreeInteractionEnd();
  }
}

function resetWorkspaceSearch(): void {
  searchRequest++;
  resetWorkspaceSearchState();
}

export async function openWorkspaceSearchHit(
  hit: SearchHit,
  requestId: number,
  query: string,
): Promise<void> {
  const root = workspaceStore.getState().workspaceDir;
  const searchInput = document.getElementById("ws-search-input") as HTMLInputElement | null;
  const q = searchInput ? searchInput.value.trim() : query;
  if ((await d().openFileByPath(hit.path)) && requestId === searchRequest) {
    if (root === workspaceStore.getState().workspaceDir) {
      d().revealSearchHit(q, hit.line);
      if (isMobileDrawerViewport()) d().toggleSidebar(false, false);
    }
  }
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
  if (!root) {
    setWorkspaceSearchState({
      status: "no-workspace",
      query: q,
      metaText: bridge.isFsApiSupported()
        ? "请先在「文件」页打开一个文件夹"
        : "请先在「文件」页连接一个云端仓库",
      hits: [],
      requestId: request,
    });
    return;
  }
  if (!q) {
    setWorkspaceSearchState({
      status: "idle",
      query: "",
      metaText: t("sidebar.searchIdle"),
      hits: [],
      requestId: request,
    });
    return;
  }
  setWorkspaceSearchState({
    status: "searching",
    query: q,
    metaText: "正在搜索…",
    hits: [],
    requestId: request,
  });
  const t0 = performance.now();
  try {
    const hits = await bridge.searchWorkspace(root, q, 150);
    if (!current()) return;
    const cost = Math.round((performance.now() - t0) * 10) / 10;
    const metaText = `命中 ${hits.length} 处 · ${cost} ms`;
    if (!hits.length) {
      setWorkspaceSearchState({
        status: "empty",
        query: q,
        metaText,
        hits: [],
        requestId: request,
      });
      return;
    }
    setWorkspaceSearchState({
      status: "results",
      query: q,
      metaText,
      hits,
      requestId: request,
    });
  } catch (err) {
    if (!current()) return;
    setWorkspaceSearchState({
      status: "error",
      query: q,
      metaText: `搜索出错: ${String(err)}`,
      hits: [],
      requestId: request,
    });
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
