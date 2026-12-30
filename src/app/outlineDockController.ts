// 首帧防闪缓存、侧栏显隐/页签意图、右侧大纲停靠状态机以及字数统计与大纲渲染

import { APP_ID } from "../appInfo";
import type { AppEventBus } from "../core/eventBus";
import type { createBlueEditor } from "../editor/createEditor";
import { getResolvedLocale, t } from "../i18n";
import { bridge, wasSettingsLoadFailed } from "../services/bridge";
import { countDocumentWords } from "../services/typography";
import {
  getActiveTab,
  getSettings,
  getViewState,
  patchSettings,
  setOutlineFitsRight,
  setOutlineViewState,
  setSidebarOpen,
  setSidebarPane,
  setStatusMetrics,
  settingsStore,
  tabsStore,
  type DocTab,
} from "../store";
import { $ } from "../ui/dom";
import { selectSourceRange } from "../ui/findAndCmd";
import { extractPeekTargets } from "../ui/immersivePeek";
import { flashJumpTargets, flashSourceLine } from "../ui/jumpFlash";
import {
  DEFAULT_SIDEBAR_WIDTH,
  OUTLINE_DOCK_WIDTH,
  OUTLINE_MIN_STAGE_WIDTH,
  isMobileDrawerViewport,
  normalizeOutlineDock,
  resolveOutlineDock,
  type OutlineDock,
  type SidebarOptions,
  type SidebarPane,
} from "../ui/sidebarState";
import type { createSplitScroll } from "../ui/splitScroll";

const BOOT_SIDEBAR_KEY = `${APP_ID}:boot-sidebar`;
const BOOT_OUTLINE_DOCK_KEY = `${APP_ID}:boot-outline-dock`;
const BOOT_SIDEBAR_WIDTH_KEY = `${APP_ID}:boot-sidebar-width`;

export type OutlineDockSource = "left-button" | "right-button" | "command";

type OutlineHeading = { level: number; text: string; pos: number };
type OutlineSnapshot = {
  tabId: string;
  revision: number;
  source: boolean;
  heads: OutlineHeading[];
  totals: Map<string, number>;
  doc?: unknown;
  sourceText?: string;
};

const outlineKey = (h: Pick<OutlineHeading, "level" | "text">) => `${h.level}\0${h.text}`;

let activeOutlineClickHandler: ((index: number) => void) | null = null;

export function invokeOutlineItemClick(index: number): void {
  activeOutlineClickHandler?.(index);
}

export interface OutlineDockDeps {
  bus: AppEventBus;
  blueEd: ReturnType<typeof createBlueEditor>;
  primarySource: HTMLTextAreaElement;
  splitScroll: ReturnType<typeof createSplitScroll>;
  usesSource: (tab?: DocTab) => boolean;
  usesSplit: (tab?: DocTab) => boolean;
  isLargeFile: () => boolean;
  isComposing: () => boolean;
  currentSource: () => HTMLTextAreaElement | null;
  getCurrentMarkdown: () => string;
  lineStarts: (text: string) => number[];
  prepareSplitPreviewForJump: () => boolean;
  toggleImmersive: (animate?: boolean, beforeApply?: () => void) => void;
  queueSettingWrite: (task: () => Promise<void>) => void;
  showToast: (msg: string) => void;
}

export function createOutlineDockController(deps: OutlineDockDeps) {
  /** 最近一次已成功保存（或启动成功读取）的大纲停靠方向与左栏宽度，供首帧缓存使用 */
  let confirmedOutlineDock: OutlineDock = "left";
  let confirmedSidebarWidth = DEFAULT_SIDEBAR_WIDTH;

  /** 用户上一次手动选中的左栏页签（持久化），与本次实际显示的页分开 */
  let requestedSidebarPane: SidebarPane = "files";
  /** 当前实际显示的左栏页签，由 paintSidebarPane 按停靠状态算出 */
  let currentSidebarPane: SidebarPane = "files";
  /** 右侧大纲布局状态：只在内存中推算，不写入配置 */
  let outlineFitsRight = false;
  let outlineRightVisible = false;
  /** 上一轮已应用的大纲可见性，用于判断不可见→可见 */
  let outlineVisibleApplied = false;
  /** 启动早期观察回调先不挪动列表，等真实设置与布局接管后再同步 */
  let dockLayoutReady = false;
  /** 列表换过宿主且尚未重绘，始终可见时据此检查快照是否过期 */
  let outlineHostMoved = false;
  /** 同一篇文档大纲列表的滚动位置；隐藏或移动时保留，显示后再还原 */
  let outlineScrollTop = 0;
  let outlineScrollTab = "";
  let outlineDockSaveSeq = 0;

  let metaTimer: number | undefined;
  let outlineSnapshot: OutlineSnapshot | undefined;

  function initBootConfirmed(dock: OutlineDock, width: number): void {
    confirmedOutlineDock = dock;
    confirmedSidebarWidth = width;
  }

  function setConfirmedSidebarWidth(width: number): void {
    confirmedSidebarWidth = width;
  }

  function setDockLayoutReady(ready: boolean): void {
    dockLayoutReady = ready;
  }

  /** 同步写入首帧防闪缓存，供 public/boot.js 下次启动时在样式与主脚本生效前读取 */
  function syncBootCache(): void {
    // 配置读取失败时跳过写入，保留原文件与上次可用缓存
    if (wasSettingsLoadFailed()) return;
    try {
      const s = getSettings();
      // 侧边栏以持久化设置为准：Ctrl+Shift+F 等临时展开不改设置，不会污染下次启动的首帧状态
      localStorage.setItem(BOOT_SIDEBAR_KEY, s.sidebar !== false ? "1" : "0");
      localStorage.setItem(
        BOOT_OUTLINE_DOCK_KEY,
        confirmedOutlineDock === "right" ? "right" : "left",
      );
      localStorage.setItem(BOOT_SIDEBAR_WIDTH_KEY, String(confirmedSidebarWidth));
    } catch {
      // 无痕或存储受限环境下跳过，首帧防闪失效但不影响启动
    }
  }

  /** 移除首帧防闪标记与临时宽度变量，交回真实界面状态控制 */
  function clearBootClasses(): void {
    const root = document.documentElement;
    root.classList.remove("boot-sidebar-hidden", "boot-outline-right");
    root.style.removeProperty("--boot-sidebar-width");
  }

  function captureOutlineScroll(): void {
    if (!outlineVisibleApplied || !isOutlineVisible()) return;
    const tab = getActiveTab();
    if (!tab || outlineScrollTab !== tab.id) return;
    const ul = document.getElementById("outline-list");
    if (!ul) return;
    const inLayout = ul.offsetParent !== null || ul.clientHeight > 0;
    const domVisible =
      !ul.closest(".hidden") && !document.body.classList.contains("immersive-mode");
    if (!inLayout && !domVisible) return;
    outlineScrollTop = ul.scrollTop;
  }

  function applySidebarVisibility(next: boolean): void {
    captureOutlineScroll();
    const sb = $("sidebar");
    setSidebarOpen(next);
    sb.classList.toggle("hidden", !next);
    document.documentElement.classList.remove("boot-sidebar-hidden");
  }

  function toggleSidebar(force?: boolean, persist = true): void {
    captureOutlineScroll();
    const sb = $("sidebar");
    if (getViewState().immersiveMode) deps.toggleImmersive();
    const next = force !== undefined ? force : sb.classList.contains("hidden");
    applySidebarVisibility(next);
    deps.bus.emit("layout:refresh-requested", { immediate: true });
    if (persist) {
      patchSettings({ sidebar: next });
      syncBootCache();
      void bridge.settingsSet({ sidebar: next });
    }
  }

  function setDockInert(inert: boolean): void {
    const dock = $("outline-dock");
    (dock as HTMLElement & { inert: boolean }).inert = inert;
    if (dock.hasAttribute("inert") !== inert) dock.toggleAttribute("inert", inert);
  }

  /** 按停靠状态算出左侧实际显示的页并同步 store 与 DOM，不记偏好、不聚焦 */
  function paintSidebarPane(): void {
    const pane: SidebarPane =
      outlineFitsRight && requestedSidebarPane === "outline" ? "files" : requestedSidebarPane;
    currentSidebarPane = pane;
    setOutlineFitsRight(outlineFitsRight);
    setSidebarPane(pane);
    const hideOutlineTab = outlineFitsRight;
    document.querySelectorAll<HTMLButtonElement>(".stab").forEach((btn) => {
      if (btn.dataset.pane === "outline" && hideOutlineTab) {
        btn.classList.add("hidden");
        btn.classList.remove("active");
        btn.setAttribute("aria-selected", "false");
        btn.tabIndex = -1;
        return;
      }
      btn.classList.remove("hidden");
      const active = btn.dataset.pane === pane;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
      btn.tabIndex = active ? 0 : -1;
    });
    $("pane-files").classList.toggle("hidden", pane !== "files");
    $("pane-outline").classList.toggle("hidden", pane !== "outline");
    $("pane-search").classList.toggle("hidden", pane !== "search");
  }

  function switchSidebarPane(pane: SidebarPane, opts: SidebarOptions = {}): void {
    const { persist = false, autoFocus = true } = opts;
    captureOutlineScroll();
    requestedSidebarPane = pane;
    if (persist === true) {
      patchSettings({ sidebarPane: pane });
      void bridge.settingsSet({ sidebarPane: pane });
    }
    const wasVisible = outlineVisibleApplied;
    paintSidebarPane();
    const nowVisible = isOutlineVisible();
    if (nowVisible && (!wasVisible || requestedSidebarPane === "outline")) renderOutline();
    outlineVisibleApplied = nowVisible;
    if (pane === "search" && autoFocus) $<HTMLInputElement>("ws-search-input").focus();
  }

  /** 统一的大纲可见性判断 */
  function isOutlineVisible(): boolean {
    if (!getActiveTab()) return false;
    if (getViewState().immersiveMode) return false;
    if (!dockLayoutReady) {
      return !$("sidebar").classList.contains("hidden") && currentSidebarPane === "outline";
    }
    return (
      outlineRightVisible ||
      (!$("sidebar").classList.contains("hidden") && currentSidebarPane === "outline")
    );
  }

  function isHiddenOrInert(el: HTMLElement): boolean {
    let node: HTMLElement | null = el;
    while (node && node !== document.body) {
      if (node.classList.contains("hidden")) return true;
      if ((node as HTMLElement & { inert?: boolean }).inert === true || node.hasAttribute("inert"))
        return true;
      node = node.parentElement;
    }
    return false;
  }

  /** 自动布局让原焦点控件消失时，按优先级转到仍可见的操作 */
  function focusAfterOutlineLayout(): void {
    let target: HTMLElement | null = null;
    if (getViewState().immersiveMode) {
      target = $("btn-immersive");
    } else if (outlineRightVisible && !isHiddenOrInert($("outline-dock"))) {
      target = $("btn-outline-left");
    } else if (
      !$("pane-outline").classList.contains("hidden") &&
      !$("sidebar").classList.contains("hidden")
    ) {
      target = $("btn-outline-right");
    } else {
      const tab = !$("sidebar").classList.contains("hidden")
        ? document.querySelector<HTMLElement>(
            `.stab[data-pane="${currentSidebarPane}"]:not(.hidden)`,
          )
        : null;
      target = tab ?? $("btn-sidebar");
    }
    target?.focus?.({ preventScroll: true });
  }

  /**
   * 集中同步右侧大纲：先量工作区与左栏宽度算目标状态，再更新宿主、显隐与 inert、
   * 绘制左栏实际页，最后按可见性变化决定是否重绘与修复焦点。
   */
  function syncOutlineDock(): void {
    if (!dockLayoutReady) return;
    const workspace = document.getElementById("workspace");
    const sidebar = document.getElementById("sidebar");
    const dock = document.getElementById("outline-dock");
    if (!workspace || !sidebar || !dock) return;
    captureOutlineScroll();
    const drawer = isMobileDrawerViewport();
    const workspaceWidth = workspace.getBoundingClientRect().width;
    const leftWidth =
      sidebar.classList.contains("hidden") || drawer ? 0 : sidebar.getBoundingClientRect().width;
    const next = resolveOutlineDock(getSettings().outlineDock, {
      workspaceWidth,
      leftWidth,
      drawer,
      split: deps.usesSplit(),
      immersive: getViewState().immersiveMode,
    });
    const prevFits = outlineFitsRight;
    const prevRightVisible = outlineRightVisible;
    const wasVisible = outlineVisibleApplied;
    const activeBefore =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const tab = getActiveTab();
    const hostChanged = prevFits !== next.fitsRight;
    const rightChanged = prevRightVisible !== next.rightVisible;
    const crossed = prevFits !== next.fitsRight;
    if (hostChanged || rightChanged || crossed) deps.bus.emit("jump-highlights:clear");
    outlineFitsRight = next.fitsRight;
    outlineRightVisible = next.rightVisible;
    const rightButton = $("btn-outline-right");
    const avoided =
      normalizeOutlineDock(getSettings().outlineDock) === "right" && !next.rightVisible;
    const avoidTip = "已选择右侧，空间够用时自动移过去。可在命令面板收回左侧";
    const rightTitle = avoided ? avoidTip : "停靠到右侧";
    if (rightButton.title !== rightTitle) rightButton.title = rightTitle;
    if (rightButton.getAttribute("aria-description") !== (avoided ? avoidTip : "")) {
      rightButton.setAttribute("aria-description", avoided ? avoidTip : "");
    }
    const reserve = next.fitsRight ? "var(--outline-dock-width)" : "0px";
    if (workspace.style.getPropertyValue("--outline-reserve") !== reserve) {
      workspace.style.setProperty("--outline-reserve", reserve);
    }
    if (hostChanged) {
      outlineHostMoved = true;
    }
    paintSidebarPane();
    const hasDoc = !!tab;
    if (next.rightVisible) {
      if (dock.classList.contains("hidden")) dock.classList.remove("hidden");
      const hiddenContent = !hasDoc;
      const visibility = hiddenContent ? "hidden" : "";
      if (dock.style.visibility !== visibility) dock.style.visibility = visibility;
      setDockInert(hiddenContent);
    } else {
      if (!dock.classList.contains("hidden")) dock.classList.add("hidden");
      if (dock.style.visibility) dock.style.visibility = "";
      setDockInert(true);
    }
    const nowVisible = isOutlineVisible();
    outlineVisibleApplied = nowVisible;
    if (nowVisible) {
      if (!wasVisible || (outlineHostMoved && outlineIsStale())) renderOutline();
      outlineHostMoved = false;
      const ul = document.getElementById("outline-list");
      if (ul && tab && outlineScrollTab === tab.id) ul.scrollTop = outlineScrollTop;
    }
    if (
      activeBefore &&
      activeBefore !== document.body &&
      activeBefore !== document.documentElement &&
      isHiddenOrInert(activeBefore)
    ) {
      focusAfterOutlineLayout();
    }
  }

  function outlineDockBlockedNotice(): string | null {
    if (normalizeOutlineDock(getSettings().outlineDock) !== "right") return null;
    if (getViewState().immersiveMode) return "已选择右侧大纲。退出沉浸后，空间够用时会显示。";
    if (outlineRightVisible) return null;
    if (deps.usesSplit()) return "已选择右侧大纲。关闭分屏后，空间够用时会显示。";
    const drawer = isMobileDrawerViewport();
    const workspaceWidth = $("workspace").getBoundingClientRect().width;
    const sidebar = $("sidebar");
    if (
      !drawer &&
      !sidebar.classList.contains("hidden") &&
      workspaceWidth - OUTLINE_DOCK_WIDTH >= OUTLINE_MIN_STAGE_WIDTH
    ) {
      return "大纲暂留左侧。收起左栏或拉宽窗口后会移到右侧。";
    }
    return "窗口较窄，大纲暂留左侧。拉宽窗口后会移到右侧。";
  }

  function saveOutlineDockPreference(
    target: OutlineDock,
    changed: boolean,
    notice: string | null,
  ): void {
    if (!changed || wasSettingsLoadFailed()) return;
    const seq = ++outlineDockSaveSeq;
    deps.queueSettingWrite(async () => {
      try {
        await bridge.settingsSet({ outlineDock: target });
        confirmedOutlineDock = target;
        syncBootCache();
      } catch {
        if (seq !== outlineDockSaveSeq) return;
        deps.showToast(
          notice ? `${notice}设置没能保存，重启后可能恢复` : "设置没能保存，重启后可能恢复",
        );
      }
    });
  }

  function setOutlineDock(target: OutlineDock, source: OutlineDockSource = "command"): void {
    if (!settingsStore.getState().bootReady || tabsStore.getState().isClosingWindow) return;
    if (deps.isComposing()) {
      deps.showToast("请先完成输入");
      return;
    }
    captureOutlineScroll();
    const next = normalizeOutlineDock(target);
    const prev = normalizeOutlineDock(getSettings().outlineDock);
    const changed = prev !== next;
    const loadFailed = wasSettingsLoadFailed();
    if (next === "right") {
      deps.bus.emit("jump-highlights:clear");
      patchSettings({ outlineDock: "right" });
      deps.bus.emit("layout:refresh-requested", { immediate: true });
      const notice = outlineDockBlockedNotice();
      if (
        source === "left-button" &&
        outlineRightVisible &&
        !$("outline-dock").classList.contains("hidden")
      ) {
        $("btn-outline-left").focus({ preventScroll: true });
      }
      if (notice) deps.showToast(notice + (loadFailed ? "这次调整只在当前窗口生效" : ""));
      else if (loadFailed) deps.showToast("已停靠到右侧，设置读取失败，这次调整只在当前窗口生效");
      saveOutlineDockPreference("right", changed, notice);
      return;
    }
    deps.bus.emit("jump-highlights:clear");
    const wasImmersive = getViewState().immersiveMode;
    const applyFinalState = () => {
      patchSettings({ outlineDock: "left" });
      requestedSidebarPane = "outline";
      applySidebarVisibility(true);
    };
    if (wasImmersive) {
      deps.toggleImmersive(false, applyFinalState);
    } else {
      applyFinalState();
      deps.bus.emit("layout:refresh-requested", { immediate: true });
    }
    saveOutlineDockPreference("left", changed, null);
    if (loadFailed) deps.showToast("已收回左侧，设置读取失败，这次调整只在当前窗口生效");
    $("tab-outline").focus({ preventScroll: true });
  }

  // ---------- 字数与大纲 ----------
  function clearMetaTimer(): void {
    window.clearTimeout(metaTimer);
  }

  function scheduleMetaRefresh(): void {
    window.clearTimeout(metaTimer);
    if (deps.isLargeFile()) return;
    metaTimer = window.setTimeout(refreshWordsAndOutline, 220);
  }

  function refreshWordsAndOutline(): void {
    const tab = getActiveTab();
    if (tab?.largeFileMode) {
      setStatusMetrics({
        wordsText: t("status.largeFileWords"),
        wordsTitle:
          tab.diskBytes != null
            ? t("status.diskSize", { mb: (tab.diskBytes / 1e6).toFixed(1) })
            : t("status.charCount", { count: deps.primarySource.textLength }),
        readTimeText: "",
      });
      renderOutline();
      return;
    }
    const plain = deps.usesSource()
      ? $<HTMLTextAreaElement>("source-editor").value
      : deps.blueEd.editor.getText();
    const { chars, minutes } = countDocumentWords(plain);
    setStatusMetrics({
      wordsText: t("status.wordsCount", { count: chars.toLocaleString(getResolvedLocale()) }),
      wordsTitle: "",
      readTimeText: t("status.readingTime", { minutes }),
    });
    if (isOutlineVisible()) {
      renderOutline();
    }
  }

  function sourceHeadings(): OutlineHeading[] {
    if (deps.isLargeFile()) return [];
    const md = deps.getCurrentMarkdown();
    const starts = deps.lineStarts(md);
    return extractPeekTargets(md)
      .filter((t) => t.kind === "heading")
      .map((t) => ({ level: t.level, text: t.label, pos: starts[t.sourceLine] }));
  }

  // mode 标明 pos 的坐标系：'md' 是源文偏移，'pm' 是编辑器文档位置
  function jumpToHeadingPos(pos: number, mode: "md" | "pm"): void {
    deps.bus.emit("jump-highlights:clear");
    const src = mode === "md" ? deps.currentSource() : null;
    if (src) {
      if (deps.isLargeFile()) {
        selectSourceRange(pos, pos, src);
        return;
      }
      const previewReady = deps.usesSplit() ? deps.prepareSplitPreviewForJump() : false;
      selectSourceRange(pos, pos, src);
      const line = src.value.slice(0, pos).split("\n").length - 1;
      const targets: (Element | { el: Element; ephemeral: true } | null)[] = [];
      const band = flashSourceLine(src, pos);
      if (band) targets.push({ el: band, ephemeral: true });
      if (previewReady) {
        const preview = deps.splitScroll.previewAnchor(line);
        if (preview) targets.push(preview);
      }
      flashJumpTargets(targets);
      return;
    }
    deps.blueEd.scrollToPos(pos);
    deps.blueEd.flashHeading(pos);
  }

  function outlineIsStale(): boolean {
    const tab = getActiveTab();
    if (!outlineSnapshot || !tab || outlineSnapshot.tabId !== tab.id) return true;
    if (outlineSnapshot.revision !== tab.editRevision) return true;
    const source = deps.usesSource();
    if (outlineSnapshot.source !== source) return true;
    if (source) return outlineSnapshot.sourceText !== (deps.currentSource()?.value ?? "");
    return outlineSnapshot.doc !== deps.blueEd.editor.state.doc;
  }

  function relocateOutlineHeading(
    oldSnap: OutlineSnapshot,
    index: number,
    clicked: OutlineHeading,
  ): OutlineHeading | null {
    refreshWordsAndOutline();
    const newSnap = outlineSnapshot;
    if (!newSnap || newSnap.tabId !== oldSnap.tabId || newSnap.source !== oldSnap.source)
      return null;
    const key = outlineKey(clicked);
    if (oldSnap.totals.get(key) !== 1 || newSnap.totals.get(key) !== 1) return null;
    if (newSnap.heads.length !== oldSnap.heads.length) return null;
    for (let i = 0; i < oldSnap.heads.length; i++) {
      const before = oldSnap.heads[i],
        after = newSnap.heads[i];
      if (before.level !== after.level || before.text !== after.text) return null;
    }
    const oldHead = oldSnap.heads[index],
      moved = newSnap.heads[index];
    if (!oldHead || oldHead.level !== clicked.level || oldHead.text !== clicked.text) return null;
    if (!moved || moved.level !== clicked.level || moved.text !== clicked.text) return null;
    return moved;
  }

  function clearOutline(): void {
    outlineSnapshot = undefined;
    activeOutlineClickHandler = null;
    setOutlineViewState({
      outlineItems: [],
      outlineCountText: "",
      outlineEmptyMode: "none",
    });
  }

  function renderOutline(): void {
    const tab = getActiveTab();
    if (tab && outlineScrollTab !== tab.id) {
      outlineScrollTab = tab.id;
      outlineScrollTop = 0;
    }
    if (!tab) {
      clearOutline();
      return;
    }
    if (deps.isLargeFile()) {
      outlineSnapshot = undefined;
      activeOutlineClickHandler = null;
      setOutlineViewState({
        outlineItems: [],
        outlineCountText: "",
        outlineEmptyMode: "large-file",
      });
      return;
    }
    const source = deps.usesSource();
    const heads: OutlineHeading[] = source ? sourceHeadings() : deps.blueEd.getHeadings();
    const totals = new Map<string, number>();
    for (const h of heads) {
      const key = outlineKey(h);
      totals.set(key, (totals.get(key) ?? 0) + 1);
    }
    const snap: OutlineSnapshot | undefined = tab
      ? {
          tabId: tab.id,
          revision: tab.editRevision,
          source,
          heads,
          totals,
          doc: source ? undefined : deps.blueEd.editor.state.doc,
          sourceText: source ? (deps.currentSource()?.value ?? "") : undefined,
        }
      : undefined;
    outlineSnapshot = snap;
    if (!heads.length) {
      activeOutlineClickHandler = null;
      setOutlineViewState({
        outlineItems: [],
        outlineCountText: "0 个标题",
        outlineEmptyMode: "empty",
      });
      return;
    }
    activeOutlineClickHandler = (index: number) => {
      const h = heads[index];
      if (!h) return;
      let target: OutlineHeading | null;
      if (!outlineIsStale() && snap === outlineSnapshot) target = h;
      else if (snap) target = relocateOutlineHeading(snap, index, h);
      else {
        refreshWordsAndOutline();
        target = null;
      }
      if (!target) return;
      jumpToHeadingPos(target.pos, deps.usesSource() ? "md" : "pm");
      if (isMobileDrawerViewport()) toggleSidebar(false, false);
    };
    setOutlineViewState({
      outlineItems: heads,
      outlineCountText: `${heads.length} 个标题`,
      outlineEmptyMode: "none",
    });
  }

  return {
    initBootConfirmed,
    setConfirmedSidebarWidth,
    syncBootCache,
    clearBootClasses,
    setDockLayoutReady,
    captureOutlineScroll,
    applySidebarVisibility,
    toggleSidebar,
    switchSidebarPane,
    isOutlineVisible,
    syncOutlineDock,
    setOutlineDock,
    clearMetaTimer,
    clearOutline,
    scheduleMetaRefresh,
    refreshWordsAndOutline,
    sourceHeadings,
    jumpToHeadingPos,
    renderOutline,
  };
}
