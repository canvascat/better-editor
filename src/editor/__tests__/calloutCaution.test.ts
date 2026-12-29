import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createBlueEditor } from "../createEditor";
import {
  editorJsonToMarkdown,
  markdownToCleanHtml,
  markdownToEditorHtml,
} from "../../services/markdown";
import { buildPlatformHtml, buildPrintHtml, buildStandaloneHtml } from "../../services/publish";

const cleanups: (() => void)[] = [];

function setupEditor(markdown: string) {
  const host = document.createElement("div");
  const scroll = document.createElement("div");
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
  handle.editor.commands.setContent(markdownToEditorHtml(markdown));
  cleanups.push(() => {
    handle.editor.destroy();
    scroll.remove();
    slash.remove();
    tableBar.remove();
    bubbleBar.remove();
  });
  return handle;
}

afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

describe("GitHub 五种警示框（含 CAUTION）与字面标记保护", () => {
  it("解析、渲染与序列化支持 [!CAUTION] 警示框", async () => {
    const md = "> [!CAUTION]\n> 危险操作前请先备份";
    const tpl = document.createElement("template");
    tpl.innerHTML = markdownToEditorHtml(md);
    const callout = tpl.content.querySelector('div[data-type="callout"]');
    expect(callout?.getAttribute("data-kind")).toBe("caution");
    expect(callout?.textContent).toContain("危险操作前请先备份");

    const clean = markdownToCleanHtml(md, { softLineBreaks: false });
    expect(clean).toContain('data-kind="caution"');
    expect(clean).toContain("警示");

    const handle = setupEditor(md);
    expect(editorJsonToMarkdown(handle.editor.getJSON()).trimEnd()).toBe(md);

    const platform = buildPlatformHtml(md, "wechat", "blue", false);
    expect(platform.html).toContain("警示");
    expect(platform.html).toMatch(/(?:#b91c1c|rgb\(185,\s*28,\s*28\))/i);

    const html = await buildStandaloneHtml("警示", md, null, false);
    expect(html).toContain('data-kind="caution"');
    expect(html).toContain("#b91c1c");

    const print = await buildPrintHtml("警示", md, null, null, false);
    expect(print).toContain('data-kind="caution"');
    expect(print).toContain("#b91c1c");
  });

  it("普通引用中的转义字面标记保存重开不误转成警示框", () => {
    const md = "> \\[!NOTE]\n> 这只是普通引用";
    const tpl = document.createElement("template");
    tpl.innerHTML = markdownToEditorHtml(md);
    expect(tpl.content.querySelector('div[data-type="callout"]')).toBeNull();
    expect(tpl.content.querySelector("blockquote")?.textContent).toContain("[!NOTE]");

    const handle = setupEditor(md);
    expect(editorJsonToMarkdown(handle.editor.getJSON()).trimEnd()).toBe(md);
  });

  it("在普通段落手打 > [!CAUTION] 按空格即时转为警示框，在引用内按回车同样转换", () => {
    const handle = setupEditor("占位");
    const ed = handle.editor;
    ed.commands.setContent("<p>&gt; [!CAUTION]</p>");
    const endPos = ed.state.doc.content.size - 1;
    ed.commands.setTextSelection(endPos);
    const handled = ed.view.someProp("handleTextInput", (f) =>
      f(ed.view, endPos, endPos, " ", () => ed.state.tr),
    );
    expect(handled).toBe(true);
    expect(ed.state.doc.firstChild?.type.name).toBe("callout");
    expect(ed.state.doc.firstChild?.attrs.kind).toBe("caution");

    // 情况 A：引用块首段内手打 [!TIP] 按 Enter
    ed.commands.setContent("<blockquote><p>[!TIP]</p><p>第二行</p></blockquote>");
    const bqEnd = 2 + "[!TIP]".length;
    ed.commands.setTextSelection(bqEnd);
    const enterHandled = ed.view.someProp("handleKeyDown", (f) =>
      f(ed.view, new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
    );
    expect(enterHandled).toBe(true);
    expect(ed.state.doc.firstChild?.type.name).toBe("callout");
    expect(ed.state.doc.firstChild?.attrs.kind).toBe("tip");
    expect(ed.state.doc.firstChild?.textContent).toBe("第二行");
  });
});
