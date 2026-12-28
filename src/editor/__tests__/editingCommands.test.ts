import { afterEach, expect, it, vi } from "vite-plus/test";
import { AllSelection, TextSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import { createBlueEditor } from "../createEditor";
import { SlashMenuController } from "../slash";

const hosts: ReturnType<typeof createBlueEditor>[] = [];

afterEach(() => {
  hosts.splice(0).forEach((host) => host.destroy());
  vi.restoreAllMocks();
});

function setup(source: string, canInsertImage?: () => boolean) {
  const div = () => document.createElement("div");
  const bubbleBarEl = div(),
    slashMenuEl = div();
  const onCard = vi.fn();
  const host = createBlueEditor({
    element: div(),
    scrollContainer: div(),
    tableBarEl: div(),
    bubbleBarEl,
    slashMenuEl,
    getDocPath: () => "/docs/a.md",
    isTypewriter: () => false,
    isFocusMode: () => false,
    canInsertImage,
    onChange: vi.fn(),
    onSelectionChange: vi.fn(),
    onOpenCard: onCard,
    onOpenLink: vi.fn(),
    onToast: vi.fn(),
  });
  hosts.push(host);
  const { editor } = host;
  const { view } = editor;
  view.setProps({ handleScrollToSelection: () => true });
  vi.spyOn(view, "coordsAtPos").mockReturnValue({ left: 0, right: 1, top: 0, bottom: 20 });
  host.setMarkdown(source);
  function key(key: string, shiftKey = false) {
    const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
    view.dom.dispatchEvent(event);
    editor.state.doc.check();
    return event.defaultPrevented;
  }
  function select(anchor: number, head = anchor) {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, head)));
  }
  function copy() {
    const values = new Map<string, string>();
    const clipboardData = { setData: (type: string, text: string) => values.set(type, text) };
    const event = Object.assign(new Event("copy", { bubbles: true, cancelable: true }), {
      clipboardData,
    });
    view.dom.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    return values.get("text/plain");
  }
  return { host, editor, view, select, key, copy, slashMenuEl, bubbleBarEl, onCard };
}

it("代码块内 Tab 在光标处插空格，Shift+Tab 只删行首缩进", () => {
  const { view, select, key } = setup("```js\n  abc\nxyz\n```");
  select(4);
  expect(key("Tab")).toBe(true);
  expect(view.state.doc.textContent).toBe("  a  bc\nxyz\n");
  expect(view.state.selection.from).toBe(6);
  expect(key("Tab", true)).toBe(true);
  expect(view.state.doc.textContent).toBe("a  bc\nxyz\n");
  expect(view.state.selection.from).toBe(4);
  expect(key("Tab", true)).toBe(true);
  expect(view.state.doc.textContent).toBe("a  bc\nxyz\n");
});

it.each([true, false])("代码块多行缩进可整次撤销，末尾行首不参与，反向选择 %s", (reverse) => {
  const { editor, select, key } = setup("```\nabc\ndef\nghi\n```");
  select(reverse ? 9 : 2, reverse ? 2 : 9);
  expect(key("Tab")).toBe(true);
  expect(editor.state.doc.textContent).toBe("  abc\n  def\nghi\n");
  expect(editor.state.selection.anchor).toBe(reverse ? 13 : 4);
  expect(editor.state.selection.head).toBe(reverse ? 4 : 13);
  expect(key("Tab", true)).toBe(true);
  expect(editor.state.doc.textContent).toBe("abc\ndef\nghi\n");
  expect(editor.state.selection.anchor).toBe(reverse ? 9 : 2);
  expect(editor.state.selection.head).toBe(reverse ? 2 : 9);
  // ProseMirror 在重做时把光标移到改动末尾，选区保持要在按键后立即检查。
  expect(editor.commands.undo()).toBe(true);
  expect(editor.state.doc.textContent).toBe("  abc\n  def\nghi\n");
  expect(editor.commands.redo()).toBe(true);
  expect(editor.state.doc.textContent).toBe("abc\ndef\nghi\n");
});

it("代码块按行反缩进，分别去掉一个制表符、一个或两个空格，保留选区", () => {
  const { view, select, key } = setup("```\n\ta\n b\n   c\n```");
  select(1, view.state.doc.firstChild!.nodeSize - 1);
  key("Tab", true);
  expect(view.state.doc.textContent).toBe("a\nb\n c\n");
  expect(view.state.selection.from).toBe(1);
  expect(view.state.selection.to).toBe(8);
  select(5, 7);
  key("Tab", true);
  expect(view.state.doc.textContent).toBe("a\nb\nc\n");
  expect(view.state.selection.to).toBe(6);
});

it.each(["setCodeBlock", "toggleCodeBlock", "/code"])(
  "%s 把段落里所有行内公式保留为源码",
  (command) => {
    const source = "价钱 $a+b$ 元和 $c$";
    const { editor, view, select, key } = setup(command === "/code" ? `${source} /code` : source);
    if (command === "/code") {
      select(view.state.doc.firstChild!.nodeSize - 1);
      expect(key("Enter")).toBe(true);
    } else if (command === "setCodeBlock") {
      expect(editor.commands.setCodeBlock()).toBe(true);
    } else {
      select(2, 3);
      expect(editor.commands.toggleCodeBlock()).toBe(true);
    }
    expect(view.state.doc.firstChild!.type.name).toBe("codeBlock");
    expect(view.state.doc.textContent.trim()).toBe(source);
  },
);

it.each(["", "- ", "1. ", "- [x] ", "> ", "- 父项\n  - ", "- [ ] 父项\n  - [x] "])(
  "在 %s 内回车执行 /code 保留公式源码和光标",
  (prefix) => {
    const { view, select, key, host } = setup(`${prefix}$x$ /code`);
    let end = 0;
    view.state.doc.descendants((node, pos) => {
      if (node.text?.endsWith("/code")) end = pos + node.nodeSize;
    });
    expect(end).toBeGreaterThan(0);
    select(end);
    expect(key("Enter")).toBe(true);
    const { $from } = view.state.selection;
    expect($from.parent.type.name).toBe("codeBlock");
    expect($from.parent.textContent.trim()).toBe("$x$");
    expect($from.parentOffset).toBe($from.parent.content.size);
    expect(host.getMarkdown()).not.toContain("/code");
    if (prefix === "> ") expect(view.state.doc.firstChild!.type.name).toBe("blockquote");
    if (prefix.includes("父项"))
      expect(view.state.doc.firstChild!.firstChild!.firstChild!.textContent).toBe("父项");
  },
);

it.each(["setCodeBlock", "toggleCodeBlock"] as const)(
  "列表中间用 %s 转换公式，不影响相邻项和子项，可一步撤销",
  (command) => {
    const { editor, view, select } = setup("- 前项\n- 甲 $x$ 和 $y$\n  - 子项\n- 后项");
    const before = view.state.doc;
    before.descendants((node, pos) => {
      if (node.text?.startsWith("甲")) select(pos);
    });
    expect(editor.commands[command]()).toBe(true);
    view.state.doc.check();
    expect(view.state.selection.$from.parent.type.name).toBe("codeBlock");
    expect(view.state.doc.textContent).toBe("前项甲 $x$ 和 $y$子项后项");
    expect(editor.commands.undo()).toBe(true);
    expect(view.state.doc.eq(before)).toBe(true);
  },
);

it("跨段转代码块时保留每段公式，有图片则整次拒绝且公式不变", () => {
  const { host, editor, view, select } = setup("甲 $x$\n\n乙 $y$");
  select(1, view.state.doc.content.size - 1);
  expect(editor.commands.setCodeBlock()).toBe(true);
  expect(view.state.doc.firstChild!.textContent).toBe("甲 $x$");
  expect(view.state.doc.lastChild!.textContent).toBe("乙 $y$");
  host.setMarkdown("$x$ ![图](a.png)");
  const before = view.state.doc;
  expect(editor.commands.toggleCodeBlock()).toBe(false);
  expect(view.state.doc.eq(before)).toBe(true);
});

it.each([{ isComposing: true }, { keyCode: 229 }])(
  "编辑原始 HTML 时按 Esc 只取消输入法候选，%o",
  (init) => {
    const { host, view } = setup("<div>旧</div>");
    view.dom.querySelector<HTMLButtonElement>(".raw-html-edit-btn")!.click();
    const textarea = view.dom.querySelector("textarea")!;
    textarea.value = "<div>未提交</div>";
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    const escape = (extra: KeyboardEventInit) =>
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, ...extra });
    const event = escape(init);
    textarea.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(host.hasPendingRawHtmlEdit()).toBe(true);
    expect(textarea.value).toBe("<div>未提交</div>");
    textarea.dispatchEvent(escape({}));
    expect(host.hasPendingRawHtmlEdit()).toBe(false);
    expect(host.getMarkdown().trim()).toBe("<div>旧</div>");
  },
);

it("只有文首代码块最开头的空选区按上箭头才新增正文，不改动代码和语言", () => {
  const { editor, view, select, key } = setup("```js\na\nb\n```");
  // jsdom 没有光标行框，跳过 gapcursor 依赖的浏览器排版测量。
  vi.spyOn(view, "endOfTextblock").mockReturnValue(false);
  const block = editor.state.doc.firstChild!;
  select(3);
  key("ArrowUp");
  select(1, 2);
  key("ArrowUp");
  expect(view.state.doc.childCount).toBe(1);
  select(1);
  expect(key("ArrowUp")).toBe(true);
  expect(view.state.doc.firstChild!.type.name).toBe("paragraph");
  expect(view.state.doc.lastChild!.eq(block)).toBe(true);
  expect(view.state.selection.from).toBe(1);
  select(3);
  key("ArrowUp");
  expect(view.state.doc.childCount).toBe(2);
  expect(editor.commands.undo()).toBe(true);
  expect(view.state.doc.childCount).toBe(1);
});

it("行内代码中的 /h1 不打开菜单，主动关闭代码格式后允许打开", () => {
  const { editor, view, select, slashMenuEl } = setup("`/h1`");
  select(4);
  expect(slashMenuEl.classList.contains("hidden")).toBe(true);
  const menu = new SlashMenuController(slashMenuEl, editor);
  menu.update();
  expect(menu.isOpen()).toBe(false);
  view.dispatch(view.state.tr.setStoredMarks([]));
  menu.update();
  expect(menu.isOpen()).toBe(true);
});

it("复制跨段选区时纯文本中保留两种公式和原始 HTML，金句卡保留行内公式", () => {
  const { view, copy, select, bubbleBarEl, onCard } = setup(
    "值 $a+b$ 元\n\n$$x^2$$\n\n<div>原文</div>",
  );
  view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)));
  expect(copy()).toBe("值 $a+b$ 元\n\n$$x^2$$\n\n<div>原文</div>");
  select(1, view.state.doc.firstChild!.nodeSize - 1);
  bubbleBarEl.querySelector<HTMLButtonElement>('button[title="用选中文字生成分享卡片"]')!.click();
  expect(onCard).toHaveBeenCalledWith("值 $a+b$ 元");
});

it("复制多格选区时保留各自的行内公式", () => {
  const { view, copy } = setup("| 甲 | 乙 |\n| --- | --- |\n| $x$ | $y$ |");
  const cells: number[] = [];
  view.state.doc.descendants((node, pos) => {
    if (node.type.name === "tableCell") cells.push(pos);
  });
  view.dispatch(
    view.state.tr.setSelection(CellSelection.create(view.state.doc, cells[0], cells[1])),
  );
  expect(copy()).toBe("$x$\n\n$y$");
});
