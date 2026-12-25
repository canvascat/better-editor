import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { createBlueEditor } from "../../editor/createEditor";
import type { AppSettings, ReadFileResp } from "../../services/bridge";
import { $ } from "../dom";
import { DOC_LOADING_DELAY_MS, HEAVY_DOC_BYTES } from "../largeFile";

const page = new DOMParser().parseFromString(readFileSync("index.html", "utf8"), "text/html");
const cleanup: (() => void)[] = [];

function makeFile(path: string, content: string, extra: Partial<ReadFileResp> = {}): ReadFileResp {
  const name = path.split("/").pop() || path;
  return {
    path,
    name,
    content,
    encoding: "utf8",
    eol: "LF",
    fingerprint: `fp-${name}-${content.length}`,
    diskBytes: new TextEncoder().encode(content).length,
    ...extra,
  };
}

function complexMathDoc(count = 1_005): string {
  return Array.from({ length: count }, (_, i) => `公式 $x_{${i}} + 1$`).join("\n\n");
}

function heavyPlainDoc(bytes = HEAVY_DOC_BYTES + 20_000): string {
  const line = "这是一段用于触发轻量加载提示条的普通中文正文内容。\n\n";
  return line.repeat(Math.ceil(bytes / new TextEncoder().encode(line).length));
}

beforeEach(() => {
  document.body.replaceChildren(...page.body.cloneNode(true).childNodes);
  document.querySelectorAll("dialog").forEach((dlg) => {
    dlg.showModal = () => {
      dlg.open = true;
    };
    dlg.close = () => {
      dlg.open = false;
      dlg.dispatchEvent(new Event("close"));
    };
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    return window.setTimeout(() => cb(performance.now()), 0);
  });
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
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function boot(
  opts: {
    settings?: AppSettings;
    readImpl?: (path: string) => Promise<ReadFileResp>;
  } = {},
) {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => media);
  const { bridge } = await import("../../services/bridge");
  const prefs: AppSettings = { autoSave: false, autoCheckUpdate: false, ...opts.settings };
  vi.spyOn(bridge, "settingsGet").mockResolvedValue(prefs);
  vi.spyOn(bridge, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(bridge, "checkSavedWorkspace").mockResolvedValue({ status: "none" });
  vi.spyOn(bridge, "draftList").mockResolvedValue([]);
  vi.spyOn(bridge, "draftSave").mockResolvedValue(undefined);
  vi.spyOn(bridge, "draftClear").mockResolvedValue(undefined);
  const readTextFile = vi
    .spyOn(bridge, "readTextFile")
    .mockImplementation(opts.readImpl ?? (async (path) => makeFile(path, "# 普通文档\n\n正文")));

  const win = window as unknown as {
    __blueV1?: {
      editor: ReturnType<typeof createBlueEditor>;
      openFileByPath: (path: string) => Promise<unknown>;
    };
  };
  delete win.__blueV1;
  await import("../../main");
  await vi.waitFor(() => expect(win.__blueV1).toBeTruthy());

  const { unmountApp } = await import("../../components/mountApp");
  const { unmountAppDialogs } = await import("../../components/mountAppDialogs");
  const { dialogStore } = await import("../../store/dialogStore");
  const { getActiveTab } = await import("../../store/tabsStore");
  const { getViewState } = await import("../../store/viewStore");
  const editor = win.__blueV1!.editor;
  editor.editor.view.setProps({ handleScrollToSelection: () => true });

  cleanup.push(() => {
    unmountAppDialogs();
    unmountApp();
    dialogStore.reset();
    editor.destroy();
  });

  return {
    app: win.__blueV1!,
    bridge,
    readTextFile,
    getActiveTab,
    getViewState,
    dialogStore,
  };
}

describe("极端复杂文档温和保护与轻加载提示", () => {
  it("复杂文档打开时询问一次：选源码打开不进大文件模式且暂缓分屏，切回富文本不再询问", async () => {
    const mathMd = complexMathDoc();
    const { app, getActiveTab } = await boot({
      settings: {},
      readImpl: async (path) => makeFile(path, mathMd),
    });

    // 先打开全局分屏偏好
    $("btn-split").click();
    expect($("split-pane").classList.contains("hidden")).toBe(false);

    const openPromise = app.openFileByPath("/ws/complex.md");
    await vi.waitFor(() => {
      const btn = document.getElementById("confirm-btn-primary");
      expect(btn).toBeTruthy();
      expect(btn!.textContent).toBe("源码模式打开");
    });
    expect(document.getElementById("confirm-btn-secondary")?.textContent).toBe("继续富文本打开");
    document.getElementById("confirm-btn-primary")!.click();
    await openPromise;

    const tab = getActiveTab()!;
    expect(tab.path).toBe("/ws/complex.md");
    expect(tab.largeFileMode).toBe(false);
    expect(tab.complexChoice).toBe("source");
    expect(tab.viewMode).toBe("source");
    expect(tab.deferSplitPreview).toBe(true);
    // 源码视图激活，但右侧分屏预览被暂缓隐藏
    expect($("source-editor").classList.contains("hidden")).toBe(false);
    expect($("split-pane").classList.contains("hidden")).toBe(true);

    // 主动点源码按钮切回富文本：不再弹窗询问，并解除分屏暂缓
    $("btn-source").click();
    await vi.waitFor(() => expect($("source-editor").classList.contains("hidden")).toBe(true));
    expect(document.getElementById("confirm-btn-primary")).toBeNull();
    expect(tab.viewMode).toBe("rich");
    expect(tab.complexChoice).toBe("rich");
    expect(tab.deferSplitPreview).toBe(false);
    expect($("split-pane").classList.contains("hidden")).toBe(false);
  });

  it("复杂文档按源码打开后主动点分屏按钮可立即恢复分屏预览", async () => {
    const mathMd = complexMathDoc();
    const { app, getActiveTab } = await boot({
      readImpl: async (path) => makeFile(path, mathMd),
    });

    const openPromise = app.openFileByPath("/ws/complex-split.md");
    await vi.waitFor(() => expect(document.getElementById("confirm-btn-primary")).toBeTruthy());
    document.getElementById("confirm-btn-primary")!.click();
    await openPromise;

    const tab = getActiveTab()!;
    expect(tab.deferSplitPreview).toBe(true);
    expect($("split-pane").classList.contains("hidden")).toBe(true);

    $("btn-split").click();
    expect(tab.deferSplitPreview).toBe(false);
    expect($("split-pane").classList.contains("hidden")).toBe(false);
  });

  it("重文档（>400 KB）挂载前亮出轻加载提示条，挂载结束后隐藏", async () => {
    const heavyMd = heavyPlainDoc();
    let seenVisible = false;
    const bar = () => document.getElementById("doc-loading-bar")!;
    const observer = new MutationObserver(() => {
      if (!bar().hidden && !bar().classList.contains("hidden")) seenVisible = true;
    });
    const { app, getActiveTab } = await boot({
      readImpl: async (path) => makeFile(path, heavyMd),
    });
    observer.observe(bar(), { attributes: true, attributeFilter: ["hidden", "class"] });
    try {
      await app.openFileByPath("/ws/heavy.md");
      expect(getActiveTab()?.path).toBe("/ws/heavy.md");
      expect(seenVisible).toBe(true);
      expect(bar().hidden).toBe(true);
      expect(bar().classList.contains("hidden")).toBe(true);
    } finally {
      observer.disconnect();
    }
  }, 15_000);

  it("读盘超过 300ms 自动亮出轻加载提示条，完成或失败后隐藏", async () => {
    let resolveRead!: (file: ReadFileResp) => void;
    let rejectRead!: (err: Error) => void;
    const { app, readTextFile } = await boot();
    vi.useFakeTimers();
    const bar = () => document.getElementById("doc-loading-bar")!;

    readTextFile.mockImplementationOnce(
      () =>
        new Promise<ReadFileResp>((resolve) => {
          resolveRead = resolve;
        }),
    );
    const okPromise = app.openFileByPath("/ws/slow-ok.md");
    await vi.advanceTimersByTimeAsync(DOC_LOADING_DELAY_MS - 1);
    expect(bar().hidden).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(bar().hidden).toBe(false);
    expect(bar().classList.contains("hidden")).toBe(false);
    resolveRead(makeFile("/ws/slow-ok.md", "# 慢文档"));
    await okPromise;
    expect(bar().hidden).toBe(true);

    readTextFile.mockImplementationOnce(
      () =>
        new Promise<ReadFileResp>((_resolve, reject) => {
          rejectRead = reject;
        }),
    );
    const failPromise = app.openFileByPath("/ws/slow-fail.md");
    await vi.advanceTimersByTimeAsync(DOC_LOADING_DELAY_MS);
    expect(bar().hidden).toBe(false);
    rejectRead(new Error("读取失败"));
    await failPromise;
    expect(bar().hidden).toBe(true);
  });
});
