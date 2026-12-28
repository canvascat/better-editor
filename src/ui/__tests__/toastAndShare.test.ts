import { createElement } from "react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { repository } from "../../../package.json";
import { showAppToast, Toaster } from "../../components/ui/sonner";
import { bridge } from "../../services/bridge";
import { settingsStore } from "../../store";
import {
  copyProjectRecommendation,
  openProjectRepo,
  PROJECT_REPO_URL,
  PROJECT_SHARE_TEXT,
} from "../projectShare";
import { flushReactUpdate, mountReactIsland } from "../reactMount";

const originalCopy = Object.getOwnPropertyDescriptor(document, "execCommand");

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  settingsStore.reset();
  if (originalCopy) Object.defineProperty(document, "execCommand", originalCopy);
  else Reflect.deleteProperty(document, "execCommand");
  document.body.replaceChildren();
});

it("使用 shadcn/ui Sonner 更新单条提示并避免重复堆叠", async () => {
  const host = document.createElement("div");
  host.id = "toast";
  document.body.append(host);
  const unmount = mountReactIsland(host, createElement(Toaster));
  try {
    showAppToast("第一条");
    await vi.waitFor(() => expect(host.textContent).toBe("第一条"));
    expect(host.querySelectorAll("[data-sonner-toast]")).toHaveLength(1);

    showAppToast("第二条");
    await vi.waitFor(() => expect(host.textContent).toBe("第二条"));
    expect(host.querySelectorAll("[data-sonner-toast]")).toHaveLength(1);
  } finally {
    unmount();
  }
});

it("Toaster 主题随当前皮肤明暗色调自动同步", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  flushReactUpdate(() => {
    settingsStore.setState((s) => ({ settings: { ...s.settings, skin: "porcelain" } }));
  });
  const unmount = mountReactIsland(host, createElement(Toaster));
  try {
    showAppToast("亮色提示");
    await vi.waitFor(() =>
      expect(host.querySelector("[data-sonner-toaster]")?.getAttribute("data-sonner-theme")).toBe(
        "light",
      ),
    );

    flushReactUpdate(() => {
      settingsStore.setState((s) => ({ settings: { ...s.settings, skin: "midnight" } }));
    });
    await vi.waitFor(() =>
      expect(host.querySelector("[data-sonner-toaster]")?.getAttribute("data-sonner-theme")).toBe(
        "dark",
      ),
    );
  } finally {
    unmount();
  }
});

it("通过系统浏览器打开项目地址", async () => {
  const expectedUrl = repository.url
    .trim()
    .replace(/^git\+/, "")
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "");
  const open = vi.spyOn(bridge, "openExternal").mockResolvedValue(undefined);
  await openProjectRepo();
  expect(PROJECT_REPO_URL).toBe(expectedUrl);
  expect(PROJECT_REPO_URL.endsWith(".git")).toBe(false);
  expect(open).toHaveBeenCalledWith(expectedUrl);
});

it("优先向剪贴板写入完整推荐文案", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const toast = vi.fn();
  await copyProjectRecommendation(toast);
  expect(writeText).toHaveBeenCalledWith(PROJECT_SHARE_TEXT);
  expect(PROJECT_SHARE_TEXT.endsWith(PROJECT_REPO_URL)).toBe(true);
  expect(toast).toHaveBeenCalledWith("已复制推荐文案，感谢分享");
});

it.each([true, false])("剪贴板拒绝时在弹窗内尝试复制并恢复焦点：%s", async (success) => {
  vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error()) } });
  const toast = vi.fn();
  document.body.innerHTML = "<dialog open><button>复制</button></dialog>";
  const button = document.querySelector("button")!;
  button.focus();
  let text: string | undefined;
  const execCommand = vi.fn(() => {
    text = document.querySelector<HTMLTextAreaElement>("dialog textarea")?.value;
    return success;
  });
  document.execCommand = execCommand;
  await copyProjectRecommendation(toast);
  expect(execCommand).toHaveBeenCalledWith("copy");
  expect(text).toBe(PROJECT_SHARE_TEXT);
  expect(document.querySelector("textarea")).toBeNull();
  expect(document.activeElement).toBe(button);
  expect(toast).toHaveBeenCalledWith(
    success ? "已复制推荐文案，感谢分享" : "复制失败，请手动复制仓库地址",
  );
});
