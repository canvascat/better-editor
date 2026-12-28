import { readFileSync } from "node:fs";
import { runInThisContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { createBlueEditor } from "../../editor/createEditor";
import { $ } from "../dom";
import {
  normalizeOutlineDock,
  OUTLINE_DOCK_WIDTH,
  OUTLINE_MIN_STAGE_WIDTH,
  resolveOutlineDock,
} from "../sidebarState";

const page = new DOMParser().parseFromString(readFileSync("index.html", "utf8"), "text/html");
const bootJs = readFileSync("public/boot.js", "utf8");
const cleanup: (() => void)[] = [];
let resizeCallbacks: ResizeObserverCallback[] = [];
let resizeObserved: Element[] = [];

const layoutRect = (width: number, height = 800, left = 0): DOMRect =>
  ({
    x: left,
    y: 0,
    left,
    top: 0,
    right: left + width,
    bottom: height,
    width,
    height,
    toJSON: () => ({}),
  }) as DOMRect;

beforeEach(() => {
  localStorage.clear();
  document.documentElement.className = "";
  document.documentElement.style.cssText = "";
  document.body.replaceChildren(...page.body.cloneNode(true).childNodes);
  resizeCallbacks = [];
  resizeObserved = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(cb: ResizeObserverCallback) {
        resizeCallbacks.push(cb);
      }
      observe(target: Element) {
        resizeObserved.push(target);
      }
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
  document.documentElement.className = "";
  document.documentElement.style.cssText = "";
  delete document.documentElement.dataset.skin;
  document
    .querySelectorAll("#blue-custom-theme-style, #blue-custom-css-style")
    .forEach((el) => el.remove());
  localStorage.clear();
  resizeCallbacks = [];
  resizeObserved = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function boot(
  settings: Record<string, unknown> = {},
  layout = { workspaceWidth: 1366, sidebarWidth: 248 },
) {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => media);
  const { bridge } = await import("../../services/bridge");
  vi.spyOn(bridge, "settingsGet").mockResolvedValue({
    autoSave: false,
    autoCheckUpdate: false,
    ...settings,
  });
  vi.spyOn(bridge, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(bridge, "checkSavedWorkspace").mockResolvedValue({ status: "none" });
  vi.spyOn(bridge, "draftList").mockResolvedValue([]);
  vi.spyOn(bridge, "draftSave").mockResolvedValue(undefined);
  vi.spyOn(bridge, "draftClear").mockResolvedValue(undefined);
  vi.spyOn(bridge, "themesList").mockResolvedValue([]);
  const win = window as unknown as {
    __blueV1?: {
      editor: ReturnType<typeof createBlueEditor>;
      bus: import("../../core/eventBus").AppEventBus;
    };
  };
  delete win.__blueV1;
  await import("../../main");
  await vi.waitFor(() => expect(win.__blueV1).toBeTruthy());
  $("workspace").getBoundingClientRect = () => layoutRect(layout.workspaceWidth);
  $("sidebar").getBoundingClientRect = () => layoutRect(layout.sidebarWidth);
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
  return { editor, bus: win.__blueV1!.bus };
}

describe("大纲停靠状态推算（resolveOutlineDock）", () => {
  it("非法值统一归一化为 left，边界宽度按 208 + 760 = 968 判定", () => {
    expect(normalizeOutlineDock("RIGHT")).toBe("left");
    expect(normalizeOutlineDock(null)).toBe("left");
    expect(normalizeOutlineDock("right")).toBe("right");

    const fit = resolveOutlineDock("right", {
      workspaceWidth: OUTLINE_DOCK_WIDTH + OUTLINE_MIN_STAGE_WIDTH + 248,
      leftWidth: 248,
    });
    expect(fit.fitsRight).toBe(true);
    expect(fit.rightVisible).toBe(true);
    expect(fit.stageWidth).toBe(OUTLINE_MIN_STAGE_WIDTH);

    const tight = resolveOutlineDock("right", {
      workspaceWidth: OUTLINE_DOCK_WIDTH + OUTLINE_MIN_STAGE_WIDTH + 247,
      leftWidth: 248,
    });
    expect(tight.fitsRight).toBe(false);
    expect(tight.rightVisible).toBe(false);

    const split = resolveOutlineDock("right", {
      workspaceWidth: 1600,
      leftWidth: 248,
      split: true,
    });
    expect(split.fitsRight).toBe(false);

    const normal = resolveOutlineDock("right", {
      workspaceWidth: 1400,
      leftWidth: 248,
      immersive: false,
    });
    const imm = resolveOutlineDock("right", {
      workspaceWidth: 1400,
      leftWidth: 248,
      immersive: true,
    });
    expect(imm.fitsRight).toBe(true);
    expect(imm.rightVisible).toBe(false);
    expect(imm.reserveWidth).toBe(OUTLINE_DOCK_WIDTH);
    expect(imm.immersiveWidth).toBe(normal.stageWidth);
  });
});

describe("public/boot.js 首帧防闪缓存", () => {
  it("使用 root.dataset.app 前缀预置 --boot-sidebar-width 与 boot-outline-right", () => {
    const app = "test-editor";
    document.documentElement.dataset.app = app;
    localStorage.setItem(`${app}:boot-sidebar`, "1");
    localStorage.setItem(`${app}:boot-sidebar-width`, "280");
    localStorage.setItem(`${app}:boot-outline-dock`, "right");
    Object.defineProperty(window, "innerWidth", { value: 1366, configurable: true });

    // 执行首帧脚本
    runInThisContext(bootJs);
    expect(document.documentElement.style.getPropertyValue("--boot-sidebar-width")).toBe("280px");
    expect(document.documentElement.classList.contains("boot-outline-right")).toBe(true);
  });
});

describe("右侧大纲停靠与 ResizeObserver 宏任务刷新", () => {
  it("点击「停靠右侧」将唯一 #outline-list 移到右栏并隐藏左侧大纲页签，窄屏自动回退", async () => {
    await boot({ sidebar: true, sidebarPane: "outline", sidebarWidth: 248 });
    expect($("outline-list").parentElement?.id).toBe("pane-outline");
    expect($("outline-dock").classList.contains("hidden")).toBe(true);

    $("btn-outline-right").click();
    expect($("outline-dock").classList.contains("hidden")).toBe(false);
    expect($("outline-list").parentElement?.id).toBe("outline-dock");
    expect($("tab-outline").classList.contains("hidden")).toBe(true);
    expect(document.querySelectorAll("#outline-list")).toHaveLength(1);

    // 模拟窄屏 ResizeObserver 通知：微任务内不刷新，下一个宏任务合并刷新一次
    let wsReads = 0;
    $("workspace").getBoundingClientRect = () => {
      wsReads += 1;
      return layoutRect(1215);
    };
    expect(resizeObserved).toEqual(expect.arrayContaining([$("workspace"), $("sidebar")]));
    const notify = () => resizeCallbacks.forEach((cb) => cb([], {} as ResizeObserver));
    notify();
    notify();
    await Promise.resolve();
    expect(wsReads).toBe(0);
    expect($("outline-dock").classList.contains("hidden")).toBe(false);

    await new Promise((r) => setTimeout(r, 15));
    expect(wsReads).toBe(1);
    expect($("outline-dock").classList.contains("hidden")).toBe(true);
    expect($("outline-list").parentElement?.id).toBe("pane-outline");
  });

  it("点击「收回左侧」恢复左栏大纲页签并把列表移回左侧", async () => {
    await boot({ outlineDock: "right", sidebar: true, sidebarPane: "files", sidebarWidth: 248 });
    $("btn-outline-right").click();
    expect($("outline-list").parentElement?.id).toBe("outline-dock");

    $("btn-outline-left").click();
    expect($("outline-dock").classList.contains("hidden")).toBe(true);
    expect($("outline-list").parentElement?.id).toBe("pane-outline");
    expect($("tab-outline").classList.contains("hidden")).toBe(false);
  });
});

it("显示当前文档标题数量，并在离开文档时清除两侧计数", async () => {
  const { editor, bus } = await boot({ sidebar: true, sidebarPane: "outline" });
  const { appendTabRecord, setActiveTabId } = await import("../../store");
  const { tab } = appendTabRecord({ title: "测试.md" });
  setActiveTabId(tab.id);
  editor.setMarkdown("# 第一章\n\n## 第二节");
  bus.emit("tab:shown", { tab });
  const counts = () =>
    [...document.querySelectorAll("[data-outline-count]")].map((element) => element.textContent);
  expect(counts()).toEqual(["2 个标题", "2 个标题"]);
  expect($("outline-list").textContent).toContain("第二节");
  setActiveTabId("");
  bus.emit("view:cleared");
  expect(counts()).toEqual(["", ""]);
  expect($("outline-list").childElementCount).toBe(0);
});
