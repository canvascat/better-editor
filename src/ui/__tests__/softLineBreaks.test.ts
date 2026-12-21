import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { mountApp, unmountApp } from "../../components/mountApp";
import { bridge } from "../../services/bridge";
import * as publish from "../../services/publish";
import { dialogStore } from "../../store/dialogStore";
import { hydrateSettings, patchSettings, settingsStore } from "../../store/settingsStore";
import { $ } from "../dom";
import { initFindAndCmd, openCmdPalette, type FindCmdDeps } from "../findAndCmd";
import { closePublishDialog, initPublishDialog, openPublishDialog } from "../publishDialog";
import { flushReactUpdate } from "../reactMount";
import {
  initSettingsDialog,
  openSettingsDialog,
  setSoftLineBreaks,
  syncSoftLineBreaksControls,
  type SettingsDialogDeps,
} from "../settingsDialog";
import { initSkinEngine } from "../skinEngine";

beforeEach(() => {
  settingsStore.reset();
  dialogStore.reset();
  document.body.replaceChildren();
  hydrateSettings({ softLineBreaks: true, autoCheckUpdate: false });
  mountApp();
});

afterEach(() => {
  closePublishDialog();
  unmountApp();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("softLineBreaks UI 联动（PWA）", () => {
  it("默认开启，StatusBar、SettingsDialog 与 CommandPalette 三处联动并持久化", () => {
    const save = vi.spyOn(bridge, "settingsSet").mockResolvedValue(undefined);
    const toast = vi.fn();
    const onChange = (on: boolean) => {
      patchSettings({ softLineBreaks: on });
      syncSoftLineBreaksControls(on);
      void bridge.settingsSet({ softLineBreaks: on });
    };

    initSkinEngine({
      getSettings: () => settingsStore.getState().settings,
      patchSettings,
      showToast: toast,
    });

    initSettingsDialog({
      getSettings: () => settingsStore.getState().settings,
      patchSettings,
      onAutoSaveChange: () => {},
      onSoftLineBreaksChange: onChange,
      onRestoreSessionChange: () => {},
      showToast: toast,
      getEditorFontSize: () => 15.5,
      applyEditorFontSize: () => {},
      resetEditorFontSize: () => {},
      formatFontSizeLabel: (s) => `${s}px`,
      getEditorLineHeight: () => 1.82,
      applyEditorLineHeight: () => {},
      getEditorWidth: () => 780,
      applyEditorWidth: () => {},
      getDefaultEditorWidth: () => 780,
      setImmersiveWing: () => {},
      setFocusMode: () => {},
      isFocusMode: () => false,
      setTypewriterMode: () => {},
      isTypewriterMode: () => false,
      toggleSidebar: () => {},
    } satisfies SettingsDialogDeps);

    initFindAndCmd({
      isSourceMode: () => false,
      getEditorHost: () => ({
        editor: { state: { doc: {}, selection: { eq: () => true } } },
        getHeadings: () => [],
      }),
      getSettings: () => settingsStore.getState().settings,
      showToast: toast,
    } as unknown as FindCmdDeps);

    const statusBtn = $("btn-soft-line-breaks");
    expect(statusBtn.getAttribute("aria-checked")).toBe("true");

    void openSettingsDialog("writing");
    const box = $<HTMLInputElement>("set-soft-line-breaks");
    expect(box.checked).toBe(true);

    flushReactUpdate(() => {
      setSoftLineBreaks(false);
    });
    expect(box.checked).toBe(false);
    expect(statusBtn.getAttribute("aria-checked")).toBe("false");
    expect(save).toHaveBeenLastCalledWith({ softLineBreaks: false });

    flushReactUpdate(() => {
      box.checked = true;
      box.dispatchEvent(new Event("change"));
    });
    expect(settingsStore.getState().settings.softLineBreaks).toBe(true);
    expect(statusBtn.getAttribute("aria-checked")).toBe("true");
    expect(save).toHaveBeenLastCalledWith({ softLineBreaks: true });

    openCmdPalette("单回车直接换行");
    const cmdItem = document.querySelector<HTMLElement>("#cmd-list .cmd-item")!;
    expect(cmdItem.textContent).toContain("单回车直接换行");
    expect(cmdItem.textContent).toContain("Typora · 软换行 · 点击关闭");
    flushReactUpdate(() => {
      cmdItem.click();
    });
    expect(settingsStore.getState().settings.softLineBreaks).toBe(false);
    expect(statusBtn.getAttribute("aria-checked")).toBe("false");
  });

  it("打开发布工作台后，预览与导出沿用打开时的 softLineBreaks 快照", async () => {
    const spy = vi.spyOn(publish, "buildPlatformArticle");
    const printSpy = vi.spyOn(publish, "buildStandaloneHtml").mockResolvedValue("<html/>");
    vi.spyOn(bridge, "exportBinaryFile").mockResolvedValue(true);

    initPublishDialog({
      getSoftLineBreaks: () => settingsStore.getState().settings.softLineBreaks !== false,
      getActiveTab: () => ({ id: "t1", title: "示例.md", path: null }),
      getMarkdown: () => "甲\n乙",
      getEditorDom: () => null,
      isSourceMode: () => true,
      getSelectionText: () => "",
      getEditorText: () => "甲\n乙",
      getEditorJson: () => ({}),
      getFallbackSkin: () => "porcelain",
      showToast: vi.fn(),
    });

    openPublishDialog();
    expect(spy.mock.calls.at(-1)?.[4]).toBe(true);
    expect($("pub-preview").innerHTML).toContain("甲<br>乙");

    // 打开后切换设置，不影响本次发布窗口的快照
    patchSettings({ softLineBreaks: false });
    const { handleExportHtml } = await import("../publishDialog");
    await handleExportHtml();
    expect(printSpy.mock.calls.at(-1)?.[3]).toBe(true);
  });
});
