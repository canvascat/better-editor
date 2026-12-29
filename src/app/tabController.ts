// 核心标签页生命周期、编辑缓冲区缓存、排版/剪贴板高频动作与工作区切换

import type { Node as PMNode } from "@tiptap/pm/model";
import { APP_NAME } from "../appInfo";
import { ensureAppDialogsMounted } from "../components/mountAppDialogs";
import type { AppEventBus } from "../core/eventBus";
import { canCloseTabNow } from "../core/sessionGuard";
import type { createBlueEditor } from "../editor/createEditor";
import { bridge } from "../services/bridge";
import { editorJsonToMarkdown } from "../services/markdown";
import { applyCnTypographyToEditor } from "../services/typography";
import {
  appendTabRecord,
  getActiveTab,
  getActiveTabId,
  getSettings,
  getTabs,
  getViewState,
  notifyTabsChanged,
  removeTabById,
  setActiveTabId,
  setCloudWorkspaceOpen,
  setClosingTab,
  setDisplayModeState,
  setRecentWorkspaces,
  setStatusMetrics,
  tabsStore,
  workspaceStore,
  type AppendTabOptions,
  type DocTab,
} from "../store";
import { showConfirmDialog, showInputDialog } from "../ui/dialogs";
import { $ } from "../ui/dom";
import { t } from "../i18n";
import { getWelcomePrimaryTitle, WELCOME_MD_TITLE } from "../ui/welcome";
import {
  invalidateExternalReload,
  isExternalProbePending,
  probeTabOnActivate,
  releaseWatch,
  retainWatch,
} from "../ui/externalSync";
import {
  clearPendingWorkspace,
  closeWorkspaceDir,
  hasWorkspaceDir,
  highlightCurrentInTree,
  setWorkspaceDir,
} from "../ui/fileTree";
import {
  checkedFile,
  errorCode,
  errorText,
  isLargeDocument,
  singleSourceTip,
  utf8Bytes,
} from "../ui/largeFile";
import { isSamePath } from "../ui/paths";
import { invalidatePublish } from "../ui/publishDialog";
import { flushReactUpdate } from "../ui/reactMount";
import { applyShowReadingTime } from "../ui/settingsDialog";
import type { SidebarOptions, SidebarPane } from "../ui/sidebarState";
import { markSourceChanged } from "../ui/sourceMirror";
import { syncTabSnapshot } from "../ui/tabSafety";
import { applyComplexityChoice, isHeavyRichMount, tabComplexity } from "./docLoading";
import type { SaveTrigger } from "./saveController";
import type { PendingSplit } from "./splitModeController";

export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
}

export type ActivateTabOpts = {
  skipSync?: boolean;
  forExit?: boolean;
  skipHeavyGate?: boolean;
  /** 原生拖放等入口在等待结束后复核仍可打开 */
  canOpen?: () => boolean;
  /** 内部续接同一激活意图时携带的令牌，不递增 activationSeq */
  token?: number;
  /** 激活意图发起时的活动页归属，用于确认 skipSync 期间没有其他活动页接管编辑器 */
  ownerId?: string;
};

export interface TabControllerDeps {
  bus: AppEventBus;
  blueEd: ReturnType<typeof createBlueEditor>;
  richScroll: HTMLElement;
  primarySource: HTMLTextAreaElement;
  splitSource: HTMLTextAreaElement;
  usesSource: (tab?: DocTab) => boolean;
  usesSplit: (tab?: DocTab) => boolean;
  isLargeFile: () => boolean;
  isRawComposing: () => boolean;
  getSoftLineBreaks: () => boolean;
  flushSplit: () => boolean;
  updateSplitControls: () => void;
  getPendingSplit: () => PendingSplit | undefined;
  isRightOnly: () => boolean;
  richSnapshot: () => { markdown: string; blockLines: Array<{ line: number; index: number }> };
  enterLarge: (tab: DocTab, text: string, src?: HTMLTextAreaElement, sizeHint?: number) => void;
  reconcileEdit: (tab: DocTab, fromSource: boolean) => void;
  stopAuto: (tab: DocTab) => void;
  triggerAuto: (tab: DocTab) => void;
  scheduleAuto: (tab: DocTab) => void;
  canAutoSave: (tab: DocTab) => boolean;
  enqueueSave: (tab: DocTab, trigger: SaveTrigger) => Promise<boolean>;
  finishSnapshot: (tab: DocTab) => Promise<void>;
  clearTabDraft: (tab: DocTab) => void;
  withDocLoadingDelay: <T>(task: () => Promise<T>) => Promise<T>;
  holdDocLoading: () => () => void;
  waitForNextPaint: () => Promise<void>;
  needsComplexPrompt: (tab: DocTab) => boolean;
  chooseComplexityOnce: (tab: DocTab) => Promise<"source" | "rich">;
  toggleSidebar: (force?: boolean, persist?: boolean) => void;
  switchSidebarPane: (pane: SidebarPane, opts?: SidebarOptions) => void;
  showToast: (msg: string) => void;
}

export function createTabController(deps: TabControllerDeps) {
  const { blueEd, richScroll, primarySource, splitSource } = deps;

  /** 每次激活意图的单调递增编号；新激活/新建/关闭或打开文档都会递增，作废尚未落地的旧等待任务 */
  let activationSeq = 0;
  let loadEpoch = 0;
  /** 最近一次成功挂载到编辑器的标签：自动冲突对比只对已挂载的活动页弹出 */
  let mountedTab: DocTab | null = null;
  const cache = new Map<
    string,
    {
      doc: PMNode;
      markdown: string;
      path: string | null;
      fingerprint: string | null;
      soft: boolean;
      revision: number;
    }
  >();
  let original: { doc: PMNode; markdown: string } | undefined;
  // 撤销整篇替换时，编辑器会重建根节点，但会复用原有的段落。
  let restoredSources = new WeakMap<PMNode, { doc: PMNode; markdown: string }>();
  let lastSource: HTMLTextAreaElement | null = null;
  let switchNeighbor = 0;
  const heavyActivations = new Map<string, number>();

  function recordLoadedSource(markdown: string) {
    const doc = blueEd.editor.state.doc;
    original = { doc, markdown };
    const tab = getActiveTab();
    if (!tab) return;
    tab.editorLoadedDoc = doc;
    tab.editorLoadedSource = markdown;
    if (markdown === tab.savedContent) tab.savedDoc = doc;
  }

  function loadRichText(markdown: string, scrollTop = 0, cached?: PMNode) {
    deps.bus.emit("jump-highlights:clear");
    const ms = blueEd.setMarkdown(markdown, scrollTop, cached);
    loadEpoch++;
    recordLoadedSource(markdown);
    return ms;
  }

  function rememberSource(markdown: string): void {
    const doc = blueEd.editor.state.doc;
    if (doc.firstChild) restoredSources.set(doc.firstChild, { doc, markdown });
  }

  function currentSource(): HTMLTextAreaElement | null {
    return deps.usesSource()
      ? primarySource
      : deps.usesSplit() && lastSource === splitSource
        ? splitSource
        : null;
  }

  /**
   * 取当前应该读取选区的源码框：
   * - 纯源码 / 左源码右预览：主源码框；
   * - 左富文本右源码：焦点在右源码框，或右源码框仍留有选区时取右源码框；
   * - 其余情况（包括左富文本正在编辑/选中）交给左侧富文本选区，避免分屏时读错另一侧。
   */
  function selectionSource(): HTMLTextAreaElement | null {
    if (deps.usesSource()) return primarySource;
    if (!deps.usesSplit()) return null;
    if (document.activeElement === splitSource) return splitSource;
    const src = currentSource();
    return src === splitSource && src.selectionStart !== src.selectionEnd ? src : null;
  }

  function capturePlace() {
    const src = currentSource();
    const { doc, selection } = blueEd.editor.state;
    return { id: getActiveTabId(), doc, selection, src, start: src?.selectionStart ?? 0 };
  }

  function getCurrentMarkdown(): string {
    if (deps.usesSource()) return primarySource.value;
    if (deps.getPendingSplit()?.side === 1 || deps.isRightOnly()) return splitSource.value;
    if (original?.doc === blueEd.editor.state.doc) return original.markdown;
    return deps.richSnapshot().markdown;
  }

  function hasDecodingErrors(tab: DocTab): boolean {
    return !!tab.decoding?.hadErrors && (tab.decoding.fingerprint ?? null) === tab.diskFingerprint;
  }

  function hasPendingHtml(tab: DocTab): boolean {
    return tab.id === getActiveTabId() && blueEd.hasPendingRawHtmlEdit();
  }

  function commitHtml(): boolean {
    if (blueEd.commitPendingRawHtmlEdits()) return true;
    deps.showToast("正在编辑的内容已变化，请核对正文后重试");
    return false;
  }

  // 发布、导出和版本对比都需要先把表单内容写回正文。
  function isComposing(): boolean {
    return deps.isRawComposing() || blueEd.editor.view.composing;
  }

  function prepareDocument(): boolean {
    if (isComposing()) {
      deps.showToast("请先完成输入");
      return false;
    }
    if (deps.isRightOnly()) {
      deps.showToast("预览失败，请先切到源码再操作");
      return false;
    }
    if (!commitHtml() || !deps.flushSplit()) return false;
    const tab = getActiveTab();
    if (tab && !deps.usesSource(tab) && !deps.usesSplit(tab) && tab.dirty) syncActiveTabContent();
    return true;
  }

  function committedMarkdown(): string {
    if (!prepareDocument()) throw new Error("请先完成当前编辑");
    return getCurrentMarkdown();
  }

  // 草稿和外部重载前的备份要包含尚未应用的正文内编辑，不能提前关闭输入框。
  function draftMarkdown(): string {
    if (deps.usesSource() || deps.getPendingSplit()?.side === 1 || !blueEd.hasPendingRawHtmlEdit())
      return getCurrentMarkdown();
    const { state, view } = blueEd.editor;
    const copy = state.tr;
    state.doc.descendants((node, pos) => {
      if (node.type.name === "rawHtmlBlock") {
        const block = view.nodeDOM(pos);
        if (!(block instanceof HTMLElement) || !block.classList.contains("is-editing")) return;
        const input = block.querySelector<HTMLTextAreaElement>(
          ":scope > .raw-html-editor > textarea.raw-html-source",
        );
        if (input) copy.setNodeMarkup(pos, undefined, { ...node.attrs, raw: input.value });
        return;
      }
      if (node.type.name === "mdxBlock") {
        const block = view.nodeDOM(pos);
        if (!(block instanceof HTMLElement) || !block.classList.contains("is-editing")) return;
        const input = block.querySelector<HTMLTextAreaElement>(
          ":scope > .mdx-editor > textarea.mdx-source",
        );
        if (input) copy.setNodeMarkup(pos, undefined, { ...node.attrs, raw: input.value });
      }
    });
    blueEd.includeMathDraft(copy);
    return editorJsonToMarkdown(copy.doc.toJSON());
  }

  function syncActiveTabContent(): void {
    const active = getActiveTab();
    if (!active || !deps.flushSplit()) return;
    const content = getCurrentMarkdown();
    if (
      !active.largeFileMode &&
      !hasPendingHtml(active) &&
      isLargeDocument(content, active.diskBytes)
    )
      deps.enterLarge(active, content, deps.usesSource(active) ? primarySource : undefined);
    if (
      !deps.usesSource(active) &&
      !active.savedDoc &&
      active.dirty &&
      content === active.savedContent &&
      !hasPendingHtml(active)
    ) {
      active.content = content;
      deps.reconcileEdit(active, true);
      renderTabBar();
    }
    active.currentDoc =
      deps.usesSource() || deps.isRightOnly() ? undefined : blueEd.editor.state.doc;
    syncTabSnapshot(getTabs(), getActiveTabId(), () => ({
      content,
      scrollTop: (deps.usesSource() ? primarySource : richScroll).scrollTop,
    }));
  }

  function renderTabBar(): void {
    flushReactUpdate(() => {
      notifyTabsChanged();
    });
    const active = getActiveTab();
    if (active) {
      const pending = active.dirty || active.missingOnDisk;
      document.title = `${active.title}${pending ? " •" : ""} — ${APP_NAME}`;
    }
  }

  function forgetTree(tab: DocTab) {
    tab.savedDoc = tab.currentDoc = tab.editorLoadedDoc = tab.editorLoadedSource = undefined;
  }

  function releaseTab(tab: DocTab) {
    cache.delete(tab.id);
    forgetTree(tab);
    invalidateExternalReload(tab);
    deps.stopAuto(tab);
  }

  function cacheable(tab: DocTab) {
    return (
      !deps.usesSource(tab) &&
      !tab.dirty &&
      !tab.recoveredFromDraft &&
      !tab.externalBlocked &&
      !tab.externalChange &&
      !isExternalProbePending(tab) &&
      !tab.missingOnDisk &&
      !tab.fileBusy &&
      !tab.writing &&
      !tab.saveQueue &&
      !hasPendingHtml(tab) &&
      tab.content === tab.savedContent
    );
  }

  function rememberTab(tab: DocTab) {
    const doc = blueEd.editor.state.doc;
    if (
      cacheable(tab) &&
      tab.editorLoadedDoc === doc &&
      tab.editorLoadedSource === tab.content &&
      (tab.savedDoc === doc || (original?.doc === doc && original.markdown === tab.content))
    ) {
      cache.set(tab.id, {
        doc,
        path: tab.path,
        markdown: tab.content,
        fingerprint: tab.diskFingerprint ?? null,
        soft: deps.getSoftLineBreaks(),
        revision: tab.editRevision,
      });
    }
  }

  function clearView() {
    loadEpoch++;
    mountedTab = null;
    lastSource = null;
    original = undefined;
    restoredSources = new WeakMap();
    deps.bus.emit("view:cleared");
  }

  function writeSource(src: HTMLTextAreaElement, text: string) {
    if (src.value === text) return;
    src.value = text;
    markSourceChanged(src);
  }

  function displayMode(tab: DocTab) {
    const source = deps.usesSource(tab);
    const split = deps.usesSplit(tab);
    setDisplayModeState({ displaySource: source, displaySplit: split });
    richScroll.classList.toggle("hidden", source);
    primarySource.classList.toggle("hidden", !source);
    $("split-pane").classList.toggle("hidden", !split);
    $("split-resizer").hidden = !split;
    deps.updateSplitControls();
    applyShowReadingTime(getSettings().showReadingTime !== false);
  }

  function recoverSwitch(token: number): void {
    const { tabs, activeTabId, isClosingWindow } = tabsStore.getState();
    if (token !== activationSeq || activeTabId || !tabs.length || isClosingWindow || isComposing())
      return;
    activateTab(tabs[Math.min(switchNeighbor, tabs.length - 1)].id);
  }

  /** 活动页被移除、下一目标页尚未挂载（等弹窗或等帧）时的过渡隔离，避免输入落入无归属的旧内容 */
  function isolateEditorDuringSwitch(): void {
    activationSeq++;
    setActiveTabId("");
    clearView();
    blueEd.suspendDocument();
    if (blueEd.editor.isEditable) blueEd.editor.setEditable(false, false);
    primarySource.readOnly = true;
    splitSource.readOnly = true;
    for (const src of [primarySource, splitSource]) {
      writeSource(src, "");
      src.setSelectionRange(0, 0);
      src.scrollTop = 0;
    }
    renderTabBar();
  }

  function showActiveTab(
    tab: DocTab,
    scrollTop: number,
    preserve = false,
    sizeHint?: number,
    loadedMs?: number,
  ) {
    // 过渡隔离后重新挂载真实文档时恢复可编辑状态（不触发 update 回调，避免误记一次编辑）
    if (!blueEd.editor.isEditable) blueEd.editor.setEditable(true, false);
    primarySource.readOnly = false;
    splitSource.readOnly = false;
    if (!tab.largeFileMode && !tab.complexChoice) {
      const complexity = tabComplexity(tab);
      if (complexity?.isComplex) {
        // 没经过询问就挂载（恢复会话、退出保存等）时安静采用普通源码视图，绝不误开大文件模式
        tab.complexChoice = "source";
        if (!getViewState().sourceMode) tab.viewMode = "source";
        tab.deferSplitPreview = true;
      }
    }
    if (tab.largeFileMode) invalidatePublish();
    const hit = cache.get(tab.id);
    cache.delete(tab.id);
    displayMode(tab);
    if (!preserve) {
      // 换稿先改成不同的值，隔离同文和空稿的原生撤销记录。
      for (const src of [primarySource, splitSource]) {
        if (!src.value) writeSource(src, " ");
        writeSource(src, "");
        src.setSelectionRange(0, 0);
        src.scrollTop = 0;
      }
    }
    if (deps.usesSource(tab)) {
      blueEd.suspendDocument();
      writeSource(primarySource, tab.content);
      if (!preserve) primarySource.setSelectionRange(0, 0);
      primarySource.scrollTop = scrollTop;
      setStatusMetrics({ perfText: "源码模式" });
    } else {
      const cached =
        hit &&
        cacheable(tab) &&
        hit.path === tab.path &&
        hit.fingerprint === (tab.diskFingerprint ?? null) &&
        hit.revision === tab.editRevision &&
        hit.markdown === tab.content &&
        hit.soft === deps.getSoftLineBreaks() &&
        hit.doc.type.schema === blueEd.editor.schema
          ? hit.doc
          : undefined;
      if (loadedMs !== undefined) recordLoadedSource(tab.content);
      setStatusMetrics({
        perfText: `渲染 ${loadedMs ?? loadRichText(tab.content, scrollTop, cached)} ms`,
      });
    }
    if (tab.largeFileMode && !tab.notified) {
      tab.notified = true;
      const mb = Math.max(tab.diskBytes ?? 0, sizeHint ?? utf8Bytes(tab.content)) / 1e6;
      if (!tab.externalBlocked)
        deps.showToast(`文件较大（${mb.toFixed(1)} MB），已用源码打开，可直接编辑，请手动保存`);
    }
    renderTabBar();
    deps.bus.emit("tab:shown", { tab });
    mountedTab = tab;
  }

  async function activateHeavyNow(
    tab: DocTab,
    opts: ActivateTabOpts,
    token: number,
  ): Promise<void> {
    const release = deps.holdDocLoading();
    try {
      // 先亮出轻加载提示并让出一帧，确保界面真实画出来后再执行同步解析挂载
      await deps.waitForNextPaint();
      if (
        token !== activationSeq ||
        !getTabs().includes(tab) ||
        tabsStore.getState().isClosingWindow ||
        (opts.canOpen && !opts.canOpen())
      )
        return;
      activateTab(tab.id, { ...opts, token, skipHeavyGate: true });
    } finally {
      release();
      if (!getTabs().includes(tab)) recoverSwitch(token);
    }
  }

  /** 交互式激活：需要时先温和询问复杂文档打开方式、再为重文档让出一帧 */
  async function activateTabInteractive(id: string, opts?: ActivateTabOpts): Promise<boolean> {
    const tab = getTabs().find((t) => t.id === id);
    if (!tab) return false;
    const token = opts?.token ?? ++activationSeq;
    if (token !== activationSeq) return false;
    const ownerId = opts?.ownerId ?? getActiveTabId();
    const passOpts: ActivateTabOpts = { ...opts, token, ownerId };
    if (!opts?.forExit && deps.needsComplexPrompt(tab)) {
      const choice = await deps.chooseComplexityOnce(tab);
      if (
        token !== activationSeq ||
        !getTabs().includes(tab) ||
        tabsStore.getState().isClosingWindow ||
        (opts?.canOpen && !opts.canOpen())
      )
        return false;
      applyComplexityChoice(tab, choice);
    }
    if (token !== activationSeq) return false;
    if (getActiveTabId() === id) return true;
    if (isComposing()) {
      deps.showToast("请先完成输入");
      return false;
    }
    if (opts?.canOpen && !opts.canOpen()) return false;
    if (!opts?.forExit && !deps.usesSource(tab) && isHeavyRichMount(tab)) {
      // 同一激活意图已在等待挂载时直接复用；新的激活意图（新令牌）会作废旧等待并重新排队
      if (heavyActivations.get(tab.id) === token) return getActiveTab()?.id === id;
      heavyActivations.set(tab.id, token);
      try {
        await activateHeavyNow(tab, passOpts, token);
      } finally {
        if (heavyActivations.get(tab.id) === token) heavyActivations.delete(tab.id);
      }
      return token === activationSeq && getActiveTab()?.id === id;
    }
    activateTab(id, passOpts);
    return getActiveTab()?.id === id;
  }

  function activateTab(id: string, opts?: ActivateTabOpts): void {
    const token = opts?.token ?? ++activationSeq;
    if (token !== activationSeq) return;
    if (opts?.canOpen && !opts.canOpen()) return;
    const { tabs, activeTabId, isClosingWindow } = tabsStore.getState();
    if (activeTabId === id || (isClosingWindow && !opts?.forExit)) return;
    if (isComposing()) {
      deps.showToast("请先完成输入");
      return;
    }
    const tab = tabs.find((t) => t.id === id);
    const previous = getActiveTab();
    if (!tab) return;
    const ownerId = opts?.ownerId ?? activeTabId;
    const passOpts: ActivateTabOpts = { ...opts, token, ownerId };
    if (!opts?.forExit && deps.needsComplexPrompt(tab)) {
      void deps.chooseComplexityOnce(tab).then((choice) => {
        if (
          token !== activationSeq ||
          !getTabs().includes(tab) ||
          tabsStore.getState().isClosingWindow ||
          (opts?.canOpen && !opts.canOpen())
        ) {
          recoverSwitch(token);
          return;
        }
        applyComplexityChoice(tab, choice);
        activateTab(tab.id, passOpts);
      });
      return;
    }
    if (!opts?.forExit && !opts?.skipHeavyGate && !deps.usesSource(tab) && isHeavyRichMount(tab)) {
      if (heavyActivations.get(tab.id) === token) return;
      heavyActivations.set(tab.id, token);
      void activateHeavyNow(tab, passOpts, token).finally(() => {
        if (heavyActivations.get(tab.id) === token) heavyActivations.delete(tab.id);
      });
      return;
    }
    // 等待前后活动页归属没有变化才允许跳过同步；期间只要被其他活动页接管过就必须正常同步
    const skipSync = !!opts?.skipSync && activeTabId === ownerId;
    if (previous && !skipSync) {
      if (!commitHtml() || !deps.flushSplit()) return;
      syncActiveTabContent();
      rememberTab(previous);
      if (!isClosingWindow) deps.triggerAuto(previous);
      invalidateExternalReload(previous);
      forgetTree(previous);
    }
    invalidateExternalReload(tab);
    clearView();
    setActiveTabId(id);
    try {
      showActiveTab(tab, tab.scrollTop ?? 0);
    } catch {
      forgetTree(tab);
      clearView();
      setActiveTabId(previous?.id ?? "");
      if (previous) showActiveTab(previous, previous.scrollTop ?? 0);
      else renderTabBar();
      deps.showToast("文档加载失败，已保留原稿");
      return;
    }
    while (cache.size > 3) cache.delete(cache.keys().next().value!);
    if (tab.path) {
      if (hasDecodingErrors(tab)) {
        deps.showToast("原文件包含无法完整识别的字节，已暂停自动保存。建议另存为新文件。");
      } else if (tab.encoding !== "utf8") {
        deps.showToast("为保留原文件编码，已暂停自动保存。手动保存时可确认转换。");
      }
      if (hasWorkspaceDir()) highlightCurrentInTree();
      probeTabOnActivate(tab);
    }
    deps.bus.emit("session:changed");
  }

  function appendTab(opts: AppendTabOptions): DocTab {
    const { tab, existed } = appendTabRecord(opts);
    if (!existed) retainWatch(tab.path);
    return tab;
  }

  function createTab(opts: AppendTabOptions): DocTab {
    if (isComposing() || tabsStore.getState().isClosingWindow) {
      deps.showToast("请先完成当前操作");
      return getActiveTab()!;
    }
    const tab = appendTab(opts);
    activateTab(tab.id);
    return tab;
  }

  function watchClose(tab: DocTab) {
    let revision = tab.editRevision;
    const wasMissing = Boolean(tab.missingOnDisk);
    const externalSeq = tab.externalEventSeq;
    return {
      changed: () =>
        revision !== tab.editRevision ||
        (!wasMissing && !!tab.missingOnDisk) ||
        externalSeq !== tab.externalEventSeq,
      commit: () => {
        if (getActiveTab() === tab && !commitHtml()) return false;
        // 提交表单也会触发编辑回调，只接受这次同步修改。
        revision = tab.editRevision;
        return true;
      },
    };
  }

  async function saveBeforeClose(tab: DocTab) {
    if (!hasPendingHtml(tab) && deps.canAutoSave(tab)) await deps.enqueueSave(tab, "auto-close");
  }

  async function confirmClose(
    tab: DocTab,
    guard = watchClose(tab),
  ): Promise<"saved" | "discard" | "cancel"> {
    const { changed } = guard;
    let discard = false;
    const edited = tab.dirty || hasPendingHtml(tab);
    if (edited || tab.missingOnDisk) {
      if (
        edited &&
        !tab.missingOnDisk &&
        !tab.path &&
        !hasWorkspaceDir() &&
        !bridge.isFsApiSupported()
      ) {
        const choice = await showConfirmDialog({
          title: "关闭未导出的文档？",
          message: `文档「${tab.title}」还有未保存的改动。当前浏览器不支持直接保存本地文件，如需保留请先取消并通过「发布 / 导出」导出，或连接云端仓库。\n${tab.content.trim().slice(0, 60)}`,
          primaryText: "放弃并关闭",
          cancelText: "取消",
          danger: true,
        });
        if (choice !== "primary" || changed()) return "cancel";
        discard = true;
      } else {
        const removedOnly = !edited && Boolean(tab.missingOnDisk);
        const choice = await showConfirmDialog({
          title: removedOnly ? "重新保存已移除的文件？" : "保存未完成的修改？",
          message: removedOnly
            ? `原文件「${tab.title}」已从磁盘移除，是否重新保存？`
            : `文档「${tab.title}」还有未保存的改动，关闭前要保存吗？${tab.path ? "" : `\n${tab.content.trim().slice(0, 60)}`}`,
          primaryText: "保存并关闭",
          secondaryText: removedOnly ? "直接关闭" : "不保存直接关闭",
          cancelText: "取消",
        });
        if (choice === "cancel" || changed()) return "cancel";
        discard = choice === "secondary";
        if (!discard) {
          if (!guard.commit()) return "cancel";
          // 保存后台标签时，保留当前标签尚待确认的表单。
          if (!blueEd.hasPendingRawHtmlEdit()) activateTab(tab.id, { forExit: true });
          if (
            !(await deps.enqueueSave(tab, "manual")) ||
            changed() ||
            tab.dirty ||
            tab.missingOnDisk ||
            hasPendingHtml(tab)
          )
            return "cancel";
        }
      }
    }
    while (tab.pendingFinalSnapshot) {
      const pending = tab.pendingFinalSnapshot;
      try {
        await deps.finishSnapshot(tab);
      } catch {
        if (changed()) return "cancel";
        const choice = await showConfirmDialog({
          title: "时光机留档失败",
          message: `「${tab.title}」上次写入的正文未能存入时光机。跳过留档不会改动磁盘文件。`,
          primaryText: "重试留档",
          secondaryText: "不留档继续关闭",
          cancelText: "取消",
        });
        if (choice === "cancel" || changed()) return "cancel";
        if (choice === "secondary" && tab.pendingFinalSnapshot === pending)
          tab.pendingFinalSnapshot = null;
      }
    }
    if (changed()) return "cancel";
    return discard ? "discard" : "saved";
  }

  function releaseStandaloneIfUnused(path: string | null): void {
    if (path && bridge.isStandaloneFilePath(path) && !getTabs().some((t) => t.path === path)) {
      bridge.unregisterStandaloneFile(path);
    }
  }

  function removeTab(tab: DocTab) {
    const id = tab.id;
    const wasActive = getActiveTabId() === id;
    const removed = removeTabById(id);
    if (!removed) return;
    releaseTab(tab);
    deps.clearTabDraft(tab);
    void releaseWatch(tab.path);
    releaseStandaloneIfUnused(tab.path);
    // 原活动页已移除，下一目标页真正挂载前先隔离编辑器，避免输入落入无归属的旧内容
    if (wasActive) isolateEditorDuringSwitch();
    const remaining = getTabs();
    if (!remaining.length) {
      createTab({ title: "未命名.md", content: "" });
      return;
    }
    if (wasActive) {
      switchNeighbor = Math.max(0, removed.index - 1);
      activateTab(remaining[switchNeighbor].id, { skipSync: true });
    } else {
      renderTabBar();
      deps.bus.emit("session:changed");
    }
  }

  async function closeTab(id: string): Promise<void> {
    const { tabs, closingTab, isClosingWindow, fileChanges } = tabsStore.getState();
    const tab = tabs.find((t) => t.id === id);
    if (isComposing()) {
      deps.showToast("请先完成输入");
      return;
    }
    if (
      !tab ||
      !canCloseTabNow({
        isClosingWindow,
        hasClosingTab: Boolean(closingTab),
        fileChanges,
        isComposing: false,
      }) ||
      (tab === getActiveTab() && !deps.flushSplit())
    )
      return;
    const guard = watchClose(tab);
    const { changed } = guard;
    setClosingTab(tab);
    deps.stopAuto(tab);
    try {
      if (!(await blueEd.waitForImages())) return deps.showToast("图片未插入，已取消关闭");
      if (getActiveTab() === tab) syncActiveTabContent();
      await tab.saveQueue;
      if (!getTabs().includes(tab) || changed()) return;
      await saveBeforeClose(tab);
      if (changed()) return;
      const choice = await confirmClose(tab, guard);
      if (choice === "cancel") return;
      // 只允许丢弃用户明确放弃的那一版，等待保存和留档时的新输入必须保留。
      if (
        changed() ||
        (choice !== "discard" && (tab.dirty || tab.missingOnDisk || hasPendingHtml(tab))) ||
        (getActiveTab() === tab && (deps.isRawComposing() || blueEd.editor.view.composing))
      ) {
        return deps.showToast("文档刚刚发生变化，已取消关闭");
      }
      if (choice === "discard" && tab === getActiveTab()) blueEd.cancelPendingRawHtmlEdits();
      removeTab(tab);
    } catch {
      deps.showToast("没能完成保存，已取消关闭");
    } finally {
      setClosingTab(null);
      if (getTabs().includes(tab)) deps.scheduleAuto(tab);
    }
  }

  function dropPendingTab(tab: DocTab) {
    if (!removeTabById(tab.id)) return;
    releaseTab(tab);
    void releaseWatch(tab.path);
    releaseStandaloneIfUnused(tab.path);
    renderTabBar();
  }

  async function openFileByPath(
    filePath: string,
    canOpen?: () => boolean,
    notFoundText?: string,
  ): Promise<DocTab | null> {
    // 只有最后一次打开失败时才能接回尚未完成的相邻页切换。
    let openToken = ++activationSeq;
    try {
      if (tabsStore.getState().isClosingWindow || isComposing() || (canOpen && !canOpen()))
        return null;
      const existing = getTabs().find((tab) => isSamePath(tab.path, filePath));
      if (existing) {
        const ok = await activateTabInteractive(existing.id, { canOpen, token: openToken });
        return ok ? existing : null;
      }
      const res = checkedFile(await deps.withDocLoadingDelay(() => bridge.readTextFile(filePath)));
      if (
        tabsStore.getState().isClosingWindow ||
        isComposing() ||
        (canOpen && !canOpen()) ||
        !prepareDocument()
      )
        return null;
      // 读盘期间文件可能已被其它入口打开
      const appeared = getTabs().find((t) => isSamePath(t.path, res.path));
      if (appeared) {
        openToken = ++activationSeq;
        const ok = await activateTabInteractive(appeared.id, { canOpen, token: openToken });
        return ok ? appeared : null;
      }
      const tab = appendTab({ ...res, title: res.name });
      if (deps.needsComplexPrompt(tab)) {
        openToken = ++activationSeq;
        const choice = await deps.chooseComplexityOnce(tab);
        if (
          openToken !== activationSeq ||
          !getTabs().includes(tab) ||
          tabsStore.getState().isClosingWindow ||
          isComposing() ||
          (canOpen && !canOpen())
        ) {
          if (getTabs().includes(tab) && getActiveTab() !== tab) dropPendingTab(tab);
          return null;
        }
        applyComplexityChoice(tab, choice);
      }
      if (!prepareDocument()) {
        if (getTabs().includes(tab) && getActiveTab() !== tab) dropPendingTab(tab);
        return null;
      }
      openToken = ++activationSeq;
      let activated: boolean;
      if (!deps.usesSource(tab) && isHeavyRichMount(tab)) {
        activated = await activateTabInteractive(tab.id, { canOpen, token: openToken });
      } else {
        activateTab(tab.id, { canOpen, token: openToken });
        activated = getActiveTab() === tab;
      }
      if (!activated && getTabs().includes(tab) && getActiveTab() !== tab) dropPendingTab(tab);
      return getActiveTab() === tab ? tab : null;
    } catch (err) {
      if (canOpen && errorCode(err) === "TOO_LARGE") throw err;
      if (notFoundText)
        deps.showToast(errorCode(err) === "TOO_LARGE" ? errorText(err) : notFoundText);
      else if (!canOpen) deps.showToast(`打开失败：${errorText(err)}`);
      return null;
    } finally {
      recoverSwitch(openToken);
    }
  }

  // ---------- 其他高频动作 ----------
  function runCnTypography(): void {
    if (isComposing()) {
      deps.showToast("请先完成输入");
      return;
    }
    if (deps.isLargeFile()) {
      deps.showToast(singleSourceTip);
      return;
    }
    if (deps.usesSource()) {
      deps.showToast("请切回所见即所得模式执行可撤销排版修正");
      return;
    }
    const count = applyCnTypographyToEditor(blueEd.editor);
    deps.showToast(
      count ? `中文排版修正完成：${count} 处（可按 Ctrl+Z 撤销）` : "当前排版已很规范，无需修正",
    );
  }

  /** 写入剪贴板并给出结果提示，失败时不再静默吞掉 */
  async function copyTextToClipboard(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      deps.showToast("已复制选区为 Markdown 源码");
    } catch (err) {
      console.error("写入剪贴板失败：", err);
      deps.showToast("复制失败，请检查剪贴板权限后重试");
    }
  }

  async function copySelectionAsMarkdown(): Promise<void> {
    const src = selectionSource();
    if (src) {
      const selected = src.value.slice(src.selectionStart, src.selectionEnd);
      if (!selected) return;
      await copyTextToClipboard(selected);
      return;
    }
    const { from, to, empty } = blueEd.editor.state.selection;
    if (empty) return;
    const slice = blueEd.editor.state.doc.slice(from, to);
    const nodes = slice.content.toJSON() as unknown[];
    // 选区落在单个段落内部时 slice 里只有行内节点，补一层段落才能被 Markdown 序列化器识别
    const content = slice.content.firstChild?.isInline
      ? [{ type: "paragraph", content: nodes }]
      : nodes;
    const md = editorJsonToMarkdown({ type: "doc", content: content as never });
    if (md.trim()) await copyTextToClipboard(md.trimEnd());
  }

  async function refreshRecentWorkspaces(): Promise<void> {
    const list = await bridge.listRecentWorkspaces().catch(() => []);
    setRecentWorkspaces(list);
  }

  async function openWorkspaceFolder(
    dir: string,
    { persist }: { persist: boolean },
  ): Promise<void> {
    deps.toggleSidebar(true, persist);
    deps.switchSidebarPane("files", { persist, autoFocus: false });
    await setWorkspaceDir(dir);
    void refreshRecentWorkspaces();
  }

  function closeCurrentFolder(): void {
    const hadWorkspace = hasWorkspaceDir();
    closeWorkspaceDir();
    void refreshRecentWorkspaces();
    const fsSupported = bridge.isFsApiSupported();
    deps.showToast(
      fsSupported
        ? hadWorkspace
          ? "已关闭当前文件夹"
          : "当前未打开文件夹"
        : hadWorkspace
          ? "已关闭当前工作区"
          : "当前未打开工作区",
    );
  }

  async function pickAndOpenFolder(): Promise<void> {
    if (!bridge.isFsApiSupported()) {
      deps.showToast("当前浏览器不支持本地文件夹访问，请使用桌面版 Chrome 或 Edge");
      return;
    }
    try {
      const dir = await bridge.pickFolder();
      if (dir) await openWorkspaceFolder(dir, { persist: false });
    } catch (err) {
      deps.showToast(`打开文件夹失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function createBrowserWorkspaceDialog(): Promise<void> {
    const name = await showInputDialog({
      title: "创建工作区",
      label: "工作区名称（保存在当前浏览器中，编辑后实时保存）",
      value: "我的工作区",
      placeholder: "例如：日常笔记、写作项目",
      validate: (val) => (val.trim() ? null : "请输入工作区名称"),
    });
    if (name === null) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    try {
      const meta = await bridge.createBrowserWorkspace(trimmed);
      await openWorkspaceFolder(meta.rootPath, { persist: false });
      deps.showToast(`已创建工作区「${meta.name}」`);
    } catch (err) {
      deps.showToast(`创建工作区失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function openWelcomeWorkspace(): Promise<void> {
    try {
      const meta = await bridge.ensureWelcomeBrowserWorkspace();
      await openWorkspaceFolder(meta.rootPath, { persist: false });
      deps.toggleSidebar(true, false);
      deps.switchSidebarPane("files", { persist: false, autoFocus: false });
      const preferred = getWelcomePrimaryTitle();
      let opened = await openFileByPath(`${meta.rootPath}/${preferred}`).catch(() => null);
      if (!opened && preferred !== WELCOME_MD_TITLE) {
        opened = await openFileByPath(`${meta.rootPath}/${WELCOME_MD_TITLE}`).catch(() => null);
      }
      deps.showToast(t("welcome.opened", { name: meta.name }));
    } catch (err) {
      deps.showToast(
        t("welcome.openFailed", { err: err instanceof Error ? err.message : String(err) }),
      );
    }
  }

  async function exportBrowserWorkspaceToLocal(): Promise<void> {
    if (bridge.getActiveWorkspaceKind() !== "browser") {
      deps.showToast("当前不是浏览器工作区");
      return;
    }
    if (!bridge.isFsApiSupported()) {
      deps.showToast("当前浏览器不支持导出到本地文件夹，请使用桌面版 Chrome 或 Edge");
      return;
    }
    try {
      const res = await bridge.exportBrowserWorkspaceToLocalFolder();
      if (res) {
        deps.showToast(`已导出 ${res.fileCount} 个文件到本地文件夹「${res.dirName}」`);
      }
    } catch (err) {
      deps.showToast(`导出工作区失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function openCloudWorkspaceDialog(): void {
    ensureAppDialogsMounted();
    flushReactUpdate(() => {
      setCloudWorkspaceOpen(true);
    });
  }

  async function openRecentWorkspaceById(id: string): Promise<void> {
    try {
      const root = await bridge.openRecentWorkspace(id);
      if (!root) {
        deps.showToast("未获得文件夹读写权限，无法切换到该工作区");
        return;
      }
      await openWorkspaceFolder(root, { persist: false });
      const ws = bridge.getActiveWorkspace();
      if (ws?.readOnly) {
        deps.showToast(`已以只读模式打开「${ws.name}」`);
      }
    } catch (err) {
      void refreshRecentWorkspaces();
      deps.showToast(`切换工作区失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function removeRecentWorkspaceById(id: string): Promise<void> {
    const target = workspaceStore.getState().recentWorkspaces.find((item) => item.id === id);
    if (target?.kind === "browser") {
      const choice = await showConfirmDialog({
        title: `删除工作区「${target.name}」？`,
        message:
          "该工作区保存在当前浏览器中，删除后其中的文档、图片与历史快照将永久清空且无法恢复。建议重要内容先导出备份。",
        primaryText: "确认删除",
        cancelText: "取消",
        danger: true,
      });
      if (choice !== "primary") return;
      if (bridge.getActiveWorkspace()?.id === id) {
        closeWorkspaceDir();
      }
    }
    await bridge.removeRecentWorkspace(id);
    if (workspaceStore.getState().pendingWorkspace?.id === id) {
      clearPendingWorkspace();
    }
    await refreshRecentWorkspaces();
  }

  return {
    getActivationSeq: () => activationSeq,
    bumpActivationSeq: () => ++activationSeq,
    getLoadEpoch: () => loadEpoch,
    getMountedTab: () => mountedTab,
    getOriginal: () => original,
    setOriginal: (next: { doc: PMNode; markdown: string } | undefined) => {
      original = next;
    },
    getRestoredSources: () => restoredSources,
    setLastSource: (src: HTMLTextAreaElement | null) => {
      lastSource = src;
    },
    cacheDelete: (tabId: string) => cache.delete(tabId),
    cacheClear: () => cache.clear(),
    recordLoadedSource,
    loadRichText,
    rememberSource,
    currentSource,
    selectionSource,
    capturePlace,
    getCurrentMarkdown,
    hasDecodingErrors,
    hasPendingHtml,
    commitHtml,
    isComposing,
    prepareDocument,
    committedMarkdown,
    draftMarkdown,
    syncActiveTabContent,
    renderTabBar,
    forgetTree,
    releaseTab,
    clearView,
    writeSource,
    displayMode,
    isolateEditorDuringSwitch,
    showActiveTab,
    activateTabInteractive,
    activateTab,
    appendTab,
    createTab,
    watchClose,
    saveBeforeClose,
    confirmClose,
    closeTab,
    openFileByPath,
    runCnTypography,
    copySelectionAsMarkdown,
    refreshRecentWorkspaces,
    openWorkspaceFolder,
    closeCurrentFolder,
    pickAndOpenFolder,
    createBrowserWorkspaceDialog,
    openWelcomeWorkspace,
    exportBrowserWorkspaceToLocal,
    openCloudWorkspaceDialog,
    openRecentWorkspaceById,
    removeRecentWorkspaceById,
  };
}
