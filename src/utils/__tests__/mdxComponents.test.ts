import { describe, expect, it } from "vite-plus/test";
import {
  collectStaticMdxVars,
  dedentText,
  isBuiltinCloseTag,
  isBuiltinSteps,
  parseBuiltinCallout,
  parseBuiltinCard,
  parseBuiltinDetails,
  parseBuiltinInline,
  parseBuiltinQrCode,
  parseBuiltinRegionStyle,
  parseBuiltinTabs,
  parseFrontmatterVars,
  parseJsxProps,
  parseStaticExports,
  resolveStaticExpression,
} from "../mdxComponents";

describe("MDX L2 静态属性与内置组件解析", () => {
  it("dedentText 剥离公共前导缩进并保留相对缩进", () => {
    const raw = "\n    第一行\n      缩进行\n\n    第二行\n  ";
    expect(dedentText(raw)).toBe("第一行\n  缩进行\n\n第二行");
  });

  it("parseJsxProps 只提取静态字面量并忽略动态表达式", () => {
    const props = parseJsxProps(
      `<Tabs items={["甲", '乙']} defaultIndex={1} compact disabled={false} onClick={() => {}} />`,
    );
    expect(props).toEqual({
      items: ["甲", "乙"],
      defaultIndex: 1,
      compact: true,
      disabled: false,
    });
  });

  it("静态提取 export const 与 Frontmatter 并安全解析简单路径", () => {
    const fm = parseFrontmatterVars('---\ntitle: "示例文章"\ncount: 42\ntags: [a, b]\n---');
    const esm = parseStaticExports('export const mode = "MDX L2";\nexport const fn = () => 1;');
    const vars = collectStaticMdxVars([
      { kind: "frontmatter", raw: '---\ntitle: "示例文章"\n---' },
      { kind: "esm", raw: 'export const mode = "MDX L2";\nexport const ver = 2;' },
    ]);
    expect(fm).toEqual({ "frontmatter.title": "示例文章", "frontmatter.count": "42" });
    expect(esm).toEqual({ mode: "MDX L2" });
    expect(resolveStaticExpression("{mode}", vars)).toBe("MDX L2");
    expect(resolveStaticExpression("{ver}", vars)).toBe("2");
    expect(resolveStaticExpression("{frontmatter.title}", vars)).toBe("示例文章");
    expect(resolveStaticExpression("{a + b}", vars)).toBeNull();
    expect(resolveStaticExpression("{alert(1)}", vars)).toBeNull();
  });

  it("识别 Callout、Card、Details、Steps 与闭合标签", () => {
    expect(parseBuiltinCallout('<Callout type="tip" title="小贴士">')).toEqual({
      tone: "tip",
      title: "小贴士",
    });
    expect(parseBuiltinCallout("<Warning>注意内容</Warning>")).toEqual({
      tone: "warning",
      title: "注意",
      body: "注意内容",
    });
    expect(
      parseBuiltinCallout('<Callout type="tip" title="含代码">外层 `<Callout>` 标签</Callout>'),
    ).toEqual({
      tone: "tip",
      title: "含代码",
      body: "外层 `<Callout>` 标签",
    });
    expect(
      parseBuiltinCard('<Card title="安全链接" href="javascript:alert(1)" />', "jsx-self"),
    ).toEqual({
      title: "安全链接",
      description: undefined,
      href: undefined,
      icon: undefined,
      body: undefined,
    });
    expect(
      parseBuiltinCard(
        '<Card title="文档" description="简介" href="https://example.com" />',
        "jsx-self",
      ),
    ).toEqual({
      title: "文档",
      description: "简介",
      href: "https://example.com",
      icon: undefined,
      body: undefined,
    });
    expect(parseBuiltinDetails('<Details title="展开" open>\n  内部\n</Details>')).toEqual({
      summary: "展开",
      open: true,
      body: "内部",
    });
    expect(isBuiltinSteps("<Steps>")).toBe(true);
    expect(isBuiltinCloseTag("</Callout>")).toBe(true);
    expect(isBuiltinCloseTag("</Unknown>")).toBe(false);
    expect(parseBuiltinRegionStyle('<Card title="包裹卡片">')).toEqual({
      kind: "card",
      title: "包裹卡片",
      description: undefined,
      href: undefined,
      icon: undefined,
    });
  });

  it("解析 Tabs 及其直接子级 Tab 面板并执行 dedentText", () => {
    const raw = [
      '<Tabs defaultValue="split">',
      '  <Tab title="本地写作" value="local">',
      "    本地说明",
      "  </Tab>",
      '  <Tab title="分屏预览" value="split">',
      "    预览说明",
      "  </Tab>",
      "</Tabs>",
    ].join("\n");
    expect(parseBuiltinTabs(raw)).toEqual({
      defaultIndex: 1,
      tabs: [
        { title: "本地写作", value: "local", body: "本地说明" },
        { title: "分屏预览", value: "split", body: "预览说明" },
      ],
    });
  });

  it("解析行内 Badge / Tag / Kbd 组件", () => {
    expect(parseBuiltinInline('<Badge type="success">Beta</Badge>')).toEqual({
      kind: "badge",
      text: "Beta",
      tone: "success",
    });
    expect(parseBuiltinInline('<Tag color="purple">新特性</Tag>')).toEqual({
      kind: "badge",
      text: "新特性",
      tone: "purple",
    });
    expect(parseBuiltinInline("<Kbd>Ctrl + K</Kbd>")).toEqual({
      kind: "kbd",
      text: "Ctrl + K",
    });
    expect(parseBuiltinInline("<Badge />")).toBeNull();
    expect(parseBuiltinInline("<Unknown>x</Unknown>")).toBeNull();
  });

  it("解析 QRCode 组件（自闭合卡片/紧凑、块级子文本、安全颜色与尺寸钳制）", () => {
    expect(
      parseBuiltinQrCode(
        '<QRCode value="https://github.com/canvascat/better-editor" title="源码" description="扫码访问" size={140} color="#0f172a" bg="#fff" ecc="q" />',
        "jsx-self",
      ),
    ).toEqual({
      value: "https://github.com/canvascat/better-editor",
      title: "源码",
      description: "扫码访问",
      size: 140,
      color: "#0f172a",
      bg: "#fff",
      ecc: "Q",
    });

    // 别名兼容与危险颜色/越界尺寸过滤
    expect(
      parseBuiltinQrCode(
        '<QRCode url="https://example.com" size={999} color="red;url(x)" />',
        "jsx-self",
      ),
    ).toEqual({
      value: "https://example.com",
      title: undefined,
      description: undefined,
      size: 280,
      color: "#111827",
      bg: "#ffffff",
      ecc: "M",
    });

    // 块级子文本作为说明文字
    expect(
      parseBuiltinQrCode('<QRCode value="hello">  扫码查看说明  </QRCode>', "jsx-block"),
    ).toEqual({
      value: "hello",
      title: undefined,
      description: "扫码查看说明",
      size: 132,
      color: "#111827",
      bg: "#ffffff",
      ecc: "M",
    });

    expect(parseBuiltinQrCode("<QRCode />", "jsx-self")).toBeNull();
    expect(parseBuiltinQrCode('<QRCode value="" />', "jsx-self")).toBeNull();
  });
});
