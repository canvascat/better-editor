import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createBlueEditor } from "../createEditor";
import { markdownToEditorHtml } from "../../services/markdown";
import { buildPrintHtml } from "../../services/publish";

const cleanups: (() => void)[] = [];

afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

describe("表格换行、沉浸滚动条、左键防误删与打印对齐", () => {
  it("表格悬浮条只响应鼠标左键，右键和中键点击删行/删列/删表不会误删", () => {
    const scroll = document.createElement("div");
    const host = document.createElement("div");
    const slash = document.createElement("div");
    const tableBar = document.createElement("div");
    const bubbleBar = document.createElement("div");
    scroll.append(host);
    document.body.append(scroll, slash, tableBar, bubbleBar);

    const handle = createBlueEditor({
      element: host,
      scrollContainer: scroll,
      slashMenuEl: slash,
      tableBarEl: tableBar,
      bubbleBarEl: bubbleBar,
      getDocPath: () => null,
      isTypewriter: () => false,
      isFocusMode: () => false,
      onChange: vi.fn(),
      onSelectionChange: vi.fn(),
      onOpenCard: vi.fn(),
      onOpenLink: vi.fn(),
      onToast: vi.fn(),
    });
    cleanups.push(() => {
      handle.editor.destroy();
      scroll.remove();
      slash.remove();
      tableBar.remove();
      bubbleBar.remove();
    });

    handle.editor.commands.setContent(
      markdownToEditorHtml("| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |"),
    );
    handle.editor.commands.setTextSelection(5);
    const before = handle.editor.state.doc.toJSON();

    const delRow = tableBar.querySelector('button[title="删除当前行"]')!;
    const delCol = tableBar.querySelector('button[title="删除当前列"]')!;
    const delTable = tableBar.querySelector('button[title="删除整个表格"]')!;

    for (const button of [1, 2]) {
      delRow.dispatchEvent(
        new MouseEvent("mousedown", { button, bubbles: true, cancelable: true }),
      );
      delCol.dispatchEvent(
        new MouseEvent("mousedown", { button, bubbles: true, cancelable: true }),
      );
      delTable.dispatchEvent(
        new MouseEvent("mousedown", { button, bubbles: true, cancelable: true }),
      );
      delTable.dispatchEvent(
        new MouseEvent("mousedown", { button, bubbles: true, cancelable: true }),
      );
    }

    expect(handle.editor.state.doc.toJSON()).toEqual(before);
    expect(delTable.classList.contains("confirming")).toBe(false);
  });

  it("打印 / PDF 导出保留表格单元格居中与右对齐样式", async () => {
    const md = "| 左 | 中 | 右 |\n| :--- | :---: | ---: |\n| a | b | c |";
    const html = await buildPrintHtml("表格对齐", md, null, null, false);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const cells = [...doc.querySelectorAll("tbody td")];
    expect(cells[1]?.getAttribute("style")).toContain("text-align: center");
    expect(cells[2]?.getAttribute("style")).toContain("text-align: right");
  });

  it("app.css 包含常规 2～6 列表格自动换行与沉浸模式横向滚动条规则", () => {
    const css = readFileSync("src/styles/app.css", "utf8");
    expect(css).toContain(":not(:has(tr > :nth-child(7)))");
    expect(css).toMatch(/\.immersive-mode[\s\S]*\.tableWrapper[\s\S]*::-webkit-scrollbar-thumb/);
  });
});
