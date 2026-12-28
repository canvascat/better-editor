import { type JSONContent } from "@tiptap/core";
import { describe, expect, it, vi } from "vite-plus/test";
import { createBlueEditor } from "../../editor/createEditor";
import { editorJsonToMarkdown, markdownToEditorHtml } from "../markdown";

function reopen(markdown: string) {
  const template = document.createElement("template");
  template.innerHTML = markdownToEditorHtml(markdown);
  return template.content;
}

function cell(text: string, attrs: JSONContent["attrs"] = {}): JSONContent {
  return {
    type: "tableCell",
    attrs,
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  };
}

function saveTable(...rows: JSONContent[][]) {
  return editorJsonToMarkdown({
    type: "doc",
    content: [
      {
        type: "table",
        content: rows.map((cells, index) => ({
          type: "tableRow",
          content: index ? cells : cells.map((node) => ({ ...node, type: "tableHeader" })),
        })),
      },
    ],
  });
}

describe("Markdown 表格保存后重开", () => {
  it("表格内的块公式变成单行公式，竖线、换行和相邻单元格都不丢", () => {
    const saved = saveTable(
      [cell("甲"), cell("乙"), cell("丙")],
      [
        { type: "tableCell", content: [{ type: "mathBlock", attrs: { latex: "|x|+\ny" } }] },
        { type: "tableCell", content: [{ type: "mathInline", attrs: { latex: "a^2" } }] },
        {
          type: "tableCell",
          content: [
            { type: "paragraph", content: [{ type: "mathInline", attrs: { latex: "b|c" } }] },
          ],
        },
      ],
    );
    expect(saved.trim().split("\n")).toHaveLength(3);
    expect(saved).toContain("| $\\|x\\|+ y$ | $a^2$ | $b\\|c$ |");
    const cells = [...reopen(saved).querySelectorAll("td")];
    expect(
      cells.map((td) => td.querySelector('[data-type="math-inline"]')?.getAttribute("data-latex")),
    ).toEqual(["|x|+ y", "a^2", "b|c"]);
  });

  it("优先写表头的对齐方式，未设置时取该列第一个有效值", () => {
    const saved = saveTable(
      [
        cell("甲", { textAlign: "center" }),
        cell("乙", { textAlign: null }),
        cell("丙"),
        cell("丁"),
      ],
      [
        cell("1", { textAlign: "left" }),
        cell("2", { textAlign: "right" }),
        cell("3"),
        cell("4", { textAlign: "bad" }),
      ],
      [cell("5"), cell("6", { textAlign: "center" }), cell("7", { textAlign: "left" }), cell("8")],
    );
    expect(saved.split("\n")[1]).toBe("| :---: | ---: | :--- | --- |");
    const rows = [...reopen(saved).querySelectorAll("tr")];
    expect(rows).toHaveLength(3);
    for (const row of rows)
      expect([...row.cells].map((c) => c.style.textAlign)).toEqual(["center", "right", "left", ""]);
  });

  it("在编辑器中修改正文后连存两次，表格的三种对齐和公式仍保留", () => {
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
    const table = "| 甲 | 乙 | 丙 |\n| :---: | ---: | :--- |\n| $x^2$ | $a\\|b$ | 3 |";
    try {
      host.setMarkdown(`正文\n\n${table}\n\n末尾`);
      for (const prefix of ["改", "再改"]) {
        host.editor.view.dispatch(host.editor.state.tr.insertText(prefix[0], 1));
        const saved = host.getMarkdown();
        expect(saved).toBe(`${prefix}正文\n\n${table}\n\n末尾\n`);
        host.setMarkdown(saved);
        expect(host.editor.view.dom.querySelectorAll("td .math-inline")).toHaveLength(2);
      }
    } finally {
      host.destroy();
    }
  });

  it("跨行跨列组合保留占位，表头较短时也能读到最右一列", () => {
    const saved = saveTable(
      [cell("甲", { rowspan: 2, colspan: 2 }), cell("乙"), cell("丙", { rowspan: 3 })],
      [cell("丁", { textAlign: "right" }), cell("戊", { colspan: 2 })],
      [cell("己"), cell("庚", { colspan: 2 }), cell("辛"), cell("壬", { textAlign: "center" })],
    );
    const rows = [...reopen(saved).querySelectorAll("tr")];
    expect(rows.map((row) => [...row.cells].map((c) => c.textContent))).toEqual([
      ["甲", "", "乙", "丙", "", ""],
      ["", "", "丁", "", "戊", ""],
      ["己", "庚", "", "", "辛", "壬"],
    ]);
    expect(rows[0].cells[2].style.textAlign).toBe("right");
    expect(rows[0].cells[5].style.textAlign).toBe("center");
  });
});
