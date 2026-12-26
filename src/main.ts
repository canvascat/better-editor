// Blue Editor 主控入口：标签页、文件读写、排版与各 UI 模块总装

import "katex/dist/katex.min.css";
import "./styles/themes.css";
import "./styles/shadcn.css";
import { APP_NAME } from "./appInfo";
import "./styles/app.css";

import {
  checkedFile,
  errorCode,
  errorText,
  inspectDocumentComplexity,
  isLargeDocument,
  singleSourceTip,
  utf8Bytes,
} from "./ui/largeFile";
import type { Node as PMNode } from "@tiptap/pm/model";
import { AllSelection, TextSelection } from "@tiptap/pm/state";
import { createBlueEditor } from "./editor/createEditor";
import { refreshLineBreakDisplay } from "./editor/extensions";
import {
  bridge,
  isMac,
  resolveImageDisplaySrc,
  wasSettingsLoadFailed,
  type ReadFileResp,
} from "./services/bridge";
import { initPwaUpdater } from "./services/updater";
import {
  createDocLoadingController,
  applyComplexityChoice,
  isHeavyRichMount,
  tabComplexity,
} from "./app/docLoading";
import { createDocLinksController } from "./app/docLinks";
import { createOutlineDockController } from "./app/outlineDockController";
import { createSaveController } from "./app/saveController";
import { createStartupRestoreController } from "./app/startupRestore";
import { applyPlatformClasses, createTypographyController } from "./app/typographyPrefs";
import { mountWebMcpBridge } from "./app/webMcpBridge";
import {
  DEFAULT_SIDEBAR_WIDTH,
  normalizeOutlineDock,
  normalizeSidebarPane,
} from "./ui/sidebarState";
import {
  editorJsonToMarkdown,
  matchSourceBlocks,
  renderSplitPreview,
  serializeWithLines,
  type PreviewAnchor,
} from "./services/markdown";
import { isMdxPath } from "./utils/docExt";
import { attachSplitResizer, createSplitScroll } from "./ui/splitScroll";
import { prepareSplitDiagrams, type SplitDiagrams } from "./ui/splitDiagrams";
import { checkDiagramDate, scheduleDiagramThemeRead } from "./services/mermaidTheme";
import { createImmersivePeek, type PeekTarget } from "./ui/immersivePeek";
import { getEffectiveShortcut, matchesActionShortcut } from "./ui/shortcuts";
import { markSourceChanged, sourceMirror } from "./ui/sourceMirror";
import { applyCnTypographyToEditor } from "./services/typography";
import { setAppShellHandlers } from "./components/appShellHandlers";
import { mountApp, unmountApp } from "./components/mountApp";
import { ensureAppDialogsMounted } from "./components/mountAppDialogs";
import { flushReactUpdate } from "./ui/reactMount";
import { showConfirmDialog, showInputDialog } from "./ui/dialogs";
import { $ } from "./ui/dom";
import {
  bindExternalChangeBanner,
  checkActiveOnFocus,
  handleExternalPrimaryAction,
  ignoreExternalChange,
  initExternalSync,
  invalidateExternalReload,
  isExternalProbePending,
  onDesktopFileEvent,
  probeTabOnActivate,
  refreshExternalBanner,
  refreshReferencedWatches,
  releaseWatch,
  retainWatch,
  setExternalBannerReactMode,
  showExternalConflictDiff,
  wakeExternalSyncActions,
  type ExternalSyncDeps,
  type SyncTab,
} from "./ui/externalSync";
import {
  bindFileTreeEvents,
  clearPendingWorkspace,
  closeWorkspaceDir,
  deleteTreeItem,
  disposeFileTree,
  flushDeferredTreeRefresh,
  getSelectedTree,
  getWorkspaceDir,
  hasWorkspaceDir,
  isTreeLocalBusy,
  requestSilentTreeRefresh,
  highlightCurrentInTree,
  initFileTree,
  invalidateAssetParent,
  openPendingWorkspaceRestoreDialog,
  refreshFileTree,
  setWorkspaceDir,
  startInlineTreeRename,
  type FileTreeDeps,
} from "./ui/fileTree";
import {
  bindFindAndCmdEvents,
  initFindAndCmd,
  isFindBarFocused,
  revealSearchHit,
  openCmdPalette,
  openFindBar,
  resetFindHits,
  selectSourceRange,
  type FindCmdDeps,
} from "./ui/findAndCmd";
import { clearJumpFlash } from "./ui/jumpFlash";
import { bindHelpDialogEvents, initHelpDialog, openHelpDialog } from "./ui/helpDialog";
import {
  bindHistoryDialogEvents,
  initHistoryDialog,
  invalidateHistoryDialog,
  openHistoryDialog,
} from "./ui/historyDialog";
import {
  bindPublishDialogEvents,
  initPublishDialog,
  invalidatePublish,
  openPublishDialog,
  printCurrentDocument,
} from "./ui/publishDialog";
import {
  applyShowReadingTime,
  bindSettingsDialogEvents,
  initSettingsDialog,
  openSettingsDialog,
  setCachedAppVersion,
  syncSoftLineBreaksControls,
  type SettingsDialogDeps,
} from "./ui/settingsDialog";
import {
  applyShowPublishButton,
  applySkin,
  bindCustomCssControls,
  bindSkinControls,
  bootstrapAppearance,
  initSkinEngine,
  resetCustomAppearance,
  sampleWindowChrome,
  scheduleSyncWindowChrome,
  setThemeMode,
  toggleLightDarkSkin,
  type SkinEngineDeps,
} from "./ui/skinEngine";
import {
  checkUpdatesSilently,
  fmtVer,
  handlePwaUpdateEvent,
  initUpdateDialog,
  openUpdateDialog,
} from "./ui/updateDialog";
import { initNativeFileDrop } from "./ui/nativeFileDrop";
import { hydratePreviewImages } from "./ui/imageFallback";
import { initLaunchQueue } from "./ui/launchQueue";
import { presentToast } from "./ui/projectShare";
import { isSamePath } from "./ui/paths";
import { deferToDialog, sourcePlainText, syncTabSnapshot } from "./ui/tabSafety";
import { WELCOME_MDX, WELCOME_MDX_TITLE } from "./ui/welcome";
import {
  DEFAULT_EDITOR_FONT_SIZE,
  DEFAULT_EDITOR_LINE_HEIGHT,
  DEFAULT_EDITOR_WIDTH,
  appendTabRecord,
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
  setActiveTabId,
  setCloudWorkspaceOpen,
  setClosingTab,
  setImmersiveMode,
  setSessionOwner,
  setRecentWorkspaces,
  setSourceMode,
  setSplitOpen,
  settingsStore,
  tabsStore,
  workspaceStore,
  type AppendTabOptions,
  type DocTab,
} from "./store";
import { createSessionSaver, normalizeSession, restoreSetting } from "./ui/session";

// ---------- 全局状态 ----------
let settingWrite = Promise.resolve();
let settingRevision = 0;
const isLargeFile = () => !!getActiveTab()?.largeFileMode;
const usesSource = (tab = getActiveTab()) =>
  !!tab?.largeFileMode || getViewState().sourceMode || tab?.viewMode === "source";
const usesSplit = (tab = getActiveTab()) =>
  !!tab && !tab.largeFileMode && !tab.deferSplitPreview && getViewState().splitOpen;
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

function showToast(msg: string): void {
  presentToast($("toast"), msg);
}

function queueSettingWrite(task: () => Promise<void>): void {
  settingWrite = settingWrite.then(task);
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
function getSoftLineBreaks(): boolean {
  return getSettings().softLineBreaks !== false;
}
let pendingLineBreakRefresh = false;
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
  cache.clear();
  patchSettings({ softLineBreaks: on });
  applyLineBreakDisplay();
  void bridge.settingsSet({ softLineBreaks: on }).catch(() => showToast("没能保存设置，请重试"));
}

function isMdxEnabled(): boolean {
  return getSettings().enableMdx !== false;
}

function isTabMdx(tab = getActiveTab()): boolean {
  return isMdxEnabled() && isMdxPath(tab?.path || tab?.title);
}

function handleDocModeChanged(tab: DocTab, oldPath: string | null, newPath: string): void {
  if (!isMdxEnabled() || isMdxPath(oldPath) === isMdxPath(newPath)) return;
  cache.delete(tab.id);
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
  cache.clear();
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
  const existing = getTabs().find((t) => !t.path && t.title === WELCOME_MDX_TITLE);
  if (existing) {
    void activateTabInteractive(existing.id);
    return;
  }
  createTab({ title: WELCOME_MDX_TITLE, content: WELCOME_MDX });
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
    const tab = getActiveTab(),
      revision = tab?.editRevision,
      epoch = loadEpoch;
    queueMicrotask(() => {
      if (
        !tab ||
        tab !== getActiveTab() ||
        tab.editRevision !== revision ||
        epoch !== loadEpoch ||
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
let original: { doc: typeof blueEd.editor.state.doc; markdown: string } | undefined;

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
  clearJumpHighlights();
  const ms = blueEd.setMarkdown(markdown, scrollTop, cached);
  loadEpoch++;
  recordLoadedSource(markdown);
  return ms;
}

// 撤销整篇替换时，编辑器会重建根节点，但会复用原有的段落。
let restoredSources = new WeakMap<typeof blueEd.editor.state.doc, NonNullable<typeof original>>();
function rememberSource(markdown: string): void {
  const doc = blueEd.editor.state.doc;
  if (doc.firstChild) restoredSources.set(doc.firstChild, { doc, markdown });
}
let serialized: ReturnType<typeof serializeWithLines> | undefined;
let serializedDoc: typeof blueEd.editor.state.doc | undefined;
function richSnapshot() {
  const doc = blueEd.editor.state.doc;
  if (doc !== serializedDoc) {
    serialized = serializeWithLines(blueEd.editor.getJSON());
    serializedDoc = doc;
  }
  return serialized!;
}

const panes = $("panes");
const richScroll = $("wysiwyg-scroll");
const primarySource = $<HTMLTextAreaElement>("source-editor");
const splitSource = $<HTMLTextAreaElement>("split-source");
const peekHost = $("immersive-peek-host");
const peekTrigger = $("btn-peek-chapter");
let lastSource: HTMLTextAreaElement | null = null;
function currentSource() {
  return usesSource()
    ? primarySource
    : usesSplit() && lastSource === splitSource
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
  if (usesSource()) return primarySource;
  if (!usesSplit()) return null;
  if (document.activeElement === splitSource) return splitSource;
  const src = currentSource();
  return src === splitSource && src.selectionStart !== src.selectionEnd ? src : null;
}
function capturePlace() {
  const src = currentSource();
  const { doc, selection } = blueEd.editor.state;
  return { id: getActiveTabId(), doc, selection, src, start: src?.selectionStart ?? 0 };
}
function lineStarts(text: string) {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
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
  if (targets.some((t) => t.headingPos == null)) {
    const lines =
      original?.doc === doc
        ? matchSourceBlocks(original.markdown, blueEd.editor.getJSON(), isTabMdx())
        : richSnapshot().blockLines;
    const byLine = new Map(lines.map((b) => [b.line, b.index]));
    const positions: number[] = [],
      candidates: number[] = [];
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
  getMarkdown: getCurrentMarkdown,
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

// 舞台向两侧展开，排版容器保留侧栏与右侧大纲预留的宽度。整栏只平移，不逐帧改变折行位置。
let slide: Animation | undefined;
let immersiveSeq = 0;
let slideGeometry: { left: number; width: number } | null = null;

/** 从计算后的 transform 里取出水平位移；用于判断动画途中的舞台自然位置是否变化 */
function slideTranslateX(el: HTMLElement): number {
  const transform = getComputedStyle(el).transform;
  if (!transform || transform === "none") return 0;
  if (transform.startsWith("matrix(")) {
    const parts = transform.slice(7, -1).split(",").map(Number);
    return Number.isFinite(parts[4]) ? parts[4] : 0;
  }
  if (transform.startsWith("matrix3d(")) {
    const parts = transform.slice(9, -1).split(",").map(Number);
    return Number.isFinite(parts[12]) ? parts[12] : 0;
  }
  return 0;
}

function cancelSlideForLayoutChange(): void {
  if (!slide) return;
  slide.cancel?.();
  slide = undefined;
  slideGeometry = null;
  blueEd.refreshFloatingTools();
  splitScroll.invalidate();
}

/** 正常切换产生的观察回调若目标几何未变就不打断动画；窗口、分屏或停靠让几何变化时取消旧动画 */
function reconcileSlideWithLayout(): void {
  if (!slide || !slideGeometry) return;
  const rect = panes.getBoundingClientRect();
  const naturalLeft = rect.left - slideTranslateX(panes);
  if (
    Math.abs(naturalLeft - slideGeometry.left) > 0.5 ||
    Math.abs(rect.width - slideGeometry.width) > 0.5
  ) {
    cancelSlideForLayoutChange();
  }
}

function toggleImmersive(animate = true, beforeApply?: () => void) {
  if (composing || blueEd.editor.view.composing) return;
  captureOutlineScroll();
  const seq = ++immersiveSeq;
  const place = capturePlace();
  const left = panes.getBoundingClientRect().left;
  slide?.cancel();
  slide = undefined;
  slideGeometry = null;
  blueEd.cancelScroll();
  clearJumpHighlights();
  const anchorY = () =>
    place.src
      ? sourceMirror(place.src).offset(place.start) - place.src.scrollTop
      : blueEd.editor.view.coordsAtPos(place.selection.from).top;
  const y = isLargeFile() ? 0 : anchorY();
  beforeApply?.();
  const nextImmersive = !getViewState().immersiveMode;
  setImmersiveMode(nextImmersive);
  document.body.classList.toggle("immersive-mode", nextImmersive);
  scheduleSyncWindowChrome();
  $("sidebar").inert = nextImmersive;
  const immersiveBtn = $("btn-immersive");
  const label = nextImmersive ? "退出沉浸" : "沉浸";
  immersiveBtn.setAttribute("aria-label", label);
  immersiveBtn.title = nextImmersive ? "退出沉浸模式 (F11)" : "切换沉浸模式 (F11)";
  immersiveBtn.setAttribute("aria-pressed", String(nextImmersive));
  syncOutlineDock();
  const correct = () => {
    if (
      isLargeFile() ||
      place.id !== getActiveTabId() ||
      place.doc !== blueEd.editor.state.doc ||
      currentSource() !== place.src
    )
      return;
    const delta = anchorY() - y;
    if (Math.abs(delta) > 0.01) (place.src ?? richScroll).scrollTop += delta;
  };
  correct();
  const dx = left - panes.getBoundingClientRect().left;
  syncStage();
  if (animate && dx && matchMedia("(prefers-reduced-motion: no-preference)").matches) {
    const target = panes.getBoundingClientRect();
    slideGeometry = { left: target.left, width: target.width };
    slide = panes.animate([{ transform: `translateX(${dx}px)` }, { transform: "translateX(0)" }], {
      duration: 180,
      easing: "cubic-bezier(.22, 1, .36, 1)",
    });
    slide.onfinish = () => {
      if (seq !== immersiveSeq) return;
      slide = undefined;
      slideGeometry = null;
      syncStage();
      blueEd.refreshFloatingTools();
    };
  } else blueEd.refreshFloatingTools();
  const scroll = place.src ?? richScroll;
  const top = scroll.scrollTop;
  requestAnimationFrame(() => {
    if (seq !== immersiveSeq) return;
    if (scroll.scrollTop === top) correct();
  });
}
function setImmersiveWing(wing: "mist" | "desk", persist = true) {
  document.documentElement.dataset.immersiveWing = wing;
  patchSettings({ immersiveWing: wing });
  syncStage();
  if (persist) {
    void bridge.settingsSet({ immersiveWing: wing });
    const name = wing === "desk" ? "书案" : "晨雾";
    if (!getViewState().immersiveMode) {
      showToast(`沉浸两翼已设为「${name}」，进入沉浸模式后生效`);
    } else if (!$("editor-stage").classList.contains("has-wings")) {
      const reason = getSettings().editorFullWidth
        ? "铺满全宽"
        : usesSplit()
          ? "双栏分屏"
          : "当前窗口较窄";
      showToast(`沉浸两翼已设为「${name}」（${reason}时自动收起两翼）`);
    }
  }
}
interface LayoutMetrics {
  source: boolean;
  width: number;
  hostWidth: number;
  panesTop: number;
  richWidth: number;
  editorDomWidth: number;
}
function syncStage() {
  applyStage(measureStage());
}
function measureStage(): LayoutMetrics {
  const source = usesSource();
  const stage = $("editor-stage");
  const text = source ? primarySource : blueEd.editor.view.dom;
  const rect = text.getBoundingClientRect();
  const host = stage.getBoundingClientRect();
  const padding = source ? parseFloat(getComputedStyle(text).paddingLeft) : 0;
  const width = source ? primarySource.clientWidth - 2 * padding : rect.width;
  // 统一先读取全部布局尺寸，随后只写样式与类名，避免读写交替触发多次强制同步布局
  const panesTop = panes.offsetTop;
  const richWidth = richScroll.clientWidth;
  const editorDomWidth = blueEd.editor.view.dom.clientWidth;
  return { source, width, hostWidth: host.width, panesTop, richWidth, editorDomWidth };
}
function applyStage(m: LayoutMetrics) {
  // 窗口尺寸、侧栏/分屏栏宽变化会让固定在视口坐标上的色带错位，布局一移动就清掉旧高亮
  clearJumpHighlights();
  const stage = $("editor-stage");
  const split = usesSplit();
  peekHost.style.setProperty("--peek-top", `${m.panesTop}px`);
  // 紧凑/适中版心预留 1048px 舒展开口供宽表与长代码自然舒展；宽敞版心(如 1080px)按实际正文加左右呼吸边距，避免宽屏下两翼被误禁用
  const opening = m.width < 980 ? Math.max(1048, Math.ceil(m.width) + 96) : Math.ceil(m.width) + 48;
  const wingWidth = Math.floor((m.hostWidth - opening) / 2);
  stage.style.setProperty("--wing-opening", `${opening}px`);
  stage.classList.toggle("has-wings", !split && !getSettings().editorFullWidth && wingWidth >= 32);
  // 只切换外层布局，宽块由 CSS 随正文和字体变化自动调整。
  const wide =
    !split &&
    !m.source &&
    !getSettings().editorFullWidth &&
    m.richWidth >= 880 &&
    m.editorDomWidth < 980;
  panes.classList.toggle("wide-blocks", wide);
  blueEd.refreshFloatingTools();
  splitScroll.invalidate();
}
/** 立即同步刷新布局，供宽度滑块、沉浸切换等需要当场测量的调用使用 */
function refreshLayout() {
  layoutQueued = false;
  if (observerLayoutTimer) {
    window.clearTimeout(observerLayoutTimer);
    observerLayoutTimer = 0;
  }
  syncOutlineDock();
  applyStage(measureStage());
  reconcileSlideWithLayout();
}
let layoutQueued = false;
let observerLayoutTimer = 0;
/** 合并同一轮任务里的重复布局刷新（打开文档、切标签、窗口尺寸变化同一轮内多次触发） */
function queueLayoutRefresh(): void {
  if (layoutQueued) return;
  layoutQueued = true;
  queueMicrotask(() => {
    if (layoutQueued) refreshLayout();
  });
}
/**
 * ResizeObserver 回调不能走微任务：微任务仍在浏览器同一帧的观察投递轮次内执行，
 * 此时刷新布局改写被观察容器的尺寸会触发 “ResizeObserver loop completed with undelivered notifications”。
 * 改投到下一个宏任务，同一轮多次通知只排一次；若已被同步刷新消化则自动取消，不重复刷新。
 */
function queueObserverLayoutRefresh(): void {
  if (observerLayoutTimer) return;
  observerLayoutTimer = window.setTimeout(() => {
    observerLayoutTimer = 0;
    refreshLayout();
  }, 0);
}
let splitResizer: ReturnType<typeof attachSplitResizer>;
function bindStage() {
  splitResizer = attachSplitResizer({
    container: panes,
    resizer: $("split-resizer"),
    minRatio: 0.28,
    maxRatio: 0.72,
    initialRatio: getSettings().splitRatio ?? 0.5,
    onChange() {
      clearJumpHighlights();
    },
    onCommit(ratio) {
      patchSettings({ splitRatio: ratio });
      void bridge.settingsSet({ splitRatio: ratio });
      refreshLayout();
    },
  });
  const onQueueLayout = () => queueLayoutRefresh();
  const resize = new ResizeObserver(() => queueObserverLayoutRefresh());
  for (const el of [
    panes,
    $("editor-stage"),
    $("primary-pane"),
    $("external-change-banner"),
    $("workspace"),
    $("sidebar"),
  ])
    resize.observe(el);
  window.addEventListener("resize", onQueueLayout);
  const wco = (navigator as Navigator & { windowControlsOverlay?: EventTarget })
    .windowControlsOverlay;
  wco?.addEventListener("geometrychange", onQueueLayout);
  document.fonts?.addEventListener("loadingdone", () => blueEd.refreshFloatingTools());
  const appearance = new MutationObserver(() => {
    blueEd.refreshFloatingTools();
    scheduleDiagramThemeRead();
  });
  appearance.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-skin", "style"],
  });
  appearance.observe(document.head, { childList: true, subtree: true, characterData: true });
  const scheme = window.matchMedia?.("(prefers-color-scheme: dark)");
  if (scheme?.addEventListener) scheme.addEventListener("change", scheduleDiagramThemeRead);
  else scheme?.addListener(scheduleDiagramThemeRead);
  window.addEventListener("focus", checkDiagramDate);
  for (const pane of [richScroll, $("split-preview")]) {
    pane.addEventListener("blue-diagram-layout", splitScroll.invalidate);
  }
  $("split-preview").addEventListener("click", (e) => {
    const btn = (e.target as Element | null)?.closest?.(".mdx-ui-tab-btn");
    if (!(btn instanceof HTMLButtonElement)) return;
    const tabs = btn.closest(".mdx-ui-tabs");
    if (!tabs) return;
    const nextIdx = btn.dataset.tabIndex;
    tabs.querySelectorAll<HTMLButtonElement>(".mdx-ui-tab-btn").forEach((el) => {
      const active = el.dataset.tabIndex === nextIdx;
      el.classList.toggle("is-active", active);
      el.setAttribute("aria-selected", active ? "true" : "false");
    });
    tabs.querySelectorAll<HTMLElement>(".mdx-ui-tab-panel").forEach((panel) => {
      panel.hidden = panel.dataset.tabIndex !== nextIdx;
    });
  });
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    resetSplit();
    appearance.disconnect();
    if (scheme?.removeEventListener) scheme.removeEventListener("change", scheduleDiagramThemeRead);
    else scheme?.removeListener(scheduleDiagramThemeRead);
    window.removeEventListener("focus", checkDiagramDate);
    wco?.removeEventListener("geometrychange", onQueueLayout);
  });
  richScroll.addEventListener("focusin", () => {
    lastSource = null;
  });
  for (const src of [primarySource, splitSource]) {
    src.addEventListener("focus", () => {
      lastSource = src;
    });
  }
  // 沉浸模式下滚动时显现滚动条，停滚 900ms 后自动安静隐去
  for (const scroller of [richScroll, primarySource, splitSource, $("split-preview")]) {
    let hideTimer = 0;
    const markScrolling = () => {
      if (!getViewState().immersiveMode) return;
      scroller.classList.add("is-scrolling");
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => scroller.classList.remove("is-scrolling"), 900);
    };
    scroller.addEventListener("scroll", markScrolling, { passive: true });
    scroller.addEventListener("wheel", markScrolling, { passive: true });
  }
}

// 弹窗模块只拿到 getter / 动作，不反向依赖本文件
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
    cache.delete(tab.id);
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

initHelpDialog({
  showToast,
  toggleImmersive,
  togglePeek,
  toggleSourceMode,
  toggleSplitPane,
  openFindBar,
  setFocusMode: (on) => setFocusMode(on),
  isFocusMode: () => getViewState().focusMode,
  setTypewriterMode: (on) => setTypewriterMode(on),
  isTypewriterMode: () => getViewState().typewriterMode,
  stepEditorFontSize: (d) => stepEditorFontSize(d),
  runCnTypography,
  toggleSidebar: (force, persist) => toggleSidebar(force, persist),
  toggleEditorFullWidth: () => toggleEditorFullWidth(),
  openPublishDialog,
  openSettingsDialog,
  createTab: () => createTab({ title: "未命名.md", content: "" }),
  switchSidebarPane: (pane, opts) => switchSidebarPane(pane, opts),
  openCmdPalette,
  openHistoryDialog,
  openUpdateDialog,
});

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
    cache.delete(tab.id);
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
  isTabMounted: (tab) => mountedTab === tab && getActiveTabId() === tab.id,
  getActivationSeq: () => activationSeq,
  onAutoSaveUnblocked: (tab) => {
    const target = tab as DocTab;
    if (getTabs().includes(target) && canAutoSave(target)) scheduleAuto(target);
  },
} satisfies ExternalSyncDeps);

initFileTree({
  onTabRemoved: (tab) => releaseTab(tab as DocTab),
  onFileRenamed: (tab, oldPath, newPath) => handleDocModeChanged(tab as DocTab, oldPath, newPath),
  pauseFileChanges: (affected) => pauseFileChanges(affected),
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
  openCloudWorkspace: openCloudWorkspaceDialog,
  toggleSidebar: (force, persist) => toggleSidebar(force, persist),
  switchSidebarPane: (pane, opts) => switchSidebarPane(pane, opts),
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

initFindAndCmd({
  getActiveSourceInput: currentSource,
  getActiveTabId,
  isMdxActive: () => isTabMdx(),
  openMdxExample: openMdxExampleTab,
  toggleImmersive,
  togglePeek,
  setImmersiveWing,
  resetSplitRatio: () => splitResizer.reset(true),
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
  toggleSidebar: (force, persist) => toggleSidebar(force, persist),
  setOutlineDock: (target) => setOutlineDock(target),
  switchSidebarPane: (pane, opts) => switchSidebarPane(pane, opts),
  toggleSplitPane,
  toggleSourceMode,
  setFocusMode: (on) => setFocusMode(on),
  isFocusMode: () => getViewState().focusMode,
  setTypewriterMode: (on) => setTypewriterMode(on),
  isTypewriterMode: () => getViewState().typewriterMode,
  stepEditorFontSize: (d) => stepEditorFontSize(d),
  resetEditorFontSize: () => resetEditorFontSize(),
  toggleEditorFullWidth: () => toggleEditorFullWidth(),
  resetSidebarAndEditorWidths: () => resetSidebarAndEditorWidths(),
  runCnTypography,
  copySelectionAsMarkdown,
  openFileByPath,
  pickFolder: pickAndOpenFolder,
  openCloudWorkspace: openCloudWorkspaceDialog,
} satisfies FindCmdDeps);

initSettingsDialog({
  isLargeFile,
  onAutoSaveChange: () => getTabs().forEach((tab) => scheduleAuto(tab)),
  onSoftLineBreaksChange: setSoftLineBreaks,
  onEnableMdxChange: setEnableMdx,
  onOpenMdxExample: openMdxExampleTab,
  onFocusModeChange: (on) => setFocusMode(on),
  onTypewriterModeChange: (on) => setTypewriterMode(on),
  setImmersiveWing,
  onRestoreSessionChange,
  getSettings,
  patchSettings,
  showToast,
  getEditorFontSize: () => settingsStore.getState().editorFontSize,
  applyEditorFontSize: (size, opts) => applyEditorFontSize(size, opts),
  stepEditorFontSize: (d) => stepEditorFontSize(d),
  resetEditorFontSize: () => resetEditorFontSize(),
  formatFontSizeLabel,
  getEditorLineHeight: () => settingsStore.getState().editorLineHeight,
  applyEditorLineHeight: (lh, opts) => applyEditorLineHeight(lh, opts),
  getEditorWidth: () => settingsStore.getState().editorWidth,
  applyEditorWidth: (px, opts) => applyEditorWidth(px, opts),
  getDefaultEditorWidth: () => DEFAULT_EDITOR_WIDTH,
} satisfies SettingsDialogDeps);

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
  scheduleMetaRefresh,
  refreshWordsAndOutline,
  sourceHeadings,
  jumpToHeadingPos,
} = createOutlineDockController({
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
  clearJumpHighlights,
  prepareSplitPreviewForJump,
  toggleImmersive,
  refreshLayout,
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
  blueEd,
  clearJumpHighlights,
  queueLayoutRefresh,
  refreshLayout,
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
  scheduleSplit,
  flushSplit,
  syncSplitPane,
  scheduleMetaRefresh,
  refreshWordsAndOutline,
  markTypingActivity,
  cacheDelete: (tabId) => cache.delete(tabId),
  getLoadEpoch: () => loadEpoch,
  getOriginal: () => original,
  setOriginal: (next) => {
    original = next;
  },
  getRestoredSources: () => restoredSources,
  activateTab,
  watchClose,
  saveBeforeClose,
  confirmClose,
  pickAndOpenFolder,
  handleDocModeChanged,
  flushEditorFontSizeSave,
  flushEditorLineHeightSave,
  flushSessionSave,
  onSessionChange,
  showToast,
});

const { restoreStartup, recoverDrafts, openStandaloneFileHandles, openDroppedStandaloneFiles } =
  createStartupRestoreController({
    sessionSaver,
    getSettingRevision: () => settingRevision,
    withDocLoadingDelay,
    appendTab,
    createTab,
    activateTabInteractive,
    openFileByPath,
    openWorkspaceFolder,
    refreshRecentWorkspaces,
    onSessionChange,
    prepareDocument,
    isComposing,
    cacheDelete: (tabId) => cache.delete(tabId),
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

// ---------- 标签页管理 ----------
function getCurrentMarkdown(): string {
  if (usesSource()) return primarySource.value;
  if (pendingSplit?.side === 1 || rightOnly) return splitSource.value;
  if (original?.doc === blueEd.editor.state.doc) return original.markdown;
  return richSnapshot().markdown;
}

function hasDecodingErrors(tab: DocTab): boolean {
  return !!tab.decoding?.hadErrors && (tab.decoding.fingerprint ?? null) === tab.diskFingerprint;
}

function hasPendingHtml(tab: DocTab): boolean {
  return tab.id === getActiveTabId() && blueEd.hasPendingRawHtmlEdit();
}

function commitHtml(): boolean {
  if (blueEd.commitPendingRawHtmlEdits()) return true;
  showToast("HTML 块已变化，请核对正文后重试");
  return false;
}

// 发布、导出和版本对比都需要先把表单内容写回正文。
function isComposing(): boolean {
  return composing || blueEd.editor.view.composing;
}
function prepareDocument(): boolean {
  if (isComposing()) {
    showToast("请先完成输入");
    return false;
  }
  if (rightOnly) {
    showToast("预览失败，请先切到源码再操作");
    return false;
  }
  if (!commitHtml() || !flushSplit()) return false;
  const tab = getActiveTab();
  if (tab && !usesSource(tab) && !usesSplit(tab) && tab.dirty) syncActiveTabContent();
  return true;
}
function committedMarkdown(): string {
  if (!prepareDocument()) throw new Error("请先完成当前编辑");
  return getCurrentMarkdown();
}

// 草稿和外部重载前的备份要包含正在输入的 HTML，不能提前关闭表单。
function draftMarkdown(): string {
  if (usesSource() || pendingSplit?.side === 1 || !blueEd.hasPendingRawHtmlEdit())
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
  return editorJsonToMarkdown(copy.doc.toJSON());
}

function syncActiveTabContent(): void {
  const active = getActiveTab();
  if (!active || !flushSplit()) return;
  const content = getCurrentMarkdown();
  if (
    !active.largeFileMode &&
    !hasPendingHtml(active) &&
    isLargeDocument(content, active.diskBytes)
  )
    enterLarge(active, content, usesSource(active) ? primarySource : undefined);
  if (
    !usesSource(active) &&
    !active.savedDoc &&
    active.dirty &&
    content === active.savedContent &&
    !hasPendingHtml(active)
  ) {
    active.content = content;
    reconcileEdit(active, true);
    renderTabBar();
  }
  active.currentDoc = usesSource() || rightOnly ? undefined : blueEd.editor.state.doc;
  syncTabSnapshot(getTabs(), getActiveTabId(), () => ({
    content,
    scrollTop: (usesSource() ? primarySource : richScroll).scrollTop,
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
  stopAuto(tab);
}
function cacheable(tab: DocTab) {
  return (
    !usesSource(tab) &&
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
      soft: getSoftLineBreaks(),
      revision: tab.editRevision,
    });
  }
}
function clearView() {
  loadEpoch++;
  mountedTab = null;
  clearJumpHighlights();
  invalidateHistoryDialog();
  lastSource = null;
  resetSplit();
  original = undefined;
  restoredSources = new WeakMap();
  clearMetaTimer();
}
function writeSource(src: HTMLTextAreaElement, text: string) {
  if (src.value === text) return;
  src.value = text;
  markSourceChanged(src);
}
function displayMode(tab: DocTab) {
  const source = usesSource(tab),
    split = usesSplit(tab);
  for (const [id, on] of [
    ["btn-source", source],
    ["btn-split", split],
  ] as const) {
    $(id).classList.toggle("active", on);
    $(id).setAttribute("aria-pressed", String(on));
  }
  richScroll.classList.toggle("hidden", source);
  primarySource.classList.toggle("hidden", !source);
  $("split-pane").classList.toggle("hidden", !split);
  $("split-resizer").hidden = !split;
  $("split-status-controls").classList.toggle("hidden", !split);
  updateSplitControls();
  applyShowReadingTime(getSettings().showReadingTime !== false);
}
let switchNeighbor = 0;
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
  if (usesSource(tab)) {
    blueEd.suspendDocument();
    writeSource(primarySource, tab.content);
    if (!preserve) primarySource.setSelectionRange(0, 0);
    primarySource.scrollTop = scrollTop;
    $("stat-perf").textContent = "源码模式";
  } else {
    const cached =
      hit &&
      cacheable(tab) &&
      hit.path === tab.path &&
      hit.fingerprint === (tab.diskFingerprint ?? null) &&
      hit.revision === tab.editRevision &&
      hit.markdown === tab.content &&
      hit.soft === getSoftLineBreaks() &&
      hit.doc.type.schema === blueEd.editor.schema
        ? hit.doc
        : undefined;
    if (loadedMs !== undefined) recordLoadedSource(tab.content);
    $("stat-perf").textContent =
      `渲染 ${loadedMs ?? loadRichText(tab.content, scrollTop, cached)} ms`;
  }
  if (tab.largeFileMode && !tab.notified) {
    tab.notified = true;
    const mb = Math.max(tab.diskBytes ?? 0, sizeHint ?? utf8Bytes(tab.content)) / 1e6;
    if (!tab.externalBlocked)
      showToast(`文件较大（${mb.toFixed(1)} MB），已用源码打开，可直接编辑，请手动保存`);
  }
  renderTabBar();
  refreshWordsAndOutline();
  syncSplitPane();
  refreshExternalBanner();
  resetFindHits();
  queueLayoutRefresh();
  mountedTab = tab;
}
type ActivateTabOpts = {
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
const heavyActivations = new Map<string, number>();
async function activateHeavyNow(tab: DocTab, opts: ActivateTabOpts, token: number): Promise<void> {
  const release = holdDocLoading();
  try {
    // 先亮出轻加载提示并让出一帧，确保界面真实画出来后再执行同步解析挂载
    await waitForNextPaint();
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
  if (!opts?.forExit && needsComplexPrompt(tab)) {
    const choice = await chooseComplexityOnce(tab);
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
    showToast("请先完成输入");
    return false;
  }
  if (opts?.canOpen && !opts.canOpen()) return false;
  if (!opts?.forExit && !usesSource(tab) && isHeavyRichMount(tab)) {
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
    showToast("请先完成输入");
    return;
  }
  const tab = tabs.find((t) => t.id === id);
  const previous = getActiveTab();
  if (!tab) return;
  const ownerId = opts?.ownerId ?? activeTabId;
  const passOpts: ActivateTabOpts = { ...opts, token, ownerId };
  if (!opts?.forExit && needsComplexPrompt(tab)) {
    void chooseComplexityOnce(tab).then((choice) => {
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
  if (!opts?.forExit && !opts?.skipHeavyGate && !usesSource(tab) && isHeavyRichMount(tab)) {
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
    if (!commitHtml() || !flushSplit()) return;
    syncActiveTabContent();
    rememberTab(previous);
    if (!isClosingWindow) triggerAuto(previous);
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
    showToast("文档加载失败，已保留原稿");
    return;
  }
  while (cache.size > 3) cache.delete(cache.keys().next().value!);
  if (tab.path) {
    if (hasDecodingErrors(tab)) {
      showToast("原文件包含无法完整识别的字节，已暂停自动保存。建议另存为新文件。");
    } else if (tab.encoding !== "utf8") {
      showToast("为保留原文件编码，已暂停自动保存。手动保存时可确认转换。");
    }
    if (hasWorkspaceDir()) highlightCurrentInTree();
    probeTabOnActivate(tab);
  }
  onSessionChange();
}

function appendTab(opts: AppendTabOptions): DocTab {
  const { tab, existed } = appendTabRecord(opts);
  if (!existed) retainWatch(tab.path);
  return tab;
}

function createTab(opts: AppendTabOptions): DocTab {
  if (isComposing() || tabsStore.getState().isClosingWindow) {
    showToast("请先完成当前操作");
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

async function closeTab(id: string): Promise<void> {
  const { tabs, closingTab, isClosingWindow, fileChanges } = tabsStore.getState();
  const tab = tabs.find((t) => t.id === id);
  if (isComposing()) {
    showToast("请先完成输入");
    return;
  }
  if (
    !tab ||
    closingTab ||
    isClosingWindow ||
    fileChanges ||
    (tab === getActiveTab() && !flushSplit())
  )
    return;
  const guard = watchClose(tab);
  const { changed } = guard;
  setClosingTab(tab);
  stopAuto(tab);
  try {
    if (!(await blueEd.waitForImages())) return showToast("图片未插入，已取消关闭");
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
      (getActiveTab() === tab && (composing || blueEd.editor.view.composing))
    ) {
      return showToast("文档刚刚发生变化，已取消关闭");
    }
    if (choice === "discard" && tab === getActiveTab()) blueEd.cancelPendingRawHtmlEdits();
    removeTab(tab);
  } catch {
    showToast("没能完成保存，已取消关闭");
  } finally {
    setClosingTab(null);
    if (getTabs().includes(tab)) scheduleAuto(tab);
  }
}

async function saveBeforeClose(tab: DocTab) {
  if (!hasPendingHtml(tab) && canAutoSave(tab)) await enqueueSave(tab, "auto-close");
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
          !(await enqueueSave(tab, "manual")) ||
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
      await finishSnapshot(tab);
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
  clearTabDraft(tab);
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
    onSessionChange();
  }
}

// ---------- 文件读写与草稿 ----------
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
    const res = checkedFile(await withDocLoadingDelay(() => bridge.readTextFile(filePath)));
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
    if (needsComplexPrompt(tab)) {
      openToken = ++activationSeq;
      const choice = await chooseComplexityOnce(tab);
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
    if (!usesSource(tab) && isHeavyRichMount(tab)) {
      activated = await activateTabInteractive(tab.id, { canOpen, token: openToken });
    } else {
      activateTab(tab.id, { canOpen, token: openToken });
      activated = getActiveTab() === tab;
    }
    if (!activated && getTabs().includes(tab) && getActiveTab() !== tab) dropPendingTab(tab);
    return getActiveTab() === tab ? tab : null;
  } catch (err) {
    if (canOpen && errorCode(err) === "TOO_LARGE") throw err;
    if (notFoundText) showToast(errorCode(err) === "TOO_LARGE" ? errorText(err) : notFoundText);
    else if (!canOpen) showToast(`打开失败：${errorText(err)}`);
    return null;
  } finally {
    recoverSwitch(openToken);
  }
}

// ---------- 源码模式与左右分屏 ----------
function applyDiskVersion(
  raw: SyncTab,
  file: ReadFileResp,
  manual: boolean,
  before: string,
  scrollTop = 0,
  silent = false,
) {
  const tab = raw as DocTab,
    active = tab === getActiveTab();
  const old = { ...tab, content: before, scrollTop: active ? scrollTop : tab.scrollTop };
  const large = isLargeDocument(file.content, file.diskBytes);
  const redraw =
    active && (tab.largeFileMode !== large || before !== file.content || hasPendingHtml(tab));
  const previous = blueEd.editor.state;
  if (active) tab.scrollTop = scrollTop;
  cache.delete(tab.id);
  stopAuto(tab);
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
      const ms = usesSource(tab) ? undefined : blueEd.setMarkdown(file.content, scrollTop);
      clearView();
      forgetTree(tab);
      showActiveTab(tab, scrollTop, false, undefined, ms);
    } catch (err) {
      Object.assign(tab, old);
      if (blueEd.editor.state !== previous || draftMarkdown() !== before) {
        clearView();
        forgetTree(tab);
        showActiveTab(tab, scrollTop);
      }
      throw err;
    }
  } else if (active) {
    cancelSplit();
    invalidateHistoryDialog();
    if (!usesSource()) recordLoadedSource(file.content);
    refreshWordsAndOutline();
    refreshExternalBanner();
    resetFindHits();
    syncSplitPane();
  }
  clearTabDraft(tab);
  renderTabBar();
  if (active && (hasDecodingErrors(tab) || file.encoding !== "utf8"))
    showToast("原文件编码需要保留，建议另存为新文件");
  else if (active && !large && (manual || redraw) && !silent)
    showToast(manual ? "已加载磁盘最新版本" : `「${tab.title}」已在外部更新，已自动刷新`);
}
function enterLarge(tab: DocTab, text: string, src?: HTMLTextAreaElement, sizeHint?: number) {
  if (tab.largeFileMode) return;
  const selection =
    src && ([src.selectionStart, src.selectionEnd, src.selectionDirection] as const);
  const top = src?.scrollTop ?? tab.scrollTop ?? 0;
  tab.content = text;
  tab.largeFileMode = true;
  cache.delete(tab.id);
  stopAuto(tab);
  forgetTree(tab);
  if (tab !== getActiveTab()) return;
  clearView();
  showActiveTab(tab, top, src === primarySource, sizeHint);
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
  reconcileEdit(tab, true);
  renderTabBar();
}
const pasteTip = "这次粘贴内容较大，请切到源码，选好位置后再粘贴";
function handleLargePaste(text: string, drop?: number): boolean {
  if (!isLargeDocument(text)) return false;
  const tab = getActiveTab();
  const retry = () => {
    showToast(pasteTip);
    return true;
  };
  if (
    !tab ||
    usesSource() ||
    isComposing() ||
    hasPendingHtml(tab) ||
    tabsStore.getState().isClosingWindow
  )
    return retry();
  const { state } = blueEd.editor;
  const { selection, doc } = state;
  const from = drop ?? selection.from,
    to = drop ?? selection.to;
  const old = getCurrentMarkdown();
  let start = 0,
    end = old.length;
  const wholeText =
    selection instanceof TextSelection &&
    from === 1 &&
    to === doc.content.size - 1 &&
    !(
      selection.$from.parent.type.name === "codeBlock" && selection.$from.sameParent(selection.$to)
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
  writeSource(primarySource, result);
  primarySource.setSelectionRange(start + text.length, start + text.length);
  if (revision === tab.editRevision) {
    tab.content = result;
    markSourceChanged(primarySource);
    recordEdit(tab, true);
  } else {
    tab.content = result;
    reconcileEdit(tab, true);
  }
  return true;
}
type ViewMode = "rich" | "source";
let pendingToggle: { tab: DocTab; targetMode: ViewMode; token: number } | null = null;
function applySourceToggle(tab: DocTab, targetMode: ViewMode, targetScroll: number): void {
  const prevSourceMode = getViewState().sourceMode;
  const prevViewMode = tab.viewMode;
  const prevChoice = tab.complexChoice;
  const prevDefer = tab.deferSplitPreview;
  clearView();
  forgetTree(tab);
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
  if (!usesSource(tab)) tab.deferSplitPreview = false;
  try {
    showActiveTab(tab, targetScroll);
  } catch {
    setSourceMode(prevSourceMode);
    tab.viewMode = prevViewMode;
    tab.complexChoice = prevChoice;
    tab.deferSplitPreview = prevDefer;
    showActiveTab(tab, tab.scrollTop ?? 0);
    showToast("文档加载失败，已保留原稿");
    return;
  }
  if (usesSource(tab)) primarySource.focus({ preventScroll: true });
  else blueEd.editor.commands.focus(null, { scrollIntoView: false });
}
async function toggleSourceToHeavyRich(
  tab: DocTab,
  targetScroll: number,
  token: number,
): Promise<void> {
  pendingToggle = { tab, targetMode: "rich", token };
  const release = holdDocLoading();
  try {
    await waitForNextPaint();
    if (
      token !== activationSeq ||
      tabsStore.getState().isClosingWindow ||
      getActiveTab() !== tab ||
      tab.largeFileMode ||
      !usesSource(tab) ||
      isComposing() ||
      !prepareDocument()
    )
      return;
    syncActiveTabContent();
    if (!tab.largeFileMode) applySourceToggle(tab, "rich", targetScroll);
  } finally {
    if (pendingToggle?.token === token) pendingToggle = null;
    release();
  }
}
function toggleSourceMode(): void {
  if (isLargeFile()) {
    showToast(singleSourceTip);
    return;
  }
  const tab = getActiveTab();
  if (
    !tab ||
    tabsStore.getState().isClosingWindow ||
    (!rightOnly && !prepareDocument()) ||
    isComposing()
  )
    return;
  syncActiveTabContent();
  if (tab.largeFileMode) return;
  // 分屏同步开启时，优先沿用对侧互补栏的当前阅读位置，避免切换角色时跳页或被聚焦拉到文末
  const syncedScroll =
    usesSplit(tab) && getSettings().splitSyncScroll !== false
      ? usesSource(tab)
        ? $("split-preview").scrollTop
        : $("split-source").scrollTop
      : null;
  const targetScroll = syncedScroll ?? tab.scrollTop ?? 0;
  const targetMode: ViewMode = usesSource(tab) ? "rich" : "source";
  if (
    pendingToggle?.tab === tab &&
    pendingToggle.targetMode === targetMode &&
    pendingToggle.token === activationSeq
  )
    return;
  const token = ++activationSeq;
  if (targetMode === "rich" && isHeavyRichMount(tab, "rich")) {
    void toggleSourceToHeavyRich(tab, targetScroll, token);
    return;
  }
  applySourceToggle(tab, targetMode, targetScroll);
}

function toggleSplitPane(force?: boolean): void {
  if (isLargeFile()) {
    showToast(singleSourceTip);
    return;
  }
  const tab = getActiveTab();
  if (!tab || !prepareDocument() || tab.largeFileMode) return;
  const deferred = tab.deferSplitPreview === true;
  // 用户主动点击分屏按钮：清除该标签页的延迟预览标记；即使全局分屏偏好已开着也视为开启本页分屏预览
  if (deferred) tab.deferSplitPreview = false;
  resetSplit();
  lastSource = null;
  const nextSplit = force !== undefined ? force : deferred ? true : !getViewState().splitOpen;
  setSplitOpen(nextSplit);
  displayMode(tab);
  syncSplitPane();
  refreshLayout();
}

let splitDiagrams: SplitDiagrams | null = null;
let splitTimer = 0,
  splitDeadline = 0,
  composing = false,
  rightOnly = false;
// 分屏预览最近一次渲染时对应的标签与编辑版本；与当前不一致说明预览还没跟上最新编辑
let previewRevision = -1,
  previewTabId = "";
function clearSplitTimers() {
  window.clearTimeout(splitTimer);
  window.clearTimeout(splitDeadline);
  splitTimer = splitDeadline = 0;
}
function resetSplit() {
  clearJumpHighlights();
  splitDiagrams?.dispose();
  splitDiagrams = null;
  immersivePeek.closeQuickMenu();
  cancelSplit();
  $("split-preview").replaceChildren();
  rightOnly = richScroll.inert = false;
  writeSource(splitSource, "");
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
type PendingSplit = { tabId: string; epoch: number; revision: number; side: 0 | 1 };
let pendingSplit: PendingSplit | undefined,
  splitEpoch = 0;
function cancelSplit() {
  splitEpoch++;
  clearSplitTimers();
  pendingSplit = undefined;
}
function scheduleSplit(side: 0 | 1) {
  const tab = getActiveTab();
  if (!tab || !usesSplit(tab)) return;
  splitScroll.editing(side);
  const epoch = splitEpoch;
  pendingSplit = { tabId: tab.id, epoch, revision: tab.editRevision, side };
  if (isComposing()) return;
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
  if (isComposing()) return false;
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
  const md = getCurrentMarkdown();
  cancelSplit();
  tab.content = md;
  if (isLargeDocument(md)) {
    if (!hasPendingHtml(tab))
      enterLarge(tab, md, job.side ? splitSource : usesSource() ? primarySource : undefined);
    return true;
  }
  if (!tab.savedDoc && tab.dirty && md === tab.savedContent) {
    reconcileEdit(tab, true);
    renderTabBar();
  }
  syncSplitPane(md);
  return true;
}
function updateRight(text: string) {
  const src = splitSource,
    old = src.value;
  if (old === text) return;
  const { selectionStart, selectionEnd, selectionDirection, scrollTop, scrollLeft } = src;
  let a = 0,
    b = old.length,
    c = text.length;
  while (a < b && a < c && old[a] === text[a]) a++;
  while (b > a && c > a && old[b - 1] === text[c - 1]) {
    b--;
    c--;
  }
  const shift = (p: number, end: boolean) => (p <= a ? p : p >= b ? p + c - b : end ? c : a);
  writeSource(src, text);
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
  if (!usesSplit() || !usesSource()) return false;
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
  if (!usesSplit()) return false;
  // 左富文本右源码没有右侧预览：只把待处理的编辑同步到右栏，不再重复整篇同步
  if (!usesSource()) {
    if (pendingSplit && !isComposing()) flushSplit();
    return false;
  }
  if (!splitPreviewStale()) return true;
  if (isComposing()) return false;
  if (pendingSplit) flushSplit();
  // 待刷新任务被取消（例如版本已变）时仍按最新文稿同步一次，避免停在旧预览上
  if (splitPreviewStale() && !isComposing()) syncSplitPane();
  return usesSplit() && usesSource() && !splitPreviewStale();
}

function syncSplitPane(markdown?: string): void {
  if (!usesSplit() || isComposing() || rightOnly) return;
  if (pendingSplit) {
    flushSplit();
    return;
  }
  const md = markdown ?? getCurrentMarkdown();
  if (isLargeDocument(md)) {
    const tab = getActiveTab()!;
    if (!hasPendingHtml(tab)) enterLarge(tab, md, usesSource() ? primarySource : undefined);
    return;
  }
  let anchors: PreviewAnchor[] = [];
  const showPreview = usesSource();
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
      getSoftLineBreaks(),
      isTabMdx(),
    );
    anchors = rendered.anchors;
    const tabId = getActiveTabId();
    const next: SplitDiagrams = prepareSplitDiagrams(rendered.fragment, anchors, splitDiagrams, {
      tabId,
      preview: prev,
      isCurrent: () =>
        splitDiagrams === next && usesSplit() && usesSource() && getActiveTabId() === tabId,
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
      () => splitDiagrams === next && usesSplit() && usesSource() && getActiveTabId() === tabId,
    );
  }
  if (getSettings().splitSyncScroll === false) {
    // 关闭同步滚动只停两侧联动，预览行号锚点仍要随渲染更新，供大纲跳转高亮查询
    splitScroll.setPreview(showPreview ? anchors : []);
    return;
  }
  const lines = showPreview
    ? []
    : original?.doc === blueEd.editor.state.doc
      ? matchSourceBlocks(md, blueEd.editor.getJSON(), isTabMdx())
      : richSnapshot().blockLines;
  splitScroll.attach(
    showPreview ? primarySource : richScroll,
    showPreview ? prev : src,
    () => (showPreview ? [] : blueEd.blockAnchors(lines)),
    anchors,
  );
}

// ---------- 其他高频动作 ----------
function runCnTypography(): void {
  if (isComposing()) {
    showToast("请先完成输入");
    return;
  }
  if (isLargeFile()) {
    showToast(singleSourceTip);
    return;
  }
  if (usesSource()) {
    showToast("请切回所见即所得模式执行可撤销排版修正");
    return;
  }
  const count = applyCnTypographyToEditor(blueEd.editor);
  showToast(
    count ? `中文排版修正完成：${count} 处（可按 Ctrl+Z 撤销）` : "当前排版已很规范，无需修正",
  );
}

/** 写入剪贴板并给出结果提示，失败时不再静默吞掉 */
async function copyTextToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    showToast("已复制选区为 Markdown 源码");
  } catch (err) {
    console.error("写入剪贴板失败：", err);
    showToast("复制失败，请检查剪贴板权限后重试");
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

async function openWorkspaceFolder(dir: string, { persist }: { persist: boolean }): Promise<void> {
  toggleSidebar(true, persist);
  switchSidebarPane("files", { persist, autoFocus: false });
  await setWorkspaceDir(dir);
  void refreshRecentWorkspaces();
}

function closeCurrentFolder(): void {
  const hadWorkspace = hasWorkspaceDir();
  closeWorkspaceDir();
  void refreshRecentWorkspaces();
  const fsSupported = bridge.isFsApiSupported();
  showToast(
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
    showToast("当前浏览器不支持本地文件夹访问，请使用桌面版 Chrome 或 Edge");
    return;
  }
  try {
    const dir = await bridge.pickFolder();
    if (dir) await openWorkspaceFolder(dir, { persist: false });
  } catch (err) {
    showToast(`打开文件夹失败：${err instanceof Error ? err.message : String(err)}`);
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
      showToast("未获得文件夹读写权限，无法切换到该工作区");
      return;
    }
    await openWorkspaceFolder(root, { persist: false });
    const ws = bridge.getActiveWorkspace();
    if (ws?.readOnly) {
      showToast(`已以只读模式打开「${ws.name}」`);
    }
  } catch (err) {
    void refreshRecentWorkspaces();
    showToast(`切换工作区失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

async function removeRecentWorkspaceById(id: string): Promise<void> {
  await bridge.removeRecentWorkspace(id);
  if (workspaceStore.getState().pendingWorkspace?.id === id) {
    clearPendingWorkspace();
  }
  await refreshRecentWorkspaces();
}

// ---------- 绑定全部 UI 事件与快捷键 ----------
function bindEvents(): void {
  bindWidthResizers();
  bindWidthPopover();
  bindSkinControls();
  bindCustomCssControls();
  bindPublishDialogEvents();
  bindHistoryDialogEvents();
  bindHelpDialogEvents();
  bindExternalChangeBanner();
  bindFileTreeEvents();
  bindFindAndCmdEvents();
  bindSplitPreviewLinks();
  bindSettingsDialogEvents();

  // 对话框关闭按钮与 closedby 低版本兼容兜底
  document.querySelectorAll<HTMLElement>("[data-close-dialog]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.closeDialog!;
      $<HTMLDialogElement>(id).close();
    });
  });

  if (!("closedBy" in HTMLDialogElement.prototype)) {
    document.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]').forEach((dialog) => {
      let activeOutsidePointerId: number | null = null;
      const isOut = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return (
          e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
        );
      };
      dialog.addEventListener("pointerdown", (e) => {
        const outside =
          e.isPrimary &&
          e.button === 0 &&
          dialog.open &&
          dialog.getAttribute("closedby") === "any" &&
          isOut(e);
        activeOutsidePointerId = outside ? e.pointerId : null;
      });
      dialog.addEventListener("pointerup", (e) => {
        const startedOutside =
          activeOutsidePointerId !== null && e.pointerId === activeOutsidePointerId;
        activeOutsidePointerId = null;
        if (startedOutside && dialog.open && isOut(e) && dialog.getAttribute("closedby") === "any")
          dialog.close();
      });
      dialog.addEventListener("pointercancel", () => {
        activeOutsidePointerId = null;
      });
      dialog.addEventListener("close", () => {
        activeOutsidePointerId = null;
      });
    });
  }

  for (const btn of [peekTrigger, $("btn-immersive")])
    btn.addEventListener("mousedown", (e) => e.preventDefault());
  peekTrigger.addEventListener("click", togglePeek);
  $("btn-immersive").addEventListener("click", () => toggleImmersive());
  $("btn-sidebar").addEventListener("click", () => toggleSidebar());
  $("btn-new-tab").addEventListener("click", () => createTab({ title: "未命名.md", content: "" }));
  $("btn-cmd").addEventListener("click", () => openCmdPalette());
  $("btn-split").addEventListener("click", () => toggleSplitPane());
  $("btn-source").addEventListener("click", toggleSourceMode);
  $("btn-publish").addEventListener("click", () => openPublishDialog("wechat"));
  $("btn-settings").addEventListener("click", () => void openSettingsDialog());
  $("btn-help").addEventListener("click", openHelpDialog);
  $("btn-version").addEventListener("click", () => void openUpdateDialog(true));

  const sidebarTabs = [...document.querySelectorAll<HTMLElement>(".stab")];
  sidebarTabs.forEach((btn) => {
    btn.setAttribute("aria-controls", `pane-${btn.dataset.pane}`);
    btn.addEventListener("keydown", (e) => {
      if (e.isComposing || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      const visibleTabs = sidebarTabs.filter((t) => !t.classList.contains("hidden"));
      const idx = visibleTabs.indexOf(btn);
      if (idx < 0 || !visibleTabs.length) return;
      const count = visibleTabs.length;
      const next =
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? count - 1
            : (idx + count + (e.key === "ArrowLeft" ? -1 : 1)) % count;
      switchSidebarPane(normalizeSidebarPane(visibleTabs[next].dataset.pane), {
        persist: true,
        autoFocus: false,
      });
      visibleTabs[next].focus();
    });
    btn.addEventListener("click", () =>
      switchSidebarPane(normalizeSidebarPane(btn.dataset.pane), { persist: true, autoFocus: true }),
    );
  });
  $("btn-outline-right").addEventListener("click", () => setOutlineDock("right", "left-button"));
  $("btn-outline-left").addEventListener("click", () => setOutlineDock("left", "right-button"));

  // 每次合成都持有独立对象，上一轮的延迟回调不能提交下一轮的输入。
  let composition: { tab: DocTab; el: EventTarget; revision: number } | undefined;
  function onSourceInput(src: HTMLTextAreaElement): void {
    const tab = getActiveTab();
    if (!tab || (src === primarySource ? !usesSource() : !usesSplit() || usesSource())) return;
    markSourceChanged(src);
    if (pendingSplit?.side === 0 && src === splitSource) cancelSplit();
    tab.content = src.value;
    if (!isComposing() && !tab.largeFileMode) {
      if (isLargeDocument(tab.content)) enterLarge(tab, tab.content, src);
      else if (src === splitSource) reloadRight(tab);
    }
    const pending = composition;
    const ownInput =
      pending && pending.tab === tab && pending.el === src && pending.revision === tab.editRevision;
    recordEdit(tab, true);
    if (ownInput) pending.revision = tab.editRevision;
    if (tab.largeFileMode || rightOnly) resetFindHits();
  }
  function reloadRight(tab: DocTab) {
    try {
      loadRichText(tab.content, richScroll.scrollTop);
      rightOnly = richScroll.inert = false;
    } catch {
      rightOnly = richScroll.inert = true;
      splitScroll.stop();
      showToast("预览失败，右栏已保留完整源码，请切到源码继续编辑");
    }
  }
  for (const src of [primarySource, splitSource])
    src.addEventListener("input", () => onSourceInput(src));
  for (const [side, el] of [richScroll, splitSource].entries()) {
    for (const event of ["pointerdown", "focus", "beforeinput"])
      el.addEventListener(
        event,
        (e) => {
          if (
            rightOnly ||
            !usesSplit() ||
            usesSource() ||
            pendingSplit?.side === side ||
            (!side && !pendingSplit)
          )
            return;
          if (!prepareDocument() || !usesSplit()) {
            e.preventDefault();
            if (event === "focus" && side) splitSource.blur();
          }
        },
        true,
      );
  }
  for (const el of [primarySource, richScroll, splitSource]) {
    el.addEventListener(
      "compositionstart",
      () => {
        flushSplit();
        const tab = getActiveTab();
        if (!tab) return;
        composition = { tab, el, revision: tab.editRevision };
        composing = true;
        stopAuto(tab);
        clearSplitTimers();
      },
      true,
    );
    el.addEventListener("compositionend", () => {
      const pending = composition;
      if (!pending || pending.el !== el) return;
      const { tab } = pending;
      const finish = () => {
        if (pending !== composition) return;
        if (blueEd.editor.view.composing) {
          window.setTimeout(finish, 10);
          return;
        }
        composition = undefined;
        composing = false;
        if (
          tab !== getActiveTab() ||
          (el === splitSource &&
            (pending.revision !== tab.editRevision || !usesSplit(tab) || usesSource(tab)))
        )
          return;
        // 右栏组字结束后左栏富文本会重载成新文档，先记下旧文档引用用于判断是否真的换了文档
        const prevDoc = el === splitSource ? blueEd.editor.state.doc : undefined;
        if (el instanceof HTMLTextAreaElement) {
          if (tab.content !== el.value) onSourceInput(el);
          else if (!tab.largeFileMode && isLargeDocument(el.value, tab.diskBytes))
            enterLarge(tab, el.value, el);
          else if (el === splitSource && pendingSplit?.side === 1) reloadRight(tab);
        }
        flushSplit();
        if (el === splitSource && !rightOnly && blueEd.editor.state.doc !== prevDoc)
          refreshWordsAndOutline();
        if (pendingLineBreakRefresh) applyLineBreakDisplay();
        scheduleAuto(tab);
        wakeDeferred();
      };
      // textarea 的末次 input 可能晚于微任务，下一任务再切换视图。
      if (el === splitSource) window.setTimeout(finish, 0);
      else queueMicrotask(finish);
    });
  }
  for (const kind of ["paste", "drop"] as const)
    richScroll.addEventListener(
      kind,
      (event) => {
        const e = event as ClipboardEvent | DragEvent;
        if (
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement ||
          usesSource()
        )
          return;
        const data = "clipboardData" in e ? e.clipboardData : e.dataTransfer;
        if (!data?.getData || data.files?.length) return;
        const text = data.getData("text/plain");
        if (isLargeDocument(text)) {
          if (kind === "paste") return;
          const drop = e as DragEvent;
          const view = blueEd.editor.view;
          const pos = !view.dragging && view.posAtCoords({ left: drop.clientX, top: drop.clientY });
          if (pos) handleLargePaste(text, pos.pos);
          else showToast(pasteTip);
        } else if (isLargeDocument(data.getData("text/html") || "")) showToast(pasteTip);
        else return;
        e.preventDefault();
        e.stopPropagation();
      },
      true,
    );

  // 专注模式打字退隐：编辑器按键即触发淡出，移动鼠标超过阈值或移入顶底栏复原
  $("editor-mount").addEventListener("keydown", (e) => {
    if (!getViewState().focusMode || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.length === 1 || e.key === "Backspace" || e.key === "Enter" || e.key === "Delete") {
      markTypingActivity();
    }
  });
  $("topbar").addEventListener("mouseenter", clearTypingState);
  $("topbar").addEventListener("focusin", clearTypingState);
  $("statusbar").addEventListener("mouseenter", clearTypingState);
  $("statusbar").addEventListener("focusin", clearTypingState);
  window.addEventListener("mousemove", handleTypingPointerMove);

  $("btn-split-sync").addEventListener("click", () => {
    if (!usesSplit() || !prepareDocument() || !usesSplit()) return;
    const nextSync = getSettings().splitSyncScroll === false;
    patchSettings({ splitSyncScroll: nextSync });
    updateSplitControls();
    void bridge.settingsSet({ splitSyncScroll: nextSync });
    splitScroll.stop(false);
    if (nextSync) syncSplitPane();
  });

  $("btn-history").addEventListener("click", () => void openHistoryDialog());
  // Ctrl/Cmd + 鼠标滚轮调节文档显示字号（拦截 WebView2 默认整页缩放）
  window.addEventListener("wheel", handleWheelZoom, { passive: false });

  const saveOnBlur = () => getTabs().forEach(triggerAuto);
  window.addEventListener("blur", saveOnBlur);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      saveOnBlur();
      pauseWindowRecheckForHidden();
    } else {
      checkDiagramDate();
      refreshReferencedWatches();
      wakeDeferred();
      scheduleWindowRecheck();
    }
  });
  // 浏览器预览仍保留关闭提示，桌面端由窗口关闭请求统一处理。
  window.addEventListener("beforeunload", (e) => {
    if (tabsStore.getState().isClosingWindow) return;
    flushEditorFontSizeSave();
    flushEditorLineHeightSave();
    if (getTabs().some((t) => t.dirty || t.missingOnDisk || hasPendingHtml(t))) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  // HTML 输入框会拦截冒泡，只在捕获阶段接管文档快捷键。
  richScroll.addEventListener(
    "keydown",
    (e) => {
      if (
        !(e.target instanceof HTMLTextAreaElement) ||
        !e.target.matches(".raw-html-source, .mdx-source") ||
        !(e.ctrlKey || e.metaKey) ||
        e.altKey ||
        composing ||
        e.isComposing ||
        e.keyCode === 229 ||
        tabsStore.getState().isClosingWindow
      )
        return;
      const key = e.key.toLowerCase();
      if (key !== "s" && (e.shiftKey || !["w", "/"].includes(key))) return;
      e.preventDefault();
      if (key === "s") void saveActiveTab(e.shiftKey);
      else if (key === "w") void closeTab(getActiveTabId());
      else toggleSourceMode();
    },
    true,
  );

  // Ctrl/⌘+P 单独放在 window 捕获阶段：HTML 源码框、公式输入框与语言搜索框都会拦截冒泡，
  // 捕获阶段能保证它们里面按打印快捷键也进入统一的排版打印入口；弹窗打开时仍由 deferToDialog 拦截。
  window.addEventListener(
    "keydown",
    (e) => {
      if (
        e.isComposing ||
        e.keyCode === 229 ||
        composing ||
        e.defaultPrevented ||
        deferToDialog(e) ||
        tabsStore.getState().isClosingWindow
      )
        return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        void printCurrentDocument();
      }
    },
    true,
  );

  // 全局快捷键
  window.addEventListener("keydown", (e) => {
    if (
      e.isComposing ||
      e.keyCode === 229 ||
      composing ||
      e.defaultPrevented ||
      deferToDialog(e) ||
      tabsStore.getState().isClosingWindow
    )
      return;
    const mod = e.ctrlKey || e.metaKey;
    const cs = getSettings().customShortcuts;
    if (
      $("math-popover").classList.contains("hidden") &&
      $("slash-menu").classList.contains("hidden")
    ) {
      if (
        matchesActionShortcut(e, "toggleOutline", cs) &&
        (isFindBarFocused() || blueEd.editor.view.composing)
      )
        return;
      if (
        matchesActionShortcut(e, "toggleOutline", cs) &&
        !e.repeat &&
        !immersivePeek.isQuickMenuOpen() &&
        !isLargeFile() &&
        usesSplit()
      ) {
        prepareSplitPreviewForJump();
      }
      if (!isLargeFile() && immersivePeek.handleKeyDown(e)) return;
      if (matchesActionShortcut(e, "toggleImmersive", cs)) {
        e.preventDefault();
        if (!e.repeat) toggleImmersive();
        return;
      }
      if (matchesActionShortcut(e, "cmdPalette", cs)) {
        e.preventDefault();
        openCmdPalette();
        return;
      }
    }
    if (mod && e.altKey && e.shiftKey && (e.key === "0" || e.code === "Digit0")) {
      // 盲操急救：无视样式状态，直接清空外部主题和内联 CSS
      e.preventDefault();
      resetCustomAppearance();
    } else if (e.key === "F1") {
      e.preventDefault();
      openHelpDialog();
    } else if (mod && !e.shiftKey && !e.altKey && e.key === ",") {
      e.preventDefault();
      void openSettingsDialog();
    } else if (mod && !e.altKey && (e.key === "=" || e.key === "+" || e.code === "NumpadAdd")) {
      e.preventDefault();
      if (!hasOpenModalDialog()) stepEditorFontSize(1);
    } else if (
      mod &&
      !e.altKey &&
      (e.key === "-" || e.key === "_" || e.code === "NumpadSubtract")
    ) {
      e.preventDefault();
      if (!hasOpenModalDialog()) stepEditorFontSize(-1);
    } else if (mod && !e.shiftKey && !e.altKey && (e.key === "0" || e.code === "Numpad0")) {
      e.preventDefault();
      if (!hasOpenModalDialog()) resetEditorFontSize();
    } else if (matchesActionShortcut(e, "cmdPalette", cs)) {
      e.preventDefault();
      openCmdPalette();
    } else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void saveActiveTab(false);
    } else if (mod && e.shiftKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void saveActiveTab(true);
    } else if (
      (mod && !e.shiftKey && e.key.toLowerCase() === "o") ||
      (e.altKey && !mod && !e.shiftKey && e.key.toLowerCase() === "o")
    ) {
      e.preventDefault();
      if (!bridge.isFsApiSupported()) {
        showToast("当前浏览器不支持打开本地文件夹，如需编辑本地文件请使用桌面端 Chrome / Edge");
      } else {
        void pickAndOpenFolder();
      }
    } else if (matchesActionShortcut(e, "openCloudWorkspace", cs)) {
      e.preventDefault();
      openCloudWorkspaceDialog();
    } else if (
      (mod && !e.shiftKey && e.key.toLowerCase() === "n") ||
      (e.altKey && !mod && !e.shiftKey && e.key.toLowerCase() === "n")
    ) {
      e.preventDefault();
      createTab({ title: "未命名.md", content: "" });
    } else if (
      (mod && !e.shiftKey && e.key.toLowerCase() === "w") ||
      (e.altKey && !mod && !e.shiftKey && e.key.toLowerCase() === "w")
    ) {
      e.preventDefault();
      void closeTab(getActiveTabId());
    } else if (mod && !e.shiftKey && e.key.toLowerCase() === "f") {
      e.preventDefault();
      immersivePeek.closeQuickMenu();
      openFindBar();
    } else if (matchesActionShortcut(e, "searchWorkspace", cs)) {
      e.preventDefault();
      toggleSidebar(true, false);
      switchSidebarPane("search", { persist: false, autoFocus: true });
    } else if (matchesActionShortcut(e, "toggleSidebar", cs)) {
      // 默认键 Mod+B 在编辑区内留给加粗；自定义为其他组合时全局可用
      const isDefaultSidebarKey = getEffectiveShortcut("toggleSidebar", cs) === "Mod+B";
      if (!isDefaultSidebarKey || !document.activeElement?.closest(".ProseMirror")) {
        e.preventDefault();
        toggleSidebar();
      }
    } else if (matchesActionShortcut(e, "toggleSplit", cs)) {
      e.preventDefault();
      toggleSplitPane();
    } else if (matchesActionShortcut(e, "toggleSource", cs)) {
      e.preventDefault();
      toggleSourceMode();
    } else if (matchesActionShortcut(e, "toggleFocusMode", cs)) {
      e.preventDefault();
      setFocusMode(!getViewState().focusMode);
    } else if (matchesActionShortcut(e, "toggleTypewriterMode", cs)) {
      e.preventDefault();
      setTypewriterMode(!getViewState().typewriterMode);
    } else if (matchesActionShortcut(e, "cnTypography", cs)) {
      e.preventDefault();
      runCnTypography();
    } else if (matchesActionShortcut(e, "toggleLightDark", cs)) {
      e.preventDefault();
      toggleLightDarkSkin();
    } else if (
      (e.key === "F2" || e.key === "Delete") &&
      !mod &&
      !e.shiftKey &&
      !e.altKey &&
      !hasOpenModalDialog() &&
      !document.activeElement?.closest(
        '.ProseMirror, input, textarea, select, [contenteditable="true"]',
      ) &&
      !getViewState().immersiveMode &&
      !immersivePeek.isQuickMenuOpen() &&
      !$("sidebar").classList.contains("hidden") &&
      !$("pane-files").classList.contains("hidden") &&
      getSelectedTree().path &&
      getSelectedTree().kind
    ) {
      e.preventDefault();
      const selected = getSelectedTree();
      if (e.key === "F2") startInlineTreeRename(selected.path!, selected.kind!);
      else void deleteTreeItem(selected.path!, selected.kind!);
    } else if (matchesActionShortcut(e, "openPublish", cs)) {
      e.preventDefault();
      openPublishDialog("wechat");
    } else if (matchesActionShortcut(e, "copyMarkdown", cs)) {
      e.preventDefault();
      void copySelectionAsMarkdown();
    }
  });
}

// ---------- 外部同步与聚焦核对协调 ----------
function baseInteractionBlocked(ignoreDialogId?: string): boolean {
  const { isClosingWindow, closingTab, fileChanges } = tabsStore.getState();
  return (
    !settingsStore.getState().bootReady ||
    isClosingWindow ||
    Boolean(closingTab) ||
    fileChanges > 0 ||
    isComposing() ||
    composing ||
    hasOpenModalDialog(ignoreDialogId)
  );
}

function syncInteractionBlocked(ignoreDialogId?: string): boolean {
  return baseInteractionBlocked(ignoreDialogId) || isTreeLocalBusy();
}

const FOCUS_COALESCE_MS = 100;
const FOCUS_MIN_INTERVAL_MS = 750;
let focusTriggerTimer = 0;
let focusLastStartedAt = -Infinity;
let windowRecheckPending = false;
let syncSubscriptionsDisposed = false;

function cancelWindowRecheck(): void {
  if (focusTriggerTimer) {
    window.clearTimeout(focusTriggerTimer);
    focusTriggerTimer = 0;
  }
}

function pauseWindowRecheckForHidden(): void {
  if (syncSubscriptionsDisposed) return;
  cancelWindowRecheck();
  windowRecheckPending = true;
}

function windowRecheckReady(): boolean {
  return (
    settingsStore.getState().bootReady &&
    !tabsStore.getState().isClosingWindow &&
    document.visibilityState !== "hidden"
  );
}

function scheduleWindowRecheck(): void {
  if (syncSubscriptionsDisposed) return;
  if (document.visibilityState === "hidden") {
    pauseWindowRecheckForHidden();
    return;
  }
  windowRecheckPending = true;
  if (focusTriggerTimer) return;
  const now = performance.now();
  const wait = Math.max(FOCUS_COALESCE_MS, focusLastStartedAt + FOCUS_MIN_INTERVAL_MS - now);
  focusTriggerTimer = window.setTimeout(() => {
    focusTriggerTimer = 0;
    if (syncSubscriptionsDisposed) return;
    if (document.visibilityState === "hidden" || !windowRecheckReady()) {
      windowRecheckPending = true;
      return;
    }
    focusLastStartedAt = performance.now();
    void runWindowRecheck();
  }, wait);
}

async function runWindowRecheck(): Promise<void> {
  if (syncSubscriptionsDisposed) return;
  if (document.visibilityState === "hidden" || !windowRecheckReady()) {
    windowRecheckPending = true;
    return;
  }
  windowRecheckPending = false;
  await bridge.checkWatchedFiles().catch(() => {});
  const docCheck = checkActiveOnFocus().catch(() => {});
  if (hasWorkspaceDir() && bridge.getActiveWorkspaceKind() === "local") {
    requestSilentTreeRefresh();
  }
  await docCheck;
}

function wakeDeferred(): void {
  flushDeferredTreeRefresh();
  wakeExternalSyncActions();
  if (windowRecheckPending && !focusTriggerTimer && windowRecheckReady()) {
    scheduleWindowRecheck();
  }
}

async function bootstrap(): Promise<void> {
  sessionSaver.pause();
  const launchQueue = initLaunchQueue(async (handles) => {
    await openStandaloneFileHandles(handles);
  });
  window.addEventListener("pagehide", () => launchQueue.dispose(), { once: true });
  applyPlatformClasses();
  setAppShellHandlers({
    onActivateTab: (id) => activateTab(id),
    onCloseTab: (id) => void closeTab(id),
    onExternalPrimary: handleExternalPrimaryAction,
    onExternalDiff: () => void showExternalConflictDiff(),
    onExternalIgnore: ignoreExternalChange,
    onPickFolder: () => void pickAndOpenFolder(),
    onOpenCloudWorkspace: openCloudWorkspaceDialog,
    onCloudWorkspaceConnected: (meta) => {
      void openWorkspaceFolder(meta.rootPath, { persist: false }).then(() => {
        if (meta.readOnly) showToast(`已以只读模式打开「${meta.name}」`);
        else showToast(`已连接云端仓库「${meta.name}」`);
      });
    },
    onCloseFolder: () => closeCurrentFolder(),
    onOpenRecentWorkspace: (id) => void openRecentWorkspaceById(id),
    onRemoveRecentWorkspace: (id) => void removeRecentWorkspaceById(id),
    onRefreshRecentWorkspaces: () => void refreshRecentWorkspaces(),
  });
  setExternalBannerReactMode(true);
  window.addEventListener(
    "pagehide",
    () => {
      if (observerLayoutTimer) {
        window.clearTimeout(observerLayoutTimer);
        observerLayoutTimer = 0;
      }
      setExternalBannerReactMode(false);
      unmountApp();
    },
    { once: true },
  );
  bindEvents();

  // macOS 上用系统习惯的 ⌘K 展示命令面板快捷键
  if (isMac()) {
    $("btn-cmd").title = "命令面板 (⌘K 或 ⌘⇧P)";
    peekTrigger.querySelector("kbd")!.textContent = "⌘J";
    peekTrigger.title = "大纲目录 (⌘J)";
    $("btn-settings").title = "设置中心 (⌘,)";
  }

  const loaded = await bridge.settingsGet();
  if (wasSettingsLoadFailed()) {
    loaded.autoSave = false;
    showToast("设置读取失败，本次已暂停自动保存");
  }
  hydrateSettings(loaded);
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

  if (settings.sidebar === false) toggleSidebar(false, false);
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
    if (hasWorkspaceDir() && bridge.getActiveWorkspaceKind() === "local") {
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
  window.addEventListener(
    "pagehide",
    () => {
      syncSubscriptionsDisposed = true;
      cancelWindowRecheck();
      disposeFileTree();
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
    $("btn-version").title = `当前版本 ${label} · 点击查看与检查更新`;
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
    isRightOnly: () => rightOnly,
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
    cacheDelete: (tabId) => cache.delete(tabId),
    openFileByPath,
    saveActiveTab,
    showToast,
  });
  window.addEventListener("pagehide", () => webMcp.dispose(), { once: true });

  // 暴露便捷调试句柄用于性能测速与自动化回归验证
  (window as unknown as Record<string, unknown>).__blueV1 = {
    editor: blueEd,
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
