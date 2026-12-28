import { afterEach, expect, it, vi } from "vite-plus/test";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import katex from "katex";
import { MathBlock, MathInline } from "../extensions";
import { applyMathSnippet, findMathSnippet } from "../mathSnippets";
import { cancelMathEdit, mathEdits } from "../mathView";

let editor: Editor | undefined;
let fixture: HTMLElement | undefined;

afterEach(() => {
  editor?.destroy();
  editor = undefined;
  fixture?.remove();
  fixture = undefined;
  vi.restoreAllMocks();
});

function setup(onEditChange = vi.fn()) {
  fixture = document.createElement("div");
  fixture.innerHTML = `<div class="hidden" id="math-popover"><textarea id="math-input"></textarea>
    <div id="math-snippets"></div><div id="math-preview"></div>
    <button id="math-save"></button><button id="math-cancel"></button><button id="math-edit-in-text"></button>
  </div><div data-editor></div>`;
  document.body.append(fixture);
  editor = new Editor({
    element: fixture.querySelector<HTMLElement>("[data-editor]")!,
    extensions: [
      StarterKit,
      MathInline.configure({ onEditChange }),
      MathBlock.configure({ onEditChange }),
    ],
    content:
      '<p>前文<span data-type="math-inline" data-latex="x+1"></span>后文</p>' +
      '<div data-type="math-block" data-latex="a^2+b^2"></div>',
  });
  return editor;
}

function findPos(ed: Editor, name: "mathInline" | "mathBlock"): number {
  let found = -1;
  ed.state.doc.descendants((node, pos) => {
    if (node.type.name === name) found = pos;
  });
  return found;
}

it("MathInline 仅属性变化而 latex 未变时跳过 katex.render，latex 改变才重绘", () => {
  const render = vi.spyOn(katex, "render");
  const ed = setup();
  expect(render.mock.calls.length).toBeGreaterThanOrEqual(2);
  render.mockClear();

  const pos = findPos(ed, "mathInline");
  const attrs = ed.state.doc.nodeAt(pos)!.attrs;
  // 仅 delim 属性变化（latex 不变）也会触发 NodeView.update，此时不得重复渲染。
  ed.view.dispatch(ed.state.tr.setNodeMarkup(pos, undefined, { ...attrs, delim: "paren" }));
  expect(render).not.toHaveBeenCalled();

  // 修改公式内容后才重新调用 KaTeX，且行内公式使用 displayMode=false。
  ed.view.dispatch(
    ed.state.tr.setNodeMarkup(pos, undefined, { ...attrs, delim: "paren", latex: "x+2" }),
  );
  expect(render).toHaveBeenCalledTimes(1);
  expect(render.mock.calls[0][0]).toBe("x+2");
  expect(render.mock.calls[0][2]).toMatchObject({ displayMode: false });
  const dom = ed.view.nodeDOM(pos) as HTMLElement;
  expect(dom.classList.contains("math-inline")).toBe(true);
  expect(dom.textContent).toContain("x");
});

it("MathBlock 仅属性变化而 latex 未变时跳过 katex.render，latex 改变才重绘", () => {
  const render = vi.spyOn(katex, "render");
  const ed = setup();
  render.mockClear();

  const pos = findPos(ed, "mathBlock");
  const attrs = ed.state.doc.nodeAt(pos)!.attrs;
  ed.view.dispatch(ed.state.tr.setNodeMarkup(pos, undefined, { ...attrs, delim: "bracket" }));
  expect(render).not.toHaveBeenCalled();

  ed.view.dispatch(
    ed.state.tr.setNodeMarkup(pos, undefined, { ...attrs, delim: "bracket", latex: "c^2+d^2" }),
  );
  expect(render).toHaveBeenCalledTimes(1);
  expect(render.mock.calls[0][0]).toBe("c^2+d^2");
  expect(render.mock.calls[0][2]).toMatchObject({ displayMode: true });
  const dom = ed.view.nodeDOM(pos) as HTMLElement;
  expect(dom.classList.contains("math-block")).toBe(true);
});

function key(field: HTMLTextAreaElement, value: string, options?: KeyboardEventInit) {
  return field.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: value,
      bubbles: true,
      cancelable: true,
      ...options,
    }),
  );
}

function type(field: HTMLTextAreaElement, value: string) {
  field.value = value;
  field.setSelectionRange(value.length, value.length);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

function editInPlace(dom: HTMLElement) {
  dom.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  return dom.querySelector<HTMLTextAreaElement>(".math-source")!;
}

it("快捷模板包裹选区，并为字母命令保留分隔符", () => {
  expect(applyMathSnippet("ax+b", 1, 2, findMathSnippet("frac")!)).toEqual({
    value: "a\\frac{x}{}+b",
    selectionStart: 10,
    selectionEnd: 10,
  });
  expect(applyMathSnippet("x", 0, 0, findMathSnippet("alpha")!).value).toBe("\\alpha x");
});

it("弹层快捷输入与空格展开可实时预览，转正文保留未应用的内容和选区", () => {
  const ed = setup();
  const pos = findPos(ed, "mathInline");
  const dom = ed.view.nodeDOM(pos) as HTMLElement;
  dom.click();
  const input = document.querySelector<HTMLTextAreaElement>("#math-input")!;
  input.select();
  document.querySelector<HTMLButtonElement>('[aria-label="插入平方根"]')!.click();
  expect(input.value).toBe("\\sqrt{x+1}");
  expect(document.querySelector("#math-preview .katex")).not.toBeNull();
  type(input, "\\frac");
  expect(key(input, " ")).toBe(false);
  expect(input.value).toBe("\\frac{}{}");
  expect(input.selectionStart).toBe(6);
  document.querySelector<HTMLButtonElement>("#math-edit-in-text")!.click();
  const field = dom.querySelector<HTMLTextAreaElement>(".math-source")!;
  expect(field.value).toBe(input.value);
  expect(field.selectionStart).toBe(6);
  expect(ed.state.doc.nodeAt(pos)?.attrs.latex).toBe("x+1");
  expect(key(field, "Enter", { isComposing: true })).toBe(true);
  expect(field.isConnected).toBe(true);
  key(field, "Escape");
  expect(dom.querySelector(".math-source")).toBeNull();
  expect(ed.state.doc.nodeAt(pos)?.attrs.latex).toBe("x+1");
});

it("块公式在源码下预览，失焦应用且保留定界符，可撤销", () => {
  const ed = setup();
  const pos = findPos(ed, "mathBlock");
  ed.view.dispatch(
    ed.state.tr.setNodeMarkup(pos, undefined, { latex: "a^2+b^2", delim: "bracket" }),
  );
  const dom = ed.view.nodeDOM(pos) as HTMLElement;
  const field = editInPlace(dom);
  expect(dom.firstElementChild?.textContent).toBe("\\[\\]");
  expect(dom.lastElementChild?.className).toBe("math-node-preview");
  expect(key(field, "Enter", { shiftKey: true })).toBe(true);
  type(field, "a+b\n+c");
  expect(dom.querySelector(".math-node-preview .katex-display")).not.toBeNull();
  field.blur();
  expect(ed.state.doc.nodeAt(pos)?.attrs).toMatchObject({ latex: "a+b\n+c", delim: "bracket" });
  expect(ed.commands.undo()).toBe(true);
  expect(ed.state.doc.nodeAt(pos)?.attrs).toMatchObject({ latex: "a^2+b^2", delim: "bracket" });
});

it("草稿只更新事务副本并映射位置；切换文档清理未应用的输入", () => {
  const onEditChange = vi.fn();
  const ed = setup(onEditChange);
  const pos = findPos(ed, "mathInline");
  const dom = ed.view.nodeDOM(pos) as HTMLElement;
  const field = editInPlace(dom);
  type(field, "x+3");
  expect(onEditChange).toHaveBeenCalledTimes(1);
  const copy = ed.state.tr.insertText("字", 1);
  expect(mathEdits.get(ed)?.write(copy)).toBe(true);
  expect(copy.doc.nodeAt(pos + 1)?.attrs.latex).toBe("x+3");
  expect(ed.state.doc.nodeAt(pos)?.attrs.latex).toBe("x+1");
  cancelMathEdit(ed);
  expect(mathEdits.has(ed)).toBe(false);
  expect(dom.querySelector(".math-source")).toBeNull();
  expect(ed.state.doc.nodeAt(pos)?.attrs.latex).toBe("x+1");
});
