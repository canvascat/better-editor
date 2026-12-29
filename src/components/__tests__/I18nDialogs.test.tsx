import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { resetI18nForTests, setLocale } from "@/i18n";
import { bridge } from "@/services/bridge";
import * as publishSvc from "@/services/publish";
import {
  dialogStore,
  openCmdPaletteModal,
  openConfirmModal,
  openDiagramViewerState,
  openInputModal,
  openWorkspaceRestoreModal,
  setCloudWorkspaceOpen,
  setConflictDialogState,
  setHistoryDialogState,
  settingsStore,
  workspaceStore,
} from "@/store";
import { initFindAndCmd } from "@/ui/findAndCmd";
import { initHelpDialog, openHelpDialog } from "@/ui/helpDialog";
import { renderDiffHtml } from "@/ui/historyDialog";
import { initPublishDialog, openPublishDialog } from "@/ui/publishDialog";
import { flushReactUpdate } from "@/ui/reactMount";
import { initSkinEngine } from "@/ui/skinEngine";
import { ensureAppDialogsMounted, unmountAppDialogs } from "../mountAppDialogs";

function initDialogs() {
  const showToast = vi.fn();
  initSkinEngine({
    getSettings: () => settingsStore.getState().settings,
    patchSettings: (patch) =>
      settingsStore.setState((s) => ({ settings: { ...s.settings, ...patch } })),
    showToast,
  });
  initPublishDialog({
    getActiveTab: () => ({ id: "tab-1", title: "Demo.md", path: "/notes/Demo.md" }),
    getMarkdown: () => "# Hello\n\nSome content",
    getSelectionText: () => "Quote line",
    getEditorText: () => "Hello\nSome content",
    getEditorJson: () => ({ type: "doc", content: [] }),
    getEditorDom: () => null,
    isSourceMode: () => false,
    getFallbackSkin: () => "porcelain",
    onRunCnTypography: vi.fn(),
    showToast,
    prepare: () => true,
  });
  initHelpDialog({
    showToast,
    toggleSourceMode: vi.fn(),
    toggleSplitPane: vi.fn(),
    toggleImmersive: vi.fn(),
    togglePeek: vi.fn(),
    openFindBar: vi.fn(),
    setFocusMode: vi.fn(),
    isFocusMode: () => false,
    setTypewriterMode: vi.fn(),
    isTypewriterMode: () => false,
    stepEditorFontSize: vi.fn(),
    runCnTypography: vi.fn(),
    toggleSidebar: vi.fn(),
    toggleEditorFullWidth: vi.fn(),
    openPublishDialog: vi.fn(),
    openSettingsDialog: vi.fn(async () => {}),
    createTab: vi.fn(),
    switchSidebarPane: vi.fn(),
    openCmdPalette: vi.fn(),
    openHistoryDialog: vi.fn(),
    openUpdateDialog: vi.fn(async () => {}),
  });
  initFindAndCmd({
    isSourceMode: () => false,
    getEditorHost: () =>
      ({
        editor: { state: { doc: { descendants: () => {} } } },
        getHeadings: () => [{ level: 1, text: "Intro", pos: 1 }],
        scrollToPos: vi.fn(),
        showFindMatch: vi.fn(),
      }) as never,
    getSettings: () => settingsStore.getState().settings,
    showToast,
    toggleSidebar: vi.fn(),
    switchSidebarPane: vi.fn(),
    toggleSplitPane: vi.fn(),
    toggleSourceMode: vi.fn(),
    toggleImmersive: vi.fn(),
    togglePeek: vi.fn(),
    setImmersiveWing: vi.fn(),
    resetSplitRatio: vi.fn(),
    setFocusMode: vi.fn(),
    isFocusMode: () => false,
    setTypewriterMode: vi.fn(),
    isTypewriterMode: () => false,
    stepEditorFontSize: vi.fn(),
    resetEditorFontSize: vi.fn(),
    toggleEditorFullWidth: vi.fn(),
    resetSidebarAndEditorWidths: vi.fn(),
    runCnTypography: vi.fn(),
    copySelectionAsMarkdown: vi.fn(async () => {}),
    openFileByPath: vi.fn(async () => {}),
    pickFolder: vi.fn(async () => {}),
  });
}

beforeEach(async () => {
  settingsStore.reset();
  dialogStore.reset();
  workspaceStore.reset();
  document.body.replaceChildren();
  vi.spyOn(bridge, "isFsApiSupported").mockReturnValue(true);
  vi.spyOn(publishSvc, "renderQuoteCard").mockReturnValue({ truncated: false });
  initDialogs();
  await setLocale("en-US");
  ensureAppDialogsMounted();
});

afterEach(() => {
  resetI18nForTests();
  unmountAppDialogs();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("Phase 2 dialogs i18n (en-US)", () => {
  it("renders PublishDialog and CardSkinPicker in English", () => {
    openPublishDialog("wechat");
    expect(document.getElementById("pub-title")?.textContent).toBe("Publish & Export");
    expect(document.querySelector('[data-pub="wechat"]')?.textContent).toContain("Publish");
    expect(document.querySelector('[data-pub="card"]')?.textContent).toContain("Share Cards");
    expect(document.querySelector('[data-pub="export"]')?.textContent).toContain("Export");
    expect(document.getElementById("btn-pub-copy")?.textContent).toContain("Copy article");
    expect(document.getElementById("btn-export-docx")?.textContent).toContain("Export Word");
    expect(
      document.querySelector('#card-skin-picker [data-card-skin="porcelain"]')?.textContent,
    ).toBe("Porcelain");
  });

  it("renders HelpDialog in English with bilingual search", () => {
    openHelpDialog();
    expect(document.getElementById("help-title")?.textContent).toBe("Guide & Shortcuts");
    expect(document.querySelector('[data-help="write"]')?.textContent).toContain(
      "Writing & Editing",
    );
    expect(document.querySelector('[data-help="publish"]')?.textContent).toContain(
      "Publish & Export",
    );

    const filter = document.getElementById("help-filter") as HTMLInputElement;
    const setFilter = (val: string) => {
      const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
      desc?.set?.call(filter, val);
      filter.dispatchEvent(new Event("input", { bubbles: true }));
    };

    flushReactUpdate(() => setFilter("源码"));
    expect(document.getElementById("help-empty")?.classList.contains("hidden")).toBe(true);
    expect(document.getElementById("help-pane-write")?.textContent).toContain("Source view");

    flushReactUpdate(() => setFilter("source"));
    expect(document.getElementById("help-empty")?.classList.contains("hidden")).toBe(true);
  });

  it("renders HistoryDialog, ConflictDialog, and identical diff tip in English", () => {
    const diffHost = document.createElement("div");
    renderDiffHtml(diffHost, "same", "same");
    expect(diffHost.textContent).toBe("Identical to the current document");

    flushReactUpdate(() => {
      setHistoryDialogState({
        open: true,
        busy: false,
        snaps: [{ ts: 1735459200000, size: 2048 }],
        selectedTs: 1735459200000,
        identical: false,
        diffData: null,
        statusMessage: "",
      });
    });
    expect(document.getElementById("hist-title")?.textContent).toBe("Version History");
    expect(document.getElementById("btn-hist-restore")?.textContent).toBe("Restore version");
    expect(document.getElementById("btn-hist-clear")?.textContent).toBe("Clear history");
    expect(document.getElementById("hist-list")?.textContent).toContain("Latest");

    flushReactUpdate(() => {
      setHistoryDialogState({ open: false });
      setConflictDialogState({
        open: true,
        title: "Conflict",
        oldText: "old",
        newText: "new",
        onLoad: vi.fn(),
        onClose: null,
      });
    });
    expect(document.getElementById("conflict-btn-load")?.textContent).toBe("Reload from disk");
    expect(document.getElementById("conflict-dialog")?.textContent).toContain("Keep my edits");
  });

  it("renders CloudWorkspaceDialog and WorkspaceRestoreDialog in English", () => {
    flushReactUpdate(() => {
      setCloudWorkspaceOpen(true);
    });
    expect(document.getElementById("cloud-ws-title")?.textContent).toBe("Connect cloud note repo");
    expect(document.getElementById("gh-connect-submit")?.textContent).toBe("Connect & open");

    flushReactUpdate(() => {
      setCloudWorkspaceOpen(false);
      openWorkspaceRestoreModal({
        workspace: { id: "ws-1", name: "Notes", rootPath: "/Notes" },
        onResume: vi.fn(async () => {}),
        onPickOther: vi.fn(async () => {}),
      });
    });
    expect(document.getElementById("ws-restore-title")?.textContent).toContain(
      "Restore previous folder",
    );
    expect(document.getElementById("ws-restore-btn-cancel")?.textContent).toBe("Not now");
    expect(document.getElementById("ws-restore-btn-other")?.textContent).toBe(
      "Choose another folder",
    );
  });

  it("renders CommandPalette in English with bilingual theme search", () => {
    flushReactUpdate(() => {
      openCmdPaletteModal("皮肤");
    });
    expect(document.getElementById("cmd-dialog")?.textContent).toContain("Theme: Porcelain");

    const input = document.getElementById("cmd-input") as HTMLInputElement;
    flushReactUpdate(() => {
      const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
      desc?.set?.call(input, "theme");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(document.getElementById("cmd-dialog")?.textContent).toContain("Theme: Porcelain");
  });

  it("renders DiagramViewerDialog, ConfirmDialog, and InputDialog defaults in English", () => {
    flushReactUpdate(() => {
      openDiagramViewerState({
        frame: {
          svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
          width: 100,
          height: 60,
          diagramType: "flowchart",
        },
        title: "Diagram",
      });
    });
    expect(document.querySelector('[data-viewer-export="svg"]')?.textContent).toBe("Export SVG");
    expect(document.querySelector('[data-viewer-export="png"]')?.textContent).toBe("Export PNG");

    flushReactUpdate(() => {
      void openConfirmModal({
        title: "Title",
        message: "Body",
        primaryText: "OK",
        secondaryText: "",
        onCompare: vi.fn(),
      });
    });
    expect(document.getElementById("confirm-btn-cancel")?.textContent).toBe("Cancel");
    expect(document.getElementById("confirm-btn-compare")?.textContent).toBe("Compare");

    flushReactUpdate(() => {
      void openInputModal({
        title: "Rename",
        label: "Name",
        value: "a.md",
      });
    });
    expect(document.getElementById("input-btn-cancel")?.textContent).toBe("Cancel");
    expect(document.getElementById("input-btn-ok")?.textContent).toBe("Confirm");
  });
});
