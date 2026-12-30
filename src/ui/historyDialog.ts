// 版本时光机：历史快照列表、红绿逐行对比与恢复（UI 由 React HistoryDialog 承载）

import DiffMatchPatch from "diff-match-patch";
import { ensureAppDialogsMounted } from "../components/mountAppDialogs";
import { t } from "../i18n";
import { bridge } from "../services/bridge";
import { isStandaloneFilePath } from "../services/standaloneFiles";
import { closeHistoryDialog, dialogStore, setHistoryDialogState } from "../store/dialogStore";
import { errorText, LARGE_FILE_BYTES, MAX_FILE_BYTES, utf8Bytes } from "./largeFile";
import { styleAsButton } from "./domButton";
import { flushReactUpdate } from "./reactMount";

export interface HistoryConfirmOptions {
  title: string;
  message: string;
  primaryText: string;
  cancelText?: string;
  danger?: boolean;
}

export interface HistoryDialogDeps {
  isLargeFile?: () => boolean;
  prepare?: () => boolean;
  getActiveTab: () => {
    editRevision?: number;
    writing?: boolean;
    id: string;
    title: string;
    path: string | null;
  } | null;
  getMarkdown: () => string;
  onRestored: (content: string, tabId: string, docPath: string) => void;
  showToast: (msg: string) => void;
  showConfirmDialog: (opts: HistoryConfirmOptions) => Promise<"primary" | "secondary" | "cancel">;
}

interface Session {
  seq: number;
  tabId: string;
  docPath: string;
  previewSeq: number;
  selectedTs: number | null;
  identical: boolean;
  large?: boolean;
  busy: boolean;
}

let deps: HistoryDialogDeps;
let openSessionSeq = 0;
let session: Session | null = null;

export function initHistoryDialog(next: HistoryDialogDeps): void {
  deps = next;
}

function current(s: Session): boolean {
  const tab = deps.getActiveTab();
  return (
    s.seq === openSessionSeq &&
    dialogStore.getState().history.open &&
    tab?.id === s.tabId &&
    tab.path === s.docPath
  );
}

export function invalidateHistoryDialog(): void {
  ++openSessionSeq;
  session = null;
  if (dialogStore.getState().history.open) {
    flushReactUpdate(() => {
      closeHistoryDialog();
    });
  }
}

export function handleHistoryDialogClosed(): void {
  if (session) invalidateHistoryDialog();
  else if (dialogStore.getState().history.open) {
    flushReactUpdate(() => {
      closeHistoryDialog();
    });
  }
}

function showTip(container: HTMLElement, message: string): void {
  const tip = document.createElement("div");
  tip.className = "empty-tip";
  tip.setAttribute("role", "status");
  tip.textContent = message;
  container.replaceChildren(tip);
}

/** 旧内容红色删除，新内容绿色新增；时光机与外部冲突共用。 */
export function renderDiffHtml(container: HTMLElement, oldText: string, newText: string): void {
  if (oldText === newText) {
    showTip(container, t("history.diffIdentical"));
    return;
  }
  const dmp = new DiffMatchPatch();
  // 极端情况下改为整段对比，不让逐行匹配占满主线程。
  dmp.Diff_Timeout = 0.06;
  const { chars1, chars2, lineArray } = dmp.diff_linesToChars_(oldText, newText);
  const diffs = dmp.diff_main(chars1, chars2, false);
  dmp.diff_charsToLines_(diffs, lineArray);
  let remaining = 0;
  const chunks = diffs.map(([op, text]) => {
    const lines = text.split("\n");
    if (text.endsWith("\n")) lines.pop();
    remaining += lines.length;
    return { op, lines };
  });
  let chunk = 0;
  let index = 0;
  const more = document.createElement("button");
  styleAsButton(more, { variant: "outline", size: "sm", className: "diff-more" });
  const appendBatch = () => {
    const fragment = document.createDocumentFragment();
    for (let count = 0; count < 1200 && remaining; count++, remaining--) {
      const { op, lines } = chunks[chunk];
      const row = document.createElement("div");
      row.className =
        op === 1
          ? "dl add w-max min-w-full whitespace-pre px-3.5 py-px bg-[var(--diff-add-bg)] text-[var(--diff-add)]"
          : op === -1
            ? "dl del w-max min-w-full whitespace-pre px-3.5 py-px bg-[var(--diff-del-bg)] text-[var(--diff-del)] line-through"
            : "dl same w-max min-w-full whitespace-pre px-3.5 py-px text-[var(--ui-text2)]";
      row.textContent = `${op === 1 ? "+ " : op === -1 ? "- " : "  "}${lines[index++] || "␣"}`;
      fragment.append(row);
      if (index === lines.length) {
        chunk++;
        index = 0;
      }
    }
    more.before(fragment);
    if (remaining) more.textContent = t("history.diffExpand", { count: remaining });
    else more.remove();
  };
  more.addEventListener("click", appendBatch);
  container.replaceChildren(more);
  appendBatch();
}

export async function selectHistoryByTs(ts: number): Promise<void> {
  const s = session;
  if (!s || !current(s) || s.busy) return;
  const preview = ++s.previewSeq;
  s.selectedTs = null;
  const explain = (size: number) => {
    s.large = true;
    s.selectedTs = ts;
    s.identical = size > MAX_FILE_BYTES;
    const statusMessage = s.identical
      ? t("history.largeTooBig")
      : t("history.largeNoDiff", { mb: (size / 1e6).toFixed(1) });
    flushReactUpdate(() => {
      setHistoryDialogState({
        selectedTs: ts,
        identical: s.identical,
        diffData: null,
        statusMessage,
      });
    });
  };
  s.large = false;
  const meta = dialogStore.getState().history.snaps.find((item) => item.ts === ts);
  if (meta && meta.size >= LARGE_FILE_BYTES) {
    explain(meta.size);
    return;
  }
  flushReactUpdate(() => {
    setHistoryDialogState({
      selectedTs: null,
      diffData: null,
      statusMessage: "正在读取快照…",
    });
  });
  try {
    const snapText = await bridge.historyRead(s.docPath, ts);
    if (!current(s) || preview !== s.previewSeq) return;
    const size = utf8Bytes(snapText);
    if (size >= LARGE_FILE_BYTES) {
      explain(size);
      return;
    }
    const markdown = deps.getMarkdown();
    if (!current(s) || deps.isLargeFile?.()) return;
    const identical = snapText === markdown;
    s.identical = identical;
    s.selectedTs = ts;
    flushReactUpdate(() => {
      setHistoryDialogState({
        selectedTs: ts,
        identical,
        diffData: { oldText: snapText, newText: markdown },
        statusMessage: "",
      });
    });
  } catch (err) {
    if (current(s) && preview === s.previewSeq) {
      flushReactUpdate(() => {
        setHistoryDialogState({
          selectedTs: null,
          diffData: null,
          statusMessage: `读取快照失败：${errorText(err)}`,
        });
      });
    }
  }
}

export async function openHistoryDialog(): Promise<void> {
  if (!deps.isLargeFile?.() && deps.prepare?.() === false) return;
  if (deps.isLargeFile?.()) {
    deps.showToast("大文件已暂停版本时光机");
    return;
  }
  ensureAppDialogsMounted();
  const tab = deps.getActiveTab();
  invalidateHistoryDialog();
  if (!tab?.path) {
    deps.showToast("未命名文档暂无版本时光机（保存后自动开始记录）");
    return;
  }
  if (isStandaloneFilePath(tab.path)) {
    deps.showToast("单文件模式暂不支持版本时光机，打开所在文件夹即可使用");
    return;
  }
  const s: Session = {
    seq: openSessionSeq,
    tabId: tab.id,
    docPath: tab.path,
    previewSeq: 0,
    selectedTs: null,
    identical: false,
    busy: false,
  };
  session = s;
  flushReactUpdate(() => {
    setHistoryDialogState({
      open: true,
      busy: false,
      snaps: [],
      selectedTs: null,
      identical: false,
      diffData: null,
      statusMessage: "正在读取历史记录…",
    });
  });
  try {
    const snaps = await bridge.historyList(s.docPath);
    if (!current(s)) return;
    if (!snaps.length) {
      flushReactUpdate(() => {
        setHistoryDialogState({
          snaps: [],
          diffData: null,
          statusMessage: "还没有历史快照，保存后这里会留下记录",
        });
      });
      return;
    }
    flushReactUpdate(() => {
      setHistoryDialogState({ snaps });
    });
    await selectHistoryByTs(snaps[0].ts);
  } catch (err) {
    if (current(s)) {
      flushReactUpdate(() => {
        setHistoryDialogState({
          snaps: [],
          diffData: null,
          statusMessage: `读取历史记录失败：${errorText(err)}`,
        });
      });
    }
  }
}

export async function runHistoryAction(action: "restore" | "clear"): Promise<void> {
  const s = session;
  if (!s || !current(s) || s.busy || s.selectedTs === null || (action === "restore" && s.identical))
    return;
  s.busy = true;
  flushReactUpdate(() => {
    setHistoryDialogState({ busy: true });
  });
  let failure = action === "clear" ? "清空历史失败" : "读取快照失败";
  try {
    if (action === "clear") {
      const choice = await deps.showConfirmDialog({
        title: "清空版本历史",
        message: `确定清空「${deps.getActiveTab()!.title}」的全部历史快照吗？清空后无法恢复。`,
        primaryText: "确认清空",
        cancelText: "取消",
        danger: true,
      });
      if (choice !== "primary" || !current(s)) return;
      await bridge.historyClear(s.docPath);
      if (!current(s)) return;
      invalidateHistoryDialog();
      deps.showToast("已清空版本历史");
      return;
    }
    // 新备份可能挤掉最老的一份，必须先读出所选版本。
    const revision = deps.getActiveTab()?.editRevision;
    const fresh = () =>
      current(s) &&
      !deps.isLargeFile?.() &&
      !deps.getActiveTab()?.writing &&
      deps.getActiveTab()?.editRevision === revision;
    const confirmLarge = async () =>
      (await deps.showConfirmDialog({
        title: "恢复这份大文件？",
        message: "会先备份当前稿，恢复后请在源码中手动保存。",
        primaryText: "恢复到源码",
        cancelText: "取消",
      })) === "primary";
    if (!fresh() || (s.large && !(await confirmLarge())) || !fresh()) return;
    const content = await bridge.historyRead(s.docPath, s.selectedTs);
    if (!fresh()) return;
    const size = utf8Bytes(content);
    if (size > MAX_FILE_BYTES) throw new Error("快照超过 10 MB，原件已保留");
    if (!s.large && size >= LARGE_FILE_BYTES && (!(await confirmLarge()) || !fresh())) return;
    const markdown = deps.getMarkdown();
    if (!fresh()) return;
    if (content === markdown) {
      s.identical = true;
      flushReactUpdate(() => {
        setHistoryDialogState({
          identical: true,
          diffData: { oldText: content, newText: markdown },
          statusMessage: "",
        });
      });
      return;
    }
    failure = "备份当前稿失败，已停止恢复，正文未改动";
    await bridge.historySnap(s.docPath, markdown, "backup");
    if (!current(s)) return;
    if (!fresh() || deps.getMarkdown() !== markdown || !fresh()) {
      s.selectedTs = null;
      flushReactUpdate(() => {
        setHistoryDialogState({
          selectedTs: null,
          diffData: null,
          statusMessage: "正文已变化，请重新选择快照再恢复",
        });
      });
      return;
    }
    // 先解除模态限制，源码框才能获得焦点并保留原生撤销记录。
    invalidateHistoryDialog();
    failure = "恢复失败";
    try {
      deps.onRestored(content, s.tabId, s.docPath);
      deps.showToast("已恢复到所选历史版本");
    } catch (err) {
      deps.showToast(`${failure}：${errorText(err)}`);
    }
  } catch (err) {
    if (!current(s)) return;
    const message = `${failure}：${errorText(err)}`;
    flushReactUpdate(() => {
      setHistoryDialogState({
        diffData: null,
        statusMessage: message,
      });
    });
    deps.showToast(message);
  } finally {
    if (current(s)) {
      s.busy = false;
      flushReactUpdate(() => {
        setHistoryDialogState({ busy: false });
      });
    }
  }
}

export function bindHistoryDialogEvents(): void {
  // React 时光机弹窗自行绑定事件，保留空导出兼容既有调用
}
