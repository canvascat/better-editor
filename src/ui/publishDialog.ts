// 发布工作台：一稿多发复制、金句卡片与 Word / PDF / HTML 导出
// 只通过 initPublishDialog 注入的 getter 访问编辑器，不反向依赖 main.ts

import { ensureAppDialogsMounted } from "../components/mountAppDialogs";
import { isMdxPath } from "../utils/docExt";
import { bridge } from "../services/bridge";
import {
  buildPlatformArticle,
  buildPlatformHtml,
  buildPrintHtml,
  buildStandaloneHtml,
  consumeLastHtmlMissingImages,
  consumeLastPrintMissingImages,
  copyRichHtml,
  exportDocxBytes,
  type PlatformArticle,
  type PublishPlatform,
  type PublishThemeKey,
} from "../services/publish";
import {
  closeProgressDialog,
  closePublishDialogState,
  dialogStore,
  setProgressDialogState,
  setPublishDialogState,
  type PublishTab,
} from "../store/dialogStore";
import { migrateSkinId, type SkinId } from "../styles/skins";
import { flushReactUpdate } from "./reactMount";

export type { PublishTab };

export interface PublishDialogDeps {
  isLargeFile?: () => boolean;
  prepare?: () => boolean;
  getSoftLineBreaks?: () => boolean;
  isMdxEnabled?: () => boolean;
  getMarkdown: () => string;
  getActiveTab: () => { id?: string; title: string; path: string | null };
  getSelectionText: () => string;
  getEditorText: () => string;
  getEditorJson: () => Parameters<typeof exportDocxBytes>[0];
  getEditorDom: () => HTMLElement | null;
  isSourceMode: () => boolean;
  getFallbackSkin: () => SkinId | undefined;
  showToast: (msg: string) => void;
  onRunCnTypography?: () => void;
}

let deps: PublishDialogDeps | null = null;

function d(): PublishDialogDeps {
  if (!deps) throw new Error("发布弹窗尚未初始化");
  return deps;
}

export function initPublishDialog(next: PublishDialogDeps): void {
  deps = next;
}

export function switchPublishTab(name: PublishTab): void {
  flushReactUpdate(() => {
    setPublishDialogState({ tab: name });
  });
}

function captureDocument(includeDom = false) {
  const { id, title, path } = d().getActiveTab();
  const markdown = d().getMarkdown();
  // 富文本打印需要保留公式和代码高亮，不能在选择保存位置后再读编辑器。
  const editorDom =
    includeDom && !d().isSourceMode() ? (d().getEditorDom()?.cloneNode(true) as HTMLElement) : null;
  return {
    tabId: id,
    workspaceId: bridge.getActiveWorkspace()?.id,
    title,
    filePath: path,
    markdown,
    editorDom,
    softLineBreaks: d().getSoftLineBreaks?.(),
    mdx: (d().isMdxEnabled?.() ?? true) && isMdxPath(path || title),
  };
}

export function getMultiCardSnapshot() {
  const snapshot = preview;
  if (!snapshot) return null;
  const { title, markdown, workspaceId, filePath, softLineBreaks, mdx } = snapshot;
  const openSeq = dialogStore.getState().publish.openSeq;
  return {
    title,
    markdown,
    filePath,
    softLineBreaks,
    mdx,
    isCurrent: () => {
      const state = dialogStore.getState().publish;
      return (
        state.open &&
        state.openSeq === openSeq &&
        isSamePublishTab() &&
        workspaceId === bridge.getActiveWorkspace()?.id
      );
    },
    showToast: d().showToast,
  };
}

function exportExtraArgs(doc: {
  softLineBreaks?: boolean;
  mdx?: boolean;
}): [] | [boolean] | [boolean | undefined, boolean] {
  if (doc.mdx) return [doc.softLineBreaks, true];
  return doc.softLineBreaks === undefined ? [] : [doc.softLineBreaks];
}

type PublishDocument = ReturnType<typeof captureDocument>;
let preview: (PublishDocument & { article: PlatformArticle | null }) | null = null;
let previewSequence = 0;
let previewController: AbortController | undefined;

export function invalidatePublish(): void {
  if (!preview && !dialogStore.getState().publish.open) return;
  previewSequence++;
  previewController?.abort();
  previewController = undefined;
  preview = null;
  flushReactUpdate(() => {
    closePublishDialogState();
  });
}

function blocked(): boolean {
  if (!d().isLargeFile?.() && d().prepare?.() === false) return true;
  if (!d().isLargeFile?.()) return false;
  d().showToast("大文件暂不支持整篇导出或发布，请先拆分");
  return true;
}

function exportDocument(includeDom = false): PublishDocument {
  // 命令面板也能直接导出，关闭发布窗口后不能继续用上一次预览。
  return dialogStore.getState().publish.open && preview ? preview : captureDocument(includeDom);
}

// 发布预览和富文本复制使用同一份内联样式，避免平台过滤伪元素后丢失引号。
function platformArticle(result: PlatformArticle) {
  const tpl = document.createElement("template");
  tpl.innerHTML = result.html;
  tpl.content.querySelectorAll<HTMLElement>("h2, blockquote").forEach((el) => {
    el.style.removeProperty("border-left");
    el.style.removeProperty("padding-left");
    if (el.tagName !== "BLOCKQUOTE") return;
    el.style.cssText = "margin:1.4em 1.8em;color:#526071";
    const mark = document.createElement("span");
    mark.style.cssText = "float:left;margin-left:-.72em;color:#a2acb8;font:2em/1 Georgia,serif";
    mark.textContent = "“";
    el.prepend(mark);
  });
  return { ...result, html: tpl.innerHTML };
}

export function isSamePublishTab(): boolean {
  if (!preview) return false;
  const active = d().getActiveTab();
  return preview.tabId != null
    ? preview.tabId === active.id
    : active.id == null && preview.filePath === active.path && preview.title === active.title;
}

export function notifyPublishTabChanged(): void {
  d().showToast("当前文档已切换，请重新打开发布窗口后再整理排版");
}

function refreshPublishPreview(
  doc: PublishDocument,
  nextPlatform?: PublishPlatform,
  nextThemeKey?: PublishThemeKey,
  extraState?: Partial<Parameters<typeof setPublishDialogState>[0]>,
): void {
  const sequence = ++previewSequence;
  previewController?.abort();
  previewController = new AbortController();
  const { signal } = previewController;
  const current = dialogStore.getState().publish;
  const platform = nextPlatform ?? current.platform;
  const themeKey = nextThemeKey ?? current.themeKey;
  const snapshot: NonNullable<typeof preview> = { ...doc, article: null };
  preview = snapshot;

  const isCurrent = (requireOpen: boolean) =>
    preview === snapshot &&
    previewSequence === sequence &&
    !signal.aborted &&
    (!requireOpen || dialogStore.getState().publish.open);

  const display = (result: PlatformArticle, requireOpen: boolean) => {
    if (!isCurrent(requireOpen)) return;
    const formatted = platformArticle(result);
    snapshot.article = formatted;
    flushReactUpdate(() => {
      setPublishDialogState({
        ...extraState,
        platform,
        themeKey,
        previewHtml: formatted.html,
        previewLoading: false,
      });
    });
    if (result.diagramFallbackCount) {
      d().showToast(`有 ${result.diagramFallbackCount} 张图没画出来，已保留源码`);
    }
  };

  const result = buildPlatformArticle(
    snapshot.markdown,
    platform,
    themeKey,
    signal,
    ...exportExtraArgs(snapshot),
  );
  if (!(result instanceof Promise)) {
    display(result, false);
    return;
  }

  flushReactUpdate(() => {
    setPublishDialogState({
      ...extraState,
      platform,
      themeKey,
      previewHtml: "",
      previewLoading: true,
    });
  });

  void result.then(
    (article) => display(article, true),
    () =>
      display(
        buildPlatformHtml(snapshot.markdown, platform, themeKey, ...exportExtraArgs(snapshot)),
        true,
      ),
  );
}

export function openPublishDialog(initialTab: PublishTab = "wechat", seedText?: string): void {
  if (blocked()) return;
  ensureAppDialogsMounted();
  const doc = captureDocument(true);
  const { platform, themeKey, openSeq } = dialogStore.getState().publish;

  const selected = seedText || d().getSelectionText();
  const fallback =
    d()
      .getEditorText()
      .split("\n")
      .find((l) => l.trim().length > 8) || "";
  const cardText = (selected || fallback).trim();
  const cardAuthor = `《${doc.title.replace(/\.[^.]+$/, "")}》`;
  const cardSkin = migrateSkinId(document.documentElement.dataset.skin || d().getFallbackSkin());

  refreshPublishPreview(doc, platform, themeKey, {
    open: true,
    tab: initialTab,
    cardText,
    cardAuthor,
    cardSkin,
    openSeq: openSeq + 1,
  });
}

export function closePublishDialog(): void {
  previewSequence++;
  previewController?.abort();
  previewController = undefined;
  preview = null;
  flushReactUpdate(() => {
    closePublishDialogState();
  });
}

export function handlePublishPlatformChange(platform: PublishPlatform): void {
  if (preview) {
    refreshPublishPreview(isSamePublishTab() ? captureDocument(true) : preview, platform);
  } else {
    flushReactUpdate(() => {
      setPublishDialogState({ platform });
    });
  }
}

export function handlePublishThemeChange(themeKey: PublishThemeKey): void {
  if (preview) {
    refreshPublishPreview(preview, undefined, themeKey);
  } else {
    flushReactUpdate(() => {
      setPublishDialogState({ themeKey });
    });
  }
}

export function handlePublishPreviewWidthChange(previewWidth: "desktop" | "mobile"): void {
  flushReactUpdate(() => {
    setPublishDialogState({ previewWidth });
  });
}

export function handlePublishCnFix(): void {
  if (!isSamePublishTab()) {
    notifyPublishTabChanged();
    return;
  }
  d().onRunCnTypography?.();
  if (dialogStore.getState().publish.open && preview) {
    refreshPublishPreview(captureDocument(true));
  }
}

export async function handleCopyPublishArticle(): Promise<void> {
  if (!preview?.article) return;
  const res = preview.article;
  const ok = await copyRichHtml(res.html, res.plain);
  if (!ok) {
    d().showToast("复制失败，请重试");
    return;
  }
  const extra = res.refCount ? `（含 ${res.refCount} 个文末外链脚注）` : "";
  d().showToast(`已复制，可直接到目标平台粘贴${extra}`);
}

export async function handleCopyQuoteCard(canvas: HTMLCanvasElement | null): Promise<void> {
  if (!canvas) return;
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
  if (!blob) return;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    d().showToast("高清金句卡片已复制到剪贴板！");
  } catch {
    d().showToast("当前环境不支持剪贴板写图，请点「保存 PNG」");
  }
}

export async function handleSaveQuoteCard(canvas: HTMLCanvasElement | null): Promise<void> {
  if (!preview || !canvas) return;
  const defName = `${preview.title.replace(/\.[^.]+$/, "")}-金句卡片.png`;
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
  if (!blob) return;
  const saved = await bridge.exportBinaryFile(defName, new Uint8Array(await blob.arrayBuffer()), {
    description: "PNG 图片",
    mime: "image/png",
    extensions: ["png"],
  });
  if (saved) d().showToast("高清金句卡片 PNG 已保存");
}

export async function handleExportDocx(): Promise<void> {
  if (blocked()) return;
  const tab = exportDocument();
  const defName = tab.title.replace(/\.[^.]+$/, "") + ".docx";
  try {
    const bytes = await exportDocxBytes(tab.markdown, tab.filePath, ...exportExtraArgs(tab));
    const saved = await bridge.exportBinaryFile(defName, bytes, {
      description: "Word 文档",
      mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      extensions: ["docx"],
    });
    if (saved) d().showToast("Word (.docx) 导出完成，无需 Pandoc！");
  } catch (err) {
    d().showToast(`导出 Word 失败: ${String(err)}`);
  }
}

export function showExportProgress(title: string, percent: number, text: string): void {
  ensureAppDialogsMounted();
  const pct = Math.max(0, Math.min(100, Math.round(percent)));
  flushReactUpdate(() => {
    setProgressDialogState({ open: true, title, percent: pct, text });
  });
}

export function hideExportProgress(): void {
  flushReactUpdate(() => {
    closeProgressDialog();
  });
}

type PrintAbortReason = "timeout" | "superseded";

class PrintAbortedError extends Error {
  constructor(readonly reason: PrintAbortReason) {
    super(reason === "timeout" ? "图片加载超时，已取消本次打印，请稍后重试" : "打印已取消");
    this.name = "PrintAbortedError";
  }
}

const PRINT_PREPARE_TIMEOUT_MS = 10_000;
const PRINT_SHEET_FALLBACK_MS = 120_000;
const PRINT_TIMEOUT_MESSAGE = "图片加载超时，已取消本次打印，请稍后重试";
const PRINT_FAILED_MESSAGE = "无法打印，请检查系统打印设置后重试";

let cleanupPrint: (() => void) | null = null;
let cancelPrintRun: ((reason: PrintAbortReason) => void) | null = null;
let printRunSeq = 0;
// 已真正进入系统打印阶段（准备完成、即将或正在调用 window.print）的轮次编号，0 表示当前没有。
let activePrintRunId = 0;

// 系统打印读取整个页面。打印期间只显示快照，编辑器仍可正常切换标签。
async function printSnapshot(tab: PublishDocument): Promise<void> {
  // 新一轮打印开始前先作废上一轮还没收尾的任务：立刻清理旧快照并让旧等待返回，避免旧任务迟到调起系统打印。
  cancelPrintRun?.("superseded");
  const runId = ++printRunSeq;
  let sheet: HTMLElement | null = null;
  let prepareTimer: number | undefined;
  let fallbackTimer: number | undefined;
  let aborted: PrintAbortReason | null = null;
  let rejectCancelled: ((err: PrintAbortedError) => void) | null = null;

  const cleanup = () => {
    window.clearTimeout(prepareTimer);
    prepareTimer = undefined;
    window.clearTimeout(fallbackTimer);
    fallbackTimer = undefined;
    window.removeEventListener("afterprint", onAfterprint);
    sheet?.remove();
    sheet = null;
    document.body.classList.remove("printing-article");
    if (cleanupPrint === cleanup) cleanupPrint = null;
    if (cancelPrintRun === abort) cancelPrintRun = null;
    if (activePrintRunId === runId) activePrintRunId = 0;
  };
  // afterprint 是窗口级事件，分不清属于哪一轮：只有真正在打印的当轮才能清理自己，
  // 上一轮迟到的 afterprint 不能动新一轮的快照、定时器与打印锁。
  const onAfterprint = () => {
    if (activePrintRunId !== runId) return;
    cleanup();
  };
  const abort = (reason: PrintAbortReason) => {
    if (aborted) return;
    aborted = reason;
    cleanup();
    const reject = rejectCancelled;
    rejectCancelled = null;
    reject?.(new PrintAbortedError(reason));
  };
  cancelPrintRun = abort;
  const cancelled = new Promise<never>((_, reject) => {
    rejectCancelled = reject;
  });
  void cancelled.catch(() => {});

  try {
    // 整个准备阶段共用一个 10 秒超时：构建打印稿、插入快照到所有图片解码完成，任何一步卡住都能及时收尾。
    prepareTimer = window.setTimeout(() => abort("timeout"), PRINT_PREPARE_TIMEOUT_MS);
    consumeLastPrintMissingImages();
    const html = await Promise.race([
      buildPrintHtml(tab.title, tab.markdown, tab.filePath, tab.editorDom, ...exportExtraArgs(tab)),
      cancelled,
    ]);
    if (aborted || runId !== printRunSeq) return;
    const missingImages = consumeLastPrintMissingImages();
    if (missingImages > 0) {
      d().showToast(`有 ${missingImages} 张本地图片未能嵌入，已继续准备打印`);
    }
    const page = new DOMParser().parseFromString(html, "text/html");
    const next = document.createElement("section");
    next.id = "publish-print";
    const style = document.createElement("style");
    style.media = "print";
    const rawPrintCss = page.head.querySelector("style")?.textContent ?? "";
    const katexFontFaces: FontFace[] = [];
    const fontsApi = document.fonts;
    if (fontsApi && typeof fontsApi[Symbol.iterator] === "function") {
      for (const face of fontsApi) {
        if (/KaTeX/i.test(face.family)) katexFontFaces.push(face);
      }
    }
    // 主文档已有 KaTeX @font-face 时复用 media="all" 已加载字体，避免重复声明在打印媒体切换时覆盖触发字形隐身
    style.textContent =
      katexFontFaces.length > 0 ? rawPrintCss.replace(/@font-face\s*\{[^}]*\}/gi, "") : rawPrintCss;
    next.append(style, ...page.body.childNodes);
    cleanupPrint?.();
    sheet = next;
    document.body.append(next);
    document.body.classList.add("printing-article");
    cleanupPrint = cleanup;

    const waitTasks: Promise<unknown>[] = [...next.querySelectorAll("img")].map((img) =>
      Promise.resolve(img.decode?.()).catch(() => {}),
    );
    if (next.querySelector(".katex") && fontsApi) {
      for (const face of katexFontFaces) {
        if (face.status !== "loaded") {
          waitTasks.push(Promise.resolve(face.load()).catch(() => {}));
        }
      }
      if (fontsApi.ready) {
        waitTasks.push(Promise.resolve(fontsApi.ready).catch(() => {}));
      }
    }
    await Promise.race([Promise.all(waitTasks), cancelled]);
    if (aborted || runId !== printRunSeq || !next.isConnected) return;
    // 准备完成，系统打印窗口可能停留任意长时间，不再受准备超时约束。
    window.clearTimeout(prepareTimer);
    prepareTimer = undefined;
    rejectCancelled = null;
    // 图片解码完成、真正调起系统打印前才登记 afterprint 与 120 秒兜底清理：
    // 准备阶段（尤其是图片解码等待期间）不监听 afterprint，上一轮迟到的事件清不掉本轮的 10 秒准备超时。
    activePrintRunId = runId;
    window.addEventListener("afterprint", onAfterprint, { once: true });
    // 部分系统打印窗口取消后不会发出结束事件。
    fallbackTimer = window.setTimeout(() => {
      if (activePrintRunId === runId) cleanup();
    }, PRINT_SHEET_FALLBACK_MS);
    // 浏览器同步返回 void，异步返回 Promise 时同样捕获拒绝并清理快照。
    await Promise.resolve(window.print());
  } catch (err) {
    if (cleanupPrint === cleanup) cleanup();
    if (aborted === "superseded") return;
    throw err;
  } finally {
    if (cleanupPrint !== cleanup) {
      // 未进入或已退出快照显示阶段：释放本轮定时器与取消入口，避免残留。
      window.clearTimeout(prepareTimer);
      prepareTimer = undefined;
      rejectCancelled = null;
      if (cancelPrintRun === abort) cancelPrintRun = null;
    }
  }
}

let printPreparing = false;
let printPrepareRun = 0;
let lastPrintTriggeredAt = Number.NEGATIVE_INFINITY;
const PRINT_REENTRY_WINDOW_MS = 400;

/**
 * 全局打印入口：Ctrl/⌘+P 共用，直接调起系统打印窗口。
 * 复用 printSnapshot 的排版快照（所见即所得 / 源码 / 分屏都按同一份正文重新构建），
 * 避免源码模式打出空白页或图表没有按印刷配色重绘。
 */
export async function printCurrentDocument(): Promise<void> {
  if (printPreparing || Date.now() - lastPrintTriggeredAt < PRINT_REENTRY_WINDOW_MS) return;
  if (blocked()) return;
  const run = ++printPrepareRun;
  printPreparing = true;
  lastPrintTriggeredAt = Date.now();
  try {
    const tab = exportDocument(true);
    if (!tab.markdown.trim() && !tab.editorDom?.textContent?.trim()) {
      d().showToast("当前文档为空，暂无可打印内容");
      return;
    }
    await printSnapshot(tab);
  } catch (err) {
    if (err instanceof PrintAbortedError) {
      if (err.reason === "timeout") d().showToast(PRINT_TIMEOUT_MESSAGE);
    } else {
      d().showToast(PRINT_FAILED_MESSAGE);
    }
  } finally {
    // 只释放本轮持有的锁，避免被新一轮打印接管后误释放。
    if (printPrepareRun === run) printPreparing = false;
  }
}

export async function handleExportPdf(): Promise<void> {
  if (blocked()) return;
  const tab = exportDocument(true);
  if (dialogStore.getState().publish.open) closePublishDialog();

  d().showToast("请在打印窗口中选择「另存为 PDF」（建议取消勾选页眉页脚）");
  try {
    await printSnapshot(tab);
  } catch (err) {
    const timeout = err instanceof PrintAbortedError && err.reason === "timeout";
    d().showToast(timeout ? PRINT_TIMEOUT_MESSAGE : PRINT_FAILED_MESSAGE);
  }
}

export async function handleExportHtml(): Promise<void> {
  if (blocked()) return;
  const tab = exportDocument();
  const defName = tab.title.replace(/\.[^.]+$/, "") + ".html";
  try {
    consumeLastHtmlMissingImages();
    const html = await buildStandaloneHtml(
      tab.title,
      tab.markdown,
      tab.filePath,
      ...exportExtraArgs(tab),
    );
    const missingImages = consumeLastHtmlMissingImages();
    const saved = await bridge.exportBinaryFile(defName, new TextEncoder().encode(html), {
      description: "HTML 网页",
      mime: "text/html",
      extensions: ["html"],
    });
    if (saved) {
      d().showToast(
        missingImages > 0
          ? `单文件 HTML 导出完成（有 ${missingImages} 张本地图片未能嵌入）`
          : "单文件 HTML 导出完成",
      );
    }
  } catch (err) {
    d().showToast(`导出 HTML 失败: ${String(err)}`);
  }
}

export async function handleExportEpub(signal: AbortSignal): Promise<void> {
  if (blocked() || signal.aborted) return;
  const doc = exportDocument();
  const openSeq = dialogStore.getState().publish.openSeq;
  const current = () => {
    const publish = dialogStore.getState().publish;
    return (
      !signal.aborted &&
      publish.open &&
      publish.openSeq === openSeq &&
      isSamePublishTab() &&
      bridge.getActiveWorkspace()?.id === doc.workspaceId
    );
  };
  if (!current()) return;
  try {
    const { exportEpubBytes } = await import("../services/epub");
    if (!current()) return;
    const { bytes, stats } = await exportEpubBytes(doc, { signal });
    if (!current()) return;
    const name = doc.title.replace(/\.(?:md|markdown|mdown|mdx)$/i, "") || "未命名";
    const saved = await bridge.exportBinaryFile(name + ".epub", bytes, {
      description: "EPUB 电子书",
      mime: "application/epub+zip",
      extensions: ["epub"],
    });
    if (!saved || !current()) return;
    const notes = [
      stats.missingImageCount && stats.missingImageCount + " 张图片使用占位",
      stats.diagramFallbackCount && stats.diagramFallbackCount + " 张图表保留为代码",
      stats.mathFallbackCount && stats.mathFallbackCount + " 个公式保留为源码",
    ].filter(Boolean);
    d().showToast(notes.length ? "EPUB 已导出，" + notes.join("、") : "EPUB 电子书已导出");
  } catch (error) {
    if (current())
      d().showToast(
        "EPUB 导出失败（" + (error instanceof Error ? error.message : String(error)) + "）",
      );
  }
}

export async function handleExportMarkdown(): Promise<void> {
  const tab = exportDocument();
  const defName = /\.[^.]+$/.test(tab.title) ? tab.title : `${tab.title}.md`;
  try {
    const saved = await bridge.exportBinaryFile(defName, new TextEncoder().encode(tab.markdown), {
      description: "Markdown 文档",
      mime: "text/markdown",
      extensions: ["md"],
    });
    if (saved) d().showToast("Markdown 副本已导出");
  } catch (err) {
    d().showToast(`导出 Markdown 失败: ${String(err)}`);
  }
}

/** 保持兼容的初始化入口（交互已迁入 PublishDialog React 组件） */
export function bindPublishDialogEvents(): void {
  ensureAppDialogsMounted();
}
