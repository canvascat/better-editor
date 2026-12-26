// 核心并发区显式状态与守卫纯函数（零 DOM / bridge 依赖）

export type SessionPhase =
  | "booting"
  | "closing-window"
  | "closing-tab"
  | "file-op"
  | "composing"
  | "modal-open"
  | "idle";

export interface SessionGuardSnapshot {
  bootReady: boolean;
  isClosingWindow: boolean;
  hasClosingTab: boolean;
  fileChanges: number;
  isComposing: boolean;
  hasOpenModal: boolean;
}

export type AutoSaveBlockReason =
  | "readonly"
  | "disabled"
  | "large-file"
  | "not-dirty"
  | "no-path"
  | "file-busy"
  | "auto-failed"
  | "recovered-draft"
  | "external-blocked"
  | "external-change"
  | "external-probe-pending"
  | "missing-on-disk"
  | "non-utf8"
  | "decoding-errors"
  | "no-fingerprint"
  | "settings-load-failed"
  | "composing"
  | "duplicate-path";

export interface AutoSaveTabSnapshot {
  readOnly: boolean;
  autoSaveEnabled: boolean;
  largeFileMode: boolean;
  dirty: boolean;
  hasPath: boolean;
  fileBusy: boolean;
  autoFailed: boolean;
  recoveredFromDraft: boolean;
  externalBlocked: boolean;
  externalChange: boolean;
  externalProbePending: boolean;
  missingOnDisk: boolean;
  encoding: string;
  hasDecodingErrors: boolean;
  hasFingerprint: boolean;
  settingsLoadFailed: boolean;
  isActiveAndComposing: boolean;
  hasDuplicateOpenPath: boolean;
}

export interface AutoSaveGuardDecision {
  allowed: boolean;
  reason?: AutoSaveBlockReason;
}

/** 按互斥优先级推导当前应用会话阶段 */
export function deriveSessionPhase(snapshot: SessionGuardSnapshot): SessionPhase {
  if (!snapshot.bootReady) return "booting";
  if (snapshot.isClosingWindow) return "closing-window";
  if (snapshot.hasClosingTab) return "closing-tab";
  if (snapshot.fileChanges > 0) return "file-op";
  if (snapshot.isComposing) return "composing";
  if (snapshot.hasOpenModal) return "modal-open";
  return "idle";
}

/** 外部同步与树操作共用的交互阻塞判定 */
export function isSessionInteractionBlocked(snapshot: SessionGuardSnapshot): boolean {
  return deriveSessionPhase(snapshot) !== "idle";
}

/** 退出窗口流程入口守卫（确认/输入弹窗单独由 hasOpenModal 表示） */
export function canStartWindowExit(snapshot: SessionGuardSnapshot): boolean {
  return deriveSessionPhase(snapshot) === "idle";
}

/** 关闭单个标签页入口守卫（不含弹窗判断，支持关闭流程内自身逻辑） */
export function canCloseTabNow(
  snapshot: Omit<SessionGuardSnapshot, "bootReady" | "hasOpenModal">,
): boolean {
  return (
    !snapshot.isClosingWindow &&
    !snapshot.hasClosingTab &&
    snapshot.fileChanges <= 0 &&
    !snapshot.isComposing
  );
}

/** 统一评估当前标签是否允许执行自动保存，并返回首个拒绝原因 */
export function evaluateAutoSave(tab: AutoSaveTabSnapshot): AutoSaveGuardDecision {
  if (tab.readOnly) return { allowed: false, reason: "readonly" };
  if (tab.largeFileMode) return { allowed: false, reason: "large-file" };
  if (!tab.dirty) return { allowed: false, reason: "not-dirty" };
  if (!tab.hasPath) return { allowed: false, reason: "no-path" };
  if (tab.fileBusy) return { allowed: false, reason: "file-busy" };
  if (tab.autoFailed) return { allowed: false, reason: "auto-failed" };
  if (tab.recoveredFromDraft) return { allowed: false, reason: "recovered-draft" };
  if (tab.externalBlocked) return { allowed: false, reason: "external-blocked" };
  if (tab.externalChange) return { allowed: false, reason: "external-change" };
  if (tab.externalProbePending) return { allowed: false, reason: "external-probe-pending" };
  if (tab.missingOnDisk) return { allowed: false, reason: "missing-on-disk" };
  if (tab.encoding !== "utf8") return { allowed: false, reason: "non-utf8" };
  if (tab.hasDecodingErrors) return { allowed: false, reason: "decoding-errors" };
  if (!tab.hasFingerprint) return { allowed: false, reason: "no-fingerprint" };
  if (tab.settingsLoadFailed) return { allowed: false, reason: "settings-load-failed" };
  if (!tab.autoSaveEnabled) return { allowed: false, reason: "disabled" };
  if (tab.isActiveAndComposing) return { allowed: false, reason: "composing" };
  if (tab.hasDuplicateOpenPath) return { allowed: false, reason: "duplicate-path" };
  return { allowed: true };
}
