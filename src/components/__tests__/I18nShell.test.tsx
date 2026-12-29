import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { resetI18nForTests } from "@/i18n";
import { bridge } from "@/services/bridge";
import { dialogStore, settingsStore, viewStore, workspaceStore } from "@/store";
import { initSettingsDialog, openSettingsDialog } from "@/ui/settingsDialog";
import { initSkinEngine } from "@/ui/skinEngine";
import { flushReactUpdate } from "@/ui/reactMount";
import { mountApp, unmountApp } from "../mountApp";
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
  if (!option) throw new Error(`Option not found: ${optionText}`);
  flushReactUpdate(() => {
    option.click();
  });
}

function setup() {
  const showToast = vi.fn();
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
    onRestoreSessionChange: vi.fn(),
    showToast,
    getEditorFontSize: () => settingsStore.getState().editorFontSize,
    applyEditorFontSize: vi.fn(),
    resetEditorFontSize: vi.fn(),
    formatFontSizeLabel: (s) => String(s),
    getEditorLineHeight: () => settingsStore.getState().editorLineHeight,
    applyEditorLineHeight: vi.fn(),
    getEditorWidth: () => settingsStore.getState().editorWidth,
    applyEditorWidth: vi.fn(),
    getDefaultEditorWidth: () => 780,
    setImmersiveWing: vi.fn(),
  });
  vi.spyOn(bridge, "isFsApiSupported").mockReturnValue(true);
  vi.spyOn(bridge, "getAppVersion").mockResolvedValue("1.0.0");
  return {
    settingsSet: vi.spyOn(bridge, "settingsSet").mockResolvedValue(undefined),
  };
}

beforeEach(() => {
  resetI18nForTests();
  settingsStore.reset();
  viewStore.reset();
  dialogStore.reset();
  workspaceStore.reset();
  document.body.replaceChildren();
});

afterEach(() => {
  resetI18nForTests();
  unmountAppDialogs();
  unmountApp();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("App shell & SettingsDialog i18n switching", () => {
  it("switches shell, sidebar, status bar, find bar, and settings live between zh-CN and en-US", async () => {
    const { settingsSet } = setup();
    mountApp();
    await openSettingsDialog("appearance");

    expect(document.getElementById("workspace-dir")?.textContent).toBe("未打开文件夹");
    expect(document.getElementById("chapter-name")?.textContent).toBe("大纲目录");
    expect(document.getElementById("set-sec-language")?.textContent).toBe("语言");
    expect(document.querySelectorAll(".settab")).toHaveLength(5);

    selectRadixOption("set-locale", "English");

    await vi.waitFor(() => {
      expect(document.documentElement.lang).toBe("en-US");
      expect(document.getElementById("workspace-dir")?.textContent).toBe("No folder open");
    });

    expect(settingsSet).toHaveBeenCalledWith({ locale: "en-US" });
    expect(document.getElementById("chapter-name")?.textContent).toBe("Outline");
    expect(document.getElementById("tab-files")?.textContent).toBe("Files");
    expect(document.getElementById("tab-outline")?.textContent).toBe("Outline");
    expect(document.getElementById("tab-search")?.textContent).toBe("Search");
    expect(document.getElementById("ws-search-meta")?.textContent).toBe(
      "Enter keywords to search the folder",
    );
    expect(document.getElementById("btn-history")?.textContent).toContain("History");
    expect(document.getElementById("btn-width-label")?.textContent).toBe("Writing");
    expect(document.getElementById("replace-one")?.textContent).toBe("Replace");
    expect(document.getElementById("set-sec-language")?.textContent).toBe("Language");
    expect(document.getElementById("set-custom-css-status")?.textContent).toContain(
      "Applies live after a 220ms pause",
    );
    expect(document.getElementById("set-theme-hint")?.textContent).toContain(
      "Layered on top of the active base theme",
    );

    const search = document.getElementById("set-search") as HTMLInputElement;
    // Search matches both Chinese and English keywords while in English mode
    const setInputValue = (value: string) => {
      const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
      desc?.set?.call(search, value);
      search.dispatchEvent(new Event("input", { bubbles: true }));
    };
    flushReactUpdate(() => setInputValue("语言"));
    expect(document.querySelector('[data-search-result="locale"]')).not.toBeNull();

    flushReactUpdate(() => setInputValue("language"));
    expect(document.querySelector('[data-search-result="locale"]')).not.toBeNull();

    flushReactUpdate(() => setInputValue(""));

    selectRadixOption("set-locale", "简体中文");
    await vi.waitFor(() => {
      expect(document.documentElement.lang).toBe("zh-CN");
      expect(document.getElementById("workspace-dir")?.textContent).toBe("未打开文件夹");
    });
  });
});
