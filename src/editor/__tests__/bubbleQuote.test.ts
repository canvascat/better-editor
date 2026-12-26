import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import { closeHistory } from "@tiptap/pm/history";
import { BubbleToolbarController } from "../table-bar";

function createEditorHost(content = "<p>测试引用段落</p>") {
  const host = document.createElement("div");
  const bar = document.createElement("div");
  document.body.append(host, bar);
  const editor = new Editor({
    element: host,
    extensions: [StarterKit, Link.configure({ openOnClick: false })],
    content,
  });
  vi.spyOn(editor.view, "coordsAtPos").mockReturnValue({
    left: 20,
    right: 40,
    top: 80,
    bottom: 100,
  });
  const ctrl = new BubbleToolbarController(bar, editor, { onCard: vi.fn() });
  return { editor, bar, ctrl, host };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("选中浮条引用块按钮", () => {
  it("渲染引用块按钮，支持左键切换、aria-pressed 同步并可撤销", () => {
    const { editor, bar, ctrl } = createEditorHost();
    editor.commands.setTextSelection({ from: 1, to: 4 });
    ctrl.update();
    const quoteBtn = [...bar.querySelectorAll("button")].find((b) =>
      b.getAttribute("aria-label")?.startsWith("引用块"),
    )!;
    expect(quoteBtn).toBeDefined();
    expect(quoteBtn.getAttribute("aria-pressed")).toBe("false");

    // 右键按下不触发格式切换
    quoteBtn.dispatchEvent(
      new MouseEvent("mousedown", { button: 2, bubbles: true, cancelable: true }),
    );
    expect(editor.isActive("blockquote")).toBe(false);

    // 左键切换为引用块
    quoteBtn.dispatchEvent(
      new MouseEvent("mousedown", { button: 0, bubbles: true, cancelable: true }),
    );
    expect(editor.isActive("blockquote")).toBe(true);
    expect(quoteBtn.getAttribute("aria-pressed")).toBe("true");
    expect(quoteBtn.classList.contains("active")).toBe(true);

    // 断开撤销分组，模拟用户间隔后的二次点击
    editor.view.dispatch(closeHistory(editor.state.tr));

    // 再次左键取消引用块
    quoteBtn.dispatchEvent(
      new MouseEvent("mousedown", { button: 0, bubbles: true, cancelable: true }),
    );
    expect(editor.isActive("blockquote")).toBe(false);
    expect(quoteBtn.getAttribute("aria-pressed")).toBe("false");

    // 撤销可恢复为引用块
    editor.commands.undo();
    expect(editor.isActive("blockquote")).toBe(true);

    ctrl.destroy();
    editor.destroy();
  });
});
