import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { createBlueEditor } from "../../editor/createEditor";
import type { AppSettings } from "../../services/bridge";
import { $ } from "../dom";
import { SHORTCUT_DEFS } from "../shortcuts";
import { deferToDialog } from "../tabSafety";

const page = new DOMParser().parseFromString(readFileSync("index.html", "utf8"), "text/html");
const cleanup: (() => void)[] = [];
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

function input(id: string, value: string) {
  const el = $<HTMLInputElement>(id);
  el.value = value;
  el.dispatchEvent(new Event("input"));
}

function press(args: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...args });
  window.dispatchEvent(event);
  return event;
}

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

async function boot(settings: AppSettings = {}) {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => media);
  const runtime = await import("../../services/bridge");
  const { bridge } = runtime;
  const prefs = { autoSave: false, autoCheckUpdate: false, ...settings };
  vi.spyOn(bridge, "settingsGet").mockResolvedValue(prefs);
  vi.spyOn(bridge, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(bridge, "checkSavedWorkspace").mockResolvedValue({ status: "none" });
  vi.spyOn(bridge, "draftList").mockResolvedValue([]);
  vi.spyOn(bridge, "draftSave").mockResolvedValue(undefined);
  vi.spyOn(bridge, "draftClear").mockResolvedValue(undefined);
  vi.spyOn(bridge, "themesList").mockResolvedValue([]);
  const win = window as unknown as { __blueV1?: { editor: ReturnType<typeof createBlueEditor> } };
  delete win.__blueV1;
  await import("../../main");
  await vi.waitFor(() => expect(win.__blueV1).toBeTruthy());
  const { unmountApp } = await import("../../components/mountApp");
  const { unmountAppDialogs } = await import("../../components/mountAppDialogs");
  const { dialogStore } = await import("../../store/dialogStore");
  const editor = win.__blueV1!.editor;
  editor.editor.view.setProps({ handleScrollToSelection: () => true });
  cleanup.push(() => {
    unmountAppDialogs();
    unmountApp();
    dialogStore.reset();
    editor.destroy();
  });
  vi.useFakeTimers();
  return { runtime, bridge };
}

describe("全局打印快捷键 Ctrl/⌘+P", () => {
  it("快捷键注册表包含只读打印项 Mod+P", () => {
    const def = SHORTCUT_DEFS.find((item) => item.id === "print");
    expect(def).toMatchObject({
      id: "print",
      category: "files",
      customizable: false,
      defaultCombo: "Mod+P",
    });
  });

  it.each([
    ["Ctrl+P", { key: "p", ctrlKey: true }],
    ["⌘+P", { key: "p", metaKey: true }],
  ])("在源码/分屏模式下按 %s 按排版快照打印并清理", async (_name, combo) => {
    await boot();
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    $("btn-source").click();
    input("source-editor", "## 待打印正文");
    const event = press(combo);
    expect(event.defaultPrevented).toBe(true);
    await tick();
    expect(print).toHaveBeenCalledOnce();
    expect(document.body.classList.contains("printing-article")).toBe(true);
    expect($("publish-print").querySelector(".doc h2")?.textContent).toBe("待打印正文");
    window.dispatchEvent(new Event("afterprint"));
    expect(document.getElementById("publish-print")).toBeNull();
    expect(document.body.classList.contains("printing-article")).toBe(false);
  });

  it("Shift/Alt 组合不会被全局打印快捷键拦截", () => {
    const dialog = document.createElement("dialog");
    dialog.setAttribute("open", "");
    document.body.append(dialog);
    try {
      const shiftEvent = new KeyboardEvent("keydown", {
        key: "p",
        ctrlKey: true,
        shiftKey: true,
        cancelable: true,
      });
      expect(deferToDialog(shiftEvent)).toBe(true);
      expect(shiftEvent.defaultPrevented).toBe(false);

      const plainEvent = new KeyboardEvent("keydown", {
        key: "p",
        metaKey: true,
        cancelable: true,
      });
      expect(deferToDialog(plainEvent)).toBe(true);
      expect(plainEvent.defaultPrevented).toBe(true);
    } finally {
      dialog.remove();
    }
  });

  it("空文档触发打印时提示用户且不调起系统打印", async () => {
    await boot();
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const { printCurrentDocument } = await import("../publishDialog");
    $("btn-source").click();
    input("source-editor", "   \n  ");
    await printCurrentDocument();
    await tick();
    expect(print).not.toHaveBeenCalled();
    expect($("toast").textContent).toBe("当前文档为空，暂无可打印内容");
  });

  it("图片解码超时自动取消打印并释放锁，迟到的解码不再调起打印", async () => {
    await boot();
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    let resolveDecode!: () => void;
    const origDecode = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "decode");
    let firstCall = true;
    Object.defineProperty(HTMLImageElement.prototype, "decode", {
      configurable: true,
      writable: true,
      value: () => {
        if (firstCall) {
          firstCall = false;
          return new Promise<void>((resolve) => {
            resolveDecode = resolve;
          });
        }
        return Promise.resolve();
      },
    });
    cleanup.push(() => {
      if (origDecode) Object.defineProperty(HTMLImageElement.prototype, "decode", origDecode);
      else delete (HTMLImageElement.prototype as { decode?: unknown }).decode;
    });
    const { printCurrentDocument } = await import("../publishDialog");
    $("btn-source").click();
    input("source-editor", "![pic](data:image/png;base64,AA==)");
    const task = printCurrentDocument();
    await tick(10_000);
    await task;
    await tick(1);
    expect(print).not.toHaveBeenCalled();
    expect(document.getElementById("publish-print")).toBeNull();
    expect(document.body.classList.contains("printing-article")).toBe(false);
    expect($("toast").textContent).toBe("图片加载超时，已取消本次打印，请稍后重试");

    // 锁已释放，换成纯文字文档可继续正常打印
    input("source-editor", "纯文字正文");
    await printCurrentDocument();
    expect(print).toHaveBeenCalledOnce();
    expect($("publish-print")?.textContent).toContain("纯文字正文");
    window.dispatchEvent(new Event("afterprint"));
    expect(document.getElementById("publish-print")).toBeNull();

    resolveDecode();
    await tick();
    expect(print).toHaveBeenCalledOnce();
  });

  it("上一轮迟到的 afterprint 不会清掉新一轮的打印快照与准备超时", async () => {
    await boot();
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const { printCurrentDocument } = await import("../publishDialog");
    $("btn-source").click();
    input("source-editor", "第一轮内容");
    await printCurrentDocument();
    expect(print).toHaveBeenCalledOnce();

    // 开启第二轮：图片挂起解码，此时派发上一轮的 afterprint
    await tick(400);
    let resolveDecode!: () => void;
    const origDecode = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "decode");
    Object.defineProperty(HTMLImageElement.prototype, "decode", {
      configurable: true,
      writable: true,
      value: () =>
        new Promise<void>((resolve) => {
          resolveDecode = resolve;
        }),
    });
    cleanup.push(() => {
      if (origDecode) Object.defineProperty(HTMLImageElement.prototype, "decode", origDecode);
      else delete (HTMLImageElement.prototype as { decode?: unknown }).decode;
    });
    input("source-editor", "![pic](data:image/png;base64,AA==)");
    const second = printCurrentDocument();
    await tick();
    window.dispatchEvent(new Event("afterprint"));
    await tick(10_000);
    await second;
    await tick(1);
    expect(document.getElementById("publish-print")).toBeNull();
    expect($("toast").textContent).toBe("图片加载超时，已取消本次打印，请稍后重试");
    expect(print).toHaveBeenCalledOnce();

    resolveDecode();
    await tick();
    expect(print).toHaveBeenCalledOnce();
  });

  it("window.print 返回 rejected Promise 时捕获错误、清理快照并释放打印锁", async () => {
    await boot();
    const print = vi
      .spyOn(window, "print")
      .mockImplementationOnce(() => Promise.reject(new Error("打印被拒绝")) as unknown as void);
    const { printCurrentDocument } = await import("../publishDialog");
    $("btn-source").click();
    input("source-editor", "正文内容");
    await printCurrentDocument();
    await tick();
    expect(print).toHaveBeenCalledOnce();
    expect($("toast").textContent).toBe("无法打印，请检查系统打印设置后重试");
    expect(document.getElementById("publish-print")).toBeNull();
    expect(document.body.classList.contains("printing-article")).toBe(false);
    await tick(400);
    await printCurrentDocument();
    expect(print).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event("afterprint"));
    expect(document.getElementById("publish-print")).toBeNull();
  });

  it("主文档已存在 KaTeX 字体时剔除重复 @font-face 并在 window.print 前等待字体加载完成", async () => {
    await boot();
    const order: string[] = [];
    const print = vi.spyOn(window, "print").mockImplementation(() => {
      order.push("print");
    });
    const fakeFace = {
      family: "KaTeX_Main",
      status: "unloaded",
      load: vi.fn(async () => {
        order.push("font-loaded");
        fakeFace.status = "loaded";
        return fakeFace;
      }),
    };
    const fakeFonts = {
      ready: Promise.resolve().then(() => {
        order.push("fonts-ready");
      }),
      [Symbol.iterator]: function* () {
        yield fakeFace;
      },
    };
    const origFonts = Object.getOwnPropertyDescriptor(document, "fonts");
    Object.defineProperty(document, "fonts", { configurable: true, get: () => fakeFonts });
    cleanup.push(() => {
      if (origFonts) Object.defineProperty(document, "fonts", origFonts);
      else delete (document as { fonts?: FontFaceSet }).fonts;
    });

    const fakeSheet = {
      href: "http://localhost:4173/assets/katex-test.css",
      cssRules: [
        {
          cssText:
            '@font-face { font-family: "KaTeX_Main"; src: url("./KaTeX_Main-Regular.woff2") format("woff2"); }',
        },
        { cssText: ".katex { font-family: KaTeX_Main; }" },
      ],
    };
    const origSheets = Object.getOwnPropertyDescriptor(document, "styleSheets");
    Object.defineProperty(document, "styleSheets", {
      configurable: true,
      get: () => [fakeSheet],
    });
    cleanup.push(() => {
      if (origSheets) Object.defineProperty(document, "styleSheets", origSheets);
      else delete (document as { styleSheets?: StyleSheetList }).styleSheets;
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array([119, 79, 70, 50]), { status: 200 }),
    );

    const { resetInlineKatexCssCacheForTest } = await import("../../services/publish");
    resetInlineKatexCssCacheForTest();
    cleanup.push(() => resetInlineKatexCssCacheForTest());

    const { printCurrentDocument } = await import("../publishDialog");
    $("btn-source").click();
    input("source-editor", "质能方程 $E = mc^2$");
    await printCurrentDocument();
    await tick();

    expect(print).toHaveBeenCalledOnce();
    expect(fakeFace.load).toHaveBeenCalledOnce();
    expect(order.indexOf("font-loaded")).toBeLessThan(order.indexOf("print"));
    expect(order.indexOf("fonts-ready")).toBeLessThan(order.indexOf("print"));
    const printStyle = document.querySelector("#publish-print > style")?.textContent ?? "";
    expect(printStyle).not.toContain("@font-face");
    expect(printStyle).toContain(".katex");

    window.dispatchEvent(new Event("afterprint"));
    expect(document.getElementById("publish-print")).toBeNull();
  });
});

describe("阻止冒泡的输入框内 Ctrl/⌘+P 仍被捕获", () => {
  it.each([
    ["HTML 源码编辑框", "textarea", "raw-html-source"],
    ["代码语言搜索框", "input", "code-lang-search"],
  ])("%s内阻止冒泡后仍进入统一打印入口", async (_name, tag, className) => {
    await boot();
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const field = document.createElement(tag);
    field.className = className;
    field.addEventListener("keydown", (event) => event.stopPropagation());
    document.body.append(field);
    try {
      const event = new KeyboardEvent("keydown", {
        key: "p",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      field.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      await tick();
      expect(print).toHaveBeenCalledOnce();
      window.dispatchEvent(new Event("afterprint"));
      expect(document.getElementById("publish-print")).toBeNull();
    } finally {
      field.remove();
    }
  });

  it("弹窗打开时输入框内阻止冒泡的 Ctrl/⌘+P 仍被 deferToDialog 拦截，不触发打印", async () => {
    await boot();
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const field = document.createElement("textarea");
    field.className = "raw-html-source";
    const dialog = document.createElement("dialog");
    dialog.setAttribute("open", "");
    dialog.append(field);
    document.body.append(dialog);
    try {
      const event = new KeyboardEvent("keydown", {
        key: "p",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      });
      field.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      await tick();
      expect(print).not.toHaveBeenCalled();
    } finally {
      dialog.remove();
    }
  });
});
