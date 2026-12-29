// 图片路径诊断与无法加载占位提示（供富文本编辑器、分屏预览、MDX 面板共用）

import { t } from "../i18n";
import { bridge, resolveImageDisplaySrcAsync } from "../services/bridge";
import { isStandaloneFilePath } from "../services/standaloneFiles";
import { resolveLocalPath } from "./paths";

export type ImageUnavailableReason =
  | "standalone"
  | "no-workspace"
  | "outside-workspace"
  | "not-found"
  | "load-error";

export interface ImageFallbackInfo {
  reason: ImageUnavailableReason;
  title: string;
  detail: string;
  rawSrc: string;
}

export interface ImageRefDiagnosis {
  mode: "remote" | "data" | "workspace" | "unavailable";
  reason?: Exclude<ImageUnavailableReason, "not-found" | "load-error">;
}

/** 判断路径是否为单文件模式生成的虚拟路径 */
export const isStandalonePath = isStandaloneFilePath;

/** 诊断图片地址在当前文档与工作区上下文中的可解析状态 */
export function diagnoseImageRef(rawSrc: string, docPath: string | null): ImageRefDiagnosis {
  if (/^https?:/i.test(rawSrc)) return { mode: "remote" };
  if (/^(?:data:|blob:)/i.test(rawSrc)) return { mode: "data" };
  if (isStandalonePath(docPath)) return { mode: "unavailable", reason: "standalone" };
  const ws = bridge.getActiveWorkspace();
  if (!ws) return { mode: "unavailable", reason: "no-workspace" };
  const local = resolveLocalPath(docPath, rawSrc);
  if (!local || !local.startsWith(ws.rootPath + "/")) {
    return { mode: "unavailable", reason: "outside-workspace" };
  }
  return { mode: "workspace" };
}

/** 生成面向普通用户的占位提示文案 */
export function formatImageFallback(
  reason: ImageUnavailableReason,
  rawSrc: string,
): ImageFallbackInfo {
  switch (reason) {
    case "standalone":
      return {
        reason,
        title: t("imageFallback.standaloneTitle"),
        detail: t("imageFallback.standaloneDetail", { src: rawSrc }),
        rawSrc,
      };
    case "no-workspace":
      return {
        reason,
        title: t("imageFallback.noWorkspaceTitle"),
        detail: t("imageFallback.noWorkspaceDetail", { src: rawSrc }),
        rawSrc,
      };
    case "outside-workspace":
      return {
        reason,
        title: t("imageFallback.outsideTitle"),
        detail: t("imageFallback.outsideDetail", { src: rawSrc }),
        rawSrc,
      };
    case "not-found":
      return {
        reason,
        title: t("imageFallback.notFoundTitle"),
        detail: rawSrc,
        rawSrc,
      };
    case "load-error":
      return {
        reason,
        title: t("imageFallback.loadErrorTitle"),
        detail: rawSrc,
        rawSrc,
      };
  }
}

function createBrokenImageIcon(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("img-fallback-ico");

  const line = document.createElementNS(ns, "line");
  line.setAttribute("x1", "2");
  line.setAttribute("y1", "2");
  line.setAttribute("x2", "22");
  line.setAttribute("y2", "22");

  const rect = document.createElementNS(ns, "path");
  rect.setAttribute("d", "M10.41 10.41a2 2 0 1 1-2.83-2.83");

  const frame = document.createElementNS(ns, "path");
  frame.setAttribute(
    "d",
    "M3.59 3.59A1.99 1.99 0 0 0 3 5v14a2 2 0 0 0 2 2h14c.55 0 1.052-.22 1.41-.59",
  );

  const top = document.createElementNS(ns, "path");
  top.setAttribute("d", "M21 15V5a2 2 0 0 0-2-2H9");

  const hill = document.createElementNS(ns, "path");
  hill.setAttribute("d", "m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21");

  svg.append(line, top, frame, rect, hill);
  return svg;
}

/** 更新已创建的图片占位卡片内容（纯 DOM API，避免 XSS） */
export function updateImageFallbackElement(el: HTMLElement, info: ImageFallbackInfo): void {
  el.dataset.reason = info.reason;
  const titleEl = el.querySelector<HTMLElement>(".img-fallback-title");
  const srcEl = el.querySelector<HTMLElement>(".img-fallback-src");
  if (titleEl) titleEl.textContent = info.title;
  if (srcEl) {
    srcEl.textContent = info.detail;
    srcEl.title = info.rawSrc;
  }
}

/** 创建图片无法加载占位卡片 */
export function createImageFallbackElement(info?: ImageFallbackInfo): HTMLSpanElement {
  const card = document.createElement("span");
  card.className = "img-fallback-card";
  card.contentEditable = "false";
  card.setAttribute("role", "status");

  const body = document.createElement("span");
  body.className = "img-fallback-body";

  const titleEl = document.createElement("span");
  titleEl.className = "img-fallback-title";

  const srcEl = document.createElement("span");
  srcEl.className = "img-fallback-src";

  body.append(titleEl, srcEl);
  card.append(createBrokenImageIcon(), body);

  if (info) {
    updateImageFallbackElement(card, info);
  } else {
    card.hidden = true;
  }
  return card;
}

const previewImageSeq = new WeakMap<HTMLImageElement, number>();

function showPreviewFallback(
  img: HTMLImageElement,
  reason: ImageUnavailableReason,
  raw: string,
): void {
  img.hidden = true;
  img.classList.add("img-broken-hidden");
  const info = formatImageFallback(reason, raw);
  const next = img.nextElementSibling;
  if (next instanceof HTMLElement && next.classList.contains("img-fallback-card")) {
    updateImageFallbackElement(next, info);
    next.hidden = false;
    return;
  }
  const card = createImageFallbackElement(info);
  img.after(card);
}

function clearPreviewFallback(img: HTMLImageElement): void {
  img.hidden = false;
  img.classList.remove("img-broken-hidden");
  const next = img.nextElementSibling;
  if (next instanceof HTMLElement && next.classList.contains("img-fallback-card")) {
    next.remove();
  }
}

/** 为分屏预览与 MDX 面板中的图片绑定异步加载与失败占位提示 */
export function hydratePreviewImages(
  container: HTMLElement,
  docPath: string | null,
  isStillValid?: () => boolean,
): void {
  container.querySelectorAll<HTMLImageElement>("img[data-raw-src]").forEach((img) => {
    const raw = img.dataset.rawSrc || "";
    if (!raw) return;

    const seq = (previewImageSeq.get(img) ?? 0) + 1;
    previewImageSeq.set(img, seq);
    const active = () =>
      previewImageSeq.get(img) === seq &&
      img.isConnected &&
      container.contains(img) &&
      (isStillValid?.() ?? true);

    img.onload = null;
    img.onerror = null;

    const diag = diagnoseImageRef(raw, docPath);
    if (diag.mode === "unavailable") {
      img.removeAttribute("src");
      showPreviewFallback(img, diag.reason!, raw);
      return;
    }

    if (diag.mode === "remote" || diag.mode === "data") {
      clearPreviewFallback(img);
      img.onload = () => {
        if (previewImageSeq.get(img) === seq) clearPreviewFallback(img);
      };
      img.onerror = () => {
        if (previewImageSeq.get(img) === seq) showPreviewFallback(img, "load-error", raw);
      };
      return;
    }

    // 工作区图片：已有同步缓存 src 时直接绑定加载事件
    if (img.getAttribute("src")) {
      clearPreviewFallback(img);
      img.onload = () => {
        if (previewImageSeq.get(img) === seq) clearPreviewFallback(img);
      };
      img.onerror = () => {
        if (previewImageSeq.get(img) === seq) showPreviewFallback(img, "not-found", raw);
      };
      return;
    }

    clearPreviewFallback(img);
    void resolveImageDisplaySrcAsync(raw, docPath).then((resolved) => {
      if (!active()) return;
      if (!resolved) {
        showPreviewFallback(img, "not-found", raw);
        return;
      }
      img.onload = () => {
        if (previewImageSeq.get(img) === seq) clearPreviewFallback(img);
      };
      img.onerror = () => {
        if (previewImageSeq.get(img) === seq) showPreviewFallback(img, "not-found", raw);
      };
      img.src = resolved;
    });
  });
}
