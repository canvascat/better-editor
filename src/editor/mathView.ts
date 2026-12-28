import type { Editor, NodeViewRenderer } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Transaction } from "@tiptap/pm/state";
import katex from "katex";
import { styleAsButton } from "../ui/domButton";
import { applyMathSnippet, findMathSnippet, MATH_SNIPPETS, type MathSnippet } from "./mathSnippets";

type MathEdit = {
  cancel(): void;
  commit(): boolean;
  write(tr: Transaction): boolean;
  changed(): boolean;
};

export const mathEdits = new WeakMap<Editor, MathEdit>();

export function cancelMathEdit(editor: Editor) {
  mathEdits.get(editor)?.cancel();
  if (openPopover?.editor === editor) openPopover.close();
}

function render(el: HTMLElement, latex: string, displayMode: boolean, editing = false) {
  if (editing && !latex.trim()) {
    el.textContent = "输入公式后显示预览";
    return;
  }
  try {
    katex.render(latex || (displayMode ? "E = mc^2" : "x"), el, {
      displayMode,
      throwOnError: editing,
      strict: false,
    });
  } catch {
    el.textContent = editing ? "暂无法预览，请检查公式" : latex;
  }
}

function insert(
  input: HTMLTextAreaElement,
  snippet: MathSnippet,
  from = input.selectionStart,
  expand = false,
) {
  const to = input.selectionEnd;
  const result = applyMathSnippet(
    expand ? input.value.slice(0, from) + input.value.slice(to) : input.value,
    from,
    expand ? from : to,
    snippet,
  );
  const text = result.value.slice(from, result.value.length - (input.value.length - to));
  input.focus();
  input.setSelectionRange(from, to);
  if (!document.execCommand?.("insertText", false, text)) {
    input.setRangeText(text, from, to, "end");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  input.setSelectionRange(result.selectionStart, result.selectionEnd);
}

function handleKeys(
  input: HTMLTextAreaElement,
  event: KeyboardEvent,
  apply: () => void,
  cancel: () => void,
  multi: boolean,
) {
  if (event.isComposing || event.keyCode === 229) {
    event.stopPropagation();
    return;
  }
  if (event.key === "Escape" || (event.key === "Enter" && (!event.shiftKey || !multi))) {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") cancel();
    else if (!event.shiftKey) apply();
  } else if (
    event.key === " " &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    input.selectionStart === input.selectionEnd
  ) {
    const prefix = input.value.slice(0, input.selectionStart);
    const command = /(?<!\\)(?:\\\\)*\\([A-Za-z]+)$/.exec(prefix)?.[1];
    const snippet = command && findMathSnippet(command);
    if (snippet && snippet.template !== `\\${command}`) {
      event.preventDefault();
      insert(input, snippet, prefix.length - command.length - 1, true);
    }
  }
}

interface PopoverSession {
  editor: Editor;
  anchor: HTMLElement;
  display: boolean;
  apply(value: string): void;
  inText(value: string, start: number, end: number): void;
  cancel(focus: boolean): void;
}

let openPopover: { editor: Editor; anchor: HTMLElement; close(): void } | undefined;

function openMathPopover(session: PopoverSession, latex: string) {
  const box = document.getElementById("math-popover");
  const input = document.querySelector<HTMLTextAreaElement>("#math-input");
  const preview = document.getElementById("math-preview");
  const tools = document.getElementById("math-snippets");
  if (!box || !input || !preview || !tools) return;
  openPopover?.close();
  const abort = new AbortController();
  const { signal } = abort;
  const close = () => {
    abort.abort();
    box.classList.add("hidden");
    tools.replaceChildren();
    openPopover = undefined;
  };
  openPopover = { editor: session.editor, anchor: session.anchor, close };
  const cancel = (focus: boolean) => {
    close();
    session.cancel(focus);
  };
  const apply = () => {
    const value = input.value;
    close();
    session.apply(value);
  };
  const update = () => render(preview, input.value, session.display, true);
  const title = document.getElementById("math-pop-title");
  if (title) title.textContent = session.display ? "块级 LaTeX 公式" : "行内 LaTeX 公式";
  const hint = document.getElementById("math-pop-hint");
  if (hint)
    hint.textContent = session.display
      ? "Enter 应用 · 空格展开 · Shift+Enter 换行 · Esc 取消"
      : "Enter 应用 · 空格展开 · Esc 取消";
  input.value = latex;
  input.addEventListener("input", update, { signal });
  input.addEventListener(
    "keydown",
    (event) => handleKeys(input, event, apply, () => cancel(true), session.display),
    { signal },
  );
  for (const snippet of MATH_SNIPPETS) {
    const button = document.createElement("button");
    styleAsButton(button, { variant: "secondary", size: "sm", className: "h-7 min-w-7 px-1.5" });
    button.title = `${snippet.ariaLabel}：${snippet.template.replaceAll("\u0000", "")}`;
    button.setAttribute("aria-label", snippet.ariaLabel);
    button.textContent = snippet.label;
    button.addEventListener("mousedown", (event) => event.preventDefault(), { signal });
    button.addEventListener("click", () => insert(input, snippet), { signal });
    tools.append(button);
  }
  box.querySelector("#math-save")?.addEventListener("click", apply, { signal });
  box.querySelector("#math-cancel")?.addEventListener("click", () => cancel(true), { signal });
  box.querySelector("#math-edit-in-text")?.addEventListener(
    "click",
    () => {
      const { value, selectionStart, selectionEnd } = input;
      close();
      session.inText(value, selectionStart, selectionEnd);
    },
    { signal },
  );
  box.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      cancel(true);
    },
    { signal },
  );
  document.addEventListener(
    "mousedown",
    (event) => {
      if (
        event.target instanceof globalThis.Node &&
        !box.contains(event.target) &&
        !session.anchor.contains(event.target)
      )
        cancel(false);
    },
    { signal },
  );
  update();
  box.classList.remove("hidden");
  const { width, height } = box.getBoundingClientRect();
  const rect = session.anchor.getBoundingClientRect();
  const above = rect.top - height - 8;
  const below = rect.bottom + 8;
  const top = below + height > window.innerHeight - 12 && above >= 46 ? above : below;
  box.style.top = `${Math.max(46, Math.min(top, window.innerHeight - height - 12))}px`;
  box.style.left = `${Math.max(12, Math.min(rect.left + (rect.width - width) / 2, window.innerWidth - width - 12))}px`;
  input.focus({ preventScroll: true });
  input.setSelectionRange(latex.length, latex.length);
}

export function mathNodeView(display: boolean, onEditChange?: () => void): NodeViewRenderer {
  return ({ node, editor, getPos }) => {
    let current = node;
    const dom = document.createElement(display ? "div" : "span");
    const preview = document.createElement(display ? "div" : "span");
    dom.className = display ? "math-block" : "math-inline";
    preview.className = "math-node-preview";
    dom.contentEditable = "false";
    dom.title = "点击编辑公式，双击在文中编辑";
    dom.append(preview);
    const latex = () => String(current.attrs.latex ?? "");
    let active: MathEdit | undefined;
    const cancel = () => {
      if (active && mathEdits.get(editor) === active) mathEdits.delete(editor);
      active = undefined;
      if (openPopover?.anchor === dom) openPopover.close();
    };
    const write = (tr: Transaction, original: typeof node, value: string) => {
      const originalPos = getPos();
      if (originalPos == null || !editor.isEditable) return false;
      const { pos, deleted } = tr.mapping.mapResult(originalPos, 1);
      if (deleted || !tr.doc.nodeAt(pos)?.eq(original)) return false;
      if (value === original.attrs.latex) return true;
      if (value.trim()) tr.setNodeMarkup(pos, undefined, { ...original.attrs, latex: value });
      else tr.deleteRange(pos, pos + original.nodeSize);
      return true;
    };
    const focus = () => editor.view.focus();
    const enter = (value = latex(), start = 0, end = start) => {
      if (!editor.isEditable || active) return;
      if (mathEdits.get(editor)?.commit() === false) return;
      const original = current;
      const field = document.createElement("textarea");
      const source = document.createElement(display ? "div" : "span");
      const open = display
        ? current.attrs.delim === "bracket"
          ? "\\["
          : "$$"
        : current.attrs.delim === "paren"
          ? "\\("
          : "$";
      const close = open === "\\[" ? "\\]" : open === "\\(" ? "\\)" : open;
      source.className = "math-node-source";
      source.append(open, field, close);
      field.className = "math-source";
      field.spellcheck = false;
      field.setAttribute("aria-label", "正文公式源码");
      field.title = display ? "Enter 应用，Shift+Enter 换行，Esc 取消" : "Enter 应用，Esc 取消";
      field.value = value;
      field.rows = 1;
      if (!display) field.wrap = "off";
      const update = () => render(preview, field.value, display, true);
      const done = (restore: boolean) => {
        if (active !== edit) return;
        cancel();
        source.remove();
        dom.classList.remove("is-editing");
        if (restore) render(preview, latex(), display);
      };
      const edit: MathEdit = {
        changed: () => field.value !== original.attrs.latex,
        cancel: () => done(true),
        write: (tr) => write(tr, original, field.value),
        commit: () => {
          if (active !== edit) return false;
          const tr = closeHistory(editor.state.tr).setTime(0);
          const ok = edit.write(tr);
          done(!ok || !tr.docChanged);
          if (ok && tr.docChanged) editor.view.dispatch(tr);
          return ok;
        },
      };
      active = edit;
      mathEdits.set(editor, edit);
      dom.classList.add("is-editing");
      dom.prepend(source);
      field.addEventListener("input", () => {
        update();
        onEditChange?.();
      });
      field.addEventListener("blur", () => edit.commit());
      field.addEventListener("keydown", (event) =>
        handleKeys(
          field,
          event,
          () => {
            edit.commit();
            focus();
          },
          () => {
            const changed = edit.changed();
            edit.cancel();
            if (changed) onEditChange?.();
            focus();
          },
          display,
        ),
      );
      update();
      field.focus({ preventScroll: true });
      field.setSelectionRange(start, end);
      if (edit.changed()) onEditChange?.();
    };
    const open = () => {
      if (active || !editor.isEditable) return;
      const original = current;
      openMathPopover(
        {
          editor,
          anchor: dom,
          display,
          apply(value) {
            const tr = closeHistory(editor.state.tr).setTime(0);
            if (write(tr, original, value) && tr.docChanged) editor.view.dispatch(tr);
            focus();
          },
          inText: enter,
          cancel: (restore) => {
            if (restore) focus();
          },
        },
        latex(),
      );
    };
    render(preview, latex(), display);
    dom.addEventListener("click", (event) => {
      if (active || !editor.isEditable) return;
      event.preventDefault();
      event.stopPropagation();
      open();
    });
    dom.addEventListener("dblclick", (event) => {
      if (active || !editor.isEditable) return;
      event.preventDefault();
      event.stopPropagation();
      if (openPopover?.anchor === dom) openPopover.close();
      enter();
    });
    return {
      dom,
      stopEvent: (event) =>
        event.target instanceof HTMLTextAreaElement && dom.contains(event.target),
      ignoreMutation: () => true,
      update(next) {
        if (next.type !== current.type) return false;
        const sameLatex = next.attrs.latex === current.attrs.latex;
        if (!next.eq(current)) {
          active?.cancel();
          if (openPopover?.anchor === dom) openPopover.close();
        }
        current = next;
        if (!sameLatex) render(preview, latex(), display);
        return true;
      },
      destroy() {
        active?.cancel();
        cancel();
      },
    };
  };
}
