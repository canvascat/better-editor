// 渐进增强接入 WebMCP（仅在支持的浏览器静默注册受控工具）

import { closeHistory } from "@tiptap/pm/history";
import type { createBlueEditor } from "../editor/createEditor";
import { insertMdxComponent, insertMdxSource } from "../editor/mdxInsert";
import { insertMermaid } from "../editor/mermaidInsert";
import { bridge } from "../services/bridge";
import { withImageValidationScope } from "../services/htmlSanitizer";
import { editorJsonToMarkdown, markdownToEditorHtml } from "../services/markdown";
import { applyCnTypographyToEditor } from "../services/typography";
import { initWebMcp } from "../services/webMcp";
import {
  getActiveTab,
  getActiveTabId,
  getTabs,
  hasOpenModalDialog,
  workspaceStore,
  type DocTab,
} from "../store";
import { showConfirmDialog } from "../ui/dialogs";
import { getWorkspaceDir, hasWorkspaceDir, refreshFileTree } from "../ui/fileTree";
import { resetFindHits } from "../ui/findAndCmd";
import { isLargeDocument } from "../ui/largeFile";
import { basename, dirname, isSamePath } from "../ui/paths";
import { handlePublishPlatformChange, openPublishDialog } from "../ui/publishDialog";
import { sourceSelectionText } from "../ui/tabSafety";

export interface WebMcpBridgeDeps {
  blueEd: ReturnType<typeof createBlueEditor>;
  primarySource: HTMLTextAreaElement;
  usesSource: (tab?: DocTab) => boolean;
  isComposing: () => boolean;
  isRightOnly: () => boolean;
  isMdxEnabled: () => boolean;
  isTabMdx: (tab?: DocTab) => boolean;
  prepareDocument: () => boolean;
  getCurrentMarkdown: () => string;
  sourceHeadings: () => Array<{ level: number; text: string; pos: number }>;
  writeSource: (src: HTMLTextAreaElement, text: string) => void;
  rememberSource: (markdown: string) => void;
  recordLoadedSource: (markdown: string) => void;
  reconcileEdit: (tab: DocTab, fromSource: boolean) => void;
  resetSplit: () => void;
  syncSplitPane: (markdown?: string) => void;
  refreshWordsAndOutline: () => void;
  renderTabBar: () => void;
  cacheDelete: (tabId: string) => void;
  openFileByPath: (filePath: string) => Promise<DocTab | null>;
  saveActiveTab: (saveAs?: boolean) => Promise<boolean>;
  showToast: (msg: string) => void;
}

export function mountWebMcpBridge(deps: WebMcpBridgeDeps): { dispose: () => void } {
  const { blueEd, primarySource } = deps;

  const replaceActiveDocBuffer = (content: string): { mode: "rich" | "source" } => {
    const tab = getActiveTab();
    if (!tab) throw new Error("当前没有打开的活动文档");
    if (isLargeDocument(content)) {
      throw new Error("新内容超过大文件阈值，已拒绝整篇替换以避免切入只读模式");
    }
    deps.cacheDelete(tab.id);
    const revision = tab.editRevision;
    deps.resetSplit();
    const inSource = deps.usesSource(tab);
    if (inSource) {
      primarySource.focus();
      primarySource.select();
      try {
        document.execCommand?.("insertText", false, content);
      } catch {
        /* 部分浏览器不允许脚本插入文字，改用直接赋值。 */
      }
      deps.writeSource(primarySource, content);
    } else {
      deps.rememberSource(deps.getCurrentMarkdown());
      blueEd.replaceMarkdownUndoable(content);
      deps.recordLoadedSource(content);
      deps.rememberSource(content);
      blueEd.editor.view.focus();
    }
    if (revision === tab.editRevision) tab.editRevision++;
    tab.content = content;
    tab.autoFailed = false;
    deps.reconcileEdit(tab, true);
    deps.renderTabBar();
    deps.syncSplitPane();
    deps.refreshWordsAndOutline();
    resetFindHits();
    deps.showToast("AI 已替换文档内容，可按 Ctrl+Z 撤销");
    return { mode: inSource ? "source" : "rich" };
  };

  const insertRichMarkdownAt = (markdown: string, from: number, to: number) => {
    const html = withImageValidationScope(() =>
      deps.isTabMdx()
        ? markdownToEditorHtml(markdown, { mdx: true })
        : markdownToEditorHtml(markdown),
    );
    const ok = blueEd.editor.commands.command(({ commands, tr }) => {
      closeHistory(tr).setTime(0);
      if (!commands.insertContentAt({ from, to }, html)) {
        tr.setMeta("preventDispatch", true);
        return false;
      }
      return true;
    });
    if (!ok) throw new Error("当前位置无法插入该内容");
    blueEd.editor.view.focus();
    deps.refreshWordsAndOutline();
  };

  const insertTextInSource = (text: string, from: number, to: number) => {
    primarySource.focus({ preventScroll: true });
    primarySource.setSelectionRange(from, to);
    const before = primarySource.value;
    let notified = false;
    const onInput = () => {
      notified = true;
    };
    primarySource.addEventListener("input", onInput);
    try {
      document.execCommand?.("insertText", false, text);
    } catch {
      /* 部分 WebView 不支持原生插入 */
    } finally {
      primarySource.removeEventListener("input", onInput);
    }
    if (primarySource.value === before) primarySource.setRangeText(text, from, to, "end");
    if (!notified) primarySource.dispatchEvent(new Event("input", { bubbles: true }));
  };

  const webMcp = initWebMcp({
    getWorkspaceStatus: () => {
      const ws = workspaceStore.getState();
      return {
        hasWorkspace: hasWorkspaceDir(),
        workspaceDir: getWorkspaceDir(),
        workspaceName: ws.workspaceName,
        workspaceKind: bridge.getActiveWorkspaceKind(),
        readOnly: bridge.isWorkspaceReadOnly(),
        activeTabId: getActiveTabId(),
        tabs: getTabs().map((tab) => ({
          id: tab.id,
          title: tab.title,
          path: tab.path,
          dirty: tab.dirty,
          largeFileMode: tab.largeFileMode,
          viewMode: deps.usesSource(tab) ? "source" : "rich",
        })),
      };
    },
    getActiveDocument: () => {
      const tab = getActiveTab();
      if (!tab) return null;
      const content =
        !tab.largeFileMode && !deps.isComposing() && !deps.isRightOnly() && deps.prepareDocument()
          ? deps.getCurrentMarkdown()
          : deps.usesSource(tab)
            ? primarySource.value
            : tab.content;
      return {
        id: tab.id,
        title: tab.title,
        path: tab.path,
        dirty: tab.dirty,
        largeFileMode: tab.largeFileMode,
        viewMode: deps.usesSource(tab) ? "source" : "rich",
        content,
      };
    },
    getTabByPath: (targetPath) => {
      const tab = getTabs().find((t) => isSamePath(t.path, targetPath));
      if (!tab) return null;
      return {
        id: tab.id,
        title: tab.title,
        path: tab.path,
        content: tab.content,
        dirty: tab.dirty,
        largeFileMode: tab.largeFileMode,
        viewMode: deps.usesSource(tab) ? "source" : "rich",
      };
    },
    getDocumentOutline: () => {
      const tab = getActiveTab();
      if (!tab) return null;
      if (tab.largeFileMode) {
        return { title: tab.title, path: tab.path, largeFileMode: true, headings: [] };
      }
      const headings = deps.usesSource(tab) ? deps.sourceHeadings() : blueEd.getHeadings();
      return { title: tab.title, path: tab.path, largeFileMode: false, headings };
    },
    getSelection: () => {
      const tab = getActiveTab();
      if (!tab) return null;
      if (deps.usesSource(tab)) {
        const md = sourceSelectionText();
        return { hasSelection: Boolean(md), mode: "source", markdown: md };
      }
      const { from, to, empty } = blueEd.editor.state.selection;
      if (empty) return { hasSelection: false, mode: "rich", markdown: "" };
      const slice = blueEd.editor.state.doc.slice(from, to);
      const md = editorJsonToMarkdown({ type: "doc", content: slice.content.toJSON() as never });
      return { hasSelection: Boolean(md), mode: "rich", markdown: md.trimEnd() };
    },
    listDir: (dir) => bridge.listDir(dir),
    searchWorkspace: (root, query, limit) => bridge.searchWorkspace(root, query, limit),
    readTextFile: (filePath) => bridge.readTextFile(filePath),
    historyList: (docPath) => bridge.historyList(docPath),
    historyRead: (docPath, ts) => bridge.historyRead(docPath, ts),
    isComposing: deps.isComposing,
    hasOpenModalDialog,
    isMdxEnabled: deps.isMdxEnabled,
    prepareDocument: deps.prepareDocument,
    confirmDialog: showConfirmDialog,
    backupHistorySnapshot: (docPath, content) => bridge.historySnap(docPath, content, "backup"),
    replaceSelection: (markdown) => {
      if (deps.usesSource()) {
        const start = primarySource.selectionStart;
        const end = primarySource.selectionEnd;
        if (start === end) throw new Error("当前没有选中的文本");
        insertTextInSource(markdown, start, end);
        deps.showToast("AI 已替换选区内容，可按 Ctrl+Z 撤销");
        return { mode: "source" };
      }
      const { from, to, empty } = blueEd.editor.state.selection;
      if (empty) throw new Error("当前没有选中的文本");
      insertRichMarkdownAt(markdown, from, to);
      deps.showToast("AI 已替换选区内容，可按 Ctrl+Z 撤销");
      return { mode: "rich" };
    },
    insertMarkdown: (markdown, position) => {
      if (deps.usesSource()) {
        if (position === "end") {
          const val = primarySource.value;
          const prefix = !val || val.endsWith("\n") ? "" : "\n\n";
          insertTextInSource(prefix + markdown, val.length, val.length);
        } else {
          insertTextInSource(markdown, primarySource.selectionEnd, primarySource.selectionEnd);
        }
        deps.showToast("AI 已插入内容，可按 Ctrl+Z 撤销");
        return { mode: "source" };
      }
      const pos =
        position === "end"
          ? blueEd.editor.state.doc.content.size
          : blueEd.editor.state.selection.to;
      insertRichMarkdownAt(markdown, pos, pos);
      deps.showToast("AI 已插入内容，可按 Ctrl+Z 撤销");
      return { mode: "rich" };
    },
    insertMermaidDiagram: (code) => {
      if (deps.usesSource()) {
        const start = primarySource.selectionEnd;
        const val = primarySource.value;
        const before = val.slice(0, start);
        const after = val.slice(start);
        const prefix =
          !before || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
        const suffix =
          !after || after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
        const block = `${prefix}\`\`\`mermaid\n${code.replace(/\r\n/g, "\n").trimEnd()}\n\`\`\`${suffix}`;
        insertTextInSource(block, start, start);
        deps.showToast("AI 已插入 Mermaid 图表，可按 Ctrl+Z 撤销");
        return { mode: "source" };
      }
      const ok = insertMermaid(blueEd.editor, undefined, code);
      if (!ok) throw new Error("当前位置无法插入 Mermaid 图表（请移出表格单元格后重试）");
      deps.showToast("AI 已插入 Mermaid 图表，可按 Ctrl+Z 撤销");
      return { mode: "rich" };
    },
    insertMdxComponent: (component) => {
      if (deps.usesSource()) {
        insertMdxSource(
          primarySource,
          component,
          primarySource.selectionStart,
          primarySource.selectionEnd,
        );
        deps.showToast("AI 已插入 MDX 组件，可按 Ctrl+Z 撤销");
        return { mode: "source" };
      }
      const ok = insertMdxComponent(blueEd.editor, component, undefined, {
        onToast: deps.showToast,
      });
      if (!ok) throw new Error("当前位置无法插入该 MDX 组件");
      deps.showToast("AI 已插入 MDX 组件，可按 Ctrl+Z 撤销");
      return { mode: "rich" };
    },
    formatCnTypography: () => {
      if (deps.usesSource()) {
        throw new Error("请切回所见即所得模式执行可撤销的中文排版整理");
      }
      const count = applyCnTypographyToEditor(blueEd.editor);
      deps.showToast(
        count ? `中文排版修正完成：${count} 处（可按 Ctrl+Z 撤销）` : "当前排版已很规范，无需修正",
      );
      return { count };
    },
    replaceDocumentContent: replaceActiveDocBuffer,
    openWorkspaceDocument: async (filePath) => {
      const tab = await deps.openFileByPath(filePath);
      if (!tab) return null;
      return {
        id: tab.id,
        title: tab.title,
        path: tab.path,
        dirty: tab.dirty,
        largeFileMode: tab.largeFileMode,
        viewMode: deps.usesSource(tab) ? "source" : "rich",
      };
    },
    createWorkspaceDocument: async (fullPath, content) => {
      const dir = dirname(fullPath);
      const name = basename(fullPath);
      const createdPath = await bridge.createFile(dir, name);
      if (content) {
        await bridge.writeTextFile(createdPath, content, "LF", { saveMode: "manual" });
      }
      await refreshFileTree();
      const tab = await deps.openFileByPath(createdPath);
      deps.showToast(`已新建文档：${basename(createdPath)}`);
      return { path: createdPath, title: tab?.title ?? basename(createdPath) };
    },
    saveActiveDocument: () => deps.saveActiveTab(false),
    openPublishPreview: (target, seedText) => {
      if (target === "card") {
        openPublishDialog("card", seedText);
      } else if (target === "export") {
        openPublishDialog("export");
      } else {
        openPublishDialog("wechat");
        handlePublishPlatformChange(target);
      }
    },
  });

  return { dispose: () => webMcp.destroy() };
}
