import type { CSSProperties } from "react";
import { APP_NAME } from "../appInfo";
import { getSkinMeta, migrateSkinId, type SkinId } from "../styles/skins";
import { isMdxPath } from "../utils/docExt";
import { bridge, resolveLocalFilePath } from "./bridge";
import { drawQuoteMotif } from "./cardMotif";
import { resolveExportFonts } from "./fonts";
import { markdownToCleanHtml } from "./markdown";
import { findMermaidBlocks } from "./mermaidDom";
import { platformDiagramImages } from "./mermaidExport";
import { CARD_PALETTES } from "./publish";

export const MULTI_CARD_WIDTH = 900;
export const MULTI_CARD_HEIGHT = 1200;

const SHEET_PADDING = 44;
const SHEET_WIDTH = MULTI_CARD_WIDTH - SHEET_PADDING * 2; // 812
const SHEET_HEIGHT = MULTI_CARD_HEIGHT - SHEET_PADDING * 2; // 1112
const BODY_PADDING_X = 60;
const BODY_WIDTH = SHEET_WIDTH - BODY_PADDING_X * 2; // 692
const BODY_MAX_HEIGHT = 820;
const HEADING_MIN_FOLLOW_HEIGHT = 110;
const FOOTER_Y = 1084;

export type MultiCardMode = "auto" | "heading" | "hr";

export interface MultiCardSourceInput {
  title: string;
  markdown: string;
  filePath?: string | null;
  softLineBreaks?: boolean;
  mdx?: boolean;
}

export interface PreparedMultiCardSource {
  title: string;
  titleHtml: string;
  introHtml: string;
  bodyHtml: string;
  hasFirstH1: boolean;
  failedImageCount: number;
  diagramFallbackCount: number;
}

export interface MultiCardPage {
  kind: "cover" | "body";
  html: string;
  hasMath: boolean;
}

export interface MultiCardPlan {
  title: string;
  author: string;
  date: string;
  skin: SkinId;
  pages: MultiCardPage[];
}

export interface MultiCardPaginateOptions {
  skin: string;
  mode?: MultiCardMode;
  includeCover?: boolean;
  author?: string;
}

export interface CardSkinMetaStyle {
  skin: SkinId;
  tone: "light" | "dark";
  paperDots: boolean;
  cssVars: Record<string, string>;
}

const motifCache = new Map<SkinId, string>();

export function getCardSkinStyle(rawSkin: string): CardSkinMetaStyle {
  const skin = migrateSkinId(rawSkin);
  const pal = CARD_PALETTES[skin];
  const meta = getSkinMeta(skin);
  const fonts = resolveExportFonts();
  const cardBg = pal.cardGradient
    ? `linear-gradient(135deg, ${pal.cardGradient[0]}, ${pal.cardGradient[1]})`
    : pal.cardBg;

  return {
    skin,
    tone: meta.tone,
    paperDots: Boolean(pal.paperDots),
    cssVars: {
      "--mc-bg": pal.bg,
      "--mc-card-bg": cardBg,
      "--mc-border": pal.border,
      "--mc-accent": pal.accent,
      "--mc-text": pal.text,
      "--mc-muted": pal.muted,
      "--mc-shadow": pal.shadow,
      "--mc-radius": `${pal.radius}px`,
      "--mc-font": fonts.editor || pal.font,
      "--mc-code-font": fonts.code || '"SFMono-Regular", Consolas, Menlo, monospace',
    },
  };
}

export function getCardMotifDataUrl(rawSkin: string): string {
  const skin = migrateSkinId(rawSkin);
  const cached = motifCache.get(skin);
  if (cached !== undefined) return cached;
  try {
    const scale = SHEET_WIDTH / 360;
    const motifH = Math.round(300 * scale);
    const canvas = document.createElement("canvas");
    canvas.width = SHEET_WIDTH;
    canvas.height = motifH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.scale(scale, scale);
    drawQuoteMotif(ctx, skin, 300 - (SHEET_PADDING + SHEET_HEIGHT - FOOTER_Y) / scale);
    const url = canvas.toDataURL("image/png");
    motifCache.set(skin, url);
    return url;
  } catch {
    return "";
  }
}

export function toReactCardStyle(style: CardSkinMetaStyle): CSSProperties {
  return style.cssVars as CSSProperties;
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] || ch,
  );
}

function blobToDataUrl(blob: Blob, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const onAbort = () => reader.abort();
    reader.onloadend = () => signal?.removeEventListener("abort", onAbort);
    reader.onerror = reader.onabort = () => reject(reader.error ?? new Error("读取图片失败"));
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (result.startsWith("data:")) resolve(result);
      else reject(new Error("图片格式无效"));
    };
    reader.readAsDataURL(blob);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function createImageFallback(reason = "图片无法加载，可在原稿查看"): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "mc-img-fallback";
  el.textContent = reason;
  return el;
}

/** 阶段一：解析 Markdown/MDX，转换 Mermaid 流程图并内联本地/可跨域图片 */
export async function prepareMultiCardSource(
  input: MultiCardSourceInput,
  signal?: AbortSignal,
): Promise<PreparedMultiCardSource> {
  const useMdx = input.mdx ?? isMdxPath(input.filePath || input.title);
  const host = document.createElement("div");
  host.innerHTML = markdownToCleanHtml(input.markdown, {
    renderMath: true,
    softLineBreaks: input.softLineBreaks ?? false,
    upgradeTasks: true,
    highlightCode: true,
    mdx: useMdx,
    mdxMode: useMdx ? "publish" : undefined,
  });

  let diagramFallbackCount = 0;
  const mermaidBlocks = findMermaidBlocks(host);
  if (mermaidBlocks.length > 0) {
    const images = await platformDiagramImages(mermaidBlocks, signal);
    for (const { pre } of mermaidBlocks) {
      const img = images.get(pre);
      if (img) {
        const figure = document.createElement("figure");
        figure.className = "mc-diagram";
        img.removeAttribute("style");
        figure.append(img);
        pre.replaceWith(figure);
      } else {
        diagramFallbackCount++;
      }
    }
  }

  let failedImageCount = 0;
  const imgs = [...host.querySelectorAll("img")];
  await Promise.all(
    imgs.map(async (img) => {
      if (signal?.aborted) return;
      const src = (img.getAttribute("src") || "").trim();
      if (!src) {
        img.replaceWith(createImageFallback());
        failedImageCount++;
        return;
      }
      if (src.startsWith("data:")) return;

      const localPath = resolveLocalFilePath(src, input.filePath ?? null);
      if (localPath) {
        try {
          const res = await bridge.readImageBase64(localPath);
          img.setAttribute("src", `data:${res.mime};base64,${res.base64}`);
        } catch {
          img.replaceWith(createImageFallback());
          failedImageCount++;
        }
        return;
      }

      if (/^https?:\/\//i.test(src)) {
        try {
          const response = await fetch(src, { mode: "cors", signal });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const blob = await response.blob();
          const dataUrl = await blobToDataUrl(blob, signal);
          img.setAttribute("src", dataUrl);
        } catch {
          if (!signal?.aborted) {
            img.replaceWith(createImageFallback());
            failedImageCount++;
          }
        }
        return;
      }

      // blob: 或无法解析的相对路径
      try {
        const response = await fetch(src, { signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        img.setAttribute("src", await blobToDataUrl(blob, signal));
      } catch {
        if (!signal?.aborted) {
          img.replaceWith(createImageFallback());
          failedImageCount++;
        }
      }
    }),
  );

  const fallbackTitle = input.title.trim().replace(/\.(?:md|markdown|mdown|mdx)$/i, "") || "未命名";
  const firstH1 = host.querySelector("h1");
  const hasFirstH1 = Boolean(firstH1 && firstH1.textContent?.trim());
  const title = hasFirstH1 ? firstH1!.textContent!.trim() : fallbackTitle;
  const titleHtml = hasFirstH1 ? firstH1!.innerHTML : escapeHtml(fallbackTitle);

  const introP = [...host.querySelectorAll("p")].find((p) => {
    if (p.closest("blockquote, .callout-box, li, table, .mdx-ui-callout, .mdx-ui-details-static")) {
      return false;
    }
    return Boolean(p.textContent?.trim());
  });
  const introHtml = introP ? introP.innerHTML : "";

  return {
    title,
    titleHtml,
    introHtml,
    bodyHtml: host.innerHTML,
    hasFirstH1,
    failedImageCount,
    diagramFallbackCount,
  };
}

function isHeadingTag(el: Element): boolean {
  return /^H[1-6]$/i.test(el.tagName);
}

function getTableElement(el: Element): HTMLTableElement | null {
  if (el.tagName === "TABLE") return el as HTMLTableElement;
  if (el.classList.contains("table-scroll")) {
    return el.querySelector(":scope > table");
  }
  return null;
}

function estimateBlockHeight(el: Element): number {
  const tag = el.tagName.toUpperCase();
  const textLen = (el.textContent || "").trim().length;
  const lineChars = 25;

  if (tag === "HR") return 51;
  if (/^H[1-6]$/.test(tag)) {
    const level = Number(tag[1]);
    const font = [0, 40, 34, 29, 26, 26, 26][level];
    const rows = Math.max(1, Math.ceil(textLen / Math.max(10, Math.floor(BODY_WIDTH / font))));
    return rows * Math.round(font * 1.38) + 38;
  }
  if (tag === "FIGURE" || tag === "IMG") return 320;
  if (tag === "PRE") {
    const lines = Math.max(1, (el.textContent || "").split("\n").length);
    return lines * 32 + 72;
  }
  const table = getTableElement(el);
  if (table) {
    const rows = Math.max(1, table.querySelectorAll("tr").length);
    return rows * 56 + 32;
  }
  if (tag === "UL" || tag === "OL") {
    const items = [...el.children].filter((c) => c.tagName === "LI");
    if (!items.length) return 48;
    return items.reduce((sum, li) => sum + estimateBlockHeight(li), 28);
  }
  if (tag === "LI") {
    const rows = Math.max(1, Math.ceil(textLen / lineChars));
    return rows * 46 + 12;
  }
  if (el.classList.contains("katex-display")) return 110;
  const rows = Math.max(1, Math.ceil(textLen / lineChars));
  return rows * 46 + 24;
}

function measureHeight(el: HTMLElement): number {
  const rect = el.getBoundingClientRect();
  if (rect.height > 0) {
    const cs = window.getComputedStyle(el);
    const mt = parseFloat(cs.marginTop) || 0;
    const mb = parseFloat(cs.marginBottom) || 0;
    return rect.height + mt + mb;
  }
  return estimateBlockHeight(el);
}

function splitParagraphElement(p: Element, measure: (el: HTMLElement) => number): HTMLElement[] {
  const raw = p.textContent || "";
  if (!raw.trim()) return [];
  const pieces = raw.match(/[^。！？；.!?\n]+[。！？；.!?\n]*/g) ?? [raw];
  const chunks: HTMLElement[] = [];
  let buffer = "";

  const pushChunk = (text: string) => {
    if (!text.trim()) return;
    const node = document.createElement("p");
    node.textContent = text;
    chunks.push(node);
  };

  for (const piece of pieces) {
    const candidate = buffer + piece;
    const test = document.createElement("p");
    test.textContent = candidate;
    if (buffer && measure(test) > BODY_MAX_HEIGHT - 40) {
      pushChunk(buffer);
      buffer = piece;
    } else {
      buffer = candidate;
    }
    // 单个句子仍超高时按字符切分
    while (buffer.length > 1) {
      const check = document.createElement("p");
      check.textContent = buffer;
      if (measure(check) <= BODY_MAX_HEIGHT - 40) break;
      let cut = Math.floor(buffer.length / 2);
      while (cut > 20) {
        const half = document.createElement("p");
        half.textContent = buffer.slice(0, cut);
        if (measure(half) <= BODY_MAX_HEIGHT - 40) break;
        cut = Math.floor(cut * 0.8);
      }
      pushChunk(buffer.slice(0, cut));
      buffer = buffer.slice(cut);
    }
  }
  pushChunk(buffer);
  return chunks;
}

function splitListElement(
  list: Element,
  maxHeight: number,
  measure: (el: HTMLElement) => number,
): HTMLElement[] {
  const items = [...list.children].filter((child) => child.tagName === "LI");
  if (items.length <= 1) return [list.cloneNode(true) as HTMLElement];

  const isOrdered = list.tagName === "OL";
  const baseStart = isOrdered ? Number(list.getAttribute("start") || "1") : 1;
  const groups: HTMLElement[] = [];
  let current: HTMLElement | null = null;
  let count = 0;

  const makeShell = (startNum: number) => {
    const shell = list.cloneNode(false) as HTMLElement;
    if (isOrdered && startNum !== 1) shell.setAttribute("start", String(startNum));
    else if (isOrdered) shell.removeAttribute("start");
    return shell;
  };

  for (const item of items) {
    if (!current) current = makeShell(baseStart + count);
    current.append(item.cloneNode(true));
    if (current.children.length > 1 && measure(current) > maxHeight) {
      const last = current.lastElementChild!;
      last.remove();
      groups.push(current);
      current = makeShell(baseStart + count);
      current.append(last);
    }
    count++;
  }
  if (current && current.children.length > 0) groups.push(current);
  return groups;
}

function splitTableWrapper(
  wrapper: Element,
  maxHeight: number,
  measure: (el: HTMLElement) => number,
): HTMLElement[] {
  const table = getTableElement(wrapper);
  if (!table) return [wrapper.cloneNode(true) as HTMLElement];
  const thead = table.querySelector(":scope > thead");
  const tbody = table.querySelector(":scope > tbody");
  const rows = tbody ? [...tbody.querySelectorAll(":scope > tr")] : [];
  if (rows.length <= 1) return [wrapper.cloneNode(true) as HTMLElement];

  const isScrollWrap = wrapper.classList.contains("table-scroll");
  const makeShell = () => {
    const nextTable = table.cloneNode(false) as HTMLTableElement;
    if (thead) nextTable.append(thead.cloneNode(true));
    const nextBody = document.createElement("tbody");
    nextTable.append(nextBody);
    if (!isScrollWrap) return { root: nextTable as HTMLElement, tbody: nextBody };
    const wrap = wrapper.cloneNode(false) as HTMLElement;
    wrap.append(nextTable);
    return { root: wrap, tbody: nextBody };
  };

  const parts: HTMLElement[] = [];
  let current = makeShell();
  for (const row of rows) {
    current.tbody.append(row.cloneNode(true));
    if (current.tbody.children.length > 1 && measure(current.root) > maxHeight) {
      const last = current.tbody.lastElementChild!;
      last.remove();
      parts.push(current.root);
      current = makeShell();
      current.tbody.append(last);
    }
  }
  if (current.tbody.children.length > 0) parts.push(current.root);
  return parts;
}

function splitPreElement(
  pre: Element,
  maxHeight: number,
  measure: (el: HTMLElement) => number,
): HTMLElement[] {
  const code = pre.querySelector(":scope > code");
  const text = (code ?? pre).textContent || "";
  const lines = text.split("\n");
  if (lines.length <= 2) return [pre.cloneNode(true) as HTMLElement];

  const parts: HTMLElement[] = [];
  let buffer: string[] = [];

  const makePre = (chunkLines: string[]) => {
    const nextPre = pre.cloneNode(false) as HTMLElement;
    if (code) {
      const nextCode = code.cloneNode(false) as HTMLElement;
      nextCode.textContent = chunkLines.join("\n");
      nextPre.append(nextCode);
    } else {
      nextPre.textContent = chunkLines.join("\n");
    }
    return nextPre;
  };

  for (const line of lines) {
    buffer.push(line);
    if (buffer.length > 1 && measure(makePre(buffer)) > maxHeight) {
      buffer.pop();
      parts.push(makePre(buffer));
      buffer = [line];
    }
  }
  if (buffer.length > 0) parts.push(makePre(buffer));
  return parts;
}

function pageHasMath(html: string): boolean {
  return html.includes("katex");
}

/** 阶段二：按真实 DOM 高度分页（切皮肤/分页模式/封面时瞬时重排） */
export function paginateMultiCardPages(
  prepared: PreparedMultiCardSource,
  options: MultiCardPaginateOptions,
): MultiCardPlan {
  const skinStyle = getCardSkinStyle(options.skin);
  const mode = options.mode ?? "auto";
  const includeCover = Boolean(options.includeCover);

  // 离屏测量容器
  const measureCard = document.createElement("div");
  measureCard.className = "mc-card";
  measureCard.dataset.tone = skinStyle.tone;
  measureCard.style.cssText =
    "position:fixed;left:-99999px;top:0;height:auto;visibility:hidden;pointer-events:none;";
  for (const [k, v] of Object.entries(skinStyle.cssVars)) {
    measureCard.style.setProperty(k, v);
  }
  const measureBody = document.createElement("div");
  measureBody.className = "mc-body";
  measureBody.style.cssText = `padding:0;width:${BODY_WIDTH}px;`;
  measureCard.append(measureBody);
  document.body.append(measureCard);

  const measure = (el: HTMLElement): number => {
    measureBody.replaceChildren(el.cloneNode(true));
    return measureHeight(measureBody.firstElementChild as HTMLElement);
  };

  const pages: MultiCardPage[] = [];

  try {
    if (includeCover) {
      const intro = prepared.introHtml ? `<p class="mc-cover-intro">${prepared.introHtml}</p>` : "";
      const coverHtml = `<h1 class="mc-cover-title">${prepared.titleHtml}</h1>${intro}`;
      pages.push({ kind: "cover", html: coverHtml, hasMath: pageHasMath(coverHtml) });
    }

    const source = document.createElement("div");
    source.innerHTML = prepared.bodyHtml;
    const rawBlocks = [...source.children] as HTMLElement[];
    let skippedFirstH1 = false;
    const blocks = rawBlocks.filter((el) => {
      if (includeCover && prepared.hasFirstH1 && !skippedFirstH1 && el.tagName === "H1") {
        skippedFirstH1 = true;
        return false;
      }
      return true;
    });

    let currentNodes: HTMLElement[] = [];
    let currentHeight = 0;

    const flush = () => {
      if (!currentNodes.length) return;
      const html = currentNodes.map((n) => n.outerHTML).join("");
      pages.push({ kind: "body", html, hasMath: pageHasMath(html) });
      currentNodes = [];
      currentHeight = 0;
    };

    const pushNode = (node: HTMLElement, h?: number) => {
      const height = h ?? measure(node);
      if (currentNodes.length > 0 && currentHeight + height > BODY_MAX_HEIGHT) {
        flush();
      }
      currentNodes.push(node);
      currentHeight += height;
    };

    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      const tag = block.tagName.toUpperCase();

      if (mode === "hr" && tag === "HR") {
        flush();
        continue;
      }
      if (mode === "heading" && tag === "H2" && currentNodes.length > 0) {
        flush();
      }
      if (tag === "HR") {
        if (!currentNodes.length || i === blocks.length - 1) continue;
        const h = measure(block);
        if (currentHeight + h > BODY_MAX_HEIGHT) continue;
        pushNode(block, h);
        continue;
      }

      const h = measure(block);

      // 标题防孤行：页末放不下标题 + 下一块（或最小跟随高度）时整块推到下一页
      if (isHeadingTag(block) && currentNodes.length > 0) {
        const next = blocks[i + 1];
        const nextReserve = next
          ? Math.min(HEADING_MIN_FOLLOW_HEIGHT, measure(next))
          : HEADING_MIN_FOLLOW_HEIGHT;
        if (currentHeight + h + nextReserve > BODY_MAX_HEIGHT) {
          flush();
        }
      }

      if (currentHeight + h <= BODY_MAX_HEIGHT) {
        pushNode(block, h);
        continue;
      }

      // 整体放不下时，尝试拆分列表、表格、代码块或长段落
      if (tag === "UL" || tag === "OL") {
        const remaining = BODY_MAX_HEIGHT - currentHeight;
        const chunks = splitListElement(
          block,
          currentNodes.length > 0 && remaining >= 140 ? remaining : BODY_MAX_HEIGHT,
          measure,
        );
        if (chunks.length > 1) {
          chunks.forEach((chunk) => pushNode(chunk));
          continue;
        }
      } else if (getTableElement(block)) {
        if (currentNodes.length > 0) flush();
        if (measure(block) <= BODY_MAX_HEIGHT) {
          pushNode(block);
          continue;
        }
        splitTableWrapper(block, BODY_MAX_HEIGHT, measure).forEach((chunk) => pushNode(chunk));
        continue;
      } else if (tag === "PRE") {
        if (currentNodes.length > 0) flush();
        if (measure(block) <= BODY_MAX_HEIGHT) {
          pushNode(block);
          continue;
        }
        splitPreElement(block, BODY_MAX_HEIGHT, measure).forEach((chunk) => pushNode(chunk));
        continue;
      } else if (tag === "P" && h > BODY_MAX_HEIGHT) {
        if (currentNodes.length > 0) flush();
        splitParagraphElement(block, measure).forEach((chunk) => pushNode(chunk));
        continue;
      }

      if (currentNodes.length > 0) flush();
      pushNode(block, h);
    }

    flush();
  } finally {
    measureCard.remove();
  }

  if (!pages.length) {
    const html = `<h1 class="mc-cover-title">${prepared.titleHtml}</h1>`;
    pages.push({ kind: "body", html, hasMath: false });
  }

  return {
    title: prepared.title,
    author: options.author?.trim() || APP_NAME,
    date: new Date().toLocaleDateString("zh-CN"),
    skin: skinStyle.skin,
    pages,
  };
}

function pageNumber(number: number, total: number) {
  return String(number).padStart(Math.max(2, String(total).length), "0");
}

function safeTitle(title: string): string {
  const clean = Array.from(title)
    .filter((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127)
    .join("")
    .replace(/[\\/:*?"<>|]/g, "")
    .trim();
  const base =
    Array.from(clean)
      .slice(0, 60)
      .join("")
      .replace(/[. ]+$/, "") || "未命名";
  return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(base) ? `_${base}` : base;
}

export function multiCardFolderName(title: string, number: number): string {
  return `${safeTitle(title)}-图文卡片${number > 1 ? `-${number}` : ""}`;
}

/** 页索引从零开始，文件名和页脚从 01 开始。 */
export function buildMultiCardFileName(title: string, index: number, total: number): string {
  return `${safeTitle(title)}-${pageNumber(index + 1, total)}.png`;
}

export function formatMultiCardFooterRight(plan: MultiCardPlan, pageIndex: number): string {
  const page = plan.pages[pageIndex];
  if (page?.kind === "cover") return plan.date;
  const total = plan.pages.length;
  return `${pageNumber(pageIndex + 1, total)} / ${pageNumber(total, total)}`;
}

/** 构建真实 900 × 1200 卡片 DOM 节点，供 SnapDOM 离屏导出使用 */
export function buildMultiCardCardElement(
  plan: MultiCardPlan,
  pageIndex: number,
  rawSkin: string = plan.skin,
): HTMLDivElement {
  const page = plan.pages[pageIndex];
  if (!page) throw new RangeError("找不到这一页");

  const skinStyle = getCardSkinStyle(rawSkin);
  const card = document.createElement("div");
  card.className = `mc-card${page.kind === "cover" ? " is-cover" : ""}`;
  card.dataset.tone = skinStyle.tone;
  if (skinStyle.paperDots) card.dataset.paperDots = "true";
  for (const [k, v] of Object.entries(skinStyle.cssVars)) {
    card.style.setProperty(k, v);
  }

  const sheet = document.createElement("div");
  sheet.className = "mc-sheet";

  const motifUrl = getCardMotifDataUrl(skinStyle.skin);
  if (motifUrl) {
    const motif = document.createElement("img");
    motif.className = "mc-motif";
    motif.alt = "";
    motif.src = motifUrl;
    sheet.append(motif);
  }

  const accentBar = document.createElement("div");
  accentBar.className = "mc-accent-bar";
  sheet.append(accentBar);

  const body = document.createElement("div");
  body.className = "mc-body";
  body.innerHTML = page.html;
  sheet.append(body);

  const footer = document.createElement("div");
  footer.className = "mc-footer";
  const authorEl = document.createElement("span");
  authorEl.className = "mc-author";
  authorEl.textContent = plan.author;
  const numEl = document.createElement("span");
  numEl.className = "mc-page-num";
  numEl.textContent = formatMultiCardFooterRight(plan, pageIndex);
  footer.append(authorEl, numEl);
  sheet.append(footer);

  card.append(sheet);
  return card;
}

/** 阶段三：按需调用 SnapDOM 将指定页导出为 900 × 1200 高清 PNG */
export async function renderMultiCardPngBytes(
  plan: MultiCardPlan,
  pageIndex: number,
  skin: string = plan.skin,
  signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  if (signal?.aborted) throw new DOMException("已取消", "AbortError");
  const page = plan.pages[pageIndex];
  if (!page) throw new RangeError("找不到这一页");

  const { snapdom } = await import("@zumer/snapdom");
  if (signal?.aborted) throw new DOMException("已取消", "AbortError");

  const mount = document.createElement("div");
  mount.style.cssText = "position:fixed;left:-99999px;top:0;pointer-events:none;";
  const card = buildMultiCardCardElement(plan, pageIndex, skin);
  mount.append(card);
  document.body.append(mount);

  try {
    const imgs = [...card.querySelectorAll("img")];
    await Promise.all(imgs.map((img) => Promise.resolve(img.decode?.()).catch(() => {})));
    if (page.hasMath && document.fonts?.ready) {
      await Promise.resolve(document.fonts.ready).catch(() => {});
    }
    if (signal?.aborted) throw new DOMException("已取消", "AbortError");

    const blob = await snapdom.toBlob(card, {
      format: "png",
      scale: 1,
      dpr: 1,
      embedFonts: page.hasMath ? true : false,
    });
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    mount.remove();
  }
}
