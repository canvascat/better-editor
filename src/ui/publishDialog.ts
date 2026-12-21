// 发布工作台：一稿多发复制、金句卡片与 Word / PDF / HTML 导出
// 只通过 initPublishDialog 注入的 getter 访问编辑器，不反向依赖 main.ts

import { ensureAppDialogsMounted } from "../components/mountAppDialogs";
import { bridge } from "../services/bridge";
import {
  buildPlatformArticle,
  buildPlatformHtml,
  buildPrintHtml,
  buildStandaloneHtml,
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
    title,
    filePath: path,
    markdown,
    editorDom,
    softLineBreaks: d().getSoftLineBreaks?.(),
  };
}

function breakArgs(doc: { softLineBreaks?: boolean }): [] | [boolean] {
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
    ...breakArgs(snapshot),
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
        buildPlatformHtml(snapshot.markdown, platform, themeKey, ...breakArgs(snapshot)),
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
    const bytes = await exportDocxBytes(tab.markdown, tab.filePath, ...breakArgs(tab));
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

let cleanupPrint: (() => void) | null = null;

// 系统打印读取整个页面。打印期间只显示快照，编辑器仍可正常切换标签。
async function printSnapshot(tab: PublishDocument): Promise<void> {
  const html = await buildPrintHtml(
    tab.title,
    tab.markdown,
    tab.filePath,
    tab.editorDom,
    ...breakArgs(tab),
  );
  const page = new DOMParser().parseFromString(html, "text/html");
  const sheet = document.createElement("section");
  sheet.id = "publish-print";
  const style = document.createElement("style");
  style.media = "print";
  style.textContent = page.head.querySelector("style")?.textContent ?? "";
  sheet.append(style, ...page.body.childNodes);
  cleanupPrint?.();
  document.body.append(sheet);
  document.body.classList.add("printing-article");
  const cleanup = () => {
    window.clearTimeout(timeout);
    window.removeEventListener("afterprint", cleanup);
    sheet.remove();
    document.body.classList.remove("printing-article");
    cleanupPrint = null;
  };
  cleanupPrint = cleanup;
  // 部分系统打印窗口取消后不会发出结束事件。
  const timeout = window.setTimeout(cleanup, 120_000);
  window.addEventListener("afterprint", cleanup, { once: true });
  try {
    await Promise.all(
      [...sheet.querySelectorAll("img")].map((img) => img.decode?.().catch(() => {})),
    );
    if (sheet.isConnected) window.print();
  } catch (err) {
    if (cleanupPrint === cleanup) cleanup();
    throw err;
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
    d().showToast(`PDF 导出失败: ${String(err)}`);
  }
}

export async function handleExportHtml(): Promise<void> {
  if (blocked()) return;
  const tab = exportDocument();
  const defName = tab.title.replace(/\.[^.]+$/, "") + ".html";
  try {
    const html = await buildStandaloneHtml(
      tab.title,
      tab.markdown,
      tab.filePath,
      ...breakArgs(tab),
    );
    const saved = await bridge.exportBinaryFile(defName, new TextEncoder().encode(html), {
      description: "HTML 网页",
      mime: "text/html",
      extensions: ["html"],
    });
    if (saved) d().showToast("单文件 HTML 导出完成");
  } catch (err) {
    d().showToast(`导出 HTML 失败: ${String(err)}`);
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
