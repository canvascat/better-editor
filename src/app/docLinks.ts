// 文档内锚点解析、相对/外部链接打开与分屏预览链接拦截

import { bridge } from "../services/bridge";
import { DOC_EXT_RE } from "../utils/docExt";
import type { createBlueEditor } from "../editor/createEditor";
import type { DocTab } from "../store";
import { $ } from "../ui/dom";
import { selectSourceRange } from "../ui/findAndCmd";
import { extractPeekTargets } from "../ui/immersivePeek";
import { resolveLocalPath } from "../ui/paths";

const DOC_LINK_TARGET_RE = DOC_EXT_RE;

export interface DocLinksDeps {
  blueEd: ReturnType<typeof createBlueEditor>;
  primarySource: HTMLTextAreaElement;
  getActiveTab: () => DocTab | null | undefined;
  usesSource: (tab?: DocTab) => boolean;
  isLargeFile: () => boolean;
  getCurrentMarkdown: () => string;
  lineStarts: (text: string) => number[];
  openFileByPath: (
    filePath: string,
    canOpen?: () => boolean,
    notFoundText?: string,
  ) => Promise<DocTab | null>;
  showToast: (msg: string) => void;
}

export function decodeLinkAnchor(anchor: string): string {
  try {
    return decodeURIComponent(anchor);
  } catch {
    return anchor;
  }
}

export function anchorHeadingKey(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

export function anchorHeadingCompact(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

export function matchAnchorHeading<T>(
  items: readonly T[],
  textOf: (item: T) => string,
  decoded: string,
): T | undefined {
  const lower = decoded.toLowerCase();
  const key = anchorHeadingKey(decoded);
  const compact = anchorHeadingCompact(decoded);
  return (
    items.find((h) => textOf(h) === decoded) ??
    items.find((h) => textOf(h).toLowerCase() === lower) ??
    items.find((h) => !!key && anchorHeadingKey(textOf(h)) === key) ??
    items.find((h) => !!compact && anchorHeadingCompact(textOf(h)) === compact)
  );
}

function findPreviewAnchor(root: ParentNode, decoded: string): HTMLElement | null {
  try {
    if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
      const byId = root.querySelector<HTMLElement>(`#${CSS.escape(decoded)}`);
      if (byId) return byId;
    }
  } catch {
    // 非法选择器按标题文字继续查找
  }
  const headings = Array.from(root.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6"));
  return (
    matchAnchorHeading(
      headings,
      (h) => (h.textContent || "").replace(/\s+/g, " ").trim(),
      decoded,
    ) ?? null
  );
}

function splitPreviewAnchor(event: Event): HTMLAnchorElement | null {
  const anchor = (event.target as Element | null)?.closest?.("a");
  return anchor instanceof HTMLAnchorElement ? anchor : null;
}

export function createDocLinksController(deps: DocLinksDeps) {
  // 源码模式会挂起富文本编辑器，标题定位改走源码行号与右侧分屏预览。
  function scrollToSourceAnchor(decoded: string): boolean {
    const preview = $("split-preview");
    let previewHit = false;
    if (preview && !preview.classList.contains("hidden")) {
      const target = findPreviewAnchor(preview, decoded);
      if (target) {
        target.scrollIntoView?.({ behavior: "smooth", block: "start" });
        previewHit = true;
      }
    }
    if (deps.isLargeFile()) return previewHit;
    const md = deps.getCurrentMarkdown();
    const starts = deps.lineStarts(md);
    const headings = extractPeekTargets(md)
      .filter((t) => t.kind === "heading")
      .map((t) => ({ level: t.level, text: t.label, pos: starts[t.sourceLine] ?? 0 }));
    const hit = matchAnchorHeading(headings, (h) => h.text, decoded);
    if (!hit) return previewHit;
    selectSourceRange(hit.pos, hit.pos, deps.primarySource);
    return true;
  }

  function scrollToDocumentAnchor(rawAnchor: string): boolean {
    const decoded = decodeLinkAnchor(rawAnchor).trim();
    if (!decoded) return false;
    if (deps.usesSource()) return scrollToSourceAnchor(decoded);
    let anchorEl: HTMLElement | null = null;
    try {
      if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
        anchorEl = deps.blueEd.editor.view.dom.querySelector<HTMLElement>(
          `#${CSS.escape(decoded)}`,
        );
      }
    } catch {
      anchorEl = null;
    }
    if (anchorEl) {
      anchorEl.scrollIntoView?.({ behavior: "smooth", block: "start" });
      return true;
    }
    const hit = matchAnchorHeading(deps.blueEd.getHeadings(), (h) => h.text, decoded);
    if (!hit) return false;
    deps.blueEd.scrollToPos(hit.pos);
    return true;
  }

  async function handleOpenLink(href: string): Promise<void> {
    const raw = String(href || "").trim();
    if (!raw) return;
    if (raw.startsWith("#")) {
      scrollToDocumentAnchor(raw.slice(1));
      return;
    }
    const linkUrl = /^\/\/[^/]/.test(raw) ? `https:${raw}` : raw;
    if (/^(https?:|mailto:)/i.test(linkUrl)) {
      // 应用自身页面绝不交给外部浏览器。
      let host = "";
      try {
        host = new URL(linkUrl).hostname.toLowerCase().replace(/\.$/, "");
      } catch {
        return;
      }
      if (host === "tauri.localhost" || host === "asset.localhost") return;
      await bridge.openExternal(linkUrl);
      return;
    }
    if (/^tauri:/i.test(raw)) return;

    const hashIndex = raw.indexOf("#");
    const rawPath = hashIndex >= 0 ? raw.slice(0, hashIndex) : raw;
    const anchor = hashIndex >= 0 ? raw.slice(hashIndex + 1) : "";
    if (!rawPath) return;
    // 绝对路径和 file:// 不依赖当前文档保存位置，未命名文档也能直接打开（仍受工作区边界约束）。
    const absolute =
      /^file:\/\//i.test(rawPath) ||
      /^[a-z]:[\\/]/i.test(rawPath) ||
      /^\/(?!\/)/.test(rawPath) ||
      /^\\\\[^\\]/.test(rawPath);
    let target: string;
    if (absolute) {
      target = resolveLocalPath(null, rawPath);
    } else {
      const tab = deps.getActiveTab();
      if (!tab?.path) {
        deps.showToast("当前文档还没保存，无法打开相对路径链接");
        return;
      }
      if (bridge.isStandaloneFilePath(tab.path)) {
        deps.showToast("单文件模式无法打开相对路径链接，请打开所在文件夹");
        return;
      }
      target = resolveLocalPath(tab.path, rawPath);
    }
    if (!target || !DOC_LINK_TARGET_RE.test(target)) return;
    const opened = await deps.openFileByPath(target, undefined, "找不到链接指向的文件");
    if (opened && anchor) scrollToDocumentAnchor(anchor);
  }

  function openSplitPreviewLink(event: Event, anchor: HTMLAnchorElement): void {
    event.preventDefault();
    event.stopPropagation();
    const rawHref = anchor.getAttribute("href") || "";
    if (!rawHref) return;
    void handleOpenLink(rawHref);
  }

  // 源码分屏右侧是独立预览 DOM，链接点击、中键都统一交回 handleOpenLink，避免页面被导航离开编辑器。
  function bindSplitPreviewLinks(): void {
    const preview = $("split-preview");
    preview.addEventListener("mousedown", (event) => {
      if (event.button === 1 && splitPreviewAnchor(event)) event.preventDefault();
    });
    preview.addEventListener("click", (event) => {
      const anchor = splitPreviewAnchor(event);
      if (anchor) openSplitPreviewLink(event, anchor);
    });
    preview.addEventListener("auxclick", (event) => {
      if (event.button !== 1) return;
      const anchor = splitPreviewAnchor(event);
      if (anchor) openSplitPreviewLink(event, anchor);
    });
  }

  return {
    scrollToSourceAnchor,
    scrollToDocumentAnchor,
    handleOpenLink,
    bindSplitPreviewLinks,
  };
}
