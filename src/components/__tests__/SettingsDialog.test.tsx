import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { bridge } from "@/services/bridge";
import { dialogStore, hasOpenModalDialog, settingsStore, viewStore } from "@/store";
import {
  closeSettingsDialog,
  initSettingsDialog,
  openSettingsDialog,
  setCachedAppVersion,
} from "@/ui/settingsDialog";
import * as updater from "@/services/updater";
import { flushReactUpdate } from "@/ui/reactMount";
import { initSkinEngine } from "@/ui/skinEngine";
import { collectCommands, initFindAndCmd } from "@/ui/findAndCmd";
import { initUpdateDialog } from "@/ui/updateDialog";
import { unmountAppDialogs } from "../mountAppDialogs";

function selectRadixOption(triggerId: string, optionText: string) {
  if (!HTMLElement.prototype.hasPointerCapture) {
    HTMLElement.prototype.hasPointerCapture = () => false;
  }
  if (!HTMLElement.prototype.releasePointerCapture) {
    HTMLElement.prototype.releasePointerCapture = () => {};
  }
  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = () => {};
  }
  const trigger = document.getElementById(triggerId) as HTMLButtonElement;
  flushReactUpdate(() => {
    trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  const option = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
    (el) => el.textContent?.trim() === optionText,
  );
  if (!option) throw new Error(`未找到选项：${optionText}`);
  flushReactUpdate(() => {
    option.click();
  });
}

function setupSettings() {
  const showToast = vi.fn();
  const applyEditorFontSize = vi.fn((size: number) => {
    settingsStore.setState((s) => ({
      editorFontSize: size,
      settings: { ...s.settings, editorFontSize: size },
    }));
  });
  const resetEditorFontSize = vi.fn(() => applyEditorFontSize(15.5));
  const applyEditorLineHeight = vi.fn((lh: number) => {
    settingsStore.setState((s) => ({
      editorLineHeight: lh,
      settings: { ...s.settings, editorLineHeight: lh },
    }));
  });
  const applyEditorWidth = vi.fn((px: number, opts?: { fullWidth?: boolean }) => {
    settingsStore.setState((s) => ({
      editorWidth: px,
      editorFullWidth: opts?.fullWidth ?? s.editorFullWidth,
      settings: {
        ...s.settings,
        editorWidth: px,
        editorFullWidth: opts?.fullWidth ?? s.editorFullWidth,
      },
    }));
  });
  const setImmersiveWing = vi.fn((wing: "mist" | "desk") =>
    settingsStore.setState((s) => ({ settings: { ...s.settings, immersiveWing: wing } })),
  );
  const onFocusModeChange = vi.fn((on: boolean) => viewStore.setState({ focusMode: on }));
  const onTypewriterModeChange = vi.fn((on: boolean) => viewStore.setState({ typewriterMode: on }));
  const onEnableMdxChange = vi.fn((on: boolean) =>
    settingsStore.setState((s) => ({ settings: { ...s.settings, enableMdx: on } })),
  );
  const onOpenMdxExample = vi.fn();

  initSkinEngine({
    getSettings: () => settingsStore.getState().settings,
    patchSettings: (patch) =>
      settingsStore.setState((s) => ({ settings: { ...s.settings, ...patch } })),
    showToast,
  });
  initSettingsDialog({
    getSettings: () => settingsStore.getState().settings,
    patchSettings: (patch) =>
      settingsStore.setState((s) => ({ settings: { ...s.settings, ...patch } })),
    onAutoSaveChange: vi.fn(),
    onEnableMdxChange,
    onOpenMdxExample,
    onFocusModeChange,
    onTypewriterModeChange,
    onRestoreSessionChange: vi.fn(),
    showToast,
    getEditorFontSize: () => settingsStore.getState().editorFontSize,
    applyEditorFontSize,
    resetEditorFontSize,
    formatFontSizeLabel: (size) => (Number.isInteger(size) ? String(size) : size.toFixed(1)),
    getEditorLineHeight: () => settingsStore.getState().editorLineHeight,
    applyEditorLineHeight,
    getEditorWidth: () => settingsStore.getState().editorWidth,
    applyEditorWidth,
    getDefaultEditorWidth: () => 780,
    setImmersiveWing,
  });
  initUpdateDialog({
    withSavedDocuments: async (install) => {
      await install();
    },
    getSettings: () => settingsStore.getState().settings,
    setSettings: (patch) =>
      settingsStore.setState((s) => ({ settings: { ...s.settings, ...patch } })),
    showToast,
    openSettingsAbout: () => openSettingsDialog("about"),
  });
  vi.spyOn(bridge, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(bridge, "getAppVersion").mockResolvedValue("1.9.0");
  vi.spyOn(updater, "getUpdateVersion").mockResolvedValue("1.9.0");
  return {
    showToast,
    applyEditorFontSize,
    resetEditorFontSize,
    applyEditorLineHeight,
    applyEditorWidth,
    onFocusModeChange,
    onTypewriterModeChange,
    onEnableMdxChange,
    onOpenMdxExample,
  };
}

beforeEach(() => {
  dialogStore.reset();
  settingsStore.reset();
  viewStore.reset();
  setCachedAppVersion("");
  document.documentElement.dataset.skin = "porcelain";
  vi.spyOn(bridge, "isFsApiSupported").mockReturnValue(true);
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), {
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }),
  );
});

afterEach(() => {
  closeSettingsDialog();
  unmountAppDialogs();
  dialogStore.reset();
  document.getElementById("app-dialogs-root")?.remove();
  document
    .querySelectorAll("#blue-custom-theme-style, #blue-custom-css-style")
    .forEach((el) => el.remove());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("SettingsDialog (React + shadcn/ui)", () => {
  it("opens on requested tab, switches tabs, and displays fetched version", async () => {
    setupSettings();
    await openSettingsDialog("about");
    expect(document.getElementById("set-pane-about")?.classList.contains("hidden")).toBe(false);
    expect(document.getElementById("set-pane-appearance")?.classList.contains("hidden")).toBe(true);
    expect(document.getElementById("set-version")?.textContent).toBe("v1.9.0");
    expect(hasOpenModalDialog()).toBe(true);

    flushReactUpdate(() => {
      document.querySelector<HTMLButtonElement>('[data-set="writing"]')!.click();
    });
    expect(document.getElementById("set-pane-writing")?.classList.contains("hidden")).toBe(false);
    expect(document.getElementById("set-pane-about")?.classList.contains("hidden")).toBe(true);
  });

  it("shows font pickers that default to following the theme", async () => {
    setupSettings();
    await openSettingsDialog("appearance");
    expect(document.getElementById("set-sec-fonts")?.textContent).toBe("字体");
    expect(document.getElementById("set-ui-font")?.textContent).toContain("跟随主题");
    expect(document.getElementById("set-editor-font")?.textContent).toContain("跟随主题");
    expect(document.getElementById("set-code-font")?.textContent).toContain("跟随主题");
  });

  it("applies skin cards and toggles follow-system mode and preferred selects", async () => {
    setupSettings();
    await openSettingsDialog("appearance");

    flushReactUpdate(() => {
      document.querySelector<HTMLButtonElement>('[data-skin-card="paper"]')!.click();
    });
    expect(document.documentElement.dataset.skin).toBe("paper");
    expect(settingsStore.getState().settings.skin).toBe("paper");

    const followBox = document.getElementById("set-theme-follow-system") as HTMLInputElement;
    followBox.checked = true;
    followBox.dispatchEvent(new Event("change"));
    expect(settingsStore.getState().settings.themeMode).toBe("system");

    selectRadixOption("set-dark-skin", "松烟 · Pine Ink");
    expect(settingsStore.getState().settings.darkSkin).toBe("dusk");
  });

  it("updates font size, line height presets, and editor width/full-width", async () => {
    const { applyEditorFontSize, resetEditorFontSize, applyEditorLineHeight, applyEditorWidth } =
      setupSettings();
    await openSettingsDialog("appearance");

    const fontRange = document.getElementById("set-font-size") as HTMLInputElement;
    fontRange.value = "18";
    fontRange.dispatchEvent(new Event("input"));
    expect(applyEditorFontSize).toHaveBeenCalledWith(18, { toast: false });
    expect(document.getElementById("set-font-size-val")?.textContent).toBe("18");

    document.getElementById("btn-font-size-reset")!.click();
    expect(resetEditorFontSize).toHaveBeenCalledOnce();

    document.querySelector<HTMLButtonElement>('[data-set-lh="2"]')!.click();
    expect(applyEditorLineHeight).toHaveBeenCalledWith(2, { toast: false });

    const fullBox = document.getElementById("set-editor-full-width") as HTMLInputElement;
    fullBox.checked = true;
    fullBox.dispatchEvent(new Event("change"));
    expect(applyEditorWidth).toHaveBeenCalledWith(780, { fullWidth: true });
    expect(document.getElementById("set-editor-width-val")?.textContent).toBe("全宽");
    expect((document.getElementById("set-editor-width") as HTMLInputElement).disabled).toBe(true);
  });

  it("handles custom CSS snippets, sample fill, clear, and error status", async () => {
    vi.useFakeTimers();
    setupSettings();
    await openSettingsDialog("appearance");

    const ta = document.getElementById("set-custom-css") as HTMLTextAreaElement;
    document.getElementById("btn-custom-css-sample")!.click();
    expect(ta.value).toContain("--ui-accent");

    document.querySelector<HTMLButtonElement>('[data-css-snippet="bg"]')!.click();
    expect(ta.value).toContain("--ui-bg: #f6f8fb;");

    ta.value = "body { color: red;";
    ta.dispatchEvent(new Event("input"));
    await vi.advanceTimersByTimeAsync(250);
    const status = document.getElementById("set-custom-css-status")!;
    expect(status.classList.contains("error")).toBe(true);
    expect(status.textContent).toContain("花括号不匹配");

    document.getElementById("btn-custom-css-clear")!.click();
    expect(ta.value).toBe("");
    expect(status.classList.contains("ok")).toBe(true);
  });

  it("toggles asset dir mode and validates shared folder name", async () => {
    setupSettings();
    await openSettingsDialog("writing");

    const sharedBox = document.getElementById("set-asset-shared")!;
    expect(sharedBox.classList.contains("hidden")).toBe(true);

    document.querySelector<HTMLButtonElement>('[data-asset-mode="shared"]')!.click();
    expect(sharedBox.classList.contains("hidden")).toBe(false);

    const nameInput = document.getElementById("set-asset-name") as HTMLInputElement;
    nameInput.value = "bad/name";
    nameInput.dispatchEvent(new Event("input"));
    expect(nameInput.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById("set-asset-error")?.textContent).toContain("不能含路径符号");

    nameInput.value = "images";
    nameInput.dispatchEvent(new Event("change"));
    expect(nameInput.getAttribute("aria-invalid")).toBe("false");
    expect(settingsStore.getState().settings.assetDirName).toBe("images");
  });

  it("toggles cloud auto-save (off by default) and updates interval", async () => {
    setupSettings();
    await openSettingsDialog("writing");

    const cloudToggle = document.getElementById("set-cloud-auto-save") as HTMLInputElement;
    const intervalRow = document.getElementById("set-cloud-auto-save-row")!;
    expect(cloudToggle.checked).toBe(false);
    expect(intervalRow.classList.contains("hidden")).toBe(true);

    cloudToggle.checked = true;
    cloudToggle.dispatchEvent(new Event("change"));
    expect(settingsStore.getState().settings.cloudAutoSave).toBe(true);
    expect(intervalRow.classList.contains("hidden")).toBe(false);

    selectRadixOption("set-cloud-auto-save-interval", "2 分钟");
    expect(settingsStore.getState().settings.cloudAutoSaveIntervalSec).toBe(120);
  });

  it("shows focus/typewriter modes and width presets in SettingsDialog and keeps removed toggles absent", async () => {
    const { onFocusModeChange, onTypewriterModeChange, applyEditorWidth } = setupSettings();
    await openSettingsDialog("appearance");
    const fold = document.querySelector<HTMLDetailsElement>(".set-fold");
    expect(fold).not.toBeNull();
    expect(fold?.open).toBe(false);

    flushReactUpdate(() => {
      document.querySelector<HTMLButtonElement>('[data-width-preset="1080"]')!.click();
    });
    expect(applyEditorWidth).toHaveBeenCalledWith(1080, { fullWidth: false });
    expect(document.getElementById("set-editor-width-val")?.textContent).toBe("宽敞");
    expect(
      document
        .getElementById("set-editor-width")
        ?.closest(".font-row")
        ?.parentElement?.classList.contains("flex-col"),
    ).toBe(true);

    flushReactUpdate(() => {
      document.querySelector<HTMLButtonElement>('[data-set="writing"]')!.click();
    });
    const focusBox = document.getElementById("set-focus-mode") as HTMLInputElement;
    const typewriterBox = document.getElementById("set-typewriter-mode") as HTMLInputElement;
    expect(focusBox).not.toBeNull();
    expect(typewriterBox).not.toBeNull();

    focusBox.checked = true;
    focusBox.dispatchEvent(new Event("change"));
    expect(onFocusModeChange).toHaveBeenCalledWith(true);

    typewriterBox.checked = true;
    typewriterBox.dispatchEvent(new Event("change"));
    expect(onTypewriterModeChange).toHaveBeenCalledWith(true);

    expect(document.getElementById("set-sidebar")).toBeNull();
    expect(document.getElementById("set-launch-immersive")).toBeNull();
  });

  it("closes cleanly and updates hasOpenModalDialog()", async () => {
    setupSettings();
    await openSettingsDialog("appearance");
    expect(dialogStore.getState().settings.open).toBe(true);

    closeSettingsDialog();
    expect(dialogStore.getState().settings.open).toBe(false);
    expect(hasOpenModalDialog()).toBe(false);
    expect(document.getElementById("settings-dialog")).toBeNull();
  });

  it("renders left vertical navigation rail and supports live search across tabs", async () => {
    setupSettings();
    await openSettingsDialog("appearance");

    const tablist = document.querySelector('[role="tablist"][aria-orientation="vertical"]');
    expect(tablist).not.toBeNull();
    expect(tablist?.querySelectorAll(".settab")).toHaveLength(5);

    const search = document.getElementById("set-search") as HTMLInputElement;
    expect(search).not.toBeNull();

    // 跨页签搜索「自动保存」
    const setReactInputValue = (el: HTMLInputElement, value: string) => {
      // oxlint-disable-next-line typescript/unbound-method
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };

    flushReactUpdate(() => {
      setReactInputValue(search, "自动保存");
    });
    const autoSaveHit = document.querySelector<HTMLButtonElement>(
      '[data-search-result="auto-save"]',
    );
    expect(autoSaveHit).not.toBeNull();
    expect(document.getElementById("set-pane-appearance")?.classList.contains("hidden")).toBe(true);

    // 按 Escape 有搜索词时仅清空搜索，不关闭弹窗
    flushReactUpdate(() => {
      search.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(search.value).toBe("");
    expect(dialogStore.getState().settings.open).toBe(true);
    expect(document.getElementById("set-pane-appearance")?.classList.contains("hidden")).toBe(
      false,
    );

    // 搜索「附加自定义 CSS」并点击跳转，自动展开高级折叠区
    flushReactUpdate(() => {
      setReactInputValue(search, "附加自定义 CSS");
    });
    const cssHit = document.querySelector<HTMLButtonElement>('[data-search-result="custom-css"]');
    expect(cssHit).not.toBeNull();
    flushReactUpdate(() => {
      cssHit!.click();
    });
    expect(search.value).toBe("");
    expect(document.getElementById("set-pane-appearance")?.classList.contains("hidden")).toBe(
      false,
    );
    expect(document.querySelector<HTMLDetailsElement>(".set-fold")?.open).toBe(true);

    // 搜索「自动保存」点击跳转切到「写作与文件」页签
    flushReactUpdate(() => {
      setReactInputValue(search, "自动保存");
    });
    flushReactUpdate(() => {
      document.querySelector<HTMLButtonElement>('[data-search-result="auto-save"]')!.click();
    });
    expect(document.getElementById("set-pane-writing")?.classList.contains("hidden")).toBe(false);

    // 搜索「专注模式」可定位到写作与文件页签
    flushReactUpdate(() => {
      setReactInputValue(search, "专注模式");
    });
    const focusHit = document.querySelector<HTMLButtonElement>('[data-search-result="focus-mode"]');
    expect(focusHit).not.toBeNull();
    flushReactUpdate(() => {
      focusHit!.click();
    });
    expect(document.getElementById("set-pane-writing")?.classList.contains("hidden")).toBe(false);

    // 无匹配结果时显示空态
    flushReactUpdate(() => {
      setReactInputValue(search, "不存在的设置关键字xyz");
    });
    expect(document.getElementById("set-search-results")?.textContent).toContain(
      "未找到匹配的设置项",
    );
  });

  it("checks and applies PWA updates inline inside the about tab without closing SettingsDialog", async () => {
    setupSettings();
    const checkSpy = vi.spyOn(updater, "checkForUpdates").mockResolvedValueOnce({
      state: "current",
      currentVersion: "1.9.0",
      hasUpdate: false,
      title: "已是最新版本",
      message: "当前已是最新版本",
    });
    const applySpy = vi.spyOn(updater, "applyPwaUpdate").mockResolvedValue(undefined);

    await openSettingsDialog("about");
    document.getElementById("btn-check-update")!.click();
    await vi.waitFor(() => {
      expect(checkSpy).toHaveBeenCalledTimes(1);
      expect(document.getElementById("set-update-status")?.textContent).toBe("当前已是最新版本");
    });
    expect(document.getElementById("btn-apply-update")).toBeNull();
    expect(document.getElementById("btn-check-update")?.textContent).toBe("重新检查");

    checkSpy.mockResolvedValueOnce({
      state: "available",
      currentVersion: "1.9.0",
      hasUpdate: true,
      title: "发现新版本",
      message: "新版本已就绪，刷新即可生效",
    });
    document.getElementById("btn-check-update")!.click();
    await vi.waitFor(() => {
      expect(document.getElementById("btn-apply-update")?.textContent).toBe("刷新并更新");
    });
    expect(document.getElementById("settings-dialog")).not.toBeNull();
    document.getElementById("btn-apply-update")!.click();
    await vi.waitFor(() => expect(applySpy).toHaveBeenCalledOnce());
  });

  it("records, validates conflicts, cancels with Escape, and resets custom shortcuts", async () => {
    setupSettings();
    await openSettingsDialog("shortcuts");
    expect(document.getElementById("set-pane-shortcuts")?.classList.contains("hidden")).toBe(false);

    const focusBtn = document.querySelector<HTMLButtonElement>(
      '[data-shortcut-action="toggleFocusMode"]',
    )!;
    expect(focusBtn.textContent).toBe("未设置");
    expect(focusBtn.classList.contains("font-kbd")).toBe(true);
    expect(focusBtn.classList.contains("font-mono")).toBe(false);

    const readonlyKbds = Array.from(
      document.querySelectorAll<HTMLElement>("#set-pane-shortcuts kbd"),
    );
    expect(readonlyKbds.length).toBeGreaterThan(0);
    for (const kbd of readonlyKbds) {
      expect(kbd.classList.contains("font-kbd")).toBe(true);
      expect(kbd.classList.contains("font-mono")).toBe(false);
    }

    // 进入录制态
    flushReactUpdate(() => {
      focusBtn.click();
    });
    expect(focusBtn.getAttribute("aria-pressed")).toBe("true");
    expect(focusBtn.textContent).toContain("按下快捷键");

    // 录制中按 Escape 仅取消录制，不关闭设置弹窗
    flushReactUpdate(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(focusBtn.getAttribute("aria-pressed")).toBe("false");
    expect(document.getElementById("settings-dialog")).not.toBeNull();

    // 尝试绑定与「万能命令面板」冲突的按键
    flushReactUpdate(() => {
      focusBtn.click();
    });
    flushReactUpdate(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true }),
      );
    });
    expect(document.getElementById("set-shortcut-error")?.textContent).toContain("万能命令面板");
    expect(settingsStore.getState().settings.customShortcuts?.toggleFocusMode).toBeUndefined();

    // 录制合法组合键
    flushReactUpdate(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "g",
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(settingsStore.getState().settings.customShortcuts?.toggleFocusMode).toBe("Mod+Shift+G");
    expect(document.getElementById("set-shortcut-error")).toBeNull();
    expect(focusBtn.classList.contains("font-medium")).toBe(true);

    // 单项重置
    const resetBtn = document.querySelector<HTMLButtonElement>(
      '[data-shortcut-reset="toggleFocusMode"]',
    )!;
    expect(resetBtn).not.toBeNull();
    flushReactUpdate(() => {
      resetBtn.click();
    });
    expect(settingsStore.getState().settings.customShortcuts?.toggleFocusMode).toBeUndefined();

    // 再次录制后点「恢复全部默认」
    flushReactUpdate(() => {
      focusBtn.click();
    });
    flushReactUpdate(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "g",
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    const resetAllBtn = document.getElementById("btn-reset-all-shortcuts")!;
    flushReactUpdate(() => {
      resetAllBtn.click();
    });
    expect(settingsStore.getState().settings.customShortcuts).toEqual({});
  });

  it("支持在设置中开关 MDX 组件支持、搜索命中并打开独立示例文档", async () => {
    const { onEnableMdxChange, onOpenMdxExample } = setupSettings();
    await openSettingsDialog("writing");

    const toggle = document.getElementById("set-enable-mdx") as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    toggle.checked = false;
    toggle.dispatchEvent(new Event("change", { bubbles: true }));
    expect(onEnableMdxChange).toHaveBeenCalledWith(false);

    // 搜索 "mdx" 能命中该设置项
    const search = document.getElementById("set-search") as HTMLInputElement;
    const setInput = (el: HTMLInputElement, value: string) => {
      // oxlint-disable-next-line typescript/unbound-method
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    flushReactUpdate(() => {
      setInput(search, "mdx");
    });
    expect(document.body.textContent).toContain("启用 MDX 组件支持");

    // 清空搜索后点击「打开示例」关闭设置并触发回调
    flushReactUpdate(() => {
      setInput(search, "");
    });
    const openBtn = document.getElementById("btn-open-mdx-example") as HTMLButtonElement;
    openBtn.click();
    expect(hasOpenModalDialog()).toBe(false);
    expect(onOpenMdxExample).toHaveBeenCalledOnce();
  });

  it("命令面板在 MDX 激活时展示插入命令，未激活时仅保留开关与示例命令", () => {
    const openMdxExample = vi.fn();
    let mdxActive = true;
    initFindAndCmd({
      getEditorHost: () =>
        ({
          editor: { state: { doc: {}, selection: { eq: () => true } } },
          getHeadings: () => [],
          scrollToPos: vi.fn(),
          showFindMatch: vi.fn(),
        }) as never,
      isSourceMode: () => false,
      isLargeFile: () => false,
      isMdxActive: () => mdxActive,
      openMdxExample,
      getSettings: () => settingsStore.getState().settings,
      showToast: vi.fn(),
      toggleSidebar: vi.fn(),
      switchSidebarPane: vi.fn(),
      toggleSplitPane: vi.fn(),
      toggleSourceMode: vi.fn(),
      toggleImmersive: vi.fn(),
      togglePeek: vi.fn(),
      setImmersiveWing: vi.fn(),
      resetSplitRatio: vi.fn(),
      setFocusMode: vi.fn(),
      isFocusMode: () => false,
      setTypewriterMode: vi.fn(),
      isTypewriterMode: () => false,
      stepEditorFontSize: vi.fn(),
      resetEditorFontSize: vi.fn(),
      toggleEditorFullWidth: vi.fn(),
      resetSidebarAndEditorWidths: vi.fn(),
      runCnTypography: vi.fn(),
      copySelectionAsMarkdown: vi.fn(async () => {}),
      openFileByPath: vi.fn(async () => {}),
      pickFolder: vi.fn(async () => {}),
    });

    let titles = collectCommands().map((c) => c.title);
    expect(titles).toContain("启用 / 关闭 MDX 组件支持");
    expect(titles).toContain("打开 MDX 示例文档");
    expect(titles.some((t) => t.startsWith("插入 MDX 选项卡"))).toBe(true);

    collectCommands()
      .find((c) => c.title === "打开 MDX 示例文档")
      ?.run();
    expect(openMdxExample).toHaveBeenCalledOnce();

    mdxActive = false;
    titles = collectCommands().map((c) => c.title);
    expect(titles).toContain("启用 / 关闭 MDX 组件支持");
    expect(titles).toContain("打开 MDX 示例文档");
    expect(titles.some((t) => t.startsWith("插入 MDX 选项卡"))).toBe(false);
  });

  it("不支持本地文件接口时隐藏本地自动保存与打开文件夹快捷键，并提示且保留云端自动保存", async () => {
    setupSettings();
    vi.spyOn(bridge, "isFsApiSupported").mockReturnValue(false);
    await openSettingsDialog("writing");

    expect(document.getElementById("set-auto-save")).toBeNull();
    expect(document.getElementById("set-fs-unsupported-notice")).not.toBeNull();
    expect(document.getElementById("set-cloud-auto-save")).not.toBeNull();

    // 切换到快捷键页签，不应显示打开本地文件夹快捷键
    flushReactUpdate(() => {
      document.querySelector<HTMLButtonElement>('.settab[data-tab="shortcuts"]')?.click();
    });
    expect(document.getElementById("set-shortcut-openFolder")).toBeNull();

    // 搜索「自动保存」不应命中本地 auto-save，应命中 cloud-auto-save
    const search = document.getElementById("set-search") as HTMLInputElement;
    // oxlint-disable-next-line typescript/unbound-method
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    flushReactUpdate(() => {
      setter?.call(search, "自动保存");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(document.querySelector('[data-search-result="auto-save"]')).toBeNull();
    expect(document.querySelector('[data-search-result="cloud-auto-save"]')).not.toBeNull();
  });
});
