// 页内查找替换条 + Ctrl+K 万能命令面板（含皮肤预览与取消恢复）

import type { Editor } from "@tiptap/core";
import MarkdownIt from "markdown-it";
import {
  getMdxComponentDesc,
  getMdxComponentTitle,
  insertMdxComponent,
  insertMdxSource,
  MDX_COMPONENT_ITEMS,
  type MdxComponentId,
} from "../editor/mdxInsert";
import { insertMermaid, MERMAID_EXAMPLE } from "../editor/mermaidInsert";
import { LARGE_FILE_BYTES, utf8Bytes } from "./largeFile";
import { ensureAppDialogsMounted } from "../components/mountAppDialogs";
import { t } from "../i18n";
import { openCmdPaletteModal } from "../store/dialogStore";
import { sourceMirror } from "./sourceMirror";
import { bridge, isMac, wasSettingsLoadFailed, type AppSettings } from "../services/bridge";
import { SKINS, getSkinDesc, getSkinDisplayName, getSkinMeta } from "../styles/skins";
import { $ } from "./dom";
import { hitIndexForLine } from "./tabSafety";
import {
  normalizeOutlineDock,
  type OutlineDock,
  type SidebarPane,
  type SidebarOptions,
} from "./sidebarState";
import {
  closeTreeContextMenu,
  closeWorkspaceDir,
  getWorkspaceFilesFlat,
  hasWorkspaceDir,
} from "./fileTree";
import { openChangelogDialog } from "./changelog";
import { openHelpDialog } from "./helpDialog";
import { openHistoryDialog } from "./historyDialog";
import {
  handleExportDocx,
  handleExportHtml,
  handleExportMarkdown,
  handleExportPdf,
  openPublishDialog,
} from "./publishDialog";
import {
  openSettingsDialog,
  setAutoSave,
  setEnableMdx,
  setReadingTime,
  setSoftLineBreaks,
} from "./settingsDialog";
import {
  activateCustomTheme,
  applyShowPublishButton,
  applySkin,
  closeSkinPopover,
  getCustomThemes,
  getDarkSkin,
  getLightSkin,
  getThemeMode,
  previewBuiltInSkin,
  previewCustomTheme,
  resetCustomAppearance,
  setThemeMode,
  toggleLightDarkSkin,
} from "./skinEngine";
import { openUpdateDialog } from "./updateDialog";
import { flushReactUpdate } from "./reactMount";
import { formatActionShortcut, formatShortcutCombo } from "./shortcuts";

export interface FindCmdDeps {
  isLargeFile?: () => boolean;
  prepare?: () => boolean;
  revision?: () => number | undefined;
  getActiveSourceInput?: () => HTMLTextAreaElement | null;
  getActiveTabId?: () => string;
  isMdxActive?: () => boolean;
  openMdxExample?: () => void;
  isSourceMode: () => boolean;
  getEditorHost: () => {
    editor: Editor;
    getHeadings: () => Array<{ level: number; text: string; pos: number }>;
    scrollToPos: (pos: number) => void;
    showFindMatch: (range: { from: number; to: number } | null) => void;
  };
  getSettings: () => AppSettings;
  showToast: (msg: string) => void;
  toggleSidebar: (force?: boolean, persist?: boolean) => void;
  /** 把大纲停靠到左侧或右侧；只在执行对应命令时读取，渲染命令列表时不调用 */
  setOutlineDock?: (target: OutlineDock) => void;
  switchSidebarPane: (pane: SidebarPane, opts?: SidebarOptions) => void;
  toggleSplitPane: (force?: boolean) => void;
  toggleSourceMode: () => void;
  toggleImmersive: () => void;
  togglePeek: () => void;
  setImmersiveWing: (wing: "mist" | "desk") => void;
  resetSplitRatio: () => void;
  setFocusMode: (on: boolean) => void;
  isFocusMode: () => boolean;
  setTypewriterMode: (on: boolean) => void;
  isTypewriterMode: () => boolean;
  stepEditorFontSize: (delta: number) => void;
  resetEditorFontSize: () => void;
  toggleEditorFullWidth: () => void;
  resetSidebarAndEditorWidths: () => void;
  runCnTypography: () => void;
  copySelectionAsMarkdown: () => Promise<void>;
  openFileByPath: (path: string) => Promise<unknown>;
  pickFolder: () => Promise<void>;
  createBrowserWorkspace?: () => Promise<void> | void;
  openWelcomeWorkspace?: () => Promise<void> | void;
  exportBrowserWorkspaceToLocal?: () => Promise<void> | void;
  openCloudWorkspace?: () => void;
}

let deps: FindCmdDeps | null = null;

function d(): FindCmdDeps {
  if (!deps) throw new Error("查找与命令面板尚未初始化");
  return deps;
}

export function initFindAndCmd(next: FindCmdDeps): void {
  deps = next;
}

// ---------- 页内查找替换 ----------
let findHits: Array<{ from: number; to: number; text: string }> = [];
let findTerm = "";
let findIdx = -1;
let foundAt = "";
const large = () => Boolean(d().isLargeFile?.());
const version = () => `${d().getActiveTabId?.()}/${d().revision?.()}/${d().isSourceMode()}`;
const patternFor = (term: string) => new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
function findLarge(term: string, step: number, start?: number) {
  const text = $<HTMLTextAreaElement>("source-editor").value;
  const re = patternFor(term);
  const prior = findTerm === term && foundAt === version() ? findHits[0] : undefined;
  let match: RegExpExecArray | null = null;
  if (step > 0) {
    re.lastIndex = start ?? prior?.to ?? 0;
    match = re.exec(text) ?? re.exec(text);
  } else {
    const before = prior?.from ?? text.length;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (m.index >= before && match && match.index < before) break;
      match = m;
    }
  }
  foundAt = version();
  findTerm = term;
  findHits = match
    ? [{ from: match.index, to: match.index + match[0].length, text: match[0] }]
    : [];
  findIdx = match ? 0 : -1;
  $("find-count").textContent = match ? t("cmd.findFound") : t("cmd.findNotFound");
  if (match) selectSourceRange(match.index, match.index + match[0].length);
}

export function openFindBar(): void {
  $("findbar").classList.remove("hidden");
  const inp = $<HTMLInputElement>("find-input");
  inp.focus();
  inp.select();
  if (inp.value && !large()) {
    rebuildFindHits(inp.value);
    jumpFind(1);
  }
}

export function isFindBarFocused(): boolean {
  const bar = $("findbar");
  return !bar.classList.contains("hidden") && bar.contains(document.activeElement);
}

export function closeFindBar(): void {
  $("findbar").classList.add("hidden");
  $("find-input").blur();
  findHits = [];
  findIdx = -1;
  showFindMatch(null);
  // 同步交还焦点，避免下一帧才执行的聚焦打断刚打开的大纲目录。
  if (d().isSourceMode()) $("source-editor").focus({ preventScroll: true });
  else d().getEditorHost().editor.view.focus();
}

export function resetFindHits(): void {
  const visible = !$("findbar").classList.contains("hidden");
  const term = visible ? $<HTMLInputElement>("find-input").value : "";
  rebuildFindHits(term);
  if (term && !large()) jumpFind(1);
}

export function revealSearchHit(term: string, line: number, markdown: string): void {
  $<HTMLInputElement>("find-input").value = term;
  if (large() && term) {
    let start = 0;
    for (let i = 1; i < line; i++) {
      const end = markdown.indexOf("\n", start);
      if (end < 0) break;
      start = end + 1;
    }
    findLarge(term, 1, start);
    return;
  }
  rebuildFindHits(term);
  if (!findHits.length) return;
  jumpFind(1 + Math.min(findHits.length - 1, hitIndexForLine(markdown, term, line)));
}

export function selectSourceRange(
  from: number,
  to: number,
  src = $<HTMLTextAreaElement>("source-editor"),
): void {
  if (large()) {
    src.focus();
    src.setSelectionRange(from, to);
    return;
  }
  const input = $("find-input");
  if (document.activeElement !== input) src.focus({ preventScroll: true });
  src.setSelectionRange(from, to);
  const y = sourceMirror(src).offset(from);
  const line = src.value.slice(0, from).split("\n").length - 1;
  src.scrollTop = Math.max(0, y - src.clientHeight / 2);
  src.dispatchEvent(new CustomEvent("split-locate", { detail: { line, y } }));
}

function showFindMatch(range: { from: number; to: number } | null): void {
  if (range && d().isSourceMode()) selectSourceRange(range.from, range.to);
  else d().getEditorHost().showFindMatch(range);
}

export function rebuildFindHits(term: string): void {
  findHits = [];
  findIdx = -1;
  findTerm = term;
  foundAt = version();
  if (large()) {
    $("find-count").textContent = "";
    return;
  }
  if (!term) {
    $("find-count").textContent = "0/0";
    showFindMatch(null);
    return;
  }
  // 直接在原文上匹配，避免 İ 等字符转小写后改变后续位置。
  const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  const collect = (text: string, pos: number) => {
    for (const match of text.matchAll(pattern)) {
      const from = pos + match.index;
      findHits.push({ from, to: from + match[0].length, text: match[0] });
    }
  };
  if (d().isSourceMode()) collect($<HTMLTextAreaElement>("source-editor").value, 0);
  else
    d()
      .getEditorHost()
      .editor.state.doc.descendants((node, pos) => {
        if (node.isText && node.text) collect(node.text, pos);
      });
  $("find-count").textContent = findHits.length ? `0/${findHits.length}` : "0/0";
  if (!findHits.length) showFindMatch(null);
}

export function jumpFind(step: number): void {
  const term = $<HTMLInputElement>("find-input").value;
  if (!term) return;
  if (large()) {
    findLarge(term, step);
    return;
  }
  // 两种编辑视图都在输入时递增版本号，只在用户继续查找时重算位置。
  const stale = findTerm === term && foundAt !== version();
  if (stale || findTerm !== term || !findHits.length) rebuildFindHits(term);
  if (!findHits.length) return;
  if (stale) {
    const src = d().isSourceMode() ? $<HTMLTextAreaElement>("source-editor") : null;
    const selection = d().getEditorHost().editor.state.selection;
    if (step > 0) {
      const cursor = src ? src.selectionEnd : selection.to;
      const next = findHits.findIndex((hit) => hit.from >= cursor);
      findIdx = next < 0 ? 0 : next;
    } else {
      const cursor = src ? src.selectionStart : selection.from;
      findIdx = findHits.length - 1;
      while (findIdx >= 0 && findHits[findIdx].to > cursor) findIdx--;
      if (findIdx < 0) findIdx = findHits.length - 1;
    }
  } else {
    if (findIdx < 0 && step < 0) findIdx = 0;
    findIdx = (((findIdx + step) % findHits.length) + findHits.length) % findHits.length;
  }
  const { from, to } = findHits[findIdx];
  showFindMatch({ from, to });
  $("find-count").textContent = `${findIdx + 1}/${findHits.length}`;
}

function replaceCurrentHit(): void {
  if (d().prepare?.() === false) return;
  if (foundAt !== version()) {
    if (!large()) jumpFind(1);
    return;
  }
  if (findIdx < 0 || findIdx >= findHits.length) return;
  const rep = $<HTMLInputElement>("replace-input").value;
  const hit = findHits[findIdx];
  const term = $<HTMLInputElement>("find-input").value;
  const src = d().isSourceMode() ? $<HTMLTextAreaElement>("source-editor") : null;
  const { state, view } = d().getEditorHost().editor;
  const text = src
    ? src.value.slice(hit.from, hit.to)
    : hit.to <= state.doc.content.size
      ? state.doc.textBetween(hit.from, hit.to, "\n")
      : "";
  if (findTerm !== term || text !== hit.text) {
    resetFindHits();
    return;
  }
  if (src) {
    src.setRangeText(rep, hit.from, hit.to);
    src.dispatchEvent(new Event("input", { bubbles: true }));
  } else view.dispatch(state.tr.insertText(rep, hit.from, hit.to).setMeta("blueBulkEdit", true));
  if (large()) {
    findLarge(term, 1, hit.from + rep.length);
    return;
  }
  const nextFrom = hit.from + rep.length;
  rebuildFindHits(term);
  if (findHits.length) {
    const nextIdx = findHits.findIndex((item) => item.from >= nextFrom);
    findIdx = nextIdx < 0 ? 0 : nextIdx;
    showFindMatch(findHits[findIdx]);
    $("find-count").textContent = `${findIdx + 1}/${findHits.length}`;
  }
}

function replaceAllHits(): void {
  if (large()) {
    d().showToast("大文件暂不支持全部替换，请逐处替换");
    return;
  }
  if (d().prepare?.() === false || large()) return;
  const term = $<HTMLInputElement>("find-input").value;
  const rep = $<HTMLInputElement>("replace-input").value;
  if (!term) return;
  rebuildFindHits(term);
  if (!findHits.length) {
    d().showToast("未找到匹配项");
    return;
  }
  const count = findHits.length;
  const inserted = count * utf8Bytes(rep);
  const tooLarge = () => d().showToast("替换后的正文较大，请分次替换");
  if (inserted >= LARGE_FILE_BYTES) {
    tooLarge();
    return;
  }
  let removed = 0;
  const termBytes = utf8Bytes(term);
  if (d().isSourceMode()) {
    const src = $<HTMLTextAreaElement>("source-editor");
    const value = src.value;
    // 源码框逐处写入，先核对整批，避免只改了一半才发现位置失效。
    for (const { from, to, text } of findHits) {
      removed += text === term ? termBytes : utf8Bytes(text);
      if (value.slice(from, to) !== text) {
        d().showToast("正文已变化，请重新查找后再替换");
        resetFindHits();
        return;
      }
    }
    if (utf8Bytes(value) - removed + inserted >= LARGE_FILE_BYTES) {
      tooLarge();
      return;
    }
    for (let i = findHits.length - 1; i >= 0; i--) {
      const { from, to } = findHits[i];
      src.setRangeText(rep, from, to);
    }
    src.dispatchEvent(new Event("input", { bubbles: true }));
    d().showToast(`已替换 ${count} 处`);
  } else {
    const editor = d().getEditorHost().editor;
    const { state } = editor;
    const { doc } = state;
    for (const { from, to, text } of findHits) {
      const current = to <= doc.content.size ? doc.textBetween(from, to, "\n") : "";
      removed += text === term ? termBytes : utf8Bytes(text);
      if (current !== text) {
        d().showToast("正文已变化，请重新查找后再替换");
        resetFindHits();
        return;
      }
    }
    let bytes = 0;
    doc.forEach((node) => {
      if (node.type.name === "paragraph") bytes += utf8Bytes(node.textContent.trim());
    });
    if (bytes - removed + inserted >= LARGE_FILE_BYTES) {
      tooLarge();
      return;
    }
    const tr = state.tr.setMeta("blueBulkEdit", true);
    for (let i = findHits.length - 1; i >= 0; i--) {
      const { from, to } = findHits[i];
      tr.insertText(rep, from, to);
    }
    editor.view.dispatch(tr);
    d().showToast(`已替换 ${count} 处（可按 ${isMac() ? "⌘+Z" : "Ctrl+Z"} 撤销）`);
  }
  rebuildFindHits(term);
  if (findHits.length) showFindMatch(null);
}

const sourceParser = new MarkdownIt({ html: true });
function insertSourceDiagram(src: HTMLTextAreaElement, at: number) {
  if (large()) {
    d().showToast("大文件已暂停插入图表");
    return;
  }
  const value = src.value;
  const line = value.slice(0, at).split("\n").length - 1;
  // 解析副本多加一个换行，末尾空行也要计入未闭合围栏。插入位置仍按原文计算。
  const tokens = sourceParser.parse(value + "\n", {});
  const fence = tokens.find(
    (t) => t.type === "fence" && t.map && t.map[0] <= line && line < t.map[1],
  );
  if (fence?.map) {
    const [start, end] = fence.map;
    const lines = value.split("\n");
    const close = /^[\t >]*(`{3,}|~{3,})[\t ]*$/.exec(lines[end - 1]);
    if (
      !close?.[1].startsWith(fence.markup) ||
      fence.content.split("\n").length !== end - start - 1
    ) {
      d().showToast("请先补上代码块结尾");
      return;
    }
    at = lines.slice(0, end).join("\n").length;
  }
  const before = value.slice(0, at),
    after = value.slice(at);
  const prefix = !before || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const suffix = !after || after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const text = prefix + "```mermaid\n" + MERMAID_EXAMPLE + "```" + suffix;
  src.focus({ preventScroll: true });
  src.setSelectionRange(at, at);
  let notified = false;
  const received = () => {
    notified = true;
  };
  src.addEventListener("input", received);
  try {
    document.execCommand?.("insertText", false, text);
  } catch {
    /* 部分 WebView 不支持原生插入，下面按实际内容补写。 */
  } finally {
    src.removeEventListener("input", received);
  }
  if (src.value === value) src.setRangeText(text, at, at, "end");
  if (!notified) src.dispatchEvent(new Event("input", { bubbles: true }));
}

function activeSource() {
  return (
    d().getActiveSourceInput?.() ??
    (d().isSourceMode() ? $<HTMLTextAreaElement>("source-editor") : null)
  );
}

// 对话框拿走焦点之前记住编辑位置，筛选时始终沿用同一份快照。
function captureInsertion() {
  const tab = d().getActiveTabId?.();
  const src = activeSource();
  const value = src?.value,
    end = src?.selectionEnd;
  const { editor } = d().getEditorHost();
  const { doc, selection } = editor.state;
  return () => {
    if (
      tab !== d().getActiveTabId?.() ||
      src !== activeSource() ||
      (src
        ? value !== src.value
        : editor !== d().getEditorHost().editor ||
          doc !== editor.state.doc ||
          !selection.eq(editor.state.selection))
    ) {
      d().showToast("正文已变化，请重新选择插入位置");
      return;
    }
    if (src) {
      if (!src.disabled && !src.readOnly) insertSourceDiagram(src, end!);
    } else insertMermaid(editor);
  };
}
let insertAtOpening: () => void = () => {};

function captureMdxInsertion(): (id: MdxComponentId) => void {
  const tab = d().getActiveTabId?.();
  const src = activeSource();
  const value = src?.value,
    start = src?.selectionStart ?? 0,
    end = src?.selectionEnd ?? 0;
  const { editor } = d().getEditorHost();
  const { doc, selection } = editor.state;
  return (id) => {
    if (
      tab !== d().getActiveTabId?.() ||
      src !== activeSource() ||
      (src
        ? value !== src.value
        : editor !== d().getEditorHost().editor ||
          doc !== editor.state.doc ||
          !selection.eq(editor.state.selection))
    ) {
      d().showToast("正文已变化，请重新选择插入位置");
      return;
    }
    if (src) {
      if (!src.disabled && !src.readOnly) insertMdxSource(src, id, start, end);
    } else {
      insertMdxComponent(editor, id, undefined, { onToast: (msg) => d().showToast(msg) });
    }
  };
}
let insertMdxAtOpening: (id: MdxComponentId) => void = () => {};

// ---------- Ctrl+K 万能命令面板 ----------
export interface CmdEntry {
  title: string;
  sub: string;
  kbd?: string;
  swatch?: string;
  /** 双语搜索关键词（保证英文界面搜中文或英文都能命中） */
  keywords?: string;
  preview?: () => void;
  run: () => void;
}

/** 命令面板改标题级别：只在所见即所得视图生效，源码或分屏右栏源码中提示切回左侧正文 */
function changeHeading(level: 0 | 1 | 2 | 3 | 4 | 5 | 6): void {
  if (d().isSourceMode() || activeSource()) {
    d().showToast("请切回左侧正文后再修改标题级别");
    return;
  }
  const { editor } = d().getEditorHost();
  if (!editor || editor.isDestroyed || !editor.isEditable) return;
  // 重复选择同一级标题保持该级别，不切换为取消标题；取消标题由单独的「转为正文段落」负责。
  if (level === 0) editor.chain().focus().setParagraph().run();
  else editor.chain().focus().setHeading({ level }).run();
}

/** 命令面板切换引用块：保护规则与标题命令一致，源码或分屏右栏源码中不误改左侧富文本正文 */
function toggleBlockquoteFromPalette(): void {
  if (d().isSourceMode() || activeSource()) {
    d().showToast("请切回左侧正文后再切换引用块");
    return;
  }
  const { editor } = d().getEditorHost();
  if (!editor || editor.isDestroyed || !editor.isEditable) return;
  // 与浮条一致：表格单元格内不允许切换引用块，避免保存重开后格式丢失。
  if (editor.isActive("table")) {
    d().showToast("表格内暂不支持切换引用块");
    return;
  }
  editor.chain().focus().toggleBlockquote().run();
}

export function collectCommands(): CmdEntry[] {
  const settings = d().getSettings();
  const cs = settings.customShortcuts;
  const host = d().getEditorHost();
  const themeMode = getThemeMode();
  const fsSupported = bridge.isFsApiSupported();
  const base: CmdEntry[] = [
    ...(d().createBrowserWorkspace
      ? [
          {
            title: t("cmd.createWorkspace.title"),
            sub: t("cmd.createWorkspace.sub"),
            keywords: "创建工作区 浏览器 create workspace browser",
            run: () => void d().createBrowserWorkspace?.(),
          } satisfies CmdEntry,
        ]
      : []),
    ...(d().openWelcomeWorkspace
      ? [
          {
            title: t("cmd.openWelcome.title"),
            sub: t("cmd.openWelcome.sub"),
            keywords: "欢迎使用 内置文档 welcome docs guide",
            run: () => void d().openWelcomeWorkspace?.(),
          } satisfies CmdEntry,
        ]
      : []),
    ...(bridge.getActiveWorkspaceKind() === "browser" &&
    fsSupported &&
    d().exportBrowserWorkspaceToLocal
      ? [
          {
            title: t("cmd.exportBrowserWs.title"),
            sub: t("cmd.exportBrowserWs.sub"),
            keywords: "导出 工作区 本地 export workspace local folder",
            run: () => void d().exportBrowserWorkspaceToLocal?.(),
          } satisfies CmdEntry,
        ]
      : []),
    ...(fsSupported
      ? [
          {
            title: t("cmd.openFolder.title"),
            sub: t("cmd.openFolder.sub"),
            kbd: "Ctrl+O / Alt+O",
            keywords: "打开 本地 文件夹 open local folder",
            run: () => void d().pickFolder(),
          } satisfies CmdEntry,
        ]
      : []),
    ...(d().openCloudWorkspace
      ? [
          {
            title: t("cmd.openCloud.title"),
            sub: t("cmd.openCloud.sub"),
            kbd: formatActionShortcut("openCloudWorkspace", cs) || undefined,
            keywords: "云端 仓库 github gitee webdav cloud repo",
            run: () => d().openCloudWorkspace?.(),
          } satisfies CmdEntry,
        ]
      : []),
    {
      title: t("cmd.publish.title"),
      sub: t("cmd.publish.sub"),
      kbd: formatActionShortcut("openPublish", cs) || undefined,
      keywords: "一稿多发 公众号 知乎 掘金 发布 publish wechat zhihu juejin",
      run: () => openPublishDialog("wechat"),
    },
    {
      title: t("cmd.card.title"),
      sub: t("cmd.card.sub"),
      keywords: "小红书 朋友圈 金句 卡片 quote card share",
      run: () => openPublishDialog("card"),
    },
    {
      title: t("cmd.exportDocx.title"),
      sub: t("cmd.exportDocx.sub"),
      keywords: "导出 word docx export",
      run: () => void handleExportDocx(),
    },
    {
      title: t("cmd.exportHtml.title"),
      sub: t("cmd.exportHtml.sub"),
      keywords: "导出 html 网页 export single file",
      run: () => void handleExportHtml(),
    },
    {
      title: t("cmd.exportMd.title"),
      sub: t("cmd.exportMd.sub"),
      keywords: "导出 markdown md 副本 export copy",
      run: () => void handleExportMarkdown(),
    },
    {
      title: t("cmd.exportPdf.title"),
      sub: t("cmd.exportPdf.sub"),
      kbd: formatShortcutCombo("Mod+P"),
      keywords: "打印 pdf 导出 print export",
      run: () => void handleExportPdf(),
    },
    {
      title: t("cmd.openSettings.title"),
      sub: t("cmd.openSettings.sub"),
      kbd: "Ctrl+,",
      keywords: "设置 偏好 settings preferences",
      run: () => void openSettingsDialog(),
    },
    {
      title: t("cmd.togglePublishBtn.title"),
      sub: t("cmd.togglePublishBtn.sub"),
      keywords: "隐藏 显示 发布 导出 按钮 publish export button",
      run: () => {
        const show = settings.showPublishButton === false;
        applyShowPublishButton(show);
        d().showToast(show ? "已显示顶栏「发布 / 导出」按钮" : "已隐藏顶栏「发布 / 导出」按钮");
      },
    },
    {
      title: t("cmd.toggleReadingTime.title"),
      sub: settings.showReadingTime === false ? t("cmd.clickToShow") : t("cmd.clickToHide"),
      keywords: "底栏 阅读时间 reading time",
      run: () => setReadingTime(settings.showReadingTime === false),
    },
    {
      title: t("cmd.toggleSoftBreaks.title"),
      sub:
        settings.softLineBreaks === false
          ? t("cmd.toggleSoftBreaks.subOff")
          : t("cmd.toggleSoftBreaks.subOn"),
      keywords: "回车 换行 软换行 line break typora",
      run: () => setSoftLineBreaks(d().getSettings().softLineBreaks === false),
    },
    {
      title: t("cmd.toggleMdx.title"),
      sub: settings.enableMdx === false ? t("cmd.toggleMdx.subOff") : t("cmd.toggleMdx.subOn"),
      keywords: "mdx 组件 jsx component",
      run: () => setEnableMdx(d().getSettings().enableMdx === false),
    },
    {
      title: t("cmd.openMdxExample.title"),
      sub: t("cmd.openMdxExample.sub"),
      keywords: "mdx 示例 example",
      run: () => d().openMdxExample?.(),
    },
    ...(fsSupported
      ? [
          {
            title: t("cmd.autoSave.title"),
            sub: wasSettingsLoadFailed()
              ? t("cmd.autoSave.subFailed")
              : settings.autoSave === false
                ? t("cmd.clickToEnable")
                : t("cmd.clickToDisable"),
            keywords: "自动保存 auto save",
            run: () => setAutoSave(settings.autoSave === false),
          } satisfies CmdEntry,
        ]
      : []),
    {
      title: t("cmd.resetCss.title"),
      sub: t("cmd.resetCss.sub"),
      keywords: "重置 自定义 css 主题 reset appearance",
      run: () => resetCustomAppearance(),
    },
    {
      title: t("cmd.insertMermaid.title"),
      sub: t("cmd.insertMermaid.sub"),
      keywords: "插入 mermaid 流程图 图表 insert diagram flowchart",
      run: insertAtOpening,
    },
    ...(d().isMdxActive?.()
      ? MDX_COMPONENT_ITEMS.map((item) => {
          const title = getMdxComponentTitle(item.id);
          return {
            title: t("cmd.insertMdxPrefix", { title, kbd: item.kbd }),
            sub: getMdxComponentDesc(item.id),
            keywords: `mdx insert 插入 ${item.title} ${title} ${item.id}`,
            run: () => insertMdxAtOpening(item.id),
          } satisfies CmdEntry;
        })
      : []),
    {
      title: t("cmd.cnTypo.title"),
      sub: t("cmd.cnTypo.sub"),
      kbd: formatActionShortcut("cnTypography", cs) || undefined,
      keywords: "中文 排版 空格 标点 cjk typography polish",
      run: () => d().runCnTypography(),
    },
    {
      title: t("cmd.heading1.title"),
      sub: t("cmd.headingSub", { level: 1 }),
      kbd: formatShortcutCombo("Mod+Alt+1"),
      keywords: "一级标题 h1 heading 1",
      run: () => changeHeading(1),
    },
    {
      title: t("cmd.heading2.title"),
      sub: t("cmd.headingSub", { level: 2 }),
      kbd: formatShortcutCombo("Mod+Alt+2"),
      keywords: "二级标题 h2 heading 2",
      run: () => changeHeading(2),
    },
    {
      title: t("cmd.heading3.title"),
      sub: t("cmd.headingSub", { level: 3 }),
      kbd: formatShortcutCombo("Mod+Alt+3"),
      keywords: "三级标题 h3 heading 3",
      run: () => changeHeading(3),
    },
    {
      title: t("cmd.heading4.title"),
      sub: t("cmd.headingSub", { level: 4 }),
      kbd: formatShortcutCombo("Mod+Alt+4"),
      keywords: "四级标题 h4 heading 4",
      run: () => changeHeading(4),
    },
    {
      title: t("cmd.heading5.title"),
      sub: t("cmd.headingSub", { level: 5 }),
      kbd: formatShortcutCombo("Mod+Alt+5"),
      keywords: "五级标题 h5 heading 5",
      run: () => changeHeading(5),
    },
    {
      title: t("cmd.heading6.title"),
      sub: t("cmd.headingSub", { level: 6 }),
      kbd: formatShortcutCombo("Mod+Alt+6"),
      keywords: "六级标题 h6 heading 6",
      run: () => changeHeading(6),
    },
    {
      title: t("cmd.paragraph.title"),
      sub: t("cmd.paragraph.sub"),
      kbd: formatShortcutCombo("Mod+Alt+0"),
      keywords: "正文 段落 paragraph body",
      run: () => changeHeading(0),
    },
    {
      title: t("cmd.blockquote.title"),
      sub: t("cmd.blockquote.sub"),
      kbd: formatShortcutCombo("Mod+Shift+B"),
      keywords: "引用块 blockquote quote",
      run: () => toggleBlockquoteFromPalette(),
    },
    {
      title: fsSupported ? t("cmd.searchFolder.title") : t("cmd.searchWorkspace.title"),
      sub: fsSupported ? t("cmd.searchFolder.sub") : t("cmd.searchWorkspace.sub"),
      kbd: formatActionShortcut("searchWorkspace", cs) || undefined,
      keywords: "搜索 文件夹 工作区 search folder workspace",
      run: () => {
        d().toggleSidebar(true, false);
        d().switchSidebarPane("search", { persist: false, autoFocus: true });
      },
    },
    {
      title: fsSupported ? t("cmd.closeFolder.title") : t("cmd.closeWorkspace.title"),
      sub: fsSupported ? t("cmd.closeFolder.sub") : t("cmd.closeWorkspace.sub"),
      keywords: "关闭 文件夹 工作区 close folder workspace",
      run: () => {
        const hadWorkspace = hasWorkspaceDir();
        closeWorkspaceDir();
        d().showToast(
          fsSupported
            ? hadWorkspace
              ? "已关闭当前文件夹"
              : "当前未打开文件夹"
            : hadWorkspace
              ? "已关闭当前工作区"
              : "当前未打开工作区",
        );
      },
    },
    {
      title: t("cmd.history.title"),
      sub: t("cmd.history.sub"),
      keywords: "版本 时光机 历史 快照 version history snapshot",
      run: () => void openHistoryDialog(),
    },
    {
      title: t("cmd.split.title"),
      sub: t("cmd.split.sub"),
      kbd: formatActionShortcut("toggleSplit", cs) || undefined,
      keywords: "左右 分屏 对照 split view",
      run: () => d().toggleSplitPane(),
    },
    {
      title: t("cmd.source.title"),
      sub: t("cmd.source.sub"),
      kbd: formatActionShortcut("toggleSource", cs) || undefined,
      keywords: "源码 视图 source markdown raw",
      run: () => d().toggleSourceMode(),
    },
    {
      title: t("cmd.immersive.title"),
      sub: t("cmd.immersive.sub"),
      kbd: formatActionShortcut("toggleImmersive", cs) || undefined,
      keywords: "沉浸 模式 immersive mode",
      run: d().toggleImmersive,
    },
    {
      title: t("cmd.outline.title"),
      sub: t("cmd.outline.sub"),
      kbd: formatActionShortcut("toggleOutline", cs) || undefined,
      keywords: "大纲 目录 outline toc",
      run: d().togglePeek,
    },
    {
      title:
        normalizeOutlineDock(settings.outlineDock) === "right"
          ? t("cmd.dockLeft.title")
          : t("cmd.dockRight.title"),
      sub:
        normalizeOutlineDock(settings.outlineDock) === "right"
          ? t("cmd.dockLeft.sub")
          : t("cmd.dockRight.sub"),
      keywords: "大纲 停靠 左侧 右侧 dock outline",
      run: () =>
        d().setOutlineDock?.(
          normalizeOutlineDock(settings.outlineDock) === "right" ? "left" : "right",
        ),
    },
    {
      title: t("cmd.wingMist.title"),
      sub: t("cmd.wingMist.sub"),
      keywords: "沉浸 晨雾 背景 mist wing",
      run: () => d().setImmersiveWing("mist"),
    },
    {
      title: t("cmd.wingDesk.title"),
      sub: t("cmd.wingDesk.sub"),
      keywords: "沉浸 书案 背景 desk wing",
      run: () => d().setImmersiveWing("desk"),
    },
    {
      title: t("cmd.resetSplit.title"),
      sub: t("cmd.resetSplit.sub"),
      keywords: "重置 分屏 等宽 reset split ratio",
      run: d().resetSplitRatio,
    },
    {
      title: t("cmd.focus.title"),
      sub: t("cmd.focus.sub"),
      keywords: "专注 模式 focus mode",
      run: () => d().setFocusMode(!d().isFocusMode()),
    },
    {
      title: t("cmd.typewriter.title"),
      sub: t("cmd.typewriter.sub"),
      keywords: "打字机 模式 typewriter mode",
      run: () => d().setTypewriterMode(!d().isTypewriterMode()),
    },
    {
      title: t("cmd.fontInc.title"),
      sub: t("cmd.fontInc.sub"),
      kbd: "Ctrl++",
      keywords: "放大 字号 increase font zoom in",
      run: () => d().stepEditorFontSize(1),
    },
    {
      title: t("cmd.fontDec.title"),
      sub: t("cmd.fontDec.sub"),
      kbd: "Ctrl+-",
      keywords: "缩小 字号 decrease font zoom out",
      run: () => d().stepEditorFontSize(-1),
    },
    {
      title: t("cmd.fontReset.title"),
      sub: t("cmd.fontReset.sub"),
      kbd: "Ctrl+0",
      keywords: "重置 字号 reset font size",
      run: () => d().resetEditorFontSize(),
    },
    {
      title: t("cmd.fullWidth.title"),
      sub: t("cmd.fullWidth.sub"),
      keywords: "全宽 版心 full width",
      run: () => d().toggleEditorFullWidth(),
    },
    {
      title: t("cmd.resetWidths.title"),
      sub: t("cmd.resetWidths.sub"),
      keywords: "重置 侧栏 正文 宽度 reset width",
      run: () => d().resetSidebarAndEditorWidths(),
    },
    {
      title: t("cmd.checkUpdate.title"),
      sub: t("cmd.checkUpdate.sub"),
      keywords: "检查 更新 版本 check update",
      run: () => void openUpdateDialog(true),
    },
    {
      title: t("cmd.changelog.title"),
      sub: t("cmd.changelog.sub"),
      keywords: "更新日志 版本 记录 发布 changelog release notes",
      run: () => openChangelogDialog(),
    },
    {
      title: t("cmd.help.title"),
      sub: t("cmd.help.sub"),
      kbd: "F1",
      keywords: "帮助 说明 快捷键 help guide shortcuts",
      run: () => openHelpDialog(),
    },
    {
      title: t("cmd.copyMd.title"),
      sub: t("cmd.copyMd.sub", { shortcut: formatShortcutCombo("Mod+Alt+C") }),
      kbd: formatActionShortcut("copyMarkdown", cs) || undefined,
      keywords: "复制 markdown 选区 copy selection",
      run: () => void d().copySelectionAsMarkdown(),
    },
    {
      title: t("cmd.toggleLightDark.title"),
      sub: t("cmd.toggleLightDark.sub", {
        light: getSkinDisplayName(getSkinMeta(getLightSkin())),
        dark: getSkinDisplayName(getSkinMeta(getDarkSkin())),
      }),
      kbd: formatActionShortcut("toggleLightDark", cs) || undefined,
      keywords: "浅色 深色 暗黑 模式 切换 light dark theme",
      run: () => toggleLightDarkSkin(),
    },
    {
      title: t("cmd.toggleSystemTheme.title"),
      sub:
        themeMode === "system"
          ? t("cmd.toggleSystemTheme.subOn")
          : t("cmd.toggleSystemTheme.subOff"),
      keywords: "跟随系统 明暗 外观 system appearance",
      run: () => {
        if (getThemeMode() === "system") {
          const tone = getSkinMeta(document.documentElement.dataset.skin || settings.skin).tone;
          setThemeMode(tone);
          d().showToast("已取消跟随系统，保持当前皮肤");
        } else {
          setThemeMode("system");
          d().showToast("已开启跟随系统深浅色自动切换");
        }
      },
    },
  ];

  // 追加 6 套新版内置皮肤（支持悬停 / 键盘实时预览）
  for (const s of SKINS) {
    base.push({
      title: t("cmd.skinTitle", { name: getSkinDisplayName(s), enName: s.enName }),
      sub: t("cmd.skinSub", {
        tone: s.tone === "dark" ? t("cmd.skinToneDark") : t("cmd.skinToneLight"),
        desc: getSkinDesc(s),
      }),
      keywords: `皮肤 主题 skin theme ${s.name} ${s.enName}`,
      swatch: `linear-gradient(135deg, ${s.preview.bg} 50%, ${s.preview.accent} 50%)`,
      preview: () => previewBuiltInSkin(s.id),
      run: () => applySkin(s.id),
    });
  }

  // 追加已加载的外部自定义主题
  for (const theme of getCustomThemes()) {
    base.push({
      title: t("cmd.customThemeTitle", { name: theme.name }),
      sub: t("cmd.customThemeSub", { id: theme.id }),
      keywords: `自定义 主题 custom theme ${theme.name} ${theme.id}`,
      swatch: "var(--ui-accent)",
      preview: () => void previewCustomTheme(theme.id),
      run: () => void activateCustomTheme(theme.id),
    });
  }

  // 追加当前文档标题快速跳转
  for (const h of host.getHeadings()) {
    base.push({
      title: t("cmd.jumpHeadingTitle", { text: h.text }),
      sub: t("cmd.jumpHeadingSub", { level: h.level }),
      keywords: `跳转 大纲 jump outline ${h.text}`,
      run: () => host.scrollToPos(h.pos),
    });
  }

  // 追加当前工作区文件快速打开
  for (const f of getWorkspaceFilesFlat()) {
    base.push({
      title: t("cmd.openFileTitle", { name: f.name }),
      sub: f.path,
      keywords: `打开 文件 open file ${f.name} ${f.path}`,
      run: () => void d().openFileByPath(f.path),
    });
  }

  return base;
}

export function openCmdPalette(initialQuery = ""): void {
  insertAtOpening = large() ? () => d().showToast("大文件已暂停插入图表") : captureInsertion();
  insertMdxAtOpening = large()
    ? () => d().showToast("大文件已暂停插入组件")
    : captureMdxInsertion();
  closeSkinPopover();
  closeTreeContextMenu();
  ensureAppDialogsMounted();
  flushReactUpdate(() => {
    openCmdPaletteModal(initialQuery);
  });
}

/** 查找条事件绑定（命令面板已由 React CommandPalette 自行接管） */
export function bindFindAndCmdEvents(): void {
  $<HTMLInputElement>("find-input").addEventListener("input", (e) => {
    rebuildFindHits((e.target as HTMLInputElement).value);
    if (!large()) jumpFind(1);
  });
  $<HTMLInputElement>("find-input").addEventListener("keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter") {
      e.preventDefault();
      jumpFind(e.shiftKey ? -1 : 1);
    }
    if (e.key === "Escape") {
      e.preventDefault();
      closeFindBar();
    }
  });
  $<HTMLInputElement>("replace-input").addEventListener("keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      e.preventDefault();
      closeFindBar();
    }
  });
  $("find-prev").addEventListener("click", () => jumpFind(-1));
  $("find-next").addEventListener("click", () => jumpFind(1));
  $("replace-one").addEventListener("click", replaceCurrentHit);
  $("replace-all").addEventListener("click", replaceAllHits);
  $("find-close").addEventListener("click", closeFindBar);
}
