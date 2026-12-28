import { afterEach, expect, it, vi } from "vite-plus/test";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import katex from "katex";
import { MathBlock, MathInline } from "../extensions";
import { applyMathSnippet, findMathSnippet, MATH_SNIPPETS } from "../mathSnippets";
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
  fixture.innerHTML = `<div id="bubble-bar"></div><div class="hidden" id="math-popover"><textarea id="math-input"></textarea>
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

it("单占位模板包裹选区后光标位于闭合括号后，并支持扩展命令与 { 守卫", () => {
  expect(applyMathSnippet("ax+b", 1, 2, findMathSnippet("sqrt")!)).toEqual({
    value: "a\\sqrt{x}+b",
    selectionStart: 9,
    selectionEnd: 9,
  });
  expect(
    applyMathSnippet(
      "x",
      0,
      1,
      MATH_SNIPPETS.find((item) => item.id === "superscript")!,
    ),
  ).toEqual({
    value: "^{x}",
    selectionStart: 4,
    selectionEnd: 4,
  });
  expect(findMathSnippet("vec")?.template).toBe("\\vec{\u0000}");
  expect(findMathSnippet("text")?.template).toBe("\\text{\u0000}");
  expect(findMathSnippet("binom")?.template).toBe("\\binom{\u0000}{\u0000}");
  expect(findMathSnippet("sum")?.template).toBe("\\sum");

  const ed = setup();
  const pos = findPos(ed, "mathInline");
  const dom = ed.view.nodeDOM(pos) as HTMLElement;
  dom.click();
  const input = document.querySelector<HTMLTextAreaElement>("#math-input")!;

  type(input, "\\vec");
  expect(key(input, " ")).toBe(false);
  expect(input.value).toBe("\\vec{}");
  expect(input.selectionStart).toBe(5);

  type(input, "\\frac{a}{b}");
  input.setSelectionRange(5, 5);
  expect(key(input, " ")).toBe(true);
  expect(input.value).toBe("\\frac{a}{b}");
});

it("Tab 在 }{ 和 } 前跳转，否则不拦截键盘导航", () => {
  const ed = setup();
  const pos = findPos(ed, "mathInline");
  const dom = ed.view.nodeDOM(pos) as HTMLElement;
  dom.click();
  const input = document.querySelector<HTMLTextAreaElement>("#math-input")!;
  type(input, "\\frac{a}{b}");

  input.setSelectionRange(7, 7);
  expect(key(input, "Tab")).toBe(false);
  expect(input.selectionStart).toBe(9);

  input.setSelectionRange(10, 10);
  expect(key(input, "Tab")).toBe(false);
  expect(input.selectionStart).toBe(11);

  expect(key(input, "Tab")).toBe(true);
});

it("弹层未应用编辑纳入 mathEdits；点击外部提交且不抢焦点，重击锚点保留草稿", () => {
  const onEditChange = vi.fn();
  const ed = setup(onEditChange);
  const pos = findPos(ed, "mathInline");
  const dom = ed.view.nodeDOM(pos) as HTMLElement;
  const outside = document.createElement("button");
  document.body.append(outside);
  const focusSpy = vi.spyOn(ed.view, "focus");

  dom.click();
  const input = document.querySelector<HTMLTextAreaElement>("#math-input")!;
  expect(mathEdits.get(ed)?.changed()).toBe(false);
  type(input, "y+2");
  expect(onEditChange).toHaveBeenCalledTimes(1);
  expect(mathEdits.get(ed)?.changed()).toBe(true);

  const copy = ed.state.tr;
  expect(mathEdits.get(ed)?.write(copy)).toBe(true);
  expect(copy.doc.nodeAt(pos)?.attrs.latex).toBe("y+2");

  // 再次单击当前公式锚点不应关闭弹层或丢失草稿。
  dom.click();
  expect(input.value).toBe("y+2");
  expect(document.getElementById("math-popover")?.classList.contains("hidden")).toBe(false);

  // 点击弹层外部提交修改且不抢回编辑器焦点。
  outside.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  expect(ed.state.doc.nodeAt(pos)?.attrs.latex).toBe("y+2");
  expect(mathEdits.has(ed)).toBe(false);
  expect(focusSpy).not.toHaveBeenCalled();

  // 未改动时点击外部关闭且不产生新文档事务。
  const prevDoc = ed.state.doc;
  dom.click();
  outside.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  expect(ed.state.doc).toBe(prevDoc);

  // cancelMathEdit 会清理弹层并重置脏状态回调。
  onEditChange.mockClear();
  dom.click();
  type(input, "z+9");
  expect(onEditChange).toHaveBeenCalledTimes(1);
  cancelMathEdit(ed);
  expect(mathEdits.has(ed)).toBe(false);
  expect(document.getElementById("math-popover")?.classList.contains("hidden")).toBe(true);
  expect(ed.state.doc.nodeAt(pos)?.attrs.latex).toBe("y+2");

  outside.remove();
});

it("双击正文公式光标定位在末尾，点击定界符不退出正文编辑", () => {
  const ed = setup();
  const pos = findPos(ed, "mathInline");
  const dom = ed.view.nodeDOM(pos) as HTMLElement;
  const field = editInPlace(dom);
  expect(field.selectionStart).toBe(3);
  expect(field.selectionEnd).toBe(3);

  const delim = dom.querySelector<HTMLElement>(".math-delim")!;
  const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  delim.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(dom.querySelector(".math-source")).toBe(field);
});

it("空公式和语法错误时预览显示对应提示", () => {
  const ed = setup();
  const pos = findPos(ed, "mathInline");
  const dom = ed.view.nodeDOM(pos) as HTMLElement;
  dom.click();
  const input = document.querySelector<HTMLTextAreaElement>("#math-input")!;
  const preview = document.getElementById("math-preview")!;

  type(input, "   ");
  expect(preview.querySelector(".math-preview-hint")?.textContent).toContain("留空应用将移除");

  type(input, "\\frac{a}{");
  expect(preview.querySelector(".math-preview-error")?.textContent).toContain("语法有误");
});

it("进入公式弹层或正文编辑时立即隐藏格式气泡条", () => {
  const ed = setup();
  const pos = findPos(ed, "mathInline");
  const dom = ed.view.nodeDOM(pos) as HTMLElement;
  const bubble = document.getElementById("bubble-bar")!;

  expect(bubble.classList.contains("hidden")).toBe(false);
  dom.click();
  expect(bubble.classList.contains("hidden")).toBe(true);
  cancelMathEdit(ed);

  bubble.classList.remove("hidden");
  editInPlace(dom);
  expect(bubble.classList.contains("hidden")).toBe(true);
});

it("空格展开后拦截同一次按键遗留的 keypress 和 beforeinput 空格", () => {
  const ed = setup();
  const pos = findPos(ed, "mathInline");
  const dom = ed.view.nodeDOM(pos) as HTMLElement;
  dom.click();
  const input = document.querySelector<HTMLTextAreaElement>("#math-input")!;

  type(input, "\\frac");
  expect(key(input, " ")).toBe(false);
  expect(input.value).toBe("\\frac{}{}");

  const pressEvent = new KeyboardEvent("keypress", {
    key: " ",
    bubbles: true,
    cancelable: true,
  });
  expect(input.dispatchEvent(pressEvent)).toBe(false);

  const beforeEvent = new InputEvent("beforeinput", {
    inputType: "insertText",
    data: " ",
    bubbles: true,
    cancelable: true,
  });
  expect(input.dispatchEvent(beforeEvent)).toBe(false);

  // 后续按键抬起后，下一次普通空格输入不再被拦截。
  input.dispatchEvent(new KeyboardEvent("keyup", { key: " ", bubbles: true }));
  const nextBeforeEvent = new InputEvent("beforeinput", {
    inputType: "insertText",
    data: " ",
    bubbles: true,
    cancelable: true,
  });
  expect(input.dispatchEvent(nextBeforeEvent)).toBe(true);
});
