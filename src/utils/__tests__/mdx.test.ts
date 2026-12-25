import { describe, expect, it } from "vite-plus/test";
import {
  extractFrontmatter,
  extractMdxInlineReadableText,
  extractMdxReadableText,
  findBalancedBraceEnd,
  findJsxTagEnd,
  pairMdxRegions,
  parseMdxBlockSummary,
  renderMdxPreviewHtml,
  scanMdxBlocks,
} from "../mdx";

describe("mdx 词法扫描与辅助工具", () => {
  it("提取文档最开头的 YAML Frontmatter 并忽略未闭合或非首行", () => {
    const fm = extractFrontmatter("---\ntitle: 你好 MDX\ndate: 2026-12-24\n---\n\n# 正文");
    expect(fm).not.toBeNull();
    expect(fm?.raw).toBe("---\ntitle: 你好 MDX\ndate: 2026-12-24\n---");
    expect(fm?.lineCount).toBe(4);

    // 支持 UTF-8 BOM 与 ... 结束符
    const bom = extractFrontmatter("\uFEFF---\ntitle: BOM\n...\n正文");
    expect(bom?.raw).toBe("\uFEFF---\ntitle: BOM\n...");
    expect(bom?.lineCount).toBe(3);

    // 未闭合或不在首行则返回 null
    expect(extractFrontmatter("---\ntitle: 没闭合\n# 标题")).toBeNull();
    expect(extractFrontmatter("\n---\ntitle: 不在首行\n---")).toBeNull();
  });

  it("平衡查找 JSX 大括号，跳过字符串、模板字面量、嵌套与注释", () => {
    const expr = "{ fn(() => ({ a: '}', b: `x${{ c: 1 }.c}` /* } */ })) }";
    expect(findBalancedBraceEnd(expr, 0, true)).toBe(expr.length - 1);
    expect(findBalancedBraceEnd("{ a: 1\n+ 2 }", 0, false)).toBe(-1);
    expect(findBalancedBraceEnd("{ a: 1\n+ 2 }", 0, true)).toBe(11);
    expect(findBalancedBraceEnd("{ unclosed", 0, true)).toBe(-1);
  });

  it("解析大写组件标签、成员组件与 Fragment，放行小写 HTML", () => {
    expect(findJsxTagEnd("<Callout type=\"tip\" data={{ x: '>' }}>", 0)).toEqual({
      end: 37,
      name: "Callout",
      kind: "open",
    });
    expect(findJsxTagEnd('<Tabs.Item label="A" />', 0)).toEqual({
      end: 22,
      name: "Tabs.Item",
      kind: "self",
    });
    expect(findJsxTagEnd("</Tabs.Item>", 0)).toEqual({
      end: 11,
      name: "Tabs.Item",
      kind: "close",
    });
    expect(findJsxTagEnd("<>", 0)).toEqual({ end: 1, name: "", kind: "open" });
    expect(findJsxTagEnd("</>", 0)).toEqual({ end: 2, name: "", kind: "close" });

    // 小写 HTML 一律返回 null
    expect(findJsxTagEnd("<div>", 0)).toBeNull();
    expect(findJsxTagEnd("<details open>", 0)).toBeNull();
    expect(findJsxTagEnd("</span>", 0)).toBeNull();
  });

  it("正确区分 ESM 声明与普通英文段落，合并连续无空行导入", () => {
    const src = [
      'import { Callout } from "./Callout";',
      'export const url = "https://example.com";',
      "",
      "Importantly, this is normal prose.",
      "",
      "export default function Demo() {",
      "  return <Badge />;",
      "}",
      "",
      "正文",
    ].join("\n");

    const spans = scanMdxBlocks(src);
    expect(spans.map((s) => s.kind)).toEqual(["esm", "esm"]);
    expect(spans[0].raw).toBe(
      'import { Callout } from "./Callout";\nexport const url = "https://example.com";',
    );
    expect(spans[1].raw).toBe("export default function Demo() {\n  return <Badge />;\n}");
  });

  it("处理自闭合、包裹 Markdown、缩进嵌套 JSX、表达式与注释", () => {
    const src = [
      "{/* 块级注释 */}",
      "",
      '<Banner title="Hello" />',
      "",
      '<Callout type="tip">',
      "",
      "普通 Markdown 正文",
      "",
      "</Callout>",
      "",
      "<Tabs>",
      '  <Tab title="A">',
      "    内容 A",
      "  </Tab>",
      "</Tabs>",
      "",
      "{year + 1}",
      "",
      "<Badge>Beta</Badge>",
      "",
      "@@BLUE_CODE_0@@",
    ].join("\n");

    const spans = scanMdxBlocks(src);
    expect(spans.map((s) => s.kind)).toEqual([
      "comment",
      "jsx-self",
      "jsx-open",
      "jsx-close",
      "jsx-block",
      "expression",
      "jsx-block",
    ]);
    expect(spans[2].raw).toBe('<Callout type="tip">');
    expect(spans[3].raw).toBe("</Callout>");
    expect(spans[4].raw).toContain('<Tab title="A">');
    expect(spans[6].raw).toBe("<Badge>Beta</Badge>");
  });

  it("栈式配对开闭组件区域并忽略未闭合标签", () => {
    const regions = pairMdxRegions([
      { kind: "jsx-open", raw: "<Outer>" },
      { kind: "jsx-open", raw: "<Inner>" },
      { kind: "jsx-close", raw: "</Inner>" },
      { kind: "jsx-open", raw: "<Dangling>" },
      { kind: "jsx-close", raw: "</Outer>" },
      { kind: "jsx-open", raw: "<Unclosed>" },
    ]);
    expect(regions).toEqual([
      { open: 1, close: 2, component: "Inner" },
      { open: 0, close: 4, component: "Outer" },
    ]);
  });

  it("生成易懂摘要、导出纯文本并安全转义预览 HTML", () => {
    expect(
      parseMdxBlockSummary("frontmatter", "---\ntitle: 测试文章\ndate: 2026-12-24\n---"),
    ).toEqual({
      badge: "文档属性",
      title: "测试文章",
      detail: "2026-12-24",
    });

    expect(extractMdxReadableText("frontmatter", "---\ntitle: X\n---")).toBe("");
    expect(extractMdxReadableText("esm", 'import X from "./X"')).toBe("");
    expect(extractMdxReadableText("jsx-open", "<Callout>")).toBe("");
    expect(extractMdxReadableText("jsx-block", "<Note>{/* 忽略 */}保留正文</Note>")).toBe(
      "保留正文",
    );
    expect(extractMdxInlineReadableText("jsx", "<Badge>Beta</Badge>")).toBe("Beta");
    expect(extractMdxInlineReadableText("jsx", "<Icon />")).toBe("");
    expect(extractMdxInlineReadableText("expression", "{user.name}")).toBe("");
    expect(extractMdxInlineReadableText("comment", "{/* x */}")).toBe("");

    const preview = renderMdxPreviewHtml("jsx-self", '<Evil onclick="alert(1)" />');
    expect(preview).not.toContain("<Evil");
    expect(preview).toContain("&lt;Evil /&gt;");
    expect(preview).toContain("onclick=&quot;alert(1)&quot;");
  });

  it("Callout 嵌套 Tabs、Card、多行 QRCode 及反引号同名标签时保持配对且不吞并子组件", () => {
    const mdx = [
      '<Callout type="tip" title="提示">',
      "",
      "保留外层 **`<Callout>`** 标签。",
      "",
      "<Tabs>",
      '  <Tab title="A">面板A</Tab>',
      '  <Tab title="B">面板B</Tab>',
      "</Tabs>",
      "",
      '<Card title="内嵌卡片" description="说明" />',
      "",
      "<QRCode",
      '  value="https://github.com/canvascat/better-editor"',
      '  title="扫码"',
      "/>",
      "",
      "</Callout>",
    ].join("\n");

    const spans = scanMdxBlocks(mdx);
    expect(spans.map((s) => s.kind)).toEqual([
      "jsx-open",
      "jsx-block",
      "jsx-self",
      "jsx-self",
      "jsx-close",
    ]);
    expect(spans[0].raw).toBe('<Callout type="tip" title="提示">');
    expect(spans[1].raw).toContain("<Tabs>");
    expect(spans[2].raw).toContain("<Card");
    expect(spans[3].raw).toContain("<QRCode");
    expect(spans[4].raw).toBe("</Callout>");
  });
});
