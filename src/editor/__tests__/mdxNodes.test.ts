import { afterEach, describe, expect, it } from "vite-plus/test";
import { createBlueEditor } from "../createEditor";
import { applyCnTypographyToEditor } from "../../services/typography";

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
    // 配对组件中间的段落应获得 .blue-mdx-region 装饰
    const regionPara = host.querySelector("p.blue-mdx-region");
    expect(regionPara?.textContent).toBe("内部正文");

    // 确认行内胶囊已渲染
    const inlines = [...host.querySelectorAll<HTMLElement>(".mdx-inline")];
    expect(inlines.map((el) => el.dataset.kind)).toEqual(["jsx", "expression"]);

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
});
