import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { bridge } from "../../services/bridge";
import {
  buildPrintHtml,
  buildStandaloneHtml,
  consumeLastHtmlMissingImages,
  consumeLastPrintMissingImages,
} from "../../services/publish";
import { handleExportHtml, handleExportPdf, initPublishDialog } from "../publishDialog";

afterEach(() => {
  consumeLastHtmlMissingImages();
  consumeLastPrintMissingImages();
  document.getElementById("publish-print")?.remove();
  document.body.classList.remove("printing-article");
  vi.restoreAllMocks();
});

describe("单文件 HTML 与打印 / PDF 本地图片缺失提示", () => {
  it("buildStandaloneHtml 统计未能嵌入的本地图片并经 handleExportHtml 提示用户", async () => {
    vi.spyOn(bridge, "readImageBase64").mockRejectedValue(new Error("文件不存在"));
    vi.spyOn(bridge, "exportBinaryFile").mockResolvedValue(true);
    const showToast = vi.fn();

    initPublishDialog({
      getActiveTab: () => ({ id: "1", title: "图文.md", path: "/ws/图文.md" }),
      getMarkdown: () => "![缺失](assets/missing.png)\n\n![越界](../outside.png)",
      getSelectionText: () => "",
      getEditorText: () => "",
      getEditorJson: () => ({}),
      getEditorDom: () => null,
      isSourceMode: () => true,
      getFallbackSkin: () => "porcelain",
      showToast,
    });

    await handleExportHtml();
    expect(showToast).toHaveBeenCalledWith("单文件 HTML 导出完成（有 2 张本地图片未能嵌入）");

    // 无缺失时保持干净提示
    showToast.mockClear();
    vi.spyOn(bridge, "readImageBase64").mockResolvedValue({ mime: "image/png", base64: "AAAA" });
    await buildStandaloneHtml("图文.md", "![正常](assets/ok.png)", "/ws/图文.md");
    expect(consumeLastHtmlMissingImages()).toBe(0);
  });

  it("buildPrintHtml 统计未能嵌入的本地图片并经 handleExportPdf 提示用户", async () => {
    vi.spyOn(bridge, "readImageBase64").mockRejectedValue(new Error("无权限"));
    vi.spyOn(window, "print").mockImplementation(() => {});
    const showToast = vi.fn();

    initPublishDialog({
      getActiveTab: () => ({ id: "1", title: "打印.md", path: "/ws/打印.md" }),
      getMarkdown: () => "![缺失](assets/missing.png)\n\n![外链](https://example.com/a.png)",
      getSelectionText: () => "",
      getEditorText: () => "",
      getEditorJson: () => ({}),
      getEditorDom: () => null,
      isSourceMode: () => true,
      getFallbackSkin: () => "porcelain",
      showToast,
    });

    await handleExportPdf();
    window.dispatchEvent(new Event("afterprint"));
    expect(showToast).toHaveBeenCalledWith("有 1 张本地图片未能嵌入，已继续准备打印");

    // 外链 http(s) 图片不计入本地缺失
    await buildPrintHtml("打印.md", "![外链](https://example.com/a.png)", "/ws/打印.md", null);
    expect(consumeLastPrintMissingImages()).toBe(0);
  });
});
