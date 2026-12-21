import { readFileSync } from "node:fs";
import { runInThisContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const BOOT_SCRIPT = readFileSync("public/boot.js", "utf8");
const runBootScript = () => runInThisContext(BOOT_SCRIPT);

afterEach(() => {
  document.documentElement.classList.remove("boot-sidebar-hidden", "boot-immersive");
  document.body.className = "";
  document.body.replaceChildren();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("首帧防闪脚本 public/boot.js", () => {
  it("按 localStorage 启动缓存添加 boot-sidebar-hidden 与 boot-immersive 标记", () => {
    localStorage.setItem("blue-editor:boot-sidebar", "0");
    localStorage.setItem("blue-editor:boot-immersive", "1");
    runBootScript();
    expect(document.documentElement.classList.contains("boot-sidebar-hidden")).toBe(true);
    expect(document.documentElement.classList.contains("boot-immersive")).toBe(true);
  });

  it("默认或非目标值不添加隐藏标记", () => {
    localStorage.setItem("blue-editor:boot-sidebar", "1");
    localStorage.setItem("blue-editor:boot-immersive", "0");
    runBootScript();
    expect(document.documentElement.classList.contains("boot-sidebar-hidden")).toBe(false);
    expect(document.documentElement.classList.contains("boot-immersive")).toBe(false);
  });

  it("localStorage 抛错时静默忽略不影响启动", () => {
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    expect(() => runBootScript()).not.toThrow();
    spy.mockRestore();
  });
});

describe("launchImmersive 启动与首帧缓存同步", () => {
  it("launchImmersive=true 时启动直接进入沉浸模式、移除 boot 标记并同步缓存", async () => {
    document.documentElement.classList.add("boot-sidebar-hidden", "boot-immersive");
    document.body.innerHTML = '<div id="root"></div>';
    vi.stubGlobal("matchMedia", () =>
      Object.assign(new EventTarget(), {
        matches: false,
        addEventListener() {},
        removeEventListener() {},
      }),
    );
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("requestAnimationFrame", () => 0);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    if (!Range.prototype.getClientRects) {
      Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    }
    if (!Range.prototype.getBoundingClientRect) {
      Range.prototype.getBoundingClientRect = () =>
        ({
          top: 0,
          left: 0,
          bottom: 0,
          right: 0,
          width: 0,
          height: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect;
    }
    const { bridge } = await import("../../services/bridge");
    vi.spyOn(bridge, "settingsGet").mockResolvedValue({
      autoCheckUpdate: false,
      autoSave: false,
      sidebar: false,
      launchImmersive: true,
    });
    vi.spyOn(bridge, "settingsSet").mockResolvedValue(undefined);
    vi.spyOn(bridge, "sessionIsOwner").mockResolvedValue(true);
    vi.spyOn(bridge, "checkSavedWorkspace").mockResolvedValue({ status: "none" });
    vi.spyOn(bridge, "listDir").mockResolvedValue({ path: "/", dirs: [], files: [] });
    vi.spyOn(bridge, "draftList").mockResolvedValue([]);
    vi.spyOn(bridge, "getAppVersion").mockResolvedValue("1.9.4");

    const errSpy = vi.spyOn(console, "error");
    type BlueApi = {
      editor: ReturnType<typeof import("../../editor/createEditor").createBlueEditor>;
    };
    const win = window as unknown as { __blueV1?: BlueApi };
    delete win.__blueV1;
    await import("../../main");
    await vi.waitFor(() => expect(win.__blueV1).toBeTruthy());

    const api = (window as unknown as { __blueV1?: BlueApi }).__blueV1!;
    expect(errSpy.mock.calls).toEqual([]);
    expect(document.documentElement.classList.contains("boot-sidebar-hidden")).toBe(false);
    expect(document.documentElement.classList.contains("boot-immersive")).toBe(false);
    expect(document.body.classList.contains("immersive-mode")).toBe(true);
    expect(localStorage.getItem("blue-editor:boot-sidebar")).toBe("0");
    expect(localStorage.getItem("blue-editor:boot-immersive")).toBe("1");
    api.editor.destroy();
    delete win.__blueV1;
  });
});
