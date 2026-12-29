import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { APP_VERSION } from "@/appInfo";
import { resetI18nForTests, setLocale } from "@/i18n";
import { bridge } from "@/services/bridge";
import { dialogStore, openCmdPaletteModal, setSettingsDialogState, settingsStore } from "@/store";
import {
  closeChangelogDialog,
  getChangelogMarkdown,
  isCurrentVersion,
  openChangelogDialog,
  parseChangelog,
} from "@/ui/changelog";
import { initFindAndCmd } from "@/ui/findAndCmd";
import { PROJECT_RELEASES_URL } from "@/ui/projectShare";
import { flushReactUpdate } from "@/ui/reactMount";
import { initSkinEngine } from "@/ui/skinEngine";
import { ensureAppDialogsMounted, unmountAppDialogs } from "../mountAppDialogs";

function setupDialogs() {
  const showToast = vi.fn();
  initSkinEngine({
    getSettings: () => settingsStore.getState().settings,
    patchSettings: (patch) =>
      settingsStore.setState((s) => ({ settings: { ...s.settings, ...patch } })),
    showToast,
  });
  initFindAndCmd({
    isSourceMode: () => false,
    getEditorHost: () =>
      ({
        editor: { state: { doc: { descendants: () => {} } } },
        getHeadings: () => [],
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

let openExternalSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  settingsStore.reset();
  dialogStore.reset();
  document.body.replaceChildren();
  vi.spyOn(bridge, "isFsApiSupported").mockReturnValue(true);
  openExternalSpy = vi.spyOn(bridge, "openExternal").mockResolvedValue();
  setupDialogs();
  ensureAppDialogsMounted();
});

afterEach(() => {
  resetI18nForTests();
  unmountAppDialogs();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("Changelog parsing & dialog", () => {
  it("parses root CHANGELOG.md into structured releases", () => {
    const md = getChangelogMarkdown();
    const releases = parseChangelog(md);
    expect(releases.length).toBeGreaterThanOrEqual(3);
    for (const release of releases) {
      expect(release.version).toMatch(/^v\d+\.\d+\.\d+/);
      expect(release.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(release.summary.length).toBeGreaterThan(0);
      expect(release.sections.length).toBeGreaterThan(0);
      expect(release.sections.some((s) => s.items.length > 0)).toBe(true);
    }

    expect(isCurrentVersion(`v${APP_VERSION}`, APP_VERSION)).toBe(true);
    expect(isCurrentVersion(APP_VERSION, `v${APP_VERSION}`)).toBe(true);
    expect(isCurrentVersion("v0.0.1", APP_VERSION)).toBe(false);
  });

  it("opens ChangelogDialog from SettingsDialog, opens GitHub Releases, and closes cleanly", () => {
    flushReactUpdate(() => {
      setSettingsDialogState({ open: true, tab: "about", openSeq: 1 });
    });

    const openBtn = document.getElementById("btn-about-changelog") as HTMLButtonElement | null;
    expect(openBtn).not.toBeNull();
    expect(openBtn?.textContent).toBe("查看更新日志");

    flushReactUpdate(() => {
      openBtn?.click();
    });

    const dialog = document.getElementById("changelog-dialog");
    expect(dialog).not.toBeNull();
    expect(dialogStore.getState().changelogOpen).toBe(true);
    expect(dialog?.textContent).toContain("v1.2.0");
    expect(dialog?.textContent).toContain("新增浏览器内工作区");

    const releasesBtn = document.getElementById(
      "btn-changelog-releases",
    ) as HTMLButtonElement | null;
    expect(releasesBtn).not.toBeNull();
    releasesBtn?.click();
    expect(openExternalSpy).toHaveBeenCalledWith(PROJECT_RELEASES_URL);

    flushReactUpdate(() => {
      closeChangelogDialog();
    });
    expect(dialogStore.getState().changelogOpen).toBe(false);
    expect(document.getElementById("changelog-dialog")).toBeNull();
  });

  it("renders Settings About row and ChangelogDialog header in English", async () => {
    await setLocale("en-US");
    flushReactUpdate(() => {
      setSettingsDialogState({ open: true, tab: "about", openSeq: 2 });
      openChangelogDialog();
    });

    expect(document.getElementById("btn-about-changelog")?.textContent).toBe("View changelog");
    expect(document.getElementById("changelog-title")?.textContent).toBe("Changelog");
    expect(document.getElementById("btn-changelog-releases")?.textContent).toContain(
      "GitHub Releases",
    );
  });

  it("opens ChangelogDialog via Command Palette command", () => {
    flushReactUpdate(() => {
      openCmdPaletteModal("changelog");
    });

    const cmdDialog = document.getElementById("cmd-dialog");
    expect(cmdDialog?.textContent).toContain("查看更新日志");

    const item = cmdDialog?.querySelector("li.cmd-item") as HTMLElement | null;
    expect(item).not.toBeNull();
    flushReactUpdate(() => {
      item?.click();
    });

    expect(dialogStore.getState().changelogOpen).toBe(true);
    expect(document.getElementById("changelog-dialog")).not.toBeNull();
  });
});
