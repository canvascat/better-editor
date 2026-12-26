import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createBlueEditor } from "@/editor/createEditor";
import { unmountAppDialogs } from "@/components/mountAppDialogs";
import { bridge, normalizeImageHostSettings, type AppSettings } from "@/services/bridge";
import { dialogStore, settingsStore, viewStore } from "@/store";
import { flushReactUpdate } from "@/ui/reactMount";
import {
  closeSettingsDialog,
  initSettingsDialog,
  openSettingsDialog,
  setCachedAppVersion,
} from "@/ui/settingsDialog";
import { initSkinEngine } from "@/ui/skinEngine";
import { initUpdateDialog } from "@/ui/updateDialog";

const hosts: ReturnType<typeof createBlueEditor>[] = [];

function setupEditor(
  docPath: string | null,
  assetOpts: Pick<AppSettings, "assetDirMode" | "assetDirName" | "imageHost">,
) {
  const div = () => document.createElement("div");
  const onToast = vi.fn();
  const host = createBlueEditor({
    element: div(),
    scrollContainer: div(),
    slashMenuEl: div(),
    tableBarEl: div(),
    bubbleBarEl: div(),
    getDocPath: () => docPath,
    getTabId: () => docPath || "未命名",
    getAssetOptions: () => assetOpts,
    isTypewriter: () => false,
    isFocusMode: () => false,
    onToast,
    onChange: vi.fn(),
    onSelectionChange: vi.fn(),
    onOpenCard: vi.fn(),
    onOpenLink: vi.fn(),
  });
  hosts.push(host);
  const view = host.editor.view;
  const paste = (fileName = "shot.png") => {
    const file = {
      name: fileName,
      type: "image/png",
      arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
    };
    const event = {
      clipboardData: { files: [file] },
      preventDefault: vi.fn(),
    } as unknown as ClipboardEvent;
    view.props.handlePaste!.call(view, view, event, undefined!);
  };
  return { host, paste, onToast };
}

beforeEach(() => {
  dialogStore.reset();
  settingsStore.reset();
  viewStore.reset();
  setCachedAppVersion("");
  document.documentElement.dataset.skin = "porcelain";
  vi.spyOn(bridge, "isFsApiSupported").mockReturnValue(true);
  vi.spyOn(bridge, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(bridge, "getAppVersion").mockResolvedValue("1.1.0");
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), {
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }),
  );
});

afterEach(() => {
  hosts.splice(0).forEach((h) => h.destroy());
  closeSettingsDialog();
  unmountAppDialogs();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("图床粘贴上传流程", () => {
  it("图床模式下未命名文档也直传并原样插入 https 外链（不做路径转义）", async () => {
    const uploadSpy = vi.spyOn(bridge, "uploadImageToHost").mockResolvedValue({
      url: "https://cdn.example.com/images/2026/12/shot.png",
      objectKey: "images/2026/12/shot.png",
    });
    const saveSpy = vi.spyOn(bridge, "saveAsset");

    const { host, paste } = setupEditor(null, {
      assetDirMode: "image-host",
      imageHost: normalizeImageHostSettings({ kind: "github" }),
    });
    paste("shot.png");
    expect(await host.waitForImages()).toBe(true);
    expect(uploadSpy).toHaveBeenCalledTimes(1);
    expect(saveSpy).not.toHaveBeenCalled();
    expect(host.getMarkdown()).toContain(
      "![shot.png](https://cdn.example.com/images/2026/12/shot.png)",
    );
  });

  it("上传失败且开启 fallbackToLocal 时在可写工作区自动回退本地保存", async () => {
    vi.spyOn(bridge, "uploadImageToHost").mockRejectedValue(new Error("网络断开"));
    vi.spyOn(bridge, "isStandaloneFilePath").mockReturnValue(false);
    vi.spyOn(bridge, "isWorkspaceReadOnly").mockReturnValue(false);
    const saveSpy = vi.spyOn(bridge, "saveAsset").mockResolvedValue("doc.assets/shot.png");

    const { host, paste, onToast } = setupEditor("/ws/doc.md", {
      assetDirMode: "image-host",
      assetDirName: "assets",
      imageHost: normalizeImageHostSettings({ fallbackToLocal: true }),
    });
    paste("shot.png");
    expect(await host.waitForImages()).toBe(true);
    expect(saveSpy).toHaveBeenCalledWith("/ws/doc.md", "shot.png", new Uint8Array([1, 2, 3, 4]), {
      assetDirMode: "per-doc",
      assetDirName: "assets",
    });
    expect(onToast).toHaveBeenCalledWith("图床上传失败（网络断开），已自动改存到本地目录");
    expect(host.getMarkdown()).toContain("doc.assets/shot.png");
  });

  it("上传失败且关闭 fallbackToLocal 时提示错误且不破坏正文", async () => {
    vi.spyOn(bridge, "uploadImageToHost").mockRejectedValue(new Error("Token 无效"));
    const saveSpy = vi.spyOn(bridge, "saveAsset");

    const { host, paste, onToast } = setupEditor("/ws/doc.md", {
      assetDirMode: "image-host",
      imageHost: normalizeImageHostSettings({ fallbackToLocal: false }),
    });
    host.setMarkdown("原始正文");
    paste("shot.png");
    expect(await host.waitForImages()).toBe(false);
    expect(saveSpy).not.toHaveBeenCalled();
    expect(onToast).toHaveBeenCalledWith(expect.stringContaining("Token 无效"));
    expect(host.getMarkdown()).toBe("原始正文\n");
  });
});

describe("SettingsDialog 图床服务独立标签页", () => {
  it("从写作页跳转到图床服务 tab、开关直传图床、切换 GitHub / S3、保存配置并测试上传", async () => {
    const showToast = vi.fn();
    initSkinEngine({
      getSettings: () => settingsStore.getState().settings,
      patchSettings: (patch) =>
        settingsStore.setState((s) => ({ settings: { ...s.settings, ...patch } })),
      showToast,
    });
    initSettingsDialog({
      getSettings: () => settingsStore.getState().settings,
      patchSettings: (patch) =>
        settingsStore.setState((s) => ({ settings: { ...s.settings, ...patch } })),
      onAutoSaveChange: vi.fn(),
      onEnableMdxChange: vi.fn(),
      onOpenMdxExample: vi.fn(),
      onFocusModeChange: vi.fn(),
      onTypewriterModeChange: vi.fn(),
      onRestoreSessionChange: vi.fn(),
      showToast,
      getEditorFontSize: () => 15.5,
      applyEditorFontSize: vi.fn(),
      resetEditorFontSize: vi.fn(),
      formatFontSizeLabel: String,
      getEditorLineHeight: () => 1.82,
      applyEditorLineHeight: vi.fn(),
      getEditorWidth: () => 780,
      applyEditorWidth: vi.fn(),
      getDefaultEditorWidth: () => 780,
      setImmersiveWing: vi.fn(),
    });
    initUpdateDialog({
      withSavedDocuments: async (install) => {
        await install();
      },
      getSettings: () => settingsStore.getState().settings,
      setSettings: (patch) =>
        settingsStore.setState((s) => ({ settings: { ...s.settings, ...patch } })),
      showToast,
      openSettingsAbout: () => openSettingsDialog("about"),
    });

    await openSettingsDialog("writing");
    const hostTabBtn = document.querySelector<HTMLButtonElement>('[data-asset-mode="image-host"]')!;
    flushReactUpdate(() => {
      hostTabBtn.click();
    });
    expect(settingsStore.getState().settings.assetDirMode).toBe("image-host");
    const gotoBtn = document.getElementById("btn-goto-image-host-tab")!;
    expect(document.getElementById("set-asset-image-host")?.classList.contains("hidden")).toBe(
      false,
    );

    // 点击「前往图床服务配置」切换到独立 tab
    flushReactUpdate(() => {
      gotoBtn.click();
    });
    expect(document.getElementById("set-pane-image-host")?.classList.contains("hidden")).toBe(
      false,
    );
    expect(document.getElementById("set-pane-writing")?.classList.contains("hidden")).toBe(true);

    // 验证独立 tab 内的直传开关
    const enabledSwitch = document.getElementById("set-image-host-enabled")!;
    expect(enabledSwitch.getAttribute("data-state")).toBe("checked");
    flushReactUpdate(() => {
      enabledSwitch.click();
    });
    expect(settingsStore.getState().settings.assetDirMode).toBe("per-doc");
    flushReactUpdate(() => {
      enabledSwitch.click();
    });
    expect(settingsStore.getState().settings.assetDirMode).toBe("image-host");

    // 切换到 S3 对象存储并填写保存
    const s3Toggle = document.querySelector<HTMLButtonElement>('[data-image-host-kind="s3"]')!;
    flushReactUpdate(() => {
      s3Toggle.click();
    });
    expect(document.getElementById("img-host-s3-endpoint")).not.toBeNull();

    const setInputValue = (id: string, value: string) => {
      const el = document.getElementById(id) as HTMLInputElement;
      const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
      flushReactUpdate(() => {
        // oxlint-disable-next-line typescript/unbound-method
        Reflect.apply(desc.set!, el, [value]);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    setInputValue("img-host-s3-endpoint", "https://acct.r2.cloudflarestorage.com");
    setInputValue("img-host-s3-bucket", "my-img");
    setInputValue("img-host-s3-ak", "ak123");
    setInputValue("img-host-s3-sk", "sk456");

    flushReactUpdate(() => {
      document.getElementById("btn-image-host-save")!.click();
    });
    expect(settingsStore.getState().settings.imageHost?.kind).toBe("s3");
    expect(settingsStore.getState().settings.imageHost?.s3.bucket).toBe("my-img");
    expect(showToast).toHaveBeenCalledWith("已保存图床配置");

    // 测试上传状态反馈
    vi.spyOn(bridge, "testImageHostConnection").mockResolvedValue({
      ok: true,
      url: "https://cdn.example.com/.better-editor-test.png",
      message: "连接成功，已验证对象存储写入与 CORS 配置",
    });
    flushReactUpdate(() => {
      document.getElementById("btn-image-host-test")!.click();
    });
    await vi.waitFor(() =>
      expect(document.getElementById("image-host-test-status")?.textContent).toContain("连接成功"),
    );
  });
});
