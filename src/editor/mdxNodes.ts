// MDX L1/L2 编辑器节点：通用内置组件实时渲染（提示框/页签/卡片/折叠/步骤/徽章/按键/静态表达式）、未知组件无损卡片与编辑浮层

import { Extension, Node, mergeAttributes } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { resolveImageDisplaySrc, resolveImageDisplaySrcAsync } from "../services/bridge";
import { decodeRawHtmlB64, encodeRawHtml, renderMdxBodyHtml } from "../services/markdown";
import { styleAsButton } from "../ui/domButton";
import {
  pairMdxRegions,
  parseMdxBlockSummary,
  type MdxBlockKind,
  type MdxInlineKind,
} from "../utils/mdx";
import {
  collectStaticMdxVars,
  isBuiltinCloseTag,
  parseBuiltinCallout,
  parseBuiltinCard,
  parseBuiltinDetails,
  parseBuiltinInline,
  parseBuiltinQrCode,
  parseBuiltinRegionStyle,
  parseBuiltinTabs,
  resolveStaticExpression,
  type BuiltinQrCodeInfo,
} from "../utils/mdxComponents";
import { encodeQrDataUrl } from "../utils/qrcode";
import type { RawHtmlEdit } from "./extensions";

export interface MdxBlockOptions {
  getTabId?: () => string;
  getGeneration?: () => number;
  getDocPath?: () => string | null;
  getSoftLineBreaks?: () => boolean;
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

/** 静态表达式节点视图监听表：顶层 Frontmatter 或 export const 变更时即时刷新对应行内显示 */
const inlineRefreshers = new WeakMap<EditorView, Set<() => void>>();

function registerInlineRefresher(view: EditorView, fn: () => void): () => void {
  let set = inlineRefreshers.get(view);
  if (!set) {
    set = new Set();
    inlineRefreshers.set(view, set);
  }
  set.add(fn);
  return () => {
    set?.delete(fn);
  };
}

function sameVars(a: Record<string, string>, b: Record<string, string>): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.hasOwn(b, key) || a[key] !== b[key]) return false;
  }
  return true;
}

interface MdxPluginState {
  decorations: DecorationSet;
  vars: Record<string, string>;
}

const mdxRegionKey = new PluginKey<MdxPluginState>("mdxRegion");

export function getMdxStaticVars(state: EditorState): Record<string, string> {
  return mdxRegionKey.getState(state)?.vars ?? {};
}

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

function renderSummaryCard(preview: HTMLElement, kind: MdxBlockKind, raw: string) {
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

function hydratePanelImages(container: HTMLElement, docPath: string | null) {
  if (!docPath) return;
  container.querySelectorAll<HTMLImageElement>("img[data-raw-src]").forEach((img) => {
    if (img.getAttribute("src")) return;
    const raw = img.dataset.rawSrc || "";
    if (!raw || /^(?:https?:|data:|blob:)/i.test(raw)) return;
    void resolveImageDisplaySrcAsync(raw, docPath).then((resolved) => {
      if (resolved && img.isConnected && container.contains(img)) img.src = resolved;
    });
  });
}

function buildBodyContainer(
  markdownBody: string,
  opts: { docPath: string | null; softLineBreaks?: boolean; className?: string },
): HTMLElement {
  const el = document.createElement("div");
  el.className = opts.className ?? "mdx-ui-body";
  if (markdownBody.trim()) {
    el.innerHTML = renderMdxBodyHtml(markdownBody, {
      resolveImgSrc: (src) => resolveImageDisplaySrc(src, opts.docPath),
      softLineBreaks: opts.softLineBreaks,
    });
    hydratePanelImages(el, opts.docPath);
  }
  return el;
}

function buildCardElement(
  card: {
    title: string;
    description?: string;
    href?: string;
    body?: string;
  },
  opts: { docPath: string | null; softLineBreaks?: boolean },
): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "mdx-ui-card";
  const titleEl = document.createElement("div");
  titleEl.className = "mdx-ui-card-title";
  if (card.href) {
    const link = document.createElement("a");
    link.className = "mdx-ui-card-link";
    link.href = card.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = card.title;
    titleEl.append(link);
  } else {
    titleEl.textContent = card.title;
  }
  wrap.append(titleEl);
  if (card.description) {
    const desc = document.createElement("div");
    desc.className = "mdx-ui-card-desc";
    desc.textContent = card.description;
    wrap.append(desc);
  }
  if (card.body) {
    wrap.append(buildBodyContainer(card.body, opts));
  }
  return wrap;
}

function buildQrCodeElement(qr: BuiltinQrCodeInfo): HTMLElement {
  const isCard = Boolean(qr.title || qr.description);
  const wrap = document.createElement("div");
  wrap.className = `mdx-ui-qrcode ${isCard ? "is-card" : "is-compact"}`;
  wrap.dataset.component = "QRCode";

  if (isCard) {
    const meta = document.createElement("div");
    meta.className = "mdx-ui-qrcode-meta";
    if (qr.title) {
      const title = document.createElement("div");
      title.className = "mdx-ui-qrcode-title";
      title.textContent = qr.title;
      meta.append(title);
    }
    if (qr.description) {
      const desc = document.createElement("div");
      desc.className = "mdx-ui-qrcode-desc";
      desc.textContent = qr.description;
      meta.append(desc);
    }
    if (/^https?:\/\//i.test(qr.value)) {
      const url = document.createElement("div");
      url.className = "mdx-ui-qrcode-url";
      url.textContent = qr.value;
      meta.append(url);
    }
    wrap.append(meta);
  }

  const dataUrl = encodeQrDataUrl(qr.value, {
    size: qr.size,
    color: qr.color,
    bg: qr.bg,
    ecc: qr.ecc,
  });
  if (dataUrl) {
    const media = document.createElement("div");
    media.className = "mdx-ui-qrcode-media";
    const img = document.createElement("img");
    img.className = "mdx-ui-qrcode-img";
    img.src = dataUrl;
    img.width = qr.size;
    img.height = qr.size;
    img.alt = qr.title || "二维码";
    media.append(img);
    wrap.append(media);
  } else {
    const err = document.createElement("div");
    err.className = "mdx-ui-qrcode-error";
    err.textContent = "二维码内容过长，请精简链接或文本";
    wrap.append(err);
  }
  return wrap;
}

/** 块级 MDX 原子节点：常见组件渲染真实外观与交互，未知组件回退 L1 摘要卡片，编辑与保存 100% 无损 */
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
      let activeTabIdx = -1;

      const dom = document.createElement("div");
      dom.className = "mdx-block";
      dom.dataset.type = "mdx-block";
      dom.dataset.kind = String(node.attrs.kind || "jsx-block");
      dom.setAttribute("contenteditable", "false");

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
        const docPath = nodeOptions.getDocPath?.() ?? null;
        const softLineBreaks = nodeOptions.getSoftLineBreaks?.();

        dom.dataset.kind = kind;
        dom.dataset.rawB64 = encodeRawHtml(raw);
        delete dom.dataset.builtin;
        delete dom.dataset.builtinClose;
        preview.className = "mdx-block-preview";

        if (kind === "jsx-block") {
          const tabs = parseBuiltinTabs(raw);
          if (tabs) {
            dom.dataset.builtin = "tabs";
            preview.className = "mdx-block-preview is-builtin";
            if (activeTabIdx < 0 || activeTabIdx >= tabs.tabs.length) {
              activeTabIdx = tabs.defaultIndex;
            }
            const wrap = document.createElement("div");
            wrap.className = "mdx-ui-tabs";
            wrap.dataset.component = "Tabs";

            const bar = document.createElement("div");
            bar.className = "mdx-ui-tabs-bar";
            bar.setAttribute("role", "tablist");

            const bodyWrap = document.createElement("div");
            bodyWrap.className = "mdx-ui-tabs-body";

            const buttons: HTMLButtonElement[] = [];
            const panels: HTMLElement[] = [];

            const selectTab = (nextIdx: number) => {
              activeTabIdx = nextIdx;
              buttons.forEach((b, i) => {
                const isActive = i === nextIdx;
                b.classList.toggle("is-active", isActive);
                b.setAttribute("aria-selected", isActive ? "true" : "false");
              });
              panels.forEach((p, i) => {
                p.hidden = i !== nextIdx;
              });
            };

            tabs.tabs.forEach((tab, idx) => {
              const btn = document.createElement("button");
              btn.type = "button";
              btn.className = `mdx-ui-tab-btn${idx === activeTabIdx ? " is-active" : ""}`;
              btn.setAttribute("role", "tab");
              btn.setAttribute("aria-selected", idx === activeTabIdx ? "true" : "false");
              btn.dataset.tabIndex = String(idx);
              btn.textContent = tab.title;
              btn.addEventListener("mousedown", (e) => e.preventDefault());
              btn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                selectTab(idx);
              });
              buttons.push(btn);
              bar.append(btn);

              const panel = buildBodyContainer(tab.body, {
                docPath,
                softLineBreaks,
                className: "mdx-ui-tab-panel",
              });
              panel.setAttribute("role", "tabpanel");
              panel.dataset.tabIndex = String(idx);
              panel.hidden = idx !== activeTabIdx;
              panels.push(panel);
              bodyWrap.append(panel);
            });

            wrap.append(bar, bodyWrap);
            preview.replaceChildren(wrap);
            return;
          }

          const callout = parseBuiltinCallout(raw);
          if (callout && callout.body !== undefined) {
            dom.dataset.builtin = "callout";
            preview.className = "mdx-block-preview is-builtin";
            const box = document.createElement("div");
            box.className = "mdx-ui-callout callout-box";
            box.dataset.tone = callout.tone;
            box.dataset.kind = callout.tone === "danger" ? "warning" : callout.tone;
            const head = document.createElement("div");
            head.className = "callout-head";
            head.textContent = callout.title;
            box.append(head, buildBodyContainer(callout.body, { docPath, softLineBreaks }));
            preview.replaceChildren(box);
            return;
          }

          const details = parseBuiltinDetails(raw);
          if (details && details.body !== undefined) {
            dom.dataset.builtin = "details";
            preview.className = "mdx-block-preview is-builtin";
            const el = document.createElement("details");
            el.className = "mdx-ui-details";
            if (details.open) el.open = true;
            const summary = document.createElement("summary");
            summary.textContent = details.summary;
            el.append(
              summary,
              buildBodyContainer(details.body, {
                docPath,
                softLineBreaks,
                className: "mdx-ui-details-body",
              }),
            );
            preview.replaceChildren(el);
            return;
          }

          const qr = parseBuiltinQrCode(raw, "jsx-block");
          if (qr) {
            dom.dataset.builtin = "qrcode";
            preview.className = "mdx-block-preview is-builtin";
            preview.replaceChildren(buildQrCodeElement(qr));
            return;
          }

          const card = parseBuiltinCard(raw, "jsx-block");
          if (card) {
            dom.dataset.builtin = "card";
            preview.className = "mdx-block-preview is-builtin";
            preview.replaceChildren(buildCardElement(card, { docPath, softLineBreaks }));
            return;
          }
        }

        if (kind === "jsx-self") {
          const qr = parseBuiltinQrCode(raw, "jsx-self");
          if (qr) {
            dom.dataset.builtin = "qrcode";
            preview.className = "mdx-block-preview is-builtin";
            preview.replaceChildren(buildQrCodeElement(qr));
            return;
          }

          const card = parseBuiltinCard(raw, "jsx-self");
          if (card) {
            dom.dataset.builtin = "card";
            preview.className = "mdx-block-preview is-builtin";
            preview.replaceChildren(buildCardElement(card, { docPath, softLineBreaks }));
            return;
          }
        }

        if (kind === "jsx-open") {
          const region = parseBuiltinRegionStyle(raw);
          if (region?.kind === "callout") {
            dom.dataset.builtin = "callout-open";
            preview.className = "mdx-block-preview is-builtin-open";
            const head = document.createElement("div");
            head.className = "callout-head mdx-ui-region-head";
            head.dataset.kind = region.tone === "danger" ? "warning" : region.tone;
            head.dataset.tone = region.tone;
            head.textContent = region.title;
            preview.replaceChildren(head);
            return;
          }
          if (region?.kind === "card") {
            dom.dataset.builtin = "card-open";
            preview.className = "mdx-block-preview is-builtin-open";
            const title = document.createElement("div");
            title.className = "mdx-ui-card-title";
            title.textContent = region.title;
            preview.replaceChildren(title);
            if (region.description) {
              const desc = document.createElement("div");
              desc.className = "mdx-ui-card-desc";
              desc.textContent = region.description;
              preview.append(desc);
            }
            return;
          }
          if (region?.kind === "steps") {
            dom.dataset.builtin = "steps-open";
            preview.className = "mdx-block-preview is-builtin-open";
            const head = document.createElement("div");
            head.className = "mdx-ui-steps-head";
            head.textContent = region.title ?? "步骤";
            preview.replaceChildren(head);
            return;
          }
        }

        if (kind === "jsx-close" && isBuiltinCloseTag(raw)) {
          dom.dataset.builtinClose = "1";
          renderSummaryCard(preview, kind, raw);
          return;
        }

        renderSummaryCard(preview, kind, raw);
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
        textarea.rows = Math.min(18, Math.max(4, textarea.value.split("\n").length));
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
          dom.setAttribute("contenteditable", "false");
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

        textarea.addEventListener("mousedown", (e) => e.stopPropagation());
        textarea.addEventListener("click", (e) => e.stopPropagation());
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
        actions.setAttribute("contenteditable", "false");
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
        dom.removeAttribute("contenteditable");
        editWrap.hidden = false;
        preview.hidden = true;
        editBtn.hidden = true;
        textarea.focus();
        const len = textarea.value.length;
        textarea.setSelectionRange(len, len);
        requestAnimationFrame(() => {
          if (active === edit && !destroyed && document.activeElement !== textarea) {
            textarea.focus();
          }
        });
      };

      editBtn.addEventListener("mousedown", (e) => e.preventDefault());
      editBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        enterEdit();
      });
      preview.addEventListener("dblclick", (e) => {
        if (e.target instanceof Element && e.target.closest(".mdx-ui-tab-btn, summary, a")) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        enterEdit();
      });

      const isInteractiveTarget = (target: EventTarget | null) =>
        target instanceof globalThis.Node &&
        (editWrap.contains(target) ||
          editBtn.contains(target) ||
          (target instanceof Element && Boolean(target.closest(".mdx-ui-tab-btn, summary, a"))));

      return {
        dom,
        stopEvent: (event) =>
          dom.classList.contains("is-editing") || isInteractiveTarget(event.target),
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

/** 行内 MDX 原子节点：支持 Badge/Tag/Kbd 真实外观与静态表达式解析，点击仍可原位编辑 */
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
        dom.title = raw;
        dom.className = "mdx-inline";
        delete dom.dataset.tone;

        if (kind === "jsx") {
          const builtin = parseBuiltinInline(raw);
          if (builtin?.kind === "badge") {
            dom.className = "mdx-inline mdx-ui-badge";
            dom.dataset.tone = builtin.tone;
            dom.textContent = builtin.text;
            return;
          }
          if (builtin?.kind === "kbd") {
            dom.className = "mdx-inline mdx-ui-kbd";
            dom.textContent = builtin.text;
            return;
          }
        } else if (kind === "expression") {
          const resolved = resolveStaticExpression(raw, getMdxStaticVars(editor.state));
          if (resolved !== null) {
            dom.className = "mdx-inline is-resolved";
            dom.textContent = resolved;
            return;
          }
        }
        dom.textContent = formatInlineLabel(raw);
      };
      sync();

      const unregister = registerInlineRefresher(editor.view, sync);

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
          unregister();
          mdxInlinePopoverCtrl.closeIfAnchor(dom);
        },
      };
    };
  },
});

function computeMdxPluginState(doc: PMNode): MdxPluginState {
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

  const vars = collectStaticMdxVars(entries);
  const regions = pairMdxRegions(entries);
  if (!regions.length) return { decorations: DecorationSet.empty, vars };

  const items: Decoration[] = [];
  for (const region of regions) {
    const openEntry = entries[region.open];
    const builtin = openEntry ? parseBuiltinRegionStyle(openEntry.raw) : null;
    const openBlock = blocks[region.open];
    const closeBlock = blocks[region.close];

    if (builtin?.kind === "callout") {
      const toneAttrs = { "data-tone": builtin.tone };
      items.push(
        Decoration.node(openBlock.pos, openBlock.pos + openBlock.node.nodeSize, {
          class: "blue-mdx-callout-open",
          ...toneAttrs,
        }),
      );
      for (let i = region.open + 1; i < region.close; i++) {
        const mid = blocks[i];
        items.push(
          Decoration.node(mid.pos, mid.pos + mid.node.nodeSize, {
            class: "blue-mdx-callout-body",
            ...toneAttrs,
          }),
        );
      }
      items.push(
        Decoration.node(closeBlock.pos, closeBlock.pos + closeBlock.node.nodeSize, {
          class: "blue-mdx-callout-close",
          ...toneAttrs,
        }),
      );
      continue;
    }

    if (builtin?.kind === "card") {
      items.push(
        Decoration.node(openBlock.pos, openBlock.pos + openBlock.node.nodeSize, {
          class: "blue-mdx-card-open",
        }),
      );
      for (let i = region.open + 1; i < region.close; i++) {
        const mid = blocks[i];
        items.push(
          Decoration.node(mid.pos, mid.pos + mid.node.nodeSize, {
            class: "blue-mdx-card-body",
          }),
        );
      }
      items.push(
        Decoration.node(closeBlock.pos, closeBlock.pos + closeBlock.node.nodeSize, {
          class: "blue-mdx-card-close",
        }),
      );
      continue;
    }

    if (builtin?.kind === "steps") {
      items.push(
        Decoration.node(openBlock.pos, openBlock.pos + openBlock.node.nodeSize, {
          class: "blue-mdx-steps-open",
        }),
      );
      for (let i = region.open + 1; i < region.close; i++) {
        const mid = blocks[i];
        items.push(
          Decoration.node(mid.pos, mid.pos + mid.node.nodeSize, {
            class: "blue-mdx-steps-body",
          }),
        );
      }
      items.push(
        Decoration.node(closeBlock.pos, closeBlock.pos + closeBlock.node.nodeSize, {
          class: "blue-mdx-steps-close",
        }),
      );
      continue;
    }

    for (let i = region.open + 1; i < region.close; i++) {
      const mid = blocks[i];
      items.push(
        Decoration.node(mid.pos, mid.pos + mid.node.nodeSize, {
          class: "blue-mdx-region",
        }),
      );
    }
  }

  return { decorations: DecorationSet.create(doc, items), vars };
}

/** 为配对的 `<Component> ... </Component>` 中间正文块绘制组件外观，并维护静态变量表联动行内表达式 */
export const MdxRegion = Extension.create({
  name: "mdxRegion",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: mdxRegionKey,
        state: {
          init: (_, state) => computeMdxPluginState(state.doc),
          apply(tr, prev) {
            return tr.docChanged ? computeMdxPluginState(tr.doc) : prev;
          },
        },
        props: {
          decorations: (state) => mdxRegionKey.getState(state)?.decorations,
        },
        view() {
          return {
            update(view, prevState) {
              const prevVars = mdxRegionKey.getState(prevState)?.vars ?? {};
              const nextVars = mdxRegionKey.getState(view.state)?.vars ?? {};
              if (sameVars(prevVars, nextVars)) return;
              const set = inlineRefreshers.get(view);
              if (set) for (const fn of set) fn();
            },
          };
        },
      }),
    ];
  },
});
