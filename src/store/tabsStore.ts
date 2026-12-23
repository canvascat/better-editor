import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { ReadFileResp } from "../services/bridge";
import type { SyncTab } from "../ui/externalSync";
import { isLargeDocument, type DocumentComplexity } from "../ui/largeFile";
import { basename, isSamePath } from "../ui/paths";
import { createStore } from "./createStore";

export type DocTab = SyncTab & {
  largeFileMode: boolean;
  diskBytes?: number;
  notified?: boolean;
  pendingDraft?: { run: (id: string) => Promise<void> };
  editRevision: number;
  savedContent: string;
  decoding?: Pick<ReadFileResp, "fingerprint" | "hadErrors">;
  savedDoc?: ProseMirrorNode;
  editorLoadedSource?: string;
  editorLoadedDoc?: ProseMirrorNode;
  currentDoc?: ProseMirrorNode;
  recoveredFromDraft?: boolean;
  autoTimer?: number;
  autoFailed?: boolean;
  fileBusy?: boolean;
  writing?: boolean;
  draftId?: string;
  draftQueue?: Promise<void>;
  /** 仅当前标签页使用的源码视图（复杂文档选择源码打开；不等于大文件模式，不关自动保存） */
  viewMode?: "source" | "rich";
  /** 复杂文档打开方式只询问一次：source / rich */
  complexChoice?: "source" | "rich";
  complexity?: DocumentComplexity;
  /** 复杂文档按建议/静默降级以源码打开时暂不渲染右侧分屏预览；用户主动点分屏或切回富文本即恢复 */
  deferSplitPreview?: boolean;
};

export interface AppendTabOptions {
  diskBytes?: number;
  title?: string;
  path?: string | null;
  content?: string;
  dirty?: boolean;
  fingerprint?: string;
  encoding?: string;
  hadErrors?: boolean;
  eol?: "LF" | "CRLF";
  complexity?: DocumentComplexity;
  complexChoice?: "source" | "rich";
  viewMode?: "source" | "rich";
}

export interface TabsState {
  tabs: DocTab[];
  activeTabId: string;
  closingTab: DocTab | null;
  isClosingWindow: boolean;
  fileChanges: number;
  revision: number;
}

function createInitialTabsState(): TabsState {
  return {
    tabs: [],
    activeTabId: "",
    closingTab: null,
    isClosingWindow: false,
    fileChanges: 0,
    revision: 0,
  };
}

export const tabsStore = createStore<TabsState>(createInitialTabsState);

export function getTabs(): DocTab[] {
  return tabsStore.getState().tabs;
}

export function getActiveTabId(): string {
  return tabsStore.getState().activeTabId;
}

export function getActiveTab(): DocTab | null {
  const { tabs, activeTabId } = tabsStore.getState();
  return activeTabId ? (tabs.find((t) => t.id === activeTabId) ?? null) : null;
}

export function findTabById(id: string): DocTab | undefined {
  return tabsStore.getState().tabs.find((t) => t.id === id);
}

export function findTabByPath(path: string | null | undefined): DocTab | undefined {
  if (!path) return undefined;
  return tabsStore.getState().tabs.find((t) => isSamePath(t.path, path));
}

export function appendTabRecord(opts: AppendTabOptions): { tab: DocTab; existed: boolean } {
  if (opts.path) {
    const existing = findTabByPath(opts.path);
    if (existing) return { tab: existing, existed: true };
  }
  const largeFileMode = isLargeDocument(opts.content ?? "", opts.diskBytes);
  const tab: DocTab = {
    id: `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: opts.title || basename(opts.path || null),
    path: opts.path || null,
    content: opts.content ?? "",
    diskBytes: opts.diskBytes,
    largeFileMode,
    dirty: Boolean(opts.dirty),
    savedContent: opts.content ?? "",
    diskFingerprint: opts.fingerprint ?? null,
    encoding: opts.encoding ?? "utf8",
    decoding: { fingerprint: opts.fingerprint, hadErrors: opts.hadErrors },
    externalEventSeq: 0,
    pendingFinalSnapshot: null,
    editRevision: 0,
    eol: opts.eol || "LF",
    scrollTop: 0,
  };
  if (!largeFileMode) {
    if (opts.complexity) tab.complexity = opts.complexity;
    if (opts.complexChoice) tab.complexChoice = opts.complexChoice;
    if (opts.viewMode) tab.viewMode = opts.viewMode;
  }
  tabsStore.setState((state) => ({
    tabs: [...state.tabs, tab],
    revision: state.revision + 1,
  }));
  return { tab, existed: false };
}

export function removeTabById(id: string): { removed: DocTab; index: number } | null {
  const { tabs } = tabsStore.getState();
  const index = tabs.findIndex((t) => t.id === id);
  if (index === -1) return null;
  const removed = tabs[index];
  tabsStore.setState((state) => ({
    tabs: state.tabs.filter((t) => t.id !== id),
    revision: state.revision + 1,
  }));
  return { removed, index };
}

export function setActiveTabId(activeTabId: string): void {
  tabsStore.setState({ activeTabId });
}

export function setClosingTab(closingTab: DocTab | null): void {
  tabsStore.setState({ closingTab });
}

export function setClosingWindow(isClosingWindow: boolean): void {
  tabsStore.setState({ isClosingWindow });
}

export function incrementFileChanges(): number {
  let next = 0;
  tabsStore.setState((state) => {
    next = state.fileChanges + 1;
    return { fileChanges: next };
  });
  return next;
}

export function decrementFileChanges(): number {
  let next = 0;
  tabsStore.setState((state) => {
    next = Math.max(0, state.fileChanges - 1);
    return { fileChanges: next };
  });
  return next;
}

export function notifyTabsChanged(): void {
  tabsStore.setState((state) => ({ revision: state.revision + 1 }));
}
