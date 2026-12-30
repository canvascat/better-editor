// Blue Editor 主控入口：总装各控制器与 UI 模块并执行启动流程

import "katex/dist/katex.min.css";
import "./styles/themes.css";
import "./styles/shadcn.css";
import "./styles/app.css";

import { bindAppEvents } from "./app/bindAppEvents";
import { createDocLinksController } from "./app/docLinks";
import { createDocLoadingController } from "./app/docLoading";
import { createOutlineDockController } from "./app/outlineDockController";
import {
  buildAppShellCommandHandlers,
  buildFindCmdDeps,
  buildHelpDialogDeps,
  createAppCommands,
} from "./app/registerCommands";
import { createSaveController } from "./app/saveController";
import { createSplitModeController } from "./app/splitModeController";
import { createStageLayoutController } from "./app/stageLayout";
import { createStartupRestoreController } from "./app/startupRestore";
import { createTabController, lineStarts } from "./app/tabController";
import { applyPlatformClasses, createTypographyController } from "./app/typographyPrefs";
import { mountWebMcpBridge } from "./app/webMcpBridge";
import { createWindowSyncController } from "./app/windowSync";
import { setAppShellHandlers } from "./components/appShellHandlers";
import { mountApp, unmountApp } from "./components/mountApp";
import { createEventBus, type AppEventMap } from "./core/eventBus";
import { createBlueEditor } from "./editor/createEditor";
import { refreshLineBreakDisplay } from "./editor/extensions";
import { normalizeLocalePreference, onLocaleChange, setLocale, t } from "./i18n";
import { bridge, wasSettingsLoadFailed } from "./services/bridge";
import { matchSourceBlocks } from "./services/markdown";
import { initPwaUpdater } from "./services/updater";
import {
  DEFAULT_EDITOR_FONT_SIZE,
  DEFAULT_EDITOR_LINE_HEIGHT,
  DEFAULT_EDITOR_WIDTH,
  formatFontSizeLabel,
  getActiveTab,
  getActiveTabId,
  getSettings,
  getTabs,
  getViewState,
  hasOpenModalDialog,
  hydrateSettings,
  notifyTabsChanged,
  patchSettings,
  removeTabById,
  setSessionOwner,
  settingsStore,
  tabsStore,
  type DocTab,
} from "./store";
import { showConfirmDialog, showInputDialog } from "./ui/dialogs";
import { $ } from "./ui/dom";
import {
  handleExternalPrimaryAction,
  ignoreExternalChange,
  initExternalSync,
  onDesktopFileEvent,
  refreshExternalBanner,
  refreshReferencedWatches,
  releaseWatch,
  retainWatch,
  setExternalBannerReactMode,
  showExternalConflictDiff,
  type ExternalSyncDeps,
} from "./ui/externalSync";
import {
  disposeFileTree,
  getWorkspaceDir,
  hasWorkspaceDir,
  initFileTree,
  invalidateAssetParent,
  openPendingWorkspaceRestoreDialog,
  refreshFileTree,
  requestSilentTreeRefresh,
  setWorkspaceDir,
  type FileTreeDeps,
} from "./ui/fileTree";
import {
  initFindAndCmd,
  openCmdPalette,
  resetFindHits,
  revealSearchHit,
  selectSourceRange,
} from "./ui/findAndCmd";
import { initHelpDialog, openHelpDialog } from "./ui/helpDialog";
import { initHistoryDialog, invalidateHistoryDialog } from "./ui/historyDialog";
import { createImmersivePeek, type PeekTarget } from "./ui/immersivePeek";
import { clearJumpFlash } from "./ui/jumpFlash";
import { errorText, isLargeDocument } from "./ui/largeFile";
import { initLaunchQueue } from "./ui/launchQueue";
import { showAppToast } from "./components/ui/toast";
import { initNativeFileDrop } from "./ui/nativeFileDrop";
import { initPublishDialog, invalidatePublish, openPublishDialog } from "./ui/publishDialog";
import { createSessionSaver, normalizeSession, restoreSetting } from "./ui/session";
import {
  applyShowReadingTime,
  initSettingsDialog,
  openSettingsDialog,
  setCachedAppVersion,
  syncSoftLineBreaksControls,
  type SettingsDialogDeps,
} from "./ui/settingsDialog";
import { matchesActionShortcut } from "./ui/shortcuts";
import {
  DEFAULT_SIDEBAR_WIDTH,
  isMobileDrawerViewport,
  normalizeOutlineDock,
  normalizeSidebarPane,
} from "./ui/sidebarState";
import {
  applyShowPublishButton,
  applySkin,
  bootstrapAppearance,
  initSkinEngine,
  refreshSkinUiLocale,
  sampleWindowChrome,
  setThemeMode,
  toggleLightDarkSkin,
  type SkinEngineDeps,
} from "./ui/skinEngine";
import { createSplitScroll } from "./ui/splitScroll";
import { sourcePlainText } from "./ui/tabSafety";
import {
  checkUpdatesSilently,
  fmtVer,
  handlePwaUpdateEvent,
  initUpdateDialog,
  openUpdateDialog,
} from "./ui/updateDialog";
import { getWelcomeMdxDoc, WELCOME_MDX_TITLE, WELCOME_WORKSPACE_ID } from "./ui/welcome";
import { isMdxPath } from "./utils/docExt";

// ---------- 共享状态 ----------
let settingWrite = Promise.resolve();
let settingRevision = 0;
let composing = false;
let pendingLineBreakRefresh = false;

const bus = createEventBus<AppEventMap>();
const isLargeFile = () => !!getActiveTab()?.largeFileMode;
const usesSource = (tab = getActiveTab()) =>
  !!tab?.largeFileMode || getViewState().sourceMode || tab?.viewMode === "source";
const usesSplit = (tab = getActiveTab()) =>
  !!tab && !tab.largeFileMode && !tab.deferSplitPreview && getViewState().splitOpen;

const sessionSaver = createSessionSaver(async (session) => {
  const { bootReady, isSessionOwner, settings } = settingsStore.getState();
  if (!bootReady || !isSessionOwner || settings.restoreSession !== true) return false;
  const revision = settingRevision;
  const saved = await bridge.sessionSave(session);
  if (saved && revision === settingRevision) patchSettings({ lastSession: session });
  return saved;
});

function onSessionChange(): void {
  const { bootReady, isSessionOwner, settings } = settingsStore.getState();
  if (!bootReady || !isSessionOwner || settings.restoreSession !== true) return;
  const activePath = getActiveTab()?.path;
  sessionSaver.schedule(
    normalizeSession({
      workspaceDir: getWorkspaceDir(),
      files: getTabs()
        .map((tab) => tab.path)
        .filter((p) => !bridge.isStandaloneFilePath(p)),
      activePath: bridge.isStandaloneFilePath(activePath) ? null : activePath,
    }),
  );
}

function onRestoreSessionChange(on: boolean): void {
  const revision = ++settingRevision;
  const patch = restoreSetting(on);
  patchSettings(patch);
  sessionSaver.cancel();
  settingWrite = settingWrite
    .then(async () => {
      await bridge.settingsSet(patch);
      const { bootReady, isSessionOwner } = settingsStore.getState();
      if (on && revision === settingRevision && bootReady && isSessionOwner) {
        onSessionChange();
        await sessionSaver.flush();
      }
    })
    .catch(() => showToast("没能保存会话设置，请重试"));
}

async function flushSessionSave(): Promise<void> {
  await settingWrite;
  await sessionSaver.flush();
}

function queueSettingWrite(task: () => Promise<void>): void {
  settingWrite = settingWrite.then(task);
}

function showToast(msg: string): void {
  showAppToast(msg);
}

const {
  withDocLoadingDelay,
  waitForNextPaint,
  holdDocLoading,
  needsComplexPrompt,
  chooseComplexityOnce,
} = createDocLoadingController({ usesSource });

// ---------- 挂载单一 React 根组件并初始化编辑器 ----------
mountApp();

const panes = $("panes");
const richScroll = $("wysiwyg-scroll");
const primarySource = $<HTMLTextAreaElement>("source-editor");
const splitSource = $<HTMLTextAreaElement>("split-source");
const peekHost = $("immersive-peek-host");
const peekTrigger = $("btn-peek-chapter");

function getSoftLineBreaks(): boolean {
  return getSettings().softLineBreaks !== false;
}

function isMdxEnabled(): boolean {
  return getSettings().enableMdx !== false;
}

function isTabMdx(tab = getActiveTab()): boolean {
  return isMdxEnabled() && isMdxPath(tab?.path || tab?.title);
}

const blueEd = createBlueEditor({
  getSoftLineBreaks,
  element: $("editor-mount"),
  scrollContainer: $("wysiwyg-scroll"),
  slashMenuEl: $("slash-menu"),
  tableBarEl: $("table-bar"),
  bubbleBarEl: $("bubble-bar"),
  getDocPath: () => getActiveTab()?.path || null,
  isMdx: () => isTabMdx(),
  getTabId: getActiveTabId,
  onLargePaste: (text) => handleLargePaste(text),
  onLargeCandidate(markdown, before) {
    if (!isLargeDocument(markdown)) return false;
    const tab = getActiveTab();
    const revision = tab?.editRevision;
    const epoch = getLoadEpoch();
    queueMicrotask(() => {
      if (
        !tab ||
        tab !== getActiveTab() ||
        tab.editRevision !== revision ||
        epoch !== getLoadEpoch() ||
        usesSource() ||
        before !== blueEd.editor.state.doc ||
        isComposing() ||
        hasPendingHtml(tab) ||
        tabsStore.getState().isClosingWindow
      ) {
        showToast("文档已变化，本次修改未执行，请重试");
        return;
      }
      applyLargeEdit(tab, markdown);
    });
    return true;
  },
  canInsertImage: () => {
    const { isClosingWindow, closingTab } = tabsStore.getState();
    return !isClosingWindow && !closingTab && !usesSource();
  },
  getAssetOptions: () => {
    const settings = getSettings();
    return {
      assetDirMode: settings.assetDirMode ?? "per-doc",
      assetDirName: settings.assetDirName || "assets",
      ...(settings.imageHost ? { imageHost: settings.imageHost } : {}),
    };
  },
  onSharedAsset: invalidateAssetParent,
  isTypewriter: () => getViewState().typewriterMode,
  isFocusMode: () => getViewState().focusMode,
  onChange: () => {
    const tab = getActiveTab();
    if (!tab || usesSource(tab)) return;
    recordEdit(tab, false);
  },
  onSelectionChange: () => {},
  onOpenCard: (text) => openPublishDialog("card", text),
  onOpenLink: (href) => void handleOpenLink(href),
  onToast: (message) => showToast(errorText(message)),
});

const splitScroll = createSplitScroll(
  ["wysiwyg-scroll", "source-editor", "split-source", "split-preview"].map((id) => $(id)),
  blueEd.cancelScroll,
);

// 同时清除两侧的大纲跳转高亮：DOM 侧（分屏预览标题 / 源码色带）与所见即所得编辑器内的临时装饰
function clearJumpHighlights(): void {
  clearJumpFlash();
  blueEd.clearJumpFlash();
}

// 无标题时按段落查找。源码切回后按原行号匹配，重复的段落按出现顺序找。
function resolvePeekIndex(targets: PeekTarget[]) {
  const src = currentSource();
  let current = -1;
  if (src) {
    const pos = src.selectionDirection === "backward" ? src.selectionStart : src.selectionEnd;
    const line = src.value.slice(0, pos).split("\n").length - 1;
    for (const t of targets) if (t.sourceLine <= line) current = t.index;
    return current;
  }
  const { doc, selection } = blueEd.editor.state;
  const original = getOriginal();
  if (targets.some((t) => t.headingPos == null)) {
    const lines =
      original?.doc === doc
        ? matchSourceBlocks(original.markdown, blueEd.editor.getJSON(), isTabMdx())
        : richSnapshot().blockLines;
    const byLine = new Map(lines.map((b) => [b.line, b.index]));
    const positions: number[] = [];
    const candidates: number[] = [];
    doc.forEach((node, pos, index) => {
      positions.push(pos);
      if (node.type.name === targets[0].kind && node.textContent.trim()) candidates.push(index);
    });
    for (const t of targets)
      t.headingPos ??= positions[byLine.get(t.sourceLine) ?? candidates[t.index]];
  }
  for (const t of targets)
    if (t.headingPos != null && t.headingPos <= selection.head) current = t.index;
  return current;
}

function jumpPeek(target: PeekTarget) {
  const src = currentSource();
  if (target.kind !== "heading") {
    // 无标题文档回退到普通段落：照常定位，但不触发标题高亮，与所见即所得保持一致
    clearJumpHighlights();
    if (src) {
      const pos = lineStarts(src.value)[target.sourceLine] ?? src.value.length;
      selectSourceRange(pos, pos, src);
    } else if (target.headingPos != null) {
      blueEd.scrollToPos(target.headingPos);
    }
    return;
  }
  if (!src) {
    if (target.headingPos != null) jumpToHeadingPos(target.headingPos, "pm");
    return;
  }
  const pos = lineStarts(src.value)[target.sourceLine] ?? src.value.length;
  jumpToHeadingPos(pos, "md");
}

const immersivePeek = createImmersivePeek({
  container: peekHost,
  trigger: peekTrigger,
  getMarkdown: () => getCurrentMarkdown(),
  getHeadings: () => (currentSource() ? [] : blueEd.getHeadings()),
  getCurrentTargetIndex: resolvePeekIndex,
  onJump: jumpPeek,
  matchesToggle: (e) => matchesActionShortcut(e, "toggleOutline", getSettings().customShortcuts),
});

const togglePeek = () => {
  if (!isLargeFile() && !composing && !blueEd.editor.view.composing) {
    // 分屏预览还没跟上最新编辑时，打开大纲前先同步刷新，避免按旧行号点亮错误标题
    if (!immersivePeek.isQuickMenuOpen() && usesSplit()) prepareSplitPreviewForJump();
    immersivePeek.toggleQuickMenu();
  }
};

// ---------- 组装各应用控制器 ----------
const {
  getActivationSeq,
  bumpActivationSeq,
  getLoadEpoch,
  getMountedTab,
  getOriginal,
  setOriginal,
  getRestoredSources,
  setLastSource,
  cacheDelete,
  cacheClear,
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
} = createTabController({
  bus,
  blueEd,
  richScroll,
  primarySource,
  splitSource,
  usesSource,
  usesSplit,
  isLargeFile,
  isRawComposing: () => composing,
  getSoftLineBreaks,
  flushSplit: () => flushSplit(),
  updateSplitControls: () => updateSplitControls(),
  getPendingSplit: () => getPendingSplit(),
  isRightOnly: () => isRightOnly(),
  richSnapshot: () => richSnapshot(),
  enterLarge: (tab, text, src, sizeHint) => enterLarge(tab, text, src, sizeHint),
  reconcileEdit: (tab, fromSource) => reconcileEdit(tab, fromSource),
  stopAuto: (tab) => stopAuto(tab),
  triggerAuto: (tab) => triggerAuto(tab),
  scheduleAuto: (tab) => scheduleAuto(tab),
  canAutoSave: (tab) => canAutoSave(tab),
  enqueueSave: (tab, trigger) => enqueueSave(tab, trigger),
  finishSnapshot: (tab) => finishSnapshot(tab),
  clearTabDraft: (tab) => clearTabDraft(tab),
  withDocLoadingDelay,
  holdDocLoading,
  waitForNextPaint,
  needsComplexPrompt,
  chooseComplexityOnce,
  toggleSidebar: (force, persist) => toggleSidebar(force, persist),
  switchSidebarPane: (pane, opts) => switchSidebarPane(pane, opts),
  showToast,
});

const {
  toggleImmersive,
  setImmersiveWing,
  refreshLayout,
  queueLayoutRefresh,
  bindStage,
  resetSplitRatio,
  clearObserverTimer,
} = createStageLayoutController({
  bus,
  blueEd,
  panes,
  richScroll,
  primarySource,
  splitSource,
  peekHost,
  splitScroll,
  usesSource,
  usesSplit,
  isLargeFile,
  isRawComposing: () => composing,
  currentSource,
  capturePlace,
  captureOutlineScroll: () => captureOutlineScroll(),
  syncOutlineDock: () => syncOutlineDock(),
  resetSplit: () => resetSplit(),
  setLastSource,
  showToast,
});

const {
  baseInteractionBlocked,
  syncInteractionBlocked,
  pauseWindowRecheckForHidden,
  scheduleWindowRecheck,
  wakeDeferred,
  dispose: disposeWindowSync,
} = createWindowSyncController({
  isComposing,
  isRawComposing: () => composing,
});

const {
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
  isRightOnly,
  getPendingSplit,
} = createSplitModeController({
  bus,
  blueEd,
  primarySource,
  splitSource,
  richScroll,
  splitScroll,
  immersivePeek,
  usesSource,
  usesSplit,
  isLargeFile,
  isComposing,
  isTabMdx,
  getSoftLineBreaks,
  getCurrentMarkdown,
  draftMarkdown,
  hasDecodingErrors,
  hasPendingHtml,
  prepareDocument,
  syncActiveTabContent,
  renderTabBar,
  forgetTree,
  clearView,
  writeSource,
  displayMode,
  showActiveTab,
  recordLoadedSource,
  loadRichText,
  recordEdit: (tab, fromSource) => recordEdit(tab, fromSource),
  reconcileEdit: (tab, fromSource) => reconcileEdit(tab, fromSource),
  stopAuto: (tab) => stopAuto(tab),
  clearTabDraft: (tab) => clearTabDraft(tab),
  refreshWordsAndOutline: () => refreshWordsAndOutline(),
  holdDocLoading,
  waitForNextPaint,
  cacheDelete,
  getOriginal,
  setLastSource,
  getActivationSeq,
  bumpActivationSeq,
  showToast,
});

const {
  initBootConfirmed,
  setConfirmedSidebarWidth,
  syncBootCache,
  clearBootClasses,
  setDockLayoutReady,
  captureOutlineScroll,
  toggleSidebar,
  switchSidebarPane,
  syncOutlineDock,
  setOutlineDock,
  clearMetaTimer,
  clearOutline,
  scheduleMetaRefresh,
  refreshWordsAndOutline,
  sourceHeadings,
  jumpToHeadingPos,
} = createOutlineDockController({
  bus,
  blueEd,
  primarySource,
  splitScroll,
  usesSource,
  usesSplit,
  isLargeFile,
  isComposing,
  currentSource,
  getCurrentMarkdown,
  lineStarts,
  prepareSplitPreviewForJump,
  toggleImmersive,
  queueSettingWrite,
  showToast,
});

const {
  clearTypingState,
  markTypingActivity,
  handleTypingPointerMove,
  handleWheelZoom,
  setFocusMode,
  setTypewriterMode,
  applyEditorFontSize,
  stepEditorFontSize,
  resetEditorFontSize,
  flushEditorFontSizeSave,
  applyEditorLineHeight,
  flushEditorLineHeightSave,
  applySidebarWidth,
  applyEditorWidth,
  toggleEditorFullWidth,
  resetSidebarAndEditorWidths,
  bindWidthResizers,
  bindWidthPopover,
} = createTypographyController({
  bus,
  blueEd,
  showToast,
  setConfirmedSidebarWidth,
  syncBootCache,
});

const { handleOpenLink, bindSplitPreviewLinks } = createDocLinksController({
  blueEd,
  primarySource,
  getActiveTab,
  usesSource,
  isLargeFile,
  getCurrentMarkdown,
  lineStarts,
  openFileByPath,
  showToast,
});

const {
  stopAuto,
  canAutoSave,
  triggerAuto,
  scheduleAuto,
  recordEdit,
  reconcileEdit,
  finishSnapshot,
  pauseFileChanges,
  prepareExit,
  saveActiveTab,
  enqueueSave,
  queueDraft,
  clearTabDraft,
} = createSaveController({
  bus,
  blueEd,
  primarySource,
  usesSource,
  isRawComposing: () => composing,
  isComposing,
  hasDecodingErrors,
  hasPendingHtml,
  commitHtml,
  prepareDocument,
  draftMarkdown,
  syncActiveTabContent,
  renderTabBar,
  enterLarge,
  flushSplit,
  syncSplitPane,
  refreshWordsAndOutline,
  cacheDelete,
  getLoadEpoch,
  getOriginal,
  setOriginal,
  getRestoredSources,
  activateTab,
  watchClose,
  saveBeforeClose,
  confirmClose,
  pickAndOpenFolder,
  handleDocModeChanged,
  flushEditorFontSizeSave,
  flushEditorLineHeightSave,
  flushSessionSave,
  showToast,
});

const { restoreStartup, recoverDrafts, openStandaloneFileHandles, openDroppedStandaloneFiles } =
  createStartupRestoreController({
    bus,
    sessionSaver,
    getSettingRevision: () => settingRevision,
    withDocLoadingDelay,
    appendTab,
    createTab,
    activateTabInteractive,
    openFileByPath,
    openWorkspaceFolder,
    refreshRecentWorkspaces,
    prepareDocument,
    isComposing,
    cacheDelete,
    forgetTree,
    clearView,
    showActiveTab,
    queueDraft,
    renderTabBar,
    releaseTab,
    switchSidebarPane,
    toggleSidebar,
    showToast,
  });

// ---------- 订阅领域事件总线 ----------
bus.on("jump-highlights:clear", () => clearJumpHighlights());
bus.on("layout:refresh-requested", ({ immediate }) => {
  if (immediate) refreshLayout();
  else queueLayoutRefresh();
});
bus.on("session:changed", () => onSessionChange());
bus.on("view:cleared", () => {
  clearJumpHighlights();
  invalidateHistoryDialog();
  resetSplit();
  clearMetaTimer();
  clearOutline();
});
bus.on("tab:shown", () => {
  refreshWordsAndOutline();
  syncSplitPane();
  refreshExternalBanner();
  resetFindHits();
  queueLayoutRefresh();
});
bus.on("doc:edited", ({ tab, fromSource }) => {
  markTypingActivity();
  scheduleSplit(fromSource && !usesSource(tab) ? 1 : 0);
  scheduleMetaRefresh();
});

// ---------- 软换行与 MDX 模式开关 ----------
function applyLineBreakDisplay(): void {
  const on = getSoftLineBreaks();
  syncSoftLineBreaksControls(on);
  pendingLineBreakRefresh = isComposing();
  if (pendingLineBreakRefresh || isLargeFile()) return;
  if (getActiveTabId() && (!prepareDocument() || isLargeFile())) return;
  refreshLineBreakDisplay(blueEd.editor, on);
  if (usesSplit() && usesSource()) syncSplitPane();
}

function setSoftLineBreaks(on: boolean): void {
  if (on === getSoftLineBreaks()) return;
  cacheClear();
  patchSettings({ softLineBreaks: on });
  applyLineBreakDisplay();
  void bridge.settingsSet({ softLineBreaks: on }).catch(() => showToast("没能保存设置，请重试"));
}

function handleDocModeChanged(tab: DocTab, oldPath: string | null, newPath: string): void {
  if (!isMdxEnabled() || isMdxPath(oldPath) === isMdxPath(newPath)) return;
  cacheDelete(tab.id);
  tab.currentDoc = undefined;
  tab.editorLoadedDoc = undefined;
  tab.savedDoc = undefined;
  if (getActiveTab() === tab && !tab.largeFileMode && !usesSource(tab) && !isComposing()) {
    loadRichText(tab.content, richScroll.scrollTop);
    syncSplitPane();
  }
}

function setEnableMdx(on: boolean): void {
  if (on === isMdxEnabled()) return;
  const active = getActiveTab();
  if (
    active &&
    isMdxPath(active.path || active.title) &&
    !active.largeFileMode &&
    !usesSource(active)
  ) {
    if (!prepareDocument()) return;
    active.content = getCurrentMarkdown();
  }
  cacheClear();
  patchSettings({ enableMdx: on });
  for (const tab of getTabs()) {
    if (isMdxPath(tab.path || tab.title)) {
      tab.currentDoc = undefined;
      tab.editorLoadedDoc = undefined;
      tab.savedDoc = undefined;
    }
  }
  if (active && isMdxPath(active.path || active.title)) {
    if (!active.largeFileMode && !usesSource(active) && !isComposing()) {
      loadRichText(active.content, richScroll.scrollTop);
    }
    syncSplitPane();
  }
  invalidatePublish();
  void bridge.settingsSet({ enableMdx: on }).catch(() => showToast("没能保存设置，请重试"));
}

function openMdxExampleTab(): void {
  if (!isMdxEnabled()) {
    setEnableMdx(true);
    showToast("已启用 MDX 组件支持，正在打开示例文档");
  }
  const mdxDoc = getWelcomeMdxDoc();
  const activeWs = bridge.getActiveWorkspace();
  if (activeWs?.id === WELCOME_WORKSPACE_ID) {
    const examplePath = `${activeWs.rootPath}/${mdxDoc.title}`;
    void openFileByPath(examplePath).then(async (opened) => {
      if (!opened && mdxDoc.title !== WELCOME_MDX_TITLE) {
        opened = await openFileByPath(`${activeWs.rootPath}/${WELCOME_MDX_TITLE}`).catch(
          () => null,
        );
      }
      if (!opened) createTab(mdxDoc);
    });
    return;
  }
  const existing = getTabs().find(
    (t) => !t.path && (t.title === mdxDoc.title || t.title === WELCOME_MDX_TITLE),
  );
  if (existing) {
    void activateTabInteractive(existing.id);
    return;
  }
  createTab(mdxDoc);
}

// ---------- 注册应用命令中心 ----------
const commands = createAppCommands({
  createNewTab: () => createTab({ title: "未命名.md", content: "" }),
  closeTab,
  closeActiveTab: () => closeTab(getActiveTabId()),
  activateTab: (id) => activateTab(id),
  saveActiveTab,
  openFileByPath,
  openMdxExample: openMdxExampleTab,
  pickFolder: pickAndOpenFolder,
  createBrowserWorkspace: createBrowserWorkspaceDialog,
  openWelcomeWorkspace,
  exportBrowserWorkspaceToLocal,
  openCloudWorkspace: openCloudWorkspaceDialog,
  closeFolder: closeCurrentFolder,
  openRecentWorkspace: openRecentWorkspaceById,
  removeRecentWorkspace: removeRecentWorkspaceById,
  refreshRecentWorkspaces,
  toggleSidebar,
  switchSidebarPane,
  setOutlineDock,
  toggleSplitPane,
  toggleSourceMode,
  toggleImmersive,
  togglePeek,
  setImmersiveWing,
  resetSplitRatio,
  setFocusMode,
  setTypewriterMode,
  stepEditorFontSize,
  resetEditorFontSize,
  toggleEditorFullWidth,
  resetSidebarAndEditorWidths,
  runCnTypography,
  copySelectionAsMarkdown,
  onBeforeOpenFind: () => immersivePeek.closeQuickMenu(),
});

// ---------- 初始化各 UI 对话框与面板 ----------
initPublishDialog({
  isLargeFile,
  prepare: prepareDocument,
  getSoftLineBreaks,
  isMdxEnabled,
  getMarkdown: committedMarkdown,
  getActiveTab: () => getActiveTab() ?? { title: "未命名.md", path: null },
  getSelectionText: () => {
    const src = selectionSource();
    if (src) return src.value.slice(src.selectionStart, src.selectionEnd);
    const { from, to, empty } = blueEd.editor.state.selection;
    return empty ? "" : blueEd.editor.state.doc.textBetween(from, to, "\n");
  },
  getEditorText: () =>
    usesSource() ? sourcePlainText(getCurrentMarkdown(), isTabMdx()) : blueEd.editor.getText(),
  getEditorJson: () => blueEd.editor.getJSON(),
  getEditorDom: () => blueEd.editor.view.dom as HTMLElement,
  isSourceMode: usesSource,
  getFallbackSkin: () => getSettings().skin,
  showToast,
  onRunCnTypography: runCnTypography,
});

initHistoryDialog({
  isLargeFile,
  prepare: prepareDocument,
  getActiveTab: () => getActiveTab(),
  getMarkdown: committedMarkdown,
  onRestored: (content, tabId, docPath) => {
    const tab = getActiveTab();
    if (tabsStore.getState().isClosingWindow || !tab || tab.id !== tabId || tab.path !== docPath)
      throw new Error("当前文档已切换");
    cacheDelete(tab.id);
    if (isLargeDocument(content)) {
      applyLargeEdit(tab, content);
      return;
    }
    const revision = tab.editRevision;
    resetSplit();
    if (usesSource()) {
      primarySource.focus();
      primarySource.select();
      try {
        document.execCommand?.("insertText", false, content);
      } catch {
        /* 部分浏览器不允许脚本插入文字，改用直接赋值。 */
      }
      writeSource(primarySource, content);
    } else {
      rememberSource(getCurrentMarkdown());
      blueEd.replaceMarkdownUndoable(content);
      recordLoadedSource(content);
      rememberSource(content);
      blueEd.editor.view.focus();
    }
    // 原生插入可能没有触发输入事件，避免漏记或重复计数。
    if (revision === tab.editRevision) tab.editRevision++;
    tab.content = content;
    tab.autoFailed = false;
    reconcileEdit(tab, true);
    renderTabBar();
    syncSplitPane();
    refreshWordsAndOutline();
    resetFindHits();
  },
  showToast,
  showConfirmDialog,
});

initUpdateDialog({
  withSavedDocuments: (install) => prepareExit(install),
  getSettings,
  setSettings: (patch) => {
    patchSettings(patch);
    void bridge.settingsSet(patch);
  },
  showToast,
  openSettingsAbout: () => openSettingsDialog("about"),
});

initHelpDialog(
  buildHelpDialogDeps(commands, {
    showToast,
    isFocusMode: () => getViewState().focusMode,
    isTypewriterMode: () => getViewState().typewriterMode,
  }),
);

initSkinEngine({ getSettings, patchSettings, showToast } satisfies SkinEngineDeps);

initExternalSync({
  getTabs,
  getActiveTab,
  getActiveTabId,
  renderTabBar,
  getCurrentMarkdown: draftMarkdown,
  getScrollTop: () => (usesSource() ? primarySource : richScroll).scrollTop,
  applyDiskVersion,
  onExternalInvalidated: (tab) => {
    cacheDelete(tab.id);
  },
  isLargeFile: (tab) => !!(tab as DocTab).largeFileMode,
  canReload: (tab) =>
    !tabsStore.getState().isClosingWindow &&
    !(tab as DocTab).writing &&
    (tab !== getActiveTab() || !isComposing()),
  confirmDiscard: async () =>
    (await showConfirmDialog({
      title: "放弃当前修改？",
      message:
        "加载磁盘版本会替换当前修改。当前稿是大文件时不会自动备份，要保留修改，请取消并另存为新文件。",
      primaryText: "放弃修改并加载",
      cancelText: "取消",
      danger: true,
    })) === "primary",
  showToast,
  saveActiveTab: () => saveActiveTab(false),
  isDesktop: (tab) => bridge.isLocalFilePath((tab ?? getActiveTab())?.path),
  hasPendingHtml: (tab) => hasPendingHtml(tab as DocTab),
  isInteractionBlocked: (ignoreDialogId) => syncInteractionBlocked(ignoreDialogId),
  isForegroundFocused: () => document.visibilityState === "visible" && document.hasFocus(),
  isTabMounted: (tab) => getMountedTab() === tab && getActiveTabId() === tab.id,
  getActivationSeq,
  onAutoSaveUnblocked: (tab) => {
    const target = tab as DocTab;
    if (getTabs().includes(target) && canAutoSave(target)) scheduleAuto(target);
  },
} satisfies ExternalSyncDeps);

initFileTree({
  onTabRemoved: (tab) => releaseTab(tab as DocTab),
  onFileRenamed: (tab, oldPath, newPath) => handleDocModeChanged(tab as DocTab, oldPath, newPath),
  pauseFileChanges,
  clearTabDraft: (tab) => clearTabDraft(tab as DocTab),
  onSessionChange,
  getTabs,
  getActiveTab,
  getActiveTabId,
  removeTabById: (id) => removeTabById(id)?.removed,
  notifyTabsChanged,
  activateTabFresh: (id) => {
    isolateEditorDuringSwitch();
    activateTab(id, { skipSync: true });
  },
  createTab: () => createTab({ title: "未命名.md", content: "" }),
  renderTabBar,
  refreshExternalBanner,
  openFileByPath,
  pickFolder: pickAndOpenFolder,
  createBrowserWorkspace: createBrowserWorkspaceDialog,
  openCloudWorkspace: openCloudWorkspaceDialog,
  toggleSidebar,
  switchSidebarPane,
  showToast,
  showConfirmDialog,
  retainWatch,
  releaseWatch,
  revealSearchHit: (term, line) =>
    revealSearchHit(
      term,
      line,
      usesSource() ? getCurrentMarkdown() : (getActiveTab()?.content ?? ""),
    ),
  isInteractionBlocked: () => baseInteractionBlocked(),
  onInteractionEnd: () => wakeDeferred(),
} satisfies FileTreeDeps);

initFindAndCmd(
  buildFindCmdDeps(commands, {
    getActiveSourceInput: currentSource,
    getActiveTabId,
    isMdxActive: () => isTabMdx(),
    isSourceMode: usesSource,
    isLargeFile,
    prepare: prepareDocument,
    revision: () => getActiveTab()?.editRevision,
    getEditorHost: () =>
      usesSource()
        ? {
            ...blueEd,
            getHeadings: sourceHeadings,
            scrollToPos: (pos: number) => jumpToHeadingPos(pos, "md"),
          }
        : {
            ...blueEd,
            scrollToPos: (pos: number) => jumpToHeadingPos(pos, "pm"),
          },
    getSettings,
    showToast,
    isFocusMode: () => getViewState().focusMode,
    isTypewriterMode: () => getViewState().typewriterMode,
  }),
);

initSettingsDialog({
  isLargeFile,
  onAutoSaveChange: () => getTabs().forEach((tab) => scheduleAuto(tab)),
  onSoftLineBreaksChange: setSoftLineBreaks,
  onEnableMdxChange: setEnableMdx,
  onOpenMdxExample: openMdxExampleTab,
  onFocusModeChange: setFocusMode,
  onTypewriterModeChange: setTypewriterMode,
  setImmersiveWing,
  onRestoreSessionChange,
  getSettings,
  patchSettings,
  showToast,
  getEditorFontSize: () => settingsStore.getState().editorFontSize,
  applyEditorFontSize,
  stepEditorFontSize,
  resetEditorFontSize,
  formatFontSizeLabel,
  getEditorLineHeight: () => settingsStore.getState().editorLineHeight,
  applyEditorLineHeight,
  getEditorWidth: () => settingsStore.getState().editorWidth,
  applyEditorWidth,
  getDefaultEditorWidth: () => DEFAULT_EDITOR_WIDTH,
} satisfies SettingsDialogDeps);

// ---------- 启动流程 ----------
async function bootstrap(): Promise<void> {
  sessionSaver.pause();
  const launchQueue = initLaunchQueue(async (handles) => {
    await openStandaloneFileHandles(handles);
  });
  window.addEventListener("pagehide", () => launchQueue.dispose(), { once: true });
  applyPlatformClasses();
  setAppShellHandlers(
    buildAppShellCommandHandlers(commands, {
      onExternalPrimary: handleExternalPrimaryAction,
      onExternalDiff: () => void showExternalConflictDiff(),
      onExternalIgnore: ignoreExternalChange,
      onCloudWorkspaceConnected: (meta) => {
        void openWorkspaceFolder(meta.rootPath, { persist: false }).then(() => {
          if (meta.readOnly) showToast(`已以只读模式打开「${meta.name}」`);
          else showToast(`已连接云端仓库「${meta.name}」`);
        });
      },
      onCloseMobileSidebar: () => toggleSidebar(false, false),
    }),
  );
  setExternalBannerReactMode(true);
  window.addEventListener(
    "pagehide",
    () => {
      clearObserverTimer();
      setExternalBannerReactMode(false);
      unmountApp();
    },
    { once: true },
  );
  bindAppEvents({
    commands,
    blueEd,
    richScroll,
    primarySource,
    splitSource,
    peekTrigger,
    splitScroll,
    immersivePeek,
    bindWidthResizers,
    bindWidthPopover,
    bindSplitPreviewLinks,
    usesSource,
    usesSplit,
    isLargeFile,
    isRawComposing: () => composing,
    setRawComposing: (value) => {
      composing = value;
    },
    isComposing,
    isRightOnly,
    getPendingSplit,
    cancelSplit,
    clearSplitTimers,
    flushSplit,
    prepareSplitPreviewForJump,
    syncSplitPane,
    updateSplitControls,
    enterLarge,
    reloadRight,
    handleLargePaste,
    recordEdit,
    triggerAuto,
    stopAuto,
    scheduleAuto,
    prepareDocument,
    hasPendingHtml,
    refreshWordsAndOutline,
    hasPendingLineBreakRefresh: () => pendingLineBreakRefresh,
    applyLineBreakDisplay,
    markTypingActivity,
    clearTypingState,
    handleTypingPointerMove,
    handleWheelZoom,
    flushEditorFontSizeSave,
    flushEditorLineHeightSave,
    pauseWindowRecheckForHidden,
    scheduleWindowRecheck,
    wakeDeferred,
    showToast,
  });

  const loaded = await bridge.settingsGet();
  if (wasSettingsLoadFailed()) {
    loaded.autoSave = false;
    showToast("设置读取失败，本次已暂停自动保存");
  }
  hydrateSettings(loaded);
  await setLocale(normalizeLocalePreference(loaded.locale));
  initBootConfirmed(
    normalizeOutlineDock(loaded.outlineDock),
    typeof loaded.sidebarWidth === "number"
      ? Math.round(Math.max(180, Math.min(520, loaded.sidebarWidth)))
      : DEFAULT_SIDEBAR_WIDTH,
  );
  applyLineBreakDisplay();
  const settings = getSettings();
  applyShowReadingTime(settings.showReadingTime !== false);
  setImmersiveWing(settings.immersiveWing === "desk" ? "desk" : "mist", false);
  bindStage();
  updateSplitControls();
  setSessionOwner(await bridge.sessionIsOwner().catch(() => false));
  await bootstrapAppearance();

  if (settings.sidebar === false || isMobileDrawerViewport()) toggleSidebar(false, false);
  switchSidebarPane(normalizeSidebarPane(settings.sidebarPane), {
    persist: false,
    autoFocus: false,
  });
  if (settings.focusMode) setFocusMode(true);
  if (settings.typewriterMode) setTypewriterMode(true);
  applyEditorFontSize(
    typeof settings.editorFontSize === "number"
      ? settings.editorFontSize
      : DEFAULT_EDITOR_FONT_SIZE,
    { persist: false, toast: false },
  );
  applyEditorLineHeight(
    typeof settings.editorLineHeight === "number"
      ? settings.editorLineHeight
      : DEFAULT_EDITOR_LINE_HEIGHT,
    { persist: false, toast: false },
  );
  applySidebarWidth(
    typeof settings.sidebarWidth === "number" ? settings.sidebarWidth : DEFAULT_SIDEBAR_WIDTH,
    false,
  );
  applyEditorWidth(settings.editorWidth ?? settings.editorMaxWidth ?? DEFAULT_EDITOR_WIDTH, {
    persist: false,
    fullWidth: settings.editorFullWidth === true,
  });

  const stopFileEvents = await bridge.onExternalFileChanged((ev) => void onDesktopFileEvent(ev));
  const stopDirEvents = await bridge.onExternalDirChanged((dirs) => {
    const kind = bridge.getActiveWorkspaceKind();
    if (hasWorkspaceDir() && (kind === "local" || kind === "browser")) {
      requestSilentTreeRefresh(dirs);
    }
  });
  const onWindowFocus = () => {
    if (document.hidden) return;
    refreshReferencedWatches();
    wakeDeferred();
    scheduleWindowRecheck();
  };
  window.addEventListener("focus", onWindowFocus);
  // HTML 块提交或取消后唤醒挂起的外部同步与刷新
  const wakeAfterRawHtml = (e: Event) => {
    const target = e.target as HTMLElement | null;
    if (!target?.closest?.(".raw-html-block")) return;
    window.setTimeout(() => wakeDeferred(), 0);
  };
  document.addEventListener("click", wakeAfterRawHtml, true);
  document.addEventListener("keydown", wakeAfterRawHtml, true);
  const stopLocaleSync = onLocaleChange(() => {
    refreshSkinUiLocale();
    refreshWordsAndOutline();
    const searchInput = document.getElementById("ws-search-input") as HTMLInputElement | null;
    const searchMeta = document.getElementById("ws-search-meta");
    if (searchMeta && (!searchInput || !searchInput.value.trim())) {
      searchMeta.textContent = t("sidebar.searchIdle");
    }
  });
  window.addEventListener(
    "pagehide",
    () => {
      disposeWindowSync();
      disposeFileTree();
      bus.clear();
      stopLocaleSync();
      window.removeEventListener("focus", onWindowFocus);
      document.removeEventListener("click", wakeAfterRawHtml, true);
      document.removeEventListener("keydown", wakeAfterRawHtml, true);
      stopFileEvents();
      stopDirEvents();
    },
    { once: true },
  );
  await restoreStartup();
  const openedFromLaunch = await launchQueue.markReady();
  // 真实状态已应用：启用右侧大纲布局同步，刷新首帧防闪缓存并撤下启动标记，再做布局同步。
  setDockLayoutReady(true);
  syncBootCache();
  clearBootClasses();
  refreshLayout();
  await recoverDrafts().catch((err) => showToast(`处理未保存草稿失败：${err}`));
  if (!openedFromLaunch && !hasOpenModalDialog()) openPendingWorkspaceRestoreDialog();

  void initNativeFileDrop({
    canOpenLocalFolder: () => bridge.isFsApiSupported(),
    openWorkspaceHandle: async (handle) => {
      const root = await bridge.openDroppedDirectoryHandle(handle);
      await openWorkspaceFolder(root, { persist: false });
    },
    openStandaloneFiles: openDroppedStandaloneFiles,
    hasWorkspace: hasWorkspaceDir,
    importFiles: (files) => {
      if (bridge.isWorkspaceReadOnly()) {
        return Promise.reject(new Error("当前工作区为只读模式，无法导入文件"));
      }
      return bridge.importFilesToWorkspace(files);
    },
    openFileByPath,
    refreshFileTree,
    showToast,
  })
    .then((destroy) => {
      window.addEventListener("pagehide", destroy, { once: true });
    })
    .catch((err) => console.warn("未能启用文件拖放", err));

  // 初始化 Service Worker 离线缓存与更新监听
  void initPwaUpdater(handlePwaUpdateEvent);

  // 底部版本号显示当前版本；启动 3 秒后纯后台静默检查更新（绝不自动弹窗打断写作）
  void bridge.getAppVersion().then((v) => {
    setCachedAppVersion(v);
    const label = fmtVer(v);
    $("btn-version").textContent = label;
    $("btn-version").title = t("status.versionTitleWithVer", { version: label });
  });
  if (settings.autoCheckUpdate !== false) {
    window.setTimeout(() => void checkUpdatesSilently(), 3000);
  }

  // 渐进增强接入 WebMCP（仅在支持的浏览器静默注册受控工具）
  const webMcp = mountWebMcpBridge({
    blueEd,
    primarySource,
    usesSource,
    isComposing,
    isRightOnly,
    isMdxEnabled,
    isTabMdx,
    prepareDocument,
    getCurrentMarkdown,
    sourceHeadings,
    writeSource,
    rememberSource,
    recordLoadedSource,
    reconcileEdit,
    resetSplit,
    syncSplitPane,
    refreshWordsAndOutline,
    renderTabBar,
    cacheDelete,
    openFileByPath,
    saveActiveTab,
    showToast,
  });
  window.addEventListener("pagehide", () => webMcp.dispose(), { once: true });

  // 暴露便捷调试句柄用于性能测速与自动化回归验证
  (window as unknown as Record<string, unknown>).__blueV1 = {
    editor: blueEd,
    commands,
    bus,
    handleOpenLink,
    openFileByPath,
    setWorkspaceDir,
    applySkin,
    setThemeMode,
    toggleLightDarkSkin,
    applySidebarWidth,
    applyEditorWidth,
    applyEditorLineHeight,
    showConfirmDialog,
    showInputDialog,
    openSettingsDialog,
    applyShowPublishButton,
    openPublishDialog,
    openCmdPalette,
    openHelpDialog,
    openUpdateDialog,
    runCnTypography,
    sampleWindowChrome,
    getMarkdown: getCurrentMarkdown,
    benchmarkLoad: (md: string) => loadRichText(md),
    benchmarkSerialize: () => {
      const t0 = performance.now();
      const out = blueEd.getMarkdown();
      return { ms: Math.round((performance.now() - t0) * 10) / 10, bytes: out.length };
    },
  };
}

void bootstrap().catch((err) => {
  // 启动异常兜底：撤下首帧防闪标记，避免顶栏、底栏或侧边栏被永久隐藏。
  clearBootClasses();
  console.error("启动失败：", err);
});
