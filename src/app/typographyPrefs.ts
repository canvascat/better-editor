// 平台标记、专注/打字机模式、字号/行高调节与侧栏/版心宽度交互

import type { AppEventBus } from "../core/eventBus";
import type { createBlueEditor } from "../editor/createEditor";
import { bridge, isMac, isWindows } from "../services/bridge";
import {
  DEFAULT_EDITOR_FONT_SIZE,
  DEFAULT_EDITOR_WIDTH,
  EDITOR_FONT_STEP,
  formatFontSizeLabel,
  getViewState,
  hasOpenModalDialog,
  patchSettings,
  setEditorFontSize,
  setEditorLineHeight,
  setEditorWidth,
  setFocusMode as setFocusModeState,
  setSidebarWidth,
  setTypewriterMode as setTypewriterModeState,
  setWidthPopoverOpen,
  settingsStore,
} from "../store";
import { $ } from "../ui/dom";
import { DEFAULT_SIDEBAR_WIDTH, sidebarDragPreference } from "../ui/sidebarState";

export function applyPlatformClasses(): void {
  const root = document.documentElement;
  if (isMac()) root.classList.add("platform-macos");
  else if (isWindows()) root.classList.add("platform-windows");
}

export interface TypographyDeps {
  bus: AppEventBus;
  blueEd: ReturnType<typeof createBlueEditor>;
  showToast: (msg: string) => void;
  setConfirmedSidebarWidth: (width: number) => void;
  syncBootCache: () => void;
}

export function createTypographyController(deps: TypographyDeps) {
  // ---------- 专注模式与打字退隐 ----------
  let typingFadeTimer: number | null = null;
  let lastTypingPointer: { x: number; y: number } | null = null;

  function clearTypingState(): void {
    if (typingFadeTimer !== null) {
      window.clearTimeout(typingFadeTimer);
      typingFadeTimer = null;
    }
    lastTypingPointer = null;
    document.body.classList.remove("is-typing");
  }

  function markTypingActivity(): void {
    if (!getViewState().focusMode) return;
    document.body.classList.add("is-typing");
    lastTypingPointer = null;
    if (typingFadeTimer !== null) window.clearTimeout(typingFadeTimer);
    typingFadeTimer = window.setTimeout(() => {
      typingFadeTimer = null;
      document.body.classList.remove("is-typing");
    }, 1800);
  }

  function handleTypingPointerMove(e: MouseEvent): void {
    if (!document.body.classList.contains("is-typing")) {
      lastTypingPointer = null;
      return;
    }
    if (!lastTypingPointer) {
      lastTypingPointer = { x: e.clientX, y: e.clientY };
      return;
    }
    if (Math.hypot(e.clientX - lastTypingPointer.x, e.clientY - lastTypingPointer.y) > 24) {
      clearTypingState();
    }
  }

  function setFocusMode(on: boolean): void {
    setFocusModeState(on);
    document.body.classList.toggle("focus-mode", on);
    if (!on) clearTypingState();
    patchSettings({ focusMode: on });
    deps.blueEd.refreshFocusBlock();
    void bridge.settingsSet({ focusMode: on });
  }

  function setTypewriterMode(on: boolean): void {
    setTypewriterModeState(on);
    document.body.classList.toggle("typewriter-mode", on);
    patchSettings({ typewriterMode: on });
    deps.blueEd.refreshFocusBlock();
    void bridge.settingsSet({ typewriterMode: on });
  }

  // ---------- 编辑区字号缩放（Ctrl+滚轮 / Ctrl+=/-/0，仅缩放文档内容不动外壳） ----------
  const WHEEL_ZOOM_THRESHOLD = 36;
  let fontSizeSaveTimer: number | null = null;
  let lineHeightSaveTimer: number | null = null;
  let wheelZoomAccum = 0;

  function flushEditorLineHeightSave(): void {
    if (lineHeightSaveTimer !== null) {
      window.clearTimeout(lineHeightSaveTimer);
      lineHeightSaveTimer = null;
      void bridge.settingsSet({ editorLineHeight: settingsStore.getState().editorLineHeight });
    }
  }

  function applyEditorLineHeight(
    lh: number,
    opts: { persist?: boolean; toast?: boolean } = {},
  ): void {
    const { persist = true, toast = false } = opts;
    const clamped = setEditorLineHeight(lh);
    document.documentElement.style.setProperty("--editor-line-height", String(clamped));

    if (persist) {
      if (lineHeightSaveTimer !== null) window.clearTimeout(lineHeightSaveTimer);
      lineHeightSaveTimer = window.setTimeout(() => {
        lineHeightSaveTimer = null;
        void bridge.settingsSet({ editorLineHeight: clamped });
      }, 150);
    }
    if (toast) {
      deps.showToast(`正文行距已调整为 ${clamped}`);
    }
  }

  function flushEditorFontSizeSave(): void {
    if (fontSizeSaveTimer !== null) {
      window.clearTimeout(fontSizeSaveTimer);
      fontSizeSaveTimer = null;
      void bridge.settingsSet({ editorFontSize: settingsStore.getState().editorFontSize });
    }
  }

  function applyEditorFontSize(
    size: number,
    opts: { persist?: boolean; toast?: boolean; isReset?: boolean } = {},
  ): void {
    const { persist = true, toast = true, isReset = false } = opts;
    const { next, changed } = setEditorFontSize(size);
    document.documentElement.style.setProperty("--editor-font-size", `${next}px`);
    const labelText = formatFontSizeLabel(next);

    if (persist && changed) {
      if (fontSizeSaveTimer !== null) window.clearTimeout(fontSizeSaveTimer);
      fontSizeSaveTimer = window.setTimeout(() => {
        fontSizeSaveTimer = null;
        void bridge.settingsSet({ editorFontSize: next });
      }, 300);
    }

    if (toast) {
      if (isReset) {
        deps.showToast(`正文字号已恢复默认（${labelText}）`);
      } else {
        const pct = Math.round((next / DEFAULT_EDITOR_FONT_SIZE) * 100);
        const edge = !changed ? (next >= 32 ? " · 已最大" : next <= 11 ? " · 已最小" : "") : "";
        deps.showToast(`正文字号：${labelText}（${pct}%${edge}）`);
      }
    }
  }

  function stepEditorFontSize(deltaSteps: number): void {
    if (!deltaSteps) return;
    applyEditorFontSize(settingsStore.getState().editorFontSize + deltaSteps * EDITOR_FONT_STEP);
  }

  function resetEditorFontSize(): void {
    applyEditorFontSize(DEFAULT_EDITOR_FONT_SIZE, { persist: true, toast: true, isReset: true });
  }

  function handleWheelZoom(e: WheelEvent): void {
    // 图表预览等区域已经自行处理缩放的滚轮事件不再改动正文字号
    if (e.defaultPrevented || !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    // 模态弹窗打开时只拦默认页面缩放，避免误改正文大小
    if (hasOpenModalDialog()) {
      wheelZoomAccum = 0;
      return;
    }
    let dy = e.deltaY;
    if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) dy *= 16;
    else if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE) dy *= 100;
    if (!dy) return;

    // 普通鼠标滚轮单格（通常 |dy| >= 40）直接稳步进 1px；触控板小增量累加到阈值再步进
    if (Math.abs(dy) >= 40) {
      wheelZoomAccum = 0;
      stepEditorFontSize(dy < 0 ? 1 : -1);
    } else {
      if ((wheelZoomAccum > 0 && dy < 0) || (wheelZoomAccum < 0 && dy > 0)) {
        wheelZoomAccum = 0;
      }
      wheelZoomAccum += dy;
      if (Math.abs(wheelZoomAccum) >= WHEEL_ZOOM_THRESHOLD) {
        const dir = wheelZoomAccum < 0 ? 1 : -1;
        wheelZoomAccum = 0;
        stepEditorFontSize(dir);
      }
    }
  }

  // ---------- 侧栏宽度与正文版心宽度（拖拽 / 设置中心 / 全宽模式） ----------
  /** 宽度保存成功后更新已确认值并同步首帧缓存；拖动途中只调布局不写缓存 */
  function persistSidebarWidth(next: number): void {
    void bridge
      .settingsSet({ sidebarWidth: next })
      .then(() => {
        deps.setConfirmedSidebarWidth(next);
        deps.syncBootCache();
      })
      .catch(() => {});
  }

  function applySidebarWidth(px: number, persist = true): void {
    const next = setSidebarWidth(px);
    document.documentElement.style.setProperty("--sidebar-width", `${next}px`);
    deps.bus.emit("jump-highlights:clear");
    // 写入宽度后合并刷新一次布局，拖动跨过临界宽度时立即切换大纲位置
    deps.bus.emit("layout:refresh-requested", { immediate: false });
    if (persist) persistSidebarWidth(next);
  }

  function applyEditorWidth(
    px: number,
    opts: { persist?: boolean; fullWidth?: boolean } = {},
  ): void {
    const { persist = true, fullWidth = document.body.classList.contains("editor-full-width") } =
      opts;
    const { width: next, fullWidth: nextFullWidth } = setEditorWidth(px, fullWidth);
    document.documentElement.style.setProperty("--editor-max-width", `${next}px`);
    document.body.classList.toggle("editor-full-width", nextFullWidth);

    deps.bus.emit("layout:refresh-requested", { immediate: true });
    if (persist)
      void bridge.settingsSet({
        editorWidth: next,
        editorMaxWidth: next,
        editorFullWidth: nextFullWidth,
      });
  }

  function toggleEditorFullWidth(force?: boolean): void {
    const next =
      force !== undefined ? force : !document.body.classList.contains("editor-full-width");
    applyEditorWidth(settingsStore.getState().editorWidth, { fullWidth: next });
    deps.showToast(next ? "正文已铺满全宽" : "已恢复原来的版心");
  }

  function resetSidebarAndEditorWidths(): void {
    applySidebarWidth(DEFAULT_SIDEBAR_WIDTH);
    applyEditorWidth(DEFAULT_EDITOR_WIDTH, { fullWidth: false });
    deps.showToast("侧栏与正文宽度已恢复默认");
  }

  function bindWidthResizers(): void {
    const sidebarHandle = $("sidebar-resizer");
    sidebarHandle.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const startX = e.clientX;
      const startW = $("sidebar").getBoundingClientRect().width;
      const saved = settingsStore.getState().sidebarWidth;
      let moved = false;
      let settled = false;
      document.body.classList.add("is-resizing-col");
      sidebarHandle.classList.add("dragging");

      const onMove = (ev: MouseEvent) => {
        // 忽略 2px 内微抖动，避免双击重置前误触发拖拽持久化
        if (!moved && Math.abs(ev.clientX - startX) < 2) return;
        moved = true;
        applySidebarWidth(
          sidebarDragPreference(saved, startW, ev.clientX - startX, window.innerWidth),
          false,
        );
      };
      const finish = () => {
        if (settled) return;
        settled = true;
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", finish);
        window.removeEventListener("blur", finish);
        document.body.classList.remove("is-resizing-col");
        sidebarHandle.classList.remove("dragging");
        const currentWidth = settingsStore.getState().sidebarWidth;
        if (moved && currentWidth !== saved) persistSidebarWidth(currentWidth);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", finish);
      window.addEventListener("blur", finish);
    });
    sidebarHandle.addEventListener("dblclick", () => {
      applySidebarWidth(DEFAULT_SIDEBAR_WIDTH);
      deps.showToast("侧栏已恢复默认宽度");
    });
  }

  /** 状态栏「写作偏好」浮层开关与键盘/外点关闭（内容复用 WritingPreferencesPopover） */
  function bindWidthPopover(): void {
    const btn = $("btn-width-popover");
    const pop = $("width-popover");
    const setOpen = (open: boolean) => {
      setWidthPopoverOpen(open);
      pop.classList.toggle("hidden", !open);
      btn.setAttribute("aria-expanded", String(open));
    };

    btn.addEventListener("click", () => setOpen(pop.classList.contains("hidden")));

    document.addEventListener("click", (e) => {
      if (pop.classList.contains("hidden")) return;
      const target = e.target as Node;
      if (!pop.contains(target) && !btn.contains(target)) setOpen(false);
    });
    window.addEventListener("keydown", (e) => {
      if (
        e.key === "Escape" &&
        !e.isComposing &&
        !hasOpenModalDialog() &&
        !pop.classList.contains("hidden")
      ) {
        setOpen(false);
        btn.focus({ preventScroll: true });
        e.preventDefault();
      }
    });
  }

  return {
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
  };
}
