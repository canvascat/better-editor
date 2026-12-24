import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  appendTabRecord,
  dialogStore,
  notifyTabsChanged,
  openWorkspaceRestoreModal,
  setActiveTabId,
  settingsStore,
  tabsStore,
} from "@/store";
import { showConfirmDialog, showInputDialog } from "@/ui/dialogs";
import { initHelpDialog, openHelpDialog } from "@/ui/helpDialog";
import { flushReactUpdate, mountReactIsland } from "@/ui/reactMount";
import { initUpdateDialog, openUpdateDialog } from "@/ui/updateDialog";
import { ExternalChangeBanner } from "../ExternalChangeBanner";
import { AppDialogs } from "../AppDialogs";
import { unmountAppDialogs } from "../mountAppDialogs";

let root: HTMLDivElement;
let unmount: (() => void) | null = null;

beforeEach(() => {
  dialogStore.reset();
  tabsStore.reset();
  settingsStore.reset();
  root = document.createElement("div");
  document.body.appendChild(root);
});

afterEach(() => {
  unmount?.();
  unmount = null;
  unmountAppDialogs();
  root.remove();
  document.getElementById("app-dialogs-root")?.remove();
  vi.restoreAllMocks();
});

describe("Phase 2 React + shadcn/ui dialogs & banner", () => {
  it("handles ConfirmDialog choices, danger focus, onCompare, and re-entry guard", async () => {
    const onCompare = vi.fn();
    const p1 = showConfirmDialog({
      title: "覆盖文档？",
      message: "磁盘内容有变更",
      primaryText: "覆盖",
      secondaryText: "另存为",
      danger: true,
      onCompare,
    });

    expect(document.getElementById("confirm-title")?.textContent).toBe("覆盖文档？");
    expect(document.activeElement).toBe(document.getElementById("confirm-btn-cancel"));
    expect(document.getElementById("confirm-btn-compare")?.classList.contains("hidden")).toBe(
      false,
    );

    // 重复打开防重入
    expect(await showConfirmDialog({ title: "第二个", message: "忽略", primaryText: "好" })).toBe(
      "cancel",
    );

    document.getElementById("confirm-btn-compare")!.click();
    expect(await p1).toBe("cancel");
    expect(onCompare).toHaveBeenCalledOnce();
    expect(document.getElementById("confirm-dialog")).toBeNull();

    const p2 = showConfirmDialog({
      title: "保存？",
      message: "有未保存改动",
      primaryText: "保存",
      secondaryText: "不保存",
    });
    expect(document.activeElement).toBe(document.getElementById("confirm-btn-primary"));
    document.getElementById("confirm-btn-secondary")!.click();
    expect(await p2).toBe("secondary");
  });

  it("validates InputDialog, clears errors on input, and submits uncontrolled value", async () => {
    const p = showInputDialog({
      title: "保存到工作区",
      label: "文件名",
      value: "note.md",
      validate: (val) => (val.trim() ? null : "不能为空"),
    });

    const field = document.getElementById("input-field") as HTMLInputElement;
    expect(field.value).toBe("note.md");

    flushReactUpdate(() => {
      field.value = "   ";
      field.dispatchEvent(new Event("input", { bubbles: true }));
      document.getElementById("input-btn-ok")!.click();
    });
    expect(document.getElementById("input-error")?.textContent).toBe("不能为空");
    expect(document.getElementById("input-error")?.classList.contains("hidden")).toBe(false);

    flushReactUpdate(() => {
      field.value = "docs/hello.md";
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(document.getElementById("input-error")?.classList.contains("hidden")).toBe(true);

    flushReactUpdate(() => {
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(await p).toBe("docs/hello.md");
    expect(document.getElementById("input-dialog")).toBeNull();
  });

  it("filters HelpDialog cards across groups and shows empty state", () => {
    const toggleSourceMode = vi.fn();
    initHelpDialog({
      showToast: vi.fn(),
      toggleSourceMode,
      toggleSplitPane: vi.fn(),
      toggleImmersive: vi.fn(),
      togglePeek: vi.fn(),
      openFindBar: vi.fn(),
      setFocusMode: vi.fn(),
      isFocusMode: () => false,
      setTypewriterMode: vi.fn(),
      isTypewriterMode: () => false,
      stepEditorFontSize: vi.fn(),
      runCnTypography: vi.fn(),
      toggleSidebar: vi.fn(),
      toggleEditorFullWidth: vi.fn(),
      openPublishDialog: vi.fn(),
      openSettingsDialog: async () => {},
      createTab: vi.fn(),
      switchSidebarPane: vi.fn(),
      openCmdPalette: vi.fn(),
      openHistoryDialog: vi.fn(),
      openUpdateDialog: async () => {},
    });

    unmount = mountReactIsland(root, <AppDialogs />);
    openHelpDialog();

    const tablist = document.querySelector('[role="tablist"][aria-orientation="vertical"]');
    expect(tablist).not.toBeNull();
    expect(tablist?.querySelectorAll(".htab")).toHaveLength(4);
    expect(document.getElementById("help-star")).not.toBeNull();
    expect(document.getElementById("help-share")).not.toBeNull();

    const helpKbds = Array.from(document.querySelectorAll<HTMLElement>("#help-dialog kbd"));
    expect(helpKbds.length).toBeGreaterThan(0);
    for (const kbd of helpKbds) {
      expect(kbd.classList.contains("font-kbd")).toBe(true);
      expect(kbd.classList.contains("font-mono")).toBe(false);
    }

    // 切换分类
    flushReactUpdate(() => {
      document.querySelector<HTMLButtonElement>('.htab[data-help="publish"]')!.click();
    });
    expect(document.getElementById("help-pane-publish")?.classList.contains("hidden")).toBe(false);
    expect(document.getElementById("help-pane-write")?.classList.contains("hidden")).toBe(true);

    const setNativeValue = (input: HTMLInputElement, value: string) => {
      // oxlint-disable-next-line typescript/unbound-method
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };

    const filter = document.getElementById("help-filter") as HTMLInputElement;
    flushReactUpdate(() => {
      setNativeValue(filter, "不存在的关键词xyz");
    });
    expect(document.getElementById("help-empty")?.classList.contains("hidden")).toBe(false);

    // 按 Escape 有搜索词时仅清空搜索，不关闭弹窗
    flushReactUpdate(() => {
      filter.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(filter.value).toBe("");
    expect(document.getElementById("help-dialog")).not.toBeNull();

    flushReactUpdate(() => {
      setNativeValue(filter, "源码视图");
    });
    expect(document.getElementById("help-empty")?.classList.contains("hidden")).toBe(true);
    const tryBtn = document.querySelector("#help-pane-write button") as HTMLButtonElement;
    tryBtn.click();
    expect(toggleSourceMode).toHaveBeenCalledOnce();
    expect(document.getElementById("help-dialog")).toBeNull();
  });

  it("routes openUpdateDialog to SettingsDialog about tab and toggles autoCheckUpdate", async () => {
    const { initSkinEngine } = await import("@/ui/skinEngine");
    const { initSettingsDialog, openSettingsDialog } = await import("@/ui/settingsDialog");
    const showToast = vi.fn();
    const setSettings = vi.fn((patch: { autoCheckUpdate?: boolean }) => {
      settingsStore.setState((s) => ({ settings: { ...s.settings, ...patch } }));
    });
    vi.stubGlobal("matchMedia", () =>
      Object.assign(new EventTarget(), {
        matches: false,
        addEventListener() {},
        removeEventListener() {},
      }),
    );
    initSkinEngine({
      getSettings: () => settingsStore.getState().settings,
      patchSettings: setSettings,
      showToast,
    });
    initSettingsDialog({
      getSettings: () => settingsStore.getState().settings,
      patchSettings: setSettings,
      onAutoSaveChange: vi.fn(),
      onRestoreSessionChange: vi.fn(),
      showToast,
      getEditorFontSize: () => 15.5,
      applyEditorFontSize: vi.fn(),
      resetEditorFontSize: vi.fn(),
      formatFontSizeLabel: (size) => String(size),
      getEditorLineHeight: () => 1.82,
      applyEditorLineHeight: vi.fn(),
      getEditorWidth: () => 780,
      applyEditorWidth: vi.fn(),
      getDefaultEditorWidth: () => 780,
      setImmersiveWing: vi.fn(),
    });
    initUpdateDialog({
      withSavedDocuments: async (install) => install(),
      getSettings: () => settingsStore.getState().settings,
      setSettings,
      showToast,
      openSettingsAbout: () => openSettingsDialog("about"),
    });

    unmount = mountReactIsland(root, <AppDialogs />);
    await openUpdateDialog(false);
    expect(document.getElementById("update-dialog")).toBeNull();
    expect(document.getElementById("settings-dialog")).not.toBeNull();
    expect(document.getElementById("set-pane-about")?.classList.contains("hidden")).toBe(false);

    const toggle = document.getElementById("set-auto-update") as HTMLInputElement;
    toggle.checked = false;
    toggle.dispatchEvent(new Event("change"));
    expect(setSettings).toHaveBeenCalledWith({ autoCheckUpdate: false });
  });

  it("renders ExternalChangeBanner states and triggers actions", () => {
    const tab = appendTabRecord({
      path: "/notes/a.md",
      title: "a.md",
      content: "hi",
      dirty: true,
    }).tab;
    setActiveTabId(tab.id);

    const onPrimary = vi.fn();
    const onDiff = vi.fn();
    const onIgnore = vi.fn();
    unmount = mountReactIsland(
      root,
      <ExternalChangeBanner onPrimary={onPrimary} onDiff={onDiff} onIgnore={onIgnore} />,
    );

    const banner = document.getElementById("external-change-banner")!;
    expect(banner.classList.contains("hidden")).toBe(true);

    flushReactUpdate(() => {
      tab.externalChange = "modified";
      notifyTabsChanged();
    });
    expect(banner.classList.contains("hidden")).toBe(false);
    expect(banner.dataset.kind).toBe("modified");
    expect(document.getElementById("ext-btn-primary")?.textContent).toBe("加载磁盘版本");
    expect(document.getElementById("ext-btn-diff")?.classList.contains("hidden")).toBe(false);

    document.getElementById("ext-btn-diff")!.click();
    expect(onDiff).toHaveBeenCalledOnce();

    flushReactUpdate(() => {
      tab.externalChange = "removed";
      notifyTabsChanged();
    });
    expect(document.getElementById("ext-btn-primary")?.textContent).toBe("重新保存");
    expect(document.getElementById("ext-btn-diff")?.classList.contains("hidden")).toBe(true);

    document.getElementById("ext-btn-primary")!.click();
    document.getElementById("ext-btn-ignore")!.click();
    expect(onPrimary).toHaveBeenCalledOnce();
    expect(onIgnore).toHaveBeenCalledOnce();
  });

  it("renders WorkspaceRestoreDialog and handles resume busy state, pick other, and cancel", async () => {
    unmount = mountReactIsland(root, <AppDialogs />);
    let finishResume!: () => void;
    const onResume = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishResume = resolve;
        }),
    );
    const onPickOther = vi.fn(async () => {});

    flushReactUpdate(() => {
      openWorkspaceRestoreModal({
        workspace: { id: "ws-1", name: "micro-frontend", rootPath: "/micro-frontend" },
        onResume,
        onPickOther,
      });
    });

    const dlg = document.getElementById("ws-restore-dialog")!;
    expect(dlg).not.toBeNull();
    expect(dlg.textContent).toContain("micro-frontend");

    const cancelBtn = document.getElementById("ws-restore-btn-cancel") as HTMLButtonElement;
    const otherBtn = document.getElementById("ws-restore-btn-other") as HTMLButtonElement;
    const resumeBtn = document.getElementById("ws-restore-btn-resume") as HTMLButtonElement;

    flushReactUpdate(() => {
      resumeBtn.click();
    });
    expect(onResume).toHaveBeenCalledOnce();
    expect(resumeBtn.disabled).toBe(true);
    expect(otherBtn.disabled).toBe(true);
    expect(cancelBtn.disabled).toBe(true);
    expect(resumeBtn.textContent).toBe("正在恢复…");

    finishResume();
    await vi.waitFor(() => {
      expect(dialogStore.getState().workspaceRestore.open).toBe(false);
    });

    // 选择其他文件夹：关闭弹窗并触发 onPickOther
    flushReactUpdate(() => {
      openWorkspaceRestoreModal({
        workspace: { id: "ws-1", name: "micro-frontend", rootPath: "/micro-frontend" },
        onResume,
        onPickOther,
      });
    });
    flushReactUpdate(() => {
      (document.getElementById("ws-restore-btn-other") as HTMLButtonElement).click();
    });
    expect(dialogStore.getState().workspaceRestore.open).toBe(false);
    expect(onPickOther).toHaveBeenCalledOnce();

    // 暂不恢复：直接关闭弹窗
    flushReactUpdate(() => {
      openWorkspaceRestoreModal({
        workspace: { id: "ws-1", name: "micro-frontend", rootPath: "/micro-frontend" },
        onResume,
        onPickOther,
      });
    });
    flushReactUpdate(() => {
      (document.getElementById("ws-restore-btn-cancel") as HTMLButtonElement).click();
    });
    expect(dialogStore.getState().workspaceRestore.open).toBe(false);
  });
});
