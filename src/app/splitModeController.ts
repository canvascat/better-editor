// 源码模式切换、大文件降级、磁盘版本替换与左右分屏同步控制器

import type { Node as PMNode } from "@tiptap/pm/model";
import { AllSelection, TextSelection } from "@tiptap/pm/state";
import type { AppEventBus } from "../core/eventBus";
import type { createBlueEditor } from "../editor/createEditor";
import { resolveImageDisplaySrc, type ReadFileResp } from "../services/bridge";
import {
  editorJsonToMarkdown,
  matchSourceBlocks,
  renderSplitPreview,
  serializeWithLines,
  type PreviewAnchor,
} from "../services/markdown";
import {
  getActiveTab,
  getActiveTabId,
  getSettings,
  getViewState,
  setSourceMode,
  setSplitOpen,
  tabsStore,
  type DocTab,
} from "../store";
import { $ } from "../ui/dom";
import { refreshExternalBanner, type SyncTab } from "../ui/externalSync";
import { resetFindHits } from "../ui/findAndCmd";
import { invalidateHistoryDialog } from "../ui/historyDialog";
import { hydratePreviewImages } from "../ui/imageFallback";
import type { createImmersivePeek } from "../ui/immersivePeek";
import {
  inspectDocumentComplexity,
  isLargeDocument,
  singleSourceTip,
  utf8Bytes,
} from "../ui/largeFile";
import { markSourceChanged } from "../ui/sourceMirror";
import { prepareSplitDiagrams, type SplitDiagrams } from "../ui/splitDiagrams";
import type { createSplitScroll } from "../ui/splitScroll";
import { isHeavyRichMount, tabComplexity } from "./docLoading";

export const PASTE_TIP = "这次粘贴内容较大，请切到源码，选好位置后再粘贴";

type ViewMode = "rich" | "source";
export type PendingSplit = { tabId: string; epoch: number; revision: number; side: 0 | 1 };

export interface SplitModeDeps {
  bus: AppEventBus;
  blueEd: ReturnType<typeof createBlueEditor>;
  primarySource: HTMLTextAreaElement;
  splitSource: HTMLTextAreaElement;
  richScroll: HTMLElement;
  splitScroll: ReturnType<typeof createSplitScroll>;
  immersivePeek: ReturnType<typeof createImmersivePeek>;
  usesSource: (tab?: DocTab) => boolean;
  usesSplit: (tab?: DocTab) => boolean;
  isLargeFile: () => boolean;
  isComposing: () => boolean;
  isTabMdx: (tab?: DocTab) => boolean;
  getSoftLineBreaks: () => boolean;
  getCurrentMarkdown: () => string;
  draftMarkdown: () => string;
  hasDecodingErrors: (tab: DocTab) => boolean;
  hasPendingHtml: (tab: DocTab) => boolean;
  prepareDocument: () => boolean;
  syncActiveTabContent: () => void;
  renderTabBar: () => void;
  forgetTree: (tab: DocTab) => void;
  clearView: () => void;
  writeSource: (src: HTMLTextAreaElement, text: string) => void;
  displayMode: (tab: DocTab) => void;
  showActiveTab: (
    tab: DocTab,
    scrollTop: number,
    preserve?: boolean,
    sizeHint?: number,
    loadedMs?: number,
  ) => void;
  recordLoadedSource: (markdown: string) => void;
  loadRichText: (markdown: string, scrollTop?: number, cached?: PMNode) => number;
  recordEdit: (tab: DocTab, fromSource: boolean) => void;
  reconcileEdit: (tab: DocTab, fromSource: boolean) => void;
  stopAuto: (tab: DocTab) => void;
  clearTabDraft: (tab: DocTab) => void;
  refreshWordsAndOutline: () => void;
  holdDocLoading: () => () => void;
  waitForNextPaint: () => Promise<void>;
  cacheDelete: (tabId: string) => void;
  getOriginal: () => { doc: PMNode; markdown: string } | undefined;
  setLastSource: (src: HTMLTextAreaElement | null) => void;
  getActivationSeq: () => number;
  bumpActivationSeq: () => number;
  showToast: (msg: string) => void;
}

export function createSplitModeController(deps: SplitModeDeps) {
  const { blueEd, primarySource, splitSource, richScroll, splitScroll, immersivePeek } = deps;

  let pendingToggle: { tab: DocTab; targetMode: ViewMode; token: number } | null = null;
  let splitDiagrams: SplitDiagrams | null = null;
  let splitTimer = 0;
  let splitDeadline = 0;
  let rightOnly = false;
  // 分屏预览最近一次渲染时对应的标签与编辑版本；与当前不一致说明预览还没跟上最新编辑
  let previewRevision = -1;
  let previewTabId = "";
  let pendingSplit: PendingSplit | undefined;
  let splitEpoch = 0;
  let serialized: ReturnType<typeof serializeWithLines> | undefined;
  let serializedDoc: PMNode | undefined;

  function richSnapshot() {
    const doc = blueEd.editor.state.doc;
    if (doc !== serializedDoc) {
      serialized = serializeWithLines(blueEd.editor.getJSON());
      serializedDoc = doc;
    }
    return serialized!;
  }

  function clearSplitTimers() {
    window.clearTimeout(splitTimer);
    window.clearTimeout(splitDeadline);
    splitTimer = splitDeadline = 0;
  }

  function cancelSplit() {
    splitEpoch++;
    clearSplitTimers();
    pendingSplit = undefined;
  }

  function resetSplit() {
    deps.bus.emit("jump-highlights:clear");
    splitDiagrams?.dispose();
    splitDiagrams = null;
    immersivePeek.closeQuickMenu();
    cancelSplit();
    $("split-preview").replaceChildren();
    rightOnly = richScroll.inert = false;
    deps.writeSource(splitSource, "");
    splitScroll.stop();
    previewRevision = -1;
    previewTabId = "";
    serialized = serializedDoc = undefined;
  }

  function updateSplitControls() {
    const enabled = getSettings().splitSyncScroll !== false;
    const button = $("btn-split-sync");
    button.classList.toggle("active", enabled);
    button.setAttribute("aria-pressed", String(enabled));
    button.title = enabled ? "关闭同步滚动" : "开启同步滚动";
  }

  function scheduleSplit(side: 0 | 1) {
    const tab = getActiveTab();
    if (!tab || !deps.usesSplit(tab)) return;
    splitScroll.editing(side);
    const epoch = splitEpoch;
    pendingSplit = { tabId: tab.id, epoch, revision: tab.editRevision, side };
    if (deps.isComposing()) return;
    const flush = () => {
      if (epoch === splitEpoch) flushSplit();
    };
    window.clearTimeout(splitTimer);
    splitTimer = window.setTimeout(flush, 80);
    if (!splitDeadline) splitDeadline = window.setTimeout(flush, 320);
  }

  function flushSplit(): boolean {
    const job = pendingSplit;
    if (!job) return true;
    if (deps.isComposing()) return false;
    const tab = getActiveTab();
    if (
      !tab ||
      job.epoch !== splitEpoch ||
      tab.id !== job.tabId ||
      tab.editRevision !== job.revision
    ) {
      cancelSplit();
      return false;
    }
    clearSplitTimers();
    const md = deps.getCurrentMarkdown();
    cancelSplit();
    tab.content = md;
    if (isLargeDocument(md)) {
      if (!deps.hasPendingHtml(tab))
        enterLarge(tab, md, job.side ? splitSource : deps.usesSource() ? primarySource : undefined);
      return true;
    }
    if (!tab.savedDoc && tab.dirty && md === tab.savedContent) {
      deps.reconcileEdit(tab, true);
      deps.renderTabBar();
    }
    syncSplitPane(md);
    return true;
  }

  function updateRight(text: string) {
    const src = splitSource;
    const old = src.value;
    if (old === text) return;
    const { selectionStart, selectionEnd, selectionDirection, scrollTop, scrollLeft } = src;
    let a = 0;
    let b = old.length;
    let c = text.length;
    while (a < b && a < c && old[a] === text[a]) a++;
    while (b > a && c > a && old[b - 1] === text[c - 1]) {
      b--;
      c--;
    }
    const shift = (p: number, end: boolean) => (p <= a ? p : p >= b ? p + c - b : end ? c : a);
    deps.writeSource(src, text);
    src.setSelectionRange(
      shift(selectionStart, false),
      shift(selectionEnd, selectionEnd !== selectionStart),
      selectionDirection,
    );
    src.scrollTop = scrollTop;
    src.scrollLeft = scrollLeft;
  }

  /** 分屏右侧预览是否落后于当前文稿（只有左源码右预览的分屏才有右侧预览） */
  function splitPreviewStale(): boolean {
    if (!deps.usesSplit() || !deps.usesSource()) return false;
    const tab = getActiveTab();
    return (
      !!tab && (!!pendingSplit || previewTabId !== tab.id || previewRevision !== tab.editRevision)
    );
  }

  /**
   * 跳转或打开快捷大纲前调用：右侧预览落后时先同步刷新预览与行号锚点；
   * 输入法组字中不打断输入，直接返回 false 让调用方跳过右侧预览高亮
   */
  function prepareSplitPreviewForJump(): boolean {
    if (!deps.usesSplit()) return false;
    // 左富文本右源码没有右侧预览：只把待处理的编辑同步到右栏，不再重复整篇同步
    if (!deps.usesSource()) {
      if (pendingSplit && !deps.isComposing()) flushSplit();
      return false;
    }
    if (!splitPreviewStale()) return true;
    if (deps.isComposing()) return false;
    if (pendingSplit) flushSplit();
    // 待刷新任务被取消（例如版本已变）时仍按最新文稿同步一次，避免停在旧预览上
    if (splitPreviewStale() && !deps.isComposing()) syncSplitPane();
    return deps.usesSplit() && deps.usesSource() && !splitPreviewStale();
  }

  function syncSplitPane(markdown?: string): void {
    if (!deps.usesSplit() || deps.isComposing() || rightOnly) return;
    if (pendingSplit) {
      flushSplit();
      return;
    }
    const md = markdown ?? deps.getCurrentMarkdown();
    if (isLargeDocument(md)) {
      const tab = getActiveTab()!;
      if (!deps.hasPendingHtml(tab))
        enterLarge(tab, md, deps.usesSource() ? primarySource : undefined);
      return;
    }
    let anchors: PreviewAnchor[] = [];
    const showPreview = deps.usesSource();
    const src = $<HTMLTextAreaElement>("split-source");
    const prev = $("split-preview");
    src.classList.toggle("hidden", showPreview);
    prev.classList.toggle("hidden", !showPreview);
    if (!showPreview) {
      updateRight(md);
      previewRevision = -1;
      previewTabId = "";
    } else {
      const path = getActiveTab()?.path ?? null;
      const rendered = renderSplitPreview(
        md,
        (raw) => resolveImageDisplaySrc(raw, path),
        deps.getSoftLineBreaks(),
        deps.isTabMdx(),
      );
      anchors = rendered.anchors;
      const tabId = getActiveTabId();
      const next: SplitDiagrams = prepareSplitDiagrams(rendered.fragment, anchors, splitDiagrams, {
        tabId,
        preview: prev,
        isCurrent: () =>
          splitDiagrams === next &&
          deps.usesSplit() &&
          deps.usesSource() &&
          getActiveTabId() === tabId,
      });
      splitDiagrams?.dispose();
      splitDiagrams = next;
      prev.replaceChildren(rendered.fragment);
      next.start();
      previewRevision = getActiveTab()?.editRevision ?? -1;
      previewTabId = tabId;
      // 为预览区图片绑定异步加载与失败占位提示
      hydratePreviewImages(
        prev,
        path,
        () =>
          splitDiagrams === next &&
          deps.usesSplit() &&
          deps.usesSource() &&
          getActiveTabId() === tabId,
      );
    }
    if (getSettings().splitSyncScroll === false) {
      // 关闭同步滚动只停两侧联动，预览行号锚点仍要随渲染更新，供大纲跳转高亮查询
      splitScroll.setPreview(showPreview ? anchors : []);
      return;
    }
    const lines = showPreview
      ? []
      : deps.getOriginal()?.doc === blueEd.editor.state.doc
        ? matchSourceBlocks(md, blueEd.editor.getJSON(), deps.isTabMdx())
        : richSnapshot().blockLines;
    splitScroll.attach(
      showPreview ? primarySource : richScroll,
      showPreview ? prev : src,
      () => (showPreview ? [] : blueEd.blockAnchors(lines)),
      anchors,
    );
  }

  function reloadRight(tab: DocTab): void {
    try {
      deps.loadRichText(tab.content, richScroll.scrollTop);
      rightOnly = richScroll.inert = false;
    } catch {
      rightOnly = richScroll.inert = true;
      splitScroll.stop();
      deps.showToast("预览失败，右栏已保留完整源码，请切到源码继续编辑");
    }
  }

  function applyDiskVersion(
    raw: SyncTab,
    file: ReadFileResp,
    manual: boolean,
    before: string,
    scrollTop = 0,
    silent = false,
  ) {
    const tab = raw as DocTab;
    const active = tab === getActiveTab();
    const old = { ...tab, content: before, scrollTop: active ? scrollTop : tab.scrollTop };
    const large = isLargeDocument(file.content, file.diskBytes);
    const redraw =
      active &&
      (tab.largeFileMode !== large || before !== file.content || deps.hasPendingHtml(tab));
    const previous = blueEd.editor.state;
    if (active) tab.scrollTop = scrollTop;
    deps.cacheDelete(tab.id);
    deps.stopAuto(tab);
    Object.assign(tab, {
      content: file.content,
      savedContent: file.content,
      diskBytes: file.diskBytes,
      largeFileMode: large,
      notified: large && old.notified,
      diskFingerprint: file.fingerprint ?? null,
      encoding: file.encoding,
      eol: file.eol,
      decoding: { fingerprint: file.fingerprint, hadErrors: file.hadErrors },
      dirty: false,
      recoveredFromDraft: false,
      autoFailed: false,
      missingOnDisk: false,
      externalChange: null,
      externalBlocked: false,
      editRevision: tab.editRevision + 1,
    });
    // 磁盘版本替换后重新估算结构复杂度；未询问过的新复杂文档安静用普通源码视图，不误关自动保存
    const complexity = large ? undefined : inspectDocumentComplexity(file.content);
    const complex = complexity?.isComplex === true;
    tab.complexity = complexity;
    if (!complex) {
      tab.complexChoice = undefined;
      tab.viewMode = undefined;
      tab.deferSplitPreview = false;
    } else if (!tab.complexChoice) {
      tab.complexChoice = "source";
      if (!getViewState().sourceMode) tab.viewMode = "source";
      tab.deferSplitPreview = true;
    }
    if (redraw) {
      try {
        // 解析成功后再清理分屏与旧视图，失败时仍可继续编辑原表单。
        const ms = deps.usesSource(tab) ? undefined : blueEd.setMarkdown(file.content, scrollTop);
        deps.clearView();
        deps.forgetTree(tab);
        deps.showActiveTab(tab, scrollTop, false, undefined, ms);
      } catch (err) {
        Object.assign(tab, old);
        if (blueEd.editor.state !== previous || deps.draftMarkdown() !== before) {
          deps.clearView();
          deps.forgetTree(tab);
          deps.showActiveTab(tab, scrollTop);
        }
        throw err;
      }
    } else if (active) {
      cancelSplit();
      invalidateHistoryDialog();
      if (!deps.usesSource()) deps.recordLoadedSource(file.content);
      deps.refreshWordsAndOutline();
      refreshExternalBanner();
      resetFindHits();
      syncSplitPane();
    }
    deps.clearTabDraft(tab);
    deps.renderTabBar();
    if (active && (deps.hasDecodingErrors(tab) || file.encoding !== "utf8"))
      deps.showToast("原文件编码需要保留，建议另存为新文件");
    else if (active && !large && (manual || redraw) && !silent)
      deps.showToast(manual ? "已加载磁盘最新版本" : `「${tab.title}」已在外部更新，已自动刷新`);
  }

  function enterLarge(tab: DocTab, text: string, src?: HTMLTextAreaElement, sizeHint?: number) {
    if (tab.largeFileMode) return;
    const selection =
      src && ([src.selectionStart, src.selectionEnd, src.selectionDirection] as const);
    const top = src?.scrollTop ?? tab.scrollTop ?? 0;
    tab.content = text;
    tab.largeFileMode = true;
    deps.cacheDelete(tab.id);
    deps.stopAuto(tab);
    deps.forgetTree(tab);
    if (tab !== getActiveTab()) return;
    deps.clearView();
    deps.showActiveTab(tab, top, src === primarySource, sizeHint);
    if (src !== primarySource) {
      primarySource.focus({ preventScroll: true });
      if (selection) primarySource.setSelectionRange(...selection);
      primarySource.scrollTop = top;
    }
  }

  function applyLargeEdit(tab: DocTab, text: string) {
    tab.editRevision++;
    tab.dirty = true;
    enterLarge(tab, text);
    deps.reconcileEdit(tab, true);
    deps.renderTabBar();
  }

  function handleLargePaste(text: string, drop?: number): boolean {
    if (!isLargeDocument(text)) return false;
    const tab = getActiveTab();
    const retry = () => {
      deps.showToast(PASTE_TIP);
      return true;
    };
    if (
      !tab ||
      deps.usesSource() ||
      deps.isComposing() ||
      deps.hasPendingHtml(tab) ||
      tabsStore.getState().isClosingWindow
    )
      return retry();
    const { state } = blueEd.editor;
    const { selection, doc } = state;
    const from = drop ?? selection.from;
    const to = drop ?? selection.to;
    const old = deps.getCurrentMarkdown();
    let start = 0;
    let end = old.length;
    const wholeText =
      selection instanceof TextSelection &&
      from === 1 &&
      to === doc.content.size - 1 &&
      !(
        selection.$from.parent.type.name === "codeBlock" &&
        selection.$from.sameParent(selection.$to)
      );
    if (drop != null || !(selection instanceof AllSelection || wholeText)) {
      try {
        const pos = doc.resolve(from);
        if (
          (drop == null && !(selection instanceof TextSelection)) ||
          !pos.sameParent(doc.resolve(to)) ||
          !pos.parent.isTextblock ||
          pos.depth !== 1 ||
          pos.parent.type.name !== "paragraph"
        )
          return retry();
        const marker = `BluePaste${Math.random().toString(36).slice(2)}End`;
        const md = editorJsonToMarkdown(state.tr.insertText(marker, from, to).doc.toJSON());
        const parts = md.split(marker);
        if (parts.length !== 2) return retry();
        const selected = doc.textBetween(from, to);
        const [prefix, suffix] = parts;
        if (
          old !== prefix + selected + suffix &&
          !(suffix.endsWith("\n") && old === prefix + selected + suffix.slice(0, -1))
        )
          return retry();
        start = prefix.length;
        end = start + selected.length;
      } catch {
        return retry();
      }
    }
    text = text.replace(/\r\n?/g, "\n");
    const result = old.slice(0, start) + text + old.slice(end);
    if (!isLargeDocument(result)) return retry();
    enterLarge(tab, old, undefined, utf8Bytes(result));
    primarySource.setSelectionRange(start, end);
    const revision = tab.editRevision;
    try {
      document.execCommand?.("insertText", false, text);
    } catch {
      /* 不支持原生插入时保留完整正文 */
    }
    deps.writeSource(primarySource, result);
    primarySource.setSelectionRange(start + text.length, start + text.length);
    if (revision === tab.editRevision) {
      tab.content = result;
      markSourceChanged(primarySource);
      deps.recordEdit(tab, true);
    } else {
      tab.content = result;
      deps.reconcileEdit(tab, true);
    }
    return true;
  }

  function applySourceToggle(tab: DocTab, targetMode: ViewMode, targetScroll: number): void {
    const prevSourceMode = getViewState().sourceMode;
    const prevViewMode = tab.viewMode;
    const prevChoice = tab.complexChoice;
    const prevDefer = tab.deferSplitPreview;
    deps.clearView();
    deps.forgetTree(tab);
    if (tab.viewMode === "source") {
      // 复杂文档以普通源码视图打开后，点顶栏源码按钮即可切回富文本，不再重复询问
      setSourceMode(false);
      tab.viewMode = "rich";
      tab.complexChoice = "rich";
    } else {
      const nextSource = targetMode === "source";
      setSourceMode(nextSource);
      if (tabComplexity(tab)?.isComplex) tab.complexChoice = targetMode;
      if (nextSource && tab.viewMode === "rich") tab.viewMode = undefined;
    }
    // 用户主动切回富文本视图：恢复该标签页的正常分屏预览
    if (!deps.usesSource(tab)) tab.deferSplitPreview = false;
    try {
      deps.showActiveTab(tab, targetScroll);
    } catch {
      setSourceMode(prevSourceMode);
      tab.viewMode = prevViewMode;
      tab.complexChoice = prevChoice;
      tab.deferSplitPreview = prevDefer;
      deps.showActiveTab(tab, tab.scrollTop ?? 0);
      deps.showToast("文档加载失败，已保留原稿");
      return;
    }
    if (deps.usesSource(tab)) primarySource.focus({ preventScroll: true });
    else blueEd.editor.commands.focus(null, { scrollIntoView: false });
  }

  async function toggleSourceToHeavyRich(
    tab: DocTab,
    targetScroll: number,
    token: number,
  ): Promise<void> {
    pendingToggle = { tab, targetMode: "rich", token };
    const release = deps.holdDocLoading();
    try {
      await deps.waitForNextPaint();
      if (
        token !== deps.getActivationSeq() ||
        tabsStore.getState().isClosingWindow ||
        getActiveTab() !== tab ||
        tab.largeFileMode ||
        !deps.usesSource(tab) ||
        deps.isComposing() ||
        !deps.prepareDocument()
      )
        return;
      deps.syncActiveTabContent();
      if (!tab.largeFileMode) applySourceToggle(tab, "rich", targetScroll);
    } finally {
      if (pendingToggle?.token === token) pendingToggle = null;
      release();
    }
  }

  function toggleSourceMode(): void {
    if (deps.isLargeFile()) {
      deps.showToast(singleSourceTip);
      return;
    }
    const tab = getActiveTab();
    if (
      !tab ||
      tabsStore.getState().isClosingWindow ||
      (!rightOnly && !deps.prepareDocument()) ||
      deps.isComposing()
    )
      return;
    deps.syncActiveTabContent();
    if (tab.largeFileMode) return;
    // 分屏同步开启时，优先沿用对侧互补栏的当前阅读位置，避免切换角色时跳页或被聚焦拉到文末
    const syncedScroll =
      deps.usesSplit(tab) && getSettings().splitSyncScroll !== false
        ? deps.usesSource(tab)
          ? $("split-preview").scrollTop
          : $("split-source").scrollTop
        : null;
    const targetScroll = syncedScroll ?? tab.scrollTop ?? 0;
    const targetMode: ViewMode = deps.usesSource(tab) ? "rich" : "source";
    if (
      pendingToggle?.tab === tab &&
      pendingToggle.targetMode === targetMode &&
      pendingToggle.token === deps.getActivationSeq()
    )
      return;
    const token = deps.bumpActivationSeq();
    if (targetMode === "rich" && isHeavyRichMount(tab, "rich")) {
      void toggleSourceToHeavyRich(tab, targetScroll, token);
      return;
    }
    applySourceToggle(tab, targetMode, targetScroll);
  }

  function toggleSplitPane(force?: boolean): void {
    if (deps.isLargeFile()) {
      deps.showToast(singleSourceTip);
      return;
    }
    const tab = getActiveTab();
    if (!tab || !deps.prepareDocument() || tab.largeFileMode) return;
    const deferred = tab.deferSplitPreview === true;
    // 用户主动点击分屏按钮：清除该标签页的延迟预览标记；即使全局分屏偏好已开着也视为开启本页分屏预览
    if (deferred) tab.deferSplitPreview = false;
    resetSplit();
    deps.setLastSource(null);
    const nextSplit = force !== undefined ? force : deferred ? true : !getViewState().splitOpen;
    setSplitOpen(nextSplit);
    deps.displayMode(tab);
    syncSplitPane();
    deps.bus.emit("layout:refresh-requested", { immediate: true });
  }

  return {
    applyDiskVersion,
    enterLarge,
    applyLargeEdit,
    handleLargePaste,
    toggleSourceMode,
    toggleSplitPane,
    clearSplitTimers,
    resetSplit,
    updateSplitControls,
    cancelSplit,
    scheduleSplit,
    flushSplit,
    prepareSplitPreviewForJump,
    syncSplitPane,
    reloadRight,
    richSnapshot,
    isRightOnly: () => rightOnly,
    getPendingSplit: () => pendingSplit,
  };
}
