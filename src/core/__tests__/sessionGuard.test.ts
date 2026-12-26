import { describe, expect, it } from "vite-plus/test";
import {
  canCloseTabNow,
  canStartWindowExit,
  deriveSessionPhase,
  evaluateAutoSave,
  isSessionInteractionBlocked,
  type AutoSaveBlockReason,
  type AutoSaveTabSnapshot,
  type SessionGuardSnapshot,
} from "../sessionGuard";

function idleSession(overrides: Partial<SessionGuardSnapshot> = {}): SessionGuardSnapshot {
  return {
    bootReady: true,
    isClosingWindow: false,
    hasClosingTab: false,
    fileChanges: 0,
    isComposing: false,
    hasOpenModal: false,
    ...overrides,
  };
}

function healthyAutoSaveTab(overrides: Partial<AutoSaveTabSnapshot> = {}): AutoSaveTabSnapshot {
  return {
    readOnly: false,
    autoSaveEnabled: true,
    largeFileMode: false,
    dirty: true,
    hasPath: true,
    fileBusy: false,
    autoFailed: false,
    recoveredFromDraft: false,
    externalBlocked: false,
    externalChange: false,
    externalProbePending: false,
    missingOnDisk: false,
    encoding: "utf8",
    hasDecodingErrors: false,
    hasFingerprint: true,
    settingsLoadFailed: false,
    isActiveAndComposing: false,
    hasDuplicateOpenPath: false,
    ...overrides,
  };
}

describe("sessionGuard", () => {
  it("按优先级推导全部 7 个会话阶段", () => {
    expect(deriveSessionPhase(idleSession())).toBe("idle");
    expect(deriveSessionPhase(idleSession({ hasOpenModal: true }))).toBe("modal-open");
    expect(deriveSessionPhase(idleSession({ isComposing: true, hasOpenModal: true }))).toBe(
      "composing",
    );
    expect(deriveSessionPhase(idleSession({ fileChanges: 1, isComposing: true }))).toBe("file-op");
    expect(deriveSessionPhase(idleSession({ hasClosingTab: true, fileChanges: 1 }))).toBe(
      "closing-tab",
    );
    expect(deriveSessionPhase(idleSession({ isClosingWindow: true, hasClosingTab: true }))).toBe(
      "closing-window",
    );
    expect(deriveSessionPhase(idleSession({ bootReady: false, isClosingWindow: true }))).toBe(
      "booting",
    );
  });

  it("统一判定交互阻塞、窗口退出与标签关闭入口", () => {
    expect(isSessionInteractionBlocked(idleSession())).toBe(false);
    expect(isSessionInteractionBlocked(idleSession({ hasOpenModal: true }))).toBe(true);
    expect(canStartWindowExit(idleSession())).toBe(true);
    expect(canStartWindowExit(idleSession({ hasOpenModal: true }))).toBe(false);
    expect(canStartWindowExit(idleSession({ isComposing: true }))).toBe(false);

    expect(
      canCloseTabNow({
        isClosingWindow: false,
        hasClosingTab: false,
        fileChanges: 0,
        isComposing: false,
      }),
    ).toBe(true);
    expect(
      canCloseTabNow({
        isClosingWindow: false,
        hasClosingTab: false,
        fileChanges: 1,
        isComposing: false,
      }),
    ).toBe(false);
    expect(
      canCloseTabNow({
        isClosingWindow: false,
        hasClosingTab: false,
        fileChanges: 0,
        isComposing: true,
      }),
    ).toBe(false);
  });

  it("evaluateAutoSave 覆盖全部 18 种拒绝原因与放行场景", () => {
    expect(evaluateAutoSave(healthyAutoSaveTab())).toEqual({ allowed: true });

    const cases: Array<[Partial<AutoSaveTabSnapshot>, AutoSaveBlockReason]> = [
      [{ readOnly: true }, "readonly"],
      [{ largeFileMode: true }, "large-file"],
      [{ dirty: false }, "not-dirty"],
      [{ hasPath: false }, "no-path"],
      [{ fileBusy: true }, "file-busy"],
      [{ autoFailed: true }, "auto-failed"],
      [{ recoveredFromDraft: true }, "recovered-draft"],
      [{ externalBlocked: true }, "external-blocked"],
      [{ externalChange: true }, "external-change"],
      [{ externalProbePending: true }, "external-probe-pending"],
      [{ missingOnDisk: true }, "missing-on-disk"],
      [{ encoding: "gbk" }, "non-utf8"],
      [{ hasDecodingErrors: true }, "decoding-errors"],
      [{ hasFingerprint: false }, "no-fingerprint"],
      [{ settingsLoadFailed: true }, "settings-load-failed"],
      [{ autoSaveEnabled: false }, "disabled"],
      [{ isActiveAndComposing: true }, "composing"],
      [{ hasDuplicateOpenPath: true }, "duplicate-path"],
    ];

    for (const [patch, reason] of cases) {
      expect(evaluateAutoSave(healthyAutoSaveTab(patch))).toEqual({ allowed: false, reason });
    }
  });
});
