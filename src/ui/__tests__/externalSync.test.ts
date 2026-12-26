// 外部文件先删后建状态机：干净标签不能被 removed 误标成未保存

import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { bridge, type ReadFileResp } from "../../services/bridge";
import { dialogStore } from "../../store/dialogStore";
import {
  checkActiveOnFocus,
  decideExternalChangeAction,
  handleExternalFileChange,
  initExternalSync,
  invalidateExternalReload,
  loadDiskVersion,
  onDesktopFileEvent,
  resetExternalSyncState,
  wakeExternalSyncActions,
  type SyncTab,
} from "../externalSync";
import type { DocTab } from "../types";

const makeTab = (patch: Partial<DocTab> = {}): DocTab => ({
  id: "tab-1",
  title: "note.md",
  path: "C:/notes/note.md",
  content: "原文",
  dirty: false,
  eol: "LF",
  externalChange: null,
  missingOnDisk: false,
  ...patch,
});

/** 模拟主流程按决策落地状态，不含渲染与磁盘读取 */
function step(tab: DocTab, kind: "modified" | "removed") {
  const action = decideExternalChangeAction(tab, kind);
  if (action === "mark-removed") {
    tab.externalChange = "removed";
    tab.missingOnDisk = true;
  }
  if (action === "conflict") {
    tab.missingOnDisk = false;
    tab.externalChange = "modified";
  }
  if (action === "reload") {
    tab.dirty = false;
    tab.externalChange = null;
    tab.missingOnDisk = false;
  }
  return action;
}

/** 模拟横幅「忽略」：只收起横幅，不清磁盘缺失标记 */
function ignoreBanner(tab: DocTab) {
  tab.externalChange = null;
}

describe("decideExternalChangeAction", () => {
  it("干净标签收到 modified 时自动刷新", () => {
    expect(step(makeTab(), "modified")).toBe("reload");
  });

  it("脏标签收到 modified 时进入冲突态，绝不覆盖", () => {
    const tab = makeTab({ dirty: true, content: "用户新写的内容" });
    expect(step(tab, "modified")).toBe("conflict");
    expect(tab.dirty).toBe(true);
    expect(tab.externalChange).toBe("modified");
    expect(tab.content).toBe("用户新写的内容");
  });

  it("干净标签收到 removed 时只标 externalChange，保持 dirty=false", () => {
    const tab = makeTab();
    expect(step(tab, "removed")).toBe("mark-removed");
    expect(tab.externalChange).toBe("removed");
    expect(tab.missingOnDisk).toBe(true);
    expect(tab.dirty).toBe(false);
  });

  it("忽略横幅后仍保留 missingOnDisk，磁盘恢复后自动刷新并清标记", () => {
    const tab = makeTab();
    step(tab, "removed");
    ignoreBanner(tab);
    expect(tab.externalChange).toBeNull();
    expect(tab.missingOnDisk).toBe(true);
    expect(tab.dirty).toBe(false);

    expect(step(tab, "modified")).toBe("reload");
    expect(tab.missingOnDisk).toBe(false);
    expect(tab.externalChange).toBeNull();
    expect(tab.dirty).toBe(false);
  });

  it("git checkout 先删后建：干净标签 removed 后紧接 modified 会恢复自动刷新并清横幅", () => {
    const tab = makeTab();
    step(tab, "removed");
    expect(tab.externalChange).toBe("removed");
    expect(tab.dirty).toBe(false);

    expect(step(tab, "modified")).toBe("reload");
    expect(tab.externalChange).toBeNull();
    expect(tab.missingOnDisk).toBe(false);
    expect(tab.dirty).toBe(false);
  });

  it("脏标签 removed 后紧接 modified 仍进入冲突态，不丢用户输入", () => {
    const tab = makeTab({ dirty: true, content: "未保存的草稿" });
    step(tab, "removed");
    expect(tab.dirty).toBe(true);

    expect(step(tab, "modified")).toBe("conflict");
    expect(tab.externalChange).toBe("modified");
    expect(tab.dirty).toBe(true);
    expect(tab.content).toBe("未保存的草稿");
  });
});

function disk(content: string): ReadFileResp {
  return { path: "C:/notes/note.md", name: "note.md", content, encoding: "utf8", eol: "LF" };
}

function setup(dirty = false) {
  document.body.innerHTML =
    '<textarea id="source-editor"></textarea><div id="wysiwyg-scroll"></div><span id="stat-perf"></span>';
  const tab = { ...makeTab({ dirty }), editRevision: 0 };
  const showToast = vi.fn();
  const apply = vi.fn(() => 1);
  const read = vi.spyOn(bridge, "readTextFile").mockResolvedValue(disk("磁盘稿"));
  const snap = vi.spyOn(bridge, "historySnap").mockResolvedValue("saved");
  initExternalSync({
    getTabs: () => [tab],
    getActiveTab: () => tab,
    getActiveTabId: () => tab.id,
    renderTabBar: vi.fn(),
    getCurrentMarkdown: () => tab.content,
    isSourceMode: () => false,
    setEditorMarkdown: apply,
    refreshWordsAndOutline: vi.fn(),
    syncSplitPane: vi.fn(),
    showToast,
    saveActiveTab: async () => true,
  });
  const change = () =>
    handleExternalFileChange({ kind: "modified", path: tab.path!, timestamp: 1 });
  return { tab, apply, read, snap, showToast, change };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("加载磁盘稿", () => {
  it.each([true, false])("备份失败不覆盖当前稿（手动加载：%s）", async (manual) => {
    const { tab, apply, snap, showToast, change } = setup(manual);
    snap.mockRejectedValue("磁盘空间不足");
    await (manual ? loadDiskVersion() : change());
    expect(snap).toHaveBeenCalledWith(tab.path, "原文", "backup");
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("备份当前稿失败"));
    expect(apply).not.toHaveBeenCalled();
    expect(tab.content).toBe("原文");
    expect(tab.dirty).toBe(manual);
  });

  it("连续刷新时，旧读盘结果不得覆盖新响应", async () => {
    const { tab, apply, read, change } = setup();
    let finish!: (file: ReadFileResp) => void;
    read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const older = change();
    await change();
    finish(disk("更早的磁盘稿"));
    await older;
    expect(tab.content).toBe("磁盘稿");
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it.each(["输入", "切页后返回", "文件被删除"])("备份期间发生%s，不再加载", async (kind) => {
    const { tab, apply, snap } = setup(true);
    let finish!: () => void;
    snap.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve("unchanged");
        }),
    );
    const loading = loadDiskVersion();
    await vi.waitFor(() => expect(snap).toHaveBeenCalled());
    if (kind === "输入") tab.editRevision++;
    if (kind === "切页后返回") invalidateExternalReload(tab);
    if (kind === "文件被删除")
      await handleExternalFileChange({ kind: "removed", path: tab.path!, timestamp: 2 });
    finish();
    await loading;
    expect(apply).not.toHaveBeenCalled();
    expect(tab.dirty).toBe(true);
  });
});

function setupProbe(opts: { dirty?: boolean; blocked?: () => boolean } = {}) {
  document.body.innerHTML =
    '<textarea id="source-editor"></textarea><div id="wysiwyg-scroll"></div><span id="stat-perf"></span><div id="external-change-banner" class="hidden"><span id="external-change-text"></span><button id="ext-btn-primary"></button><button id="ext-btn-diff"></button><button id="ext-btn-ignore"></button></div>';
  const tab = {
    ...makeTab({ dirty: opts.dirty ?? false }),
    editRevision: 0,
    diskFingerprint: "fp-base",
    externalBlocked: false,
  };
  const showToast = vi.fn();
  const applyDiskVersion = vi.fn((t: SyncTab, file: ReadFileResp) => {
    t.content = file.content;
    t.diskFingerprint = file.fingerprint ?? null;
    t.dirty = false;
    t.externalChange = null;
    t.externalBlocked = false;
  });
  const stat = vi.spyOn(bridge, "statFileFingerprint").mockResolvedValue({
    exists: true,
    tooLarge: false,
    diskBytes: 12,
    fingerprint: "fp-v2",
  });
  const read = vi.spyOn(bridge, "readTextFile").mockResolvedValue({
    path: tab.path!,
    name: "note.md",
    content: "外部新版",
    encoding: "utf8",
    eol: "LF",
    fingerprint: "fp-v2",
  });
  const snap = vi.spyOn(bridge, "historySnap").mockResolvedValue("saved");
  initExternalSync({
    getTabs: () => [tab],
    getActiveTab: () => tab,
    getActiveTabId: () => tab.id,
    renderTabBar: vi.fn(),
    getCurrentMarkdown: () => tab.content,
    applyDiskVersion,
    showToast,
    saveActiveTab: async () => true,
    isDesktop: () => true,
    isInteractionBlocked: opts.blocked,
    isForegroundFocused: () => true,
    isTabMounted: () => true,
  });
  return { tab, stat, read, snap, applyDiskVersion, showToast };
}

describe("指纹探测与冲突保护状态机", () => {
  afterEach(() => {
    dialogStore.reset();
    vi.useRealTimers();
  });

  it("干净文档收到外部更新时先留时光机快照再静默热更", async () => {
    const { tab, snap, applyDiskVersion } = setupProbe({ dirty: false });
    await onDesktopFileEvent({ kind: "modified", path: tab.path!, timestamp: 1 });
    expect(snap).toHaveBeenCalledWith(tab.path, "原文", "backup");
    expect(applyDiskVersion).toHaveBeenCalledTimes(1);
    expect(tab.content).toBe("外部新版");
    expect(tab.externalBlocked).toBe(false);
    resetExternalSyncState(tab);
  });

  it("脏文档锁定自动保存且同一外部指纹只自动弹一次冲突对比窗", async () => {
    const { tab } = setupProbe({ dirty: true });
    await onDesktopFileEvent({ kind: "modified", path: tab.path!, timestamp: 1 });
    expect(tab.externalBlocked).toBe(true);
    expect(tab.externalChange).toBe("modified");
    expect(dialogStore.getState().conflict.open).toBe(true);

    // 关闭弹窗后再次收到相同指纹通知，不再重复自动弹窗
    const onClose = dialogStore.getState().conflict.onClose;
    dialogStore.setState({
      conflict: { open: false, title: "", oldText: "", newText: "", onLoad: null, onClose: null },
    });
    onClose?.();
    await onDesktopFileEvent({ kind: "modified", path: tab.path!, timestamp: 2 });
    expect(dialogStore.getState().conflict.open).toBe(false);
  });

  it("手动加载前二次核对指纹不匹配时中止覆盖并提示", async () => {
    const { tab, stat, applyDiskVersion, showToast } = setupProbe({ dirty: true });
    stat.mockResolvedValue({
      exists: true,
      tooLarge: false,
      diskBytes: 12,
      fingerprint: "fp-v3",
    });
    await loadDiskVersion("fp-v2", { manual: true });
    expect(applyDiskVersion).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("又有更新"));
    expect(tab.content).toBe("原文");
  });

  it("阻塞期间收到脏文档冲突会挂起，阻塞解除后自动补弹", async () => {
    let blocked = true;
    const { tab } = setupProbe({ dirty: true, blocked: () => blocked });
    await onDesktopFileEvent({ kind: "modified", path: tab.path!, timestamp: 1 });
    expect(dialogStore.getState().conflict.open).toBe(false);

    blocked = false;
    wakeExternalSyncActions();
    await vi.waitFor(() => expect(dialogStore.getState().conflict.open).toBe(true));
  });

  it("聚焦首次读到缺失先短复核 100ms，原子替换恢复后不误报删除", async () => {
    vi.useFakeTimers();
    const { tab, stat } = setupProbe({ dirty: false });
    stat.mockResolvedValueOnce({
      exists: false,
      tooLarge: false,
      diskBytes: 0,
      fingerprint: null,
    });
    await checkActiveOnFocus();
    expect(tab.missingOnDisk).toBe(false);
    expect(tab.externalChange).toBeNull();

    // 100ms 后复核发现文件已恢复为同一基准指纹
    stat.mockResolvedValueOnce({
      exists: true,
      tooLarge: false,
      diskBytes: 12,
      fingerprint: "fp-base",
    });
    await vi.advanceTimersByTimeAsync(120);
    expect(tab.missingOnDisk).toBe(false);
    expect(tab.externalChange).toBeNull();
  });
});
