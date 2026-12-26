import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  clearJumpFlash,
  flashJumpTargets,
  flashSourceLine,
  JUMP_FLASH_FADE,
  JUMP_FLASH_HOLD,
} from "../jumpFlash";

beforeEach(() => {
  vi.useFakeTimers();
  document.body.replaceChildren();
});

afterEach(() => {
  clearJumpFlash();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("大纲跳转 DOM 高亮（jumpFlash）", () => {
  it("目标元素亮起 800ms 后进入淡出，再过 400ms 清除类名并移除临时色带", () => {
    const heading = document.createElement("h2");
    heading.textContent = "第一章";
    const band = document.createElement("div");
    band.className = "jump-flash-band";
    document.body.append(heading, band);

    flashJumpTargets([heading, { el: band, ephemeral: true }]);
    expect(heading.classList.contains("jump-flash")).toBe(true);
    expect(heading.classList.contains("jump-flash-out")).toBe(false);
    expect(band.isConnected).toBe(true);

    vi.advanceTimersByTime(JUMP_FLASH_HOLD - 1);
    expect(heading.classList.contains("jump-flash-out")).toBe(false);

    vi.advanceTimersByTime(1);
    expect(heading.classList.contains("jump-flash-out")).toBe(true);
    expect(band.classList.contains("jump-flash-out")).toBe(true);

    vi.advanceTimersByTime(JUMP_FLASH_FADE);
    expect(heading.classList.contains("jump-flash")).toBe(false);
    expect(heading.classList.contains("jump-flash-out")).toBe(false);
    expect(band.isConnected).toBe(false);
  });

  it("用户主动输入、滚轮或按下滚动键会立即清除高亮", () => {
    const heading = document.createElement("h2");
    document.body.append(heading);
    flashJumpTargets([heading]);
    expect(heading.classList.contains("jump-flash")).toBe(true);

    window.dispatchEvent(new Event("wheel"));
    expect(heading.classList.contains("jump-flash")).toBe(false);

    flashJumpTargets([heading]);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown" }));
    expect(heading.classList.contains("jump-flash")).toBe(false);

    flashJumpTargets([heading]);
    document.dispatchEvent(new Event("input"));
    expect(heading.classList.contains("jump-flash")).toBe(false);
  });

  it("flashSourceLine 在隐藏或无高度源码框上返回 null", () => {
    const ta = document.createElement("textarea");
    ta.value = "# 标题\n正文";
    document.body.append(ta);
    expect(flashSourceLine(ta, 0)).toBeNull();
  });
});
