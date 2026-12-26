import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { undoDepth } from "@tiptap/pm/history";
import { createBlueEditor } from "../createEditor";

function createHost() {
  const scrollContainer = document.createElement("div");
  const mount = document.createElement("div");
  const slashMenuEl = document.createElement("div");
  const tableBarEl = document.createElement("div");
  const bubbleBarEl = document.createElement("div");
  scrollContainer.append(mount);
  document.body.append(scrollContainer, slashMenuEl, tableBarEl, bubbleBarEl);
  return createBlueEditor({
    element: mount,
    scrollContainer,
    slashMenuEl,
    tableBarEl,
    bubbleBarEl,
    getDocPath: () => null,
    isTypewriter: () => false,
    isFocusMode: () => false,
    onChange: vi.fn(),
    onSelectionChange: vi.fn(),
    onOpenCard: vi.fn(),
    onOpenLink: vi.fn(),
    onToast: vi.fn(),
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", () => 0);
});

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("编辑器标题跳转高亮（jumpFlash 插件）", () => {
  it("仅对真实 heading 位置着色，不进撤销历史，淡出后自动清理", () => {
    const host = createHost();
    host.setMarkdown("# 标题一\n\n普通段落\n\n## 标题二");
    const headings = host.getHeadings();
    const initialUndo = undoDepth(host.editor.state);

    // 传入非法或非标题位置时直接忽略
    host.flashHeading(-1);
    host.flashHeading(999);
    expect(host.editor.view.dom.querySelector(".jump-flash")).toBeNull();

    host.flashHeading(headings[1].pos);
    const el = host.editor.view.dom.querySelector("h2.jump-flash");
    expect(el).not.toBeNull();
    expect(undoDepth(host.editor.state)).toBe(initialUndo);

    vi.advanceTimersByTime(800);
    expect(host.editor.view.dom.querySelector("h2.jump-flash.jump-flash-out")).not.toBeNull();

    vi.advanceTimersByTime(400);
    expect(host.editor.view.dom.querySelector(".jump-flash")).toBeNull();
    host.destroy();
  });

  it("编辑文档或切换新文档会立即取消高亮与过期计时器", () => {
    const host = createHost();
    host.setMarkdown("# 第一章\n\n正文");
    const h = host.getHeadings()[0];
    host.flashHeading(h.pos);
    expect(host.editor.view.dom.querySelector("h1.jump-flash")).not.toBeNull();

    host.setMarkdown("# 新文档\n\n内容");
    expect(host.editor.view.dom.querySelector(".jump-flash")).toBeNull();

    // 旧计时器触发后不能在新文档中重新高亮
    vi.advanceTimersByTime(1500);
    expect(host.editor.view.dom.querySelector(".jump-flash")).toBeNull();
    host.destroy();
  });
});
