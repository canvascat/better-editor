import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createBlueEditor } from "../createEditor";
import { insertMdxComponent, insertMdxSource, type MdxComponentId } from "../mdxInsert";
import { SlashMenuController } from "../slash";
import { applyCnTypographyToEditor } from "../../services/typography";
import { WELCOME_MD, WELCOME_MDX } from "../../ui/welcome";

let cleanup: Array<() => void> = [];

function mountEditor(isMdx = true) {
  const host = document.createElement("div");
  const scroll = document.createElement("div");
  const slash = document.createElement("div");
  const tableBar = document.createElement("div");
  const bubbleBar = document.createElement("div");
  document.body.append(scroll, slash, tableBar, bubbleBar);
  scroll.append(host);

  let docPath: string | null = isMdx ? "/docs/guide.mdx" : "/docs/guide.md";
  const blueEd = createBlueEditor({
    element: host,
    scrollContainer: scroll,
    slashMenuEl: slash,
    tableBarEl: tableBar,
    bubbleBarEl: bubbleBar,
    getDocPath: () => docPath,
    getTabId: () => "tab-1",
    isMdx: () => isMdx,
    isTypewriter: () => false,
    isFocusMode: () => false,
    onChange: () => {},
    onSelectionChange: () => {},
    onOpenCard: () => {},
    onOpenLink: () => {},
    onToast: () => {},
  });

  cleanup.push(() => {
    blueEd.destroy();
    scroll.remove();
    slash.remove();
    tableBar.remove();
    bubbleBar.remove();
    document.querySelectorAll(".mdx-inline-popover").forEach((el) => el.remove());
  });

  return {
    blueEd,
    host,
    setDocPath(next: string | null) {
      docPath = next;
    },
  };
}

afterEach(() => {
  cleanup.forEach((fn) => fn());
  cleanup = [];
});

describe("MDX 编辑器节点与组件区域", () => {
  it("挂载 mdx 文档并绘制配对组件区域，修改正文后保存保持结构无损", () => {
    const { blueEd, host } = mountEditor(true);
    const mdx = [
      "---",
      "title: 组件指南",
      "date: 2026-12-24",
      "---",
      "",
      'import { Callout } from "./Callout";',
      "",
      '<Callout type="tip">',
      "",
      "内部正文",
      "",
      "</Callout>",
      "",
      "行内组件 <Badge>Beta</Badge> 与 {year}。",
      "",
    ].join("\n");

    blueEd.setMarkdown(mdx);

    const blocks = [...host.querySelectorAll<HTMLElement>(".mdx-block")];
    expect(blocks.map((el) => el.dataset.kind)).toEqual([
      "frontmatter",
      "esm",
      "jsx-open",
      "jsx-close",
    ]);
    // 配对组件中间的段落应获得 .blue-mdx-callout-body 装饰
    const regionPara = host.querySelector("p.blue-mdx-callout-body");
    expect(regionPara?.textContent).toBe("内部正文");
    expect(regionPara?.getAttribute("data-tone")).toBe("tip");

    // 确认行内胶囊已渲染（<Badge> 渲染为徽章，{year} 无静态声明保持胶囊）
    const inlines = [...host.querySelectorAll<HTMLElement>(".mdx-inline")];
    expect(inlines.map((el) => el.dataset.kind)).toEqual(["jsx", "expression"]);
    expect(inlines[0].classList.contains("mdx-ui-badge")).toBe(true);

    // 修改组件内正文并序列化回 Markdown
    const paraPos = (() => {
      let found = -1;
      blueEd.editor.state.doc.descendants((node, pos) => {
        if (node.type.name === "paragraph" && node.textContent === "内部正文") {
          found = pos + 1;
          return false;
        }
      });
      return found;
    })();
    expect(paraPos).toBeGreaterThan(0);
    blueEd.editor.view.dispatch(blueEd.editor.state.tr.insertText("新", paraPos));

    expect(blueEd.getMarkdown()).toBe(mdx.replace("内部正文", "新内部正文"));
  });

  it("MdxBlock 支持点击编辑、提交修改、撤销以及留空删除", () => {
    const { blueEd, host } = mountEditor(true);
    const mdx = "---\ntitle: 旧标题\n---\n\n正文\n";
    blueEd.setMarkdown(mdx);

    const block = host.querySelector<HTMLElement>(".mdx-block")!;
    const editBtn = block.querySelector<HTMLButtonElement>(".mdx-edit-btn")!;
    editBtn.click();

    const textarea = block.querySelector<HTMLTextAreaElement>("textarea.mdx-source")!;
    expect(textarea.value).toBe("---\ntitle: 旧标题\n---");
    textarea.value = "---\ntitle: 新标题\n---";
    block.querySelector<HTMLButtonElement>(".mdx-save")!.click();

    expect(blueEd.getMarkdown()).toBe("---\ntitle: 新标题\n---\n\n正文\n");

    // 支持一步撤销
    blueEd.editor.commands.undo();
    expect(blueEd.getMarkdown()).toBe(mdx);

    // 留空保存移除块
    host.querySelector<HTMLButtonElement>(".mdx-block .mdx-edit-btn")!.click();
    const textarea2 = host.querySelector<HTMLTextAreaElement>(".mdx-block textarea.mdx-source")!;
    textarea2.value = "   ";
    host.querySelector<HTMLButtonElement>(".mdx-block .mdx-save")!.click();
    expect(host.querySelector(".mdx-block")).toBeNull();
    expect(blueEd.getMarkdown()).toBe("正文\n");
  });

  it("MdxInline 支持点击浮层编辑与留空删除", () => {
    const { blueEd, host } = mountEditor(true);
    blueEd.setMarkdown("版本 <Badge>v1</Badge> 发布。\n");

    const capsule = host.querySelector<HTMLElement>(".mdx-inline")!;
    capsule.click();
    const popover = document.querySelector<HTMLElement>(".mdx-inline-popover")!;
    expect(popover.hidden).toBe(false);

    const input = popover.querySelector<HTMLTextAreaElement>(".mdx-inline-popover-input")!;
    expect(input.value).toBe("<Badge>v1</Badge>");
    input.value = "<Badge>v2</Badge>";
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }),
    );

    expect(blueEd.getMarkdown()).toBe("版本 <Badge>v2</Badge> 发布。\n");

    // 再次点击留空保存则移除该行内节点
    host.querySelector<HTMLElement>(".mdx-inline")!.click();
    const input2 = popover.querySelector<HTMLTextAreaElement>(".mdx-inline-popover-input")!;
    input2.value = "";
    input2.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true }),
    );

    expect(host.querySelector(".mdx-inline")).toBeNull();
    // 连续两个空格在保存时按既有序列化规则写为实体，保证重开后不塌陷
    expect(blueEd.getMarkdown()).toBe("版本&#32;&#32;发布。\n");
  });

  it("中文排版整理跳过 MDX 块与行内节点，只修正组件内普通中文段落", () => {
    const { blueEd } = mountEditor(true);
    const mdx = [
      "---",
      "title: 测试mdx标题",
      "---",
      "",
      'import Foo from "./foo";',
      "",
      "含github的<Badge>test中文</Badge>正文。",
      "",
    ].join("\n");
    blueEd.setMarkdown(mdx);

    const count = applyCnTypographyToEditor(blueEd.editor);
    expect(count).toBeGreaterThan(0);
    const out = blueEd.getMarkdown();
    // Frontmatter、import、行内组件保持原样
    expect(out).toContain("title: 测试mdx标题");
    expect(out).toContain('import Foo from "./foo";');
    expect(out).toContain("<Badge>test中文</Badge>");
    // 普通正文中的 github 应被修正为 GitHub 且补空格
    expect(out).toContain("含 GitHub 的<Badge>test中文</Badge>正文。");
  });

  it("欢迎体验文档保持纯 Markdown，独立 MDX 示例文档正确渲染 L2 内置组件并无损回写", () => {
    const mdEnv = mountEditor(false);
    mdEnv.blueEd.setMarkdown(WELCOME_MD);
    expect(mdEnv.host.querySelector(".mdx-block")).toBeNull();
    expect(mdEnv.host.querySelector(".mdx-inline")).toBeNull();

    const { blueEd, host } = mountEditor(true);
    blueEd.setMarkdown(WELCOME_MDX);

    const blocks = [...host.querySelectorAll<HTMLElement>(".mdx-block")];
    expect(blocks.map((el) => el.dataset.kind)).toEqual([
      "frontmatter",
      "esm",
      "comment",
      "jsx-open",
      "jsx-close",
      "jsx-block",
      "jsx-self",
      "jsx-block",
      "jsx-open",
      "jsx-close",
      "jsx-self",
    ]);

    // L2 行内组件与静态表达式解析
    expect(host.querySelector('.mdx-ui-badge[data-tone="success"]')?.textContent).toBe("MDX");
    expect(host.querySelector(".mdx-ui-kbd")?.textContent).toBe("Ctrl + K");
    expect(host.querySelector(".mdx-inline.is-resolved")?.textContent).toBe("MDX L2");

    // L2 包裹型 Callout 提示框
    const calloutPara = host.querySelector("p.blue-mdx-callout-body");
    expect(calloutPara?.textContent).toContain("加粗文字");
    expect(calloutPara?.getAttribute("data-tone")).toBe("tip");

    // L2 Tabs 可真实点击切换且不改动文档源码
    const tabBtns = [...host.querySelectorAll<HTMLButtonElement>(".mdx-ui-tab-btn")];
    const tabPanels = [...host.querySelectorAll<HTMLElement>(".mdx-ui-tab-panel")];
    expect(tabBtns).toHaveLength(3);
    expect(tabPanels[0].hidden).toBe(false);
    expect(tabPanels[1].hidden).toBe(true);
    tabBtns[1].click();
    expect(tabPanels[0].hidden).toBe(true);
    expect(tabPanels[1].hidden).toBe(false);

    // L2 Card、Details、Steps 与 QRCode
    expect(host.querySelector(".mdx-ui-card-title")?.textContent).toBe("内置组件卡片");
    expect(host.querySelector("details.mdx-ui-details > summary")?.textContent).toBe(
      "点击展开折叠面板",
    );
    expect(host.querySelector(".mdx-ui-steps-head")?.textContent).toBe("三步上手 MDX 写作");
    expect(host.querySelector(".mdx-ui-qrcode.is-card .mdx-ui-qrcode-title")?.textContent).toBe(
      "扫码查看项目源码",
    );
    expect(
      host
        .querySelector<HTMLImageElement>(".mdx-ui-qrcode-img")
        ?.getAttribute("src")
        ?.startsWith("data:image/png;base64,"),
    ).toBe(true);

    // 序列化回写完整保留关键 MDX 结构
    const saved = blueEd.getMarkdown();
    expect(saved).toContain("tags: [MDX, 组件, 示例]");
    expect(saved).toContain(
      'import { Callout, Tabs, Tab, Card, Details, Steps, Badge, Kbd } from "./components";',
    );
    expect(saved).toContain('export const mode = "MDX L2";');
    expect(saved).toContain(
      "{/* 这条注释只在写作时可见，一稿多发、导出 Word 和打印时会自动隐藏 */}",
    );
    expect(saved).toContain('<Badge type="success">MDX</Badge>');
    expect(saved).toContain("<Kbd>Ctrl + K</Kbd>");
    expect(saved).toContain("{mode}");
    expect(saved).toContain('<Callout type="tip" title="组件内照常所见即所得">');
    expect(saved).toContain("</Callout>");
    expect(saved).toContain('  <Tab title="本地写作">');
    expect(saved).toContain('<Card title="内置组件卡片"');
    expect(saved).toContain('<Details title="点击展开折叠面板">');
    expect(saved).toContain('<Steps title="三步上手 MDX 写作">');
    expect(saved).toContain("</Steps>");
    expect(saved).toContain("<QRCode");
    expect(saved).toContain('title="扫码查看项目源码"');
  });

  it("修改顶部 export const 后正文静态表达式实时联动更新且保存仍保留原表达式", () => {
    const { blueEd, host } = mountEditor(true);
    const mdx = 'export const mode = "旧值";\n\n当前模式：{mode}\n';
    blueEd.setMarkdown(mdx);

    expect(host.querySelector(".mdx-inline.is-resolved")?.textContent).toBe("旧值");

    const esmPos = (() => {
      let pos = -1;
      blueEd.editor.state.doc.descendants((node, p) => {
        if (node.type.name === "mdxBlock" && node.attrs.kind === "esm") {
          pos = p;
          return false;
        }
      });
      return pos;
    })();
    expect(esmPos).toBeGreaterThanOrEqual(0);
    const node = blueEd.editor.state.doc.nodeAt(esmPos)!;
    blueEd.editor.view.dispatch(
      blueEd.editor.state.tr.setNodeMarkup(esmPos, undefined, {
        ...node.attrs,
        raw: 'export const mode = "新值";',
      }),
    );

    expect(host.querySelector(".mdx-inline.is-resolved")?.textContent).toBe("新值");
    expect(blueEd.getMarkdown()).toBe('export const mode = "新值";\n\n当前模式：{mode}\n');
  });

  it("MdxBlock 进入源码编辑时移除 contenteditable 并保持焦点，退出后恢复", () => {
    const { blueEd, host } = mountEditor(true);
    const mdx = '<Card title="标题">\n  内容\n</Card>\n';
    blueEd.setMarkdown(mdx);

    const block = host.querySelector<HTMLElement>(".mdx-block")!;
    expect(block.getAttribute("contenteditable")).toBe("false");

    // 1. 通过点击「编辑」按钮进入
    block.querySelector<HTMLButtonElement>(".mdx-edit-btn")!.click();
    const textarea1 = block.querySelector<HTMLTextAreaElement>("textarea.mdx-source")!;
    expect(block.classList.contains("is-editing")).toBe(true);
    expect(block.hasAttribute("contenteditable")).toBe(false);
    expect(document.activeElement).toBe(textarea1);
    expect(textarea1.selectionStart).toBe(textarea1.value.length);
    expect(textarea1.selectionEnd).toBe(textarea1.value.length);

    // 取消后恢复 contenteditable="false"
    block.querySelector<HTMLButtonElement>(".mdx-cancel")!.click();
    expect(block.classList.contains("is-editing")).toBe(false);
    expect(block.getAttribute("contenteditable")).toBe("false");

    // 2. 通过双击预览区进入
    const preview = block.querySelector<HTMLElement>(".mdx-block-preview")!;
    preview.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
    const textarea2 = block.querySelector<HTMLTextAreaElement>("textarea.mdx-source")!;
    expect(block.classList.contains("is-editing")).toBe(true);
    expect(block.hasAttribute("contenteditable")).toBe(false);
    expect(document.activeElement).toBe(textarea2);

    // 保存后恢复 contenteditable="false"
    block.querySelector<HTMLButtonElement>(".mdx-save")!.click();
    expect(block.classList.contains("is-editing")).toBe(false);
    expect(block.getAttribute("contenteditable")).toBe("false");
  });

  it("insertMdxComponent 支持插入全部块级与行内组件，并支持包裹选中文字及禁止表格内插入块级组件", () => {
    const { blueEd, host } = mountEditor(true);
    const { editor } = blueEd;
    vi.spyOn(editor.view, "coordsAtPos").mockReturnValue({
      top: 100,
      bottom: 120,
      left: 100,
      right: 120,
    });

    const blockCases: Array<[MdxComponentId, string]> = [
      ["callout", '<Callout type="tip" title="提示">'],
      ["tabs", "<Tabs>"],
      ["card", '<Card title="卡片标题" description="在这里填写卡片简介说明。" />'],
      ["details", '<Details title="点击展开详情">'],
      ["steps", '<Steps title="操作步骤">'],
      ["qrcode", "<QRCode"],
    ];
    const prevGetRect = Object.getOwnPropertyDescriptor(Range.prototype, "getBoundingClientRect");
    Object.defineProperty(Range.prototype, "getBoundingClientRect", {
      configurable: true,
      value: () => ({
        x: 100,
        y: 100,
        top: 100,
        left: 100,
        right: 140,
        bottom: 120,
        width: 40,
        height: 20,
        toJSON: () => ({}),
      }),
    });
    try {
      for (const [id, expected] of blockCases) {
        blueEd.setMarkdown("\n");
        expect(insertMdxComponent(editor, id)).toBe(true);
        expect(blueEd.getMarkdown()).toContain(expected);
      }

      // mdx-block 插入后自动进入源码编辑态
      blueEd.setMarkdown("\n");
      expect(insertMdxComponent(editor, "mdx-block")).toBe(true);
      const editingBlock = host.querySelector<HTMLElement>(".mdx-block.is-editing");
      expect(editingBlock).not.toBeNull();
      expect(
        editingBlock?.querySelector<HTMLTextAreaElement>("textarea.mdx-source")?.value,
      ).toContain("<Component>");
      editingBlock?.querySelector<HTMLButtonElement>(".mdx-cancel")?.click();

      // 行内组件：空选区插默认值
      blueEd.setMarkdown("前缀 \n");
      editor.commands.setTextSelection(4);
      expect(insertMdxComponent(editor, "badge")).toBe(true);
      expect(blueEd.getMarkdown()).toContain('<Badge type="info">标签</Badge>');

      // 行内组件：选中单行文字直接包裹
      blueEd.setMarkdown("按下 Ctrl+S 保存。\n");
      editor.commands.setTextSelection({ from: 4, to: 10 });
      expect(insertMdxComponent(editor, "kbd")).toBe(true);
      expect(blueEd.getMarkdown()).toContain("<Kbd>Ctrl+S</Kbd>");

      blueEd.setMarkdown("版本 version 发布。\n");
      editor.commands.setTextSelection({ from: 4, to: 11 });
      expect(insertMdxComponent(editor, "expr")).toBe(true);
      expect(blueEd.getMarkdown()).toContain("{version}");

      // 表格单元格内禁止插入块级组件，但允许行内组件
      blueEd.setMarkdown("| A | B |\n| --- | --- |\n| 1 | 2 |\n");
      const cellPos = (() => {
        let found = -1;
        editor.state.doc.descendants((node, pos) => {
          if (node.type.name === "paragraph" && node.textContent === "1") {
            found = pos + 1;
            return false;
          }
        });
        return found;
      })();
      expect(cellPos).toBeGreaterThan(0);
      editor.commands.setTextSelection(cellPos);
      const onToast = vi.fn();
      expect(insertMdxComponent(editor, "tabs", undefined, { onToast })).toBe(false);
      expect(onToast).toHaveBeenCalledWith("表格单元格里不能插入块级组件，请先移出表格");
      expect(insertMdxComponent(editor, "badge")).toBe(true);
      expect(blueEd.getMarkdown()).toContain('<Badge type="info">标签</Badge>');

      // 源码模式插入工具支持包裹选区和补齐空行
      const ta = document.createElement("textarea");
      ta.value = "hello world";
      insertMdxSource(ta, "badge", 6, 11);
      expect(ta.value).toBe('hello <Badge type="info">world</Badge>');
      ta.value = "正文";
      insertMdxSource(ta, "card", 2, 2);
      expect(ta.value).toBe(
        '正文\n\n<Card title="卡片标题" description="在这里填写卡片简介说明。" />',
      );
    } finally {
      if (prevGetRect) Object.defineProperty(Range.prototype, "getBoundingClientRect", prevGetRect);
      else Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
    }
  });

  it("斜杠菜单仅在 mdx 模式下展示 MDX 组件项，并支持 /tabs /callout /badge 快速插入", () => {
    const mdEnv = mountEditor(false);
    const mdMenu = document.createElement("div");
    const mdSlash = new SlashMenuController(mdMenu, mdEnv.blueEd.editor, () => false);
    mdEnv.blueEd.setMarkdown("/mdx");
    mdEnv.blueEd.editor.commands.setTextSelection(mdEnv.blueEd.editor.state.doc.content.size - 1);
    mdSlash.update();
    expect(mdSlash.isOpen()).toBe(false);

    const mdxEnv = mountEditor(true);
    vi.spyOn(mdxEnv.blueEd.editor.view, "coordsAtPos").mockReturnValue({
      top: 100,
      bottom: 120,
      left: 100,
      right: 120,
    });
    const mdxMenu = document.createElement("div");
    document.body.append(mdxMenu);
    const mdxSlash = new SlashMenuController(mdxMenu, mdxEnv.blueEd.editor, () => true);

    const pickByQuery = (query: string, arrowDown = 0) => {
      mdxEnv.blueEd.setMarkdown(query);
      mdxEnv.blueEd.editor.commands.setTextSelection(
        mdxEnv.blueEd.editor.state.doc.content.size - 1,
      );
      mdxSlash.update();
      expect(mdxSlash.isOpen()).toBe(true);
      for (let i = 0; i < arrowDown; i++) {
        mdxSlash.handleKeyDown(
          new KeyboardEvent("keydown", { key: "ArrowDown", cancelable: true }),
        );
      }
      mdxSlash.handleKeyDown(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
    };

    const prevScroll = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value: () => {},
    });
    try {
      pickByQuery("/tabs");
      expect(mdxEnv.blueEd.getMarkdown()).toContain("<Tabs>");
      expect(mdxEnv.blueEd.getMarkdown()).toContain('  <Tab title="标签一">');

      pickByQuery("/callout", 1);
      expect(mdxEnv.blueEd.getMarkdown()).toContain('<Callout type="tip" title="提示">');
      expect(mdxEnv.blueEd.getMarkdown()).toContain("</Callout>");

      pickByQuery("/badge");
      expect(mdxEnv.blueEd.getMarkdown()).toContain('<Badge type="info">标签</Badge>');

      pickByQuery("/qrcode");
      expect(mdxEnv.blueEd.getMarkdown()).toContain("<QRCode");
      expect(mdxEnv.host.querySelector(".mdx-ui-qrcode-img")).not.toBeNull();
    } finally {
      if (prevScroll) Object.defineProperty(Element.prototype, "scrollIntoView", prevScroll);
      else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
      mdxMenu.remove();
    }
  });

  it("CSS 重置 Callout 与 Card 包裹区内嵌节点的 border-radius，避免背景出现圆角缺口", () => {
    const css = readFileSync("src/styles/app.css", "utf8");
    expect(css).toMatch(/\.ProseMirror\s+\.blue-mdx-callout-body\s*\{[^}]*border-radius:\s*0;/);
    expect(css).toMatch(/\.ProseMirror\s+\.blue-mdx-card-body\s*\{[^}]*border-radius:\s*0;/);
  });

  it("销毁编辑器时清理失焦延迟定时器，避免环境卸载后抛出异常", () => {
    vi.useFakeTimers();
    try {
      const { blueEd } = mountEditor(true);
      const bubbleBar = document.querySelector<HTMLElement>("body > div:last-of-type")!;
      const containsSpy = vi.spyOn(bubbleBar, "contains");

      blueEd.editor.view.dom.dispatchEvent(new FocusEvent("blur"));
      blueEd.destroy();
      cleanup = [];

      expect(() => vi.advanceTimersByTime(200)).not.toThrow();
      expect(containsSpy).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
