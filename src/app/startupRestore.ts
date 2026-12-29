// 启动会话恢复、崩溃草稿恢复、单文件句柄与拖放打开

import type { AppEventBus } from "../core/eventBus";
import { bridge, type DraftRecord } from "../services/bridge";
import { decodeBytes } from "../services/webFs";
import {
  getActiveTab,
  getSettings,
  getTabs,
  removeTabById,
  setBootReady,
  settingsStore,
  tabsStore,
  type AppendTabOptions,
  type DocTab,
} from "../store";
import { showConfirmDialog } from "../ui/dialogs";
import {
  hasWorkspaceDir,
  refreshFileTree,
  restoreWorkspaceDir,
  setPendingWorkspace,
} from "../ui/fileTree";
import {
  checkedFile,
  errorCode,
  errorText,
  isLargeDocument,
  MAX_FILE_BYTES,
  utf8Bytes,
} from "../ui/largeFile";
import type { DroppedFileEntry } from "../ui/nativeFileDrop";
import { basename, isSamePath } from "../ui/paths";
import {
  chooseActiveTab,
  normalizeSession,
  readSessionFiles,
  shouldSaveAfterRestore,
  type createSessionSaver,
  type ReadResult,
} from "../ui/session";
import type { SidebarOptions, SidebarPane } from "../ui/sidebarState";
import {
  getWelcomeMdDoc,
  getWelcomePrimaryTitle,
  WELCOME_MD,
  WELCOME_MD_EN,
  WELCOME_MD_TITLE,
  WELCOME_MD_TITLE_EN,
  WELCOME_WORKSPACE_ID,
} from "../ui/welcome";
import { DOC_EXT_RE } from "../utils/docExt";
import type { DraftTab } from "./saveController";

export interface StartupRestoreDeps {
  bus: AppEventBus;
  sessionSaver: ReturnType<typeof createSessionSaver>;
  getSettingRevision: () => number;
  withDocLoadingDelay: <T>(task: () => Promise<T>) => Promise<T>;
  appendTab: (opts: AppendTabOptions) => DocTab;
  createTab: (opts: AppendTabOptions) => DocTab;
  activateTabInteractive: (id: string) => Promise<boolean>;
  openFileByPath: (filePath: string, canOpen?: () => boolean) => Promise<DocTab | null>;
  openWorkspaceFolder: (dir: string, opts: { persist: boolean }) => Promise<void>;
  refreshRecentWorkspaces: () => Promise<void>;
  prepareDocument: () => boolean;
  isComposing: () => boolean;
  cacheDelete: (tabId: string) => void;
  forgetTree: (tab: DocTab) => void;
  clearView: () => void;
  showActiveTab: (tab: DocTab, scrollTop: number) => void;
  queueDraft: (tab: DraftTab, write: (id: string) => Promise<void>, merge?: boolean) => void;
  renderTabBar: () => void;
  releaseTab: (tab: DocTab) => void;
  switchSidebarPane: (pane: SidebarPane, opts?: SidebarOptions) => void;
  toggleSidebar: (force?: boolean, persist?: boolean) => void;
  showToast: (msg: string) => void;
}

export function createStartupRestoreController(deps: StartupRestoreDeps) {
  async function restoreWorkspaceSessionFiles(
    previous: ReturnType<typeof normalizeSession> | null,
  ): Promise<ReadResult<unknown>[]> {
    const results: ReadResult<unknown>[] = [];
    if (previous && getSettings().restoreSession === true && previous.files.length) {
      const files = await deps.withDocLoadingDelay(() =>
        readSessionFiles(
          previous.files,
          async (p, small) =>
            checkedFile(
              await (small ? bridge.readTextFile(p, { smallOnly: true }) : bridge.readTextFile(p)),
              small,
            ),
          previous.activePath,
        ),
      );
      results.push(...files);
      for (const result of files) {
        if (result.status === "ok") deps.appendTab({ ...result.value, title: result.value.name });
      }
    }
    return results;
  }

  function summarizeRestoreSkips(results: ReadResult<unknown>[]): void {
    const skipped = results.filter(
      (r) => r.status === "not_found" || r.status === "timeout_or_error",
    ).length;
    const tooLarge = results.filter((r) => r.status === "too_large").length;
    const notes = [
      skipped && `有 ${skipped} 个文件或文件夹已移动或无法访问，已自动跳过`,
      tooLarge && `已跳过 ${tooLarge} 个超过 10 MB 的文件`,
      results.some((r) => r.status === "large_skipped") && "其余大文件请手动打开",
    ].filter(Boolean);
    if (notes.length) deps.showToast(notes.join("。"));
  }

  async function restoreStartup(): Promise<void> {
    const { isSessionOwner, settings } = settingsStore.getState();
    const previous =
      isSessionOwner && settings.restoreSession === true && settings.lastSession
        ? normalizeSession(settings.lastSession)
        : null;
    const results: ReadResult<unknown>[] = [];
    const savedWs = await bridge.checkSavedWorkspace().catch(() => ({ status: "none" as const }));

    if (savedWs.status === "granted") {
      results.push(await deps.withDocLoadingDelay(() => restoreWorkspaceDir(savedWs.rootPath)));
      results.push(...(await restoreWorkspaceSessionFiles(previous)));
    } else if (savedWs.status === "prompt") {
      setPendingWorkspace(
        { id: savedWs.id, name: savedWs.name, rootPath: savedWs.rootPath },
        async () => {
          const root = await bridge.resumeSavedWorkspace();
          if (!root) {
            deps.showToast("未获得文件夹读写权限，无法恢复上次工作区");
            return;
          }
          await deps.openWorkspaceFolder(root, { persist: false });
          if (previous && previous.files.length) {
            const restored = await restoreWorkspaceSessionFiles(previous);
            const target = chooseActiveTab(getTabs(), null, previous.activePath);
            if (target) await deps.activateTabInteractive(target.id);
            summarizeRestoreSkips(restored);
          }
          deps.bus.emit("session:changed");
        },
      );
    }

    const target = chooseActiveTab(getTabs(), null, previous?.activePath);
    if (target) {
      await deps.activateTabInteractive(target.id);
    } else if (savedWs.status === "granted" && savedWs.id === WELCOME_WORKSPACE_ID) {
      const preferred = getWelcomePrimaryTitle();
      let opened = await deps.openFileByPath(`${savedWs.rootPath}/${preferred}`).catch(() => null);
      if (!opened && preferred !== WELCOME_MD_TITLE) {
        opened = await deps
          .openFileByPath(`${savedWs.rootPath}/${WELCOME_MD_TITLE}`)
          .catch(() => null);
      }
      if (!opened) deps.createTab(getWelcomeMdDoc());
    } else {
      deps.createTab(getWelcomeMdDoc());
    }
    if (!hasWorkspaceDir()) void refreshFileTree();
    void deps.refreshRecentWorkspaces();
    summarizeRestoreSkips(results);

    deps.sessionSaver.resume(deps.getSettingRevision() ? null : previous);
    setBootReady(true);
    if (deps.getSettingRevision() || shouldSaveAfterRestore(results, false))
      deps.bus.emit("session:changed");
  }

  async function recoverDrafts(): Promise<void> {
    // 仅由会话主窗口询问，后端会跳过仍在运行的实例。
    if (!settingsStore.getState().isSessionOwner) return;
    const latest = new Map<string, DraftRecord>();
    const warnings: string[] = [];
    for (const draft of await bridge.draftList()) {
      if ((latest.get(draft.id)?.savedAt ?? -1) < draft.savedAt) latest.set(draft.id, draft);
    }
    for (const draft of latest.values()) {
      if (utf8Bytes(draft.content) > MAX_FILE_BYTES) {
        warnings.push(`草稿「${draft.path ?? "未命名"}」超过 10 MB，请从本地副本拆分`);
        latest.delete(draft.id);
      }
    }
    if (warnings.length) {
      await showConfirmDialog({
        title: "部分草稿需要手动恢复",
        message: warnings.join("\n"),
        primaryText: "知道了",
      });
    }
    const drafts = Array.from(latest.values())
      .filter((draft) => {
        const tabs = getTabs();
        if (
          (!isLargeDocument(draft.content) && !draft.content.trim()) ||
          tabs.some((t) => (t.draftId ?? t.id) === draft.id)
        )
          return false;
        const open = tabs.find((t) => isSamePath(t.path, draft.path));
        return !open || open.dirty || open.content !== draft.content;
      })
      .sort((a, b) => b.savedAt - a.savedAt);
    if (!drafts.length) return;
    const titles = drafts.map((draft) =>
      draft.path ? basename(draft.path) : `未命名 · ${draft.content.trim().slice(0, 24)}`,
    );
    const choice = await showConfirmDialog({
      title: `找到 ${drafts.length} 份未保存的草稿`,
      message: `${titles.join("\n")}\n\n恢复后不会改动磁盘文件。取消会保留草稿，下次启动再询问。`,
      primaryText: "恢复未保存草稿",
      secondaryText: "丢弃这些草稿",
      cancelText: "取消",
    });
    if (choice === "secondary") {
      await Promise.all(drafts.map((draft) => bridge.draftClear(draft.id)));
      return;
    }
    if (choice !== "primary" || !deps.prepareDocument()) return;
    let last: DocTab | undefined;
    for (const draft of drafts) {
      if (tabsStore.getState().isClosingWindow || deps.isComposing()) break;
      const isStandaloneDraft = bridge.isStandaloneFilePath(draft.path);
      const existing = isStandaloneDraft
        ? undefined
        : getTabs().find((t) => isSamePath(t.path, draft.path));
      const large = isLargeDocument(draft.content);
      // 同一文件有多份草稿或已开始编辑时，把额外的版本单独打开；单文件临时路径不可复用。
      const tab =
        existing && !large && !existing.largeFileMode && !existing.dirty && !existing.saveQueue
          ? existing
          : deps.appendTab({
              path: existing || isStandaloneDraft ? null : draft.path,
              title: existing
                ? `${existing.title}（草稿副本）`
                : isStandaloneDraft
                  ? `${basename(draft.path)}（草稿恢复）`
                  : basename(draft.path),
            });
      deps.cacheDelete(tab.id);
      tab.largeFileMode = large;
      tab.draftId = draft.id;
      tab.recoveredFromDraft = true;
      tab.diskFingerprint = draft.baseFingerprint ?? null;
      tab.content = draft.content;
      tab.editRevision++;
      tab.dirty = true;
      if (tab === getActiveTab()) {
        deps.forgetTree(tab);
        deps.clearView();
        deps.showActiveTab(tab, 0);
      }
      last = tab;
      // 沿用原 ID，后端会在本实例写入成功后再清理旧副本。
      deps.queueDraft(tab, (id) =>
        bridge.draftSave(id, tab.path, draft.content, tab.diskFingerprint),
      );
      await tab.draftQueue;
    }
    if (last) {
      await deps.activateTabInteractive(last.id);
      deps.renderTabBar();
    }
  }

  function isPristineWelcomeTab(tab: DocTab | null | undefined): boolean {
    if (!tab || tab.path || tab.dirty) return false;
    return (
      (tab.title === WELCOME_MD_TITLE && tab.content === WELCOME_MD) ||
      (tab.title === WELCOME_MD_TITLE_EN && tab.content === WELCOME_MD_EN)
    );
  }

  function applySingleFileSidebarLayout(): void {
    if (hasWorkspaceDir()) return;
    deps.switchSidebarPane("outline", { persist: false, autoFocus: false });
    deps.toggleSidebar(false, false);
  }

  function dropPristineWelcomeIfReplaced(welcomeTab: DocTab | null): void {
    if (!welcomeTab || !isPristineWelcomeTab(welcomeTab) || !getTabs().includes(welcomeTab)) return;
    if (getTabs().length <= 1 || getActiveTab() === welcomeTab) return;
    if (!removeTabById(welcomeTab.id)) return;
    deps.releaseTab(welcomeTab);
    deps.renderTabBar();
  }

  async function openStandaloneFileHandles(handles: FileSystemFileHandle[]): Promise<boolean> {
    if (!handles.length) return false;
    const welcomeTab =
      getTabs().length === 1 && isPristineWelcomeTab(getTabs()[0]) ? getTabs()[0] : null;
    const supported = handles.filter((h) => DOC_EXT_RE.test(h.name));
    const unsupportedCount = handles.length - supported.length;
    const batch = supported.slice(0, 20);
    let openedCount = 0;
    let openedStandalone = false;
    let largeCount = 0;
    const errors: string[] = [];

    for (const handle of batch) {
      try {
        const { path, standalone } = await bridge.registerStandaloneFileHandle(handle);
        const tab = await deps.openFileByPath(path, () => !tabsStore.getState().isClosingWindow);
        if (tab) {
          openedCount++;
          if (standalone) openedStandalone = true;
        }
      } catch (err) {
        if (errorCode(err) === "TOO_LARGE") largeCount++;
        else errors.push(errorText(err));
      }
    }

    if (openedCount > 0) {
      dropPristineWelcomeIfReplaced(welcomeTab);
      if (openedStandalone) applySingleFileSidebarLayout();
    }

    const notes: string[] = [];
    if (unsupportedCount) notes.push(`已跳过 ${unsupportedCount} 个不支持的文件`);
    if (largeCount) notes.push(`已跳过 ${largeCount} 个超过 10 MB 的文件`);
    if (supported.length > 20) notes.push("单次最多打开 20 个文档，其余已跳过");
    if (!openedCount && errors.length) notes.push(`打开失败：${errors[0]}`);
    else if (!openedCount && !largeCount && unsupportedCount) {
      notes.splice(0, notes.length, "仅支持打开 Markdown / 文本文件");
    }
    if (notes.length) deps.showToast(notes.join("；"));
    return openedCount > 0;
  }

  async function openDroppedStandaloneFiles(entries: DroppedFileEntry[]): Promise<void> {
    if (!entries.length) return;
    const welcomeTab =
      getTabs().length === 1 && isPristineWelcomeTab(getTabs()[0]) ? getTabs()[0] : null;
    const handleEntries = bridge.isFsApiSupported() ? entries.filter((e) => e.handle) : [];
    const fileOnlyEntries = bridge.isFsApiSupported() ? entries.filter((e) => !e.handle) : entries;

    let openedCount = 0;
    let openedStandalone = false;
    let largeCount = 0;
    let importedReadOnly = 0;

    for (const entry of handleEntries) {
      try {
        const { path, standalone } = await bridge.registerStandaloneFileHandle(entry.handle!);
        const tab = await deps.openFileByPath(path, () => !tabsStore.getState().isClosingWindow);
        if (tab) {
          openedCount++;
          if (standalone) openedStandalone = true;
        }
      } catch (err) {
        if (errorCode(err) === "TOO_LARGE") largeCount++;
        else deps.showToast(`打开失败：${errorText(err)}`);
      }
    }

    for (const entry of fileOnlyEntries) {
      if (entry.file.size > MAX_FILE_BYTES) {
        largeCount++;
        continue;
      }
      try {
        const bytes = new Uint8Array(await entry.file.arrayBuffer());
        const { text } = decodeBytes(bytes);
        const eol: "LF" | "CRLF" = text.includes("\r\n") ? "CRLF" : "LF";
        const content = text.replace(/\r\n/g, "\n");
        deps.createTab({ title: entry.file.name, content, eol });
        openedCount++;
        openedStandalone = true;
        importedReadOnly++;
      } catch (err) {
        deps.showToast(`读取失败：${errorText(err)}`);
      }
    }

    if (openedCount > 0) {
      dropPristineWelcomeIfReplaced(welcomeTab);
      if (openedStandalone) applySingleFileSidebarLayout();
    }

    const notes: string[] = [];
    if (importedReadOnly) notes.push("已只读导入打开，修改后可通过发布/导出保存");
    if (largeCount) notes.push(`已跳过 ${largeCount} 个超过 10 MB 的文件`);
    if (notes.length) deps.showToast(notes.join("；"));
  }

  return {
    restoreWorkspaceSessionFiles,
    summarizeRestoreSkips,
    restoreStartup,
    recoverDrafts,
    applySingleFileSidebarLayout,
    openStandaloneFileHandles,
    openDroppedStandaloneFiles,
  };
}
