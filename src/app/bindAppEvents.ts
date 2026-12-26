// 全局 UI 事件、IME 合成生命周期、大内容拦截与键盘快捷键总装

import type { createBlueEditor } from "../editor/createEditor";
import { bridge } from "../services/bridge";
import { checkDiagramDate } from "../services/mermaidTheme";
import {
  getActiveTab,
  getActiveTabId,
  getSettings,
  getTabs,
  getViewState,
  hasOpenModalDialog,
  patchSettings,
  tabsStore,
  type AppendTabOptions,
  type DocTab,
} from "../store";
import { $ } from "../ui/dom";
import { bindExternalChangeBanner, refreshReferencedWatches } from "../ui/externalSync";
import {
  bindFileTreeEvents,
  deleteTreeItem,
  getSelectedTree,
  startInlineTreeRename,
} from "../ui/fileTree";
import {
  bindFindAndCmdEvents,
  isFindBarFocused,
  openCmdPalette,
  openFindBar,
  resetFindHits,
} from "../ui/findAndCmd";
import { bindHelpDialogEvents, openHelpDialog } from "../ui/helpDialog";
import { bindHistoryDialogEvents, openHistoryDialog } from "../ui/historyDialog";
import type { createImmersivePeek } from "../ui/immersivePeek";
import { isLargeDocument } from "../ui/largeFile";
import {
  bindPublishDialogEvents,
  openPublishDialog,
  printCurrentDocument,
} from "../ui/publishDialog";
import { bindSettingsDialogEvents, openSettingsDialog } from "../ui/settingsDialog";
import { getEffectiveShortcut, matchesActionShortcut } from "../ui/shortcuts";
import { normalizeSidebarPane, type SidebarOptions, type SidebarPane } from "../ui/sidebarState";
import {
  bindCustomCssControls,
  bindSkinControls,
  resetCustomAppearance,
  toggleLightDarkSkin,
} from "../ui/skinEngine";
import { markSourceChanged } from "../ui/sourceMirror";
import type { createSplitScroll } from "../ui/splitScroll";
import { deferToDialog } from "../ui/tabSafety";
import { openUpdateDialog } from "../ui/updateDialog";
import type { OutlineDockSource } from "./outlineDockController";
import { PASTE_TIP, type PendingSplit } from "./splitModeController";

export interface BindAppEventsDeps {
  blueEd: ReturnType<typeof createBlueEditor>;
  richScroll: HTMLElement;
  primarySource: HTMLTextAreaElement;
  splitSource: HTMLTextAreaElement;
  peekTrigger: HTMLElement;
  splitScroll: ReturnType<typeof createSplitScroll>;
  immersivePeek: ReturnType<typeof createImmersivePeek>;
  bindWidthResizers: () => void;
  bindWidthPopover: () => void;
  bindSplitPreviewLinks: () => void;
  togglePeek: () => void;
  toggleImmersive: (animate?: boolean, beforeApply?: () => void) => void;
  toggleSidebar: (force?: boolean, persist?: boolean) => void;
  switchSidebarPane: (pane: SidebarPane, opts?: SidebarOptions) => void;
  setOutlineDock: (target: "left" | "right", source?: OutlineDockSource) => void;
  createTab: (opts: AppendTabOptions) => DocTab;
  closeTab: (id: string) => Promise<void>;
  saveActiveTab: (saveAs?: boolean) => Promise<boolean>;
  toggleSplitPane: (force?: boolean) => void;
  toggleSourceMode: () => void;
  usesSource: (tab?: DocTab) => boolean;
  usesSplit: (tab?: DocTab) => boolean;
  isLargeFile: () => boolean;
  isRawComposing: () => boolean;
  setRawComposing: (value: boolean) => void;
  isComposing: () => boolean;
  isRightOnly: () => boolean;
  getPendingSplit: () => PendingSplit | undefined;
  cancelSplit: () => void;
  clearSplitTimers: () => void;
  flushSplit: () => boolean;
  prepareSplitPreviewForJump: () => boolean;
  syncSplitPane: (markdown?: string) => void;
  updateSplitControls: () => void;
  enterLarge: (tab: DocTab, text: string, src?: HTMLTextAreaElement, sizeHint?: number) => void;
  reloadRight: (tab: DocTab) => void;
  handleLargePaste: (text: string, drop?: number) => boolean;
  recordEdit: (tab: DocTab, fromSource: boolean) => void;
  triggerAuto: (tab: DocTab) => void;
  stopAuto: (tab: DocTab) => void;
  scheduleAuto: (tab: DocTab) => void;
  prepareDocument: () => boolean;
  hasPendingHtml: (tab: DocTab) => boolean;
  refreshWordsAndOutline: () => void;
  hasPendingLineBreakRefresh: () => boolean;
  applyLineBreakDisplay: () => void;
  markTypingActivity: () => void;
  clearTypingState: () => void;
  handleTypingPointerMove: (e: MouseEvent) => void;
  handleWheelZoom: (e: WheelEvent) => void;
  flushEditorFontSizeSave: () => void;
  flushEditorLineHeightSave: () => void;
  stepEditorFontSize: (deltaSteps: number) => void;
  resetEditorFontSize: () => void;
  setFocusMode: (on: boolean) => void;
  setTypewriterMode: (on: boolean) => void;
  runCnTypography: () => void;
  copySelectionAsMarkdown: () => Promise<void>;
  pickAndOpenFolder: () => Promise<void>;
  openCloudWorkspaceDialog: () => void;
  pauseWindowRecheckForHidden: () => void;
  scheduleWindowRecheck: () => void;
  wakeDeferred: () => void;
  showToast: (msg: string) => void;
}

export function bindAppEvents(deps: BindAppEventsDeps): void {
  const {
    blueEd,
    richScroll,
    primarySource,
    splitSource,
    peekTrigger,
    splitScroll,
    immersivePeek,
  } = deps;

  deps.bindWidthResizers();
  deps.bindWidthPopover();
  bindSkinControls();
  bindCustomCssControls();
  bindPublishDialogEvents();
  bindHistoryDialogEvents();
  bindHelpDialogEvents();
  bindExternalChangeBanner();
  bindFileTreeEvents();
  bindFindAndCmdEvents();
  deps.bindSplitPreviewLinks();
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
  peekTrigger.addEventListener("click", deps.togglePeek);
  $("btn-immersive").addEventListener("click", () => deps.toggleImmersive());
  $("btn-sidebar").addEventListener("click", () => deps.toggleSidebar());
  $("btn-new-tab").addEventListener("click", () =>
    deps.createTab({ title: "未命名.md", content: "" }),
  );
  $("btn-cmd").addEventListener("click", () => openCmdPalette());
  $("btn-split").addEventListener("click", () => deps.toggleSplitPane());
  $("btn-source").addEventListener("click", deps.toggleSourceMode);
  $("btn-publish").addEventListener("click", () => openPublishDialog("wechat"));
  $("btn-settings").addEventListener("click", () => void openSettingsDialog());
  $("btn-help").addEventListener("click", openHelpDialog);
  $("btn-version").addEventListener("click", () => void openUpdateDialog(true));

  const sidebarTabs = Array.from(document.querySelectorAll<HTMLElement>(".stab"));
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
      deps.switchSidebarPane(normalizeSidebarPane(visibleTabs[next].dataset.pane), {
        persist: true,
        autoFocus: false,
      });
      visibleTabs[next].focus();
    });
    btn.addEventListener("click", () =>
      deps.switchSidebarPane(normalizeSidebarPane(btn.dataset.pane), {
        persist: true,
        autoFocus: true,
      }),
    );
  });
  $("btn-outline-right").addEventListener("click", () =>
    deps.setOutlineDock("right", "left-button"),
  );
  $("btn-outline-left").addEventListener("click", () =>
    deps.setOutlineDock("left", "right-button"),
  );

  // 每次合成都持有独立对象，上一轮的延迟回调不能提交下一轮的输入。
  let composition: { tab: DocTab; el: EventTarget; revision: number } | undefined;
  function onSourceInput(src: HTMLTextAreaElement): void {
    const tab = getActiveTab();
    if (
      !tab ||
      (src === primarySource ? !deps.usesSource() : !deps.usesSplit() || deps.usesSource())
    )
      return;
    markSourceChanged(src);
    if (deps.getPendingSplit()?.side === 0 && src === splitSource) deps.cancelSplit();
    tab.content = src.value;
    if (!deps.isComposing() && !tab.largeFileMode) {
      if (isLargeDocument(tab.content)) deps.enterLarge(tab, tab.content, src);
      else if (src === splitSource) deps.reloadRight(tab);
    }
    const pending = composition;
    const ownInput =
      pending && pending.tab === tab && pending.el === src && pending.revision === tab.editRevision;
    deps.recordEdit(tab, true);
    if (ownInput) pending.revision = tab.editRevision;
    if (tab.largeFileMode || deps.isRightOnly()) resetFindHits();
  }
  for (const src of [primarySource, splitSource])
    src.addEventListener("input", () => onSourceInput(src));
  for (const [side, el] of [richScroll, splitSource].entries()) {
    for (const event of ["pointerdown", "focus", "beforeinput"])
      el.addEventListener(
        event,
        (e) => {
          const pending = deps.getPendingSplit();
          if (
            deps.isRightOnly() ||
            !deps.usesSplit() ||
            deps.usesSource() ||
            pending?.side === side ||
            (!side && !pending)
          )
            return;
          if (!deps.prepareDocument() || !deps.usesSplit()) {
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
        deps.flushSplit();
        const tab = getActiveTab();
        if (!tab) return;
        composition = { tab, el, revision: tab.editRevision };
        deps.setRawComposing(true);
        deps.stopAuto(tab);
        deps.clearSplitTimers();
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
        deps.setRawComposing(false);
        if (
          tab !== getActiveTab() ||
          (el === splitSource &&
            (pending.revision !== tab.editRevision || !deps.usesSplit(tab) || deps.usesSource(tab)))
        )
          return;
        // 右栏组字结束后左栏富文本会重载成新文档，先记下旧文档引用用于判断是否真的换了文档
        const prevDoc = el === splitSource ? blueEd.editor.state.doc : undefined;
        if (el instanceof HTMLTextAreaElement) {
          if (tab.content !== el.value) onSourceInput(el);
          else if (!tab.largeFileMode && isLargeDocument(el.value, tab.diskBytes))
            deps.enterLarge(tab, el.value, el);
          else if (el === splitSource && deps.getPendingSplit()?.side === 1) deps.reloadRight(tab);
        }
        deps.flushSplit();
        if (el === splitSource && !deps.isRightOnly() && blueEd.editor.state.doc !== prevDoc)
          deps.refreshWordsAndOutline();
        if (deps.hasPendingLineBreakRefresh()) deps.applyLineBreakDisplay();
        deps.scheduleAuto(tab);
        deps.wakeDeferred();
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
          deps.usesSource()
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
          if (pos) deps.handleLargePaste(text, pos.pos);
          else deps.showToast(PASTE_TIP);
        } else if (isLargeDocument(data.getData("text/html") || "")) deps.showToast(PASTE_TIP);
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
      deps.markTypingActivity();
    }
  });
  $("topbar").addEventListener("mouseenter", deps.clearTypingState);
  $("topbar").addEventListener("focusin", deps.clearTypingState);
  $("statusbar").addEventListener("mouseenter", deps.clearTypingState);
  $("statusbar").addEventListener("focusin", deps.clearTypingState);
  window.addEventListener("mousemove", deps.handleTypingPointerMove);

  $("btn-split-sync").addEventListener("click", () => {
    if (!deps.usesSplit() || !deps.prepareDocument() || !deps.usesSplit()) return;
    const nextSync = getSettings().splitSyncScroll === false;
    patchSettings({ splitSyncScroll: nextSync });
    deps.updateSplitControls();
    void bridge.settingsSet({ splitSyncScroll: nextSync });
    splitScroll.stop(false);
    if (nextSync) deps.syncSplitPane();
  });

  $("btn-history").addEventListener("click", () => void openHistoryDialog());
  // Ctrl/Cmd + 鼠标滚轮调节文档显示字号（拦截 WebView2 默认整页缩放）
  window.addEventListener("wheel", deps.handleWheelZoom, { passive: false });

  const saveOnBlur = () => getTabs().forEach(deps.triggerAuto);
  window.addEventListener("blur", saveOnBlur);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      saveOnBlur();
      deps.pauseWindowRecheckForHidden();
    } else {
      checkDiagramDate();
      refreshReferencedWatches();
      deps.wakeDeferred();
      deps.scheduleWindowRecheck();
    }
  });
  // 浏览器预览仍保留关闭提示，桌面端由窗口关闭请求统一处理。
  window.addEventListener("beforeunload", (e) => {
    if (tabsStore.getState().isClosingWindow) return;
    deps.flushEditorFontSizeSave();
    deps.flushEditorLineHeightSave();
    if (getTabs().some((t) => t.dirty || t.missingOnDisk || deps.hasPendingHtml(t))) {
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
        deps.isRawComposing() ||
        e.isComposing ||
        e.keyCode === 229 ||
        tabsStore.getState().isClosingWindow
      )
        return;
      const key = e.key.toLowerCase();
      if (key !== "s" && (e.shiftKey || !["w", "/"].includes(key))) return;
      e.preventDefault();
      if (key === "s") void deps.saveActiveTab(e.shiftKey);
      else if (key === "w") void deps.closeTab(getActiveTabId());
      else deps.toggleSourceMode();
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
        deps.isRawComposing() ||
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
      deps.isRawComposing() ||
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
        !deps.isLargeFile() &&
        deps.usesSplit()
      ) {
        deps.prepareSplitPreviewForJump();
      }
      if (!deps.isLargeFile() && immersivePeek.handleKeyDown(e)) return;
      if (matchesActionShortcut(e, "toggleImmersive", cs)) {
        e.preventDefault();
        if (!e.repeat) deps.toggleImmersive();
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
      if (!hasOpenModalDialog()) deps.stepEditorFontSize(1);
    } else if (
      mod &&
      !e.altKey &&
      (e.key === "-" || e.key === "_" || e.code === "NumpadSubtract")
    ) {
      e.preventDefault();
      if (!hasOpenModalDialog()) deps.stepEditorFontSize(-1);
    } else if (mod && !e.shiftKey && !e.altKey && (e.key === "0" || e.code === "Numpad0")) {
      e.preventDefault();
      if (!hasOpenModalDialog()) deps.resetEditorFontSize();
    } else if (matchesActionShortcut(e, "cmdPalette", cs)) {
      e.preventDefault();
      openCmdPalette();
    } else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void deps.saveActiveTab(false);
    } else if (mod && e.shiftKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void deps.saveActiveTab(true);
    } else if (
      (mod && !e.shiftKey && e.key.toLowerCase() === "o") ||
      (e.altKey && !mod && !e.shiftKey && e.key.toLowerCase() === "o")
    ) {
      e.preventDefault();
      if (!bridge.isFsApiSupported()) {
        deps.showToast(
          "当前浏览器不支持打开本地文件夹，如需编辑本地文件请使用桌面端 Chrome / Edge",
        );
      } else {
        void deps.pickAndOpenFolder();
      }
    } else if (matchesActionShortcut(e, "openCloudWorkspace", cs)) {
      e.preventDefault();
      deps.openCloudWorkspaceDialog();
    } else if (
      (mod && !e.shiftKey && e.key.toLowerCase() === "n") ||
      (e.altKey && !mod && !e.shiftKey && e.key.toLowerCase() === "n")
    ) {
      e.preventDefault();
      deps.createTab({ title: "未命名.md", content: "" });
    } else if (
      (mod && !e.shiftKey && e.key.toLowerCase() === "w") ||
      (e.altKey && !mod && !e.shiftKey && e.key.toLowerCase() === "w")
    ) {
      e.preventDefault();
      void deps.closeTab(getActiveTabId());
    } else if (mod && !e.shiftKey && e.key.toLowerCase() === "f") {
      e.preventDefault();
      immersivePeek.closeQuickMenu();
      openFindBar();
    } else if (matchesActionShortcut(e, "searchWorkspace", cs)) {
      e.preventDefault();
      deps.toggleSidebar(true, false);
      deps.switchSidebarPane("search", { persist: false, autoFocus: true });
    } else if (matchesActionShortcut(e, "toggleSidebar", cs)) {
      // 默认键 Mod+B 在编辑区内留给加粗；自定义为其他组合时全局可用
      const isDefaultSidebarKey = getEffectiveShortcut("toggleSidebar", cs) === "Mod+B";
      if (!isDefaultSidebarKey || !document.activeElement?.closest(".ProseMirror")) {
        e.preventDefault();
        deps.toggleSidebar();
      }
    } else if (matchesActionShortcut(e, "toggleSplit", cs)) {
      e.preventDefault();
      deps.toggleSplitPane();
    } else if (matchesActionShortcut(e, "toggleSource", cs)) {
      e.preventDefault();
      deps.toggleSourceMode();
    } else if (matchesActionShortcut(e, "toggleFocusMode", cs)) {
      e.preventDefault();
      deps.setFocusMode(!getViewState().focusMode);
    } else if (matchesActionShortcut(e, "toggleTypewriterMode", cs)) {
      e.preventDefault();
      deps.setTypewriterMode(!getViewState().typewriterMode);
    } else if (matchesActionShortcut(e, "cnTypography", cs)) {
      e.preventDefault();
      deps.runCnTypography();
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
      void deps.copySelectionAsMarkdown();
    }
  });
}
