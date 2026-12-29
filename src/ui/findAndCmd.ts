// 页内查找替换条 + Ctrl+K 万能命令面板（含皮肤预览与取消恢复）

import type { Editor } from "@tiptap/core";
import MarkdownIt from "markdown-it";
import {
  insertMdxComponent,
  insertMdxSource,
  MDX_COMPONENT_ITEMS,
  type MdxComponentId,
} from "../editor/mdxInsert";
import { insertMermaid, MERMAID_EXAMPLE } from "../editor/mermaidInsert";
import { LARGE_FILE_BYTES, utf8Bytes } from "./largeFile";
import { ensureAppDialogsMounted } from "../components/mountAppDialogs";
import { openCmdPaletteModal } from "../store/dialogStore";
import { sourceMirror } from "./sourceMirror";
import { bridge, isMac, wasSettingsLoadFailed, type AppSettings } from "../services/bridge";
import { SKINS, getSkinMeta } from "../styles/skins";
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
  $("find-count").textContent = match ? "已找到" : "未找到";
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
            title: "创建工作区",
            sub: "直接保存在当前浏览器中，无需连接本地文件夹，实时自动保存",
            run: () => void d().createBrowserWorkspace?.(),
          } satisfies CmdEntry,
        ]
      : []),
    ...(d().openWelcomeWorkspace
      ? [
          {
            title: "打开「欢迎使用」内置文档",
            sub: "切换或重新生成浏览器内「欢迎使用」示例文档工作区",
            run: () => void d().openWelcomeWorkspace?.(),
          } satisfies CmdEntry,
        ]
      : []),
    ...(bridge.getActiveWorkspaceKind() === "browser" &&
    fsSupported &&
    d().exportBrowserWorkspaceToLocal
      ? [
          {
            title: "导出工作区到本地文件夹",
            sub: "把当前浏览器工作区的文档与图片完整复制到本地文件夹",
            run: () => void d().exportBrowserWorkspaceToLocal?.(),
          } satisfies CmdEntry,
        ]
      : []),
    ...(fsSupported
      ? [
          {
            title: "打开本地文件夹",
            sub: "选择工作区文件夹开始读写文档与本地图片",
            kbd: "Ctrl+O / Alt+O",
            run: () => void d().pickFolder(),
          } satisfies CmdEntry,
        ]
      : []),
    ...(d().openCloudWorkspace
      ? [
          {
            title: "连接云端仓库 (GitHub / Gitee / WebDAV)",
            sub: "打开云端笔记仓库，支持只读模式与可选自动保存",
            kbd: formatActionShortcut("openCloudWorkspace", cs) || undefined,
            run: () => d().openCloudWorkspace?.(),
          } satisfies CmdEntry,
        ]
      : []),
    {
      title: "一稿多发：公众号 / 知乎 / 掘金",
      sub: "全内联样式一键复制",
      kbd: formatActionShortcut("openPublish", cs) || undefined,
      run: () => openPublishDialog("wechat"),
    },
    {
      title: "小红书 / 朋友圈金句卡片",
      sub: "2x 高清分享图生成器",
      run: () => openPublishDialog("card"),
    },
    {
      title: "导出 Word 文档 (.docx)",
      sub: "内置生成，无需安装 Pandoc",
      run: () => void handleExportDocx(),
    },
    { title: "导出单文件 HTML", sub: "本地图片内嵌为单文件", run: () => void handleExportHtml() },
    {
      title: "导出 Markdown 副本 (.md)",
      sub: "下载独立 Markdown 文件便于分享",
      run: () => void handleExportMarkdown(),
    },
    {
      title: "打印 / 导出 PDF (.pdf)",
      sub: "调用系统打印面板，选择「另存为 PDF」",
      kbd: formatShortcutCombo("Mod+P"),
      run: () => void handleExportPdf(),
    },
    {
      title: "打开设置中心",
      sub: "皮肤、字号、自定义 CSS 与界面偏好",
      kbd: "Ctrl+,",
      run: () => void openSettingsDialog(),
    },
    {
      title: "隐藏 / 显示顶部「发布 / 导出」按钮",
      sub: "隐藏后仍可用 Ctrl+Shift+C 或本面板打开发布台",
      run: () => {
        const show = settings.showPublishButton === false;
        applyShowPublishButton(show);
        d().showToast(show ? "已显示顶栏「发布 / 导出」按钮" : "已隐藏顶栏「发布 / 导出」按钮");
      },
    },
    {
      title: "在底栏显示预计阅读时间",
      sub: settings.showReadingTime === false ? "点击显示" : "点击隐藏",
      run: () => setReadingTime(settings.showReadingTime === false),
    },
    {
      title: "单回车直接换行",
      sub:
        settings.softLineBreaks === false
          ? "标准 Markdown · 软换行 · 点击开启"
          : "Typora · 软换行 · 点击关闭",
      run: () => setSoftLineBreaks(d().getSettings().softLineBreaks === false),
    },
    {
      title: "启用 / 关闭 MDX 组件支持",
      sub:
        settings.enableMdx === false
          ? "已关闭 · 点击开启 .mdx 组件渲染与快捷插入"
          : "已开启 · 点击关闭，按普通 Markdown 打开 .mdx",
      run: () => setEnableMdx(d().getSettings().enableMdx === false),
    },
    {
      title: "打开 MDX 示例文档",
      sub: "在新标签页打开独立的 MDX 组件与语法示例",
      run: () => d().openMdxExample?.(),
    },
    ...(fsSupported
      ? [
          {
            title: "自动保存",
            sub: wasSettingsLoadFailed()
              ? "设置读取失败，本次暂停"
              : settings.autoSave === false
                ? "点击开启"
                : "点击关闭",
            run: () => setAutoSave(settings.autoSave === false),
          } satisfies CmdEntry,
        ]
      : []),
    {
      title: "重置自定义 CSS（恢复默认外观）",
      sub: "清除外部主题与内联 CSS，防止写坏无法恢复",
      run: () => resetCustomAppearance(),
    },
    {
      title: "插入 Mermaid 流程图",
      sub: "图表 · flowchart",
      run: insertAtOpening,
    },
    ...(d().isMdxActive?.()
      ? MDX_COMPONENT_ITEMS.map(
          (item) =>
            ({
              title: `插入 ${item.title} (${item.kbd})`,
              sub: item.desc,
              run: () => insertMdxAtOpening(item.id),
            }) satisfies CmdEntry,
        )
      : []),
    {
      title: "中文排版一键修正",
      sub: "自动加空格/全角标点，支持 Ctrl+Z 撤回",
      kbd: formatActionShortcut("cnTypography", cs) || undefined,
      run: () => d().runCnTypography(),
    },
    {
      title: "设为一级标题",
      sub: "H1 · 标题开头按 Backspace 可逐级退回",
      kbd: formatShortcutCombo("Mod+Alt+1"),
      run: () => changeHeading(1),
    },
    {
      title: "设为二级标题",
      sub: "H2 · 标题开头按 Backspace 可逐级退回",
      kbd: formatShortcutCombo("Mod+Alt+2"),
      run: () => changeHeading(2),
    },
    {
      title: "设为三级标题",
      sub: "H3 · 标题开头按 Backspace 可逐级退回",
      kbd: formatShortcutCombo("Mod+Alt+3"),
      run: () => changeHeading(3),
    },
    {
      title: "设为四级标题",
      sub: "H4 · 标题开头按 Backspace 可逐级退回",
      kbd: formatShortcutCombo("Mod+Alt+4"),
      run: () => changeHeading(4),
    },
    {
      title: "设为五级标题",
      sub: "H5 · 标题开头按 Backspace 可逐级退回",
      kbd: formatShortcutCombo("Mod+Alt+5"),
      run: () => changeHeading(5),
    },
    {
      title: "设为六级标题",
      sub: "H6 · 标题开头按 Backspace 可逐级退回",
      kbd: formatShortcutCombo("Mod+Alt+6"),
      run: () => changeHeading(6),
    },
    {
      title: "转为正文段落",
      sub: "取消标题级别，恢复普通正文样式",
      kbd: formatShortcutCombo("Mod+Alt+0"),
      run: () => changeHeading(0),
    },
    {
      title: "引用块",
      sub: "把当前段落或选中的几段话变成引用，再执行一次取消",
      kbd: formatShortcutCombo("Mod+Shift+B"),
      run: () => toggleBlockquoteFromPalette(),
    },
    {
      title: fsSupported ? "搜索整个文件夹" : "搜索当前工作区",
      sub: fsSupported ? "在当前文件夹中查找文字" : "在当前云端仓库中查找文字",
      kbd: formatActionShortcut("searchWorkspace", cs) || undefined,
      run: () => {
        d().toggleSidebar(true, false);
        d().switchSidebarPane("search", { persist: false, autoFocus: true });
      },
    },
    {
      title: fsSupported ? "关闭当前文件夹" : "关闭当前工作区",
      sub: fsSupported
        ? "收起文件树与文件夹搜索，不影响已打开的文档"
        : "收起文件树与工作区搜索，不影响已打开的文档",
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
    { title: "版本时光机", sub: "查看历史快照与红绿对比", run: () => void openHistoryDialog() },
    {
      title: "切换左右分屏对照",
      sub: "实时 Markdown 源码或阅读预览",
      kbd: formatActionShortcut("toggleSplit", cs) || undefined,
      run: () => d().toggleSplitPane(),
    },
    {
      title: "切换源码视图",
      sub: "所见即所得 ↔ 纯净源码",
      kbd: formatActionShortcut("toggleSource", cs) || undefined,
      run: () => d().toggleSourceMode(),
    },
    {
      title: "切换沉浸模式",
      sub: "收起侧栏，居中写作",
      kbd: formatActionShortcut("toggleImmersive", cs) || undefined,
      run: d().toggleImmersive,
    },
    {
      title: "大纲目录",
      sub: "按章节或段落跳转",
      kbd: formatActionShortcut("toggleOutline", cs) || undefined,
      run: d().togglePeek,
    },
    {
      title:
        normalizeOutlineDock(settings.outlineDock) === "right" ? "大纲收回左侧" : "大纲停靠到右侧",
      sub:
        normalizeOutlineDock(settings.outlineDock) === "right"
          ? "移回左侧栏并显示大纲，空间不够时也会取消自动停靠"
          : "把大纲移到正文右边，一边看文件或搜索一边看章节",
      run: () =>
        d().setOutlineDock?.(
          normalizeOutlineDock(settings.outlineDock) === "right" ? "left" : "right",
        ),
    },
    {
      title: "沉浸背景：晨雾",
      sub: "让两侧的柔光融入纸面",
      run: () => d().setImmersiveWing("mist"),
    },
    {
      title: "沉浸背景：书案",
      sub: "让纸张边缘落下一层浅影",
      run: () => d().setImmersiveWing("desk"),
    },
    { title: "重置分屏为左右等宽", sub: "也可以双击分屏中线", run: d().resetSplitRatio },
    {
      title: "切换专注模式",
      sub: "高亮当前段落，其余柔化淡出",
      run: () => d().setFocusMode(!d().isFocusMode()),
    },
    {
      title: "切换打字机模式",
      sub: "当前输入行保持屏幕居中",
      run: () => d().setTypewriterMode(!d().isTypewriterMode()),
    },
    {
      title: "放大正文字号",
      sub: "也可按住 Ctrl 向上滚动鼠标滚轮",
      kbd: "Ctrl++",
      run: () => d().stepEditorFontSize(1),
    },
    {
      title: "缩小正文字号",
      sub: "也可按住 Ctrl 向下滚动鼠标滚轮",
      kbd: "Ctrl+-",
      run: () => d().stepEditorFontSize(-1),
    },
    {
      title: "重置正文字号为默认",
      sub: "将正文字号恢复为 15.5",
      kbd: "Ctrl+0",
      run: () => d().resetEditorFontSize(),
    },
    {
      title: "切换正文全宽 / 标准版心",
      sub: "看宽表格或大屏阅读时铺满可用宽度",
      run: () => d().toggleEditorFullWidth(),
    },
    {
      title: "重置侧栏与正文宽度",
      sub: "恢复默认侧栏和适中版心，退出全宽",
      run: () => d().resetSidebarAndEditorWidths(),
    },
    {
      title: "检查离线版本更新",
      sub: "点击底部版本号也可随时检查",
      run: () => void openUpdateDialog(true),
    },
    {
      title: "使用说明与快捷键速查 (F1)",
      sub: "4 类核心功能大白话说明，关键词秒查",
      kbd: "F1",
      run: () => openHelpDialog(),
    },
    {
      title: "复制选区为 Markdown",
      sub: `输出选区的精确 Markdown 源码；仅源码模式下响应 ${formatShortcutCombo("Mod+Alt+C")}，富文本正文里该键被代码块快捷键占用`,
      kbd: formatActionShortcut("copyMarkdown", cs) || undefined,
      run: () => void d().copySelectionAsMarkdown(),
    },
    {
      title: "一键切换浅色 / 深色",
      sub: `当前偏好：${getSkinMeta(getLightSkin()).name} ↔ ${getSkinMeta(getDarkSkin()).name}`,
      kbd: formatActionShortcut("toggleLightDark", cs) || undefined,
      run: () => toggleLightDarkSkin(),
    },
    {
      title: "切换跟随系统明暗",
      sub:
        themeMode === "system"
          ? "当前已开启跟随系统，点击切为固定模式"
          : "开启后随系统深浅外观自动切换皮肤",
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
      title: `皮肤：${s.name}（${s.enName}）`,
      sub: `${s.tone === "dark" ? "深色" : "浅色"} · ${s.desc}`,
      swatch: `linear-gradient(135deg, ${s.preview.bg} 50%, ${s.preview.accent} 50%)`,
      preview: () => previewBuiltInSkin(s.id),
      run: () => applySkin(s.id),
    });
  }

  // 追加已加载的外部自定义主题
  for (const theme of getCustomThemes()) {
    base.push({
      title: `自定义主题：${theme.name}`,
      sub: `外部 CSS 主题 (${theme.id}.css)`,
      swatch: "var(--ui-accent)",
      preview: () => void previewCustomTheme(theme.id),
      run: () => void activateCustomTheme(theme.id),
    });
  }

  // 追加当前文档标题快速跳转
  for (const h of host.getHeadings()) {
    base.push({
      title: `跳转到：${h.text}`,
      sub: `大纲 H${h.level}`,
      run: () => host.scrollToPos(h.pos),
    });
  }

  // 追加当前工作区文件快速打开
  for (const f of getWorkspaceFilesFlat()) {
    base.push({
      title: `打开文件：${f.name}`,
      sub: f.path,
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
