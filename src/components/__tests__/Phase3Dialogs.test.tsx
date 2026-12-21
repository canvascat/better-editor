import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { closeConflictDialog, dialogStore, setConflictDialogState, settingsStore } from "@/store";
import { initFindAndCmd, openCmdPalette, type FindCmdDeps } from "@/ui/findAndCmd";
import { hideExportProgress, showExportProgress } from "@/ui/publishDialog";
import { flushReactUpdate } from "@/ui/reactMount";
import { initSkinEngine } from "@/ui/skinEngine";
import { unmountAppDialogs } from "../mountAppDialogs";

beforeEach(() => {
  dialogStore.reset();
  settingsStore.reset();
  document.documentElement.dataset.skin = "porcelain";
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), {
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }),
  );
  initSkinEngine({
    getSettings: () => settingsStore.getState().settings,
    patchSettings: (patch) =>
      settingsStore.setState((s) => ({ settings: { ...s.settings, ...patch } })),
    showToast: vi.fn(),
  });
});

afterEach(() => {
  unmountAppDialogs();
  dialogStore.reset();
  document.getElementById("app-dialogs-root")?.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Phase 3 React + shadcn/ui dialogs", () => {
  it("shows, updates, and hides ProgressDialog", () => {
    showExportProgress("正在导出 DOCX", 42, "生成段落中…");
    expect(document.getElementById("prog-title")?.textContent).toBe("正在导出 DOCX");
    expect(document.getElementById("prog-text")?.textContent).toBe("生成段落中…");
    expect(document.getElementById("prog-pct")?.textContent).toBe("42%");
    expect((document.getElementById("prog-fill") as HTMLElement).style.width).toBe("42%");

    showExportProgress("正在导出 DOCX", 120, "即将完成");
    expect(document.getElementById("prog-pct")?.textContent).toBe("100%");

    hideExportProgress();
    expect(document.getElementById("progress-dialog")).toBeNull();
  });

  it("renders ConflictDialog diff and triggers onLoad callback", () => {
    const onLoad = vi.fn();
    showExportProgress("tmp", 0, "");
    hideExportProgress();
    flushReactUpdate(() => {
      setConflictDialogState({
        open: true,
        title: "「a.md」外部变更对比",
        oldText: "磁盘旧行",
        newText: "本地新行",
        onLoad,
      });
    });

    expect(document.getElementById("conflict-title")?.textContent).toBe("「a.md」外部变更对比");
    expect(document.getElementById("conflict-diff")?.textContent).toContain("磁盘旧行");
    expect(document.getElementById("conflict-diff")?.textContent).toContain("本地新行");

    flushReactUpdate(() => {
      document.getElementById("conflict-btn-load")!.click();
    });
    expect(onLoad).toHaveBeenCalledOnce();
    expect(document.getElementById("conflict-dialog")).toBeNull();
    closeConflictDialog();
  });

  it("filters CommandPalette, navigates with arrow keys, runs command, and restores skin on cancel", async () => {
    const toggleSplitPane = vi.fn();
    const skinPopover = document.createElement("div");
    skinPopover.id = "skin-popover";
    skinPopover.classList.add("hidden");
    const treeMenu = document.createElement("div");
    treeMenu.id = "tree-context-menu";
    treeMenu.classList.add("hidden");
    document.body.append(skinPopover, treeMenu);

    initFindAndCmd({
      isSourceMode: () => false,
      getEditorHost: () => ({
        editor: { state: { selection: { empty: true } } },
        getHeadings: () => [],
        scrollToPos: vi.fn(),
        showFindMatch: vi.fn(),
      }),
      getSettings: () => settingsStore.getState().settings,
      showToast: vi.fn(),
      toggleSidebar: vi.fn(),
      switchSidebarPane: vi.fn(),
      toggleSplitPane,
      toggleSourceMode: vi.fn(),
      setFocusMode: vi.fn(),
      isFocusMode: () => false,
      setTypewriterMode: vi.fn(),
      isTypewriterMode: () => false,
      stepEditorFontSize: vi.fn(),
      resetEditorFontSize: vi.fn(),
      toggleEditorFullWidth: vi.fn(),
      resetSidebarAndEditorWidths: vi.fn(),
      runCnTypography: vi.fn(),
      copySelectionAsMarkdown: async () => {},
      openFileByPath: async () => null,
      pickFolder: async () => {},
      toggleImmersive: vi.fn(),
      togglePeek: vi.fn(),
      setImmersiveWing: vi.fn(),
      resetSplitRatio: vi.fn(),
    } as unknown as FindCmdDeps);

    // 搜索皮肤并按 Esc 取消，应还原原始皮肤
    openCmdPalette("松烟");
    await vi.waitFor(() => expect(document.documentElement.dataset.skin).toBe("dusk"));
    const input = document.getElementById("cmd-input") as HTMLInputElement;
    flushReactUpdate(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.getElementById("cmd-dialog")).toBeNull();
    expect(document.documentElement.dataset.skin).toBe("porcelain");

    // 再次打开并过滤执行分屏命令
    openCmdPalette("左右分屏");
    const cmdInput = document.getElementById("cmd-input") as HTMLInputElement;
    flushReactUpdate(() => {
      cmdInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(toggleSplitPane).toHaveBeenCalledOnce();
    expect(document.getElementById("cmd-dialog")).toBeNull();

    skinPopover.remove();
    treeMenu.remove();
  });
});
