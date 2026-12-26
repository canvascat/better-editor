// 外部文件变更：监听引用计数、指纹核对、冲突决策、横幅刷新与红绿对比

import { ensureAppDialogsMounted } from "../components/mountAppDialogs";
import {
  bridge,
  type ExternalFileChangeEvent,
  type FileFingerprintResp,
  type ReadFileResp,
} from "../services/bridge";
import { closeConflictDialog, dialogStore, setConflictDialogState } from "../store/dialogStore";
import { notifyTabsChanged } from "../store/tabsStore";
import { $ } from "./dom";
import { checkedFile, errorText, isLargeDocument, LARGE_FILE_BYTES } from "./largeFile";
import { normPath } from "./paths";
import { flushReactUpdate } from "./reactMount";
import type { DocTab } from "./types";

const CONFLICT_DIALOG_ID = "conflict-dialog";
/** 聚焦/激活首次读到缺失后的短复核间隔，避免把外部原子替换瞬间误报成删除 */
const REMOVED_RECHECK_MS = 100;

export type SyncTab = DocTab & {
  editRevision?: number;
  externalEventSeq?: number;
  externalBlocked?: boolean;
  diskFingerprint?: string | null;
  encoding?: string;
  savedContent?: string;
  saveQueue?: Promise<boolean>;
  pendingFinalSnapshot?: { path: string; content: string; fingerprint: string } | null;
  writing?: boolean;
  fileBusy?: boolean;
  recoveredFromDraft?: boolean;
  diskBytes?: number;
};

export interface ExternalSyncDeps {
  getTabs: () => SyncTab[];
  getActiveTab: () => SyncTab | null;
  applyDiskVersion?: (
    tab: SyncTab,
    file: ReadFileResp,
    manual: boolean,
    before: string,
    scrollTop?: number,
    silent?: boolean,
  ) => void;
  getScrollTop?: () => number;
  onExternalInvalidated?: (tab: SyncTab) => void;
  canReload?: (tab: SyncTab) => boolean;
  isLargeFile?: (tab: SyncTab) => boolean;
  confirmDiscard?: () => Promise<boolean>;
  onDiskApplied?: (tab: SyncTab) => void;
  getActiveTabId: () => string;
  renderTabBar: () => void;
  getCurrentMarkdown: () => string;
  isSourceMode?: () => boolean;
  /** 写入编辑器并返回渲染耗时 */
  setEditorMarkdown?: (md: string, scrollTop: number) => number;
  refreshWordsAndOutline?: () => void;
  syncSplitPane?: () => void;
  showToast: (msg: string) => void;
  saveActiveTab: () => Promise<boolean>;
  /** 是否支持本地指纹探测（PWA 中对应本地工作区或单文件；云端工作区返回 false） */
  isDesktop?: (tab?: SyncTab) => boolean;
  hasPendingHtml?: (tab: SyncTab) => boolean;
  /** 传入对话框 id 时只豁免该对话框本身，其余弹窗与阻塞仍照常拦截 */
  isInteractionBlocked?: (ignoreDialogId?: string) => boolean;
  isForegroundFocused?: () => boolean;
  isTabMounted?: (tab: SyncTab) => boolean;
  /** 主控的活动页切换号：聚焦/激活探测等待期间切去别的标签时据此丢弃旧结果 */
  getActivationSeq?: () => number;
  onAutoSaveUnblocked?: (tab: SyncTab) => void;
}

let deps: ExternalSyncDeps | null = null;

function d(): ExternalSyncDeps {
  if (!deps) throw new Error("外部文件同步尚未初始化");
  return deps;
}

export function initExternalSync(next: ExternalSyncDeps): void {
  deps = next;
}

// ---------- 单文件监听登记：按逻辑路径串行执行 watch / unwatch ----------

/** 已监听路径 → 引用计数，多个标签共用同一文件时只注册一次 */
const watchRefs = new Map<string, { path: string; count: number }>();
/** 同一逻辑路径的 watch 与 unwatch 排队串行，绝不出现取消监听抢在慢注册之前 */
const watchQueues = new Map<string, Promise<void>>();

function enqueueWatchOp(key: string, run: () => Promise<void>): Promise<void> {
  const prev = watchQueues.get(key) ?? Promise.resolve();
  let next: Promise<void>;
  next = prev
    .catch(() => {})
    .then(run)
    .catch(() => {})
    .finally(() => {
      if (watchQueues.get(key) === next) watchQueues.delete(key);
    });
  watchQueues.set(key, next);
  return next;
}

export function retainWatch(path: string | null): void {
  if (!path) return;
  const key = normPath(path);
  const cur = watchRefs.get(key);
  if (cur) {
    cur.count += 1;
    return;
  }
  watchRefs.set(key, { path, count: 1 });
  void enqueueWatchOp(key, () => bridge.watchFile(path));
}

export async function releaseWatch(path: string | null): Promise<void> {
  if (!path) return;
  const key = normPath(path);
  const cur = watchRefs.get(key);
  if (!cur) return;
  cur.count -= 1;
  if (cur.count > 0) return;
  watchRefs.delete(key);
  await enqueueWatchOp(key, () => bridge.unwatchFile(cur.path));
}

/**
 * 窗口聚焦或激活标签时对仍有引用的路径再次请求一次幂等注册（不增加引用计数），
 * 修复首次注册失败后监听失效的问题。
 */
export function refreshReferencedWatches(): void {
  for (const [key, cur] of watchRefs) {
    if (cur.count <= 0) continue;
    void enqueueWatchOp(key, () => bridge.watchFile(cur.path));
  }
}

export type ExternalChangeAction = "reload" | "conflict" | "mark-removed";

/**
 * 纯决策：只有用户主动编辑过（dirty）才进入冲突态；
 * 仅磁盘文件消失只标记 externalChange，绝不冒充未保存改动。
 */
export function decideExternalChangeAction(
  tab: Pick<DocTab, "dirty" | "externalChange">,
  kind: ExternalFileChangeEvent["kind"],
): ExternalChangeAction {
  if (kind === "removed") return "mark-removed";
  return tab.dirty ? "conflict" : "reload";
}

let reactBannerActive = false;

export function setExternalBannerReactMode(active: boolean): void {
  reactBannerActive = active;
}

export function refreshExternalBanner(): void {
  if (reactBannerActive) {
    flushReactUpdate(() => {
      notifyTabsChanged();
    });
    return;
  }
  const banner = document.getElementById("external-change-banner");
  if (!banner) return;
  const tab = d().getActiveTab();
  const kind = tab?.externalChange;
  if (!kind) {
    banner.classList.add("hidden");
    return;
  }
  banner.classList.remove("hidden");
  banner.dataset.kind = kind;
  $("external-change-text").textContent =
    kind === "removed"
      ? `「${tab.title}」在磁盘上已被外部移动或删除`
      : `「${tab.title}」在外部被修改${tab.dirty ? "，当前文档有未保存改动" : "，尚未刷新"}`;
  $("ext-btn-primary").textContent = kind === "removed" ? "重新保存" : "加载磁盘版本";
  $("ext-btn-diff").classList.toggle("hidden", kind === "removed");
}

/** 用磁盘内容静默替换标签内容；激活标签保留当前滚动位置 */
function updateBaseline(tab: SyncTab, file: ReadFileResp) {
  tab.savedContent = file.content;
  tab.diskFingerprint = file.fingerprint ?? null;
  tab.encoding = file.encoding;
  tab.eol = file.eol;
  tab.externalBlocked = false;
}

function applyDiskContent(tab: SyncTab, file: ReadFileResp, toast: boolean): void {
  const { content } = file;
  const isActive = tab.id === d().getActiveTabId();
  const sourceMode = d().isSourceMode?.() ?? false;
  const srcEl = $<HTMLTextAreaElement>("source-editor");
  const scroll = isActive
    ? sourceMode
      ? srcEl.scrollTop
      : $("wysiwyg-scroll").scrollTop
    : (tab.scrollTop ?? 0);

  tab.content = content;
  tab.editRevision = (tab.editRevision ?? 0) + 1;
  updateBaseline(tab, file);
  tab.dirty = false;
  tab.externalChange = null;
  tab.missingOnDisk = false;

  if (isActive) {
    tab.scrollTop = scroll;
    if (sourceMode) {
      srcEl.value = content;
      srcEl.scrollTop = scroll;
      $("stat-perf").textContent = "源码模式";
    } else {
      const ms = d().setEditorMarkdown?.(content, scroll) ?? 0;
      $("stat-perf").textContent = `渲染 ${ms} ms`;
    }
    d().refreshWordsAndOutline?.();
    d().syncSplitPane?.();
    refreshExternalBanner();
  }
  d().onDiskApplied?.(tab);
  d().renderTabBar();
  if (toast) d().showToast(`「${tab.title}」已在外部更新，已自动刷新`);
}

const reloadSeq = new WeakMap<SyncTab, number>();

export function invalidateExternalReload(tab: SyncTab): void {
  reloadSeq.set(tab, (reloadSeq.get(tab) ?? 0) + 1);
}

function startRequest(tab: SyncTab) {
  invalidateExternalReload(tab);
  const seq = reloadSeq.get(tab);
  const { path, editRevision } = tab;
  const activeId = d().getActiveTabId();
  return () =>
    reloadSeq.get(tab) === seq &&
    d().getTabs().includes(tab) &&
    tab.path === path &&
    tab.editRevision === editRevision &&
    d().getActiveTabId() === activeId;
}

// ---------- 标签级外部状态：与保存基准 diskFingerprint 分开维护 ----------

const REMOVED_MARK = "\0removed";
const TOO_LARGE_MARK = "\0too_large";

interface ProbeOptions {
  activationSeq?: number;
  notified?: boolean;
  fromFocus?: boolean;
  fromActivate?: boolean;
  verifySave?: boolean;
}

interface TabSyncState {
  path: string | null;
  observed: Set<string>;
  shown: Set<string>;
  ignored: Set<string>;
  ignoredByUser: boolean;
  confirmed: string | null;
  confirmedRemoved: boolean;
  probeGen: number;
  probeRunning: Promise<void> | null;
  probeQueued: ProbeOptions | null;
  pendingConflictCheck: boolean;
  pendingRecheck: boolean;
  loadingFingerprint: string | null;
  diffToken: number;
  diffOpen: boolean;
  diffFingerprint: string | null;
  tooLargeNotified: boolean;
  failureNotifiedSeq: number | null;
  failedReadNotify: string | null;
  afterSaveConflict: boolean;
  manualDecision: boolean;
  removedRecheckCancel: (() => void) | null;
}

interface PendingProbes {
  notified: boolean;
  activationSeq?: number;
  focus: boolean;
  activate: boolean;
  verifySave: boolean;
}

const tabStates = new WeakMap<SyncTab, TabSyncState>();
const pendingProbes = new WeakMap<SyncTab, PendingProbes>();

function createState(tab: SyncTab): TabSyncState {
  return {
    path: tab.path ?? null,
    observed: new Set<string>(),
    shown: new Set<string>(),
    ignored: new Set<string>(),
    ignoredByUser: false,
    confirmed: null,
    confirmedRemoved: false,
    probeGen: 0,
    probeRunning: null,
    probeQueued: null,
    pendingConflictCheck: false,
    pendingRecheck: false,
    loadingFingerprint: null,
    diffToken: 0,
    diffOpen: false,
    diffFingerprint: null,
    tooLargeNotified: false,
    failureNotifiedSeq: null,
    failedReadNotify: null,
    afterSaveConflict: false,
    manualDecision: false,
    removedRecheckCancel: null,
  };
}

function getPending(tab: SyncTab): PendingProbes {
  let p = pendingProbes.get(tab);
  if (!p) {
    p = { notified: false, focus: false, activate: false, verifySave: false };
    pendingProbes.set(tab, p);
  }
  return p;
}

function peekPending(tab: SyncTab): PendingProbes {
  const p = pendingProbes.get(tab);
  if (p && (p.activationSeq !== (d().getActivationSeq?.() ?? 0) || d().getActiveTab() !== tab)) {
    p.focus = p.activate = false;
  }
  return {
    activationSeq: p?.activationSeq,
    notified: p?.notified === true,
    focus: p?.focus === true,
    activate: p?.activate === true,
    verifySave: p?.verifySave === true,
  };
}

function hasPendingProbe(p: PendingProbes | undefined): p is PendingProbes {
  return Boolean(p && (p.notified || p.focus || p.activate || p.verifySave));
}

function cancelRemovedRecheck(st: TabSyncState): void {
  const cancel = st.removedRecheckCancel;
  st.removedRecheckCancel = null;
  if (cancel) cancel();
}

function clearRoundState(st: TabSyncState): void {
  cancelRemovedRecheck(st);
  st.observed.clear();
  st.shown.clear();
  st.ignored.clear();
  st.ignoredByUser = false;
  st.confirmed = null;
  st.confirmedRemoved = false;
  st.pendingConflictCheck = false;
  st.pendingRecheck = false;
  st.loadingFingerprint = null;
  st.probeGen++;
  st.diffToken++;
  st.diffOpen = false;
  st.diffFingerprint = null;
  st.tooLargeNotified = false;
  st.failureNotifiedSeq = null;
  st.failedReadNotify = null;
  st.afterSaveConflict = false;
  st.manualDecision = false;
}

function stateOf(tab: SyncTab): TabSyncState {
  let st = tabStates.get(tab);
  const nextPath = tab.path ?? null;
  if (!st) {
    st = createState(tab);
    tabStates.set(tab, st);
    return st;
  }
  if (st.path !== nextPath) {
    cancelRemovedRecheck(st);
    pendingProbes.delete(tab);
    st = createState(tab);
    tabStates.set(tab, st);
  }
  return st;
}

/** 换路径、明确成功解决冲突或重新打开文件后重置该轮冲突记录 */
export function resetExternalSyncState(tab: SyncTab): void {
  clearRoundState(stateOf(tab));
}

/** 自动保存与写入前检查：有本地外部通知待核实时临时锁住，绝不凭旧基准写盘 */
export function isExternalProbePending(tab: SyncTab | null | undefined): boolean {
  if (!tab) return false;
  return pendingProbes.get(tab)?.notified === true;
}

function canProbeTab(tab?: SyncTab | null): boolean {
  if (deps?.isDesktop) return deps.isDesktop(tab ?? undefined);
  return Boolean(deps?.applyDiskVersion && tab?.path && bridge.isLocalFilePath(tab.path));
}

function hasPendingHtml(tab: SyncTab): boolean {
  return d().hasPendingHtml?.(tab) === true;
}

function hasUnsaved(tab: SyncTab): boolean {
  return Boolean(tab.dirty) || tab.recoveredFromDraft === true || hasPendingHtml(tab);
}

function isInteractionBlocked(ignoreDialogId?: string): boolean {
  return d().isInteractionBlocked?.(ignoreDialogId) === true;
}

function isForegroundFocused(): boolean {
  const fn = d().isForegroundFocused;
  return fn ? fn() : true;
}

function isTabMounted(tab: SyncTab): boolean {
  const fn = d().isTabMounted;
  return fn ? fn(tab) : d().getActiveTab() === tab;
}

function isLargeTab(tab: SyncTab): boolean {
  if (d().isLargeFile?.(tab) === true) return true;
  const local = tab.id === d().getActiveTabId() ? d().getCurrentMarkdown() : tab.content;
  return isLargeDocument(local, undefined);
}

function canAutoPopup(tab: SyncTab): boolean {
  if (isInteractionBlocked()) return false;
  if (!isForegroundFocused()) return false;
  if (!isTabMounted(tab)) return false;
  if (dialogStore.getState().conflict.open) return false;
  return true;
}

function closeStaleConflictDialog(st: TabSyncState): void {
  if (!st.diffOpen) return;
  st.diffToken++;
  st.diffOpen = false;
  st.diffFingerprint = null;
  flushReactUpdate(() => {
    closeConflictDialog(false);
  });
}

// ---------- 读取磁盘版本（手动与自动共用） ----------

type ReloadResult = "applied" | "blocked" | "stale" | "failed" | "mismatch" | "deferred";

function verifyExpectedFingerprint(
  check: FileFingerprintResp | null | undefined,
  expected: string,
): "ok" | "changed" | "removed" | "too-large" | "unverifiable" {
  if (!check || typeof check !== "object") return "unverifiable";
  if (typeof check.exists !== "boolean" || typeof check.tooLarge !== "boolean")
    return "unverifiable";
  if (!Number.isFinite(check.diskBytes) || check.diskBytes < 0) return "unverifiable";
  if (check.exists === false) {
    return check.fingerprint === null && check.tooLarge === false ? "removed" : "unverifiable";
  }
  if (check.tooLarge === true) {
    return check.fingerprint === null ? "too-large" : "unverifiable";
  }
  if (typeof check.fingerprint !== "string" || !check.fingerprint) return "unverifiable";
  return check.fingerprint === expected ? "ok" : "changed";
}

async function reloadWithOptions(
  tab: SyncTab,
  manual: boolean,
  opts: { expectedFingerprint?: string | null; silent?: boolean } = {},
): Promise<ReloadResult> {
  const expected = opts.expectedFingerprint ?? null;
  const path = tab.path;
  if (!path) return "stale";
  const current = startRequest(tab);
  const valid = () =>
    current() && !tab.saveQueue && !tab.writing && !tab.fileBusy && d().canReload?.(tab) !== false;
  if (!valid()) return "blocked";
  const active = tab.id === d().getActiveTabId();
  const markdown = () => (active ? d().getCurrentMarkdown() : tab.content);
  const before = markdown();
  const unchanged = () =>
    current() &&
    !tab.saveQueue &&
    !tab.writing &&
    !tab.fileBusy &&
    (manual || !hasUnsaved(tab)) &&
    before === markdown();
  const interrupted = (): ReloadResult | null => {
    if (!unchanged()) return "stale";
    if (!manual && isInteractionBlocked()) return "deferred";
    return d().canReload?.(tab) === false ? "blocked" : null;
  };
  if (!unchanged()) return "blocked";
  if (manual) stateOf(tab).manualDecision = true;
  let failure = "读取磁盘版本失败";
  try {
    const large = d().isLargeFile?.(tab) || isLargeDocument(before);
    const res = checkedFile(await bridge.readTextFile(path));
    let stop = interrupted();
    if (stop) return stop;
    const probeManual = manual && canProbeTab(tab);
    if (probeManual && (typeof res.fingerprint !== "string" || !res.fingerprint.trim())) {
      d().showToast("暂时无法核对磁盘版本，已停止加载，请稍后重试");
      return "failed";
    }
    const changed = (fp: string) => {
      if (manual) {
        const st = stateOf(tab);
        st.confirmed = fp;
        st.pendingRecheck = st.pendingConflictCheck = false;
        tab.externalBlocked = true;
        tab.externalChange = "modified";
        d().renderTabBar();
        refreshExternalBanner();
      }
      d().showToast("磁盘版本又有更新，请重新对比后再决定");
      return "mismatch" as const;
    };
    if (expected && res.fingerprint !== expected) return changed(res.fingerprint ?? expected);
    if (!d().applyDiskVersion && res.content === before && !manual) {
      updateBaseline(tab, res);
      tab.externalChange = null;
      tab.missingOnDisk = false;
      if (active) refreshExternalBanner();
      d().renderTabBar();
      return "applied";
    }
    const confirm =
      manual && hasUnsaved(tab) && (large || isLargeDocument(res.content, res.diskBytes));
    if (confirm && (!(await d().confirmDiscard?.()) || interrupted())) return "blocked";
    const backup = res.content !== before && !large;
    if (backup) {
      failure = "备份当前稿失败，已停止加载磁盘版本，正文未改动";
      await bridge.historySnap(path, before, "backup");
      stop = interrupted();
      if (stop) return stop;
    }
    // 支持指纹核验的本地路径手动加载时，备份后再次核对刚读到的指纹防止误覆盖
    const verify = probeManual ? res.fingerprint : expected;
    if (verify && (backup || probeManual)) {
      let check: FileFingerprintResp | null;
      try {
        check = await bridge.statFileFingerprint(path);
      } catch {
        if (unchanged()) d().showToast("暂时无法核对磁盘版本，已停止加载，请稍后重试");
        return "failed";
      }
      stop = interrupted();
      if (stop) return stop;
      const verdict = verifyExpectedFingerprint(check, verify);
      if (verdict !== "ok") {
        if (verdict === "removed")
          d().showToast("磁盘文件已被删除，已停止加载，请重新对比后再决定");
        else if (verdict === "too-large")
          d().showToast("磁盘文件已超过 10 MB，已停止加载，请重新对比后再决定");
        else if (verdict === "changed") return changed(check!.fingerprint!);
        else d().showToast("暂时无法核对磁盘版本，已停止加载，请稍后重试");
        return verdict === "unverifiable" ? "failed" : "mismatch";
      }
    }
    failure = "加载磁盘版本失败";
    if (d().applyDiskVersion) {
      const scrollTop = active ? d().getScrollTop?.() : undefined;
      if (opts.silent) d().applyDiskVersion!(tab, res, manual, before, scrollTop, true);
      else d().applyDiskVersion!(tab, res, manual, before, scrollTop);
    } else {
      applyDiskContent(tab, res, !manual && active);
      if (manual) d().showToast("已加载磁盘最新版本");
    }
    return "applied";
  } catch (err) {
    if (valid()) d().showToast(`「${tab.title}」${failure}：${errorText(err)}`);
    return "failed";
  }
}

async function reload(tab: SyncTab, manual: boolean): Promise<ReloadResult> {
  return reloadWithOptions(tab, manual, {});
}

// ---------- 指纹核对 ----------

function mergeProbeOptions(prev: ProbeOptions | null, next: ProbeOptions): ProbeOptions {
  return {
    activationSeq: next.activationSeq ?? prev?.activationSeq,
    notified: Boolean(prev?.notified || next.notified),
    fromFocus: Boolean(prev?.fromFocus || next.fromFocus),
    fromActivate: Boolean(prev?.fromActivate || next.fromActivate),
    verifySave: Boolean(prev?.verifySave || next.verifySave),
  };
}

function requestProbe(tab: SyncTab, opts: ProbeOptions = {}): Promise<void> {
  const st = stateOf(tab);
  if (opts.fromFocus || opts.fromActivate) opts.activationSeq ??= d().getActivationSeq?.() ?? 0;
  if (st.probeRunning) {
    st.probeQueued = mergeProbeOptions(st.probeQueued, {
      ...opts,
      notified: Boolean(opts.notified || isExternalProbePending(tab)),
    });
    return st.probeRunning;
  }
  const run = (async () => {
    let current: ProbeOptions | null = {
      ...opts,
      notified: Boolean(opts.notified || isExternalProbePending(tab)),
    };
    while (current && tabStates.get(tab) === st && tab.path === st.path) {
      await probeOnce(tab, current);
      current = st.probeQueued;
      st.probeQueued = null;
      if (current) {
        current = {
          ...current,
          notified: Boolean(current.notified || isExternalProbePending(tab)),
        };
      }
    }
  })().finally(() => {
    st.probeRunning = null;
    if (st.probeQueued && tabStates.get(tab) === st && tab.path === st.path) {
      const queued = st.probeQueued;
      st.probeQueued = null;
      void requestProbe(tab, queued);
    }
  });
  st.probeRunning = run;
  return run;
}

function scheduleRemovedRecheck(tab: SyncTab, st: TabSyncState, opts: ProbeOptions): void {
  if (st.removedRecheckCancel) return;
  const seq = d().getActivationSeq?.() ?? 0;
  const timer = window.setTimeout(() => {
    if (tabStates.get(tab) !== st) return;
    st.removedRecheckCancel = null;
    if (opts.fromFocus || opts.fromActivate) {
      if (seq !== (d().getActivationSeq?.() ?? 0) || d().getActiveTab() !== tab) return;
    }
    void requestProbe(tab, { ...opts, fromFocus: false, fromActivate: false });
  }, REMOVED_RECHECK_MS);
  st.removedRecheckCancel = () => window.clearTimeout(timer);
}

async function probeOnce(tab: SyncTab, opts: ProbeOptions): Promise<void> {
  const st = stateOf(tab);
  if (!d().getTabs().includes(tab) || !tab.path) return;
  const path = tab.path;
  const activationAtStart = d().getActivationSeq?.() ?? 0;
  if (
    (opts.fromFocus || opts.fromActivate) &&
    (opts.activationSeq !== activationAtStart || d().getActiveTab() !== tab)
  ) {
    if (!opts.notified && !opts.verifySave) return;
    opts = { notified: opts.notified, verifySave: opts.verifySave };
  }
  const baseline = tab.diskFingerprint ?? null;
  if (tab.saveQueue || tab.writing || tab.fileBusy) {
    const p = getPending(tab);
    if (opts.notified) p.notified = true;
    if (opts.fromFocus || opts.fromActivate) p.activationSeq = activationAtStart;
    if (opts.fromFocus) p.focus = true;
    if (opts.fromActivate) p.activate = true;
    if (opts.verifySave) p.verifySave = true;
    return;
  }
  const deferred = peekPending(tab);
  const notified = Boolean(opts.notified || deferred.notified);
  const fromFocus = Boolean(opts.fromFocus || deferred.focus);
  const fromActivate = Boolean(opts.fromActivate || deferred.activate);
  const verifySave = Boolean(opts.verifySave || deferred.verifySave);
  const gen = ++st.probeGen;
  const stillValid = () =>
    tabStates.get(tab) === st &&
    st.probeGen === gen &&
    d().getTabs().includes(tab) &&
    tab.path === path &&
    !tab.saveQueue &&
    !tab.writing &&
    !tab.fileBusy;

  let stat: FileFingerprintResp | null;
  try {
    stat = await bridge.statFileFingerprint(path);
  } catch {
    if (!stillValid()) return;
    const pending = getPending(tab);
    if (notified) {
      pending.notified = true;
      if (st.failureNotifiedSeq !== (tab.externalEventSeq ?? 0)) {
        st.failureNotifiedSeq = tab.externalEventSeq ?? 0;
        if (tab.id === d().getActiveTabId()) {
          d().showToast(`暂时无法核对「${tab.title}」的磁盘版本`);
        }
      }
    }
    return;
  }
  if (!stillValid()) return;
  if (!stat) return;
  if (fromFocus || fromActivate) {
    if (
      (opts.activationSeq ?? activationAtStart) !== (d().getActivationSeq?.() ?? 0) ||
      d().getActiveTab() !== tab
    ) {
      if (!notified && !verifySave) return;
    }
  }
  const p = pendingProbes.get(tab);
  if (p) {
    p.notified = false;
    p.focus = false;
    p.activate = false;
    p.verifySave = false;
  }

  if (!stat.exists) {
    // 聚焦或激活首次读到缺失时短复核 100ms，防止误报外部编辑器原子替换瞬间
    if ((fromFocus || fromActivate) && !notified && !st.confirmedRemoved) {
      scheduleRemovedRecheck(tab, st, opts);
      return;
    }
    confirmRemoved(tab, st, notified);
    return;
  }
  if (stat.tooLarge) {
    confirmTooLarge(tab, st, notified);
    return;
  }
  const fp = stat.fingerprint;
  if (!fp) return;
  if (baseline && fp === baseline) {
    confirmSameAsBaseline(tab, st, notified);
    return;
  }
  await confirmDifferent(tab, st, fp, notified, stat.diskBytes);
}

function confirmRemoved(tab: SyncTab, st: TabSyncState, notified: boolean): void {
  cancelRemovedRecheck(st);
  st.pendingConflictCheck = false;
  st.pendingRecheck = false;
  if (st.confirmedRemoved) return;
  d().onExternalInvalidated?.(tab);
  invalidateExternalReload(tab);
  if (!notified) tab.externalEventSeq = (tab.externalEventSeq ?? 0) + 1;
  tab.externalBlocked = true;
  tab.externalChange = "removed";
  tab.missingOnDisk = true;
  st.confirmed = REMOVED_MARK;
  st.confirmedRemoved = true;
  st.loadingFingerprint = null;
  st.tooLargeNotified = false;
  if (st.diffOpen) d().showToast("文件已被外部移动或删除，恢复后请重新对比");
  closeStaleConflictDialog(st);
  d().renderTabBar();
  if (tab.id === d().getActiveTabId()) refreshExternalBanner();
}

function confirmTooLarge(tab: SyncTab, st: TabSyncState, notified: boolean): void {
  cancelRemovedRecheck(st);
  st.pendingConflictCheck = false;
  st.pendingRecheck = false;
  if (st.confirmed !== TOO_LARGE_MARK) {
    d().onExternalInvalidated?.(tab);
    invalidateExternalReload(tab);
    if (!notified) tab.externalEventSeq = (tab.externalEventSeq ?? 0) + 1;
    tab.externalBlocked = true;
    tab.missingOnDisk = false;
    tab.externalChange = "modified";
    st.confirmed = TOO_LARGE_MARK;
    st.confirmedRemoved = false;
    st.loadingFingerprint = null;
    closeStaleConflictDialog(st);
    d().renderTabBar();
    if (tab.id === d().getActiveTabId()) refreshExternalBanner();
  }
  if (!st.tooLargeNotified) {
    st.tooLargeNotified = true;
    d().showToast("磁盘文件超过 10 MB，无法加载，已保留当前稿，请另存为新文件");
  }
}

function confirmSameAsBaseline(tab: SyncTab, st: TabSyncState, notified: boolean): void {
  const wasPending = notified;
  const hadConfirmed = st.confirmed !== null;
  st.manualDecision = false;
  cancelRemovedRecheck(st);
  st.pendingRecheck = false;
  st.failureNotifiedSeq = null;
  st.tooLargeNotified = false;
  if (st.confirmedRemoved || tab.missingOnDisk) {
    st.confirmedRemoved = false;
    if (st.confirmed === REMOVED_MARK || st.confirmed === tab.diskFingerprint) st.confirmed = null;
    if (tab.externalChange === "removed") tab.externalChange = null;
    tab.missingOnDisk = false;
    if (!st.ignoredByUser && st.ignored.size === 0 && !st.confirmed) tab.externalBlocked = false;
    d().renderTabBar();
    if (tab.id === d().getActiveTabId()) refreshExternalBanner();
    if (!tab.externalBlocked) d().onAutoSaveUnblocked?.(tab);
    return;
  }
  if (hadConfirmed) {
    st.afterSaveConflict = false;
    st.confirmed = null;
    st.pendingConflictCheck = false;
    st.loadingFingerprint = null;
    invalidateExternalReload(tab);
    if (tab.externalChange === "modified") tab.externalChange = null;
    tab.missingOnDisk = false;
    if (!st.ignoredByUser && st.ignored.size === 0) tab.externalBlocked = false;
    d().renderTabBar();
    if (tab.id === d().getActiveTabId()) refreshExternalBanner();
    if (!tab.externalBlocked) d().onAutoSaveUnblocked?.(tab);
    return;
  }
  if (wasPending) {
    st.afterSaveConflict = false;
    if (tab.externalBlocked && !st.ignoredByUser && st.ignored.size === 0 && !tab.missingOnDisk) {
      tab.externalBlocked = false;
      if (tab.externalChange === "modified") tab.externalChange = null;
      d().renderTabBar();
      if (tab.id === d().getActiveTabId()) refreshExternalBanner();
    }
    d().onAutoSaveUnblocked?.(tab);
  }
}

async function confirmDifferent(
  tab: SyncTab,
  st: TabSyncState,
  fp: string,
  notified: boolean,
  diskBytes?: number,
): Promise<void> {
  const sameUnresolved = st.confirmed === fp;
  const unsaved = hasUnsaved(tab) || !tab.diskFingerprint;
  if (!sameUnresolved) {
    cancelRemovedRecheck(st);
    d().onExternalInvalidated?.(tab);
    invalidateExternalReload(tab);
    if (!notified) tab.externalEventSeq = (tab.externalEventSeq ?? 0) + 1;
    tab.externalBlocked = true;
    tab.missingOnDisk = false;
    const ignored = st.ignored.has(fp);
    const clearBanner =
      tab.externalChange === "removed" || (ignored && tab.externalChange === "modified");
    if (clearBanner) tab.externalChange = null;
    st.confirmed = fp;
    st.confirmedRemoved = false;
    st.observed.add(fp);
    st.loadingFingerprint = null;
    st.tooLargeNotified = false;
    st.failureNotifiedSeq = null;
    st.failedReadNotify = null;
    st.pendingRecheck = false;
    if (st.manualDecision && !ignored && tab.id === d().getActiveTabId()) {
      d().showToast("磁盘版本又有更新，请重新对比后再决定");
    }
    if ((unsaved || st.afterSaveConflict) && !ignored) tab.externalChange = "modified";
    if (clearBanner || tab.externalChange === "modified") {
      d().renderTabBar();
      if (tab.id === d().getActiveTabId()) refreshExternalBanner();
    }
  } else {
    cancelRemovedRecheck(st);
  }
  if (st.afterSaveConflict) {
    if (!unsaved) {
      showManualEntry(tab, st, fp);
      return;
    }
    st.afterSaveConflict = false;
  }
  if (unsaved) {
    await handleDirtyConflict(tab, st, fp, diskBytes);
    return;
  }
  await attemptCleanLoad(tab, st, fp);
}

function showManualEntry(tab: SyncTab, st: TabSyncState, fp: string): void {
  if (st.confirmed !== fp || st.ignored.has(fp)) return;
  tab.externalChange = "modified";
  tab.missingOnDisk = false;
  d().renderTabBar();
  if (tab.id === d().getActiveTabId()) refreshExternalBanner();
}

async function handleDirtyConflict(
  tab: SyncTab,
  st: TabSyncState,
  fp: string,
  diskBytes?: number,
): Promise<void> {
  const active = d().getActiveTab() === tab && tab.id === d().getActiveTabId();
  if (!active) return;
  if (st.ignored.has(fp) || st.shown.has(fp)) return;
  if (isLargeTab(tab)) return;
  if (typeof diskBytes === "number" && diskBytes >= LARGE_FILE_BYTES) return;
  if (hasPendingHtml(tab) || st.diffOpen || !canAutoPopup(tab)) {
    st.pendingConflictCheck = true;
    return;
  }
  if (st.loadingFingerprint === fp) return;
  await showExternalConflictDiff({ manual: false, fingerprint: fp });
}

async function attemptCleanLoad(tab: SyncTab, st: TabSyncState, fp: string): Promise<void> {
  const path = tab.path;
  if (!path) return;
  if (st.ignored.has(fp) || st.ignoredByUser || st.manualDecision) {
    showManualEntry(tab, st, fp);
    return;
  }
  if (isInteractionBlocked() || tab.saveQueue || tab.writing || tab.fileBusy) {
    st.pendingRecheck = true;
    showManualEntry(tab, st, fp);
    return;
  }
  st.loadingFingerprint = fp;
  let result: ReloadResult;
  try {
    result = await reloadWithOptions(tab, false, { expectedFingerprint: fp, silent: true });
  } finally {
    if (st.loadingFingerprint === fp) st.loadingFingerprint = null;
  }
  if (!d().getTabs().includes(tab) || tab.path !== path || tabStates.get(tab) !== st) return;
  if (st.confirmed !== fp) return;
  if (result === "applied") {
    resetExternalSyncState(tab);
    return;
  }
  if (result === "deferred") {
    st.pendingRecheck = true;
    showManualEntry(tab, st, fp);
    return;
  }
  if (result === "mismatch") {
    tab.externalChange = "modified";
    tab.missingOnDisk = false;
    d().renderTabBar();
    if (tab.id === d().getActiveTabId()) refreshExternalBanner();
    return;
  }
  if (hasUnsaved(tab)) {
    showManualEntry(tab, st, fp);
    await handleDirtyConflict(tab, st, fp);
    return;
  }
  showManualEntry(tab, st, fp);
}

/** 外部变更事件入口（本地可探测路径走指纹核实；云端或兼容模式走直接处理） */
export async function onDesktopFileEvent(ev: ExternalFileChangeEvent): Promise<void> {
  const key = normPath(ev.path);
  const matched = d()
    .getTabs()
    .filter((t) => t.path && normPath(t.path) === key);
  if (!matched.length) return;
  const probeTargets = matched.filter((t) => canProbeTab(t));
  if (!probeTargets.length) {
    await handleExternalFileChange(ev);
    return;
  }
  const probes: Promise<void>[] = [];
  for (const tab of probeTargets) {
    const st = stateOf(tab);
    cancelRemovedRecheck(st);
    invalidateExternalReload(tab);
    tab.externalEventSeq = (tab.externalEventSeq ?? 0) + 1;
    getPending(tab).notified = true;
    st.probeGen++;
    st.probeQueued = null;
    st.failureNotifiedSeq = null;
    st.pendingConflictCheck = false;
    probes.push(requestProbe(tab, { notified: true }));
  }
  const fallbackTargets = matched.filter((t) => !canProbeTab(t));
  if (fallbackTargets.length) await handleExternalFileChange(ev);
  await Promise.all(probes);
}

export function noteSaveConflictPending(tab: SyncTab): void {
  const st = stateOf(tab);
  st.afterSaveConflict = true;
  st.pendingConflictCheck = false;
  getPending(tab).notified = true;
}

export function requestVerifyAfterSave(tab: SyncTab): void {
  if (!tab.path || !canProbeTab(tab)) return;
  getPending(tab).verifySave = true;
}

export function notifySaveSettled(tab: SyncTab): void {
  if (!tab.path || !canProbeTab(tab)) return;
  const p = pendingProbes.get(tab);
  if (hasPendingProbe(p)) {
    void requestProbe(tab, {
      notified: p.notified,
      fromFocus: p.focus,
      fromActivate: p.activate,
      verifySave: p.verifySave,
      activationSeq: p.activationSeq,
    });
    return;
  }
  wakeExternalSyncActions();
}

export async function checkActiveOnFocus(): Promise<void> {
  const tab = d().getActiveTab();
  if (!tab?.path || !canProbeTab(tab)) return;
  await requestProbe(tab, { fromFocus: true });
}

export function probeTabOnActivate(tab: SyncTab): void {
  if (!tab.path || !canProbeTab(tab)) return;
  void requestProbe(tab, { fromActivate: true });
}

export function wakeExternalSyncActions(): void {
  const tab = d().getActiveTab();
  if (!tab?.path || !canProbeTab(tab)) return;
  const st = tabStates.get(tab);
  if (!st) return;
  if (st.pendingRecheck && !isInteractionBlocked()) {
    st.pendingRecheck = false;
    void requestProbe(tab);
    return;
  }
  if (st.pendingConflictCheck && st.confirmed && canAutoPopup(tab)) {
    st.pendingConflictCheck = false;
    void handleDirtyConflict(tab, st, st.confirmed);
  }
}

export async function handleExternalFileChange(ev: ExternalFileChangeEvent): Promise<void> {
  const key = normPath(ev.path);
  const tabs = d().getTabs();
  const matched = tabs.filter((t) => t.path && normPath(t.path) === key);
  if (!matched.length) return;

  for (const tab of matched) {
    d().onExternalInvalidated?.(tab);
    invalidateExternalReload(tab);
    tab.externalEventSeq = (tab.externalEventSeq ?? 0) + 1;
    tab.externalBlocked = true;
    const action = decideExternalChangeAction(tab, ev.kind);
    if (action === "mark-removed") {
      tab.externalChange = "removed";
      tab.missingOnDisk = true;
      d().renderTabBar();
      if (tab.id === d().getActiveTabId()) refreshExternalBanner();
      continue;
    }
    tab.missingOnDisk = false;
    tab.externalChange = "modified";
    if (tab.id === d().getActiveTabId()) refreshExternalBanner();
    if (action === "reload" && !tab.saveQueue) await reload(tab, false);
  }
}

export async function loadDiskVersion(
  expectedFingerprint?: string | null,
  _opts?: { manual?: boolean; fromDiff?: boolean },
): Promise<void> {
  const tab = d().getActiveTab();
  if (tab?.saveQueue) return d().showToast("正在保存，请稍后再加载");
  if (!tab?.path) return;
  const res = await reloadWithOptions(tab, true, { expectedFingerprint });
  if (res === "applied" && canProbeTab(tab)) resetExternalSyncState(tab);
}

export async function showExternalConflictDiff(opts?: {
  manual?: boolean;
  fingerprint?: string | null;
}): Promise<void> {
  const manual = opts?.manual !== false;
  const expected = opts?.fingerprint ?? null;
  const tab = d().getActiveTab();
  if (!tab?.path) return;
  const path = tab.path;
  const st = stateOf(tab);
  const valid = startRequest(tab);
  const seqAt = tab.externalEventSeq ?? 0;
  const baseline = tab.diskFingerprint ?? null;
  const editAt = tab.editRevision;
  const localBefore = d().getCurrentMarkdown();
  try {
    const skip = () => d().showToast("大文件暂不支持对比，请先另存当前稿");
    if (manual && d().isLargeFile?.(tab)) {
      skip();
      return;
    }
    if (manual && isLargeDocument(localBefore)) {
      skip();
      return;
    }
    const disk = checkedFile(
      manual
        ? await bridge.readTextFile(path)
        : await bridge.readTextFile(path, { smallOnly: true }),
    );
    if (!valid() || tabStates.get(tab) !== st || d().getActiveTab() !== tab) return;
    if ((tab.externalEventSeq ?? 0) !== seqAt || (tab.diskFingerprint ?? null) !== baseline) return;
    if (tab.editRevision !== editAt) return;
    const local = d().getCurrentMarkdown();
    if (local !== localBefore) return;
    if (!manual) {
      if (!disk.fingerprint || disk.fingerprint !== expected) {
        void requestProbe(tab);
        return;
      }
      if (
        !tab.dirty ||
        tab.externalChange !== "modified" ||
        tab.missingOnDisk ||
        st.confirmed !== expected
      )
        return;
      if (hasPendingHtml(tab) || st.ignored.has(expected) || st.shown.has(expected)) return;
      if (!canAutoPopup(tab)) {
        st.pendingConflictCheck = true;
        return;
      }
    }
    if (isLargeDocument(disk.content, disk.diskBytes) || isLargeDocument(local, tab.diskBytes)) {
      if (manual) skip();
      return;
    }
    const shownFp = disk.fingerprint ?? null;
    const token = ++st.diffToken;
    st.diffOpen = true;
    st.diffFingerprint = shownFp;
    st.pendingConflictCheck = false;
    st.failedReadNotify = null;
    if (shownFp) st.shown.add(shownFp);
    const stillValidForLoad = () =>
      d().getTabs().includes(tab) &&
      d().getActiveTab() === tab &&
      tab.path === path &&
      tab.editRevision === editAt &&
      (tab.externalEventSeq ?? 0) === seqAt &&
      valid() &&
      tabStates.get(tab) === st &&
      st.diffFingerprint === shownFp &&
      (!canProbeTab(tab) || Boolean(shownFp)) &&
      (tab.diskFingerprint ?? null) === baseline &&
      (manual || tab.externalChange === "modified") &&
      !tab.missingOnDisk &&
      !tab.saveQueue &&
      !tab.writing &&
      !tab.fileBusy &&
      d().canReload?.(tab) !== false &&
      d().getCurrentMarkdown() === localBefore &&
      !isInteractionBlocked(CONFLICT_DIALOG_ID);
    ensureAppDialogsMounted();
    flushReactUpdate(() => {
      setConflictDialogState({
        open: true,
        title: `「${tab.title}」外部变更对比`,
        // 红色为磁盘版本，绿色为当前未保存内容
        oldText: disk.content,
        newText: local,
        onLoad: () => {
          if (st.diffToken !== token) return;
          st.diffToken++;
          st.diffOpen = false;
          st.diffFingerprint = null;
          st.pendingConflictCheck = false;
          if (stillValidForLoad()) {
            void loadDiskVersion(shownFp, { manual: true, fromDiff: true });
          } else {
            d().showToast("文档已变化，请重新对比");
          }
        },
        onClose: () => {
          if (st.diffToken !== token) return;
          st.diffToken++;
          st.diffOpen = false;
          st.diffFingerprint = null;
          wakeExternalSyncActions();
        },
      });
    });
  } catch (err) {
    if (valid()) {
      if (!manual) {
        st.pendingConflictCheck = false;
        const key = expected ?? "";
        if (st.failedReadNotify !== key) {
          st.failedReadNotify = key;
          d().showToast(`读取磁盘版本失败：${errorText(err)}`);
        }
      } else {
        d().showToast(`读取磁盘版本失败：${errorText(err)}`);
      }
    }
  }
}

export function handleExternalPrimaryAction(): void {
  const tab = d().getActiveTab();
  if (tab?.externalChange === "removed") void d().saveActiveTab();
  else void loadDiskVersion();
}

export function ignoreExternalChange(): void {
  const tab = d().getActiveTab();
  if (!tab) return;
  const st = stateOf(tab);
  st.ignoredByUser = true;
  if (st.confirmed && st.confirmed !== REMOVED_MARK && st.confirmed !== TOO_LARGE_MARK) {
    st.ignored.add(st.confirmed);
  }
  st.pendingConflictCheck = false;
  tab.externalBlocked = true;
  invalidateExternalReload(tab);
  tab.externalChange = null;
  refreshExternalBanner();
}

export function bindExternalChangeBanner(): void {
  if (reactBannerActive) return;
  $("ext-btn-primary").addEventListener("click", handleExternalPrimaryAction);
  $("ext-btn-diff").addEventListener("click", () => void showExternalConflictDiff());
  $("ext-btn-ignore").addEventListener("click", ignoreExternalChange);
}
