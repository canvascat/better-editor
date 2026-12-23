import { describe, expect, it } from "vite-plus/test";
import {
  eventToShortcutCombo,
  formatShortcutCombo,
  getEffectiveShortcut,
  matchesActionShortcut,
  validateRecordedShortcut,
} from "../shortcuts";

function makeKeyEvent(init: KeyboardEventInit): KeyboardEvent {
  return new KeyboardEvent("keydown", init);
}

describe("统一快捷键注册表", () => {
  it("eventToShortcutCombo 规范化按键、支持 macOS Option e.code 回退并拒绝裸字母", () => {
    expect(eventToShortcutCombo(makeKeyEvent({ key: "k", ctrlKey: true }))).toBe("Mod+K");
    expect(eventToShortcutCombo(makeKeyEvent({ key: "c", metaKey: true, shiftKey: true }))).toBe(
      "Mod+Shift+C",
    );
    expect(eventToShortcutCombo(makeKeyEvent({ key: "ø", code: "KeyO", altKey: true }))).toBe(
      "Alt+O",
    );
    expect(eventToShortcutCombo(makeKeyEvent({ key: "F11" }))).toBe("F11");
    expect(eventToShortcutCombo(makeKeyEvent({ key: "a" }))).toBeNull();
    expect(eventToShortcutCombo(makeKeyEvent({ key: "Control", ctrlKey: true }))).toBeNull();
  });

  it("formatShortcutCombo 区分 macOS 与 Windows/Linux 展示", () => {
    expect(formatShortcutCombo("Mod+Shift+C", true)).toBe("⌘⇧C");
    expect(formatShortcutCombo("Alt+Shift+T", true)).toBe("⌥⇧T");
    expect(formatShortcutCombo("Mod+Shift+C", false)).toBe("Ctrl+Shift+C");
    expect(formatShortcutCombo("Alt+Shift+T", false)).toBe("Alt+Shift+T");
    expect(formatShortcutCombo("", false)).toBe("未设置");
  });

  it("validateRecordedShortcut 拦截系统保留键与其他可配置项冲突", () => {
    expect(validateRecordedShortcut("Mod+S", "toggleFocusMode")).toContain("系统保留");
    expect(validateRecordedShortcut("Mod+Alt+Shift+0", "toggleFocusMode")).toContain("系统保留");
    expect(validateRecordedShortcut("Mod+K", "toggleFocusMode")).toContain("万能命令面板");
    expect(validateRecordedShortcut("Mod+Shift+G", "toggleFocusMode")).toBeNull();

    // 当另一动作被用户解绑后，原默认键不再冲突
    expect(validateRecordedShortcut("Mod+K", "toggleFocusMode", { cmdPalette: "" })).toBeNull();
  });

  it("matchesActionShortcut 支持默认、备选键、自定义覆盖与解绑", () => {
    expect(matchesActionShortcut(makeKeyEvent({ key: "k", ctrlKey: true }), "cmdPalette")).toBe(
      true,
    );
    expect(
      matchesActionShortcut(
        makeKeyEvent({ key: "p", ctrlKey: true, shiftKey: true }),
        "cmdPalette",
      ),
    ).toBe(true);

    // 自定义覆盖后不再响应默认备选键
    const custom = { cmdPalette: "Alt+K", toggleFocusMode: "Mod+Alt+F", toggleSplit: "" };
    expect(getEffectiveShortcut("cmdPalette", custom)).toBe("Alt+K");
    expect(
      matchesActionShortcut(makeKeyEvent({ key: "k", altKey: true }), "cmdPalette", custom),
    ).toBe(true);
    expect(
      matchesActionShortcut(makeKeyEvent({ key: "k", ctrlKey: true }), "cmdPalette", custom),
    ).toBe(false);
    expect(
      matchesActionShortcut(
        makeKeyEvent({ key: "f", ctrlKey: true, altKey: true }),
        "toggleFocusMode",
        custom,
      ),
    ).toBe(true);
    expect(
      matchesActionShortcut(makeKeyEvent({ key: "\\", ctrlKey: true }), "toggleSplit", custom),
    ).toBe(false);
  });
});
