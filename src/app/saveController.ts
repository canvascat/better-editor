// 自动保存、手动/另存为保存队列、冲突/编码确认、时光机留档、退出前收尾与草稿队列

import type { Node as PMNode } from "@tiptap/pm/model";
import type { AppEventBus } from "../core/eventBus";
import { canStartWindowExit, evaluateAutoSave } from "../core/sessionGuard";
import type { createBlueEditor } from "../editor/createEditor";
import {
  bridge,
  isCloudWorkspaceKind,
  wasSettingsLoadFailed,
  type ReadFileResp,
  type SaveMode,
} from "../services/bridge";
import {
  decrementFileChanges,
  getActiveTab,
  getActiveTabId,
  getSettings,
  getTabs,
  incrementFileChanges,
  isConfirmOrInputDialogOpen,
  setClosingWindow,
  settingsStore,
  tabsStore,
  type DocTab,
} from "../store";
import { showConfirmDialog, showInputDialog } from "../ui/dialogs";
import { $ } from "../ui/dom";
import {
  invalidateExternalReload,
  isExternalProbePending,
  noteSaveConflictPending,
  notifySaveSettled as notifyExternalSaveSettled,
  refreshExternalBanner,
  releaseWatch,
  requestVerifyAfterSave,
  resetExternalSyncState,
  retainWatch,
  showExternalConflictDiff,
} from "../ui/externalSync";
import { getWorkspaceDir, hasWorkspaceDir, requestSilentTreeRefresh } from "../ui/fileTree";
import { invalidateHistoryDialog } from "../ui/historyDialog";
import {
  checkedFile,
  errorCode,
  errorText,
  isLargeDocument,
  LARGE_FILE_BYTES,
  outputBytes,
} from "../ui/largeFile";
import { basename, dirname, isSamePath } from "../ui/paths";
import { isMissingFileError } from "../ui/session";
import type { DocTab as BaseTab } from "../ui/types";

export type SaveTrigger = SaveMode | "save-as";
export type DraftTab = Pick<DocTab, "id" | "title" | "draftId" | "draftQueue" | "pendingDraft">;

export interface SaveControllerDeps {
  bus: AppEventBus;
  blueEd: ReturnType<typeof createBlueEditor>;
  primarySource: HTMLTextAreaElement;
  usesSource: (tab?: DocTab) => boolean;
  isRawComposing: () => boolean;
  isComposing: () => boolean;
  hasDecodingErrors: (tab: DocTab) => boolean;
  hasPendingHtml: (tab: DocTab) => boolean;
  commitHtml: () => boolean;
  prepareDocument: () => boolean;
  draftMarkdown: () => string;
  syncActiveTabContent: () => void;
  renderTabBar: () => void;
  enterLarge: (tab: DocTab, text: string, src?: HTMLTextAreaElement, sizeHint?: number) => void;
  flushSplit: () => boolean;
  syncSplitPane: (markdown?: string) => void;
  refreshWordsAndOutline: () => void;
  cacheDelete: (tabId: string) => void;
  getLoadEpoch: () => number;
  getOriginal: () => { doc: PMNode; markdown: string } | undefined;
  setOriginal: (next: { doc: PMNode; markdown: string } | undefined) => void;
  getRestoredSources: () => WeakMap<PMNode, { doc: PMNode; markdown: string }>;
  activateTab: (id: string, opts?: { forExit?: boolean }) => void;
  watchClose: (tab: DocTab) => { changed: () => boolean; commit: () => boolean };
  saveBeforeClose: (tab: DocTab) => Promise<void>;
  confirmClose: (
    tab: DocTab,
    guard?: { changed: () => boolean; commit: () => boolean },
  ) => Promise<"saved" | "discard" | "cancel">;
  pickAndOpenFolder: () => Promise<void>;
  handleDocModeChanged: (tab: DocTab, oldPath: string | null, newPath: string) => void;
  flushEditorFontSizeSave: () => void;
  flushEditorLineHeightSave: () => void;
  flushSessionSave: () => Promise<void>;
  showToast: (msg: string) => void;
}

export function createSaveController(deps: SaveControllerDeps) {
  const { blueEd, primarySource } = deps;
  const draftWrites = new Set<Promise<void>>();
  // 草稿防抖按标签独立计时，快速切标签不会互相顶掉未落盘的草稿
  const draftTimers = new Map<string, { idle: number; deadline: number }>();

  function stopAuto(tab: DocTab) {
    window.clearTimeout(tab.autoTimer);
    tab.autoTimer = undefined;
  }

  function isTabReadOnly(tab: DocTab): boolean {
    return !bridge.isStandaloneFilePath(tab.path) && bridge.isWorkspaceReadOnly();
  }

  function isTabCloud(tab: DocTab): boolean {
    return (
      !bridge.isStandaloneFilePath(tab.path) &&
      isCloudWorkspaceKind(bridge.getActiveWorkspaceKind())
    );
  }

  function canAutoSave(tab: DocTab) {
    const isCloud = isTabCloud(tab);
    return evaluateAutoSave({
      readOnly: isTabReadOnly(tab),
      autoSaveEnabled: isCloud
        ? getSettings().cloudAutoSave === true
        : getSettings().autoSave !== false,
      largeFileMode: tab.largeFileMode,
      dirty: tab.dirty,
      hasPath: !!tab.path,
      fileBusy: !!tab.fileBusy,
      autoFailed: !!tab.autoFailed,
      recoveredFromDraft: !!tab.recoveredFromDraft,
      externalBlocked: !!tab.externalBlocked,
      externalChange: !!tab.externalChange,
      externalProbePending: isExternalProbePending(tab),
      missingOnDisk: !!tab.missingOnDisk,
      encoding: tab.encoding ?? "",
      hasDecodingErrors: deps.hasDecodingErrors(tab),
      hasFingerprint: !!tab.diskFingerprint,
      settingsLoadFailed: wasSettingsLoadFailed(),
      isActiveAndComposing:
        tab === getActiveTab() && (deps.isRawComposing() || blueEd.editor.view.composing),
      hasDuplicateOpenPath: getTabs().some(
        (other) => other !== tab && isSamePath(tab.path, other.path),
      ),
    }).allowed;
  }

  function getAutoSaveDelayMs(tab?: DocTab): number {
    const isStandalone = tab ? bridge.isStandaloneFilePath(tab.path) : false;
    const kind = bridge.getActiveWorkspaceKind();
    if (!isStandalone && isCloudWorkspaceKind(kind)) {
      const sec = getSettings().cloudAutoSaveIntervalSec ?? 60;
      return Math.min(600, Math.max(15, sec)) * 1000;
    }
    if (!isStandalone && kind === "browser") {
      return 400;
    }
    return 2000;
  }

  function triggerAuto(tab: DocTab) {
    const { isClosingWindow, closingTab } = tabsStore.getState();
    if (isClosingWindow || closingTab === tab || !canAutoSave(tab)) return;
    stopAuto(tab);
    void enqueueSave(tab, "auto");
  }

  function scheduleAuto(tab: DocTab) {
    stopAuto(tab);
    const { isClosingWindow, closingTab } = tabsStore.getState();
    if (!isClosingWindow && closingTab !== tab && canAutoSave(tab)) {
      tab.autoTimer = window.setTimeout(() => triggerAuto(tab), getAutoSaveDelayMs(tab));
    }
  }

  function recordEdit(tab: DocTab, fromSource: boolean) {
    deps.cacheDelete(tab.id);
    tab.editRevision++;
    tab.autoFailed = false;
    if (!fromSource) {
      const doc = blueEd.editor.state.doc;
      const saved = doc.firstChild && deps.getRestoredSources().get(doc.firstChild);
      deps.setOriginal(saved?.doc.eq(doc) ? { doc, markdown: saved.markdown } : undefined);
    }
    reconcileEdit(tab, fromSource);
    deps.bus.emit("doc:edited", { tab, fromSource });
    deps.renderTabBar();
  }

  // 不同的 Markdown 可能渲染成同一棵树。先找回本次载入的源码，再判断它是否已保存。
  function reconcileEdit(tab: DocTab, fromSource: boolean) {
    const doc = blueEd.editor.state.doc;
    let original = deps.getOriginal();
    if (
      !fromSource &&
      !original &&
      tab.editorLoadedSource !== undefined &&
      tab.editorLoadedDoc?.eq(doc)
    ) {
      original = { doc, markdown: tab.editorLoadedSource };
      deps.setOriginal(original);
    }
    if (!fromSource && !deps.usesSource(tab) && original?.doc === doc) {
      tab.content = original.markdown;
    }
    const equal =
      fromSource || original?.doc === doc
        ? tab.content === tab.savedContent
        : !!tab.savedDoc?.eq(doc);
    tab.dirty = !!tab.recoveredFromDraft || deps.hasPendingHtml(tab) || !equal;
    if (!tab.dirty) {
      tab.content = tab.savedContent;
      if (!deps.usesSource(tab) && !deps.isComposing()) {
        deps.setOriginal({ doc, markdown: tab.savedContent });
      }
      if (!tab.writing) clearTabDraft(tab);
    } else scheduleDraftSave(tab);
    scheduleAuto(tab);
  }

  async function finishSnapshot(tab: DocTab) {
    const pending = tab.pendingFinalSnapshot;
    if (!pending) return;
    await bridge.historySnap(pending.path, pending.content, "doc");
    if (tab.pendingFinalSnapshot === pending) tab.pendingFinalSnapshot = null;
  }

  async function pauseFileChanges(affected: BaseTab[]) {
    const { tabs, isClosingWindow, closingTab, fileChanges } = tabsStore.getState();
    const targets = tabs.filter((tab) => affected.includes(tab));
    if (isClosingWindow || closingTab || fileChanges || deps.isComposing() || !deps.flushSplit())
      return null;
    incrementFileChanges();
    const paths = targets.map((tab) => tab.path);
    for (const tab of targets) {
      deps.cacheDelete(tab.id);
      tab.fileBusy = true;
      stopAuto(tab);
      invalidateExternalReload(tab);
    }
    const resume = () => {
      decrementFileChanges();
      targets.forEach((tab, i) => {
        tab.fileBusy = false;
        if (!getTabs().includes(tab)) return;
        if (paths[i] !== tab.path) {
          if (!tab.path) {
            tab.diskFingerprint = null;
            tab.missingOnDisk = false;
            tab.recoveredFromDraft = true;
          }
          if (tab.dirty) scheduleDraftSave(tab);
          if (tab === getActiveTab()) {
            blueEd.refreshImages();
            deps.syncSplitPane();
          }
        }
        scheduleAuto(tab);
      });
    };
    try {
      await Promise.all(targets.flatMap((tab) => (tab.saveQueue ? [tab.saveQueue] : [])));
      if (targets.some((tab, i) => tab.path !== paths[i])) throw new Error();
      await Promise.all(targets.map(finishSnapshot));
      return resume;
    } catch {
      resume();
      deps.showToast("文件有变化或版本未保存，请稍后重试");
      return null;
    }
  }

  async function prepareExit(install?: () => Promise<void>): Promise<void> {
    const { isClosingWindow, closingTab, fileChanges } = tabsStore.getState();
    if (
      !canStartWindowExit({
        bootReady: settingsStore.getState().bootReady,
        isClosingWindow,
        hasClosingTab: Boolean(closingTab),
        fileChanges,
        isComposing: deps.isRawComposing() || blueEd.editor.view.composing,
        hasOpenModal: isConfirmOrInputDialogOpen(),
      })
    ) {
      deps.showToast("请先完成当前操作");
      return;
    }
    if (!deps.flushSplit()) return;
    setClosingWindow(true);
    $("shell").inert = true;
    getTabs().forEach(stopAuto);
    let destroyed = false;
    let installing = false;
    const discarded: DocTab[] = [];
    const changedAfterDiscard: Array<() => boolean> = [];
    let cleared = false;
    try {
      if (!(await blueEd.waitForImages())) return deps.showToast("图片未插入，已取消关闭");
      deps.syncActiveTabContent();
      await Promise.all(getTabs().flatMap((tab) => (tab.saveQueue ? [tab.saveQueue] : [])));
      for (const tab of getTabs()) await deps.saveBeforeClose(tab);
      for (const tab of getTabs()) {
        const choice = await deps.confirmClose(tab);
        if (choice === "cancel") return;
        if (choice === "discard") {
          discarded.push(tab);
          changedAfterDiscard.push(deps.watchClose(tab).changed);
        }
      }
      if (
        deps.isComposing() ||
        changedAfterDiscard.some((changed) => changed()) ||
        getTabs().some(
          (tab) =>
            (tab.dirty || tab.missingOnDisk || deps.hasPendingHtml(tab)) &&
            !discarded.includes(tab),
        )
      ) {
        return deps.showToast("有文档刚刚发生变化，请检查后重试");
      }
      cleared = true;
      for (const tab of discarded) {
        if (tab === getActiveTab()) blueEd.cancelPendingRawHtmlEdits();
        clearTabDraft(tab);
      }
      await Promise.all(draftWrites);
      deps.flushEditorFontSizeSave();
      deps.flushEditorLineHeightSave();
      await deps.flushSessionSave();
      await bridge.flushSettings();
      if (install) {
        installing = true;
        await install();
        destroyed = true;
      }
    } catch (err) {
      if (installing) throw err;
      deps.showToast("未能完成保存或关闭窗口，文档已保留，请重试");
    } finally {
      if (!destroyed) {
        $("shell").inert = false;
        setClosingWindow(false);
        if (cleared) for (const tab of discarded) if (tab.dirty) saveDraftNow(tab);
        getTabs().forEach(scheduleAuto);
      }
    }
  }

  function saveActiveTab(saveAs = false): Promise<boolean> {
    const tab = getActiveTab();
    const { isClosingWindow, closingTab } = tabsStore.getState();
    return tab && !isClosingWindow && !closingTab && deps.prepareDocument()
      ? enqueueSave(tab, saveAs ? "save-as" : "manual")
      : Promise.resolve(false);
  }

  async function enqueueSave(tab: DocTab, trigger: SaveTrigger): Promise<boolean> {
    const auto = trigger === "auto" || trigger === "auto-close";
    if (auto && tab.largeFileMode) return false;
    const save = async () => {
      const { tabs, isClosingWindow, closingTab } = tabsStore.getState();
      if (
        !tabs.includes(tab) ||
        tab.fileBusy ||
        (getActiveTab() === tab && (deps.isRawComposing() || blueEd.editor.view.composing))
      )
        return false;
      if (
        auto &&
        (!canAutoSave(tab) || (trigger === "auto" && (isClosingWindow || closingTab === tab)))
      )
        return false;
      const revision = tab.editRevision;
      if (!auto) tab.autoFailed = false;
      try {
        return await saveTab(tab, trigger);
      } catch (err) {
        const code = errorCode(err);
        if (code === "LARGE_FILE" && auto && !tab.largeFileMode) {
          if (tab !== getActiveTab() || !deps.isComposing())
            deps.enterLarge(
              tab,
              tab === getActiveTab() ? deps.draftMarkdown() : tab.content,
              deps.usesSource(tab) ? primarySource : undefined,
            );
        }
        if (auto && revision === tab.editRevision) tab.autoFailed = true;
        if (tab.dirty && code === "OUTPUT_TOO_LARGE") saveDraftNow(tab);
        else if (tab.dirty) scheduleDraftSave(tab);
        deps.showToast(`${auto ? "自动保存" : "保存"}失败：${errorText(err)}`);
        return false;
      } finally {
        tab.writing = false;
      }
    };
    const pending = tab.saveQueue ? tab.saveQueue.then(save) : save();
    tab.saveQueue = pending;
    try {
      return await pending;
    } finally {
      if (tab.saveQueue === pending) {
        tab.saveQueue = undefined;
        notifyExternalSaveSettled(tab);
      }
    }
  }

  async function readSaveTarget(path: string, tab?: DocTab): Promise<ReadFileResp | null> {
    try {
      return checkedFile(await bridge.readTextFile(path));
    } catch (err) {
      if (tab && errorCode(err) === "TOO_LARGE") flagSaveConflict(tab, false);
      if (isMissingFileError(err)) return null;
      throw err;
    }
  }

  function flagSaveConflict(tab: DocTab, missing: boolean) {
    tab.externalBlocked = true;
    tab.missingOnDisk = missing;
    tab.externalChange = missing ? "removed" : "modified";
    refreshExternalBanner();
    deps.renderTabBar();
    requestVerifyAfterSave(tab);
  }

  async function pickWorkspaceSavePath(
    suggestedName: string,
    currentPath: string | null,
  ): Promise<string | null> {
    if (!hasWorkspaceDir()) {
      if (!bridge.isFsApiSupported()) {
        deps.showToast(
          "当前浏览器不支持直接保存本地文件，请通过「发布 / 导出」导出文档，或先连接云端仓库（编辑本地文件请使用桌面端 Chrome / Edge）",
        );
        return null;
      }
      await deps.pickAndOpenFolder();
      if (!hasWorkspaceDir()) return null;
    }
    const root = getWorkspaceDir()!;
    const baseName =
      (suggestedName || "untitled.md").replace(/\\/g, "/").split("/").pop() || "untitled.md";
    const defaultRel =
      currentPath && currentPath.startsWith(root + "/")
        ? currentPath.slice(root.length + 1)
        : baseName;
    const input = await showInputDialog({
      title: "保存到当前工作区",
      label: "文件名（支持子目录相对路径，如 notes/hello.md）",
      value: defaultRel,
      placeholder: "untitled.md",
      validate: (val) => {
        const cleaned = val.trim().replace(/\\/g, "/").replace(/^\/+/, "");
        if (!cleaned) return "文件名不能为空";
        // 拦截文件名中的控制字符
        // oxlint-disable-next-line no-control-regex
        if (/[<>:"|?*\x00-\x1f]/.test(cleaned)) return "文件名不能包含特殊字符";
        const parts = cleaned.split("/");
        if (parts.some((p) => !p || p === "." || p === "..")) return "请输入合法的工作区相对路径";
        return null;
      },
    });
    if (!input) return null;
    const cleaned = input.trim().replace(/\\/g, "/").replace(/^\/+/, "");
    const parts = cleaned.split("/");
    const leaf = parts[parts.length - 1];
    if (!leaf.includes(".")) parts[parts.length - 1] = `${leaf}.md`;
    return `${root}/${parts.join("/")}`;
  }

  async function saveTab(tab: DocTab, trigger: SaveTrigger): Promise<boolean> {
    if (isTabReadOnly(tab)) {
      deps.showToast("当前工作区为只读模式，无法保存到云端（可通过「发布 / 导出」导出副本）");
      return false;
    }
    const initialActive = getActiveTab() === tab;
    const mode = trigger === "save-as" ? "manual" : trigger;
    const oldPath = tab.path;
    const sequence = tab.externalEventSeq;
    const pick = () => pickWorkspaceSavePath(tab.title || "untitled.md", oldPath);
    let targetPath = trigger === "save-as" || !oldPath ? await pick() : oldPath;
    if (!targetPath) return false;
    let largeTarget = tab.largeFileMode;
    let expected = tab.diskFingerprint;
    let allowCreate = false;
    let encoding = tab.encoding;
    let hadErrors = tab.decoding?.hadErrors;
    let eol = tab.eol;
    if (
      mode === "manual" &&
      isSamePath(targetPath, oldPath) &&
      (tab.recoveredFromDraft ||
        tab.externalBlocked ||
        tab.externalChange ||
        tab.missingOnDisk ||
        !expected)
    ) {
      const disk = await readSaveTarget(targetPath, tab);
      largeTarget = !!disk && isLargeDocument(disk.content, disk.diskBytes);
      if (
        !disk ||
        !expected ||
        expected !== disk.fingerprint ||
        tab.externalBlocked ||
        tab.externalChange
      ) {
        const choice = await showConfirmDialog({
          title: disk ? "确认覆盖磁盘上的文档？" : "原文件已移除",
          message: disk
            ? `「${tab.title}」的磁盘版本可能已变化，覆盖会替换磁盘上的内容。`
            : `要在原位置重新创建「${tab.title}」吗？`,
          primaryText: disk ? "覆盖保存" : "重新创建",
          secondaryText: "另存为",
          danger: !!disk,
          onCompare: disk
            ? () => {
                deps.activateTab(tab.id, { forExit: true });
                void showExternalConflictDiff();
              }
            : undefined,
        });
        if (choice === "cancel") return false;
        // 用户考虑是否重建时，原文件可能已被其他程序恢复。
        if (!disk && choice === "primary" && (await readSaveTarget(targetPath, tab))) {
          flagSaveConflict(tab, false);
          throw new Error("[CONFLICT] 原文件已重新出现，请核对后再保存");
        }
        if (choice === "secondary") {
          targetPath = await pick();
          if (!targetPath || isSamePath(targetPath, oldPath)) return false;
        }
      }
      expected = disk?.fingerprint ?? null;
      allowCreate = !disk;
      encoding = disk?.encoding ?? "utf8";
      hadErrors = disk?.hadErrors;
      eol = disk?.eol ?? eol;
    } else if (
      mode === "manual" &&
      isSamePath(targetPath, oldPath) &&
      tab.decoding?.fingerprint !== expected
    ) {
      // 外部刷新可能只改变编码。旧的解码结果不能用于新版本。
      hadErrors = encoding !== "utf8" && (await readSaveTarget(targetPath, tab))?.hadErrors;
    }
    if (!isSamePath(targetPath, oldPath)) {
      const target = await readSaveTarget(targetPath);
      largeTarget = !!target && isLargeDocument(target.content, target.diskBytes);
      if (
        largeTarget &&
        (await showConfirmDialog({
          title: "覆盖已有大文件？",
          message: "这次覆盖不会保留历史备份，请确认已保存原稿。",
          primaryText: "覆盖保存",
          danger: true,
        })) !== "primary"
      )
        return false;
      expected = target?.fingerprint ?? null;
      allowCreate = !target;
      encoding = target?.encoding ?? "utf8";
      hadErrors = target?.hadErrors;
    }
    if (
      mode === "manual" &&
      (encoding !== "utf8" || hadErrors) &&
      (tab.largeFileMode ||
        largeTarget ||
        outputBytes(tab === getActiveTab() ? deps.draftMarkdown() : tab.content, eol) >=
          LARGE_FILE_BYTES)
    ) {
      outputBytes(tab === getActiveTab() ? deps.draftMarkdown() : tab.content, eol);
      if (
        (await showConfirmDialog({
          title: "原编码需要保留",
          message: "较大文件已暂停历史备份，请另存为新文件。",
          primaryText: "另存为新文件",
          cancelText: "取消",
        })) !== "primary"
      )
        return false;
      targetPath = await pick();
      if (!targetPath || isSamePath(targetPath, oldPath)) return false;
      if (await readSaveTarget(targetPath)) throw new Error("请选择尚不存在的新文件名");
      expected = null;
      allowCreate = true;
    } else if (mode === "manual" && (encoding !== "utf8" || hadErrors)) {
      const choice = await showConfirmDialog({
        title: "转换文件编码？",
        message: hadErrors
          ? `「${basename(targetPath)}」原文件包含无法完整识别的字节，直接覆盖会按当前显示内容保存为 UTF-8（系统会先备份一份原始文件），更建议另存为新文件。`
          : `保存会将「${basename(targetPath)}」从 ${encoding === "utf8-bom" ? "带签名的 UTF-8" : encoding?.toUpperCase()} 转为普通 UTF-8。`,
        primaryText: "转换并保存",
        cancelText: "取消",
        danger: hadErrors,
      });
      if (choice !== "primary") return false;
    }
    if (!allowCreate && !expected) throw new Error("无法核对磁盘版本，请另存为新文件");
    if (
      (initialActive && getActiveTab() !== tab) ||
      !getTabs().includes(tab) ||
      tab.fileBusy ||
      oldPath !== tab.path ||
      sequence !== tab.externalEventSeq ||
      (getActiveTab() === tab && (deps.isRawComposing() || blueEd.editor.view.composing))
    )
      return false;
    if (getTabs().some((other) => other !== tab && isSamePath(other.path, targetPath))) {
      deps.showToast("目标文件已在另一标签打开，请先关闭它或换个文件名");
      return false;
    }
    if (getActiveTab() === tab) {
      // 正文公式仍在输入时只写崩溃草稿，避免自动保存抢先应用并关闭输入框。
      if (trigger === "auto" && blueEd.hasOpenMathEdit?.()) return false;
      if (!deps.commitHtml()) return false;
      deps.syncActiveTabContent();
    }
    const { editRevision, content, currentDoc } = tab;
    const bytes = outputBytes(content, eol);
    const protectedWrite = tab.largeFileMode || bytes >= LARGE_FILE_BYTES;
    if (mode !== "manual" && protectedWrite && !tab.largeFileMode)
      deps.enterLarge(tab, content, deps.usesSource(tab) ? primarySource : undefined, bytes);
    if (mode !== "manual" && !canAutoSave(tab)) return false;
    const epoch = deps.getLoadEpoch();
    const sameFile = isSamePath(targetPath, oldPath);
    const oldSnapshot = sameFile || protectedWrite || largeTarget ? null : tab.pendingFinalSnapshot;
    invalidateExternalReload(tab);
    tab.writing = true;
    const result = await bridge
      .writeTextFile(targetPath, content, eol, {
        saveMode: mode,
        expectedFingerprint: expected ?? null,
        allowCreate,
        ...(allowCreate ? { createOnly: true } : {}),
      })
      .catch((err) => {
        // 另存为也可能选中原路径；新路径冲突则不能误标原文档。
        const message = String(err).replace(/^Error: /, "");
        if (sameFile && /^\[(CONFLICT|MISSING|TOO_LARGE)\]/.test(message))
          flagSaveConflict(tab, message.startsWith("[MISSING]"));
        throw err;
      });
    if (!getTabs().includes(tab) || oldPath !== tab.path) return false;
    invalidateExternalReload(tab);
    // 先记下确实写入的版本；写入期间撤销到旧原文也属于新改动。
    tab.savedContent = content;
    tab.diskBytes = result?.diskBytes ?? bytes;
    tab.savedDoc =
      getActiveTab() === tab && epoch === deps.getLoadEpoch() && !deps.usesSource()
        ? currentDoc
        : undefined;
    tab.diskFingerprint = result?.fingerprint ?? null;
    if (result?.snapshotStatus !== "skipped" && bytes < LARGE_FILE_BYTES) {
      tab.pendingFinalSnapshot =
        result?.snapshotStatus === "throttled" || result?.snapshotStatus === "failed"
          ? { path: targetPath, content, fingerprint: result.fingerprint }
          : null;
    }
    tab.eol = eol;
    tab.encoding = "utf8";
    tab.decoding = undefined;
    tab.recoveredFromDraft = false;
    tab.autoFailed = false;
    if (oldPath !== targetPath) {
      if (getActiveTab() === tab) invalidateHistoryDialog();
      deps.cacheDelete(tab.id);
      retainWatch(targetPath);
      void releaseWatch(oldPath);
    }
    tab.path = targetPath;
    tab.title = basename(targetPath);
    if (oldPath !== targetPath) {
      tab.externalChange = null;
      tab.externalBlocked = false;
      tab.missingOnDisk = false;
      resetExternalSyncState(tab);
      if (bridge.isLocalFilePath(targetPath)) requestVerifyAfterSave(tab);
    } else if (bridge.isLocalFilePath(targetPath) && mode === "manual") {
      tab.externalChange = null;
      tab.externalBlocked = false;
      tab.missingOnDisk = false;
      resetExternalSyncState(tab);
      if (tab.externalEventSeq !== sequence) noteSaveConflictPending(tab);
    } else if (tab.externalEventSeq === sequence) {
      tab.externalChange = null;
      tab.externalBlocked = false;
      tab.missingOnDisk = false;
      resetExternalSyncState(tab);
    } else if (bridge.isLocalFilePath(targetPath)) {
      noteSaveConflictPending(tab);
    }
    const composingNow = getActiveTab() === tab && deps.isComposing();
    if (getActiveTab() === tab && !composingNow && tab.editRevision !== editRevision)
      deps.syncActiveTabContent();
    if (
      !composingNow &&
      tab.diskBytes >= LARGE_FILE_BYTES &&
      !tab.largeFileMode &&
      !deps.hasPendingHtml(tab)
    )
      deps.enterLarge(tab, tab.content, deps.usesSource(tab) ? primarySource : undefined);
    if (tab.largeFileMode && tab === getActiveTab()) deps.refreshWordsAndOutline();
    tab.dirty =
      composingNow ||
      deps.hasPendingHtml(tab) ||
      (tab.editRevision !== editRevision && tab.content !== content);
    if (tab.dirty) scheduleDraftSave(tab);
    else clearTabDraft(tab);
    scheduleAuto(tab);
    deps.renderTabBar();
    refreshExternalBanner();
    if (mode !== "manual") return !tab.dirty;
    if (oldPath !== targetPath && getActiveTab() === tab) {
      deps.handleDocModeChanged(tab, oldPath, targetPath);
      blueEd.refreshImages();
      deps.syncSplitPane();
    }
    // 先完成另存为，再尝试给旧路径补留档。旧版失败不能阻止切换路径或抹掉新文件的待补记录。
    let oldSnapshotFailed = false;
    if (tab.pendingFinalSnapshot && result?.snapshotStatus === "skipped") {
      try {
        await finishSnapshot(tab);
      } catch {
        oldSnapshotFailed = true;
      }
    }
    if (oldSnapshot) {
      try {
        await bridge.historySnap(oldSnapshot.path, oldSnapshot.content, "doc");
      } catch {
        oldSnapshotFailed = true;
      }
    }
    if (oldSnapshotFailed)
      deps.showToast(
        `已保存「${tab.title}」，${result.snapshotStatus === "failed" ? "新旧文件均未能留档" : "原文件未能留档"}`,
      );
    else if (result?.snapshotStatus === "failed")
      deps.showToast(`「${tab.title}」正文已保存，时光机留档失败，关闭时会重试`);
    else
      deps.showToast(
        tab.dirty ? `已保存「${tab.title}」的上一版，新改动尚未保存` : `已保存 ${tab.title}`,
      );
    if (hasWorkspaceDir()) requestSilentTreeRefresh([dirname(targetPath)]);
    if (trigger === "save-as" || oldPath !== targetPath) deps.bus.emit("session:changed");
    return !tab.dirty;
  }

  // 草稿写入与清理也要按序，避免慢写入在保存成功后又留下旧稿。
  function queueDraft(tab: DraftTab, write: (id: string) => Promise<void>, merge = false): void {
    const id = tab.draftId ?? tab.id;
    if (merge && tab.pendingDraft) {
      tab.pendingDraft.run = write;
      return;
    }
    const job = { run: write };
    tab.pendingDraft = merge ? job : undefined;
    tab.draftQueue = (tab.draftQueue ?? Promise.resolve())
      .then(() => {
        if (tab.pendingDraft === job) tab.pendingDraft = undefined;
        return job.run(id);
      })
      .catch((err) => deps.showToast(`草稿未能保存，请先复制保留内容。${errorText(err)}`));
    const pending = tab.draftQueue;
    draftWrites.add(pending);
    void pending.finally(() => draftWrites.delete(pending));
  }

  function stopDraftTimers(tab: DraftTab): void {
    const timers = draftTimers.get(tab.id);
    if (!timers) return;
    window.clearTimeout(timers.idle);
    window.clearTimeout(timers.deadline);
    draftTimers.delete(tab.id);
  }

  function clearTabDraft(tab: DraftTab): void {
    stopDraftTimers(tab);
    const { closingTab, tabs } = tabsStore.getState();
    // 单标签关闭时，正文写完后还可能等待补存快照，等确定移除标签再清草稿。
    if (closingTab === tab && tabs.some((t) => t === tab)) return;
    queueDraft(tab, (id) => bridge.draftClear(id));
  }

  function saveDraftNow(tab: DocTab): void {
    stopDraftTimers(tab);
    if (!getTabs().includes(tab) || !tab.dirty) return;
    const content = tab.id === getActiveTabId() ? deps.draftMarkdown() : tab.content;
    const { path, diskFingerprint } = tab;
    if (
      !tab.largeFileMode &&
      isLargeDocument(content) &&
      (tab !== getActiveTab() || (!deps.isComposing() && !deps.hasPendingHtml(tab)))
    ) {
      deps.enterLarge(tab, content, deps.usesSource(tab) ? primarySource : undefined);
    }
    queueDraft(tab, (id) => bridge.draftSave(id, path, content, diskFingerprint), true);
  }

  function scheduleDraftSave(tab: DocTab): void {
    const timers = draftTimers.get(tab.id);
    window.clearTimeout(timers?.idle);
    // 连续输入只推迟停笔保存，首次改动起最多等十秒。
    const save = () => saveDraftNow(tab);
    draftTimers.set(tab.id, {
      idle: window.setTimeout(save, 1500),
      deadline: timers?.deadline ?? window.setTimeout(save, 10_000),
    });
  }

  return {
    stopAuto,
    isTabReadOnly,
    isTabCloud,
    canAutoSave,
    getAutoSaveDelayMs,
    triggerAuto,
    scheduleAuto,
    recordEdit,
    reconcileEdit,
    finishSnapshot,
    pauseFileChanges,
    prepareExit,
    saveActiveTab,
    enqueueSave,
    flagSaveConflict,
    pickWorkspaceSavePath,
    saveTab,
    queueDraft,
    stopDraftTimers,
    clearTabDraft,
    saveDraftNow,
    scheduleDraftSave,
  };
}
