import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { clearMirrors, sourceMirror } from "../sourceMirror";

afterEach(() => {
  clearMirrors();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("sourceMirror 单行高度与末尾位置测量", () => {
  it("优先使用计算后的 line-height，normal 时回退到探针测量或字号", () => {
    const ta = document.createElement("textarea");
    ta.value = "第一行\n第二行";
    ta.style.fontSize = "16px";
    ta.style.lineHeight = "26.5px";
    ta.style.paddingTop = "10px";
    document.body.append(ta);

    const mirror = sourceMirror(ta);
    expect(mirror.lineHeight).toBe(26.5);
    expect(mirror.length).toBe(2);
    expect(Number.isFinite(mirror.offset(ta.value.length))).toBe(true);
  });

  it("line-height 为 normal 时返回正的兜底行高", () => {
    const ta = document.createElement("textarea");
    ta.value = "Hello";
    ta.style.fontSize = "18px";
    ta.style.lineHeight = "normal";
    document.body.append(ta);

    const mirror = sourceMirror(ta);
    expect(mirror.lineHeight).toBeGreaterThan(0);
  });
});
