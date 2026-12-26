import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { createBlueEditor } from "../../editor/createEditor";
import { $ } from "../dom";

const page = new DOMParser().parseFromString(readFileSync("index.html", "utf8"), "text/html");
const cleanup: (() => void)[] = [];

beforeEach(() => {
  document.body.replaceChildren(...page.body.cloneNode(true).childNodes);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  if (typeof Range !== "undefined" && !Range.prototype.getBoundingClientRect) {
    Object.defineProperty(Range.prototype, "getBoundingClientRect", {
      value: () => ({ top: 10, left: 10, right: 20, bottom: 30, width: 10, height: 20 }),
      configurable: true,
    });
    cleanup.push(() => {
      Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
    });
  }
  for (const target of [window as EventTarget, document as EventTarget]) {
    const add = target.addEventListener.bind(target);
    vi.spyOn(target, "addEventListener").mockImplementation((type, listener, options) => {
      cleanup.push(() => target.removeEventListener(type, listener, options));
      add(type, listener, options);
    });
  }
});

afterEach(() => {
  cleanup
    .splice(0)
    .reverse()
    .forEach((fn) => fn());
  document.body.replaceChildren();
  document.body.className = "";
  delete document.documentElement.dataset.skin;
  document
    .querySelectorAll("#blue-custom-theme-style, #blue-custom-css-style")
    .forEach((el) => el.remove());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function boot() {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => media);
  const { bridge } = await import("../../services/bridge");
  vi.spyOn(bridge, "settingsGet").mockResolvedValue({ autoSave: false, autoCheckUpdate: false });
  vi.spyOn(bridge, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(bridge, "checkSavedWorkspace").mockResolvedValue({ status: "none" });
  vi.spyOn(bridge, "draftList").mockResolvedValue([]);
  vi.spyOn(bridge, "draftSave").mockResolvedValue(undefined);
  vi.spyOn(bridge, "draftClear").mockResolvedValue(undefined);
  vi.spyOn(bridge, "themesList").mockResolvedValue([]);
  const win = window as unknown as {
    __blueV1?: { editor: ReturnType<typeof createBlueEditor> };
  };
  delete win.__blueV1;
  await import("../../main");
  await vi.waitFor(() => expect(win.__blueV1).toBeTruthy());
  const { unmountApp } = await import("../../components/mountApp");
  const { unmountAppDialogs } = await import("../../components/mountAppDialogs");
  const { dialogStore } = await import("../../store/dialogStore");
  const editor = win.__blueV1!.editor;
  editor.editor.view.setProps({ handleScrollToSelection: () => true });
  vi.spyOn(editor.editor.view, "coordsAtPos").mockReturnValue({
    left: 10,
    right: 20,
    top: 10,
    bottom: 30,
  });
  cleanup.push(() => {
    unmountAppDialogs();
    unmountApp();
    dialogStore.reset();
    editor.destroy();
  });
  return { editor };
}

describe("分屏右侧选区读取与复制 Markdown", () => {
  it("左右分屏在右侧源码框选中文字时，复制 Markdown 读取右栏而非左栏", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    cleanup.push(() => {
      Reflect.deleteProperty(navigator, "clipboard");
    });
    const { editor } = await boot();
    editor.setMarkdown("左侧 **正文** 段落");
    editor.editor.commands.setTextSelection({ from: 1, to: 5 });

    // 打开分屏
    $<HTMLButtonElement>("btn-split").click();
    const splitSrc = $<HTMLTextAreaElement>("split-source");
    splitSrc.value = "右侧 `源码` 片段";
    splitSrc.focus();
    splitSrc.setSelectionRange(3, splitSrc.value.length);

    const { collectCommands } = await import("../findAndCmd");
    const copyCmd = collectCommands().find((c) => c.title === "复制选区为 Markdown");
    expect(copyCmd).toBeDefined();
    copyCmd!.run();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("`源码` 片段"));
  });

  it("富文本单段落内选中局部行内节点复制 Markdown 时保留格式且剪贴板失败有提示", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    cleanup.push(() => {
      Reflect.deleteProperty(navigator, "clipboard");
    });
    const { editor } = await boot();
    editor.setMarkdown("前缀 **加粗** 和 `code` 后缀");
    // 选中 "**加粗** 和 `code`"（文档内位置从 4 开始）
    const text = editor.editor.state.doc.textBetween(1, editor.editor.state.doc.content.size - 1);
    const startIdx = text.indexOf("加粗");
    const endIdx = text.indexOf("code") + 4;
    editor.editor.commands.setTextSelection({ from: 1 + startIdx, to: 1 + endIdx });

    const { collectCommands } = await import("../findAndCmd");
    const copyCmd = collectCommands().find((c) => c.title === "复制选区为 Markdown");
    copyCmd!.run();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("**加粗** 和 `code`"));

    // 剪贴板写入失败时提示用户而不抛未捕获异常
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    writeText.mockRejectedValueOnce(new Error("permission denied"));
    copyCmd!.run();
    await vi.waitFor(() =>
      expect($("toast").textContent).toContain("复制失败，请检查剪贴板权限后重试"),
    );
    expect(errSpy).toHaveBeenCalled();
  });
});
