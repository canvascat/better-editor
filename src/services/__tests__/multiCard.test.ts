import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { bridge } from "../bridge";
import * as mermaidExport from "../mermaidExport";
import {
  buildMultiCardCardElement,
  buildMultiCardFileName,
  multiCardFolderName,
  paginateMultiCardPages,
  prepareMultiCardSource,
  renderMultiCardPngBytes,
  type MultiCardMode,
} from "../multiCard";

const toBlobMock = vi.fn();
vi.mock("@zumer/snapdom", () => ({
  snapdom: {
    toBlob: (...args: unknown[]) => toBlobMock(...args),
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
  toBlobMock.mockReset();
  document.body.innerHTML = "";
});

async function build(markdown: string, mode: MultiCardMode = "auto", includeCover = false) {
  const prepared = await prepareMultiCardSource({ title: "文稿.md", markdown });
  return {
    prepared,
    plan: paginateMultiCardPages(prepared, { skin: "paper", mode, includeCover }),
  };
}

describe("多页图文卡片（DOM 分页 + SnapDOM）", () => {
  it("完整保留富文本、行内代码、链接、删除线、引用、Callout 与任务清单", async () => {
    const { plan } = await build(
      [
        "# 标题",
        "",
        "包含 **加粗**、*斜体*、~~删除~~、`Ctrl+K` 与 [链接](https://example.com)",
        "",
        "> [!TIP]",
        "> 提示正文",
        "",
        "- [x] 已完成",
        "- [ ] 待办事项",
      ].join("\n"),
    );
    const html = plan.pages[0].html;
    expect(html).toContain("<strong>加粗</strong>");
    expect(html).toContain("<em>斜体</em>");
    expect(html).toMatch(/<(?:del|s)>删除<\/(?:del|s)>/);
    expect(html).toContain("<code>Ctrl+K</code>");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('class="callout-box"');
    expect(html).toContain('data-kind="tip"');
    expect(html).toContain('data-type="taskList"');
    expect(html).toContain('data-checked="true"');
    expect(html).toContain('data-checked="false"');
  });

  it("保留代码高亮与表格 HTML，不再退化为占位文字", async () => {
    const { plan } = await build(
      [
        "```ts",
        "const answer: number = 42;",
        "```",
        "",
        "| 功能 | 状态 |",
        "| --- | --- |",
        "| 代码高亮 | 支持 |",
        "| 表格渲染 | 支持 |",
      ].join("\n"),
    );
    const html = plan.pages[0].html;
    expect(html).not.toContain("[此处含代码块");
    expect(html).not.toContain("[此处含表格");
    expect(html).toContain("<pre>");
    expect(html).toContain("hljs-keyword");
    expect(html).toContain("<table>");
    expect(html).toContain("<th>功能</th>");
    expect(html).toContain("<td>支持</td>");
  });

  it("渲染 KaTeX 公式并正确标记 hasMath", async () => {
    const { plan } = await build("质能方程 $E = mc^2$\n\n$$\n\\int_0^1 x^2 dx\n$$");
    expect(plan.pages[0].hasMath).toBe(true);
    expect(plan.pages[0].html).toContain("katex");
    expect(plan.pages[0].html).toContain("katex-display");
  });

  it("将 Mermaid 流程图通过 platformDiagramImages 转为图片卡片", async () => {
    const spy = vi
      .spyOn(mermaidExport, "platformDiagramImages")
      .mockImplementation(async (blocks) => {
        const map = new Map<HTMLPreElement, HTMLImageElement>();
        for (const { pre } of blocks) {
          const img = document.createElement("img");
          img.alt = "流程图";
          img.src = "data:image/png;base64,iVBORw0KGgo=";
          map.set(pre, img);
        }
        return map;
      });

    const { prepared, plan } = await build("```mermaid\nflowchart LR\n  A --> B\n```");
    expect(spy).toHaveBeenCalledOnce();
    expect(prepared.diagramFallbackCount).toBe(0);
    expect(plan.pages[0].html).toContain('class="mc-diagram"');
    expect(plan.pages[0].html).toContain("data:image/png;base64,");
  });

  it("内联本地图片，跨域或读取失败的外链降级为占位卡片", async () => {
    vi.spyOn(bridge, "readImageBase64").mockResolvedValue({
      mime: "image/png",
      base64: "AAAA",
    });
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("CORS"));

    const prepared = await prepareMultiCardSource({
      title: "文稿.md",
      filePath: "/ws/文稿.md",
      markdown: "![本地](assets/a.png)\n\n![外链](https://blocked.example/b.png)",
    });

    expect(prepared.failedImageCount).toBe(1);
    expect(prepared.bodyHtml).toContain("data:image/png;base64,AAAA");
    expect(prepared.bodyHtml).toContain("mc-img-fallback");
  });

  it("启用 MDX 时正常渲染内置组件", async () => {
    const prepared = await prepareMultiCardSource({
      title: "示例.mdx",
      mdx: true,
      markdown:
        '正文 <Badge type="success">新特性</Badge>\n\n<Card title="卡片标题" description="描述" />',
    });
    expect(prepared.bodyHtml).toContain("mdx-ui-badge");
    expect(prepared.bodyHtml).toContain("mdx-ui-card");
    expect(prepared.bodyHtml).toContain("卡片标题");
  });

  it("支持自动分页、二级标题分页、分隔线分页与封面去重", async () => {
    const md = "# 封面标题\n\n开篇导语\n\n## 第一章\n\n内容一\n\n---\n\n## 第二章\n\n内容二";
    const coverPlan = (await build(md, "heading", true)).plan;
    expect(coverPlan.pages.map((p) => p.kind)).toEqual(["cover", "body", "body", "body"]);
    expect(coverPlan.pages[0].html).toContain("封面标题");
    expect(coverPlan.pages[0].html).toContain("开篇导语");
    expect(coverPlan.pages[1].html).not.toContain("<h1");

    const hrPlan = (await build(md, "hr", false)).plan;
    expect(hrPlan.pages).toHaveLength(2);
    expect(hrPlan.pages[0].html).toContain("第一章");
    expect(hrPlan.pages[1].html).toContain("第二章");
  });

  it("长有序列表跨页续号，长表格跨页保留表头", async () => {
    const listMd = Array.from({ length: 30 }, (_, i) => `${i + 1}. 列表条目第 ${i + 1} 项`).join(
      "\n",
    );
    const listPlan = (await build(listMd)).plan;
    expect(listPlan.pages.length).toBeGreaterThan(1);
    expect(listPlan.pages[1].html).toMatch(/<ol[^>]*start="\d+"/);

    const tableRows = Array.from({ length: 24 }, (_, i) => `| 第${i + 1}行 | 内容${i + 1} |`).join(
      "\n",
    );
    const tablePlan = (await build(`| 标题A | 标题B |\n| --- | --- |\n${tableRows}`)).plan;
    expect(tablePlan.pages.length).toBeGreaterThan(1);
    expect(tablePlan.pages[1].html).toContain("<th>标题A</th>");
  });

  it("空文档兜底生成 1 页，文件名与文件夹名过滤非法字符", async () => {
    const { plan } = await build("", "auto", false);
    expect(plan.pages).toHaveLength(1);
    expect(buildMultiCardFileName("CON.资料", 1, 5)).toBe("_CON.资料-02.png");
    expect(buildMultiCardFileName('文/稿\\:*?"<>|. ', 0, 2)).toBe("文稿-01.png");
    expect(buildMultiCardFileName("...", 8, 100)).toBe("未命名-009.png");
    expect(multiCardFolderName("长".repeat(100), 2)).toBe("长".repeat(60) + "-图文卡片-2");
  });

  it("buildMultiCardCardElement 与 renderMultiCardPngBytes 按需调用 SnapDOM 并清理离屏节点", async () => {
    const { plan } = await build("# 标题\n\n$E=mc^2$");
    const el = buildMultiCardCardElement(plan, 0, "midnight");
    expect(el.classList.contains("mc-card")).toBe(true);
    expect(el.dataset.tone).toBe("dark");

    toBlobMock.mockResolvedValue(new Blob(["png-bytes"], { type: "image/png" }));
    const bytes = await renderMultiCardPngBytes(plan, 0, "midnight");
    expect(new TextDecoder().decode(bytes)).toBe("png-bytes");
    expect(toBlobMock).toHaveBeenCalledWith(
      expect.any(HTMLDivElement),
      expect.objectContaining({ format: "png", scale: 1, dpr: 1, embedFonts: true }),
    );
    expect(document.body.querySelector(".mc-card")).toBeNull();
  });
});
