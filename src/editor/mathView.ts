import type { Editor, NodeViewRenderer } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Transaction } from "@tiptap/pm/state";
import katex from "katex";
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

const TEMPLATE_SNIPPET_IDS = new Set(["fraction", "sqrt", "superscript", "subscript"]);

function render(el: HTMLElement, latex: string, displayMode: boolean, editing = false) {
  if (editing && !latex.trim()) {
    const hint = document.createElement("span");
    hint.className = "math-preview-hint text-xs text-[var(--ui-muted)]";
    hint.textContent = "输入公式实时预览（留空应用将移除）";
    el.replaceChildren(hint);
    return;
  }
  try {
    katex.render(latex || (displayMode ? "E = mc^2" : "x"), el, {
      displayMode,
      throwOnError: editing,
      strict: false,
    });
  } catch {
    if (editing) {
      const err = document.createElement("span");
      err.className = "math-preview-error text-xs text-[var(--diff-del,#c93b3b)]";
      err.textContent = "公式语法有误，请检查括号或命令";
      el.replaceChildren(err);
    } else {
      el.textContent = latex;
    }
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
  input.focus({ preventScroll: true });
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
  isPopover = false,
): boolean {
  if (isPopover) {
    const isSave =
      (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "s";
    if (!isSave) event.stopPropagation();
  } else {
    event.stopPropagation();
  }
  if (event.isComposing || event.keyCode === 229) {
    return false;
  }
  if (event.key === "Escape" || (event.key === "Enter" && (!event.shiftKey || !multi))) {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") cancel();
    else if (!event.shiftKey) apply();
  } else if (
    event.key === "Tab" &&
    !event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    input.selectionStart === input.selectionEnd
  ) {
    const pos = input.selectionStart;
    if (input.value.slice(pos, pos + 2) === "}{") {
      event.preventDefault();
      input.setSelectionRange(pos + 2, pos + 2);
    } else if (input.value[pos] === "}") {
      event.preventDefault();
      input.setSelectionRange(pos + 1, pos + 1);
    }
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
    if (snippet && snippet.template !== `\\${command}` && input.value[input.selectionEnd] !== "{") {
      event.preventDefault();
      insert(input, snippet, prefix.length - command.length - 1, true);
      return true;
    }
  }
  return false;
}

function bindMathKeys(
  input: HTMLTextAreaElement,
  apply: () => void,
  cancel: () => void,
  multi: boolean,
  isPopover: boolean,
  signal?: AbortSignal,
) {
  let suppressSpace = false;
  const opts = signal ? { signal } : undefined;
  input.addEventListener(
    "keydown",
    (event) => {
      suppressSpace = false;
      suppressSpace = handleKeys(input, event, apply, cancel, multi, isPopover);
    },
    opts,
  );
  input.addEventListener(
    "keypress",
    (event) => {
      if (suppressSpace && event.key === " ") event.preventDefault();
    },
    opts,
  );
  input.addEventListener(
    "beforeinput",
    (event) => {
      if (suppressSpace && event.inputType === "insertText" && event.data === " ") {
        event.preventDefault();
        suppressSpace = false;
      }
    },
    opts,
  );
  input.addEventListener(
    "keyup",
    (event) => {
      if (event.key === " ") suppressSpace = false;
    },
    opts,
  );
}

interface PopoverSession {
  editor: Editor;
  anchor: HTMLElement;
  display: boolean;
  initial: string;
  onEditChange?: () => void;
  write(tr: Transaction, value: string): boolean;
  apply(value: string, restoreFocus: boolean): boolean;
  inText(value: string, start: number, end: number): void;
  cancel(focus: boolean): void;
}

let openPopover:
  | {
      editor: Editor;
      anchor: HTMLElement;
      close(): void;
      focus(): void;
      draft(): { value: string; selectionStart: number; selectionEnd: number };
    }
  | undefined;

function openMathPopover(session: PopoverSession, latex: string) {
  const box = document.getElementById("math-popover");
  const input = document.querySelector<HTMLTextAreaElement>("#math-input");
  const preview = document.getElementById("math-preview");
  const tools = document.getElementById("math-snippets");
  if (!box || !input || !preview || !tools) return;
  if (openPopover) openPopover.close();
  else if (mathEdits.get(session.editor)?.commit() === false) return;

  const abort = new AbortController();
  const { signal } = abort;
  let closed = false;
  const edit: MathEdit = {
    changed: () => input.value !== session.initial,
    cancel: () => cancel(false),
    write: (tr) => session.write(tr, input.value),
    commit: () => apply(false),
  };
  const close = () => {
    if (closed) return;
    closed = true;
    abort.abort();
    if (mathEdits.get(session.editor) === edit) mathEdits.delete(session.editor);
    box.classList.add("hidden");
    box.style.visibility = "";
    tools.replaceChildren();
    openPopover = undefined;
  };
  const cancel = (focus: boolean) => {
    if (closed) return;
    const changed = edit.changed();
    close();
    if (changed) session.onEditChange?.();
    session.cancel(focus);
  };
  const apply = (restoreFocus: boolean) => {
    if (closed) return false;
    const value = input.value;
    close();
    return session.apply(value, restoreFocus);
  };
  openPopover = {
    editor: session.editor,
    anchor: session.anchor,
    close,
    focus: () => input.focus({ preventScroll: true }),
    draft: () => ({
      value: input.value,
      selectionStart: input.selectionStart,
      selectionEnd: input.selectionEnd,
    }),
  };
  mathEdits.set(session.editor, edit);

  const reposition = () => {
    if (closed) return;
    const { width, height } = box.getBoundingClientRect();
    const rect = session.anchor.getBoundingClientRect();
    const above = rect.top - height - 8;
    const below = rect.bottom + 8;
    const top = below + height > window.innerHeight - 12 && above >= 46 ? above : below;
    box.style.top = `${Math.max(46, Math.min(top, window.innerHeight - height - 12))}px`;
    box.style.left = `${Math.max(12, Math.min(rect.left + (rect.width - width) / 2, window.innerWidth - width - 12))}px`;
  };
  const update = () => render(preview, input.value, session.display, true);

  box.dataset.display = session.display ? "block" : "inline";
  input.rows = session.display ? 5 : 2;
  document.getElementById("bubble-bar")?.classList.add("hidden");
  const title = document.getElementById("math-pop-title");
  if (title) title.textContent = session.display ? "块级 LaTeX 公式" : "行内 LaTeX 公式";
  const hint = document.getElementById("math-pop-hint");
  if (hint)
    hint.textContent = session.display
      ? "Enter 应用 · 空格展开 \\命令 · Shift+Enter 换行 · Esc 取消"
      : "Enter 应用 · 空格展开 \\命令 · Esc 取消";

  input.value = latex;
  input.addEventListener(
    "input",
    () => {
      update();
      reposition();
      session.onEditChange?.();
    },
    { signal },
  );
  bindMathKeys(
    input,
    () => apply(true),
    () => cancel(true),
    session.display,
    true,
    signal,
  );
  for (const snippet of MATH_SNIPPETS) {
    const button = document.createElement("button");
    button.type = "button";
    const isTemplate = TEMPLATE_SNIPPET_IDS.has(snippet.id);
    button.className =
      "math-snippet-btn inline-flex h-7 w-full min-w-0 cursor-pointer items-center justify-center rounded-[var(--ui-radius-sm)] border border-transparent bg-[var(--ui-hover)] px-1 leading-none text-[var(--ui-text)] transition-colors hover:border-[color-mix(in_srgb,var(--ui-accent)_28%,transparent)] hover:bg-[var(--ui-accent-soft)] hover:text-[var(--ui-accent)]" +
      (isTemplate ? " font-sans text-[12.5px]" : " [font-family:var(--font-math)] text-[13.5px]");
    if (isTemplate) button.dataset.kind = "template";
    button.title = `${snippet.ariaLabel}：${snippet.template.replaceAll("\u0000", "")}`;
    button.setAttribute("aria-label", snippet.ariaLabel);
    button.textContent = snippet.label;
    button.addEventListener("mousedown", (event) => event.preventDefault(), { signal });
    button.addEventListener("click", () => insert(input, snippet), { signal });
    tools.append(button);
  }
  box.querySelector("#math-save")?.addEventListener("click", () => apply(true), { signal });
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
        apply(false);
    },
    { signal },
  );
  window.addEventListener("resize", reposition, { signal });
  document.getElementById("wysiwyg-scroll")?.addEventListener("scroll", reposition, {
    passive: true,
    signal,
  });

  update();
  box.style.visibility = "hidden";
  box.classList.remove("hidden");
  reposition();
  box.style.visibility = "";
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
    let activeSource: HTMLElement | undefined;
    const cancel = () => {
      if (active && mathEdits.get(editor) === active) mathEdits.delete(editor);
      active = undefined;
      activeSource = undefined;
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
    const enter = (value = latex(), start = value.length, end = start) => {
      if (!editor.isEditable || active) return;
      if (mathEdits.get(editor)?.commit() === false) return;
      const original = current;
      const field = document.createElement("textarea");
      const source = document.createElement(display ? "div" : "span");
      const openText = display
        ? current.attrs.delim === "bracket"
          ? "\\["
          : "$$"
        : current.attrs.delim === "paren"
          ? "\\("
          : "$";
      const closeText = openText === "\\[" ? "\\]" : openText === "\\(" ? "\\)" : openText;
      const openEl = document.createElement("span");
      openEl.className = "math-delim shrink-0 select-none text-[var(--ui-muted)]";
      openEl.textContent = openText;
      const closeEl = document.createElement("span");
      closeEl.className = "math-delim shrink-0 select-none text-[var(--ui-muted)]";
      closeEl.textContent = closeText;
      source.className = display
        ? "math-node-source flex flex-col items-stretch gap-0.5 px-[18px] py-3 text-left font-mono text-[calc(var(--editor-font-size,15.5px)*0.87)] leading-[1.65] text-[var(--ui-muted)]"
        : "math-node-source inline-flex max-w-full items-baseline gap-0 rounded-[var(--ui-radius-xs)] border border-[color-mix(in_srgb,var(--ui-accent)_32%,var(--ui-border))] bg-[var(--ui-code-bg)] px-[7px] py-px font-mono text-[0.9em] leading-[1.5] text-[var(--ui-muted)] focus-within:border-[color-mix(in_srgb,var(--ui-accent)_60%,var(--ui-border))]";
      source.append(openEl, field, closeEl);
      field.className = display
        ? "math-source m-0 block min-h-[1.65em] max-h-[22em] w-full min-w-0 max-w-full resize-none border-0 bg-transparent p-0 font-[inherit] text-[var(--ui-text)] caret-[var(--ui-accent)] shadow-none outline-none [field-sizing:content]"
        : "math-source m-0 min-w-[2ch] max-w-[min(38ch,46vw)] resize-none overflow-x-auto overflow-y-hidden whitespace-pre border-0 bg-transparent py-0 pr-[3px] pl-px align-baseline font-[inherit] text-[var(--ui-text)] caret-[var(--ui-accent)] shadow-none outline-none [field-sizing:content]";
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
      activeSource = source;
      mathEdits.set(editor, edit);
      document.getElementById("bubble-bar")?.classList.add("hidden");
      dom.classList.add("is-editing");
      dom.prepend(source);
      source.addEventListener("mousedown", (event) => {
        event.stopPropagation();
        if (event.target !== field) {
          event.preventDefault();
          field.focus({ preventScroll: true });
        }
      });
      source.addEventListener("click", (event) => event.stopPropagation());
      field.addEventListener("mousedown", (event) => event.stopPropagation());
      field.addEventListener("click", (event) => event.stopPropagation());
      field.addEventListener("input", () => {
        update();
        onEditChange?.();
      });
      field.addEventListener("blur", () => edit.commit());
      bindMathKeys(
        field,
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
        false,
      );
      update();
      field.focus({ preventScroll: true });
      field.setSelectionRange(start, end);
      if (edit.changed()) onEditChange?.();
    };
    const open = () => {
      if (active || !editor.isEditable) return;
      const original = current;
      const initial = String(original.attrs.latex ?? "");
      openMathPopover(
        {
          editor,
          anchor: dom,
          display,
          initial,
          onEditChange,
          write: (tr, value) => write(tr, original, value),
          apply(value, restoreFocus) {
            const tr = closeHistory(editor.state.tr).setTime(0);
            const ok = write(tr, original, value);
            if (ok && tr.docChanged) editor.view.dispatch(tr);
            if (restoreFocus) focus();
            return ok;
          },
          inText: enter,
          cancel: (restore) => {
            if (restore) focus();
          },
        },
        initial,
      );
    };
    render(preview, latex(), display);
    dom.addEventListener("click", (event) => {
      if (active || !editor.isEditable) return;
      event.preventDefault();
      event.stopPropagation();
      if (event instanceof MouseEvent && event.detail > 1) return;
      if (openPopover?.anchor === dom) {
        openPopover.focus();
        return;
      }
      open();
    });
    dom.addEventListener("dblclick", (event) => {
      if (active || !editor.isEditable) return;
      event.preventDefault();
      event.stopPropagation();
      if (openPopover?.anchor === dom) {
        const { value, selectionStart, selectionEnd } = openPopover.draft();
        openPopover.close();
        enter(value, selectionStart, selectionEnd);
        return;
      }
      enter();
    });
    return {
      dom,
      stopEvent: (event) =>
        !!activeSource &&
        event.target instanceof globalThis.Node &&
        activeSource.contains(event.target),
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
