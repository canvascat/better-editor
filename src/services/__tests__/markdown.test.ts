import { describe, expect, it, vi } from "vite-plus/test";
import type { JSONContent } from "@tiptap/core";
import { createBlueEditor } from "../../editor/createEditor";
import {
  decodeRawHtmlB64,
  editorJsonToMarkdown,
  encodeRawHtml,
  isAllowedImage,
  markdownToCleanHtml,
  markdownToEditorHtml,
  renderRawHtmlPreview,
  renderSplitPreview,
} from "../markdown";
import { hasActiveImageValidationScope } from "../htmlSanitizer";
import { highlightCodeBlocks } from "../codeHighlighter";
import { buildPlatformHtml } from "../publish";

function parseFragment(html: string): DocumentFragment {
  const template = document.createElement("template");
  template.innerHTML = html;
  return template.content;
}

describe("base64 原始 HTML 编解码", () => {
  it("保留中文、换行和引号尖括号", () => {
    const raw = '<details open><summary>标题\n"引号"</summary>\n内容 & <em>斜体</em></details>';
    expect(decodeRawHtmlB64(encodeRawHtml(raw))).toBe(raw);
  });

  it("非法 base64 返回空串", () => {
    expect(decodeRawHtmlB64("不是base64!")).toBe("");
  });
});

describe("markdownToEditorHtml", () => {
  it("转换常见语法为 TipTap 语义节点", () => {
    const markdown = [
      "# 标题",
      "",
      "**粗体** *斜体* ~~删除线~~",
      "",
      "> 普通引用",
      "",
      "> [!NOTE]",
      "> 提示内容",
      "",
      "- 项目一",
      "  - 嵌套项",
      "",
      "1. 第一",
      "2. 第二",
      "",
      "- [ ] 待办",
      "- [x] 完成",
      "",
      "| A | B |",
      "| --- | --- |",
      "| 1 | 2 |",
      "",
      "```ts",
      "const count = 1;",
      "```",
      "",
      "行内 $x^2$ 与块级公式：",
      "",
      "$$",
      "a+b",
      "$$",
      "",
      "![图片](https://example.com/a.png)",
      "",
      "[链接](https://example.com)",
    ].join("\n");

    const root = parseFragment(markdownToEditorHtml(markdown));

    expect(root.querySelector("h1")?.textContent).toBe("标题");
    expect(root.querySelector("strong")?.textContent).toBe("粗体");
    expect(root.querySelector("em")?.textContent).toBe("斜体");
    expect(root.querySelector("s")?.textContent).toBe("删除线");
    expect(root.querySelector("blockquote")?.textContent).toContain("普通引用");

    const callout = root.querySelector('div[data-type="callout"]');
    expect(callout?.getAttribute("data-kind")).toBe("note");
    expect(callout?.textContent).toContain("提示内容");

    expect(root.querySelector("ul li ul li")?.textContent).toBe("嵌套项");
    expect(root.querySelectorAll("ol > li")).toHaveLength(2);

    const taskList = root.querySelector('ul[data-type="taskList"]');
    expect(taskList).not.toBeNull();
    expect(taskList?.querySelectorAll('li[data-type="taskItem"]')).toHaveLength(2);
    expect(taskList?.querySelector('li[data-checked="true"]')?.textContent).toBe("完成");
    expect(taskList?.querySelector('li[data-checked="false"]')?.textContent).toBe("待办");

    expect(root.querySelectorAll("table th")).toHaveLength(2);
    expect(root.querySelector("table td")?.textContent).toBe("1");
    expect(root.querySelector("pre code")?.textContent).toContain("const count = 1;");

    expect(root.querySelector('span[data-type="math-inline"]')?.getAttribute("data-latex")).toBe(
      "x^2",
    );
    expect(root.querySelector('div[data-type="math-block"]')?.getAttribute("data-latex")).toBe(
      "a+b",
    );
    expect(root.querySelector("img")?.getAttribute("src")).toBe("https://example.com/a.png");
    expect(root.querySelector("a")?.getAttribute("href")).toBe("https://example.com");
  });

  it("代码块和行内代码里的美元符号不会识别成公式", () => {
    const markdown = ["```js", 'const price = $5; // <tag> & "quote"', "```", "", "`a $b$ c`"].join(
      "\n",
    );

    const root = parseFragment(markdownToEditorHtml(markdown));
    expect(root.querySelector("pre code")?.textContent).toContain(
      'const price = $5; // <tag> & "quote"',
    );
    expect(root.textContent).toContain("a $b$ c");
    expect(root.querySelector('[data-type="math-inline"]')).toBeNull();
    expect(root.querySelector('[data-type="math-block"]')).toBeNull();
  });

  it.each([
    ["价格 $5，执行 `$HOME`", "code", "$HOME"],
    ["价格 $5，执行 ``a`$HOME``", "code", "a`$HOME"],
    ["价格 $5 和 [链接](docs/$x$.md)", "a", "链接"],
    ['价格 $5 和 [链接](a.md "$标题$")', "a", "链接"],
    ["价格 $5 和 <https://example.org/$x$.md>", "a", "https://example.org/$x$.md"],
    ["价格 $5 和 ![图片](images/$x$.png)", "img", ""],
    ["价格 $5，执行 `echo`，再看 $a+b$", "code", "echo"],
  ])("价格不能越过代码、链接或图片与其他美元符号配对 %s", (source, tag, text) => {
    const root = parseFragment(markdownToEditorHtml(source));
    expect(root.textContent).toContain("价格 $5");
    expect(root.querySelector(tag)?.textContent).toBe(text);
    if (tag === "img")
      expect(root.querySelector("img")?.getAttribute("src")).toBe("images/$x$.png");
    expect(
      [...root.querySelectorAll("[data-latex]")].map((el) => el.getAttribute("data-latex")),
    ).toEqual(source.includes("$a+b$") ? ["a+b"] : []);
  });

  it("链接内的价格不与地址配对，普通方括号不影响公式", () => {
    const root = parseFragment(markdownToEditorHtml("[$5](docs/$x$.md) 和 $a[0]+b$"));
    expect(root.querySelector("a")?.textContent).toBe("$5");
    expect(root.querySelector("a")?.getAttribute("href")).toBe("docs/$x$.md");
    expect(root.querySelector("[data-latex]")?.getAttribute("data-latex")).toBe("a[0]+b");
  });

  it("HTML 块里的多行美元符号、图片地址和说明都按原文保留", () => {
    const raw = "<div>\n$$\n价格 $x$\n$$\n</div>";
    const markdown = `${raw}\n\n![价格 $a_b$](img/$x$.png)\n\n[链接](docs/$x$.md)\n\n$z_1 < z_2$`;
    const root = parseFragment(markdownToEditorHtml(markdown));
    expect(
      decodeRawHtmlB64(
        root.querySelector("[data-raw-b64]")!.getAttribute("data-raw-b64")!,
      ).trimEnd(),
    ).toBe(raw);
    expect(root.querySelector("img")?.alt).toBe("价格 $a_b$");
    expect(root.querySelector("img")?.getAttribute("src")).toBe("img/$x$.png");
    expect(root.querySelector("a")?.getAttribute("href")).toBe("docs/$x$.md");
    expect(
      [...root.querySelectorAll("[data-latex]")].map((el) => el.getAttribute("data-latex")),
    ).toEqual(["z_1 < z_2"]);
  });

  it("行内原始 HTML 被转义，空串保持为空", () => {
    expect(markdownToEditorHtml("")).toBe("");

    const root = parseFragment(markdownToEditorHtml('文本 <span onclick="alert(1)">原始</span>'));
    expect(root.querySelector("span")).toBeNull();
    expect(root.textContent).toContain('<span onclick="alert(1)">原始</span>');
  });
});

describe("editorJsonToMarkdown", () => {
  const doc: JSONContent = {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "小节" }] },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "中文 " },
          { type: "text", text: "加粗", marks: [{ type: "bold" }] },
          { type: "text", text: " 与 " },
          {
            type: "text",
            text: "文档",
            marks: [{ type: "link", attrs: { href: "https://example.com/guide" } }],
          },
        ],
      },
      {
        type: "taskList",
        content: [
          {
            type: "taskItem",
            attrs: { checked: true },
            content: [{ type: "paragraph", content: [{ type: "text", text: "已完成" }] }],
          },
        ],
      },
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              {
                type: "tableHeader",
                content: [{ type: "paragraph", content: [{ type: "text", text: "名称" }] }],
              },
              {
                type: "tableHeader",
                content: [{ type: "paragraph", content: [{ type: "text", text: "值" }] }],
              },
            ],
          },
          {
            type: "tableRow",
            content: [
              {
                type: "tableCell",
                content: [{ type: "paragraph", content: [{ type: "text", text: "A" }] }],
              },
              {
                type: "tableCell",
                content: [{ type: "paragraph", content: [{ type: "text", text: "1" }] }],
              },
            ],
          },
        ],
      },
      { type: "mathBlock", attrs: { latex: "x=1" } },
    ],
  };

  it("序列化 ProseMirror JSON 为 Markdown 并可再次解析", () => {
    const markdown = editorJsonToMarkdown(doc);

    expect(markdown).toBe(
      [
        "## 小节",
        "",
        "中文 **加粗** 与 [文档](https://example.com/guide)",
        "",
        "- [x] 已完成",
        "",
        "| 名称 | 值 |",
        "| --- | --- |",
        "| A | 1 |",
        "",
        "$$",
        "x=1",
        "$$",
        "",
      ].join("\n"),
    );

    const root = parseFragment(markdownToCleanHtml(markdown));
    expect(root.querySelector("h2")?.textContent).toBe("小节");
    expect(root.querySelector("strong")?.textContent).toBe("加粗");
    expect(root.querySelector("a")?.getAttribute("href")).toBe("https://example.com/guide");
    expect(root.querySelector("table")?.textContent).toContain("名称");
  });

  it("换行后的行首和相邻的格式符号单独判断，普通变量和乘法保持原样", () => {
    const saved = editorJsonToMarkdown({
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "*" },
            { type: "text", text: "粗体", marks: [{ type: "bold" }] },
            { type: "text", text: "，foo_bar_baz 和 2 * 3" },
            { type: "hardBreak" },
            { type: "text", text: "# 正文，_foo_bar_，C:\\work\\doc" },
          ],
        },
      ],
    });
    expect(saved).toBe(
      "\\***粗体**，foo_bar_baz 和 2 * 3  \n\\# 正文，\\_foo_bar\\_，C:\\work\\doc\n",
    );
    const root = parseFragment(markdownToEditorHtml(saved));
    expect(root.querySelector("strong")?.textContent).toBe("粗体");
    expect(root.querySelector("h1,em")).toBeNull();
  });

  it("旧节点的数字和布尔属性仍能按原值写出", () => {
    const saved = editorJsonToMarkdown({
      content: [
        { type: "image", attrs: { alt: 0, src: false, title: true } },
        { type: "image", attrs: { alt: false, src: 123, title: 0 } },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "链接",
              marks: [{ type: "link", attrs: { href: 0, title: false } }],
            },
          ],
        },
      ],
    });
    expect(saved).toBe('![0](false "true")\n\n![false](123 "0")\n\n[链接](0 "false")\n');
  });

  it("带空格和括号的原始链接及图片地址都能重新解析", () => {
    const saved = editorJsonToMarkdown({
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "文档",
              marks: [{ type: "link", attrs: { href: "docs/a b(.md" } }],
            },
          ],
        },
        { type: "image", attrs: { alt: "图", src: "img/a b).png" } },
      ],
    });
    expect(saved).toBe("[文档](<docs/a b(.md>)\n\n![图](<img/a b).png>)\n");
    const root = parseFragment(markdownToEditorHtml(saved));
    expect(root.querySelector("a")!.getAttribute("href")).toBe("docs/a b(.md");
    expect(root.querySelector("img")!.getAttribute("src")).toBe("img/a b).png");
  });

  it("任务前缀后保留数字和井号", () => {
    const saved = editorJsonToMarkdown({
      content: [
        {
          type: "taskList",
          content: ["1. 测试", "# 文档"].map((text) => ({
            type: "taskItem",
            content: [{ type: "paragraph", content: [{ type: "text", text }] }],
          })),
        },
      ],
    });
    expect(saved).toBe("- [ ] 1. 测试\n- [ ] # 文档\n");
    const root = parseFragment(markdownToEditorHtml(saved));
    expect([...root.querySelectorAll("li")].map((item) => item.textContent)).toEqual([
      "1. 测试",
      "# 文档",
    ]);
  });

  it("空文档返回空串，图片宽度属性不影响 Markdown 输出", () => {
    expect(editorJsonToMarkdown({ type: "doc", content: [] })).toBe("");
    expect(
      editorJsonToMarkdown({
        type: "doc",
        content: [
          {
            type: "image",
            attrs: { src: "https://example.com/p.png", alt: "图", width: 320 },
          },
        ],
      }),
    ).toBe("![图](https://example.com/p.png)\n");
  });
});

describe("markdownToCleanHtml 与原始 HTML 预览", () => {
  it("仅按需渲染行内与块级公式，保留代码里的美元符号", () => {
    const md = "行内 $x$ 和 `$y$`\n\n$$a^2$$\n\n$$\nb^2\n$$\n\n```\n$z$\n```";
    expect(markdownToCleanHtml(md)).not.toContain("katex");
    const root = parseFragment(markdownToCleanHtml(md, { renderMath: true }));
    expect(root.querySelectorAll(".katex")).toHaveLength(3);
    expect(root.querySelectorAll(".katex-display")).toHaveLength(2);
    expect(root.querySelector("code")?.textContent).toBe("$y$");
    expect(root.querySelector("pre")?.textContent).toContain("$z$");
  });
  it("details 内的 Markdown 正文会渲染且整体经过消毒", () => {
    const root = parseFragment(
      markdownToCleanHtml("<details open><summary>标题</summary>\n\n**加粗正文**\n</details>"),
    );
    const details = root.querySelector("details");
    expect(details?.hasAttribute("open")).toBe(true);
    expect(details?.querySelector("summary")?.textContent).toBe("标题");
    expect(details?.querySelector("strong")?.textContent).toBe("加粗正文");
  });

  it("原始 HTML 预览拦截危险属性", () => {
    const html = renderRawHtmlPreview(
      '<details><summary>标题</summary>\n\n![图](x.png "onerror=alert(1)")\n</details>',
    );
    expect(html).toContain("raw-details-body");
    expect(html).toContain("<img");
  });

  it("支持图片地址解析回调，空串保持为空", () => {
    expect(markdownToCleanHtml("")).toBe("");
    const html = markdownToCleanHtml('<img src="images/a.png" alt="图">', {
      resolveImgSrc: (src) => `asset:///docs/${src}`,
    });
    expect(html).toContain('src="asset:///docs/images/a.png"');
  });

  it("连续徽章段落去掉软换行横排，正文段落软换行不受影响", () => {
    const html = markdownToCleanHtml("![a](1.png)\n![b](2.png)\n![c](3.png)\n\n甲\n乙", {
      softLineBreaks: true,
    });
    const root = parseFragment(html);
    const badge = [...root.querySelectorAll("p")].find(
      (p) => p.querySelectorAll("img").length === 3,
    )!;
    expect(badge.querySelectorAll("br")).toHaveLength(0);
    // 相邻徽章之间保留一个空格间距。
    expect(
      [...badge.childNodes].filter((n) => n.nodeType === 3 && n.nodeValue === " "),
    ).toHaveLength(2);
    const body = [...root.querySelectorAll("p")].find((p) => p.textContent === "甲乙")!;
    expect(body.querySelectorAll("br")).toHaveLength(1);
  });

  it("被空行拆开的居中区域收进同一容器，文字与徽章都居中", () => {
    const md = '<div align="center">\n\n# 标题\n\n![a](1.png)\n![b](2.png)\n\n</div>\n\n正文';
    const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
    const wrap = root.querySelector('div[align="center"]') as HTMLElement;
    expect(wrap).toBeTruthy();
    expect(wrap.style.textAlign).toBe("center");
    expect(wrap.querySelector("h1")?.textContent).toBe("标题");
    expect(wrap.querySelectorAll("img")).toHaveLength(2);
    // 未被包裹的正文保持原位。
    expect([...root.children].at(-1)?.textContent).toBe("正文");
  });

  it("文档中的多个居中区域各自收拢", () => {
    const md = [
      '<div align="center">\n\n![a](1.png)\n![b](2.png)\n\n</div>',
      "",
      "# 正文标题",
      "",
      '<div align="center">\n\n![c](3.png)\n\n</div>',
      "",
      "结尾",
    ].join("\n");
    const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
    const wraps = root.querySelectorAll('div[align="center"]');
    expect(wraps).toHaveLength(2);
    expect(wraps[0].querySelectorAll("img")).toHaveLength(2);
    expect(wraps[1].querySelectorAll("img")).toHaveLength(1);
    // 区域外的内容保持原顺序与居中无关。
    expect(root.querySelector("h1")?.parentNode).toBe(root);
    expect([...root.children].at(-1)?.textContent).toBe("结尾");
  });

  it("前缀属性 data-align 不触发居中，与编辑器判定一致", () => {
    const md = '<div data-align="center">\n\n内容\n\n</div>\n\n正文';
    const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
    expect(root.querySelector('div[align="center"]')).toBeNull();
  });

  it("闭合标签与开标签不同名时被忽略，居中区域延续", () => {
    const md = '<div align="center">\n\n甲\n\n</center>\n\n乙\n\n</div>\n\n丙';
    const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
    const wrap = root.querySelector('div[align="center"]') as HTMLElement;
    expect(wrap).toBeTruthy();
    expect(wrap.textContent).toContain("甲");
    expect(wrap.textContent).toContain("乙");
    expect([...root.children].at(-1)?.textContent).toBe("丙");
  });

  it("单个图片段落不参与横排合并", () => {
    const root = parseFragment(markdownToCleanHtml("![a](1.png)", { softLineBreaks: true }));
    const p = root.querySelector("p")!;
    expect(p.querySelectorAll("img")).toHaveLength(1);
    expect(p.querySelectorAll("br")).toHaveLength(0);
  });

  it.each([
    '<div title="align=center">',
    '<div title="a align=center b">',
    '<div data-align="center">',
    '<p data-align="center">',
  ])("属性值里出现 align=center 的普通标签 %s 不会被误判为居中", (open) => {
    const md = [open, "", "内容", "", "</div>", "", "正文"].join("\n");
    const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
    expect(root.querySelector('div[align="center"]')).toBeNull();
    expect(root.textContent).toContain("内容");
    expect(root.textContent).toContain("正文");
  });

  it.each([
    ['<div align="center">', "</div>"],
    ["<div align='center'>", "</DIV>"],
    ["<div align=center>", "</div >"],
    ['<DIV ALIGN="CENTER">', "</DIV>"],
    ['<div title="a > b" align="center">', "</div>"],
    ["<center>", "</CENTER>"],
    ['<p align="center">', "</p>"],
  ])("合法居中标签 %s ... %s 均可识别并收拢中间内容", (open, close) => {
    const md = [open, "", "# 标题", "", "正文", "", close, "", "外面"].join("\n");
    const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
    const wrap = root.querySelector('div[align="center"]') as HTMLElement;
    expect(wrap).toBeTruthy();
    expect(wrap.style.textAlign).toBe("center");
    expect(wrap.querySelector("h1")?.textContent).toBe("标题");
    expect(wrap.textContent).toContain("正文");
    expect([...root.children].at(-1)?.textContent).toBe("外面");
  });

  it.each(['<div align="center"/>', '<div align="center" />', "<center />"])(
    "自闭合标签 %s 不会开启居中区域",
    (open) => {
      const md = [open, "", "内容", "", "</div>", "", "外面"].join("\n");
      const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
      const content = [...root.querySelectorAll("p")].find((p) => p.textContent === "内容")!;
      const outside = [...root.querySelectorAll("p")].find((p) => p.textContent === "外面")!;
      expect(content).toBeTruthy();
      expect(outside).toBeTruthy();
      expect(content.closest('[align="center"], center')).toBeNull();
      expect(outside.closest('[align="center"], center')).toBeNull();
      expect(root.querySelector("div[style]")).toBeNull();
    },
  );

  it("未闭合的居中标签不会把后文包进居中容器", () => {
    const md = '<div align="center">\n\n甲\n\n乙\n\n丙';
    const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
    expect(root.querySelector("div[style]")).toBeNull();
    for (const text of ["甲", "乙", "丙"]) {
      const p = [...root.querySelectorAll("p")].find((el) => el.textContent === text);
      expect(p, text).toBeTruthy();
      expect(p!.closest('[align="center"], center'), text).toBeNull();
    }
  });

  it("嵌套普通 div 不会提前结束外层居中 div，外层仍完整收拢", () => {
    const md = [
      '<div align="center">',
      "",
      "居中一",
      "",
      "<div>",
      "",
      "内层普通",
      "",
      "</div>",
      "",
      "仍在居中",
      "",
      "</div>",
      "",
      "外部",
    ].join("\n");
    const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
    const wraps = root.querySelectorAll('div[align="center"]');
    expect(wraps).toHaveLength(1);
    const wrap = wraps[0] as HTMLElement;
    expect(wrap.textContent).toContain("居中一");
    expect(wrap.textContent).toContain("内层普通");
    expect(wrap.textContent).toContain("仍在居中");
    expect([...root.children].at(-1)?.textContent).toBe("外部");
  });

  it("代码块和行内代码里的居中标签不生效", () => {
    const md = ["```html", '<div align="center">', "```", "", "`<center>` 文字", "", "正文"].join(
      "\n",
    );
    const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
    expect(root.querySelector('div[align="center"]')).toBeNull();
    expect(root.querySelector("pre code")?.textContent).toContain('<div align="center">');
    expect(root.textContent).toContain("<center> 文字");
  });

  it("居中区域保留原标签 id 与分屏各行的锚点，段落间换行文本不丢失", () => {
    const md = '<div align="center" id="intro">\n\n# 甲\n\n乙\n\n</div>\n\n丙';
    const { fragment, anchors } = renderSplitPreview(md, undefined, true);
    const wrap = fragment.querySelector('div[align="center"]') as HTMLElement;
    expect(wrap).toBeTruthy();
    expect(wrap.id).toBe("intro");
    expect(wrap.getAttribute("align")).toBe("center");
    expect(wrap.style.textAlign).toBe("center");
    const byLine = new Map(anchors.map((a) => [a.line, a.element]));
    // 标题和段落的锚点各自指向内部对应元素，而不是全部漂移到后面的丙。
    expect(byLine.get(2)?.tagName).toBe("H1");
    expect(byLine.get(2)?.textContent).toBe("甲");
    expect(byLine.get(4)?.tagName).toBe("P");
    expect(byLine.get(4)?.textContent).toBe("乙");
    expect(wrap.contains(byLine.get(2)!)).toBe(true);
    expect(wrap.contains(byLine.get(4)!)).toBe(true);
    expect(byLine.get(8)?.tagName).toBe("P");
    expect(byLine.get(8)?.textContent).toBe("丙");
    // 段落间的换行文本随块一起搬进容器，纯文本不会把甲乙粘在一起。
    expect(fragment.textContent).toContain("甲\n乙");
    expect(markdownToCleanHtml(md, { softLineBreaks: true })).toContain('id="intro"');
  });

  it.each(["wechat", "zhihu", "juejin"] as const)(
    "%s 复制纯文本保留居中区域段落间换行，不把甲乙粘连",
    (platform) => {
      const md = '<div align="center" id="intro">\n\n# 甲\n\n乙\n\n</div>\n\n丙';
      const { plain } = buildPlatformHtml(md, platform, "blue", true);
      expect(plain).toContain("甲\n乙");
      expect(plain).not.toContain("甲乙");
    },
  );

  it("居中容器继承原开始标签属性时过滤危险属性，只保留白名单属性", () => {
    const md =
      '<div align="center" id="intro" dir="rtl" lang="zh" title="说明" onclick="alert(1)" onmouseover="steal()" style="background:url(javascript:alert(1))">\n\n甲\n\n</div>';
    const html = markdownToCleanHtml(md, { softLineBreaks: true });
    const wrap = parseFragment(html).querySelector('div[align="center"]') as HTMLElement;
    expect(wrap).toBeTruthy();
    expect(wrap.id).toBe("intro");
    expect(wrap.getAttribute("dir")).toBe("rtl");
    expect(wrap.getAttribute("lang")).toBe("zh");
    expect(wrap.getAttribute("title")).toBe("说明");
    expect(wrap.hasAttribute("onclick")).toBe(false);
    expect(wrap.hasAttribute("onmouseover")).toBe(false);
    expect(wrap.getAttribute("style")).toBe("text-align:center");
    expect(html.toLowerCase()).not.toContain("javascript:");
    expect(html.toLowerCase()).not.toContain("onclick");
    expect(html.toLowerCase()).not.toContain("onmouseover");
  });

  it("center 标签上的合法属性同样继承到居中容器", () => {
    const md = '<center id="hero" dir="rtl">\n\n甲\n\n</center>';
    const wrap = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true })).querySelector(
      'div[align="center"]',
    ) as HTMLElement;
    expect(wrap).toBeTruthy();
    expect(wrap.id).toBe("hero");
    expect(wrap.getAttribute("dir")).toBe("rtl");
  });

  it("双空格硬换行保留 <br>，整段不参与徽章横排", () => {
    const md = "![a](1.png)  \n![b](2.png)";
    for (const softLineBreaks of [true, false]) {
      const html = markdownToCleanHtml(md, { softLineBreaks });
      const p = parseFragment(html).querySelector("p")!;
      expect(p.querySelectorAll("img")).toHaveLength(2);
      expect(p.querySelectorAll("br")).toHaveLength(1);
      expect(html).not.toContain("data-blue-soft-break");
    }
  });

  it("反斜杠硬换行保留 <br>，整段不参与徽章横排", () => {
    const md = "![a](1.png)\\\n![b](2.png)";
    const html = markdownToCleanHtml(md, { softLineBreaks: true });
    const p = parseFragment(html).querySelector("p")!;
    expect(p.querySelectorAll("img")).toHaveLength(2);
    expect(p.querySelectorAll("br")).toHaveLength(1);
    expect(html).not.toContain("data-blue-soft-break");
  });

  it("显式 <br> 保留，不参与徽章横排", () => {
    const md = "![a](1.png)<br>![b](2.png)";
    const html = markdownToCleanHtml(md, { softLineBreaks: true });
    const p = parseFragment(html).querySelector("p")!;
    expect(p.querySelectorAll("img")).toHaveLength(2);
    expect(p.querySelectorAll("br")).toHaveLength(1);
    expect(html).not.toContain("data-blue-soft-break");
  });

  it("原始 HTML 的 <p><img><br><img></p> 保留原样", () => {
    const md = '<p><img src="1.png" alt="a"><br><img src="2.png" alt="b"></p>';
    for (const softLineBreaks of [true, false, undefined]) {
      const html = markdownToCleanHtml(md, { softLineBreaks });
      const p = parseFragment(html).querySelector("p")!;
      expect(p.querySelectorAll("img")).toHaveLength(2);
      expect(p.querySelectorAll("br")).toHaveLength(1);
      expect(html).not.toContain("data-blue-soft-break");
    }
  });

  it("软换行与硬换行混排时整段保留原样", () => {
    const md = "![a](1.png)\n![b](2.png)  \n![c](3.png)";
    const html = markdownToCleanHtml(md, { softLineBreaks: true });
    const p = parseFragment(html).querySelector("p")!;
    expect(p.querySelectorAll("img")).toHaveLength(3);
    expect(p.querySelectorAll("br")).toHaveLength(2);
    expect(html).not.toContain("data-blue-soft-break");
  });
});

describe("Issue #12 括号公式", () => {
  function createMathEditor() {
    const div = () => document.createElement("div");
    return createBlueEditor({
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
  }

  it("未闭合方括号遇到单行公式就停止查找结束符", () => {
    const root = parseFragment(markdownToEditorHtml("\\[\n正文\n\n\\[x\\]\n\n后文\n\\]"));
    expect(
      [...root.querySelectorAll("[data-latex]")].map((el) => el.getAttribute("data-latex")),
    ).toEqual(["x"]);
    expect(root.textContent).toContain("正文");
    expect(root.textContent).toContain("后文");
  });

  it("多行不等式按完整公式解析并渲染", () => {
    const latex = "0\n<x\n<1";
    const md = `\\[\n${latex}\n\\]`;
    expect(
      parseFragment(markdownToEditorHtml(md))
        .querySelector("[data-latex]")
        ?.getAttribute("data-latex"),
    ).toBe(latex);
    const rendered = parseFragment(markdownToCleanHtml(md, { renderMath: true }));
    expect(rendered.querySelector(".katex-display annotation")?.textContent).toBe(latex);
  });

  it("双美元冲突时改用方括号，块内结束符冲突时改用双美元", () => {
    const dollarLatex = "a\n$$\nb";
    expect(
      editorJsonToMarkdown({
        type: "doc",
        content: [{ type: "mathBlock", attrs: { latex: dollarLatex } }],
      }).trim(),
    ).toBe(`\\[\n${dollarLatex}\n\\]`);
    const bracketLatex = "a\n  \\]  \nb";
    const saved = editorJsonToMarkdown({
      type: "doc",
      content: [{ type: "mathBlock", attrs: { delim: "bracket", latex: bracketLatex } }],
    });
    expect(saved.trim()).toBe(`$$\n${bracketLatex}\n$$`);
    expect(
      parseFragment(markdownToEditorHtml(saved))
        .querySelector("[data-latex]")
        ?.getAttribute("data-latex"),
    ).toBe(bracketLatex);
  });

  it("两种结束符同时冲突时连续保存重开两次都保留正文和下一条公式", () => {
    const host = createMathEditor();
    try {
      host.editor.commands.setContent({
        type: "doc",
        content: [
          { type: "mathBlock", attrs: { delim: "bracket", latex: "a\n\\]\n$$\nb" } },
          { type: "paragraph", content: [{ type: "text", text: "后续正文" }] },
          { type: "mathBlock", attrs: { latex: "z" } },
        ],
      });
      for (let i = 0; i < 2; i++) {
        host.setMarkdown(host.getMarkdown());
        expect(host.editor.getJSON().content?.slice(0, 3)).toMatchObject([
          { type: "mathBlock", attrs: { latex: "a\n\\]\n    $$\nb" } },
          { type: "paragraph", content: [{ text: "后续正文" }] },
          { type: "mathBlock", attrs: { latex: "z" } },
        ]);
      }
    } finally {
      host.destroy();
    }
  });

  it("代码、HTML、链接地址、双反斜杠、空公式和未闭合公式不吞正文", () => {
    const root = parseFragment(
      markdownToEditorHtml(
        [
          "```\n\\[x\\] \\(x\\)\n```",
          "`\\[x\\] \\(x\\)`",
          "<div>\\(x\\)</div>",
          String.raw`\\(x\)`,
          String.raw`[\(a](url\))`,
          String.raw`[文字](a\(x\))`,
          String.raw`\(  \)`,
          String.raw`\[ \]`,
          "    \\[x\\]",
          "\\(跨行\n正文\\)",
          "\\[\n仍是正文",
          "# 标题",
        ].join("\n\n"),
      ),
    );
    expect(root.querySelector("[data-latex]")).toBeNull();
    expect(root.textContent).toContain("仍是正文");
    expect(root.querySelector("h1")?.textContent).toBe("标题");
    expect(root.querySelectorAll("code")).toHaveLength(3);
  });

  it("行内公式含 \\verb 内字面百分号与换行时不截断内容", () => {
    for (const delim of ["paren", "dollar"] as const) {
      const attrs =
        delim === "paren"
          ? { latex: "\\verb|50%|+x\n+1", delim: "paren" }
          : { latex: "\\verb*+50%++x\n+1" };
      const saved = editorJsonToMarkdown({
        content: [{ type: "paragraph", content: [{ type: "mathInline", attrs }] }],
      });
      const expectedLatex = delim === "paren" ? "\\verb|50%|+x +1" : "\\verb*+50%++x +1";
      expect(saved).toBe(delim === "paren" ? `\\(${expectedLatex}\\)\n` : `$${expectedLatex}$\n`);
      const parsed = parseFragment(markdownToEditorHtml(saved));
      const node = parsed.querySelector('[data-type="math-inline"]');
      expect(node?.getAttribute("data-latex")).toBe(expectedLatex);
    }
  });
});

describe("data:image base64 快速通道与图片校验作用域", () => {
  const largePayload = "QUJD".repeat(30_000);

  it("标准 data:image base64 原样输出（含大写协议头与超长图片），不因编码改写地址", () => {
    const src = `data:image/png;base64,${largePayload}`;
    const root = parseFragment(markdownToEditorHtml(`![大图](${src})`));
    expect(root.querySelector("img")?.getAttribute("src")).toBe(src);
    const clean = parseFragment(markdownToCleanHtml(`![大图](${src})`));
    expect(clean.querySelector("img")?.getAttribute("src")).toBe(src);

    const upper = `DATA:IMAGE/WEBP;BASE64,${largePayload}`;
    const upperRoot = parseFragment(markdownToEditorHtml(`![大写](${upper})`));
    expect(upperRoot.querySelector("img")?.getAttribute("src")).toBe(upper);

    for (const type of ["png", "jpeg", "gif", "webp"]) {
      const small = `data:image/${type};base64,AQID`;
      expect(
        parseFragment(markdownToEditorHtml(`![图](${small})`))
          .querySelector("img")
          ?.getAttribute("src"),
        type,
      ).toBe(small);
    }
  });

  it("危险协议与非法 data 地址仍按原规则拦截，不会因快速通道被放行", () => {
    const blocked = [
      "javascript:alert(1)",
      "data:text/html;base64,AAAA",
      "data:image/svg+xml;base64,AAAA",
      "data:image/png,AAAA",
      "data:image/png;base64,AA-A",
      "data:image/png;base64,AA==AA",
      "data:image/png;base64,AAA===",
      "data:image/png;base64,====",
      "data:image/png;base64,A",
    ];
    for (const src of blocked) {
      expect(isAllowedImage(src), src).toBe(false);
      const html = markdownToEditorHtml(`![图](${src})`);
      expect(parseFragment(html).querySelector("img"), src).toBeNull();
      expect(
        parseFragment(markdownToCleanHtml(`<img src="${src}">`)).querySelector("img[src]"),
        src,
      ).toBeNull();
      expect(
        parseFragment(markdownToEditorHtml(`<img src="${src}">`)).querySelector("img"),
        src,
      ).toBeNull();
    }
    const escaped = parseFragment(markdownToCleanHtml('<a href="javascript:alert(1)">x</a>'));
    expect(escaped.querySelector("a[href]")).toBeNull();
  });

  it("markdownToEditorHtml 与 setMarkdown 结束后图片校验作用域立即释放", () => {
    expect(hasActiveImageValidationScope()).toBe(false);
    const src = `data:image/jpeg;base64,${"QUJD".repeat(2_000)}`;
    const html = markdownToEditorHtml(`![图](${src})`);
    expect(html).toContain("data:image/jpeg;base64,");
    expect(hasActiveImageValidationScope()).toBe(false);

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
      onChange: vi.fn(),
      onSelectionChange: vi.fn(),
      onOpenCard: vi.fn(),
      onOpenLink: vi.fn(),
      onToast: vi.fn(),
    });
    try {
      host.setMarkdown(`前文\n\n![图](${src})\n\n后文`);
      expect(hasActiveImageValidationScope()).toBe(false);
      expect(host.getMarkdown()).toContain(src);
      // 再次解析非法 data 地址后作用域也不会残留。
      markdownToEditorHtml("![坏](data:image/svg+xml;base64,AAAA)");
      expect(hasActiveImageValidationScope()).toBe(false);
    } finally {
      host.destroy();
    }
  });
});

describe("H1 内层开标签与正文同块的居中配对", () => {
  const sampleA = [
    "<div align=center>",
    "",
    "甲",
    "",
    "<div>",
    "内层",
    "",
    "</div>",
    "",
    "乙",
    "",
    "</div>",
    "",
    "丙",
  ].join("\n");
  const sampleB = [
    "<div align=center>",
    "",
    "甲",
    "",
    "<div>",
    "内层",
    "",
    "后文",
    "",
    "</div>",
  ].join("\n");

  it("样例 A：markdownToCleanHtml 收拢甲、内层、乙，丙留在居中容器外", () => {
    const root = parseFragment(markdownToCleanHtml(sampleA, { softLineBreaks: true }));
    const wrap = root.querySelector('div[style*="text-align:center"]') as HTMLElement;
    expect(wrap).toBeTruthy();
    expect(wrap.style.textAlign).toBe("center");
    const pA = [...root.querySelectorAll("p")].find((p) => p.textContent === "甲")!;
    const pB = [...root.querySelectorAll("p")].find((p) => p.textContent === "乙")!;
    const pC = [...root.querySelectorAll("p")].find((p) => p.textContent === "丙")!;
    const inner = [...root.querySelectorAll("div")].find(
      (el) => el.textContent?.trim() === "内层",
    )!;
    expect(pA && pB && pC && inner).toBeTruthy();
    expect(wrap.contains(pA)).toBe(true);
    expect(wrap.contains(inner)).toBe(true);
    expect(wrap.contains(pB)).toBe(true);
    expect(wrap.contains(pC)).toBe(false);
    expect(pC.parentNode).toBe(root);
    expect(root.textContent).toContain("丙");
  });

  it("样例 A：分屏渲染居中、锚点对应原文行号且文字顺序不丢", () => {
    const { fragment, anchors } = renderSplitPreview(sampleA, undefined, true);
    const wrap = fragment.querySelector('div[style*="text-align:center"]') as HTMLElement;
    expect(wrap).toBeTruthy();
    const byLine = new Map(anchors.map((a) => [a.line, a.element]));
    expect(byLine.get(2)?.textContent).toBe("甲");
    expect(byLine.get(4)?.textContent?.trim()).toBe("内层");
    expect(byLine.get(9)?.textContent).toBe("乙");
    expect(byLine.get(13)?.textContent).toBe("丙");
    expect(wrap.contains(byLine.get(2)!)).toBe(true);
    expect(wrap.contains(byLine.get(4)!)).toBe(true);
    expect(wrap.contains(byLine.get(9)!)).toBe(true);
    expect(wrap.contains(byLine.get(13)!)).toBe(false);
    const text = fragment.textContent || "";
    expect(text.indexOf("甲")).toBeLessThan(text.indexOf("内层"));
    expect(text.indexOf("内层")).toBeLessThan(text.indexOf("乙"));
    expect(text.indexOf("乙")).toBeLessThan(text.indexOf("丙"));
  });

  it.each(["wechat", "zhihu", "juejin"] as const)(
    "样例 A：%s 发布保留居中容器、全部文字与顺序",
    (platform) => {
      const { html, plain } = buildPlatformHtml(sampleA, platform, "blue", true);
      expect(html).toMatch(/text-align:\s*center/);
      for (const text of ["甲", "内层", "乙", "丙"]) expect(plain, text).toContain(text);
      expect(plain.indexOf("甲")).toBeLessThan(plain.indexOf("内层"));
      expect(plain.indexOf("内层")).toBeLessThan(plain.indexOf("乙"));
      expect(plain.indexOf("乙")).toBeLessThan(plain.indexOf("丙"));
    },
  );

  it("样例 B：外层居中未闭合时全篇不居中，文字不丢", () => {
    const html = markdownToCleanHtml(sampleB, { softLineBreaks: true });
    const root = parseFragment(html);
    expect(root.querySelector('div[style*="text-align"]')).toBeNull();
    for (const text of ["甲", "内层", "后文"]) {
      const el = [...root.querySelectorAll("p, div")].find(
        (node) => node.children.length === 0 && node.textContent?.trim() === text,
      );
      expect(el, text).toBeTruthy();
      expect(el!.closest('div[style*="text-align"], center'), text).toBeNull();
    }
    expect(root.textContent).toContain("甲");
    expect(root.textContent).toContain("内层");
    expect(root.textContent).toContain("后文");
    const { fragment } = renderSplitPreview(sampleB, undefined, true);
    expect(fragment.querySelector('div[style*="text-align"]')).toBeNull();
    expect(fragment.textContent).toContain("后文");
  });

  it.each(["<!-- <div> -->", "<pre><div></pre>", "<code><div></code>"])(
    "伪标签块 %s 不干扰外层居中配对",
    (pseudo) => {
      const md = [
        '<div align="center">',
        "",
        "甲",
        "",
        pseudo,
        "",
        "乙",
        "",
        "</div>",
        "",
        "丙",
      ].join("\n");
      const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
      const wrap = root.querySelector('div[style*="text-align:center"]') as HTMLElement;
      expect(wrap).toBeTruthy();
      expect(wrap.textContent).toContain("甲");
      expect(wrap.textContent).toContain("乙");
      expect([...root.children].at(-1)?.textContent).toBe("丙");
    },
  );

  it("同块自平衡 <div>内层</div> 不会提前关闭外层居中", () => {
    const md = [
      '<div align="center">',
      "",
      "甲",
      "",
      "<div>内层</div>",
      "",
      "乙",
      "",
      "</div>",
      "",
      "丙",
    ].join("\n");
    const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
    const wrap = root.querySelector('div[style*="text-align:center"]') as HTMLElement;
    expect(wrap).toBeTruthy();
    expect(wrap.textContent).toContain("甲");
    expect(wrap.querySelector("div")?.textContent?.trim()).toBe("内层");
    expect(wrap.textContent).toContain("乙");
    expect([...root.children].at(-1)?.textContent).toBe("丙");
  });

  it("连续结束标签 </div>\\n</div> 同块时正确关闭内层和外层", () => {
    const md = [
      "<div align=center>",
      "",
      "甲",
      "",
      "<div>",
      "内层",
      "",
      "</div>",
      "</div>",
      "",
      "乙",
    ].join("\n");
    const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
    const wraps = root.querySelectorAll('div[style*="text-align:center"]');
    expect(wraps).toHaveLength(1);
    const wrap = wraps[0] as HTMLElement;
    expect(wrap.textContent).toContain("甲");
    expect(wrap.textContent).toContain("内层");
    expect(wrap.textContent).not.toContain("乙");
    expect([...root.children].at(-1)?.textContent).toBe("乙");
  });

  it("嵌套居中区域共用连续结束块时内外两层容器都保留", () => {
    const md = [
      "<div align=center>",
      "",
      "甲",
      "",
      "<div align=center>",
      "",
      "乙",
      "",
      "</div>",
      "</div>",
      "",
      "丙",
    ].join("\n");
    const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
    const wraps = root.querySelectorAll('div[style*="text-align:center"]');
    expect(wraps).toHaveLength(2);
    const outer = wraps[0] as HTMLElement;
    const inner = wraps[1] as HTMLElement;
    expect(outer.contains(inner)).toBe(true);
    expect(outer.textContent).toContain("甲");
    expect(inner.textContent).toContain("乙");
    expect(outer.textContent).not.toContain("丙");
    expect([...root.children].at(-1)?.textContent).toBe("丙");
  });

  it("开标签与正文同块时文字不丢、白名单属性保留、分屏锚点正常", () => {
    const md = [
      '<div align=center id="hero" onclick="alert(1)">',
      "甲",
      "",
      "乙",
      "",
      "</div>",
      "",
      "丙",
    ].join("\n");
    const html = markdownToCleanHtml(md, { softLineBreaks: true });
    const root = parseFragment(html);
    const rawDiv = root.querySelector('div[align="center"]') as HTMLElement;
    expect(rawDiv).toBeTruthy();
    expect(rawDiv.id).toBe("hero");
    expect(rawDiv.hasAttribute("onclick")).toBe(false);
    expect(rawDiv.textContent).toContain("甲");
    expect(html.toLowerCase()).not.toContain("onclick");
    expect(root.textContent).toContain("乙");
    expect(root.textContent).toContain("丙");
    expect(root.querySelector('div[style*="text-align"]')).toBeNull();
    const { anchors } = renderSplitPreview(md, undefined, true);
    const byLine = new Map(anchors.map((a) => [a.line, a.element]));
    expect(byLine.get(0)?.textContent).toContain("甲");
    expect(byLine.get(3)?.textContent).toBe("乙");
    expect(byLine.get(7)?.textContent).toBe("丙");
  });
});

describe("details 独立块内的代码示例不干扰外层居中配对", () => {
  const sourceOf = (body: string) =>
    [
      "<div align=center>",
      "",
      "甲",
      "",
      "<details><summary>示例</summary>",
      "",
      body,
      "",
      "</details>",
      "",
      "乙",
      "",
      "</div>",
      "",
      "丙",
    ].join("\n");
  const bodies: Array<[string, string]> = [
    ["围栏代码", "```html\n<div>\n```"],
    ["行内代码", "`<div>`"],
  ];
  const centeredWrap = (root: ParentNode) =>
    root.querySelector('div[style*="text-align:center"]') as HTMLElement | null;

  it.each(bodies)(
    "%s：markdownToCleanHtml 收拢甲、折叠块、乙，丙留在容器外，折叠块与代码完整",
    (_name, body) => {
      const md = sourceOf(body);
      const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
      const wrap = centeredWrap(root);
      expect(wrap).toBeTruthy();
      const list = [...root.querySelectorAll("p")];
      const pA = list.find((p) => p.textContent === "甲")!;
      const pB = list.find((p) => p.textContent === "乙")!;
      const pC = list.find((p) => p.textContent === "丙")!;
      const details = root.querySelector("details")!;
      expect(pA && pB && pC && details).toBeTruthy();
      expect(wrap!.contains(pA)).toBe(true);
      expect(wrap!.contains(details)).toBe(true);
      expect(wrap!.contains(pB)).toBe(true);
      expect(wrap!.contains(pC)).toBe(false);
      expect(pC.parentNode).toBe(root);
      expect(details.querySelector("summary")?.textContent).toBe("示例");
      expect(details.querySelector("code")?.textContent).toContain("<div>");
      if (body.startsWith("```")) expect(details.querySelector("pre code")).toBeTruthy();
      else expect(details.querySelector("p code")).toBeTruthy();
      expect(root.textContent).toContain("丙");
    },
  );

  it.each(bodies)("%s：分屏渲染居中、锚点对应原文行号且文字顺序不丢", (_name, body) => {
    const md = sourceOf(body);
    const { fragment, anchors } = renderSplitPreview(md, undefined, true);
    const wrap = centeredWrap(fragment);
    expect(wrap).toBeTruthy();
    const lines = md.split("\n");
    const lineOf = (text: string) => lines.findIndex((line) => line.trim() === text);
    const byLine = new Map(anchors.map((a) => [a.line, a.element]));
    const pA = byLine.get(lineOf("甲"));
    const pB = byLine.get(lineOf("乙"));
    const pC = byLine.get(lineOf("丙"));
    expect(pA?.textContent).toBe("甲");
    expect(pB?.textContent).toBe("乙");
    expect(pC?.textContent).toBe("丙");
    expect(wrap!.contains(pA!)).toBe(true);
    expect(wrap!.contains(pB!)).toBe(true);
    expect(wrap!.contains(pC!)).toBe(false);
    expect(wrap!.querySelector("details")?.textContent).toContain("示例");
    expect(wrap!.querySelector("details code")?.textContent).toContain("<div>");
    const text = fragment.textContent || "";
    expect(text.indexOf("甲")).toBeLessThan(text.indexOf("示例"));
    expect(text.indexOf("示例")).toBeLessThan(text.indexOf("乙"));
    expect(text.indexOf("乙")).toBeLessThan(text.indexOf("丙"));
  });

  it.each(bodies)(
    "%s：公众号、知乎、掘金发布保留居中容器、折叠块、代码与文字顺序",
    (_name, body) => {
      const md = sourceOf(body);
      for (const platform of ["wechat", "zhihu", "juejin"] as const) {
        const { html, plain } = buildPlatformHtml(md, platform, "blue", true);
        const root = parseFragment(html);
        const wrap = centeredWrap(root);
        expect(wrap, platform).toBeTruthy();
        expect(wrap!.querySelector("details")?.textContent, platform).toContain("示例");
        expect(wrap!.querySelector("details code")?.textContent, platform).toContain("<div>");
        expect(html, platform).toMatch(/text-align:\s*center/);
        for (const text of ["甲", "示例", "乙", "丙"])
          expect(plain, `${platform} ${text}`).toContain(text);
        expect(plain.indexOf("甲")).toBeLessThan(plain.indexOf("示例"));
        expect(plain.indexOf("示例")).toBeLessThan(plain.indexOf("乙"));
        expect(plain.indexOf("乙")).toBeLessThan(plain.indexOf("丙"));
        expect(plain).toContain("<div>");
      }
    },
  );

  it.each([
    ["围栏代码", "```html\n</details>\n<div>\n```"],
    ["行内代码", "`</details>`\n\n<div>"],
  ])("details 内%s里的伪 </details> 不会提前结束隔离，外层仍居中", (_name, body) => {
    const md = sourceOf(body);
    const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
    const wrap = centeredWrap(root);
    expect(wrap).toBeTruthy();
    expect(wrap!.textContent).toContain("甲");
    expect(wrap!.textContent).toContain("示例");
    expect(wrap!.textContent).toContain("乙");
    expect(wrap!.textContent).not.toContain("丙");
    expect([...root.children].at(-1)?.textContent).toBe("丙");
  });

  it.each(["<pre><!-- </pre><div> --></pre>", '<pre><span title="</pre>"><div></span></pre>'])(
    "伪标签块 %s 不把内部 <div> 入栈，外层仍居中",
    (pseudo) => {
      const md = [
        '<div align="center">',
        "",
        "甲",
        "",
        pseudo,
        "",
        "乙",
        "",
        "</div>",
        "",
        "丙",
      ].join("\n");
      const root = parseFragment(markdownToCleanHtml(md, { softLineBreaks: true }));
      const wrap = centeredWrap(root);
      expect(wrap).toBeTruthy();
      expect(wrap!.textContent).toContain("甲");
      expect(wrap!.textContent).toContain("乙");
      expect(wrap!.textContent).not.toContain("丙");
      expect([...root.children].at(-1)?.textContent).toBe("丙");
    },
  );
});

describe("普通围栏代码含引用前缀的 ``` 行不干扰外层居中与 Markdown 回写", () => {
  const body = "```html\n> ```\n<div>\n```";
  const markdown = [
    "<div align=center>",
    "",
    "甲",
    "",
    "<details><summary>示例</summary>",
    "",
    body,
    "",
    "</details>",
    "",
    "乙",
    "",
    "</div>",
    "",
    "丙",
  ].join("\n");

  it("markdownToCleanHtml 保留外层居中容器、折叠块与围栏代码原文", () => {
    const root = parseFragment(markdownToCleanHtml(markdown, { softLineBreaks: true }));
    const wraps = root.querySelectorAll('div[style*="text-align:center"]');
    expect(wraps).toHaveLength(1);
    const wrap = wraps[0] as HTMLElement;
    expect(wrap.textContent).toContain("甲");
    expect(wrap.textContent).toContain("示例");
    expect(wrap.textContent).toContain("乙");
    expect(wrap.textContent).not.toContain("丙");
    const details = wrap.querySelector("details")!;
    expect(details).toBeTruthy();
    expect(details.querySelector("summary")?.textContent).toBe("示例");
    expect(details.querySelector("pre code")?.textContent).toContain("> ```\n<div>");
    const pC = [...root.querySelectorAll("p")].find((p) => p.textContent === "丙")!;
    expect(pC).toBeTruthy();
    expect(wrap.contains(pC)).toBe(false);
  });

  it("编辑器编辑别处再保存重开两轮，详情块、代码与居中标记均保持原样", () => {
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
      host.setMarkdown(markdown);
      for (let round = 1; round <= 2; round++) {
        host.editor.view.dispatch(host.editor.state.tr.insertText("改", 1));
        const saved = host.getMarkdown();
        expect((saved.match(/^改$/gm) ?? []).length).toBe(round);
        expect(saved).toContain("甲");
        expect(saved).toContain(body);
        expect(saved).toContain("<div align=center>");
        expect(saved).toContain("</div>");
        expect(saved).toContain("丙");
        host.setMarkdown(saved);
      }
      expect(host.getMarkdown()).toContain(body);
      expect(host.editor.view.dom.querySelector("details pre code")?.textContent).toContain(
        "> ```\n<div>",
      );
    } finally {
      host.destroy();
    }
  });
});

describe("任务清单在分屏预览与纯净 HTML 中的渲染", () => {
  it("renderSplitPreview 将待办项渲染为带只读复选框的 taskList 并剥离字面 [ ] / [x]", () => {
    const md = ["- [ ] 试试敲 `/` 唤出菜单", "- [x] 纯前端极速架构", "  - [ ] 嵌套待办"].join("\n");
    const { fragment } = renderSplitPreview(md, undefined, true);
    const rootList = fragment.querySelector('ul[data-type="taskList"]')!;
    expect(rootList).not.toBeNull();
    const items = [...rootList.querySelectorAll('li[data-type="taskItem"]')];
    expect(items).toHaveLength(3);

    const first = items[0];
    expect(first.getAttribute("data-checked")).toBe("false");
    const firstInput = first.querySelector(
      ':scope > label > input[type="checkbox"]',
    ) as HTMLInputElement;
    expect(firstInput).not.toBeNull();
    expect(firstInput.disabled).toBe(true);
    expect(firstInput.checked).toBe(false);
    expect(first.querySelector(":scope > div")?.textContent?.trim()).toBe("试试敲 / 唤出菜单");

    const second = items[1];
    expect(second.getAttribute("data-checked")).toBe("true");
    const secondInput = second.querySelector(
      ':scope > label > input[type="checkbox"]',
    ) as HTMLInputElement;
    expect(secondInput.checked).toBe(true);
    expect(secondInput.hasAttribute("checked")).toBe(true);
    expect(second.querySelector(":scope > div")?.textContent).not.toContain("[x]");

    const nested = items[2];
    expect(nested.getAttribute("data-checked")).toBe("false");
    expect(nested.querySelector(":scope > div")?.textContent?.trim()).toBe("嵌套待办");
  });

  it("markdownToCleanHtml 默认保留 [x]/[ ] 以兼容外部平台，开启 upgradeTasks 后保留 checked 属性", () => {
    const md = "- [x] 已完成\n- [ ] 未完成";
    const plainHtml = markdownToCleanHtml(md);
    expect(plainHtml).not.toContain('data-type="taskList"');
    expect(plainHtml).toContain("[x] 已完成");

    const upgradedHtml = markdownToCleanHtml(md, { upgradeTasks: true });
    expect(upgradedHtml).toContain('data-type="taskList"');
    expect(upgradedHtml).toContain('checked="checked"');
    expect(upgradedHtml).not.toContain("[x] 已完成");
    expect(upgradedHtml).not.toContain("[ ] 未完成");
  });

  it("renderSplitPreview 为代码块输出 .hljs-* 高亮，并为公式补充 math-block / math-inline 类", () => {
    const md = [
      "行内 $E=mc^2$",
      "",
      "$$",
      "x + y = 1",
      "$$",
      "",
      "```typescript",
      "const msg = 'hi';",
      "```",
    ].join("\n");
    const { fragment } = renderSplitPreview(md, undefined, true);
    expect(fragment.querySelector(".math-inline")?.getAttribute("data-type")).toBe("math-inline");
    expect(fragment.querySelector(".math-block")?.getAttribute("data-type")).toBe("math-block");
    expect(fragment.querySelector("pre > code .hljs-keyword")?.textContent).toBe("const");
    expect(fragment.querySelector("pre > code .hljs-string")?.textContent).toBe("'hi'");
  });

  it("已完成父任务含未完成子任务时，.task-body 不包含子列表且保持节点顺序", () => {
    const nestedMd = ["- [x] 父任务", "  - [ ] 子任务", "- [x] 另一项"].join("\n");
    const { fragment } = renderSplitPreview(nestedMd, undefined, true);
    const rootList = fragment.querySelector('ul[data-type="taskList"]')!;
    const parent = rootList.querySelector(':scope > li[data-checked="true"]')!;
    const body = parent.querySelector(":scope > div > .task-body");
    expect(body).not.toBeNull();
    expect(body?.textContent).toContain("父任务");
    expect(body?.textContent).not.toContain("子任务");
    expect(body?.querySelector("ul, ol")).toBeNull();
    const nestedList = parent.querySelector(':scope > div > ul[data-type="taskList"]');
    expect(nestedList).not.toBeNull();
    const child = nestedList!.querySelector(":scope > li")!;
    expect(child.getAttribute("data-checked")).toBe("false");
    expect(child.querySelector(":scope > div > .task-body")?.textContent?.trim()).toBe("子任务");
    const text = (parent.textContent || "").replace(/\s+/g, "");
    expect(text.indexOf("父任务")).toBeLessThan(text.indexOf("子任务"));
  });

  it("已完成任务内嵌引用块与代码块时，.task-body 只包本任务段落且保持节点顺序", () => {
    const richMd = [
      "- [x] 首段",
      "",
      "  > 引用说明",
      "  >",
      "  > - [ ] 引用里的子任务",
      "",
      "  ```js",
      "  const a = 1;",
      "  ```",
      "",
      "  后续段落",
    ].join("\n");
    const { fragment } = renderSplitPreview(richMd, undefined, true);
    const exported = parseFragment(markdownToCleanHtml(richMd, { upgradeTasks: true }));
    for (const root of [fragment, exported]) {
      const parent = root.querySelector('ul[data-type="taskList"] > li[data-checked="true"]')!;
      const content = parent.querySelector(":scope > div")!;
      const bodies = [...content.querySelectorAll(":scope > .task-body")];
      expect(bodies).toHaveLength(2);
      expect(bodies[0].textContent?.trim()).toBe("首段");
      expect(bodies[1].textContent?.trim()).toBe("后续段落");
      for (const body of bodies) {
        expect(body.querySelector("blockquote, pre, ul, ol, table")).toBeNull();
      }
      const quote = content.querySelector(":scope > blockquote")!;
      const pre = content.querySelector(":scope > pre")!;
      expect(quote.closest(".task-body")).toBeNull();
      expect(pre.closest(".task-body")).toBeNull();
      const child = quote.querySelector('ul[data-type="taskList"] > li[data-checked="false"]')!;
      expect(child.closest(".task-body")).toBeNull();
      const order = [...content.children].map((el) =>
        el.matches(".task-body") ? `body:${el.textContent?.trim()}` : el.tagName,
      );
      expect(order).toEqual(["body:首段", "BLOCKQUOTE", "PRE", "body:后续段落"]);
    }
  });

  it("代码高亮遵守累计块数与字符预算，超限块保留原始纯文本", () => {
    const host = document.createElement("div");
    for (let i = 0; i < 4; i++) {
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.className = "language-js";
      code.textContent = `const v${i} = ${i};`;
      pre.append(code);
      host.append(pre);
    }
    highlightCodeBlocks(host, { maxBlocks: 2 });
    const codes = [...host.querySelectorAll("pre > code")];
    expect(codes[0].querySelector(".hljs-keyword")?.textContent).toBe("const");
    expect(codes[1].querySelector(".hljs-keyword")?.textContent).toBe("const");
    expect(codes[2].querySelector(".hljs-keyword")).toBeNull();
    expect(codes[2].textContent).toBe("const v2 = 2;");
    expect(codes[3].querySelector(".hljs-keyword")).toBeNull();

    const hostChars = document.createElement("div");
    for (let i = 0; i < 3; i++) {
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.className = "language-js";
      code.textContent = "const a = 1;";
      pre.append(code);
      hostChars.append(pre);
    }
    highlightCodeBlocks(hostChars, { maxTotalChars: 24 });
    const charCodes = [...hostChars.querySelectorAll("pre > code")];
    expect(charCodes[0].querySelector(".hljs-keyword")).not.toBeNull();
    expect(charCodes[1].querySelector(".hljs-keyword")).not.toBeNull();
    expect(charCodes[2].querySelector(".hljs-keyword")).toBeNull();
    expect(charCodes[2].textContent).toBe("const a = 1;");
  });
});

describe("MDX L1 解析、序列化与分屏预览", () => {
  it("mdx 模式下无损保留 Frontmatter、ESM、包裹型与嵌套组件、行内 JSX 与表达式", () => {
    const mdx = [
      "---",
      "title: Hello MDX",
      "date: 2026-12-24",
      "---",
      "",
      'import { Callout } from "./Callout";',
      "export const year = 2026;",
      "",
      "# 正文标题",
      "",
      "含行内 <Badge>Beta</Badge> 与 {year} 及 {/* 注释 */} 和公式 $x^2$ 以及代码 `{foo}`。",
      "",
      '<Callout type="tip">',
      "",
      "组件里的 **Markdown** 正文。",
      "",
      "</Callout>",
      "",
      "<Tabs>",
      '  <Tab title="A">',
      "    内容 A",
      "  </Tab>",
      "</Tabs>",
      "",
      "```mdx",
      'import Fake from "./Fake";',
      "<Fake />",
      "```",
    ].join("\n");

    const html = markdownToEditorHtml(mdx, { mdx: true });
    const root = parseFragment(html);
    const mdxBlocks = [...root.querySelectorAll('div[data-type="mdx-block"]')];
    expect(mdxBlocks.map((el) => el.getAttribute("data-kind"))).toEqual([
      "frontmatter",
      "esm",
      "jsx-open",
      "jsx-close",
      "jsx-block",
    ]);
    // 代码块里的 import 与 <Fake /> 必须保持在 pre > code 中
    expect(root.querySelector("pre > code")?.textContent).toContain('import Fake from "./Fake";');
    expect(root.querySelector("pre > code")?.textContent).toContain("<Fake />");

    // 行内 JSX / 表达式 / 注释与公式、行内代码共存
    const mdxInlines = [...root.querySelectorAll('span[data-type="mdx-inline"]')];
    expect(mdxInlines.map((el) => el.getAttribute("data-kind"))).toEqual([
      "jsx",
      "expression",
      "comment",
    ]);
    expect(mdxInlines.map((el) => decodeRawHtmlB64(el.getAttribute("data-raw-b64") || ""))).toEqual(
      ["<Badge>Beta</Badge>", "{year}", "{/* 注释 */}"],
    );
    expect(root.querySelector('span[data-type="math-inline"]')?.getAttribute("data-latex")).toBe(
      "x^2",
    );
    expect(root.querySelector("p > code")?.textContent).toBe("{foo}");

    // 序列化 round-trip 一致（通过 ProseMirror JSON 结构等价检验）
    const json: JSONContent = {
      type: "doc",
      content: [
        {
          type: "mdxBlock",
          attrs: {
            kind: "frontmatter",
            raw: decodeRawHtmlB64(mdxBlocks[0].getAttribute("data-raw-b64") || ""),
          },
        },
        {
          type: "mdxBlock",
          attrs: {
            kind: "esm",
            raw: decodeRawHtmlB64(mdxBlocks[1].getAttribute("data-raw-b64") || ""),
          },
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "含 " },
            { type: "mdxInline", attrs: { kind: "jsx", raw: "<Badge>Beta</Badge>" } },
            { type: "text", text: " 与 " },
            { type: "mdxInline", attrs: { kind: "expression", raw: "{year}" } },
          ],
        },
      ],
    };
    expect(editorJsonToMarkdown(json)).toBe(
      [
        "---",
        "title: Hello MDX",
        "date: 2026-12-24",
        "---",
        "",
        'import { Callout } from "./Callout";',
        "export const year = 2026;",
        "",
        "含 <Badge>Beta</Badge> 与 {year}",
        "",
      ].join("\n"),
    );
  });

  it("普通 .md 模式（默认 mdx: false）完全不启用 MDX 语法提取", () => {
    const src = '---\ntitle: not-fm\n---\n\nimport X from "./x"\n\n<Callout /> {year}';
    const html = markdownToEditorHtml(src);
    expect(html).not.toContain('data-type="mdx-block"');
    expect(html).not.toContain('data-type="mdx-inline"');
  });

  it("renderSplitPreview 在 mdx 模式下安全转义并包裹配对组件区域，保留行号锚点", () => {
    const mdx = [
      "---",
      "title: 预览测试",
      "---",
      "",
      '<Callout type="tip">',
      "",
      "组件内正文",
      "",
      "</Callout>",
      "",
      '<Evil onclick="alert(1)" />',
    ].join("\n");
    const { fragment, anchors } = renderSplitPreview(mdx, undefined, true, true);
    expect(fragment.querySelector(".mdx-preview-card")?.getAttribute("data-kind")).toBe(
      "frontmatter",
    );
    const region = fragment.querySelector(".mdx-ui-callout");
    expect(region?.getAttribute("data-component")).toBe("Callout");
    expect(region?.getAttribute("data-tone")).toBe("tip");
    expect(region?.textContent).toContain("组件内正文");
    expect(fragment.querySelector("Evil")).toBeNull();
    expect(fragment.querySelector("[onclick]")).toBeNull();
    expect(anchors.length).toBeGreaterThanOrEqual(2);
  });

  it("markdownToCleanHtml 在 mdx 模式下隐藏元信息/导入/注释并保留组件内 Markdown 正文", () => {
    const mdx = [
      "---",
      "title: 导出测试",
      "---",
      "",
      'import { A } from "./A";',
      "",
      "{/* 内部备注 */}",
      "",
      '<Callout type="note">',
      "",
      "## 子标题",
      "",
      "含 <Badge>新版</Badge> 和 {hidden} 的正文。",
      "",
      "</Callout>",
    ].join("\n");
    const clean = markdownToCleanHtml(mdx, { mdx: true });
    expect(clean).not.toContain("导出测试");
    expect(clean).not.toContain("import");
    expect(clean).not.toContain("内部备注");
    expect(clean).not.toContain("<Callout");
    expect(clean).not.toContain("{hidden}");
    expect(clean).toContain("子标题");
    expect(clean).toContain("含 新版 和  的正文。");
  });

  it("renderSplitPreview 在 mdx 模式下渲染 L2 内置组件与静态表达式，未知组件回退 L1 卡片", () => {
    const mdx = [
      "---",
      "title: L2 预览",
      "---",
      "",
      'export const mode = "MDX L2";',
      "",
      '状态 <Badge type="success">在线</Badge>，快捷键 <Kbd>Ctrl + K</Kbd>，模式 {mode}，标题 {frontmatter.title}。',
      "",
      '<Callout type="tip" title="提示标题">',
      "",
      "提示框内正文",
      "",
      "</Callout>",
      "",
      "<Tabs>",
      '  <Tab title="页签一">',
      "    面板一 **粗体**",
      "  </Tab>",
      '  <Tab title="页签二">',
      "    面板二",
      "  </Tab>",
      "</Tabs>",
      "",
      '<Card title="功能卡片" description="卡片描述" href="javascript:alert(1)" />',
      "",
      '<Details title="点击展开">',
      "  隐藏内容",
      "</Details>",
      "",
      "<CustomWidget />",
    ].join("\n");

    const { fragment } = renderSplitPreview(mdx, undefined, true, true);
    expect(fragment.querySelector('.mdx-ui-badge[data-tone="success"]')?.textContent).toBe("在线");
    expect(fragment.querySelector("kbd.mdx-ui-kbd")?.textContent).toBe("Ctrl + K");
    const resolved = [...fragment.querySelectorAll(".mdx-inline.is-resolved")].map(
      (el) => el.textContent,
    );
    expect(resolved).toEqual(["MDX L2", "L2 预览"]);

    const callout = fragment.querySelector('.mdx-ui-callout[data-tone="tip"]');
    expect(callout?.querySelector(".callout-head")?.textContent).toBe("提示标题");
    expect(callout?.textContent).toContain("提示框内正文");

    const tabs = fragment.querySelector(".mdx-ui-tabs");
    expect(tabs?.querySelectorAll(".mdx-ui-tab-btn")).toHaveLength(2);
    expect(tabs?.querySelectorAll(".mdx-ui-tab-panel")[0].textContent).toContain("面板一");
    expect(tabs?.querySelectorAll(".mdx-ui-tab-panel")[1].hasAttribute("hidden")).toBe(true);

    const card = fragment.querySelector(".mdx-ui-card");
    expect(card?.querySelector(".mdx-ui-card-title")?.textContent).toBe("功能卡片");
    expect(card?.querySelector(".mdx-ui-card-desc")?.textContent).toBe("卡片描述");
    expect(card?.querySelector("a")).toBeNull();

    const details = fragment.querySelector("details.mdx-ui-details");
    expect(details?.querySelector("summary")?.textContent).toBe("点击展开");
    expect(details?.textContent).toContain("隐藏内容");

    // 未知组件回退 L1 卡片
    const unknown = [...fragment.querySelectorAll(".mdx-preview-card")].find((el) =>
      el.textContent?.includes("CustomWidget"),
    );
    expect(unknown).toBeTruthy();
  });

  it("markdownToCleanHtml 在 mdxMode: 'publish' 下展开 Tabs 与 Details 并解析静态表达式", () => {
    const mdx = [
      "---",
      "title: 发布标题",
      "---",
      "",
      'export const mode = "发布态";',
      "",
      '含 <Badge type="info">标签</Badge>、<Kbd>Cmd+K</Kbd>、{mode} 与 {/* 备注 */}。',
      "",
      "<Tabs>",
      '  <Tab title="A">面板A</Tab>',
      '  <Tab title="B">面板B</Tab>',
      "</Tabs>",
      "",
      '<Details title="折叠">',
      "  内容",
      "</Details>",
      "",
      "<UnknownWrap>",
      "",
      "包裹正文",
      "",
      "</UnknownWrap>",
    ].join("\n");

    const html = markdownToCleanHtml(mdx, { mdx: true, mdxMode: "publish" });
    expect(html).not.toContain("发布标题");
    expect(html).not.toContain("export const");
    expect(html).not.toContain("备注");
    expect(html).not.toContain("<UnknownWrap");
    expect(html).not.toContain("mdx-preview-region");
    expect(html).toContain('class="mdx-ui-badge"');
    expect(html).toContain('class="mdx-ui-kbd"');
    expect(html).toContain("发布态");
    expect(html).not.toContain("is-resolved");
    expect(html).toContain('class="mdx-ui-tabs-static"');
    expect(html).toContain("面板A");
    expect(html).toContain("面板B");
    expect(html).not.toContain(" hidden");
    expect(html).toContain('class="mdx-ui-details-static"');
    expect(html).toContain("包裹正文");
  });

  it("分屏预览渲染 Steps 组件标题与步骤列表", () => {
    const mdx = ['<Steps title="部署步骤">', "", "1. 构建", "2. 发布", "", "</Steps>"].join("\n");
    const { fragment } = renderSplitPreview(mdx, undefined, true, true);
    const steps = fragment.querySelector(".mdx-ui-steps");
    expect(steps).not.toBeNull();
    expect(steps?.querySelector(".mdx-ui-steps-head")?.textContent).toBe("部署步骤");
    expect(steps?.querySelectorAll("ol > li").length).toBe(2);
  });

  it("分屏预览渲染 QRCode 卡片与紧凑模式，超长内容显示友好提示", () => {
    const mdx = [
      '<QRCode value="https://github.com/canvascat/better-editor" title="源码" description="扫码打开" />',
      "",
      '<QRCode value="https://example.com" />',
      "",
      `<QRCode value="${"a".repeat(600)}" />`,
    ].join("\n");
    const { fragment } = renderSplitPreview(mdx, undefined, true, true);
    const cards = fragment.querySelectorAll(".mdx-ui-qrcode");
    expect(cards).toHaveLength(3);
    expect(cards[0].classList.contains("is-card")).toBe(true);
    expect(cards[0].querySelector(".mdx-ui-qrcode-title")?.textContent).toBe("源码");
    expect(
      cards[0]
        .querySelector("img.mdx-ui-qrcode-img")
        ?.getAttribute("src")
        ?.startsWith("data:image/png;base64,"),
    ).toBe(true);
    expect(cards[1].classList.contains("is-compact")).toBe(true);
    expect(cards[1].querySelector("img.mdx-ui-qrcode-img")).not.toBeNull();
    expect(cards[2].querySelector(".mdx-ui-qrcode-error")?.textContent).toContain("过长");
  });
});
