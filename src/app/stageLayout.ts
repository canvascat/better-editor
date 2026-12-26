// 沉浸模式平移动画、两翼背景、舞台宽度测量/刷新与分屏拖拽绑定

import type { AppEventBus } from "../core/eventBus";
import type { createBlueEditor } from "../editor/createEditor";
import { bridge } from "../services/bridge";
import { checkDiagramDate, scheduleDiagramThemeRead } from "../services/mermaidTheme";
import {
  getActiveTabId,
  getSettings,
  getViewState,
  patchSettings,
  setImmersiveMode,
} from "../store";
import { $ } from "../ui/dom";
import { scheduleSyncWindowChrome } from "../ui/skinEngine";
import { sourceMirror } from "../ui/sourceMirror";
import { attachSplitResizer, type createSplitScroll } from "../ui/splitScroll";

interface LayoutMetrics {
  source: boolean;
  width: number;
  hostWidth: number;
  panesTop: number;
  richWidth: number;
  editorDomWidth: number;
}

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

export interface StageLayoutDeps {
  bus: AppEventBus;
  blueEd: ReturnType<typeof createBlueEditor>;
  panes: HTMLElement;
  richScroll: HTMLElement;
  primarySource: HTMLTextAreaElement;
  splitSource: HTMLTextAreaElement;
  peekHost: HTMLElement;
  splitScroll: ReturnType<typeof createSplitScroll>;
  usesSource: () => boolean;
  usesSplit: () => boolean;
  isLargeFile: () => boolean;
  isRawComposing: () => boolean;
  currentSource: () => HTMLTextAreaElement | null;
  capturePlace: () => {
    id: string;
    doc: ReturnType<typeof createBlueEditor>["editor"]["state"]["doc"];
    selection: ReturnType<typeof createBlueEditor>["editor"]["state"]["selection"];
    src: HTMLTextAreaElement | null;
    start: number;
  };
  captureOutlineScroll: () => void;
  syncOutlineDock: () => void;
  resetSplit: () => void;
  setLastSource: (src: HTMLTextAreaElement | null) => void;
  showToast: (msg: string) => void;
}

export function createStageLayoutController(deps: StageLayoutDeps) {
  const { blueEd, panes, richScroll, primarySource, splitSource, peekHost, splitScroll } = deps;

  // 舞台向两侧展开，排版容器保留侧栏与右侧大纲预留的宽度。整栏只平移，不逐帧改变折行位置。
  let slide: Animation | undefined;
  let immersiveSeq = 0;
  let slideGeometry: { left: number; width: number } | null = null;
  let layoutQueued = false;
  let observerLayoutTimer = 0;
  let splitResizer: ReturnType<typeof attachSplitResizer> | undefined;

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

  function measureStage(): LayoutMetrics | null {
    const stage = document.getElementById("editor-stage");
    if (!stage) return null;
    const source = deps.usesSource();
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

  function applyStage(m: LayoutMetrics): void {
    const stage = document.getElementById("editor-stage");
    if (!stage) return;
    // 窗口尺寸、侧栏/分屏栏宽变化会让固定在视口坐标上的色带错位，布局一移动就清掉旧高亮
    deps.bus.emit("jump-highlights:clear");
    const split = deps.usesSplit();
    peekHost.style.setProperty("--peek-top", `${m.panesTop}px`);
    // 紧凑/适中版心预留 1048px 舒展开口供宽表与长代码自然舒展；宽敞版心(如 1080px)按实际正文加左右呼吸边距，避免宽屏下两翼被误禁用
    const opening =
      m.width < 980 ? Math.max(1048, Math.ceil(m.width) + 96) : Math.ceil(m.width) + 48;
    const wingWidth = Math.floor((m.hostWidth - opening) / 2);
    stage.style.setProperty("--wing-opening", `${opening}px`);
    stage.classList.toggle(
      "has-wings",
      !split && !getSettings().editorFullWidth && wingWidth >= 32,
    );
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

  function syncStage(): void {
    const m = measureStage();
    if (m) applyStage(m);
  }

  function toggleImmersive(animate = true, beforeApply?: () => void): void {
    if (deps.isRawComposing() || blueEd.editor.view.composing) return;
    deps.captureOutlineScroll();
    const seq = ++immersiveSeq;
    const place = deps.capturePlace();
    const left = panes.getBoundingClientRect().left;
    slide?.cancel();
    slide = undefined;
    slideGeometry = null;
    blueEd.cancelScroll();
    deps.bus.emit("jump-highlights:clear");
    const anchorY = () =>
      place.src
        ? sourceMirror(place.src).offset(place.start) - place.src.scrollTop
        : blueEd.editor.view.coordsAtPos(place.selection.from).top;
    const y = deps.isLargeFile() ? 0 : anchorY();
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
    deps.syncOutlineDock();
    const correct = () => {
      if (
        deps.isLargeFile() ||
        place.id !== getActiveTabId() ||
        place.doc !== blueEd.editor.state.doc ||
        deps.currentSource() !== place.src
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
      slide = panes.animate(
        [{ transform: `translateX(${dx}px)` }, { transform: "translateX(0)" }],
        {
          duration: 180,
          easing: "cubic-bezier(.22, 1, .36, 1)",
        },
      );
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

  function setImmersiveWing(wing: "mist" | "desk", persist = true): void {
    document.documentElement.dataset.immersiveWing = wing;
    patchSettings({ immersiveWing: wing });
    syncStage();
    if (persist) {
      void bridge.settingsSet({ immersiveWing: wing });
      const name = wing === "desk" ? "书案" : "晨雾";
      if (!getViewState().immersiveMode) {
        deps.showToast(`沉浸两翼已设为「${name}」，进入沉浸模式后生效`);
      } else if (!$("editor-stage").classList.contains("has-wings")) {
        const reason = getSettings().editorFullWidth
          ? "铺满全宽"
          : deps.usesSplit()
            ? "双栏分屏"
            : "当前窗口较窄";
        deps.showToast(`沉浸两翼已设为「${name}」（${reason}时自动收起两翼）`);
      }
    }
  }

  function clearObserverTimer(): void {
    if (observerLayoutTimer) {
      window.clearTimeout(observerLayoutTimer);
      observerLayoutTimer = 0;
    }
  }

  /** 立即同步刷新布局，供宽度滑块、沉浸切换等需要当场测量的调用使用 */
  function refreshLayout(): void {
    layoutQueued = false;
    clearObserverTimer();
    deps.syncOutlineDock();
    const m = measureStage();
    if (m) applyStage(m);
    reconcileSlideWithLayout();
  }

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

  function resetSplitRatio(): void {
    splitResizer?.reset(true);
  }

  function bindStage(): void {
    splitResizer = attachSplitResizer({
      container: panes,
      resizer: $("split-resizer"),
      minRatio: 0.28,
      maxRatio: 0.72,
      initialRatio: getSettings().splitRatio ?? 0.5,
      onChange() {
        deps.bus.emit("jump-highlights:clear");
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
      deps.resetSplit();
      appearance.disconnect();
      if (scheme?.removeEventListener)
        scheme.removeEventListener("change", scheduleDiagramThemeRead);
      else scheme?.removeListener(scheduleDiagramThemeRead);
      window.removeEventListener("focus", checkDiagramDate);
      wco?.removeEventListener("geometrychange", onQueueLayout);
    });
    richScroll.addEventListener("focusin", () => {
      deps.setLastSource(null);
    });
    for (const src of [primarySource, splitSource]) {
      src.addEventListener("focus", () => {
        deps.setLastSource(src);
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

  return {
    toggleImmersive,
    setImmersiveWing,
    syncStage,
    refreshLayout,
    queueLayoutRefresh,
    queueObserverLayoutRefresh,
    bindStage,
    resetSplitRatio,
    clearObserverTimer,
  };
}
