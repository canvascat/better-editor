import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { ResizableImage, refreshEditorImages } from "../../editor/extensions";
import * as bridgeMod from "../../services/bridge";
import {
  diagnoseImageRef,
  formatImageFallback,
  hydratePreviewImages,
  isStandalonePath,
} from "../imageFallback";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("imageFallback 路径诊断", () => {
  it("正确识别单文件、无工作区、工作区外、工作区内、外链和 data URL", () => {
    vi.spyOn(bridgeMod.bridge, "getActiveWorkspace").mockReturnValue(null);
    expect(isStandalonePath("/__single__/abc/note.md")).toBe(true);
    expect(isStandalonePath("/notes/a.md")).toBe(false);

    expect(diagnoseImageRef("https://example.com/a.png", null)).toEqual({ mode: "remote" });
    expect(diagnoseImageRef("http://example.com/a.png", null)).toEqual({ mode: "remote" });
    expect(diagnoseImageRef("data:image/png;base64,AAAA", null)).toEqual({ mode: "data" });
    expect(diagnoseImageRef("blob:https://example.com/123", null)).toEqual({ mode: "data" });

    expect(diagnoseImageRef("./pic.png", "/__single__/id1/note.md")).toEqual({
      mode: "unavailable",
      reason: "standalone",
    });
    expect(diagnoseImageRef("./pic.png", "/notes/a.md")).toEqual({
      mode: "unavailable",
      reason: "no-workspace",
    });

    vi.spyOn(bridgeMod.bridge, "getActiveWorkspace").mockReturnValue({
      id: "ws-1",
      kind: "local",
      name: "notes",
      rootPath: "/notes",
      readOnly: false,
    });
    expect(diagnoseImageRef("../secret.png", "/notes/a.md")).toEqual({
      mode: "unavailable",
      reason: "outside-workspace",
    });
    expect(diagnoseImageRef("./assets/pic.png", "/notes/a.md")).toEqual({ mode: "workspace" });

    expect(formatImageFallback("not-found", "./a.png").title).toBe("找不到图片或无法加载");
    expect(formatImageFallback("load-error", "https://x/a.png").title).toBe("图片加载失败");
  });
});

describe("ResizableImage 失败占位提示", () => {
  it("无工作区时同步显示占位卡片且不改写 node.attrs.src，打开工作区刷新后自动恢复", async () => {
    const wsSpy = vi.spyOn(bridgeMod.bridge, "getActiveWorkspace").mockReturnValue(null);
    vi.spyOn(bridgeMod, "resolveImageDisplaySrc").mockReturnValue("");
    const asyncSpy = vi
      .spyOn(bridgeMod, "resolveImageDisplaySrcAsync")
      .mockResolvedValue("blob:http://localhost/recovered-img");

    let docPath: string | null = "/notes/doc.md";
    const host = document.createElement("div");
    document.body.append(host);

    const editor = new Editor({
      element: host,
      extensions: [StarterKit, ResizableImage.configure({ getDocPath: () => docPath })],
      content: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "image", attrs: { src: "./assets/demo.png", alt: "demo" } }],
          },
        ],
      },
    });

    const wrap = host.querySelector<HTMLElement>(".resizable-img-wrap")!;
    const fallback = wrap.querySelector<HTMLElement>(".img-fallback-card")!;
    const img = wrap.querySelector("img")!;
    expect(wrap.classList.contains("is-broken")).toBe(true);
    expect(fallback.hidden).toBe(false);
    expect(fallback.dataset.reason).toBe("no-workspace");
    expect(fallback.textContent).toContain("./assets/demo.png");
    expect(img.getAttribute("src")).toBeNull();
    // 绝不改写 Markdown 节点属性里的原始 src
    expect(editor.getJSON().content?.[0].content?.[0].attrs?.src).toBe("./assets/demo.png");

    // 模拟打开工作区后刷新编辑器图片
    wsSpy.mockReturnValue({
      id: "ws-1",
      kind: "local",
      name: "notes",
      rootPath: "/notes",
      readOnly: false,
    });
    refreshEditorImages(host, docPath);
    await flush();

    expect(asyncSpy).toHaveBeenCalledWith("./assets/demo.png", "/notes/doc.md");
    expect(wrap.classList.contains("is-broken")).toBe(false);
    expect(fallback.hidden).toBe(true);
    expect(img.getAttribute("src")).toBe("blob:http://localhost/recovered-img");

    // 切换成外链并触发 onerror（外链地址由 resolveImageDisplaySrc 原样返回）
    vi.spyOn(bridgeMod, "resolveImageDisplaySrc").mockImplementation((src) => src);
    docPath = null;
    editor.commands.setContent({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "image", attrs: { src: "https://example.com/404.png", alt: "404" } }],
        },
      ],
    });
    const remoteWrap = host.querySelector<HTMLElement>(".resizable-img-wrap")!;
    const remoteImg = remoteWrap.querySelector("img")!;
    const remoteFallback = remoteWrap.querySelector<HTMLElement>(".img-fallback-card")!;
    expect(remoteWrap.classList.contains("is-broken")).toBe(false);
    remoteImg.dispatchEvent(new Event("error"));
    expect(remoteWrap.classList.contains("is-broken")).toBe(true);
    expect(remoteFallback.hidden).toBe(false);
    expect(remoteFallback.dataset.reason).toBe("load-error");

    editor.destroy();
  });

  it("工作区内异步找不到文件时显示 not-found 占位卡片", async () => {
    vi.spyOn(bridgeMod.bridge, "getActiveWorkspace").mockReturnValue({
      id: "ws-1",
      kind: "local",
      name: "notes",
      rootPath: "/notes",
      readOnly: false,
    });
    vi.spyOn(bridgeMod, "resolveImageDisplaySrc").mockReturnValue("");
    vi.spyOn(bridgeMod, "resolveImageDisplaySrcAsync").mockResolvedValue("");

    const host = document.createElement("div");
    document.body.append(host);
    const editor = new Editor({
      element: host,
      extensions: [StarterKit, ResizableImage.configure({ getDocPath: () => "/notes/doc.md" })],
      content: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "image", attrs: { src: "./missing.png", alt: "missing" } }],
          },
        ],
      },
    });

    await flush();
    const wrap = host.querySelector<HTMLElement>(".resizable-img-wrap")!;
    const fallback = wrap.querySelector<HTMLElement>(".img-fallback-card")!;
    expect(wrap.classList.contains("is-broken")).toBe(true);
    expect(fallback.hidden).toBe(false);
    expect(fallback.dataset.reason).toBe("not-found");
    expect(fallback.textContent).toContain("./missing.png");
    editor.destroy();
  });
});

describe("hydratePreviewImages 分屏与 MDX 预览", () => {
  it("无工作区、异步找不到与外链加载失败均显示对应占位提示", async () => {
    const wsSpy = vi.spyOn(bridgeMod.bridge, "getActiveWorkspace").mockReturnValue(null);
    vi.spyOn(bridgeMod, "resolveImageDisplaySrcAsync").mockResolvedValue("");

    const container = document.createElement("div");
    document.body.append(container);
    const imgLocal = document.createElement("img");
    imgLocal.dataset.rawSrc = "./local.png";
    const imgRemote = document.createElement("img");
    imgRemote.dataset.rawSrc = "https://example.com/bad.png";
    imgRemote.src = "https://example.com/bad.png";
    container.append(imgLocal, imgRemote);

    // 1. 无工作区
    hydratePreviewImages(container, "/notes/a.md");
    expect(imgLocal.hidden).toBe(true);
    const localCard = imgLocal.nextElementSibling as HTMLElement;
    expect(localCard.classList.contains("img-fallback-card")).toBe(true);
    expect(localCard.dataset.reason).toBe("no-workspace");

    // 2. 外链 onerror
    imgRemote.dispatchEvent(new Event("error"));
    expect(imgRemote.hidden).toBe(true);
    const remoteCard = imgRemote.nextElementSibling as HTMLElement;
    expect(remoteCard.dataset.reason).toBe("load-error");

    // 3. 有工作区但文件不存在（重新水合会复用 local 卡片，并重置 remote 的错误状态直至再次 error）
    wsSpy.mockReturnValue({
      id: "ws-1",
      kind: "local",
      name: "notes",
      rootPath: "/notes",
      readOnly: false,
    });
    hydratePreviewImages(container, "/notes/a.md");
    await flush();
    expect(imgLocal.hidden).toBe(true);
    expect((imgLocal.nextElementSibling as HTMLElement).dataset.reason).toBe("not-found");
    imgRemote.dispatchEvent(new Event("error"));
    expect(container.querySelectorAll(".img-fallback-card")).toHaveLength(2);
    expect((imgRemote.nextElementSibling as HTMLElement).dataset.reason).toBe("load-error");
  });
});
