import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { createBlueEditor } from "../../editor/createEditor";
import { $ } from "../dom";

const page = new DOMParser().parseFromString(readFileSync("index.html", "utf8"), "text/html");
const cleanup: (() => void)[] = [];
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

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
  sessionStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function bootUnsupported() {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => media);
  const { bridge } = await import("../../services/bridge");
  vi.spyOn(bridge, "isFsApiSupported").mockReturnValue(false);
  const pickFolder = vi.spyOn(bridge, "pickFolder").mockResolvedValue(null);
  vi.spyOn(bridge, "settingsGet").mockResolvedValue({ autoSave: false, autoCheckUpdate: false });
  vi.spyOn(bridge, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(bridge, "checkSavedWorkspace").mockResolvedValue({ status: "none" });
  vi.spyOn(bridge, "draftList").mockResolvedValue([]);
  vi.spyOn(bridge, "draftSave").mockResolvedValue(undefined);
  vi.spyOn(bridge, "draftClear").mockResolvedValue(undefined);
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
  return { pickFolder };
}

describe("不支持 File System Access API 时的主流程降级", () => {
  it("Ctrl+O / Ctrl+S 提示不支持且不调起文件夹选择器，关闭未命名已修改标签显示放弃并关闭", async () => {
    const { pickFolder } = await bootUnsupported();

    // Ctrl+O
    const openEv = new KeyboardEvent("keydown", {
      key: "o",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(openEv);
    await tick();
    expect(openEv.defaultPrevented).toBe(true);
    expect(pickFolder).not.toHaveBeenCalled();
    expect($("toast").textContent).toContain("不支持打开本地文件夹");

    // 编辑未命名文档后 Ctrl+S
    $("btn-source").click();
    const src = $<HTMLTextAreaElement>("source-editor");
    src.value = "临时笔记内容";
    src.dispatchEvent(new Event("input", { bubbles: true }));
    await tick();

    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "s",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    await tick();
    expect(pickFolder).not.toHaveBeenCalled();
    expect($("toast").textContent).toContain("发布 / 导出");

    // 关闭未命名已修改标签
    document.querySelector<HTMLButtonElement>(".tab-item.active .tab-close")!.click();
    await tick();
    expect($("confirm-title").textContent).toBe("关闭未导出的文档？");
    expect($("confirm-btn-primary").textContent).toBe("放弃并关闭");
    expect($("confirm-btn-secondary").classList.contains("hidden")).toBe(true);

    $("confirm-btn-primary").click();
    await tick();
    expect(document.querySelector("#confirm-dialog")).toBeNull();
  });
});
