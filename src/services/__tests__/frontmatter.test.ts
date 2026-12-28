import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { describe, expect, it, vi } from "vite-plus/test";
import { RawHtmlBlock } from "../../editor/extensions";
import { editorJsonToMarkdown, markdownToCleanHtml, markdownToEditorHtml } from "../markdown";
import { applyCnTypographyToEditor } from "../typography";

function reopen(markdown: string) {
  const template = document.createElement("template");
  template.innerHTML = markdownToEditorHtml(markdown);
  return template.content;
}

describe("中文排版与文件头", () => {
  it.each(["---", "..."])("用 %s 结束的 YAML 文件头经过排版和重开仍保留原文", (end) => {
    const header = [
      "---",
      "# 备注",
      "title: 中文API",
      '"标签": 中文github',
      "items:",
      "  - a: b",
      'description: "<details>原样</details>"',
      '"键: 名": 原文',
      `${end}  `,
    ].join("\n");
    const source = `${header}\n\n正文github`;
    const editor = new Editor({
      extensions: [StarterKit, RawHtmlBlock],
      content: markdownToEditorHtml(source),
    });
    try {
      expect(editorJsonToMarkdown(editor.getJSON())).toBe(`${source}\n`);
      expect(applyCnTypographyToEditor(editor)).toBeGreaterThan(0);
      const saved = editorJsonToMarkdown(editor.getJSON());
      expect(saved).toBe(`${header}\n\n正文 GitHub\n`);
      expect(reopen(saved).querySelector("h2")).toBeNull();
      const preview = document.createElement("template");
      preview.innerHTML = markdownToCleanHtml(saved);
      expect(preview.content.querySelector("pre")?.textContent).toBe(header);
      expect(preview.content.querySelector("details")).toBeNull();
    } finally {
      editor.destroy();
    }
  });

  it.each([
    "description: |\n  第一段\n\n  第二段",
    "title: 中文API\n\ndescription: |\n  第一段\n\n  第二段",
    "title: 中文API\n\ntags: 笔记",
    "summary: >\n  line1\n\n  line2",
    '"摘要": |2- # 保留缩进\n\n  第一段\n  \n  第二段\n\ntitle: 笔记',
    "summary: 第一行\n  第二行\n\n  第三行\n\n",
    "items:\n  - 第一项\n\n  - 第二项\n\ntags:\n\n- 甲\n\n- 乙",
    "author:\n\n  name: 小蓝\n\n  role: 编辑",
  ])("多行 YAML 的缩进和空行在保存重开后原样保留 %s", (body) => {
    const source = `---\n${body}\n---\n\n正文\n`;
    const editor = new Editor({
      extensions: [StarterKit, RawHtmlBlock],
      content: markdownToEditorHtml(source),
    });
    try {
      for (let round = 0; round < 2; round++) {
        const doc = editor.getJSON();
        expect(doc.content?.map((node) => node.type)).toEqual(["rawHtmlBlock", "paragraph"]);
        const saved = editorJsonToMarkdown(doc);
        expect(saved).toBe(source);
        editor.commands.setContent(markdownToEditorHtml(saved));
      }
    } finally {
      editor.destroy();
    }
  });

  it.each(["\n", "\n\n"])(
    "分隔线和正文相隔 %j 时，保存重开仍是两条分隔线和带删除线的正文",
    (gap) => {
      const body = "提示: 旧价~~99~~";
      const source = ["---", body, "---"].join(gap);
      const editor = new Editor({
        extensions: [StarterKit, RawHtmlBlock],
        content: markdownToEditorHtml(source),
      });
      try {
        const saved = editorJsonToMarkdown(editor.getJSON());
        expect(saved).toBe(`---\n\n${body}\n\n---\n`);
        for (const input of [source, saved]) {
          const root = reopen(input);
          expect([...root.children].map((el) => el.tagName)).toEqual(["HR", "P", "HR"]);
          expect(root.querySelector("p s")?.textContent).toBe("99");
        }
      } finally {
        editor.destroy();
      }
    },
  );

  it.each([
    "提示: 旧价",
    "\ntitle: 不是文件头",
    "title: 笔记\n\n- 普通列表",
    "description: |\n  第一段\n\n提示: 旧价~~99~~",
    "items:\n  - 笔记\n\n普通正文",
    "title: 中文API\n提示: 中文正文",
    "note: 原价~~99~~",
    "note: **重点**",
    "see: [说明](a.md)",
  ])("分隔线里的正文不能被当成文件头 %s", (body) => {
    const root = reopen(`---\n${body}\n---`);
    expect(root.querySelector("[data-raw-b64]")).toBeNull();
    expect(root.textContent).toContain(body.trimStart().split(":")[0]);
    if (body.includes("**")) expect(root.querySelector("strong")?.textContent).toBe("重点");
    if (body.includes("](")) expect(root.querySelector("a")?.getAttribute("href")).toBe("a.md");
  });

  it.each([
    "---\ntitle: 中文API\ntags:\n  - 笔记\n---",
    "---  \n_meta.id-1 : 123\ntags:\n- 笔记\n---",
  ])("文件头里的中文和缩进不受正文排版影响 %s", (header) => {
    const editor = new Editor({
      extensions: [StarterKit, RawHtmlBlock],
      content: markdownToEditorHtml(`${header}\n\n正文github`),
    });
    try {
      applyCnTypographyToEditor(editor);
      const saved = editorJsonToMarkdown(editor.getJSON());
      expect(saved).toBe(`${header}\n\n正文 GitHub\n`);
      expect(reopen(saved).firstElementChild?.getAttribute("data-type")).toBe("raw-html-block");
    } finally {
      editor.destroy();
    }
  });

  it("首行分隔线、正文中的分隔线、Setext 标题和未闭合的文件头仍按普通 Markdown 解析", () => {
    const root = reopen("---\n标题\n---\n\n正文\n\n---\ntitle: 中文API\n---");
    expect(root.querySelectorAll("hr")).toHaveLength(2);
    expect([...root.querySelectorAll("h2")].map((h) => h.textContent)).toEqual([
      "标题",
      "title: 中文API",
    ]);
    expect(reopen("---\ntitle: 中文API").querySelector("hr")).toBeTruthy();
    expect(reopen("\n---\ntitle: 中文API\n---").querySelector("h2")?.textContent).toBe(
      "title: 中文API",
    );
  });

  it("半秒内输入、排版、继续输入，连续撤销时每次只撤销一步", () => {
    const editor = new Editor({ extensions: [StarterKit], content: "<p>中文</p>" });
    const now = vi.spyOn(Date, "now").mockReturnValue(10000);
    try {
      const type = (text: string) =>
        editor.view.dispatch(editor.state.tr.insertText(text, editor.state.doc.content.size - 1));
      type("ap");
      now.mockReturnValue(10100);
      type("i");
      now.mockReturnValue(10200);
      expect(applyCnTypographyToEditor(editor)).toBeGreaterThan(0);
      expect(editor.getText()).toBe("中文 API");
      now.mockReturnValue(10300);
      type("！");
      expect(editor.getText()).toBe("中文 API！");
      for (const expected of ["中文 API", "中文api", "中文"]) {
        expect(editor.commands.undo()).toBe(true);
        expect(editor.getText()).toBe(expected);
      }
    } finally {
      now.mockRestore();
      editor.destroy();
    }
  });
});
