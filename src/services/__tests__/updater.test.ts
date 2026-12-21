import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import * as pwaRegister from "virtual:pwa-register";
import {
  _resetPwaUpdaterForTests,
  applyPwaUpdate,
  checkForUpdates,
  getUpdateVersion,
  hasPendingPwaUpdate,
  initPwaUpdater,
} from "../updater";
import { fmtVer, normalizeVer } from "../../ui/updateDialog";

afterEach(() => {
  _resetPwaUpdaterForTests();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("版本格式化", () => {
  it("清理重复前导 v 并统一展示", () => {
    expect(normalizeVer("vv1.8.1")).toBe("1.8.1");
    expect(fmtVer(" V1.8.1 ")).toBe("v1.8.1");
    expect(fmtVer("")).toBe("—");
  });

  it("读取当前构建版本号", async () => {
    const v = await getUpdateVersion();
    expect(v).toMatch(/^\d+\.\d+\.\d+/);
  });
});

describe("PWA vite-plugin-pwa 更新管理", () => {
  it("非生产或无 Service Worker 环境返回开发预览状态", async () => {
    const info = await checkForUpdates();
    expect(info.hasUpdate).toBe(false);
    expect(info.state).toBe("unsupported");
    expect(hasPendingPwaUpdate()).toBe(false);
  });

  it("未注册 worker 时应用更新会触发刷新", async () => {
    const reload = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { href: window.location.href, reload },
    });
    await applyPwaUpdate();
    expect(reload).toHaveBeenCalledOnce();
  });

  it("生产模式下通过 registerSW 接收更新通知与离线就绪并调用 updateSW", async () => {
    vi.stubEnv("PROD", true);
    const updateMock = vi.fn(async () => {});
    const updateSW = vi.fn(async (_reload?: boolean) => {});
    let capturedOpts: Parameters<typeof pwaRegister.registerSW>[0] | undefined;

    vi.spyOn(pwaRegister, "registerSW").mockImplementation((opts) => {
      capturedOpts = opts;
      return updateSW;
    });

    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        controller: {},
        getRegistration: vi.fn(async () => ({
          update: updateMock,
          waiting: null,
          installing: null,
        })),
      },
    });

    const events: string[] = [];
    await initPwaUpdater((info) => events.push(info.state));
    expect(pwaRegister.registerSW).toHaveBeenCalledOnce();

    capturedOpts?.onOfflineReady?.();
    await vi.waitFor(() => expect(events).toContain("offline-ready"));

    const current = await checkForUpdates();
    expect(current.state).toBe("current");
    expect(updateMock).toHaveBeenCalledOnce();

    capturedOpts?.onNeedRefresh?.();
    await vi.waitFor(() => expect(events).toContain("available"));
    expect(hasPendingPwaUpdate()).toBe(true);

    const avail = await checkForUpdates();
    expect(avail.state).toBe("available");
    expect(avail.hasUpdate).toBe(true);

    await applyPwaUpdate();
    expect(updateSW).toHaveBeenCalledWith(true);
  });
});
