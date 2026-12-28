import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { JSONContent } from "@tiptap/core";

const readImageBase64 = vi.hoisted(() => vi.fn());

vi.mock("../bridge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../bridge")>();
  return {
    ...actual,
    resolveLocalFilePath: vi.fn((src: string) =>
      src === "./local.png" ? "/docs/local.png" : null,
    ),
    bridge: { ...actual.bridge, readImageBase64 },
  };
});

import { unzipSync, strFromU8 } from "fflate";
import { createBlueEditor } from "../../editor/createEditor";
import { renderSplitPreview } from "../markdown";
import { sourcePlainText } from "../../ui/tabSafety";
import { applyUserFonts } from "../fonts";
import {
  buildPlatformArticle,
  buildPlatformHtml,
  buildPrintHtml,
  buildStandaloneHtml,
  exportDocxBytes,
  renderQuoteCard,
  resetInlineKatexCssCacheForTest,
} from "../publish";

it("括号公式在分屏、网页、打印、三平台与 Word 中保留数学结构", async () => {
  const md = String.raw`行内 \(x^2\)

\[ e\sim\pi_\theta(e\mid s) \]

\[
\frac{a}{\sqrt{b}}
\]`;
  const pages = [await buildStandaloneHtml("", md, null), await buildPrintHtml("", md, null)];
  for (const root of [
    renderSplitPreview(md).fragment,
    ...pages.map((html) => new DOMParser().parseFromString(html, "text/html").body),
  ]) {
    expect(root.querySelectorAll(".katex")).toHaveLength(3);
    expect(root.querySelectorAll(".katex-display")).toHaveLength(2);
  }
  for (const platform of ["wechat", "zhihu", "juejin"] as const) {
    const article = await buildPlatformArticle(md, platform, "blue");
    const body = new DOMParser().parseFromString(article.html, "text/html").body;
    expect(body.querySelectorAll("math")).toHaveLength(3);
    expect(body.querySelectorAll('math[display="block"]')).toHaveLength(2);
  }
  const xml = strFromU8(unzipSync(await exportDocxBytes(md))["word/document.xml"]);
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  expect(doc.getElementsByTagName("m:oMath")).toHaveLength(3);
  for (const tag of ["m:sSup", "m:sSub", "m:f", "m:rad"])
    expect(doc.getElementsByTagName(tag)).toHaveLength(1);
  expect(doc.getElementsByTagName("m:oMath")[1].textContent).toBe("e∼πθ(e∣s)");
});

it("Word 原生公式区分数学字母、粗体和正体", async () => {
  const md = String.raw`\(\mathbb{R}=R\) \(\mathbf{v}=v\) \(\mathrm{x}=x\) \(\mathcal{R}\mathfrak{R}\mathsf{R}\mathtt{R}\)`;
  const xml = strFromU8(unzipSync(await exportDocxBytes(md))["word/document.xml"]);
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const equations = [...doc.getElementsByTagName("m:oMath")];
  expect(equations.map((eq) => eq.textContent)).toEqual(["ℝ=R", "v=v", "x=x", "ℛℜ𝖱𝚁"]);
  for (const [i, style] of [
    [1, "b"],
    [2, "p"],
  ] as const) {
    const runs = equations[i].getElementsByTagName("m:r");
    expect(runs[0].getElementsByTagName("m:sty")[0].getAttribute("m:val")).toBe(style);
    expect(runs[2].getElementsByTagName("m:sty")).toHaveLength(0);
  }
});

describe("buildPlatformHtml", () => {
  it("公众号脚注把网址里的标签当作原文显示", () => {
    const md = '<div><a href="https://example.com/&lt;em&gt;x&lt;/em&gt;">链接</a></div>';
    const { html } = buildPlatformHtml(md, "wechat", "blue");
    const body = new DOMParser().parseFromString(html, "text/html").body;
    expect(body.querySelector("h3 + p")?.textContent).toBe("[1] https://example.com/<em>x</em>");
    expect(body.querySelector("em")).toBeNull();
  });

  it("公众号去掉外链时保留分数结构和脚注", () => {
    const { html } = buildPlatformHtml(
      String.raw`[\(\frac{a}{b}\)](https://example.com)`,
      "wechat",
      "blue",
    );
    const body = new DOMParser().parseFromString(html, "text/html").body;
    expect(body.querySelector("a")).toBeNull();
    expect(body.querySelectorAll("math mfrac")).toHaveLength(1);
    expect(body.querySelector("math")?.parentElement?.nextElementSibling?.textContent).toBe("[1]");
    expect(body.textContent).toContain("https://example.com");
  });

  it.each(["wechat", "zhihu", "juejin"] as const)(
    "%s：任务列表在纯文本保留 [x]/[ ]，富文本改为无圆点的内联复选符号且不含 input/class/data-*",
    (platform) => {
      const { html, plain } = buildPlatformHtml("- [x] 复核\n- [ ] 待办", platform, "blue");
      expect(html).toContain("☑");
      expect(html).toContain("☐");
      expect(html).toContain("line-through");
      expect(html).not.toContain("[x] 复核");
      expect(html).not.toContain("[ ] 待办");
      expect(html).not.toContain("<input");
      expect(html).not.toContain("data-checked");
      expect(html).not.toContain('data-type="taskList"');
      expect(html).not.toContain("class=");
      expect(plain).toContain("[x] 复核");
      expect(plain).toContain("[ ] 待办");
    },
  );
  it.each(["wechat", "zhihu", "juejin"] as const)(
    "%s：代码块输出纯内联语法高亮（无 class），微信换行转换不破坏 span 标签",
    (platform) => {
      const md = "```typescript\nconst greet = (name: string) => {\n  return name;\n};\n```";
      const { html: lightHtml } = buildPlatformHtml(md, platform, "blue");
      expect(lightHtml).toContain("color:#cf222e");
      expect(lightHtml).not.toContain("class=");
      if (platform === "wechat") expect(lightHtml).toContain("<br>");

      const { html: darkHtml } = buildPlatformHtml(md, platform, "tech");
      expect(darkHtml).toContain("color:#7dd3fc");
      expect(darkHtml).not.toContain("class=");
    },
  );
  it.each(["wechat", "zhihu", "juejin"] as const)(
    "%s：公式只输出一份原生 MathML，块级公式可横向滚动",
    (platform) => {
      const md = "$E = mc^2$\n\n$$ \\int_{-\\infty}^{+\\infty} e^{-x^2} dx = \\sqrt{\\pi} $$";
      const { html, plain } = buildPlatformHtml(md, platform, "blue");
      const host = document.createElement("div");
      host.innerHTML = html;
      expect(host.querySelectorAll("math")).toHaveLength(2);
      expect(host.querySelector('span > math[display="inline"] msup')).not.toBeNull();
      const block = host.querySelector('section > math[display="block"]');
      expect(block?.querySelector("msqrt")).toBeTruthy();
      expect(block?.parentElement?.style.overflowX).toBe("auto");
      expect(html).not.toMatch(/class=|data-latex=|data-type=|<annotation/);
      expect(html + plain).not.toMatch(/\$|\\int/);
    },
  );

  it("公众号外链转脚注、本地图片移除并注入内联样式", () => {
    const markdown = [
      "# 标题",
      "",
      "正文 [文档](https://example.com) 与 [相对](/docs/guide)。",
      "",
      "![本地](./local.png)，![网络](https://example.com/p.png)",
      "",
      "```js",
      "const a = 1;",
      "  indented",
      "```",
    ].join("\n");

    const result = buildPlatformHtml(markdown, "wechat", "blue");

    expect(result.localImgCount).toBe(1);
    expect(result.refCount).toBe(1);
    expect(result.html).toContain("[本地图片，请在后台重新上传]");
    expect(result.html).not.toContain('href="https://example.com"');
    expect(result.html).toContain("[1]");
    expect(result.html).toContain("参考资料");
    expect(result.html).toContain("https://example.com");
    expect(result.html).toContain("font-size: 22px");
    expect(result.html).toContain("rgb(29, 78, 216)");
    expect(result.html).toContain(
      '<span style="color:#cf222e;font-weight:500">const</span> a = <span style="color:#0550ae">1</span>;<br> &nbsp;indented',
    );
    expect(result.html).toContain('<section style="font-family:');
    expect(result.html).not.toContain("class=");
    expect(result.plain).toContain("正文 文档[1] 与 相对。");
  });

  it("知乎与掘金保留原链接且不加公众号主题色", () => {
    const markdown = "# 标题\n\n[文档](https://example.com)";
    for (const platform of ["zhihu", "juejin"] as const) {
      const result = buildPlatformHtml(markdown, platform, "simple");
      expect(result.refCount).toBe(0);
      expect(result.html).toContain('href="https://example.com"');
      expect(result.html).not.toContain("参考资料");
      expect(result.html).not.toContain("#1d4ed8");
      expect(result.html).toContain("font-size: 22px");
    }
  });

  it.each(["blue", "simple", "tech"] as const)(
    "%s：宽表格和代码块独立滚动，行内代码折行",
    (theme) => {
      const hash = "b8539569580771456407a464948cd49685ec75f9cb65b8ed46d4454880e85733";
      const md = [
        "| 层 | 路径 | 说明 |\n| --- | --- | --- |\n| 后端组件 | `yjs-parent/yjs-vue` | 同步文档 |",
        `- SHA：\`${hash}\``,
        "```\n" + hash + "\n```",
        "![网络](https://example.com/p.png)",
      ].join("\n\n");
      for (const platform of ["wechat", "zhihu", "juejin"] as const) {
        const host = document.createElement("div");
        host.innerHTML = buildPlatformHtml(md, platform, theme).html;
        const table = host.querySelector("section > section > table")!;
        expect(table.parentElement!.style.overflowX).toBe("auto");
        expect(table.parentElement!.style.maxWidth).toBe("100%");
        expect(table.querySelectorAll("th")).toHaveLength(3);
        expect(table.querySelector("td")!.style.minWidth).toBe("8em");
        const inline = host.querySelector("li code") as HTMLElement;
        expect(inline.style.overflowWrap).toBe("anywhere");
        expect(inline.style.whiteSpace).toBe("normal");
        const pre = host.querySelector("pre")!;
        expect(pre.style.overflowX).toBe("auto");
        expect(pre.style.maxWidth).toBe("100%");
        expect(pre.style.boxSizing).toBe("border-box");
        const block = pre.querySelector("code")!;
        expect(block.style.whiteSpace).toBe("pre");
        expect(block.style.wordBreak).toBe("normal");
        expect(block.style.overflowWrap).toBe("normal");
        expect(host.querySelector("img")!.style.maxWidth).toBe("100%");
        expect(host.querySelector("img")!.style.height).toBe("auto");
      }
    },
  );

  it("空文档只有容器和默认主题样式", () => {
    const result = buildPlatformHtml("", "zhihu", "tech");
    expect(result.refCount).toBe(0);
    expect(result.localImgCount).toBe(0);
    expect(result.plain).toBe("");
    expect(result.html).toContain('<section style="font-family:');
    expect(result.html).not.toContain("参考资料");
  });
});

describe("buildStandaloneHtml", () => {
  beforeEach(() => {
    readImageBase64.mockReset();
  });

  it("内嵌本地图片并转义标题", async () => {
    readImageBase64.mockResolvedValue({ mime: "image/png", base64: "AAAA" });
    const html = await buildStandaloneHtml(
      '<测试> & "标题"',
      "![本地](./local.png)",
      "/docs/article.md",
    );

    expect(html).toContain("<title>&lt;测试&gt; &amp; &quot;标题&quot;</title>");
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).toContain("max-width: 780px");
  });

  it("图片读取失败时保留原引用", async () => {
    readImageBase64.mockRejectedValue(new Error("读取失败"));
    const html = await buildStandaloneHtml("标题", "![本地](./local.png)", "/docs/article.md");
    expect(html).toContain('src="./local.png"');
  });

  it("导出跟随当前选择的编辑器和代码字体", async () => {
    applyUserFonts({ editorFont: "LXGW WenKai", codeFont: "Sarasa Mono SC" });
    try {
      const html = await buildStandaloneHtml("标题", "正文 `code`\n\n```\nblock\n```", null);
      expect(html).toContain("LXGW WenKai");
      expect(html).toContain("Sarasa Mono SC");
      const platform = buildPlatformHtml("正文 `code`", "wechat", "blue");
      expect(platform.html).toContain("LXGW WenKai");
      expect(platform.html).toContain("Sarasa Mono SC");
    } finally {
      applyUserFonts({});
    }
  });
});

it("单文件表格独立滚动，公式按需加载", async () => {
  const html = await buildStandaloneHtml("", "| A | B |\n|---|---|\n| 1 | 2 |", null);
  expect(html).toContain('name="viewport"');
  expect(html).toContain('class="table-scroll"');
  expect(html).toContain("code { overflow-wrap: anywhere");
  expect(html).not.toContain("katex");
  expect(await buildStandaloneHtml("", "$x$", null)).toContain('class="katex"');
});

it("打印保留正文和源码公式，移除 HTML 编辑控件", async () => {
  const el = document.createElement("div");
  el.innerHTML =
    '<button class="raw-html-edit-btn">HTML</button><textarea class="raw-html-editor"></textarea><p>正文</p>';
  const html = await buildPrintHtml("", "", null, el);
  expect(html).toContain("正文");
  expect(html).not.toContain("raw-html-edit");
  expect(html).toContain("table-layout: auto");
  expect(html).toContain("th, td { overflow-wrap: anywhere");
  expect(html).toContain("list-style-type: disc");
  expect(html).toContain("list-style-type: decimal");
  expect(html).toContain("font-weight: 700");
  expect(await buildPrintHtml("", "$x$", null)).toContain('class="katex"');
});

describe("buildPrintHtml 富文本任务列表", () => {
  it("打印稿保留编辑器里的真实勾选状态", async () => {
    const md = "- [x] 复核\n- [ ] 复核";
    const div = () => document.createElement("div");
    const host = createBlueEditor({
      element: div(),
      scrollContainer: div(),
      slashMenuEl: div(),
      tableBarEl: div(),
      bubbleBarEl: div(),
      getDocPath: () => null,
      isTypewriter: () => false,
      isFocusMode: () => false,
      getSoftLineBreaks: () => true,
      onChange: vi.fn(),
      onSelectionChange: vi.fn(),
      onOpenCard: vi.fn(),
      onOpenLink: vi.fn(),
      onToast: vi.fn(),
    });
    try {
      host.setMarkdown(md);
      const editorDom = host.editor.view.dom;
      const liveInputs = [
        ...editorDom.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
      ];
      expect(liveInputs.map((input) => input.checked)).toEqual([true, false]);
      expect(liveInputs.map((input) => input.hasAttribute("checked"))).toEqual([false, false]);
      const html = await buildPrintHtml("标题", md, null, editorDom);
      const printed = [
        ...new DOMParser()
          .parseFromString(html, "text/html")
          .querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
      ];
      expect(printed).toHaveLength(2);
      expect(printed.map((input) => input.hasAttribute("checked"))).toEqual([true, false]);
    } finally {
      host.destroy();
    }
  });
});

describe("renderQuoteCard", () => {
  it("长哈希拆行并缩字，超长正文和署名省略且不撞日期", () => {
    const draws: { text: string; x: number; y: number; width: number; size: number }[] = [];
    const ctx = new Proxy(
      {
        font: "",
        createLinearGradient: () => ({ addColorStop: vi.fn() }),
        measureText(text: string) {
          return { width: text.length * Number(this.font.match(/(\d+)px/)![1]) };
        },
        fillText(text: string, x: number, y: number) {
          draws.push({
            text,
            x,
            y,
            ...this.measureText(text),
            size: Number(this.font.match(/(\d+)px/)![1]),
          });
        },
      },
      { get: (obj, key) => Reflect.get(obj, key) ?? (() => {}) },
    );
    const canvas = { getContext: () => ctx } as unknown as HTMLCanvasElement;
    expect(renderQuoteCard(canvas, "a".repeat(180), "作者", "porcelain").truncated).toBe(false);
    const body = draws.filter((d) => d.text.startsWith("a"));
    expect(body.map((d) => d.text).join("")).toBe("a".repeat(180));
    expect(body.every((d) => d.width <= 612 && d.size < 48 && d.y < 960)).toBe(true);
    draws.length = 0;
    expect(renderQuoteCard(canvas, "a".repeat(1000), "名".repeat(100), "porcelain").truncated).toBe(
      true,
    );
    expect(draws.filter((d) => d.text.endsWith("…"))).toHaveLength(2);
    const author = draws.find((d) => d.text.startsWith("名"))!;
    expect(author.x + author.width).toBeLessThan(
      draws.find((d) => d.y === author.y && d !== author)!.x,
    );
  });
  it("无 2d 上下文时直接返回", () => {
    const canvas = document.createElement("canvas");
    vi.spyOn(canvas, "getContext").mockReturnValue(null);
    expect(() => renderQuoteCard(canvas, "金句", "作者", "porcelain")).not.toThrow();
  });
});

describe("exportDocxBytes", () => {
  async function wordParagraphs(input: JSONContent | string) {
    const files = unzipSync(await exportDocxBytes(input));
    const xml = strFromU8(files["word/document.xml"]);
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    return [...doc.getElementsByTagName("w:p")].map((p) => {
      const bold = p.getElementsByTagName("w:b")[0];
      return { text: p.textContent, bold: !!bold && bold.getAttribute("w:val") !== "false" };
    });
  }

  it("发布台传入实时 Markdown 时，折叠块标题加粗、正文独立成段，前后文字顺序不变", async () => {
    const md =
      "前文FIRST\n\n<details open><summary>QASUMMARY</summary><p>QADETAIL</p></details>\n\n后文LAST";
    expect(await wordParagraphs(md)).toEqual([
      { text: "前文FIRST", bold: false },
      { text: "QASUMMARY", bold: true },
      { text: "QADETAIL", bold: false },
      { text: "后文LAST", bold: false },
    ]);
  });

  it("两种原始 HTML 属性都保留可读文字和换行，过滤危险子树", async () => {
    const paragraphs = await wordParagraphs({
      type: "doc",
      content: [
        {
          type: "rawHtmlBlock",
          attrs: {
            rawHtml:
              "<details><summary>未展开</summary>甲 <b>乙</b><p>丙<br>丁</p>戊\n\n己</details>",
          },
        },
        {
          type: "rawHtmlBlock",
          attrs: {
            raw: "<div>开头<script>忽略</script><style>忽略</style><iframe>忽略</iframe><p>A &amp; B</p>结尾</div>",
          },
        },
      ],
    });
    expect(paragraphs.map((p) => p.text)).toEqual([
      "未展开",
      "甲 乙",
      "丙",
      "丁",
      "戊",
      "己",
      "开头",
      "A & B",
      "结尾",
    ]);
  });

  it("实时 Markdown 保留多段列表、子列表、图片与缺图提示", async () => {
    readImageBase64.mockResolvedValue({
      mime: "image/png",
      base64:
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    });
    const md = "- 最新正文\n\n  第二段\n\n  - 子列表\n\n![图](./local.png) ![缺图](missing.png)";
    const files = unzipSync(await exportDocxBytes(md, "/docs/a.md"));
    const xml = strFromU8(files["word/document.xml"]);
    for (const text of [
      "最新正文",
      "第二段",
      "子列表",
      'w:left="720"',
      "[图片未找到: 缺图]",
      "<w:drawing>",
    ])
      expect(xml).toContain(text);
    expect(Object.keys(files).some((name) => name.endsWith(".png"))).toBe(true);
  });
  it("内嵌 WebP 直接解码，转为 PNG 写入 Word，不依赖 fetch", async () => {
    const webp = "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
    const png = Uint8Array.from(
      atob(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      ),
      (c) => c.charCodeAt(0),
    );
    const fetch = vi.fn().mockRejectedValue(new Error("CSP"));
    const drawImage = vi.fn();
    const createObjectURL = vi.fn(() => "blob:test");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal(
      "URL",
      class extends URL {
        static createObjectURL = createObjectURL;
        static revokeObjectURL = revokeObjectURL;
      },
    );
    vi.stubGlobal(
      "Image",
      class {
        naturalWidth = 1;
        naturalHeight = 1;
        async decode() {}
      },
    );
    const context = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    const toBlob = vi
      .spyOn(HTMLCanvasElement.prototype, "toBlob")
      .mockImplementation((cb) => cb({ arrayBuffer: async () => png.buffer } as Blob));
    try {
      const files = unzipSync(await exportDocxBytes(`![图](data:image/webp;base64,${webp})`));
      expect(fetch).not.toHaveBeenCalled();
      expect(createObjectURL).toHaveBeenCalledWith(
        expect.objectContaining({ type: "image/webp", size: atob(webp).length }),
      );
      expect(drawImage).toHaveBeenCalledOnce();
      expect(toBlob).toHaveBeenCalledWith(expect.any(Function), "image/png");
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:test");
      expect(strFromU8(files["word/document.xml"])).toContain("<w:drawing>");
      expect(Object.entries(files).find(([name]) => name.endsWith(".png"))?.[1]).toEqual(png);
    } finally {
      toBlob.mockRestore();
      context.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("从 ProseMirror JSON 生成 DOCX 二进制", async () => {
    const doc: JSONContent = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "文档标题" }] },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "正文" },
            { type: "text", text: "需要换行", marks: [{ type: "hardBreak" }] },
          ],
        },
      ],
    };

    const bytes = await exportDocxBytes(doc);
    expect(bytes.byteLength).toBeGreaterThan(0);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
  });
});

describe("KaTeX 打印字体路径解析与缓存保护", () => {
  it("按样式表 href 解析相对 woff2 路径并内联，拉取失败时不残留相对路径且不污染缓存", async () => {
    resetInlineKatexCssCacheForTest();
    const fakeSheet = {
      href: "http://localhost:4173/assets/katex-test.css",
      cssRules: [
        {
          cssText:
            '@font-face { font-family: "KaTeX_Main"; src: url("./KaTeX_Main-Regular.woff2") format("woff2"); }',
        },
        {
          cssText: ".katex { font-family: KaTeX_Main; }",
        },
      ],
    };
    const origDesc = Object.getOwnPropertyDescriptor(document, "styleSheets");
    Object.defineProperty(document, "styleSheets", {
      configurable: true,
      get: () => [fakeSheet],
    });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("nope", { status: 404 }))
      .mockResolvedValueOnce(
        new Response(new Uint8Array([119, 79, 70, 50]), {
          status: 200,
          headers: { "content-type": "font/woff2" },
        }),
      );
    try {
      // 首次拉取失败：保留绝对 URL（不残留 ./ 相对路径），且不写入缓存
      const failedHtml = await buildPrintHtml("t", "公式 $E=mc^2$", null);
      expect(fetchSpy).toHaveBeenNthCalledWith(
        1,
        "http://localhost:4173/assets/KaTeX_Main-Regular.woff2",
      );
      expect(failedHtml).toContain("http://localhost:4173/assets/KaTeX_Main-Regular.woff2");
      expect(failedHtml).not.toContain('url("./KaTeX_Main-Regular.woff2")');

      // 再次调用：因上次未污染缓存，会重新拉取并内联为 data URI
      const okHtml = await buildPrintHtml("t", "公式 $E=mc^2$", null);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(okHtml).toContain("data:font/woff2;base64,");
      expect(okHtml).not.toContain("http://localhost:4173/assets/KaTeX_Main-Regular.woff2");
    } finally {
      if (origDesc) Object.defineProperty(document, "styleSheets", origDesc);
      else delete (document as { styleSheets?: StyleSheetList }).styleSheets;
      resetInlineKatexCssCacheForTest();
      fetchSpy.mockRestore();
    }
  });
});

describe("任务清单静态导出与打印", () => {
  it("buildStandaloneHtml 与源码模式 buildPrintHtml 渲染只读复选框并保留勾选状态", async () => {
    const md = "- [ ] 待办事项\n- [x] 已完成事项";
    for (const html of [
      await buildStandaloneHtml("t", md, null),
      await buildPrintHtml("t", md, null),
    ]) {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const items = doc.querySelectorAll('ul[data-type="taskList"] > li[data-type="taskItem"]');
      expect(items).toHaveLength(2);
      const inputs = doc.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
      expect(inputs).toHaveLength(2);
      expect(inputs[0].hasAttribute("checked")).toBe(false);
      expect(inputs[0].disabled).toBe(true);
      expect(inputs[1].hasAttribute("checked")).toBe(true);
      expect(inputs[1].disabled).toBe(true);
      expect(doc.body.textContent).not.toContain("[x]");
      expect(doc.body.textContent).not.toContain("[ ]");
    }
  });

  it("buildStandaloneHtml 与源码模式 buildPrintHtml 对代码块输出 .hljs-* 高亮与样式", async () => {
    const md = "```typescript\nconst answer = 42;\n```";
    for (const html of [
      await buildStandaloneHtml("t", md, null),
      await buildPrintHtml("t", md, null),
    ]) {
      const doc = new DOMParser().parseFromString(html, "text/html");
      expect(doc.querySelector("pre > code .hljs-keyword")?.textContent).toBe("const");
      expect(doc.querySelector("pre > code .hljs-number")?.textContent).toBe("42");
      expect(doc.head.querySelector("style")?.textContent).toContain(".hljs-keyword");
    }
  });
});

describe("MDX 一稿多发、Word、HTML 与打印导出降级", () => {
  const sampleMdx = [
    "---",
    "title: 发布测试文章",
    "date: 2026-12-24",
    "---",
    "",
    'import { Callout } from "./Callout";',
    "export const secret = 123;",
    "",
    "{/* 内部备注 */}",
    "",
    '<Callout type="tip">',
    "",
    "## 组件内标题",
    "",
    "正文含 <Badge>新版</Badge> 与 {secret}。",
    "",
    "</Callout>",
    "",
    "<Note>独立组件正文</Note>",
    "",
  ].join("\n");

  it("buildPlatformHtml 隐藏元信息、导入、注释与组件标签，保留正文", () => {
    for (const platform of ["wechat", "zhihu", "juejin"] as const) {
      const { html } = buildPlatformHtml(sampleMdx, platform, "blue", undefined, true);
      expect(html).not.toContain("发布测试文章");
      expect(html).not.toContain("import { Callout }");
      expect(html).not.toContain("内部备注");
      expect(html).not.toContain("<Callout");
      expect(html).not.toContain("{secret}");
      expect(html).toContain("组件内标题");
      expect(html).toContain("新版");
      expect(html).toContain("独立组件正文");
    }
  });

  it("buildStandaloneHtml 与 buildPrintHtml（源码及 DOM 克隆双路径）干净降级", async () => {
    const standalone = await buildStandaloneHtml("guide.mdx", sampleMdx, "/docs/guide.mdx");
    const printFromMd = await buildPrintHtml("guide.mdx", sampleMdx, "/docs/guide.mdx");

    const host = document.createElement("div");
    const scroll = document.createElement("div");
    const dummy = () => document.createElement("div");
    const blueEd = createBlueEditor({
      element: host,
      scrollContainer: scroll,
      slashMenuEl: dummy(),
      tableBarEl: dummy(),
      bubbleBarEl: dummy(),
      getDocPath: () => "/docs/guide.mdx",
      isMdx: () => true,
      isTypewriter: () => false,
      isFocusMode: () => false,
      onChange: () => {},
      onSelectionChange: () => {},
      onOpenCard: () => {},
      onOpenLink: () => {},
      onToast: () => {},
    });
    let printFromDom = "";
    try {
      blueEd.setMarkdown(sampleMdx);
      printFromDom = await buildPrintHtml(
        "guide.mdx",
        sampleMdx,
        "/docs/guide.mdx",
        blueEd.editor.view.dom,
      );
    } finally {
      blueEd.destroy();
    }

    for (const html of [standalone, printFromMd, printFromDom]) {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const text = doc.body.textContent ?? "";
      expect(text).not.toContain("发布测试文章");
      expect(text).not.toContain("import { Callout }");
      expect(text).not.toContain("内部备注");
      expect(text).not.toContain("{secret}");
      expect(text).toContain("组件内标题");
      expect(text).toContain("新版");
      expect(text).toContain("独立组件正文");
    }
  });

  it("exportDocxBytes 生成合法 docx 并排除 Frontmatter 与 ESM", async () => {
    const bytes = await exportDocxBytes(sampleMdx, "/docs/guide.mdx");
    expect(bytes.byteLength).toBeGreaterThan(0);
    const xml = strFromU8(unzipSync(bytes)["word/document.xml"]);
    expect(xml).not.toContain("发布测试文章");
    expect(xml).not.toContain("import { Callout }");
    expect(xml).not.toContain("内部备注");
    expect(xml).toContain("组件内标题");
    expect(xml).toContain("新版");
    expect(xml).toContain("独立组件正文");
  });

  it("sourcePlainText 在 mdx 模式下排除 Frontmatter 与 ESM", () => {
    const plain = sourcePlainText(sampleMdx, true);
    expect(plain).not.toContain("发布测试文章");
    expect(plain).not.toContain("import { Callout }");
    expect(plain).toContain("组件内标题");
    expect(plain).toContain("独立组件正文");
  });

  it("L2 内置组件在一稿多发、HTML、打印与 Word 中保留视觉样式与完整内容", async () => {
    const l2Mdx = [
      "---",
      "title: 隐藏元信息",
      "---",
      "",
      'export const mode = "MDX L2";',
      "",
      '当前模式：{mode}，<Badge type="success">新</Badge> 快捷键 <Kbd>Ctrl+K</Kbd>',
      "",
      '<Callout type="tip" title="提示">',
      "",
      "提示框正文",
      "",
      "</Callout>",
      "",
      "<Tabs>",
      '  <Tab title="甲">面板甲内容</Tab>',
      '  <Tab title="乙">面板乙内容</Tab>',
      "</Tabs>",
      "",
      '<Card title="文档卡片" description="卡片简介" href="https://example.com/doc" />',
      "",
      '<Details title="详情">隐藏说明</Details>',
    ].join("\n");

    // 1. 公众号 / 知乎 / 掘金内联样式（不含 var / color-mix，微信外链转脚注）
    for (const platform of ["wechat", "zhihu", "juejin"] as const) {
      const { html, refCount } = buildPlatformHtml(l2Mdx, platform, "blue", undefined, true);
      expect(html).not.toContain("隐藏元信息");
      expect(html).not.toContain("export const");
      expect(html).not.toContain("<Tabs");
      expect(html).not.toContain("<Card");
      expect(html).not.toContain("<Details");
      expect(html).not.toContain("var(");
      expect(html).not.toContain("color-mix(");
      expect(html).toContain("MDX L2");
      expect(html).toContain("提示框正文");
      expect(html).toContain("面板甲内容");
      expect(html).toContain("面板乙内容");
      expect(html).toContain("文档卡片");
      expect(html).toContain("卡片简介");
      expect(html).toContain("隐藏说明");
      expect(html).toContain("border-radius: 999px"); // Badge 内联样式
      expect(html).toContain("border-width: 1px 1px 2px"); // Kbd 内联样式
      if (platform === "wechat") {
        expect(refCount).toBe(1);
        expect(html).toContain("https://example.com/doc");
      }
    }

    // 2. 单文件 HTML 与打印 HTML（含全部页签与组件 CSS）
    const standalone = await buildStandaloneHtml("l2.mdx", l2Mdx, "/docs/l2.mdx");
    const printHtml = await buildPrintHtml("l2.mdx", l2Mdx, "/docs/l2.mdx");
    for (const page of [standalone, printHtml]) {
      const doc = new DOMParser().parseFromString(page, "text/html");
      expect(doc.head.querySelector("style")?.textContent).toContain(".mdx-ui-tabs-static");
      expect(doc.querySelectorAll(".mdx-ui-tab-section")).toHaveLength(2);
      expect(doc.querySelector(".mdx-ui-badge")?.textContent).toBe("新");
      expect(doc.querySelector(".mdx-ui-kbd")?.textContent).toBe("Ctrl+K");
      expect(doc.querySelector(".mdx-ui-details-static")?.textContent).toContain("隐藏说明");
      expect(doc.body.textContent).toContain("MDX L2");
      expect(doc.body.textContent).not.toContain("隐藏元信息");
    }

    // 3. Word (.docx) 保留静态表达式、Tabs 全部页签、Card、Badge、Kbd、Details
    const xml = strFromU8(
      unzipSync(await exportDocxBytes(l2Mdx, "/docs/l2.mdx"))["word/document.xml"],
    );
    expect(xml).not.toContain("隐藏元信息");
    expect(xml).toContain("MDX L2");
    expect(xml).toContain("面板甲内容");
    expect(xml).toContain("面板乙内容");
    expect(xml).toContain("文档卡片");
    expect(xml).toContain("卡片简介");
    expect(xml).toContain("隐藏说明");
    expect(xml).toContain("Ctrl+K");
  });

  it("QRCode 组件在公众号发布中保留 PNG data URI 且不计为本地图片，单文件 HTML 与 Word 正常内嵌", async () => {
    const qrMdx = [
      '<QRCode value="https://github.com/canvascat/better-editor" title="扫码查看源码" description="微信内长按识别" />',
      "",
      '<QRCode value="https://example.com" />',
    ].join("\n");

    const { html, localImgCount, refCount, plain } = buildPlatformHtml(
      qrMdx,
      "wechat",
      "blue",
      undefined,
      true,
    );
    expect(localImgCount).toBe(0);
    expect(refCount).toBe(0);
    expect(html).not.toContain("[本地图片");
    expect(html).toContain("data:image/png;base64,");
    expect(html).toContain("扫码查看源码");
    expect(html).toContain("微信内长按识别");
    expect(plain).toContain("扫码查看源码");

    const standalone = await buildStandaloneHtml("qr.mdx", qrMdx, "/docs/qr.mdx");
    const doc = new DOMParser().parseFromString(standalone, "text/html");
    expect(doc.querySelectorAll("img.mdx-ui-qrcode-img")).toHaveLength(2);
    expect(doc.head.querySelector("style")?.textContent).toContain(".mdx-ui-qrcode");

    const docxEntries = unzipSync(await exportDocxBytes(qrMdx, "/docs/qr.mdx"));
    const mediaKeys = Object.keys(docxEntries).filter((k) => k.startsWith("word/media/"));
    expect(mediaKeys.length).toBeGreaterThanOrEqual(2);
    const xml = strFromU8(docxEntries["word/document.xml"]);
    expect(xml).toContain("扫码查看源码");
    expect(xml).toContain("微信内长按识别");
  });

  it("Steps 组件在一稿多发中渲染圆形步骤序号与竖向连线，在 Word 中保留步骤标题与编号", async () => {
    const stepsMdx = [
      '<Steps title="三步上手">',
      "",
      "1. 第一步操作",
      "2. 第二步操作",
      "3. 第三步完成",
      "",
      "</Steps>",
    ].join("\n");

    for (const platform of ["wechat", "zhihu", "juejin"] as const) {
      const { html, plain } = buildPlatformHtml(stepsMdx, platform, "blue", undefined, true);
      expect(html).not.toContain("var(");
      expect(html).not.toContain("color-mix(");
      expect(html).not.toContain("<ol");

      const doc = new DOMParser().parseFromString(html, "text/html");
      const badges = [...doc.querySelectorAll("span")].filter(
        (el) => el.style.width === "22px" && el.style.height === "22px",
      );
      expect(badges.map((el) => el.textContent)).toEqual(["1", "2", "3"]);

      const lines = [...doc.querySelectorAll("span")].filter((el) => el.style.width === "1px");
      expect(lines).toHaveLength(2);

      expect(plain).toContain("三步上手");
      expect(plain).toContain("第一步操作");
      expect(plain).toContain("第二步操作");
      expect(plain).toContain("第三步完成");
    }

    const xml = strFromU8(
      unzipSync(await exportDocxBytes(stepsMdx, "/docs/steps.mdx"))["word/document.xml"],
    );
    expect(xml).toContain("三步上手");
    expect(xml).toContain("Step 1");
    expect(xml).toContain("Step 2");
    expect(xml).toContain("Step 3");
    expect(xml).toContain("第一步操作");
    expect(xml).toContain("第三步完成");
  });

  it("Callout 嵌套加粗正文、反引号同名标签、Tabs、Card 与 Steps 时发布与导出保持完整结构", async () => {
    const nestedMdx = [
      '<Callout type="tip" title="组件内照常所见即所得">',
      "",
      "可以直接修改这段**加粗文字**，外层的 `<Callout>` 标签一字不改。",
      "",
      "<Tabs>",
      '  <Tab title="本地写作">面板甲</Tab>',
      '  <Tab title="分屏预览">面板乙</Tab>',
      "</Tabs>",
      "",
      '<Card title="内置组件卡片" description="卡片说明" />',
      "",
      "</Callout>",
      "",
      '<Steps title="三步上手">',
      "",
      "1. 第一步",
      "2. 第二步",
      "",
      "</Steps>",
    ].join("\n");

    for (const platform of ["wechat", "zhihu", "juejin"] as const) {
      const { html } = buildPlatformHtml(nestedMdx, platform, "blue", undefined, true);
      expect(html).not.toContain("**加粗文字**");
      expect(html).toContain("<strong");
      expect(html).toContain("加粗文字");
      expect(html).toContain("&lt;Callout&gt;");
      expect(html).toContain("组件内照常所见即所得");
      expect(html).toContain("面板甲");
      expect(html).toContain("面板乙");
      expect(html).toContain("内置组件卡片");
      expect(html).toContain("三步上手");
    }

    const standalone = await buildStandaloneHtml("nested.mdx", nestedMdx, "/docs/nested.mdx");
    const doc = new DOMParser().parseFromString(standalone, "text/html");
    expect(doc.querySelector(".mdx-ui-callout")).not.toBeNull();
    expect(doc.querySelector(".mdx-ui-callout .mdx-ui-tabs-static")).not.toBeNull();
    expect(doc.querySelector(".mdx-ui-callout .mdx-ui-card")).not.toBeNull();
    expect(doc.querySelector(".mdx-ui-callout strong")?.textContent).toBe("加粗文字");
    expect(doc.querySelector(".mdx-ui-callout code")?.textContent).toBe("<Callout>");
    expect(doc.querySelector(".mdx-ui-steps-head")?.textContent).toBe("三步上手");

    const xml = strFromU8(
      unzipSync(await exportDocxBytes(nestedMdx, "/docs/nested.mdx"))["word/document.xml"],
    );
    expect(xml).not.toContain("**加粗文字**");
    expect(xml).toContain("加粗文字");
    expect(xml).toContain("面板甲");
    expect(xml).toContain("内置组件卡片");
    expect(xml).toContain("三步上手");
  });

  it("一稿多发嵌套任务清单保持节点顺序，且已完成父任务不划掉未完成子任务与代码块", () => {
    const nested = [
      "- [x] 父任务",
      "  - [ ] 子任务",
      "",
      "  > 引用说明",
      "",
      "  ```js",
      "  const ok = 1;",
      "  ```",
      "",
      "- [x] 另一项",
    ].join("\n");
    const { html } = buildPlatformHtml(nested, "wechat", "blue");
    const doc = new DOMParser().parseFromString(html, "text/html");
    const topItems = [...doc.querySelectorAll("ul > li")];
    const parentLi = topItems.find((li) => li.textContent?.includes("父任务"))!;
    expect(parentLi).toBeDefined();
    const struck = [...parentLi.querySelectorAll('[style*="line-through"]')];
    expect(struck.some((el) => el.textContent?.includes("父任务"))).toBe(true);
    expect(struck.some((el) => el.textContent?.includes("子任务"))).toBe(false);
    expect(struck.some((el) => el.textContent?.includes("引用说明"))).toBe(false);
    expect(struck.some((el) => el.textContent?.includes("const"))).toBe(false);
    const compactText = (parentLi.textContent || "").replace(/\s+/g, "");
    expect(compactText.indexOf("父任务")).toBeLessThan(compactText.indexOf("子任务"));
  });
});

it("Word 把美元符号公式写成原生公式，价格、转义美元符号和代码保留原文", async () => {
  const markdown = [
    "花费 $5 和 $10，区间 $10-$20，行内 $x^2$。还有 $2^3$4。",
    "$$a+b$$",
    "$$\n\\frac{1}{2}\n$$",
    "行内代码 `$y^3$` 与转义 \\$z\\$",
    "```text\n$$c+d$$\n$u$\n```",
  ].join("\n\n");
  const xml = strFromU8(unzipSync(await exportDocxBytes(markdown))["word/document.xml"]!);
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const formulas = [...doc.getElementsByTagName("m:oMath")];
  expect(formulas.map((eq) => eq.textContent)).toEqual(["x2", "a+b", "12"]);
  expect(formulas[0]!.getElementsByTagName("m:sSup")).toHaveLength(1);
  expect(formulas[2]!.getElementsByTagName("m:f")).toHaveLength(1);
  const text = [...doc.getElementsByTagName("w:t")].map((run) => run.textContent).join("");
  for (const value of ["花费 $5 和 $10", "$10-$20", "$2^3$4", "$y^3$", "$z$", "$$c+d$$", "$u$"])
    expect(text).toContain(value);
  expect(text).not.toContain("x^2");
});

it("Word 仅把价格后面的公式写进 OMML，正文保留完整价格", async () => {
  const cases = [
    ["$10-$20（含税），另有$x^2$", "$10-$20（含税），另有", "x2", true],
    ["$10-$20 (incl. tax)，另有$x^2$", "$10-$20 (incl. tax)，另有", "x2", true],
    ["$10-$20，另有$x^2$", "$10-$20，另有", "x2", true],
    ["共有$5!$种排列", "共有种排列", "5!", false],
    ["花费 $5 和 $10 计算 $a+b$", "花费 $5 和 $10 计算 ", "a+b", false],
    ["$2 xy$", "", "2xy", false],
    ["$2 x + 1$", "", "2x+1", false],
    ["$3.14 r^2$", "", "3.14r2", true],
    ["$2 \\times 3$", "", "2×3", false],
    ["$1+1=2$", "", "1+1=2", false],
    ["$$a+b$$", "", "a+b", false],
    ["\\(x^2\\)", "", "x2", true],
  ] as const;
  const source = cases.map(([markdown]) => markdown).join("\n\n");
  const xml = strFromU8(unzipSync(await exportDocxBytes(source))["word/document.xml"]!);
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const paragraphs = [...doc.getElementsByTagName("w:p")];
  expect(paragraphs).toHaveLength(cases.length);
  cases.forEach(([markdown, text, formula, hasExponent], i) => {
    const paragraph = paragraphs[i]!;
    expect(
      [...paragraph.getElementsByTagName("w:t")].map((t) => t.textContent).join(""),
      markdown,
    ).toBe(text);
    const equations = [...paragraph.getElementsByTagName("m:oMath")];
    expect(
      equations.map((m) => m.textContent),
      markdown,
    ).toEqual([formula]);
    expect(equations[0]!.getElementsByTagName("m:sSup"), markdown).toHaveLength(
      hasExponent ? 1 : 0,
    );
  });
});
it.each([
  '![徽章](https://img.example/a.png "图注")',
  '前**文**![徽章](https://img.example/a.png "图注")后文',
])("公众号把外链改成脚注时完整保留图文顺序和图片属性 %s", (content) => {
  const result = buildPlatformHtml(`[${content}](https://example.com/page)`, "wechat", "blue");
  const body = new DOMParser().parseFromString(result.html, "text/html").body;
  expect(result.refCount).toBe(1);
  expect(body.querySelector("a")).toBeNull();
  const img = body.querySelector("img")!;
  expect(img.getAttribute("src")).toBe("https://img.example/a.png");
  expect(img.alt).toBe("徽章");
  expect(img.title).toBe("图注");
  expect(img.style.maxWidth).toBe("100%");
  expect(img.style.height).toBe("auto");
  img.replaceWith("【图】");
  expect(body.querySelector("p")?.textContent).toBe(
    content.startsWith("!") ? "【图】[1]" : "前文【图】后文[1]",
  );
  expect(body.querySelector("h3 + p")?.textContent).toBe("[1] https://example.com/page");
});
