// MDX L1 编辑器节点：块级原子卡片（Frontmatter/ESM/JSX/注释/表达式）、行内原子胶囊与配对组件区域装饰

import { Extension, Node, mergeAttributes } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { styleAsButton } from "../ui/domButton";
import {
  pairMdxRegions,
  parseMdxBlockSummary,
  type MdxBlockKind,
  type MdxInlineKind,
} from "../utils/mdx";
import { decodeRawHtmlB64, encodeRawHtml } from "../services/markdown";
import type { RawHtmlEdit } from "./extensions";

export interface MdxBlockOptions {
  getTabId?: () => string;
  getGeneration?: () => number;
  edits?: Set<RawHtmlEdit>;
  onEditChange?: () => void;
}

interface MdxInlinePopoverSession {
  anchor: HTMLElement;
  kind: MdxInlineKind;
  onSave: (next: string) => void;
  onCancel?: () => void;
}

const INLINE_KIND_LABELS: Record<MdxInlineKind, string> = {
  jsx: "行内 JSX 组件",
  expression: "行内 JS 表达式",
  comment: "行内 JSX 注释",
};

/** 轻量单例行内 MDX 编辑浮层：按需动态挂载到 document.body，不侵入 index.html 与公式浮层 */
const mdxInlinePopoverCtrl = (() => {
  let session: MdxInlinePopoverSession | null = null;
  let popoverEl: HTMLElement | null = null;
  let titleEl: HTMLElement | null = null;
  let inputEl: HTMLTextAreaElement | null = null;

  const close = (restoreFocus: boolean) => {
    const prev = session;
    session = null;
    if (popoverEl) popoverEl.hidden = true;
    if (restoreFocus) prev?.onCancel?.();
  };

  const commit = () => {
    if (!session || !inputEl) return;
    const current = session;
    const val = inputEl.value;
    session = null;
    if (popoverEl) popoverEl.hidden = true;
    current.onSave(val);
  };

  const ensureDom = (): boolean => {
    if (popoverEl && popoverEl.isConnected && titleEl && inputEl) return true;

    popoverEl = document.createElement("div");
    popoverEl.className = "mdx-inline-popover";
    popoverEl.hidden = true;

    const header = document.createElement("div");
    header.className = "mdx-inline-popover-head";
    titleEl = document.createElement("span");
    titleEl.className = "mdx-inline-popover-title";
    const hint = document.createElement("span");
    hint.className = "mdx-inline-popover-hint";
    hint.textContent = "留空保存将移除";
    header.append(titleEl, hint);

    inputEl = document.createElement("textarea");
    inputEl.className = "mdx-inline-popover-input";
    inputEl.spellcheck = false;
    inputEl.rows = 3;
    inputEl.setAttribute("aria-label", "MDX 行内源码");

    const actions = document.createElement("div");
    actions.className = "mdx-inline-popover-actions";

    const cancelBtn = document.createElement("button");
    styleAsButton(cancelBtn, { variant: "outline", size: "sm" });
    cancelBtn.textContent = "取消";

    const saveBtn = document.createElement("button");
    styleAsButton(saveBtn, { variant: "default", size: "sm" });
    saveBtn.textContent = "完成";

    actions.append(cancelBtn, saveBtn);
    popoverEl.append(header, inputEl, actions);
    document.body.append(popoverEl);

    inputEl.addEventListener("keydown", (e) => {
      if (!session) return;
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        commit();
      }
    });

    saveBtn.addEventListener("mousedown", (e) => e.preventDefault());
    saveBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      commit();
    });

    cancelBtn.addEventListener("mousedown", (e) => e.preventDefault());
    cancelBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    });

    document.addEventListener("mousedown", (e) => {
      if (!session || !popoverEl) return;
      const target = e.target;
      if (target instanceof globalThis.Node && popoverEl.contains(target)) return;
      if (target instanceof Element && target.closest(".mdx-inline")) return;
      close(false);
    });

    document.addEventListener("keydown", (e) => {
      if (!session) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close(true);
      }
    });

    return true;
  };

  const positionAt = (anchor: HTMLElement) => {
    if (!popoverEl) return;
    popoverEl.style.visibility = "hidden";
    popoverEl.hidden = false;
    const popRect = popoverEl.getBoundingClientRect();
    const popW = popRect.width || 320;
    const popH = popRect.height || 140;
    const rect = anchor.getBoundingClientRect();
    const belowTop = rect.bottom + 8;
    const aboveTop = rect.top - popH - 8;
    let top = belowTop;
    if (belowTop + popH > window.innerHeight - 12 && aboveTop >= 46) top = aboveTop;
    top = Math.max(46, Math.min(top, window.innerHeight - popH - 12));
    const left = Math.max(
      12,
      Math.min(rect.left + rect.width / 2 - popW / 2, window.innerWidth - popW - 12),
    );
    popoverEl.style.left = `${Math.round(left)}px`;
    popoverEl.style.top = `${Math.round(top)}px`;
    popoverEl.style.visibility = "";
  };

  return {
    open(next: MdxInlinePopoverSession, initialRaw: string) {
      if (!ensureDom() || !titleEl || !inputEl) return;
      session = next;
      titleEl.textContent = INLINE_KIND_LABELS[next.kind] ?? "MDX 行内片段";
      inputEl.value = initialRaw;
      positionAt(next.anchor);
      inputEl.focus();
      inputEl.select();
    },
    closeIfAnchor(anchor: HTMLElement) {
      if (session?.anchor === anchor) close(false);
    },
  };
})();

function renderBlockPreviewDom(preview: HTMLElement, kind: MdxBlockKind, raw: string) {
  const summary = parseMdxBlockSummary(kind, raw);
  const badge = document.createElement("span");
  badge.className = "mdx-block-badge";
  badge.textContent = summary.badge;

  const title = document.createElement("span");
  title.className = "mdx-block-title";
  title.textContent = summary.title;

  preview.replaceChildren(badge, title);
  if (summary.detail) {
    const detail = document.createElement("span");
    detail.className = "mdx-block-detail";
    detail.textContent = summary.detail;
    preview.append(detail);
  }
}

/** 块级 MDX 原子节点：纯 textContent 渲染摘要，悬停/双击可切换源码编辑，保存无损回写 */
export const MdxBlock = Node.create<MdxBlockOptions>({
  name: "mdxBlock",
  group: "block",
  atom: true,
  selectable: true,
  isolating: true,

  addOptions() {
    return {};
  },

  addAttributes() {
    return {
      kind: {
        default: "jsx-block" as MdxBlockKind,
        parseHTML: (el: HTMLElement) =>
          (el.getAttribute("data-kind") || "jsx-block") as MdxBlockKind,
        renderHTML: (attrs: Record<string, unknown>) => ({
          "data-kind": typeof attrs.kind === "string" && attrs.kind ? attrs.kind : "jsx-block",
        }),
      },
      raw: {
        default: "",
        parseHTML: (el: HTMLElement) => {
          const b64 = el.getAttribute("data-raw-b64");
          if (b64) return decodeRawHtmlB64(b64);
          return el.getAttribute("data-raw") || "";
        },
        renderHTML: (attrs: Record<string, unknown>) => ({
          "data-raw-b64": encodeRawHtml(typeof attrs.raw === "string" ? attrs.raw : ""),
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="mdx-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-type": "mdx-block",
        class: "mdx-block",
      }),
    ];
  },

  addNodeView() {
    const nodeOptions = this.options;
    return ({ node, editor, getPos }) => {
      let currentNode = node;

      const dom = document.createElement("div");
      dom.className = "mdx-block";
      dom.dataset.type = "mdx-block";
      dom.dataset.kind = String(node.attrs.kind || "jsx-block");
      dom.contentEditable = "false";

      const preview = document.createElement("div");
      preview.className = "mdx-block-preview";
      preview.title = "双击编辑源码";

      const editBtn = document.createElement("button");
      styleAsButton(editBtn, {
        variant: "outline",
        size: "sm",
        className: "mdx-edit-btn h-6 px-2 text-[11px]",
      });
      editBtn.textContent = "编辑";
      editBtn.title = "编辑 MDX 源码";

      const editWrap = document.createElement("div");
      editWrap.className = "mdx-editor";
      editWrap.hidden = true;

      let active: (RawHtmlEdit & { isCurrent(): boolean }) | undefined;
      let destroyed = false;
      dom.append(preview, editBtn, editWrap);

      const renderPreview = () => {
        const kind = String(currentNode.attrs.kind || "jsx-block") as MdxBlockKind;
        const raw = String(currentNode.attrs.raw || "");
        dom.dataset.kind = kind;
        dom.dataset.rawB64 = encodeRawHtml(raw);
        renderBlockPreviewDom(preview, kind, raw);
      };
      renderPreview();

      const enterEdit = () => {
        if (active || destroyed || !editor.isEditable) return;
        const owner = nodeOptions.getTabId?.();
        const generation = nodeOptions.getGeneration?.();
        const original = currentNode;

        const textarea = document.createElement("textarea");
        textarea.className = "mdx-source";
        textarea.spellcheck = false;
        textarea.setAttribute("aria-label", "MDX 源码");
        textarea.value = String(original.attrs.raw || "");
        const initial = textarea.value;

        const isCurrent = () =>
          active === edit &&
          original === currentNode &&
          generation === nodeOptions.getGeneration?.() &&
          owner === nodeOptions.getTabId?.();

        const cancel = () => {
          if (active !== edit) return;
          active = undefined;
          nodeOptions.edits?.delete(edit);
          textarea.value = "";
          editWrap.replaceChildren();
          dom.classList.remove("is-editing");
          editWrap.hidden = true;
          preview.hidden = false;
          editBtn.hidden = false;
        };

        const hasChanges = () => isCurrent() && textarea.value !== initial;

        const affectedBy = (tr: Transaction) => {
          const pos = typeof getPos === "function" ? getPos() : null;
          if (pos == null) return true;
          const mapped = tr.mapping.mapResult(pos);
          return mapped.deleted || tr.doc.nodeAt(mapped.pos) !== tr.before.nodeAt(pos);
        };

        const commit = () => {
          const pos = isCurrent() && typeof getPos === "function" ? getPos() : null;
          if (pos == null || !editor.state.doc.nodeAt(pos)?.eq(original)) {
            cancel();
            return false;
          }
          const raw = textarea.value;
          cancel();
          if (!raw.trim()) {
            const tr = closeHistory(editor.state.tr).setTime(0);
            editor.view.dispatch(tr.delete(pos, pos + original.nodeSize));
            return true;
          }
          if (raw !== initial) {
            const tr = closeHistory(editor.state.tr).setTime(0);
            editor.view.dispatch(tr.setNodeMarkup(pos, undefined, { ...original.attrs, raw }));
          }
          return true;
        };

        const edit = { isCurrent, hasChanges, affectedBy, commit, cancel };
        active = edit;
        nodeOptions.edits?.add(edit);

        const discard = () => {
          const changed = hasChanges();
          cancel();
          if (changed) nodeOptions.onEditChange?.();
        };

        textarea.addEventListener("input", () => {
          if (isCurrent()) nodeOptions.onEditChange?.();
        });
        textarea.addEventListener("keydown", (e) => {
          e.stopPropagation();
          if (e.key === "Escape" || ((e.ctrlKey || e.metaKey) && e.key === "Enter")) {
            e.preventDefault();
            if (e.key === "Escape") discard();
            else commit();
          }
        });

        const actions = document.createElement("div");
        actions.className = "mdx-actions";
        for (const [name, label, action] of [
          ["save", "完成", commit],
          ["cancel", "取消", discard],
        ] as const) {
          const button = document.createElement("button");
          styleAsButton(button, {
            variant: name === "save" ? "default" : "outline",
            size: "sm",
            className: `mdx-${name}`,
          });
          button.textContent = label;
          button.addEventListener("mousedown", (e) => e.preventDefault());
          button.addEventListener("click", action);
          actions.append(button);
        }

        editWrap.append(textarea, actions);
        dom.classList.add("is-editing");
        editWrap.hidden = false;
        preview.hidden = true;
        editBtn.hidden = true;
        textarea.focus();
      };

      editBtn.addEventListener("mousedown", (e) => e.preventDefault());
      editBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        enterEdit();
      });
      preview.addEventListener("dblclick", (e) => {
        e.preventDefault();
        e.stopPropagation();
        enterEdit();
      });

      return {
        dom,
        stopEvent: (event) =>
          event.target instanceof globalThis.Node &&
          (editWrap.contains(event.target) || editBtn.contains(event.target)),
        ignoreMutation: () => true,
        update(updatedNode) {
          if (updatedNode.type.name !== "mdxBlock") return false;
          if (
            updatedNode.attrs.kind === currentNode.attrs.kind &&
            updatedNode.attrs.raw === currentNode.attrs.raw
          ) {
            currentNode = updatedNode;
            return true;
          }
          currentNode = updatedNode;
          active?.cancel();
          renderPreview();
          return true;
        },
        destroy() {
          destroyed = true;
          active?.cancel();
        },
      };
    };
  },
});

function formatInlineLabel(raw: string): string {
  const compact = raw.replace(/\s+/g, " ").trim();
  return compact.length <= 42 ? compact : `${compact.slice(0, 41)}…`;
}

/** 行内 MDX 原子节点：保护 JSX 组件、表达式与注释不被保存转义破坏，点击可原位编辑 */
export const MdxInline = Node.create({
  name: "mdxInline",
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return {
      kind: {
        default: "jsx" as MdxInlineKind,
        parseHTML: (el: HTMLElement) => (el.getAttribute("data-kind") || "jsx") as MdxInlineKind,
        renderHTML: (attrs: Record<string, unknown>) => ({
          "data-kind": typeof attrs.kind === "string" && attrs.kind ? attrs.kind : "jsx",
        }),
      },
      raw: {
        default: "",
        parseHTML: (el: HTMLElement) => {
          const b64 = el.getAttribute("data-raw-b64");
          if (b64) return decodeRawHtmlB64(b64);
          return el.getAttribute("data-raw") || "";
        },
        renderHTML: (attrs: Record<string, unknown>) => ({
          "data-raw-b64": encodeRawHtml(typeof attrs.raw === "string" ? attrs.raw : ""),
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="mdx-inline"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-type": "mdx-inline",
        class: "mdx-inline",
      }),
    ];
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      let currentNode = node;
      const dom = document.createElement("span");
      dom.className = "mdx-inline";
      dom.contentEditable = "false";

      const sync = () => {
        const kind = String(currentNode.attrs.kind || "jsx") as MdxInlineKind;
        const raw = String(currentNode.attrs.raw || "");
        dom.dataset.kind = kind;
        dom.dataset.rawB64 = encodeRawHtml(raw);
        dom.textContent = formatInlineLabel(raw);
        dom.title = raw;
      };
      sync();

      dom.addEventListener("click", (e) => {
        if (!editor.isEditable) return;
        e.preventDefault();
        e.stopPropagation();
        const kind = String(currentNode.attrs.kind || "jsx") as MdxInlineKind;
        const raw = String(currentNode.attrs.raw || "");
        mdxInlinePopoverCtrl.open(
          {
            anchor: dom,
            kind,
            onSave: (next) => {
              const pos = typeof getPos === "function" ? getPos() : null;
              if (pos == null) return;
              if (!next.trim()) {
                editor
                  .chain()
                  .focus()
                  .deleteRange({ from: pos, to: pos + currentNode.nodeSize })
                  .run();
              } else if (next !== raw) {
                const tr = closeHistory(editor.state.tr).setTime(0);
                editor.view.dispatch(
                  tr.setNodeMarkup(pos, undefined, { ...currentNode.attrs, raw: next }),
                );
                editor.commands.focus();
              } else {
                editor.commands.focus();
              }
            },
            onCancel: () => editor.commands.focus(),
          },
          raw,
        );
      });

      return {
        dom,
        update(updatedNode) {
          if (updatedNode.type.name !== "mdxInline") return false;
          currentNode = updatedNode;
          sync();
          return true;
        },
        destroy() {
          mdxInlinePopoverCtrl.closeIfAnchor(dom);
        },
      };
    };
  },
});

function mdxRegionDecorations(doc: PMNode): DecorationSet {
  const blocks: { node: PMNode; pos: number }[] = [];
  const entries: Array<{ kind: MdxBlockKind; raw: string } | undefined> = [];
  doc.forEach((node, pos) => {
    blocks.push({ node, pos });
    entries.push(
      node.type.name === "mdxBlock"
        ? {
            kind: String(node.attrs.kind || "jsx-block") as MdxBlockKind,
            raw: String(node.attrs.raw || ""),
          }
        : undefined,
    );
  });
  const regions = pairMdxRegions(entries);
  if (!regions.length) return DecorationSet.empty;

  const diff = new Int32Array(blocks.length + 1);
  for (const region of regions) {
    if (region.close <= region.open + 1) continue;
    diff[region.open + 1]++;
    diff[region.close]--;
  }
  const items: Decoration[] = [];
  let depth = 0;
  for (let i = 0; i < blocks.length; i++) {
    depth += diff[i];
    if (depth <= 0) continue;
    const { node, pos } = blocks[i];
    items.push(Decoration.node(pos, pos + node.nodeSize, { class: "blue-mdx-region" }));
  }
  return DecorationSet.create(doc, items);
}

const mdxRegionKey = new PluginKey<DecorationSet>("mdxRegion");

/** 为配对的 `<Component> ... </Component>` 中间正文块绘制克制的区域边界提示 */
export const MdxRegion = Extension.create({
  name: "mdxRegion",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: mdxRegionKey,
        state: {
          init: (_, state) => mdxRegionDecorations(state.doc),
          apply(tr, prev) {
            return tr.docChanged ? mdxRegionDecorations(tr.doc) : prev;
          },
        },
        props: {
          decorations: (state) => mdxRegionKey.getState(state),
        },
      }),
    ];
  },
});
