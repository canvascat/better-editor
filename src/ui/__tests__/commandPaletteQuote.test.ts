import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import { collectCommands, initFindAndCmd, type FindCmdDeps } from "../findAndCmd";

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function setup(
  opts: { content?: string; sourceMode?: boolean; splitSource?: HTMLTextAreaElement | null } = {},
) {
  const host = document.createElement("div");
  document.body.append(host);
  const editor = new Editor({
    element: host,
    extensions: [StarterKit, Table, TableRow, TableHeader, TableCell],
    content: opts.content ?? "<p>一段文字</p>",
  });
  const showToast = vi.fn();
  const deps = {
    getEditorHost: () => ({ editor, getHeadings: () => [] }),
    isSourceMode: () => opts.sourceMode ?? false,
    getActiveSourceInput: () => opts.splitSource ?? null,
    isSplitOpen: () => Boolean(opts.splitSource),
    isLargeFile: () => false,
    getCurrentMarkdown: () => "",
    getSettings: () => ({}),
    showToast,
    toggleSidebar: vi.fn(),
    switchSidebarPane: vi.fn(),
    toggleSplitPane: vi.fn(),
    toggleSourceMode: vi.fn(),
    toggleImmersive: vi.fn(),
    togglePeek: vi.fn(),
    setImmersiveWing: vi.fn(),
    resetSplitRatio: vi.fn(),
    setFocusMode: vi.fn(),
    setTypewriterMode: vi.fn(),
    isFocusMode: () => false,
    isTypewriterMode: () => false,
    stepEditorFontSize: vi.fn(),
    resetEditorFontSize: vi.fn(),
    toggleEditorFullWidth: vi.fn(),
    resetSidebarAndEditorWidths: vi.fn(),
    runCnTypography: vi.fn(),
    copySelectionAsMarkdown: vi.fn(),
    openFileByPath: vi.fn().mockResolvedValue(undefined),
    pickFolder: vi.fn().mockResolvedValue(undefined),
  } as unknown as FindCmdDeps;
  initFindAndCmd(deps);
  return { editor, showToast };
}

describe("命令面板引用块命令", () => {
  it("富文本模式下可切换引用块并再次执行取消", () => {
    const { editor } = setup();
    editor.commands.setTextSelection(2);
    const cmd = collectCommands().find((c) => c.title === "引用块")!;
    expect(cmd).toBeDefined();
    cmd.run();
    expect(editor.isActive("blockquote")).toBe(true);
    cmd.run();
    expect(editor.isActive("blockquote")).toBe(false);
    editor.destroy();
  });

  it("源码模式或分屏右栏源码下拦截并提示切回左侧正文", () => {
    const { editor, showToast } = setup({ sourceMode: true });
    collectCommands()
      .find((c) => c.title === "引用块")!
      .run();
    expect(showToast).toHaveBeenCalledWith("请切回左侧正文后再切换引用块");
    expect(editor.isActive("blockquote")).toBe(false);
    editor.destroy();

    const splitSrc = document.createElement("textarea");
    const split = setup({ splitSource: splitSrc });
    collectCommands()
      .find((c) => c.title === "引用块")!
      .run();
    expect(split.showToast).toHaveBeenCalledWith("请切回左侧正文后再切换引用块");
    split.editor.destroy();
  });

  it("表格单元格内拦截引用块切换并提示暂不支持", () => {
    const { editor, showToast } = setup({
      content: "<table><tr><th>标题</th></tr><tr><td>内容</td></tr></table>",
    });
    editor.commands.setTextSelection(4);
    expect(editor.isActive("table")).toBe(true);
    collectCommands()
      .find((c) => c.title === "引用块")!
      .run();
    expect(showToast).toHaveBeenCalledWith("表格内暂不支持切换引用块");
    expect(editor.isActive("blockquote")).toBe(false);
    editor.destroy();
  });
});
